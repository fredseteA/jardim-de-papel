# Estado atual do trabalho

> Ponto de retomada entre conversas. Todo chat novo começa lendo este arquivo (regra em `AGENTS.md`).
> Atualize ao terminar cada entrega, ao parar no meio de uma tarefa ou quando um plano for aprovado.
> Mantenha curto: registre só o que não está no código nem no git. O histórico fica no git, não aqui.

**Última atualização:** 06/12/2026

## Onde estamos

- **Branch:** `feature/progresso-por-perfil` (a partir da `main`, depois do merge do PR #5, FAM-02).
- **Entregas prontas, aguardando os commits do usuário:** LEI-14 (backend e frontend) e LEI-07. Nada foi commitado ainda nesta branch.

## Entregas na branch

| Entrega | Situação |
|---|---|
| Docs: `AGENTS.md` e este arquivo | Pronta. Aguardando commit. |
| LEI-14 backend: rotas GET/PUT/DELETE e migration `0008_reading_progress_mode` | Pronta (pytest: 244 ok, 19 pulados). Aguardando commit. |
| LEI-14 frontend: `features/reading-progress/`, leitor e tela de abertura com o progresso do perfil | Pronta. Aguardando commit. |
| LEI-07: a tela de abertura mostra onde o leitor parou; texto de ajuda do perfil corrigido | Pronta (vitest: 382 ok; typecheck e lint limpos). Aguardando commit. |

Contrato e comportamento: `docs/family-profiles-foundation.md` (seção "Atualização LEI-14").

Decisões aprovadas em 06/12/2026:
- LEI-14: o progresso antigo do aparelho não é importado para os perfis;
- LEI-14: sem perfil escolhido, vale o progresso do aparelho;
- LEI-14: falha ao salvar não mostra aviso; a cópia local reenvia depois;
- LEI-07: opção A, a tela de abertura aparece sempre e mostra onde o leitor parou. Não há "ir direto para o leitor" a partir das listas.

### Pendências e riscos conhecidos

- A migration 0008 precisa estar aplicada em produção antes do merge do LEI-14 (`docs/production-release.md`).
- Os testes de integração com Postgres local (19 pulados) não foram rodados.
- Validação manual (06/12/2026): a tela de abertura mostrando "Você parou no capítulo 3 de 5 · 50%" foi conferida pelo usuário no celular. Ainda faltam: continuar abrindo na página certa, conferir a linha em `reading_progress` e a troca de perfil, e recomeçar apagando a linha.
- O usuário esperava ver a história em andamento na Home e na Biblioteca. Isso é a prateleira "Continuar lendo", fora do escopo atual; é candidata a próxima tarefa.
- O envio ao fechar a aba é feito "na medida do possível" (`keepalive` depois de `getSession`). O que não sair ali fica pendente e é reenviado na próxima abertura daquele aparelho.
- Ideia para um card futuro, fora do escopo: prateleira "Continuar lendo" na Home e o carrossel com "Continuar aventura". Precisa de uma rota de progresso do perfil em todas as histórias.

## Próximo passo

Usuário commitar as quatro entregas, validar manualmente e abrir o PR da branch. Depois, sugestão: MID-01 (biblioteca de mídia no Supabase Storage privado), o próximo P0 independente.

## Decisões em aberto

Nenhuma.
