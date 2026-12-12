import { loadEnv } from '../lib/env.js';
import { getConfig } from '../lib/config.js';
import { discordRequest } from '../lib/discord.js';
import {
  buildVerifyPanelPayload,
  VERIFY_PANEL_CHANNEL_ID,
  VERIFY_PANEL_MESSAGE_ID
} from '../lib/panel.js';

loadEnv();

const config = getConfig({ headers: { host: 'localhost:3000' } });
const channelId = process.env.DISCORD_VERIFY_CHANNEL_ID || VERIFY_PANEL_CHANNEL_ID;
const messageId = process.env.DISCORD_VERIFY_MESSAGE_ID || VERIFY_PANEL_MESSAGE_ID;
const payload = buildVerifyPanelPayload();

const message = await discordRequest(
  config,
  `/channels/${channelId}/messages/${messageId}`,
  { method: 'PATCH', body: payload }
);

console.log(`Panel de verificación actualizado: ${message.id}`);
