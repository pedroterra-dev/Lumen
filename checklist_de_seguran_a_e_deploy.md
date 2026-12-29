# Checklist de Segurança e Deploy — Lumen

Antes de publicar o sistema na internet para acessar do celular em qualquer lugar, confira cada item abaixo com o seu back-end.

---

## 1. Autenticação, Senhas e Sessão
- [ ] **Hash de senha forte:** Senhas salvas apenas com `bcrypt` (custo >= 10) ou `argon2id` — nunca em texto puro, MD5 ou SHA-256 simples.
- [ ] **Cookies seguros:** Se usar cookie de sessão ou JWT em cookie, ativar `HttpOnly`, `Secure` (apenas HTTPS) e `SameSite=Lax` (ou `Strict`).
- [ ] **Expiração e logout real:** Token/sessão com prazo de expiração definido e invalidação efetiva ao clicar em "Sair da conta".
- [ ] **Proteção contra força bruta:** Rate limit nas rotas de login, cadastro e troca de senha (ex.: bloquear ou atrasar após 5–10 tentativas seguidas).
- [ ] **Troca de senha segura:** Exigir a senha atual antes de salvar a nova senha e invalidar sessões antigas após a troca.

## 2. Isolamento de Dados (Cada Usuário Vê Só o Seu)
- [ ] **Filtro obrigatório por `user_id`:** Toda consulta (`GET`), edição (`PUT`/`PATCH`) e exclusão (`DELETE`) de lançamentos, contas recorrentes, metas, cartões, categorias e reserva de emergência deve validar `WHERE id = ? AND user_id = usuario_logado`.
- [ ] **Sem IDs previsíveis expostos sem checagem:** Mesmo que alguém tente mudar o ID na URL ou no corpo da requisição (IDOR), o back-end deve retornar `403` ou `404`.

## 3. Validação de Dados e Proteção contra Ataques
- [ ] **Consultas parametrizadas:** 100% das queries usando prepared statements / ORM para evitar SQL Injection.
- [ ] **Validação no servidor:** Nunca confiar só no HTML/JS do navegador. Validar valores numéricos positivos, datas válidas, tipos permitidos (`entrada`, `gasto`, `a_pagar`) e tamanho máximo de textos.
- [ ] **Backup e restauração (JSON):** Ao restaurar um arquivo JSON enviado pelo usuário, validar o formato, limitar o tamanho máximo do arquivo (ex.: 5 MB), ignorar campos desconhecidos e forçar o `user_id` da sessão atual (nunca importar dados para outro usuário).
- [ ] **Proteção contra XSS:** Não renderizar textos digitados pelo usuário com `innerHTML` sem sanitização/escape.

## 4. Rede, HTTPS e Configuração de Servidor
- [ ] **HTTPS obrigatório:** Certificado SSL/TLS ativo (ex.: Let's Encrypt, Cloudflare ou proxy reverso) redirecionando todo `http://` para `https://`.
- [ ] **Segredos fora do código:** Chaves JWT, senha do banco e strings de conexão apenas em variáveis de ambiente (`.env` fora do Git).
- [ ] **CORS restrito:** Permitir apenas o domínio oficial do seu front-end (nunca deixar `*` em produção com credenciais).
- [ ] **Cabeçalhos de segurança:** Configurar `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` e política básica de `Content-Security-Policy`.
- [ ] **Modo produção:** Desativar stack traces detalhados e logs de debug nas respostas de erro da API.

## 5. Banco de Dados e Backup Automático
- [ ] **Backup automático do banco:** Configurar cópia diária automática do banco de dados (além do backup manual que o usuário baixa pelo site).
- [ ] **Teste de restauração:** Testar pelo menos uma vez a restauração do backup em ambiente de teste para garantir que os dados voltam íntegros.
- [ ] **Acesso do banco fechado:** Banco de dados acessível apenas pela rede interna/localhost, nunca com porta aberta publicamente na internet.
