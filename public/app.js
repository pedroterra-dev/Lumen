(async () => {
const estilo = document.createElement('style');
estilo.textContent = 'html{scroll-behavior:smooth} #painel,#recursos,#contas,#como-funciona{scroll-margin-top:96px}';
document.head.append(estilo);
const $ = id => document.getElementById(id), all = s => [...document.querySelectorAll(s)];
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const signed = v => (v < 0 ? '- ' : '+ ') + brl(Math.abs(v));
const res = await fetch('/api/entries');
if (res.status === 401) {
  // visitante: botões da página inicial levam ao login
  all('button[data-component-id]').forEach(b => b.onclick = () => location = '/login.html');
  if (location.pathname !== '/') location = '/login.html';
  return;
}
const list = await res.json();
// logado: os botões de visitante saem e "Meus lançamentos" + "Sair" entram no lugar
const botaoTopo = (texto, acao) => {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = texto; b.onclick = acao;
  b.style.cssText = 'margin-left:12px;padding:8px 14px;border-radius:8px;border:1px solid #3a3d45;background:transparent;color:inherit;font-weight:600;white-space:nowrap;cursor:pointer';
  return b;
};
const sair = botaoTopo('Sair', async () => { await fetch('/api/logout', { method: 'POST' }); location = '/login.html'; });
const visitante = all('button[data-component-id]').filter(b => /^(entrar|começar)/i.test(b.textContent.trim()));
if (location.pathname === '/') visitante.forEach(b => { b.onclick = () => location = '/lancamentos'; if (b.closest('header')) b.style.display = 'none'; else b.textContent = 'Ver meus lançamentos'; });
const topo = visitante.find(b => b.closest('header'));
const meus = botaoTopo('Meus lançamentos', () => location = '/lancamentos');

const now = new Date(), month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
const sum = (l, ...t) => l.filter(e => t.includes(e.type)).reduce((a, e) => a + Math.round(e.amount * 100), 0) / 100;
const inMonth = list.filter(e => e.date.startsWith(month));
const balance = l => sum(l, 'income') - sum(l, 'expense', 'payable');
const label = { income: 'Recebido', expense: 'Pago', payable: 'A pagar' };
const fmtDate = d => d.split('-').reverse().join('/');
function rows(body, l, actions) {
  body.replaceChildren(...l.map(e => {
    const tr = document.createElement('tr');
    const v = e.type === 'income' ? e.amount : -e.amount;
    const hoje = new Date().toLocaleDateString('sv');
    [e.title, e.category, e.type === 'income' && e.date > hoje ? 'A receber' : label[e.type], fmtDate(e.date), signed(v)].forEach((text, i) => {
      const td = tr.insertCell(); td.textContent = text;
      td.className = 'px-gutter-md py-3.5 text-body-sm ' + (i === 4 ? (v > 0 ? 'text-income text-right' : 'text-expense text-right') : 'text-on-surface');
    });
    if (actions) {
      const botao = (texto, acao) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = texto; b.onclick = acao;
        b.style.cssText = 'margin-left:8px;padding:4px 10px;border-radius:6px;border:1px solid #6b3a40;background:transparent;color:#ff7b86;font-size:12px;white-space:nowrap;cursor:pointer';
        return b;
      };
      const apagar = async itens => {
        for (const i of itens) await fetch('/api/entries/' + i.id, { method: 'DELETE' });
        location.reload();
      };
      const base = t => t.replace(/ \(\d+\/\d+\)$/, '');
      const proximos = list.filter(o => base(o.title) === base(e.title) && o.category === e.category && o.amount === e.amount && o.date >= e.date);
      const excluir = botao('Excluir', () => {
        const opcoes = [botao('Só este', () => apagar([e]))];
        if (e.series) opcoes.push(botao('Encerrar a partir deste mês', async () => { await fetch('/api/entries/' + e.id + '?futuros=1', { method: 'DELETE' }); location.reload(); }));
        else if (proximos.length > 1) opcoes.push(botao(`Este e os próximos (${proximos.length})`, () => apagar(proximos)));
        opcoes.push(botao('Cancelar', () => location.reload()));
        excluir.replaceWith(...opcoes);
      });
      if (e.type === 'payable') {
        const paguei = botao('Paguei', async () => {
          await fetch('/api/entries/' + e.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...e, type: 'expense' }) });
          location.reload();
        });
        paguei.style.color = '#34d399'; paguei.style.borderColor = '#2f6b55';
        tr.cells[4].append(paguei);
      }
      const editar = botao('Editar', () => abrirEdicao(e));
      editar.style.color = 'inherit';
      if (e.type === 'expense') {
        const desfazer = botao('Desfazer pago', async () => {
          await fetch('/api/entries/' + e.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...e, type: 'payable' }) });
          location.reload();
        });
        desfazer.style.color = 'inherit';
        tr.cells[4].append(desfazer);
      }
      tr.cells[4].append(editar, excluir);
    }
    return tr;
  }));
}

function abrirEdicao(e) {
  const d = document.createElement('dialog');
  d.style.cssText = 'background:#121316;color:#eee;border:1px solid #3a3d45;border-radius:12px;padding:20px;width:300px';
  d.innerHTML = '<form style="display:grid;gap:10px"><b>Editar lançamento</b><input name="title" required maxlength="120"><input name="category" required maxlength="60"><input name="amount" type="number" step="0.01" min="0.01" required><input name="date" type="date" required><label><input name="futuros" type="checkbox"> aplicar nome, categoria e valor aos próximos meses</label><button>Salvar</button><button type="button" name="fechar">Cancelar</button></form>';
  const f = d.firstChild;
  f.querySelectorAll('input:not([type=checkbox]),button').forEach(i => i.style.cssText = 'background:#1c1e24;color:#eee;border:1px solid #3a3d45;border-radius:8px;padding:8px');
  for (const k of ['title', 'category', 'amount', 'date']) f.elements[k].value = e[k];
  f.elements.futuros.parentElement.hidden = !e.series;
  f.elements.fechar.onclick = () => d.remove();
  f.onsubmit = async ev => {
    ev.preventDefault();
    const { futuros, ...dados } = Object.fromEntries(new FormData(f));
    const r = await fetch(`/api/entries/${e.id}${futuros ? '?futuros=1' : ''}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...e, ...dados }) });
    if (r.ok) location.reload(); else alert('Não salvou. Confira os campos.');
  };
  document.body.append(d); d.showModal();
}

if (location.pathname === '/') {
  const swap = (old, text) => all('body *').filter(n => !n.children.length && n.textContent.trim() === old).forEach(n => n.textContent = text);
  swap('R$ 6.842,50', brl(balance(inMonth)));
  swap('+ R$ 11.450,00', signed(sum(inMonth, 'income')));
  swap('- R$ 4.607,50', signed(-sum(inMonth, 'expense', 'payable')));
  swap('3 lançamentos confirmados', inMonth.filter(e => e.type === 'income').length + ' lançamentos confirmados');
  swap('3 a pagar', inMonth.filter(e => e.type === 'payable').length + ' a pagar');
  swap('R$ 3.651,00 em aberto no mês', brl(sum(inMonth, 'payable')) + ' em aberto no mês');
  const show = f => rows($('ledger-body'), (inMonth.length ? inMonth : [...list].reverse()).filter(e => f === 'all' || (f === 'income') === (e.type === 'income')).slice(0, 5));
  all('[data-filter]').forEach(t => t.onclick = () => show(t.dataset.filter));
  show('all');
}

if ($('ledger-rows')) {
  let status = 'all';
  const cats = $('category-select'), months = $('month-select');
  cats.replaceChildren(new Option('Todas as categorias', 'all'), ...[...new Set(list.map(e => e.category))].map(c => new Option(c)));
  months.replaceChildren(...[...new Set([month, ...list.map(e => e.date.slice(0, 7))])].sort().reverse().map(m => new Option(m.split('-').reverse().join('/'), m)), new Option('Todos os meses', 'all'));
  const pedido = new URLSearchParams(location.search).get('mes');
  months.value = [...months.options].some(o => o.value === pedido) ? pedido : 'all';
  const draw = () => {
    const q = $('search-input').value.toLowerCase();
    const l = list.filter(e => (e.title + ' ' + e.category).toLowerCase().includes(q)
      && (cats.value === 'all' || e.category === cats.value) && (months.value === 'all' || e.date.startsWith(months.value))
      && (status === 'all' || status === (e.type === 'expense' ? 'paid' : e.type)));
    rows($('ledger-rows'), l, true);
    const t = months.value === 'all' ? l.filter(e => e.date.slice(0, 7) <= month) : l;
    $('sum-income').textContent = signed(sum(t, 'income'));
    $('sum-expense').textContent = signed(-sum(t, 'expense', 'payable'));
    $('sum-net').textContent = brl(balance(t));
    $('results-count').textContent = l.length + ' lançamentos exibidos' + (months.value === 'all' ? ' (totais até este mês)' : '');
    $('empty-state').hidden = l.length > 0;
    $('empty-state').classList.toggle('hidden', l.length > 0);
  };
  $('search-input').oninput = cats.onchange = months.onchange = draw;
  const abas = all('[data-status-filter]'), [ativa, inativa] = [abas[0].className, abas[1].className];
  const filtrar = s => { status = s; abas.forEach(x => { const sel = x.dataset.statusFilter === s; x.className = sel ? ativa : inativa; x.setAttribute('aria-selected', sel); }); draw(); };
  abas.forEach(t => t.onclick = () => filtrar(t.dataset.statusFilter));
  $('clear-filters').onclick = () => { $('search-input').value = ''; cats.value = months.value = 'all'; filtrar('all'); };
  draw();
}

if ($('entry-form')) {
  let type = 'income';
  const num = () => {
    let v = $('entry-amount').value.replace(/[^\d.,]/g, '');
    if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
    return Number(v) || 0;
  };
  const aviso = document.createElement('p');
  aviso.style.cssText = 'font-size:13px;opacity:.8';
  $('entry-amount').parentElement.after(aviso);
  $('preview-current').textContent = brl(balance(inMonth));
  const recentes = inMonth.slice(0, 3).map(e => {
    const linha = document.createElement('div'), nome = document.createElement('span'), valor = document.createElement('span');
    linha.className = 'flex items-center justify-between gap-gutter-sm p-3 rounded-md bg-surface-container-lowest border border-outline-variant';
    nome.textContent = e.title;
    valor.textContent = signed(e.type === 'income' ? e.amount : -e.amount);
    valor.className = e.type === 'income' ? 'text-income' : 'text-expense';
    linha.append(nome, valor);
    return linha;
  });
  $('preview-recent').replaceChildren(...recentes);
  if (!recentes.length) $('preview-recent').textContent = 'Nenhum lançamento neste mês.';
  const titulo = [...document.querySelectorAll('main *')].find(n => !n.children.length && n.textContent.trim().startsWith('Novo registro'));
  if (titulo) titulo.textContent = 'Novo registro • ' + now.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const preview = () => {
    const d = type === 'income' ? num() : -num();
    $('preview-delta').textContent = signed(d);
    $('preview-total').textContent = brl(balance(inMonth) + d);
    $('amount-prefix').textContent = type === 'income' ? '+ R$' : '- R$';
    $('preview-badge-text').textContent = { income: 'Entrada', expense: 'Gasto pago', payable: 'A pagar' }[type];
    // entrada não vai para o cartão
    const cartao = $('entry-credit-card');
    cartao.disabled = type === 'income';
    if (cartao.disabled) cartao.checked = false;
    cartao.parentElement.style.opacity = cartao.disabled ? '.5' : '';
    // parcelado: deixa claro que o valor é de cada parcela
    const parcelado = $('entry-recurrence').value.startsWith('Parcelado');
    const n = Number(document.getElementById('entry-months')?.value) || 0;
    document.querySelector('label[for="entry-amount"] span').textContent = parcelado ? 'Valor de cada parcela (R$)' : 'Valor (R$)';
    aviso.hidden = !parcelado;
    aviso.textContent = `${n} parcelas de ${brl(num())} = total de ${brl(Math.round(num() * 100) * n / 100)}`;
  };
  all('[data-type]').forEach(b => b.onclick = () => { type = b.dataset.type; all('[data-type]').forEach(x => { x.setAttribute('aria-checked', x === b); x.style.outline = x === b ? '2px solid' : 'none'; }); preview(); });
  $('entry-amount').value = $('entry-title').value = '';
  const dataHoje = () => $('entry-date').value = new Date().toLocaleDateString('sv');
  dataHoje();
  $('entry-amount').oninput = preview;
  const rec = $('entry-recurrence');
  const meses = document.createElement('input');
  Object.assign(meses, { id: 'entry-months', type: 'number', min: 1, max: 120, value: 3, title: 'Quantas parcelas ou meses?', placeholder: 'Quantas parcelas ou meses?', className: rec.className });
  meses.style.marginTop = '8px';
  rec.after(meses);
  const porMeses = () => /^(Parcelado|Por número)/.test(rec.value);
  const alternar = () => { meses.style.display = porMeses() ? '' : 'none'; meses.disabled = !porMeses(); };
  rec.onchange = () => { alternar(); preview(); };
  meses.oninput = preview;
  $('entry-form').addEventListener('reset', () => setTimeout(() => { alternar(); preview(); }));
  alternar();
  const cat = $('entry-category');
  const jaTem = () => [...cat.options].map(o => o.value);
  list.forEach(e => { if (!jaTem().includes(e.category)) cat.add(new Option(e.category)); });
  cat.add(new Option('+ Nova categoria', ''));
  cat.addEventListener('change', () => {
    if (cat.value) return;
    const nome = (prompt('Nome da categoria:') || '').trim().slice(0, 60);
    if (nome && !jaTem().includes(nome)) cat.add(new Option(nome), cat.options.length - 1);
    cat.value = nome || cat.options[0].value;
  });
  $('btn-reset').onclick = () => { $('entry-form').reset(); $('entry-amount').value = $('entry-title').value = ''; dataHoje(); preview(); };
  $('entry-form').onsubmit = async ev => {
    ev.preventDefault();
    const enviar = $('entry-form').querySelector('[type=submit]');
    if (enviar.disabled) return;
    enviar.disabled = true; // evita gravar duas vezes no clique duplo
    try {
    const r = await fetch('/api/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, amount: num(), title: $('entry-title').value, category: $('entry-category').value, date: $('entry-date').value, recurrence: porMeses() ? 'Assinatura' : rec.value.startsWith('Todo mês') ? 'Sempre' : rec.value, months: Number(meses.value), card: $('entry-credit-card').checked }) });
    if (r.ok) return void (location = '/lancamentos?mes=' + $('entry-date').value.slice(0, 7));
    const erro = r.status === 401 ? 'Sua sessão expirou. Entre novamente.' : (await r.json()).error;
    alert(erro === 'Dados inválidos.' ? 'Não salvou: preencha valor, descrição, categoria e data.' : erro);
    } catch { alert('Não foi possível conectar ao servidor.'); }
    enviar.disabled = false;
  };
  preview();
}

if ($('kpi-total-expense')) {
  const draw = p => {
    const back = m => { const d = new Date(now.getFullYear(), now.getMonth() - m, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
    const l = p === 'year' ? list.filter(e => e.date.startsWith(month.slice(0, 4))) : p === 'q4' ? list.filter(e => [back(0), back(1), back(2)].includes(e.date.slice(0, 7))) : inMonth;
    const total = sum(l, 'expense', 'payable'), paid = sum(l, 'expense');
    const set = (id, t) => $(id).textContent = t;
    set('kpi-total-expense', signed(-total)); set('kpi-total-sub', new Set(l.filter(e => e.type !== 'income').map(e => e.category)).size + ' categorias no período');
    set('kpi-paid', signed(-paid)); set('kpi-paid-sub', (total ? Math.round(paid / total * 100) : 0) + '% do total previsto');
    set('kpi-payable', signed(-sum(l, 'payable'))); set('kpi-payable-sub', l.filter(e => e.type === 'payable').length + ' em aberto');
    set('kpi-saved', signed(balance(l))); set('kpi-saved-sub', 'Sobre ' + brl(sum(l, 'income')) + ' de renda');
    set('donut-total', brl(total));
  };
  all('[data-period]').forEach(t => t.onclick = () => { draw(t.dataset.period); all('[data-period]').forEach(x => x.setAttribute('aria-selected', x === t)); });
  draw('dec');
}
document.body.classList.add('pronto');
})();
