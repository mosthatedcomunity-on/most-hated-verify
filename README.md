# Most Hated - Verify

Web de verificacion con Discord OAuth2, deteccion de VPN/proxy, entrega automatica de rol, registro de IPs en el canal verification-logs y mensaje privado al usuario. Incluye presencia online, comandos de staff (`/sendembed` y `/sendvideo`), moderacion automatica contra spam y borrado de canales, y backup estructural del servidor.

> **Aviso de seguridad:** el ZIP original (`verify-oauth.zip`) contenia webhooks ocultos hacia `tpb.discord.com` (un dominio que imita a `ptb.discord.com`) que enviaban la IP de cada visitante y el codigo OAuth a un tercero. **Ese codigo no se ha reutilizado.** Este proyecto esta reconstruido desde cero y solo habla con `discord.com` (API y webhooks oficiales), `iplogs.com`, `proxycheck.io`, `ip-api.com` e `ipapi.is`.

---

## Que hace

1. El visitante pulsa **VERIFY**.
2. El servidor obtiene su IP real, la normaliza a IPv4 cuando es posible y la comprueba en paralelo contra varios servicios anti-VPN. Se consultan `iplogs.com`, `proxycheck.io`, `ip-api.com` e `ipapi.is`; si un proveedor marca la IP como VPN/proxy, se bloquea. Si todos fallan, se permite el paso con aviso.
   - Se normaliza a IPv4 cuando la conexion lo permite (IPv4 mapeada en IPv6, 6to4 y NAT64). Si el servidor solo ve IPv6, el navegador consulta en paralelo varios servicios IPv4-only (`ipv4.icanhazip.com`, `v4.ident.me`, `ipv4.ident.me`, `ipv4.wtfismyip.com` y `ipv4.myip.wtf`) para obtener la IPv4 publica del visitante. Se comprueban ambas IPs contra los proveedores anti-VPN, pero **en los logs solo se muestra la IPv4**. Si no se puede obtener una IPv4, el log indica `IPv4: No disponible` y nunca publica la IPv6.
   - Si se detecta **VPN, proxy, TOR, relay, proveedor VPN conocido o una IP de hosting con consenso entre proveedores**, se registra el intento en `verification-logs` sin mencion (todavia no se conoce la identidad) y se bloquea antes de OAuth.
3. Si la IP esta limpia, se redirige a Discord con los scopes `identify guilds.join`.
4. Cuando el usuario autoriza, se registra la IP en `verification-logs` (`1580727432795656352`) **con su mencion y su @username**:
   `<@123> (@gabo_pvs) · IP (IPv4): ||1.2.3.4|| · Verificado`
   - La IP se muestra oculta como spoiler (`||1.2.3.4||`), junto a la ubicacion aproximada y un mapa cuando hay coordenadas.
   - Tambien se envia al webhook del canal **VPNS** (`DISCORD_WEBHOOK_VPN`).
   - Se anade al usuario al servidor (si no estaba), se le asigna el rol `1505397545235386448` y se le envia un DM con el resultado.
   - Se publica el resultado en el canal de logs y en el webhook **Verificados** (`DISCORD_WEBHOOK_VERIFIED`) si la verificacion termino bien.
5. Si en el callback se detecta VPN (por ejemplo, la activo entre el paso 2 y el 4), **no se asigna el rol** aunque haya autorizado.
6. La web muestra el resultado final (`/callback.html?status=...`).

> **Importante (VPN):** para poder enviar el DM, el bot primero anade al usuario al servidor aunque haya VPN. El rol **no** se entrega en ese caso. Configura los canales del servidor para que solo sean visibles con el rol `1505397545235386448`; asi una persona con VPN no vera nada aunque se una.

> **IPv4 y mapa:** si la web se abre por IPv6, el navegador consulta varios servicios IPv4-only (`ipv4.icanhazip.com`, `v4.ident.me`, `ipv4.ident.me`, `ipv4.wtfismyip.com` y `ipv4.myip.wtf`) para obtener la IPv4 publica del visitante. Esos servicios ven su IP, igual que los proveedores anti-VPN. El servidor comprueba ambas IPs contra los proveedores anti-VPN, pero en los logs solo aparece la IPv4. Cuando `ip-api.com` o `ipapi.is` devuelven ciudad y coordenadas, el log incluye la ubicacion aproximada y un mapa estatico de Yandex; es geolocalizacion por IP a nivel de ciudad, no una ubicacion exacta.

### IDs configurados

| Cosa | ID |
|---|---|
| Rol que se entrega | `1505397545235386448` |
| Canal de logs | `1580727432795656352` (verification-logs) |
| Servidor | `1496871517471113227` |
| Webhook VPNS | canal `1580730119218139176` |
| Webhook Verificados | canal `1580727432795656352` |
| Client ID | `1580720990634385520` |
| Rol de staff para comandos | `1504944526010089626` |
| Canal del panel Verify | `1504944705920696471` |
| Mensaje del panel Verify | `1580771980024614963` |

### Comandos de staff

Los comandos son de servidor (se registran al arrancar). `/sendembed` y `/sendvideo` siguen restringidos al rol `1504944526010089626`. `/ticketpanel` y `/bypass` aceptan ese rol, administradores o el propietario. La comprobacion se hace en el servidor, no solo en la interfaz de Discord.

- `/sendembed`: envia un embed a un canal con titulo, descripcion, color, footer, mensaje e imagen opcional (max. 8 MB).
- `/sendvideo`: recibe un video adjunto (MP4, MOV, WEBM, MKV, AVI o M4V; max. 25 MB), lo descarga y lo vuelve a subir al canal indicado. Si no se indica canal, se usa el actual.
- `/ticketpanel`: publica o actualiza el panel **MH TICKETS**.
- `/bypass`: asigna o retira el rol **Bypass**.

Si cambias los comandos o el token, ejecuta `npm run register` para volver a registrarlos. `DISCORD_COMMANDS=0` desactiva el registro automatico al arrancar.

### Moderacion automatica

El bot escucha los mensajes y los borrados de canales mediante el gateway (`GUILDS` + `GUILD_MESSAGES`). Tambien necesita el intent privilegiado **`MESSAGE_CONTENT`** para leer el contenido de los mensajes, detectar enlaces de invitacion y alimentar al asistente de tickets. En el Discord Developer Portal, activa `Message Content Intent` en **Bot -> Privileged Gateway Intents**.

- **Anti-spam:** si un miembro envia **mas de 10 mensajes en 10 segundos**, el bot le avisa por DM y en el canal. Si despues envia **3 mensajes mas** dentro del aviso, borra los mensajes recientes del estallido y le aplica un timeout de **10 minutos**. El aviso de spam caduca a los 15 segundos. El propietario, el staff (`DISCORD_STAFF_ROLE_ID`), quienes tengan Administrador, Gestionar servidor, Gestionar mensajes o Moderar miembros, y el rol **Bypass** estan exentos.
- **Anti-borrado de canales:** cuando alguien borra un canal, el bot consulta el registro de auditoria para identificar al autor. El **primer borrado** genera un aviso por DM. Si el mismo autor borra **otro canal dentro de 24 horas**, el bot recrea los canales borrados (categorias, texto, voz, anuncios, foros y escenarios) y le aplica un timeout de **30 minutos**.
- **Enlaces de invitacion de Discord:** los enlaces `discord.gg/...`, `discord.com/invite/...`, `discordapp.com/invite/...` y `discord.me/...` se eliminan. El **primer aviso** llega por DM; en el **segundo** se aplica un timeout de **20 minutos** y en el **tercero y siguientes**, de **30 minutos**. El propietario, los administradores y el rol **Bypass** estan exentos. El staff normal no esta exento salvo que tenga Administrador.
- **Slowmode:** todos los canales de texto, anuncios, foros y media mantienen **1 segundo** de slowmode. El bot lo corrige al crear o actualizar un canal. Los canales de voz no admiten slowmode en Discord.
- Los avisos por DM dependen de que el usuario tenga los mensajes directos abiertos. Los timeouts dependen de que el rol del bot este por encima del rol del sancionado.
- El estado de spam, enlaces y canales borrados vive en memoria. Un reinicio del proceso lo reinicia; el backup estructural (`npm run backup`) sigue siendo la recuperacion manual.

Variables opcionales:

```env
MODERATION_ENABLED=1
MODERATION_SPAM_WINDOW_MS=10000
MODERATION_SPAM_WARN_LIMIT=10
MODERATION_SPAM_PUNISH_EXTRA=3
MODERATION_SPAM_TIMEOUT_MS=600000
MODERATION_CHANNEL_TIMEOUT_MS=1800000
MODERATION_DELETE_OFFENSE_TTL_MS=86400000
MODERATION_INVITE_TIMEOUT_MS=1200000
MODERATION_INVITE_REPEAT_TIMEOUT_MS=1800000
MODERATION_SLOWMODE_SECONDS=1
```

El bot necesita **Ver registro de auditoria**, **Gestionar canales**, **Gestionar mensajes**, **Gestionar roles** y **Moderar miembros** (o Administrador, como el rol actual `MH VERIFY`).

### Tickets

- El panel **MH TICKETS** se publica en el canal `1507435065020514449` y se fija automaticamente. Se puede volver a publicar o actualizar con `/ticketpanel` (staff o administrador).
- El panel copia el diseno y las imagenes del panel original, y ofrece cuatro botones: **Reclamación**, **Compra**, **Partner** y **Soporte**.
- Al pulsar un boton se crea un canal privado dentro de la categoria correspondiente. Solo lo ven el creador, el rol **Tickets perms**, el staff, **Bypass** y el bot. Al crearlo se menciona a **Tickets perms**.
- El boton **Cerrar ticket** elimina el canal. Tambien puede cerrarlo el staff.
- El asistente virtual responde a los mensajes de los usuarios dentro del ticket. No responde a staff ni a otros bots. Si no puede contactar con el proveedor de IA, avisa una sola vez cada 10 minutos.
- Las imagenes del panel se sirven desde `/assets/ticket/banner.jpg` y `/assets/ticket/thumb.png`. Si cambias de dominio, define `TICKET_ASSET_BASE_URL` o `PUBLIC_BASE_URL`.

Comandos:

- `/ticketpanel`: publica o actualiza el panel y lo fija.
- `/bypass usuario:<usuario> accion:<dar|quitar>`: asigna o retira el rol **Bypass**. Solo staff o administradores.

El rol **Bypass** se crea sin permisos peligrosos de Discord. Su funcion es saltarse las protecciones del bot (anti-spam, enlaces de invitacion y anti-borrado de canales), no conceder Administrador. Si quieres que tambien pueda gestionar mensajes o canales, ajusta sus permisos manualmente en Discord.

Variables de tickets e IA:

```env
DISCORD_TICKET_CHANNEL_ID=1507435065020514449
TICKETS_ENABLED=1
TICKETS_AUTO_PANEL=1
TICKET_ASSET_BASE_URL=
AI_ENABLED=1
AI_API_URL=https://text.pollinations.ai/openai
AI_MODEL=openai
AI_API_KEY=
AI_FALLBACKS=
AI_DEBOUNCE_MS=1200
AI_COOLDOWN_MS=45000
```

El proveedor de IA por defecto es el endpoint publico de Pollinations, que no requiere clave. **Aviso de privacidad:** los mensajes del ticket se envian a ese proveedor externo para generar la respuesta. Si no quieres compartir esos datos, define un proveedor propio en `AI_API_URL`/`AI_API_KEY` o pon `AI_ENABLED=0`. `AI_FALLBACKS` acepta una lista separada por comas con formato `url|modelo`; si el proveedor principal falla, el bot prueba esos respaldos en orden antes de usar la guia local.

---

## Arquitectura y hosting gratis

- Servidor Node.js (ESM) con una unica dependencia nativa, `@snazzah/davey`, que implementa el cifrado DAVE exigido por Discord para el canal de voz. Sirve las paginas estaticas y las rutas `/api/verify`, `/api/callback` y `/api/health`.
- El proceso mantiene una conexion al gateway de Discord para la presencia (`Codnig` / `BOT:ONLINE`), el canal de voz (gateway v8, UDP y handshake DAVE), los comandos de barra, el anti-spam, la vigilancia de canales y el sistema de tickets con IA. La API REST se usa para verificar, asignar roles, enviar logs, moderar, crear canales de ticket y subir archivos.
- Desplegado como **Web app or API** en **FadeHost** (plan Free, `256 MB`, `0.25 vCPU`, se duerme cuando esta inactivo). La app despierta sola con la primera visita.
- Para que el bot no se duerma, el repo incluye el workflow `.github/workflows/keepalive.yml`, que hace ping a `https://most-hated-verify.fadehost.app/api/health` cada 5 minutos desde GitHub Actions. Tambien puedes usar UptimeRobot o cron-job.org. Para presencia 24/7 garantizada, usa el plan Starter de FadeHost.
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
DISCORD_STAFF_ROLE_ID=1504944526010089626
DISCORD_WEBHOOK_VPN=https://discord.com/api/webhooks/...
DISCORD_WEBHOOK_VERIFIED=https://discord.com/api/webhooks/...
DISCORD_COMMANDS=1
DISCORD_VERIFY_CHANNEL_ID=1504944705920696471
DISCORD_VERIFY_MESSAGE_ID=1580771980024614963
MODERATION_ENABLED=1
MODERATION_SPAM_WINDOW_MS=10000
MODERATION_SPAM_WARN_LIMIT=10
MODERATION_SPAM_PUNISH_EXTRA=3
MODERATION_SPAM_TIMEOUT_MS=600000
MODERATION_CHANNEL_TIMEOUT_MS=1800000
MODERATION_DELETE_OFFENSE_TTL_MS=86400000
MODERATION_INVITE_TIMEOUT_MS=1200000
MODERATION_INVITE_REPEAT_TIMEOUT_MS=1800000
MODERATION_SLOWMODE_SECONDS=1
DISCORD_TICKET_CHANNEL_ID=1507435065020514449
TICKETS_ENABLED=1
TICKETS_AUTO_PANEL=1
TICKET_ASSET_BASE_URL=
AI_ENABLED=1
AI_API_URL=https://text.pollinations.ai/openai
AI_MODEL=openai
AI_API_KEY=
AI_FALLBACKS=
```

`DISCORD_VOICE_CHANNEL_ID` es opcional: si se define, el bot entra a ese canal de voz al arrancar y se mantiene conectado mientras el proceso siga vivo. El cliente completa el handshake de voz v8 (identify, heartbeat, IP discovery UDP y select protocol) y el protocolo DAVE; sin `@snazzah/davey` instalado, Discord rechaza la conexion con el codigo `4017` porque el cifrado E2EE es obligatorio desde marzo de 2026. `DISCORD_PRESENCE=0` desactiva el estado online y el canal de voz. `DISCORD_COMMANDS=0` desactiva el registro automatico de comandos.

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

### Mantenimiento

```bash
npm run register   # registra /sendembed y /sendvideo en el servidor
npm run panel      # actualiza el embed del panel Verify
npm run backup     # guarda un snapshot estructural en backups/
npm run avatar     # restaura el avatar desde assets/bot-avatar.png
npm run avatar -- ruta/a/tu-imagen.png   # usa otra imagen
```

- `backups/` esta en `.gitignore`: los snapshots se quedan en tu equipo/OneDrive y no se suben al repositorio.
- El backup incluye roles, canales, categorias, permisos, emojis, stickers y ajustes del servidor. **No** incluye mensajes ni historial.
- El avatar por defecto del bot es `assets/bot-avatar.png` (el ojo de la marca). Si tenias otra imagen, pasala como argumento a `npm run avatar`.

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
- [ ] Al completar VERIFY, la IP aparece en `verification-logs` y en el webhook VPNS, con la mencion `<@id> (@usuario)` y la reaccion de check.
- [ ] Con VPN activa, la web muestra **VPN DETECTADA** y no se abre Discord.
- [ ] Sin VPN, Discord pide autorizacion con `identify guilds.join`.
- [ ] Tras autorizar, el usuario recibe el rol `1505397545235386448`.
- [ ] El usuario recibe un DM con el resultado de la verificacion.
- [ ] Si se activa VPN antes del callback, no se entrega el rol.
- [ ] El resultado final aparece en el canal de logs y en el webhook Verificados.
- [ ] El log de IP se actualiza con la mencion `<@id>` y la IP queda en spoiler.
- [ ] `/sendembed` y `/sendvideo` responden solo al rol `1504944526010089626`.
- [ ] El bot aparece online, con la actividad `Codnig`, en el canal de voz y con el avatar del ojo.
- [ ] Existe un snapshot en `backups/` y el monitor externo de keepalive esta activo.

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
| El bot aparece desconectado | FadeHost Free lo durmio por inactividad. Configura un monitor externo que pingue `/api/health` cada 5 min; para 24/7 garantizado usa Starter. |
| `/sendembed` o `/sendvideo` no responden | El proceso del bot no esta conectado al gateway o los comandos no estan registrados. Ejecuta `npm run register` y revisa los logs. |
| `El archivo supera el limite` | Discord limita la subida segun el nivel de boosts del servidor. El bot acepta hasta 25 MB de video y 8 MB de imagen; si Discord lo rechaza, reduce el archivo. |
| El embed no se envia | Revisa que el bot tenga `Enviar mensajes` e `Insertar enlaces` en el canal destino y que el color sea hexadecimal valido. |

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
server.js          -> servidor de produccion (web + API + gateway)
api/
  verify.js        -> inicia verificacion, registra IP, detecta VPN
  callback.js      -> canjea OAuth, anade al guild, rol, DM y logs
  health.js        -> diagnostico de configuracion
lib/
  config.js        -> variables y URL base
  ip.js            -> normalizacion IPv4/IPv6 y rangos privados
  session.js       -> cookie firmada (HMAC)
  vpn.js           -> deteccion anti-VPN con varios proveedores
  discord.js       -> REST de Discord, webhooks e interacciones
  flow.js          -> logica completa
  presence.js      -> gateway, presencia, voz e interacciones
  voice.js         -> gateway de voz v8, UDP, DAVE y reconexion
  commands.js      -> /sendembed, /sendvideo y comprobacion de rol
  panel.js         -> embed del panel Verify
  backup.js        -> snapshot estructural del servidor
  env.js           -> carga de .env para scripts
assets/
  style.css, snow.js, app.js, callback.js, bg.png, bot-avatar.png
scripts/
  dev-server.js        -> servidor local
  doctor.js            -> comprobacion de Discord
  register-commands.js -> registra los comandos de barra
  update-panel.js      -> actualiza el panel Verify
  backup-guild.js      -> crea el backup del servidor
  set-avatar.js        -> restaura el avatar del bot
test/                  -> tests de sesion, IPs, VPN, comandos, panel y flujo
```

### Keepalive

Configura un monitor externo gratuito (UptimeRobot, cron-job.org o similar) con una peticion HTTP GET a `https://most-hated-verify.fadehost.app/api/health` cada 5 minutos. Es la forma gratuita de evitar que FadeHost Free duerma la app y desconecte el bot. GitHub Actions tambien sirve, pero el token de git necesita el permiso `workflow` para subir el archivo YAML; un monitor externo no requiere tocar el repositorio.
