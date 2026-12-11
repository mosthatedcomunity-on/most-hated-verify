# Most Hated — Verify

Web de verificación con Discord OAuth2, detección de VPN/proxy, entrega automática de rol, registro de IPs en un canal y mensaje privado al usuario.

> **Importante:** el ZIP original que compartiste (`verify-oauth.zip`) contiene webhooks ocultos hacia `https://tpb.discord.com/api/webhooks/...` (no es el dominio oficial de Discord). Ese código enviaba la IP de cada visitante y el `code` de OAuth a un tercero. **No lo uses.** Este proyecto está reconstruido desde cero y no envía nada a esos webhooks.

---

## Qué hace

1. El visitante pulsa **VERIFY**.
2. El servidor obtiene su IP real, la comprueba contra varios servicios anti-VPN y la registra en el canal `1580727487661342810`:
   - Mensaje con el texto **`blacklisteado`**.
   - Embed con IP, país, ISP, score y resultado.
   - Reacción **✅** (white check mark).
3. Si se detecta **VPN, proxy, TOR o relay**, no se inicia OAuth: se muestra una pantalla de bloqueo.
4. Si la IP está limpia, se redirige a Discord con los scopes `identify guilds.join`.
5. Al autorizar:
   - Se añade al usuario al servidor (si no estaba).
   - Se le asigna el rol `1505397545235386448`.
   - Se le envía un DM: **“Estás blacklisteado del server.”**
   - Se publica un log final en el mismo canal.
6. Si en el callback se detecta VPN (por ejemplo, la activó entre el paso 2 y el 5), **no se asigna el rol** aunque haya autorizado.
7. La web muestra el resultado final (`/callback.html?status=...`).

> **Importante (VPN):** para poder enviar el DM, el bot primero añade al usuario al servidor aunque haya VPN. El rol **no** se entrega en ese caso. Por eso, configura los canales del servidor para que solo sean visibles con el rol `1505397545235386448`; así una persona con VPN no verá nada aunque se una.

### IDs ya configurados

| Cosa | ID |
|---|---|
| Rol que se entrega | `1505397545235386448` |
| Canal de logs | `1580727487661342810` |
| Client ID (por defecto) | `1580720990634385520` |

El servidor (guild) se deduce automáticamente del canal de logs. También puedes fijarlo con `DISCORD_GUILD_ID`.

---

## Arquitectura y hosting gratis

- **Frontend estático** (`index.html`, `callback.html`, `assets/`) + **funciones serverless** (`/api/verify`, `/api/callback`).
- El “bot” no necesita un proceso 24/7: usa la **API REST de Discord** con el token del bot justo cuando alguien se verifica. Por eso puede vivir gratis en **Vercel Hobby** (funciones serverless), sin mantener un bot conectado por gateway.
- Si más adelante quieres que el bot aparezca “en línea” 24/7 o tenga comandos slash, se puede añadir un worker aparte; para este flujo no hace falta.

Todo el proyecto usa **Node.js 20+** y **cero dependencias**.

---

## 1. Crear/configurar la aplicación de Discord

En [Discord Developer Portal](https://discord.com/developers/applications):

1. Selecciona tu aplicación (o crea una).
2. **General Information** → copia `Application ID` (Client ID).
3. **OAuth2** → copia `Client Secret`.
4. **Bot** → `Reset Token` y copia el token.
5. En **OAuth2 → Redirects**, añade exactamente:
   ```
   https://TU-DOMINIO.vercel.app/api/callback
   ```
   (Para local: `http://localhost:3000/api/callback`, si Discord te lo permite; si no, usa un túnel HTTPS.)
6. Invita el bot al servidor con estos permisos:
   - Ver canales
   - Enviar mensajes
   - Insertar enlaces
   - Añadir reacciones
   - Gestionar roles
   - Crear invitación instantánea

   URL de invitación (sustituye el Client ID si hace falta):
   ```
   https://discord.com/oauth2/authorize?client_id=1580720990634385520&scope=bot%20applications.commands&permissions=268454977
   ```
7. **Jerarquía de roles:** arrastra el rol del bot **por encima** del rol `1505397545235386448`. Si el rol del bot está por debajo, Discord devolverá `Missing Permissions` al asignarlo.
8. El canal `1580727487661342810` debe ser visible para el bot y permitirle escribir y reaccionar.

> El scope `guilds.join` permite añadir al usuario al servidor. Requiere que el bot esté dentro y tenga `Crear invitación instantánea`.

---

## 2. Configurar variables de entorno

Copia `.env.example` a `.env.local` y rellena como mínimo:

```env
DISCORD_CLIENT_ID=1580720990634385520
DISCORD_CLIENT_SECRET=...
DISCORD_BOT_TOKEN=...
SESSION_SECRET=...
```

`SESSION_SECRET` debe ser una cadena aleatoria larga, por ejemplo:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

En producción, fija también:

```env
PUBLIC_BASE_URL=https://tu-dominio.vercel.app
OAUTH_REDIRECT_URI=https://tu-dominio.vercel.app/api/callback
```

> `.env.local` está en `.gitignore` y en `.vercelignore`. **Nunca** subas tokens al repositorio.

---

## 3. Probar en local

```bash
npm run dev
```

Abre `http://localhost:3000`.

### Prueba sin Discord (recomendado primero)

Crea `.env.local` con:

```env
TEST_MODE=1
TEST_VPN=0
SESSION_SECRET=test-secret
```

- Pulsa VERIFY → simula el flujo y termina en la página de éxito.
- Cambia `TEST_VPN=1` y reinicia → debe salir la pantalla **VPN DETECTADA**.

### Prueba real

Con `TEST_MODE=0` y las credenciales reales:

```bash
npm run doctor
npm run doctor -- --send
```

`doctor` comprueba token, canal, servidor, rol y jerarquía. `--send` publica un mensaje de prueba con ✅ en el canal de logs.

Para OAuth real en local necesitas que la Redirect URI registrada en Discord sea exactamente `http://localhost:3000/api/callback` (o un túnel HTTPS).

---

## 4. Subir a GitHub

```bash
git init
git add .
git commit -m "Most Hated verify"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/most-hated-verify.git
git push -u origin main
```

No subas `.env.local`. Si ya lo añadiste por error, elimínalo del historial y **rota el token del bot y el client secret**.

---

## 5. Desplegar gratis en Vercel

### Opción A — Dashboard (recomendada)

1. Entra en [vercel.com](https://vercel.com) y conecta tu GitHub.
2. **Add New → Project → Import** el repositorio.
3. Framework Preset: **Other**. Build Command: vacío. Output Directory: `.` (o déjalo por defecto).
4. En **Environment Variables**, añade todas las variables de `.env.example` con sus valores reales (al menos `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `SESSION_SECRET` y `PUBLIC_BASE_URL`).
5. Deploy.
6. Copia la URL final (`https://algo.vercel.app`) y añade `https://algo.vercel.app/api/callback` en **Discord → OAuth2 → Redirects**.
7. Si cambias variables de entorno, haz **Redeploy**.

### Opción B — CLI

```bash
npx vercel login
npx vercel --prod
npx vercel env add DISCORD_CLIENT_SECRET
npx vercel env add DISCORD_BOT_TOKEN
npx vercel env add SESSION_SECRET
npx vercel --prod
```

La primera vez te pedirá vincular el proyecto. Después, `vercel --prod` te da el link.

---

## 6. Checklist de prueba

- [ ] `GET /api/health` devuelve `ok: true` y `missing: []`.
- [ ] Al pulsar VERIFY aparece un mensaje en el canal de logs con `blacklisteado` y reacción ✅.
- [ ] Con VPN activa, la web muestra **VPN DETECTADA** y no se abre Discord.
- [ ] Sin VPN, Discord pide autorización con `identify guilds.join`.
- [ ] Tras autorizar, el usuario recibe el rol `1505397545235386448`.
- [ ] El usuario recibe el DM **“Estás blacklisteado del server.”**
- [ ] Si se activa VPN antes del callback, no se entrega el rol.
- [ ] El log final aparece en el canal con el usuario, IP y estado.

---

## 7. Problemas típicos

| Síntoma | Causa / solución |
|---|---|
| `El sistema no está configurado` | Faltan variables en Vercel. Revisa `/api/health` y haz Redeploy. |
| `Invalid OAuth2 redirect_uri` | La URI de Discord no coincide exactamente con `OAUTH_REDIRECT_URI`. |
| `Missing Permissions` al dar el rol | El rol del bot no está por encima del rol de verificación, o falta `Gestionar roles`. |
| No puede añadir al usuario | Falta `guilds.join` en el scope, el bot no tiene `Crear invitación instantánea` o el usuario ya está en 100 servidores. |
| No llega el DM | El usuario tiene los DM cerrados o no comparte servidor con el bot. Se registra el fallo en el log. |
| `VPN` siempre en “No” | El proveedor anti-VPN no respondió. Se permite el paso y se marca `Aviso` en el embed. Revisa los logs de Vercel. |
| El bot no ve el canal | Da al bot acceso al canal `1580727487661342810`. |
| La web carga pero `/api/verify` da 500 | Revisa los logs de Functions en Vercel; suele ser una variable mal escrita. |

---

## 8. Seguridad y privacidad

- **Nunca** publiques `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_SECRET` ni `SESSION_SECRET`.
- Si un token se filtra, resetéalo en el Developer Portal inmediatamente.
- El sistema registra IPs en un canal privado. Avisa en las normas del servidor y cumple la legislación de privacidad aplicable (GDPR, etc.).
- El DM de “blacklisteado” es parte de la temática del servidor; no lo uses para acosar, engañar o incumplir los Términos de Servicio de Discord.
- El código no ejecuta JavaScript de terceros ni carga webhooks externos. Solo llama a:
  - `discord.com/api`
  - `iplogs.com`
  - `proxycheck.io`
  - `ip-api.com`

---

## Estructura

```
api/
  verify.js        → inicia verificación, registra IP, detecta VPN
  callback.js      → canjea OAuth, añade al guild, rol, DM y log final
  health.js        → diagnóstico de configuración
lib/
  config.js        → variables y URL base
  session.js       → cookie firmada (HMAC)
  vpn.js           → detección anti-VPN con varios proveedores
  discord.js       → REST de Discord
  flow.js          → lógica completa
assets/
  style.css, snow.js, app.js, callback.js, bg.png
scripts/
  dev-server.js    → servidor local sin dependencias
  doctor.js        → comprobación de Discord
test/              → tests de sesión, IPs y clasificadores
```
