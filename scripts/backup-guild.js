import fs from 'node:fs';
import path from 'node:path';
import { loadEnv, root } from '../lib/env.js';
import { getConfig } from '../lib/config.js';
import {
  getBotIdentity,
  getGuild,
  getGuildRoles,
  getGuildChannels,
  getGuildEmojis,
  getGuildStickers,
  resolveGuildId
} from '../lib/discord.js';
import { buildGuildBackup } from '../lib/backup.js';

loadEnv();

const config = getConfig({ headers: { host: 'localhost:3000' } });
const guildId = config.guildId || await resolveGuildId(config);

console.log(`Creando backup del servidor ${guildId}...`);

const [guild, roles, channels, emojis, stickers, bot] = await Promise.all([
  getGuild(config, guildId),
  getGuildRoles(config, guildId),
  getGuildChannels(config, guildId),
  getGuildEmojis(config, guildId),
  getGuildStickers(config, guildId),
  getBotIdentity(config)
]);

const backup = buildGuildBackup({
  guild,
  roles,
  channels,
  emojis,
  stickers,
  bot: { id: bot.id, username: bot.username }
});

const directory = path.join(root, 'backups');
fs.mkdirSync(directory, { recursive: true });

const stamp = backup.meta.createdAt.replace(/[:.]/g, '-');
const file = path.join(directory, `guild-${guildId}-${stamp}.json`);
fs.writeFileSync(file, JSON.stringify(backup, null, 2), 'utf8');

const size = fs.statSync(file).size;
console.log(`Backup guardado: ${file}`);
console.log(`Roles: ${backup.roles.length} | Canales: ${backup.channels.length} | Emojis: ${backup.emojis.length} | Stickers: ${backup.stickers.length}`);
console.log(`Tamaño: ${(size / 1024).toFixed(1)} KB`);
