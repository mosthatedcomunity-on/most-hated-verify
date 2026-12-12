import fs from 'node:fs';
import path from 'node:path';
import { loadEnv, root } from '../lib/env.js';
import { getConfig } from '../lib/config.js';
import { discordRequest } from '../lib/discord.js';

loadEnv();

const file = path.resolve(process.argv[2] || path.join(root, 'assets', 'bot-avatar.png'));
if (!fs.existsSync(file)) {
  console.error(`No existe el archivo: ${file}`);
  process.exit(1);
}

const extension = path.extname(file).slice(1).toLowerCase();
const mime = extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg' : `image/${extension || 'png'}`;
const data = fs.readFileSync(file);
const avatar = `data:${mime};base64,${data.toString('base64')}`;

const config = getConfig({ headers: { host: 'localhost:3000' } });
const user = await discordRequest(config, '/users/@me', {
  method: 'PATCH',
  body: { avatar }
});

console.log(`Avatar actualizado: ${user.username} (${user.id})`);
