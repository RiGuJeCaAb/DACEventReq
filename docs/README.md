# Documentação

- Plano do trabalho e Fase 1: https://claude.ai/artifact/WtVshuZyhuQhJP9eHag37r
- Mockups do planeamento (canvas, 18 ecrãs, versão 3 de 08/12/2026): https://claude.ai/artifact/WsoWEDgdAX1cXqwkXuk5zo

Os links acima são privados (claude.ai). O passo a passo de construção e os testes de cada parte estão em
[`../construcao/README.md`](../construcao/README.md).

## Mockups e capturas de ecrã

Os mockups não vão ser refeitos. Ficam como o desenho da fase de planeamento, como pede o enunciado. As 25 **capturas de ecrã
reais da app publicada** foram tiradas a 28/12/2026. Destas, 22 estão nos manuais, e cinco das 22 estão também no relatório, que
compara o planeado com o construído. Falta juntar a [`mockups/`](mockups/README.md) as 25 capturas e os mockups em PDF.

## Decisões principais

**Planeamento (08/12/2026)**

- Nome da app: DACEventReq. Empresa: GesEventos S.A.
- Tema verde (madeira #2F6B4F / #1F4A36, terra #E9C27A, fundo #F6F4EF, água #24507A, fogo #9A3623 só para alertas).
- Perfil Cliente regista pedidos e vê o estado. A app lê os dados da ficha de pedido (desde 18/12 o Cliente também os pode
  preencher num formulário da app).
- Limite de 20 MB por ficheiro. Tipos aceites: PDF, imagens (JPG, PNG, GIF, TIFF, WEBP, HEIC, JXL), Office (DOC, DOCX,
  XLSX, RTF…), OpenDocument (ODT, ODS, ODP), TXT, CSV, MSG, EML.
- Ficheiros numa biblioteca SharePoint e metadados no Dataverse.
- XLSX lido pelo conector Excel Online (Business). Word/ODT/PDF/TXT/CSV/MSG/EML lidos por um endpoint no App Service,
  chamado com a ação HTTP. Fotos e digitalizações ficam para a equipa ler. (Na construção o XLSX e o ODS passaram a ser lidos
  pelo mesmo endpoint, e o conector Excel só mantém a lista de recursos da ficha em branco.)

**Construção (09/12 a 16/12/2026)**

- Três perfis da app: Cliente, Funcionário e Gestor. As escritas passam sempre por fluxos do Power Automate, que leem o
  perfil na sessão guardada no Dataverse. Os de criar conta, entrar e recuperar a palavra-passe servem quem ainda não tem
  sessão, e por isso têm controlos próprios. As leituras são diretas.
- O testemunho de sessão fica numa coluna protegida por segurança de coluna, e não como resumo, porque o Power Automate não
  calcula hashes.
- Dois Gestores não gravam um por cima do outro: os fluxos de decisão recebem o estado que estava no ecrã e recusam se mudou.
  O Power Automate não tem gravação condicional atómica, por isso fica uma janela curta entre a leitura e a gravação, que
  o relatório refere.
- Ocupam um recurso as reservas Por validar, Confirmada e Em uso. O conflito procura-se ao registar e outra vez ao validar.
  Dois registos ao mesmo segundo para o mesmo recurso podem passar os dois a verificação. Nesse caso nenhum chega a
  Confirmada, porque a validação volta a procurar conflitos contra as outras reservas ativas: o Gestor tem de rejeitar ou
  cancelar uma delas. Este limite também entra no relatório.
  Consumíveis ficam fora dos conflitos, com quantidade até ao stock.
- Valor estimado = horas × preço/hora das salas e equipamentos (desde 22/12 soma também os consumíveis, ao preço por unidade).
- Rejeitar e cancelar uma reserva pedem motivo, que vai no e-mail ao cliente e fica guardado na reserva.
- Códigos automáticos dos recursos: SL-, EQ- ou CN- seguido de 4 dígitos.
- A Disponibilidade mostra só os recursos livres no período.
- Interface responsiva: barra lateral a partir de 900 px, listas e detalhes que empilham no telemóvel, letra que acompanha a
  largura, raios concêntricos e contornos com transparência.
- Um pedido carregado pelo Cliente passa a reserva quando a equipa confirma a leitura e cria a reserva pelo fluxo já testado
  (decidido a 18/12).
- O NIF dos clientes não vai para o registo de atividade (RGPD).

**Construção (18/12 a 23/12/2026)**

- Sessão de 2 horas (eram 8) e bloqueio de 5 minutos após 5 falhas (eram 15).
- O stock dos consumíveis desconta-se na saída, e não ao criar a reserva. As sobras voltam ao stock na devolução.
- Os alertas calculam-se na hora, sem tabela própria. O Gestor recebe um resumo por e-mail às 8h e um aviso quando um
  consumível fica abaixo do mínimo.
- PDF da requisição e da fatura sem Encodian: HTML no OneDrive, convertido para PDF e guardado no SharePoint.
- Fatura com IVA de 23 %: salas e equipamentos à hora, consumíveis por unidade gasta. A fatura preparada pelo Funcionário só
  fica emitida depois de o Gestor a validar. É um documento de apoio: a fatura legal sai do ERP.
- Rótulos da app curtos e diretos.

**Correções (24/12/2026)**

- Numa reserva criada a partir de um pedido só o cliente fica preso. Os recursos podem juntar-se e trocar-se.
- As estatísticas passaram a sete gráficos de tipos diferentes, com menos verde. O Power BI dentro da app ficou de fora, porque
  quem o vê precisa de licença paga e de acesso próprio ao painel.
- O contorno de 1 px dos botões sai da caixa do controlo: os contentores levam sempre margem interior, senão cortam-no.
