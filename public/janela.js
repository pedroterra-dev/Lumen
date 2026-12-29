// janelas do próprio site no lugar de prompt/confirm/alert, e o pagamento de contas usado em várias telas
const lerValor = t => { // aceita 1500 | 1.500 | 1.500,50 | 1500.50
  let v = String(t).replace(/[^\d.,-]/g, '');
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
  return Number(v) || 0;
};
const valorTexto = v => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// campos: [{ nome, rotulo, valor, tipo, opcional, ajuda }]; devolve os valores, ou null se a pessoa desistir
function abrirJanela(modo, titulo, { texto = '', campos = [], ok = 'Confirmar', perigo = false } = {}) {
  return new Promise(resolver => {
    const el = (tag, css, t = '') => { const n = document.createElement(tag); n.style.cssText = css; n.textContent = t; return n; };
    const d = el('dialog', 'background:#121316;color:#f1f5f9;border:1px solid #3a3d45;border-radius:16px;padding:24px;width:min(380px,calc(100vw - 32px));margin:auto');
    d.dataset.janela = modo;
    const f = el('form', 'display:grid;gap:14px'), h = el('h2', "font:600 20px 'Space Grotesk',sans-serif;margin:0", titulo);
    h.id = 'janela-titulo'; d.setAttribute('aria-labelledby', h.id); f.append(h);
    if (texto) f.append(el('p', 'margin:0;font-size:14px;color:#a1a7b3', texto));
    for (const c of campos) {
      const marcar = c.tipo === 'checkbox', l = el('label', marcar ? 'display:flex;gap:10px;align-items:center;font-size:14px' : 'display:grid;gap:6px;font-size:13px;color:#a1a7b3');
      const i = document.createElement('input');
      Object.assign(i, { name: c.nome, type: c.tipo === 'valor' ? 'text' : c.tipo || 'text', required: !marcar && !c.opcional });
      if (c.tipo === 'valor') i.inputMode = 'decimal';
      if (marcar) i.checked = !!c.valor; else { i.value = c.valor ?? ''; i.style.cssText = 'background:#060709;color:#f1f5f9;border:1px solid #3a3d45;border-radius:10px;padding:10px 12px;font-size:16px;width:100%'; }
      l.append(...(marcar ? [i, c.rotulo] : [c.rotulo, i])); f.append(l);
    }
    const base = 'padding:9px 16px;border-radius:10px;font-weight:600;font-size:14px;cursor:pointer;border:1px solid ';
    const linha = el('div', 'display:flex;justify-content:flex-end;gap:10px;margin-top:4px');
    const nao = el('button', base + '#3a3d45;background:transparent;color:inherit', 'Cancelar'), sim = el('button', base + (perigo ? '#b4323c;background:#b4323c;color:#fff' : '#34d399;background:#34d399;color:#06251a'), ok);
    nao.type = 'button'; nao.onclick = () => d.close();
    linha.append(...(modo === 'aviso' ? [sim] : [nao, sim])); f.append(linha);
    let resposta = null;
    f.onsubmit = ev => { ev.preventDefault(); resposta = Object.fromEntries(campos.map(c => [c.nome, c.tipo === 'checkbox' ? f.elements[c.nome].checked : f.elements[c.nome].value.trim()])); d.close(); };
    d.onclose = () => { d.remove(); resolver(resposta); }; // Esc também cancela
    d.append(f); document.body.append(d); d.showModal();
    if (perigo) nao.focus(); else f.querySelector('input:not([type=checkbox])')?.select();
  });
}
const perguntar = (titulo, campos, op) => abrirJanela('pergunta', titulo, { ok: 'Salvar', ...op, campos });
const confirmar = async (titulo, op) => !!(await abrirJanela('confirma', titulo, op));
const avisar = titulo => abrirJanela('aviso', titulo, { ok: 'Entendi' });

// marca como paga; se o valor muda todo mês, pergunta quanto veio. Devolve true se pagou
async function pagarConta(e) {
  let amount = e.amount;
  if (e.variavel) {
    const r = await perguntar(`Quanto veio em ${e.title}?`, [{ nome: 'valor', rotulo: 'Valor da conta (R$)', valor: valorTexto(e.amount), tipo: 'valor' }], { ok: 'Pagar', texto: 'O valor lançado era uma estimativa. Os próximos meses continuam com ela.' });
    if (!r) return false;
    amount = lerValor(r.valor);
    if (!(amount > 0)) { await avisar('Digite um valor maior que zero.'); return false; }
  }
  const r = await fetch('/api/entries/' + e.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...e, type: 'expense', amount }) });
  if (!r.ok) await avisar('Não foi possível marcar como paga.');
  return r.ok;
}
