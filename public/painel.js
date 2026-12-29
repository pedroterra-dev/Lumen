(async () => {
const all = (s, r = document) => [...r.querySelectorAll(s)];
const res = await fetch('/api/entries');
if (!res.ok) return location.replace('/login.html');
const list = await res.json();
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const signed = v => (v < 0 ? '- ' : v > 0 ? '+ ' : '') + brl(Math.abs(v));
const hoje = new Date().toLocaleDateString('sv'), mes = hoje.slice(0, 7);
const nomeMes = new Date().toLocaleDateString('pt-BR', { month: 'long' });
const curta = d => new Date(d + 'T12:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: d.startsWith(hoje.slice(0, 4)) ? undefined : 'numeric' }).replace(/ de /g, ' ').replace('.', '');
const soma = (l, ...t) => l.filter(e => t.includes(e.type)).reduce((a, e) => a + Math.round(e.amount * 100), 0) / 100;
const doMes = list.filter(e => e.date.startsWith(mes));
const entradas = soma(doMes, 'income'), pagos = soma(doMes, 'expense'), aPagar = soma(doMes, 'payable'), saidas = soma(doMes, 'expense', 'payable');
const pct = (a, b) => (b ? a / b * 100 : 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';

// cabeçalho
const eu = await (await fetch('/api/me')).json();
document.querySelector('h1').textContent = eu.name ? `Olá, ${eu.name}` : 'Olá!';
document.querySelector('h1').previousElementSibling.textContent = `Visão geral • ${nomeMes} ${hoje.slice(0, 4)}`;

// quatro cartões
const [saldo, ent, gasto, conta] = all('section[aria-label="Resumo financeiro do mês"] article');
const valor = (card, v) => card.children[1].textContent = v;
const rodape = (card, v) => card.querySelector('p').textContent = v;
const metas = await (await fetch('/api/goals')).json();
const guardado = m => metas.flatMap(g => g.moves).filter(x => x.date.startsWith(m)).reduce((a, x) => a + x.cents, 0) / 100;
const d = new Date(); d.setDate(0);
const anterior = d.toLocaleDateString('sv').slice(0, 7), nomeAnterior = d.toLocaleDateString('pt-BR', { month: 'long' });
const antes = list.filter(e => e.date.startsWith(anterior));
const atrasadas = list.filter(e => e.type === 'payable' && e.date.slice(0, 7) < mes).reduce((a, e) => a + e.amount, 0);
const sobra = entradas - saidas - guardado(mes) - atrasadas;
const dif = sobra - (soma(antes, 'income') - soma(antes, 'expense', 'payable') - guardado(anterior));
saldo.querySelector('span').textContent = 'Sobra do mês';
valor(saldo, brl(sobra));
rodape(saldo, antes.length ? `${brl(Math.abs(dif))} a ${dif >= 0 ? 'mais' : 'menos'} que em ${nomeAnterior}` : `Sem lançamentos em ${nomeAnterior} para comparar`);
valor(ent, signed(entradas)); rodape(ent, doMes.filter(e => e.type === 'income').length + ' lançamentos no mês');
ent.children[0].children[1].remove(); // selo de variação de exemplo
valor(gasto, signed(-pagos)); rodape(gasto, pct(pagos, saidas) + ' das despesas do mês');
valor(conta, signed(-aPagar)); rodape(conta, 'Vencimentos de ' + nomeMes);
document.getElementById('payable-badge-count').textContent = doMes.filter(e => e.type === 'payable').length + ' pendentes';

// selo de comparação e faixa de avisos
const selo = saldo.children[0].children[1];
if (selo) selo.textContent = antes.length ? `${dif >= 0 ? '+' : '-'}${brl(Math.abs(dif))} vs ${nomeAnterior}` : '';
if (selo && !antes.length) selo.style.display = 'none';
const faixa = document.querySelector('section[aria-label="Avisos importantes"]');
const moldes = [...faixa.children].map(x => x.cloneNode(true));
const limites = await (await fetch('/api/budgets')).json();
const em7 = new Date(Date.now() + 7 * 864e5).toLocaleDateString('sv');
const vencidas = list.filter(e => e.type === 'payable' && e.date < hoje), proximas = list.filter(e => e.type === 'payable' && e.date >= hoje && e.date <= em7);
const somar = l => brl(l.reduce((a, e) => a + e.amount, 0));
const avisos = [
  vencidas.length && [0, `${vencidas.length} conta(s) vencida(s) (${somar(vencidas)})`, '/contas'],
  proximas.length && [1, `${proximas.length} conta(s) vence(m) em até 7 dias (${somar(proximas)})`, '/contas'],
  ...limites.map(b => { const p = soma(doMes.filter(e => e.category === b.category), 'expense', 'payable') / b.amount * 100; return p >= 80 && [2, `${b.category} em ${Math.round(p)}% do limite`, '/metas']; })
].filter(Boolean);
faixa.replaceChildren(...avisos.map(([i, texto, href]) => { const a = (moldes[i] || moldes[0]).cloneNode(true); a.href = href; a.querySelector('div span:last-child').textContent = texto; return a; }));
faixa.style.display = avisos.length ? '' : 'none';

// previsão dos 3 próximos meses
const previsao = document.querySelector('section[aria-label="Previsão dos próximos meses"]').lastElementChild;
[...previsao.children].forEach((box, i) => {
  const d = new Date(new Date().getFullYear(), new Date().getMonth() + i + 1, 1), m = d.toLocaleDateString('sv').slice(0, 7), l = list.filter(e => e.date.startsWith(m));
  box.firstElementChild.textContent = d.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }).replace('.', '').replace(' de ', ' ');
  const previsto = soma(l, 'income') - soma(l, 'expense', 'payable'), campo = box.lastElementChild;
  campo.textContent = signed(previsto);
  campo.classList.toggle('text-income', previsto >= 0); campo.classList.toggle('text-expense', previsto < 0);
});
// atalho só aparece em mês vazio
if (doMes.length) document.querySelector('section[aria-label="Atalho para mês sem lançamentos"]').style.display = 'none';
// lançamento rápido de entrada
const $ = id => document.getElementById(id);
$('quick-income-amount').value = '';
$('quick-income-kind').onchange = () => $('quick-income-desc').value = $('quick-income-kind').value;
$('quick-income-form').onsubmit = async ev => {
  ev.preventDefault();
  const enviar = $('quick-income-form').querySelector('[type=submit]');
  if (enviar.disabled) return;
  enviar.disabled = true; // evita gravar duas vezes no clique duplo
  try {
  const v = $('quick-income-amount').value.replace(/[^\d.,]/g, '');
  const amount = Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(v) ? v.replace(/\./g, '') : v);
  const tipo = $('quick-income-kind').value;
  const r = await fetch('/api/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'income', amount, title: $('quick-income-desc').value, category: tipo === 'Salário mensal' ? 'Remuneração' : 'Renda extra', date: hoje }) });
  if (r.ok) return void (location = '/?entrada=1');
  alert('Não salvou. Confira o valor e a descrição.');
  } catch { alert('Não foi possível conectar ao servidor.'); }
  enviar.disabled = false;
};
if (location.search.includes('entrada=1')) $('quick-income-feedback').hidden = false;

// últimos lançamentos (usa as linhas do layout como modelo)
const corpo = document.getElementById('dash-ledger-body');
const exemplos = [...corpo.rows];
const modelo = { income: exemplos[0], payable: exemplos[1], expense: exemplos[4] };
const recentes = list.filter(e => e.date <= hoje || e.date.startsWith(mes));
const tabela = filtro => {
  const itens = recentes.filter(e => filtro === 'all' || (filtro === 'income') === (e.type === 'income')).slice(0, 6);
  corpo.replaceChildren(...itens.map(e => {
    const tr = modelo[e.type].cloneNode(true);
    const [titulo, categoria] = tr.cells[0].firstElementChild.children;
    titulo.textContent = e.title; categoria.textContent = e.category;
    if (e.type === 'income' && e.date > hoje) tr.cells[1].querySelector('span span').textContent = 'A receber';
    tr.cells[2].firstElementChild.textContent = curta(e.date);
    tr.cells[3].firstElementChild.textContent = signed(e.type === 'income' ? e.amount : -e.amount);
    return tr;
  }));
  if (!itens.length) { const td = corpo.insertRow().insertCell(); td.colSpan = 4; td.textContent = 'Nenhum lançamento ainda.'; td.style.padding = '24px'; }
};
const abas = all('[data-filter]');
const [ativa, inativa] = [abas[0].className, abas[1].className];
abas.forEach(b => b.addEventListener('click', () => {
  abas.forEach(x => { x.className = x === b ? ativa : inativa; x.setAttribute('aria-selected', x === b); });
  tabela(b.dataset.filter);
}));
tabela('all');

// próximas contas a pagar
const [cartao, renda] = all('#contas-a-pagar article');
cartao.querySelector('header p').textContent = 'Próximos vencimentos';
const caixa = cartao.querySelector('header').nextElementSibling;
const item = caixa.firstElementChild.cloneNode(true);
const pendentes = list.filter(e => e.type === 'payable').sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
caixa.replaceChildren(...pendentes.map(e => {
  const div = item.cloneNode(true);
  const [titulo, vence] = div.children[0].children;
  titulo.textContent = e.title;
  vence.textContent = (e.date < hoje ? 'Venceu em ' : 'Vence em ') + curta(e.date);
  div.children[1].children[0].textContent = signed(-e.amount);
  div.querySelector('button').onclick = async () => {
    await fetch('/api/entries/' + e.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...e, type: 'expense' }) });
    location.reload();
  };
  return div;
}));
if (!pendentes.length) caixa.textContent = 'Nenhuma conta pendente.';

// comprometimento da renda
renda.children[0].children[1].textContent = entradas ? pct(saidas, entradas) + ' usado' : 'sem entradas';
const [vermelho, verde] = renda.children[1].children;
const usado = entradas ? Math.min(saidas / entradas * 100, 100) : saidas ? 100 : 0;
vermelho.style.width = usado + '%'; verde.style.width = (100 - usado) + '%';
const [s, l] = renda.children[2].children;
s.textContent = 'Saídas: ' + brl(saidas); l.textContent = 'Livre: ' + brl(sobra);


// pizza de gastos do mês por categoria
const pizza = document.getElementById('panel-pie-svg'), legenda = document.getElementById('panel-pie-legend');
const cores = ['#ff5a66', '#f5b942', '#60a5fa', '#a78bfa', '#34d399', '#f472b6', '#9ca3af'];
const despesas = doMes.filter(e => e.type !== 'income');
const categorias = [...new Set(despesas.map(e => e.category))].map(c => [c, soma(despesas.filter(e => e.category === c), 'expense', 'payable')]).sort((a, b) => b[1] - a[1]);
const ponto = f => `${100 + 88 * Math.sin(f * 2 * Math.PI)} ${100 - 88 * Math.cos(f * 2 * Math.PI)}`;
let inicio = 0;
pizza.replaceChildren(...categorias.map(([, v], i) => {
  const fim = inicio + v / saidas;
  const n = document.createElementNS('http://www.w3.org/2000/svg', categorias.length === 1 ? 'circle' : 'path');
  const attrs = categorias.length === 1 ? { cx: 100, cy: 100, r: 88 } : { d: `M 100 100 L ${ponto(inicio)} A 88 88 0 ${fim - inicio > 0.5 ? 1 : 0} 1 ${ponto(fim)} Z` };
  for (const [k, val] of Object.entries({ ...attrs, fill: cores[i % cores.length], stroke: '#050607', 'stroke-width': 2 })) n.setAttribute(k, val);
  inicio = fim;
  return n;
}));
pizza.style.display = categorias.length ? '' : 'none';
legenda.replaceChildren(...categorias.map(([nome, v], i) => {
  const linha = document.createElement('div');
  linha.style.cssText = 'display:flex;justify-content:space-between;gap:8px';
  const marca = document.createElement('span'), valorCat = document.createElement('span');
  marca.textContent = '● '; marca.style.color = cores[i % cores.length];
  const rotulo = document.createElement('span');
  rotulo.append(marca, nome);
  valorCat.textContent = pct(v, saidas);
  linha.append(rotulo, valorCat);
  return linha;
}));
if (!categorias.length) legenda.textContent = 'Sem despesas neste mês.';
document.body.classList.add('pronto');
})();
