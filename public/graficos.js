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
// pizza com brilho, sombra, destaque ao passar o mouse e etiqueta; clicar repete a animação
const CORES_PIZZA = ['#FF5A65', '#F59E0B', '#60A5FA', '#A78BFA', '#34D399', '#F472B6', '#94A3B8'];
const PIZZA = { c: 130, r: 104, ns: 'http://www.w3.org/2000/svg' };
document.head.append(Object.assign(document.createElement('style'), { textContent: `
.pizza-caixa{position:relative;flex-shrink:0}
.pizza-fatia{transition:transform 280ms cubic-bezier(.22,1,.36,1),opacity 220ms ease,filter 220ms ease;cursor:pointer}
.pizza-espera{opacity:0}
.pizza-entrada{transform-origin:130px 130px;animation:pizzaEntrada 680ms cubic-bezier(.22,1,.36,1)}
@keyframes pizzaEntrada{0%{opacity:.25;transform:scale(.86) rotate(-22deg)}100%{opacity:1;transform:scale(1) rotate(0)}}
.pizza-etiqueta{position:absolute;bottom:4px;left:50%;z-index:5;pointer-events:none;display:flex;align-items:center;gap:8px;white-space:nowrap;padding:6px 12px;border-radius:9999px;background:rgba(30,34,40,.95);border:1px solid #23272F;box-shadow:0 10px 15px -3px rgba(0,0,0,.4);font:500 13px/18px Ubuntu,sans-serif;color:#F1F5F9;opacity:0;transform:translate(-50%,4px);transition:opacity 180ms ease,transform 180ms cubic-bezier(.22,1,.36,1)}
.pizza-etiqueta.visivel{opacity:1;transform:translate(-50%,0)}
.pizza-etiqueta i{width:10px;height:10px;border-radius:50%}
.pizza-etiqueta b{font:400 13px/18px 'Space Mono',monospace;color:#9CA3AF}
@media(prefers-reduced-motion:reduce){.pizza-fatia,.pizza-etiqueta{transition:none}.pizza-entrada{animation:none}}` }));

function arcoPizza(de, ate) { // graus, no sentido do relógio a partir do topo
  const { c, r } = PIZZA, p = g => { const a = (g - 90) * Math.PI / 180; return `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`; };
  if (ate - de >= 359.99) return `M ${c} ${c} L ${p(0)} A ${r} ${r} 0 1 1 ${p(180)} A ${r} ${r} 0 1 1 ${p(0)} Z`;
  return `M ${c} ${c} L ${p(de)} A ${r} ${r} 0 ${ate - de > 180 ? 1 : 0} 1 ${p(ate)} Z`;
}

const pizzas = new WeakMap();
function desenharPizza(svg, fatias) { // fatias: [[nome, valor]]
  const novo = (tag, attrs = {}) => { const n = document.createElementNS(PIZZA.ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  let z = pizzas.get(svg);
  const primeira = !z;
  if (!z) {
    const caixa = document.createElement('div'), etiqueta = document.createElement('div'), id = svg.id || 'pizza';
    caixa.className = 'pizza-caixa'; etiqueta.className = 'pizza-etiqueta'; etiqueta.append(...['i', 'span', 'b'].map(t => document.createElement(t)));
    svg.replaceWith(caixa); caixa.append(svg, etiqueta);
    svg.setAttribute('viewBox', '16 16 228 228'); svg.style.overflow = 'visible';
    const defs = novo('defs'), brilho = novo('radialGradient', { id: id + '-brilho', cx: '35%', cy: '30%', r: '70%' }), sombra = novo('filter', { id: id + '-sombra', x: '-20%', y: '-20%', width: '140%', height: '140%' });
    brilho.append(...[['0%', '#FFFFFF', .14], ['60%', '#FFFFFF', .02], ['100%', '#000000', .18]].map(([offset, cor, o]) => novo('stop', { offset, 'stop-color': cor, 'stop-opacity': o })));
    sombra.append(novo('feDropShadow', { dx: 0, dy: 6, stdDeviation: 8, 'flood-color': '#000000', 'flood-opacity': .55 }));
    defs.append(brilho, sombra);
    const grupo = novo('g', { filter: `url(#${id}-sombra)` });
    svg.replaceChildren(defs, grupo);
    pizzas.set(svg, z = { grupo, etiqueta, id, quadro: 0 });
  }
  const { grupo, etiqueta } = z;
  cancelAnimationFrame(z.quadro); z.largar?.(); grupo.removeAttribute('transform'); etiqueta.classList.remove('visivel');
  const total = fatias.reduce((a, f) => a + f[1], 0);
  let soma = 0;
  const partes = fatias.filter(f => f[1] > 0).map(([nome, v], i) => {
    const de = soma / total * 360, ate = (soma += v) / total * 360, meio = ((de + ate) / 2 - 90) * Math.PI / 180, cor = CORES_PIZZA[i % CORES_PIZZA.length];
    const g = novo('g', { class: 'pizza-fatia' }), base = novo('path', { fill: cor, stroke: '#090A0C', 'stroke-width': 2.2, 'stroke-linejoin': 'round' }), luz = novo('path', { fill: `url(#${z.id}-brilho)`, 'pointer-events': 'none' });
    g.append(base, luz);
    return { g, base, luz, de, ate, nome, cor, pct: v / total * 100, dx: Math.cos(meio) * 8, dy: Math.sin(meio) * 8 };
  });
  grupo.replaceChildren(...partes.map(p => p.g));

  const soltar = () => { for (const p of partes) p.g.style.transform = p.g.style.filter = p.g.style.opacity = ''; etiqueta.classList.remove('visivel'); z.ativa = null; };
  const destacar = p => {
    soltar(); z.ativa = p;
    p.g.style.transform = `translate(${p.dx.toFixed(2)}px, ${p.dy.toFixed(2)}px)`; p.g.style.filter = 'brightness(1.12)';
    for (const o of partes) if (o !== p) o.g.style.opacity = '.42';
    const [ponto, nome, pct] = etiqueta.children;
    ponto.style.background = p.cor; nome.textContent = p.nome; pct.textContent = p.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
    // não deixa a etiqueta sair do cartão
    const caixa = etiqueta.parentElement.getBoundingClientRect(), cartao = (svg.closest('article') || document.body).getBoundingClientRect(), metade = etiqueta.offsetWidth / 2 + 8, centro = caixa.left + caixa.width / 2;
    etiqueta.style.left = Math.max(cartao.left + metade, Math.min(cartao.right - metade, centro)) - caixa.left + 'px';
    etiqueta.style.bottom = caixa.width < 150 ? '-30px' : ''; // na pizza pequena, fica embaixo para não cobrir as fatias
    etiqueta.classList.add('visivel');
  };
  const pintar = limite => { for (const p of partes) { const d = limite > p.de ? arcoPizza(p.de, Math.min(p.ate, limite)) : ''; p.base.setAttribute('d', d); p.luz.setAttribute('d', d); } };
  const abrir = () => {
    cancelAnimationFrame(z.quadro); grupo.classList.remove('pizza-entrada', 'pizza-espera');
    if (semMovimento) return pintar(360);
    let t0;
    const passo = t => {
      const x = Math.min((t - (t0 ??= t)) / 800, 1), e = 1 - (1 - x) ** 3, escala = .92 + .08 * e;
      pintar(e * 360);
      if (x < 1) { grupo.setAttribute('transform', `translate(${PIZZA.c * (1 - escala)}, ${PIZZA.c * (1 - escala)}) scale(${escala})`); z.quadro = requestAnimationFrame(passo); }
      else grupo.removeAttribute('transform');
    };
    pintar(0); z.quadro = requestAnimationFrame(passo);
  };
  for (const p of partes) {
    p.g.onpointerenter = ev => { if (ev.pointerType === 'mouse') destacar(p); };
    p.g.onpointerleave = ev => { if (ev.pointerType === 'mouse') soltar(); };
    // no celular não há "passar o mouse": o toque mostra e esconde a etiqueta
    p.g.onclick = ev => { if (ev.pointerType === 'mouse') { soltar(); abrir(); } else if (z.ativa === p) soltar(); else destacar(p); };
  }
  if (primeira) { // ao carregar, entra girando quando aparece na tela
    pintar(360);
    if (semMovimento) return;
    grupo.classList.add('pizza-espera');
    z.largar = aoAparecer(svg, () => { grupo.classList.remove('pizza-espera'); grupo.classList.add('pizza-entrada'); });
  } else abrir(); // ao trocar o período, abre fatia por fatia
}
