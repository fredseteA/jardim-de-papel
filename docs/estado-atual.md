# Estado atual do trabalho

> Ponto de retomada entre conversas. Todo chat novo começa lendo este arquivo (regra em `AGENTS.md`).
> Atualize ao terminar cada entrega, ao parar no meio de uma tarefa ou quando um plano for aprovado.
> Mantenha curto: registre só o que não está no código nem no git. O histórico fica no git, não aqui.

**Última atualização:** 06/12/2026

## Onde estamos

- `main` tem LEI-14, LEI-07 (PR #6) e a fileira "Continuar lendo" (PR #7), todos mergeados.
- **Tarefa:** leitura premium, na branch `feature/leitura-premium`.
- **Plano aprovado em 06/12/2026:** fonte Andika no texto narrativo (Chewy continua nos títulos), entrega em 2 fases e gestos de deslizar.
- **Fase 1 (leitor imersivo): pronta e aguardando commit do usuário.**
  - Validação: typecheck ok, lint ok, 393 testes passando, build ok.
  - Capturas comparadas em 390×844, 844×390 e 1024×768.
- **Fase 1 aprovada pelo usuário em 06/12/2026.**
- **Fase 2 (capa/abertura): pronta e aguardando o commit do usuário.**
  - Arte maior (64% da altura no celular) com zoom lento.
  - Entrada em sequência da placa do título, das informações e do botão.
  - Faixa "Sobre o livro" com capítulos, cenas e minutos; mostra também a narração quando houver.
  - Sinopse na fonte de leitura.
  - Botão fixo embaixo no celular.
  - No tablet, a arte desfocada ilumina o fundo.
  - Transição de "abrir o livro" via View Transitions: o Chrome e o Edge animam, os outros navegadores navegam direto.
  - A opção "Reduzir movimentos" desliga tudo isso.

## Fase 1: o que foi entregue

- **Celular em pé:** a arte vai de borda a borda e ocupa pelo menos 56% da altura, preenchendo a moldura; artes mais largas perdem um pouco das laterais. Uma folha de papel sobreposta vai até o fim da tela, sem espaço vazio. Esse ajuste foi pedido pelo usuário: a imagem deve ter mais ênfase que o texto.
- **960px ou mais, e celular deitado:** livro aberto, com a arte na página esquerda, o texto na direita e a dobra no meio.
- **Barra de controles:**
  - barra superior e rodapé translúcidos, com o fundo desfocado;
  - progresso dividido por capítulo;
  - os controles se escondem depois de 5s parados, e um toque na página os traz de volta.
- **Movimento:**
  - a cena nova entra deslizando pelo lado para o qual a página virou;
  - zoom lento sobre a arte;
  - capitular no início de cada capítulo;
  - tudo isso respeita a opção de reduzir movimentos.
- **Virada de capítulo e fim:** tela cheia sobre a arte desfocada, com "Fim" no encerramento.
- **Ajustes:**
  - folha inferior com A−/A+, amostras de tema, alinhamento e contraste segmentados e um interruptor para reduzir movimentos;
  - o defeito do checkbox gigante foi corrigido;
  - tema e alinhamento agora chegam ao modo imersivo.
- **Gesto:** deslizar para o lado vira a página no modo imersivo.

## Pendências e riscos conhecidos

- A fileira "Continuar lendo" só mostra histórias entre as 18 carregadas pela Home.
- Ainda há acentos quebrados (Latin-1) em `frontend/src/features/search/SearchPanel.tsx` e `frontend/src/pages/CollectionsPage.tsx`.
- O teste `FamilyProfiles.test.tsx` ("cancelar a confirmação… devolve o foco") é intermitente.
- Herdadas do LEI-14: a 0008 é obrigatória em produção antes de ligar a flag de perfis; os testes de integração com Postgres local (19 pulados) não foram rodados.
- A fonte Andika vem do Google Fonts, como as outras fontes; sem rede, cai para Nunito ou para a fonte do sistema.

## Próximo passo

O usuário valida a Fase 2 e faz o commit das duas fases. Depois, abre o PR de `feature/leitura-premium`.

## Decisões em aberto

- Corrigir os acentos de `SearchPanel.tsx` e `CollectionsPage.tsx`.
