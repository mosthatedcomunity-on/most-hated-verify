import crypto from 'node:crypto';
import { getConfig, configProblems } from './config.js';
import {
  getClientIp,
  getHeader,
  getQuery,
  makeCookie,
  parseCookies
} from './http.js';
import { checkIp, isPrivateIp } from './vpn.js';
import { isPublicIpv4, normalizeIp } from './ip.js';
import { signSession, verifySession } from './session.js';
import * as discord from './discord.js';

export const SESSION_COOKIE = 'mh_session';
const SESSION_TTL_SECONDS = 15 * 60;

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function callbackUrl(status) {
  return `/callback.html?status=${encodeURIComponent(status)}`;
}

function dmMessage({ vpn, roleGiven }) {
  if (vpn) {
    return 'No se pudo completar la verificación porque se detectó una VPN o proxy. Desactívalo y vuelve a intentarlo.';
  }
  if (roleGiven) {
    return 'Te has verificado correctamente. Ya tienes acceso al servidor.';
  }
  return 'No se pudo asignar el rol de verificación. Contacta al staff del servidor.';
}

function oauthUrl(config, state) {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: 'identify guilds.join',
    state
  });
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

function emptyCheck() {
  return {
    vpn: false,
    country: null,
    isp: null,
    score: null,
    source: 'none',
    unknown: true,
    hosting: false,
    verdict: null,
    reasons: [],
    providers: [],
    city: null,
    region: null,
    lat: null,
    lon: null
  };
}

async function checkConnection(ip, serverIp) {
  const secondaryIp = serverIp && serverIp !== ip && !isPrivateIp(serverIp) ? serverIp : null;

  const [primary, secondary] = await Promise.all([
    checkIp(ip).catch((error) => {
      console.error('[vpn] error inesperado:', error.message);
      return null;
    }),
    secondaryIp
      ? checkIp(secondaryIp).catch((error) => {
        console.error('[vpn] no se pudo comprobar la IP del servidor:', error.message);
        return null;
      })
      : Promise.resolve(null)
  ]);

  // Copia para no modificar la entrada cacheada de checkIp().
  const check = primary ? { ...primary } : emptyCheck();

  // La IPv4 la aporta el navegador; la IPv6 es la que ve el servidor. Se
  // comprueban ambas y se bloquea si cualquiera aparece como VPN/proxy.
  if (secondary?.vpn) {
    const hadPrimary = Boolean(primary && !primary.unknown);
    check.vpn = true;
    check.verdict = 'vpn';
    check.hosting = Boolean(check.hosting || secondary.hosting);
    check.score = Math.max(Number(check.score) || 0, Number(secondary.score) || 0) || null;
    check.reasons = [...new Set([...(check.reasons || []), ...(secondary.reasons || [])])];
    check.providers = [...new Set([...(check.providers || []), ...(secondary.providers || [])])];
    check.extraIp = secondaryIp;

    if (!hadPrimary) {
      check.unknown = false;
      check.source = secondary.source;
      check.country = check.country || secondary.country;
      check.isp = check.isp || secondary.isp;
      check.city = check.city || secondary.city;
      check.region = check.region || secondary.region;
      check.lat = check.lat ?? secondary.lat;
      check.lon = check.lon ?? secondary.lon;
    }
  }

  return check;
}

export async function startVerification(req) {
  const config = getConfig(req);
  const missing = configProblems(config);

  if (missing.length && !config.testMode) {
    console.error('[config] faltan variables:', missing.join(', '));
    return {
      status: 500,
      body: {
        ok: false,
        error: 'config',
        message: 'El sistema de verificación no está configurado. Contacta al staff.'
      },
      cookie: null
    };
  }

  const serverIp = normalizeIp(config.testIp || getClientIp(req)) || 'unknown';
  const reportedIpv4 = normalizeIp(getHeader(req, 'x-client-ipv4') || getQuery(req).ipv4);
  const clientIpv4 = !config.testIp && isPublicIpv4(reportedIpv4) ? reportedIpv4 : null;
  const ip = clientIpv4 || serverIp;
  let check = emptyCheck();

  if (config.testMode) {
    check = {
      vpn: config.testVpn,
      country: 'Testland',
      isp: 'Test ISP',
      score: config.testVpn ? 0.95 : 0.02,
      source: 'test',
      unknown: false,
      hosting: false,
      verdict: config.testVpn ? 'vpn' : 'clean'
    };
  } else {
    try {
      check = await checkConnection(ip, serverIp);
    } catch (error) {
      console.error('[vpn] error inesperado:', error.message);
    }
  }

  let messageId = null;
  if (config.testMode) {
    console.log('[test] IP comprobada:', { ip, serverIp, vpn: check.vpn, country: check.country, source: check.source });
  } else if (check.vpn) {
    // Solo se puede registrar una VPN antes de OAuth: aun no se conoce al usuario.
    // El log de una verificacion correcta se envia en el callback, ya con mencion.
    try {
      messageId = await discord.sendIpLog(config, { ...check, ip, serverIp, status: 'vpn' });
    } catch (error) {
      console.error('[discord] no se pudo registrar la IP:', error.message);
    }
  }

  const nonce = crypto.randomBytes(24).toString('base64url');
  const session = signSession({
    ip,
    serverIp,
    vpn: Boolean(check.vpn),
    country: check.country || null,
    isp: check.isp || null,
    source: check.source || null,
    score: typeof check.score === 'number' ? check.score : null,
    hosting: Boolean(check.hosting),
    reasons: Array.isArray(check.reasons) ? check.reasons.slice(0, 3) : [],
    extraIp: check.extraIp || null,
    city: check.city || null,
    region: check.region || null,
    lat: typeof check.lat === 'number' ? check.lat : null,
    lon: typeof check.lon === 'number' ? check.lon : null,
    nonce,
    messageId
  }, config.sessionSecret, SESSION_TTL_SECONDS);

  const cookie = makeCookie(SESSION_COOKIE, session, {
    maxAge: SESSION_TTL_SECONDS,
    secure: config.secureCookies
  });

  if (check.vpn) {
    return {
      status: 200,
      body: {
        ok: false,
        blocked: true,
        reason: 'vpn',
        ip,
        country: check.country || null,
        message: 'VPN o proxy detectado. Desactívalo para verificarte.'
      },
      cookie
    };
  }

  const url = config.testMode
    ? `${config.baseUrl}/api/callback?code=test&state=${encodeURIComponent(nonce)}`
    : oauthUrl(config, nonce);

  return {
    status: 200,
    body: {
      ok: true,
      blocked: false,
      url,
      ip,
      country: check.country || null
    },
    cookie
  };
}

export async function finishVerification(req) {
  const config = getConfig(req);
  const query = getQuery(req);
  const clearCookie = makeCookie(SESSION_COOKIE, '', {
    maxAge: 0,
    secure: config.secureCookies
  });

  const fail = (status) => ({
    status: 302,
    location: callbackUrl(status),
    cookie: clearCookie
  });

  if (query.error) return fail('cancelled');
  if (!query.code) return fail('error');

  if (configProblems(config).length && !config.testMode) {
    console.error('[config] faltan variables en callback');
    return fail('config');
  }

  const cookies = parseCookies(req);
  const session = verifySession(cookies[SESSION_COOKIE], config.sessionSecret);

  if (!session || !query.state || !safeEqual(session.nonce, query.state)) {
    console.error('[oauth] state o cookie invalida');
    return fail('error');
  }

  if (config.testMode) {
    console.log('[test] callback simulado:', { code: query.code, ip: session.ip, vpn: session.vpn });
    return fail(session.vpn ? 'vpn' : 'success');
  }

  let token;
  try {
    token = await discord.exchangeCode(config, query.code);
  } catch (error) {
    console.error('[oauth] no se pudo canjear el codigo:', error.message);
    return fail('error');
  }

  let user;
  let guildId;
  try {
    user = await discord.getUser(config, token.access_token);
    guildId = await discord.resolveGuildId(config);
  } catch (error) {
    console.error('[oauth] no se pudo obtener usuario/guild:', error.message);
    return fail('error');
  }

  const callbackIp = normalizeIp(getClientIp(req));
  let vpn = Boolean(session.vpn);
  let extraIp = session.extraIp || null;

  if (!vpn && callbackIp && callbackIp !== session.ip && callbackIp !== session.serverIp && !isPrivateIp(callbackIp)) {
    try {
      const callbackCheck = await checkIp(callbackIp);
      if (callbackCheck.vpn) {
        vpn = true;
        extraIp = callbackIp;
      }
    } catch (error) {
      console.error('[vpn] no se pudo comprobar la IP del callback:', error.message);
    }
  }

  let added = false;
  let addError = null;

  try {
    await discord.addMember(config, guildId, user.id, token.access_token);
    added = true;
  } catch (error) {
    addError = error.message;
    console.error('[discord] no se pudo unir al usuario:', error.message);
  }

  if (!added) {
    try {
      await discord.getMember(config, guildId, user.id);
      added = true;
    } catch {
      // El usuario no esta en el servidor y el bot no pudo anadirlo.
    }
  }

  let roleGiven = false;
  let roleError = null;

  if (!vpn) {
    try {
      await discord.assignRole(config, guildId, user.id);
      roleGiven = true;
    } catch (error) {
      roleError = error.message;
      console.error('[discord] no se pudo asignar el rol:', error.message);
    }
  }

  let dmSent = false;
  try {
    await discord.sendDM(config, user.id, dmMessage({ vpn, roleGiven }));
    dmSent = true;
  } catch (error) {
    console.error('[discord] no se pudo enviar el DM:', error.message);
  }

  const status = vpn ? 'vpn' : roleGiven ? 'success' : 'role_error';
  const logResult = {
    ip: session.ip,
    serverIp: session.serverIp,
    extraIp,
    vpn,
    country: session.country,
    isp: session.isp,
    source: session.source,
    score: session.score,
    hosting: session.hosting,
    reasons: session.reasons,
    city: session.city,
    region: session.region,
    lat: session.lat,
    lon: session.lon,
    status
  };

  try {
    if (session.messageId) {
      await discord.editIpLog(config, session.messageId, logResult, user);
    } else {
      await discord.sendIpLog(config, logResult, user);
    }
  } catch (error) {
    console.error('[discord] no se pudo actualizar el log de IP con el usuario:', error.message);
  }

  try {
    await discord.sendFinalLog(config, {
      user,
      ip: session.ip,
      serverIp: session.serverIp,
      extraIp,
      vpn,
      city: session.city,
      region: session.region,
      lat: session.lat,
      lon: session.lon,
      roleGiven,
      dmSent,
      addError,
      roleError
    });
  } catch (error) {
    console.error('[discord] no se pudo registrar el resultado final:', error.message);
  }

  return fail(status);
}
