// DACEventReq · Requisição e fatura · 12 · Colunas da fatura, referência do OneDrive e fluxos que fazem os PDF (RF13).
//
// Corre na consola do navegador, no endereço da organização, depois do 01 ao 11 (usa as referências de ligação do 03 e do 08 e
// a variável de ambiente Site SharePoint do 08). Idempotente: o que já existe é saltado e um fluxo que já existe é atualizado.
// A seguir corre outra vez o 04 e o 09, que passam a usar duas das colunas novas (preço por unidade e quantidade devolvida).
//
// Colunas novas:
//   Reserva         Estado da fatura (Por validar, Emitida), Fatura sem IVA, IVA da fatura e Total da fatura (€), Fatura em PDF,
//                   Fatura para o ERP (CSV), Requisição em PDF (endereços no SharePoint), Fatura emitida em, e as pesquisas
//                   Fatura preparada por e Fatura emitida por (Utilizador)
//   Recurso         Preço por unidade (€), só nos consumíveis (o preço por hora continua nas salas e nos equipamentos)
//   Linha de reserva  Quantidade devolvida: nos consumíveis, quantos sobraram e voltaram ao stock (o 09 passa a gravá-la)
// Fluxos (gatilho Power Apps V2; respondem com resultado, mensagem e id, que é o endereço do PDF):
//   EvReq_Requisicao_Emitir  (Funcionário e Gestor) PDF da requisição de uma reserva Confirmada, Em uso, Concluída ou Faturada,
//                            com o cliente, o período e os recursos, na biblioteca Pedidos, pasta Requisicoes          RF13
//   EvReq_Fatura_Preparar    (Funcionário e Gestor) PDF da fatura de uma reserva Concluída, na pasta Faturas: salas e
//                            equipamentos ao preço por hora × horas, consumíveis ao preço por unidade × unidades gastas,
//                            mais IVA de 23 %. Feita pelo Gestor fica Emitida, com o CSV para o ERP, e a reserva passa a
//                            Faturada. Feita pelo Funcionário fica Por validar até o Gestor a validar (ação validar)    RF13
// Sem Encodian e sem a função PDF() da app (experimental): o PDF faz-se no OneDrive for Business, que converte um ficheiro
// HTML em PDF (ação Converter ficheiro). O HTML fica numa pasta temporária DACEventReq do OneDrive de quem é dono da ligação e
// apaga-se depois de responder à app.

{ // bloco: as declarações ficam só aqui dentro, por isso podes colar este script no mesmo separador dos outros sem F5
const SOLUCAO = 'DACEventReq';
const PT = 2070; // português (Portugal)
const API = '/api/data/v9.2/';
const H = { 'Content-Type': 'application/json; charset=utf-8', 'OData-MaxVersion': '4.0', 'OData-Version': '4.0', Accept: 'application/json', 'MSCRM.SolutionUniqueName': SOLUCAO };
const log = [];
const ESPERA = { ms: 15000, vezes: 10 };
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
function esperaPedida(r) {
  const v = r.headers?.get?.('Retry-After');
  if (!v) return null;
  const ms = /^\d+$/.test(v.trim()) ? Number(v) * 1000 : Date.parse(v) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}
// Como no 08: espera e tenta outra vez quando o Dataverse está ocupado com outra alteração de metadados (429, 0x80071151),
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
const existe = (p) => lerResposta(p).then((r) => r.ok);
const get = async (p) => { const r = await lerResposta(p); if (!r.ok) throw new Error(`GET ${p} ${r.status} ${(await r.text()).slice(0, 300)}`); return r.json(); };

// 0 · Prefixo, valores das escolhas e nomes dos conjuntos de entidades (lidos do ambiente, não adivinhados) -------------
const editor = (await get("publishers?$select=customizationprefix,customizationoptionvalueprefix&$filter=uniquename eq 'GesEventos'")).value[0];
if (!editor) throw new Error('Falta o editor GesEventos: corre primeiro o 01_modelo.js.');
const PFX = editor.customizationprefix;
const OPC = editor.customizationoptionvalueprefix * 10000;
const c = (n) => `${PFX}_${n}`.toLowerCase(); // nome lógico de uma coluna ou tabela
const nome = (n) => `${PFX}_${n}`; // nome de esquema
const conjunto = async (t) => (await get(`EntityDefinitions(LogicalName='${c(t)}')?$select=EntitySetName`)).EntitySetName;
const UT = await conjunto('Utilizador');
const SES = await conjunto('Sessao');
const ATI = await conjunto('Atividade');
const CLI = await conjunto('Cliente');
const REC = await conjunto('Recurso');
const RES = await conjunto('Reserva');
const LIN = await conjunto('LinhaReserva');
const PERFIL = { cliente: OPC, funcionario: OPC + 1, gestor: OPC + 2 };
const CONTA = { ativa: OPC + 1 };
const TIPO_RECURSO = { sala: OPC, equipamento: OPC + 1, consumivel: OPC + 2 };
const ESTADO_RESERVA = { porvalidar: OPC, confirmada: OPC + 1, emuso: OPC + 2, concluida: OPC + 3, faturada: OPC + 4, rejeitada: OPC + 5, cancelada: OPC + 6 };
// Escolha nova Estado da fatura, pela ordem de baixo. Vazia: a reserva ainda não tem fatura.
const ESTADO_FATURA = { porvalidar: OPC, emitida: OPC + 1 };
// Taxa normal do IVA em Portugal continental (Código do IVA, artigo 18.º): 23 %
const IVA = 0.23;

// 1 · Referências de ligação. Confirma-se tudo antes de mudar qualquer coisa ------------------------------------------------
const refDe = async (logico) => (await get(`connectionreferences?$select=connectionreferenceid,connectionid,connectionreferencelogicalname&$filter=connectionreferencelogicalname eq '${logico}'`)).value[0];
const REFS = {
  dv: { nome: c('DACEventReqDataverse'), api: 'shared_commondataserviceforapps' },
  sp: { nome: c('DACEventReqSharePoint'), api: 'shared_sharepointonline' },
  od: { nome: c('DACEventReqOneDrive'), api: 'shared_onedriveforbusiness' },
};
for (const k of ['dv', 'sp']) {
  const r = await refDe(REFS[k].nome);
  if (!r) throw new Error(`Falta a referência de ligação ${REFS[k].nome}: corre primeiro o 03_fluxos.js e o 08_pedidos_cliente.js.`);
  REFS[k].nome = r.connectionreferencelogicalname || REFS[k].nome;
}
// OneDrive for Business, para converter o HTML em PDF. Uma referência criada à mão (por exemplo gev_DACEventReqOneDrive) entra
// no fluxo com o nome exato que tem no Dataverse: a procura não liga a maiúsculas, mas o Power Automate liga (como no 08).
const refOd = await refDe(REFS.od.nome);
if (refOd) {
  REFS.od.nome = refOd.connectionreferencelogicalname || REFS.od.nome;
  log.push('referência existe ' + REFS.od.nome);
} else {
  // Reaproveita a ligação ao OneDrive for Business de outra referência. Pode haver referências antigas (da prova de conceito)
  // com uma ligação que já foi apagada: o Dataverse recusa-as com ConnectionNotFound (visto a 23/12). Tenta-se da mais recente
  // para a mais antiga, até uma ligação que exista.
  const doOd = (await get(`connectionreferences?$select=connectionreferencelogicalname,connectionreferencedisplayname,connectionid,connectorid,modifiedon&$filter=contains(connectorid,'onedriveforbusiness')&$orderby=modifiedon desc`)).value
    .filter((r) => r.connectionid);
  // Uma referência criada à mão na solução (nome a mostrar «DACEventReq…», nome lógico livre) usa-se tal como está, com o
  // nome exato que tem (o Power Automate liga às maiúsculas). Visto a 23/12: gev_DACEventRe… com outro final.
  const daSolucao = doOd.find((r) => /^DACEventReq/i.test(r.connectionreferencedisplayname || ''));
  let usada = null;
  if (daSolucao) {
    REFS.od.nome = daSolucao.connectionreferencelogicalname;
    usada = daSolucao;
    log.push('referência existe ' + REFS.od.nome);
  }
  if (!usada) for (const outra of doOd) {
    try {
      await chamar('POST', 'connectionreferences', { connectionreferencelogicalname: REFS.od.nome, connectionreferencedisplayname: 'DACEventReq · OneDrive for Business', connectorid: '/providers/Microsoft.PowerApps/apis/shared_onedriveforbusiness', connectionid: outra.connectionid });
      usada = outra; break;
    } catch (e) {
      if (!/ConnectionNotFound|Could not find connection/i.test(e.message)) throw e;
      log.push(`  ligação apagada na referência ${outra.connectionreferencelogicalname}: tento a seguinte`);
    }
  }
  if (!usada) {
    throw new Error('Não encontrei nenhuma ligação ao OneDrive for Business que exista. Em make.powerapps.com › Soluções › DACEventReq › Novo › Mais › Referência de ligação, '
      + 'escolhe o conector OneDrive for Business, cria a ligação com a tua conta da escola (Nova ligação) e grava. Depois corre este script outra vez.');
  }
  if (usada !== daSolucao) log.push(`referência criada ${REFS.od.nome} (a mesma ligação de ${usada.connectionreferencelogicalname})`);
}
const ref = (k) => ({ [REFS[k].api]: { runtimeSource: 'embedded', connection: { connectionReferenceLogicalName: REFS[k].nome }, api: { name: REFS[k].api } } });

// Variável de ambiente Site SharePoint (criada pelo 08), como no 11: só se confirma que tem valor e que é um endereço de site.
const SITE = { schema: `${PFX}_SiteSharePoint` };
{
  const d = (await get(`environmentvariabledefinitions?$select=environmentvariabledefinitionid,displayname,defaultvalue&$filter=schemaname eq '${SITE.schema}'`)).value[0];
  if (!d) throw new Error('Falta a variável de ambiente Site SharePoint: corre primeiro o 08_pedidos_cliente.js.');
  const v = (await get(`environmentvariablevalues?$select=environmentvariablevalueid,value&$filter=_environmentvariabledefinitionid_value eq ${d.environmentvariabledefinitionid}`)).value[0];
  const valor = String(v?.value || d.defaultvalue || '').trim();
  if (!valor) throw new Error('A variável Site SharePoint não tem valor: preenche o Valor atual (guia C1) e corre o 12 outra vez.');
  if (!/^https:\/\/[^/]+\/./i.test(valor)) throw new Error('A variável Site SharePoint não parece o endereço de um site (https://servidor/sites/…): corrige-a e corre o 12 outra vez.');
  if (!v?.value) log.push('aviso: a variável Site SharePoint só tem o Valor predefinido');
  SITE.param = `${d.displayname || 'Site SharePoint'} (${SITE.schema})`;
}
const P_SITE = `parameters('${SITE.param}')`;

// 2 · Colunas novas ------------------------------------------------------------------------------------------------------------
const lbl = (t) => ({ '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: t, LanguageCode: PT }] });
const obrig = (s) => ({ Value: s ? 'ApplicationRequired' : 'None', CanBeChanged: true, ManagedPropertyLogicalName: 'canmodifyrequirementlevelsettings' });
const base = (tipo, n, mostra, o) => ({ '@odata.type': `Microsoft.Dynamics.CRM.${tipo}`, SchemaName: nome(n), DisplayName: lbl(mostra), Description: lbl(o.desc || mostra), RequiredLevel: obrig(o.obrig) });
const textoCol = (n, mostra, max, o = {}) => ({ ...base('StringAttributeMetadata', n, mostra, o), MaxLength: max, FormatName: { Value: o.formato || 'Text' } });
const inteiro = (n, mostra, min, max, o = {}) => ({ ...base('IntegerAttributeMetadata', n, mostra, o), MinValue: min, MaxValue: max, Format: 'None' });
const decimal = (n, mostra, o = {}) => ({ ...base('DecimalAttributeMetadata', n, mostra, o), MinValue: 0, MaxValue: 1000000000, Precision: 2 });
const dataHora = (n, mostra, o = {}) => ({ ...base('DateTimeAttributeMetadata', n, mostra, o), Format: 'DateAndTime', DateTimeBehavior: { Value: 'UserLocal' } });
// Escolha local. Os valores são OPC, OPC + 1, … pela ordem da lista: os fluxos abaixo calculam-nos da mesma forma.
const escolha = (n, mostra, opcoes, def, o = {}) => ({
  ...base('PicklistAttributeMetadata', n, mostra, o), DefaultFormValue: def === undefined ? -1 : OPC + def,
  OptionSet: { '@odata.type': 'Microsoft.Dynamics.CRM.OptionSetMetadata', IsGlobal: false, OptionSetType: 'Picklist', Options: opcoes.map((t, i) => ({ Value: OPC + i, Label: lbl(t) })) },
});
const COLUNAS = {
  Reserva: [
    escolha('EstadoFatura', 'Estado da fatura', ['Por validar', 'Emitida'], undefined, { desc: 'Vazio: ainda sem fatura. Por validar: preparada pelo Funcionário, à espera do Gestor. Emitida: pronta para o ERP (a reserva fica Faturada).' }),
    decimal('FaturaSubtotal', 'Fatura sem IVA (€)'),
    decimal('FaturaIva', 'IVA da fatura (€)', { desc: 'IVA de 23 % sobre o valor sem IVA' }),
    decimal('FaturaTotal', 'Total da fatura (€)'),
    textoCol('FaturaPdf', 'Fatura em PDF', 1000, { desc: 'Endereço do PDF na biblioteca Pedidos, pasta Faturas' }),
    textoCol('FaturaCsv', 'Fatura para o ERP (CSV)', 1000, { desc: 'Endereço do CSV com os dados para o ERP, na pasta Faturas (só nas emitidas)' }),
    textoCol('RequisicaoPdf', 'Requisição em PDF', 1000, { desc: 'Endereço do PDF da última requisição emitida, na pasta Requisicoes' }),
    dataHora('FaturaEmitidaEm', 'Fatura emitida em'),
  ],
  Recurso: [decimal('PrecoUnidade', 'Preço por unidade (€)', { desc: 'Só nos consumíveis. As salas e os equipamentos têm o preço por hora.' })],
  LinhaReserva: [inteiro('QuantidadeDevolvida', 'Quantidade devolvida', 0, 100000, { desc: 'Só nos consumíveis: quantos sobraram e voltaram ao stock na devolução. A fatura cobra a quantidade menos esta.' })],
};
const defTabela = (t) => `EntityDefinitions(LogicalName='${c(t)}')`;
for (const [t, cols] of Object.entries(COLUNAS)) {
  for (const col of cols) {
    if (await existe(`${defTabela(t)}/Attributes(LogicalName='${col.SchemaName.toLowerCase()}')`)) { log.push('  coluna existe ' + col.SchemaName.toLowerCase()); continue; }
    const r = await chamar('POST', `${defTabela(t)}/Attributes`, col);
    log.push((r.jaExiste ? '  coluna já existia (por publicar) ' : '  coluna ') + col.SchemaName.toLowerCase());
  }
}
async function pesquisa(relacao, filha, coluna, mostra, pai, o = {}) {
  const sn = `${PFX}_${relacao}`;
  if (await existe(`RelationshipDefinitions(SchemaName='${sn}')`)) { log.push('relação existe ' + sn); return; }
  const r = await chamar('POST', 'RelationshipDefinitions', {
    '@odata.type': 'Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata', SchemaName: sn,
    ReferencedEntity: c(pai), ReferencingEntity: c(filha),
    CascadeConfiguration: { Assign: 'NoCascade', Delete: 'RemoveLink', Merge: 'NoCascade', Reparent: 'NoCascade', Share: 'NoCascade', Unshare: 'NoCascade' },
    Lookup: { '@odata.type': 'Microsoft.Dynamics.CRM.LookupAttributeMetadata', SchemaName: nome(coluna), DisplayName: lbl(mostra), Description: lbl(o.desc || mostra), RequiredLevel: obrig(false) },
  });
  log.push((r.jaExiste ? 'relação já existia (por publicar) ' : 'relação ') + sn);
}
await pesquisa('Utilizador_Reserva_FaturaPreparada', 'Reserva', 'FaturaPreparadaPor', 'Fatura preparada por', 'Utilizador');
await pesquisa('Utilizador_Reserva_FaturaEmitida', 'Reserva', 'FaturaEmitidaPor', 'Fatura emitida por', 'Utilizador');
await chamar('POST', 'PublishXml', { ParameterXml: `<importexportxml><entities>${Object.keys(COLUNAS).map((t) => `<entity>${c(t)}</entity>`).join('')}</entities></importexportxml>` });
log.push('publicado');

// 3 · Peças comuns das definições (as mesmas do 11, com a resposta resultado, mensagem e id) ----------------------------------
const AUTH = "@parameters('$authentication')";
const host = (k, op) => ({ connectionName: REFS[k].api, operationId: op, apiId: '/providers/Microsoft.PowerApps/apis/' + REFS[k].api });
const def = (actions) => ({ $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#', contentVersion: '1.0.0.0', parameters: { $connections: { defaultValue: {}, type: 'Object' }, $authentication: { defaultValue: {}, type: 'SecureObject' }, [SITE.param]: { defaultValue: '', type: 'String', metadata: { schemaName: SITE.schema, description: 'Endereço do site dos ficheiros dos pedidos' } } }, triggers: actions.gatilho, actions: actions.acoes });
const SEGURO = { secureData: { properties: ['inputs', 'outputs'] } };
const comCampos = (campos) => Object.fromEntries(Object.entries(campos).map(([k, v]) => ['item/' + k, v]));
const dv = (op, parameters, runAfter = {}, runtimeConfiguration) => ({ runAfter, type: 'OpenApiConnection', inputs: { host: host('dv', op), parameters, authentication: AUTH }, ...(runtimeConfiguration ? { runtimeConfiguration } : {}) });
const atualizar = (conj, id, campos, runAfter = {}) => dv('UpdateOnlyRecord', { entityName: conj, recordId: id, ...comCampos(campos) }, runAfter);
const criar = (conj, campos, runAfter = {}) => dv('CreateRecord', { entityName: conj, ...comCampos(campos) }, runAfter);
const terminar = (runAfter) => ({ runAfter, type: 'Terminate', inputs: { runStatus: 'Succeeded' } });
const texto = (titulo, desc) => ({ title: titulo, type: 'string', description: desc, 'x-ms-content-hint': 'TEXT', 'x-ms-dynamically-added': true });
// Gatilho Power Apps (V2). As entradas chamam-se text, text_1, text_2… pela ordem, e a app passa-as pela mesma ordem.
const gatilhoApp = (campos) => ({
  manual: {
    type: 'Request', kind: 'PowerAppV2', runtimeConfiguration: { secureData: { properties: ['outputs'] } },
    inputs: { schema: { type: 'object', properties: Object.fromEntries(campos.map(([t, d], i) => [i ? 'text_' + i : 'text', texto(t, d)])), required: campos.map((_, i) => (i ? 'text_' + i : 'text')) } },
  },
});
const ENTRADA = (i) => `triggerBody()?['${i ? 'text_' + i : 'text'}']`;
const LIMPA = (i) => `trim(coalesce(${ENTRADA(i)},''))`;
const aspas = (expr) => `replace(${expr},'''','''''')`; // escapar ' dentro de um filtro OData
const CAMPOS = ['resultado', 'mensagem', 'id'];
const responder = (valores, runAfter = {}) => ({
  runAfter, type: 'Response', kind: 'PowerApp',
  inputs: {
    statusCode: 200,
    body: Object.fromEntries(CAMPOS.map((k) => [k, valores[k] ?? ''])),
    schema: { type: 'object', properties: Object.fromEntries(CAMPOS.map((k) => [k, { title: k, type: 'string', 'x-ms-dynamically-added': true }])) },
  },
});
const recusar = (msg, ramo) => ({ actions: { [`Responder_${ramo}`]: responder({ resultado: 'erro', mensagem: msg }), [`Terminar_${ramo}`]: terminar({ [`Responder_${ramo}`]: ['Succeeded'] }) } });
const se = (expression, runAfter, ramoSim, ramoNao = { actions: {} }) => ({ runAfter, type: 'If', expression, ...ramoSim, else: ramoNao });
const erroTecnico = (msg) => ({ Tratar_erro: { runAfter: { Tentar: ['Failed', 'TimedOut'] }, type: 'Scope', actions: { Responder_erro: responder({ resultado: 'erro', mensagem: msg }) } } });
const depoisDaResposta = (sufixo, runAfter, actions) => ({
  [`Depois_${sufixo}`]: { runAfter, type: 'Scope', actions },
  [`Fim_${sufixo}`]: { runAfter: { [`Depois_${sufixo}`]: ['Succeeded', 'Failed', 'Skipped', 'TimedOut'] }, type: 'Compose', inputs: 'fim' },
});
const atividade = (acao, tabela, registo, detalhe, quem, runAfter) => criar(ATI, {
  [c('acao')]: acao, [c('tabela')]: tabela, [c('registo')]: registo, [c('detalhe')]: detalhe,
  [`${PFX}_Utilizador@odata.bind`]: `/${UT}(@{${quem}})`,
}, runAfter);
// Sessão de quem chama: testemunho válido, não terminado e não expirado, e conta Ativa. Deixa QUEM com a linha do utilizador.
const SESSAO = "first(outputs('Ler_sessao')?['body/value'])";
const QUEM = "outputs('Ler_quem')?['body']";
const validarSessao = (iToken) => ({
  Ler_sessao: dv('ListRecords', {
    entityName: SES, $top: 1, $select: `${c('sessaoid')},_${c('utilizador')}_value`,
    $filter: `${c('testemunho')} eq '@{${aspas(LIMPA(iToken))}}' and ${c('expiraem')} gt @{utcNow()} and ${c('terminadaem')} eq null`,
  }, {}, SEGURO),
  Sem_sessao: se({ equals: ["@length(outputs('Ler_sessao')?['body/value'])", 0] }, { Ler_sessao: ['Succeeded'] }, recusar('A sessão expirou ou não é válida. Entra de novo.', 'sem_sessao')),
  Ler_quem: dv('GetItem', { entityName: UT, recordId: `@${SESSAO}?['_${c('utilizador')}_value']`, $select: `${c('utilizadorid')},${c('nome')},${c('perfil')},${c('estadoconta')}` }, { Sem_sessao: ['Succeeded'] }),
  Quem_inativo: se({ not: { equals: [`@${QUEM}?['${c('estadoconta')}']`, CONTA.ativa] } }, { Ler_quem: ['Succeeded'] }, recusar('A tua conta já não está ativa. Fala com o Gestor.', 'quem_inativo')),
});
const QUEM_ID = `${QUEM}?['${c('utilizadorid')}']`;
const QUEM_NOME = `${QUEM}?['${c('nome')}']`;
const So_equipa = (msg) => se({ not: { contains: [`@createArray(${PERFIL.funcionario},${PERFIL.gestor})`, `@${QUEM}?['${c('perfil')}']`] } }, { Quem_inativo: ['Succeeded'] }, recusar(msg, 'so_equipa'));
const variavel = (nome, tipo, valor, runAfter) => ({ runAfter, type: 'InitializeVariable', inputs: { variables: [{ name: nome, type: tipo, value: valor }] } });
const juntar = (nome, valor, runAfter = {}) => ({ runAfter, type: 'AppendToArrayVariable', inputs: { name: nome, value: valor } });
const escolher = (de, sel, runAfter) => ({ runAfter, type: 'Select', inputs: { from: de, select: sel } });
// As variáveis só se iniciam no nível de topo do fluxo: o Tentar corre depois delas
const comVariaveis = (vars, actions) => {
  const nomes = Object.keys(vars);
  const iniciar = Object.fromEntries(nomes.map((n, i) => [n, { ...vars[n], runAfter: i ? { [nomes[i - 1]]: ['Succeeded'] } : {} }]));
  return { ...iniciar, Tentar: { runAfter: { [nomes[nomes.length - 1]]: ['Succeeded'] }, type: 'Scope', actions } };
};
const sp = (op, parameters, runAfter = {}) => ({ runAfter, type: 'OpenApiConnection', inputs: { host: host('sp', op), parameters: { dataset: `@${P_SITE}`, ...parameters }, authentication: AUTH } });
// OneDrive: a conversão pode falhar logo a seguir a criar o ficheiro («Bad gateway» ou «The resource could not be found», limite
// conhecido do conector no Microsoft Learn). Por isso espera-se 3 s antes de converter e a conversão repete até 3 vezes.
const od = (op, parameters, runAfter = {}, repetir = false) => ({ runAfter, type: 'OpenApiConnection', inputs: { host: host('od', op), parameters, authentication: AUTH, ...(repetir ? { retryPolicy: { type: 'fixed', count: 3, interval: 'PT5S' } } : {}) } });
const esperar = (s, runAfter) => ({ runAfter, type: 'Wait', inputs: { interval: { count: s, unit: 'Second' } } });

// 4 · Peças do HTML e dos endereços ------------------------------------------------------------------------------------------
// Texto dentro do HTML: &, < e > escapados (nomes, moradas e observações vêm de fora). As mudanças de linha passam a <br>.
const html = (e) => `replace(replace(replace(string(coalesce(${e},'')),'&','&amp;'),'<','&lt;'),'>','&gt;')`;
const htmlLinhas = (e) => `replace(replace(${html(e)},decodeUriComponent('%0D'),''),decodeUriComponent('%0A'),'<br>')`;
const dataPt = (e) => `convertFromUtc(${e},'GMT Standard Time','dd/MM/yyyy HH:mm')`;
const AGORA_PT = (f) => `convertFromUtc(utcNow(),'GMT Standard Time','${f}')`;
const euros = (e) => `formatNumber(${e},'#,##0.00','pt-PT')`;
// Estilo simples, sem imagens nem letras de fora: a conversão de HTML em PDF do OneDrive só garante o básico.
const CSS = 'body{font-family:Segoe UI,Arial,sans-serif;color:#1f2a24;font-size:10.5pt;margin:28px}'
  + 'h1{font-size:18pt;color:#1e5b3a;margin:0 0 2px}.sub{color:#5a6b61;margin:0 0 16px}'
  + '.cx{border:1px solid #cfdad3;padding:10px 14px;margin:0 0 14px}.cx b{display:inline-block;min-width:150px;color:#5a6b61;font-weight:600}'
  + 'table{border-collapse:collapse;width:100%;margin:6px 0 14px}th{background:#e8f1ec;color:#1e5b3a;text-align:left;padding:6px 8px}'
  + 'td{border-bottom:1px solid #dde5e0;padding:6px 8px;vertical-align:top}.n{text-align:right;white-space:nowrap}'
  + '.tot td{border:none;padding:3px 8px}.tot .g td{font-weight:700;font-size:12pt;border-top:2px solid #1e5b3a}'
  + '.nota{color:#5a6b61;font-size:9pt;margin-top:18px}.ass{margin-top:36px}.ass td{border:none;padding:24px 8px 0;width:50%}';
const cabecaHtml = (titulo) => `'<!DOCTYPE html><html lang="pt"><head><meta charset="utf-8"><title>',${titulo},'</title><style>${CSS}</style></head><body>'`;
const linhaCx = (rot, valor) => `'<div><b>${rot}</b> ',${valor},'</div>'`;
// O caminho que o SharePoint devolve pode já ser o endereço completo, começar no servidor (/sites/…) ou no site (/Pedidos/…):
// o endereço faz-se nos três casos, como no 11 e no ABRIR_URL da app.
const ENDERECO = (acao) => {
  const caminho = `string(coalesce(outputs('${acao}')?['body']?['Path'],''))`;
  return `if(startsWith(${caminho},'http'),${caminho},if(or(startsWith(${caminho},'/sites/'),startsWith(${caminho},'/teams/')),concat('https://',split(trim(${P_SITE}),'/')[2],${caminho}),concat(trim(${P_SITE}),if(startsWith(${caminho},'/'),'','/'),${caminho})))`;
};
// Uma célula CSV, como no 11: entre aspas, aspas dobradas, sem mudanças de linha, e um apóstrofo à frente de = + - @
const limpo = (e) => `replace(replace(replace(string(coalesce(${e},'')),'"','""'),decodeUriComponent('%0D'),' '),decodeUriComponent('%0A'),' ')`;
const celula = (e) => `concat('"',if(contains(createArray('=','+','-','@'),take(${limpo(e)},1)),'''',''),${limpo(e)},'"')`;
const NL = "decodeUriComponent('%0D%0A')";
const PASTA_TEMP = '/DACEventReq';

// Reserva e cliente (os dois fluxos)
const RV = "outputs('Ler_reserva')?['body']";
const RV_ID = `${RV}?['${c('reservaid')}']`;
const RV_NUM = `${RV}?['${c('numero')}']`;
const RV_ESTADO = `${RV}?['${c('estado')}']`;
const RV_ESTADO_TXT = `${RV}?['${c('estado')}@OData.Community.Display.V1.FormattedValue']`;
const RV_EF = `${RV}?['${c('estadofatura')}']`;
const CL = "outputs('Ler_cliente')?['body']";
const lerReserva = (runAfter) => dv('GetItem', {
  entityName: RES, recordId: `@{${LIMPA(1)}}`,
  $select: [c('reservaid'), c('numero'), c('estado'), c('inicio'), c('fim'), c('observacoes'), c('estadofatura'), c('faturatotal'), `_${c('cliente')}_value`, `_${c('faturapreparadapor')}_value`].join(','),
}, runAfter);
const lerCliente = (runAfter) => dv('GetItem', { entityName: CLI, recordId: `@${RV}?['_${c('cliente')}_value']`, $select: ['clienteid', 'nome', 'nif', 'moradafaturacao', 'email', 'telefone'].map(c).join(',') }, runAfter);
const PERIODO = `concat(${dataPt(`${RV}?['${c('inicio')}']`)},' – ',${dataPt(`${RV}?['${c('fim')}']`)})`;
const caixaCliente = `'<div class="cx">',${linhaCx('Cliente', html(`${CL}?['${c('nome')}']`))},${linhaCx('NIF', html(`${CL}?['${c('nif')}']`))},`
  + `${linhaCx('Morada de faturação', htmlLinhas(`${CL}?['${c('moradafaturacao')}']`))},'</div>'`;

// 5 · EvReq_Requisicao_Emitir (Funcionário e Gestor) ---------------------------------------------------------------------------
// Entradas: 0 Token, 1 ReservaId. Responde com o endereço do PDF (id) e grava-o na reserva (Requisição em PDF).
const RQ_ESTADOS = `createArray(${ESTADO_RESERVA.confirmada},${ESTADO_RESERVA.emuso},${ESTADO_RESERVA.concluida},${ESTADO_RESERVA.faturada})`;
const RQL = "items('Ler_recursos_r')";
const RQR = "outputs('Ler_recurso_r')?['body']";
const requisicaoEmitir = {
  gatilho: gatilhoApp([['Token', 'Testemunho de sessão'], ['ReservaId', 'GUID da reserva']]),
  acoes: {
    ...comVariaveis({ Iniciar_linhas: variavel('linhas', 'array', []) }, {
      ...validarSessao(0),
      So_equipa: So_equipa('Só o Funcionário e o Gestor emitem requisições.'),
      // Um GUID inválido faz falhar a leitura e o fluxo responde com o erro técnico
      Ler_reserva: lerReserva({ So_equipa: ['Succeeded'] }),
      Estado_errado: se({ not: { contains: [`@${RQ_ESTADOS}`, `@${RV_ESTADO}`] } }, { Ler_reserva: ['Succeeded'] },
        recusar(`Só se emite a requisição de uma reserva Confirmada, Em uso, Concluída ou Faturada (a @{${RV_NUM}} está @{${RV_ESTADO_TXT}}).`, 'estado')),
      Ler_cliente: lerCliente({ Estado_errado: ['Succeeded'] }),
      Ler_linhas: dv('ListRecords', { entityName: LIN, $select: [c('nome'), c('quantidade'), `_${c('recurso')}_value`].join(','), $orderby: c('nome'), $filter: `_${c('reserva')}_value eq @{${RV_ID}}` }, { Ler_cliente: ['Succeeded'] }),
      Ler_recursos_r: {
        runAfter: { Ler_linhas: ['Succeeded'] }, type: 'Foreach', foreach: "@outputs('Ler_linhas')?['body/value']", runtimeConfiguration: { concurrency: { repetitions: 1 } },
        actions: {
          Ler_recurso_r: dv('GetItem', { entityName: REC, recordId: `@{${RQL}?['_${c('recurso')}_value']}`, $select: [c('codigo'), c('tipo')].join(',') }),
          Juntar_linha_r: juntar('linhas', {
            nome: `@{${RQL}?['${c('nome')}']}`, codigo: `@{${RQR}?['${c('codigo')}']}`,
            tipo: `@{${RQR}?['${c('tipo')}@OData.Community.Display.V1.FormattedValue']}`, quantidade: `@int(coalesce(${RQL}?['${c('quantidade')}'],1))`,
          }, { Ler_recurso_r: ['Succeeded'] }),
        },
      },
      Linhas_html: escolher("@variables('linhas')",
        `@concat('<tr><td>',${html("item()?['nome']")},'</td><td>',${html("item()?['codigo']")},'</td><td>',${html("item()?['tipo']")},'</td><td class="n">',string(item()?['quantidade']),'</td></tr>')`,
        { Ler_recursos_r: ['Succeeded'] }),
      Html: {
        runAfter: { Linhas_html: ['Succeeded'] }, type: 'Compose',
        inputs: `@concat(${cabecaHtml(`concat('Requisição ',${html(RV_NUM)})`)},'<h1>Requisição ',${html(RV_NUM)},'</h1><p class="sub">GesEventos S.A. · DACEventReq</p>',`
          + `${caixaCliente},'<div class="cx">',${linhaCx('Reserva', html(RV_NUM))},${linhaCx('Período', html(PERIODO))},${linhaCx('Estado', html(RV_ESTADO_TXT))},'</div>',`
          + `'<table><tr><th>Recurso</th><th>Código</th><th>Tipo</th><th class="n">Quantidade</th></tr>',join(body('Linhas_html'),''),'</table>',`
          + `if(empty(${RV}?['${c('observacoes')}']),'',concat('<div class="cx"><b>Observações</b><br>',${htmlLinhas(`${RV}?['${c('observacoes')}']`)},'</div>')),`
          + `'<table class="ass"><tr><td>Entregue por: ______________________________<br>Data: ____/____/________</td><td>Recebido por (cliente): ______________________________<br>Data: ____/____/________</td></tr></table>',`
          + `'<p class="nota">Emitida por ',${html(QUEM_NOME)},' em ',${AGORA_PT('dd/MM/yyyy HH:mm')},' na app DACEventReq.</p></body></html>')`,
      },
      Criar_html: od('CreateFile', { folderPath: PASTA_TEMP, name: `Requisicao_@{${RV_NUM}}_@{guid()}.html`, body: "@outputs('Html')" }, { Html: ['Succeeded'] }),
      Esperar: esperar(3, { Criar_html: ['Succeeded'] }),
      Converter_pdf: od('ConvertFile', { id: "@outputs('Criar_html')?['body/Id']", type: 'PDF' }, { Esperar: ['Succeeded'] }, true),
      // O HTML (tem o NIF e a morada) apaga-se logo depois da conversão, tenha ela corrido bem ou não: assim não fica no OneDrive
      // quando um passo seguinte falha ou recusa (revisão de 22/12)
      Apagar_html: od('DeleteFile', { id: "@outputs('Criar_html')?['body/Id']" }, { Converter_pdf: ['Succeeded', 'Failed', 'TimedOut'] }),
      // Com a conversão falhada, o Apagar_html «trata» a falha e o âmbito Tentar acabaria bem, sem resposta à app: recusa aqui
      Falhou_conversao: se({ not: { equals: ["@actions('Converter_pdf')?['status']", 'Succeeded'] } }, { Apagar_html: ['Succeeded', 'Failed', 'TimedOut'] },
        recusar('O OneDrive não conseguiu converter o documento para PDF. Tenta de novo daqui a um minuto.', 'conversao')),
      Gravar_pdf: sp('CreateFile', { folderPath: '/Pedidos/Requisicoes', name: `Requisicao_@{${RV_NUM}}_@{${AGORA_PT('yyyyMMdd-HHmmss')}}.pdf`, body: "@body('Converter_pdf')" }, { Falhou_conversao: ['Succeeded'] }),
      Gravar_reserva: atualizar(RES, `@{${RV_ID}}`, { [c('requisicaopdf')]: `@{${ENDERECO('Gravar_pdf')}}` }, { Gravar_pdf: ['Succeeded'] }),
      Responder_ok: responder({
        resultado: 'ok', id: `@{${ENDERECO('Gravar_pdf')}}`,
        mensagem: `Requisição da reserva @{${RV_NUM}} em PDF: @{outputs('Gravar_pdf')?['body/Name']}, na pasta Requisicoes da biblioteca Pedidos.`,
      }, { Gravar_reserva: ['Succeeded'] }),
      ...depoisDaResposta('emitida', { Responder_ok: ['Succeeded'] }, {
        Atividade_emitida: atividade('Requisição emitida', 'Reserva', `@{${RV_NUM}}`, `@{outputs('Gravar_pdf')?['body/Name']} · @{length(variables('linhas'))} recursos`, QUEM_ID, {}),
      }),
    }),
    ...erroTecnico('Não foi possível emitir a requisição. Confirma a ligação ao OneDrive for Business e o acesso à biblioteca Pedidos e tenta de novo.'),
  },
};

// 6 · EvReq_Fatura_Preparar (Funcionário e Gestor; validar só o Gestor) -----------------------------------------------------
// Entradas: 0 Token, 1 ReservaId, 2 Acao (preparar ou validar)
// preparar: reserva Concluída sem fatura emitida. Calcula as linhas que saíram: salas e equipamentos ao preço por hora × horas
//           da linha, consumíveis ao preço por unidade × (quantidade − devolvida). IVA de 23 % sobre o total sem IVA.
//           Pelo Gestor: Emitida (PDF e CSV para o ERP) e a reserva passa a Faturada. Pelo Funcionário: Por validar (só o PDF).
// validar:  só o Gestor, numa fatura Por validar. Volta a calcular: se os valores mudaram entretanto (preços ou devoluções),
//           recusa e pede para a preparar de novo. Senão emite, como se o Gestor a tivesse preparado.
// A referência da fatura é o número da reserva (R-0012): o número legal da fatura dá-o o ERP ao importar o CSV.
const F_ACAO = `toLower(${LIMPA(2)})`;
const F_VALIDAR = `equals(${F_ACAO},'validar')`;
const F_GESTOR = `equals(${QUEM}?['${c('perfil')}'],${PERFIL.gestor})`;
const FL = "items('Calcular')";
const FR = "outputs('Ler_recurso_f')?['body']";
const F_CONS = `equals(${FR}?['${c('tipo')}'],${TIPO_RECURSO.consumivel})`;
const F_QTD = `int(coalesce(${FL}?['${c('quantidade')}'],1))`;
const F_DEV = `int(coalesce(${FL}?['${c('quantidadedevolvida')}'],0))`;
// Consumível que não chegou a sair (sem stock, por exemplo) não se cobra. Salas e equipamentos cobram-se sempre pelas horas da
// reserva: a sala não tem saída registada em muitas reservas, e a reserva só chega a Concluída depois do fim.
const F_GASTA = `if(equals(${FL}?['${c('saidaem')}'],null),0,max(0,sub(${F_QTD},min(${F_DEV},${F_QTD}))))`;
// horas da linha: 1 hora são 36 000 000 000 ticks (de 100 ns)
const F_HORAS = `div(float(sub(ticks(${FL}?['${c('fim')}']),ticks(${FL}?['${c('inicio')}']))),36000000000)`;
const F_PRECO = `float(coalesce(if(${F_CONS},${FR}?['${c('precounidade')}'],${FR}?['${c('precohora')}']),0))`;
const dois = (e) => `float(formatNumber(${e},'0.00','en-US'))`; // o WDL não tem round(): arredonda a duas casas pelo formatNumber
const V = "outputs('Valores')";
const F_TOTAL_GUARDADO = `formatNumber(float(coalesce(${RV}?['${c('faturatotal')}'],0)),'0.00','en-US')`;
const RR = "outputs('Reler_reserva')?['body']";
const F_PREP_ID = `if(${F_VALIDAR},${RV}?['_${c('faturapreparadapor')}_value'],${QUEM_ID})`;
const htmlFatura = (emitida) => {
  const titulo = emitida ? "'Fatura '" : "'Fatura por validar '";
  const nota = emitida
    ? `'<p class="nota">Emitida por ',${html(QUEM_NOME)},' em ',${AGORA_PT('dd/MM/yyyy HH:mm')},' na app DACEventReq. Referência para o ERP: ',${html(RV_NUM)},'. O número legal da fatura é dado pelo ERP ao importar os dados.</p>'`
    : `'<p class="nota">Preparada por ',${html(QUEM_NOME)},' em ',${AGORA_PT('dd/MM/yyyy HH:mm')},' na app DACEventReq. Por validar pelo Gestor: só depois segue para o ERP.</p>'`;
  return `@concat(${cabecaHtml(`concat(${titulo},${html(RV_NUM)})`)},'<h1>',${titulo},${html(RV_NUM)},'</h1><p class="sub">GesEventos S.A. · DACEventReq</p>',`
    + `${caixaCliente},'<div class="cx">',${linhaCx('Reserva', html(RV_NUM))},${linhaCx('Período', html(PERIODO))},${linhaCx('Data', AGORA_PT('dd/MM/yyyy'))},'</div>',`
    + `'<table><tr><th>Descrição</th><th>Código</th><th class="n">Quantidade</th><th class="n">Preço unitário</th><th class="n">Valor</th></tr>',join(body('Linhas_html'),''),'</table>',`
    + `'<table class="tot"><tr><td class="n">Total sem IVA</td><td class="n" style="width:140px">',${euros(`${V}?['subtotal']`)},' €</td></tr>',`
    + `'<tr><td class="n">IVA (23 %)</td><td class="n">',${euros(`${V}?['iva']`)},' €</td></tr>',`
    + `'<tr class="g"><td class="n">Total</td><td class="n">',${euros(`${V}?['total']`)},' €</td></tr></table>',${nota},'</body></html>')`;
};
// CSV para o ERP: uma linha por recurso e, no fim, os totais. Ponto e vírgula, vírgula decimal e a marca UTF-8, como o 11.
const CSV_CAB = "'Referência;Data;NIF;Cliente;Morada de faturação;Código;Descrição;Quantidade;Unidade;Preço unitário (€);Taxa IVA (%);Valor sem IVA (€)'";
const csvLinha = `@concat(${celula(RV_NUM)},';',${AGORA_PT('dd/MM/yyyy')},';',${celula(`${CL}?['${c('nif')}']`)},';',${celula(`${CL}?['${c('nome')}']`)},';',${celula(`${CL}?['${c('moradafaturacao')}']`)},';',`
  + `${celula("item()?['codigo']")},';',${celula("item()?['nome']")},';',formatNumber(item()?['quantidade'],'0.##','pt-PT'),';',item()?['unidade'],';',formatNumber(item()?['preco'],'0.00','pt-PT'),';23;',formatNumber(item()?['valor'],'0.00','pt-PT'))`;
const csvTotal = (rot, k) => `';;;;;;;;;;${rot};',formatNumber(${V}?['${k}'],'0.00','pt-PT'),${NL}`;
const faturaPreparar = {
  gatilho: gatilhoApp([['Token', 'Testemunho de sessão'], ['ReservaId', 'GUID da reserva'], ['Acao', 'preparar ou validar']]),
  acoes: {
    ...comVariaveis({ Iniciar_linhas: variavel('linhas', 'array', []), Iniciar_subtotal: variavel('subtotal', 'float', 0) }, {
      ...validarSessao(0),
      So_equipa: So_equipa('Só o Funcionário e o Gestor preparam faturas.'),
      Ler_reserva: lerReserva({ So_equipa: ['Succeeded'] }),
      Validar: {
        runAfter: { Ler_reserva: ['Succeeded'] }, type: 'Switch',
        expression: `@if(not(contains(createArray('preparar','validar'),${F_ACAO})),'acao',if(not(equals(${RV_ESTADO},${ESTADO_RESERVA.concluida})),'estado',`
          + `if(equals(${RV_EF},${ESTADO_FATURA.emitida}),'emitida',if(and(${F_VALIDAR},not(${F_GESTOR})),'so_gestor',if(and(${F_VALIDAR},not(equals(${RV_EF},${ESTADO_FATURA.porvalidar}))),'nada','ok')))))`,
        cases: {
          acao: { case: 'acao', ...recusar('A ação tem de ser preparar ou validar.', 'acao') },
          estado: { case: 'estado', ...recusar(`Só se prepara a fatura de uma reserva Concluída (a @{${RV_NUM}} está @{${RV_ESTADO_TXT}}).`, 'estado') },
          emitida: { case: 'emitida', ...recusar(`A fatura da reserva @{${RV_NUM}} já foi emitida.`, 'ja_emitida') },
          so_gestor: { case: 'so_gestor', ...recusar('Só o Gestor valida faturas.', 'so_gestor') },
          nada: { case: 'nada', ...recusar('Esta fatura não está por validar. Carrega em Atualizar.', 'nada') },
        },
        default: { actions: {} },
      },
      Ler_cliente: lerCliente({ Validar: ['Succeeded'] }),
      Ler_linhas: dv('ListRecords', {
        entityName: LIN, $orderby: c('nome'),
        $select: [c('nome'), c('quantidade'), c('quantidadedevolvida'), c('saidaem'), c('inicio'), c('fim'), `_${c('recurso')}_value`].join(','),
        $filter: `_${c('reserva')}_value eq @{${RV_ID}}`,
      }, { Ler_cliente: ['Succeeded'] }),
      Sem_linhas: se({ equals: ["@length(outputs('Ler_linhas')?['body/value'])", 0] }, { Ler_linhas: ['Succeeded'] }, recusar('Esta reserva não tem recursos: não há nada a faturar.', 'sem_linhas')),
      Calcular: {
        runAfter: { Sem_linhas: ['Succeeded'] }, type: 'Foreach', foreach: "@outputs('Ler_linhas')?['body/value']", runtimeConfiguration: { concurrency: { repetitions: 1 } },
        actions: {
          Ler_recurso_f: dv('GetItem', { entityName: REC, recordId: `@{${FL}?['_${c('recurso')}_value']}`, $select: ['codigo', 'tipo', 'precohora', 'precounidade'].map(c).join(',') }),
          Linha_f: {
            runAfter: { Ler_recurso_f: ['Succeeded'] }, type: 'Compose',
            inputs: {
              nome: `@{${FL}?['${c('nome')}']}`, codigo: `@{${FR}?['${c('codigo')}']}`, consumivel: `@${F_CONS}`,
              quantidade: `@if(${F_CONS},${F_GASTA},mul(${F_HORAS},${F_QTD}))`, unidade: `@if(${F_CONS},'un','h')`,
              preco: `@${F_PRECO}`, valor: `@${dois(`if(${F_CONS},mul(${F_PRECO},${F_GASTA}),mul(mul(${F_PRECO},${F_HORAS}),${F_QTD}))`)}`,
            },
          },
          Juntar_linha_f: juntar('linhas', "@outputs('Linha_f')", { Linha_f: ['Succeeded'] }),
          Somar: { runAfter: { Juntar_linha_f: ['Succeeded'] }, type: 'IncrementVariable', inputs: { name: 'subtotal', value: "@outputs('Linha_f')?['valor']" } },
        },
      },
      Valores: {
        runAfter: { Calcular: ['Succeeded'] }, type: 'Compose',
        inputs: {
          subtotal: `@${dois("variables('subtotal')")}`,
          iva: `@${dois(`mul(${dois("variables('subtotal')")},${IVA})`)}`,
          total: `@${dois(`add(${dois("variables('subtotal')")},${dois(`mul(${dois("variables('subtotal')")},${IVA})`)})`)}`,
        },
      },
      // Validar: o Gestor valida o que o Funcionário preparou. Se o total mudou (preço alterado, devolução corrigida), recusa.
      Mudou_valor: se({ and: [{ equals: [`@${F_VALIDAR}`, true] }, { not: { equals: [`@${F_TOTAL_GUARDADO}`, `@formatNumber(${V}?['total'],'0.00','en-US')`] } }] }, { Valores: ['Succeeded'] },
        recusar(`Os valores mudaram desde que a fatura foi preparada (eram @{${euros(`float(coalesce(${RV}?['${c('faturatotal')}'],0))`)}} €, agora são @{${euros(`${V}?['total']`)}} €). Prepara-a de novo.`, 'mudou_valor')),
      Linhas_html: escolher("@variables('linhas')",
        `@concat('<tr><td>',${html("item()?['nome']")},'</td><td>',${html("item()?['codigo']")},'</td><td class="n">',formatNumber(item()?['quantidade'],'0.##','pt-PT'),' ',item()?['unidade'],'</td>',`
        + `'<td class="n">',${euros("item()?['preco']")},' €</td><td class="n">',${euros("item()?['valor']")},' €</td></tr>')`,
        { Mudou_valor: ['Succeeded'] }),
      Sem_preco: { runAfter: { Linhas_html: ['Succeeded'] }, type: 'Query', inputs: { from: "@variables('linhas')", where: "@equals(item()?['preco'],0)" } },
      Html: { runAfter: { Sem_preco: ['Succeeded'] }, type: 'Compose', inputs: `@if(${F_GESTOR},${htmlFatura(true).slice(1)},${htmlFatura(false).slice(1)})` },
      Criar_html: od('CreateFile', { folderPath: PASTA_TEMP, name: `Fatura_@{${RV_NUM}}_@{guid()}.html`, body: "@outputs('Html')" }, { Html: ['Succeeded'] }),
      Esperar: esperar(3, { Criar_html: ['Succeeded'] }),
      Converter_pdf: od('ConvertFile', { id: "@outputs('Criar_html')?['body/Id']", type: 'PDF' }, { Esperar: ['Succeeded'] }, true),
      // O HTML (tem o NIF e a morada) apaga-se logo depois da conversão, tenha ela corrido bem ou não: assim não fica no OneDrive
      // quando um passo seguinte falha ou recusa (revisão de 22/12)
      Apagar_html: od('DeleteFile', { id: "@outputs('Criar_html')?['body/Id']" }, { Converter_pdf: ['Succeeded', 'Failed', 'TimedOut'] }),
      // Com a conversão falhada, o Apagar_html «trata» a falha e o âmbito Tentar acabaria bem, sem resposta à app: recusa aqui
      Falhou_conversao: se({ not: { equals: ["@actions('Converter_pdf')?['status']", 'Succeeded'] } }, { Apagar_html: ['Succeeded', 'Failed', 'TimedOut'] },
        recusar('O OneDrive não conseguiu converter o documento para PDF. Tenta de novo daqui a um minuto.', 'conversao')),
      Gravar_pdf: sp('CreateFile', { folderPath: '/Pedidos/Faturas', name: `Fatura_@{${RV_NUM}}_@{if(${F_GESTOR},'','por-validar_')}@{${AGORA_PT('yyyyMMdd-HHmmss')}}.pdf`, body: "@body('Converter_pdf')" }, { Falhou_conversao: ['Succeeded'] }),
      // A reserva relê-se mesmo antes de gravar: outra pessoa pode ter preparado ou emitido a fatura entretanto
      Reler_reserva: dv('GetItem', { entityName: RES, recordId: `@{${RV_ID}}`, $select: [c('estado'), c('estadofatura')].join(',') }, { Gravar_pdf: ['Succeeded'] }),
      Mudou_entretanto: se({ or: [
        { not: { equals: [`@${RR}?['${c('estado')}']`, ESTADO_RESERVA.concluida] } },
        { not: { equals: [`@string(coalesce(${RR}?['${c('estadofatura')}'],''))`, `@string(coalesce(${RV_EF},''))`] } },
      ] }, { Reler_reserva: ['Succeeded'] }, recusar(`A reserva @{${RV_NUM}} ou a fatura mudaram entretanto (outra pessoa preparou ou emitiu a fatura). Carrega em Atualizar. O PDF @{outputs('Gravar_pdf')?['body/Name']} ficou na pasta Faturas e pode apagar-se.`, 'mudou')),
      Emitir: se({ equals: [`@${F_GESTOR}`, true] }, { Mudou_entretanto: ['Succeeded'] }, {
        actions: {
          Linhas_csv: escolher("@variables('linhas')", csvLinha),
          Conteudo_csv: { runAfter: { Linhas_csv: ['Succeeded'] }, type: 'Compose',
            inputs: `@concat(decodeUriComponent('%EF%BB%BF'),${CSV_CAB},${NL},join(body('Linhas_csv'),${NL}),${NL},${csvTotal('Total sem IVA', 'subtotal')},${csvTotal('IVA 23 %', 'iva')},${csvTotal('Total', 'total')})` },
          Gravar_csv: sp('CreateFile', { folderPath: '/Pedidos/Faturas', name: `Fatura_@{${RV_NUM}}_ERP_@{${AGORA_PT('yyyyMMdd-HHmmss')}}.csv`, body: "@outputs('Conteudo_csv')" }, { Conteudo_csv: ['Succeeded'] }),
          Gravar_emitida: atualizar(RES, `@{${RV_ID}}`, {
            [c('estado')]: ESTADO_RESERVA.faturada, [c('estadofatura')]: ESTADO_FATURA.emitida,
            [c('faturasubtotal')]: `@${V}?['subtotal']`, [c('faturaiva')]: `@${V}?['iva']`, [c('faturatotal')]: `@${V}?['total']`,
            [c('faturapdf')]: `@{${ENDERECO('Gravar_pdf')}}`, [c('faturacsv')]: `@{${ENDERECO('Gravar_csv')}}`, [c('faturaemitidaem')]: '@{utcNow()}',
            [`${PFX}_FaturaEmitidaPor@odata.bind`]: `/${UT}(@{${QUEM_ID}})`,
            // ao validar, quem preparou continua a ser o Funcionário; ao preparar e emitir, é o Gestor
            [`${PFX}_FaturaPreparadaPor@odata.bind`]: `/${UT}(@{${F_PREP_ID}})`,
          }, { Gravar_csv: ['Succeeded'] }),
          Responder_emitida: responder({
            resultado: 'ok', id: `@{${ENDERECO('Gravar_pdf')}}`,
            mensagem: `Fatura da reserva @{${RV_NUM}} emitida: @{${euros(`${V}?['total']`)}} € com IVA. O PDF e o CSV para o ERP estão na pasta Faturas e a reserva ficou Faturada.@{if(greater(length(body('Sem_preco')),0),concat(' Atenção: ',string(length(body('Sem_preco'))),' recursos sem preço entraram a 0 €.'),'')}`,
          }, { Gravar_emitida: ['Succeeded'] }),
        },
      }, {
        actions: {
          Gravar_por_validar: atualizar(RES, `@{${RV_ID}}`, {
            [c('estadofatura')]: ESTADO_FATURA.porvalidar,
            [c('faturasubtotal')]: `@${V}?['subtotal']`, [c('faturaiva')]: `@${V}?['iva']`, [c('faturatotal')]: `@${V}?['total']`,
            [c('faturapdf')]: `@{${ENDERECO('Gravar_pdf')}}`,
            [`${PFX}_FaturaPreparadaPor@odata.bind`]: `/${UT}(@{${QUEM_ID}})`,
          }),
          Responder_por_validar: responder({
            resultado: 'ok', id: `@{${ENDERECO('Gravar_pdf')}}`,
            mensagem: `Fatura da reserva @{${RV_NUM}} preparada (@{${euros(`${V}?['total']`)}} € com IVA) e por validar pelo Gestor. O PDF está na pasta Faturas.@{if(greater(length(body('Sem_preco')),0),concat(' Atenção: ',string(length(body('Sem_preco'))),' recursos sem preço entraram a 0 €.'),'')}`,
          }, { Gravar_por_validar: ['Succeeded'] }),
        },
      }),
      ...depoisDaResposta('fatura', { Emitir: ['Succeeded'] }, {
        Atividade_fatura: atividade(`@{if(${F_GESTOR},if(${F_VALIDAR},'Fatura validada e emitida','Fatura emitida'),'Fatura preparada (por validar)')}`, 'Reserva', `@{${RV_NUM}}`,
          `@{outputs('Gravar_pdf')?['body/Name']} · @{${euros(`${V}?['total']`)}} € com IVA · @{length(variables('linhas'))} linhas`, QUEM_ID, {}),
      }),
    }),
    ...erroTecnico('Não foi possível preparar a fatura. Confirma a ligação ao OneDrive for Business e o acesso à biblioteca Pedidos e tenta de novo.'),
  },
};

// 7 · Criar ou atualizar os fluxos e ativá-los ---------------------------------------------------------------------------------
const FLUXOS = [
  { nome: 'EvReq_Requisicao_Emitir', desc: 'DACEventReq · RF13. A equipa emite a requisição de uma reserva em PDF (OneDrive converte o HTML) na biblioteca Pedidos, pasta Requisicoes.', refs: { ...ref('dv'), ...ref('sp'), ...ref('od') }, def: def(requisicaoEmitir) },
  { nome: 'EvReq_Fatura_Preparar', desc: 'DACEventReq · RF13. A equipa prepara a fatura de uma reserva Concluída em PDF, com IVA de 23 %. O Gestor emite (CSV para o ERP, reserva Faturada) e valida as que o Funcionário preparou.', refs: { ...ref('dv'), ...ref('sp'), ...ref('od') }, def: def(faturaPreparar) },
];
const ids = {};
for (const f of FLUXOS) {
  const clientdata = JSON.stringify({ properties: { connectionReferences: f.refs, definition: f.def, templateName: null }, schemaVersion: '1.0.0.0' });
  const ex = (await get('workflows?$select=workflowid,statecode&$filter=' + encodeURIComponent(`category eq 5 and name eq '${f.nome}'`))).value[0];
  if (ex) {
    if (ex.statecode === 1) await chamar('PATCH', `workflows(${ex.workflowid})`, { statecode: 0, statuscode: 1 });
    await chamar('PATCH', `workflows(${ex.workflowid})`, { clientdata, description: f.desc });
    log.push('fluxo atualizado ' + f.nome); ids[f.nome] = ex.workflowid;
  } else {
    const w = await chamar('POST', 'workflows', { name: f.nome, description: f.desc, category: 5, type: 1, primaryentity: 'none', clientdata });
    log.push('fluxo criado ' + f.nome); ids[f.nome] = w.workflowid;
  }
}
for (const [nome, id] of Object.entries(ids)) {
  const r = await fetch(API + `workflows(${id})`, { method: 'PATCH', headers: H, body: JSON.stringify({ statecode: 1, statuscode: 2 }) });
  log.push('ativar ' + nome + ' ' + r.status + (r.ok ? '' : ' ' + (await r.text()).slice(0, 400)));
}
log.push('a seguir: corre outra vez o 04 e o 09 (preço por unidade dos consumíveis e quantidade devolvida)');
console.log(log.join('\n'));
({ log, ids });
}
