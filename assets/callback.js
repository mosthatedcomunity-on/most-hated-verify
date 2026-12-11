(() => {
  const params = new URLSearchParams(window.location.search);
  const status = params.get('status') || 'error';

  const icons = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    cross: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 9 6 6M15 9l-6 6"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>'
  };

  const states = {
    success: {
      icon: icons.check,
      title: 'VERIFICADO',
      text: 'Tu autorización se completó. El bot te ha enviado un mensaje privado.',
      tone: 'green'
    },
    vpn: {
      icon: icons.shield,
      title: 'VPN DETECTADA',
      text: 'No se asignó el rol porque se detectó una VPN, proxy o TOR. Desactívala y vuelve a intentarlo.',
      tone: 'red'
    },
    role_error: {
      icon: icons.warning,
      title: 'ROL NO ASIGNADO',
      text: 'La autorización se completó, pero el bot no pudo darte el rol. Avisa al staff del servidor.',
      tone: 'amber'
    },
    cancelled: {
      icon: icons.cross,
      title: 'CANCELADO',
      text: 'Has cancelado la autorización de Discord. No se ha verificado nada.',
      tone: 'red'
    },
    config: {
      icon: icons.info,
      title: 'SISTEMA NO CONFIGURADO',
      text: 'El staff todavía tiene que terminar de configurar la verificación.',
      tone: 'amber'
    },
    error: {
      icon: icons.warning,
      title: 'ERROR',
      text: 'No se pudo completar la verificación. Vuelve a intentarlo desde el inicio.',
      tone: 'red'
    }
  };

  const state = states[status] || states.error;
  const icon = document.getElementById('icon');
  const title = document.getElementById('title');
  const text = document.getElementById('text');

  if (icon) {
    icon.innerHTML = state.icon;
    icon.classList.add(state.tone);
  }
  if (title) {
    title.textContent = state.title;
    title.classList.add(state.tone);
  }
  if (text) text.textContent = state.text;
  document.title = `Most Hated — ${state.title}`;
})();
