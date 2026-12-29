(() => {
  // Login e cadastro: cabem na janela, sem rolagem
  if (document.getElementById('form-login')) {
    const box = document.querySelector('[data-stitch-vh]');
    document.documentElement.style.overflow = document.body.style.overflow = 'hidden';
    const fit = () => {
      box.style.cssText = 'zoom:1;min-height:0;height:auto';
      const zoom = Math.min(1, innerHeight / box.scrollHeight);
      box.style.cssText = `zoom:${zoom};min-height:0;height:${innerHeight / zoom}px`;
    };
    addEventListener('resize', fit);
    addEventListener('load', fit);
    document.addEventListener('click', () => setTimeout(fit));
    document.addEventListener('submit', () => setTimeout(fit, 300), true);
    fit();
  }
  // Página inicial: a barra do topo só aparece quando a página está no topo
  else if (document.getElementById('lumen-particles-canvas')) {
    const header = document.querySelector('header');
    header.style.transition = 'transform .3s';
    const update = () => header.style.transform = scrollY > 10 ? 'translateY(-100%)' : '';
    addEventListener('scroll', update, { passive: true });
    update();
  }
})();
