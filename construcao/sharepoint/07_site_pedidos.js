// DACEventReq · Pedidos do cliente · 07 · Site SharePoint, bibliotecas Pedidos e Modelos, pastas de estado e fichas em branco.
//
// Corre na consola do navegador (F12 › Consola) numa página do SharePoint do teu tenant (https://<tenant>.sharepoint.com),
// com a tua conta. Não é o endereço da organização do Dataverse: o SharePoint só aceita estes pedidos a partir dele próprio.
// Não pede nem guarda palavras-passe nem chaves.
//
// Idempotente: o que já existe (por exemplo o que criaste na prova de conceito) fica como está, e o script diz «já existe».
// Cria só o que falta:
//   · o site de comunicação «GesEventos DACEventReq» (não cria um grupo do Microsoft 365, ao contrário do site de equipa);
//   · a biblioteca de documentos Pedidos;
//   · as pastas de estado 01-Recebidos, 02-EmValidacao, 03-Confirmados e 09-Rejeitados;
//   · a biblioteca Modelos, com a ficha de pedido em branco em 4 formatos (XLSX, DOCX, ODT e PDF), que o Cliente descarrega
//     na app. Os ficheiros vão dentro deste script (Base64, iguais aos de construcao/sharepoint/modelos/): uma ficha que já lá
//     esteja é substituída pela do script, para ficarem sempre iguais às do repositório.
// As subpastas por cliente, ano e mês são criadas pelo fluxo EvReq_Pedido_Enviar quando chega o primeiro ficheiro.
//
// Não partilhes o site nem a biblioteca Pedidos com mais ninguém. Os fluxos gravam com a tua ligação ao SharePoint e quem usa a
// app nunca recebe permissões diretas nos ficheiros (plano, secção 8). A biblioteca Modelos só tem fichas em branco: a app
// abre-as com a conta Microsoft de quem a usa (neste trabalho, tu e o professor, que já têm acesso ao site).
//
// Referências: Microsoft Learn, «Manage modern SharePoint sites using REST» (SPSiteManager/create e /status) e «Working with
// lists and list items with REST» / «Working with folders and files with REST» (listas e pastas).

{ // bloco: as declarações ficam só aqui dentro, por isso podes colar o script outra vez no mesmo separador sem F5
// Se na prova de conceito deste outro endereço ao site, muda só esta linha (o caminho depois do domínio).
const SITE_CAMINHO = '/sites/GesEventosDACEventReq';
const TITULO = 'GesEventos DACEventReq';
const BIBLIOTECA = 'Pedidos';
const MODELOS_BIBLIOTECA = 'Modelos';
const PASTAS = ['01-Recebidos', '02-EmValidacao', '03-Confirmados', '09-Rejeitados'];
const LCID = 2070; // português (Portugal)
const MODELO_EM_BRANCO = 'f6cc5403-0d63-442e-96c0-285923709ffc'; // desenho «Blank» dos sites de comunicação

const anfitriao = location.hostname;
if (!/^[a-z0-9-]+\.sharepoint\.com$/i.test(anfitriao) || /-(admin|my)\.sharepoint\.com$/i.test(anfitriao)) {
  throw new Error('Abre primeiro uma página do SharePoint do teu tenant (https://<tenant>.sharepoint.com, sem -admin nem -my) e cola o script na consola dessa página.');
}
const ORIGEM = location.origin;
const SITE = ORIGEM + SITE_CAMINHO;
const log = [];
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
const LEVE = { Accept: 'application/json;odata=nometadata' };
const VERBOSO = { Accept: 'application/json;odata=verbose', 'Content-Type': 'application/json;odata=verbose' };

async function pedido(metodo, url, cabecalhos, corpo) {
  const r = await fetch(url, { method: metodo, headers: cabecalhos, body: corpo ? JSON.stringify(corpo) : undefined, credentials: 'same-origin' });
  const t = await r.text();
  return { ok: r.ok, status: r.status, texto: t, json: () => (t ? JSON.parse(t) : {}) };
}
async function exigir(metodo, url, cabecalhos, corpo) {
  const r = await pedido(metodo, url, cabecalhos, corpo);
  if (!r.ok) throw new Error(`${metodo} ${url.replace(ORIGEM, '')} ${r.status} ${r.texto.slice(0, 500)}`);
  return r.json();
}
// Os pedidos que escrevem no SharePoint levam o resumo do formulário (X-RequestDigest) do site onde escrevem
async function resumo(base) {
  const r = await exigir('POST', base + '/_api/contextinfo', LEVE);
  return r.FormDigestValue;
}
const estadoSite = async () => (await exigir('GET', `${ORIGEM}/_api/SPSiteManager/status?url='${encodeURIComponent(SITE)}'`, { Accept: 'application/json;odata.metadata=none', 'OData-Version': '4.0' }));

// 1 · Site ----------------------------------------------------------------------------------------------------------------
// SiteStatus: 0 não existe, 1 a criar, 2 pronto, 3 erro, 4 já existe com esse endereço
let st = await estadoSite();
if (st.SiteStatus === 0) {
  const digest = await resumo(ORIGEM);
  st = await exigir('POST', `${ORIGEM}/_api/SPSiteManager/create`, { Accept: 'application/json;odata.metadata=none', 'Content-Type': 'application/json', 'OData-Version': '4.0', 'X-RequestDigest': digest }, {
    request: { Title: TITULO, Url: SITE, Lcid: LCID, ShareByEmailEnabled: false, Description: 'Ficheiros dos pedidos da app DACEventReq (GesEventos S.A.). Só os fluxos da app escrevem aqui.', WebTemplate: 'SITEPAGEPUBLISHING#0', SiteDesignId: MODELO_EM_BRANCO },
  });
  log.push('site pedido ' + SITE);
} else log.push(`site já existe ${SITE} (estado ${st.SiteStatus})`);
// A criação pode demorar uns minutos: espera até 5 minutos que fique pronto
for (let i = 0; st.SiteStatus === 1 && i < 30; i++) {
  console.log(`O SharePoint ainda está a criar o site (${(i + 1) * 10} s)…`);
  await pausa(10000);
  st = await estadoSite();
}
if (st.SiteStatus === 1) throw new Error('O site ainda não ficou pronto ao fim de 5 minutos. Espera mais um pouco e corre o script outra vez (não cria outro).');
if (st.SiteStatus === 3) throw new Error('O SharePoint diz que houve um erro a criar o site. Vê em https://' + anfitriao + ' › Sites, ou cria o site à mão (Criar site › Site de comunicação, nome ' + TITULO + ') e corre o script outra vez.');
if (st.SiteStatus !== 2 && st.SiteStatus !== 4) throw new Error('Estado do site inesperado: ' + JSON.stringify(st));
// Confirma que consegues abrir o site (um endereço ocupado por outro site onde não tens acesso dá 401 ou 403 aqui)
const web = await pedido('GET', SITE + '/_api/web?$select=Title,ServerRelativeUrl', LEVE);
if (!web.ok) throw new Error(`O endereço ${SITE} existe mas não consegues abri-lo (${web.status}). Se é de outro site, muda SITE_CAMINHO no topo do script.`);
log.push('site aberto: ' + web.json().Title);

// 2 · Bibliotecas ------------------------------------------------------------------------------------------------------
const digestSite = await resumo(SITE);
async function biblioteca(titulo, descricao) {
  const lib = await pedido('GET', `${SITE}/_api/web/lists/GetByTitle('${titulo}')?$select=Id,BaseTemplate,RootFolder/ServerRelativeUrl&$expand=RootFolder`, LEVE);
  let raiz;
  if (lib.ok) {
    const l = lib.json();
    if (l.BaseTemplate !== 101) throw new Error(`Já existe uma lista «${titulo}» no site, mas não é uma biblioteca de documentos.`);
    raiz = l.RootFolder.ServerRelativeUrl;
    log.push('biblioteca já existe ' + raiz);
  } else if (lib.status === 404) {
    const nova = await exigir('POST', SITE + '/_api/web/lists', { ...VERBOSO, 'X-RequestDigest': digestSite }, {
      __metadata: { type: 'SP.List' }, AllowContentTypes: true, BaseTemplate: 101, ContentTypesEnabled: false, Title: titulo, Description: descricao,
    });
    raiz = (await exigir('GET', `${SITE}/_api/web/lists(guid'${nova.d.Id}')/RootFolder?$select=ServerRelativeUrl`, LEVE)).ServerRelativeUrl;
    log.push('biblioteca criada ' + raiz);
  } else throw new Error(`GET da biblioteca ${titulo} ${lib.status} ${lib.texto.slice(0, 300)}`);
  if (!raiz.endsWith('/' + titulo)) throw new Error(`A biblioteca ficou no endereço ${raiz} em vez de …/${titulo}. A app e os fluxos usam /${titulo}: muda-lhe o nome ou fala comigo.`);
  return raiz;
}
const raizLib = await biblioteca(BIBLIOTECA, 'Ficheiros dos pedidos dos clientes, por estado (01, 02, 03, 09), cliente, ano e mês.');

// 3 · Pastas de estado -----------------------------------------------------------------------------------------------------
for (const p of PASTAS) {
  const caminho = `${raizLib}/${p}`;
  const ex = await pedido('GET', `${SITE}/_api/web/GetFolderByServerRelativePath(decodedurl='${encodeURIComponent(caminho)}')?$select=Exists`, LEVE);
  if (ex.ok && ex.json().Exists) { log.push('pasta já existe ' + p); continue; }
  await exigir('POST', SITE + '/_api/web/folders', { ...VERBOSO, 'X-RequestDigest': digestSite }, { __metadata: { type: 'SP.Folder' }, ServerRelativeUrl: caminho });
  log.push('pasta criada ' + p);
}

// 4 · Biblioteca Modelos e fichas em branco ---------------------------------------------------------------------------------
// Gerado a partir de construcao/sharepoint/modelos/ (o teste test_modelos_iguais_ao_repositorio confirma que são iguais)
const MODELOS = [
  ['Ficha_pedido_GesEventos.xlsx', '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'],
  ['Ficha_pedido_GesEventos.docx', 'UEsDBBQAAAgIAAAAIQB5bjPX7AAAAK0BAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbH2Qy07DMBBFf8XyFsUOLBBCcbrgsQQW5QMse5JYtWcsjxvSv0dpSxeosL6Pc3W7zZKimKFwIDTyVrVSADryAUcjP7evzYMUXC16GwnByAOw3PTd9pCBxZIispFTrflRa3YTJMuKMuCS4kAl2cqKyqizdTs7gr5r23vtCCtgberaIfvuGQa7j1W8LBXwtKNAZCmeTsaVZaTNOQZnayDUM/pflOZMUAXi0cNTyHyzpCj1VcKq/A04595nKCV4EB+21DebwEj9RcVrT26fAKv6v+bKThqG4OCSX9tyIQfMAccU1UVJNuDPfn28u/8GUEsDBBQAAAgIAAAAIQCb/TfqsQAAACkBAAALAAAAX3JlbHMvLnJlbHONz8FqwzAQBNBfEXuv5eQQQrDsSwjkWtwPENLaFpV2hVZNnb/PJYc49NDrMLxhumFNUd2wSGAysGtaUEiOfaDZwNd4+TiCkmrJ28iEBu4oMPTdJ0ZbA5MsIYtaUyQxsNSaT1qLWzBZaTgjrSlOXJKt0nCZdbbu286o92170OXVgK2prt5AufodqPGe8T82T1NweGb3k5DqHxNvDVCjLTNWA79cvPbPuFlTBN13enOxfwBQSwMEFAAACAgAAAAhAGLjLst9AgAA0BAAABEAAAB3b3JkL2RvY3VtZW50LnhtbO1Y3WrbMBR+FaH7Rc5assTUKV36t4ux0nXttSKd2AZZR5WUOO0LDQa73BPkxYbspG62lBFDoQPfSDrmfOd8/nRs6/joeFkosgDrctQJ7fciSkALlLlOE/rt5vzdkBLnuZZcoYaEPoCjx+OjMpYo5gVoT5aF0i4uE5p5b2LGnMig4K6HBvSyUDO0BfeuhzZlJVppLApwLtdpodj7KBqwgueahpBTlA9hNmGw1XBVTVM2PmJPVpUydoYLSKix4MAugI7Pc5FxIoEYkLlEcgHubAHaowtYX0eoRrOd5IV4VxZAiwwIJwLVXHNyyxVa4qAgxVxyS9ARjQU4ItERwQuDrkdOCDeGnJ5MquTXcE/U6kdwlTy4SXCek1ng2tvJy0/Velrf7VTdkTLoO4qiiJIy9g8GEiqXnLK1w0e0EqyrLDSkjBdcJTRorCAg3GNCD8NCoEKb0OFkNBid1nAFM78fYoreY7EfxuZptmeaXLtcwmUb0O0+ILYtIdvW/sLmMixTm8sJqnonDsJOsL8uD9aX2RbS16E2xWsv4bkWh8MnyMZD1OPGunuW88/dZ41ju4dmEqp2Rx2yhsdONoNXYVM9YC+zYY2Yb1jSm9xg8xp6VW1fYPC/K3gNYm5dJ10L6U65551u++v2Sa9+irwruVbnrqKTbX/ZrsA55LvOpp10/5Du7H6eGx6aDySw9LZ747UQ8cs0LPjq++oXdFXY5uiM2nPh3+Y3gz01km1ilbED4ddc0q+PNet+fxQNAu0sof3B8GBYt0Am/cwtqTrPhPYP+8PgUvV7jVm3jI0dms7GyoBLsAn9EI2COUP0z8x07itzs9kbamzzw4A1PyPGvwFQSwECFAAUAAAICAAAACEAeW4z1+wAAACtAQAAEwAAAAAAAAAAAAAAAAAAAAAAW0NvbnRlbnRfVHlwZXNdLnhtbFBLAQIUABQAAAgIAAAAIQCb/TfqsQAAACkBAAALAAAAAAAAAAAAAAAAAB0BAABfcmVscy8ucmVsc1BLAQIUABQAAAgIAAAAIQBi4y7LfQIAANAQAAARAAAAAAAAAAAAAAAAAPcBAAB3b3JkL2RvY3VtZW50LnhtbFBLBQYAAAAAAwADALkAAACjBAAAAAA='],
  ['Ficha_pedido_GesEventos.odt', 'UEsDBBQAAAgAAAAAIQBexjIMJwAAACcAAAAIAAAAbWltZXR5cGVhcHBsaWNhdGlvbi92bmQub2FzaXMub3BlbmRvY3VtZW50LnRleHRQSwMEFAAACAgAAAAhAFmQkIWyAAAAaQEAABUAAABNRVRBLUlORi9tYW5pZmVzdC54bWyNkEEKgzAQRa8iszdp6aYEo7ueoD1AiGMbSCbBjKK3Lwq1llLobj7z57/PVM0UfDFin10kDUdxgALJxtbRXcPteinP0NRVMOQ6zKxeQzEFT3mTGoaeVDTZZUUmYFZsVUxIbbRDQGL16VcraFM7/gl2tM55LJG4n9/ebvC+TIYfGuQuImDrTMlzQg0mJe+sYRdJjtSKtZfY1xGME4P8H2Uj8XI3Bf8DuiTKZS3rSn79q34CUEsDBBQAAAgIAAAAIQCFNfNkOAIAAHcNAAALAAAAY29udGVudC54bWzlV81q3DAQfpVBPXudpLQkxnYIm6T01BDS3rXSOBFIGkWSt7tPVCj02CfYFyuWvbtOIGEPoQR8kfUz38x838hmXJ6vjIYl+qDIVux4dsQArSCp7H3Fvt9dZ6fsvC6paZTAQpJoDdqYCbIRbYSV0TYU/WnFWm8L4kGFwnKDoYiiIId2iyrG1kUK1e9EXMVD0Z3tEyxf6INDJ+MxOsT14ehkPEY3dCh0FXTWUCbIOB7VLolBipH8H9lObN5GMjwqkaXAoS77BNII/byLWbE5G5YNN0qvK5Z4ZgK1ZlvUfitznhz6qDBAQ8WCvERfsaPZJxchkFYSPpzOzz6fXbLu3HHZX4aj2fGJMCyvy3yUSF3mL+Y7HCxIrneLrn51mar4AOlBbdTKYqZxibpix6y+VuKBg0RwKJUk+ILhaok2UijzHjl4cPWNR7TiAYGDIN1aDj+4Jg8BDZhWcg8UwJLBAJICCG4chRlcAHcOLi/mye8tPoLe/O5MJe/MJIbIoenSmA0hXV32tyeN0M97+W9SluyJQdZlY+zWrjUL9MNeyDw65BFlxU46OccwTz+f+UGtBy9J1mxX8u3l4brFLK4dVixEr+w926kz7+juCeTPHb9hqCT7q6HyV3m+LfE75Wh/gf6PAu+G/C2K1oepsb7kkU+M8le7+SPU1Ap9rczEGN9gCMTDxFhfPbbK8a6JIsBV9FN7u78tAvol3/za/MWp1X5ONnIR3+enbbyzb3/7xjZ/0vPmL/w31f8AUEsBAhQAFAAACAAAAAAhAF7GMgwnAAAAJwAAAAgAAAAAAAAAAAAAAAAAAAAAAG1pbWV0eXBlUEsBAhQAFAAACAgAAAAhAFmQkIWyAAAAaQEAABUAAAAAAAAAAAAAAAAATQAAAE1FVEEtSU5GL21hbmlmZXN0LnhtbFBLAQIUABQAAAgIAAAAIQCFNfNkOAIAAHcNAAALAAAAAAAAAAAAAAAAADIBAABjb250ZW50LnhtbFBLBQYAAAAAAwADALIAAACTAwAAAAA='],
  ['Ficha_pedido_GesEventos.pdf', 'JVBERi0xLjcKJeLjz9MKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgL0Fjcm9Gb3JtIDw8IC9GaWVsZHMgWzYgMCBSIDcgMCBSIDggMCBSIDkgMCBSIDEwIDAgUiAxMSAwIFIgMTIgMCBSIDEzIDAgUiAxNCAwIFJdIC9OZWVkQXBwZWFyYW5jZXMgdHJ1ZSAvREEgKC9IZWx2IDExIFRmIDAgZykgL0RSIDw8IC9Gb250IDw8IC9IZWx2IDMgMCBSID4+ID4+ID4+ID4+CmVuZG9iagoyIDAgb2JqCjw8IC9UeXBlIC9QYWdlcyAvS2lkcyBbNSAwIFJdIC9Db3VudCAxID4+CmVuZG9iagozIDAgb2JqCjw8IC9UeXBlIC9Gb250IC9TdWJ0eXBlIC9UeXBlMSAvQmFzZUZvbnQgL0hlbHZldGljYSAvRW5jb2RpbmcgL1dpbkFuc2lFbmNvZGluZyA+PgplbmRvYmoKNCAwIG9iago8PCAvTGVuZ3RoIDg5MSA+PgpzdHJlYW0KQlQgL0YxIDE2IFRmIDU2IDc5MCBUZCAoRmljaGEgZGUgcGVkaWRvIEdlc0V2ZW50b3MpIFRqIEVUCkJUIC9GMSA5IFRmIDU2IDc3MiBUZCAoUHJlZW5jaGUgYXMgY2FpeGFzIGUgZ3VhcmRhIG8gUERGIHNlbSBwYWxhdnJhLXBhc3NlLiBBIGFwcCBEQUNFdmVudFJlcSBs6iBvcyBkYWRvcyBkZXN0YSBmaWNoYS4pIFRqIEVUCkJUIC9GMSAxMSBUZiA1NiA3MzYgVGQgKFRpcG8gZGUgcGVkaWRvKSBUaiBFVAowLjU1IDAuNTkgMC42MiBSRyAyMDAgNzMwIDM0MCAyMiByZSBTCkJUIC9GMSAxMSBUZiA1NiA2OTYgVGQgKFJlY3Vyc28pIFRqIEVUCjAuNTUgMC41OSAwLjYyIFJHIDIwMCA2OTAgMzQwIDIyIHJlIFMKQlQgL0YxIDExIFRmIDU2IDY1NiBUZCAoRGF0YSkgVGogRVQKMC41NSAwLjU5IDAuNjIgUkcgMjAwIDY1MCAzNDAgMjIgcmUgUwpCVCAvRjEgMTEgVGYgNTYgNjE2IFRkIChJbu1jaW8pIFRqIEVUCjAuNTUgMC41OSAwLjYyIFJHIDIwMCA2MTAgMzQwIDIyIHJlIFMKQlQgL0YxIDExIFRmIDU2IDU3NiBUZCAoRmltKSBUaiBFVAowLjU1IDAuNTkgMC42MiBSRyAyMDAgNTcwIDM0MCAyMiByZSBTCkJUIC9GMSAxMSBUZiA1NiA1MzYgVGQgKFBlc3NvYXMpIFRqIEVUCjAuNTUgMC41OSAwLjYyIFJHIDIwMCA1MzAgMzQwIDIyIHJlIFMKQlQgL0YxIDExIFRmIDU2IDQ5NiBUZCAoRXF1aXBhbWVudG8gZXh0cmEpIFRqIEVUCjAuNTUgMC41OSAwLjYyIFJHIDIwMCA0OTAgMzQwIDIyIHJlIFMKQlQgL0YxIDExIFRmIDU2IDQ1NiBUZCAoT2JzZXJ2Yef1ZXMpIFRqIEVUCjAuNTUgMC41OSAwLjYyIFJHIDIwMCA0NTAgMzQwIDIyIHJlIFMKQlQgL0YxIDExIFRmIDU2IDQxNiBUZCAoQ29udGFjdG8pIFRqIEVUCjAuNTUgMC41OSAwLjYyIFJHIDIwMCA0MTAgMzQwIDIyIHJlIFMKCmVuZHN0cmVhbQplbmRvYmoKNSAwIG9iago8PCAvVHlwZSAvUGFnZSAvUGFyZW50IDIgMCBSIC9NZWRpYUJveCBbMCAwIDU5NSA4NDJdIC9SZXNvdXJjZXMgPDwgL0ZvbnQgPDwgL0YxIDMgMCBSID4+ID4+IC9Db250ZW50cyA0IDAgUiAvQW5ub3RzIFs2IDAgUiA3IDAgUiA4IDAgUiA5IDAgUiAxMCAwIFIgMTEgMCBSIDEyIDAgUiAxMyAwIFIgMTQgMCBSXSA+PgplbmRvYmoKNiAwIG9iago8PCAvVHlwZSAvQW5ub3QgL1N1YnR5cGUgL1dpZGdldCAvRlQgL1R4IC9UICh0aXBvX3BlZGlkbykgL1RVIDxGRUZGMDA1NDAwNjkwMDcwMDA2RjAwMjAwMDY0MDA2NTAwMjAwMDcwMDA2NTAwNjQwMDY5MDA2NDAwNkY+IC9SZWN0IFsyMDAgNzMwIDU0MCA3NTJdIC9GIDQgL0RBICgvSGVsdiAxMSBUZiAwIGcpIC9QIDUgMCBSID4+CmVuZG9iago3IDAgb2JqCjw8IC9UeXBlIC9Bbm5vdCAvU3VidHlwZSAvV2lkZ2V0IC9GVCAvVHggL1QgKHJlY3Vyc28pIC9UVSA8RkVGRjAwNTIwMDY1MDA2MzAwNzUwMDcyMDA3MzAwNkY+IC9SZWN0IFsyMDAgNjkwIDU0MCA3MTJdIC9GIDQgL0RBICgvSGVsdiAxMSBUZiAwIGcpIC9QIDUgMCBSID4+CmVuZG9iago4IDAgb2JqCjw8IC9UeXBlIC9Bbm5vdCAvU3VidHlwZSAvV2lkZ2V0IC9GVCAvVHggL1QgKGRhdGEpIC9UVSA8RkVGRjAwNDQwMDYxMDA3NDAwNjE+IC9SZWN0IFsyMDAgNjUwIDU0MCA2NzJdIC9GIDQgL0RBICgvSGVsdiAxMSBUZiAwIGcpIC9QIDUgMCBSID4+CmVuZG9iago5IDAgb2JqCjw8IC9UeXBlIC9Bbm5vdCAvU3VidHlwZSAvV2lkZ2V0IC9GVCAvVHggL1QgKGhvcmFfaW5pY2lvKSAvVFUgPEZFRkYwMDQ5MDA2RTAwRUQwMDYzMDA2OTAwNkY+IC9SZWN0IFsyMDAgNjEwIDU0MCA2MzJdIC9GIDQgL0RBICgvSGVsdiAxMSBUZiAwIGcpIC9QIDUgMCBSID4+CmVuZG9iagoxMCAwIG9iago8PCAvVHlwZSAvQW5ub3QgL1N1YnR5cGUgL1dpZGdldCAvRlQgL1R4IC9UIChob3JhX2ZpbSkgL1RVIDxGRUZGMDA0NjAwNjkwMDZEPiAvUmVjdCBbMjAwIDU3MCA1NDAgNTkyXSAvRiA0IC9EQSAoL0hlbHYgMTEgVGYgMCBnKSAvUCA1IDAgUiA+PgplbmRvYmoKMTEgMCBvYmoKPDwgL1R5cGUgL0Fubm90IC9TdWJ0eXBlIC9XaWRnZXQgL0ZUIC9UeCAvVCAocGVzc29hcykgL1RVIDxGRUZGMDA1MDAwNjUwMDczMDA3MzAwNkYwMDYxMDA3Mz4gL1JlY3QgWzIwMCA1MzAgNTQwIDU1Ml0gL0YgNCAvREEgKC9IZWx2IDExIFRmIDAgZykgL1AgNSAwIFIgPj4KZW5kb2JqCjEyIDAgb2JqCjw8IC9UeXBlIC9Bbm5vdCAvU3VidHlwZSAvV2lkZ2V0IC9GVCAvVHggL1QgKGVxdWlwYW1lbnRvX2V4dHJhKSAvVFUgPEZFRkYwMDQ1MDA3MTAwNzUwMDY5MDA3MDAwNjEwMDZEMDA2NTAwNkUwMDc0MDA2RjAwMjAwMDY1MDA3ODAwNzQwMDcyMDA2MT4gL1JlY3QgWzIwMCA0OTAgNTQwIDUxMl0gL0YgNCAvREEgKC9IZWx2IDExIFRmIDAgZykgL1AgNSAwIFIgPj4KZW5kb2JqCjEzIDAgb2JqCjw8IC9UeXBlIC9Bbm5vdCAvU3VidHlwZSAvV2lkZ2V0IC9GVCAvVHggL1QgKG9ic2VydmFjb2VzKSAvVFUgPEZFRkYwMDRGMDA2MjAwNzMwMDY1MDA3MjAwNzYwMDYxMDBFNzAwRjUwMDY1MDA3Mz4gL1JlY3QgWzIwMCA0NTAgNTQwIDQ3Ml0gL0YgNCAvREEgKC9IZWx2IDExIFRmIDAgZykgL1AgNSAwIFIgPj4KZW5kb2JqCjE0IDAgb2JqCjw8IC9UeXBlIC9Bbm5vdCAvU3VidHlwZSAvV2lkZ2V0IC9GVCAvVHggL1QgKGNvbnRhY3RvKSAvVFUgPEZFRkYwMDQzMDA2RjAwNkUwMDc0MDA2MTAwNjMwMDc0MDA2Rj4gL1JlY3QgWzIwMCA0MTAgNTQwIDQzMl0gL0YgNCAvREEgKC9IZWx2IDExIFRmIDAgZykgL1AgNSAwIFIgPj4KZW5kb2JqCnhyZWYKMCAxNQowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMTUgMDAwMDAgbiAKMDAwMDAwMDIyNyAwMDAwMCBuIAowMDAwMDAwMjg0IDAwMDAwIG4gCjAwMDAwMDAzODEgMDAwMDAgbiAKMDAwMDAwMTMyMyAwMDAwMCBuIAowMDAwMDAxNTE4IDAwMDAwIG4gCjAwMDAwMDE3MjEgMDAwMDAgbiAKMDAwMDAwMTg5MiAwMDAwMCBuIAowMDAwMDAyMDQ4IDAwMDAwIG4gCjAwMDAwMDIyMTkgMDAwMDAgbiAKMDAwMDAwMjM3NiAwMDAwMCBuIAowMDAwMDAyNTQ4IDAwMDAwIG4gCjAwMDAwMDI3NzAgMDAwMDAgbiAKMDAwMDAwMjk2MiAwMDAwMCBuIAp0cmFpbGVyCjw8IC9TaXplIDE1IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgozMTM5CiUlRU9GCg=='],
];
const raizModelos = await biblioteca(MODELOS_BIBLIOTECA, 'Ficha de pedido em branco para os clientes descarregarem na app DACEventReq.');
for (const [nomeF, b64] of MODELOS) {
  const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  const r = await fetch(`${SITE}/_api/web/GetFolderByServerRelativePath(decodedurl='${encodeURIComponent(raizModelos)}')/Files/AddUsingPath(decodedurl='${encodeURIComponent(nomeF)}',overwrite=true)`, {
    method: 'POST', headers: { ...LEVE, 'X-RequestDigest': digestSite }, body: bytes, credentials: 'same-origin',
  });
  if (!r.ok) throw new Error(`Não consegui gravar ${nomeF} em ${MODELOS_BIBLIOTECA} (${r.status}) ${(await r.text()).slice(0, 300)}`);
  log.push(`ficha ${nomeF} gravada (${bytes.length} bytes)`);
}

log.push('');
log.push('Endereço do site, para a variável de ambiente «Site SharePoint» (passo C1 do guia):');
log.push(SITE);
console.log(log.join('\n'));
log;
}
