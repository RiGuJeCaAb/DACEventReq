// DACEventReq · Saídas e devoluções · 09 · Fluxo que regista a saída e a devolução dos recursos de uma reserva (RF12).
//
// Corre na consola do navegador, no endereço da organização, depois do 01 ao 04 (usa as referências de ligação que o 03
// criou). Idempotente: pode correr-se outra vez depois de um erro, e um fluxo que já existe é atualizado.
// Não cria tabelas nem colunas: a Linha de reserva já tem Saída em, Saída por, Devolução em, Devolução por e Estado do
// equipamento desde o 01.
// Fluxo (gatilho Power Apps V2; responde com resultado, mensagem e id):
//   EvReq_Saida_Registar   o Funcionário ou o Gestor regista a saída ou a devolução de recursos de uma reserva   RF12
// Regras (acordadas a 21/12):
//   Saída: reserva Confirmada ou Em uso, a partir de 24 horas antes do início e até ao fim. Salas e equipamentos têm de estar
//     Disponíveis. Os consumíveis descontam-se do stock aqui (e não ao criar a reserva), e só saem se houver stock. A primeira
//     saída põe a reserva Em uso.
//   Devolução: reserva Em uso, só linhas que saíram e ainda não voltaram. Salas e equipamentos voltam Bom, Com danos ou Em
//     falta: com danos ou em falta o recurso passa a Em manutenção. Nos consumíveis indica-se quantos sobraram, que voltam ao
//     stock. A reserva fica Concluída quando nada está fora e já não há linhas por sair (ou o fim já passou).
//   Tudo se verifica antes de gravar: se uma linha tiver um problema, nenhuma é gravada. Mesmo antes de gravar relê-se a
//     reserva (o Gestor pode tê-la cancelado entretanto) e, nos consumíveis, o stock: se já não chega, essa linha não sai.
//   Acertar (Acao acertar, sem linhas): recalcula o estado da reserva a partir das linhas, para o caso de uma gravação a
//     meio ter falhado (linhas gravadas e a reserva ainda Confirmada, ou tudo devolvido e a reserva ainda Em uso).
//   O stock e o movimento pendente gravam-se no mesmo recurso (colunas do 01). Acertar termina a linha sem voltar a
//   mexer no stock, limpa o movimento e recalcula a reserva. A leitura do stock e a escrita continuam sujeitas a concorrência.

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
const valorDe = (mapa, expr) => { const e = Object.entries(mapa); return e.slice(0, -1).reduceRight((resto, [k, v]) => `if(equals(${expr},'${k}'),${v},${resto})`, String(e[e.length - 1][1])); };
// Escolha Estado do equipamento da Linha de reserva, pela ordem do 01_modelo.js
const ESTADO_EQUIP = { bom: OPC, danos: OPC + 1, falta: OPC + 2 };

// 4 · EvReq_Saida_Registar (Funcionário e Gestor) ------------------------------------------------------------------------
// Entradas: 0 Token, 1 ReservaId, 2 Acao (saida ou devolucao), 3 Linhas
// Linhas: JSON, de 1 a 20. Na saída [{"linha":"GUID"}]. Na devolução [{"linha":"GUID","estado":"bom|danos|falta","devolvida":0}]:
// o estado conta nas salas e nos equipamentos, devolvida (quantos sobraram, de 0 à quantidade) nos consumíveis.
const S_ACAO = `toLower(${LIMPA(2)})`;
const SV = "outputs('Ler_reserva')?['body']";
const SV_ID = `${SV}?['${c('reservaid')}']`;
const SV_NUM = `${SV}?['${c('numero')}']`;
const SV_ESTADO = `${SV}?['${c('estado')}']`;
const LINHAS_R = "outputs('Ler_linhas_reserva')?['body/value']";
const LP = "items('Rever_linhas')";
const SL = "first(body('Esta_linha'))";
const SR = "outputs('Ler_recurso_s')?['body']";
const S_NOME = `${SL}?['${c('nome')}']`;
const S_CONSUMIVEL = `equals(${SR}?['${c('tipo')}'],${TIPO_RECURSO.consumivel})`;
const S_QTD = `int(coalesce(${SL}?['${c('quantidade')}'],1))`;
const S_STOCK = `int(coalesce(${SR}?['${c('stock')}'],0))`;
const S_EST = `toLower(trim(string(coalesce(${LP}?['estado'],''))))`;
const S_DEV_TXT = `trim(string(coalesce(${LP}?['devolvida'],'0')))`;
const S_DEV = `int(if(isInt(${S_DEV_TXT}),${S_DEV_TXT},'0'))`;
// O problema de uma linha, ou texto vazio. As duas partes do if podem ser avaliadas: nenhuma expressão pode falhar.
const problemaSaida = `if(not(empty(${SL}?['${c('saidaem')}'])),concat(${S_NOME},' já saiu'),`
  + `if(and(not(${S_CONSUMIVEL}),not(equals(${SR}?['${c('estado')}'],${ESTADO_RECURSO.disponivel}))),concat(${S_NOME},' está em manutenção ou inativo'),`
  + `if(and(${S_CONSUMIVEL},less(${S_STOCK},${S_QTD})),concat(${S_NOME},': só há ',string(${S_STOCK}),' em stock'),'')))`;
const problemaDevolucao = `if(empty(${SL}?['${c('saidaem')}']),concat(${S_NOME},' ainda não saiu'),`
  + `if(not(empty(${SL}?['${c('devolucaoem')}'])),concat(${S_NOME},' já foi devolvido'),`
  + `if(and(not(${S_CONSUMIVEL}),not(contains(createArray('bom','danos','falta'),${S_EST}))),concat(${S_NOME},': escolhe como volta (bom, com danos ou em falta)'),`
  + `if(and(${S_CONSUMIVEL},or(not(isInt(${S_DEV_TXT})),less(${S_DEV},0),greater(${S_DEV},${S_QTD}))),concat(${S_NOME},': os que sobraram vão de 0 a ',string(${S_QTD})),''))))`;
const SA = "items('Aplicar')";
const S_DEPOIS = "outputs('Reler_linhas')?['body/value']";
const S_FORA = "length(body('Fora_depois'))";
const S_POR_SAIR = "length(body('Por_sair_depois'))";
const S_PALAVRA = `if(equals(${S_ACAO},'saida'),'Saída','Devolução')`;
const S_ACERTAR = `equals(${S_ACAO},'acertar')`;
const S_SAIRAM = `sub(length(${S_DEPOIS}),${S_POR_SAIR})`;
const RR_ESTADO = `outputs('Reler_reserva')?['body/${c('estado')}']`;
const RF_ESTADO = `outputs('Reler_reserva_fim')?['body/${c('estado')}']`;
const ESTADOS_ATIVOS = `createArray(${ESTADO_RESERVA.confirmada},${ESTADO_RESERVA.emuso})`;
// Só o fluxo lê o movimento. O ecrã vê apenas o GUID da reserva. Guardam-se os dados originais para repetir exatamente a mesma escrita.
const PEND = c('movimentopendente');
const MOV = `@{${SV_ID}}|@{${SA}?['linha']}|@{${S_ACAO}}|@{utcNow()}|@{${QUEM_ID}}|@{${SA}?['devolvida']}|@{${SV_NUM}}`;
const M = "outputs('Movimento')";
const STOCK = `int(coalesce(outputs('Reler_stock')?['body/${c('stock')}'],0))`;
const problemaPendente = `concat('Usa Acertar estado da reserva em ',last(split(coalesce(${SR}?['${PEND}'],''),'|')),' antes de movimentar ',${S_NOME})`;
const saidaRegistar = {
  gatilho: gatilhoApp([
    ['Token', 'Testemunho de sessão'], ['ReservaId', 'GUID da reserva'], ['Acao', 'saida, devolucao ou acertar'],
    ['Linhas', 'JSON: na saída [{linha: GUID}], na devolução [{linha: GUID, estado: bom|danos|falta, devolvida: inteiro}], de 1 a 20. Vazio em acertar'],
  ]),
  acoes: {
    ...comVariaveis({
      Iniciar_erros: variavel('erros', 'array', []),
      Iniciar_aplicar: variavel('aplicar', 'array', []),
      Iniciar_manutencao: variavel('manutencao', 'array', []),
      Iniciar_sem_stock: variavel('sem_stock', 'array', []),
    }, {
      ...validarSessao(0),
      So_equipa: se({ not: { contains: [`@createArray(${PERFIL.funcionario},${PERFIL.gestor})`, `@${QUEM}?['${c('perfil')}']`] } }, { Quem_inativo: ['Succeeded'] }, recusar('Só o Funcionário e o Gestor registam saídas e devoluções.', 'so_equipa')),
      Ler_reserva: dv('GetItem', { entityName: RES, recordId: `@{${LIMPA(1)}}`, $select: [c('reservaid'), c('numero'), c('estado'), c('inicio'), c('fim'), `_${c('cliente')}_value`].join(',') }, { So_equipa: ['Succeeded'] }),
      Ler_linhas_reserva: dv('ListRecords', { entityName: LIN, $select: [c('linhareservaid'), c('nome'), c('quantidade'), c('saidaem'), c('devolucaoem'), `_${c('recurso')}_value`].join(','), $filter: `_${c('reserva')}_value eq @{${SV_ID}}` }, { Ler_reserva: ['Succeeded'] }),
      // JSON inválido faz falhar este passo e o fluxo responde com o erro técnico
      Ler_pedidas: { runAfter: { Ler_linhas_reserva: ['Succeeded'] }, type: 'Compose', inputs: `@json(if(empty(${LIMPA(3)}),'[]',${LIMPA(3)}))` },
      Ids_pedidas: escolher("@outputs('Ler_pedidas')", "@toLower(string(item()?['linha']))", { Ler_pedidas: ['Succeeded'] }),
      Validar: {
        runAfter: { Ids_pedidas: ['Succeeded'] }, type: 'Switch',
        expression: `@if(not(contains(createArray('saida','devolucao','acertar'),${S_ACAO})),'acao',if(and(${S_ACERTAR},not(contains(${ESTADOS_ATIVOS},${SV_ESTADO}))),'nao_acerta',if(and(not(${S_ACERTAR}),or(less(length(body('Ids_pedidas')),1),greater(length(body('Ids_pedidas')),20))),'linhas',if(less(length(union(body('Ids_pedidas'),body('Ids_pedidas'))),length(body('Ids_pedidas'))),'repetida',if(and(equals(${S_ACAO},'saida'),not(contains(createArray(${ESTADO_RESERVA.confirmada},${ESTADO_RESERVA.emuso}),${SV_ESTADO}))),'nao_sai',if(and(equals(${S_ACAO},'devolucao'),not(equals(${SV_ESTADO},${ESTADO_RESERVA.emuso}))),'nao_devolve',if(and(equals(${S_ACAO},'saida'),less(ticks(utcNow()),ticks(addHours(${SV}?['${c('inicio')}'],-24)))),'cedo',if(and(equals(${S_ACAO},'saida'),greater(ticks(utcNow()),ticks(${SV}?['${c('fim')}']))),'acabou','ok'))))))))`,
        cases: {
          acao: { case: 'acao', ...recusar('Ação desconhecida.', 'acao') },
          nao_acerta: { case: 'nao_acerta', ...recusar('Só se acerta o estado de reservas Confirmadas ou Em uso.', 'nao_acerta') },
          linhas: { case: 'linhas', ...recusar('Escolhe entre 1 e 20 recursos da reserva.', 'linhas') },
          repetida: { case: 'repetida', ...recusar('O mesmo recurso aparece duas vezes.', 'repetida') },
          nao_sai: { case: 'nao_sai', ...recusar('Só saem recursos de reservas Confirmadas ou Em uso. Confirma o estado da reserva.', 'nao_sai') },
          nao_devolve: { case: 'nao_devolve', ...recusar('Só se devolvem recursos de reservas Em uso.', 'nao_devolve') },
          cedo: { case: 'cedo', ...recusar('Ainda é cedo: a saída regista-se a partir de 24 horas antes do início da reserva.', 'cedo') },
          acabou: { case: 'acabou', ...recusar('O fim desta reserva já passou: já não se regista a saída.', 'acabou') },
        },
        default: { actions: {} },
      },
      // Uma linha de cada vez (as variáveis não aguentam passagens em paralelo). Só verifica: nada se grava aqui.
      Rever_linhas: {
        runAfter: { Validar: ['Succeeded'] }, type: 'Foreach', foreach: `@if(${S_ACERTAR},json('[]'),outputs('Ler_pedidas'))`, runtimeConfiguration: { concurrency: { repetitions: 1 } },
        actions: {
          Esta_linha: filtrar(`@${LINHAS_R}`, `@equals(toLower(string(item()?['${c('linhareservaid')}'])),toLower(string(${LP}?['linha'])))`, {}),
          Linha_existe: se({ equals: ["@length(body('Esta_linha'))", 0] }, { Esta_linha: ['Succeeded'] },
            { actions: { Juntar_erro_alheia: juntar('erros', 'um dos recursos já não pertence a esta reserva (carrega em Atualizar)') } },
            { actions: {
              Ler_recurso_s: dv('GetItem', { entityName: REC, recordId: `@{${SL}?['_${c('recurso')}_value']}`, $select: ['recursoid', 'nome', 'tipo', 'estado', 'stock', 'movimentopendente'].map(c).join(',') }),
              Problema_s: { runAfter: { Ler_recurso_s: ['Succeeded'] }, type: 'Compose', inputs: `@if(empty(${SR}?['${PEND}']),if(equals(${S_ACAO},'saida'),${problemaSaida},${problemaDevolucao}),${problemaPendente})` },
              Linha_com_problema_s: se({ not: { equals: ["@empty(outputs('Problema_s'))", true] } }, { Problema_s: ['Succeeded'] },
                { actions: { Juntar_erro_s: juntar('erros', "@{outputs('Problema_s')}") } },
                { actions: { Juntar_aplicar: juntar('aplicar', {
                  linha: `@{${SL}?['${c('linhareservaid')}']}`, recurso: `@{${SR}?['${c('recursoid')}']}`, nome: `@{${SR}?['${c('nome')}']}`,
                  consumivel: `@${S_CONSUMIVEL}`, quantidade: `@${S_QTD}`, estado: `@{${S_EST}}`, devolvida: `@${S_DEV}`,
                }) } }),
            } }),
        },
      },
      Ha_erros: se({ greater: ["@length(variables('erros'))", 0] }, { Rever_linhas: ['Succeeded'] }, recusar(`Não foi possível registar a @{toLower(${S_PALAVRA})}: @{join(variables('erros'),'; ')}.`, 'erros')),
      // O Gestor pode ter cancelado ou rejeitado a reserva enquanto se verificavam as linhas: relê-se mesmo antes de gravar
      Reler_reserva: dv('GetItem', { entityName: RES, recordId: `@{${SV_ID}}`, $select: c('estado') }, { Ha_erros: ['Succeeded'] }),
      Mudou_entretanto: se({ not: { equals: [`@${RR_ESTADO}`, `@${SV_ESTADO}`] } }, { Reler_reserva: ['Succeeded'] },
        recusar(`A reserva @{${SV_NUM}} mudou de estado entretanto (está @{outputs('Reler_reserva')?['body/${c('estado')}@OData.Community.Display.V1.FormattedValue']}). Carrega em Atualizar.`, 'mudou')),
      // Grava linha a linha. Nos consumíveis o stock relê-se mesmo antes de o mudar e, se já não chega, a linha não sai.
      Aplicar: {
        runAfter: { Mudou_entretanto: ['Succeeded'] }, type: 'Foreach', foreach: "@variables('aplicar')", runtimeConfiguration: { concurrency: { repetitions: 1 } },
        actions: {
          Movimenta_stock: se({ and: [{ equals: [`@${SA}?['consumivel']`, true] }, { or: [{ equals: [`@${S_ACAO}`, 'saida'] }, { greater: [`@${SA}?['devolvida']`, 0] }] }] }, {}, {
            actions: {
              Reler_stock: dv('GetItem', { entityName: REC, recordId: `@${SA}?['recurso']`, $select: `${c('stock')},${PEND}` }),
              Livre: se({ equals: [`@empty(outputs('Reler_stock')?['body/${PEND}'])`, true] }, { Reler_stock: ['Succeeded'] }, {
                actions: {
                  Descontar: se({ equals: [`@${S_ACAO}`, 'saida'] }, {}, {
                    actions: {
                      Ha_stock: se({ greaterOrEquals: [`@${STOCK}`, `@${SA}?['quantidade']`] }, {}, {
                        actions: {
                          Gravar_stock_s: atualizar(REC, `@${SA}?['recurso']`, { [c('stock')]: `@sub(${STOCK},${SA}?['quantidade'])`, [PEND]: MOV, [c('reservapendente')]: `@${SV_ID}` }),
                        },
                      }, { actions: { Juntar_sem_stock: juntar('sem_stock', `@${SA}?['nome']`) } }),
                    },
                  }, { actions: {
                    Gravar_stock_d: atualizar(REC, `@${SA}?['recurso']`, { [c('stock')]: `@add(${STOCK},${SA}?['devolvida'])`, [PEND]: MOV, [c('reservapendente')]: `@${SV_ID}` }),
                  } }),
                },
              }, { actions: { Ocupado: juntar('erros', 'Há movimentos pendentes. Atualiza e acerta a reserva.') } }),
            },
          }, { actions: {
            E_saida: se({ equals: [`@${S_ACAO}`, 'saida'] }, {}, {
              actions: {
                Gravar_saida: atualizar(LIN, `@${SA}?['linha']`, { [c('saidaem')]: '@{utcNow()}', [`${PFX}_SaidaPor@odata.bind`]: `/${UT}(@{${QUEM_ID}})` }),
              },
            }, {
              actions: {
                // Com danos ou em falta, o recurso deixa de se poder reservar até o Gestor o pôr outra vez Disponível. Vem antes de
                // gravar a linha: se algo falhar depois, o recurso já está fora de circulação e repetir não faz mal.
                Danificado: se({ and: [{ equals: [`@${SA}?['consumivel']`, false] }, { not: { equals: [`@${SA}?['estado']`, 'bom'] } }] }, {}, {
                  actions: {
                    Por_em_manutencao: atualizar(REC, `@${SA}?['recurso']`, { [c('estado')]: ESTADO_RECURSO.manutencao }),
                    Juntar_manutencao: juntar('manutencao', `@${SA}?['nome']`, { Por_em_manutencao: ['Succeeded'] }),
                  },
                }),
                Gravar_devolucao: atualizar(LIN, `@${SA}?['linha']`, {
                  [c('devolucaoem')]: '@{utcNow()}', [`${PFX}_DevolucaoPor@odata.bind`]: `/${UT}(@{${QUEM_ID}})`,
                  // quantos sobraram (consumíveis): a fatura cobra a quantidade menos estes. Coluna do 12_requisicao_fatura.js
                  [c('quantidadedevolvida')]: `@if(${SA}?['consumivel'],${SA}?['devolvida'],null)`,
                  [c('estadoequipamento')]: `@if(${SA}?['consumivel'],${ESTADO_EQUIP.bom},${valorDe(ESTADO_EQUIP, `${SA}?['estado']`)})`,
                }, { Danificado: ['Succeeded'] }),
              },
            }),
          } }),
        },
      },
      // Também corre em acertar, mesmo que a janela de saída já tenha fechado. Se falhar a limpeza, repetir a
      // atualização da linha mantém a hora, o funcionário e as sobras originais, sem repetir o movimento de stock.
      Ler_pendentes: dv('ListRecords', { entityName: REC, $select: `${c('recursoid')},${PEND}`, $filter: `startswith(${PEND},'@{${SV_ID}}|')` }, { Aplicar: ['Succeeded'] }),
      Concluir_movimentos: {
        runAfter: { Ler_pendentes: ['Succeeded'] }, type: 'Foreach', foreach: "@outputs('Ler_pendentes')?['body/value']", runtimeConfiguration: { concurrency: { repetitions: 1 } },
        actions: {
          Movimento: { runAfter: {}, type: 'Compose', inputs: `@split(items('Concluir_movimentos')?['${PEND}'],'|')` },
          Saida_pendente: se({ equals: [`@${M}[2]`, 'saida'] }, { Movimento: ['Succeeded'] }, {
            actions: {
              Gravar_saida_c: atualizar(LIN, `@${M}[1]`, { [c('saidaem')]: `@${M}[3]`, [`${PFX}_SaidaPor@odata.bind`]: `/${UT}(@{${M}[4]})` }),
            },
          }, { actions: {
            Gravar_devolucao_c: atualizar(LIN, `@${M}[1]`, {
              [c('devolucaoem')]: `@${M}[3]`, [`${PFX}_DevolucaoPor@odata.bind`]: `/${UT}(@{${M}[4]})`,
              [c('quantidadedevolvida')]: `@int(${M}[5])`, [c('estadoequipamento')]: ESTADO_EQUIP.bom,
            }),
          } }),
          Limpar_movimento: atualizar(REC, `@items('Concluir_movimentos')?['${c('recursoid')}']`, { [PEND]: '@null', [c('reservapendente')]: '@null' }, { Saida_pendente: ['Succeeded'] }),
        },
      },
      // Estado da reserva depois de gravar, calculado das linhas (e não da ação, para o acertar reparar uma gravação a meio):
      // Concluída quando já saiu alguma coisa, nada está fora e já não há linhas por sair (ou o fim já passou, e o que não saiu
      // já não sai). Em uso quando já saiu alguma coisa. Senão fica como está.
      Reler_linhas: dv('ListRecords', { entityName: LIN, $select: [c('linhareservaid'), c('saidaem'), c('devolucaoem')].join(','), $filter: `_${c('reserva')}_value eq @{${SV_ID}}` }, { Concluir_movimentos: ['Succeeded'] }),
      Fora_depois: filtrar(`@${S_DEPOIS}`, `@and(not(empty(item()?['${c('saidaem')}'])),empty(item()?['${c('devolucaoem')}']))`, { Reler_linhas: ['Succeeded'] }),
      Por_sair_depois: filtrar(`@${S_DEPOIS}`, `@empty(item()?['${c('saidaem')}'])`, { Fora_depois: ['Succeeded'] }),
      Estado_novo: {
        runAfter: { Por_sair_depois: ['Succeeded'] }, type: 'Compose',
        inputs: `@if(and(greater(${S_SAIRAM},0),equals(${S_FORA},0),or(equals(${S_POR_SAIR},0),greater(ticks(utcNow()),ticks(${SV}?['${c('fim')}'])))),${ESTADO_RESERVA.concluida},if(greater(${S_SAIRAM},0),${ESTADO_RESERVA.emuso},${SV_ESTADO}))`,
      },
      // Relê o estado mesmo antes de o mudar: um cancelamento do Gestor entretanto não é substituído por Em uso ou Concluída
      Reler_reserva_fim: dv('GetItem', { entityName: RES, recordId: `@{${SV_ID}}`, $select: c('estado') }, { Estado_novo: ['Succeeded'] }),
      Mudar_estado: se({ and: [{ not: { equals: ["@outputs('Estado_novo')", `@${RF_ESTADO}`] } }, { contains: [`@${ESTADOS_ATIVOS}`, `@${RF_ESTADO}`] }] }, { Reler_reserva_fim: ['Succeeded'] }, {
        actions: { Gravar_estado: atualizar(RES, `@${SV_ID}`, { [c('estado')]: "@outputs('Estado_novo')" }) },
      }),
      Houve_pendentes: se({ greater: ["@length(variables('erros'))", 0] }, { Mudar_estado: ['Succeeded'] }, recusar("@{first(variables('erros'))}", 'pendentes')),
      Responder_ok: responder({
        resultado: 'ok', id: `@{${SV_ID}}`,
        mensagem: `@{if(${S_ACERTAR},concat('Estado da reserva ',${SV_NUM},if(equals(outputs('Estado_novo'),${RF_ESTADO}),' confirmado: já estava certo.',if(equals(outputs('Estado_novo'),${ESTADO_RESERVA.concluida}),' acertado para Concluída.',' acertado para Em uso.'))),`
          + `concat(${S_PALAVRA},' registada na reserva ',${SV_NUM},': ',string(sub(length(variables('aplicar')),length(variables('sem_stock')))),if(equals(sub(length(variables('aplicar')),length(variables('sem_stock'))),1),' recurso.',' recursos.'),`
          + `if(equals(outputs('Estado_novo'),${ESTADO_RESERVA.concluida}),' A reserva ficou Concluída.',if(equals(${S_ACAO},'saida'),concat(' A reserva está Em uso.',if(greater(${S_POR_SAIR},0),concat(' Faltam sair ',string(${S_POR_SAIR}),'.'),'')),concat(' Ficam ',string(${S_FORA}),' por devolver.')))))}`
          + `@{if(greater(length(variables('sem_stock')),0),concat(' Não saíram por falta de stock: ',join(variables('sem_stock'),', '),'.'),'')}`
          + `@{if(greater(length(variables('manutencao')),0),concat(' Passaram a Em manutenção: ',join(variables('manutencao'),', '),'.'),'')}`
          + `@{if(and(not(equals(outputs('Estado_novo'),${RF_ESTADO})),not(contains(${ESTADOS_ATIVOS},${RF_ESTADO}))),' Atenção: a reserva mudou de estado entretanto e não foi alterada.','')}`,
      }, { Houve_pendentes: ['Succeeded'] }),
      ...depoisDaResposta('registada', { Responder_ok: ['Succeeded'] }, {
        // As linhas que não saíram por falta de stock não entram no registo
        Aplicadas: filtrar("@variables('aplicar')", "@not(contains(variables('sem_stock'),item()?['nome']))", {}),
        Nomes_aplicados: escolher("@body('Aplicadas')", "@if(item()?['consumivel'],concat(item()?['nome'],' (',string(item()?['quantidade']),if(equals(" + `${S_ACAO}` + ",'devolucao'),concat(', sobraram ',string(item()?['devolvida'])),''),')'),if(equals(" + `${S_ACAO}` + ",'devolucao'),concat(item()?['nome'],' (',item()?['estado'],')'),item()?['nome']))", { Aplicadas: ['Succeeded'] }),
        Atividade_registada: atividade(`@{if(${S_ACERTAR},'Acerto do estado da reserva',concat(${S_PALAVRA},' de recursos'))}`, 'Reserva', `@{${SV_NUM}}`, `@{if(${S_ACERTAR},if(equals(outputs('Estado_novo'),${ESTADO_RESERVA.concluida}),'Concluída',if(equals(outputs('Estado_novo'),${ESTADO_RESERVA.emuso}),'Em uso','sem mudança')),join(body('Nomes_aplicados'),', '))}`, QUEM_ID, { Nomes_aplicados: ['Succeeded'] }),
      }),
    }),
    ...erroTecnico('Não foi possível registar. Atualiza, usa Acertar estado da reserva se aparecer e repete só o que faltar.'),
  },
};

// 5 · Criar ou atualizar o fluxo e ativá-lo ------------------------------------------------------------------------------------
const FLUXOS = [
  { nome: 'EvReq_Saida_Registar', desc: 'DACEventReq · RF12. O Funcionário ou o Gestor regista a saída ou a devolução dos recursos de uma reserva. Desconta e repõe o stock dos consumíveis.', refs: { ...ref('dv') }, def: def(saidaRegistar) },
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
