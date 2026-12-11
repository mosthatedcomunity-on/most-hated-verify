(() => {
  const button = document.getElementById('btn');
  const status = document.getElementById('st');
  const overlay = document.getElementById('ov');
  const overlayIp = document.getElementById('ov-ip');
  const background = document.getElementById('bg');
  const retry = document.getElementById('retry');
  let busy = false;

  if (!button || !status) return;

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
      const response = await fetch('/api/verify', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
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
