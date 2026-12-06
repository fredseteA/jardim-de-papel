# Estado atual do trabalho

> Ponto de retomada entre conversas. Todo chat novo começa lendo este arquivo (regra em `AGENTS.md`).
> Atualize ao terminar cada entrega, ao parar no meio de uma tarefa ou quando um plano for aprovado.
> Mantenha curto: registre só o que não está no código nem no git. O histórico fica no git, não aqui.

**Última atualização:** 06/12/2026

## Onde estamos

- **Branch:** `feature/continuar-lendo` (a partir da `main`, depois do merge do PR #6: LEI-14 e LEI-07).
- **Tarefa:** prateleira "Continuar lendo" na Home e progresso nos cards da Biblioteca. **Aprovada pelo usuário em 06/12/2026 ("fechado"), aguardando o commit e o PR.**
- As decisões abaixo foram tomadas por Claude e depois ajustadas e aprovadas pelo usuário.

## Continuar lendo

| Parte | Situação |
|---|---|
| Backend: `GET /reading-profiles/{id}/progress` (lista, até 50, mais recente primeiro) | Pronto (pytest: 246 ok, 19 pulados; estável em 5 rodadas). Sem migration. |
| Frontend: `summaries()` no store, `useProgressSummaries`, `ContinueReadingSection`, progresso no `StoryBookCard` | Pronto (vitest: 393 ok; typecheck, lint e build limpos). |
| Fileira no estilo streaming, a pedido do usuário: rolagem lateral, cards 16:9 com a imagem larga, barra na base e "faltam cerca de X min" | Pronta. Falta a validação visual. |
| Correção à parte: acentos quebrados (bytes Latin-1) nas mensagens de erro de `HomePage.tsx` e `LibraryPage.tsx` | Pronta. |

Decisões tomadas por Claude (revisar):
- a seção fica logo depois do carrossel da Home, com até 10 histórias não concluídas, numa fileira no estilo streaming (pedido do usuário), e some se estiver vazia;
- na fileira, o card usa o `hero_asset` (imagem larga) e, sem ele, a capa cortada no centro-alto; a barra é dourada sobre a imagem;
- as concluídas não entram na prateleira; nos cards aparecem com o selo "Concluída";
- "Descubra novas histórias" **não** mostra progresso (pedido do usuário: são coisas separadas); os cards da Biblioteca continuam mostrando (aceito pelo usuário em 06/12/2026);
- no celular, o card da fileira ocupa 60% da largura (pedido do usuário: estava grande demais); no tablet, 32%; no desktop, 16rem;
- o card continua levando à tela de abertura (coerente com a opção A do LEI-07);
- sem esqueleto de carregamento: a seção só aparece quando os dados chegam.

### Pendências e riscos conhecidos

- A seção só mostra histórias entre as 18 carregadas pela Home. Com um catálogo maior, uma história em andamento mais antiga pode não aparecer. Para resolver, a rota da lista teria de devolver título, capa e slug.
- Ainda há acentos quebrados (Latin-1) em `frontend/src/features/search/SearchPanel.tsx` e `frontend/src/pages/CollectionsPage.tsx`. Não foram corrigidos, por estarem fora desta tarefa.
- Validação visual: o usuário viu a primeira versão no celular e pediu cards menores e nenhum progresso em "Descubra". A versão ajustada ainda não foi vista.
- O teste "cancelar a confirmação não altera nada e devolve o foco" (`FamilyProfiles.test.tsx`), que já existia, falhou uma vez na suíte completa e passou nas outras rodadas. Ele é intermitente e não tem relação com esta tarefa.
- Herdadas do LEI-14: a 0008 é obrigatória em produção antes de ligar a flag de perfis; os testes de integração com Postgres local (19 pulados) não foram rodados.

## Próximo passo

Usuário commitar, enviar e abrir o PR de `feature/continuar-lendo`. Depois, sugestão: MID-01 (biblioteca de mídia no Supabase Storage privado), numa branch nova a partir da `main`.

## Decisões em aberto

- Corrigir também os acentos de `SearchPanel.tsx` e `CollectionsPage.tsx` (mudança mecânica e pequena)?
