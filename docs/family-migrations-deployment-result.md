# Bloco 2.3.2 — resultado da implantação autorizada

Data: **06/11/2026**, branch `feature/login`. Alvo exclusivo: Supabase de desenvolvimento **`ijxpesqxcscyrsnibbly`**, PostgreSQL **17.11**. Execução autorizada pelo anexo de implantação controlada; alternativa B. Nenhum outro ambiente foi utilizado para alterações remotas.

## Pré-condições e backup

O backup autorizado de 09:27 foi revalidado: SHA-256 `367f3d8c6ff3808d3893a909bea08e8c2055d6fe6b30098808f44abea53d3a55` correto. Para obter referência de integridade completa imediatamente anterior à aplicação, foi criado outro snapshot consistente, sem sobrescrever o anterior:

```text
C:\Backups\JardimDePapel\jardim-de-papel-dev_ijxpesqxcscyrsnibbly_2026-11-06_09-46-13_BRT.dump
```

Tamanho **435.139 bytes**; SHA-256 **`0e129caf7c718eea00996654e5cc0df1c945fcb5245e9220bc428af0144b4d77`**. pg_dump/pg_restore 17.11, custom, snapshot REPEATABLE READ/READ ONLY, exit 0 sem stderr, TOC e descompactação integral aprovados. Contagens, colunas originais, fingerprints do conteúdo completo, constraints e índices foram registrados no mesmo snapshot. A restauração dos dados da aplicação deste dump também foi validada em banco local isolado. Arquivos de manifesto/TOC/hash permanecem ao lado do backup, fora do Git.

Projeto, revisão 0003, quatro campos ausentes, owner/role efetivos e artefatos foram reconfirmados antes de escrever. Hashes dos arquivos aprovados preservados, incluindo SQL independente `606704e0e4f1d680306889d701c4ea871c994403ef594eaf986fc81e8933168a`. Nenhum comando de permissão adicional foi improvisado. O snapshot renovado evita depender apenas de contagens ou do backup anterior sem fingerprints.

## Etapas executadas e checkpoints

| Etapa | Execução | Verificação imediatamente posterior |
| --- | --- | --- |
| Prévia | Somente leituras e backup | Projeto/versão/revisão, integridade do snapshot, role real, dados e flags aprovados |
| Hardening independente | Executor documentado, SQL exato revisado, transação própria | Revisão **0003** mantida; RLS/grants corretos; dados e backend intactos |
| 0004 | `.venv312\Scripts\python.exe -m alembic upgrade 0004_reading_profiles_foundation` | Revisão **0004**, campos/defaults/checks/índices corretos; FKs/dados/proteção preservados |
| 0005 | `.venv312\Scripts\python.exe -m alembic upgrade 0005_family_tables_hardening` | Revisão final **`0005_family_tables_hardening`**; hardening reaplicado sem conflito ou mudança de conteúdo |

Cada execução retornou código 0. Só houve avanço após aprovação do checkpoint da etapa anterior. Não foi usado `upgrade head`, `stamp`, downgrade ou restore remoto; nenhuma revisão posterior foi aplicada. A única modificação no ledger foi a evolução legítima da versão pelo Alembic.

## Estado final das permissões

Tabelas **`public.users`, `reading_profiles`, `reading_progress`, `favorites`, `alembic_version`**:

- Proprietário `postgres`; **RLS habilitado**, FORCE RLS desligado, **zero policies**.
- Nenhum privilégio efetivo de tabela/coluna para `anon` ou `authenticated`, incluindo CRUD, TRUNCATE, REFERENCES, TRIGGER e MAINTAIN.
- **10 tentativas SELECT não destrutivas**, uma por role/tabela, recusadas com SQLSTATE **42501** após cada etapa aplicada. Consultas usam `LIMIT 0` para não trazer registros caso houvesse uma concessão inesperada; não tentaram inserir/alterar/excluir dados remotos.
- Backend mantém acesso legítimo como **`postgres` sem SUPERUSER, com BYPASSRLS**, pela própria `get_engine()` utilizada no FastAPI. Não foi utilizado outro cliente privilegiado como substituto da conexão de runtime. A role não foi alterada nesta implantação.
- Não foram encontradas policies, views, funções customizadas, heranças ou sequências inesperadas nos checkpoints/auditoria. Defaults amplos para futuros objetos continuam exigindo revisão explícita; o SQL não modifica ACLs globais ou schemas gerenciados.

O RLS não isola automaticamente consultas da conexão privilegiada do backend: verificações por proprietário continuam obrigatórias nos serviços. Admin editorial não deve ganhar acesso a famílias alheias por seu papel.

## Integridade dos dados

| Tabela | Antes / após cada etapa |
| --- | --- |
| users | **3**, incluindo **1 admin** |
| stories | **1** |
| chapters | **4** |
| scenes | **25** |
| media_assets | **42** |
| scene_media | **25** |
| collections / collection_stories | **1 / 1** |
| reading_profiles / reading_progress / favorites | **0 / 0 / 0** |

Fingerprints de **todas as linhas e colunas originais das 11 tabelas** coincidiram com o snapshot em cada checkpoint. Isso inclui IDs, vínculo de identidade Auth, nomes, roles, textos narrativos, referências de mídia, configurações e timestamps, sem expor esses valores no relatório. Somente as quatro novas colunas são excluídas da projeção antiga para que a adição esperada de defaults não seja interpretada como edição do conteúdo.

Constraints/FKs e índices anteriores permaneceram idênticos e validados. Novos campos conferidos: profile_type VARCHAR(10) NOT NULL/default child, avatar_key VARCHAR(32) NOT NULL/default book, preferences JSONB NOT NULL/default objeto vazio, archived_at TIMESTAMPTZ nullable/default NULL. Os três CHECKs e os dois índices foram confirmados, incluindo o índice único parcial de adulto ativo por conta.

Não houve alteração editorial ou cadastro concorrente identificado nos checkpoints: contagens e fingerprints permaneceram iguais. Não foi criado qualquer perfil real, usuário ou registro de teste remoto.

## Backend e testes

Após a implantação:

- FastAPI local com **conexão real ao banco migrado**: GET `/health/ready`, listagens públicas de histórias/coleções e contrato de leitura retornaram **200**. Contrato de leitura contém **4 capítulos e 25 cenas**.
- Rotas admin, conta e perfis sem credenciais retornaram **401**, sem enfraquecer o guard.
- Serviços reais de conta e `require_admin` executados em transações READ ONLY usando os subjects já cadastrados, sem impressão de dados pessoais: admin reconhecido e leitores recusados na autorização editorial. Isso verifica a camada de autorização e acesso ao banco; **não foi fabricado JWT nem realizado login ponta a ponta no Supabase em nome do usuário**.
- Leituras de perfis pelos serviços preservam associação ao próprio responsável, retornam listas vazias e 404 para perfil inexistente. Sem perfis reais, o cenário remoto de outra família com perfis não foi populado artificialmente; os cenários de isolamento estão cobertos na suíte isolada.
- **200 testes backend aprovados, zero skips**, antes e novamente após a implantação, exclusivamente em PostgreSQL 17.11 local descartável. Incluem autorização administrativa/JWT, isolamento familiar, validações, concessão parental expirada/outra sessão, concorrência, RLS/grants, duas ordens reais do Alembic, cenários de falha/rollback e restauração do novo backup.
- Aviso já existente: depreciação HTTPX/Starlette TestClient. Nenhuma falha operacional ocorreu nas três etapas remotas.

Evidências sanitizadas: `docs/security/family-deployment-before.json`, `family-deployment-hardened.json`, `family-deployment-0004.json`, `family-deployment-0005.json`, `family-deployment-http.json` e `family-db-audit.json`.

## Flags, limites e escopo preservado

`READING_PROFILES_ENABLED` continua **false**. As configurações locais frontend `VITE_READING_PROFILES_ENABLED` permanecem falsas/ausentes (default false). Nenhuma configuração remota de ambiente foi ativada; não houve deploy.

Exposição externa da Data API permanece **desconhecida**; o bloqueio SQL foi confirmado com as roles efetivas, sem presumir API desligada. Login real de responsáveis/admin no provedor não foi executado porque não foram solicitadas credenciais/sessões pessoais. Novos objetos privados precisam de hardening próprio, devido aos default ACLs existentes. O desenho BFF/autorização parental continua uma etapa futura, sem liberar modo infantil seguro ou gestão familiar.

O dump contém dados SQL e metadados, não os bytes do Storage ou uma configuração integral do serviço Supabase. Não foi feita recuperação na origem, nem modificação de Auth, Storage, conteúdo editorial ou frontend. Os clusters de teste são parados e removidos; o backup externo é preservado.

Código auxiliar desta execução: `tools/verify_family_deployment.py` (somente leituras/checkpoints), `tools/backup_development.py` (fingerprints e catálogo no snapshot). Migrations e SQL aprovados **não foram editados** nesta execução. Documentação atualizada para distinguir o plano anterior do resultado aplicado.

**Não houve commit, push ou deploy. O Bloco 2.3.3 não foi iniciado.**
