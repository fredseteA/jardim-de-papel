# Publicação em produção

Produção é publicada somente a partir da `main`. Nenhum comando `local:*` acessa produção.

## Configuração dos painéis (uma vez)

- [ ] **GitHub:** proteger a `main` e exigir pull request.
- [ ] **Vercel:** `main` como branch de produção e Root Directory `frontend`.
- [ ] **Vercel:** variáveis de produção somente em *Production*, para que prévias de branch não acessem dados reais.
- [ ] **Hospedagem do backend:** publicar somente a `main`. Não definir `APP_ENV=local`.
- [ ] **Supabase Auth:** URL do site e URLs de retorno do domínio de produção (`/auth/callback`, `/redefinir-senha`, `/admin/reset-password`), confirmação de e-mail e provedor de e-mail real.
- [ ] **Supabase Data API:** desativar. O aplicativo não a usa. Até aplicar a [migration 0006](editorial-tables-hardening.md), as tabelas de histórias ficam abertas a quem tiver a chave pública.

## A cada publicação

1. Testar a branch no ambiente local e revisar o pull request.
2. Se houver migration, fazer o backup e aplicá-la **antes do merge**, porque o merge pode publicar automaticamente. A migration precisa funcionar também com a versão que está no ar.
3. Fazer o merge na `main`.
4. Aguardar a publicação do backend e do frontend.
5. Verificar `/health/ready`, o catálogo, a leitura de uma história, o login e o painel admin.

Se algo falhar, republique a versão anterior. Não use `alembic downgrade` em produção.

## Backup e migration

Abra um terminal **novo** na pasta `backend`, na versão revisada do código. Informe a conexão de propósito e feche o terminal ao terminar:

```powershell
$env:APP_ENV = 'production'
$env:DATABASE_URL = Read-Host 'DATABASE_URL de produção'

.venv312\Scripts\python tools\backup_development.py --bin <pasta bin do PostgreSQL 17> --directory <pasta fora do repositório>
.venv312\Scripts\python -m alembic current
.venv312\Scripts\python -m alembic upgrade <revisão atual>:head --sql   # revisar; não altera o banco
.venv312\Scripts\python -m alembic upgrade head
```

Só continue após o backup terminar sem erro.

## Perfis de leitura (flags)

`READING_PROFILES_ENABLED` (backend) e `VITE_READING_PROFILES_ENABLED` (frontend) ficam desligadas em produção até a interface de perfis (FAM-02, entrega 2) ser aprovada. Para ligar:

1. Confirmar que a migration `0008_reading_progress_mode` já está aplicada (`alembic current`). Ela só adiciona a coluna `reader_mode` em `reading_progress`, com valor padrão, e deve ir para produção antes do merge do LEI-14.
2. No painel do Supabase Auth, conferir se a política de sessão única está desligada. Se estiver ligada, a confirmação do responsável derruba a sessão original. Veja [family-parental-authorization.md](family-parental-authorization.md).
3. Ligar primeiro a flag do backend e depois a do frontend.

Para desligar, faça na ordem inversa. Os dados ficam preservados. Ele cobre o banco, não os arquivos do Storage. Apesar do nome, `backup_development.py` aponta para o projeto Supabase atual, que passa a ser produção.
