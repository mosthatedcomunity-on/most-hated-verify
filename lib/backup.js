function pick(source, keys) {
  const result = {};
  for (const key of keys) {
    if (source && source[key] !== undefined) result[key] = source[key];
  }
  return result;
}

export function pickGuild(guild) {
  return pick(guild, [
    'id', 'name', 'icon', 'banner', 'splash', 'description',
    'verification_level', 'default_message_notifications', 'explicit_content_filter',
    'afk_channel_id', 'afk_timeout', 'system_channel_id', 'system_channel_flags',
    'rules_channel_id', 'public_updates_channel_id', 'preferred_locale',
    'premium_tier', 'premium_subscription_count', 'features', 'nsfw_level',
    'mfa_level', 'owner_id'
  ]);
}

export function pickRole(role) {
  return pick(role, [
    'id', 'name', 'description', 'color', 'hoist', 'position', 'permissions',
    'mentionable', 'icon', 'unicode_emoji', 'managed', 'flags'
  ]);
}

export function pickChannel(channel) {
  return pick(channel, [
    'id', 'type', 'name', 'topic', 'nsfw', 'position', 'parent_id',
    'permission_overwrites', 'rate_limit_per_user', 'bitrate', 'user_limit',
    'rtc_region', 'video_quality_mode', 'default_auto_archive_duration',
    'default_thread_rate_limit_per_user', 'flags', 'available_tags'
  ]);
}

export function pickEmoji(emoji) {
  return pick(emoji, ['id', 'name', 'animated', 'managed', 'available', 'roles']);
}

export function pickSticker(sticker) {
  return pick(sticker, ['id', 'name', 'description', 'tags', 'type', 'format_type', 'available', 'sort_value']);
}

export function buildGuildBackup({
  guild,
  channels = [],
  roles = [],
  emojis = [],
  stickers = [],
  bot = null,
  createdAt = new Date().toISOString()
} = {}) {
  return {
    meta: {
      createdAt,
      guildId: guild?.id || null,
      bot,
      note: 'Snapshot estructural del servidor. No incluye mensajes, historial ni tokens.'
    },
    guild: pickGuild(guild),
    roles: roles.map(pickRole),
    channels: channels.map(pickChannel),
    emojis: emojis.map(pickEmoji),
    stickers: stickers.map(pickSticker)
  };
}
