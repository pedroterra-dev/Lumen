(() => {
const $ = id => document.getElementById(id);
const page = location.pathname.split('/').pop();
const brl = v => 'R$ ' + v.toLocaleString('pt-BR', {minimumFractionDigits: 2});
const signed = v => (v < 0 ? '- ' : '+ ') + brl(Math.abs(v));
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = s => Number(String(s).replace(/[^\d,]/g, '').replace(',', '.'));
const today = () => new Date().toLocaleDateString('sv-SE');
const day = d => d.split('-').reverse().join('/');
const sum = l => l.reduce((a, t) => a + (t.type === 'income' ? t.amount : -t.amount), 0);

async function api(url, method = 'GET', body) {
  const r = await fetch('/api/' + url, {method, headers: {'Content-Type': 'application/json'}, body: body && JSON.stringify(body)});
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && page !== 'Auth.html') location.href = '/auth/Auth.html';
  if (!r.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Confira os dados (a senha de uma conta nova precisa de 8 caracteres).');
  return data;
}

function row(t, del) {
  const income = t.type === 'income';
  const status = {income: 'Recebido', expense: 'Pago', payable: 'A pagar'}[t.type];
  const td = (x, c = '') => `<td class="px-gutter-md py-3.5 ${c}">${x}</td>`;
  return `<tr>${td(esc(t.title))}${td(esc(t.category))}${td(status)}${td(day(t.date))}${td(
    signed(income ? t.amount : -t.amount) + (del ? ` <button data-del="${t.id}" title="Excluir">✕</button>` : ''),
    'text-right font-mono ' + (income ? 'text-income' : 'text-expense'))}</tr>`;
}

// Captura o envio antes dos scripts de demonstração das telas
window.addEventListener('submit', async e => {
  const id = e.target.id;
  if (!['form-login', 'form-register', 'form-forgot', 'entry-form', 'quick-income-form'].includes(id)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const say = msg => {
    const box = $('auth-feedback') || $('save-feedback') || $('quick-income-feedback');
    if (box) { box.hidden = false; box.classList.remove('hidden'); ($('auth-feedback-text') || box).textContent = msg; }
    else alert(msg);
  };
  try {
    if (id === 'form-forgot') return say('Recuperação de senha ainda não está disponível.');
    if (id === 'form-login' || id === 'form-register') {
      const p = id === 'form-login' ? 'login' : 'reg';
      await api(p === 'login' ? 'login' : 'register', 'POST', {
        email: $(p + '-email').value, password: $(p + '-password').value,
        ...(p === 'reg' && {name: $('reg-name').value})});
      return location.href = '/dashboard/Painel.html';
    }
    const quick = id === 'quick-income-form';
    const type = quick ? 'income' : document.querySelector('.type-btn[data-selected]')?.dataset.type || 'income';
    await api('transactions', 'POST', quick
      ? {type, title: $('quick-income-desc').value || $('quick-income-kind').value, category: $('quick-income-kind').value, date: today(), amount: num($('quick-income-amount').value)}
      : {type, title: $('entry-title').value, category: $('entry-category').value, date: $('entry-date').value, amount: num($('entry-amount').value)});
    location.href = '/lancamentos/Lancamentos.html';
  } catch (err) { say(err.message); }
}, true);

document.addEventListener('click', async e => {
  // Botões da página inicial (no desenho original não levavam a lugar nenhum)
  const cta = page === 'Inicio.html' && e.target.closest('button, a[href="#"]');
  if (cta && /entrar|login|conta|começ|comec|acess|grátis|gratuit/i.test(cta.textContent)) {
    e.preventDefault();
    return location.href = '/auth/Auth.html' + (/criar|começ|comec|grátis|gratuit/i.test(cta.textContent) ? '#criar' : '');
  }
  const type = e.target.closest('.type-btn');
  if (type) document.querySelectorAll('.type-btn').forEach(b => b.toggleAttribute('data-selected', b === type));
  const del = e.target.closest('[data-del]');
  if (del && confirm('Excluir este lançamento?')) { await api('transactions/' + del.dataset.del, 'DELETE'); location.reload(); }
});

async function extrato() {
  const all = await api('transactions');
  const months = [...new Set(all.map(t => t.date.slice(0, 7)))];
  $('month-select').innerHTML = '<option value="all">Todos os meses</option>' + months.map(m => `<option value="${m}">${day(m)}</option>`).join('');
  const tabs = [...document.querySelectorAll('.status-tab')];
  let status = 'all';
  const draw = () => {
    const q = $('search-input').value.toLowerCase(), c = $('category-select').value, m = $('month-select').value;
    const list = all.filter(t => (t.title + ' ' + t.category).toLowerCase().includes(q)
      && (c === 'all' || t.category.startsWith(c)) && (m === 'all' || t.date.startsWith(m))
      && (status === 'all' || status === (t.type === 'expense' ? 'paid' : t.type)));
    const income = list.filter(t => t.type === 'income');
    $('ledger-rows').innerHTML = list.map(t => row(t, true)).join('');
    $('sum-income').textContent = signed(sum(income));
    $('sum-expense').textContent = signed(sum(list.filter(t => t.type !== 'income')));
    $('sum-net').textContent = signed(sum(list));
    $('results-count').textContent = list.length + ' lançamentos';
    if ($('empty-state')) { $('empty-state').hidden = !!list.length; $('empty-state').classList.toggle('hidden', !!list.length); }
  };
  ['search-input', 'category-select', 'month-select'].forEach(i => $(i).addEventListener('input', draw));
  tabs.forEach(b => b.addEventListener('click', () => { status = Object.values(b.dataset)[0] || 'all'; tabs.forEach(x => x.style.opacity = x === b ? 1 : .6); draw(); }));
  $('clear-filters').addEventListener('click', () => { $('search-input').value = ''; $('category-select').value = $('month-select').value = status = 'all'; draw(); });
  draw();
}

async function painel() {
  $('quick-income-amount').value = $('quick-income-desc').value = '';
  const all = await api('transactions');
  const income = all.filter(t => t.type === 'income');
  $('kpi-net-balance').textContent = brl(sum(all));
  $('kpi-income-total').textContent = signed(sum(income));
  $('kpi-income-count').textContent = income.length + ' lançamentos';
  const tabs = document.querySelectorAll('.dash-tab');
  const draw = f => $('dash-ledger-body').innerHTML = all.filter(t => f === 'all' || (f === 'income') === (t.type === 'income')).slice(0, 8).map(t => row(t)).join('');
  tabs.forEach(b => b.addEventListener('click', () => draw(b.dataset.filter)));
  draw('all');
}

// Login e cadastro: a tela inteira cabe na janela, sem rolagem
function fitAuth() {
  const box = document.body.firstElementChild;
  document.documentElement.style.overflow = document.body.style.overflow = 'hidden';
  const fit = () => {
    box.style.cssText = 'zoom:1;min-height:0;height:auto';
    const zoom = Math.min(1, innerHeight / box.scrollHeight);
    box.style.cssText = `zoom:${zoom};min-height:0;height:${innerHeight / zoom}px`;
  };
  addEventListener('resize', fit);
  addEventListener('load', fit);
  document.addEventListener('click', () => setTimeout(fit)); // troca de aba muda a altura
  document.addEventListener('submit', () => setTimeout(fit, 300), true);
  fit();
}

// Página inicial: a barra do topo só aparece quando a página está no topo
function hideHeader() {
  const header = document.querySelector('header');
  header.style.transition = 'transform .3s';
  const update = () => header.style.transform = scrollY > 10 ? 'translateY(-100%)' : '';
  addEventListener('scroll', update, {passive: true});
  update();
}

document.addEventListener('DOMContentLoaded', async () => {
  if (location.hash === '#criar') document.querySelector('.auth-tab[data-mode="register"]')?.click();
  if (page === 'Auth.html') fitAuth();
  if (page === 'Inicio.html') hideHeader();
  if (['Auth.html', 'Inicio.html'].includes(page)) return;
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:99;background:#1e293b;color:#fff;padding:8px 14px;border-radius:8px;font-size:13px';
  const demo = {'Lancamentos.html': '', 'AdicionarLancamento.html': ''}[page] === undefined;
  bar.innerHTML = (demo ? (page === 'Painel.html' ? 'Parte deste painel ainda é exemplo · ' : 'Tela com dados de exemplo · ') : '') + '<a href="/dashboard/Painel.html">Painel</a> · <a href="/lancamentos/Lancamentos.html">Extrato</a> · <a href="/adicionar-lancamento/AdicionarLancamento.html">Novo</a> · <button>Sair</button>';
  bar.querySelector('button').onclick = async () => { await api('logout', 'POST'); location.href = '/auth/Auth.html'; };
  document.body.append(bar);
  if (page === 'Lancamentos.html') extrato();
  if (page === 'Painel.html') painel();
  if (page === 'AdicionarLancamento.html') {
    ['entry-amount', 'entry-title'].forEach(i => $(i).value = '');
    $('entry-date').value = today();
  }
});
})();
