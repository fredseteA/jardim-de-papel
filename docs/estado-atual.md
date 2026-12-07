# Estado atual do trabalho

> Ponto de retomada entre conversas. Todo chat novo começa lendo este arquivo (regra em `AGENTS.md`).
> Atualize ao terminar cada entrega, ao parar no meio de uma tarefa ou quando um plano for aprovado.
> Mantenha curto: registre só o que não está no código nem no git. O histórico fica no git, não aqui.

**Última atualização:** 06/12/2026

## Onde estamos

- `main` tem LEI-14, LEI-07, a fileira "Continuar lendo" e a leitura premium (leitor imersivo e capa). O PR da leitura premium foi fechado em 06/12/2026.
- Branch atual: `feature/nome-da-proxima-tarefa`. É um nome de exemplo; sugerido renomear para `feature/acentos-e-continuar-lendo`.
- **Três entregas prontas, aguardando os commits do usuário:**
  1. Acentos quebrados (Latin-1) corrigidos em `SearchPanel.tsx` e `CollectionsPage.tsx`.
  2. A fileira "Continuar lendo" mostra também histórias em andamento de fora das 18 que a Home carrega:
     - `GET /api/v1/stories` aceita um filtro opcional `ids` (até 20);
     - o hook `useContinueReadingBooks` busca numa única chamada só as histórias que faltam;
     - se essa chamada falhar, a fileira mostra o que já tem, sem mensagem de erro.
  3. Teste intermitente de perfis estabilizado.
     - Causa real: ao cancelar a confirmação de senha, o foco voltava para um botão ainda desabilitado e se perdia.
     - Correção: o `ParentalConfirmDialog` devolve o foco no quadro seguinte, só se o botão estiver habilitado e nada mais tiver recebido o foco.
     - Um teste novo reproduz o defeito: falha no código antigo e passa com a correção. O arquivo passou em 50 execuções seguidas.
- Validação: backend com 247 testes passando; frontend com 398 testes passando, typecheck e lint limpos.

## Pendências e riscos conhecidos

- Herdadas do LEI-14: a 0008 é obrigatória em produção antes de ligar a flag de perfis; os testes de integração com Postgres local (19 pulados) não foram rodados.
- A fonte Andika vem do Google Fonts, como as outras fontes; sem rede, cai para Nunito ou para a fonte do sistema.
- O banco local tem só 1 história publicada, então não dá para testar no navegador a Home com mais de 18 histórias.

## Próximo passo

O usuário faz os 3 commits e o push. Depois cria uma branch nova a partir da `main` atualizada, focada em **otimização do frontend, visual e de performance** (pedido do usuário em 06/12/2026). Começar pelo diagnóstico, que inclui:
- medir o tamanho do bundle: o JS principal tem cerca de 854 kB, e o build avisa de chunk maior que 500 kB;
- avaliar o code splitting por rota;
- avaliar o carregamento das fontes do Google Fonts;
- avaliar o peso das imagens.

Com o diagnóstico, propor um plano para aprovação antes de implementar.

## Decisões em aberto

- Nenhuma.
