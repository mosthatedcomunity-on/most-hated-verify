const DEFAULT_CLIENT_ID = '1580720990634385520';
const DEFAULT_ROLE_ID = '1505397545235386448';
const DEFAULT_LOG_CHANNEL_ID = '1580727432795656352';
const DEFAULT_STAFF_ROLE_ID = '1504944526010089626';

function cleanUrl(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

export function getBaseUrl(req) {
  const fixed = cleanUrl(process.env.PUBLIC_BASE_URL);
  if (fixed) return fixed;

  const headers = req?.headers || {};
  const host = String(headers['x-forwarded-host'] || headers.host || 'localhost:3000').split(',')[0].trim();
  const proto = String(headers['x-forwarded-proto'] || '').split(',')[0].trim()
    || (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export function getConfig(req) {
  const baseUrl = getBaseUrl(req);
  const clientSecret = process.env.DISCORD_CLIENT_SECRET || '';
  const sessionSecret = process.env.SESSION_SECRET || '';

  return {
    baseUrl,
    clientId: process.env.DISCORD_CLIENT_ID || DEFAULT_CLIENT_ID,
    clientSecret,
    botToken: process.env.DISCORD_BOT_TOKEN || '',
    roleId: process.env.DISCORD_ROLE_ID || DEFAULT_ROLE_ID,
    staffRoleId: process.env.DISCORD_STAFF_ROLE_ID || DEFAULT_STAFF_ROLE_ID,
    logChannelId: process.env.DISCORD_LOG_CHANNEL_ID || DEFAULT_LOG_CHANNEL_ID,
    guildId: process.env.DISCORD_GUILD_ID || '',
    webhookVpn: process.env.DISCORD_WEBHOOK_VPN || '',
    webhookVerified: process.env.DISCORD_WEBHOOK_VERIFIED || '',
    redirectUri: process.env.OAUTH_REDIRECT_URI || `${baseUrl}/api/callback`,
    apiBase: process.env.DISCORD_API_BASE || 'https://discord.com/api/v10',
    sessionSecret,
    testMode: process.env.TEST_MODE === '1',
    testVpn: process.env.TEST_VPN === '1',
    testIp: process.env.TEST_IP || '',
    secureCookies: baseUrl.startsWith('https://')
  };
}

export function configProblems(cfg) {
  const missing = [];
  if (!cfg.clientId) missing.push('DISCORD_CLIENT_ID');
  if (!cfg.clientSecret) missing.push('DISCORD_CLIENT_SECRET');
  if (!cfg.botToken) missing.push('DISCORD_BOT_TOKEN');
  if (!cfg.sessionSecret) missing.push('SESSION_SECRET');
  return missing;
}
