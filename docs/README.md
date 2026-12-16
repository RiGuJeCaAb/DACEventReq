# Documentação

- Plano do trabalho e Fase 1: https://claude.ai/artifact/WtVshuZyhuQhJP9eHag37r
- Mockups do planeamento (canvas, 18 ecrãs, versão 3 de 08/12/2026): https://claude.ai/artifact/WsoWEDgdAX1cXqwkXuk5zo

Os links acima são privados (claude.ai). O passo a passo de construção e os testes de cada parte estão em
[`../construcao/README.md`](../construcao/README.md).

## Mockups e screenshots

Os mockups não vão ser refeitos. Ficam como o desenho da fase de planeamento, como pede o enunciado. No fim do projeto
tiram-se **screenshots reais da app publicada** para [`mockups/`](mockups/README.md) e para o relatório, e o relatório põe os
dois lado a lado para mostrar o que mudou entre o planeado e o construído.

## Decisões principais

**Planeamento (08/12/2026)**

- Nome da app: DACEventReq. Empresa: GesEventos S.A.
- Tema verde (madeira #2F6B4F / #1F4A36, terra #E9C27A, fundo #F6F4EF, água #24507A, fogo #9A3624 só para alertas).
- Perfil Cliente regista pedidos e vê o estado, não escreve dados: a app lê-os da ficha de pedido.
- Limite de 20 MB por ficheiro. Tipos aceites: PDF, imagens (JPG, PNG, GIF, TIFF, WEBP, HEIC, JXL), Office (DOC, DOCX,
  XLSX, RTF…), OpenDocument (ODT, ODS, ODP), TXT, CSV, MSG, EML.
- Ficheiros numa biblioteca SharePoint e metadados no Dataverse.
- XLSX lido pelo conector Excel Online (Business). Word/ODT/PDF/TXT/CSV/MSG/EML lidos por um endpoint no App Service,
  chamado com a ação HTTP. Fotos e digitalizações ficam para a equipa ler.

**Construção (09/12 a 16/12/2026)**

- Três perfis da app: Cliente, Funcionário e Gestor. As escritas passam sempre por fluxos do Power Automate, que leem o
  perfil na sessão guardada no Dataverse. As leituras são diretas.
- O testemunho de sessão fica numa coluna protegida por segurança de coluna, e não como resumo, porque o Power Automate não
  calcula hashes.
- Dois Gestores não gravam um por cima do outro: os fluxos de decisão recebem o estado que estava no ecrã e recusam se mudou.
- Ocupam um recurso as reservas Por validar, Confirmada e Em uso. O conflito procura-se ao registar e outra vez ao validar.
  Consumíveis ficam fora dos conflitos, com quantidade até ao stock.
- Valor estimado = horas × preço/hora das salas e equipamentos.
- Rejeitar e cancelar uma reserva pedem motivo, que vai no e-mail ao cliente e fica guardado na reserva.
- Códigos automáticos dos recursos: SL-, EQ- ou CN- seguido de 4 dígitos.
- A Disponibilidade mostra só os recursos livres no período.
- Interface responsiva: barra lateral a partir de 900 px, listas e detalhes que empilham no telemóvel, letra que acompanha a
  largura, raios concêntricos e contornos com transparência.
- Um pedido carregado pelo Cliente passa a reserva: decisão em aberto (proposta: a equipa confirma a leitura e cria a reserva
  pelo fluxo já testado).
- O NIF dos clientes não vai para o registo de atividade (RGPD).
