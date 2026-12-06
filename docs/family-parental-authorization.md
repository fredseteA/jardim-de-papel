# Autorização parental — contrato do Bloco 2.3.1

Estado: desenho definido; emissão de concessões, endpoints, armazenamento e interface **não implementados**. O `BLOCKED_PARENTAL_VERIFIER` continua sendo a única dependência de produção. `parental_policy.py` é uma política pura de aceitação de registros confiáveis, sem emissor ou rota que permita desbloqueio.

## Fronteira de segurança obrigatória

A identidade Supabase pertence ao responsável. Selecionar um perfil adulto, um perfil infantil ou alterar um booleano não muda a identidade nem comprova a presença do adulto. `users.id` é o UUID da aplicação; `users.auth_provider_subject` mapeia o `sub` verificado do Supabase. Não usar `auth.uid() = users.id`, `user_metadata.isParent`, nomes de perfis ou o papel editorial `admin` como autorização parental.

**Restrição de produto:** não liberar modo infantil com promessa de isolamento das operações da conta enquanto o navegador entregar à criança o access/refresh token Supabase do responsável. Hoje esse token existe no cliente compartilhado. Um usuário do dispositivo pode chamar o Auth diretamente e contornar um bloqueio que exista apenas no FastAPI, inclusive alterar metadados; opções específicas de troca de senha não protegem todas as operações de identidade.

Antes dessa liberação, implementar uma fronteira BFF para a sessão familiar: tokens Supabase do adulto permanecem no servidor; navegador recebe cookie de sessão opaco, `HttpOnly`, `Secure`, `SameSite`, revogável e com proteção CSRF/validação de origem nas escritas. Leitura infantil recebe somente capacidade restrita da aplicação, vinculada à conta/perfil e sem token Supabase do adulto, sem criar conta Auth para a criança. Endpoints de credenciais e identidade ficam exclusivos da sessão adulta desbloqueada. Isso é uma dependência futura de segurança, **não uma alteração feita neste bloco**. O painel administrativo atual permanece intacto; sua transição precisará de planejamento próprio, sem compartilhar um token editorial com o modo infantil.

Até essa fronteira existir, permitir apenas o uso acompanhado pelo responsável; a fundação fica desativada e não deve ser apresentada como modo infantil seguro. Gerenciamento familiar também não pode ser ativado apenas ligando a flag ou passando um verifier permissivo.

## Prova real: senha atual no Supabase

Fluxo definitivo previsto para a sessão adulta/BFF, sem autenticação paralela por senha:

1. Backend resolve conta pelo `sub` de JWT validado, confirma sessão Supabase viva e cria desafio aleatório de uso único, com validade máxima de dois minutos, vinculado à conta, sessão original e escopos solicitados. Horários vêm do banco/servidor; não do cliente.
2. Responsável envia senha atual por HTTPS ao endpoint de verificação. Corpo, headers, senha, tokens e concessão são excluídos de logs, traces, ferramentas de erro e métricas. A senha vive apenas durante a requisição: sem persistência, hash próprio ou comparação em tabelas da aplicação.
3. Serviço encaminha a prova ao mecanismo oficial de login por senha do Supabase (`signInWithPassword`/grant de senha), usando e-mail obtido da identidade autoritativa, nunca um e-mail arbitrário do payload. Cliente de prova é efêmero **no servidor**, sem persistência; não é um segundo cliente de sessão no frontend. Validar assinatura, emissor, audiência, expiração, `sub`, sessão e método `password` da resposta, além da correspondência à conta original. Recuperação de senha, OTP, refresh, `iat` recente ou `getSession()` não substituem a prova da senha atual.
4. Login por senha cria uma sessão Supabase de prova. Não chamar `signInWithPassword` no singleton do navegador: isso trocaria a sessão, dispararia os providers e poderia afetar o painel. A sessão original não é substituída pela de prova. A concessão fica vinculada à sessão original; a sessão efêmera é revogada localmente no provedor e seus tokens descartados. Se a política remota de sessão única invalidar a original, falhar fechado e exigir novo login, sem conceder autorização a uma sessão morta.
5. Consumir desafio atomicamente e registrar no backend uma concessão com duração máxima de **cinco minutos a partir da prova**, não renovável por refresh ou uso. Validar novamente sessão original antes de concluir. Duas requisições não podem consumir o mesmo desafio. Aplicar rate limit distribuído por conta/sessão e origem, com mensagens genéricas, sem registrar senha ou indicar dados de outra conta.
6. Token de concessão opaco e imprevisível (gerador criptográfico padrão, pelo menos 256 bits); guardar só hash no registro central, comparar com primitiva segura. Nenhum JWT caseiro, nenhuma concessão booleana no storage. No BFF, cookie de sessão referencia o registro; o segredo da concessão não precisa ir ao JavaScript.

O esquema/serviço desse registro central **ainda precisa ser implementado por migration revisada**: ID/hash, conta, `sub`, sessão original, escopos, desafio consumido, instante da prova, emissão, expiração, revogação e versão da sessão. Não escrever em tabelas gerenciadas de Auth; usar APIs oficiais para login/logout. Ler `auth.sessions` no backend com permissões mínimas para validar existência e associação ao responsável, sem expor seus registros.

O nonce de `reauthenticate()` serve ao fluxo de alteração de senha do provedor e não é uma concessão de gestão familiar; a janela de sessão recente de 24h não atende à prova parental de cinco minutos. A opção de exigir `current_password` fortalece a troca de senha diretamente no Supabase, mas não resolve a exposição geral do token. Nenhuma configuração remota foi alterada.

Referências: [login por senha](https://supabase.com/docs/reference/javascript/auth-signinwithpassword), [segurança de senhas e nonce](https://supabase.com/docs/guides/auth/password-security), [claims de autenticação](https://supabase.com/docs/guides/auth/jwt-fields).

## Expiração, revogação e concorrência

- Cada escrita sensível resolve identidade e conta novamente e consulta concessão central, vínculo `account_id + sub + session_id`, escopo, revogação e prazo. A política pura também rejeita horários sem fuso, concessão futura e prazo maior que cinco minutos desde a prova.
- Consultar existência/associação da sessão Supabase e estado central de revogação em cada escrita; não aceitar apenas assinatura de JWT. Access tokens podem sobreviver ao logout até expirar; [a documentação recomenda checar `auth.sessions`](https://supabase.com/docs/guides/auth/sessions). Ausência do registro significa sessão encerrada. Se houver políticas adicionais de timeout, considerar seus prazos explicitamente, porque a limpeza de sessões pode ser tardia.
- Serializar validação da concessão e alteração de domínio na mesma transação, com lock/versão e rechecagem antes do commit; revogação usa o mesmo registro/lock. Logout revoga o registro BFF/concessões **antes** de apagar a sessão local e chamar logout do provedor. Uma operação já confirmada antes do logout não é desfeita. Não prometer revogação instantânea de uma escrita que já estava em commit.
- Logout offline limpa a interface, mas não significa revogação remota concluída. Backend rejeita concessões sem consultar a fonte autoritativa; não habilitar escrita sensível offline. Prazo não se estende por falha de rede.
- Refresh conserva a sessão original e não renova a concessão. Troca de conta ou novo login tem sessão diferente: concessão anterior não serve. Outra sessão/dispositivo é sempre rejeitada, ainda que pertença ao mesmo responsável.
- Abas com a mesma sessão compartilham a revogação no servidor. `BroadcastChannel`/eventos do SDK servem só para atualizar a UI, nunca como prova. Fechar/reabrir o navegador não restaura autorização a partir de `sessionStorage`.
- Revogação global invalida todas as concessões da conta; logout local invalida somente a sessão/dispositivo correspondente. Nenhum cache de autorização positivo entre réplicas sem invalidação comprovada.

## Escopos e contratos para o Bloco 2.4

| Operação | Identidade/autorização exigida |
| --- | --- |
| Explorar catálogo e ler conteúdo público | Regras públicas atuais, sem desbloqueio parental |
| Progresso/favoritos futuros | Sessão de leitura válida + perfil ativo pertencente à conta; sem senha por página |
| Ler/listar os próprios perfis | JWT/conta própria, sem concessão de escrita; não enumerar outras famílias |
| Criar, editar, arquivar/restaurar perfil | Prova parental recente + escopo da ação + propriedade; perfil adulto não dispensa prova |
| Configurações familiares | Escopo `family:settings` |
| Nome/dados pessoais do responsável | Escopo `account:update`; o PATCH atual ainda não implementa esse gate e não pode ser oferecido no futuro modo infantil antes da fronteira BFF |
| Senha, e-mail e identidade | Gate adulto no BFF + verificações próprias do Supabase, senha atual/MFA quando aplicável; recuperação é fluxo próprio, não concessão familiar |
| Administração editorial | `require_admin` existente; não concede acesso automático a famílias alheias |

Proposta de HTTP **documental, ainda sem rotas**:

- `POST /api/v1/account/parental/challenges`: corpo contém apenas escopos permitidos. Conta/sessão são derivadas da identidade verificada. Resposta com ID opaco e prazo, `Cache-Control: private, no-store`.
- `POST /api/v1/account/parental/challenges/{id}/verify`: prova da senha atual, validação no Supabase, consumo único; resposta com escopos e expiração, sem tokens Auth. BFF vincula a concessão à sessão server-side.
- `DELETE /api/v1/account/parental/authorization`: revogação da concessão da sessão, idempotente e protegida contra CSRF.
- Mutações futuras de perfis recebem o verifier somente por dependency wiring confiável. `VerifiedParentalSession` e `StoredParentalGrant` vêm de JWT validado e registros server-side; **nunca de DTO de requisição**. Ausência, expiração, sessão divergente, revogação ou escopo insuficiente retornam `403 parental_verification_required`. Indisponibilidade da autoridade retorna `503`, sem fallback permissivo. Identidade inválida retorna `401`; perfil alheio/inexistente retorna o mesmo `404`.
- Pydantic continua proibindo `user_id`, `role`, prova parental e alteração de `profile_type` por PATCH. Criar perfil pode selecionar `adult`/`child` dentro das regras do domínio, mas somente após autorização parental.

O contrato atual `ParentalVerifier.require_verified(subject, session_id, action)` continua bloqueado. Antes da integração real, o adaptador deverá resolver também o `account_id` autoritativo e manter a mesma unidade de trabalho da mutação; não basta copiar `parental_policy.py` e construir seus argumentos com flags fornecidas pelo cliente.

## Ameaças cobertas e limites de validação

Testes locais cobrem expiração, prova antiga, identidade/sessão/conta divergente, escopo, logout/revogação e ausência de concessão; são testes da política de decisão, **não prova de integração real de senha/revogação Supabase**. Essa integração e as condições de corrida entre emissão, logout e escrita são obrigatórias antes da ativação. Nenhuma senha real foi solicitada ou utilizada e nenhuma sessão real foi criada neste bloco.

RLS/grants protegem acesso SQL do navegador. Não resolvem XSS, acesso físico à sessão adulta desbloqueada, credencial de banco vazada ou backend privilegiado com consulta sem filtro de proprietário. Manter CSP, proteção CSRF no BFF, rate limiting, logs sanitizados e isolamento por conta na camada de serviço; planejar role de runtime com privilégio mínimo em uma etapa própria. O atual backend `postgres`/BYPASSRLS não recebe isolamento de proprietário automaticamente do banco.
