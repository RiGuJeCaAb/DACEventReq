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
