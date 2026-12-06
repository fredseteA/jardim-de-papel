# Atualização LEI-14 (progresso por perfil)

Cada perfil ativo tem o próprio progresso por história, salvo no servidor e válido em qualquer aparelho da conta:

- `GET /api/v1/reading-profiles/{profile_id}/progress/{story_id}`: 200 com `{story_id, chapter_id, scene_id, mode, percentage, completed, last_read_at}`, ou 204 quando não há progresso, a história não está publicada ou a página salva saiu da ordem da história.
- `PUT` na mesma rota, com `{chapter_id, scene_id, mode, completed}`. O servidor confere que a história está publicada, que a cena é do capítulo e o capítulo é da história, calcula a porcentagem pela posição (capítulos e cenas por `display_order`) e só aceita `completed` na última página. Grava um registro por perfil e história; a última gravação vence.
- `DELETE` na mesma rota: recomeçar (204, idempotente).
- `GET /api/v1/reading-profiles/{profile_id}/progress` ("Continuar lendo"): lista do mesmo formato do GET por história, do mais recente para o mais antigo, com até 50 itens. Só traz histórias publicadas e ignora posições que a edição tornou inválidas, com a mesma regra da leitura por história. Mesma proteção e mesmo `Cache-Control`.

Essas rotas **não pedem a confirmação do responsável**: basta a sessão válida e um perfil ativo da própria conta. Perfil de outra conta, arquivado ou inexistente devolve 404. Respostas com `Cache-Control: private, no-store`. O modo de leitura (`immersive` ou `traditional`) fica na coluna `reader_mode`, criada pela migration `0008_reading_progress_mode`. Como antes, cena ou capítulo com progresso salvo não pode ser excluído no editor (409); com o progresso por perfil isso passa a acontecer de verdade.

**Frontend** (`frontend/src/features/reading-progress/`):

- **Com perfil ativo** (flag ligada, sessão e perfil escolhido), o progresso das histórias vindas da API fica no servidor. Cada perfil tem uma cópia local privada (`privateStorageKey`), apagada no logout, que serve para começar sem esperar e para quando o servidor falhar.
- **Sem perfil ativo** (flag desligada, sem login, nenhum perfil escolhido ou falha ao carregar os perfis) continua valendo o progresso do aparelho, igual a antes. O progresso antigo do aparelho **não** é copiado para nenhum perfil, porque o aparelho pode ser dividido entre crianças. Histórias demonstrativas, fora da API, também ficam no aparelho.
- **Abertura da história:** enquanto o servidor responde, o botão fica ocupado (`aria-busy`, "Buscando onde você parou…"). "Recomeçar" e "Ler novamente" apagam o progresso no servidor.
- **Leitor:** a página de leitura carrega o progresso em paralelo com a preparação da mídia. As mudanças de página são agrupadas e enviadas 1,5 s depois da última. Concluir e recomeçar vão na hora. Ao sair do leitor ou esconder a página, o que está pendente é enviado com `keepalive`. Trocar de perfil reinicia o leitor com o progresso do novo perfil.
- **Retomada (LEI-07):** a tela de abertura aparece sempre. Na primeira leitura ela mostra só "Começar a aventura". Quando há progresso, mostra "Você parou no capítulo X de Y · N%", com uma barra decorativa, e o botão "Continuar a aventura" (o resumo vira a descrição acessível do botão). Se a história foi concluída, mostra "Você já terminou esta história." e "Ler novamente". Abrir direto no leitor a partir das listas ficou fora, porque exigiria uma rota de progresso de todas as histórias.
- **Continuar lendo (Home e Biblioteca):**
  - A Home tem uma fileira "Continuar lendo" no estilo das plataformas de streaming, depois do carrossel. Ela mostra até 10 histórias começadas e não concluídas, da mais recente para a mais antiga, com rolagem lateral e encaixe. Cada card é largo (16:9), usa a imagem larga da história (`hero_asset`) ou, sem ela, a capa, e tem a barra de progresso colada na base da imagem. Embaixo vêm o título e "N% lido · faltam cerca de X min", calculado pela duração editorial. A fileira some quando não há nada para continuar.
  - "Descubra novas histórias" (Home) não mostra progresso: descobrir e continuar são seções separadas. Os cards da Biblioteca mostram uma barra de progresso na capa, ou o selo "Concluída". Leitores de tela ouvem "N% lido" ou "História concluída" depois do título.
  - Com perfil, os dados vêm da lista do servidor; uma mudança ainda não confirmada (por exemplo, um envio em andamento logo depois de sair do leitor) prevalece sobre ela. Se o servidor falhar, usa as cópias privadas do perfil. Sem perfil, usa o progresso do aparelho.
  - Limitação: a seção só mostra histórias que estão entre as 18 carregadas pela Home, porque o card precisa dos dados do catálogo.
- **Falhas:** não aparece aviso. A mudança fica marcada como pendente na cópia local e é reenviada na próxima gravação ou abertura, sem ser sobrescrita pelo servidor. Recusas definitivas (4xx, exceto 401, 408 e 429) não são reenviadas.

# Atualização FAM-02

Criar, editar, arquivar e restaurar perfis agora têm rotas: `POST /api/v1/reading-profiles` (201), `PATCH /api/v1/reading-profiles/{id}`, `POST /api/v1/reading-profiles/{id}/archive` e `POST /api/v1/reading-profiles/{id}/restore`. Todas exigem a confirmação do responsável descrita em [family-parental-authorization.md](family-parental-authorization.md). Continua não existindo exclusão física. A gestão pela interface fica em `/perfil/perfis`. No ambiente local, `npm run local:setup` liga as duas flags; em produção elas continuam desligadas. As seções abaixo são o registro histórico do Bloco 2.3.

# Atualização de segurança — Bloco 2.3.1

Antes de ativar esta fundação, seguir [a auditoria e o plano de hardening](family-security-readiness.md) e [o contrato de autorização parental](family-parental-authorization.md). Esses documentos substituem as hipóteses preliminares de segurança do diagnóstico original. **Em 06/11/2026, SQL independente e migrations 0004/0005 foram aplicados e validados no desenvolvimento sob autorização; veja o [resultado da implantação](family-migrations-deployment-result.md).** As flags continuam desativadas. O modo infantil seguro depende da fronteira de credenciais documentada, não apenas de um perfil selecionado ou de um modal parental.

# Bloco 2.3 — fundação dos perfis familiares

## Estado e limites

Uma identidade Supabase corresponde ao responsável em `users`; perfis de leitura são filhos desse registro. `users.role` continua exclusivamente `reader`/`admin`, sem relação com adulto/criança. Nenhum perfil é criado automaticamente. Os Blocos 2.1/2.2, o leitor, os dados locais de visitante e a autenticação administrativa foram preservados.

A migration remota continua em `0003_user_display_name`. A auditoria somente de leitura de 05/11/2026 encontrou zero perfis. Não houve escrita remota, alteração de Auth/Storage, commit ou deploy.

## Schema e migration para revisão

Revisão nova: `0004_reading_profiles_foundation`, origem `0003_user_display_name` (32 caracteres, compatível com `alembic_version`). Reutiliza `reading_profiles` e acrescenta:

| Campo | Tipo/default | Motivo |
|---|---|---|
| `profile_type` | VARCHAR(10), NOT NULL, `child` | Distingue leitor adulto/infantil sem alterar autorização da conta. |
| `avatar_key` | VARCHAR(32), NOT NULL, `book` | Catálogo fechado de identificadores, sem URLs ou uploads. |
| `preferences` | JSONB, NOT NULL, `{}` | Objeto validado por schema versionado; defaults completados no contrato. |
| `archived_at` | TIMESTAMPTZ, NULL | Arquivamento reversível, sem apagar leitura/favoritos. |

CHECKs restringem tipo, avatar e JSON a objeto. O índice parcial único `uq_reading_profiles_active_adult` cobre `user_id WHERE profile_type='adult' AND archived_at IS NULL`: no máximo um adulto **ativo**, com antigos adultos arquivados preservados. Restaurar um adulto quando já existe outro ativo gera 409. IDs, nomes, proprietários, datas anteriores e FKs não são substituídos. Perfis legados recebem `child` por menor privilégio; a classificação deve ser revisada editorialmente antes da ativação. Não se deduz tipo a partir de nomes ou `users.role`.

SQL integral gerado pelo Alembic em modo offline, sem conexão real: [0004_reading_profiles_foundation.sql](migrations/0004_reading_profiles_foundation.sql). São quatro ADD COLUMN, três CHECKs, dois índices e a atualização da versão Alembic; nenhum DROP/DELETE ou atualização editorial.

**Não aplicado.** Antes de autorizar: confirmar projeto/revisão, backup recuperável, ausência de conflitos e a revisão de Data API/RLS abaixo. Com o venv do backend, o comando proposto é exclusivamente:

```powershell
python -m alembic upgrade 0004_reading_profiles_foundation
```

Não usar `upgrade head`. O downgrade remove as quatro colunas, CHECKs e índices novos: perde tipo/avatar/preferências/estado de arquivamento, embora preserve os perfis e FKs. Isso também torna o arquivamento indistinguível na versão antiga; exige exportação/backup, flags desligadas e revisão explícita. Não é um procedimento automático.

## Contratos e domínio

Flags inicialmente desligadas: `READING_PROFILES_ENABLED=false` e `VITE_READING_PROFILES_ENABLED=false`. Os arquivos `.env` reais não foram alterados. O frontend não realiza chamadas desse fluxo sem habilitação explícita. O backend autentica e retorna 503 `reading_profiles_not_enabled` enquanto desabilitado. Se habilitado antes da migration, falhas de schema viram 503 sanitizado, nunca lista fictícia.

Endpoints somente de leitura:

- `GET /api/v1/reading-profiles?status=active|archived|all` (padrão active).
- `GET /api/v1/reading-profiles/{profile_id}` (somente ativo).
- `GET /api/v1/reading-profiles/avatars` (identificadores/rótulos; sem imagem definitiva).

Todos exigem JWT validado e conta provisionada. A saída do perfil contém id, display_name, profile_type, avatar_key, preferences, archived_at, created_at e updated_at. Não retorna proprietário, papel, e-mail infantil ou dados de autenticação. Respostas usam `Cache-Control: private, no-store`.

Consultas/alterações sempre incluem `id` e `user_id` do proprietário resolvido por JWT → `users.auth_provider_subject`. Um admin não ganha acesso aos perfis de outra família. Perfil inexistente, de outra família ou arquivado na leitura normal recebe o mesmo 404. As listas archived/all são explicitamente limitadas à própria conta.

Serviços internos `create_profile`, `update_profile`, `archive_profile` e `restore_profile` são transacionais, validam pertencimento e tratam conflitos. Não existe exclusão física nem rota POST/PATCH/DELETE. O verificador parental padrão **sempre recusa** mutações com 403. Os testes usam um substituto confiável isolado para exercitar o domínio; não há bypass por payload ou configuração pública.

Contrato de criação planejado (ainda não exposto):

```json
{
  "display_name": "Nome de exibição",
  "profile_type": "child",
  "avatar_key": "owl",
  "preferences": { "font_size": 18, "contrast": "auto" }
}
```

Atualização aceita apenas display_name, avatar_key e preferences; tipo é imutável nessa operação, arquivamento/restauração são ações separadas. Campos extras, nulos e objetos arbitrários são recusados. Preferências parciais são mescladas às existentes e revalidadas, preservando opções não alteradas. Sem limites comerciais de quantidade de perfis.

Preferências v1: font_size inteiro 14–28 (18), line_height 1.3–2.2 (1.65), theme light/sepia/dark, alignment left/justify, contrast auto/dark/light, reduce_motion booleano. Os adapters TypeScript são puros e não substituem `readReaderSettings`/`writeReaderSettings` nesta fase.

Avatares estáveis: book (padrão), rabbit, fox, owl, deer, bird e flower. A arte futura deve seguir aquarela delicada, animais/natureza e paleta atual. Não foram gerados assets; a UI continua usando o avatar padrão existente. O contrato de criação não aceita URL, fotografia, arquivo, idade completa, e-mail ou senha infantil.

## Segurança de Data API/RLS — pendência antes de ativar

Auditoria de metadados no desenvolvimento `ijxpesqxcscyrsnibbly`: `users`, `reading_profiles`, `reading_progress` e `favorites` estavam com RLS desativado; papéis anon/authenticated possuíam SELECT e authenticated também INSERT/UPDATE. O parâmetro `pgrst.db_schemas` não estava definido na conexão consultada. Uma requisição HEAD a reading_profiles, com chave pública e limit=0, retornou **503** sem ler registros. Isso **não prova que a Data API esteja desativada** nem comprova exploração.

Se essas tabelas forem expostas, acesso direto pode contornar o FastAPI. A proteção de pertencimento do service não resolve esse caminho. Ação prioritária, mediante autorização separada:

1. Conferir no painel as opções de Data API e schemas expostos; manter acesso familiar exclusivamente pelo FastAPI.
2. Revogar privilégios de anon/authenticated nessas tabelas privadas e habilitar RLS sem políticas de acesso web quando não se deseja Data API. Revisar igualmente GraphQL e grants herdados/default privileges.
3. Validar que o papel SQL do backend continua com os privilégios necessários; um papel sem BYPASSRLS exige política apropriada. Não habilitar RLS às cegas nem usar a chave service-role no frontend.
4. Testar negação do acesso direto, regressões de conta/admin e isolamento no FastAPI antes de habilitar as flags.

Nenhum grant, política ou configuração remota foi alterado. Esse endurecimento não está escondido na migration 0004 e necessita revisão/aprovação própria.

## Proteção parental: desenho, não desbloqueio ativo

`core/parental.py` define a fronteira tipada de verificação; a implementação de produção é fail-closed. O perfil selecionado e seu tipo nunca constituem prova. O PATCH da própria conta do Bloco 2.2 permanece autenticado como antes; não há modo infantil publicado nesta fase. A proteção desse endpoint será integrada antes de disponibilizar esse modo.

Capacidades verificadas na documentação oficial:

- `reauthenticate()` envia um nonce para troca segura de senha; não deve ser confundido com uma autorização genérica para gerenciar a família. A janela de sessão recente desse recurso pode ser de 24 horas, inadequada a um desbloqueio infantil curto. [Password security](https://supabase.com/docs/guides/auth/password-security).
- O JWT possui `session_id` e referências `amr` com método/data de autenticação. `iat` recente pode vir de refresh e não comprova nova senha. [JWT claims](https://supabase.com/docs/guides/auth/jwt-fields).
- Logout não invalida imediatamente todo JWT já emitido. Para ações sensíveis, verificar a existência da sessão em `auth.sessions`, além da assinatura/expiração. [Sessions](https://supabase.com/docs/guides/auth/sessions), [Signout](https://supabase.com/docs/guides/auth/signout).

Proposta para 2.4/2.5, a ser validada em ambiente isolado antes de habilitar mutações:

1. Desafio curto gerado e registrado no servidor, vinculado ao responsável, sessão e finalidade; consumo atômico, único e com expiração. Não usar desafio/booleano em localStorage como autorização.
2. Reautenticar diretamente pelo Supabase Auth (senha no SDK, nunca armazenada ou logada pelo FastAPI), ou MFA oficial caso adotado. Validar o comportamento real de session_id/amr dessa operação. Não aceitar um simples refresh, recuperação de senha ou user_metadata como reautenticação parental.
3. O backend valida o novo JWT, subject, método de autenticação, sessão ativa e prova posterior ao desafio. Para signInWithPassword, usar a nova sessão criada após o desafio, conferindo `auth.sessions.created_at` no mesmo relógio do banco, além de amr; não aceitar uma sessão recente preexistente de outro dispositivo. Mudanças de sessão no frontend devem conservar apenas o destino de retorno e revalidar o perfil original.
4. Autorizar por no máximo cerca de cinco minutos, nunca além das condições da sessão, vinculando a permissão ao account_id/session_id e escopos explícitos. Usar uma sessão de autorização opaca mantida no servidor, com geração aleatória e armazenamento seguro consolidados; não criar um segundo sistema de JWT/criptografia. Não emitir esse recurso até definir armazenamento central, revogação e limites de tentativas.
5. Cada operação sensível valida esse registro e a sessão no backend. Entrar no modo infantil revoga o desbloqueio no servidor. Logout/troca de conta invalidam a autorização; múltiplas abas limpam memória por evento, mas a decisão continua no servidor. Dispositivos/sessões diferentes não compartilham desbloqueio.
6. Consumo único de desafios evita reaproveitar a mesma comprovação para emitir permissões depois de um bloqueio. Requisições concorrentes, replay, revogação, rotação de tokens, logout, múltiplas abas e indisponibilidade precisam de testes. Se verificação/revogação falhar, negar a operação; o frontend não pode afirmar revogação remota offline.

Não há PIN, modal de senha, armazenamento de senha, novo grant de produção ou endpoint de desbloqueio neste bloco. O verificador real e eventual armazenamento adicional dependem de decisão/revisão posterior; nenhuma mutação familiar fica liberada enquanto isso.

Limite do modelo atual: a SPA mantém a sessão Supabase do responsável. Um perfil selecionado não transforma esse JWT em credencial infantil restrita; o token pode conter e-mail, e a proteção do FastAPI não altera as permissões dos endpoints do próprio Supabase Auth. Antes de publicar o modo infantil, revisar também as operações diretas de senha/e-mail do provedor (por exemplo, exigência oficial de senha atual para alterar senha) e o acesso ao SDK. Se o requisito incluir resistência a inspeção/manipulação do navegador, será necessário avaliar uma fronteira de sessão mais forte, como BFF/credenciais restritas, além da interface parental. Isso não está implementado nem configurações remotas foram alteradas. A arquitetura entregue garante pertencimento familiar nas APIs próprias, não um isolamento que o provedor desconhece.

## Contexto de perfil ativo

`ReadingProfileProvider`, dentro do AuthProvider, fornece profiles, activeProfile, status, error, refresh e selectProfile. Não contém UI, redirects ou provisionamento; é separado da identidade autenticada. Sem perfis, o catálogo continua acessível. A flag padrão é false, preservando a aplicação antes da migration.

A seleção guarda somente um UUID em **sessionStorage**, por conta e aba. Recarregar a mesma aba mantém um candidato, que só é restaurado depois de lista ativa e consulta individual autenticadas. Não existe seleção automática do primeiro perfil. Candidatos de outra conta, arquivados ou removidos são descartados. Cada aba pode manter um leitor diferente; seleção entre dispositivos não é sincronizada nesta fase.

Na restauração, a limpeza existente preserva apenas o candidato da conta atual em sessionStorage, jamais dados privados em localStorage. Logout/troca de conta removem seleção/cache. Máscara síncrona, AbortController e sequência de requisições impedem exibir respostas antigas. Renovação normal do token mantém a seleção; outra sessão exige revalidação. Cache usa o prefixo privado da identidade. A seleção nunca altera JWT, `users.role` ou autorização.

Legados `jardim-de-papel:favorites`, `reader-progress:*` e `reader-settings` continuam intactos. Nenhum dado é atribuído automaticamente ao responsável/criança. Uma importação futura terá destino explícito, consentimento e adaptação de IDs; será tratada no 2.6.

## Dependências para o Bloco 2.4

- Autorização e aplicação revisada da migration 0004, com backup.
- Revisão/correção autorizada da exposição Data API/RLS.
- Verificador parental confiável antes de expor qualquer escrita; caso não esteja pronto, gestão continua bloqueada.
- Revisão das ações diretas do Supabase Auth no dispositivo compartilhado, além das APIs próprias.
- Assets definitivos dos avatares e UI de gerenciamento, ainda não implementados.
- Ativação deliberada das flags somente em ambiente validado. Progresso/favoritos individuais permanecem para 2.6.

Não iniciar automaticamente o Bloco 2.4.

## Arquivos e validação

Backend: `models/content.py`, `core/config.py`, `core/parental.py`, `api/v1/reading_profiles.py`, `modules/reading_profiles/{catalog,schemas,security,service}.py`, `main.py` e `.env.example`. Migration nova em `alembic/versions/0004_reading_profiles_foundation.py`, sem alteração das anteriores. Testes em `test_reading_profiles.py` e `test_reading_profiles_migration.py`; `test_migration.py` foi ajustado para comparar a 0001 ao schema histórico, em vez de exigir que ela já contivesse os campos de 0004.

Frontend: `features/reading-profiles/{types,service,ReadingProfileContext,ReadingProfileProvider}` e testes; `features/auth/sessionScope.ts` extrai a função de ciclo de vida já usada no AuthProvider, sem mudar a autorização. `AuthProvider`, `privateState`, `main.tsx` e `.env.example` integram a fundação desativada. O teste de AuthProvider cobre o novo provider inativo.

As verificações incluem isolamento entre contas, preservação de admin, validação de avatares/preferências, índice parcial de adulto, arquivamento sem perda de favoritos/progresso, leitura sem exposição de owner/role, inexistência de rotas de escrita, proteção fail-closed, geração de SQL e downgrade delimitado. O frontend cobre ausência de perfis, candidato inválido/estrangeiro/arquivado, logout, troca de conta, seleções concorrentes, resposta atrasada, renovação normal e rede indisponível, mantendo os dados legados intactos.

Backend: **163 aprovados, 3 ignorados**. Os ignorados são a integridade narrativa em PostgreSQL (`test_postgres`), concorrência de bootstrap (`test_accounts_postgres`) e a execução real da nova migration num schema PostgreSQL local (`test_reading_profiles_migration`); `TEST_DATABASE_URL` não está configurada. SQLite local valida domínio/relacionamentos/índice parcial e o modo offline valida o SQL PostgreSQL. Isso não substitui a execução real da migration e de seus CHECKs/JSONB em PostgreSQL. A consulta remota foi somente uma auditoria de leitura, sem dados de teste.

Frontend: **315 testes aprovados em 44 arquivos**, TypeScript, lint e build passaram. Permanecem os avisos anteriores de bundle acima de 500kB e depreciação TestClient/HTTPX. Não houve mudança visual nem integração do leitor: a flag desativada não consulta os novos endpoints e não bloqueia os filhos do provider.
