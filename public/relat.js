(async () => {
const $ = id => document.getElementById(id), all = (s, r = document) => [...r.querySelectorAll(s)];
const res = await fetch('/api/entries');
if (!res.ok) return location.replace('/login.html');
const list = await res.json(), agora = new Date();
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const soma = l => l.reduce((a, e) => a + Math.round(e.amount * 100), 0) / 100;
const chave = atras => new Date(agora.getFullYear(), agora.getMonth() - atras, 1).toLocaleDateString('sv').slice(0, 7);
const curto = m => new Date(m + '-15').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const folha = texto => all('main *').find(n => !n.children.length && n.textContent.trim().startsWith(texto));
const cores = ['#ff5a66', '#f5b942', '#60a5fa', '#a78bfa', '#34d399', '#f472b6', '#9ca3af'];

const pizza = document.querySelector('svg[aria-label^="Gráfico de pizza"]');
const legenda = document.querySelector('main .sm\\:col-span-7'), itemLegenda = legenda.firstElementChild.cloneNode(true);
const colunas = document.querySelector('.grid-cols-6'), coluna = colunas.firstElementChild.cloneNode(true);
const corpo = document.querySelector('main tbody'), linhas = [...corpo.rows];
const moldePago = linhas.find(r => /Pago/.test(r.textContent)) || linhas[0], moldeAberto = linhas.find(r => /A pagar/.test(r.textContent)) || linhas[0];
const bloco = titulo => folha(titulo).parentElement.parentElement;
const fixos = bloco('Compromissos fixos'), variaveis = bloco('Gastos variáveis');
const selos = { pendentes: folha('3 pendentes'), retido: folha('59,8%'), itens: folha('5 itens') };

const desenhar = periodo => {
  const meses = periodo.includes('-') ? [periodo] : periodo === 'year' ? [...Array(agora.getMonth() + 1)].map((_, i) => chave(i)) : periodo === 'q4' ? [0, 1, 2].map(chave) : [chave(0)];
  const l = list.filter(e => meses.includes(e.date.slice(0, 7)));
  const entradas = soma(l.filter(e => e.type === 'income')), saidas = l.filter(e => e.type !== 'income'), total = soma(saidas);
  const pago = soma(l.filter(e => e.type === 'expense')), aberto = l.filter(e => e.type === 'payable');
  const texto = (id, t) => $(id).textContent = t;
  texto('kpi-total-expense', brl(total)); texto('kpi-total-sub', new Set(saidas.map(e => e.category)).size + ' categorias no período');
  texto('kpi-paid', brl(pago)); texto('kpi-paid-sub', pct(pago, total) + '% do total previsto');
  texto('kpi-payable', brl(soma(aberto))); texto('kpi-payable-sub', aberto.length + ' em aberto');
  texto('kpi-saved', brl(entradas - total)); texto('kpi-saved-sub', 'Sobre ' + brl(entradas) + ' de renda');
  if (selos.pendentes) selos.pendentes.textContent = aberto.length + ' pendentes';
  if (selos.retido) selos.retido.textContent = pct(entradas - total, entradas) + '%';
  texto('donut-total', brl(total));

  // rosca e legenda por categoria
  const cats = [...new Set(saidas.map(e => e.category))].map(c => [c, soma(saidas.filter(e => e.category === c))]).sort((a, b) => b[1] - a[1]);
  // fatias da pizza
  const ponto = f => `${100 + 88 * Math.sin(f * 2 * Math.PI)} ${100 - 88 * Math.cos(f * 2 * Math.PI)}`;
  const forma = (tag, attrs) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  let ini = 0;
  pizza.replaceChildren(...cats.map(([, v], i) => {
    const fim = ini + v / total, estilo = { fill: cores[i % cores.length], stroke: '#050607', 'stroke-width': 2 };
    const n = cats.length === 1 ? forma('circle', { cx: 100, cy: 100, r: 88, ...estilo })
      : forma('path', { d: `M 100 100 L ${ponto(ini)} A 88 88 0 ${fim - ini > 0.5 ? 1 : 0} 1 ${ponto(fim)} Z`, ...estilo });
    ini = fim;
    return n;
  }));
  legenda.replaceChildren(...cats.map(([nome, v], i) => {
    const item = itemLegenda.cloneNode(true), [cab, barra] = item.children;
    const ponto = cab.firstElementChild.firstElementChild; ponto.style.background = cores[i % cores.length];
    cab.firstElementChild.lastElementChild.textContent = nome; cab.lastElementChild.textContent = `${brl(v)} (${pct(v, total)}%)`;
    if (barra?.firstElementChild) { barra.firstElementChild.style.width = pct(v, total) + '%'; barra.firstElementChild.style.background = cores[i % cores.length]; }
    return item;
  }));
  if (!cats.length) legenda.textContent = 'Sem despesas neste período.';

  // fixos (repetidos ou parcelados) contra variáveis
  const eFixo = e => e.series || /\(\d+\/\d+\)$/.test(e.title);
  for (const [b, itens] of [[fixos, saidas.filter(eFixo)], [variaveis, saidas.filter(e => !eFixo(e))]]) {
    b.children[0].lastElementChild.textContent = brl(soma(itens));
    b.children[1].firstElementChild.style.width = pct(soma(itens), total) + '%';
    b.children[2].textContent = `${pct(soma(itens), total)}% do total • ${itens.length} lançamento(s)`;
  }

  // maiores despesas
  const maiores = [...saidas].sort((a, b) => b.amount - a.amount).slice(0, 8);
  if (selos.itens) selos.itens.textContent = maiores.length + ' itens';
  corpo.replaceChildren(...maiores.map(e => {
    const tr = (e.type === 'expense' ? moldePago : moldeAberto).cloneNode(true);
    const folhas = all('*', tr).filter(n => !n.children.length && n.textContent.trim());
    [e.title, e.type === 'expense' ? 'Pago' : 'A pagar', e.date.split('-').reverse().join('/'), brl(e.amount)].forEach((t, i) => folhas[i] && (folhas[i].textContent = t));
    return tr;
  }));
};

// evolução dos últimos 6 meses
const seis = [5, 4, 3, 2, 1, 0].map(chave);
const valores = seis.map(m => { const l = list.filter(e => e.date.startsWith(m)); return [soma(l.filter(e => e.type === 'income')), soma(l.filter(e => e.type !== 'income'))]; });
const maior = Math.max(...valores.flat(), 1);
colunas.replaceChildren(...seis.map((m, i) => {
  const c = coluna.cloneNode(true);
  [...c.children[0].children].forEach((b, j) => { b.className = b.className.replace(/h-\[\d+%\]/, ''); b.style.height = valores[i][j] / maior * 100 + '%'; b.title = brl(valores[i][j]); });
  c.children[1].textContent = curto(m);
  return c;
}));
const periodoBarras = folha('Jul — Dez');
if (periodoBarras) periodoBarras.textContent = `${curto(seis[0])} — ${curto(seis[5])} ${agora.getFullYear()}`;
const botoes = all('[data-period]');
const [ativo, normal] = [botoes[0].className, botoes[1].className];
botoes[0].textContent = agora.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
botoes.forEach(b => b.onclick = () => { botoes.forEach(x => x.className = x === b ? ativo : normal); desenhar(b.dataset.period); });
const escolha = $('report-month-picker');
escolha.value = chave(0);
escolha.onchange = () => { if (!escolha.value) return; botoes.forEach(x => x.className = normal); desenhar(escolha.value); };
desenhar(botoes[0].dataset.period);
document.body.classList.add('pronto');
})();
