# Bloco 2.3.1 — auditoria, hardening e preparação familiar

**Estado atual:** a implantação autorizada em desenvolvimento foi concluída em 06/11/2026, revisão final `0005_family_tables_hardening`; [consulte os resultados](family-migrations-deployment-result.md). As descrições de grants/RLS desligado e de migrations pendentes abaixo pertencem ao diagnóstico histórico, não ao estado atual. Flags familiares continuam desativadas.

Atualização pré-implantação (06/11/2026): seguir também [o procedimento do Bloco 2.3.2](family-migrations-predeployment.md). A 0005 ainda não aplicada e o SQL independente agora incluem `alembic_version`, devido aos grants web de escrita encontrados no ledger. O relatório abaixo registra o escopo/testes do Bloco 2.3.1; o novo procedimento traz o backup e os ensaios posteriores atualizados. Nenhuma alteração remota foi aplicada.

Data: 2026-11-05. Branch `feature/login`. **Nenhum SQL de alteração foi executado no Supabase.** Interfaces, leitores, dados editoriais, Storage, configuração Auth e flags foram preservados. Este documento complementa `family-profiles-foundation.md`; não ativa o Bloco 2.4.

## A. Auditoria somente leitura

Alvo reconfirmado: projeto de desenvolvimento `ijxpesqxcscyrsnibbly`, PostgreSQL **17.11**, Session Pooler, banco `postgres`, revisão **`0003_user_display_name`**. A ferramenta verifica o identificador do projeto no usuário da conexão e o host do pooler sem imprimi-los; usa transações READ ONLY e timeout. Relatório sanitizado completo em `security/family-db-audit.json`, sem nomes, e-mails, UUIDs de pessoas, tokens ou strings de conexão. Resultados são um retrato do catálogo nas transações de auditoria, não garantia de ausência de mudanças posteriores.

| Tabela da aplicação | Schema / proprietário | RLS / FORCE / policies | Acesso efetivo de `anon` e `authenticated` |
| --- | --- | --- | --- |
| users | public / postgres | desligado / desligado / nenhuma | SELECT, INSERT, UPDATE, DELETE e demais privilégios abaixo |
| reading_profiles | public / postgres | desligado / desligado / nenhuma | idem |
| reading_progress | public / postgres | desligado / desligado / nenhuma | idem |
| favorites | public / postgres | desligado / desligado / nenhuma | idem |

Também concedidos diretamente: TRUNCATE, REFERENCES, TRIGGER e MAINTAIN. Sem ACLs explícitas por coluna; grants de tabela já permitem acessar colunas. `PUBLIC` não aparece como concessão adicional nessas tabelas no retrato atual. `service_role` e `postgres` também têm acesso amplo; ambos possuem BYPASSRLS. `anon` e `authenticated` não possuem BYPASSRLS/superuser nem herança de roles privilegiadas no retrato auditado. `authenticator` pode assumir os papéis web; essa é a operação normal do PostgREST e não deve ser confundida com uma identidade de família.

Nenhuma view/materialized view dependente, sequência vinculada ou herança/particionamento das tabelas familiares foi encontrada. Nenhuma função customizada candidata nos schemas de aplicação nem referência catalogada/textual explícita às tabelas familiares foi encontrada. Funções SECURITY DEFINER gerenciadas encontradas: três em `storage`, duas em `vault`, sem EXECUTE efetivo para os dois papéis web. Nenhuma foi alterada. Catálogo e busca textual não provam ausência de todos os caminhos de SQL dinâmico ou futuras extensões; reauditar após mudanças de funções/views.

Há default ACLs amplas para novos objetos `public` criados por `postgres` e `supabase_admin`, inclusive tabelas, funções e sequências. O hardening é deliberadamente restrito às quatro tabelas atuais: **novas tabelas privadas devem ser protegidas na mesma transação de criação**, com revisão de grants, policies e dependências. Não alterar globalmente os defaults de schemas gerenciados sem inventário próprio.

Contagens agregadas: três contas da aplicação, uma administrativa; zero perfis, progressos e favoritos. As três contas mapeiam para Supabase Auth pelo `auth_provider_subject`; **nenhum `users.id` é igual ao UUID Auth correspondente**. `auth.users` é outra tabela, gerenciada pelo provedor, com RLS habilitado e proprietário diferente; não é alvo do hardening.

Não há uso frontend de `supabase.from()` ou `.rpc()` para essas tabelas. O singleton `frontend/src/lib/supabase.ts` usa somente credencial pública e Auth; persiste/renova sessão e mantém `detectSessionInUrl: false`. O frontend chama o FastAPI com Bearer via cliente autenticado; providers não atribuem propriedade ou papel a partir de metadados do cliente. O backend conecta diretamente por SQLAlchemy/Psycopg, com TLS, pool limitado e parâmetros ocultos; a identidade efetiva **`postgres` é proprietária e BYPASSRLS**, embora não superuser. `require_admin` lê `users.role` pelo `auth_provider_subject` validado. O serviço de mídia usa credencial privilegiada somente no servidor para Storage; não será revogada por este SQL.

**Schemas expostos pela Data API: desconhecidos.** Nenhuma configuração `pgrst.db_schemas` apareceu no catálogo consultável; isso não comprova desativação ou quais schemas estão expostos na configuração externa. O `503` observado anteriormente também não comprova desativação. Conferir manualmente no painel/API de gerenciamento autorizada antes da implantação e testar a Data API após o hardening, sem imprimir dados de famílias.

## B. Estratégia escolhida: C

Combinar revogação de grants diretos/por coluna de `PUBLIC`, `anon` e `authenticated` com ENABLE RLS **sem policies web** (negação padrão). O navegador não precisa ler essas tabelas: regras de propriedade ficam no FastAPI. Não criar policies por proprietário apenas para oferecer um caminho de acesso que o produto não usa.

Não usar FORCE RLS: preservar a conexão proprietária auditada. O backend continuará autorizado e **continua responsável pelo filtro de conta**; admin editorial não tem bypass de família no serviço de perfis. Service role permanece server-only. Uma futura role de runtime menos privilegiada exigirá grants/policies próprios e testes antes da troca, não apenas alterar a URL.

Esse desenho considera tanto grants quanto RLS: RLS não protege TRUNCATE nem conexões proprietárias/BYPASSRLS; grants por coluna sobrevivem a um REVOKE apenas da tabela. Referências oficiais: [privilégios PostgreSQL 17](https://www.postgresql.org/docs/17/ddl-priv.html), [RLS PostgreSQL 17](https://www.postgresql.org/docs/17/ddl-rowsecurity.html).

## C. Hardening preparado, não aplicado

- Payload SQL congelado: `backend/alembic/versions/sql/family_tables_hardening.sql`.
- Revisão **`0005_family_tables_hardening`**, descendente de `0004_reading_profiles_foundation`.
- SQL independente revisável: `docs/migrations/family_tables_hardening.sql`, gerado por `backend/tools/prepare_family_hardening.py` sem carregar `.env` ou conectar.

Não reescrever a 0004. A proteção de tabelas já existentes não deve depender da ativação de perfis. O SQL independente é compatível com schema 0003/0004 e pode ser autorizado e aplicado antes da 0004, sem alterar `alembic_version`. Depois, 0005 reaplica o mesmo payload idempotentemente e registra a revisão normalmente. **Não fazer stamp da 0005 antes da 0004.**

O payload exige PostgreSQL 17+, quatro tabelas normais pertencentes ao executor, ausência de FORCE RLS, policies, herança ou sequências inesperadas, e ausência de caminhos privilegiados dos papéis web. Interrompe diante de views dependentes acessíveis ou funções customizadas SECURITY DEFINER executáveis. Revoga privilégios de tabela e coluna, liga RLS, verifica privilégios residuais inclusive herdados e falha com rollback se encontrá-los. Usa timeout de lock de 5s e de statement de 30s; não usa CASCADE. Não apaga dados, não altera contas/papéis da aplicação, não muda Auth/Storage e não revoga a role proprietária ou service role.

Antes de aplicar, reauditar dependências e destino: qualquer diferença nos prechecks exige revisão. O downgrade da 0005 **recusa reversão automática**, para não reabrir acesso privado silenciosamente; rollback de permissões deve ser um plano específico, revisado, autorizado e baseado no catálogo/backup anterior. Defaults para futuros objetos não são alterados.

## D. Revisão da 0004

Compatível com PostgreSQL 17.11 auditado e testado localmente. Origem correta `0003_user_display_name`; revisão cabe em `alembic_version` (32 caracteres). Remoto ainda não possui `profile_type` e tem zero registros em `reading_profiles`; não há conflito com novos campos ou dados atuais.

| Campo novo | Tipo / nulabilidade | Default |
| --- | --- | --- |
| profile_type | VARCHAR(10), NOT NULL | child |
| avatar_key | VARCHAR(32), NOT NULL | book |
| preferences | JSONB, NOT NULL | objeto vazio |
| archived_at | TIMESTAMPTZ, NULL permitido | NULL |

Três checks: tipo adult/child, catálogo de sete avatares e JSON objeto. Índice único parcial por proprietário somente para adulto ativo; índice composto proprietário/arquivamento. Não altera FKs, IDs, proprietários, capítulos, cenas, progresso ou favoritos. O perfil legado recebe tipo child como menor privilégio. Objeto vazio de preferências é válido; os defaults completos são resolvidos pelo schema da aplicação.

Upgrade usa ALTER/CREATE e exige locks; executar em janela controlada com backup e timeout. Futuras bases com muitos perfis precisam avaliar tempo de verificação de checks/criação de índices. Downgrade perde tipo/avatar/preferências/estado de arquivamento e pode tornar arquivados novamente visíveis ao código legado; não é um rollback funcional neutro. Não executar sem backup e revisão. A 0004 **não** protege grants por si só.

## E–F. Verificação parental e contratos

Contrato definitivo, ameaças, prova por senha atual no Supabase, concessão de cinco minutos, revogação, múltiplas abas/dispositivos e matriz de escopos em **`family-parental-authorization.md`**. Não existe autorização baseada no perfil adulto ou em storage do navegador. Produção continua bloqueada para mutações familiares.

Decisão de produto: **modo infantil seguro depende de fronteira BFF que retire as credenciais Supabase do adulto do alcance do JavaScript/dispositivo infantil**. Um gate FastAPI não protege todas as operações diretas de Supabase Auth. A preferência atual de confirmação de e-mail permanece intacta. Não há emissão de concessões, novo login infantil, PIN ou interface neste bloco.

## G. Verificações

PostgreSQL **17.11 real**, cluster temporário exclusivo deste teste, SCRAM e bind somente `127.0.0.1`; senha aleatória local não impressa, sem tocar `.env`. Todas as URLs de teste ficam limitadas a host local e banco `test_*`. Cluster parado após execução. Os dados de teste não foram inseridos no Supabase.

- Suíte completa backend: **191 aprovados, zero skips**, incluindo concorrência de provisionamento, integridade PostgreSQL e migration 0004 real.
- Hardening real: grants de tabela/coluna removidos; `anon` e `authenticated` bloqueados; após grant acidental de CRUD, RLS ainda bloqueia leitura/inserção/alteração/exclusão; alegações de admin/metadados não abrem acesso; proprietário mantém leitura/escrita e admin preservado; reexecução idempotente; views, funções, policy inesperada e grant herdado interrompem atomicamente. A verificação final de nove testes de hardening/migration também passou usando uma role proprietária **sem SUPERUSER e sem BYPASSRLS**, comprovando que esse acesso não depende do superusuário do cluster de teste.
- 0004 real: legado preservado, defaults/FK/admin intactos; índice de adulto ativo e checks de tipo/avatar/JSON/nulabilidade validados.
- Testes de domínio/API existentes: conta própria, outra família, administrador sem bypass, arquivado, campos proibidos, ausência de JWT e escrita sem verifier. Testes da política parental: expirado/ausente/revogado, outra conta/sessão/dispositivo, escopo, prova antiga e refresh sem prorrogação. Não são testes de emissão real no Supabase.
- Frontend: **315 testes em 44 arquivos**, lint, TypeScript e build. Sem mudança de interface neste bloco. Avisos existentes: bundle principal maior que 500 kB no Vite e depreciação HTTPX/TestClient; não foram ocultados.

Reprodução em PowerShell, partindo de `backend/`:

```powershell
.\.venv312\Scripts\python.exe tools/audit_family_security.py
# Somente leitura remota; valida o projeto autorizado antes de conectar.
.\.venv312\Scripts\python.exe tools/test_family_security_local.py --bin 'C:\Backups\JardimDePapel\tools\postgresql-17.11\pgsql\bin'
# Cria e encerra somente um cluster local descartável, com dados na .venv312 ignorada.
```

Também é possível fornecer `TEST_DATABASE_URL` de um PostgreSQL 17+ local isolado em banco `test_*` e executar `python -m pytest`. Sem esse ambiente, testes reais são explicitamente skipped; SQLite/mocks não provam RLS. A role do banco de teste precisa criar os próprios schemas e roles efêmeros; nunca usar banco remoto para isso.

Pendentes antes da liberação: ensaio da emissão/revogação parental e política de sessão única com Supabase, implementação BFF/registro central, execução autorizada remota do hardening/0004/0005 e verificação externa da Data API. Nenhuma configuração remota ou fluxo com senha real foi testado neste bloco.

## H. Ordem segura de implantação (somente após autorização)

1. Manter as duas flags de perfis falsas. Confirmar alvo de desenvolvimento, revisão 0003, backup novo recuperável e snapshot de grants/policies/dados. O backup antigo não deve ser presumido atualizado para contas criadas depois dele.
2. Reexecutar auditoria READ ONLY; confirmar painel/API/Storage não usam SQL direto do navegador nas tabelas. Revisar integralmente o SQL preparado e confirmar configuração Data API no painel.
3. Autorizar separadamente e aplicar o SQL de hardening independente em **uma transação**, protegendo desde já as tabelas existentes. Não atualizar a revisão Alembic manualmente. Se qualquer precheck falhar, rollback e revisão; nunca remover o precheck para forçar passagem.
4. Reauditar grants/colunas/RLS/dependências; testar Data API como visitante/autenticado sem ler dados pessoais, API de conta própria e painel administrativo. Conferir contagens/roles e funcionamento do backend proprietário. Não usar service role para simular navegador.
5. Após autorização específica, aplicar somente `python -m alembic upgrade 0004_reading_profiles_foundation`; verificar estrutura, índices, FKs e dados. Depois autorizar/aplicar somente `python -m alembic upgrade 0005_family_tables_hardening`. Evitar `upgrade head` não revisado. Se o SQL independente já foi aplicado, 0005 é revalidação idempotente.
6. Repetir verificações, restaurabilidade do backup e testes de regressão. **Não ligar flags nem liberar gerenciamento** sem implementar/verificar os contratos parentais, a fronteira de credenciais e autorização do próximo bloco.

Nenhuma etapa de escrita acima foi executada remotamente neste trabalho.

## I. Arquivos deste bloco

Criados: migration 0005 e seu payload SQL, `app/core/parental_policy.py`, `tools/audit_family_security.py`, `tools/prepare_family_hardening.py`, `tools/test_family_security_local.py`, `tests/test_parental_policy.py`, `tests/test_family_hardening.py`, este relatório, `family-parental-authorization.md`, `security/family-db-audit.json` e `migrations/family_tables_hardening.sql`.

Modificados: `tests/test_reading_profiles_migration.py` (checks reais adicionais) e `family-profiles-foundation.md` (ponte para as decisões revisadas). Nenhum arquivo de frontend alterado neste bloco; alterações já existentes da branch foram preservadas. Migrations 0001–0004 preservadas.

## J. Impedimentos restantes

O código e o plano estão preparados; o banco remoto **continua com grants amplos e RLS desligado** até autorização e aplicação do hardening. Fundamento familiar permanece desativado. Falta confirmar exposição Data API, aplicar revisões autorizadas, implementar armazenamento/serviço de concessões com prova real e revogação transacional, e a fronteira BFF antes de oferecer modo infantil com isolamento de conta. O frontend privilegiado compartilhado atual não deve ser apresentado como separação de segurança entre criança e responsável.
