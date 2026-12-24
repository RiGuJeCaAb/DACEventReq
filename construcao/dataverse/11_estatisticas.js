// DACEventReq · Estatísticas · 11 · Fluxo que exporta as estatísticas para Excel (RF18).
//
// Corre na consola do navegador, no endereço da organização, depois do 01 ao 04 e do 08 (usa as referências de ligação do 03
// e do 08 e a variável de ambiente Site SharePoint do 08). Idempotente: pode correr-se outra vez depois de um erro, e um fluxo
// que já existe é atualizado. Não cria tabelas nem colunas.
// As estatísticas calculam-se na app (ecrã scrEstatisticas), por período: reservas por tipo de pedido, origem, estado e cliente,
// pedidos dos clientes por estado e ficheiros por tipo (extensão). Este fluxo só recebe as linhas já contadas e grava-as num
// ficheiro CSV na biblioteca Pedidos do SharePoint, pasta Estatisticas, que a app abre a seguir.
// Fluxo (gatilho Power Apps V2; responde com resultado, mensagem e id):
//   EvReq_Estatisticas_Exportar   o Gestor exporta as estatísticas do período para um CSV que abre no Excel   RF18
// O CSV leva ponto e vírgula entre colunas e a marca UTF-8 no início, para o Excel em português abrir as colunas e os acentos
// sem passos extra.

{ // bloco: as declarações ficam só aqui dentro, por isso podes colar este script no mesmo separador dos outros sem F5
const SOLUCAO = 'DACEventReq';
const PT = 2070; // português (Portugal)
const API = '/api/data/v9.2/';
const H = { 'Content-Type': 'application/json; charset=utf-8', 'OData-MaxVersion': '4.0', 'OData-Version': '4.0', Accept: 'application/json', 'MSCRM.SolutionUniqueName': SOLUCAO, Prefer: 'return=representation' };
const log = [];
const get = (u) => fetch(API + u, { headers: { Accept: 'application/json' } }).then(async (r) => { if (!r.ok) throw new Error(`GET ${u} ${r.status} ${(await r.text()).slice(0, 300)}`); return r.json(); });
async function chamar(metodo, p, b, cabecalhos = {}) {
  const r = await fetch(API + p, { method: metodo, headers: { ...H, ...cabecalhos }, body: b ? JSON.stringify(b) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${metodo} ${p} ${r.status} ${t.slice(0, 600)}`);
  return t ? JSON.parse(t) : {};
}

// 0 · Prefixo, valores das escolhas e nomes dos conjuntos de entidades (lidos do ambiente, não adivinhados) -------------
const editor = (await get("publishers?$select=customizationprefix,customizationoptionvalueprefix&$filter=uniquename eq 'GesEventos'")).value[0];
if (!editor) throw new Error('Falta o editor GesEventos: corre primeiro o 01_modelo.js.');
const PFX = editor.customizationprefix;
const OPC = editor.customizationoptionvalueprefix * 10000;
const c = (n) => `${PFX}_${n}`.toLowerCase(); // nome lógico de uma coluna ou tabela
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
// Escolhas das tabelas Recurso e Cliente, pela ordem do 01_modelo.js
const TIPO_RECURSO = { sala: OPC, equipamento: OPC + 1, consumivel: OPC + 2 };
const ESTADO_RECURSO = { disponivel: OPC, manutencao: OPC + 1, inativo: OPC + 2 };
const TIPO_CLIENTE = { interno: OPC, externo: OPC + 1 };
// Escolhas da tabela Reserva, pela ordem do 01_modelo.js. A app nunca escolhe a origem «Área do cliente» (chega com os ficheiros).
const TIPO_PEDIDO = { sala: OPC, equipamento: OPC + 1 };
// app: reserva criada a partir de um pedido que o Cliente enviou na app (C2), opção «Área do cliente» do 01
const ORIGEM = { email: OPC, telefone: OPC + 1, presencial: OPC + 2, app: OPC + 3 };
const ESTADO_RESERVA = { porvalidar: OPC, confirmada: OPC + 1, emuso: OPC + 2, concluida: OPC + 3, faturada: OPC + 4, rejeitada: OPC + 5, cancelada: OPC + 6 };

// 1 · Referências de ligação (criadas pelo 03). Confirma-se antes de mudar qualquer coisa -------------------------------
// SharePoint: a referência que o 08 criou para os ficheiros dos pedidos
const REFS = { dv: { nome: c('DACEventReqDataverse'), api: 'shared_commondataserviceforapps' }, sp: { nome: c('DACEventReqSharePoint'), api: 'shared_sharepointonline' } };
for (const r of Object.values(REFS)) {
  const ex = (await get(`connectionreferences?$select=connectionreferenceid&$filter=connectionreferencelogicalname eq '${r.nome}'`)).value[0];
  if (!ex) throw new Error(`Falta a referência de ligação ${r.nome}: corre primeiro o 03_fluxos.js e o 08_pedidos_cliente.js.`);
}
const ref = (k) => ({ [REFS[k].api]: { runtimeSource: 'embedded', connection: { connectionReferenceLogicalName: REFS[k].nome }, api: { name: REFS[k].api } } });


// 2 · Peças comuns das definições (as mesmas do 03, com a resposta resultado, mensagem e id) ----------------------------------
const AUTH = "@parameters('$authentication')";
const host = (k, op) => ({ connectionName: REFS[k].api, operationId: op, apiId: '/providers/Microsoft.PowerApps/apis/' + REFS[k].api });
// Variável de ambiente Site SharePoint (criada pelo 08). Nos fluxos de uma solução entra como parâmetro da definição com o nome
// «mostra (esquema)», como no 08. Só se confirma que tem valor (o atual ou o predefinido) e que é um endereço https://servidor/…:
// o valor não se escreve aqui.
const SITE = { schema: `${PFX}_SiteSharePoint` };
{
  const d = (await get(`environmentvariabledefinitions?$select=environmentvariabledefinitionid,displayname,defaultvalue&$filter=schemaname eq '${SITE.schema}'`)).value[0];
  if (!d) throw new Error('Falta a variável de ambiente Site SharePoint: corre primeiro o 08_pedidos_cliente.js.');
  const v = (await get(`environmentvariablevalues?$select=environmentvariablevalueid,value&$filter=_environmentvariabledefinitionid_value eq ${d.environmentvariabledefinitionid}`)).value[0];
  const valor = String(v?.value || d.defaultvalue || '').trim();
  if (!valor) throw new Error('A variável Site SharePoint não tem valor: preenche o Valor atual (guia C1) e corre o 11 outra vez.');
  if (!/^https:\/\/[^/]+\/./i.test(valor)) throw new Error('A variável Site SharePoint não parece o endereço de um site (https://servidor/sites/…): corrige-a e corre o 11 outra vez.');
  if (!v?.value) log.push('aviso: a variável Site SharePoint só tem o Valor predefinido');
  SITE.param = `${d.displayname || 'Site SharePoint'} (${SITE.schema})`;
}
const P_SITE = `parameters('${SITE.param}')`;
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
// Números: a app manda texto invariante (ponto decimal). Converte-se só depois de validar, e a conversão tem sempre um valor
// válido por omissão, para nunca falhar mesmo que a expressão seja avaliada no ramo que não conta.
const INTEIRO = (i) => `int(if(isInt(${LIMPA(i)}),${LIMPA(i)},'0'))`;
// isFloat e float com 'en-US' explícito (ponto decimal), sem vírgulas e no máximo duas casas decimais
const DECIMAL_OK = (i) => `and(isFloat(${LIMPA(i)},'en-US'),not(contains(${LIMPA(i)},',')),or(not(contains(${LIMPA(i)},'.')),lessOrEquals(length(last(split(${LIMPA(i)},'.'))),2)))`;
const DECIMAL = (i) => `float(if(${DECIMAL_OK(i)},${LIMPA(i)},'0'),'en-US')`;
const intForaDe = (i, min, max) => `and(not(empty(${LIMPA(i)})),or(not(isInt(${LIMPA(i)})),less(${INTEIRO(i)},${min}),greater(${INTEIRO(i)},${max})))`;
const decForaDe = (i, min, max) => `and(not(empty(${LIMPA(i)})),or(not(${DECIMAL_OK(i)}),less(${DECIMAL(i)},${min}),greater(${DECIMAL(i)},${max})))`;
const ouNulo = (cond, valor) => `@if(${cond},${valor},null)`;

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
const tentar = (actions) => ({ Tentar: { runAfter: {}, type: 'Scope', actions } });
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

// 3 · Peças comuns das reservas (as mesmas do 04) ------------------------------------------------------------------------
const variavel = (nome, tipo, valor, runAfter) => ({ runAfter, type: 'InitializeVariable', inputs: { variables: [{ name: nome, type: tipo, value: valor }] } });
const juntar = (nome, valor, runAfter = {}) => ({ runAfter, type: 'AppendToArrayVariable', inputs: { name: nome, value: valor } });
const filtrar = (de, onde, runAfter) => ({ runAfter, type: 'Query', inputs: { from: de, where: onde } });
const escolher = (de, sel, runAfter) => ({ runAfter, type: 'Select', inputs: { from: de, select: sel } });
// As variáveis só se iniciam no nível de topo do fluxo: o Tentar corre depois delas
const comVariaveis = (vars, actions) => {
  const nomes = Object.keys(vars);
  const iniciar = Object.fromEntries(nomes.map((n, i) => [n, { ...vars[n], runAfter: i ? { [nomes[i - 1]]: ['Succeeded'] } : {} }]));
  return { ...iniciar, Tentar: { runAfter: { [nomes[nomes.length - 1]]: ['Succeeded'] }, type: 'Scope', actions } };
};
const sp = (op, parameters, runAfter = {}) => ({ runAfter, type: 'OpenApiConnection', inputs: { host: host('sp', op), parameters: { dataset: `@${P_SITE}`, ...parameters }, authentication: AUTH } });

// 4 · EvReq_Estatisticas_Exportar (só o Gestor) ------------------------------------------------------------------------------
// Entradas: 0 Token, 1 Periodo (texto, por exemplo «01/12/2026 a 31/12/2026»), 2 Linhas
// Linhas: JSON, de 1 a 300, [{"dimensao":"Tipo de pedido","valor":"Reserva de sala","n":12}], pela ordem em que a app as mostra.
// Responde com o endereço do ficheiro (id), para a app o abrir.
const E_LINHAS = "outputs('Ler_linhas')";
const E_PERIODO = `${LIMPA(1)}`;
// Uma célula CSV: entre aspas, com as aspas de dentro dobradas e sem mudanças de linha. Um texto que comece por = + - @ leva um
// apóstrofo à frente, para o Excel não o ler como fórmula (um nome de cliente vem de fora)
const limpo = (e) => `replace(replace(replace(string(coalesce(${e},'')),'"','""'),decodeUriComponent('%0D'),' '),decodeUriComponent('%0A'),' ')`;
const celula = (e) => `concat('"',if(contains(createArray('=','+','-','@'),take(${limpo(e)},1)),'''',''),${limpo(e)},'"')`;
const NL = "decodeUriComponent('%0D%0A')";
const AGORA_PT = (f) => `convertFromUtc(utcNow(),'GMT Standard Time','${f}')`;
const PASTA = '/Pedidos/Estatisticas';
const FICHEIRO = "outputs('Gravar_csv')?['body']";
// O caminho que o SharePoint devolve pode já ser o endereço completo, começar no servidor (/sites/…) ou no site (/Pedidos/…):
// o endereço faz-se nos três casos, como o ABRIR_URL da app. O split(...)[2] é o servidor: o script confirma o https://servidor/
const CAMINHO = `string(coalesce(${FICHEIRO}?['Path'],''))`;
const ENDERECO = `if(startsWith(${CAMINHO},'http'),${CAMINHO},if(or(startsWith(${CAMINHO},'/sites/'),startsWith(${CAMINHO},'/teams/')),concat('https://',split(trim(${P_SITE}),'/')[2],${CAMINHO}),concat(trim(${P_SITE}),if(startsWith(${CAMINHO},'/'),'','/'),${CAMINHO})))`;
const estatisticasExportar = {
  gatilho: gatilhoApp([
    ['Token', 'Testemunho de sessão'], ['Periodo', 'Período das estatísticas, em texto'],
    ['Linhas', 'JSON [{dimensao, valor, n}], de 1 a 300'],
  ]),
  acoes: {
    ...tentar({
      ...validarSessao(0),
      So_gestor: se({ not: { equals: [`@${QUEM}?['${c('perfil')}']`, PERFIL.gestor] } }, { Quem_inativo: ['Succeeded'] }, recusar('Só o Gestor exporta as estatísticas.', 'so_gestor')),
      // JSON inválido faz falhar este passo e o fluxo responde com o erro técnico
      Ler_linhas: { runAfter: { So_gestor: ['Succeeded'] }, type: 'Compose', inputs: `@json(if(empty(${LIMPA(2)}),'[]',${LIMPA(2)}))` },
      Linhas_validas: se({ equals: [`@or(less(length(${E_LINHAS}),1),greater(length(${E_LINHAS}),300))`, true] }, { Ler_linhas: ['Succeeded'] },
        recusar('Não há estatísticas para exportar neste período.', 'vazio')),
      Linhas_csv: escolher(`@${E_LINHAS}`, `@concat(${celula("item()?['dimensao']")},';',${celula("item()?['valor']")},';',string(int(coalesce(item()?['n'],0))))`, { Linhas_validas: ['Succeeded'] }),
      Conteudo_csv: { runAfter: { Linhas_csv: ['Succeeded'] }, type: 'Compose',
        inputs: `@concat(decodeUriComponent('%EF%BB%BF'),'Estatísticas DACEventReq;',${celula(E_PERIODO)},';',${NL},'Dimensão;Valor;Quantidade',${NL},join(body('Linhas_csv'),${NL}),${NL})` },
      // O conector cria a pasta Estatisticas se ainda não existir, como as subpastas dos pedidos no 08
      Gravar_csv: sp('CreateFile', { folderPath: PASTA, name: `Estatisticas_@{${AGORA_PT('yyyyMMdd-HHmmss')}}.csv`, body: "@outputs('Conteudo_csv')" }, { Conteudo_csv: ['Succeeded'] }),
      Responder_ok: responder({
        resultado: 'ok', id: `@{${ENDERECO}}`,
        mensagem: `Estatísticas exportadas (@{length(${E_LINHAS})} linhas) para @{${FICHEIRO}?['Name']}, na pasta Estatisticas da biblioteca Pedidos.`,
      }, { Gravar_csv: ['Succeeded'] }),
      ...depoisDaResposta('exportadas', { Responder_ok: ['Succeeded'] }, {
        Atividade_exportadas: atividade('Exportação de estatísticas', 'Estatísticas', `@{${FICHEIRO}?['Name']}`, `@{${E_PERIODO}} · @{length(${E_LINHAS})} linhas`, QUEM_ID, {}),
      }),
    }),
    ...erroTecnico('Não foi possível exportar as estatísticas. Confirma o acesso à biblioteca Pedidos do SharePoint e tenta de novo.'),
  },
};

// 5 · Criar ou atualizar o fluxo e ativá-lo ------------------------------------------------------------------------------------
const FLUXOS = [
  { nome: 'EvReq_Estatisticas_Exportar', desc: 'DACEventReq · RF18. O Gestor exporta as estatísticas do período para um ficheiro CSV (abre no Excel) na biblioteca Pedidos, pasta Estatisticas.', refs: { ...ref('dv'), ...ref('sp') }, def: def(estatisticasExportar) },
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
console.log(log.join('\n'));
({ log, ids });
}
