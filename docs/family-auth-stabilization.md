# FAM-01 — Estabilização do cadastro, login e Perfil

Branch: `feature/login`. Diagnóstico em 31/10/2026. Este documento complementa os Blocos 1.1–1.3. Nenhuma migration ou configuração remota foi aplicada nesta correção.

## Evidências do ambiente consultado

Consultas somente de leitura, usando as configurações do backend local:

- Destino confirmado: Supabase de desenvolvimento `ijxpesqxcscyrsnibbly`, pelo Session Pooler. Senha e DSN não foram impressos.
- `SELECT version_num FROM alembic_version`: `0002_user_role`.
- Inspeção de `information_schema.columns`: `users` possui `id`, `auth_provider_subject`, `created_at`, `updated_at`, `role`. **Não possui `display_name`.**
- Consulta ORM `select(User).limit(0)` reproduziu `42703` (coluna inexistente), mesmo sem ler dados pessoais.
- Uma requisição HTTP in-process a `/account/me`, com identidade simulada e transação PostgreSQL real explicitamente read-only, reproduziu 503. Essa verificação não representa login real nem alterou usuários.
- O destino configurado no frontend é `http://127.0.0.1:8000`. Uma chamada sem JWT ao servidor local retornou 401, como esperado.
- As configurações públicas de Supabase Auth retornaram HTTP 200: `disable_signup=false`, `external.email=true`, **`mailer_autoconfirm=false`**. Logo, novos cadastros exigem confirmação antes de receber uma sessão na configuração atual.
- Não foi enviado bootstrap ao banco remoto. Escritas, concorrência e autorização foram testadas apenas em bancos locais/temporários. Não foram inspecionados tokens ou senhas de usuários reais.

## Causas dos problemas relatados

| Sintoma | Causa e correção |
| --- | --- |
| Nome pessoal aparecia sem login | Perfil lia `jardim-de-papel:profile-name` e favoritos locais independentemente da sessão. Removida essa leitura da página. Os dados locais permanecem no dispositivo, mas não são apresentados como dados familiares. |
| Cadastro exigia confirmação imediata | Política real de Supabase Auth, confirmada por `mailer_autoconfirm=false`. O frontend respeita a ausência de sessão e explica a confirmação necessária. Não há bypass local. |
| Link apresentou expiração | A causa específica daquele e-mail não pode ser provada sem o evento/link original. Corrigidos problemas locais: reexecução em StrictMode, recarga do callback já limpo, redirects com query desnecessária e falta de reenvio. Erro recebido do provedor continua sendo recusado. |
| Login dizia “Bem-vindo de volta” mas pedia conclusão | Existência de sessão Auth era confundida visualmente com conta pronta. Agora acesso pendente tem título próprio e estado explícito. |
| Nome era pedido novamente | Recuperação de metadados só ocorria após 404 de conta ausente; o erro de schema produzia 503 e pulava esse caminho. Nome agora é recuperado da identidade atual também em erro temporário. Falha de rede permite nova consulta, sem pedir novamente um nome já cadastrado. |
| Provisionamento falhava | Migration `0003_user_display_name` está realmente pendente no banco consultado; ORM já espera a coluna. Agora SELECT e INSERT têm rollback e 503 sanitizado com `account_schema_not_ready` para SQLSTATE 42703; outras falhas usam `account_service_unavailable`. Resolver a mensagem não substitui aplicar a migration. |
| Perfil mostrava “Sair da conta” durante falha | A ação dependia apenas de `session`. Agora conta pronta oferece “Sair da conta”; acesso pendente explica a pendência e oferece “Encerrar este acesso”. Visitante não possui logout. |

Não há evidência suficiente para atribuir o link específico a expiração por tempo, reuso, scanner de e-mail, origem ou PKCE incompatível. São hipóteses distintas. A URL autorizada e o template devem ser conferidos pelo proprietário, sem compartilhar o link com tokens.

## Estados da interface e segurança

- **Restaurando:** aguarda o SDK; não mostra nome antigo, formulário de visitante ou logout temporariamente.
- **Visitante:** Entrar, Criar conta e Biblioteca pública; nenhum dado privado ou estatística de uma conta anterior.
- **Sessão válida, conta pendente:** exibe preparação incompleta, tenta recuperar o nome de `getUser()` para o mesmo subject e permite retomar. Falha do backend não encerra a sessão. Recursos familiares dependentes da conta não são exibidos.
- **Conta pronta:** nome exclusivamente de `/account/me`; usuários legados sem nome recebem o rótulo neutro “Conta do responsável”. Dados de visitante não são migrados automaticamente. O módulo de acompanhamento familiar ainda não existe; não se apresentam favoritos locais como favoritos da família.
- **Logout:** usa o SDK compartilhado. O provider existente limpa o cache/namespace privado, cancela consultas e preserva preferências/progresso de visitante do leitor. Troca de identidade invalida respostas anteriores.

Cadastro mantém `full_name` em metadados do Supabase, não em um nome global do dispositivo. Somente um metadado validado da identidade atual é usado como sugestão de apresentação; nunca concede `admin`. Backend mantém `INSERT ... ON CONFLICT DO NOTHING`, reader fixo e proibição de campos extras. Não atualiza contas já existentes, incluindo administradores legados com nome NULL.

Callback continua explícito (`detectSessionInUrl=false`), aceita os mecanismos já suportados (PKCE, fragmento e token_hash), remove códigos/tokens da URL em sucesso ou erro e usa destinos públicos permitidos. Um recibo de apresentação sem tokens, associado ao subject e com validade de 15 minutos, permite recarregar o callback limpo após sucesso. Ele exige nova confirmação da identidade pelo provedor; não autentica nem autoriza sozinho. Link novo com erro não é aceito por existir recibo anterior. Reenvio usa `auth.resend` com resposta neutra e tratamento de limite de envio.

## Ajustes manuais no Supabase

### Ajuste de experiência após o cadastro

Login/cadastro com sessão válida agora seguem diretamente ao destino seguro (cadastros vão ao Perfil), inclusive se o provisionamento estiver temporariamente pendente. Não obrigam concluir a conta no formulário de entrada. O Perfil mantém a preparação pendente como recomendação e oferece acesso à Biblioteca. O aviso de confirmação do provedor também pode aparecer enquanto o cadastro está incompleto. A autenticação válida continua obrigatória: sem sessão retornada pelo Supabase, o frontend não simula login.

Uma nova consulta pública ao projeto confirmou novamente `mailer_autoconfirm=false`. Portanto essas correções locais, sozinhas, não desligam a exigência do provedor. A alteração remota permanece sujeita à autorização solicitada. Também não resolvem por si só o acompanhamento independente de verificação posterior explicado abaixo.

### Cadastro não bloqueante

No projeto **de desenvolvimento** confirmado, em Authentication → Sign In / Providers → Email (o rótulo pode variar), desabilitar **Confirm email**, se essa for a política aprovada para o produto. Não desabilitar Email/Password nem alterar os callbacks administrativos. Reiniciar o cadastro com uma conta de teste controlada após a alteração; usuários antigos pendentes devem ser conferidos separadamente no Supabase.

Com essa opção desligada, Supabase passa a auto-confirmar endereços e pode retornar sessão imediatamente. **Auto-confirmação não comprova clique em e-mail.** O SDK pode preencher `email_confirmed_at` automaticamente; portanto não é possível implementar uma verificação posterior independente apenas alternando essa opção e consultando esse campo. O frontend não inventa status de verificação. Quando o provedor efetivamente informa e-mail pendente para uma sessão válida, o Perfil oferece o aviso discreto e reenvio. Se o produto exigir acesso imediato e comprovação posterior independente, essa política precisará de um fluxo específico revisado em outra etapa.

Referência: [configuração geral do Supabase Auth](https://supabase.com/docs/guides/auth/general-configuration).

### URLs e entrega

Conferir Site URL e Redirect URLs no projeto correto. Para desenvolvimento, autorizar os destinos realmente utilizados:

```text
http://localhost:5173/auth/callback
http://127.0.0.1:5173/auth/callback
http://localhost:5173/redefinir-senha
http://127.0.0.1:5173/redefinir-senha
```

Para outra porta/origem, cadastrar os destinos correspondentes. Em produção, usar a origem HTTPS real, sem wildcard global. O cadastro e reenvio agora geram `/auth/callback` sem query. A navegação após confirmação por e-mail usa `/perfil` por padrão. Não remover `/admin/reset-password` nem URLs administrativas existentes.

Templates normais devem preservar `{{ .ConfirmationURL }}` e respeitar RedirectTo. Conferir templates próprios com token_hash/type antes de utilizá-los. Não publicar links completos em logs ou tickets. Conferir SMTP, limites e prazo de expiração; links são de uso único e scanners de segurança podem consumi-los. A lista privada de redirects, templates e configuração SMTP **não foi auditada remotamente** nesta tarefa.

Referências: [templates e links de e-mail](https://supabase.com/docs/guides/auth/auth-email-templates), [SMTP](https://supabase.com/docs/guides/auth/auth-smtp).

## Migration: plano pronto, ainda não executado

Destino proposto: desenvolvimento `ijxpesqxcscyrsnibbly`, atualmente `0002_user_role`. A única alteração de schema em `upgrade()` é:

```sql
ALTER TABLE users ADD COLUMN display_name VARCHAR(80);
```

Coluna nullable, sem preenchimento em massa, sem mudança de IDs, papéis, subject, perfis ou conteúdo editorial. O Alembic também atualiza sua revisão. Revisar o SQL em [migrations/0003_user_display_name.sql](migrations/0003_user_display_name.sql).

**Obter autorização explícita antes de qualquer alteração remota.** Reconfirmar projeto, revisão e ausência de coluna conflitante imediatamente antes. Após autorização, executar a revisão específica a partir de `backend/` com o ambiente certo:

```powershell
.\.venv312\Scripts\python.exe -m alembic current
.\.venv312\Scripts\python.exe -m alembic upgrade 0003_user_display_name
.\.venv312\Scripts\python.exe -m alembic current
```

Validar versão, coluna nullable, preservação de usuários/papéis e acesso administrativo. Não executar downgrade, reset ou SQL manual duplicado. Até isso ocorrer, o provisionamento familiar completo permanece bloqueado por dependência de schema; o frontend permite recuperar a operação sem criar outra conta Auth.

## Como testar novamente no localhost

1. Concluir os ajustes remotos acima mediante autorização; confirmar que backend e frontend apontam ao mesmo projeto. Não cadastrar de novo um e-mail já criado para corrigir somente o registro da aplicação.
2. Iniciar backend conforme seu README. Para o frontend: `cd frontend` e `npm run dev`. Usar uma origem e porta autorizadas. Não compartilhar tokens nem senhas com ferramentas de teste.
3. Em uma janela sem sessão, abrir `/perfil`: deve mostrar visitante, Entrar e Criar conta; nenhum nome antigo. Biblioteca e histórias permanecem públicas.
4. Cadastrar responsável de teste com nome e sobrenome. Com confirmação desabilitada, deve receber sessão, recuperar o nome e provisionar sem segunda digitação. Com confirmação habilitada, deve explicar a espera pelo e-mail, sem simular conta pronta.
5. Se a confirmação for exigida, abrir apenas o link mais recente no navegador adequado. Validar retorno para Perfil, recarga do callback após sucesso e opções de recuperação para erro/expiração. Reenvio não revela existência de conta.
6. Entrar com senha correta/incorreta. Recarregar o Perfil e confirmar restauração e nome de `/account/me`.
7. Simular indisponibilidade parando o backend: sessão permanece, estado pendente aparece. Reiniciar e usar Verificar conta novamente/Tentar concluir novamente; não repetir signUp.
8. Sair e entrar com outro responsável: nenhum nome, resposta ou cache privado anterior deve aparecer. Dados locais do leitor não são importados para a família.
9. Validar login e recuperação administrativos com uma conta autorizada; um reader não recebe acesso administrativo.

## Arquivos desta correção

- Backend: `app/modules/accounts/service.py`; testes `tests/test_accounts.py`.
- Frontend: `pages/ProfilePage.tsx`, `ProfilePage.module.css`, `ProfilePage.test.tsx`; `features/auth/AccountCompletion.tsx`, `familyAuth.ts`, `familyAuth.test.ts`, `FamilyAuthPages.tsx`, `FamilyAuthPages.test.tsx`, `FamilyAuth.module.css`; novos `EmailConfirmation.tsx` e `EmailConfirmation.test.tsx`; `AuthProvider.tsx`, `AuthProvider.test.tsx` e `privateState.ts` para limpeza das provas de callback no logout/troca de conta, preservando a recarga da mesma identidade; `lib/api/authenticatedClient.ts` e seu teste.
- Documentação: este arquivo e atualização de `family-auth-pages.md`.

Os arquivos dos Blocos 1.1–1.3 já estavam modificados/não versionados no início desta correção. Não houve refatoração de AdminProvider/require_admin, leitor, dados editoriais ou migrations anteriores.

## Validação

Testes automatizados usam SDK/HTTP simulados e bancos locais isolados: cadastro com/sem sessão, e-mail existente, credenciais, metadados do responsável, sessão persistente, conta pendente, falha de rede/schema, confirmação inválida/expirada/reutilizada, reenvio, logout, troca de conta, isolamento e regressão administrativa. Não se enviaram e-mails reais nem se criaram contas remotas para testar.

Revisão no navegador local: Perfil visitante, navegação para cadastro, formulário e recuperação de callback inválido; larguras 360, 390, 430, 768 e 1440 px, sem overflow horizontal nas verificações realizadas. Cenários autenticados foram validados por testes automatizados, não por login em conta real. A entrega/expiração real de e-mails e o provisionamento remoto completo dependem das configurações e migration pendentes.

Resultados finais:

- Frontend: **216 testes aprovados em 37 arquivos**, incluindo regressões do leitor e da administração; `npm run lint`, `npm run typecheck` e `npm run build` aprovados. O build final também executa o TypeScript. Permanece aviso preexistente de bundle acima de 500 kB (aproximadamente 798 kB antes de gzip).
- Backend: **113 aprovados, 2 ignorados**, com `.\.venv312\Scripts\python.exe -m pytest -q`; os ignorados exigem PostgreSQL de teste local. Permanece aviso preexistente de depreciação TestClient/HTTPX.
- `git diff --check` sem problemas. Evidência visual local em `artifacts/family-auth-stabilization/profile-visitor-360.png` (artefato ignorado pelo Git).
- Sem criação de usuários remotos, alteração de conteúdo, configuração remota, migration aplicada, commit, push ou deploy.
