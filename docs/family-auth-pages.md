# FAM-01 — Bloco 1.3: cadastro e login familiar

## Rotas e apresentação

- `/cadastro`: nome, sobrenome, e-mail, senha e confirmação. Nome completo normalizado de até 80 caracteres; senha com pelo menos 10 caracteres, maiúscula, minúscula e número. Sem dados infantis ou cobrança.
- `/login`: e-mail/senha, exibição opcional da senha, estados de envio/erro, links para cadastro e recuperação.
- `/auth/callback`: confirmação de cadastro e retomada do provisionamento.
- `/esqueci-senha` e `/redefinir-senha`: destino funcional do link de recuperação familiar, independente da recuperação administrativa.

As telas reutilizam HomeHeader, logo-primary.png, navegação inferior existente e fonte global Chewy. Fundo creme, campos arredondados, botões verdes e layout centralizado no desktop. Não há novos cenários ou assets narrativos. O AppShell recorta overflow horizontal das decorações somente nessas rotas. Páginas públicas, conteúdo, leitor e painel administrativo não foram redesenhados ou protegidos por novos guards.

Em `/perfil`, visitante, acesso pendente e conta pronta possuem apresentações distintas. Nome e favoritos antigos do dispositivo não são exibidos como dados familiares. Conta pronta usa exclusivamente o nome retornado por `/account/me`. Consulte o [diagnóstico de estabilização](family-auth-stabilization.md) para as verificações reais do ambiente e pendências remotas.

## Cadastro, login e provisionamento

`familyAuth.ts` usa exclusivamente o singleton Supabase. O cadastro chama signUp com `full_name` em user_metadata e emailRedirectTo familiar. Não envia role, ID ou qualquer privilégio. Esse metadado é usado somente como nome de apresentação, nunca como autorização.

Quando a confirmação for exigida, mostra mensagem neutra para conferir o e-mail. E-mail já existente, incluindo a resposta ofuscada do Supabase, não é tratado como autorização para alterar senha ou outra conta. O login utiliza signInWithPassword; a persistência e a renovação continuam sob responsabilidade do AuthProvider/SDK existentes, sem checkbox fictício nem storage adicional de tokens.

Após autenticação, AccountCompletion aguarda a consulta de conta pelo provider. Conta pronta segue para destino seguro. Recupera o nome com `getUser()` validado pelo Supabase e confere a identidade atual, inclusive após falha temporária do backend. A obtenção desse metadado de apresentação não exige confirmação adicional de e-mail e não concede privilégios. Em `account_not_provisioned`, provisiona automaticamente uma vez com o nome válido recuperado. Falha ao recuperar metadados oferece nova tentativa; somente ausência real de nome válido permite informá-lo. O provisionamento usa `auth.bootstrap(nome)`, com a idempotência e as proteções do Bloco 1.1.

Falha no PostgreSQL não dispara outro signUp. A tela permite concluir cadastro novamente ou consultar a conta; falhas temporárias/schema não invalidam automaticamente a sessão Supabase. Conta existente, inclusive admin com nome NULL, permanece intacta. Depois de pronta, a conta é direcionada a `/perfil` por padrão, ainda sem seleção de crianças.

## Callbacks, destinos e recuperação

O cliente mantém detectSessionInUrl desabilitado. O callback familiar processa explicitamente código PKCE, fragmento implícito com type=signup ou token_hash de signup. Não aceita acesso direto sem callback válido; exige identidade confirmada retornada por getUser, trata links expirados e remove tokens/códigos da URL, inclusive em falhas. StrictMode não troca o mesmo código duas vezes. Após sucesso, um recibo de apresentação de até 15 minutos na sessionStorage, sem tokens, permite recarregar o callback já limpo, mediante nova verificação da mesma identidade. Não concede permissões nem dispensa o backend. Novo link com erro continua inválido. PKCE exige o mesmo navegador onde o fluxo foi iniciado; um link incompatível apresenta erro, reenvio e retorno ao login.

Destinos permitidos: somente `/perfil`, `/biblioteca`, `/colecoes` e `/`. Qualquer outro valor, inclusive URL externa, `/admin`, `/login` e `/cadastro`, cai em `/perfil`. A lista explícita evita open redirect e loops. Rotas de callback e recuperação ficam fora de guards.

A recuperação usa resetPasswordForEmail e confirmação neutra, sem revelar se o e-mail existe. Redefinição exige callback validado e prova temporária vinculada ao usuário na sessionStorage (somente UUID, nunca tokens); segue o padrão existente de recuperação. Atualização usa updateUser e encerra a sessão local ao concluir. Sessão comum ou acesso direto não habilita o formulário. A recuperação familiar tem chave e rotas próprias; não altera o módulo administrativo.

## Configuração manual no Supabase

Nenhuma configuração remota foi modificada. Antes do teste real, conferir Email/Password habilitado, política de confirmação e cadastro público, política de senha e SMTP. SMTP, limites de envio e entrega devem ser verificados com uma conta de teste autorizada.

Em Auth → URL Configuration, configurar Site URL para a origem HTTPS real. Em Redirect URLs, autorizar as URLs efetivamente geradas. Para desenvolvimento padrão, substituir ORIGEM por `http://localhost:5173` (ou `http://127.0.0.1:5173` se utilizado); para produção, pela origem HTTPS publicada:

```text
ORIGEM/auth/callback
ORIGEM/redefinir-senha
```

O emailRedirectTo de cadastro e reenvio é canônico, sem query. O próximo destino no próprio formulário continua validado; confirmações por e-mail usam `/perfil` por padrão. Não utilizar wildcard global em produção. Se testar outra porta local, autorizar aquela origem também. Preservar todas as Redirect URLs administrativas existentes, especialmente `/admin/reset-password`.

Nos templates de confirmação e recuperação, manter `{{ .ConfirmationURL }}` para que o Supabase valide o link e respeite RedirectTo. Não fixar todo e-mail de recuperação em `/admin/reset-password`, pois agora há destinos familiares. Templates próprios com token_hash podem apontar para o callback correspondente com type=signup/recovery; não enviar tokens a outro domínio.

Variáveis existentes: VITE_API_BASE_URL, VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY no frontend; configuração Auth/banco já existente no backend. Nenhuma chave secreta adicional no navegador.

## Migration pendente

`0003_user_display_name` não foi executada. O cadastro no Supabase pode funcionar antes dela, mas a conta FastAPI continuará apresentando falha recuperável até existir a coluna. Não considerar cadastro Auth como garantia de provisionamento concluído.

Procedimento de validação/aplicação está em [family-auth-foundation.md](family-auth-foundation.md), com SQL em `docs/migrations/0003_user_display_name.sql`. Confirmar destino, backup, revisão 0002_user_role e ausência de coluna conflitante; obter autorização explícita e aplicar a revisão específica antes de validar o fluxo completo. Nenhuma migration antiga foi alterada. O backend/admin não recebeu mudanças neste bloco.

## Arquivos desta entrega

Novos em `frontend/src/features/auth/`: familyAuth.ts, FamilyAuthForm.tsx, FamilyAuth.module.css, FamilyAuthPages.tsx, AccountCompletion.tsx, familyAuth.test.ts e FamilyAuthPages.test.tsx.

Alterados: `frontend/src/app/router.tsx` (novas rotas públicas), `frontend/src/components/layout/AppShell.tsx` (clip somente em auth), `frontend/src/pages/ProfilePage.tsx` e ProfilePage.module.css (entrada/logout). AuthProvider, AdminProvider e leitor preservados.

## Verificações

Testes unitários cobrem cadastro válido/inválido, senhas diferentes, e-mail existente, login, falha de rede, destinos seguros, confirmação PKCE/implícita, links inválidos/expirados, falta de nome, recuperação e retomada de provisionamento. As suítes existentes cobrem restauração de sessão, autorização administrativa, isolamento e leitor.

Revisão visual em navegador: 360×800, 390×844, 430×932, 768×1024 e 1440×900. Sem overflow horizontal após ajuste; campos com labels, autocomplete e botões de pelo menos 40px. Recuperação e links entre formulários foram navegados sem enviar credenciais ou criar contas reais. A validação final de e-mail/SMTP requer configuração remota e conta de teste autorizada; não ocorreu nesta implementação.

Resultado final: **197 testes frontend aprovados**, TypeScript, lint sem avisos e build aprovados. Backend: **112 aprovados, 2 ignorados** por dependerem de PostgreSQL local não configurado. Permanecem avisos preexistentes de bundle acima de 500 kB e depreciação TestClient/HTTPX. Não houve migration aplicada, mudança remota, deploy, commit ou push.
