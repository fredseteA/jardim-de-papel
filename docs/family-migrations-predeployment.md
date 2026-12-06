# Bloco 2.3.2 — pré-implantação controlada

**Atualização:** a execução autorizada foi concluída em 06/11/2026 no desenvolvimento, com revisão final 0005. Consulte [o resultado aplicado e os checkpoints](family-migrations-deployment-result.md). Este documento é o procedimento e retrato de pré-implantação; não deve ser interpretado como o estado atual do banco nem reexecutado desde 0003.

Inspeção de 06/11/2026, branch `feature/login`. **Não houve alteração de schema/dados, hardening ou migration no Supabase remoto.** O único backup novo foi uma leitura consistente. Todos os ensaios de escrita/restauração ocorreram em clusters PostgreSQL locais descartáveis, já encerrados.

## Diagnóstico atual

- Alvo: desenvolvimento Supabase `ijxpesqxcscyrsnibbly`, PostgreSQL **17.11**, Session Pooler; revisão **`0003_user_display_name`**. Os quatro campos da 0004 continuam ausentes.
- `public.users`, `reading_profiles`, `reading_progress`, `favorites`: proprietário `postgres`, RLS e FORCE RLS desligados, nenhuma policy. Grants efetivos amplos para `anon`/`authenticated`, incluindo CRUD, TRUNCATE, REFERENCES, TRIGGER e MAINTAIN.
- **Achado adicional:** `public.alembic_version` também permite SELECT/INSERT/UPDATE/DELETE/TRUNCATE aos papéis web. A integridade do histórico não pode depender de a Data API supostamente estar desligada. A 0005, ainda não implantada, e seu SQL independente foram ajustados para proteger essa tabela junto das quatro tabelas privadas. Não houve alteração das migrations 0001–0004.
- Backend usa role PostgreSQL `postgres`, proprietária, sem SUPERUSER, mas com BYPASSRLS e privilégios amplos. Manter essa identidade nesta implantação; não trocar a role junto com o schema. Os testes também comprovam o caminho de proprietário sem SUPERUSER **nem** BYPASSRLS em ambiente isolado.
- Nenhuma view dependente, sequência vinculada, herança, policy ou função customizada que ofereça desvio foi encontrada na inspeção. Papéis web não herdam role proprietária/BYPASSRLS. As funções gerenciadas SECURITY DEFINER encontradas em Storage/Vault não são executáveis pelos papéis web no catálogo auditado. Reauditar se houver qualquer mudança antes da execução; catálogos não provam inexistência de SQL dinâmico arbitrário futuro.
- Default ACLs de `public` continuam amplas: objetos novos criados por `postgres`/`supabase_admin` podem receber grants inseguros. A 0005 não muda defaults globais nem schemas gerenciados. Novas tabelas privadas precisam de hardening na transação de criação. Adicionar colunas pela 0004 **não recria** as tabelas nem seus grants, confirmado no ensaio da alternativa B.
- Exposição/configuração externa da Data API: **desconhecida**. Ausência de `pgrst.db_schemas` consultável ou resposta 503 anterior não significa API desativada.

Inventário sanitizado atual: `docs/security/family-db-audit.json`. Contagens confirmadas no snapshot do backup: **3 usuários (1 admin), 1 história, 4 capítulos, 25 cenas, 42 mídias, 25 vínculos de cena, 1 coleção, 1 associação coleção/história; zero perfis, progressos e favoritos.** Supabase Auth tem três usuários. UUIDs de Auth e aplicação são distintos; o vínculo é `auth_provider_subject`.

### Dependências legítimas preservadas

| Consumidor | Dependência | Efeito esperado |
| --- | --- | --- |
| Frontend familiar | Supabase Auth compartilhado, GET/PATCH `/account/me`, POST `/account/bootstrap` pelo FastAPI | Não usa PostgREST direto nas tabelas; permanece funcional |
| Painel editorial | JWT validado + `require_admin`, consulta `users.role` por subject | Backend proprietário mantém a consulta; não depende de grants web |
| Conteúdo/leitores | API FastAPI, tabelas editoriais e referências de mídia | Sem alteração de dados/URLs/arquivos |
| Perfis familiares | GET proprietário, feature flag atualmente falsa | Continua desativado; sem criação/seleção de perfis nesta etapa |
| Storage editorial | Serviço backend, configuração privilegiada server-only | Não é alterado; nenhum arquivo enviado, removido ou restaurado |
| Alembic | SELECT/INSERT/UPDATE/DELETE do ledger pelo proprietário | Continua funcionando com RLS sem FORCE; navegador perde acesso |

## Revisão dos três SQLs e escolha da ordem

Artefatos produzidos offline pelo código real do Alembic:

- `docs/migrations/0004_reading_profiles_foundation.sql`.
- `docs/migrations/0005_family_tables_hardening.sql`.
- `docs/migrations/family_tables_hardening.sql` — BEGIN/COMMIT próprios, sem alteração de revisão.

O payload da 0005 está em `backend/alembic/versions/sql/family_tables_hardening.sql`. Ele usa somente objetos já existentes em 0003: as quatro tabelas, `alembic_version`, colunas consultadas dinamicamente e catálogos PostgreSQL/roles. **Não depende dos quatro campos, checks ou índices da 0004.** A dependência Alembic `down_revision=0004...` ordena o histórico, sem representar uma dependência estrutural do hardening.

A 0004 adiciona `profile_type` (child), `avatar_key` (book), `preferences` (objeto JSONB) e `archived_at` (NULL), três CHECKs e dois índices. IDs/FKs/dados anteriores são preservados. A 0005 revoga grants de tabela e coluna de PUBLIC/anon/authenticated e habilita RLS sem policies nem FORCE. A role proprietária mantém acesso, inclusive ao UPDATE legítimo do ledger feito pelo Alembic.

O SQL independente não cria tabelas, campos, índices ou policies. REVOKE e ENABLE RLS podem ser reaplicados nas condições verificadas; o ensaio executou o SQL em 0003 e depois a CLI real da 0005 sobre o mesmo banco. Sem duplicidade, alteração artificial de versão ou falha. Se surgirem policies, owner diferente, FORCE, heranças, funções/views inesperadas ou grants herdados residuais, os prechecks interrompem a transação; idempotência não significa ignorar drift.

| Ordem | Vantagem | Risco |
| --- | --- | --- |
| A: backup → 0004 → 0005 | Apenas histórico Alembic, operação mais curta | Se 0004 concluir e 0005 falhar, o banco fica em 0004 ainda exposto; dados privados e ledger continuam acessíveis até a correção |
| **B: backup → SQL independente → 0004 → 0005** | Protege tabelas e ledger antes do primeiro avanço; falha posterior não reabre permissões | Existe estado intermediário 0003/0004 já protegido; exige registro do hash e reconciliação pela 0005 |

**Recomendação: B.** O pequeno custo de registrar o hardening antecipado é preferível à janela de exposição da A. O SQL independente mantém exatamente a revisão anterior; não executar `alembic stamp`. A 0005 conclui a reconciliação normalmente, depois da 0004.

## Novo backup e validação

Arquivo fora do Git:

```text
C:\Backups\JardimDePapel\jardim-de-papel-dev_ijxpesqxcscyrsnibbly_2026-11-06_09-27-12_BRT.dump
```

- Tamanho: **435.139 bytes**.
- SHA-256: **`367f3d8c6ff3808d3893a909bea08e8c2055d6fe6b30098808f44abea53d3a55`**.
- pg_dump/pg_restore **17.11**, mesma versão principal do servidor.
- Dump completo do banco em formato custom, sem filtro de schemas/tabelas; exit code 0 e sem stderr.
- Snapshot exportado em transação REPEATABLE READ/READ ONLY: contagens e dump correspondem ao mesmo ponto consistente. TLS mantido na conexão remota; senha somente no ambiente do subprocesso, nunca em argumentos ou saída.
- `pg_restore --list`: **668 entradas**, tabelas e TABLE DATA de todas as 11 tabelas da aplicação e do ledger; índices, constraints, FKs e ACLs presentes.
- Todas as entradas compactadas foram decodificadas para NUL, sem destino de banco e sem restauração, com exit code 0. Não foi considerado válido somente por existir ou ter TOC legível.
- Ensaio adicional: restauração real dos objetos/dados de `public` da aplicação em banco local novo, com owner/ACLs remotos omitidos somente no destino de teste. Contagens e admin correspondem ao manifesto; aplicação posterior da sequência B preserva fingerprints dos dados existentes.
- Manifesto, lista e hash ao lado do dump: `.validation.json`, `.toc.txt`, `.sha256`.

O arquivo contém dados pessoais e objetos Auth potencialmente sensíveis: manter acesso local restrito, não sincronizar/publicar nem adicionar ao Git. Não é backup dos arquivos físicos do Storage, roles globais, tablespaces, chaves/configurações do projeto, SMTP, segredos de Vault externos ou implantação. Contém metadados SQL de Storage quando acessíveis, não os bytes dos arquivos. Extensões listadas: pg_stat_statements, pgcrypto, plpgsql, supabase_vault e uuid-ossp.

Um dump lógico cobre um banco; roles/tablespaces são objetos de cluster. Referências: [pg_dump 17](https://www.postgresql.org/docs/17/app-pgdump.html), [pg_restore 17](https://www.postgresql.org/docs/17/app-pgrestore.html). [Backups do Supabase não incluem os objetos físicos do Storage](https://supabase.com/docs/guides/platform/backups).

## Testes e limites de evidência

**200 testes backend aprovados**, sem skips, no PostgreSQL 17.11 local com SCRAM e loopback. Incluem as regressões de autenticação/painel já existentes. Sem mudanças de frontend neste bloco.

- Duas sequências completas A/B, em bancos novos independentes, pela CLI `python -m alembic upgrade` real, usando exatamente schema `public`, tabelas completas e nomes de roles web reais.
- Role proprietária dos bancos/tabelas do ensaio sem SUPERUSER/BYPASSRLS. A role remota real continua sendo `postgres`/BYPASSRLS; nenhuma permissão remota foi mudada para executar o teste.
- Histórico real `0003 → 0004 → 0005`; SQL antecipado conserva 0003; campos novos da 0004 não recuperam grants; 0005 após hardening antecipado funciona; nova chamada Alembic na mesma revisão é no-op.
- Checks/índices/defaults/FKs validados; dados completos das 11 tabelas comparados antes/depois por contagens e fingerprints, excluindo apenas os campos novos deliberadamente adicionados à tabela de perfis.
- anon/authenticated negados em todas as tabelas protegidas, inclusive ledger; grants de coluna removidos e RLS efetivo após grants acidentais; proprietário mantém acesso. Testes não usam service role para simular navegador.
- Backend real em PostgreSQL: get_account, bootstrap idempotente que preserva admin e require_admin (admin permitido, reader negado); JWTs e UI seguem cobertos pelas regressões existentes, sem autenticar conta real no provedor.
- Falha deliberada na 0004 deixa revisão 0003; falha deliberada na 0005 deixa 0004 e faz rollback do hardening daquela execução. Nenhum comando de próxima migration é iniciado após falha.
- Restauração do backup da aplicação em banco local novo; conferência das contagens/roles; depois sequência B com integridade dos registros preservada. **Não foi ensaiada uma recuperação integral da plataforma Supabase/Auth/Storage**, nem login real contra Auth restaurado.
- Guard local rejeita backup adulterado, antigo ou de outro projeto. Modo padrão do executor preparado foi executado remotamente **somente READ ONLY** e aprovado; `--execute` não foi usado.

Aviso existente: depreciação HTTPX/TestClient. Não houve mudança visual; não foi necessária nova captura de interface. Relatórios anteriores de frontend não foram apresentados como um novo ensaio visual nesta etapa.

Reproduzir os testes, a partir de `backend/`:

```powershell
$env:FAMILY_BACKUP_ARCHIVE='C:\Backups\JardimDePapel\jardim-de-papel-dev_ijxpesqxcscyrsnibbly_2026-11-06_09-27-12_BRT.dump'
.\.venv312\Scripts\python.exe tools/test_family_security_local.py --bin 'C:\Backups\JardimDePapel\tools\postgresql-17.11\pgsql\bin'
if ($LASTEXITCODE -ne 0) { throw 'Ensaio local falhou. Não implantar.' }
```

## Procedimento exato reservado à autorização futura

**Não foi executado.** Não colar todos os blocos como automação única: parar e revisar as pós-condições de cada etapa. Usar o ambiente virtual `.venv312`, mesmo diretório/env conferido, flags familiares falsas e sem escrita editorial/cadastros durante a janela autorizada. Se houver alterações depois do snapshot, criar novo backup e repetir verificações; igualdade de contagens não prova ausência de edições em linhas existentes.

### 1. Verificações imediatamente anteriores

```powershell
Set-Location -LiteralPath 'C:\projetos\JardimDePapel\backend'
git branch --show-current
.\.venv312\Scripts\python.exe tools/audit_family_security.py
if ($LASTEXITCODE -ne 0) { throw 'Auditoria falhou. Parar.' }
$backup='C:\Backups\JardimDePapel\jardim-de-papel-dev_ijxpesqxcscyrsnibbly_2026-11-06_09-27-12_BRT.validation.json'
$sqlHash='606704e0e4f1d680306889d701c4ea871c994403ef594eaf986fc81e8933168a'
.\.venv312\Scripts\python.exe tools/reviewed_family_hardening.py --backup-manifest $backup --sql-sha256 $sqlHash
if ($LASTEXITCODE -ne 0) { throw 'Pré-verificações falharam. Parar.' }
```

Esperado: branch feature/login, projeto autorizado, revisão 0003, quatro campos ausentes, backup/hash/contagens correspondentes e menos de 24h. O limite de 24h é um guard máximo, não uma garantia de ausência de alterações: se a janela for posterior ou houver qualquer edição/cadastro, gerar backup novo com o comando abaixo e usar seu novo manifesto. A ferramenta de auditoria marca consultas indisponíveis; **parar se qualquer consulta relevante estiver `unavailable`**, mesmo se as demais retornarem.

```powershell
.\.venv312\Scripts\python.exe tools/backup_development.py --bin 'C:\Backups\JardimDePapel\tools\postgresql-17.11\pgsql\bin' --directory 'C:\Backups\JardimDePapel'
if ($LASTEXITCODE -ne 0) { throw 'Backup não validado. Parar.' }
```

Revisar grants/owners/roles/views/functions e confirmar Data API no painel. Não mudar configurações remotas como parte destes comandos. Se owner/role/defaults/schema divergirem do auditado, interromper. Hash diferente de SQL exige nova revisão, não apenas atualizar a variável.

### 2. Hardening independente — exige autorização explícita separada

```powershell
.\.venv312\Scripts\python.exe tools/reviewed_family_hardening.py --backup-manifest $backup --sql-sha256 $sqlHash --execute
if ($LASTEXITCODE -ne 0) { throw 'Hardening falhou ou estado ficou incerto. Não executar migrations.' }
.\.venv312\Scripts\python.exe tools/audit_family_security.py
if ($LASTEXITCODE -ne 0) { throw 'Pós-auditoria falhou. Parar.' }
```

O executor só aceita o SQL independente fixo revisado, verifica hash/destino/backup/revisão/contagens e não inicia Alembic. O payload tem BEGIN/COMMIT e timeouts (lock 5s, statement 30s); qualquer erro SQL faz rollback. Esperado: ledger ainda 0003, cinco tabelas com RLS sem FORCE, nenhuma policy, grants web de tabela/coluna ausentes, backend/admin continuam operacionais e contagens intactas. **Não executar stamp.** Se conexão cair, consultar estado por nova conexão antes de decidir retentar; não presumir commit nem rollback.

### 3. Somente migration 0004 — após autorização e validação da etapa 2

```powershell
$previousPgOptions=$env:PGOPTIONS
$env:PGOPTIONS='-c lock_timeout=5s -c statement_timeout=30s'
try {
    .\.venv312\Scripts\python.exe -m alembic upgrade 0004_reading_profiles_foundation
    if ($LASTEXITCODE -ne 0) { throw '0004 falhou. Parar; não executar 0005.' }
} finally {
    if ($null -eq $previousPgOptions) { Remove-Item Env:\PGOPTIONS -ErrorAction SilentlyContinue }
    else { $env:PGOPTIONS=$previousPgOptions }
}
.\.venv312\Scripts\python.exe -m alembic current
```

Esperado: revisão 0004, campos/defaults/nullability/checks/índices corretos; IDs/FKs/contagens/roles preservados; tabelas privadas e ledger continuam protegidos. Como a 0004 está em comando/transação próprios, sua falha não remove o hardening antecipado já confirmado. Verificar as estruturas pelo catálogo, não apenas pela string da revisão.

### 4. Somente migration 0005 — após validação da 0004

```powershell
.\.venv312\Scripts\python.exe -m alembic upgrade 0005_family_tables_hardening
if ($LASTEXITCODE -ne 0) { throw '0005 falhou. Parar e investigar; não forçar a revisão.' }
.\.venv312\Scripts\python.exe -m alembic current
.\.venv312\Scripts\python.exe tools/audit_family_security.py
```

Esperado: revisão 0005, grants/RLS ainda corretos em cinco tabelas; nenhum dado alterado pela reaplicação. Não usar `upgrade head`. Testar API pública, conta própria, autorização admin e Data API com chave pública/JWT comum sem imprimir registros, sem criar perfis ou modificar conteúdo editorial. Como existem zero perfis/progresso/favoritos, conferir grants/RLS além de observar listas vazias. Não usar service role nos testes de negação. Manter flags falsas; este bloco não autoriza BFF ou gerenciamento familiar.

## Contingência e recuperação

| Falha | Estado esperado / ação |
| --- | --- |
| Backup/hash/destino/prechecks | Nenhuma escrita; interromper e obter evidência/backup correto |
| Hardening independente antes do COMMIT | Rollback integral; confirmar catálogo/revisão 0003 antes de nova decisão |
| Conexão perdida perto do COMMIT | Estado incerto; reauditar por nova conexão. Não avançar nem presumir sucesso |
| 0004 | Revisão 0003, proteção antecipada mantida; investigar conflito/lock sem iniciar 0005 |
| 0005 | Revisão 0004; proteção antecipada normalmente mantida. Não stamp nem downgrade automático; revisar drift e retentar somente sob autorização |
| Backend/admin perde acesso | Manter flags falsas, interromper janela e conferir owner/identidade; não reabrir grants web para contornar o problema |

Não usar downgrade da 0004 como rollback neutro: perde preferências/tipo/avatar/arquivamento. A 0005 recusa downgrade automático para não reabrir exposição. Se for necessária recuperação, primeiro criar **destino novo isolado** PostgreSQL 17 compatível (preferencialmente projeto Supabase de recuperação), rede controlada e credenciais próprias. Nunca fornecer a conexão da origem a um comando de restore; não usar `--clean` na origem.

Plano: verificar hash/TOC, provisionar extensões e roles exigidas no destino novo, restaurar com pg_restore em modo stop-on-error, validar logs/constraints/FKs/índices/contagens/roles/IDs e revisão, restaurar/validar arquivos do Storage separadamente, revisar permissões antes de expor o destino e só então decidir um cutover **sob nova autorização**. Os grants inseguros do snapshot pré-hardening também seriam restaurados num restore completo: o destino não pode ser exposto antes da revisão de segurança. Não transplantar tokens/chaves/configuração do projeto sem procedimento específico de Supabase Auth.

Neste bloco foi ensaiada a recuperação **da aplicação**: allowlist das 11 tabelas + ledger, dados, constraints e índices de public, omitindo owners/ACLs remotos apenas no destino local. Os contadores administrativos batem e os dados foram preservados nas migrations. Esse ensaio não comprova restauração integral de extensões gerenciadas, sessões Auth, Vault ou Storage; isso depende do destino compatível e de cópias/configuração adicionais. Dados escritos após o snapshot não estão no dump (RPO do instante do backup); não prometer PITR a partir deste arquivo.

## Arquivos e pendências

Criados: `backend/tools/backup_development.py`, `reviewed_family_hardening.py`, `render_family_migrations.py`, `backend/tests/test_family_predeployment.py`, `test_family_deployment_guard.py`, `docs/migrations/0005_family_tables_hardening.sql` e este procedimento.

Atualizados: auditoria e relatório sanitizado (ledger e contagens editoriais), payload e documentação da 0005 ainda não implantada (proteção do ledger), SQL independente, testes de hardening, runner local (caminho do pg_restore), e ponte documental do Bloco 2.3.1. Migrations aplicadas, frontend, autenticação, modelos de dados e leitor não foram alterados nesta etapa.

Pendências: autorização explícita para a execução remota, backup renovado se houver novos dados/edições ou passagem da janela, confirmação externa da Data API e validações operacionais imediatamente antes/depois. A infraestrutura familiar permanece desativada; não foi iniciado o Bloco 2.4 e não houve commit/push/deploy.
