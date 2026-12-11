import { getConfig, configProblems } from '../lib/config.js';

export default async function handler(req, res) {
  const config = getConfig(req);
  const problems = config.testMode ? [] : configProblems(config);

  res.statusCode = problems.length ? 503 : 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify({
    ok: problems.length === 0,
    testMode: config.testMode,
    missing: problems,
    redirectUri: config.redirectUri,
    roleId: config.roleId,
    logChannelId: config.logChannelId
  }));
}
