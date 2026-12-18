// DACEventReq · Pedidos do cliente · 08 · Tabelas dos pedidos e ficheiros, variáveis de ambiente e fluxo de envio.
//
// Corre na consola do navegador, no endereço da organização, depois do 01 ao 04 e do 07 (site SharePoint). Idempotente: o que
// já existe é saltado e o fluxo que já existe é atualizado (desligado e ligado outra vez, para ler os valores novos das
// variáveis de ambiente). Não lê nem mostra a chave do serviço de leitura.
//
// Tabelas novas (nomes próprios, para não chocarem com as tabelas da prova de conceito Ficheiro, LeituraPedido e Alerta, que
// tinham colunas de texto onde aqui há escolhas e pesquisas):
//   Pedido do cliente   (gev_pedidocliente)   um pedido enviado pelo Cliente na app, com o que se leu da ficha    RF08 RF09
//   Ficheiro do pedido  (gev_ficheiropedido)  cada ficheiro desse pedido no SharePoint (a ficha e até 4 anexos)   RF07 RF10
// Variáveis de ambiente (de texto; as da prova de conceito, se existirem, são reaproveitadas e juntas à solução DACEventReq):
//   Site SharePoint (gev_SiteSharePoint), URL do serviço de leitura (gev_UrlServicoLeitura) e Chave do serviço de leitura
//   (gev_ChaveServico). Os valores preenches tu no portal (guia, passo C1): o script só diz quais faltam.
// Fluxo (gatilho Power Apps V2, responde resultado, mensagem e id, como os do 04):
//   EvReq_Pedido_Enviar  o Cliente envia a ficha (cria o pedido) ou um anexo (junta-o ao pedido). Grava no SharePoint em
//                        /Pedidos/01-Recebidos/<cliente>/<AAAA>/<MM>, regista no Dataverse, responde e só depois lê a ficha no
//                        /api/ler-ficha (a leitura não conta para os 120 s da app).
// O perfil e o cliente de quem envia vêm sempre da sessão no Dataverse, nunca da app.
//   EvReq_Pedido_Decidir  (Funcionário e Gestor, C2) começa a tratar, converte em reserva ou recusa um pedido. Muda os ficheiros
//                        para 02-EmValidacao, 03-Confirmados ou 09-Rejeitados e avisa o cliente por e-mail (Outlook, do 03).
//   EvReq_Modelos_Recursos  (gatilho Dataverse, recurso criado, alterado ou apagado) reescreve a lista de recursos da ficha
//                        Excel em branco da biblioteca Modelos. Precisa de uma ligação ao Excel Online (Business): sem ela o
//                        script corre na mesma e diz como a criar.

{ // bloco: as declarações ficam só aqui dentro, por isso podes colar este script no mesmo separador dos outros sem F5
const SOLUCAO = 'DACEventReq';
const PT = 2070; // português (Portugal)
const API = '/api/data/v9.2/';
const H = { 'Content-Type': 'application/json; charset=utf-8', 'OData-MaxVersion': '4.0', 'OData-Version': '4.0', Accept: 'application/json', 'MSCRM.SolutionUniqueName': SOLUCAO };
const log = [];
const avisos = [];
const semValor = []; // variáveis sem valor: com elas o Power Automate não deixa ligar o fluxo
const ESPERA = { ms: 15000, vezes: 10 };
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
function esperaPedida(r) {
  const v = r.headers?.get?.('Retry-After');
  if (!v) return null;
  const ms = /^\d+$/.test(v.trim()) ? Number(v) * 1000 : Date.parse(v) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}
// Como no 01: espera e tenta outra vez quando o Dataverse está ocupado com outra alteração de metadados (429, 0x80071151),
// e um POST de metadados que «já existe» (criado numa execução que não chegou a publicar) conta como já existe.
async function chamar(metodo, p, b, cabecalhos = {}) {
  let r, t;
  for (let tentativa = 1; ; tentativa++) {
    r = await fetch(API + p, { method: metodo, headers: { ...H, Prefer: 'return=representation', ...cabecalhos }, body: b ? JSON.stringify(b) : undefined });
    t = await r.text();
    const ocupado = r.status === 429 || /0x80071151/.test(t);
    if (!ocupado || tentativa >= ESPERA.vezes) break;
    const ms = esperaPedida(r) ?? ESPERA.ms;
    console.log(`Dataverse ocupado (${metodo} ${p.split('?')[0]}), nova tentativa ${tentativa + 1}/${ESPERA.vezes} daqui a ${Math.round(ms / 1000)} s`);
    await pausa(ms);
  }
  if (!r.ok && metodo === 'POST' && /^(EntityDefinitions|RelationshipDefinitions)/.test(p) && /0x80047013|0x80072551|already exists|já existe|not unique within an entity/i.test(t)) return { jaExiste: true };
  if (!r.ok) throw new Error(`${metodo} ${p} ${r.status} ${t.slice(0, 600)}`);
  return t ? JSON.parse(t) : {};
}
async function lerResposta(p) {
  for (let tentativa = 1; ; tentativa++) {
    const r = await fetch(API + p, { headers: { Accept: 'application/json' } });
    if ((r.status !== 429 && r.status < 500) || tentativa >= ESPERA.vezes) return r;
    await pausa(esperaPedida(r) ?? ESPERA.ms);
  }
}
const ler = (p) => lerResposta(p).then((r) => (r.ok ? r.json() : null));
const existe = (p) => lerResposta(p).then((r) => r.ok);
const get = async (p) => { const r = await lerResposta(p); if (!r.ok) throw new Error(`GET ${p} ${r.status} ${(await r.text()).slice(0, 300)}`); return r.json(); };

// 0 · Prefixo, valores das escolhas e conjuntos de entidades (lidos do ambiente) ------------------------------------------
const editor = (await get("publishers?$select=customizationprefix,customizationoptionvalueprefix&$filter=uniquename eq 'GesEventos'")).value[0];
if (!editor) throw new Error('Falta o editor GesEventos: corre primeiro o 01_modelo.js.');
const PFX = editor.customizationprefix;
const OPC = editor.customizationoptionvalueprefix * 10000;
const c = (n) => `${PFX}_${n}`.toLowerCase(); // nome lógico de uma coluna ou tabela
const nome = (n) => `${PFX}_${n}`; // nome de esquema

// 1 · Referências de ligação: Dataverse (do 03) e SharePoint ---------------------------------------------------------------
const refDe = async (logico) => (await get(`connectionreferences?$select=connectionreferenceid,connectionid,connectionreferencelogicalname&$filter=connectionreferencelogicalname eq '${logico}'`)).value[0];
const REFS = { dv: { nome: c('DACEventReqDataverse'), api: 'shared_commondataserviceforapps' }, sp: { nome: c('DACEventReqSharePoint'), api: 'shared_sharepointonline' }, xl: { nome: c('DACEventReqExcel'), api: 'shared_excelonlinebusiness' }, ol: { nome: c('DACEventReqOutlook'), api: 'shared_office365' } };
if (!(await refDe(REFS.dv.nome))) throw new Error(`Falta a referência de ligação ${REFS.dv.nome}: corre primeiro o 03_fluxos.js.`);
// Outlook (do 03), para o e-mail ao cliente quando a equipa converte ou recusa um pedido (C2). O nome exato vai para o fluxo.
const refOl = await refDe(REFS.ol.nome);
if (!refOl) throw new Error(`Falta a referência de ligação ${REFS.ol.nome}: corre primeiro o 03_fluxos.js.`);
REFS.ol.nome = refOl.connectionreferencelogicalname || REFS.ol.nome;
if (!(await refDe(REFS.sp.nome))) {
  // Reaproveita a ligação ao SharePoint de outra referência (por exemplo a que o designer criou na prova de conceito)
  const outra = (await get(`connectionreferences?$select=connectionreferencelogicalname,connectionid&$filter=connectorid eq '/providers/Microsoft.PowerApps/apis/shared_sharepointonline'`)).value.find((r) => r.connectionid);
  if (!outra) {
    throw new Error('Não encontrei nenhuma ligação ao SharePoint. Em make.powerapps.com › Soluções › DACEventReq › Novo › Mais › Referência de ligação, '
      + 'escolhe o conector SharePoint, cria a ligação com a tua conta (Nova ligação) e grava. Depois corre este script outra vez.');
  }
  await chamar('POST', 'connectionreferences', { connectionreferencelogicalname: REFS.sp.nome, connectionreferencedisplayname: 'DACEventReq · SharePoint', connectorid: '/providers/Microsoft.PowerApps/apis/shared_sharepointonline', connectionid: outra.connectionid });
  log.push(`referência criada ${REFS.sp.nome} (a mesma ligação de ${outra.connectionreferencelogicalname})`);
} else log.push('referência existe ' + REFS.sp.nome);
// Excel Online (Business), só para o fluxo da lista de recursos da ficha. Se ainda não houver ligação, o resto corre na mesma e
// esse fluxo fica para a próxima vez (aviso no fim).
// A procura pelo nome não liga a maiúsculas, mas o fluxo liga: uma referência criada à mão como gev_DACEventReqExcel tem de
// entrar no fluxo com esse nome exato (senão o Power Automate responde 0x80095005 «Failed to find connection references»).
const refXl = await refDe(REFS.xl.nome);
if (refXl) REFS.xl.nome = refXl.connectionreferencelogicalname;
let comExcel = !!refXl;
if (!comExcel) {
  // contains em vez de eq: o caminho do conector pode vir com outro prefixo. Só conta o Excel Online (Business), não o (OneDrive).
  const doExcel = (await get(`connectionreferences?$select=connectionreferencelogicalname,connectionid,connectorid&$filter=contains(connectorid,'excelonlinebusiness')`)).value;
  const outra = doExcel.find((r) => r.connectionid);
  log.push(`referências do Excel Online (Business) encontradas: ${doExcel.map((r) => r.connectionreferencelogicalname + (r.connectionid ? '' : ' (sem ligação)')).join(', ') || 'nenhuma'}`);
  if (outra) {
    await chamar('POST', 'connectionreferences', { connectionreferencelogicalname: REFS.xl.nome, connectionreferencedisplayname: 'DACEventReq · Excel Online (Business)', connectorid: '/providers/Microsoft.PowerApps/apis/shared_excelonlinebusiness', connectionid: outra.connectionid });
    log.push(`referência criada ${REFS.xl.nome} (a mesma ligação de ${outra.connectionreferencelogicalname})`);
    comExcel = true;
  } else {
    avisos.push('Não há ligação ao Excel Online (Business), por isso o fluxo EvReq_Modelos_Recursos (lista de recursos da ficha Excel) ficou de fora. '
      + 'Em make.powerapps.com › Soluções › DACEventReq › Novo › Mais › Referência de ligação, escolhe o conector Excel Online (Business), cria a ligação com a tua conta (Nova ligação) e grava.');
  }
} else log.push('referência existe ' + REFS.xl.nome);
const ref = (k) => ({ [REFS[k].api]: { runtimeSource: 'embedded', connection: { connectionReferenceLogicalName: REFS[k].nome }, api: { name: REFS[k].api } } });

// 2 · Variáveis de ambiente --------------------------------------------------------------------------------------------------
// Tipo Texto. A chave não é cifrada (o tipo Segredo exige o Azure Key Vault, fora deste trabalho): a ação HTTP tem as entradas
// protegidas e, antes de exportar a solução, tiras o valor atual das três (guia, passo C1).
const VARS = {
  site: { schema: nome('SiteSharePoint'), mostra: 'Site SharePoint', desc: 'Endereço do site dos ficheiros dos pedidos, por exemplo https://<tenant>.sharepoint.com/sites/GesEventosDACEventReq' },
  url: { schema: nome('UrlServicoLeitura'), mostra: 'URL do serviço de leitura', desc: 'Endereço do App Service do serviço de hash, que também lê as fichas (/api/ler-ficha), sem / no fim' },
  chave: { schema: nome('ChaveServico'), mostra: 'Chave do serviço de leitura', desc: 'A DAC_CHAVE_API do App Service. Preenchida à mão no portal; tirar o valor antes de exportar a solução.' },
};
for (const v of Object.values(VARS)) {
  let d = (await get(`environmentvariabledefinitions?$select=environmentvariabledefinitionid,displayname&$filter=schemaname eq '${v.schema}'`)).value[0];
  if (!d) {
    d = await chamar('POST', 'environmentvariabledefinitions', { schemaname: v.schema, displayname: v.mostra, description: v.desc, type: 100000000 });
    log.push('variável criada ' + v.schema);
  } else {
    // Criada na prova de conceito (noutra solução): junta-se também à DACEventReq, para a exportação a levar
    await chamar('POST', 'AddSolutionComponent', { ComponentId: d.environmentvariabledefinitionid, ComponentType: 380, SolutionUniqueName: SOLUCAO, AddRequiredComponents: false, DoNotIncludeSubcomponents: false });
    log.push('variável existe ' + v.schema);
  }
  v.id = d.environmentvariabledefinitionid;
  v.mostraAtual = d.displayname || v.mostra;
  // Só se pergunta se há valor. O valor da chave nunca é lido.
  const sel = v === VARS.chave ? 'environmentvariablevalueid' : 'environmentvariablevalueid,value';
  const val = (await get(`environmentvariablevalues?$select=${sel}&$filter=_environmentvariabledefinitionid_value eq ${v.id}`)).value[0];
  const vazio = !val || (v !== VARS.chave && !String(val.value || '').trim());
  // O valor predefinido fica na própria definição e vai na exportação da solução. Só se pergunta se existe (nunca se lê).
  const comPredefinido = (await get(`environmentvariabledefinitions?$select=environmentvariabledefinitionid&$filter=environmentvariabledefinitionid eq ${v.id} and defaultvalue ne null`)).value.length > 0;
  if (comPredefinido) avisos.push(`«${v.mostraAtual}» tem um Valor predefinido. Esse valor vai dentro da solução exportada: copia-o para «Valor atual › + Novo valor» e depois apaga o Valor predefinido.`);
  if (vazio && !comPredefinido) { semValor.push(v.schema); avisos.push(`Falta o valor de «${v.mostraAtual}» (${v.schema}).`); }
  else if (!vazio && v !== VARS.chave && !/^https:\/\/[^/\s]+(\/[^\s]*)?[^/\s]$/.test(String(val.value).trim())) avisos.push(`O valor de «${v.mostraAtual}» devia ser um endereço https:// sem / no fim. Está «${val.value}».`);
}
// Nos fluxos de uma solução, uma variável de ambiente entra como parâmetro da definição com o nome «mostra (esquema)», como a
// Ligação à app no 03. O valor vem do ambiente quando o fluxo é ligado.
const PARAM = (k) => `${VARS[k].mostraAtual} (${VARS[k].schema})`;
// Biblioteca Modelos (id): só o fluxo EvReq_Modelos_Recursos a usa, por isso fica fora de VARS (uma variável sem valor nos
// parâmetros de um fluxo impede-o de ligar, e os fluxos dos pedidos não podem ficar parados por causa dela). O valor é o
// identificador «b!…» que o 07 mostra no fim. O fluxo não o lê sozinho: a política de dados do tenant da escola bloqueia a ação
// «Enviar um pedido HTTP ao SharePoint» (ApiPolicyConnectorActionViolation, 18/12).
const BIB = { schema: nome('BibliotecaModelos'), mostra: 'Biblioteca Modelos (id)', desc: 'Identificador da biblioteca Modelos para o conector Excel Online (Business), o b!… que o 07 mostra no fim' };
{
  let d = (await get(`environmentvariabledefinitions?$select=environmentvariabledefinitionid,displayname&$filter=schemaname eq '${BIB.schema}'`)).value[0];
  if (!d) { d = await chamar('POST', 'environmentvariabledefinitions', { schemaname: BIB.schema, displayname: BIB.mostra, description: BIB.desc, type: 100000000 }); log.push('variável criada ' + BIB.schema); }
  else log.push('variável existe ' + BIB.schema);
  BIB.mostraAtual = d.displayname || BIB.mostra;
  const val = (await get(`environmentvariablevalues?$select=environmentvariablevalueid,value&$filter=_environmentvariabledefinitionid_value eq ${d.environmentvariabledefinitionid}`)).value[0];
  BIB.valor = String(val?.value || '').trim();
  if (BIB.valor && !/^b![A-Za-z0-9_-]{20,}$/.test(BIB.valor)) { avisos.push(`O valor de «${BIB.mostraAtual}» devia ser o identificador b!… que o 07 mostra no fim. Está «${BIB.valor}».`); BIB.valor = ''; }
}
const P_BIB = `parameters('${BIB.mostraAtual} (${BIB.schema})')`;
const paramsVars = Object.fromEntries(Object.keys(VARS).map((k) => [PARAM(k), { defaultValue: '', type: 'String', metadata: { schemaName: VARS[k].schema, description: VARS[k].desc } }]));

// 3 · Tabelas ---------------------------------------------------------------------------------------------------------------
const lbl = (t) => ({ '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: t, LanguageCode: PT }] });
const obrig = (s) => ({ Value: s ? 'ApplicationRequired' : 'None', CanBeChanged: true, ManagedPropertyLogicalName: 'canmodifyrequirementlevelsettings' });
const base = (tipo, n, mostra, o) => ({ '@odata.type': `Microsoft.Dynamics.CRM.${tipo}`, SchemaName: nome(n), DisplayName: lbl(mostra), Description: lbl(o.desc || mostra), RequiredLevel: obrig(o.obrig) });
const textoCol = (n, mostra, max, o = {}) => ({ ...base('StringAttributeMetadata', n, mostra, o), MaxLength: max, FormatName: { Value: 'Text' }, ...(o.autonumero ? { AutoNumberFormat: o.autonumero } : {}) });
const memo = (n, mostra, max, o = {}) => ({ ...base('MemoAttributeMetadata', n, mostra, o), MaxLength: max, Format: 'TextArea' });
const inteiro = (n, mostra, min, max, o = {}) => ({ ...base('IntegerAttributeMetadata', n, mostra, o), MinValue: min, MaxValue: max, Format: 'None' });
// Escolha local. Os valores são OPC, OPC + 1, … pela ordem da lista: o fluxo abaixo calcula-os da mesma forma.
const escolha = (n, mostra, opcoes, def, o = {}) => ({
  ...base('PicklistAttributeMetadata', n, mostra, o), DefaultFormValue: def === undefined ? -1 : OPC + def,
  OptionSet: { '@odata.type': 'Microsoft.Dynamics.CRM.OptionSetMetadata', IsGlobal: false, OptionSetType: 'Picklist', Options: opcoes.map((t, i) => ({ Value: OPC + i, Label: lbl(t) })) },
});
const ESTADOS_PEDIDO = ['Recebido', 'Em análise', 'Convertido em reserva', 'Recusado'];
// «Preenchido na app»: o Cliente escreveu os dados no formulário da app em vez de carregar a ficha (pedido de 18/12)
const ESTADOS_LEITURA = ['Por ler', 'Lida', 'Incompleta', 'Sem leitura', 'Erro de leitura', 'Preenchido na app'];
const PAPEIS = ['Ficha de pedido', 'Anexo'];
const TABELAS = [
  {
    n: 'PedidoCliente', mostra: 'Pedido do cliente', plural: 'Pedidos do cliente',
    desc: 'Pedidos enviados pelo Cliente na app, com a ficha e os anexos. Os dados vêm da ficha (o cliente não os escreve). A equipa transforma-os em reservas.',
    primaria: textoCol('Numero', 'Número', 20, { autonumero: 'P-{SEQNUM:4}', desc: 'Número sequencial atribuído pelo Dataverse (P-0001)' }),
    colunas: [
      escolha('EstadoPedido', 'Estado do pedido', ESTADOS_PEDIDO, 0, { obrig: true, desc: 'Recebido: à espera da equipa. Em análise: a equipa está a tratar. Convertido em reserva: há reserva. Recusado: vê o motivo.' }),
      escolha('EstadoLeitura', 'Estado da leitura', ESTADOS_LEITURA, 0, { obrig: true, desc: 'Leitura automática da ficha pelo serviço /api/ler-ficha. Sem leitura: tipo de ficheiro que só a equipa lê (fotos, DOC, RTF…). Preenchido na app: o cliente escreveu os dados no formulário da app.' }),
      textoCol('TipoPedidoLido', 'Tipo de pedido (lido)', 100),
      textoCol('RecursoLido', 'Recurso (lido)', 200),
      textoCol('DataLida', 'Dia (lido)', 20, { desc: 'Como veio da ficha, em AAAA-MM-DD' }),
      textoCol('HoraInicioLida', 'Hora de início (lida)', 10),
      textoCol('HoraFimLida', 'Hora de fim (lida)', 10),
      inteiro('PessoasLidas', 'Pessoas (lido)', 0, 100000),
      memo('EquipamentoLido', 'Equipamento extra (lido)', 2000),
      memo('ObservacoesLidas', 'Observações (lidas)', 4000),
      textoCol('ContactoLido', 'Contacto (lido)', 200),
      textoCol('CamposEmFalta', 'Campos em falta', 500, { desc: 'Campos obrigatórios da ficha que vieram vazios' }),
      memo('AvisosLeitura', 'Avisos da leitura', 2000),
      memo('LeituraJson', 'Resposta da leitura (JSON)', 20000, { desc: 'Resposta do /api/ler-ficha, para auditoria e estatísticas' }),
      memo('MotivoRecusa', 'Motivo da recusa', 2000),
    ],
  },
  {
    n: 'FicheiroPedido', mostra: 'Ficheiro do pedido', plural: 'Ficheiros dos pedidos',
    desc: 'Ficheiros dos pedidos dos clientes, guardados no SharePoint (biblioteca Pedidos). Aqui ficam só os metadados.',
    primaria: textoCol('Nome', 'Nome', 255, { obrig: true, desc: 'Nome normalizado no SharePoint: AAAAMMDD-HHmmss_xxxxxxxx_papel_nome.ext' }),
    colunas: [
      textoCol('NomeOriginal', 'Nome original', 255),
      textoCol('Extensao', 'Extensão', 10),
      inteiro('Tamanho', 'Tamanho (bytes)', 0, 2000000000),
      escolha('Papel', 'Papel', PAPEIS, 0, { obrig: true }),
      textoCol('Caminho', 'Caminho SharePoint', 1000),
      textoCol('IdSharePoint', 'Id SharePoint', 1000),
      inteiro('ItemId', 'ItemId SharePoint', 0, 2000000000),
      textoCol('Pasta', 'Pasta', 30, { desc: '01-Recebidos, 02-EmValidacao, 03-Confirmados ou 09-Rejeitados' }),
      textoCol('Sha256', 'SHA-256', 64, { desc: 'Resumo do conteúdo devolvido pelo serviço de leitura (só nas fichas lidas)' }),
    ],
  },
];
const defTabela = (t) => `EntityDefinitions(LogicalName='${c(t.n)}')`;
for (const t of TABELAS) {
  if (!(await existe(defTabela(t)))) {
    const r = await chamar('POST', 'EntityDefinitions', {
      '@odata.type': 'Microsoft.Dynamics.CRM.EntityMetadata', SchemaName: nome(t.n), DisplayName: lbl(t.mostra), DisplayCollectionName: lbl(t.plural), Description: lbl(t.desc),
      OwnershipType: 'UserOwned', HasActivities: false, HasNotes: false, IsActivity: false,
      PrimaryNameAttribute: t.primaria.SchemaName.toLowerCase(), Attributes: [{ ...t.primaria, IsPrimaryName: true }],
    });
    log.push((r.jaExiste ? 'tabela já existia (por publicar) ' : 'tabela criada ') + c(t.n));
  } else log.push('tabela existe ' + c(t.n));
  for (const col of t.colunas) {
    if (await existe(`${defTabela(t)}/Attributes(LogicalName='${col.SchemaName.toLowerCase()}')`)) {
      // Escolha que já existia de uma execução anterior: acrescenta as opções novas (os valores das antigas não mudam)
      if (col.OptionSet) {
        const at = await ler(`${defTabela(t)}/Attributes(LogicalName='${col.SchemaName.toLowerCase()}')/Microsoft.Dynamics.CRM.PicklistAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options)`);
        const tem = new Set((at?.OptionSet?.Options || []).map((o) => o.Value));
        for (const o of col.OptionSet.Options.filter((x) => !tem.has(x.Value))) {
          await chamar('POST', 'InsertOptionValue', { EntityLogicalName: c(t.n), AttributeLogicalName: col.SchemaName.toLowerCase(), Value: o.Value, Label: o.Label, SolutionUniqueName: SOLUCAO });
          log.push(`  opção nova em ${col.SchemaName.toLowerCase()}: ${o.Label.LocalizedLabels[0].Label}`);
        }
      }
      continue;
    }
    const r = await chamar('POST', `${defTabela(t)}/Attributes`, col);
    log.push((r.jaExiste ? '  coluna já existia (por publicar) ' : '  coluna ') + col.SchemaName.toLowerCase());
  }
}
const relacoes = [];
async function pesquisa(relacao, filha, coluna, mostra, pai, o = {}) {
  const sn = `${PFX}_${relacao}`;
  relacoes.push([sn, !!o.paternal]);
  if (await existe(`RelationshipDefinitions(SchemaName='${sn}')`)) return;
  const r = await chamar('POST', 'RelationshipDefinitions', {
    '@odata.type': 'Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata', SchemaName: sn,
    ReferencedEntity: c(pai), ReferencingEntity: c(filha),
    CascadeConfiguration: o.paternal
      ? { Assign: 'Cascade', Delete: 'Cascade', Merge: 'Cascade', Reparent: 'Cascade', Share: 'Cascade', Unshare: 'Cascade' }
      : { Assign: 'NoCascade', Delete: 'RemoveLink', Merge: 'NoCascade', Reparent: 'NoCascade', Share: 'NoCascade', Unshare: 'NoCascade' },
    Lookup: { '@odata.type': 'Microsoft.Dynamics.CRM.LookupAttributeMetadata', SchemaName: nome(coluna), DisplayName: lbl(mostra), Description: lbl(o.desc || mostra), RequiredLevel: obrig(o.obrig) },
  });
  log.push((r.jaExiste ? 'relação já existia (por publicar) ' : 'relação ') + sn);
}
await pesquisa('Cliente_PedidoCliente', 'PedidoCliente', 'Cliente', 'Cliente', 'Cliente', { obrig: true });
await pesquisa('Utilizador_PedidoCliente_Enviado', 'PedidoCliente', 'EnviadoPor', 'Enviado por', 'Utilizador');
await pesquisa('Reserva_PedidoCliente', 'PedidoCliente', 'Reserva', 'Reserva', 'Reserva', { desc: 'A reserva criada a partir deste pedido, quando a equipa o converte' });
// Apagar um pedido apaga os metadados dos ficheiros dele (os ficheiros no SharePoint ficam)
await pesquisa('PedidoCliente_FicheiroPedido', 'FicheiroPedido', 'Pedido', 'Pedido', 'PedidoCliente', { obrig: true, paternal: true });
await chamar('POST', 'PublishXml', { ParameterXml: `<importexportxml><entities>${TABELAS.map((t) => `<entity>${c(t.n)}</entity>`).join('')}</entities></importexportxml>` });
log.push('publicado');
// Verificar, já publicado, as cascatas (o que vinha de uma execução anterior não foi criado agora)
const erros = [];
for (const [sn, paternal] of relacoes) {
  const rel = await ler(`RelationshipDefinitions(SchemaName='${sn}')/Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata?$select=CascadeConfiguration`);
  const cc = rel?.CascadeConfiguration || {};
  const quer = paternal ? { Delete: 'Cascade', Share: 'Cascade', Unshare: 'Cascade' } : { Delete: 'RemoveLink', Share: 'NoCascade', Unshare: 'NoCascade' };
  for (const [acao, valor] of Object.entries(quer)) if (cc[acao] !== valor) erros.push(`relação ${sn}: ${acao} ${cc[acao]} em vez de ${valor}`);
}
if (erros.length) throw new Error('Há relações com uma definição diferente da pedida. Manda esta lista ao Claude antes de continuar:\n' + erros.join('\n'));

const conjunto = async (t) => (await get(`EntityDefinitions(LogicalName='${c(t)}')?$select=EntitySetName`)).EntitySetName;
const UT = await conjunto('Utilizador');
const SES = await conjunto('Sessao');
const ATI = await conjunto('Atividade');
const CLI = await conjunto('Cliente');
const PED = await conjunto('PedidoCliente');
const FIC = await conjunto('FicheiroPedido');
const PERFIL = { cliente: OPC, funcionario: OPC + 1, gestor: OPC + 2 };
const CONTA = { ativa: OPC + 1 };
const ESTADO_PEDIDO = { recebido: OPC, emanalise: OPC + 1, convertido: OPC + 2, recusado: OPC + 3 };
const LEITURA = { porler: OPC, lida: OPC + 1, incompleta: OPC + 2, semleitura: OPC + 3, erro: OPC + 4, app: OPC + 5 };
const PAPEL = { ficha: OPC, anexo: OPC + 1 };

// 4 · Peças das definições (as mesmas do 04) ----------------------------------------------------------------------------------
const AUTH = "@parameters('$authentication')";
const host = (k, op) => ({ connectionName: REFS[k].api, operationId: op, apiId: '/providers/Microsoft.PowerApps/apis/' + REFS[k].api });
const def = (fluxo) => ({ $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#', contentVersion: '1.0.0.0', parameters: { $connections: { defaultValue: {}, type: 'Object' }, $authentication: { defaultValue: {}, type: 'SecureObject' }, ...paramsVars }, triggers: fluxo.gatilho, actions: fluxo.acoes });
const defBib = (fluxo) => { const d = def(fluxo); d.parameters[`${BIB.mostraAtual} (${BIB.schema})`] = { defaultValue: '', type: 'String', metadata: { schemaName: BIB.schema, description: BIB.desc } }; return d; };
const SEGURO = { secureData: { properties: ['inputs', 'outputs'] } };
const SEGURO_ENTRADAS = { secureData: { properties: ['inputs'] } };
const comCampos = (campos) => Object.fromEntries(Object.entries(campos).map(([k, v]) => ['item/' + k, v]));
const dv = (op, parameters, runAfter = {}, runtimeConfiguration) => ({ runAfter, type: 'OpenApiConnection', inputs: { host: host('dv', op), parameters, authentication: AUTH }, ...(runtimeConfiguration ? { runtimeConfiguration } : {}) });
const atualizar = (conj, id, campos, runAfter = {}) => dv('UpdateOnlyRecord', { entityName: conj, recordId: id, ...comCampos(campos) }, runAfter);
const criar = (conj, campos, runAfter = {}) => dv('CreateRecord', { entityName: conj, ...comCampos(campos) }, runAfter);
const terminar = (runAfter) => ({ runAfter, type: 'Terminate', inputs: { runStatus: 'Succeeded' } });
const texto = (titulo, desc) => ({ title: titulo, type: 'string', description: desc, 'x-ms-content-hint': 'TEXT', 'x-ms-dynamically-added': true });
// Gatilho Power Apps (V2) com um ficheiro primeiro (chave file) e as entradas de texto depois (text, text_1, …), como no exemplo
// da Microsoft para o controlo Anexos e na prova de conceito. Na app o ficheiro vai como registo {name, contentBytes}
// SEM a chave file (com {file: {...}} o Studio recusa: «coluna contentBytes do tipo Blob em falta»), e depois os textos.
const gatilhoComFicheiro = (titulo, desc, campos) => ({
  manual: {
    type: 'Request', kind: 'PowerAppV2', runtimeConfiguration: { secureData: { properties: ['outputs'] } },
    inputs: { schema: { type: 'object', properties: {
      file: { title: titulo, type: 'object', description: desc, 'x-ms-dynamically-added': true, 'x-ms-content-hint': 'FILE', properties: { name: { type: 'string' }, contentBytes: { type: 'string', format: 'byte' } } },
      ...Object.fromEntries(campos.map(([t, d], i) => [i ? 'text_' + i : 'text', texto(t, d)])),
    }, required: ['file', ...campos.map((_, i) => (i ? 'text_' + i : 'text'))] } },
  },
});
const gatilhoTexto = (campos) => ({
  manual: {
    type: 'Request', kind: 'PowerAppV2', runtimeConfiguration: { secureData: { properties: ['outputs'] } },
    inputs: { schema: { type: 'object', properties: Object.fromEntries(campos.map(([t, d], i) => [i ? 'text_' + i : 'text', texto(t, d)])), required: campos.map((_, i) => (i ? 'text_' + i : 'text')) } },
  },
});
const ENTRADA = (i) => `triggerBody()?['${i ? 'text_' + i : 'text'}']`;
const LIMPA = (i) => `trim(coalesce(${ENTRADA(i)},''))`;
const aspas = (expr) => `replace(${expr},'''','''''')`;
const CAMPOS = ['resultado', 'mensagem', 'id'];
const responder = (valores, runAfter = {}) => ({
  runAfter, type: 'Response', kind: 'PowerApp',
  inputs: { statusCode: 200, body: Object.fromEntries(CAMPOS.map((k) => [k, valores[k] ?? ''])), schema: { type: 'object', properties: Object.fromEntries(CAMPOS.map((k) => [k, { title: k, type: 'string', 'x-ms-dynamically-added': true }])) } },
});
const recusar = (msg, ramo) => ({ actions: { [`Responder_${ramo}`]: responder({ resultado: 'erro', mensagem: msg }), [`Terminar_${ramo}`]: terminar({ [`Responder_${ramo}`]: ['Succeeded'] }) } });
const se = (expression, runAfter, ramoSim, ramoNao = { actions: {} }) => ({ runAfter, type: 'If', expression, ...ramoSim, else: ramoNao });
const variavel = (nomeV, tipo, valor, runAfter) => ({ runAfter, type: 'InitializeVariable', inputs: { variables: [{ name: nomeV, type: tipo, value: valor }] } });
const definir = (nomeV, valor, runAfter = {}) => ({ runAfter, type: 'SetVariable', inputs: { name: nomeV, value: valor } });
const comVariaveis = (vars, actions) => {
  const nomes = Object.keys(vars);
  const iniciar = Object.fromEntries(nomes.map((n, i) => [n, { ...vars[n], runAfter: i ? { [nomes[i - 1]]: ['Succeeded'] } : {} }]));
  return { ...iniciar, Tentar: { runAfter: { [nomes[nomes.length - 1]]: ['Succeeded'] }, type: 'Scope', actions } };
};
const erroTecnico = (msg) => ({ Tratar_erro: { runAfter: { Tentar: ['Failed', 'TimedOut'] }, type: 'Scope', actions: { Responder_erro: responder({ resultado: 'erro', mensagem: msg }) } } });
const depoisDaResposta = (sufixo, runAfter, actions) => ({
  [`Depois_${sufixo}`]: { runAfter, type: 'Scope', actions },
  [`Fim_${sufixo}`]: { runAfter: { [`Depois_${sufixo}`]: ['Succeeded', 'Failed', 'Skipped', 'TimedOut'] }, type: 'Compose', inputs: 'fim' },
});
const atividade = (acao, tabela, registo, detalhe, quem, runAfter) => criar(ATI, {
  [c('acao')]: acao, [c('tabela')]: tabela, [c('registo')]: registo, [c('detalhe')]: detalhe, [`${PFX}_Utilizador@odata.bind`]: `/${UT}(@{${quem}})`,
}, runAfter);
// Sessão de quem chama, como no 04, e também o cliente da conta (só as contas Cliente o têm)
const SESSAO = "first(outputs('Ler_sessao')?['body/value'])";
const QUEM = "outputs('Ler_quem')?['body']";
const QUEM_ID = `${QUEM}?['${c('utilizadorid')}']`;
const CLIENTE_ID = `${QUEM}?['_${c('cliente')}_value']`;
const validarSessao = (iToken) => ({
  Ler_sessao: dv('ListRecords', {
    entityName: SES, $top: 1, $select: `${c('sessaoid')},_${c('utilizador')}_value`,
    $filter: `${c('testemunho')} eq '@{${aspas(LIMPA(iToken))}}' and ${c('expiraem')} gt @{utcNow()} and ${c('terminadaem')} eq null`,
  }, {}, SEGURO),
  Sem_sessao: se({ equals: ["@length(outputs('Ler_sessao')?['body/value'])", 0] }, { Ler_sessao: ['Succeeded'] }, recusar('A sessão expirou ou não é válida. Entra de novo.', 'sem_sessao')),
  Ler_quem: dv('GetItem', { entityName: UT, recordId: `@${SESSAO}?['_${c('utilizador')}_value']`, $select: `${c('utilizadorid')},${c('nome')},${c('perfil')},${c('estadoconta')},_${c('cliente')}_value` }, { Sem_sessao: ['Succeeded'] }),
  Quem_inativo: se({ not: { equals: [`@${QUEM}?['${c('estadoconta')}']`, CONTA.ativa] } }, { Ler_quem: ['Succeeded'] }, recusar('A tua conta já não está ativa. Fala com o Gestor.', 'quem_inativo')),
});
const lista = (xs) => `createArray(${xs.map((x) => `'${x}'`).join(',')})`;
// Os textos que vão para o Dataverse cortam-se ao tamanho da coluna. take aceita um tamanho maior do que o texto, ao contrário
// de substring, e as duas partes de um if podem ser avaliadas, por isso nada aqui pode falhar com valores vazios.
const corta = (expr, n) => `take(${expr},${n})`;
// Nome de pasta ou de ficheiro sem os carateres que o SharePoint recusa (e sem pontos, que no fim do nome também dão erro)
const limparNome = (expr) => ['"', '*', ':', '<', '>', '?', '/', '\\', '|', '#', '%', '.', '~', '&', '{', '}', '\t'].reduce((e, ch) => `replace(${e},'${ch}','-')`, expr);

// 5 · EvReq_Pedido_Enviar (só Cliente) ------------------------------------------------------------------------------------------
// Entradas: file {name, contentBytes}, 0 Token, 1 PedidoId (vazio na ficha, o id do pedido nos anexos), 2 Papel (ficha ou anexo)
// Tipos admitidos (secção 7 do plano, mais .tif): 22 extensões. Os que o /api/ler-ficha lê são só estes 9; os outros ficam
// «Sem leitura» e a equipa abre-os.
const TIPOS = ['pdf', 'jpg', 'jpeg', 'png', 'gif', 'tif', 'tiff', 'heic', 'webp', 'jxl', 'doc', 'docx', 'rtf', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'txt', 'csv', 'msg', 'eml'];
const LIDOS = ['xlsx', 'ods', 'docx', 'odt', 'pdf', 'txt', 'csv', 'msg', 'eml'];
const MAX_BYTES = 20000000; // 20 MB decimais, como o controlo Anexos (1 MB = 1 000 000 bytes) e o serviço de leitura
const NOME = "trim(coalesce(triggerBody()?['file']?['name'],''))";
const B64 = "string(coalesce(triggerBody()?['file']?['contentBytes'],''))";
const EXT = `toLower(last(split(${NOME},'.')))`;
// Tamanho exato a partir do Base64 (3 bytes por cada 4 carateres, menos o enchimento)
const TAM = `sub(div(mul(length(${B64}),3),4),if(endsWith(${B64},'=='),2,if(endsWith(${B64},'='),1,0)))`;
const E_PAPEL = `toLower(${LIMPA(2)})`;
const PID = LIMPA(1);
const E_FICHA = `equals(${E_PAPEL},'ficha')`;
const E_LIDO = `contains(${lista(LIDOS)},${EXT})`;
const AGORA = "variables('agora')";
const P_SITE = `parameters('${PARAM('site')}')`;
const P_URL = `parameters('${PARAM('url')}')`;
const P_CHAVE = `parameters('${PARAM('chave')}')`;
const CLIENTE_R = "outputs('Ler_cliente')?['body']";
const PEDIDO_R = "outputs('Ler_pedido')?['body']";
const PASTA_CLIENTE = `if(empty(trim(${limparNome(`coalesce(${CLIENTE_R}?['${c('nome')}'],'')`)})),'cliente',${corta(`trim(${limparNome(`${CLIENTE_R}?['${c('nome')}']`)})`, 60)})`;
const PASTA = `concat('/Pedidos/01-Recebidos/',${PASTA_CLIENTE},'/',convertFromUtc(${AGORA},'GMT Standard Time','yyyy'),'/',convertFromUtc(${AGORA},'GMT Standard Time','MM'))`;
// O Validar já garantiu que o nome tem um ponto, por isso lastIndexOf nunca dá -1 aqui
const BASE_NOME = corta(`trim(${limparNome(`substring(${NOME},0,lastIndexOf(${NOME},'.'))`)})`, 80);
// O fragmento único (calculado uma vez por execução) evita que dois envios no mesmo segundo, com o mesmo nome, colidam
const NOME_SP = `concat(convertFromUtc(${AGORA},'GMT Standard Time','yyyyMMdd-HHmmss'),'_',variables('unico'),'_',${E_PAPEL},'_',${BASE_NOME},'.',${EXT})`;
const SP = "outputs('Gravar_sharepoint')?['body']";
// A resposta do serviço só se usa quando é 200 (nos outros casos pode nem ser JSON): fica um objeto vazio
const SC = "outputs('Ler_ficha')?['statusCode']";
const RESP = "outputs('Resposta_ficha')";
const lido = (k, n) => `@if(empty(string(coalesce(${RESP}?['campos']?['${k}'],''))),null,${corta(`string(${RESP}?['campos']?['${k}'])`, n)})`;
const PESSOAS = `string(coalesce(${RESP}?['campos']?['pessoas'],''))`;
const pedidoEnviar = {
  gatilho: gatilhoComFicheiro('Ficheiro', 'A ficha de pedido ou um anexo, até 20 MB', [
    ['Token', 'Testemunho de sessão'], ['PedidoId', 'Vazio ao enviar a ficha; o GUID do pedido ao juntar um anexo'], ['Papel', 'ficha ou anexo'],
  ]),
  acoes: {
    ...comVariaveis({
      Iniciar_agora: variavel('agora', 'string', '@{utcNow()}'),
      Iniciar_unico: variavel('unico', 'string', "@{substring(guid(),0,8)}"),
      Iniciar_pedido: variavel('pedido', 'string', ''),
      Iniciar_numero: variavel('numero', 'string', ''),
    }, {
      ...validarSessao(0),
      So_cliente: se({ or: [
        { not: { equals: [`@${QUEM}?['${c('perfil')}']`, PERFIL.cliente] } },
        { equals: [`@empty(coalesce(${CLIENTE_ID},''))`, true] },
      ] }, { Quem_inativo: ['Succeeded'] }, recusar('Só uma conta de Cliente ligada a um cliente envia pedidos. Fala com o Gestor.', 'so_cliente')),
      Validar: {
        runAfter: { So_cliente: ['Succeeded'] }, type: 'Switch',
        expression: `@if(not(contains(createArray('ficha','anexo'),${E_PAPEL})),'papel',if(and(${E_FICHA},not(empty(${PID}))),'papel',if(and(not(${E_FICHA}),empty(${PID})),'pedido',`
          + `if(or(empty(${NOME}),not(contains(${NOME},'.'))),'nome',if(greater(length(${NOME}),200),'nome_longo',if(not(contains(${lista(TIPOS)},${EXT})),'tipo',`
          + `if(lessOrEquals(${TAM},0),'vazio',if(greater(${TAM},${MAX_BYTES}),'grande','ok'))))))))`,
        cases: {
          papel: { case: 'papel', ...recusar('Pedido inválido: a ficha abre um pedido novo e os anexos juntam-se a um pedido que já existe.', 'papel') },
          pedido: { case: 'pedido', ...recusar('Para juntar um anexo é preciso o pedido a que pertence.', 'pedido') },
          nome: { case: 'nome', ...recusar('O ficheiro tem de ter nome e extensão (por exemplo ficha.xlsx).', 'nome') },
          nome_longo: { case: 'nome_longo', ...recusar('O nome do ficheiro tem mais de 200 carateres: muda-lhe o nome e tenta de novo.', 'nome_longo') },
          tipo: { case: 'tipo', ...recusar(`Este tipo de ficheiro (.@{${EXT}}) não é aceite. Aceitam-se PDF, imagens, Office, OpenDocument, TXT, CSV, MSG e EML.`, 'tipo') },
          vazio: { case: 'vazio', ...recusar('O ficheiro está vazio.', 'vazio') },
          grande: { case: 'grande', ...recusar(`O ficheiro tem @{formatNumber(div(float(${TAM}),1000000),'0.0','pt-PT')} MB. O máximo é 20 MB por ficheiro.`, 'grande') },
        },
        default: { actions: {} },
      },
      Configurado: se({ equals: [`@empty(trim(coalesce(${P_SITE},'')))`, true] }, { Validar: ['Succeeded'] }, recusar('O envio de ficheiros ainda não está configurado. Avisa a GesEventos.', 'configuracao')),
      Ler_cliente: dv('GetItem', { entityName: CLI, recordId: `@${CLIENTE_ID}`, $select: `${c('clienteid')},${c('nome')}` }, { Configurado: ['Succeeded'] }),
      // Um anexo só se junta a um pedido do mesmo cliente, ainda Recebido, e com menos de 5 ficheiros
      E_anexo: se({ equals: [`@${E_FICHA}`, false] }, { Ler_cliente: ['Succeeded'] }, {
        actions: {
          Ler_pedido: dv('GetItem', { entityName: PED, recordId: `@{${PID}}`, $select: `${c('pedidoclienteid')},${c('numero')},${c('estadopedido')},_${c('cliente')}_value` }),
          Pedido_alheio: se({ or: [
            { not: { equals: [`@toLower(string(coalesce(${PEDIDO_R}?['_${c('cliente')}_value'],'')))`, `@toLower(string(${CLIENTE_ID}))`] } },
            { not: { equals: [`@${PEDIDO_R}?['${c('estadopedido')}']`, ESTADO_PEDIDO.recebido] } },
          ] }, { Ler_pedido: ['Succeeded'] }, recusar('Este pedido já não aceita anexos (a GesEventos já o está a tratar).', 'alheio')),
          Listar_ficheiros: dv('ListRecords', { entityName: FIC, $select: c('ficheiropedidoid'), $filter: `_${c('pedido')}_value eq @{${PID}}` }, { Pedido_alheio: ['Succeeded'] }),
          Demasiados: se({ greaterOrEquals: ["@length(outputs('Listar_ficheiros')?['body/value'])", 5] }, { Listar_ficheiros: ['Succeeded'] }, recusar('Este pedido já tem 5 ficheiros (a ficha e 4 anexos).', 'demasiados')),
          Pedido_do_anexo: definir('pedido', `@{${PEDIDO_R}?['${c('pedidoclienteid')}']}`, { Demasiados: ['Succeeded'] }),
          Numero_do_anexo: definir('numero', `@{${PEDIDO_R}?['${c('numero')}']}`, { Pedido_do_anexo: ['Succeeded'] }),
        },
      }),
      // O conector cria as subpastas do cliente, do ano e do mês que faltarem («Add folders if needed»). Conteúdo protegido no histórico.
      Gravar_sharepoint: {
        runAfter: { E_anexo: ['Succeeded'] }, type: 'OpenApiConnection',
        inputs: { host: host('sp', 'CreateFile'), parameters: { dataset: `@${P_SITE}`, folderPath: `@{${PASTA}}`, name: `@{${NOME_SP}}`, body: `@base64ToBinary(${B64})` }, authentication: AUTH },
        runtimeConfiguration: { contentTransfer: { transferMode: 'Chunked' }, ...SEGURO_ENTRADAS },
      },
      Registar: {
        runAfter: { Gravar_sharepoint: ['Succeeded'] }, type: 'Scope',
        actions: {
          E_ficha: se({ equals: [`@${E_FICHA}`, true] }, {}, {
            actions: {
              Criar_pedido: criar(PED, {
                [`${PFX}_Cliente@odata.bind`]: `/${CLI}(@{${CLIENTE_ID}})`,
                [`${PFX}_EnviadoPor@odata.bind`]: `/${UT}(@{${QUEM_ID}})`,
                [c('estadopedido')]: ESTADO_PEDIDO.recebido,
                [c('estadoleitura')]: `@if(${E_LIDO},${LEITURA.porler},${LEITURA.semleitura})`,
              }),
              Pedido_novo: definir('pedido', `@{outputs('Criar_pedido')?['body/${c('pedidoclienteid')}']}`, { Criar_pedido: ['Succeeded'] }),
              Numero_novo: definir('numero', `@{outputs('Criar_pedido')?['body/${c('numero')}']}`, { Pedido_novo: ['Succeeded'] }),
            },
          }),
          Criar_ficheiro: criar(FIC, {
            [c('nome')]: `@{${NOME_SP}}`, [c('nomeoriginal')]: `@{${corta(NOME, 255)}}`, [c('extensao')]: `@{${EXT}}`,
            [c('tamanho')]: `@int(coalesce(${SP}?['Size'],${TAM}))`, [c('papel')]: `@if(${E_FICHA},${PAPEL.ficha},${PAPEL.anexo})`,
            [c('caminho')]: `@{${corta(`string(coalesce(${SP}?['Path'],''))`, 1000)}}`, [c('idsharepoint')]: `@{${corta(`string(coalesce(${SP}?['Id'],''))`, 1000)}}`,
            [c('itemid')]: `@${SP}?['ItemId']`, [c('pasta')]: '01-Recebidos',
            [`${PFX}_Pedido@odata.bind`]: `/${PED}(@{variables('pedido')})`,
          }, { E_ficha: ['Succeeded'] }),
        },
      },
      // Se o registo no Dataverse falhar, o ficheiro não fica sozinho no SharePoint nem o pedido fica sem ficha
      Desfazer: {
        runAfter: { Registar: ['Failed', 'TimedOut'] }, type: 'Scope',
        actions: {
          Apagar_ficheiro_sp: { runAfter: {}, type: 'OpenApiConnection', inputs: { host: host('sp', 'DeleteFile'), parameters: { dataset: `@${P_SITE}`, id: `@${SP}?['Id']` }, authentication: AUTH } },
          Apagar_pedido: se({ and: [{ equals: [`@${E_FICHA}`, true] }, { equals: ["@empty(variables('pedido'))", false] }] }, { Apagar_ficheiro_sp: ['Succeeded', 'Failed', 'TimedOut'] }, {
            actions: { Apagar_pedido_novo: dv('DeleteRecord', { entityName: PED, recordId: "@variables('pedido')" }) },
          }),
          Responder_falha_registo: responder({ resultado: 'erro', mensagem: 'Não foi possível registar o ficheiro, por isso não ficou gravado. Tenta de novo.' }, { Apagar_pedido: ['Succeeded', 'Failed', 'TimedOut', 'Skipped'] }),
          Terminar_falha_registo: terminar({ Responder_falha_registo: ['Succeeded'] }),
        },
      },
      Responder_ok: responder({
        resultado: 'ok', id: "@{variables('pedido')}",
        mensagem: `@{if(${E_FICHA},concat('Pedido ',variables('numero'),' enviado. ',if(${E_LIDO},'A GesEventos vai ler a ficha e confirmar o pedido.','Este tipo de ficheiro não se lê sozinho: a equipa da GesEventos vai abri-lo.')),concat('Anexo junto ao pedido ',variables('numero'),'.'))}`,
      }, { Registar: ['Succeeded'] }),
      ...depoisDaResposta('enviado', { Responder_ok: ['Succeeded'] }, {
        Atividade_enviado: atividade(`@{if(${E_FICHA},'Pedido recebido','Anexo recebido')}`, 'Pedido do cliente', "@{variables('numero')}",
          `Cliente @{${CLIENTE_R}?['${c('nome')}']}. Ficheiro .@{${EXT}}, @{${TAM}} bytes.`, QUEM_ID, {}),
        // A leitura só se faz na ficha, num formato que o serviço lê, e com o serviço configurado
        Ler: se({ and: [{ equals: [`@${E_FICHA}`, true] }, { equals: [`@${E_LIDO}`, true] }] }, { Atividade_enviado: ['Succeeded', 'Failed'] }, {
          actions: {
            Servico_configurado: se({ or: [{ equals: [`@empty(trim(coalesce(${P_CHAVE},'')))`, true] }, { equals: [`@startsWith(toLower(trim(coalesce(${P_URL},''))),'https://')`, false] }] }, {}, {
              actions: { Avisar_sem_servico: atualizar(PED, "@variables('pedido')", { [c('estadoleitura')]: LEITURA.semleitura, [c('avisosleitura')]: 'A leitura automática ainda não está configurada (falta a chave ou o endereço https:// do serviço): a equipa lê a ficha.' }) },
            }, {
              actions: {
                // Corpo em binário, como expressão inteira (dentro de @{…} seguiria como texto). Entradas protegidas: chave e conteúdo.
                Ler_ficha: {
                  runAfter: {}, type: 'Http', runtimeConfiguration: SEGURO_ENTRADAS,
                  inputs: { method: 'POST', uri: `@{concat(${P_URL},'/api/ler-ficha')}`, headers: { 'x-api-key': `@{${P_CHAVE}}`, 'Content-Type': 'application/octet-stream', 'x-nome-ficheiro': `@{encodeUriComponent(${NOME})}` }, body: `@base64ToBinary(${B64})` },
                },
                Resposta_ficha: { runAfter: { Ler_ficha: ['Succeeded', 'Failed', 'TimedOut'] }, type: 'Compose', inputs: `@if(equals(${SC},200),body('Ler_ficha'),json('{}'))` },
                Gravar_leitura: atualizar(PED, "@variables('pedido')", {
                  [c('estadoleitura')]: `@if(equals(${SC},200),if(equals(${RESP}?['lido'],true),${LEITURA.lida},${LEITURA.incompleta}),if(equals(${SC},415),${LEITURA.semleitura},${LEITURA.erro}))`,
                  [c('tipopedidolido')]: lido('tipo_pedido', 100), [c('recursolido')]: lido('recurso', 200), [c('datalida')]: lido('data', 20),
                  [c('horainiciolida')]: lido('hora_inicio', 10), [c('horafimlida')]: lido('hora_fim', 10),
                  [c('pessoaslidas')]: `@if(isInt(${PESSOAS}),int(if(isInt(${PESSOAS}),${PESSOAS},'0')),null)`,
                  [c('equipamentolido')]: lido('equipamento_extra', 2000), [c('observacoeslidas')]: lido('observacoes', 4000), [c('contactolido')]: lido('contacto', 200),
                  [c('camposemfalta')]: `@{${corta(`join(coalesce(${RESP}?['em_falta'],json('[]')),', ')`, 500)}}`,
                  [c('avisosleitura')]: `@{${corta(`if(equals(${SC},200),join(coalesce(${RESP}?['avisos'],json('[]')),'; '),if(equals(${SC},415),'Formato que o serviço não lê: a equipa abre o ficheiro.',concat('O serviço de leitura respondeu ',string(coalesce(${SC},'sem resposta')),'. A equipa lê a ficha.')))`, 2000)}}`,
                  [c('leiturajson')]: `@{${corta(`if(equals(${SC},200),string(${RESP}),concat('HTTP ',string(coalesce(${SC},'sem resposta')),' ',string(coalesce(body('Ler_ficha'),''))))`, 20000)}}`,
                }, { Resposta_ficha: ['Succeeded'] }),
                Gravar_sha: se({ equals: [`@empty(string(coalesce(${RESP}?['sha256'],'')))`, false] }, { Gravar_leitura: ['Succeeded'] }, {
                  actions: { Gravar_sha_ficheiro: atualizar(FIC, `@outputs('Criar_ficheiro')?['body/${c('ficheiropedidoid')}']`, { [c('sha256')]: `@{${corta(`string(${RESP}?['sha256'])`, 64)}}` }) },
                }),
              },
            }),
          },
        }),
      }),
    }),
    ...erroTecnico('Não foi possível enviar o ficheiro. Confirma a tua ligação à internet e tenta de novo. Se o erro continuar, avisa a GesEventos.'),
  },
};

// 5b · EvReq_Pedido_Preencher (só Cliente): o mesmo pedido, com os campos da ficha escritos no formulário da app ----------------
// Entradas (texto): 0 Token, 1 TipoPedido, 2 Recurso, 3 Data (AAAA-MM-DD), 4 HoraInicio (hh:mm), 5 HoraFim, 6 Pessoas, 7 Equipamento,
// 8 Observacoes, 9 Contacto. Os obrigatórios são os mesmos da ficha. Os dados vão para as mesmas colunas (…Lido) e o estado da
// leitura fica «Preenchido na app», para a equipa e as estatísticas tratarem os dois caminhos da mesma maneira. Os anexos
// juntam-se depois com o EvReq_Pedido_Enviar (papel anexo), como num pedido com ficha.
const CAMPOS_FORM = [['tipo_pedido', 1, 100], ['recurso', 2, 200], ['data', 3, 20], ['hora_inicio', 4, 10], ['hora_fim', 5, 10], ['pessoas', 6, 10],
  ['equipamento_extra', 7, 2000], ['observacoes', 8, 4000], ['contacto', 9, 200]];
const F = (k) => corta(LIMPA(CAMPOS_FORM.find((x) => x[0] === k)[1]), CAMPOS_FORM.find((x) => x[0] === k)[2]);
const HORA = (i) => `and(equals(length(${LIMPA(i)}),5),equals(substring(concat(${LIMPA(i)},'xxxxx'),2,1),':'),isInt(substring(concat(${LIMPA(i)},'xxxxx'),0,2)),isInt(substring(concat(${LIMPA(i)},'xxxxx'),3,2)))`;
const DATA_OK = `and(equals(length(${LIMPA(3)}),10),isInt(replace(${LIMPA(3)},'-','')),equals(substring(concat(${LIMPA(3)},'xxxxxxxxxx'),4,1),'-'),equals(substring(concat(${LIMPA(3)},'xxxxxxxxxx'),7,1),'-'))`;
const pedidoPreencher = {
  gatilho: gatilhoTexto([['Token', 'Testemunho de sessão'], ['TipoPedido', 'Tipo de pedido'], ['Recurso', 'Nome do recurso'], ['Data', 'Dia, AAAA-MM-DD'],
    ['HoraInicio', 'Hora de início, hh:mm'], ['HoraFim', 'Hora de fim, hh:mm'], ['Pessoas', 'Número de pessoas (pode ir vazio)'], ['Equipamento', 'Equipamento extra (pode ir vazio)'],
    ['Observacoes', 'Observações (pode ir vazio)'], ['Contacto', 'Contacto (pode ir vazio)']]),
  acoes: {
    ...comVariaveis({ Iniciar_agora_p: variavel('agora', 'string', '@{utcNow()}') }, {
      ...validarSessao(0),
      So_cliente: se({ or: [
        { not: { equals: [`@${QUEM}?['${c('perfil')}']`, PERFIL.cliente] } },
        { equals: [`@empty(coalesce(${CLIENTE_ID},''))`, true] },
      ] }, { Quem_inativo: ['Succeeded'] }, recusar('Só uma conta de Cliente ligada a um cliente envia pedidos. Fala com o Gestor.', 'so_cliente')),
      // A app já valida tudo isto: aqui repete-se porque o fluxo pode ser chamado sem a app
      Validar: {
        runAfter: { So_cliente: ['Succeeded'] }, type: 'Switch',
        expression: `@if(or(empty(${LIMPA(1)}),empty(${LIMPA(2)}),empty(${LIMPA(3)}),empty(${LIMPA(4)}),empty(${LIMPA(5)})),'falta',if(not(${DATA_OK}),'data',`
          + `if(less(${LIMPA(3)},convertFromUtc(${AGORA},'GMT Standard Time','yyyy-MM-dd')),'passado',if(or(not(${HORA(4)}),not(${HORA(5)})),'hora',`
          + `if(lessOrEquals(${LIMPA(5)},${LIMPA(4)}),'ordem',if(and(not(empty(${LIMPA(6)})),not(isInt(if(empty(${LIMPA(6)}),'0',${LIMPA(6)})))),'pessoas','ok'))))))`,
        cases: {
          falta: { case: 'falta', ...recusar('Preenche o tipo de pedido, o recurso, o dia e as horas de início e de fim.', 'falta') },
          data: { case: 'data', ...recusar('O dia não é válido.', 'data') },
          passado: { case: 'passado', ...recusar('O dia do pedido já passou.', 'passado') },
          hora: { case: 'hora', ...recusar('As horas têm de estar no formato hh:mm.', 'hora') },
          ordem: { case: 'ordem', ...recusar('A hora de fim tem de ser depois da hora de início.', 'ordem') },
          pessoas: { case: 'pessoas', ...recusar('O número de pessoas tem de ser um número inteiro.', 'pessoas') },
        },
        default: { actions: {} },
      },
      Ler_cliente: dv('GetItem', { entityName: CLI, recordId: `@${CLIENTE_ID}`, $select: `${c('clienteid')},${c('nome')}` }, { Validar: ['Succeeded'] }),
      // O mesmo formato que a resposta do /api/ler-ficha (campos), com a origem, para a auditoria e as estatísticas
      Leitura_app: { runAfter: { Ler_cliente: ['Succeeded'] }, type: 'Compose', inputs: { origem: 'app', lido: true, campos: Object.fromEntries(CAMPOS_FORM.map(([k]) => [k, `@{${F(k)}}`])) } },
      Criar_pedido_app: criar(PED, {
        [`${PFX}_Cliente@odata.bind`]: `/${CLI}(@{${CLIENTE_ID}})`,
        [`${PFX}_EnviadoPor@odata.bind`]: `/${UT}(@{${QUEM_ID}})`,
        [c('estadopedido')]: ESTADO_PEDIDO.recebido, [c('estadoleitura')]: LEITURA.app,
        [c('tipopedidolido')]: `@{${F('tipo_pedido')}}`, [c('recursolido')]: `@{${F('recurso')}}`, [c('datalida')]: `@{${F('data')}}`,
        [c('horainiciolida')]: `@{${F('hora_inicio')}}`, [c('horafimlida')]: `@{${F('hora_fim')}}`,
        [c('pessoaslidas')]: `@if(empty(${LIMPA(6)}),null,int(if(isInt(${LIMPA(6)}),${LIMPA(6)},'0')))`,
        [c('equipamentolido')]: `@{${F('equipamento_extra')}}`, [c('observacoeslidas')]: `@{${F('observacoes')}}`, [c('contactolido')]: `@{${F('contacto')}}`,
        [c('leiturajson')]: `@{${corta("string(outputs('Leitura_app'))", 20000)}}`,
      }, { Leitura_app: ['Succeeded'] }),
      Responder_ok_app: responder({
        resultado: 'ok', id: `@{outputs('Criar_pedido_app')?['body/${c('pedidoclienteid')}']}`,
        mensagem: `Pedido @{outputs('Criar_pedido_app')?['body/${c('numero')}']} enviado. A GesEventos vai confirmar o pedido.`,
      }, { Criar_pedido_app: ['Succeeded'] }),
      ...depoisDaResposta('preenchido', { Responder_ok_app: ['Succeeded'] }, {
        Atividade_preenchido: atividade('Pedido preenchido na app', 'Pedido do cliente', `@{outputs('Criar_pedido_app')?['body/${c('numero')}']}`,
          `Cliente @{${CLIENTE_R}?['${c('nome')}']}. @{${F('recurso')}}, @{${F('data')}} @{${F('hora_inicio')}}-@{${F('hora_fim')}}.`, QUEM_ID, {}),
      }),
    }),
    ...erroTecnico('Não foi possível enviar o pedido. Tenta de novo dentro de momentos. Se o erro continuar, avisa a GesEventos.'),
  },
};

// 5c · EvReq_Pedido_Modelos: endereço da biblioteca Modelos (ficha em branco), lido da variável de ambiente do site ------------
// Assim o endereço do SharePoint nunca fica escrito na app (nem no repositório público).
const pedidoModelos = {
  gatilho: gatilhoTexto([['Token', 'Testemunho de sessão']]),
  acoes: {
    ...comVariaveis({ Iniciar_agora_m: variavel('agora', 'string', '@{utcNow()}') }, {
      ...validarSessao(0),
      Configurado_m: se({ equals: [`@empty(trim(coalesce(${P_SITE},'')))`, true] }, { Quem_inativo: ['Succeeded'] }, recusar('As fichas em branco ainda não estão configuradas. Avisa a GesEventos.', 'configuracao_m')),
      Responder_modelos: responder({ resultado: 'ok', mensagem: '', id: `@{concat(trim(${P_SITE}),'/${'Modelos'}')}` }, { Configurado_m: ['Succeeded'] }),
    }),
    ...erroTecnico('Não foi possível obter as fichas em branco. Tenta de novo dentro de momentos.'),
  },
};

// 5d · EvReq_Modelos_Recursos: a lista de recursos da ficha Excel em branco acompanha o Dataverse ------------------------------
// A ficha (biblioteca Modelos) tem uma folha escondida «Listas» com a tabela tblRecursos (Recurso, Lote). Quando um recurso é
// criado, alterado ou apagado, o fluxo lê as salas e equipamentos que não estão inativos e, se a lista mudou, acrescenta as
// linhas novas (Lote = esta execução) e só depois apaga as antigas pelo Lote: a tabela nunca fica vazia. A biblioteca e o
// ficheiro: a biblioteca vem da variável «Biblioteca Modelos (id)» e o ficheiro procura-se em cada execução pelo caminho, porque
// o 07 pode voltar a gravar a ficha.
// Uma execução de cada vez; as que ficam à espera e já encontram a lista certa acabam logo (uma leitura só).
const REC = await conjunto('Recurso');
const FICHA_XLSX = 'Ficha_pedido_GesEventos.xlsx';
const TIPO_RECURSO = { sala: OPC, equipamento: OPC + 1, consumivel: OPC + 2 };
const ESTADO_RECURSO = { inativo: OPC + 2 };
const ONDE = () => ({ source: `@${P_SITE}`, drive: `@${P_BIB}`, file: `@{outputs('Ler_ficheiro')?['body/Id']}`, table: 'tblRecursos' });
const xl = (op, parameters, runAfter) => ({ runAfter, type: 'OpenApiConnection', inputs: { host: host('xl', op), parameters: { ...ONDE(), ...parameters }, authentication: AUTH } });
const modelosRecursos = {
  gatilho: {
    Ao_mudar_recurso: {
      type: 'OpenApiConnectionWebhook', runtimeConfiguration: { concurrency: { runs: 1 } },
      inputs: { host: host('dv', 'SubscribeWebhookTrigger'), parameters: { 'subscriptionRequest/message': 7, 'subscriptionRequest/entityname': c('recurso'), 'subscriptionRequest/scope': 4, 'subscriptionRequest/filteringattributes': [c('nome'), c('tipo'), c('estado')].join(',') }, authentication: AUTH },
    },
  },
  acoes: {
    Ler_recursos: dv('ListRecords', { entityName: REC, $select: `${c('nome')},${c('tipo')}`, $top: 500, $orderby: `${c('tipo')} asc,${c('nome')} asc`,
      $filter: `${c('tipo')} ne ${TIPO_RECURSO.consumivel} and ${c('estado')} ne ${ESTADO_RECURSO.inativo}` }),
    Nomes_novos: { runAfter: { Ler_recursos: ['Succeeded'] }, type: 'Select', inputs: { from: "@outputs('Ler_recursos')?['body/value']", select: `@trim(coalesce(item()?['${c('nome')}'],''))` } },
    Sem_recursos: se({ equals: ["@length(body('Nomes_novos'))", 0] }, { Nomes_novos: ['Succeeded'] }, { actions: { Terminar_sem_recursos: terminar({}) } }),
    // O Id que o SharePoint devolve serve de ficheiro ao conector Excel (Microsoft Learn, «macro-enabled files in Power Automate»)
    Ler_ficheiro: { runAfter: { Sem_recursos: ['Succeeded'] }, type: 'OpenApiConnection', inputs: { host: host('sp', 'GetFileMetadataByPath'), parameters: { dataset: `@${P_SITE}`, path: `/Modelos/${FICHA_XLSX}` }, authentication: AUTH } },
    Ler_linhas: xl('GetItems', {}, { Ler_ficheiro: ['Succeeded'] }),
    Nomes_atuais: { runAfter: { Ler_linhas: ['Succeeded'] }, type: 'Select', inputs: { from: "@outputs('Ler_linhas')?['body/value']", select: "@trim(coalesce(item()?['Recurso'],''))" } },
    Lista_igual: se({ equals: ["@join(body('Nomes_novos'),'|')", "@join(body('Nomes_atuais'),'|')"] }, { Nomes_atuais: ['Succeeded'] }, { actions: { Terminar_igual: terminar({}) } }),
    Acrescentar: {
      runAfter: { Lista_igual: ['Succeeded'] }, type: 'Foreach', foreach: "@body('Nomes_novos')", runtimeConfiguration: { concurrency: { repetitions: 1 } },
      actions: { Acrescentar_linha: xl('AddRowV2', { item: { Recurso: "@{items('Acrescentar')}", Lote: "@{workflow()?['run']?['name']}" } }, {}) },
    },
    Apagar_antigas: {
      runAfter: { Acrescentar: ['Succeeded'] }, type: 'Foreach', foreach: "@outputs('Ler_linhas')?['body/value']", runtimeConfiguration: { concurrency: { repetitions: 1 } },
      actions: { Apagar_linha: xl('DeleteItem', { idColumn: 'Lote', id: "@{items('Apagar_antigas')?['Lote']}" }, {}) },
    },
  },
};

if (comExcel && !BIB.valor) avisos.push(`Falta o valor de «${BIB.mostraAtual}» (${BIB.schema}), por isso o fluxo EvReq_Modelos_Recursos ficou de fora. `
  + 'Copia o identificador b!… que o 07 mostra no fim para Soluções › DACEventReq › Variáveis de ambiente › Biblioteca Modelos (id) › Valor atual › + Novo valor, e corre o 08 outra vez.');

// 5e · EvReq_Pedido_Decidir (Funcionário e Gestor): a equipa trata um pedido do cliente (C2) ----------------------------------
// Entradas (texto): 0 Token, 1 PedidoId, 2 Acao (analisar, converter ou recusar), 3 ReservaId (só em converter: a reserva que o
// EvReq_Reserva_Criar acabou de criar), 4 Motivo (só em recusar, vai no e-mail ao cliente).
//   analisar  Recebido → Em análise. Os ficheiros passam para 02-EmValidacao.
//   converter Recebido ou Em análise → Convertido em reserva, com a reserva ligada (do mesmo cliente). Ficheiros em 03-Confirmados.
//   recusar   Recebido ou Em análise → Recusado, com o motivo. Ficheiros em 09-Rejeitados.
// Converter e recusar avisam o cliente por e-mail. Os ficheiros mudam de pasta depois da resposta (não contam para os 120 s da
// app): lê-se o conteúdo, grava-se na pasta nova (o conector cria as subpastas do cliente, do ano e do mês), atualiza-se o
// registo e só depois se apaga o original. Se uma cópia falhar, o original fica onde estava e o registo não muda.
const RES = await conjunto('Reserva');
const D_ACAO = `toLower(${LIMPA(2)})`;
const D_PID = LIMPA(1);
const D_RID = LIMPA(3);
const D_MOTIVO = corta(LIMPA(4), 2000);
const PD = "first(outputs('Ler_pedido_d')?['body/value'])";
const PD_NUM = `${PD}?['${c('numero')}']`;
const PD_EST = `${PD}?['${c('estadopedido')}']`;
const RV_D = "first(outputs('Ler_reserva_d')?['body/value'])";
const CLI_D = "outputs('Ler_cliente_d')?['body']";
const EMAIL_C = `trim(coalesce(${CLI_D}?['${c('email')}'],''))`;
const DESTINO = "variables('destino')";
const html = (e) => `replace(replace(replace(string(${e}),'&','&amp;'),'<','&lt;'),'>','&gt;')`;
// Pasta nova do ficheiro: a mesma subpasta do cliente, do ano e do mês, debaixo da pasta de estado nova. O início fica sempre
// dentro do texto (as duas partes de um if podem ser avaliadas), e sem subpasta reconhecida fica só a pasta de estado.
const FI = (k) => `items('Mover')?['${c(k)}']`;
const DIR_I = `substring(${FI('caminho')},0,max(0,lastIndexOf(${FI('caminho')},'/')))`;
const MARCA_I = `concat('/',${FI('pasta')},'/')`;
const INICIO_I = `min(length(${DIR_I}),max(0,add(indexOf(${DIR_I},${MARCA_I}),add(length(${FI('pasta')}),1))))`;
const RESTO_I = `if(less(indexOf(${DIR_I},${MARCA_I}),0),'',substring(${DIR_I},${INICIO_I},sub(length(${DIR_I}),${INICIO_I})))`;
const PASTA_NOVA = `concat('/Pedidos/',${DESTINO},${RESTO_I})`;
const COPIA = "outputs('Gravar_copia')?['body']";
const sp = (op, parameters, runAfter, extra = {}) => ({ runAfter, type: 'OpenApiConnection', inputs: { host: host('sp', op), parameters: { dataset: `@${P_SITE}`, ...parameters }, authentication: AUTH }, ...extra });
const pedidoDecidir = {
  gatilho: gatilhoTexto([['Token', 'Testemunho de sessão'], ['PedidoId', 'GUID do pedido do cliente'], ['Acao', 'analisar, converter ou recusar'],
    ['ReservaId', 'GUID da reserva criada (só em converter; vazio nos outros)'], ['Motivo', 'Motivo da recusa (só em recusar; vazio nos outros)']]),
  acoes: {
    ...comVariaveis({
      Iniciar_destino: variavel('destino', 'string', `@{if(equals(${D_ACAO},'analisar'),'02-EmValidacao',if(equals(${D_ACAO},'converter'),'03-Confirmados','09-Rejeitados'))}`),
      Iniciar_reserva_num: variavel('reservanum', 'string', ''),
    }, {
      ...validarSessao(0),
      So_equipa: se({ not: { contains: [`@${lista([PERFIL.funcionario, PERFIL.gestor].map(String))}`, `@{${QUEM}?['${c('perfil')}']}`] } }, { Quem_inativo: ['Succeeded'] },
        recusar('Só o Funcionário e o Gestor tratam os pedidos dos clientes.', 'so_equipa')),
      Validar: {
        runAfter: { So_equipa: ['Succeeded'] }, type: 'Switch',
        expression: `@if(not(contains(createArray('analisar','converter','recusar'),${D_ACAO})),'acao',if(empty(${D_PID}),'pedido',`
          + `if(and(equals(${D_ACAO},'recusar'),less(length(${LIMPA(4)}),3)),'motivo',if(and(equals(${D_ACAO},'converter'),empty(${D_RID})),'reserva','ok'))))`,
        cases: {
          acao: { case: 'acao', ...recusar('Ação inválida: começar a tratar, converter em reserva ou recusar.', 'acao') },
          pedido: { case: 'pedido', ...recusar('Escolhe o pedido a tratar.', 'pedido') },
          motivo: { case: 'motivo', ...recusar('Escreve o motivo da recusa (vai no e-mail ao cliente).', 'motivo') },
          reserva: { case: 'reserva', ...recusar('Falta a reserva criada a partir do pedido.', 'reserva') },
        },
        default: { actions: {} },
      },
      Ler_pedido_d: dv('ListRecords', { entityName: PED, $top: 1, $select: `${c('pedidoclienteid')},${c('numero')},${c('estadopedido')},_${c('cliente')}_value`,
        $filter: `${c('pedidoclienteid')} eq @{${D_PID}}` }, { Validar: ['Succeeded'] }),
      Sem_pedido: se({ equals: ["@length(outputs('Ler_pedido_d')?['body/value'])", 0] }, { Ler_pedido_d: ['Succeeded'] }, recusar('Este pedido já não existe.', 'sem_pedido')),
      // Começar a tratar só a partir de Recebido; converter e recusar a partir de Recebido ou Em análise. Se outra pessoa já o
      // tratou entretanto, recusa (a app relê a lista).
      Estado_errado: se({ not: { equals: [`@or(and(equals(${D_ACAO},'analisar'),equals(${PD_EST},${ESTADO_PEDIDO.recebido})),and(not(equals(${D_ACAO},'analisar')),or(equals(${PD_EST},${ESTADO_PEDIDO.recebido}),equals(${PD_EST},${ESTADO_PEDIDO.emanalise}))))`, true] } },
        { Sem_pedido: ['Succeeded'] }, recusar('Este pedido já foi tratado (talvez por outra pessoa). Carrega em Atualizar para veres o estado atual.', 'estado')),
      // A reserva tem de existir e ser do mesmo cliente do pedido
      E_converter: se({ equals: [`@${D_ACAO}`, 'converter'] }, { Estado_errado: ['Succeeded'] }, {
        actions: {
          Ler_reserva_d: dv('ListRecords', { entityName: RES, $top: 1, $select: `${c('reservaid')},${c('numero')},_${c('cliente')}_value`, $filter: `${c('reservaid')} eq @{${D_RID}}` }),
          Reserva_alheia: se({ or: [
            { equals: ["@length(outputs('Ler_reserva_d')?['body/value'])", 0] },
            { not: { equals: [`@toLower(string(coalesce(${RV_D}?['_${c('cliente')}_value'],'')))`, `@toLower(string(${PD}?['_${c('cliente')}_value']))`] } },
          ] }, { Ler_reserva_d: ['Succeeded'] }, recusar('A reserva não existe ou é de outro cliente.', 'reserva_alheia')),
          Numero_reserva: definir('reservanum', `@{${RV_D}?['${c('numero')}']}`, { Reserva_alheia: ['Succeeded'] }),
        },
      }),
      Ler_cliente_d: dv('GetItem', { entityName: CLI, recordId: `@${PD}?['_${c('cliente')}_value']`, $select: `${c('clienteid')},${c('nome')},${c('email')}` }, { E_converter: ['Succeeded'] }),
      Aplicar: {
        runAfter: { Ler_cliente_d: ['Succeeded'] }, type: 'Switch', expression: `@${D_ACAO}`,
        cases: {
          Analisar_pedido: { case: 'analisar', actions: { Gravar_analisar: atualizar(PED, `@${PD}?['${c('pedidoclienteid')}']`, { [c('estadopedido')]: ESTADO_PEDIDO.emanalise }) } },
          Converter_pedido: { case: 'converter', actions: { Gravar_converter: atualizar(PED, `@${PD}?['${c('pedidoclienteid')}']`, { [c('estadopedido')]: ESTADO_PEDIDO.convertido, [`${PFX}_Reserva@odata.bind`]: `/${RES}(@{${D_RID}})` }) } },
          Recusar_pedido: { case: 'recusar', actions: { Gravar_recusar: atualizar(PED, `@${PD}?['${c('pedidoclienteid')}']`, { [c('estadopedido')]: ESTADO_PEDIDO.recusado, [c('motivorecusa')]: `@{${D_MOTIVO}}` }) } },
        },
        default: { actions: {} },
      },
      Responder_ok_d: responder({
        resultado: 'ok', id: `@{${PD}?['${c('pedidoclienteid')}']}`,
        mensagem: `Pedido @{${PD_NUM}} @{if(equals(${D_ACAO},'analisar'),'em análise.',if(equals(${D_ACAO},'converter'),concat('ligado à reserva ',variables('reservanum'),'.'),'recusado.'))}`
          + `@{if(equals(${D_ACAO},'analisar'),'',if(empty(${EMAIL_C}),' O cliente não tem e-mail: avisa-o por telefone.',' Segue um e-mail para o cliente.'))}`,
      }, { Aplicar: ['Succeeded'] }),
      ...depoisDaResposta('decidido', { Responder_ok_d: ['Succeeded'] }, {
        Atividade_decidido: atividade(`Pedido: @{${D_ACAO}}`, 'Pedido do cliente', `@{${PD_NUM}}`,
          `Cliente @{${CLI_D}?['${c('nome')}']}.@{if(empty(variables('reservanum')),'',concat(' Reserva ',variables('reservanum'),'.'))}@{if(empty(${D_MOTIVO}),'',concat(' Motivo: ',${D_MOTIVO}))}`, QUEM_ID, {}),
        Listar_ficheiros_d: dv('ListRecords', { entityName: FIC, $select: `${c('ficheiropedidoid')},${c('nome')},${c('caminho')},${c('idsharepoint')},${c('pasta')}`,
          $filter: `_${c('pedido')}_value eq @{${PD}?['${c('pedidoclienteid')}']}` }, { Atividade_decidido: ['Succeeded', 'Failed'] }),
        Mover: {
          runAfter: { Listar_ficheiros_d: ['Succeeded'] }, type: 'Foreach', foreach: "@outputs('Listar_ficheiros_d')?['body/value']", runtimeConfiguration: { concurrency: { repetitions: 1 } },
          actions: {
            Mudar_pasta: se({ and: [
              { not: { equals: [`@${FI('pasta')}`, `@${DESTINO}`] } },
              { equals: [`@empty(coalesce(${FI('idsharepoint')},''))`, false] },
              { equals: [`@empty(coalesce(${FI('caminho')},''))`, false] },
            ] }, {}, {
              actions: {
                Ler_conteudo: sp('GetFileContent', { id: `@${FI('idsharepoint')}`, inferContentType: false }, {}, { runtimeConfiguration: SEGURO }),
                Gravar_copia: sp('CreateFile', { folderPath: `@{${PASTA_NOVA}}`, name: `@{${FI('nome')}}`, body: "@body('Ler_conteudo')" }, { Ler_conteudo: ['Succeeded'] },
                  { runtimeConfiguration: { contentTransfer: { transferMode: 'Chunked' }, ...SEGURO_ENTRADAS } }),
                Gravar_pasta: atualizar(FIC, `@${FI('ficheiropedidoid')}`, {
                  [c('pasta')]: `@{${DESTINO}}`, [c('caminho')]: `@{${corta(`string(coalesce(${COPIA}?['Path'],''))`, 1000)}}`,
                  [c('idsharepoint')]: `@{${corta(`string(coalesce(${COPIA}?['Id'],''))`, 1000)}}`, [c('itemid')]: `@${COPIA}?['ItemId']`,
                }, { Gravar_copia: ['Succeeded'] }),
                // Se o registo não mudar, apaga-se a cópia e o original fica (o registo continua a apontar para ele)
                Apagar_original: sp('DeleteFile', { id: `@${FI('idsharepoint')}` }, { Gravar_pasta: ['Succeeded'] }),
                Apagar_copia: sp('DeleteFile', { id: `@${COPIA}?['Id']` }, { Gravar_pasta: ['Failed', 'TimedOut'] }),
              },
            }),
          },
        },
        Atividade_mover_falhou: atividade('Pedido: ficheiros por mover', 'Pedido do cliente', `@{${PD_NUM}}`,
          `Não foi possível pôr todos os ficheiros em @{${DESTINO}}. Vê a execução do fluxo EvReq_Pedido_Decidir.`, QUEM_ID, { Mover: ['Failed', 'TimedOut'] }),
        // RF11: e-mail ao cliente quando o pedido dá uma reserva ou é recusado, se o cliente tiver e-mail
        Avisar_cliente_d: se({ and: [{ not: { equals: [`@${D_ACAO}`, 'analisar'] } }, { equals: [`@empty(${EMAIL_C})`, false] }] },
          { Mover: ['Succeeded', 'Failed', 'TimedOut', 'Skipped'], Atividade_mover_falhou: ['Succeeded', 'Failed', 'Skipped'] }, {
            actions: {
              Email_cliente_d: {
                runAfter: {}, type: 'OpenApiConnection',
                inputs: { host: host('ol', 'SendEmailV2'), authentication: AUTH, parameters: {
                  'emailMessage/To': `@{${EMAIL_C}}`, 'emailMessage/Importance': 'Normal',
                  'emailMessage/Subject': `DACEventReq: pedido @{${PD_NUM}} @{if(equals(${D_ACAO},'converter'),'com reserva','recusado')}`,
                  'emailMessage/Body': `<p>Olá, @{${html(`${CLI_D}?['${c('nome')}']`)}}.</p>`
                    + `@{if(equals(${D_ACAO},'converter'),concat('<p>O teu pedido <b>',${PD_NUM},'</b> deu origem à reserva <b>',variables('reservanum'),'</b>. A GesEventos vai confirmá-la e recebes outro e-mail quando estiver confirmada.</p>'),`
                    + `concat('<p>O teu pedido <b>',${PD_NUM},'</b> foi <b>recusado</b> pela GesEventos.</p><p>Motivo: ',${html(D_MOTIVO)},'</p>'))}`
                    + '<p>Podes acompanhar os teus pedidos na app DACEventReq. Para qualquer dúvida, responde a este e-mail ou contacta a GesEventos.</p>',
                } },
              },
            },
          }),
      }),
    }),
    ...erroTecnico('Não foi possível tratar o pedido. Carrega em Atualizar e tenta de novo.'),
  },
};

// 6 · Criar ou atualizar o fluxo e ligá-lo ------------------------------------------------------------------------------------
const FLUXOS = [
  { nome: 'EvReq_Pedido_Enviar', desc: 'DACEventReq · RF07 a RF10. O Cliente envia a ficha de pedido (cria o pedido) ou um anexo. Grava no SharePoint, regista no Dataverse e lê a ficha no /api/ler-ficha depois de responder.', refs: { ...ref('dv'), ...ref('sp') }, def: def(pedidoEnviar) },
  { nome: 'EvReq_Pedido_Preencher', desc: 'DACEventReq · RF07. O Cliente preenche na app os campos da ficha de pedido (cria o pedido, estado da leitura «Preenchido na app»).', refs: { ...ref('dv') }, def: def(pedidoPreencher) },
  { nome: 'EvReq_Pedido_Modelos', desc: 'DACEventReq · RF07. Devolve à app o endereço da biblioteca Modelos (ficha de pedido em branco), lido da variável de ambiente do site.', refs: { ...ref('dv') }, def: def(pedidoModelos) },
  { nome: 'EvReq_Pedido_Decidir', desc: 'DACEventReq · RF09 a RF11. A equipa trata um pedido do cliente: começa a tratar, liga-o à reserva criada ou recusa-o. Muda os ficheiros de pasta no SharePoint e avisa o cliente por e-mail.', refs: { ...ref('dv'), ...ref('sp'), ...ref('ol') }, def: def(pedidoDecidir) },
  ...(comExcel && BIB.valor ? [{ nome: 'EvReq_Modelos_Recursos', desc: 'DACEventReq · RF07. Quando um recurso muda, reescreve a lista de recursos (folha escondida Listas, tabela tblRecursos) da ficha Excel em branco da biblioteca Modelos.', refs: { ...ref('dv'), ...ref('sp'), ...ref('xl') }, def: defBib(modelosRecursos) }] : []),
];
const ids = {};
for (const f of FLUXOS) {
  const clientdata = JSON.stringify({ properties: { connectionReferences: f.refs, definition: f.def, templateName: null }, schemaVersion: '1.0.0.0' });
  const ex = (await get('workflows?$select=workflowid,statecode&$filter=' + encodeURIComponent(`category eq 5 and name eq '${f.nome}'`))).value[0];
  if (ex) {
    // Desligar e ligar outra vez também faz o fluxo ler os valores atuais das variáveis de ambiente
    if (ex.statecode === 1) await chamar('PATCH', `workflows(${ex.workflowid})`, { statecode: 0, statuscode: 1 });
    await chamar('PATCH', `workflows(${ex.workflowid})`, { clientdata, description: f.desc });
    log.push('fluxo atualizado ' + f.nome); ids[f.nome] = ex.workflowid;
  } else {
    const w = await chamar('POST', 'workflows', { name: f.nome, description: f.desc, category: 5, type: 1, primaryentity: 'none', clientdata });
    log.push('fluxo criado ' + f.nome); ids[f.nome] = w.workflowid;
  }
}
// Ativar pode falhar logo a seguir a gravar (a ligação ainda não está pronta): tenta 3 vezes e, se falhar, fica em POR FAZER
if (semValor.length) {
  // Ligar um fluxo cujas variáveis não têm valor dá 400 (XrmEnvironmentVariableAttributeNotFound): fica desligado até haver valores
  for (const n of Object.keys(ids)) log.push(`ativar ${n} adiado: faltam valores (${semValor.join(', ')})`);
}
else for (const [n, id] of Object.entries(ids)) {
  let r = null;
  for (let t = 1; t <= 3; t++) {
    r = await fetch(API + `workflows(${id})`, { method: 'PATCH', headers: H, body: JSON.stringify({ statecode: 1, statuscode: 2 }) });
    if (r.ok) break;
    if (t < 3) await new Promise((ok) => setTimeout(ok, esperaPedida(r) ?? 3000 * t));
  }
  const erro = r.ok ? '' : (await r.text()).slice(0, 400);
  log.push('ativar ' + n + ' ' + r.status + (r.ok ? '' : ' ' + erro));
  if (!r.ok) avisos.push(`O fluxo ${n} não ficou ativo (${r.status}). Abre-o em Soluções › DACEventReq › Fluxos de nuvem, vê o erro e liga-o à mão.`);
}
if (avisos.length) {
  log.push('');
  log.push('POR FAZER (guia, passo C1):');
  if (semValor.length || avisos.some((a) => a.includes('Valor predefinido') || a.includes('O valor de'))) log.push('Variáveis: em make.powerapps.com › Soluções › DACEventReq › Variáveis de ambiente, abre cada uma e, em Valor atual, «+ Novo valor».');
  log.push(...avisos);
  log.push('Depois corre este script outra vez.');
}
console.log(log.join('\n'));
({ log, ids, avisos });
}
