# Backlog do Trello — Jardim de Papel

Exportado do quadro do Trello (https://trello.com/b/O4TAF4WC/jardim-de-papel) em 04/12/2026.
Status dos cards vem do documento mestre de 27/10/2026 e **não foi auditado contra o código**: confirme no código antes de assumir que algo está pronto.

## Em andamento (3)

- **[P0] FAM-02 — Perfis infantis associados ao responsável** — Criar, editar e selecionar perfis com separação de progresso.
- **[P1] LEI-04 — Salvar preferência retrato/paisagem por perfil** — Preferência respeitada em acessos posteriores e alterável nas configurações.
- **[P0] FAM-01 — Cadastro/login de responsáveis** — Responsável cria conta, autentica e recupera acesso; distinto do admin.

## Parcial — corrigir / validar (19)

- **[P0] LEI-05 — Leitor adaptado a retrato e paisagem**
- **[FRONTEND] Reformular layout do leitor imersivo — Separação entre texto e ilustração**
- **[P0] ADM-04 — Pré-visualização editorial antes da publicação** — Editor vê história completa em rascunho sem torná-la pública.
- **[P0] ADM-02 — Editor de capítulos, cenas, ordem e texto narrativo**
- **Permitir adicionar a cover e a capa da historia direto nos metadados tamvem**
- **[P0] ADM-05 — Publicação/despublicação segura e integridade**
- **[P0] ADM-09 — Testes automatizados e correção da suíte backend**
- **[P0] CAT-10 — Metadados de idade, duração e coleção**
- **[P0] INF-04 — Ambientes locais e hospedagem inicial**
- **[P0] LEI-01 — Leitor imersivo com cenas e texto**
- **[P0] LEI-02 — Leitor tradicional**
- **[P0] LEI-07 — Primeira abertura vs. retomar leitura**
- **[P0] LEI-14 — Persistência de progresso por perfil no servidor**
- **[P0] MID-01 — Biblioteca de mídia com upload Supabase Storage privado**
- **[P1] ADM-08 — Mensagens de erro, confirmação e estados vazios**
- **[P1] CAT-06 — Coleção Histórias de Fé e outras coleções clássicas**
- **[P1] CAT-09 — Destaques e histórias recomendadas na Home**
- **[P1] LEI-06 — Modo manual e modo automático de avanço**
- **[P1] LEI-08 — Navegador visual de cenas e capítulos**

## A fazer (60)

- **Baixar em cache do dispositivo o que esta sendo exibido na tela**
- **Criar Saturo**
- **[P1] CAT-04 — Coleção Folclore Brasileiro fiel às fontes tradicionais** — Criar coleção e material introdutório respeitoso para Saci, Curupira, Iara e Mula sem Cabeça.
- **[P0] ATI-06 — Permissões de acesso a PDFs** — Definir conteúdo grátis/assinante e impedir exposição indevida.
- **[P2] CAT-11 — Favoritos e lista de leitura** — Cada perfil mantém histórias salvas.
- **[P1] FAM-06 — Histórico e progresso visíveis aos responsáveis** — Mostrar histórias iniciadas/concluídas e tempo aproximado sem vigilância excessiva.
- **[P0] NEG-01 — Definir assinatura e conteúdo gratuito** — Validar preço-base de R$19,90/mês e regras de acesso sem cobrança surpresa.
- **[P0] ADM-03 — Corrigir erro Unexpected end of JSON input** — API/client tratam 204, corpo vazio e erros sem quebra de interface.
- **[P0] CAT-07 — Revisão editorial de textos e ilustrações** — Revisar fidelidade, linguagem, faixa etária, qualidade e fontes de cada história.
- **[P0] CAT-08 — Direitos autorais, domínio público e licenças** — Checklist jurídico por texto, tradução, edição, personagem e arte; Nárnia não é prioridade.
- **[P0] FAM-03 — Área exclusiva dos pais e proteção por PIN** — Criança não altera controles, assinatura ou dados sem autorização.
- **[P0] FAM-04 — Faixa etária e conteúdo recomendado** — Exibir e filtrar conteúdo apropriado à faixa definida pelos pais.
- **[P0] FAM-07 — Bloqueio de compras e links externos no perfil infantil** — Pagamentos e navegação externa exigem intervenção do responsável.
- **[P0] FAM-09 — Privacidade, consentimento e minimização de dados** — Fluxos e políticas adequados à LGPD e à proteção de crianças.
- **[P0] LEI-03 — Tela inicial sugerindo orientação horizontal** — Antes da leitura, sugerir paisagem com opção Continuar em pé.
- **[P0] LEI-10 — Legibilidade e quantidade adequada de texto** — Texto ajustável, contraste, rolagem sem corte e tamanho conforme faixa etária.
- **[P0] MID-02 — Resolver miniaturas de imagens privadas e URLs assinadas** — Miniaturas renderizam sem expor credenciais; expiração e renovação tratadas.
- **[P0] MID-03 — Entrega segura de imagens e áudio para histórias publicadas** — Leitor público acessa apenas mídias publicadas, sem acesso a rascunhos.
- **[P0] MID-04 — Desvincular mídia de cena/capa sem excluir arquivo** — Remover associação atualiza tela e mantém arquivo na biblioteca.
- **[P0] MID-05 — Exclusão segura de mídia não utilizada** — Confirmação; bloqueio com indicação de vínculos; banco e Storage consistentes.
- **[P0] MID-09 — Restringir NOVOS uploads a imagem e áudio** — Interface e backend rejeitam vídeos/GIFs; legados preservados até migração.
- **[P0] MID-10 — Compressão, variantes e carregamento progressivo** — Imagens WebP/AVIF otimizadas, tamanhos responsivos, lazy loading e cache.
- **[P0] NEG-02 — Integração de pagamentos e assinatura** — Assinar, renovar, verificar status, lidar com falhas e cancelar.
- **[P0] NEG-03 — Área de assinatura, cancelamento e suporte** — Responsável consulta plano, pagamentos e cancela sem obstáculos indevidos.
- **[P0] NEG-04 — Termos, privacidade e conformidade LGPD** — Políticas claras, direitos de titulares, exclusão de dados e proteção infantil.
- **[P0] NEG-06 — Teste piloto com famílias e validação de demanda** — Entrevistas, lista de espera e testes reais com feedback documentado.
- **[P0] NEG-07 — Controle de custos de Supabase, Render e tráfego** — Orçamento, alertas, cache e projeção por famílias ativas.
- **[P0] NEG-08 — Acessibilidade, desempenho e segurança** — Auditoria mobile, leitores de tela, contraste, auth, autorização e performance.
- **[P0] NEG-09 — Backups, logs, monitoramento e incidentes** — Backup/restauração testados, alertas e processo de recuperação.
- **[P0] NEG-10 — Publicação e validação de produção** — Ambiente de produção seguro, migrações controladas, smoke tests e rollback.
- **[P0] PWA-01 — Manifesto, ícones e modo standalone** — App instalável em navegadores compatíveis, com identidade visual correta.
- **[P0] PWA-02 — Service worker e cache controlado** — Assets essenciais em cache, sem vazar dados privados entre perfis.
- **[P0] PWA-06 — Testes reais Android/iOS/tablet** — Instalação, login, leitor e mídia testados em dispositivos reais.
- **[P1] ADM-06 — CRUD de coleções e ordenação editorial** — Criar/editar/ordenar coleções, capa, descrição, status e histórias associadas.
- **[P1] ADM-07 — Gerenciar PDFs e metadados das atividades** — Upload, prévia, substituição, vínculos e publicação por história.
- **[P1] ATI-01 — Atividades vinculadas a cada história** — A história apresenta materiais próprios quando cadastrados.
- **[P1] ATI-02 — PDFs para baixar e imprimir** — Arquivo acessível ao responsável, tamanho A4 e impressão legível.
- **[P2] ATI-07 — Biblioteca geral de atividades** — Navegar por tema, idade e história de origem.
- **[P1] ATI-03 — Desenhos para colorir** — Pelo menos um PDF de colorir para histórias prioritárias.
- **[P1] ATI-04 — Brincadeiras e desafios educativos simples** — Atividades coerentes com narrativa e faixa etária, sem depender de tela.
- **[P1] ATI-05 — Gestão de arquivos e versões no admin** — Substituir/ocultar PDF sem quebrar referências de histórias.
- **[P1] CAT-05 — História de Sítio do Picapau Amarelo — direitos a verificar** — Pesquisar situação jurídica de obra, edição, texto e ilustrações antes de adaptar.
- **[P1] FAM-05 — Limites de tempo e lembretes de pausa** — Responsável define limites e criança vê avisos acolhedores.
- **[P1] FAM-08 — Preferências de leitura por criança** — Salvar narração, orientação, tamanho de texto e modo de leitura.
- **[P1] FAM-10 — Engajamento positivo e leitura em família** — Sugestões de leitura conjunta sem anúncios, pressão ou streaks obrigatórios.
- **[P1] LEI-11 — Transições sutis em CSS sem vídeo** — Movimentos suaves, sem arquivos animados, respeitando movimento reduzido.
- **[P1] LEI-12 — Narração opcional e controle de reprodução** — Play/pause, avanço e estados de carregamento; não depende de música.
- **[P1] LEI-15 — Tela de conclusão e convite para outra história** — Finalização acolhedora, sem mecanismos de engajamento compulsivo.
- **[P1] MID-06 — Visualizador de imagens com zoom e prévia de áudio** — Abrir mídia ampliada e fechar por botão/Escape; áudio reproduz com controles.
- **[P1] MID-07 — Biblioteca agrupada por história/capítulo/cena** — Filtros e seção sem vínculo; arquivos compartilhados sem duplicação.
- **[P1] MID-08 — Upload contextual no editor de cenas** — Enviar imagem/áudio sem sair da cena e associar com ação explícita.
- **[P1] MID-11 — Organizar narração, música e efeitos por cena** — Campos opcionais de áudio, reprodução segura e controles independentes.
- **[P1] MID-12 — Descontinuar elementos visuais e textos sobre vídeos/GIFs** — Admin e telas não oferecem novos vídeos/GIFs; sem apagar arquivos existentes.
- **[P1] NEG-05 — Métricas de produto e custos sem rastreamento invasivo** — Medir ativação, conclusão, retenção e custos de mídia de modo agregado.
- **[P1] PWA-03 — Convite contextual para instalação** — Oferecer instalar quando suportado, sem forçar ou mostrar repetidamente.
- **[P1] PWA-04 — Instruções de instalação no iPhone/iPad** — Passos adequados quando o prompt nativo não estiver disponível.
- **[P1] PWA-05 — Atualizações, offline e recuperação de falhas** — Nova versão atualiza com segurança; estados de rede claros.
- **[P2] ADM-10 — Auditoria de alterações editoriais** — Registrar autor, data e operação para alterações importantes.
- **[P2] LEI-13 — Música ambiente opcional e volume separado** — Trilha não interfere na narração e pode ser desligada.
- **[P2] LEI-16 — Modo offline de histórias selecionadas** — Conteúdo previamente baixado funciona offline com limites claros.

## Concluído (11)

- **[P1] LEI-09 — Barra inferior compacta e painel de configurações**
- **[P0] ADM-01 — Lista e CRUD de metadados de histórias**
- **[P0] CAT-01 — Homepage, cards, Biblioteca e busca de histórias**
- **[P0] CAT-02 — Página de abertura StoryOpening**
- **[P0] CAT-03 — Chapeuzinho Vermelho cadastrada e publicada**
- **[P0] INF-01 — Backend FastAPI, PostgreSQL e migrações iniciais**
- **[P0] INF-02 — Supabase Auth e acesso administrativo por papel**
- **[P0] INF-03 — Bucket privado editorial-media criado**
- **[P0] VIS-01 — Identidade visual Jardim de Papel, logotipo e linguagem editorial**
- **[P0] VIS-02 — Header, Hero e seção Nossas Coleções na Home**
- **[P1] VIS-03 — Refatoração de CSS e organização do frontend**
