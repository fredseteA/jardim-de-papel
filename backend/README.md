# API Jardim de Papel

Para instalar e executar, siga [o guia de desenvolvimento local](../docs/local-development.md). Testes: `.venv312\Scripts\python -m pytest`.

`DATABASE_URL` aceita `postgresql://` ou `postgresql+psycopg://`, usando Psycopg 3; em produção, use o Session Pooler Supabase com TLS. `CORS_ORIGINS` é uma lista JSON de origens. Nunca publique `.env`. Swagger: `/docs`. `/health` verifica o processo; `/health/ready` executa exclusivamente `SELECT 1` no banco e retorna 503 se não estiver disponível.

O catálogo público é somente leitura. Catálogo: `GET /api/v1/collections`, `/api/v1/collections/{slug}`, `/api/v1/stories`, `/api/v1/stories/{slug}`, `/api/v1/stories/{slug}/chapters` e `/api/v1/stories/{slug}/reading`. Listas aceitam `limit` (1–100) e `offset`; histórias também aceitam `collection` como slug de coleção publicada. As rotas administrativas exigem login de admin: veja [admin-authentication.md](../docs/admin-authentication.md).

## Migrations

O Alembic é a única fonte do schema. Localmente, `npm run local:setup`, na raiz, aplica as migrations. Em produção, siga [o guia de publicação](../docs/production-release.md).

Para novas alterações, revise `alembic revision --autogenerate -m "descrição"` antes de aplicar; autogeração não substitui revisão. Desde a 0006, tabelas novas criadas pelo backend em `public` nascem fechadas para a Data API do Supabase. Habilite RLS na mesma migration que criar a tabela. Veja [editorial-tables-hardening.md](../docs/editorial-tables-hardening.md).

Os testes padrões não usam o banco remoto. Os testes de integração opcionais exigem um PostgreSQL **local e isolado**, com nome começando por `test_`, informado em `TEST_DATABASE_URL`; eles criam e removem um schema temporário. Nunca informe o Supabase nessa variável.

## Importação editorial

Consulte [o inventário e procedimento de Chapeuzinho](../docs/chapeuzinho-content-migration.md). O importador não aplica migrations nem apaga conteúdo. Revise o JSON exportado e confirme o ambiente antes de executar.
