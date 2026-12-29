// preenche uma conta de demonstração com dados fictícios, sempre em volta da data de hoje
module.exports = (db, uid, hoje, addMonths, extend) => {
  const inicio = addMonths(hoje.slice(0, 8) + '01', -3), em = (mes, dia) => addMonths(inicio, mes).slice(0, 8) + String(dia).padStart(2, '0');
  const serie = db.prepare('INSERT INTO series(user_id,type,title,category,cents,start,made,variavel) VALUES(?,?,?,?,?,?,0,?)');
  const lanc = db.prepare('INSERT INTO entries(user_id,type,title,category,cents,date) VALUES(?,?,?,?,?,?)');
  for (const [tipo, nome, cat, valor, dia, variavel] of [
    ['income', 'Salário', 'Remuneração', 420000, 5], ['payable', 'Aluguel', 'Moradia', 110000, 10], ['payable', 'Energia elétrica', 'Moradia', 16000, 15, 1],
    ['payable', 'Internet', 'Serviços e assinaturas', 9990, 12], ['payable', 'Academia', 'Saúde', 8990, 8], ['payable', 'Streaming', 'Lazer', 3990, 20]
  ]) serie.run(uid, tipo, nome, cat, valor, em(0, dia), variavel || null);
  extend(uid);
  db.exec('BEGIN');
  let grupo = null;
  for (let i = 0; i < 10; i++) {
    const { lastInsertRowid: id } = lanc.run(uid, 'payable', `Notebook (${i + 1}/10)`, 'Equipamentos', 28990, em(i, 18));
    db.prepare('UPDATE entries SET grupo=? WHERE id=?').run(grupo ??= id, id);
  }
  const compras = [['Mercado', 'Alimentação', [41235, 38890, 45520, 30140], 3], ['Restaurante', 'Alimentação', [12800, 18650, 9790, 14320], 14], ['Combustível', 'Transporte', [22000, 18000, 24050, 15000], 9],
    ['Cinema', 'Lazer', [7600, 0, 5200, 6400], 21], ['Farmácia', 'Saúde', [5430, 3890, 0, 4720], 6]];
  for (const [nome, cat, valores, dia] of compras) valores.forEach((v, i) => { if (v && em(i, dia) <= hoje) lanc.run(uid, 'expense', nome, cat, v, em(i, dia)); });
  lanc.run(uid, 'income', 'Freelance', 'Renda extra', 65000, em(2, 17));
  db.prepare("UPDATE entries SET type='expense' WHERE user_id=? AND type='payable' AND date<?").run(uid, hoje);
  [14230, 17185, 15840].forEach((v, i) => db.prepare("UPDATE entries SET cents=? WHERE user_id=? AND title='Energia elétrica' AND date=?").run(v, uid, em(i, 15)));
  for (const [cat, v] of [['Alimentação', 80000], ['Lazer', 25000]]) db.prepare('INSERT INTO budgets VALUES(?,?,?)').run(uid, cat, v);
  for (const [tipo, nome, alvo, tem, meses] of [['reserva', 'Reserva de Emergência', 1500000, 520000], ['meta', 'Viagem de férias', 400000, 120000, 8], ['meta', 'Videogame novo', 350000, 60000, 12]]) {
    const id = db.prepare('INSERT INTO goals(user_id,kind,name,target,prazo) VALUES(?,?,?,?,?)').run(uid, tipo, nome, alvo, meses ? addMonths(hoje, meses).slice(0, 7) : null).lastInsertRowid;
    db.prepare("INSERT INTO moves(goal_id,cents,date) VALUES(?,?,'')").run(id, tem);
  }
  db.exec('COMMIT');
};
