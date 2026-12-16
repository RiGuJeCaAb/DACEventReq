// DACEventReq · Pedidos do cliente · 07 · Site SharePoint, biblioteca Pedidos e pastas de estado.
//
// Corre na consola do navegador (F12 › Consola) numa página do SharePoint do teu tenant (https://<tenant>.sharepoint.com),
// com a tua conta. Não é o endereço da organização do Dataverse: o SharePoint só aceita estes pedidos a partir dele próprio.
// Não pede nem guarda palavras-passe nem chaves.
//
// Idempotente: o que já existe (por exemplo o que criaste na prova de conceito) fica como está, e o script diz «já existe».
// Cria só o que falta:
//   · o site de comunicação «GesEventos DACEventReq» (não cria um grupo do Microsoft 365, ao contrário do site de equipa);
//   · a biblioteca de documentos Pedidos;
//   · as pastas de estado 01-Recebidos, 02-EmValidacao, 03-Confirmados e 09-Rejeitados.
// As subpastas por cliente, ano e mês são criadas pelo fluxo EvReq_Pedido_Enviar quando chega o primeiro ficheiro.
//
// Não partilhes o site nem a biblioteca com mais ninguém. Os fluxos gravam com a tua ligação ao SharePoint e quem usa a app
// nunca recebe permissões diretas nos ficheiros (plano, secção 8).
//
// Referências: Microsoft Learn, «Manage modern SharePoint sites using REST» (SPSiteManager/create e /status) e «Working with
// lists and list items with REST» / «Working with folders and files with REST» (listas e pastas).

{ // bloco: as declarações ficam só aqui dentro, por isso podes colar o script outra vez no mesmo separador sem F5
// Se na prova de conceito deste outro endereço ao site, muda só esta linha (o caminho depois do domínio).
const SITE_CAMINHO = '/sites/GesEventosDACEventReq';
const TITULO = 'GesEventos DACEventReq';
const BIBLIOTECA = 'Pedidos';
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

// 2 · Biblioteca --------------------------------------------------------------------------------------------------------
const digestSite = await resumo(SITE);
const lib = await pedido('GET', `${SITE}/_api/web/lists/GetByTitle('${BIBLIOTECA}')?$select=Id,BaseTemplate,RootFolder/ServerRelativeUrl&$expand=RootFolder`, LEVE);
let raizLib;
if (lib.ok) {
  const l = lib.json();
  if (l.BaseTemplate !== 101) throw new Error(`Já existe uma lista «${BIBLIOTECA}» no site, mas não é uma biblioteca de documentos.`);
  raizLib = l.RootFolder.ServerRelativeUrl;
  log.push('biblioteca já existe ' + raizLib);
} else if (lib.status === 404) {
  const nova = await exigir('POST', SITE + '/_api/web/lists', { ...VERBOSO, 'X-RequestDigest': digestSite }, {
    __metadata: { type: 'SP.List' }, AllowContentTypes: true, BaseTemplate: 101, ContentTypesEnabled: false, Title: BIBLIOTECA,
    Description: 'Ficheiros dos pedidos dos clientes, por estado (01, 02, 03, 09), cliente, ano e mês.',
  });
  raizLib = (await exigir('GET', `${SITE}/_api/web/lists(guid'${nova.d.Id}')/RootFolder?$select=ServerRelativeUrl`, LEVE)).ServerRelativeUrl;
  log.push('biblioteca criada ' + raizLib);
} else throw new Error(`GET da biblioteca ${lib.status} ${lib.texto.slice(0, 300)}`);
if (!raizLib.endsWith('/' + BIBLIOTECA)) throw new Error(`A biblioteca ficou no endereço ${raizLib} em vez de …/${BIBLIOTECA}. Os fluxos usam /${BIBLIOTECA}: muda-lhe o nome ou fala comigo.`);

// 3 · Pastas de estado -----------------------------------------------------------------------------------------------------
for (const p of PASTAS) {
  const caminho = `${raizLib}/${p}`;
  const ex = await pedido('GET', `${SITE}/_api/web/GetFolderByServerRelativePath(decodedurl='${encodeURIComponent(caminho)}')?$select=Exists`, LEVE);
  if (ex.ok && ex.json().Exists) { log.push('pasta já existe ' + p); continue; }
  await exigir('POST', SITE + '/_api/web/folders', { ...VERBOSO, 'X-RequestDigest': digestSite }, { __metadata: { type: 'SP.Folder' }, ServerRelativeUrl: caminho });
  log.push('pasta criada ' + p);
}

log.push('');
log.push('Endereço do site, para a variável de ambiente «Site SharePoint» (passo C1 do guia):');
log.push(SITE);
console.log(log.join('\n'));
log;
}
