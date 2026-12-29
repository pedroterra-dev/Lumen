// Copia o dados.db antigo (SQLite) para o PostgreSQL e confere linha por linha. O dados.db só é lido.
// Uso: node migrar.js            → banco do computador (dados-pg/)
//      node --env-file=.env migrar.js → Neon (com DATABASE_URL no .env)
const { DatabaseSync } = require('node:sqlite'), path = require('path'), assert = require('assert');
const antigo = new DatabaseSync(process.argv[2] || path.join(__dirname, 'dados.db'), { readOnly: true }), db = require('./db');
const TABELAS = {
  users: ['id', 'email', 'hash', 'name', 'close_day', 'due_day'],
  series: ['id', 'user_id', 'type', 'title', 'category', 'cents', 'start', 'made', 'card', 'variavel'],
  entries: ['id', 'user_id', 'type', 'title', 'category', 'cents', 'date', 'series', 'card', 'grupo'],
  budgets: ['user_id', 'category', 'cents'],
  goals: ['id', 'user_id', 'kind', 'name', 'target', 'prazo'],
  moves: ['id', 'goal_id', 'cents', 'date']
};
const REAIS = '(SELECT id FROM users WHERE demo IS NULL)'; // contas de demonstração não vão
const filtro = { users: `id IN ${REAIS}`, moves: `goal_id IN (SELECT id FROM goals WHERE user_id IN ${REAIS})` };
(async () => {
  await db.tx(async q => {
    if ((await q.get('SELECT COUNT(*) n FROM users')).n) throw new Error('O banco de destino já tem contas. Nada foi alterado.');
    for (const [t, cols] of Object.entries(TABELAS)) {
      const ordem = cols.includes('id') ? 'id' : cols.slice(0, 2).join();
      const linhas = antigo.prepare(`SELECT ${cols.join()} FROM ${t} WHERE ${filtro[t] || `user_id IN ${REAIS}`} ORDER BY ${ordem}`).all().map(l => cols.map(c => l[c]));
      for (const l of linhas) await q.run(`INSERT INTO ${t}(${cols.join()}) VALUES(${cols.map(() => '?').join()})`, ...l);
      if (cols.includes('id')) await q.get(`SELECT setval(pg_get_serial_sequence('${t}','id'), (SELECT COALESCE(MAX(id),0)+1 FROM ${t}), false)`);
      const chave = l => JSON.stringify(l), novas = (await q.all(`SELECT ${cols.join()} FROM ${t}`)).map(l => cols.map(c => l[c]));
      assert.deepStrictEqual(novas.map(chave).sort(), linhas.map(chave).sort(), `Diferença em ${t}`);
      console.log(`${t}: ${linhas.length} copiadas e conferidas`);
    }
  });
  await db.fechar(); console.log('Pronto. Entre de novo com o mesmo e-mail e senha.');
})().catch(async e => { console.error('Nada foi gravado:', e.message); process.exitCode = 1; await db.fechar().catch(() => {}); });
