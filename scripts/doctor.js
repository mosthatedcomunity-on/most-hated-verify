import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig, configProblems } from '../lib/config.js';
import {
  getBotIdentity,
  getChannel,
  getGuild,
  getGuildRoles,
  getBotMember,
  sendIpLog
} from '../lib/discord.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

function loadEnvFile(file) {
  const fullPath = path.join(root, file);
  if (!fs.existsSync(fullPath)) return;
  for (const line of fs.readFileSync(fullPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]] !== undefined) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

loadEnvFile('.env.local');
loadEnvFile('.env');

const sendTest = process.argv.includes('--send');
const config = getConfig({ headers: { host: 'localhost:3000' } });
const problems = configProblems(config);

if (problems.length) {
  console.error('❌ Faltan variables de entorno:');
  for (const name of problems) console.error(`   - ${name}`);
  process.exit(1);
}

console.log('🔍 Comprobando configuración de Discord...\n');
console.log(`Client ID:   ${config.clientId}`);
console.log(`Redirect:    ${config.redirectUri}`);
console.log(`Rol:         ${config.roleId}`);
console.log(`Canal logs:  ${config.logChannelId}\n`);

let failed = false;

try {
  const me = await getBotIdentity(config);
  console.log(`✅ Bot:       ${me.username}#${me.discriminator || '0'} (${me.id})`);
} catch (error) {
  console.error(`❌ Token del bot inválido: ${error.message}`);
  process.exit(1);
}

let channel;
try {
  channel = await getChannel(config);
  console.log(`✅ Canal:     #${channel.name} (${channel.id})`);
  console.log(`   Guild ID:  ${channel.guild_id}`);
} catch (error) {
  console.error(`❌ No se puede ver el canal de logs: ${error.message}`);
  process.exit(1);
}

const guildId = config.guildId || channel.guild_id;

try {
  const guild = await getGuild(config, guildId);
  console.log(`✅ Servidor:  ${guild.name} (${guild.id})`);
} catch (error) {
  console.error(`❌ No se puede ver el servidor: ${error.message}`);
  failed = true;
}

try {
  const roles = await getGuildRoles(config, guildId);
  const role = roles.find((item) => item.id === config.roleId);
  if (!role) {
    console.error(`❌ El rol ${config.roleId} no existe en el servidor.`);
    failed = true;
  } else {
    console.log(`✅ Rol:       ${role.name} (${role.id}) — posición ${role.position}`);
  }

  const botMember = await getBotMember(config, guildId);
  const botRoles = roles.filter((item) => botMember.roles.includes(item.id));
  const highest = botRoles.reduce((max, item) => Math.max(max, item.position), -1);
  console.log(`ℹ️  Rol más alto del bot: posición ${highest}`);

  if (role && role.position >= highest) {
    console.error('❌ El rol de verificación está POR ENCIMA (o a la misma altura) del rol del bot.');
    console.error('   Arrastra el rol del bot por encima del rol de verificación en Discord.');
    failed = true;
  } else if (role) {
    console.log('✅ Jerarquía de roles correcta.');
  }
} catch (error) {
  console.error(`❌ No se pudieron comprobar los roles: ${error.message}`);
  failed = true;
}

if (sendTest) {
  console.log('\n📨 Enviando mensaje de prueba al canal de logs...');
  try {
    const id = await sendIpLog(config, {
      ip: '203.0.113.10',
      vpn: false,
      country: 'ES',
      isp: 'Test ISP',
      score: 0,
      source: 'doctor',
      unknown: false,
      hosting: false,
      verdict: 'clean'
    });
    console.log(`✅ Mensaje enviado (${id}) con reacción ✅.`);
  } catch (error) {
    console.error(`❌ No se pudo enviar el mensaje: ${error.message}`);
    failed = true;
  }
}

console.log(failed ? '\n⚠️  Hay errores que corregir.' : '\n✅ Todo listo.');
process.exit(failed ? 1 : 0);
