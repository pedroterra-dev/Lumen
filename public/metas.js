(async () => {
const $ = id => document.getElementById(id), all = (s, r = document) => [...r.querySelectorAll(s)];
const res = await fetch('/api/goals');
if (!res.ok) return location.replace('/login.html');
const todas = await res.json(), metas = todas.filter(g => g.kind !== 'reserva'), list = await (await fetch('/api/entries')).json(), limites = await (await fetch('/api/budgets')).json();
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = lerValor;
const el = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const send = async (url, method, body) => {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  if (r.ok) location.reload(); else await avisar((await r.json()).error || 'Não salvou.');
  return r.ok;
};
// trava o botão enquanto grava, para o clique duplo não repetir
const aoEnviar = (form, fn) => form.onsubmit = async ev => {
  ev.preventDefault();
  const b = form.querySelector('[type=submit]');
  if (b.disabled) return;
  b.disabled = true;
  try { if (await fn()) return; } catch { await avisar('Não foi possível conectar ao servidor.'); }
  b.disabled = false;
};
const tem = g => g.moves.reduce((a, m) => a + m.cents, 0) / 100;
const caixa = 'bg-surface-container-low border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md';
const barra = (p, cor) => { const b = el('div', 'w-full h-2 rounded-full bg-surface-container-highest overflow-hidden'), f = el('div', 'h-full rounded-full ' + cor); f.style.width = Math.min(p, 100) + '%'; b.append(f); return b; };
const linha = (...k) => { const d = el('div', 'flex flex-wrap items-center justify-between gap-gutter-sm'); d.append(...k); return d; };
const botao = (t, fn) => Object.assign(el('button', 'px-3 py-1.5 rounded-md bg-surface-container border border-outline-variant font-label text-label-sm text-on-surface', t), { type: 'button', onclick: fn });

// campo numérico do navegador não aceita "1.500,50"; como texto, quem interpreta é o num()
for (const id of ['reserve-input', 'goal-target', 'goal-deposited']) { $(id).type = 'text'; $(id).inputMode = 'decimal'; }
$('kpi-total-target').textContent = brl(metas.reduce((a, g) => a + g.target, 0));
$('kpi-total-deposited').textContent = brl(metas.reduce((a, g) => a + tem(g), 0));
$('kpi-total-remaining').textContent = brl(metas.reduce((a, g) => a + Math.max(0, g.target - tem(g)), 0));
$('goals-count').textContent = `${metas.length} ${metas.length === 1 ? 'meta' : 'metas'}`;

// reserva de emergência em destaque
const reservas = todas.filter(g => g.kind === 'reserva'), guardado = reservas.reduce((a, g) => a + tem(g), 0);
const porMes = {};
list.filter(e => e.type !== 'income' && e.date.slice(0, 7) <= new Date().toLocaleDateString('sv').slice(0, 7)).forEach(e => porMes[e.date.slice(0, 7)] = (porMes[e.date.slice(0, 7)] || 0) + e.amount);
const ultimos = Object.keys(porMes).sort().slice(-6), media = ultimos.length ? ultimos.reduce((a, m) => a + porMes[m], 0) / ultimos.length : 0;
$('reserve-amount').textContent = brl(guardado);
$('reserve-months').textContent = media ? `Cobre ${(guardado / media).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} meses de despesas` : 'Lance despesas para ver quantos meses cobre';
const nota = [...document.querySelectorAll('main p')].find(p => p.textContent.includes('Calculado com base'));
if (nota) nota.textContent = media ? `Calculado com base na sua média mensal de ${brl(media)} em despesas.` : '';
const modos = all('#reserve-form [data-mode]'), [sel, nao] = [modos[0].className, modos[1].className];
let modo = 'guardar';
const escolher = m => { modo = m; modos.forEach(b => b.className = b.dataset.mode === m ? sel : nao); };
modos.forEach(b => b.onclick = () => escolher(b.dataset.mode));
escolher(modo);
$('reserve-input').value = '';
aoEnviar($('reserve-form'), async () => {
  const v = num($('reserve-input').value);
  let amount = modo === 'guardar' ? v : modo === 'retirar' ? -v : v - guardado;
  if (!amount) return;
  let id = reservas[0]?.id;
  if (!id && modo === 'retirar') return avisar('Você ainda não tem reserva para retirar.').then(() => false);
  if (!id) {
    const r = await fetch('/api/goals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'reserva', name: 'Reserva de Emergência', target: media * 6 || v || 1 }) });
    id = (await r.json()).id;
  }
  return send(`/api/goals/${id}/moves`, 'POST', { amount, ajuste: modo === 'editar' });
});

// quanto guardar por mês para chegar no prazo (o mês atual só conta quando é o próprio prazo)
const ritmo = (falta, prazo) => {
  if (!prazo || falta <= 0) return '';
  const [y, m] = prazo.split('-').map(Number), hoje = new Date(), n = (y - hoje.getFullYear()) * 12 + m - 1 - hoje.getMonth();
  const ate = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  if (!(n >= 0)) return `O prazo era ${ate}. Edite a meta para escolher outro.`;
  const v = brl(Math.ceil(Math.round(falta * 100) / Math.max(n, 1)) / 100);
  return n ? `Guarde ${v} por mês para chegar lá em ${ate}` : `Faltam ${v} para fechar ainda este mês`;
};
const previa = () => {
  const falta = Math.max(0, num($('goal-target').value) - num($('goal-deposited').value));
  $('form-remaining-preview').textContent = brl(falta);
  $('form-pace').textContent = ritmo(falta, $('goal-deadline').value);
};
$('goal-target').oninput = $('goal-deposited').oninput = $('goal-deadline').oninput = previa;
aoEnviar($('new-goal-form'), () => send('/api/goals', 'POST', { name: $('goal-name').value, target: num($('goal-target').value), initial: num($('goal-deposited').value), prazo: $('goal-deadline').value }));
previa();

$('goals-list').replaceChildren(...metas.map(g => {
  const card = el('article', caixa), p = Math.round(tem(g) / g.target * 100);
  const mover = sinal => async () => {
    const r = await perguntar(sinal > 0 ? `Guardar em ${g.name}` : `Retirar de ${g.name}`, [{ nome: 'valor', rotulo: 'Valor (R$)', tipo: 'valor' }], { ok: sinal > 0 ? 'Guardar' : 'Retirar', texto: `Você já tem ${brl(tem(g))} nesta meta.` });
    if (!r) return;
    const v = num(r.valor);
    if (!(v > 0)) return avisar('Digite um valor maior que zero.');
    if (sinal < 0 && v > tem(g)) return avisar(`Esta meta só tem ${brl(tem(g))}.`);
    send(`/api/goals/${g.id}/moves`, 'POST', { amount: sinal * v });
  };
  const editar = async () => {
    const r = await perguntar('Editar meta', [{ nome: 'name', rotulo: 'Nome', valor: g.name }, { nome: 'target', rotulo: 'Valor da meta (R$)', valor: valorTexto(g.target), tipo: 'valor' }, { nome: 'prazo', rotulo: 'Quero até (opcional)', valor: g.prazo, tipo: 'month', opcional: true }]);
    if (r) send('/api/goals/' + g.id, 'PUT', { name: r.name, target: num(r.target), prazo: r.prazo });
  };
  const acoes = el('div', 'flex flex-wrap gap-2');
  acoes.append(botao('Guardar', mover(1)), botao('Retirar', mover(-1)), botao('Editar', editar), botao('Excluir', () => (async () => await confirmar(`Excluir ${g.name}?`, { texto: 'A meta e o histórico de valores guardados nela serão apagados.', ok: 'Excluir', perigo: true }) && send('/api/goals/' + g.id, 'DELETE'))()));
  card.append(linha(el('h3', 'font-title text-title-md text-on-surface', g.name), el('span', 'font-mono text-mono-md text-primary', p + '%')),
    barra(p, 'bg-primary'), linha(el('span', 'text-on-surface-variant', `${brl(tem(g))} de ${brl(g.target)}`), el('span', 'text-on-surface-variant', p >= 100 ? 'Meta concluída' : 'Faltam ' + brl(g.target - tem(g)))));
  const plano = ritmo(g.target - tem(g), g.prazo);
  if (plano) card.append(el('p', 'font-body text-body-sm text-primary', plano));
  card.append(acoes);
  return card;
}));
if (!metas.length) $('goals-list').append(el('p', 'text-on-surface-variant', 'Nenhuma meta ainda.'));

// limites por categoria
const titulo = all('h2').find(h => h.textContent.includes('Limites por categoria'));
const grade = titulo.closest('section').querySelector('.grid'), mes = new Date().toLocaleDateString('sv').slice(0, 7);
grade.replaceChildren(...limites.map(b => {
  const gasto = list.filter(e => e.type !== 'income' && e.category === b.category && e.date.startsWith(mes)).reduce((a, e) => a + e.amount, 0);
  const p = Math.round(gasto / b.amount * 100), card = el('article', caixa);
  card.append(linha(el('span', 'text-on-surface', b.category), el('span', p >= 80 ? 'text-expense' : 'text-on-surface-variant', p + '%' + (p >= 80 ? ' • Alerta' : ''))),
    barra(p, p >= 80 ? 'bg-error' : 'bg-primary'), linha(el('span', 'text-on-surface-variant', `${brl(gasto)} de ${brl(b.amount)}`), botao('Remover', () => send('/api/budgets', 'PUT', { category: b.category, amount: 0 }))));
  return card;
}));
const form = el('form', 'flex flex-wrap gap-gutter-sm'), campo = 'bg-surface-container border border-outline-variant rounded-md px-3 py-2 text-on-surface';
const cat = Object.assign(el('input', campo), { placeholder: 'Categoria', required: true }), lim = Object.assign(el('input', campo), { placeholder: 'Limite mensal (R$)', required: true });
const op = el('datalist'); op.id = 'cats'; [...new Set(list.map(e => e.category))].forEach(c => op.append(new Option(c))); cat.setAttribute('list', 'cats');
form.append(cat, op, lim, el('button', 'px-4 py-2 rounded-md bg-primary text-on-primary font-label', 'Salvar limite'));
form.onsubmit = ev => { ev.preventDefault(); send('/api/budgets', 'PUT', { category: cat.value, amount: num(lim.value) }); };
grade.after(form);
document.body.classList.add('pronto');
})();
