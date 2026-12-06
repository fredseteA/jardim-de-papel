# FAM-01 — Bloco 1.1: fundação da autenticação familiar

## Escopo

Identidade Supabase compartilhada, conta da aplicação e cliente frontend único. Sem telas familiares, AuthProvider familiar, CRUD infantil, sincronização de progresso/favoritos, configurações remotas ou alterações editoriais.

## Identidade e administração

`backend/app/core/auth.py` centraliza a verificação preexistente: Bearer, assinatura, algoritmos ES256/RS256 via JWKS ou HS256 legado configurado, emissor, audiência, expiração, iat e sub UUID. Não cria senhas nem emite tokens. A identidade vem apenas do JWT assinado; o payload de conta não aceita IDs ou papéis.

`admin_auth.require_admin` continua disponível no mesmo caminho e exige `users.role = admin` no banco, usando a mesma função de identidade. Seu SELECT carrega apenas id/role: a autorização administrativa não depende de a nova coluna opcional de nome já existir. Todas as rotas administrativas continuam com suas dependências anteriores. Claims/metadados `role=admin` não promovem usuários.

## Contratos

`POST /api/v1/account/bootstrap` exige JWT e JSON:

```json
{ "display_name": "Maria José" }
```

Nome obrigatório, string entre 2 e 80 caracteres após normalizar espaços; caracteres de controle são recusados. Campos extras são recusados (422), incluindo role, id, user_id e auth_provider_subject. Nome é um dado de apresentação, nunca fonte de autorização.

O backend executa `INSERT ... ON CONFLICT (auth_provider_subject) DO NOTHING`, com UUID próprio e papel reader fixado pelo servidor. O índice único já existente arbitra corridas. Depois consulta a própria conta e confirma a transação. Nunca executa DO UPDATE nem altera nomes/papéis de contas existentes, mesmo quando o nome legado é NULL. Bootstrap não é endpoint de edição de nome. Uma falha de banco faz rollback e retorna 503 sanitizado, sem revelar SQL, credenciais ou tokens.

Resposta 200, tanto na criação quanto na repetição:

```json
{ "id": "UUID-DA-CONTA-DA-APLICACAO", "display_name": "Maria José", "role": "reader" }
```

`GET /api/v1/account/me` retorna esse mesmo contrato da própria conta (nome pode ser NULL em contas antigas). Não cria registros. JWT ausente/inválido/expirado retorna 401; identidade válida sem conta retorna 404 com `detail.code = account_not_provisioned`. A resposta não inclui auth_provider_subject, refresh/access tokens ou dados de outra família. Conta administrativa preexistente retorna seu papel admin sem alteração.

O bloco exige JWT válido, mas não introduz política adicional de confirmação de e-mail. A configuração efetiva do Supabase e o fluxo de cadastro/confirmacão serão tratados nos próximos blocos. O verificador local continua sujeito à validade do JWT; não adiciona revogação instantânea de sessões.

## Frontend

`frontend/src/lib/supabase.ts` é o único ponto de criação do SDK. `features/admin/auth.ts` importa e reexporta a mesma instância para preservar consumidores existentes. As opções permanecem persistSession/autoRefreshToken habilitados e detectSessionInUrl desabilitado. Login, logout, prova temporária de recuperação, callbacks e autorização administrativa não foram redesenhados.

Não foi criado outro storageKey, outro cliente ou sessão paralela. O futuro AuthProvider familiar poderá importar o módulo compartilhado, mas ainda não existe nesta entrega.

## Migration e aplicação segura

`0003_user_display_name` depende de `0002_user_role`. Única alteração de negócio:

```sql
ALTER TABLE users ADD COLUMN display_name VARCHAR(80);
```

Coluna nullable, sem backfill, sem alteração de role, subject, IDs ou reading_profiles. O SQL completo, incluindo transação e atualização normal da versão Alembic, está em `docs/migrations/0003_user_display_name.sql`. Foi gerado em modo offline, sem conexão ou aplicação remota.

Antes de aplicar em qualquer banco real: confirmar projeto/destino por meios que não imprimam credenciais, conferir backup, `alembic current` em 0002_user_role, inspecionar a ausência de coluna conflitante e revisar o SQL. Obter autorização explícita antes da execução remota. Com ambiente correto e autorização:

```powershell
cd backend
./.venv312/Scripts/python.exe -m alembic upgrade 0003_user_display_name
./.venv312/Scripts/python.exe -m alembic current
```

Validar a coluna nullable, versão 0003_user_display_name, contagens/IDs dos usuários e papéis preservados. Migrar antes de habilitar os endpoints de conta. O downgrade remove nomes e é destrutivo: não executar em produção sem revisão própria. Nenhuma migration anterior foi modificada.

## Configuração e testes

Este bloco não requer novo segredo ou chave pública. Reutiliza SUPABASE_URL, audiência/assinatura e DATABASE_URL do backend; VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY do frontend. Service role nunca vai ao frontend. Cadastro público, SMTP, confirmação e novas Redirect URLs não foram alterados; serão pré-requisitos do bloco de telas/callbacks.

Backend: `python -m pytest -q`. Testes HTTP usam SQLite temporário por teste, JWTs/chaves fictícios e 16 requisições concorrentes. Teste adicional de PostgreSQL real está em `test_accounts_postgres.py`: só executa com TEST_DATABASE_URL apontando a localhost/127.0.0.1/::1 e banco test_*. Ele usa schema aleatório isolado e o remove ao terminar; recusa bancos remotos. Sem essa configuração, é ignorado explicitamente. Também há verificação do SQL PostgreSQL ON CONFLICT e da migration.

Frontend: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`. O teste do singleton verifica uma chamada de createClient e igualdade da instância compartilhada com o módulo administrativo. Regressões cobrem login administrativo, recuperação, guards e funcionalidades existentes.

Resultado final: backend **112 aprovados, 2 ignorados** (integrações PostgreSQL locais não configuradas); frontend **161 aprovados**. Lint e TypeScript aprovados; build aprovado com o aviso preexistente de bundle acima de 500 kB. Backend mantém um aviso de depreciação do TestClient/HTTPX. O teste de autorização administrativa também passou contra uma tabela users legada sem display_name. Nenhum teste utilizou contas, arquivos ou banco do Supabase real.
