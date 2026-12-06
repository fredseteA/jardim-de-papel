# Proteção das tabelas editoriais (migration 0006)

## Problema

No Supabase, toda tabela criada pelo usuário `postgres` no schema `public` recebia, por padrão, todas as permissões para os papéis do navegador (`anon` e `authenticated`). A 0005 fechou só as tabelas de família.

No ambiente local, com a chave pública do site, a Data API lia rascunhos e aceitava alterações em `stories`, `chapters`, `scenes`, `collections`, `collection_stories`, `media_assets` e `scene_media`.

O app não usa a Data API. O conteúdo publicado chega ao navegador pelo backend, que é dono das tabelas.

## O que a 0006 faz

Arquivos: `backend/alembic/versions/0006_editorial_tables_hardening.py` e `backend/alembic/versions/sql/editorial_tables_hardening.sql`. SQL para revisão: [migrations/0006_editorial_tables_hardening.sql](migrations/0006_editorial_tables_hardening.sql).

- Nas 7 tabelas editoriais: revoga as permissões de tabela e de coluna de `PUBLIC`, `anon` e `authenticated`, e liga o RLS sem policies e sem FORCE.
- Fecha a permissão padrão do papel que roda a migration no schema `public`. Tabelas, sequências e funções criadas depois já nascem fechadas para o navegador.
- Não altera dados. Não mexe nos padrões do `supabase_admin` nem nos schemas `auth` e `storage`.
- Antes de alterar qualquer coisa, aborta a transação inteira se encontrar:
  - outro dono nas tabelas
  - FORCE RLS, policies ou herança
  - papel web que herde um papel privilegiado
  - view legível ou função SECURITY DEFINER que o navegador consiga usar
  - sequência ligada a essas tabelas
- Não tem downgrade automático.

O backend continua com acesso total, porque é o dono das tabelas e o RLS não vale para o dono sem FORCE. Os filtros de publicação continuam no código da API.

## Aplicar em produção

Siga o [guia de publicação](production-release.md): primeiro o backup, depois `alembic upgrade <revisão atual>:head --sql` para revisar e por fim `alembic upgrade head`. Se a migration abortar, nada foi alterado. Investigue a causa antes de tentar de novo.

## Conferir depois (somente leitura)

```sql
SELECT relname, relrowsecurity AS rls,
       has_table_privilege('anon', oid, 'SELECT,INSERT,UPDATE,DELETE') AS anon,
       has_table_privilege('authenticated', oid, 'SELECT,INSERT,UPDATE,DELETE') AS authenticated
FROM pg_class
WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace
ORDER BY relname;
```

Resultado esperado em todas as tabelas: `rls = true`, `anon = false` e `authenticated = false`.

## Tabelas novas

A partir da 0006, uma tabela criada pelo backend já nasce fechada para o navegador. Mesmo assim, ligue o RLS na mesma migration que criar a tabela.
