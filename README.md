# Lumen — controle financeiro pessoal

Requer Node.js 22.13 ou mais novo.

```
npm install
npm start
```
Abra http://localhost:3000

## Seus dados
Ficam em `dados.db`, criado na primeira execução. Para manter os dados atuais, copie o seu `dados.db` (e a pasta `backups/`) para esta pasta antes de iniciar, com o servidor parado.
Há uma cópia diária em `backups/` (mantém 14). Guarde também uma cópia fora do servidor.

## Variáveis para publicar
| Variável | Para que serve |
|---|---|
| `NODE_ENV=production` | força HTTPS e cookie seguro |
| `TRUST_PROXY=1` | obrigatória atrás de proxy (Render, Railway, Nginx) |
| `APP_TZ` | fuso horário (padrão `America/Sao_Paulo`) |
| `PORT` | porta (padrão 3000) |
| `DB_FILE` | caminho do banco |
| `HOST` | endereço de escuta (fora de produção, só este computador: `127.0.0.1`) |

## Ainda não existe
Recuperação de senha por e-mail.
