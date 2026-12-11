(() => {
  const canvas = document.getElementById('snow');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion) return;

  const flakes = [];
  let width = 0;
  let height = 0;

  function resize() {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
  }

  window.addEventListener('resize', resize);
  resize();

  for (let i = 0; i < 120; i += 1) {
    flakes.push({
      x: Math.random() * width,
      y: Math.random() * height - height,
      r: Math.random() * 3.2 + 1.2,
      d: Math.random() * 1.6 + 0.5,
      o: Math.random() * 0.7 + 0.35,
      dr: Math.random() * 2 - 1,
      ph: Math.random() * 6.28
    });
  }

  (function loop() {
    ctx.clearRect(0, 0, width, height);
    for (const flake of flakes) {
      ctx.beginPath();
      ctx.arc(flake.x, flake.y, flake.r, 0, 6.28);
      ctx.fillStyle = `rgba(255,150,255,${flake.o})`;
      ctx.shadowBlur = 11;
      ctx.shadowColor = 'rgba(255,80,220,.9)';
      ctx.fill();
      ctx.shadowBlur = 0;

      flake.y += flake.d;
      flake.x += Math.sin(flake.ph + flake.y * 0.01) * 0.7 + flake.dr * 0.35;
      flake.ph += 0.016;

      if (flake.y > height + 12) {
        flake.y = -12;
        flake.x = Math.random() * width;
      }
      if (flake.x > width + 20) flake.x = -20;
      if (flake.x < -20) flake.x = width + 20;
    }
    requestAnimationFrame(loop);
  })();
})();
