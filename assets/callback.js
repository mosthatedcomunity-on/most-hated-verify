(() => {
  const params = new URLSearchParams(window.location.search);
  const status = params.get('status') || 'error';

  const states = {
    success: {
      icon: '✅',
      title: 'VERIFICADO',
      text: 'Tu autorización se completó. El bot te ha enviado un mensaje privado.',
      tone: 'green'
    },
    vpn: {
      icon: '⛔',
      title: 'VPN DETECTADA',
      text: 'No se asignó el rol porque se detectó una VPN, proxy o TOR. Desactívala y vuelve a intentarlo.',
      tone: 'red'
    },
    role_error: {
      icon: '⚠️',
      title: 'ROL NO ASIGNADO',
      text: 'La autorización se completó, pero el bot no pudo darte el rol. Avisa al staff del servidor.',
      tone: 'amber'
    },
    cancelled: {
      icon: '✖️',
      title: 'CANCELADO',
      text: 'Has cancelado la autorización de Discord. No se ha verificado nada.',
      tone: 'red'
    },
    config: {
      icon: '🛠️',
      title: 'SISTEMA NO CONFIGURADO',
      text: 'El staff todavía tiene que terminar de configurar la verificación.',
      tone: 'amber'
    },
    error: {
      icon: '⚠️',
      title: 'ERROR',
      text: 'No se pudo completar la verificación. Vuelve a intentarlo desde el inicio.',
      tone: 'red'
    }
  };

  const state = states[status] || states.error;
  const icon = document.getElementById('icon');
  const title = document.getElementById('title');
  const text = document.getElementById('text');

  icon.textContent = state.icon;
  icon.classList.add(state.tone);
  title.textContent = state.title;
  title.classList.add(state.tone);
  text.textContent = state.text;
  document.title = `Most Hated — ${state.title}`;
})();
