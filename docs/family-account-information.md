# Informações da conta no Perfil

Atualização do Bloco 2.2: o visualizador/editor fica em `/perfil/informacoes`, com um único campo **Nome completo** e confirmação de descarte. `users.display_name` é a fonte oficial; a interface não deduz nem exibe um sobrenome artificial. O cadastro continua solicitando nome e sobrenome separadamente e normaliza a concatenação antes de provisionar a conta. A saudação usa somente a primeira palavra como apresentação, sem tratá-la como dado estruturado.

O Perfil de uma conta provisionada apresenta uma seção “Informações da conta”, sem adicionar etapas ou campos obrigatórios ao cadastro inicial.

- Nome completo do responsável: exibido a partir de `users.display_name`, com edição, cancelamento, carregamento, confirmação de sucesso e recuperação após erro. Uma falha conserva o texto digitado. O nome salvo atualiza imediatamente a identidade exibida no Perfil e continua disponível após recarregar.
- E-mail de acesso: somente leitura nesta etapa, obtido de `Supabase Auth.getUser()` e conferido contra a identidade atual. Não é copiado para o PostgreSQL nem lido de dados antigos do dispositivo. Em falha, é possível tentar carregar novamente.
- “Redefinir minha senha”: reutiliza `/esqueci-senha` e o fluxo existente de recuperação. Não mostra senhas ou tokens no Perfil.

Visitantes não recebem essa seção. Contas não provisionadas continuam com a preparação existente e acesso ao catálogo público. Não se exige confirmação de e-mail nessa interface; a antiga indicação de pendência de confirmação foi retirada do Perfil conforme a decisão do produto.

## Contrato

`PATCH /api/v1/account/me`, com JWT válido do Supabase:

```json
{ "display_name": "Maria Souza" }
```

Aceita somente o nome normalizado de 2 a 80 caracteres, sem caracteres de controle. Campos extras são recusados. A identidade é obtida exclusivamente do token validado; não aceita IDs de usuários ou mudanças de papel. Retorna o mesmo contrato de conta de `GET /account/me`. Conta ausente retorna 404, identidade inválida retorna 401 e falhas de banco recebem rollback e resposta sanitizada. O bootstrap permanece idempotente e não é usado como edição.

O cliente autenticado verifica o subject esperado antes de enviar a alteração. O provider impede que uma resposta de edição de outra sessão substitua a identidade atual. A atualização não modifica `role`, `auth_provider_subject`, IDs, favoritos, perfis infantis ou conteúdo editorial. Não há migration nova: reutiliza a coluna da revisão `0003_user_display_name`.

## Confiabilidade do salvamento — Bloco 2.2

- `normalizeAccountName` centraliza a normalização: remove espaços externos, colapsa espaços internos, rejeita caracteres de controle e valida 2–80 pontos de código, compatíveis com o limite do PostgreSQL. O editor não envia PATCH quando o nome normalizado não mudou.
- A geração da identidade é separada da sequência de consultas. Renovar o token não invalida uma escrita da mesma sessão. Troca de conta, logout, desmontagem e mudança do `session_id` do SDK invalidam respostas antigas. A leitura dessa claim no frontend serve apenas para o ciclo de vida: a autorização continua exclusivamente no Supabase/FastAPI.
- Uma resposta confirmada de PATCH atualiza o estado global e invalida consultas de conta anteriores, impedindo que um GET antigo restaure o nome anterior. Falhas temporárias de refresh preservam os dados já confirmados e o editor; um 401 real continua invalidando o acesso familiar após revalidação.
- Há bloqueio de escrita simultânea tanto no formulário quanto no provider. Nenhuma alteração automática nos metadados `full_name` do Supabase: eles são apenas uma entrada inicial de cadastro, não a fonte do nome editado.
- Quando há perda de resposta, timeout ou retorno de sucesso incompleto, `updateAccountName` consulta novamente a própria conta, com a identidade original e sem cache HTTP. Só confirma o resultado se o nome retornado corresponder ao solicitado. Não repete o PATCH automaticamente. Se não puder confirmar, informa resultado desconhecido e mantém a edição. Erros HTTP reais não viram sucesso.
- E-mail/data vêm de `getUser()` conferido contra o subject atual. Não há selo de verificação: `email_confirmed_at` pode decorrer da confirmação automática do projeto e não comprova confirmação manual. O endereço continua somente leitura.

## Recuperação e segurança

O cliente compartilhado mantém `detectSessionInUrl: false`; callbacks continuam explícitos. Em PKCE de recuperação, a aplicação exige o evento `PASSWORD_RECOVERY` emitido pelo SDK durante a troca do código, em vez de aceitar um código de login comum. Links OTP e implícitos mantêm sua validação pelo SDK. Código/tokens são retirados da URL também em falha.

O marcador de continuidade de recuperação em sessionStorage contém apenas subject e validade de até 15 minutos; não contém senha, token ou código. Recarregar não renova o prazo, e um callback inválido remove o marcador anterior. Marcadores antigos sem prazo deixam de ser aceitos e exigem novo link. A sessão autenticada continua sendo validada pelo Supabase antes da alteração de senha. Esse marcador não substitui autenticação nem constitui proteção parental.

Mensagens de rede são sanitizadas. Se a senha mudar e o logout falhar, a interface informa explicitamente a alteração e a falha de encerramento, sem declarar a sessão encerrada. A mensagem de cadastro sem sessão também não afirma mais que a configuração atual exige confirmação obrigatória. Nenhuma configuração remota foi modificada.

O backend permaneceu inalterado: assinatura/emissor/audiência/expiração do JWT são validados, a conta é selecionada por `sub` e schemas estritos recusam campos extras, inclusive role, IDs, e-mail e senha. Testes isolados verificam que atualização e bootstrap preservam administradores e outras contas.

## Arquivos

- Backend: `app/modules/accounts/schemas.py`, `service.py`, `app/api/v1/accounts.py` e `tests/test_accounts.py`.
- Frontend: novos `features/auth/AccountInformation.tsx`, `AccountInformation.module.css` e `AccountInformation.test.tsx`; integração em `pages/ProfilePage.tsx`; contratos e estado em `features/auth/account.ts`, `AuthContext.ts`, `AuthProvider.tsx`; proteção de identidade em `lib/api/authenticatedClient.ts`. Testes relacionados foram atualizados.

## Validação

Testes de backend cobrem autenticação, alteração da própria conta, preservação do administrador e de outra conta, campos inválidos, tentativa de alterar papel/identidade e conta ausente. Testes de frontend cobrem edição, cancelamento, erro com preservação do texto, prevenção de duplo envio, atualização global do nome e resposta obsoleta após troca de identidade. Todas as escritas de teste ocorrem em bancos locais temporários/mocks, sem modificar contas reais no Supabase.

Para testar localmente: entrar na conta, abrir Perfil → Informações da conta → Editar informações, alterar o nome e salvar. Conferir sucesso, nome no cabeçalho e persistência após recarregar. Testar Cancelar e uma falha temporária do backend. O e-mail permanece somente leitura; a alteração de endereço não faz parte desta entrega.

Testes acrescentados no Bloco 2.2: nomes compostos/acentos/espaços/limites, leitura posterior da atualização, allowlist de campos, isolamento de contas, resposta perdida, consulta antiga após PATCH, renovação durante escrita, logout/troca de sessão pendentes, reentrada do provider, recuperação PKCE específica, prazo do marcador, links inválidos e estados dos formulários. Os testes não criam usuários remotos; a revisão visual usa somente a fixture identificada como demonstração. Entrega real de e-mail e os dois testes de PostgreSQL isolado dependem da configuração dos respectivos ambientes.

Resultados: **283 testes frontend em 42 arquivos aprovados** e **133 testes backend aprovados, 2 ignorados** por ausência de PostgreSQL local de testes. TypeScript, lint e build aprovados; mantidos os avisos anteriores de tamanho do bundle e depreciação TestClient/HTTPX. A primeira execução backend encontrou restrições de criação de diretório temporário/TestClient no sandbox; a suíte passou fora desse isolamento, com bancos SQLite temporários locais e sem executar migrations ou acessar dados remotos. Revisão visual em 320/390/1440px, com nome/e-mail longos, editor de campo único e atualização do cartão após salvamento simulado. O Bloco 2.3 não foi iniciado.
