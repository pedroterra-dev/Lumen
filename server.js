const express = require('express'), fs = require('fs'), path = require('path'), crypto = require('crypto');
// fuso usado para "hoje" (servidores na nuvem costumam estar em UTC)
process.env.TZ = process.env.APP_TZ || 'America/Sao_Paulo';
const bcrypt = require('bcryptjs');
const db = require('./db');
const app = express();
const PROD = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
// as rotas são assíncronas: qualquer falha cai no tratador de erros do fim do arquivo
const seguro = f => f.length > 3 ? f : async (req, res, next) => { try { await f(req, res, next); } catch (e) { next(e); } };
for (const m of ['get', 'post', 'put', 'delete']) { const original = app[m].bind(app); app[m] = (rota, ...fs) => fs.length ? original(rota, ...fs.map(seguro)) : original(rota); }
app.param('id', (req, res, next, id) => { if (!/^\d{1,15}$/.test(id)) return res.status(404).json({ error: 'Não encontrado.' }); req.params.id = Number(id); next(); });
app.disable('x-powered-by');
if (process.env.TRUST_PROXY || process.env.VERCEL) app.set('trust proxy', 1);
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
// o PostgreSQL não aceita o caractere nulo em textos
const reviver = (_, v) => typeof v === 'string' ? v.replaceAll('\0', '') : v;
const small = express.json({ limit: '10kb', reviver }), big = express.json({ limit: '4mb', reviver }); // a Vercel recusa acima de 4,5 MB
app.use((req, res, next) => (req.path === '/api/restore' ? next() : small(req, res, next)));
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const scrypt = (p, salt) => crypto.scryptSync(p, salt, 32).toString('hex');
const hashPass = p => bcrypt.hash(p, 12);
const DUMMY = '$2a$12$R1IuOUNf7PCd1gUNkZaZ.OvItW6.cEGNNKd5WAup4SOdLEzg7FhLi'; // senha aleatória descartada: não abre conta nenhuma
async function checkPass(p, hash) {
  if (hash.startsWith('$2')) return bcrypt.compare(p, hash);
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

async function startSession(res, id) {
  const t = crypto.randomBytes(32).toString('hex'), age = 7 * 864e5;
  await db.run('DELETE FROM sessions WHERE expires<?', Date.now()); // limpa sessões vencidas
  await db.run('INSERT INTO sessions VALUES(?,?,?)', sha(t), id, Date.now() + age);
  res.cookie('sid', t, { httpOnly: true, sameSite: 'strict', maxAge: age, secure: PROD });
  res.json({ ok: true });
}
// tentativas ficam no banco: na nuvem, a memória do servidor é descartada a toda hora
async function contar(chave) { // soma 1 e devolve o total nos últimos 15 minutos
  const agora = Date.now(), ate = agora + 9e5;
  return (await db.get(`INSERT INTO tentativas AS t VALUES(?,1,?) ON CONFLICT(chave) DO UPDATE SET n=CASE WHEN t.ate<? THEN 1 ELSE t.n+1 END, ate=CASE WHEN t.ate<? THEN EXCLUDED.ate ELSE t.ate END RETURNING n`, chave, ate, agora, agora)).n;
}
async function limit(req, res, next) {
  req.tentativa = 'ip:' + sha(req.ip);
  const n = await contar(req.tentativa);
  if (n === 1) await db.run('DELETE FROM tentativas WHERE ate<?', Date.now());
  if (n > 10) return res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos.' });
  next();
}
// login e troca de senha que dão certo não contam como tentativa
const acertou = req => db.run('UPDATE tentativas SET n=n-1 WHERE chave=? AND n>0', req.tentativa);
app.post('/api/register', limit, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase(), pass = String(req.body?.password || '');
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 200) return res.status(400).json({ error: 'Informe um e-mail válido.' });
  const motivo = senhaFraca(pass, email);
  if (motivo) return res.status(400).json({ error: motivo });
  const u = await db.get('INSERT INTO users(email,hash,name) VALUES(?,?,?) ON CONFLICT(email) DO NOTHING RETURNING id', email, await hashPass(pass), String(req.body?.name || '').trim().slice(0, 60));
  if (!u) return res.status(409).json({ error: 'E-mail já cadastrado.' });
  await startSession(res, u.id);
});
app.post('/api/login', limit, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase(), pass = String(req.body?.password || '');
  // mesma conta atacada a partir de vários IPs (vale também para e-mail inexistente, para não revelar quem tem conta)
  const chave = 'conta:' + sha(email);
  if (await contar(chave) > 20) return res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos.' });
  const u = await db.get('SELECT * FROM users WHERE email=?', email);
  const ok = await checkPass(pass, u ? u.hash : DUMMY);
  if (!u || !ok) return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  await db.run('DELETE FROM tentativas WHERE chave=?', chave);
  await acertou(req);
  if (!u.hash.startsWith('$2')) await db.run('UPDATE users SET hash=? WHERE id=?', await hashPass(pass), u.id);
  await startSession(res, u.id);
});
// demonstração: cada visitante recebe uma conta própria com dados fictícios, apagada ao sair ou em 24 horas
const apagarUsuario = uid => db.run('DELETE FROM users WHERE id=?', uid); // o banco apaga junto tudo o que é da pessoa
const limparDemos = (manter = 200) => db.run('DELETE FROM users WHERE demo<? OR id IN (SELECT id FROM users WHERE demo IS NOT NULL ORDER BY demo DESC,id DESC OFFSET ?)', Date.now() - 864e5, manter);
app.post('/api/demo', limit, async (req, res) => {
  await limparDemos(199);
  const uid = await db.tx(async q => {
    const { id } = await q.get('INSERT INTO users(email,hash,name,demo) VALUES(?,?,?,?) RETURNING id', `demo-${crypto.randomBytes(8).toString('hex')}@demo.invalid`, DUMMY, 'Visitante', Date.now());
    await require('./demo')(q, id, today(), addMonths, gerar);
    return id;
  });
  await startSession(res, uid);
});
// visitante sem cookie nem chega a consultar o banco
const sessao = async req => cookie(req) ? db.get('SELECT u.id,u.demo FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', sha(cookie(req)), Date.now()) : undefined;
app.post('/api/logout', async (req, res) => {
  const u = await sessao(req);
  if (u?.demo) await apagarUsuario(u.id);
  else if (u) await db.run('DELETE FROM sessions WHERE token=?', sha(cookie(req)));
  res.clearCookie('sid').json({ ok: true });
});
const auth = async (req, res, next) => {
  const s = await sessao(req);
  if (!s) return res.status(401).json({ error: 'Não autenticado.' });
  // só com login: em resposta 401 a visitantes, o no-store travava a página inicial no Edge
  res.set('Cache-Control', 'no-store'); // dados financeiros não ficam guardados no navegador
  req.uid = s.id; next();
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
async function agruparAntigas(q, uid) {
  const l = await q.all('SELECT * FROM entries WHERE user_id=? AND grupo IS NULL AND series IS NULL ORDER BY id', uid);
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
    if (c.length > 1 && !ambiguo) await q.run(`UPDATE entries SET grupo=? WHERE id IN (${c.map(() => '?').join()})`, c[0].id, ...c.map(e => e.id));
  }
}
const out = ({ cents, user_id, ...e }) => ({ ...e, amount: cents / 100 });

// contas "todo mês": mantém sempre os próximos 12 meses gerados
const today = () => new Date().toLocaleDateString('sv');
const COLUNAS = ['user_id', 'type', 'title', 'category', 'cents', 'date', 'series', 'card'];
async function gerar(q, uid) {
  const limite = addMonths(today(), 12);
  // FOR UPDATE: se duas páginas pedirem juntas, a segunda espera e já encontra tudo gerado
  for (const s of await q.all('SELECT * FROM series WHERE user_id=? ORDER BY id FOR UPDATE', uid)) {
    let n = s.made; const novas = [];
    for (let d; (d = addMonths(s.start, n)) <= limite; n++)
      novas.push([uid, n && s.type === 'expense' ? 'payable' : s.type, s.title, s.category, s.cents, d, s.id, s.card]);
    if (!novas.length) continue;
    await q.inserir('entries', COLUNAS, novas);
    await q.run('UPDATE series SET made=? WHERE id=?', n, s.id);
  }
}
async function extend(uid) {
  const limite = addMonths(today(), 12);
  if ((await db.all('SELECT start,made FROM series WHERE user_id=?', uid)).some(s => addMonths(s.start, s.made) <= limite)) await db.tx(q => gerar(q, uid));
}
app.get('/api/entries', auth, async (req, res) => {
  await extend(req.uid);
  res.json((await db.all('SELECT e.*, s.variavel FROM entries e LEFT JOIN series s ON s.id=e.series WHERE e.user_id=? ORDER BY e.date DESC, e.id DESC', req.uid)).map(out));
});
app.post('/api/entries', auth, async (req, res) => {
  const e = parse(req.body);
  if (!e) return res.status(400).json({ error: 'Dados inválidos.' });
  const rec = String(req.body.recurrence || '');
  const card = req.body.card ? 1 : null;
  if (card && e.type === 'income') return res.status(400).json({ error: 'Entrada não pode ser lançada no cartão de crédito.' });
  if (card) { // a compra entra na data de vencimento da fatura
    const u = await db.get('SELECT close_day c, due_day d FROM users WHERE id=?', req.uid);
    if (!u.c || !u.d) return res.status(400).json({ error: 'Cadastre o fechamento e o vencimento do cartão no Perfil.' });
    const meses = (Number(e.date.slice(8)) > u.c ? 1 : 0) + (u.d > u.c ? 0 : 1);
    const mesFatura = addMonths(e.date.slice(0, 8) + '01', meses); // vencimento 29-31 vira o último dia do mês curto
    const ultimo = new Date(Date.UTC(+mesFatura.slice(0, 4), +mesFatura.slice(5, 7), 0)).getUTCDate();
    e.date = mesFatura.slice(0, 8) + String(Math.min(u.d, ultimo)).padStart(2, '0');
    e.type = 'payable';
  }
  if (rec === 'Sempre') {
    await db.run('INSERT INTO series(user_id,type,title,category,cents,start,made,card,variavel) VALUES(?,?,?,?,?,?,0,?,?)', req.uid, e.type, e.title, e.category, e.cents, e.date, card, req.body.variavel && e.type !== 'income' ? 1 : null);
    extend(req.uid);
    return res.status(201).json({ created: true });
  }
  const months = Number(req.body.months);
  if (rec === 'Assinatura' && !(Number.isInteger(months) && months >= 1 && months <= 120)) return res.status(400).json({ error: 'Informe de 1 a 120 meses.' });
  const n = rec === 'Assinatura' ? months : rec.startsWith('Mensal') ? 12 : rec.startsWith('Parcelado') ? 3 : rec === 'Anual' ? 5 : 1;
  const step = rec === 'Anual' ? 12 : 1;
  const numerada = rec.startsWith('Parcelado') || rec === 'Assinatura';
  const linhas = Array.from({ length: n }, (_, i) => [req.uid, i && e.type === 'expense' ? 'payable' : e.type, numerada ? `${e.title} (${i + 1}/${n})` : e.title, e.category, e.cents, addMonths(e.date, i * step), null, card]);
  await db.tx(async q => {
    const ids = await q.inserir('entries', COLUNAS, linhas);
    if (n > 1) await q.run(`UPDATE entries SET grupo=? WHERE id IN (${ids.map(() => '?').join()})`, ids[0], ...ids);
  });
  res.status(201).json({ created: n });
});
app.put('/api/entries/:id', auth, async (req, res) => {
  const e = parse(req.body);
  if (!e) return res.status(400).json({ error: 'Dados inválidos.' });
  const atual = await db.get('SELECT * FROM entries WHERE id=? AND user_id=?', req.params.id, req.uid);
  if (!atual) return res.status(404).json({ error: 'Não encontrado.' });
  const { futuros, todas } = req.query;
  if ((futuros || todas) && atual.grupo) e.title = e.title.replace(PARCELA, '') + (PARCELA.exec(atual.title)?.[0] || '');
  const n = await db.tx(async q => {
    let n = 1;
    await q.run('UPDATE entries SET type=?,title=?,category=?,cents=?,date=? WHERE id=?', e.type, e.title, e.category, e.cents, e.date, atual.id);
    if (futuros && atual.series) {
      await q.run('UPDATE series SET title=?,category=?,cents=? WHERE id=? AND user_id=?', e.title, e.category, e.cents, atual.series, req.uid);
      n += await q.run('UPDATE entries SET title=?,category=?,cents=? WHERE series=? AND user_id=? AND date>? AND id<>?', e.title, e.category, e.cents, atual.series, req.uid, atual.date, atual.id);
    } else if ((futuros || todas) && atual.grupo) {
      // cada parcela mantém o seu número (2/6) e se já foi paga; se a data mudou, as outras acompanham mês a mês
      const mes = d => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)), nome = e.title.replace(PARCELA, '');
      for (const p of await q.all('SELECT * FROM entries WHERE grupo=? AND user_id=? AND id<>?', atual.grupo, req.uid, atual.id)) {
        if (!todas && p.date <= atual.date) continue;
        const data = e.date === atual.date ? p.date : addMonths(e.date, mes(p.date) - mes(atual.date));
        await q.run('UPDATE entries SET title=?,category=?,cents=?,date=? WHERE id=?', nome + (PARCELA.exec(p.title)?.[0] || ''), e.category, e.cents, data, p.id);
        n++;
      }
    }
    return n;
  });
  res.json({ updated: n });
});
app.delete('/api/entries/:id', auth, async (req, res) => {
  const atual = await db.get('SELECT series,grupo,date FROM entries WHERE id=? AND user_id=?', req.params.id, req.uid);
  if (req.query.futuros && atual?.series) { // encerra a repetição
    const r = await db.tx(async q => {
      await q.run('DELETE FROM series WHERE id=? AND user_id=?', atual.series, req.uid);
      return q.run('DELETE FROM entries WHERE series=? AND user_id=? AND date>=?', atual.series, req.uid, atual.date);
    });
    return res.json({ deleted: r });
  }
  if (req.query.futuros && atual?.grupo)
    return res.json({ deleted: await db.run('DELETE FROM entries WHERE grupo=? AND user_id=? AND date>=?', atual.grupo, req.uid, atual.date) });
  const r = await db.run('DELETE FROM entries WHERE id=? AND user_id=?', req.params.id, req.uid);
  res.status(r ? 200 : 404).json({ deleted: r });
});

app.get('/api/export.csv', auth, async (req, res) => {
  const txt = v => '"' + String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"';
  const nome = { income: 'Entrada', expense: 'Pago', payable: 'A pagar' };
  const linhas = (await db.all('SELECT * FROM entries WHERE user_id=? ORDER BY date,id', req.uid))
    .map(e => [e.date.split('-').reverse().join('/'), txt(e.title), txt(e.category), nome[e.type], (e.cents / 100).toFixed(2).replace('.', ',')].join(';'));
  res.attachment('lumen.csv').send('\ufeffData;Descrição;Categoria;Situação;Valor\n' + linhas.join('\n'));
});

// perfil, senha e limites
app.get('/api/me', auth, async (req, res) => res.json(await db.get('SELECT email,name,close_day,due_day,(demo IS NOT NULL)::int AS demo FROM users WHERE id=?', req.uid)));
app.put('/api/me', auth, async (req, res) => {
  const dia = v => Number.isInteger(+v) && +v >= 1 && +v <= 31 ? +v : null;
  await db.run('UPDATE users SET name=?,close_day=?,due_day=? WHERE id=?', String(req.body.name || '').trim().slice(0, 60), dia(req.body.close_day), dia(req.body.due_day), req.uid);
  res.json({ ok: true });
});
app.delete('/api/me', limit, auth, async (req, res) => {
  const { hash } = await db.get('SELECT hash FROM users WHERE id=?', req.uid);
  if (!await checkPass(String(req.body?.senha || ''), hash)) return res.status(400).json({ error: 'Senha incorreta.' });
  await apagarUsuario(req.uid);
  await acertou(req);
  res.clearCookie('sid').json({ ok: true });
});
app.put('/api/password', limit, auth, async (req, res) => {
  const { hash, email } = await db.get('SELECT hash,email FROM users WHERE id=?', req.uid);
  const nova = String(req.body.nova || '');
  if (!await checkPass(String(req.body.atual || ''), hash)) return res.status(400).json({ error: 'Senha atual incorreta.' });
  const motivo = senhaFraca(nova, email);
  if (motivo) return res.status(400).json({ error: motivo });
  await db.run('UPDATE users SET hash=? WHERE id=?', await hashPass(nova), req.uid);
  await db.run('DELETE FROM sessions WHERE user_id=? AND token<>?', req.uid, sha(cookie(req)));
  await acertou(req);
  res.json({ ok: true });
});
const LIMITE = 'INSERT INTO budgets VALUES(?,?,?) ON CONFLICT(user_id,category) DO UPDATE SET cents=EXCLUDED.cents';
app.get('/api/budgets', auth, async (req, res) => res.json(await db.all('SELECT category,cents/100.0::float8 AS amount FROM budgets WHERE user_id=? ORDER BY category', req.uid)));
app.put('/api/budgets', auth, async (req, res) => {
  const cat = String(req.body.category || '').trim().slice(0, 60), c = Math.round(Number(req.body.amount) * 100);
  if (!cat || !Number.isSafeInteger(c) || c < 0) return res.status(400).json({ error: 'Confira a categoria e o valor.' });
  if (c) await db.run(LIMITE, req.uid, cat, c);
  else await db.run('DELETE FROM budgets WHERE user_id=? AND category=?', req.uid, cat);
  res.json({ ok: true });
});

// contas recorrentes
app.get('/api/series', auth, async (req, res) => res.json(await db.all('SELECT id,type,title,category,cents/100.0::float8 AS amount,start,variavel FROM series WHERE user_id=? ORDER BY id', req.uid)));
const serie = async (req, res, next) => await db.get('SELECT 1 FROM series WHERE id=? AND user_id=?', req.params.id, req.uid) ? next() : res.status(404).json({ error: 'Não encontrada.' });
const futuras = "series=? AND user_id=? AND ((type='payable' AND date>=?) OR (type='income' AND date>?))";
app.put('/api/series/:id', auth, serie, async (req, res) => {
  const c = Math.round(Number(req.body.amount) * 100);
  if (!Number.isSafeInteger(c) || c <= 0) return res.status(400).json({ error: 'Valor inválido.' });
  await db.tx(async q => {
    await q.run('UPDATE series SET cents=? WHERE id=?', c, req.params.id);
    if (typeof req.body.variavel === 'boolean') await q.run("UPDATE series SET variavel=? WHERE id=? AND type<>'income'", req.body.variavel ? 1 : null, req.params.id);
    await q.run('UPDATE entries SET cents=? WHERE ' + futuras, c, req.params.id, req.uid, today(), today());
  });
  res.json({ ok: true });
});
app.delete('/api/series/:id', auth, serie, async (req, res) => {
  await db.tx(async q => {
    await q.run('DELETE FROM series WHERE id=?', req.params.id);
    await q.run('DELETE FROM entries WHERE ' + futuras, req.params.id, req.uid, today(), today());
  });
  res.json({ ok: true });
});

// backup e restauração em JSON
app.get('/api/backup', auth, async (req, res) => {
  const q = sql => db.all(sql, req.uid);
  res.attachment('lumen-backup.json').json({ app: 'vertice', version: 1,
    settings: await db.get('SELECT name,close_day,due_day FROM users WHERE id=?', req.uid),
    entries: await q('SELECT type,title,category,cents/100.0::float8 AS amount,date,series,card,grupo FROM entries WHERE user_id=? ORDER BY id'),
    series: await q('SELECT id,type,title,category,cents/100.0::float8 AS amount,start,made,card,variavel FROM series WHERE user_id=? ORDER BY id'),
    budgets: await q('SELECT category,cents/100.0::float8 AS amount FROM budgets WHERE user_id=? ORDER BY category'),
    goals: (await lerMetas(req.uid)).map(({ id, ...g }) => g) });
});
app.post('/api/restore', auth, big, async (req, res) => {
  const b = req.body || {}, uid = req.uid;
  const invalido = () => { throw new Error('invalido'); };
  if (b.app !== 'vertice' || !['entries', 'series', 'budgets', 'goals'].every(k => Array.isArray(b[k]) && b[k].length <= 20000)) return res.status(400).json({ error: 'Este arquivo não é um backup do Lumen.' });
  const texto = (v, n) => (typeof v === 'string' && v.trim() && v.length <= n ? v.trim() : invalido());
  const valor = v => { const c = Math.round(Number(v) * 100); return Number.isSafeInteger(c) && c > 0 ? c : invalido(); };
  try {
    await db.tx(async q => {
      await q.get('SELECT id FROM users WHERE id=? FOR UPDATE', uid); // uma restauração por vez
      for (const t of ['entries', 'series', 'budgets', 'goals']) await q.run(`DELETE FROM ${t} WHERE user_id=?`, uid);
      const series = await q.inserir('series', ['user_id', 'type', 'title', 'category', 'cents', 'start', 'made', 'card', 'variavel'], b.series.map(s => {
        const e = parse({ ...s, date: s.start }) || invalido();
        if (!(Number.isInteger(s.made) && s.made >= 0 && s.made <= 1200)) invalido();
        return [uid, e.type, e.title, e.category, e.cents, e.date, s.made, s.card ? 1 : null, s.variavel ? 1 : null];
      }));
      const ids = new Map(b.series.map((s, i) => [s.id, series[i]])), grupos = new Map();
      const novos = await q.inserir('entries', COLUNAS, b.entries.map(x => {
        const e = parse(x) || invalido();
        return [uid, e.type, e.title, e.category, e.cents, e.date, ids.get(x.series) ?? null, x.card ? 1 : null];
      }));
      b.entries.forEach((x, i) => { if (Number.isInteger(x.grupo)) grupos.set(x.grupo, [...(grupos.get(x.grupo) || []), novos[i]]); });
      for (const g of grupos.values()) for (let i = 0; i < g.length; i += 500) {
        const parte = g.slice(i, i + 500);
        await q.run(`UPDATE entries SET grupo=? WHERE id IN (${parte.map(() => '?').join()})`, g[0], ...parte);
      }
      await agruparAntigas(q, uid); // backups feitos antes das parcelas ligadas
      for (const x of b.budgets) await q.run(LIMITE, uid, texto(x.category, 60), valor(x.amount));
      for (const g of b.goals) {
        const [id] = await q.inserir('goals', ['user_id', 'kind', 'name', 'target', 'prazo'], [[uid, g.kind === 'reserva' ? 'reserva' : 'meta', texto(g.name, 80), valor(g.target), prazo(g.prazo) || null]]);
        await q.inserir('moves', ['goal_id', 'cents', 'date'], (Array.isArray(g.moves) ? g.moves : []).map(m => [id, Number.isSafeInteger(m.cents) ? m.cents : invalido(), /^(\d{4}-\d\d-\d\d)?$/.test(m.date) ? m.date : invalido()]));
      }
      const s = b.settings || {}, dia = v => (Number.isInteger(v) && v >= 1 && v <= 31 ? v : null);
      await q.run('UPDATE users SET name=?,close_day=?,due_day=? WHERE id=?', String(s.name || '').slice(0, 60), dia(s.close_day), dia(s.due_day), uid);
    });
    res.json({ ok: true });
  } catch (e) {
    if (e.message !== 'invalido' && !(e instanceof TypeError)) throw e; // falha do banco não é culpa do arquivo
    res.status(400).json({ error: 'Backup com dados inválidos. Nada foi alterado.' });
  }
});

// metas e reserva de emergência
const cents = v => Math.round(Number(v) * 100);
const meta = async (req, res, next) => {
  req.goal = await db.get('SELECT * FROM goals WHERE id=? AND user_id=?', req.params.id, req.uid);
  req.goal ? next() : res.status(404).json({ error: 'Não encontrada.' });
};
// prazo no formato AAAA-MM; vazio = sem prazo; undefined = inválido
const prazo = v => !v ? '' : /^20\d\d-(0[1-9]|1[0-2])$/.test(v) ? v : undefined;
const bad = res => res.status(400).json({ error: 'Confira o nome e os valores.' });
const move = (q, id, c, date) => q.run('INSERT INTO moves(goal_id,cents,date) VALUES(?,?,?)', id, c, date);
// metas com os seus depósitos e retiradas
async function lerMetas(uid) {
  const metas = await db.all('SELECT id,kind,name,target,prazo FROM goals WHERE user_id=? ORDER BY id', uid);
  const moves = await db.all('SELECT m.goal_id,m.cents,m.date FROM moves m JOIN goals g ON g.id=m.goal_id WHERE g.user_id=? ORDER BY m.id', uid);
  return metas.map(g => ({ ...g, target: g.target / 100, moves: moves.filter(m => m.goal_id === g.id).map(({ cents, date }) => ({ cents, date })) }));
}
app.get('/api/goals', auth, async (req, res) => res.json(await lerMetas(req.uid)));
app.post('/api/goals', auth, async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80), target = cents(req.body.target), initial = cents(req.body.initial || 0);
  const ate = prazo(req.body.prazo);
  if (!name || !(target > 0) || !(initial >= 0) || ate === undefined) return bad(res);
  const id = await db.tx(async q => {
    const [id] = await q.inserir('goals', ['user_id', 'kind', 'name', 'target', 'prazo'], [[req.uid, req.body.kind === 'reserva' ? 'reserva' : 'meta', name, target, ate || null]]);
    if (initial) await move(q, id, initial, ''); // dinheiro que já existia não sai da sobra do mês
    return id;
  });
  res.status(201).json({ id });
});
app.put('/api/goals/:id', auth, meta, async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80), target = cents(req.body.target);
  const ate = prazo(req.body.prazo ?? req.goal.prazo);
  if (!name || !(target > 0) || ate === undefined) return bad(res);
  await db.run('UPDATE goals SET name=?,target=?,prazo=? WHERE id=?', name, target, ate || null, req.goal.id);
  res.json({ ok: true });
});
app.post('/api/goals/:id/moves', auth, meta, async (req, res) => {
  const c = cents(req.body.amount);
  if (!Number.isSafeInteger(c) || !c) return bad(res);
  const ok = await db.tx(async q => {
    await q.get('SELECT id FROM goals WHERE id=? FOR UPDATE', req.goal.id); // duas retiradas juntas não podem deixar o saldo negativo
    const { s } = await q.get('SELECT COALESCE(SUM(cents),0)::bigint s FROM moves WHERE goal_id=?', req.goal.id);
    if (s + c < 0) return false;
    await move(q, req.goal.id, c, req.body.ajuste ? '' : today());
    return true;
  });
  ok ? res.json({ ok: true }) : bad(res);
});
app.delete('/api/goals/:id', auth, meta, async (req, res) => { await db.run('DELETE FROM goals WHERE id=?', req.goal.id); res.json({ ok: true }); });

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
  app.get(route, async (req, res) => {
    // na rota inicial, quem está logado recebe o painel no lugar da apresentação
    const usuario = await sessao(req), logado = route === '/' && usuario;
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
  res.status(err.status || 500).json({ error: err.status === 413 ? 'Arquivo grande demais (máx. 4 MB).' : 'Não foi possível concluir.' });
});
// no computador: cópia diária do banco em backups/ (mantém 14). Na nuvem, quem guarda o histórico é o Neon.
async function backupDiario() {
  await limparDemos();
  if (!db.local) return;
  const dir = path.join(__dirname, 'backups'), alvo = path.join(dir, `dados-${new Date().toLocaleDateString('sv')}.tar.gz`);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(alvo)) fs.writeFileSync(alvo, await db.copia());
  fs.readdirSync(dir).filter(f => /^dados-.*\.tar\.gz$/.test(f)).sort().slice(0, -14).forEach(f => fs.unlinkSync(path.join(dir, f)));
}
if (require.main === module && !process.env.VERCEL) {
  if (PROD && !process.env.TRUST_PROXY) console.warn('Aviso: se houver um proxy na frente (Render, Railway, Nginx), defina TRUST_PROXY=1.');
  const rotina = () => backupDiario().catch(e => console.error('backup:', e.message));
  rotina().then(() => app.listen(process.env.PORT || 3000, process.env.HOST || (PROD ? '0.0.0.0' : '127.0.0.1'), () => console.log('http://localhost:' + (process.env.PORT || 3000))));
  setInterval(rotina, 36e5).unref();
}
module.exports = app;
