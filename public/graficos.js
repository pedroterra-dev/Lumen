// gráficos animados; quem pede menos movimento no sistema vê tudo pronto, sem animação
const semMovimento = matchMedia('(prefers-reduced-motion: reduce)').matches;
// chama fn uma vez, quando o elemento aparece na tela
function aoAparecer(el, fn) {
  const io = new IntersectionObserver(l => { if (l.some(x => x.isIntersecting)) { io.disconnect(); fn(); } }, { threshold: 0.25 });
  io.observe(el);
  return () => io.disconnect();
}
// cresce do estado inicial até o normal; fica parado no início até o gráfico aparecer
function crescer(alvo, itens) { // itens: [elemento, quadro inicial, quadro final, atraso]
  if (semMovimento) return;
  const l = itens.map(([el, de, para, atraso = 0]) => { const a = el.animate([de, para], { duration: 800, delay: atraso, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }); a.pause(); return a; });
  aoAparecer(alvo, () => l.forEach(a => a.play()));
}
const pararPizza = new WeakMap();
// a pizza se abre no sentido do relógio; fatias: [[nome, valor]]
function desenharPizza(svg, fatias, cores) {
  pararPizza.get(svg)?.();
  const total = fatias.reduce((a, f) => a + f[1], 0), ponto = f => `${100 + 88 * Math.sin(f * 2 * Math.PI)} ${100 - 88 * Math.cos(f * 2 * Math.PI)}`;
  const quadro = p => {
    let ini = 0;
    svg.replaceChildren(...(p ? fatias : []).map(([, v], i) => {
      const fim = ini + v / total * p, inteira = fatias.length === 1 && p === 1;
      const n = document.createElementNS('http://www.w3.org/2000/svg', inteira ? 'circle' : 'path');
      const forma = inteira ? { cx: 100, cy: 100, r: 88 } : { d: `M 100 100 L ${ponto(ini)} A 88 88 0 ${fim - ini > 0.5 ? 1 : 0} 1 ${ponto(fim)} Z` };
      for (const [k, x] of Object.entries({ ...forma, fill: cores[i % cores.length], stroke: '#050607', 'stroke-width': 2 })) n.setAttribute(k, x);
      ini = fim;
      return n;
    }));
  };
  if (semMovimento) return quadro(1);
  quadro(0);
  let vivo = true;
  const largar = aoAparecer(svg, () => {
    let t0;
    const passo = t => {
      if (!vivo) return;
      const x = Math.min((t - (t0 ??= t)) / 900, 1);
      quadro(1 - (1 - x) ** 3);
      if (x < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  });
  pararPizza.set(svg, () => { vivo = false; largar(); }); // trocar de período recomeça a animação
}
