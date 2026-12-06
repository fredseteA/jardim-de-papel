# Bloco 2.3.3-B1 — fronteira e transporte de mesma origem

Implementado na branch `feature/login`, sem deploy e sem alterações remotas. Este bloco **não implementa BFF, sessão de usuário ou migração da autenticação**.

## Infraestrutura encontrada

- Frontend React/Vite, Root Directory Vercel documentado como `frontend`. Configuração anterior encaminhava todos os caminhos para `index.html`, sem proxy.
- `frontend/.env` usa API local `http://127.0.0.1:8000`; configuração de produção fica fora do repositório. Hostname produtivo do Render, hostname Vercel e domínio customizado **não foram confirmados**. O valor ilustrativo no `.env.example` não é um domínio validado.
- FastAPI mantém `/api/v1/...`, `/health` e `/health/ready`. CORS atual usa origens explícitas, Bearer/Content-Type e `allow_credentials=False`.
- Clientes existentes usam `VITE_API_BASE_URL`, singleton Supabase e Authorization Bearer. **Nenhum desses transportes foi modificado.**
- Worker PWA exclui `/api/`, `/admin`, `/auth/`, Authorization e origens externas; somente shell estático declarado é cacheado. Cache público de mídia/progresso/favoritos não foi alterado.

## Proxy implementado

```text
Navegador: /api/v1/...
  desenvolvimento -> middleware Vite -> FastAPI local
  produção futura -> rewrite Vercel -> Function /api/gateway -> FastAPI configurado
```

A primeira regra de `frontend/vercel.json` mapeia `/api/v1/:path*` ao gateway. O fallback SPA vem depois e exclui todo `/api`, inclusive o endpoint interno. Não há rewrite de API para si mesma, fallback de falha de API para HTML ou redirect do navegador para o upstream.

O gateway utiliza a entrada Web Standard documentada para Node.js Vercel Functions, sem adicionar dependências. Um core TypeScript compartilhado executa as mesmas regras no middleware Vite e na Function. A escolha permite configurar o upstream no servidor sem inventar um hostname produtivo, controlar cookies/headers e falhar fechado se faltar configuração. **Não depende de interpolação não comprovada de variável em um destino de rewrite externo.**

Configuração server-only: **`JDP_PROXY_UPSTREAM`**. Aceita somente uma origem, sem usuário/senha/path/query/fragmento. Produção exige HTTPS e rejeita loop para a própria origem; ausência ou configuração inválida retorna 503 genérico. Vite usa por padrão `http://127.0.0.1:8000` e só permite upstream HTTP no loopback. Nenhum parâmetro de requisição escolhe o destino.

`__jdp_path` é reservado ao rewrite interno: o adaptador reconstrói somente `/api/v1/`, remove o parâmetro antes do encaminhamento e rejeita duplicidade, divergência e caminhos ambíguos. Query strings comuns, inclusive valores repetidos, são preservadas semanticamente. O parâmetro não pode escolher origem, protocolo ou credenciais.

Métodos: GET, HEAD, POST, PUT, PATCH, DELETE e OPTIONS. Corpo é transferido em bytes; headers necessários estão em allowlist explícita (incluindo Authorization, Origin e headers de preflight CORS). Host, forwarding headers fornecidos pelo cliente e cookies genéricos não são repassados. Timeout de 30s e limite de corpo de 4 MiB. Não há retry automático de operações mutáveis.

Status do backend e headers relevantes são preservados. Headers hop-by-hop/content-length/content-encoding não são copiados indiscriminadamente; o corpo recebido pelo fetch é tratado coerentemente. Redirects são tratados manualmente: somente para a mesma origem do upstream e namespace `/api/v1/`, reescritos para caminho local. Redirect externo é recusado com 502, sem seguir com Authorization ou cookies.

### Limites deliberados do B1

**Não alterar `VITE_API_BASE_URL` para passar toda a aplicação por esse gateway agora.** Cadastro, login, editor, leitor, mídia e recuperação continuam no transporte existente. O novo caminho é uma fronteira experimental de controle para a BFF futura.

Vercel Functions possuem limites de payload; este gateway aplica 4 MiB antes do limite da plataforma. Ele **não substitui o transporte atual de uploads grandes, áudio, vídeo ou downloads volumosos**. Além disso, redirects externos de mídia para Storage são recusados nesta fronteira. Esses fluxos devem manter o caminho atual até desenho específico de mídia/upload, ou roteamento externo fixo devidamente validado. Não houve alteração do armazenamento nem do leitor para contornar isso.

Referências verificadas: [Vercel Functions Node.js/Web Standard](https://vercel.com/docs/functions/runtimes/node-js), [rewrites](https://vercel.com/docs/routing/rewrites), [limite de payload](https://vercel.com/docs/functions/limitations).

## Rotas experimentais do FastAPI

| Rota | Disponibilidade | Resposta/efeito |
| --- | --- | --- |
| GET `/api/v1/transport/health` | Pública, sem banco/Auth | Somente `service: jardim-de-papel-api` e `status: ok`; sem cookies ou echo de entrada |
| POST `/api/v1/transport/cookies` | Somente com diagnóstico explicitamente habilitado e Origin permitido | Dois cookies inertes de teste, sem identidade/capacidade de autenticação, TTL 60s |
| DELETE `/api/v1/transport/cookies` | Mesmas condições | Expira somente os dois cookies inertes |

Cookie probes ficam fora do OpenAPI e são desativados por padrão: `TRANSPORT_DIAGNOSTICS_ENABLED=false`. A exceção HTTP local também é falsa por padrão: `TRANSPORT_DIAGNOSTICS_INSECURE_LOCAL=false`; só vale para loopback quando habilitada explicitamente. Em qualquer outro host, Secure permanece obrigatório.

Cookies descartáveis têm nomes `jdp-transport-a` e `jdp-transport-b`, valores fixos `probe-a`/`probe-b`, HttpOnly, SameSite=Lax, Path=/ e Domain ausente. Não são sessões. A rota rejeita Origin ausente ou não autorizado. Não retorna tokens, request body, Authorization, Cookie, usuário, URL de banco ou configuração.

O proxy só permite esses dois cookies, nesse endpoint específico. **Cookies SDK/Supabase, família, admin ou outros cookies nunca são encaminhados no B1.** Outros Set-Cookie do upstream também não são publicados pelo gateway. A futura BFF precisará alterar essa allowlist de maneira explícita e testada.

## Cache, cookies futuros e segurança

Todas as respostas do gateway, inclusive erros e redirects, recebem `Cache-Control: private, no-store`, `CDN-Cache-Control: no-store`, `Vercel-CDN-Cache-Control: no-store`, Pragma e Expires. A configuração Vercel reforça a política para `/api/`. Não depender apenas da presença de Set-Cookie para impedir cache. As respostas do probe no backend também não devem ser cacheadas.

O service worker não precisou mudar sua estratégia: testes adicionais cobrem as rotas novas e o gateway. Não houve invalidação indiscriminada dos caches públicos nem mudança no progresso/favoritos.

Contrato futuro, **sem emissão neste bloco**:

| Ambiente | Contrato |
| --- | --- |
| Produção | Cookie opaco `__Host-jdp-family`, HttpOnly, Secure, SameSite=Lax, Path=/, sem Domain |
| HTTP local | Nome separado `jdp-family-dev`, HttpOnly, Path=/, sem exceção que alcance produção |
| Recuperação/admin | Propósitos e cookies próprios, definidos nos blocos de sessão |

SameSite e prefixos dependem da validação do fluxo real. Cookies reais não serão liberados pelo proxy antes dos controles BFF/CSRF correspondentes. O B1 não converteu Authorization em cookie nem criou identidade alternativa.

CORS segue restrito e com credenciais desabilitadas neste estágio. Requisições de mesma origem não dependem de habilitar CORS com cookies. B2 deverá definir o cliente cookie, token CSRF sincronizado, Origin exato e política de Fetch Metadata para escritas, login, refresh e logout; ausência desses controles não pode ser compensada por esconder botões. Preflights com headers atuais foram testados, sem adicionar autenticação por cookie.

O backend **continua acessível diretamente**, como necessário aos clientes atuais e ferramentas. CORS não bloqueia curl/servidores. Nenhum header conhecido pelo navegador foi tratado como segredo. A documentação Vercel descreve transforms de request headers a partir de variável server-side para proteger uma origem; isso exige validação no FastAPI e integração real. **Esse bloqueio não foi implementado nem reivindicado no B1.** Rewrites simples, sozinhos, não autenticam o proxy nem garantem reescrita de atributos de Set-Cookie.

## Como testar localmente

Backend, terminal próprio:

```powershell
Set-Location -LiteralPath 'C:\projetos\JardimDePapel\backend'
.\.venv312\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Frontend, outro terminal:

```powershell
Set-Location -LiteralPath 'C:\projetos\JardimDePapel\frontend'
npm run dev
```

Usar **`http://127.0.0.1:5173`**; se a porta mudar, observar a URL informada pelo Vite. O backend direto em 127.0.0.1:8000 continua acessível. Não misturar localhost e 127.0.0.1 na sessão. O proxy de desenvolvimento vale para `vite dev`; `vite preview` não simula Vercel Functions.

```powershell
Invoke-RestMethod 'http://127.0.0.1:5173/api/v1/transport/health'
```

Para cookies inertes, habilitar somente no processo local de teste `TRANSPORT_DIAGNOSTICS_ENABLED=true` e `TRANSPORT_DIAGNOSTICS_INSECURE_LOCAL=true`; enviar Origin correspondente ao frontend e autorizado pelo CORS do backend. **Não ativar essas flags remotamente.** O teste automatizado já cria ambos os servidores com portas temporárias, configurações locais e banco inacessível, sem depender do Supabase:

```powershell
npm run test -- transport/localTransport.test.ts transport/proxy.test.ts --reporter=dot
```

O teste integrado exige o ambiente Python existente `backend/.venv312`; sem ele é explicitamente skipped. Nenhuma dependência nova foi instalada.

## Testes e resultados

- Suíte frontend completa final: **333 aprovados em 46 arquivos**, incluindo 4 testes Vite → FastAPI reais e 14 testes de core/adaptador.
- Os 14 testes de core/adaptador incluem os checks do roteamento Vercel/configuração ausente. Esses checks de configuração/URL do Vercel são testes locais, não validação de um deploy Vercel.
- TypeScript, lint e build aprovados. Aviso anterior do Vite sobre bundle >500 kB permanece.
- Backend: **204 aprovados, 1 skipped** em PostgreSQL local isolado. O skipped é o ensaio opcional de restauração do backup por ausência de `FAMILY_BACKUP_ARCHIVE`; não é teste do transporte. Os 5 testes novos de diagnóstico passaram. Aviso anterior de HTTPX/TestClient permanece.
- Fixture HTTP real: GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS, bytes JSON, query repetida, Authorization sintético, remoção de cookies/headers não permitidos, status 422, timeouts, limites e redirects.
- Vite + FastAPI reais: GET de serviço fixo, POST/DELETE de cookies inertes (múltiplos Set-Cookie e Max-Age=0), Origin, preflight CORS, 401 de admin/conta, 404/405 e deep link SPA sem fallback HTML para erro de API. Não utiliza banco ou sessão Supabase.
- Worker: exclusão das novas URLs do cache e preservação do offline público.

Foi encontrado e corrigido durante o ensaio um header de preflight que não era encaminhado inicialmente; a suíte completa posterior passou. Testes de corpo/query utilizam um upstream HTTP de fixture, que devolve somente dados sintéticos; o endpoint FastAPI real não ecoa credenciais ou corpo.

### O que não foi validado em produção

Não houve deploy, uso de cookie autenticado nem criação de sessão Supabase. Falta confirmar o hostname real do Render, configurar manualmente `JDP_PROXY_UPSTREAM` server-only na Vercel e, sob autorização futura, testar:

1. Aplicação das regras Vercel e execução real da entrada Web Standard.
2. URL recebida após rewrite e remoção do parâmetro interno.
3. Preservação de método/corpo/headers/status na cadeia Vercel → Render.
4. Múltiplos Set-Cookie, Secure/HttpOnly/SameSite/host-only/expiração em navegadores reais.
5. Cache HIT/MISS/BYPASS nas rotas privadas, inclusive erros e redirects.
6. Chrome, Firefox, Safari/iOS e PWA instalada.
7. Cold start, timeouts, limites do plano e fluxo separado de mídia/upload.
8. Proteção do upstream e confiança em forwarding headers, se adotadas no B2.

Os testes locais inspecionam headers de cookies reais transferidos por HTTP, mas **não comprovam armazenamento/isolamento no navegador produtivo**. Não se deve habilitar sessão BFF com base apenas neste ensaio.

## Arquivos deste bloco e reversibilidade

Criados: `frontend/api/gateway.ts`, `frontend/transport/{proxy,viteProxy,proxy.test,localTransport.test}.ts`, `backend/app/api/v1/transport.py`, `backend/tests/test_transport.py` e este documento.

Modificados: `frontend/{vercel.json,vite.config.ts,tsconfig.node.json,eslint.config.js,.env.example}`, `frontend/pwa/serviceWorker.test.ts`, `backend/{app/main.py,app/core/config.py,.env.example}`. Nenhum arquivo de AuthProvider/AdminProvider, login, cadastro, recuperação, bootstrap, editor ou leitor foi alterado neste bloco; diferenças anteriores da branch foram preservadas.

Para reverter somente o B1: remover a regra/gateway e middleware Vite, restaurar o fallback SPA anterior, remover a inclusão do router de transporte/flags de diagnóstico e seus testes/configurações. A autenticação continua no transporte original, portanto a reversão não precisa invalidar usuários ou alterar schema.

## Pendências para B2

Confirmar domínios e validar o gateway em deploy experimental autorizado; decidir mídia/upload fora do limite da Function; definir proteção de upstream e origins; depois implementar armazenamento privado de sessões, cookie allowlist real, CSRF e revogação sob feature flag. A separação administrativa e a remoção dos tokens familiares do navegador permanecem requisitos dos blocos posteriores. **Não foi iniciado o B2**, não há migração nova, alteração de Supabase/Auth/Storage ou dados remotos, nem commit/push/deploy.
