# Lumen — controle financeiro pessoal

Requer Node.js 22.13 ou mais novo.

```
npm install
npm start
```
Abra http://localhost:3000

## Banco de dados
PostgreSQL. No computador, um PostgreSQL embutido grava na pasta `dados-pg/` (nada para instalar), com cópia diária em `backups/` (mantém 14). Na nuvem, usa o Neon, pela variável `DATABASE_URL`.

Para trazer os dados do antigo `dados.db` (SQLite), com o servidor parado: `node migrar.js`. Para enviar ao Neon, coloque `DATABASE_URL=...` em um arquivo `.env` (fica fora do Git) e rode `node --env-file=.env migrar.js`.

## Publicar na Vercel
1. Crie o banco no Neon, na região de São Paulo (a mesma do `vercel.json`), e copie o endereço com *connection pooling*.
2. Importe o repositório na Vercel e cadastre `DATABASE_URL` nas variáveis de ambiente do projeto.
3. As tabelas são criadas no primeiro acesso.

## Variáveis
| Variável | Para que serve |
|---|---|
| `DATABASE_URL` | endereço do PostgreSQL (obrigatória na Vercel) |
| `APP_TZ` | fuso horário (padrão `America/Sao_Paulo`) |
| `PASTA_DADOS` | pasta do banco embutido (padrão `dados-pg`) |
| `PORT`, `HOST` | porta (padrão 3000) e endereço de escuta (padrão `127.0.0.1`) |
| `NODE_ENV=production`, `TRUST_PROXY=1` | HTTPS e cookie seguro em outras hospedagens; na Vercel já é automático |

## Ainda não existe
Recuperação de senha por e-mail.
