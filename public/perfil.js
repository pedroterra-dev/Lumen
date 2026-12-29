(async () => {
const $ = id => document.getElementById(id);
const res = await fetch('/api/me');
if (!res.ok) return location.replace('/login.html');
const eu = await res.json();
$('user-name').value = eu.name || ''; $('user-email').value = eu.email;
$('card-closing').value = eu.close_day || ''; $('card-due').value = eu.due_day || '';
// iniciais no círculo do topo da página
const avatar = [...document.querySelectorAll('main *')].find(n => !n.children.length && n.textContent.trim() === 'PH');
if (avatar) avatar.textContent = (eu.name || eu.email).split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase();
document.querySelectorAll('a[href="/login.html"]').forEach(a => a.onclick = async ev => { ev.preventDefault(); await fetch('/api/logout', { method: 'POST' }); location = '/login.html'; });
const put = async (url, body) => {
  const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) alert((await r.json()).error || 'Não salvou.');
  return r.ok;
};
const salvar = (form, msg, fn) => $(form).onsubmit = async ev => { ev.preventDefault(); $(msg).hidden = true; if (await fn()) $(msg).hidden = false; };
const dados = () => ({ name: $('user-name').value, close_day: $('card-closing').value, due_day: $('card-due').value });
// backup e restauração
const fazer = [...document.querySelectorAll('main button')].find(b => /fazer backup/i.test(b.textContent));
fazer.onclick = () => location = '/api/backup';
const arquivo = document.querySelector('input[type=file]');
arquivo.onchange = async () => {
  const f = arquivo.files[0];
  if (!f || !confirm('Restaurar vai SUBSTITUIR seus lançamentos e metas pelos do arquivo. Continuar?')) return (arquivo.value = '');
  if (f.size > 4e6) return alert('Arquivo grande demais (máx. 4 MB).');
  const r = await fetch('/api/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: await f.text() });
  alert(r.ok ? 'Backup restaurado.' : (await r.json()).error);
  location.reload();
};
// excluir a conta: pede a senha e uma confirmação
const area = document.createElement('form');
area.id = 'delete-account-form';
area.style.cssText = 'margin-top:32px;padding:20px;border:1px solid #6b3a40;border-radius:12px;display:flex;flex-wrap:wrap;gap:12px;align-items:center';
area.innerHTML = '<div style="flex-basis:100%"><b style="color:#ff7b86">Excluir minha conta</b><p style="font-size:13px;opacity:.8">Apaga seus lançamentos, metas e limites. Não dá para desfazer.</p></div><input type="password" name="senha" placeholder="Sua senha" required autocomplete="current-password" style="background:#1c1e24;color:#eee;border:1px solid #3a3d45;border-radius:8px;padding:8px"><button style="padding:8px 14px;border-radius:8px;border:1px solid #6b3a40;color:#ff7b86;cursor:pointer">Excluir conta</button>';
$('password-form').closest('main').firstElementChild.append(area);
area.onsubmit = async ev => {
  ev.preventDefault();
  if (!confirm('Excluir sua conta e todos os dados? Não dá para desfazer.')) return;
  const r = await fetch('/api/me', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha: area.elements.senha.value }) });
  if (r.ok) location = '/login.html'; else alert((await r.json()).error || 'Não foi possível excluir.');
};
salvar('profile-form', 'profile-saved-msg', () => put('/api/me', dados()));
salvar('card-dates-form', 'card-saved-msg', () => put('/api/me', dados()));
salvar('password-form', 'pass-saved-msg', async () => {
  if ($('pass-new').value !== $('pass-confirm').value) return alert('A confirmação não é igual à nova senha.');
  const ok = await put('/api/password', { atual: $('pass-current').value, nova: $('pass-new').value });
  if (ok) $('password-form').reset();
  return ok;
});
if (eu.demo) { area.remove(); $('password-form').remove(); } // a demonstração não tem senha
document.body.classList.add('pronto');
})();
