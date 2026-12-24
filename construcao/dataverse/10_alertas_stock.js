// DACEventReq · Alertas e reposição de stock · 10 · Fluxos dos alertas ao Gestor (RF15, RF21).
//
// Corre na consola do navegador, no endereço da organização, depois do 01 ao 04 e do 09 (usa as referências de ligação que
// o 03 criou). Idempotente: pode correr-se outra vez depois de um erro, e um fluxo que já existe é atualizado.
// Não cria tabelas nem colunas: os alertas calculam-se na hora a partir das reservas, das linhas e dos recursos (o ecrã
// scrAlertas faz o mesmo cálculo), e o Stock mínimo do Recurso existe desde o 01.
// Fluxos:
//   EvReq_Stock_Repor      (Power Apps V2) o Gestor repõe o stock de um consumível e fica no registo de atividade   RF21
//   EvReq_Stock_Aviso      (Dataverse, o stock de um consumível muda) e-mail aos Gestores quando fica abaixo do mínimo RF21
//   EvReq_Alertas_Resumo   (agendado, todos os dias às 8:00 de Lisboa) e-mail aos Gestores com os alertas do dia      RF15
// Alertas (os mesmos no e-mail e no ecrã):
//   Devoluções em atraso: reservas Em uso cujo fim já passou.
//   Consumíveis abaixo do mínimo: consumíveis que não estão Inativos com Stock abaixo do Stock mínimo.
//   Por validar: reservas Por validar que começam nas próximas 24 horas (ou já começaram).
//   Conflitos: salas e equipamentos de reservas Por validar ou Confirmadas, por sair e ainda por acabar, que estão Em manutenção
//     ou Inativos (os consumíveis contam pelo stock, não pelo estado).
// Os e-mails vão para os Gestores com conta Ativa (e-mail da tabela Utilizador), pela ligação Outlook do 03.
// Limite: o aviso de stock chega a cada mudança que deixa o consumível abaixo do mínimo (o gatilho do Dataverse não traz o
// valor anterior), por isso duas saídas seguidas do mesmo consumível dão dois avisos.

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
const REFS = { dv: { nome: c('DACEventReqDataverse'), api: 'shared_commondataserviceforapps' }, ol: { nome: c('DACEventReqOutlook'), api: 'shared_office365' } };
for (const r of Object.values(REFS)) {
  const ex = (await get(`connectionreferences?$select=connectionreferenceid&$filter=connectionreferencelogicalname eq '${r.nome}'`)).value[0];
  if (!ex) throw new Error(`Falta a referência de ligação ${r.nome}: corre primeiro o 03_fluxos.js.`);
}
const ref = (k) => ({ [REFS[k].api]: { runtimeSource: 'embedded', connection: { connectionReferenceLogicalName: REFS[k].nome }, api: { name: REFS[k].api } } });


// 2 · Peças comuns das definições (as mesmas do 03, com a resposta resultado, mensagem e id) ----------------------------------
const AUTH = "@parameters('$authentication')";
const host = (k, op) => ({ connectionName: REFS[k].api, operationId: op, apiId: '/providers/Microsoft.PowerApps/apis/' + REFS[k].api });
const def = (actions) => ({ $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#', contentVersion: '1.0.0.0', parameters: { $connections: { defaultValue: {}, type: 'Object' }, $authentication: { defaultValue: {}, type: 'SecureObject' } }, triggers: actions.gatilho, actions: actions.acoes });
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
// Texto para e-mails em HTML (como no 04): sem <, > nem & por escapar, e horas de Lisboa
const html = (e) => `replace(replace(replace(string(${e}),'&','&amp;'),'<','&lt;'),'>','&gt;')`;
const horaPT = (e) => `convertFromUtc(${e},'GMT Standard Time','dd/MM/yyyy HH:mm')`;
const enviarEmail = (para, assunto, corpo, runAfter) => ({
  runAfter, type: 'OpenApiConnection',
  inputs: { host: host('ol', 'SendEmailV2'), parameters: { 'emailMessage/To': para, 'emailMessage/Subject': assunto, 'emailMessage/Body': corpo, 'emailMessage/Importance': 'Normal' }, authentication: AUTH },
});
// Os Gestores com conta Ativa e e-mail, para os avisos. Sem nenhum, o fluxo acaba sem enviar.
const lerGestores = (runAfter) => ({
  Ler_gestores: dv('ListRecords', { entityName: UT, $select: `${c('nome')},${c('email')}`, $filter: `${c('perfil')} eq ${PERFIL.gestor} and ${c('estadoconta')} eq ${CONTA.ativa} and ${c('email')} ne null` }, runAfter),
  Emails_gestores: escolher("@outputs('Ler_gestores')?['body/value']", `@item()?['${c('email')}']`, { Ler_gestores: ['Succeeded'] }),
  Sem_gestores: se({ equals: ["@length(body('Emails_gestores'))", 0] }, { Emails_gestores: ['Succeeded'] }, { actions: { Terminar_sem_gestores: terminar({}) } }),
});
const PARA_GESTORES = "@{join(body('Emails_gestores'),';')}";
const RODAPE = '<p style="color:#5f6b66">Mensagem automática da app DACEventReq (GesEventos). Os alertas também se veem no ecrã Alertas.</p>';

// 4 · EvReq_Stock_Repor (só o Gestor) ------------------------------------------------------------------------------------------
// Entradas: 0 Token, 1 RecursoId, 2 Quantidade (inteiro de 1 a 100 000, as unidades que chegaram)
const RR = "outputs('Ler_recurso')?['body']";
const RR_STOCK = `int(coalesce(${RR}?['${c('stock')}'],0))`;
const RR_MIN = `int(coalesce(${RR}?['${c('stockminimo')}'],0))`;
const R_NOVO = `add(${RR_STOCK},${INTEIRO(2)})`;
const stockRepor = {
  gatilho: gatilhoApp([['Token', 'Testemunho de sessão'], ['RecursoId', 'GUID do consumível'], ['Quantidade', 'Unidades a acrescentar, inteiro de 1 a 100 000']]),
  acoes: {
    ...tentar({
      ...validarSessao(0),
      So_gestor: se({ not: { equals: [`@${QUEM}?['${c('perfil')}']`, PERFIL.gestor] } }, { Quem_inativo: ['Succeeded'] }, recusar('Só o Gestor repõe o stock.', 'so_gestor')),
      Qtd_invalida: se({ equals: [`@or(empty(${LIMPA(2)}),${intForaDe(2, 1, 100000)})`, true] }, { So_gestor: ['Succeeded'] }, recusar('A quantidade a repor é um número inteiro de 1 a 100 000.', 'qtd')),
      Ler_recurso: dv('GetItem', { entityName: REC, recordId: `@{${LIMPA(1)}}`, $select: ['recursoid', 'nome', 'codigo', 'tipo', 'estado', 'stock', 'stockminimo'].map(c).join(',') }, { Qtd_invalida: ['Succeeded'] }),
      Validar: {
        runAfter: { Ler_recurso: ['Succeeded'] }, type: 'Switch',
        expression: `@if(not(equals(${RR}?['${c('tipo')}'],${TIPO_RECURSO.consumivel})),'tipo',if(equals(${RR}?['${c('estado')}'],${ESTADO_RECURSO.inativo}),'inativo',if(greater(${R_NOVO},1000000),'maximo','ok')))`,
        cases: {
          tipo: { case: 'tipo', ...recusar('Só os consumíveis têm stock para repor.', 'tipo') },
          inativo: { case: 'inativo', ...recusar('Este consumível está Inativo. Põe-no Disponível em Recursos antes de repor o stock.', 'inativo') },
          maximo: { case: 'maximo', ...recusar('O stock ficava acima de 1 000 000 unidades. Confirma a quantidade.', 'maximo') },
        },
        default: { actions: {} },
      },
      // O stock relê-se mesmo antes de gravar, para a janela entre ler e gravar ser curta (como no 09)
      Reler_stock: dv('GetItem', { entityName: REC, recordId: `@{${RR}?['${c('recursoid')}']}`, $select: c('stock') }, { Validar: ['Succeeded'] }),
      Stock_antes: { runAfter: { Reler_stock: ['Succeeded'] }, type: 'Compose', inputs: `@int(coalesce(outputs('Reler_stock')?['body/${c('stock')}'],0))` },
      Stock_novo: { runAfter: { Stock_antes: ['Succeeded'] }, type: 'Compose', inputs: `@add(outputs('Stock_antes'),${INTEIRO(2)})` },
      Gravar_stock: atualizar(REC, `@${RR}?['${c('recursoid')}']`, { [c('stock')]: "@outputs('Stock_novo')" }, { Stock_novo: ['Succeeded'] }),
      Responder_ok: responder({
        resultado: 'ok', id: `@{${RR}?['${c('recursoid')}']}`,
        mensagem: `Stock de @{${RR}?['${c('nome')}']} reposto: @{outputs('Stock_antes')} → @{outputs('Stock_novo')}.`
          + `@{if(less(outputs('Stock_novo'),${RR_MIN}),concat(' Continua abaixo do mínimo (',string(${RR_MIN}),').'),'')}`,
      }, { Gravar_stock: ['Succeeded'] }),
      ...depoisDaResposta('reposto', { Responder_ok: ['Succeeded'] }, {
        Atividade_reposto: atividade('Reposição de stock', 'Recurso', `@{${RR}?['${c('codigo')}']}`,
          `+@{${INTEIRO(2)}} (@{outputs('Stock_antes')} → @{outputs('Stock_novo')}, mínimo @{${RR_MIN}})`, QUEM_ID, {}),
      }),
    }),
    ...erroTecnico('Não foi possível repor o stock. Confirma que o consumível ainda existe e tenta de novo.'),
  },
};

// 5 · EvReq_Stock_Aviso (gatilho do Dataverse) ------------------------------------------------------------------------------
// Corre quando um recurso é criado ou quando o Stock ou o Stock mínimo mudam (saídas, devoluções, reposições e o Gestor em
// Recursos). Só avisa nos consumíveis que não estão Inativos e ficaram abaixo do mínimo.
const TB = (col) => `triggerBody()?['${c(col)}']`;
const A_STOCK = `int(coalesce(${TB('stock')},0))`;
const A_MIN = `int(coalesce(${TB('stockminimo')},0))`;
const stockAviso = {
  gatilho: {
    Ao_mudar_stock: {
      type: 'OpenApiConnectionWebhook',
      // 4: criado ou alterado. scope 4: em toda a organização (como o EvReq_Modelos_Recursos do 08)
      inputs: { host: host('dv', 'SubscribeWebhookTrigger'), parameters: { 'subscriptionRequest/message': 4, 'subscriptionRequest/entityname': c('recurso'), 'subscriptionRequest/scope': 4, 'subscriptionRequest/filteringattributes': [c('stock'), c('stockminimo')].join(',') }, authentication: AUTH },
    },
  },
  acoes: {
    Abaixo: se({ equals: [`@and(equals(${TB('tipo')},${TIPO_RECURSO.consumivel}),not(equals(${TB('estado')},${ESTADO_RECURSO.inativo})),less(${A_STOCK},${A_MIN}))`, true] }, {},
      { actions: {
        ...lerGestores({}),
        Avisar: enviarEmail(PARA_GESTORES, `DACEventReq: stock baixo de @{${TB('nome')}}`,
          `<p>O consumível <b>@{${html(TB('nome'))}}</b> (@{${html(TB('codigo'))}}) ficou com <b>@{${A_STOCK}}</b> unidades, abaixo do mínimo de @{${A_MIN}}.</p>`
          + '<p>Para repor: Alertas › Stock › escolhe o consumível › Repor stock.</p>' + RODAPE, { Sem_gestores: ['Succeeded'] }),
      } },
      { actions: { Terminar_sem_aviso: terminar({}) } }),
  },
};

// 6 · EvReq_Alertas_Resumo (agendado) ----------------------------------------------------------------------------------------
// Todos os dias às 8:00 (hora de Lisboa). Sem nenhum alerta, não envia nada.
const AG = (n) => `outputs('${n}')?['body/value']`;
const DISP = ESTADO_RECURSO.disponivel;
const lista = (de, linha, runAfter) => escolher(`@${de}`, `@concat('<li>',${linha},'</li>')`, runAfter);
const bloco = (titulo, n) => `@{if(greater(length(body('${n}')),0),concat('<h3>${titulo} (',string(length(body('${n}'))),')</h3><ul>',join(body('${n}'),''),'</ul>'),'')}`;
const alertasResumo = {
  gatilho: {
    Todos_os_dias: { type: 'Recurrence', recurrence: { frequency: 'Day', interval: 1, timeZone: 'GMT Standard Time', schedule: { hours: ['8'], minutes: [0] } } },
  },
  acoes: {
    Ler_atrasadas: dv('ListRecords', { entityName: RES, $select: `${c('numero')},${c('fim')}`, $orderby: `${c('fim')} asc`, $top: 50,
      $filter: `${c('estado')} eq ${ESTADO_RESERVA.emuso} and ${c('fim')} lt @{utcNow()}` }),
    Ler_por_validar: dv('ListRecords', { entityName: RES, $select: `${c('numero')},${c('inicio')}`, $orderby: `${c('inicio')} asc`, $top: 50,
      $filter: `${c('estado')} eq ${ESTADO_RESERVA.porvalidar} and ${c('inicio')} lt @{addHours(utcNow(),24)}` }, { Ler_atrasadas: ['Succeeded'] }),
    Ler_consumiveis: dv('ListRecords', { entityName: REC, $select: ['nome', 'codigo', 'stock', 'stockminimo'].map(c).join(','), $orderby: `${c('nome')} asc`, $top: 500,
      $filter: `${c('tipo')} eq ${TIPO_RECURSO.consumivel} and ${c('estado')} ne ${ESTADO_RECURSO.inativo}` }, { Ler_por_validar: ['Succeeded'] }),
    Abaixo_minimo: filtrar(`@${AG('Ler_consumiveis')}`, `@less(int(coalesce(item()?['${c('stock')}'],0)),int(coalesce(item()?['${c('stockminimo')}'],0)))`, { Ler_consumiveis: ['Succeeded'] }),
    // Filtro pelas tabelas ligadas (propriedade de navegação/coluna, Microsoft Learn «Filter rows by using OData»)
    Ler_conflitos: dv('ListRecords', { entityName: LIN, $select: `${c('nome')},${c('inicio')},_${c('reserva')}_value`, $orderby: `${c('inicio')} asc`, $top: 50,
      $filter: `${c('fim')} gt @{utcNow()} and ${c('saidaem')} eq null and ${PFX}_Recurso/${c('tipo')} ne ${TIPO_RECURSO.consumivel} and ${PFX}_Recurso/${c('estado')} ne ${DISP}`
        + ` and (${PFX}_Reserva/${c('estado')} eq ${ESTADO_RESERVA.porvalidar} or ${PFX}_Reserva/${c('estado')} eq ${ESTADO_RESERVA.confirmada})` }, { Abaixo_minimo: ['Succeeded'] }),
    Total: { runAfter: { Ler_conflitos: ['Succeeded'] }, type: 'Compose',
      inputs: `@add(add(add(length(${AG('Ler_atrasadas')}),length(body('Abaixo_minimo'))),length(${AG('Ler_por_validar')})),length(${AG('Ler_conflitos')}))` },
    Sem_alertas: se({ equals: ["@outputs('Total')", 0] }, { Total: ['Succeeded'] }, { actions: { Terminar_sem_alertas: terminar({}) } }),
    ...lerGestores({ Sem_alertas: ['Succeeded'] }),
    Lista_atrasadas: lista(AG('Ler_atrasadas'), `${html(`item()?['${c('numero')}']`)},' · o fim foi a ',${horaPT(`item()?['${c('fim')}']`)}`, { Sem_gestores: ['Succeeded'] }),
    Lista_stock: lista("body('Abaixo_minimo')", `${html(`item()?['${c('nome')}']`)},' (',${html(`item()?['${c('codigo')}']`)},'): ',string(int(coalesce(item()?['${c('stock')}'],0))),' de mínimo ',string(int(coalesce(item()?['${c('stockminimo')}'],0)))`, { Lista_atrasadas: ['Succeeded'] }),
    Lista_por_validar: lista(AG('Ler_por_validar'), `${html(`item()?['${c('numero')}']`)},' · começa a ',${horaPT(`item()?['${c('inicio')}']`)}`, { Lista_stock: ['Succeeded'] }),
    Lista_conflitos: lista(AG('Ler_conflitos'), `${html(`coalesce(item()?['_${c('reserva')}_value@OData.Community.Display.V1.FormattedValue'],'reserva')`)},' · ',${html(`item()?['${c('nome')}']`)},' · a partir de ',${horaPT(`item()?['${c('inicio')}']`)},', mas está em manutenção ou inativo'`, { Lista_por_validar: ['Succeeded'] }),
    Enviar_resumo: enviarEmail(PARA_GESTORES, "DACEventReq: @{outputs('Total')} @{if(equals(outputs('Total'),1),'alerta','alertas')} de hoje",
      '<p>Bom dia. Estes são os alertas da app DACEventReq às 8:00.</p>'
      + bloco('Devoluções em atraso', 'Lista_atrasadas') + bloco('Consumíveis abaixo do mínimo', 'Lista_stock')
      + bloco('Por validar nas próximas 24 horas', 'Lista_por_validar') + bloco('Conflitos: recursos em manutenção ou inativos', 'Lista_conflitos') + RODAPE,
      { Lista_conflitos: ['Succeeded'] }),
  },
};

// 7 · Criar ou atualizar os fluxos e ativá-los ---------------------------------------------------------------------------------
const FLUXOS = [
  { nome: 'EvReq_Stock_Repor', desc: 'DACEventReq · RF21. O Gestor repõe o stock de um consumível. Fica no registo de atividade.', refs: { ...ref('dv') }, def: def(stockRepor) },
  { nome: 'EvReq_Stock_Aviso', desc: 'DACEventReq · RF21. Quando o stock de um consumível fica abaixo do mínimo, avisa os Gestores por e-mail.', refs: { ...ref('dv'), ...ref('ol') }, def: def(stockAviso) },
  { nome: 'EvReq_Alertas_Resumo', desc: 'DACEventReq · RF15. Todos os dias às 8:00, e-mail aos Gestores com devoluções em atraso, consumíveis abaixo do mínimo, reservas por validar e conflitos.', refs: { ...ref('dv'), ...ref('ol') }, def: def(alertasResumo) },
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
