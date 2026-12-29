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
const now = new Date(), month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
const sum = (l, ...t) => l.filter(e => t.includes(e.type)).reduce((a, e) => a + Math.round(e.amount * 100), 0) / 100;
const inMonth = list.filter(e => e.date.startsWith(month));
const balance = l => sum(l, 'income') - sum(l, 'expense', 'payable');
const label = { income: 'Recebido', expense: 'Pago', payable: 'A pagar' };
const fmtDate = d => d.split('-').reverse().join('/');
function rows(body, l) {
  body.replaceChildren(...l.map(e => {
    const tr = document.createElement('tr');
    const v = e.type === 'income' ? e.amount : -e.amount;
    const hoje = new Date().toLocaleDateString('sv');
    [e.title, e.category, e.type === 'income' && e.date > hoje ? 'A receber' : label[e.type], fmtDate(e.date), signed(v)].forEach((text, i) => {
      const td = tr.insertCell(); td.textContent = text;
      td.className = 'px-gutter-md py-3.5 text-body-sm ' + (i === 4 ? (v > 0 ? 'text-income text-right' : 'text-expense text-right') : 'text-on-surface');
    });
    const botao = (texto, acao) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = texto; b.onclick = acao;
      b.style.cssText = 'margin-left:8px;padding:4px 10px;border-radius:6px;border:1px solid #6b3a40;background:transparent;color:#ff7b86;font-size:12px;white-space:nowrap;cursor:pointer';
      return b;
    };
    const apagar = async futuros => { await fetch('/api/entries/' + e.id + (futuros ? '?futuros=1' : ''), { method: 'DELETE' }); location.reload(); };
    const proximos = e.grupo ? list.filter(o => o.grupo === e.grupo && o.date >= e.date) : [];
    const excluir = botao('Excluir', () => {
      const opcoes = [botao('Só este', () => apagar())];
      if (e.series) opcoes.push(botao('Encerrar a partir deste mês', () => apagar(true)));
      else if (proximos.length > 1) opcoes.push(botao(`Este e os próximos (${proximos.length})`, () => apagar(true)));
      opcoes.push(botao('Cancelar', () => location.reload()));
      excluir.replaceWith(...opcoes);
    });
    if (e.type === 'payable') {
      const paguei = botao('Paguei', async () => { if (await pagarConta(e)) location.reload(); });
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
    return tr;
  }));
}

function abrirEdicao(e) {
  const d = document.createElement('dialog');
  d.style.cssText = 'background:#121316;color:#eee;border:1px solid #3a3d45;border-radius:12px;padding:20px;width:300px';
  d.innerHTML = '<form style="display:grid;gap:10px"><b>Editar lançamento</b><input name="title" required maxlength="120"><input name="category" required maxlength="60"><input name="amount" type="number" step="0.01" min="0.01" required><input name="date" type="date" required><label>Aplicar em<select name="escopo"></select></label><button>Salvar</button><button type="button" name="fechar">Cancelar</button></form>';
  const f = d.firstChild;
  f.querySelectorAll('input,select,button').forEach(i => i.style.cssText = 'background:#1c1e24;color:#eee;border:1px solid #3a3d45;border-radius:8px;padding:8px');
  for (const k of ['title', 'category', 'amount', 'date']) f.elements[k].value = e[k];
  const escopo = f.elements.escopo, parcelas = e.grupo ? list.filter(o => o.grupo === e.grupo) : [], depois = parcelas.filter(o => o.date > e.date).length;
  escopo.style.width = '100%';
  escopo.add(new Option('Só este lançamento', ''));
  if (e.series) escopo.add(new Option('Este e os próximos meses', 'futuros'));
  if (depois && depois < parcelas.length - 1) escopo.add(new Option(`Este e os próximos (${depois + 1})`, 'futuros'));
  if (parcelas.length > 1) escopo.add(new Option(`Todas as parcelas (${parcelas.length}), inclusive pagas`, 'todas'));
  escopo.parentElement.hidden = escopo.options.length < 2;
  f.elements.fechar.onclick = () => d.remove();
  f.onsubmit = async ev => {
    ev.preventDefault();
    const { escopo: alcance, ...dados } = Object.fromEntries(new FormData(f));
    const r = await fetch(`/api/entries/${e.id}${alcance ? `?${alcance}=1` : ''}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...e, ...dados }) });
    if (r.ok) location.reload(); else alert('Não salvou. Confira os campos.');
  };
  document.body.append(d); d.showModal();
}

if ($('ledger-rows')) {
  let status = 'all';
  const cats = $('category-select'), months = $('month-select');
  cats.replaceChildren(new Option('Todas as categorias', 'all'), ...[...new Set(list.map(e => e.category))].map(c => new Option(c)));
  months.replaceChildren(...[...new Set([month, ...list.map(e => e.date.slice(0, 7))])].sort().reverse().map(m => new Option(m.split('-').reverse().join('/'), m)), new Option('Todos os meses', 'all'));
  const pedido = new URLSearchParams(location.search).get('mes');
  months.value = [...months.options].some(o => o.value === pedido) ? pedido : month;
  const draw = () => {
    const q = $('search-input').value.toLowerCase();
    const l = list.filter(e => (e.title + ' ' + e.category).toLowerCase().includes(q)
      && (cats.value === 'all' || e.category === cats.value) && (months.value === 'all' || e.date.startsWith(months.value))
      && (status === 'all' || status === (e.type === 'expense' ? 'paid' : e.type)));
    rows($('ledger-rows'), l);
    history.replaceState(null, '', '?mes=' + months.value); // mantém o mês ao recarregar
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
    // verde para entrada (ou saldo positivo), vermelho para gasto (ou saldo negativo)
    const pintar = (id, verde, classes) => { for (const cor of ['income', 'expense']) for (const c of classes(cor)) $(id).classList.toggle(c, verde === (cor === 'income')); };
    pintar('preview-badge', type === 'income', cor => [`bg-${cor}-container`, `text-on-${cor}-container`]);
    for (const id of ['amount-prefix', 'preview-delta']) pintar(id, type === 'income', cor => [`text-${cor}`]);
    pintar('preview-total', balance(inMonth) + d >= 0, cor => [`text-${cor}`]);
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
  // só o tipo escolhido fica colorido: verde para entrada, vermelho para gasto
  const pintarTipo = (b, ativo) => {
    b.setAttribute('aria-checked', ativo);
    const cor = b.dataset.type === 'income' ? 'income' : 'expense';
    for (const c of [`bg-${cor}-container`, `text-on-${cor}-container`, `border-${cor}`]) b.classList.toggle(c, ativo);
    for (const c of ['bg-surface-container-lowest', 'text-on-surface-variant', 'border-outline-variant', 'hover:text-on-surface']) b.classList.toggle(c, !ativo);
  };
  all('[data-type]').forEach(b => b.onclick = () => { type = b.dataset.type; all('[data-type]').forEach(x => { pintarTipo(x, x === b); }); listarCategorias(); mostrarVariavel(); preview(); });
  $('entry-amount').value = $('entry-title').value = '';
  const dataHoje = () => $('entry-date').value = new Date().toLocaleDateString('sv');
  dataHoje();
  $('entry-amount').oninput = preview;
  const rec = $('entry-recurrence');
  const meses = document.createElement('input');
  Object.assign(meses, { id: 'entry-months', type: 'number', min: 1, max: 120, value: 3, title: 'Quantas parcelas ou meses?', placeholder: 'Quantas parcelas ou meses?', className: rec.className });
  meses.style.marginTop = '8px';
  rec.after(meses);
  // conta que se repete com valor diferente: o valor lançado vira estimativa
  const variavel = $('entry-credit-card').closest('label').cloneNode(true), muda = variavel.querySelector('input');
  muda.id = 'entry-variable'; variavel.querySelector('span').textContent = 'O valor muda todo mês (ex.: luz, água)';
  meses.after(variavel);
  const mostrarVariavel = () => { variavel.style.display = rec.value.startsWith('Todo mês') && type !== 'income' ? '' : 'none'; if (variavel.style.display) muda.checked = false; };
  const porMeses = () => /^(Parcelado|Por número)/.test(rec.value);
  const alternar = () => { mostrarVariavel(); meses.style.display = porMeses() ? '' : 'none'; meses.disabled = !porMeses(); };
  rec.onchange = () => { alternar(); preview(); };
  meses.oninput = preview;
  $('entry-form').addEventListener('reset', () => setTimeout(() => { alternar(); preview(); }));
  alternar();
  const cat = $('entry-category');
  // só as categorias que combinam com o tipo: as básicas, as já usadas e as criadas agora
  const basicas = { income: ['Remuneração', 'Renda extra'], saida: ['Alimentação', 'Moradia', 'Serviços e assinaturas', 'Cartão de crédito'] }, novas = [];
  const jaTem = () => [...cat.options].map(o => o.value);
  const listarCategorias = () => {
    const entrada = type === 'income', antes = cat.value;
    const usadas = list.filter(e => (e.type === 'income') === entrada).map(e => e.category);
    cat.replaceChildren(...[...new Set([...basicas[entrada ? 'income' : 'saida'], ...usadas, ...novas])].map(c => new Option(c, c)), new Option('+ Nova categoria', ''));
    cat.value = antes && jaTem().includes(antes) ? antes : cat.options[0].value;
  };
  listarCategorias();
  cat.addEventListener('change', () => {
    if (cat.value) return;
    const nome = (prompt('Nome da categoria:') || '').trim().slice(0, 60);
    if (nome && !jaTem().includes(nome)) { novas.push(nome); cat.add(new Option(nome, nome), cat.options.length - 1); }
    cat.value = nome || cat.options[0].value;
  });
  $('btn-reset').onclick = () => { $('entry-form').reset(); $('entry-amount').value = $('entry-title').value = ''; dataHoje(); preview(); };
  $('entry-form').onsubmit = async ev => {
    ev.preventDefault();
    const enviar = $('entry-form').querySelector('[type=submit]');
    if (enviar.disabled) return;
    enviar.disabled = true; // evita gravar duas vezes no clique duplo
    try {
    const r = await fetch('/api/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, amount: num(), title: $('entry-title').value, category: $('entry-category').value, date: $('entry-date').value, recurrence: porMeses() ? 'Assinatura' : rec.value.startsWith('Todo mês') ? 'Sempre' : rec.value, months: Number(meses.value), card: $('entry-credit-card').checked, variavel: muda.checked }) });
    if (r.ok) return void (location = '/lancamentos?mes=' + $('entry-date').value.slice(0, 7));
    const erro = r.status === 401 ? 'Sua sessão expirou. Entre novamente.' : (await r.json()).error;
    alert(erro === 'Dados inválidos.' ? 'Não salvou: preencha valor, descrição, categoria e data.' : erro);
    } catch { alert('Não foi possível conectar ao servidor.'); }
    enviar.disabled = false;
  };
  preview();
}

document.body.classList.add('pronto');
})();
