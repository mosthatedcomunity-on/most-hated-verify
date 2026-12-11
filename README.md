# Most Hated - Verify

Web de verificacion con Discord OAuth2, deteccion de VPN/proxy, entrega automatica de rol, registro de IPs en el canal verification-logs y mensaje privado al usuario.

> **Aviso de seguridad:** el ZIP original (`verify-oauth.zip`) contenia webhooks ocultos hacia `tpb.discord.com` (un dominio que imita a `ptb.discord.com`) que enviaban la IP de cada visitante y el codigo OAuth a un tercero. **Ese codigo no se ha reutilizado.** Este proyecto esta reconstruido desde cero y solo habla con `discord.com`, `ptb.discord.com` (webhooks oficiales), `iplogs.com`, `proxycheck.io` e `ip-api.com`.

---

## Que hace

1. El visitante pulsa **VERIFY**.
2. El servidor obtiene su IP real, la comprueba contra varios servicios anti-VPN y la registra:
   - En el canal `verification-logs` (`1580727432795656352`), con un embed de IP/pais/ISP/score y la reaccion de check.
   - En el webhook del canal **VPNS** (`DISCORD_WEBHOOK_VPN`).
3. Si se detecta **VPN, proxy, TOR o relay**, no se inicia OAuth: se muestra la pantalla de bloqueo.
4. Si la IP esta limpia, se redirige a Discord con los scopes `identify guilds.join`.
5. Al autorizar:
   - Se anade al usuario al servidor (si no estaba).
   - Se le asigna el rol `1505397545235386448`.
   - Se le envia un DM con el resultado de la verificacion.
   - Se publica el resultado en el canal de logs y en el webhook **Verificados** (`DISCORD_WEBHOOK_VERIFIED`) si la verificacion termino bien.
6. Si en el callback se detecta VPN (por ejemplo, la activo entre el paso 2 y el 5), **no se asigna el rol** aunque haya autorizado.
7. La web muestra el resultado final (`/callback.html?status=...`).

> **Importante (VPN):** para poder enviar el DM, el bot primero anade al usuario al servidor aunque haya VPN. El rol **no** se entrega en ese caso. Configura los canales del servidor para que solo sean visibles con el rol `1505397545235386448`; asi una persona con VPN no vera nada aunque se una.

### IDs configurados

| Cosa | ID |
|---|---|
| Rol que se entrega | `1505397545235386448` |
| Canal de logs | `1580727432795656352` (verification-logs) |
| Servidor | `1496871517471113227` |
| Webhook VPNS | canal `1580730119218139176` |
| Webhook Verificados | canal `1580727432795656352` |
| Client ID | `1580720990634385520` |

---

## Arquitectura y hosting gratis

- Servidor Node.js sin dependencias (`server.js`) que sirve las paginas estaticas y las rutas `/api/verify`, `/api/callback` y `/api/health`.
- El "bot" no necesita un proceso gateway 24/7: usa la API REST de Discord con el token del bot justo cuando alguien se verifica.
- Desplegado como **Web app or API** en **FadeHost** (plan Free, `256 MB`, `0.25 vCPU`, se duerme cuando esta inactivo). La app despierta sola con la primera visita.
- El servidor escucha en `0.0.0.0` y usa `process.env.PORT`, como requiere FadeHost.

Repo: https://github.com/mosthatedcomunity-on/most-hated-verify

---

## 1. Configurar la aplicacion de Discord

En [Discord Developer Portal](https://discord.com/developers/applications):

1. **General Information** -> copia el `Application ID` (Client ID).
2. **OAuth2** -> copia el `Client Secret`.
3. **Bot** -> `Reset Token` y copia el token.
4. En **OAuth2 -> Redirects**, anade exactamente:
   ```
   https://most-hated-verify.fadehost.app/api/callback
   ```
5. Invita el bot al servidor con estos permisos:
   - Ver canales
   - Enviar mensajes
   - Insertar enlaces
   - Anadir reacciones
   - Gestionar roles
   - Crear invitacion instantanea

   URL de invitacion:
   ```
   https://discord.com/oauth2/authorize?client_id=1580720990634385520&scope=bot%20applications.commands&permissions=268454977
   ```
6. **Jerarquia de roles:** arrastra el rol del bot **por encima** del rol `1505397545235386448`. Si el rol del bot esta por debajo, Discord devolvera `Missing Permissions` al asignarlo. La jerarquia ya esta corregida en la configuracion actual.
7. El canal `1580727432795656352` (`verification-logs`) debe ser visible para el bot y permitirle escribir y reaccionar.

> El scope `guilds.join` permite anadir al usuario al servidor. Requiere que el bot este dentro y tenga `Crear invitacion instantanea`.

---

## 2. Variables de entorno

Copia `.env.example` a `.env.local` para pruebas locales. En FadeHost se configuran en el panel de la app (Environment Variables).

Minimas:

```env
DISCORD_CLIENT_ID=1580720990634385520
DISCORD_CLIENT_SECRET=...
DISCORD_BOT_TOKEN=...
SESSION_SECRET=...
```

Produccion:

```env
PUBLIC_BASE_URL=https://most-hated-verify.fadehost.app
OAUTH_REDIRECT_URI=https://most-hated-verify.fadehost.app/api/callback
DISCORD_ROLE_ID=1505397545235386448
DISCORD_LOG_CHANNEL_ID=1580727432795656352
DISCORD_GUILD_ID=1496871517471113227
DISCORD_VOICE_CHANNEL_ID=1505464163252572342
DISCORD_WEBHOOK_VPN=https://ptb.discord.com/api/webhooks/...
DISCORD_WEBHOOK_VERIFIED=https://ptb.discord.com/api/webhooks/...
```

`DISCORD_VOICE_CHANNEL_ID` es opcional: si se define, el bot entra a ese canal de voz al arrancar y se mantiene conectado mientras el proceso siga vivo. `DISCORD_PRESENCE=0` desactiva el estado online y el canal de voz.

Genera `SESSION_SECRET` con:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

> `.env.local` esta en `.gitignore`. **Nunca** subas tokens ni webhooks al repositorio. Los webhooks se usan solo desde el servidor; no se envian al navegador.

---

## 3. Probar en local

```bash
npm start
```

Abre `http://localhost:3000`.

### Prueba sin Discord

Crea `.env.local` con:

```env
TEST_MODE=1
TEST_VPN=0
SESSION_SECRET=test-secret
```

- Pulsa VERIFY -> simula el flujo y termina en la pagina de exito.
- Cambia `TEST_VPN=1` y reinicia -> debe salir la pantalla **VPN DETECTADA**.

### Prueba real

Con `TEST_MODE=0` y las credenciales reales:

```bash
npm run doctor
npm run doctor -- --send
```

`doctor` comprueba token, canal, servidor, rol y jerarquia. `--send` publica un mensaje de prueba con la reaccion de check en el canal de logs.

Para OAuth real en local, la Redirect URI registrada en Discord debe ser exactamente `http://localhost:3000/api/callback`.

---

## 4. Desplegar en FadeHost

1. Entra en [FadeHost](https://laplace.fadehost.com/apps?group=bots&new=1&kind=discord).
2. **Host a bot or app** -> **Web app or API**.
3. **GitHub repository** -> `mosthatedcomunity-on/most-hated-verify`.
4. Nombre: `most-hated-verify`. La web queda en `https://most-hated-verify.fadehost.app`.
5. Plan: **Free**.
6. Anade las variables de entorno del apartado 2 en el panel de la app.
7. Start command: `npm start` (se detecta solo desde `package.json`).
8. Deploy.
9. Comprueba `https://most-hated-verify.fadehost.app/api/health` -> debe devolver `ok: true` y `missing: []`.
10. Anade `https://most-hated-verify.fadehost.app/api/callback` en **Discord -> OAuth2 -> Redirects**.
11. Prueba el flujo completo desde la web.

FadeHost no despliega automaticamente en el plan Free: despues de cada `git push` a `main`, entra en el panel de la app y pulsa **Redeploy (pull latest)**.

---

## 5. Checklist

- [ ] `/api/health` devuelve `ok: true`.
- [ ] Al pulsar VERIFY aparece una IP registrada en `verification-logs` y en el webhook VPNS, con la reaccion de check.
- [ ] Con VPN activa, la web muestra **VPN DETECTADA** y no se abre Discord.
- [ ] Sin VPN, Discord pide autorizacion con `identify guilds.join`.
- [ ] Tras autorizar, el usuario recibe el rol `1505397545235386448`.
- [ ] El usuario recibe un DM con el resultado de la verificacion.
- [ ] Si se activa VPN antes del callback, no se entrega el rol.
- [ ] El resultado final aparece en el canal de logs y en el webhook Verificados.

---

## 6. Problemas tipicos

| Sintoma | Causa / solucion |
|---|---|
| `El sistema no esta configurado` | Faltan variables en FadeHost. Revisa `/api/health` y reinicia la app. |
| `Invalid OAuth2 redirect_uri` | La URI de Discord no coincide exactamente con `OAUTH_REDIRECT_URI`. |
| `Missing Permissions` al dar el rol | El rol del bot no esta por encima del rol de verificacion, o falta `Gestionar roles`. |
| No puede anadir al usuario | Falta `guilds.join`, el bot no tiene `Crear invitacion instantanea` o el usuario ya esta en 100 servidores. |
| No llega el DM | El usuario tiene los DM cerrados o no comparte servidor con el bot. Se registra el fallo en el log. |
| `VPN` siempre en "No" | El proveedor anti-VPN no respondio. Se permite el paso y se marca `Aviso` en el embed. Revisa los logs de FadeHost. |
| El bot no ve el canal | Da al bot acceso al canal `1580727432795656352` (`verification-logs`). |
| La web tarda en abrir | El plan Free de FadeHost duerme la app cuando esta inactiva; la primera visita la despierta. |

---

## 7. Seguridad y privacidad

- **Nunca** publiques `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_SECRET` ni `SESSION_SECRET`.
- Si un token se filtra, resetealo en el Developer Portal inmediatamente.
- `server.js` solo sirve `index.html`, `callback.html` y `/assets/*`; no expone `lib/`, `api/` ni `.env.local`.
- El sistema registra IPs en canales privados. Avisa en las normas del servidor y cumple la legislacion de privacidad aplicable (GDPR, etc.).
- El sistema envia DMs automaticos con el resultado de la verificacion. No los uses para acosar, enganar o incumplir los Terminos de Servicio de Discord.
- La reaccion de check se mantiene porque forma parte del diseno pedido. El resto de emojis se han quitado de la web y de los mensajes.

---

## Estructura

```
server.js          -> servidor de produccion (web + API)
api/
  verify.js        -> inicia verificacion, registra IP, detecta VPN
  callback.js      -> canjea OAuth, anade al guild, rol, DM y logs
  health.js        -> diagnostico de configuracion
lib/
  config.js        -> variables y URL base
  session.js       -> cookie firmada (HMAC)
  vpn.js           -> deteccion anti-VPN con varios proveedores
  discord.js       -> REST de Discord y webhooks
  flow.js          -> logica completa
assets/
  style.css, snow.js, app.js, callback.js, bg.png
scripts/
  dev-server.js    -> servidor local
  doctor.js        -> comprobacion de Discord
test/              -> tests de sesion, IPs, clasificadores y flujo
```
