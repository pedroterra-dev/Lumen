// o menu já vem pronto do servidor; aqui ficam só os cliques
(() => {
  const sair = document.getElementById('sair');
  if (sair) sair.onclick = async () => { await fetch('/api/logout', { method: 'POST' }); location = '/login.html'; };
})();
