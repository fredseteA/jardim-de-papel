# Desenvolvimento local

Banco, login, e-mails e arquivos rodam na sua máquina. O Supabase remoto é só de produção: veja [production-release.md](production-release.md).

## Preparar a máquina (uma vez)

Requisitos: Node 24, Python 3.12 e [Docker Desktop](https://www.docker.com/products/docker-desktop/) aberto.

```powershell
npm install
cd frontend; npm ci; cd ..
py -3.12 -m venv backend\.venv312
cd backend; .venv312\Scripts\python -m pip install -e ".[test]"; cd ..
npm run local:setup
```

O primeiro `local:setup` baixa alguns GB. Ele sobe o Supabase local, configura os `.env`, aplica as migrations e cria dados de teste. Um `.env` que aponte para outro ambiente é guardado como `.env.remoto`. Ele também liga os perfis de leitura (`READING_PROFILES_ENABLED` e `VITE_READING_PROFILES_ENABLED`) só no ambiente local. Para alterar perfis, o app pede a senha do responsável; com a conta de teste, use `JardimLocal2026`.

## Uso diário

```powershell
npm run local:start
cd backend; .venv312\Scripts\python -m uvicorn app.main:app --reload   # terminal 1
cd frontend; npm run dev                                               # terminal 2
```

| Comando | Efeito |
|---|---|
| `npm run local:start` | Sobe o Supabase local |
| `npm run local:stop` | Para o Supabase e mantém os dados |
| `npm run local:setup` | Aplica migrations novas e recria os dados de teste que faltarem |
| `npm run local:reset` | **Apaga os dados locais** e recria tudo |

## Endereços

| Serviço | Endereço |
|---|---|
| Aplicativo | http://127.0.0.1:5173 |
| API (Swagger) | http://127.0.0.1:8000/docs |
| Supabase Studio | http://127.0.0.1:54323 |
| E-mails de teste | http://127.0.0.1:54324 |

Contas fictícias, com a senha `JardimLocal2026`: `admin@jardim.test` (painel em `/admin`) e `responsavel@jardim.test`.

## DBeaver

Crie uma conexão **PostgreSQL**:

| Campo | Valor |
|---|---|
| Host | `127.0.0.1` |
| Porta | `54322` |
| Banco | `postgres` |
| Usuário | `postgres` |
| Senha | `postgres` |

As tabelas do app estão no schema `public`. As contas de login estão em `auth.users`. Altere a estrutura das tabelas por migrations do Alembic, não pelo DBeaver.

## Proteções

- Com `APP_ENV=local`, o backend e o Alembic recusam banco ou Supabase fora desta máquina.
- `npm run dev` recusa endereços remotos.
- HTTP no login exige `APP_ENV=local` e host local. Nos outros casos, somente HTTPS.
- Não use `supabase link`, `db push` nem `config push`.

## Problemas comuns

| Sintoma | Solução |
|---|---|
| "Docker não encontrado" ou "não está em execução" | Abra o Docker Desktop e espere ele iniciar |
| Porta 54321 a 54324 ocupada | Feche o programa que a usa ou pare outro projeto Supabase |
| "não é um endereço local" ou "aceita somente banco de dados local" | Rode `npm run local:setup` |
| O e-mail não chegou | Ele não é enviado de verdade: abra http://127.0.0.1:54324 |
