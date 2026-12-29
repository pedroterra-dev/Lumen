const express = require('express'), fs = require('fs'), path = require('path'), crypto = require('crypto');
// fuso usado para "hoje" (servidores na nuvem costumam estar em UTC)
process.env.TZ = process.env.APP_TZ || 'America/Sao_Paulo';
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const db = new DatabaseSync(process.env.DB_FILE || path.join(__dirname, 'dados.db'));
db.exec(`PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS entries(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
 type TEXT NOT NULL CHECK(type IN('income','expense','payable')), title TEXT NOT NULL, category TEXT NOT NULL,
 cents INTEGER NOT NULL CHECK(cents>0), date TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS series(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, type TEXT, title TEXT, category TEXT, cents INTEGER, start TEXT, made INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS goals(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, target INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS moves(id INTEGER PRIMARY KEY, goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE, cents INTEGER NOT NULL, date TEXT NOT NULL);`);
if (!db.prepare('PRAGMA table_info(entries)').all().some(c => c.name === 'series')) db.exec('ALTER TABLE entries ADD COLUMN series INTEGER');
db.exec('CREATE TABLE IF NOT EXISTS budgets(user_id INTEGER, category TEXT, cents INTEGER NOT NULL, PRIMARY KEY(user_id,category))');
for (const [t, c, tipo] of [['users','name','TEXT'],['users','close_day','INTEGER'],['users','due_day','INTEGER'],['entries','card','INTEGER'],['series','card','INTEGER'],['series','variavel','INTEGER'],['goals','prazo','TEXT'],['users','demo','INTEGER']])
  if (!db.prepare(`PRAGMA table_info(${t})`).all().some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${tipo}`);
const semGrupo = !db.prepare('PRAGMA table_info(entries)').all().some(c => c.name === 'grupo');
if (semGrupo) db.exec('ALTER TABLE entries ADD COLUMN grupo INTEGER');
const app = express();
const PROD = process.env.NODE_ENV === 'production';
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
app.use((req, res, next) => {
  if (PROD && !req.secure) return res.redirect(301, 'https://' + req.headers.host + req.originalUrl);
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'" });
  if (PROD) res.set('Strict-Transport-Security', 'max-age=31536000');
  if (req.path.startsWith('/api/')) {
    // alterações só são aceitas quando partem do próprio site
    const origem = req.get('Sec-Fetch-Site');
    if (req.method !== 'GET' && origem && origem !== 'same-origin') return res.status(403).json({ error: 'Pedido recusado.' });
  }
  next();
});
const small = express.json({ limit: '10kb' }), big = express.json({ limit: '5mb' });
app.use((req, res, next) => (req.path === '/api/restore' ? next() : small(req, res, next)));
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const scrypt = (p, salt) => crypto.scryptSync(p, salt, 32).toString('hex');
const hashPass = p => bcrypt.hashSync(p, 12);
const DUMMY = hashPass(crypto.randomBytes(16).toString('hex'));
function checkPass(p, hash) {
  if (hash.startsWith('$2')) return bcrypt.compareSync(p, hash);
  const [salt, h] = hash.split(':');
  return crypto.timingSafeEqual(Buffer.from(scrypt(p, salt)), Buffer.from(h));
}
// devolve o motivo da recusa, ou nada se a senha serve
const COMUNS = /^(senha|password|qwerty\w*|asdf\w*|abc|abcd\w*|admin|brasil|lumen|mudar|teste|iloveyou|teamo|flamengo|corinthians|palmeiras|saopaulo|123mudar|q1w2e3r4\w*|1q2w3e4r\w*)[\d!@#.]*$/i;
function senhaFraca(p, email) {
  if (p.length < 8) return 'A senha precisa de 8 caracteres ou mais.';
  if (Buffer.byteLength(p) > 72) return 'A senha pode ter no máximo 72 caracteres.'; // o bcrypt ignora o que passa disso
  if ([email, email.split('@')[0]].includes(p.toLowerCase())) return 'A senha não pode ser o seu e-mail.';
  if (/^(.)\1+$/.test(p) || (/^\d+$/.test(p) && p.length < 12) || COMUNS.test(p)) return 'Essa senha é muito fácil de adivinhar. Misture palavras e números.';
}
const cookie = req => /(?:^|; )sid=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1] || '';

function startSession(res, id) {
  const t = crypto.randomBytes(32).toString('hex'), age = 7 * 864e5;
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(sha(t), id, Date.now() + age);
  res.cookie('sid', t, { httpOnly: true, sameSite: 'strict', maxAge: age, secure: process.env.NODE_ENV === 'production' });
  res.json({ ok: true });
}
const tries = new Map(), falhas = new Map(); // tentativas por IP e senhas erradas por conta
setInterval(() => { for (const m of [tries, falhas]) for (const [k, t] of m) if (Date.now() > t.until) m.delete(k); }, 9e5).unref();
function limit(req, res, next) {
  const now = Date.now(); let t = tries.get(req.ip);
  if (!t || now > t.until) tries.set(req.ip, t = { n: 0, until: now + 9e5 });
  // login e troca de senha que dão certo não contam como tentativa
  if (!['/api/register', '/api/demo'].includes(req.path)) res.on('finish', () => { if (res.statusCode < 400) t.n--; });
  if (++t.n > 10) return res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos.' });
  next();
}
app.post('/api/register', limit, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase(), pass = String(req.body?.password || '');
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 200) return res.status(400).json({ error: 'Informe um e-mail válido.' });
  const motivo = senhaFraca(pass, email);
  if (motivo) return res.status(400).json({ error: motivo });
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return res.status(409).json({ error: 'E-mail já cadastrado.' });
  const r = db.prepare('INSERT INTO users(email,hash) VALUES(?,?)').run(email, hashPass(pass));
  db.prepare('UPDATE users SET name=? WHERE id=?').run(String(req.body?.name || '').trim().slice(0, 60), r.lastInsertRowid);
  startSession(res, r.lastInsertRowid);
});
app.post('/api/login', limit, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase(), pass = String(req.body?.password || '');
  // mesma conta atacada a partir de vários IPs (vale também para e-mail inexistente, para não revelar quem tem conta)
  const chave = sha(email); let f = falhas.get(chave);
  if (!f || Date.now() > f.until) f = { n: 0, until: Date.now() + 9e5 };
  if (f.n >= 20) return res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos.' });
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const ok = checkPass(pass, u ? u.hash : DUMMY);
  if (!u || !ok) { f.n++; falhas.set(chave, f); }
  else falhas.delete(chave);
  if (!u || !ok) return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  if (!u.hash.startsWith('$2')) db.prepare('UPDATE users SET hash=? WHERE id=?').run(hashPass(pass), u.id);
  startSession(res, u.id);
});
// demonstração: cada visitante recebe uma conta própria com dados fictícios, apagada ao sair ou em 24 horas
function apagarUsuario(uid) {
  db.exec('BEGIN');
  for (const t of ['entries', 'series', 'budgets', 'goals', 'sessions']) db.prepare(`DELETE FROM ${t} WHERE user_id=?`).run(uid);
  db.prepare('DELETE FROM users WHERE id=?').run(uid);
  db.exec('COMMIT');
}
function limparDemos(manter = 200) {
  db.prepare('SELECT id,demo FROM users WHERE demo IS NOT NULL ORDER BY demo DESC,id DESC').all().forEach((u, i) => { if (i >= manter || u.demo < Date.now() - 864e5) apagarUsuario(u.id); });
}
app.post('/api/demo', limit, (req, res) => {
  limparDemos(199);
  const id = db.prepare('INSERT INTO users(email,hash,name,demo) VALUES(?,?,?,?)').run(`demo-${crypto.randomBytes(8).toString('hex')}@demo.invalid`, DUMMY, 'Visitante', Date.now()).lastInsertRowid;
  require('./demo')(db, id, today(), addMonths, extend);
  startSession(res, id);
});
const sessao = req => db.prepare('SELECT u.id,u.demo FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?').get(sha(cookie(req)), Date.now());
app.post('/api/logout', (req, res) => {
  const u = sessao(req);
  if (u?.demo) apagarUsuario(u.id);
  db.prepare('DELETE FROM sessions WHERE token=?').run(sha(cookie(req)));
  res.clearCookie('sid').json({ ok: true });
});
const auth = (req, res, next) => {
  const s = db.prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?').get(sha(cookie(req)), Date.now());
  if (!s) return res.status(401).json({ error: 'Não autenticado.' });
  // só com login: em resposta 401 a visitantes, o no-store travava a página inicial no Edge
  res.set('Cache-Control', 'no-store'); // dados financeiros não ficam guardados no navegador
  req.uid = s.user_id; next();
};

function parse(b = {}) {
  const e = { type: b.type, title: String(b.title || '').trim(), category: String(b.category || '').trim(), cents: Math.round(Number(b.amount) * 100), date: String(b.date || '') };
  const d = new Date(e.date + 'T00:00:00Z');
  const ok = ['income', 'expense', 'payable'].includes(e.type) && e.title && e.title.length <= 120 && e.category && e.category.length <= 60
    && Number.isSafeInteger(e.cents) && e.cents > 0 && /^\d{4}-\d\d-\d\d$/.test(e.date) && !isNaN(d) && e.date >= '2000' && e.date < '2101' && d.toISOString().startsWith(e.date);
  return ok ? e : null;
}
function addMonths(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
// parcelas da mesma compra dividem o mesmo "grupo"; aqui ligamos as que foram gravadas antes disso existir
const PARCELA = / \((\d+)\/(\d+)\)$/;
function agruparAntigas(uid) {
  const marcar = db.prepare('UPDATE entries SET grupo=? WHERE id=?');
  const l = db.prepare('SELECT * FROM entries WHERE user_id=? AND grupo IS NULL AND series IS NULL ORDER BY id').all(uid);
  const conjuntos = new Map(), anuais = [];
  for (const e of l) {
    const p = PARCELA.exec(e.title);
    if (p) { // mesmo nome, mesmo total de parcelas e mesmo mês de início
      const inicio = Number(e.date.slice(0, 4)) * 12 + Number(e.date.slice(5, 7)) - Number(p[1]);
      const chave = JSON.stringify([e.title.replace(PARCELA, ''), p[2], inicio]);
      conjuntos.set(chave, [...(conjuntos.get(chave) || []), { ...e, i: p[1] }]);
      continue;
    }
    const ultimo = anuais.at(-1)?.at(-1); // repetição anual: gravadas em sequência, 12 meses entre elas
    if (ultimo && ultimo.id === e.id - 1 && ultimo.title === e.title && ultimo.cents === e.cents && addMonths(ultimo.date, 12) === e.date) anuais.at(-1).push(e);
    else anuais.push([e]);
  }
  for (const c of [...conjuntos.values(), ...anuais]) {
    const ambiguo = c[0].i && new Set(c.map(e => e.i)).size < c.length; // duas compras idênticas: não dá para separar com segurança
    if (c.length > 1 && !ambiguo) for (const e of c) marcar.run(c[0].id, e.id);
  }
}
if (semGrupo) for (const u of db.prepare('SELECT id FROM users').all()) agruparAntigas(u.id);
const out = ({ cents, user_id, ...e }) => ({ ...e, amount: cents / 100 });

// contas "todo mês": mantém sempre os próximos 12 meses gerados
const today = () => new Date().toLocaleDateString('sv');
function extend(uid) {
  const limite = addMonths(today(), 12);
  const ins = db.prepare('INSERT INTO entries(user_id,type,title,category,cents,date,series,card) VALUES(?,?,?,?,?,?,?,?)');
  for (const s of db.prepare('SELECT * FROM series WHERE user_id=?').all(uid)) {
    let n = s.made;
    if (addMonths(s.start, n) > limite) continue;
    db.exec('BEGIN');
    for (let d; (d = addMonths(s.start, n)) <= limite; n++)
      ins.run(uid, n && s.type === 'expense' ? 'payable' : s.type, s.title, s.category, s.cents, d, s.id, s.card);
    db.prepare('UPDATE series SET made=? WHERE id=?').run(n, s.id);
    db.exec('COMMIT');
  }
}
app.get('/api/entries', auth, (req, res) => extend(req.uid) ||
  res.json(db.prepare('SELECT e.*, s.variavel FROM entries e LEFT JOIN series s ON s.id=e.series WHERE e.user_id=? ORDER BY e.date DESC, e.id DESC').all(req.uid).map(out)));
app.post('/api/entries', auth, (req, res) => {
  const e = parse(req.body);
  if (!e) return res.status(400).json({ error: 'Dados inválidos.' });
  const rec = String(req.body.recurrence || '');
  const card = req.body.card ? 1 : null;
  if (card && e.type === 'income') return res.status(400).json({ error: 'Entrada não pode ser lançada no cartão de crédito.' });
  if (card) { // a compra entra na data de vencimento da fatura
    const u = db.prepare('SELECT close_day c, due_day d FROM users WHERE id=?').get(req.uid);
    if (!u.c || !u.d) return res.status(400).json({ error: 'Cadastre o fechamento e o vencimento do cartão no Perfil.' });
    const meses = (Number(e.date.slice(8)) > u.c ? 1 : 0) + (u.d > u.c ? 0 : 1);
    const mesFatura = addMonths(e.date.slice(0, 8) + '01', meses); // vencimento 29-31 vira o último dia do mês curto
    const ultimo = new Date(Date.UTC(+mesFatura.slice(0, 4), +mesFatura.slice(5, 7), 0)).getUTCDate();
    e.date = mesFatura.slice(0, 8) + String(Math.min(u.d, ultimo)).padStart(2, '0');
    e.type = 'payable';
  }
  if (rec === 'Sempre') {
    db.prepare('INSERT INTO series(user_id,type,title,category,cents,start,made,card,variavel) VALUES(?,?,?,?,?,?,0,?,?)').run(req.uid, e.type, e.title, e.category, e.cents, e.date, card, req.body.variavel && e.type !== 'income' ? 1 : null);
    extend(req.uid);
    return res.status(201).json({ created: true });
  }
  const months = Number(req.body.months);
  if (rec === 'Assinatura' && !(Number.isInteger(months) && months >= 1 && months <= 120)) return res.status(400).json({ error: 'Informe de 1 a 120 meses.' });
  const n = rec === 'Assinatura' ? months : rec.startsWith('Mensal') ? 12 : rec.startsWith('Parcelado') ? 3 : rec === 'Anual' ? 5 : 1;
  const step = rec === 'Anual' ? 12 : 1;
  const ins = db.prepare('INSERT INTO entries(user_id,type,title,category,cents,date,card) VALUES(?,?,?,?,?,?,?)');
  db.exec('BEGIN');
  let grupo = null;
  for (let i = 0; i < n; i++) {
    const { lastInsertRowid: id } = ins.run(req.uid, i && e.type === 'expense' ? 'payable' : e.type, rec.startsWith('Parcelado') || rec === 'Assinatura' ? `${e.title} (${i + 1}/${n})` : e.title, e.category, e.cents, addMonths(e.date, i * step), card);
    if (n > 1) db.prepare('UPDATE entries SET grupo=? WHERE id=?').run(grupo ??= id, id);
  }
  db.exec('COMMIT');
  res.status(201).json({ created: n });
});
app.put('/api/entries/:id', auth, (req, res) => {
  const e = parse(req.body);
  if (!e) return res.status(400).json({ error: 'Dados inválidos.' });
  const atual = db.prepare('SELECT * FROM entries WHERE id=? AND user_id=?').get(req.params.id, req.uid);
  if (!atual) return res.status(404).json({ error: 'Não encontrado.' });
  const { futuros, todas } = req.query;
  if ((futuros || todas) && atual.grupo) e.title = e.title.replace(PARCELA, '') + (PARCELA.exec(atual.title)?.[0] || '');
  let n = 1;
  db.exec('BEGIN');
  db.prepare('UPDATE entries SET type=?,title=?,category=?,cents=?,date=? WHERE id=?').run(e.type, e.title, e.category, e.cents, e.date, atual.id);
  if (futuros && atual.series) {
    db.prepare('UPDATE series SET title=?,category=?,cents=? WHERE id=? AND user_id=?').run(e.title, e.category, e.cents, atual.series, req.uid);
    n += Number(db.prepare('UPDATE entries SET title=?,category=?,cents=? WHERE series=? AND user_id=? AND date>? AND id<>?').run(e.title, e.category, e.cents, atual.series, req.uid, atual.date, atual.id).changes);
  } else if ((futuros || todas) && atual.grupo) {
    // cada parcela mantém o seu número (2/6) e se já foi paga; se a data mudou, as outras acompanham mês a mês
    const mes = d => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)), nome = e.title.replace(PARCELA, '');
    for (const p of db.prepare('SELECT * FROM entries WHERE grupo=? AND user_id=? AND id<>?').all(atual.grupo, req.uid, atual.id)) {
      if (!todas && p.date <= atual.date) continue;
      const data = e.date === atual.date ? p.date : addMonths(e.date, mes(p.date) - mes(atual.date));
      db.prepare('UPDATE entries SET title=?,category=?,cents=?,date=? WHERE id=?').run(nome + (PARCELA.exec(p.title)?.[0] || ''), e.category, e.cents, data, p.id);
      n++;
    }
  }
  db.exec('COMMIT');
  res.json({ updated: n });
});
app.delete('/api/entries/:id', auth, (req, res) => {
  const atual = db.prepare('SELECT series,grupo,date FROM entries WHERE id=? AND user_id=?').get(req.params.id, req.uid);
  if (req.query.futuros && atual?.series) { // encerra a repetição
    db.prepare('DELETE FROM series WHERE id=? AND user_id=?').run(atual.series, req.uid);
    const r = db.prepare('DELETE FROM entries WHERE series=? AND user_id=? AND date>=?').run(atual.series, req.uid, atual.date);
    return res.json({ deleted: r.changes });
  }
  if (req.query.futuros && atual?.grupo)
    return res.json({ deleted: db.prepare('DELETE FROM entries WHERE grupo=? AND user_id=? AND date>=?').run(atual.grupo, req.uid, atual.date).changes });
  const r = db.prepare('DELETE FROM entries WHERE id=? AND user_id=?').run(req.params.id, req.uid);
  res.status(r.changes ? 200 : 404).json({ deleted: r.changes });
});

app.get('/api/export.csv', auth, (req, res) => {
  const txt = v => '"' + String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"';
  const nome = { income: 'Entrada', expense: 'Pago', payable: 'A pagar' };
  const linhas = db.prepare('SELECT * FROM entries WHERE user_id=? ORDER BY date').all(req.uid)
    .map(e => [e.date.split('-').reverse().join('/'), txt(e.title), txt(e.category), nome[e.type], (e.cents / 100).toFixed(2).replace('.', ',')].join(';'));
  res.attachment('lumen.csv').send('\ufeffData;Descrição;Categoria;Situação;Valor\n' + linhas.join('\n'));
});

// perfil, senha e limites
app.get('/api/me', auth, (req, res) => res.json(db.prepare('SELECT email,name,close_day,due_day,demo IS NOT NULL AS demo FROM users WHERE id=?').get(req.uid)));
app.put('/api/me', auth, (req, res) => {
  const dia = v => Number.isInteger(+v) && +v >= 1 && +v <= 31 ? +v : null;
  db.prepare('UPDATE users SET name=?,close_day=?,due_day=? WHERE id=?').run(String(req.body.name || '').trim().slice(0, 60), dia(req.body.close_day), dia(req.body.due_day), req.uid);
  res.json({ ok: true });
});
app.delete('/api/me', limit, auth, (req, res) => {
  const { hash } = db.prepare('SELECT hash FROM users WHERE id=?').get(req.uid);
  if (!checkPass(String(req.body?.senha || ''), hash)) return res.status(400).json({ error: 'Senha incorreta.' });
  apagarUsuario(req.uid);
  res.clearCookie('sid').json({ ok: true });
});
app.put('/api/password', limit, auth, (req, res) => {
  const { hash, email } = db.prepare('SELECT hash,email FROM users WHERE id=?').get(req.uid);
  const nova = String(req.body.nova || '');
  if (!checkPass(String(req.body.atual || ''), hash)) return res.status(400).json({ error: 'Senha atual incorreta.' });
  const motivo = senhaFraca(nova, email);
  if (motivo) return res.status(400).json({ error: motivo });
  db.prepare('UPDATE users SET hash=? WHERE id=?').run(hashPass(nova), req.uid);
  db.prepare('DELETE FROM sessions WHERE user_id=? AND token<>?').run(req.uid, sha(cookie(req)));
  res.json({ ok: true });
});
app.get('/api/budgets', auth, (req, res) => res.json(db.prepare('SELECT category,cents/100.0 AS amount FROM budgets WHERE user_id=?').all(req.uid)));
app.put('/api/budgets', auth, (req, res) => {
  const cat = String(req.body.category || '').trim().slice(0, 60), c = Math.round(Number(req.body.amount) * 100);
  if (!cat || !Number.isSafeInteger(c) || c < 0) return res.status(400).json({ error: 'Confira a categoria e o valor.' });
  if (c) db.prepare('INSERT OR REPLACE INTO budgets VALUES(?,?,?)').run(req.uid, cat, c);
  else db.prepare('DELETE FROM budgets WHERE user_id=? AND category=?').run(req.uid, cat);
  res.json({ ok: true });
});

// contas recorrentes
app.get('/api/series', auth, (req, res) => res.json(db.prepare('SELECT id,type,title,category,cents/100.0 AS amount,start,variavel FROM series WHERE user_id=?').all(req.uid)));
const serie = (req, res, next) => db.prepare('SELECT 1 FROM series WHERE id=? AND user_id=?').get(req.params.id, req.uid) ? next() : res.status(404).json({ error: 'Não encontrada.' });
const futuras = "series=? AND user_id=? AND ((type='payable' AND date>=?) OR (type='income' AND date>?))";
app.put('/api/series/:id', auth, serie, (req, res) => {
  const c = Math.round(Number(req.body.amount) * 100);
  if (!Number.isSafeInteger(c) || c <= 0) return res.status(400).json({ error: 'Valor inválido.' });
  db.prepare('UPDATE series SET cents=? WHERE id=?').run(c, req.params.id);
  if (typeof req.body.variavel === 'boolean') db.prepare("UPDATE series SET variavel=? WHERE id=? AND type<>'income'").run(req.body.variavel ? 1 : null, req.params.id);
  db.prepare('UPDATE entries SET cents=? WHERE ' + futuras).run(c, req.params.id, req.uid, today(), today());
  res.json({ ok: true });
});
app.delete('/api/series/:id', auth, serie, (req, res) => {
  db.prepare('DELETE FROM entries WHERE ' + futuras).run(req.params.id, req.uid, today(), today());
  db.prepare('DELETE FROM series WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// backup e restauração em JSON
app.get('/api/backup', auth, (req, res) => {
  const q = sql => db.prepare(sql).all(req.uid);
  res.attachment('lumen-backup.json').json({ app: 'vertice', version: 1,
    settings: db.prepare('SELECT name,close_day,due_day FROM users WHERE id=?').get(req.uid),
    entries: q('SELECT type,title,category,cents/100.0 AS amount,date,series,card,grupo FROM entries WHERE user_id=? ORDER BY id'),
    series: q('SELECT id,type,title,category,cents/100.0 AS amount,start,made,card,variavel FROM series WHERE user_id=?'),
    budgets: q('SELECT category,cents/100.0 AS amount FROM budgets WHERE user_id=?'),
    goals: q('SELECT id,kind,name,target/100.0 AS target,prazo FROM goals WHERE user_id=?').map(({ id, ...g }) => ({ ...g, moves: db.prepare('SELECT cents,date FROM moves WHERE goal_id=?').all(id) })) });
});
app.post('/api/restore', auth, big, (req, res) => {
  const b = req.body || {}, uid = req.uid;
  const invalido = () => { throw new Error('invalido'); };
  if (b.app !== 'vertice' || !['entries', 'series', 'budgets', 'goals'].every(k => Array.isArray(b[k]) && b[k].length <= 20000)) return res.status(400).json({ error: 'Este arquivo não é um backup do Lumen.' });
  const texto = (v, n) => (typeof v === 'string' && v.trim() && v.length <= n ? v.trim() : invalido());
  const valor = v => { const c = Math.round(Number(v) * 100); return Number.isSafeInteger(c) && c > 0 ? c : invalido(); };
  db.exec('BEGIN');
  try {
    for (const t of ['entries', 'series', 'budgets', 'goals']) db.prepare(`DELETE FROM ${t} WHERE user_id=?`).run(uid);
    const ids = new Map(), grupos = new Map();
    for (const s of b.series) {
      const e = parse({ ...s, date: s.start }) || invalido();
      if (!(Number.isInteger(s.made) && s.made >= 0 && s.made <= 1200)) invalido();
      ids.set(s.id, db.prepare('INSERT INTO series(user_id,type,title,category,cents,start,made,card,variavel) VALUES(?,?,?,?,?,?,?,?,?)').run(uid, e.type, e.title, e.category, e.cents, e.date, s.made, s.card ? 1 : null, s.variavel ? 1 : null).lastInsertRowid);
    }
    for (const x of b.entries) {
      const e = parse(x) || invalido();
      const { lastInsertRowid: id } = db.prepare('INSERT INTO entries(user_id,type,title,category,cents,date,series,card) VALUES(?,?,?,?,?,?,?,?)').run(uid, e.type, e.title, e.category, e.cents, e.date, ids.get(x.series) ?? null, x.card ? 1 : null);
      if (Number.isInteger(x.grupo)) {
        if (!grupos.has(x.grupo)) grupos.set(x.grupo, id);
        db.prepare('UPDATE entries SET grupo=? WHERE id=?').run(grupos.get(x.grupo), id);
      }
    }
    agruparAntigas(uid); // backups feitos antes das parcelas ligadas
    for (const x of b.budgets) db.prepare('INSERT OR REPLACE INTO budgets VALUES(?,?,?)').run(uid, texto(x.category, 60), valor(x.amount));
    for (const g of b.goals) {
      const id = db.prepare('INSERT INTO goals(user_id,kind,name,target,prazo) VALUES(?,?,?,?,?)').run(uid, g.kind === 'reserva' ? 'reserva' : 'meta', texto(g.name, 80), valor(g.target), prazo(g.prazo) || null).lastInsertRowid;
      for (const m of Array.isArray(g.moves) ? g.moves : []) move(id, Number.isSafeInteger(m.cents) ? m.cents : invalido(), /^(\d{4}-\d\d-\d\d)?$/.test(m.date) ? m.date : invalido());
    }
    const s = b.settings || {}, dia = v => (Number.isInteger(v) && v >= 1 && v <= 31 ? v : null);
    db.prepare('UPDATE users SET name=?,close_day=?,due_day=? WHERE id=?').run(String(s.name || '').slice(0, 60), dia(s.close_day), dia(s.due_day), uid);
    db.exec('COMMIT');
    res.json({ ok: true });
  } catch {
    db.exec('ROLLBACK');
    res.status(400).json({ error: 'Backup com dados inválidos. Nada foi alterado.' });
  }
});

// metas e reserva de emergência
const cents = v => Math.round(Number(v) * 100);
const meta = (req, res, next) => {
  req.goal = db.prepare('SELECT * FROM goals WHERE id=? AND user_id=?').get(req.params.id, req.uid);
  req.goal ? next() : res.status(404).json({ error: 'Não encontrada.' });
};
// prazo no formato AAAA-MM; vazio = sem prazo; undefined = inválido
const prazo = v => !v ? '' : /^20\d\d-(0[1-9]|1[0-2])$/.test(v) ? v : undefined;
const bad = res => res.status(400).json({ error: 'Confira o nome e os valores.' });
const move = (id, c, date) => db.prepare('INSERT INTO moves(goal_id,cents,date) VALUES(?,?,?)').run(id, c, date);
app.get('/api/goals', auth, (req, res) => res.json(db.prepare('SELECT id,kind,name,target,prazo FROM goals WHERE user_id=?').all(req.uid)
  .map(g => ({ ...g, target: g.target / 100, moves: db.prepare('SELECT cents,date FROM moves WHERE goal_id=?').all(g.id) }))));
app.post('/api/goals', auth, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80), target = cents(req.body.target), initial = cents(req.body.initial || 0);
  const ate = prazo(req.body.prazo);
  if (!name || !(target > 0) || !(initial >= 0) || ate === undefined) return bad(res);
  const id = db.prepare('INSERT INTO goals(user_id,kind,name,target,prazo) VALUES(?,?,?,?,?)').run(req.uid, req.body.kind === 'reserva' ? 'reserva' : 'meta', name, target, ate || null).lastInsertRowid;
  if (initial) move(id, initial, ''); // dinheiro que já existia não sai da sobra do mês
  res.status(201).json({ id: Number(id) });
});
app.put('/api/goals/:id', auth, meta, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80), target = cents(req.body.target);
  const ate = prazo(req.body.prazo ?? req.goal.prazo);
  if (!name || !(target > 0) || ate === undefined) return bad(res);
  db.prepare('UPDATE goals SET name=?,target=?,prazo=? WHERE id=?').run(name, target, ate || null, req.goal.id);
  res.json({ ok: true });
});
app.post('/api/goals/:id/moves', auth, meta, (req, res) => {
  const c = cents(req.body.amount), saldo = db.prepare('SELECT COALESCE(SUM(cents),0) s FROM moves WHERE goal_id=?').get(req.goal.id).s;
  if (!Number.isSafeInteger(c) || !c || saldo + c < 0) return bad(res);
  move(req.goal.id, c, req.body.ajuste ? '' : today());
  res.json({ ok: true });
});
app.delete('/api/goals/:id', auth, meta, (req, res) => { db.prepare('DELETE FROM goals WHERE id=?').run(req.goal.id); res.json({ ok: true }); });

const dirs = fs.readdirSync(path.join(__dirname, 'front'));
const pages = { '/': 'in_cio', '/lancamentos': 'lan_amentos', '/novo': 'adicionar', '/contas': 'contas', '/perfil': 'perfil', '/metas': 'metas', '/relatorios': 'relat' };
const topo = /<header[\s\S]*?<\/header>/;
// monta o menu no servidor: a página já chega pronta, sem mudar depois de carregar
const menu = [['/', 'Início'], ['/lancamentos', 'Lançamentos'], ['/relatorios', 'Relatórios'], ['/contas', 'Contas a pagar'], ['/metas', 'Metas'], ['/api/export.csv', 'Baixar planilha']];
const estiloTopo = `<style>@view-transition{navigation:auto}html{scrollbar-gutter:stable;background:#090A0C}html{color-scheme:dark}#topo{view-transition-name:topo}#topo a,#topo button{white-space:nowrap}#topo nav{gap:4px!important}main{opacity:0;animation:mostrar 0s 1.5s forwards}body.pronto main{opacity:1;animation:none}@keyframes mostrar{to{opacity:1}}@media(max-width:800px){#topo>div{flex-wrap:wrap;height:auto!important;padding-top:10px;padding-bottom:8px;row-gap:8px}#topo nav{display:flex!important;order:9;width:100%;overflow-x:auto;white-space:nowrap}#topo a[href="/novo"]{padding:10px 14px}#topo a[href="/novo"] span:last-child{display:none}table{display:block;overflow-x:auto;white-space:nowrap}}</style>`;
function montarTopo(header, route) {
  const links = menu.map(([href, texto]) => `<a href="${href}" ${href === route
    ? 'aria-current="page" class="px-3 py-1.5 rounded-md bg-surface-container-high font-label text-label-lg text-on-surface"'
    : 'class="px-3 py-1.5 rounded-md font-body text-body-md text-on-surface-variant hover:text-on-surface"'}>${texto}</a>`).join('');
  return header
    .replace('<header', '<header id="topo"')
    .replace(/<nav aria-label="Navegação móvel"[\s\S]*?<\/nav>/, '') // o menu principal já se adapta ao celular
    .replace(/<a (?=[^>]*AdicionarLancamento\.html)/, '<a aria-label="Novo lançamento" ')
    .replace(/(<nav[^>]*>)[\s\S]*?<\/nav>/, (_, abre) => abre + links + '</nav>')
    .replace(/<a[^>]*AdicionarLancamento\.html[\s\S]*?<\/a>/, a => a + '<button id="sair" type="button" style="padding:8px 14px;border-radius:8px;border:1px solid #3a3d45;cursor:pointer">Sair</button>');
}
const faixaDemo = '<div role="status" style="position:relative;z-index:20;background:#0f2a20;color:#d1fae5;padding:10px 16px;text-align:center;font-size:14px">Você está na demonstração, com dados fictícios. Eles são apagados quando você sair. <a href="/login.html?criar=1" style="color:#34d399;font-weight:700;text-decoration:underline">Criar minha conta</a></div>';
for (const [route, prefix] of Object.entries(pages)) {
  const file = path.join(__dirname, 'front', dirs.find(d => d.startsWith(prefix)), 'code.html');
  app.get(route, (req, res) => {
    // na rota inicial, quem está logado recebe o painel no lugar da apresentação
    const usuario = sessao(req), logado = route === '/' && usuario;
    let base = fs.readFileSync(logado ? path.join(__dirname, 'front', 'painel', 'code.html') : file, 'utf8');
    if (logado || route !== '/') {
      const pasta = dirs.find(d => d.startsWith('contas'));
      const header = fs.readFileSync(path.join(__dirname, 'front', pasta, 'code.html'), 'utf8').match(topo)[0];
      base = base.replace(topo, () => montarTopo(header, route) + (usuario?.demo ? faixaDemo : ''))
        .replace('</head>', () => estiloTopo + '</head>');
    }
    const html = base
      .replace(/<script>\s*\(function[\s\S]*?<\/script>/g, m => m.includes('getContext') ? m : '') // remove os scripts de demonstração (mantém a animação)
      .replace(/href="(?:\.\.\/[^"#]*?)?(Inicio|Painel|Lancamentos|Relatorios|AdicionarLancamento|Metas|ContasAPagar|Perfil|Auth)\.html/g,
        (_, p) => 'href="' + { Inicio: '/', Painel: '/', Lancamentos: '/lancamentos', Relatorios: '/relatorios', AdicionarLancamento: '/novo', Metas: '/metas', ContasAPagar: '/contas', Perfil: '/perfil', Auth: '/login.html' }[p])
      .replace(/href="#extrato"/g, 'href="/lancamentos"')
      .replace('</body>', `<script src="/nav.js"></script><script src="/janela.js"></script><script src="/graficos.js"></script><script src="/lumen.js"></script><script src="/${logado ? 'painel' : { '/contas': 'contas', '/perfil': 'perfil', '/metas': 'metas', '/relatorios': 'relat' }[route] || 'app'}.js"></script></body>`);
    res.set('Cache-Control', 'no-store').send(html);
  });
}
app.use(express.static(path.join(__dirname, 'public')));
app.use((err, req, res, next) => { // sem detalhes internos na resposta
  console.error(err.message);
  if (db.isTransaction) db.exec('ROLLBACK');
  res.status(err.status || 500).json({ error: err.status === 413 ? 'Arquivo grande demais (máx. 5 MB).' : 'Não foi possível concluir.' });
});
// cópia diária do banco em backups/ (mantém 14)
function backupDiario() {
  db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now()); // limpa sessões vencidas
  limparDemos();
  const dir = path.join(__dirname, 'backups'), alvo = path.join(dir, `dados-${new Date().toLocaleDateString('sv')}.db`);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(alvo)) db.prepare('VACUUM INTO ?').run(alvo);
  fs.readdirSync(dir).filter(f => /^dados-.*\.db$/.test(f)).sort().slice(0, -14).forEach(f => fs.unlinkSync(path.join(dir, f)));
}
if (require.main === module) { backupDiario(); setInterval(backupDiario, 36e5).unref(); }
if (PROD && !process.env.TRUST_PROXY) console.warn('Aviso: se houver um proxy na frente (Render, Railway, Nginx), defina TRUST_PROXY=1.');
if (require.main === module) app.listen(process.env.PORT || 3000, process.env.HOST || (PROD ? '0.0.0.0' : '127.0.0.1'), () => console.log('http://localhost:' + (process.env.PORT || 3000)));
module.exports = app;
