(async () => {
const main = document.querySelector('main'), page = location.pathname;
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = v => Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v);
const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
const box = (...k) => { const d = el('div', '', 'c'); d.append(...k); main.append(d); return d; };
const line = (...k) => { const d = el('div', '', 'l'); d.append(...k); return d; };
const btn = (text, fn) => Object.assign(el('button', text), { onclick: fn });
const send = async (url, method, body) => {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  if (r.ok) location.reload(); else alert((await r.json()).error || 'Não salvou.');
};
const get = async url => { const r = await fetch(url); if (r.status === 401) { location = '/login.html'; throw 0; } return r.json(); };
const hoje = new Date().toLocaleDateString('sv'), mes = hoje.slice(0, 7);
const data = d => d.split('-').reverse().join('/');
const total = l => l.reduce((a, e) => a + Math.round(e.amount * 100), 0) / 100;

if (page === '/contas') {
  const contas = (await get('/api/entries')).filter(e => e.type === 'payable').sort((a, b) => a.date.localeCompare(b.date));
  main.append(el('h1', 'Contas a pagar'));
  const faturas = [...new Set(contas.filter(e => e.card).map(e => e.date))];
  if (faturas.length) main.append(el('h3', 'Faturas do cartão'));
  faturas.slice(0, 12).forEach(d => {
    const itens = contas.filter(e => e.card && e.date === d);
    box(line(el('span', `Vence em ${data(d)} · ${itens.length} compra(s)`), line(el('b', brl(total(itens)), 'r'), btn('Pagar fatura', async () => {
      if (!confirm('Marcar a fatura inteira como paga?')) return;
      for (const e of itens) await fetch('/api/entries/' + e.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...e, type: 'expense' }) });
      location.reload();
    }))));
  });
  for (const [nome, l] of [['Vencidas', contas.filter(e => e.date < hoje)], ['Até o fim deste mês', contas.filter(e => e.date >= hoje && e.date.startsWith(mes))], ['Próximos meses', contas.filter(e => e.date.slice(0, 7) > mes)]]) {
    main.append(el('h3', `${nome}: ${brl(total(l))}`));
    l.slice(0, 40).forEach(e => box(line(el('span', `${e.title} · ${data(e.date)}`), line(el('b', brl(e.amount), 'r'), btn('Pagar', () => send('/api/entries/' + e.id, 'PUT', { ...e, type: 'expense' }))))));
    if (!l.length) box(el('span', 'Nada aqui.'));
  }
}

if (page === '/metas') {
  const metas = await get('/api/goals');
  const form = (titulo, kind) => {
    const f = el('form', '', 'c l');
    const campo = ph => Object.assign(el('input'), { placeholder: ph, required: ph !== 'Já guardado' });
    const n = campo(kind === 'reserva' ? 'Nome (ex.: Emergência)' : 'Nome (ex.: Nintendo Switch)'), v = campo('Valor da meta'), i = campo('Já guardado');
    f.append(el('b', titulo), n, v, i, el('button', 'Criar'));
    f.onsubmit = ev => { ev.preventDefault(); send('/api/goals', 'POST', { kind, name: n.value, target: num(v.value), initial: num(i.value || '0') }); };
    main.append(f);
  };
  for (const [kind, titulo] of [['reserva', 'Reserva de emergência'], ['meta', 'Metas']]) {
    main.append(el('h2', titulo));
    for (const g of metas.filter(g => g.kind === kind)) {
      const tem = g.moves.reduce((a, m) => a + m.cents, 0) / 100, bar = el('div', '', 'bar'), fill = el('i');
      fill.style.width = Math.min(tem / g.target * 100, 100) + '%'; bar.append(fill);
      const mover = sinal => () => { const v = prompt(sinal > 0 ? 'Quanto guardar?' : 'Quanto retirar?'); if (v) send(`/api/goals/${g.id}/moves`, 'POST', { amount: sinal * num(v) }); };
      box(line(el('b', g.name), el('span', `${brl(tem)} de ${brl(g.target)}`)), bar,
        line(el('span', tem >= g.target ? 'Meta batida!' : 'Faltam ' + brl(g.target - tem)), line(btn('Guardar', mover(1)), btn('Retirar', mover(-1)),
          btn('Editar', () => { const name = prompt('Nome:', g.name), v = name && prompt('Valor da meta:', String(g.target).replace('.', ',')); if (v) send('/api/goals/' + g.id, 'PUT', { name, target: num(v) }); }),
          btn('Excluir', () => confirm(`Excluir "${g.name}"?`) && send('/api/goals/' + g.id, 'DELETE')))));
    }
    form(kind === 'reserva' ? 'Nova reserva' : 'Nova meta', kind);
  }
}

if (page === '/metas') {
  const limites = await get('/api/budgets'), list = await get('/api/entries');
  main.append(el('h2', 'Limites por categoria (mês)'));
  for (const b of limites) {
    const gasto = total(list.filter(e => e.type !== 'income' && e.category === b.category && e.date.startsWith(mes)));
    const bar = el('div', '', 'bar'), fill = el('i'); fill.style.width = Math.min(gasto / b.amount * 100, 100) + '%';
    if (gasto >= b.amount * 0.8) fill.style.background = '#ff5a66'; bar.append(fill);
    box(line(el('b', b.category), line(el('span', `${brl(gasto)} de ${brl(b.amount)}`), btn('Remover', () => send('/api/budgets', 'PUT', { category: b.category, amount: 0 })))), bar);
  }
  const f = el('form', '', 'c l'), c = el('input'), v = el('input'), op = el('datalist');
  op.id = 'cats'; [...new Set(list.map(e => e.category))].forEach(x => op.append(new Option(x)));
  c.setAttribute('list', 'cats'); c.placeholder = 'Categoria'; v.placeholder = 'Limite mensal'; c.required = v.required = true;
  f.append(c, op, v, el('button', 'Salvar limite'));
  f.onsubmit = ev => { ev.preventDefault(); send('/api/budgets', 'PUT', { category: c.value, amount: num(v.value) }); };
  main.append(f);
}

if (page === '/perfil') {
  const eu = await get('/api/me');
  const form = (titulo, url, campos) => {
    const f = el('form', '', 'c'); f.append(el('h3', titulo));
    for (const [name, rotulo, type, value] of campos) {
      const l = el('label', rotulo + ' '); l.style.cssText = 'display:block;margin:8px 0';
      l.append(Object.assign(el('input'), { name, type, value: value ?? '' })); f.append(l);
    }
    f.append(el('button', 'Salvar'));
    f.onsubmit = ev => { ev.preventDefault(); send(url, 'PUT', Object.fromEntries(new FormData(f))); };
    main.append(f);
  };
  main.append(el('h1', 'Perfil'), el('p', eu.email));
  form('Seus dados e cartão', '/api/me', [['name', 'Nome', 'text', eu.name], ['close_day', 'Dia do fechamento da fatura (1 a 28)', 'number', eu.close_day], ['due_day', 'Dia do vencimento (1 a 28)', 'number', eu.due_day]]);
  form('Trocar senha', '/api/password', [['atual', 'Senha atual', 'password'], ['nova', 'Nova senha', 'password']]);
}

if (page === '/relatorios') {
  const list = await get('/api/entries');
  const seletor = Object.assign(el('input'), { type: 'month', value: mes }), area = el('div');
  main.append(el('h1', 'Relatórios'), seletor, area);
  const draw = () => {
    area.replaceChildren();
    const l = list.filter(e => e.date.startsWith(seletor.value)), ent = l.filter(e => e.type === 'income'), sai = l.filter(e => e.type !== 'income');
    const add = (...k) => area.append(box(...k));
    const ultimos = [...Array(6)].map((_, i) => { const [y, m] = seletor.value.split('-'); return new Date(y, m - 6 + i, 1).toLocaleDateString('sv').slice(0, 7); });
    const desp = ultimos.map(m => total(list.filter(e => e.type !== 'income' && e.date.startsWith(m)))), maior = Math.max(...desp, 1);
    const graf = el('div'); graf.style.cssText = 'display:flex;gap:8px;align-items:flex-end;height:150px';
    ultimos.forEach((m, i) => { const col = el('div', m.slice(5) + '/' + m.slice(2, 4)), barra = el('div'); col.style.cssText = 'flex:1;text-align:center;font-size:12px'; barra.style.cssText = `height:${desp[i] / maior * 120}px;background:#ff5a66;border-radius:4px`; barra.title = brl(desp[i]); col.prepend(barra); graf.append(col); });
    add(el('b', 'Despesas nos últimos 6 meses'), graf);
    if (total(sai)) {
      const cores = ['#ff5a66', '#f5b942', '#34d399', '#60a5fa', '#a78bfa', '#f472b6', '#9ca3af'];
      let ini = 0;
      const fatias = [...new Set(sai.map(e => e.category))].map((c, i) => { const de = ini; ini += total(sai.filter(e => e.category === c)) / total(sai) * 100; return [c, cores[i % 7], de, ini]; });
      const pizza = el('div'); pizza.style.cssText = `width:180px;height:180px;border-radius:50%;background:conic-gradient(${fatias.map(x => `${x[1]} ${x[2]}% ${x[3]}%`)})`;
      const legenda = el('div'); fatias.forEach(x => { const t = el('div', '● ' + x[0]); t.style.color = x[1]; legenda.append(t); });
      add(line(pizza, legenda));
    }
    add(line(el('span', 'Entradas'), el('b', brl(total(ent)), 'g')), line(el('span', 'Despesas'), el('b', brl(total(sai)), 'r')), line(el('span', 'Resultado'), el('b', brl(total(ent) - total(sai)))));
    area.append(el('h3', 'Despesas por categoria'));
    const cats = [...new Set(sai.map(e => e.category))].map(c => [c, total(sai.filter(e => e.category === c))]).sort((a, b) => b[1] - a[1]);
    for (const [c, v] of cats) {
      const bar = el('div', '', 'bar'), fill = el('i'); fill.style.width = v / total(sai) * 100 + '%'; fill.style.background = '#ff5a66'; bar.append(fill);
      add(line(el('span', c), el('span', `${brl(v)} (${Math.round(v / total(sai) * 100)}%)`)), bar);
    }
    if (!cats.length) add(el('span', 'Sem despesas neste mês.'));
  };
  seletor.onchange = draw; draw();
}
})();
