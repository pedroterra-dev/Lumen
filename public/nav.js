// o menu já vem pronto do servidor; aqui ficam só os cliques
(() => {
  const sair = document.getElementById('sair');
  if (sair) sair.onclick = async () => { await fetch('/api/logout', { method: 'POST' }); location = '/login.html'; };
  document.querySelectorAll('a, button').forEach(x => {
    if (!/baixar planilha/i.test(x.textContent) || x.closest('header')) return;
    if (x.tagName === 'A') x.href = '/api/export.csv'; else x.onclick = () => location = '/api/export.csv';
  });
})();
