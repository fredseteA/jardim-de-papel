# Perfil do responsável — redesign

## Composição e rotas

`/perfil` usa o cartão verde-sálvia da referência como ponto de partida: avatar padrão, saudação, nome completo, e-mail e edição. A sequência é identidade, família, biblioteca, conta/preferências, ajuda e logout. Mantém fundo creme, fonte decorativa nos títulos, Nunito já disponível no projeto nos textos funcionais, logo e navegação inferior compartilhada também no desktop. A antiga decoração grande do Perfil foi retirada dessa página para priorizar a interface e a legibilidade. Nenhum asset foi removido.

`/perfil/informacoes` é a subpágina dedicada, com retorno ao Perfil, avatar, nome completo, e-mail e data de criação retornada pelo Supabase, quando válida. Desde o Bloco 2.2, não divide o nome em campos presumidos nem apresenta selo de verificação automática. O e-mail é somente leitura. IDs, papel interno e tokens não aparecem na interface.

## Edição e persistência

O editor apresenta Nome completo, valida obrigatoriedade, caracteres de controle e limite de 80 caracteres; erros de campo usam `aria-invalid` e `aria-describedby`. O endpoint existente `PATCH /api/v1/account/me` continua salvando exclusivamente o `display_name` da identidade autenticada. Backend e schema não foram alterados nesta etapa.

Não existe separação de nomes no banco atual. **Não é possível deduzir inequivocamente nomes próprios compostos a partir de um único texto.** Por isso, o Bloco 2.2 retirou a divisão sugerida anteriormente e preserva o nome inteiro na edição. O cadastro continua concatenando os campos iniciais, sem novas colunas ou migrations.

O formulário conserva a entrada em caso de erro, bloqueia envios repetidos, confirma sucesso e atualiza o nome global. Cancelar alterações efetivas ou sair por links da aplicação exige confirmar o descarte. Recarregar/fechar a página usa o aviso nativo de alterações não salvas. Durante salvamento, o aviso impede abandonar a operação. O diálogo controla foco e permite Escape para continuar editando.

## Dados reais e FAM-02

- Nome: PostgreSQL, via AuthProvider existente.
- E-mail/status/data de criação: `getUser()` validado pelo Supabase para o mesmo subject. O hook cancela resultados obsoletos e oferece retry.
- Segurança: link para `/esqueci-senha`, preservando o fluxo existente.
- Preferências de texto, contraste e movimento: funções reais `readReaderSettings`/`writeReaderSettings`, compartilhadas com o leitor; explicitamente preferências deste dispositivo.
- Indicadores de iniciadas/favoritas/concluídas: não renderizados até haver dados válidos. A seção de biblioteca comunica a disponibilidade futura uma única vez. Não se substitui por zero fictício nem se lê a atividade local de visitante como se fosse familiar.
- Continuar lendo, favoritas e histórico: sem cartões desabilitados ou botões falsos. A Biblioteca pública permanece acessível por uma ação real em uma seção compacta.
- Minha família: preparação visual para gerenciar/adicionar/trocar perfis, sem criar crianças, avatares ou funcionalidades FAM-02.

Visitante, restauração, conta pendente e conta pronta continuam distintos. Logout e troca de conta mantêm a infraestrutura de isolamento. Não são usados nomes ou favoritos legados do localStorage como dados do responsável.

## Arquivos criados

- `frontend/src/features/auth/useAccountIdentity.ts`: identidade atual compartilhada entre Perfil e subpágina.
- `frontend/src/features/auth/accountNames.ts`: adaptação explícita do nome completo.
- `frontend/src/features/auth/AccountDiscardGuard.tsx`: bloqueio de navegação e confirmação de descarte.
- `frontend/tests/visual/profile.html` e `profile.tsx`: fixture de teste visual isolada, identificada como demonstração; grava apenas estado em memória e não faz escritas remotas. Não integra o bundle de produção.
- Este documento.

## Arquivos modificados

- `frontend/src/pages/ProfilePage.tsx` e `ProfilePage.module.css`: redesign e preferências reais.
- `frontend/src/features/auth/AccountInformation.tsx` e `AccountInformation.module.css`: visualizador/editor dedicado.
- `frontend/src/features/auth/FamilyAuthForm.tsx`: suporte reutilizável a erros acessíveis por campo.
- `frontend/src/features/auth/familyAuth.ts`: data de criação opcional da identidade validada.
- `frontend/src/app/router.tsx`: rota dedicada.
- `frontend/src/components/layout/BottomNavigation.tsx`: aba Perfil ativa também em subpáginas.
- Testes de `AccountInformation` e `ProfilePage` atualizados e ampliados.

## Verificação visual e comportamento

Capturas reais do navegador em `artifacts/profile-redesign/`: `profile-mobile.png`, `profile-desktop.png` e `editor-mobile.png`. Revisão com fixture identificada, nas larguras 360, 390, 430, 768 e 1440 px. Sem overflow horizontal detectado. Navegação para informações, edição, salvamento simulado, cancelamento e bloqueio de saída foram verificados no navegador. Essa revisão visual não representa alteração de uma conta real.

Testes automatizados cobrem validações, falha sem perder texto, duplo envio, cancelamento, descarte antes de navegar, estados de visitante/pendência, logout, troca de identidade, indicadores indisponíveis e preferências compartilhadas com o leitor. O teste de navegação usa um adaptador isolado entre `Request` nativo do Node e `AbortSignal` do jsdom; a navegação real foi conferida no navegador.

Nenhuma alteração remota de banco, Storage, configuração Supabase, história ou mídia foi executada. Não houve commit, push ou deploy.

Resultados finais: **233 testes frontend aprovados em 38 arquivos**; **115 backend aprovados e 2 ignorados** por exigirem PostgreSQL de testes local. TypeScript, lint e build aprovados. Permanecem os avisos preexistentes de tamanho do bundle e depreciação TestClient/HTTPX.

## Bloco 2.1 — refinamento visual

`features/profile/ProfileFrame` desacopla a apresentação das páginas de autenticação. `ProfileSections` contém o cartão de identidade e as seções familiar e de biblioteca; não busca nem cria atividade ou perfis. Os grupos passam a ter a mesma largura, com container máximo de 52rem. As legendas da navegação compartilhada usam Nunito de 12px e contraste maior, mantendo a cápsula fixa. `AppShell` usa a política desktop existente de Coleções também nas rotas `/perfil` e `/perfil/informacoes`, sem duplicar navegações.

O clipping horizontal do shell limita as folhagens às bordas somente nas rotas de perfil; o mínimo global de 320px é flexibilizado apenas quando o ProfileFrame está presente, para acomodar barras de rolagem em viewports pequenas. O foco das linhas agrupadas é desenhado para dentro, sem ser cortado pelos cantos arredondados.

As pendências de nomes compostos e salvamento durante renovação foram tratadas no Bloco 2.2; detalhes em [family-account-information.md](family-account-information.md). A verificação parental e o isolamento da atividade por perfil continuam planejados para os blocos familiares seguintes; não foram improvisados nestas etapas.

A fixture continua identificada como demonstração e agora utiliza o AppShell real. Parâmetros `long`, `guest`, `pending`, `loading`, `logout-error` e `info` permitem revisar estados sem usuários reais nem escritas remotas. Os números de testes na seção anterior são históricos, da implementação anterior.

Validação do Bloco 2.1: 240 testes frontend aprovados em 39 arquivos; TypeScript, lint e build aprovados. Permanece o aviso preexistente de bundle acima de 500kB. Inspeção renderizada da fixture nas larguras 320, 360, 390, 430, 768, 1024 e 1440px, além de reflow em 720px (largura CSS equivalente a uma janela de 1440px com zoom de 200%). O zoom nativo de 200% não foi validado pelo navegador automatizado. Foram conferidos ausência de overflow horizontal, nome/e-mail longos, rolagem até o logout, navegação desktop, edição/salvamento em memória e expansão de preferências com Enter e foco visível. Visitante, carregamento, conta pendente e falha de logout foram revisados sem escritas remotas. Backend, autenticação, conteúdo editorial e leitor não foram modificados neste bloco.
