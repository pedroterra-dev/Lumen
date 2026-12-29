// preenche uma conta de demonstração com dados fictícios, sempre em volta da data de hoje
module.exports = async (q, uid, hoje, addMonths, extend) => {
  const inicio = addMonths(hoje.slice(0, 8) + '01', -3), em = (mes, dia) => addMonths(inicio, mes).slice(0, 8) + String(dia).padStart(2, '0');
  await q.inserir('series', ['user_id', 'type', 'title', 'category', 'cents', 'start', 'made', 'variavel'], [
    ['income', 'Salário', 'Remuneração', 420000, 5], ['payable', 'Aluguel', 'Moradia', 110000, 10], ['payable', 'Energia elétrica', 'Moradia', 16000, 15, 1],
    ['payable', 'Internet', 'Serviços e assinaturas', 9990, 12], ['payable', 'Academia', 'Saúde', 8990, 8], ['payable', 'Streaming', 'Lazer', 3990, 20]
  ].map(([tipo, nome, cat, valor, dia, variavel]) => [uid, tipo, nome, cat, valor, em(0, dia), 0, variavel || null]));
  await extend(q, uid);
  const lancar = linhas => q.inserir('entries', ['user_id', 'type', 'title', 'category', 'cents', 'date'], linhas.map(l => [uid, ...l]));
  const parcelas = await lancar(Array.from({ length: 10 }, (_, i) => ['payable', `Notebook (${i + 1}/10)`, 'Equipamentos', 28990, em(i, 18)]));
  await q.run(`UPDATE entries SET grupo=? WHERE id IN (${parcelas.map(() => '?').join()})`, parcelas[0], ...parcelas);
  const compras = [['Mercado', 'Alimentação', [41235, 38890, 45520, 30140], 3], ['Restaurante', 'Alimentação', [12800, 18650, 9790, 14320], 14], ['Combustível', 'Transporte', [22000, 18000, 24050, 15000], 9],
    ['Cinema', 'Lazer', [7600, 0, 5200, 6400], 21], ['Farmácia', 'Saúde', [5430, 3890, 0, 4720], 6]];
  await lancar([...compras.flatMap(([nome, cat, valores, dia]) => valores.map((v, i) => ['expense', nome, cat, v, em(i, dia)]).filter(l => l[3] && l[4] <= hoje)),
    ['income', 'Freelance', 'Renda extra', 65000, em(2, 17)]]);
  await q.run("UPDATE entries SET type='expense' WHERE user_id=? AND type='payable' AND date<?", uid, hoje);
  for (const [i, v] of [14230, 17185, 15840].entries()) await q.run("UPDATE entries SET cents=? WHERE user_id=? AND title='Energia elétrica' AND date=?", v, uid, em(i, 15));
  await q.run('INSERT INTO budgets VALUES(?,?,?),(?,?,?)', uid, 'Alimentação', 80000, uid, 'Lazer', 25000);
  const metas = await q.inserir('goals', ['user_id', 'kind', 'name', 'target', 'prazo'], [['reserva', 'Reserva de Emergência', 1500000], ['meta', 'Viagem de férias', 400000, 8], ['meta', 'Videogame novo', 350000, 12]]
    .map(([tipo, nome, alvo, meses]) => [uid, tipo, nome, alvo, meses ? addMonths(hoje, meses).slice(0, 7) : null]));
  await q.inserir('moves', ['goal_id', 'cents', 'date'], [520000, 120000, 60000].map((tem, i) => [metas[i], tem, '']));
};
