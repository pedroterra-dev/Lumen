(async () => {
const $ = id => document.getElementById(id);
const res = await fetch('/api/entries');
if (!res.ok) return location.replace('/login.html');
const list = await res.json(), eu = await (await fetch('/api/me')).json();
const hoje = new Date().toLocaleDateString('sv'), mes = hoje.slice(0, 7);
const dia = n => new Date(Date.now() + n * 864e5).toLocaleDateString('sv');
const br = d => d.split('-').reverse().join('/');
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const soma = l => l.reduce((a, e) => a + Math.round(e.amount * 100), 0) / 100;
const el = (tag, cls, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const pendentes = list.filter(e => e.type === 'payable').sort((a, b) => a.date.localeCompare(b.date));
// mostra as vencidas e as do mês; o mês seguinte entra na última semana ou quando o mês atual já foi todo pago
const mesQueVem = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5)), 1).toLocaleDateString('sv').slice(0, 7);
const quitado = !pendentes.some(e => e.date.slice(0, 7) <= mes);
const ate = quitado || dia(7).slice(0, 7) > mes ? mesQueVem : mes;
const visiveis = pendentes.filter(e => e.date.slice(0, 7) <= ate);
const marcar = async (itens, type) => {
  for (const e of itens) await fetch('/api/entries/' + e.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...e, type }) });
  location.reload();
};

// só há um cartão por enquanto: esconde o seletor de exemplo
const seletor = [...document.querySelectorAll('main button')].find(b => /4821|Principal/.test(b.textContent));
if (seletor) seletor.parentElement.style.display = 'none';
// contas recorrentes
const series = await (await fetch('/api/series')).json();
const lista = document.querySelector('section[aria-label="Contas recorrentes"]').lastElementChild;
const molde = lista.firstElementChild.cloneNode(true);
const chamar = async (url, method, body) => {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  if (r.ok) location.reload(); else avisar((await r.json()).error || 'Não salvou.');
};
lista.replaceChildren(...series.map(s => {
  const item = molde.cloneNode(true), [titulo, sub] = item.children[0].children;
  titulo.textContent = s.title; sub.textContent = `${s.type === 'income' ? 'Entrada' : s.variavel ? 'Valor variável' : 'Mensal'} • Dia ${Number(s.start.slice(8))}`;
  item.children[1].textContent = (s.type === 'income' ? '+ ' : '- ') + brl(s.amount);
  item.children[1].className = item.children[1].className.replace(/text-(income|expense)/, s.type === 'income' ? 'text-income' : 'text-expense');
  const [alterar, encerrar] = item.querySelectorAll('button');
  alterar.onclick = async () => {
    const campos = [{ nome: 'valor', rotulo: s.variavel ? 'Valor estimado por mês (R$)' : 'Valor por mês (R$)', valor: valorTexto(s.amount), tipo: 'valor' }];
    if (s.type !== 'income') campos.push({ nome: 'variavel', rotulo: 'O valor muda todo mês (ex.: luz, água)', valor: s.variavel, tipo: 'checkbox' });
    const r = await perguntar(`Alterar ${s.title}`, campos, { texto: 'Vale para os próximos meses.' });
    if (r) chamar('/api/series/' + s.id, 'PUT', { amount: lerValor(r.valor), variavel: r.variavel });
  };
  encerrar.onclick = async () => await confirmar(`Encerrar ${s.title}?`, { texto: 'Os meses futuros serão removidos. O que já foi pago continua no histórico.', ok: 'Encerrar', perigo: true }) && chamar('/api/series/' + s.id, 'DELETE');
  return item;
}));
if (!series.length) lista.textContent = 'Nenhuma conta recorrente. Lance com a opção "Todo mês sem data final".';

// resumo
$('kpi-pending').textContent = brl(soma(visiveis));
$('kpi-overdue').textContent = brl(soma(pendentes.filter(e => e.date < hoje)));
$('kpi-7days').textContent = brl(soma(pendentes.filter(e => e.date >= hoje && e.date <= dia(7))));
const rotulo = [...document.querySelectorAll('main *')].find(n => !n.children.length && n.textContent.trim() === 'Dezembro 2026');
if (rotulo) rotulo.textContent = new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

// fatura em aberto mais antiga
const vencimento = pendentes.find(e => e.card)?.date;
const fatura = pendentes.filter(e => e.card && e.date === vencimento);
$('kpi-card').textContent = $('card-invoice-total').textContent = brl(soma(fatura));
$('card-status-badge').textContent = fatura.length ? (vencimento < hoje ? 'Vencida' : 'Em aberto') : 'Sem fatura';
const frase = [...document.querySelectorAll('main *')].find(n => !n.children.length && n.textContent.trim().startsWith('Fecha dia'));
if (frase) frase.textContent = eu.close_day ? `Fecha dia ${eu.close_day} • ${vencimento ? 'Vence em ' + br(vencimento) : 'Vence dia ' + eu.due_day}` : 'Cadastre as datas do cartão no Perfil';
const itens = $('card-invoice-total').parentElement.nextElementSibling;
const modelo = itens.firstElementChild.cloneNode(true);
itens.replaceChildren(...fatura.map(e => {
  const linha = modelo.cloneNode(true), [titulo, sub] = linha.children[0].children;
  titulo.textContent = e.title; sub.textContent = e.category; linha.children[1].textContent = brl(e.amount);
  return linha;
}));
const pagar = $('pay-card-btn');
pagar.hidden = !fatura.length; pagar.style.display = fatura.length ? '' : 'none';
pagar.onclick = async () => await confirmar('Marcar a fatura inteira como paga?', { ok: 'Pagar fatura' }) && marcar(fatura, 'expense');
// sem nenhuma compra no cartão, o quadro da fatura não aparece e a lista ocupa a largura toda
if (!list.some(e => e.card)) {
  const quadro = $('card-invoice-total').closest('.lg\\:col-span-5'), resumo = $('kpi-card').closest('article');
  quadro.nextElementSibling.classList.replace('lg:col-span-7', 'lg:col-span-12');
  resumo.parentElement.classList.replace('lg:grid-cols-4', 'lg:grid-cols-3');
  quadro.remove(); resumo.remove();
  const sub = document.querySelector('h1').nextElementSibling;
  if (sub) sub.textContent = 'Acompanhe os próximos vencimentos e dê baixa ou desfaça pagamentos.';
}

// boletos e contas fixas
const boletos = [...visiveis.filter(e => !e.card), ...list.filter(e => e.type === 'expense' && !e.card && e.date.startsWith(mes))];
const abas = [...document.querySelectorAll('[data-filter]')], [ativa, inativa] = [abas[0].className, abas[1].className];
const filtros = { all: () => true, overdue: e => e.type === 'payable' && e.date < hoje, soon: e => e.type === 'payable' && e.date >= hoje && e.date <= dia(7), paid: e => e.type === 'expense' };
const desenhar = f => {
  abas.forEach(a => a.className = a.dataset.filter === f ? ativa : inativa);
  const l = boletos.filter(filtros[f]).slice(0, 60);
  $('bills-list').replaceChildren(...l.map(e => {
    const paga = e.type === 'expense';
    const linha = el('div', 'py-4 flex flex-wrap items-center justify-between gap-gutter-sm');
    const esq = el('div', 'flex flex-col gap-0.5 min-w-0'), topo = el('div', 'flex items-center gap-2'), dir = el('div', 'flex items-center gap-gutter-md');
    const selo = paga ? ['Pago', 'bg-income-container text-on-income-container'] : e.date < hoje ? ['Vencida', 'bg-error-container text-on-error-container'] : e.date <= dia(7) ? ['Vence em breve', 'bg-expense-container text-on-expense-container'] : ['A vencer', 'bg-surface-container-high text-on-surface-variant'];
    topo.append(el('span', 'font-body text-body-md text-on-surface', e.title), el('span', 'px-2 py-0.5 rounded-full font-label text-label-sm ' + selo[1], selo[0]));
    esq.append(topo, el('span', 'font-body text-body-sm text-on-surface-variant', `${e.category} • ${br(e.date)}${e.variavel && !paga ? ' • valor estimado' : ''}`));
    const b = el('button', 'px-3 py-1.5 rounded-md font-label text-label-sm ' + (paga ? 'bg-surface-container border border-outline-variant text-on-surface-variant' : 'bg-primary text-on-primary'), paga ? 'Desfazer' : 'Pagar');
    b.onclick = async () => { if (paga) return marcar([e], 'payable'); if (await pagarConta(e)) location.reload(); };
    dir.append(el('span', 'font-mono text-mono-md tabular-nums ' + (paga ? 'text-on-surface-variant line-through' : 'text-expense'), brl(e.amount)), b);
    linha.append(esq, dir);
    return linha;
  }));
  if (!l.length) $('bills-list').append(el('p', 'py-8 text-center text-on-surface-variant', 'Nenhuma conta neste filtro.'));
};
abas.forEach(a => a.onclick = () => desenhar(a.dataset.filter));
desenhar('all');
document.body.classList.add('pronto');
})();
