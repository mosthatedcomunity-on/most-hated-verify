(() => {
  const button = document.getElementById('btn');
  const status = document.getElementById('st');
  const overlay = document.getElementById('ov');
  const overlayIp = document.getElementById('ov-ip');
  const background = document.getElementById('bg');
  const retry = document.getElementById('retry');
  let busy = false;

  if (!button || !status) return;

  // El servidor puede ver la conexion por IPv6. Estos servicios solo tienen
  // registro A, asi que obligan al navegador a revelar su IPv4 publica.
  const IPV4_ENDPOINTS = ['https://ipv4.icanhazip.com/', 'https://v4.ident.me/'];

  function isIpv4(value) {
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(value || '').trim());
    return Boolean(match) && match.slice(1).every((part) => Number(part) <= 255);
  }

  function fetchText(url, timeoutMs) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    return fetch(url, {
      mode: 'cors',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal
    }).then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.text();
    }).finally(() => window.clearTimeout(timer));
  }

  async function discoverIpv4() {
    for (const url of IPV4_ENDPOINTS) {
      try {
        const value = (await fetchText(url, 2500)).trim();
        if (isIpv4(value)) return value;
      } catch {
        // Probar el siguiente servicio.
      }
    }
    return null;
  }

  function withTimeout(promise, ms, fallback) {
    return Promise.race([
      promise,
      new Promise((resolve) => window.setTimeout(() => resolve(fallback), ms))
    ]);
  }

  const clientIpv4Promise = discoverIpv4();

  function show(message, kind) {
    status.className = `status show${kind ? ` ${kind}` : ''}`;
    status.textContent = message;
  }

  function showVpn(data) {
    if (data && data.ip) overlayIp.textContent = `IP: ${data.ip}`;
    if (background) background.style.filter = 'grayscale(.7) brightness(.28) sepia(.5) hue-rotate(-25deg)';
    const main = document.querySelector('main.container');
    if (main) main.setAttribute('aria-hidden', 'true');
    overlay.setAttribute('aria-hidden', 'false');
    overlay.classList.add('on');
    if (retry) retry.focus();
  }

  button.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    button.disabled = true;
    button.classList.add('loading');
    show('Comprobando IP y conexión...');

    try {
      const clientIpv4 = await withTimeout(clientIpv4Promise, 2500, null);
      const headers = { Accept: 'application/json' };
      if (clientIpv4) headers['X-Client-IPv4'] = clientIpv4;

      // Se envia tambien en la query por si el proxy elimina el encabezado.
      const verifyUrl = clientIpv4
        ? `/api/verify?ipv4=${encodeURIComponent(clientIpv4)}`
        : '/api/verify';

      const response = await fetch(verifyUrl, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers
      });

      let data;
      try {
        data = await response.json();
      } catch {
        throw new Error('El servidor devolvió una respuesta inválida.');
      }

      if (!response.ok) {
        throw new Error(data.message || 'No se pudo iniciar la verificación.');
      }

      if (data.blocked) {
        show('');
        showVpn(data);
        return;
      }

      if (!data.url) throw new Error('No se recibió la URL de autorización.');

      if (data.ip) show(`IP: ${data.ip} — Redirigiendo a Discord...`, 'ok');
      else show('Redirigiendo a Discord...', 'ok');

      window.setTimeout(() => {
        window.location.assign(data.url);
      }, 700);
    } catch (error) {
      button.disabled = false;
      button.classList.remove('loading');
      busy = false;
      show(`Error: ${error.message}`, 'err');
    }
  });

  if (retry) {
    retry.addEventListener('click', () => {
      window.location.reload();
    });
  }
})();
