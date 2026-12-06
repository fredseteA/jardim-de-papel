# FAM-01 — Bloco 1.2: sessão global

## Estrutura e consumo

`AuthProvider` fica dentro de QueryClientProvider, acima do roteador. Renderiza os filhos imediatamente: catálogo e leitor públicos não aguardam a restauração. Não cria telas, redirects, seleção de perfis ou novos guards. Usa exclusivamente o singleton `src/lib/supabase.ts`, com a persistência/renovação do SDK existentes; não grava tokens em outro storage.

`useAuth()` em `features/auth/AuthContext.ts` retorna:

- `status`: loading (restauração inicial), authenticated (sessão presente), unauthenticated ou error.
- `session`: sessão Supabase em memória, ou null. Pode permanecer presente durante erro recuperável da conta; status error não equivale a logout.
- `account`: conta FastAPI, ou null.
- `accountStatus`: idle, loading, ready, not-provisioned ou error.
- `error`: mensagem sanitizada, ou null.
- `retry(): Promise<void>`: consulta novamente a sessão SDK e a conta.
- `bootstrap(displayName): Promise<void>`: provisiona explicitamente com o nome recebido; rejeita em caso de falha. Nunca inventa nome nem executa automaticamente.
- `signOut(): Promise<void>`: logout local real pelo SDK; falhas são informadas, sem simular conclusão. Não encerra todos os dispositivos.

Os futuros guards familiares deverão exigir estado apropriado e conta ready; apenas possuir um objeto session não autoriza operações. `role=admin` retornado pela conta não substitui a autorização administrativa no FastAPI.

## Restauração e ciclo de vida

O provider assina onAuthStateChange e consulta getSession. Revisões impedem uma restauração lenta de sobrescrever um evento mais recente. Eventos repetidos com mesmo usuário/token são deduplicados; renovação de token atualiza a sessão e verifica a conta sem limpar os dados privados do mesmo usuário. As chamadas assíncronas ao SDK/backend ficam fora do callback/lock do Supabase, via microtask.

Cada consulta possui versão e AbortController; troca de conta, nova consulta e desmontagem invalidam a anterior. StrictMode limpa assinaturas antigas. Um temporizador de expiração, substituído a cada token renovado, impede manter a sessão em memória como autenticada caso a renovação não aconteça. A renovação em si continua sob responsabilidade do SDK.

O provider global e o AdminProvider observam o mesmo cliente; a assinatura administrativa existente foi preservada. A consulta familiar não substitui `/api/v1/admin/me`. Uma falha na conta familiar não impede verificar o papel administrativo. Esta entrega não unifica provedores com responsabilidades diferentes.

## Contratos e falhas

`lib/api/authenticatedClient.ts` obtém a sessão corrente do SDK, envia Bearer ao FastAPI e preserva headers adicionais. Usa a VITE_API_BASE_URL existente, timeout de 20 segundos e cancelamento. Não modifica requisições públicas nem registra tokens. Os serviços em `features/auth/account.ts` validam a resposta e usam somente os dois endpoints do Bloco 1.1.

- 401: limpa a identidade utilizável em memória e o estado privado; não atribui permissão a token recusado. Não faz logout destrutivo de outras sessões. Retry/evento de renovação pode recuperar uma sessão válida.
- 404 com detail.code `account_not_provisioned`: sessão continua authenticated, conta null, accountStatus not-provisioned; próximo bloco pode solicitar um nome e chamar bootstrap.
- Outros 404, rede, 5xx ou resposta inválida: erro recuperável, sem chamar signOut. A sessão permanece para nova tentativa.
- Ausência de cliente/configuração: erro disponível no contexto, sem bloquear páginas públicas.

A migration `0003_user_display_name` continua não aplicada por esta implementação. Endpoints familiares podem retornar erro de schema até sua aplicação autorizada; a falha fica restrita ao estado de conta e não redefine a sessão administrativa. Nenhuma alteração remota, SQL ou provisionamento real foi realizado.

## Isolamento e próximos perfis

Use `privateQueryKey(subject, ...parts)` para queries privadas TanStack: `['private', supabaseUserId, ...]`. Use `privateStorageKey(subject, feature, profileId?)` para persistência futura. O subject é o UUID Auth da sessão; IDs de conta/perfil recebidos do backend continuam sujeitos à autorização do servidor.

Na inicialização de uma identidade diferente, na troca de usuário e no logout confirmado, consultas privadas são canceladas/removidas e entradas do namespace `jardim-de-papel:family-private:` são descartadas. Queries públicas, cache binário de histórias, sessão SDK e chaves antigas de visitante não são apagados. Respostas tardias de conta não podem repopular o contexto de outra identidade.

O provider não lê nem importa nome, favoritos ou progresso antigos. O leitor e os hooks públicos continuam com seu comportamento de visitante nesta etapa; não passam a tratar seus dados como pertencentes ao responsável. A integração autenticada desses recursos fica para um bloco posterior e deverá usar os namespaces privados. O futuro profileId separará dados entre crianças do mesmo responsável, após validar a propriedade no backend. Este namespace local não substitui segurança de API e não representa criptografia.

## Pendências para Bloco 1.3

Aplicar a migration somente após revisão/autorização; criar telas e callback de cadastro/login com nome explícito; confirmar cadastro público, confirmação de e-mail, SMTP/templates e URLs autorizadas no Supabase. O cliente continua com detectSessionInUrl desabilitado, portanto callbacks deverão ser processados explicitamente. Nenhuma dessas configurações foi alterada. Fluxos de recuperação não têm redirecionamento automático nesta entrega.

Testes: AuthProvider.test.tsx cobre restauração, renovação, expiração, logout, falha de logout, troca de conta e corridas, conta não provisionada, rede/schema, AdminProvider, StrictMode e rotas públicas. authenticatedClient.test.ts cobre Bearer, JSON, ausência de sessão, falha recuperável do SDK, código 404 e nome inválido.

Validação final: 180 testes frontend aprovados; TypeScript, lint sem avisos e build aprovados. Backend: 112 aprovados e 2 ignorados por dependerem de PostgreSQL local não configurado. Permanecem avisos preexistentes de bundle acima de 500 kB e depreciação do TestClient/HTTPX. As sessões e APIs dos testes foram simuladas; não houve login ou provisionamento no Supabase real.
