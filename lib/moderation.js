import { getConfig } from './config.js';
import { sendDM, discordRequest } from './discord.js';

export const DEFAULT_SPAM_WINDOW_MS = 10000;
export const DEFAULT_SPAM_WARN_LIMIT = 10;
export const DEFAULT_SPAM_PUNISH_EXTRA = 3;
export const DEFAULT_SPAM_HISTORY_MS = 60000;
export const DEFAULT_SPAM_WARNING_TTL_MS = 15000;
export const DEFAULT_SPAM_TIMEOUT_MS = 10 * 60 * 1000;
export const DEFAULT_CHANNEL_TIMEOUT_MS = 30 * 60 * 1000;
export const DEFAULT_DELETE_OFFENSE_TTL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_DELETE_DEBOUNCE_MS = 1200;
export const DEFAULT_MAX_DELETED_MESSAGES = 50;
export const DEFAULT_INVITE_TIMEOUT_MS = 20 * 60 * 1000;
export const DEFAULT_INVITE_REPEAT_TIMEOUT_MS = 30 * 60 * 1000;
export const BYPASS_ROLE_NAME = 'Bypass';

const THREAD_TYPES = new Set([10, 11, 12]);
const RESTORABLE_TYPES = new Set([0, 2, 4, 5, 13, 15, 16]);
const SLOWMODE_TYPES = new Set([0, 5, 15, 16]);

const PERMISSION_ADMINISTRATOR = 1n << 3n;
const PERMISSION_MANAGE_GUILD = 1n << 5n;
const PERMISSION_MANAGE_MESSAGES = 1n << 13n;
const PERMISSION_MODERATE_MEMBERS = 1n << 40n;

const DISCORD_INVITE_PATTERN = /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite|discord\.me)\/[a-z0-9-]+/i;

function positiveInteger(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
}

function nonNegativeInteger(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : fallback;
}

function envNumber(name, fallback, { allowZero = false } = {}) {
  return allowZero
    ? nonNegativeInteger(process.env[name], fallback)
    : positiveInteger(process.env[name], fallback);
}

function keyFor(guildId, userId) {
  return `${guildId}:${userId}`;
}

function messageReference(userId) {
  return `<@${userId}>`;
}

function timeoutLabel(milliseconds) {
  const minutes = Math.max(1, Math.round(milliseconds / 60000));
  if (minutes >= 60) {
    const hours = Math.round(minutes / 60);
    return `${hours} hora${hours === 1 ? '' : 's'}`;
  }
  return `${minutes} minuto${minutes === 1 ? '' : 's'}`;
}

export function findDiscordInvite(value) {
  const text = String(value || '');
  const match = text.match(DISCORD_INVITE_PATTERN);
  return match ? match[0] : '';
}

export function findMessageInvite(message) {
  const content = findDiscordInvite(message?.content);
  if (content) return content;

  for (const embed of message?.embeds || []) {
    const candidates = [
      embed?.url,
      embed?.title,
      embed?.description,
      embed?.author?.url,
      embed?.footer?.text
    ];
    for (const field of embed?.fields || []) {
      candidates.push(field?.name, field?.value);
    }
    for (const candidate of candidates) {
      const found = findDiscordInvite(candidate);
      if (found) return found;
    }
  }

  return '';
}

export function isInviteExempt({ member, roles, guildId, ownerId, userId, bypassRoleId }) {
  if (ownerId && String(userId) === String(ownerId)) return true;

  if (
    bypassRoleId
    && Array.isArray(member?.roles)
    && member.roles.map(String).includes(String(bypassRoleId))
  ) {
    return true;
  }

  const bits = memberPermissions(member, roles, guildId, ownerId, userId);
  return (bits & PERMISSION_ADMINISTRATOR) !== 0n;
}

export function createSpamTracker({
  windowMs = DEFAULT_SPAM_WINDOW_MS,
  warnLimit = DEFAULT_SPAM_WARN_LIMIT,
  punishExtra = DEFAULT_SPAM_PUNISH_EXTRA,
  historyMs = DEFAULT_SPAM_HISTORY_MS,
  warningTtlMs = DEFAULT_SPAM_WARNING_TTL_MS,
  maxMessages = DEFAULT_MAX_DELETED_MESSAGES,
  now = Date.now
} = {}) {
  const states = new Map();

  function record({ guildId, userId, messageId, channelId, at = now() }) {
    if (!guildId || !userId) return { action: null, messages: [], count: 0 };

    const key = keyFor(guildId, userId);
    let state = states.get(key);
    if (!state) {
      state = { history: [], warnedAt: null, postWarning: 0 };
      states.set(key, state);
    }

    state.history = state.history.filter((item) => at - item.at <= historyMs);
    if (messageId && channelId) {
      state.history.push({ id: messageId, channelId, at });
    }

    if (state.warnedAt !== null && at - state.warnedAt > warningTtlMs) {
      state.warnedAt = null;
      state.postWarning = 0;
    }

    const recent = state.history.filter((item) => at - item.at <= windowMs);

    if (state.warnedAt === null && recent.length > warnLimit) {
      state.warnedAt = at;
      state.postWarning = 0;
      return {
        action: 'warn',
        messages: recent.slice(-maxMessages),
        count: recent.length
      };
    }

    if (state.warnedAt !== null) {
      state.postWarning += 1;
      if (state.postWarning >= punishExtra) {
        const messages = recent.slice(-maxMessages);
        states.delete(key);
        return {
          action: 'punish',
          messages,
          count: recent.length
        };
      }
    }

    return { action: null, messages: [], count: recent.length };
  }

  function clear(guildId, userId) {
    states.delete(keyFor(guildId, userId));
  }

  function prune(at = now()) {
    const maxAge = Math.max(historyMs, warningTtlMs);
    for (const [key, state] of states) {
      const lastAt = state.history.length ? state.history[state.history.length - 1].at : 0;
      const warningExpired = state.warnedAt === null || at - state.warnedAt > warningTtlMs;
      if (lastAt && at - lastAt > maxAge && warningExpired) states.delete(key);
    }
  }

  return {
    record,
    clear,
    prune,
    size: () => states.size
  };
}

function sanitizeTags(tags) {
  if (!Array.isArray(tags)) return undefined;
  return tags.slice(0, 20).map((tag) => {
    const clean = { name: String(tag?.name || 'tag').slice(0, 20) };
    if (typeof tag?.moderated === 'boolean') clean.moderated = tag.moderated;
    if (tag?.emoji_id) clean.emoji_id = String(tag.emoji_id);
    if (tag?.emoji_name) clean.emoji_name = String(tag.emoji_name).slice(0, 20);
    return clean;
  });
}

export function buildChannelCreatePayload(channel, parentId = null) {
  if (!channel?.name || !Number.isInteger(channel.type)) return null;
  if (!RESTORABLE_TYPES.has(channel.type)) return null;

  const payload = {
    name: String(channel.name).slice(0, 100),
    type: channel.type
  };

  if (Number.isFinite(channel.position)) payload.position = Math.max(0, Math.floor(channel.position));
  if (Array.isArray(channel.permission_overwrites)) {
    payload.permission_overwrites = channel.permission_overwrites;
  }

  if (channel.type === 4) return payload;

  const parent = parentId || channel.parent_id;
  if (parent) payload.parent_id = parent;

  if ([0, 5, 15, 16].includes(channel.type)) {
    if (typeof channel.topic === 'string') payload.topic = channel.topic.slice(0, 1024);
    if (typeof channel.nsfw === 'boolean') payload.nsfw = channel.nsfw;
    if (Number.isFinite(channel.rate_limit_per_user)) {
      payload.rate_limit_per_user = Math.max(0, Math.floor(channel.rate_limit_per_user));
    }
    if (Number.isFinite(channel.default_auto_archive_duration)) {
      payload.default_auto_archive_duration = Math.floor(channel.default_auto_archive_duration);
    }
    if (Number.isFinite(channel.default_thread_rate_limit_per_user)) {
      payload.default_thread_rate_limit_per_user = Math.max(0, Math.floor(channel.default_thread_rate_limit_per_user));
    }
    const tags = sanitizeTags(channel.available_tags);
    if (tags) payload.available_tags = tags;
  }

  if ([2, 13].includes(channel.type)) {
    if (Number.isFinite(channel.bitrate)) payload.bitrate = Math.floor(channel.bitrate);
    if (Number.isFinite(channel.user_limit)) payload.user_limit = Math.max(0, Math.floor(channel.user_limit));
    if (typeof channel.rtc_region === 'string' && channel.rtc_region) payload.rtc_region = channel.rtc_region;
    if (Number.isFinite(channel.video_quality_mode)) {
      payload.video_quality_mode = Math.floor(channel.video_quality_mode);
    }
  }

  return payload;
}

function permissionBits(permissions) {
  try {
    return BigInt(permissions || 0);
  } catch {
    return 0n;
  }
}

export function memberPermissions(member, roles, guildId, ownerId, userId) {
  if (ownerId && ownerId === userId) return PERMISSION_ADMINISTRATOR;
  if (member?.permissions !== undefined && member?.permissions !== null) {
    return permissionBits(member.permissions);
  }

  let bits = 0n;
  const everyone = roles.get(guildId);
  if (everyone) bits |= permissionBits(everyone.permissions);

  for (const roleId of member?.roles || []) {
    const role = roles.get(roleId);
    if (role) bits |= permissionBits(role.permissions);
  }

  if ((bits & PERMISSION_ADMINISTRATOR) !== 0n) return PERMISSION_ADMINISTRATOR;
  return bits;
}

export function isTrustedForSpam({
  member,
  roles,
  guildId,
  ownerId,
  userId,
  staffRoleId,
  bypassRoleId
}) {
  if (ownerId && userId === ownerId) return true;
  if (Array.isArray(member?.roles) && staffRoleId && member.roles.includes(staffRoleId)) return true;
  if (
    bypassRoleId
    && Array.isArray(member?.roles)
    && member.roles.map(String).includes(String(bypassRoleId))
  ) {
    return true;
  }

  const bits = memberPermissions(member, roles, guildId, ownerId, userId);
  const trusted = PERMISSION_ADMINISTRATOR
    | PERMISSION_MANAGE_GUILD
    | PERMISSION_MANAGE_MESSAGES
    | PERMISSION_MODERATE_MEMBERS;
  return (bits & trusted) !== 0n;
}

function parseTimestamp(value) {
  const time = Date.parse(String(value || ''));
  return Number.isFinite(time) ? time : 0;
}

function entryTimestamp(entry) {
  const explicit = parseTimestamp(entry?.timestamp);
  if (explicit) return explicit;

  try {
    const snowflake = BigInt(String(entry?.id || ''));
    return Number(snowflake >> 22n) + 1420070400000;
  } catch {
    return 0;
  }
}

export function findChannelDeleteEntries(entries, snapshotIds, { seen, floor }) {
  const ids = snapshotIds instanceof Set ? snapshotIds : new Set(snapshotIds || []);
  return (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && entry.action_type === 12)
    .filter((entry) => ids.has(String(entry.target_id || '')))
    .filter((entry) => !seen?.has(entry.id))
    .filter((entry) => {
      const time = entryTimestamp(entry);
      return !time || !floor || time >= floor;
    })
    .sort((left, right) => entryTimestamp(left) - entryTimestamp(right));
}

export function createModerationService(options = {}) {
  const config = options.config || getConfig();
  const enabled = options.enabled ?? process.env.MODERATION_ENABLED !== '0';
  const staffRoleId = options.staffRoleId || config.staffRoleId || '';
  const request = options.request || discordRequest;
  const dm = options.dm || ((userId, content) => sendDM(config, userId, content));
  const logger = options.logger || console;
  const clock = options.now || Date.now;
  const setTimeoutFn = options.setTimeoutFn || setTimeout;
  const clearTimeoutFn = options.clearTimeoutFn || clearTimeout;
  const deleteDebounceMs = options.deleteDebounceMs ?? envNumber('MODERATION_DELETE_DEBOUNCE_MS', DEFAULT_DELETE_DEBOUNCE_MS);
  const spamTimeoutMs = options.spamTimeoutMs ?? envNumber('MODERATION_SPAM_TIMEOUT_MS', DEFAULT_SPAM_TIMEOUT_MS);
  const spamWarnLimit = options.spamWarnLimit ?? envNumber('MODERATION_SPAM_WARN_LIMIT', DEFAULT_SPAM_WARN_LIMIT, { allowZero: true });
  const channelTimeoutMs = options.channelTimeoutMs ?? envNumber('MODERATION_CHANNEL_TIMEOUT_MS', DEFAULT_CHANNEL_TIMEOUT_MS);
  const offenseTtlMs = options.offenseTtlMs ?? envNumber('MODERATION_DELETE_OFFENSE_TTL_MS', DEFAULT_DELETE_OFFENSE_TTL_MS);
  const maxDeletedMessages = options.maxDeletedMessages ?? envNumber('MODERATION_MAX_DELETED_MESSAGES', DEFAULT_MAX_DELETED_MESSAGES);
  const auditRetries = options.auditRetries ?? envNumber('MODERATION_AUDIT_RETRIES', 3, { allowZero: true });
  const auditRetryDelayMs = options.auditRetryDelayMs ?? 500;
  const inviteTimeoutMs = options.inviteTimeoutMs ?? envNumber('MODERATION_INVITE_TIMEOUT_MS', DEFAULT_INVITE_TIMEOUT_MS);
  const inviteRepeatTimeoutMs = options.inviteRepeatTimeoutMs ?? envNumber(
    'MODERATION_INVITE_REPEAT_TIMEOUT_MS',
    DEFAULT_INVITE_REPEAT_TIMEOUT_MS
  );
  const slowmodeSeconds = options.slowmodeSeconds
    ?? envNumber('MODERATION_SLOWMODE_SECONDS', 1, { allowZero: true });

  let activeGuildId = options.guildId || config.guildId || '';
  let selfId = options.botId || '';
  let guildName = '';
  let ownerId = '';
  let bypassRoleId = '';
  let auditFloor = clock() - 5000;
  let readyPromise = null;
  let started = false;
  let stopped = false;
  let queue = Promise.resolve();
  let batch = null;

  const roles = new Map();
  const knownChannels = new Map();
  const deletedChannels = new Map();
  const offenses = new Map();
  const seenAudit = new Set();
  const spamCooldowns = new Map();
  const inviteOffenses = new Map();

  const spam = createSpamTracker({
    windowMs: options.spamWindowMs ?? envNumber('MODERATION_SPAM_WINDOW_MS', DEFAULT_SPAM_WINDOW_MS),
    warnLimit: spamWarnLimit,
    punishExtra: options.spamPunishExtra ?? envNumber('MODERATION_SPAM_PUNISH_EXTRA', DEFAULT_SPAM_PUNISH_EXTRA),
    historyMs: options.spamHistoryMs ?? envNumber('MODERATION_SPAM_HISTORY_MS', DEFAULT_SPAM_HISTORY_MS),
    warningTtlMs: options.spamWarningTtlMs ?? envNumber('MODERATION_SPAM_WARNING_TTL_MS', DEFAULT_SPAM_WARNING_TTL_MS),
    maxMessages: maxDeletedMessages,
    now: clock
  });

  function api(method, endpoint, body, reason) {
    return request(config, endpoint, { method, body, reason });
  }

  function wait(milliseconds) {
    return new Promise((resolve) => setTimeoutFn(resolve, milliseconds));
  }

  function enqueue(task) {
    queue = queue.then(task).catch((error) => {
      logger.error('[moderation] error:', error?.message || error);
    });
    return queue;
  }

  function isCurrentGuild(guildId) {
    if (!guildId) return false;
    return !activeGuildId || String(guildId) === String(activeGuildId);
  }

  async function fetchAuditEntries(guildId) {
    let lastError = null;

    for (let attempt = 0; attempt <= auditRetries; attempt += 1) {
      try {
        const data = await api('GET', `/guilds/${guildId}/audit-logs?action_type=12&limit=100`);
        return Array.isArray(data?.audit_log_entries) ? data.audit_log_entries : [];
      } catch (error) {
        lastError = error;
        if (attempt < auditRetries) await wait(auditRetryDelayMs * (attempt + 1));
      }
    }

    logger.error('[moderation] no se pudo leer el registro de auditoria:', lastError?.message || lastError);
    return null;
  }

  async function loadState() {
    if (!activeGuildId) {
      logger.warn('[moderation] falta DISCORD_GUILD_ID; la moderacion automatica no puede activarse');
      return;
    }

    const [guildResult, channelsResult, rolesResult, auditEntries] = await Promise.all([
      api('GET', `/guilds/${activeGuildId}`).catch((error) => ({ error })),
      api('GET', `/guilds/${activeGuildId}/channels`).catch((error) => ({ error })),
      api('GET', `/guilds/${activeGuildId}/roles`).catch((error) => ({ error })),
      fetchAuditEntries(activeGuildId)
    ]);

    if (guildResult && !guildResult.error) {
      guildName = guildResult.name || '';
      ownerId = guildResult.owner_id || '';
    }

    if (Array.isArray(channelsResult)) {
      knownChannels.clear();
      for (const channel of channelsResult) knownChannels.set(String(channel.id), channel);
    } else if (channelsResult?.error) {
      logger.error('[moderation] no se pudieron leer los canales:', channelsResult.error.message);
    }

    if (Array.isArray(rolesResult)) {
      roles.clear();
      bypassRoleId = '';
      for (const role of rolesResult) {
        roles.set(String(role.id), role);
        if (String(role.name) === BYPASS_ROLE_NAME) bypassRoleId = String(role.id);
      }
    }

    if (Array.isArray(auditEntries)) {
      for (const entry of auditEntries) {
        const timestamp = entryTimestamp(entry);
        if (entry?.id && timestamp && timestamp < auditFloor) seenAudit.add(entry.id);
      }
    }
  }

  function start({ botId } = {}) {
    if (!enabled) {
      logger.log('[moderation] desactivada por MODERATION_ENABLED=0');
      return Promise.resolve();
    }
    if (botId) selfId = botId;
    if (!started) {
      started = true;
      auditFloor = clock() - 5000;
      readyPromise = (async () => {
        await loadState();
        await enforceExistingSlowmodes();
      })().catch((error) => {
        logger.error('[moderation] no se pudo preparar el estado:', error?.message || error);
      });
    }
    return readyPromise;
  }

  function refresh() {
    if (!enabled) return Promise.resolve();
    return (async () => {
      await loadState();
      await enforceExistingSlowmodes();
    })().catch((error) => {
      logger.error('[moderation] no se pudo refrescar el estado:', error?.message || error);
    });
  }

  async function getMember(guildId, userId, member) {
    if (Array.isArray(member?.roles) || member?.permissions) return member;
    try {
      return await api('GET', `/guilds/${guildId}/members/${userId}`);
    } catch {
      return member || null;
    }
  }

  async function sendWarningDM(userId, content) {
    try {
      await dm(userId, content);
      return true;
    } catch (error) {
      logger.error(`[moderation] no se pudo enviar DM a ${userId}:`, error?.message || error);
      return false;
    }
  }

  async function sendChannelWarning(channelId, userId, content) {
    try {
      await api('POST', `/channels/${channelId}/messages`, {
        content,
        allowed_mentions: { parse: [], users: [userId] }
      });
      return true;
    } catch (error) {
      logger.error(`[moderation] no se pudo avisar en el canal ${channelId}:`, error?.message || error);
      return false;
    }
  }

  async function warnSpam({ guildId, channelId, author, member, result }) {
    const resolvedMember = await getMember(guildId, author.id, member);
    const trusted = isTrustedForSpam({
      member: resolvedMember,
      roles,
      guildId,
      ownerId,
      userId: author.id,
      staffRoleId,
      bypassRoleId
    });

    if (trusted) {
      spam.clear(guildId, author.id);
      return;
    }

    const timeout = timeoutLabel(spamTimeoutMs);
    const channelText = `${messageReference(author.id)} ⚠️ **Aviso de spam**\nHas enviado más de ${spamWarnLimit} mensajes en muy poco tiempo. Baja el ritmo. Si continúas, borraré tus mensajes recientes y te daré un timeout de ${timeout}.`;
    const dmText = `⚠️ **Aviso de spam en ${guildName || 'Most Hated'}**\nHas enviado muchos mensajes en muy poco tiempo en <#${channelId}>. Si continúas, tus mensajes recientes serán eliminados y recibirás un timeout de ${timeout}.`;

    await Promise.all([
      sendChannelWarning(channelId, author.id, channelText),
      sendWarningDM(author.id, dmText)
    ]);

    logger.log(`[moderation] aviso de spam enviado a ${author.id} (${result.count} mensajes)`);
  }

  async function deleteSpamMessages(messages) {
    const groups = new Map();
    for (const message of messages || []) {
      if (!message?.id || !message.channelId) continue;
      if (!groups.has(message.channelId)) groups.set(message.channelId, new Set());
      groups.get(message.channelId).add(String(message.id));
    }

    let deleted = 0;

    for (const [channelId, ids] of groups) {
      const list = [...ids].slice(0, maxDeletedMessages);
      if (!list.length) continue;

      if (list.length > 1) {
        try {
          await api('POST', `/channels/${channelId}/messages/bulk-delete`, {
            messages: list
          }, 'Spam: limpieza de mensajes');
          deleted += list.length;
          continue;
        } catch (error) {
          logger.error(`[moderation] no se pudo borrar en bloque en ${channelId}:`, error?.message || error);
        }
      }

      for (const messageId of list) {
        try {
          await api('DELETE', `/channels/${channelId}/messages/${messageId}`, undefined, 'Spam: borrado de mensaje');
          deleted += 1;
        } catch (error) {
          if (error?.status !== 404 && error?.code !== 10008) {
            logger.error(`[moderation] no se pudo borrar el mensaje ${messageId}:`, error?.message || error);
          }
        }
      }
    }

    return deleted;
  }

  async function timeoutMember(guildId, userId, durationMs, reason) {
    const until = new Date(clock() + durationMs).toISOString();
    try {
      await api('PATCH', `/guilds/${guildId}/members/${userId}`, {
        communication_disabled_until: until
      }, reason);
      return true;
    } catch (error) {
      logger.error(`[moderation] no se pudo aplicar timeout a ${userId}:`, error?.message || error);
      return false;
    }
  }

  async function punishSpam({ guildId, author, result }) {
    spamCooldowns.set(keyFor(guildId, author.id), clock() + spamTimeoutMs);

    const [deleted, timedOut] = await Promise.all([
      deleteSpamMessages(result.messages),
      timeoutMember(guildId, author.id, spamTimeoutMs, `Spam: mas de ${spamWarnLimit} mensajes en pocos segundos`)
    ]);

    const timeout = timeoutLabel(spamTimeoutMs);
    const punishment = timedOut
      ? `se te aplicó un timeout de ${timeout}.`
      : `se intentó aplicar un timeout de ${timeout}, pero Discord no lo permitió.`;
    await sendWarningDM(
      author.id,
      `🚫 **Timeout por spam en ${guildName || 'Most Hated'}**\nTus mensajes recientes fueron eliminados por spam y ${punishment}`
    );

    logger.log(`[moderation] timeout por spam a ${author.id}: ${deleted} mensajes borrados, timeout=${timedOut}`);
  }

  async function punishInvite({ guildId, channelId, messageId, author, invite }) {
    try {
      await api(
        'DELETE',
        `/channels/${channelId}/messages/${messageId}`,
        undefined,
        'Enlace de invitacion de Discord no permitido'
      );
    } catch (error) {
      if (error?.status !== 404 && error?.code !== 10008) {
        logger.error('[moderation] no se pudo borrar el enlace de invitacion:', error?.message || error);
      }
    }

    const key = keyFor(guildId, author.id);
    const state = inviteOffenses.get(key) || { count: 0, lastAt: 0 };
    state.count += 1;
    state.lastAt = clock();
    inviteOffenses.set(key, state);

    const duration = state.count === 2
      ? inviteTimeoutMs
      : state.count >= 3
        ? inviteRepeatTimeoutMs
        : 0;

    let timedOut = null;
    if (duration) {
      timedOut = await timeoutMember(
        guildId,
        author.id,
        duration,
        `Enlace de Discord no permitido (infraccion ${state.count})`
      );
    }

    const timeout = timeoutLabel(duration || inviteTimeoutMs);
    const punishment = timedOut
      ? ` Se te aplicó un timeout de ${timeout}.`
      : duration
        ? ` Se intentó aplicar un timeout de ${timeout}, pero Discord no lo permitió.`
        : ` Si vuelves a publicar un enlace de invitación, recibirás un timeout de ${timeout}.`;

    await sendWarningDM(
      author.id,
      `⚠️ **Enlace de Discord eliminado en ${guildName || 'Most Hated'}**\n`
      + `Se eliminó tu mensaje porque contenía un enlace de invitación de Discord (${invite}).`
      + punishment
    );

    logger.log(
      `[moderation] enlace de Discord de ${author.id} eliminado; infraccion=${state.count}, timeout=${timedOut}`
    );
  }

  async function processMessage(message) {
    if (stopped || !message?.author || message.author.bot) return;
    if (!message.id || !message.channel_id) return;

    const guildId = String(message.guild_id || activeGuildId || '');
    if (!isCurrentGuild(guildId)) return;
    if (selfId && String(message.author.id) === String(selfId)) return;

    const cooldownKey = keyFor(guildId, message.author.id);
    const cooldown = spamCooldowns.get(cooldownKey);
    if (cooldown) {
      if (clock() < cooldown) return;
      spamCooldowns.delete(cooldownKey);
    }

    const invite = findMessageInvite(message);
    if (invite) {
      const member = await getMember(guildId, message.author.id, message.member);
      const exempt = isInviteExempt({
        member,
        roles,
        guildId,
        ownerId,
        userId: String(message.author.id),
        bypassRoleId
      });
      if (!exempt) {
        await punishInvite({
          guildId,
          channelId: String(message.channel_id),
          messageId: String(message.id),
          author: message.author,
          invite
        });
        return;
      }
    }

    const result = spam.record({
      guildId,
      userId: String(message.author.id),
      messageId: String(message.id),
      channelId: String(message.channel_id),
      at: clock()
    });

    if (result.action === 'warn') {
      await warnSpam({
        guildId,
        channelId: String(message.channel_id),
        author: message.author,
        member: message.member,
        result
      });
    } else if (result.action === 'punish') {
      await punishSpam({ guildId, author: message.author, result });
    }
  }

  function handleMessageCreate(message) {
    if (!enabled) return Promise.resolve();
    return enqueue(async () => {
      if (readyPromise) await readyPromise;
      await processMessage(message);
    });
  }

  function getOffense(userId, at) {
    let offense = offenses.get(userId);
    if (!offense || at - offense.lastAt > offenseTtlMs) {
      offense = { count: 0, pending: new Map(), lastAt: at };
      offenses.set(userId, offense);
    }
    offense.lastAt = at;
    return offense;
  }

  function collectDeletedSnapshots(targetId, snapshots, explicitTargets) {
    const collected = new Map();

    function visit(channelId) {
      const key = String(channelId);
      if (collected.has(key)) return;
      const snapshot = snapshots.get(key) || deletedChannels.get(key);
      if (!snapshot) return;
      collected.set(key, snapshot);

      for (const [childId, child] of snapshots) {
        if (String(child.parent_id || '') !== key) continue;
        if (explicitTargets.has(childId)) continue;
        visit(childId);
      }
    }

    visit(targetId);
    return collected;
  }

  function channelParentName(channelId, currentById) {
    const key = String(channelId);
    const current = currentById.get(key) || deletedChannels.get(key);
    return String(current?.name || '');
  }

  function findEquivalentChannel(snapshot, currentById, preexistingIds) {
    const snapshotParent = snapshot.parent_id ? String(snapshot.parent_id) : null;
    const snapshotParentName = snapshotParent ? channelParentName(snapshotParent, currentById) : '';

    for (const channel of currentById.values()) {
      const channelId = String(channel.id);
      if (!preexistingIds.has(channelId)) continue;
      if (channelId === String(snapshot.id)) continue;
      if (Number(channel.type) !== Number(snapshot.type)) continue;
      if (String(channel.name) !== String(snapshot.name)) continue;

      const candidateParent = channel.parent_id ? String(channel.parent_id) : null;
      if (snapshotParent && currentById.has(snapshotParent)) {
        if (candidateParent !== snapshotParent) continue;
      } else if (snapshotParent) {
        if (!candidateParent) continue;
        if (channelParentName(candidateParent, currentById) !== snapshotParentName) continue;
      } else if (candidateParent) {
        continue;
      }

      return channel;
    }
    return null;
  }

  function countDeletionActions(entries, snapshots) {
    const targets = new Set(entries.map((entry) => String(entry.target_id || '')));
    const roots = new Set();

    for (const targetId of targets) {
      let root = targetId;
      let snapshot = snapshots.get(targetId) || deletedChannels.get(targetId);
      const visited = new Set([root]);

      while (snapshot?.parent_id && targets.has(String(snapshot.parent_id))) {
        const parentId = String(snapshot.parent_id);
        if (visited.has(parentId)) break;
        const parent = snapshots.get(parentId) || deletedChannels.get(parentId);
        if (Number(parent?.type) !== 4) break;
        visited.add(parentId);
        root = parentId;
        snapshot = parent;
      }

      roots.add(root);
    }

    return { count: roots.size, firstRoot: roots.values().next().value || '' };
  }

  async function restoreDeletedChannels(guildId, snapshots) {
    const pending = [...snapshots.values()].filter((channel) => (
      channel?.id
      && RESTORABLE_TYPES.has(Number(channel.type))
      && !THREAD_TYPES.has(Number(channel.type))
    ));

    if (!pending.length) return { created: [], failed: [] };

    let current;
    try {
      current = await api('GET', `/guilds/${guildId}/channels`);
    } catch {
      current = [...knownChannels.values()];
    }

    const currentById = new Map();
    if (Array.isArray(current)) {
      for (const channel of current) {
        currentById.set(String(channel.id), channel);
        knownChannels.set(String(channel.id), channel);
      }
    }

    pending.sort((left, right) => {
      if (left.type === 4 && right.type !== 4) return -1;
      if (right.type === 4 && left.type !== 4) return 1;
      return (Number(left.position) || 0) - (Number(right.position) || 0);
    });

    const oldToNew = new Map();
    const created = [];
    const failed = [];
    const preexistingIds = new Set(currentById.keys());

    for (const snapshot of pending) {
      const oldId = String(snapshot.id);
      if (currentById.has(oldId)) continue;

      const equivalent = findEquivalentChannel(snapshot, currentById, preexistingIds);
      if (equivalent) {
        oldToNew.set(oldId, String(equivalent.id));
        deletedChannels.delete(oldId);
        continue;
      }

      let parentId = snapshot.parent_id ? String(snapshot.parent_id) : null;
      if (parentId && oldToNew.has(parentId)) parentId = oldToNew.get(parentId);
      if (parentId && !currentById.has(parentId) && !knownChannels.has(parentId)) {
        failed.push(snapshot);
        logger.error(`[moderation] no se puede restaurar ${snapshot.name}: falta la categoria ${parentId}`);
        continue;
      }

      const payload = buildChannelCreatePayload(snapshot, parentId);
      if (!payload) {
        failed.push(snapshot);
        continue;
      }

      try {
        const channel = await api('POST', `/guilds/${guildId}/channels`, payload, 'Restauracion de canal eliminado');
        if (channel?.id) {
          oldToNew.set(oldId, String(channel.id));
          currentById.set(String(channel.id), channel);
          knownChannels.set(String(channel.id), channel);
          created.push(channel);
        }
        deletedChannels.delete(oldId);
      } catch (error) {
        failed.push(snapshot);
        logger.error(`[moderation] no se pudo restaurar el canal ${snapshot.name}:`, error?.message || error);
      }
    }

    return { created, failed };
  }

  async function processDeleteBatch(guildId, snapshots) {
    if (!snapshots.length) return;

    const snapshotById = new Map(snapshots.map((snapshot) => [String(snapshot.id), snapshot]));
    const floor = auditFloor;
    let candidates = [];

    for (let attempt = 0; attempt <= 2; attempt += 1) {
      const entries = await fetchAuditEntries(guildId);
      if (!entries) return;

      candidates = findChannelDeleteEntries(entries, snapshotById.keys(), {
        seen: seenAudit,
        floor
      });
      if (candidates.length) break;
      if (attempt < 2) await wait(400 * (attempt + 1));
    }

    if (!candidates.length) {
      logger.error('[moderation] no se encontro la entrada de auditoria de los canales borrados');
      return;
    }

    const explicitTargets = new Set(candidates.map((entry) => String(entry.target_id)));
    const at = clock();
    const groups = new Map();

    for (const entry of candidates) {
      seenAudit.add(entry.id);
      const actorId = String(entry.user_id || '');
      if (!actorId || (selfId && actorId === String(selfId))) continue;
      if (!groups.has(actorId)) groups.set(actorId, { actorId, entries: [] });
      groups.get(actorId).entries.push(entry);
    }

    for (const { actorId, entries } of groups.values()) {
      const member = await getMember(guildId, actorId);
      const exempt = isInviteExempt({
        member,
        roles,
        guildId,
        ownerId,
        userId: actorId,
        bypassRoleId
      });
      if (exempt) {
        logger.log(`[moderation] borrado de canal por ${actorId} exento (propietario, administrador o Bypass)`);
        continue;
      }

      const grouped = new Map();
      for (const entry of entries) {
        const targetId = String(entry.target_id || '');
        for (const [channelId, snapshot] of collectDeletedSnapshots(targetId, snapshotById, explicitTargets)) {
          grouped.set(channelId, snapshot);
        }
      }

      const actions = countDeletionActions(entries, snapshotById);
      const offense = getOffense(actorId, at);
      offense.count += actions.count;
      for (const [channelId, snapshot] of grouped) {
        offense.pending.set(channelId, snapshot);
      }

      if (offense.count === 1) {
        const targetId = actions.firstRoot;
        const targetSnapshot = snapshotById.get(targetId) || deletedChannels.get(targetId);
        const safeName = String(targetSnapshot?.name || '').replace(/`/g, '');
        const channelName = safeName ? `\`${safeName}\`` : 'un canal';
        const timeout = timeoutLabel(channelTimeoutMs);

        await sendWarningDM(
          actorId,
          `⚠️ **Aviso por borrar canales en ${guildName || 'Most Hated'}**\nHas eliminado ${channelName}. Si vuelves a borrar otro canal, restauraré los canales eliminados y recibirás un timeout de ${timeout}.`
        );
        logger.log(`[moderation] aviso por borrar ${channelName} a ${actorId}`);
        continue;
      }

      const timedOut = await timeoutMember(
        guildId,
        actorId,
        channelTimeoutMs,
        'Borrado de canales: segundo aviso'
      );
      const restoreResult = await restoreDeletedChannels(guildId, offense.pending);

      offense.pending = new Map(restoreResult.failed.map((channel) => [String(channel.id), channel]));
      offense.count = timedOut ? 0 : 1;

      const timeout = timeoutLabel(channelTimeoutMs);
      const restored = restoreResult.created.length;
      const punishment = timedOut
        ? `se te aplicó un timeout de ${timeout}.`
        : `se intentó aplicar un timeout de ${timeout}, pero Discord no lo permitió.`;
      await sendWarningDM(
        actorId,
        `🚫 **Timeout por borrar canales en ${guildName || 'Most Hated'}**\nSe restauraron ${restored} canal${restored === 1 ? '' : 'es'} y ${punishment}`
      );

      logger.log(`[moderation] segundo borrado de ${actorId}: ${restored} canales restaurados, timeout=${timedOut}`);
    }
  }

  function scheduleDeleteBatch() {
    if (!batch || batch.timer) return;

    const current = batch;
    current.timer = setTimeoutFn(() => {
      if (batch === current) batch = null;
      const snapshots = [...current.snapshots.values()];
      enqueue(() => processDeleteBatch(current.guildId, snapshots));
    }, deleteDebounceMs);
    current.timer?.unref?.();
  }

  async function processChannelDelete(channel) {
    if (stopped || !channel?.id) return;

    const type = Number(channel.type);
    if (!RESTORABLE_TYPES.has(type) || THREAD_TYPES.has(type)) return;

    const guildId = String(channel.guild_id || activeGuildId || '');
    if (!isCurrentGuild(guildId)) return;

    const snapshot = { ...channel, id: String(channel.id) };
    knownChannels.delete(snapshot.id);
    deletedChannels.set(snapshot.id, snapshot);

    if (!batch || batch.guildId !== guildId) {
      batch = { guildId, snapshots: new Map(), timer: null };
    }

    batch.snapshots.set(snapshot.id, snapshot);

    if (snapshot.type === 4) {
      for (const child of [...knownChannels.values()]) {
        if (String(child.parent_id || '') !== snapshot.id) continue;
        knownChannels.delete(String(child.id));
        deletedChannels.set(String(child.id), child);
        batch.snapshots.set(String(child.id), child);
      }
    }

    scheduleDeleteBatch();
  }

  function handleChannelDelete(channel) {
    if (!enabled) return Promise.resolve();
    return enqueue(async () => {
      if (readyPromise) await readyPromise;
      await processChannelDelete(channel);
    });
  }

  async function enforceSlowmode(channel) {
    if (!enabled || stopped || !slowmodeSeconds) return;
    if (!SLOWMODE_TYPES.has(Number(channel?.type))) return;
    if (!isCurrentGuild(channel?.guild_id || activeGuildId)) return;
    if (Number(channel?.rate_limit_per_user || 0) === Number(slowmodeSeconds)) return;

    try {
      await api(
        'PATCH',
        `/channels/${channel.id}`,
        { rate_limit_per_user: slowmodeSeconds },
        `Slowmode de ${slowmodeSeconds} segundo${slowmodeSeconds === 1 ? '' : 's'}`
      );
      channel.rate_limit_per_user = slowmodeSeconds;
      knownChannels.set(String(channel.id), channel);
      logger.log(`[moderation] slowmode de ${slowmodeSeconds}s aplicado en ${channel.id}`);
    } catch (error) {
      logger.error(`[moderation] no se pudo aplicar slowmode en ${channel.id}:`, error?.message || error);
    }
  }

  async function enforceExistingSlowmodes() {
    if (!enabled || stopped || !slowmodeSeconds) return;
    const pending = [...knownChannels.values()].filter((channel) => (
      SLOWMODE_TYPES.has(Number(channel?.type))
      && Number(channel?.rate_limit_per_user || 0) !== Number(slowmodeSeconds)
    ));
    for (const channel of pending) {
      if (stopped) return;
      await enforceSlowmode(channel);
    }
  }

  function handleChannelChange(channel) {
    if (!channel?.id) return Promise.resolve();
    if (!isCurrentGuild(channel.guild_id || activeGuildId)) return Promise.resolve();
    knownChannels.set(String(channel.id), channel);
    return enforceSlowmode(channel);
  }

  function stop() {
    stopped = true;
    if (batch?.timer) clearTimeoutFn(batch.timer);
    batch = null;
  }

  return {
    start,
    stop,
    refresh,
    flush: () => queue,
    handleMessageCreate,
    handleChannelDelete,
    handleChannelCreate: handleChannelChange,
    handleChannelUpdate: handleChannelChange,
    spamTracker: spam
  };
}
