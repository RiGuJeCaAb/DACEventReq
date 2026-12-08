# Documentação

- Plano do trabalho: https://claude.ai/artifact/WtVshuZyhuQhJP9eHag37r
- Mockups (canvas, 18 ecrãs): https://claude.ai/artifact/WsoWEDgdAX1cXqwkXuk5zo

Os links acima são privados (claude.ai). Para ficarem guardados aqui, exporta-os em PDF/PNG para `docs/mockups/`.

## Decisões principais (08/12/2026)

- Nome da app: DACEventReq. Empresa: GesEventos S.A.
- Tema verde (madeira #2F6B4F / #1F4A36, terra #E9C27A, fundo #F6F4EF, água #24507A, fogo #9A3624 só para alertas).
- Perfil Cliente regista pedidos e vê o estado, não escreve dados: a app lê-os da ficha de pedido.
- Limite de 20 MB por ficheiro. Tipos aceites: PDF, imagens (JPG, PNG, GIF, TIFF, WEBP, HEIC, JXL), Office (DOC, DOCX, XLSX, RTF…), OpenDocument (ODT, ODS, ODP), TXT, CSV, MSG, EML.
- XLSX lido pelo conector Excel Online (Business). Word/ODT/PDF/TXT/CSV/MSG/EML lidos por endpoint no App Service via ação HTTP. Fotos e digitalizações ficam para o gestor.
