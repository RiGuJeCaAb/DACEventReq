// DACEventReq · Recursos e reservas · 04 · Nomes das colunas Estado e fluxos que gravam recursos e clientes.
//
// Corre na consola do navegador, no endereço da organização, depois do 01, do 02 e do 03 (usa as referências de ligação
// que o 03 criou). Idempotente: pode correr-se outra vez depois de um erro, e um fluxo que já existe é atualizado.
//
// Nomes das colunas Estado. O Dataverse em português chama «Estado» à coluna de sistema statecode. As tabelas Recurso e
//     Reserva tinham também uma coluna nossa chamada «Estado», e com dois nomes iguais o Power Apps não sabe qual é qual.
//     O script muda só o nome a mostrar (o nome lógico gev_estado e os valores ficam iguais): «Estado do recurso» e
//     «Estado da reserva», como já era «Estado da conta» no Utilizador.
// Fluxos (gatilho Power Apps V2; respondem todos com resultado, mensagem e id):
//   EvReq_Recurso_Guardar   o Gestor cria ou altera um recurso (sala, equipamento ou consumível)          RF15
//   EvReq_Cliente_Guardar   o Funcionário ou o Gestor cria ou altera um cliente                            RF15
//   EvReq_Reserva_Criar     o Funcionário ou o Gestor regista uma reserva Por validar, com conflitos       RF05 RF06
//   EvReq_Reserva_Decidir   o Gestor valida ou rejeita, o Funcionário ou o Gestor cancela, e-mail ao cliente RF07 RF11
// O perfil de quem grava vem sempre da sessão no Dataverse, nunca da app. Os números chegam como texto no formato invariante
// (ponto decimal) e o fluxo volta a validá-los.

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

// 2 · Nomes das colunas Estado ------------------------------------------------------------------------------------------
// As definições de colunas atualizam-se com PUT da definição inteira, lida antes, e o cabeçalho MSCRM.MergeLabels: true para
// não apagar os rótulos noutras línguas. As opções da escolha não vão no pedido e não mudam.
const NOMES = [['Recurso', 'Estado do recurso'], ['Reserva', 'Estado da reserva']];
for (const [tabela, novo] of NOMES) {
  const url = `EntityDefinitions(LogicalName='${c(tabela)}')/Attributes(LogicalName='${c('Estado')}')/Microsoft.Dynamics.CRM.PicklistAttributeMetadata`;
  const atual = await get(url);
  const rotulos = atual.DisplayName?.LocalizedLabels || [];
  if (rotulos.some((l) => l.LanguageCode === PT && l.Label === novo)) { log.push(`nome já certo ${c(tabela)}.${c('Estado')}: ${novo}`); continue; }
  const corpo = { ...atual, '@odata.type': 'Microsoft.Dynamics.CRM.PicklistAttributeMetadata', DisplayName: { LocalizedLabels: [{ Label: novo, LanguageCode: PT }] } };
  delete corpo['@odata.context'];
  await chamar('PUT', url.replace('/Microsoft.Dynamics.CRM.PicklistAttributeMetadata', ''), corpo, { 'MSCRM.MergeLabels': 'true', Prefer: 'return=minimal' });
  log.push(`nome mudado ${c(tabela)}.${c('Estado')}: ${novo}`);
}
// Publica sempre: se uma execução anterior parou entre a mudança do nome e a publicação, esta fecha o trabalho
{
  await chamar('POST', 'PublishXml', { ParameterXml: `<importexportxml><entities>${NOMES.map(([t]) => `<entity>${c(t)}</entity>`).join('')}</entities></importexportxml>` });
  log.push('publicado');
}

// 3 · Peças comuns das definições (as mesmas do 03, com a resposta resultado, mensagem e id) ----------------------------------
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
// Gravar uma linha nova ou alterar a que a app indicou. Cada ramo responde com o id e regista a atividade depois da resposta.
// antesCriar: ações que correm antes de criar (por exemplo gerar o código); soCriar: campos que só se escrevem ao criar.
// textoOk e detalhe podem ser texto ou função do ramo ('criado' ou 'alterado').
const gravar = (conj, chave, idEntrada, campos, nomeTabela, textoOk, detalhe, runAfter, antesCriar = {}, soCriar = {}) => { const det = (o) => (typeof detalhe === 'function' ? detalhe(o) : detalhe); return se({ equals: [`@empty(${idEntrada})`, true] }, runAfter, {
  actions: {
    ...antesCriar,
    Criar: criar(conj, { ...campos, ...soCriar }, Object.keys(antesCriar).length ? { [Object.keys(antesCriar).pop()]: ['Succeeded'] } : {}),
    Responder_criado: responder({ resultado: 'ok', mensagem: textoOk('criado'), id: `@{outputs('Criar')?['body/${c(chave)}']}` }, { Criar: ['Succeeded'] }),
    ...depoisDaResposta('criado', { Responder_criado: ['Succeeded'] }, {
      Atividade_criado: atividade(`${nomeTabela} criado`, nomeTabela, `@{outputs('Criar')?['body/${c(chave)}']}`, det('criado'), QUEM_ID, {}),
    }),
  },
}, {
  actions: {
    Alterar: atualizar(conj, `@${idEntrada}`, campos),
    Responder_alterado: responder({ resultado: 'ok', mensagem: textoOk('alterado'), id: `@{${idEntrada}}` }, { Alterar: ['Succeeded'] }),
    ...depoisDaResposta('alterado', { Responder_alterado: ['Succeeded'] }, {
      Atividade_alterado: atividade(`${nomeTabela} alterado`, nomeTabela, `@{${idEntrada}}`, det('alterado'), QUEM_ID, {}),
    }),
  },
}); };
// Outra linha (que não a que se está a alterar) já tem este valor numa coluna única
const repetido = (procurar, chave, idEntrada) => ({ and: [
  { greater: [`@length(outputs('${procurar}')?['body/value'])`, 0] },
  { not: { equals: [`@toLower(string(first(outputs('${procurar}')?['body/value'])?['${c(chave)}']))`, `@toLower(${idEntrada})`] } },
] });

// 4 · EvReq_Recurso_Guardar (só Gestor) -----------------------------------------------------------------------------------
// Entradas: 0 Token, 1 RecursoId, 2 Nome, 3 Codigo (ignorado: o código é gerado), 4 Tipo, 5 Capacidade, 6 NumeroSerie, 7 Estado, 8 PrecoHora, 9 Stock, 10 StockMinimo
const R_TIPO = `toLower(${LIMPA(4)})`;
const R_ESTADO = `toLower(${LIMPA(7)})`;
// Código da etiqueta gerado ao criar: prefixo do tipo e o número seguinte ao maior que já existe com esse prefixo (SL-0001,
// EQ-0001, CN-0001). Nunca muda depois de criado. A chave alternativa Código único continua a impedir repetidos.
const R_PREFIXO = `if(equals(${R_TIPO},'sala'),'SL-',if(equals(${R_TIPO},'equipamento'),'EQ-','CN-'))`;
const SUFIXO = `last(split(coalesce(item()?['${c('codigo')}'],''),'-'))`;
const gerarCodigo = {
  Listar_codigos: dv('ListRecords', { entityName: REC, $select: c('codigo'), $top: 5000, $filter: `startswith(${c('codigo')},'@{${R_PREFIXO}}')` }),
  Numeros: { runAfter: { Listar_codigos: ['Succeeded'] }, type: 'Select', inputs: { from: "@outputs('Listar_codigos')?['body/value']", select: `@int(if(isInt(${SUFIXO}),${SUFIXO},'0'))` } },
};
const NOVO_CODIGO = `@{concat(${R_PREFIXO},formatNumber(add(max(union(body('Numeros'),createArray(0))),1),'0000'))}`;
// Valor da escolha a partir do código: if(equals(e,'sala'),v0,if(equals(e,'equipamento'),v1,v2)). O último é o que sobra,
// por isso o código tem de ter sido validado antes.
const valorDe = (mapa, expr) => { const e = Object.entries(mapa); return e.slice(0, -1).reduceRight((resto, [k, v]) => `if(equals(${expr},'${k}'),${v},${resto})`, String(e[e.length - 1][1])); };
const recursoGuardar = {
  gatilho: gatilhoApp([
    ['Token', 'Testemunho de sessão'], ['RecursoId', 'GUID do recurso a alterar, ou vazio para criar'], ['Nome', 'Nome, 2 a 160 carateres'],
    ['Codigo', 'Ignorado (o código da etiqueta é gerado pelo fluxo)'], ['Tipo', 'sala, equipamento ou consumivel'],
    ['Capacidade', 'Lugares (só salas), inteiro, ou vazio'], ['NumeroSerie', 'N.º de série (só equipamentos), ou vazio'],
    ['Estado', 'disponivel, manutencao ou inativo'], ['PrecoHora', 'Preço por hora (salas e equipamentos) ou por unidade (consumíveis, desde o 12), com ponto decimal, ou vazio'],
    ['Stock', 'Stock (só consumíveis), inteiro, ou vazio'], ['StockMinimo', 'Stock mínimo (só consumíveis), inteiro, ou vazio'],
  ]),
  acoes: {
    ...tentar({
      ...validarSessao(0),
      So_gestor: se({ not: { equals: [`@${QUEM}?['${c('perfil')}']`, PERFIL.gestor] } }, { Quem_inativo: ['Succeeded'] }, recusar('Só o Gestor cria e altera recursos.', 'so_gestor')),
      Validar: {
        runAfter: { So_gestor: ['Succeeded'] }, type: 'Switch',
        expression: `@if(or(less(length(${LIMPA(2)}),2),greater(length(${LIMPA(2)}),160)),'nome',if(not(contains(createArray('sala','equipamento','consumivel'),${R_TIPO})),'tipo',if(not(contains(createArray('disponivel','manutencao','inativo'),${R_ESTADO})),'estado',if(${intForaDe(5, 0, 100000)},'capacidade',if(greater(length(${LIMPA(6)}),60),'serie',if(${decForaDe(8, 0, 1000000)},'preco',if(or(${intForaDe(9, 0, 1000000)},${intForaDe(10, 0, 1000000)}),'stock','ok')))))))`,
        cases: {
          nome: { case: 'nome', ...recusar('Escreve o nome do recurso (2 a 160 carateres).', 'nome') },
          tipo: { case: 'tipo', ...recusar('Escolhe o tipo: sala, equipamento ou consumível.', 'tipo') },
          estado: { case: 'estado', ...recusar('Escolhe o estado: disponível, em manutenção ou inativo.', 'estado') },
          capacidade: { case: 'capacidade', ...recusar('A capacidade é um número inteiro de lugares, entre 0 e 100 000.', 'capacidade') },
          serie: { case: 'serie', ...recusar('O número de série tem no máximo 60 carateres.', 'serie') },
          preco: { case: 'preco', ...recusar('O preço é um número entre 0 e 1 000 000, com até duas casas decimais.', 'preco') },
          stock: { case: 'stock', ...recusar('O stock e o stock mínimo são números inteiros, entre 0 e 1 000 000.', 'stock') },
        },
        default: { actions: {} },
      },
      Gravar: gravar(REC, 'recursoid', LIMPA(1), {
        [c('nome')]: `@{${LIMPA(2)}}`,
        [c('estado')]: `@${valorDe(ESTADO_RECURSO, R_ESTADO)}`,
        // Só se grava o que faz sentido para o tipo: o resto fica vazio
        [c('capacidade')]: ouNulo(`and(equals(${R_TIPO},'sala'),not(empty(${LIMPA(5)})))`, INTEIRO(5)),
        [c('numeroserie')]: ouNulo(`and(equals(${R_TIPO},'equipamento'),not(empty(${LIMPA(6)})))`, LIMPA(6)),
        [c('precohora')]: ouNulo(`and(not(equals(${R_TIPO},'consumivel')),not(empty(${LIMPA(8)})))`, DECIMAL(8)),
        // a mesma entrada é o preço por unidade nos consumíveis (coluna do 12_requisicao_fatura.js, que corre antes deste)
        [c('precounidade')]: ouNulo(`and(equals(${R_TIPO},'consumivel'),not(empty(${LIMPA(8)})))`, DECIMAL(8)),
        [c('stock')]: ouNulo(`and(equals(${R_TIPO},'consumivel'),not(empty(${LIMPA(9)})))`, INTEIRO(9)),
        [c('stockminimo')]: ouNulo(`and(equals(${R_TIPO},'consumivel'),not(empty(${LIMPA(10)})))`, INTEIRO(10)),
      }, 'Recurso', (o) => (o === 'criado' ? `Recurso criado com o código ${NOVO_CODIGO}.` : `Recurso @{${LIMPA(2)}} alterado.`),
        (o) => (o === 'criado' ? `${NOVO_CODIGO} · @{${LIMPA(2)}}` : `@{${LIMPA(2)}}`),
        // O tipo e o código só se gravam ao criar: o prefixo do código tem de corresponder sempre ao tipo
        { Validar: ['Succeeded'] }, gerarCodigo, { [c('codigo')]: NOVO_CODIGO, [c('tipo')]: `@${valorDe(TIPO_RECURSO, R_TIPO)}` }),
    }),
    ...erroTecnico('Não foi possível gravar o recurso. Confirma que ainda existe e tenta de novo. Se estavas a criar, outra pessoa pode ter criado um recurso do mesmo tipo ao mesmo tempo: tenta outra vez.'),
  },
};

// 5 · EvReq_Cliente_Guardar (Funcionário e Gestor) --------------------------------------------------------------------------
// Entradas: 0 Token, 1 ClienteId, 2 Nome, 3 NIF, 4 Tipo, 5 Email, 6 Telefone, 7 Morada
const C_NIF = `toUpper(replace(${LIMPA(3)},' ',''))`;
const C_TIPO = `toLower(${LIMPA(4)})`;
const C_EMAIL = `toLower(${LIMPA(5)})`;
const clienteGuardar = {
  gatilho: gatilhoApp([
    ['Token', 'Testemunho de sessão'], ['ClienteId', 'GUID do cliente a alterar, ou vazio para criar'], ['Nome', 'Nome, 2 a 160 carateres'],
    ['NIF', 'Número de identificação fiscal, único, 5 a 20 carateres'], ['Tipo', 'interno ou externo'], ['Email', 'E-mail para os avisos, ou vazio'],
    ['Telefone', 'Telefone, até 30 carateres, ou vazio'], ['Morada', 'Morada de faturação, até 500 carateres, ou vazio'],
  ]),
  acoes: {
    ...tentar({
      ...validarSessao(0),
      So_equipa: se({ not: { contains: [`@createArray(${PERFIL.funcionario},${PERFIL.gestor})`, `@${QUEM}?['${c('perfil')}']`] } }, { Quem_inativo: ['Succeeded'] }, recusar('Só o Funcionário e o Gestor criam e alteram clientes.', 'so_equipa')),
      Validar: {
        runAfter: { So_equipa: ['Succeeded'] }, type: 'Switch',
        expression: `@if(or(less(length(${LIMPA(2)}),2),greater(length(${LIMPA(2)}),160)),'nome',if(or(less(length(${C_NIF}),5),greater(length(${C_NIF}),20)),'nif',if(not(contains(createArray('interno','externo'),${C_TIPO})),'tipo',if(and(not(empty(${C_EMAIL})),or(greater(length(${C_EMAIL}),100),not(contains(${C_EMAIL},'@')),contains(${C_EMAIL},' '))),'email',if(greater(length(${LIMPA(6)}),30),'telefone',if(greater(length(${LIMPA(7)}),500),'morada','ok'))))))`,
        cases: {
          nome: { case: 'nome', ...recusar('Escreve o nome do cliente (2 a 160 carateres).', 'nome') },
          nif: { case: 'nif', ...recusar('O NIF tem entre 5 e 20 carateres.', 'nif') },
          tipo: { case: 'tipo', ...recusar('Escolhe o tipo: interno ou externo.', 'tipo') },
          email: { case: 'email', ...recusar('O e-mail não parece válido.', 'email') },
          telefone: { case: 'telefone', ...recusar('O telefone tem no máximo 30 carateres.', 'telefone') },
          morada: { case: 'morada', ...recusar('A morada tem no máximo 500 carateres.', 'morada') },
        },
        default: { actions: {} },
      },
      Procurar_nif: dv('ListRecords', { entityName: CLI, $top: 1, $select: c('clienteid'), $filter: `${c('nif')} eq '@{${aspas(C_NIF)}}'` }, { Validar: ['Succeeded'] }),
      Nif_repetido: se(repetido('Procurar_nif', 'clienteid', LIMPA(1)), { Procurar_nif: ['Succeeded'] }, recusar('Já existe outro cliente com este NIF.', 'nif_repetido')),
      Gravar: gravar(CLI, 'clienteid', LIMPA(1), {
        [c('nome')]: `@{${LIMPA(2)}}`, [c('nif')]: `@{${C_NIF}}`, [c('tipo')]: `@${valorDe(TIPO_CLIENTE, C_TIPO)}`,
        [c('email')]: ouNulo(`not(empty(${C_EMAIL}))`, C_EMAIL),
        [c('telefone')]: ouNulo(`not(empty(${LIMPA(6)}))`, LIMPA(6)),
        [c('moradafaturacao')]: ouNulo(`not(empty(${LIMPA(7)}))`, LIMPA(7)),
      }, 'Cliente', (o) => `Cliente @{${LIMPA(2)}} ${o}.`, '', { Nif_repetido: ['Succeeded'] }),
    }),
    ...erroTecnico('Não foi possível gravar o cliente. Confirma que o NIF não está repetido e que o cliente ainda existe, e tenta de novo.'),
  },
};

// 6 · Peças comuns das reservas ----------------------------------------------------------------------------------------------
// Ocupam o recurso as reservas Por validar, Confirmadas e Em uso (decisão de 12/12). A verificação repete-se ao validar.
const RES_ATIVAS = `(${c('estado')} eq ${ESTADO_RESERVA.porvalidar} or ${c('estado')} eq ${ESTADO_RESERVA.confirmada} or ${c('estado')} eq ${ESTADO_RESERVA.emuso})`;
const nomeEstadoReserva = (e) => [
  ['porvalidar', 'Por validar'], ['confirmada', 'Confirmada'], ['emuso', 'Em uso'], ['concluida', 'Concluída'], ['faturada', 'Faturada'], ['rejeitada', 'Rejeitada'],
].reduceRight((resto, [k, rot]) => `if(equals(${e},${ESTADO_RESERVA[k]}),'${rot}',${resto})`, "'Cancelada'");
// Texto para e-mails em HTML: sem <, > nem & por escapar
const html = (e) => `replace(replace(replace(string(${e}),'&','&amp;'),'<','&lt;'),'>','&gt;')`;
const horaPT = (e) => `convertFromUtc(${e},'GMT Standard Time','dd/MM/yyyy HH:mm')`;
const enviarEmail = (nome, para, assunto, corpo, runAfter) => ({
  runAfter, type: 'OpenApiConnection',
  inputs: { host: host('ol', 'SendEmailV2'), parameters: { 'emailMessage/To': para, 'emailMessage/Subject': assunto, 'emailMessage/Body': corpo, 'emailMessage/Importance': 'Normal' }, authentication: AUTH },
});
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
// Um recurso numa linha: o problema que impede a reserva, ou texto vazio. Serve ao criar e ao validar.
//   r: a linha do recurso lida no Dataverse; q: quantidade já em inteiro; conflito: Query das linhas de reservas ativas que se
//   cruzam; numero: Query da reserva em conflito (para dizer qual é).
const problemaLinha = (r, q, conflito, numero, comQuantidade) => {
  const nomeR = `${r}?['${c('nome')}']`;
  const consumivel = `equals(${r}?['${c('tipo')}'],${TIPO_RECURSO.consumivel})`;
  const stock = `coalesce(${r}?['${c('stock')}'],0)`;
  return `@if(not(equals(${r}?['${c('estado')}'],${ESTADO_RECURSO.disponivel})),concat(${nomeR},' não está disponível (em manutenção ou inativo)'),`
    + (comQuantidade ? `if(less(${q},1),concat(${nomeR},': a quantidade é um número inteiro, 1 ou mais'),if(and(not(${consumivel}),not(equals(${q},1))),concat(${nomeR},': salas e equipamentos reservam-se à unidade'),` : '')
    + `if(and(${consumivel},greater(${q},${stock})),concat(${nomeR},': só há ',string(${stock}),' em stock'),`
    + `if(and(not(${consumivel}),greater(length(body('${conflito}')),0)),concat(${nomeR},' já está reservado nesse período (',coalesce(first(body('${numero}'))?['${c('numero')}'],'outra reserva'),')'),''))`
    + (comQuantidade ? '))' : '') + ')';
};

// 7 · EvReq_Reserva_Criar (Funcionário e Gestor) ----------------------------------------------------------------------------
// Entradas: 0 Token, 1 ClienteId, 2 Origem, 3 Inicio, 4 Fim, 5 Linhas, 6 Observacoes
// Linhas: JSON [{"recurso":"GUID","quantidade":1}], até 20. Todas as linhas ficam com o intervalo da reserva, por isso a
// Disponibilidade (que lê o intervalo das linhas) e o filtro das reservas (que lê o da reserva) dizem sempre o mesmo.
// O tipo de pedido sai dos recursos: com pelo menos uma sala é «Reserva de sala», senão «Requisição de equipamento».
const ORIG = `replace(toLower(${LIMPA(2)}),'-','')`;
const ISO = (i) => `formatDateTime(${LIMPA(i)},'yyyy-MM-ddTHH:mm:ssZ')`;
const HORAS = `div(float(sub(ticks(${LIMPA(4)}),ticks(${LIMPA(3)}))),36000000000)`;
const LR = "items('Validar_linhas')";
const RR = "outputs('Ler_recurso')?['body']";
const Q_TXT = `string(coalesce(${LR}?['quantidade'],''))`;
const Q = `int(if(isInt(${Q_TXT}),${Q_TXT},'0'))`;
const CONSUMIVEL_R = `equals(${RR}?['${c('tipo')}'],${TIPO_RECURSO.consumivel})`;
const CLIENTE_R = "outputs('Ler_cliente')?['body']";
const NUMERO_NOVO = `outputs('Criar_reserva')?['body/${c('numero')}']`;
const reservaCriar = {
  gatilho: gatilhoApp([
    ['Token', 'Testemunho de sessão'], ['ClienteId', 'GUID do cliente'], ['Origem', 'email, telefone, presencial ou app (pedido do Cliente na app)'],
    ['Inicio', 'Início em UTC, ISO 8601'], ['Fim', 'Fim em UTC, ISO 8601'],
    ['Linhas', 'JSON: lista de {recurso: GUID, quantidade: inteiro}, de 1 a 20'], ['Observacoes', 'Até 4000 carateres, ou vazio'],
  ]),
  acoes: {
    ...comVariaveis({
      Iniciar_erros: variavel('erros', 'array', []),
      Iniciar_linhas: variavel('linhas', 'array', []),
      Iniciar_tipos: variavel('tipos', 'array', []),
      Iniciar_valor: variavel('valor', 'float', 0),
    }, {
      ...validarSessao(0),
      So_equipa: se({ not: { contains: [`@createArray(${PERFIL.funcionario},${PERFIL.gestor})`, `@${QUEM}?['${c('perfil')}']`] } }, { Quem_inativo: ['Succeeded'] }, recusar('Só o Funcionário e o Gestor registam reservas.', 'so_equipa')),
      // Datas ou JSON inválidos fazem falhar estes dois passos e o fluxo responde com o erro técnico
      Ler_periodo: { runAfter: { So_equipa: ['Succeeded'] }, type: 'Compose', inputs: `@createArray(ticks(${LIMPA(3)}),ticks(${LIMPA(4)}))` },
      Ler_linhas_pedidas: { runAfter: { Ler_periodo: ['Succeeded'] }, type: 'Compose', inputs: `@json(if(empty(${LIMPA(5)}),'[]',${LIMPA(5)}))` },
      Ids_pedidos: escolher("@outputs('Ler_linhas_pedidas')", "@toLower(string(item()?['recurso']))", { Ler_linhas_pedidas: ['Succeeded'] }),
      Validar: {
        runAfter: { Ids_pedidos: ['Succeeded'] }, type: 'Switch',
        expression: `@if(empty(${LIMPA(1)}),'cliente',if(not(contains(createArray('email','telefone','presencial','app'),${ORIG})),'origem',if(or(less(length(body('Ids_pedidos')),1),greater(length(body('Ids_pedidos')),20)),'linhas',if(lessOrEquals(ticks(${LIMPA(4)}),ticks(${LIMPA(3)})),'periodo',if(less(ticks(${LIMPA(3)}),ticks(addMinutes(utcNow(),-5))),'passado',if(greater(sub(ticks(${LIMPA(4)}),ticks(${LIMPA(3)})),mul(31,864000000000)),'longo',if(less(length(union(body('Ids_pedidos'),body('Ids_pedidos'))),length(body('Ids_pedidos'))),'repetido',if(greater(length(${LIMPA(6)}),4000),'obs','ok'))))))))`,
        cases: {
          cliente: { case: 'cliente', ...recusar('Escolhe o cliente.', 'cliente') },
          origem: { case: 'origem', ...recusar('Escolhe a origem do pedido: e-mail, telefone ou presencial.', 'origem') },
          linhas: { case: 'linhas', ...recusar('Junta entre 1 e 20 recursos à reserva.', 'linhas') },
          periodo: { case: 'periodo', ...recusar('O fim tem de ser depois do início.', 'periodo') },
          passado: { case: 'passado', ...recusar('O início já passou: escolhe outra hora ou outro dia.', 'passado') },
          longo: { case: 'longo', ...recusar('Uma reserva dura no máximo 31 dias.', 'longo') },
          repetido: { case: 'repetido', ...recusar('O mesmo recurso aparece duas vezes na reserva.', 'repetido') },
          obs: { case: 'obs', ...recusar('As observações têm no máximo 4000 carateres.', 'obs') },
        },
        default: { actions: {} },
      },
      Ler_cliente: dv('GetItem', { entityName: CLI, recordId: `@{${LIMPA(1)}}`, $select: `${c('clienteid')},${c('nome')}` }, { Validar: ['Succeeded'] }),
      Listar_ativas: dv('ListRecords', { entityName: RES, $select: `${c('reservaid')},${c('numero')}`, $filter: `${RES_ATIVAS} and ${c('inicio')} lt @{${ISO(4)}} and ${c('fim')} gt @{${ISO(3)}}` }, { Ler_cliente: ['Succeeded'] }),
      Ids_ativas: escolher("@outputs('Listar_ativas')?['body/value']", `@item()?['${c('reservaid')}']`, { Listar_ativas: ['Succeeded'] }),
      // Um recurso de cada vez (as variáveis não aguentam passagens em paralelo)
      Validar_linhas: {
        runAfter: { Ids_ativas: ['Succeeded'] }, type: 'Foreach', foreach: "@outputs('Ler_linhas_pedidas')", runtimeConfiguration: { concurrency: { repetitions: 1 } },
        actions: {
          Ler_recurso: dv('GetItem', { entityName: REC, recordId: `@{${LR}?['recurso']}`, $select: ['recursoid', 'nome', 'tipo', 'estado', 'stock', 'precohora', 'precounidade'].map(c).join(',') }),
          Listar_sobrepostas: dv('ListRecords', { entityName: LIN, $select: `_${c('reserva')}_value`, $filter: `_${c('recurso')}_value eq @{${RR}?['${c('recursoid')}']} and ${c('inicio')} lt @{${ISO(4)}} and ${c('fim')} gt @{${ISO(3)}}` }, { Ler_recurso: ['Succeeded'] }),
          Em_conflito: filtrar("@outputs('Listar_sobrepostas')?['body/value']", `@contains(body('Ids_ativas'),item()?['_${c('reserva')}_value'])`, { Listar_sobrepostas: ['Succeeded'] }),
          Reserva_em_conflito: filtrar("@outputs('Listar_ativas')?['body/value']", `@equals(item()?['${c('reservaid')}'],first(body('Em_conflito'))?['_${c('reserva')}_value'])`, { Em_conflito: ['Succeeded'] }),
          Problema_linha: { runAfter: { Reserva_em_conflito: ['Succeeded'] }, type: 'Compose', inputs: problemaLinha(RR, Q, 'Em_conflito', 'Reserva_em_conflito', true) },
          Linha_com_problema: se({ not: { equals: ["@empty(outputs('Problema_linha'))", true] } }, { Problema_linha: ['Succeeded'] },
            { actions: { Juntar_erro: juntar('erros', "@{outputs('Problema_linha')}") } },
            { actions: {
              Juntar_linha: juntar('linhas', { recurso: `@{${RR}?['${c('recursoid')}']}`, nome: `@{${RR}?['${c('nome')}']}`, quantidade: `@${Q}`, consumivel: `@${CONSUMIVEL_R}` }),
              Juntar_tipo: juntar('tipos', `@${RR}?['${c('tipo')}']`, { Juntar_linha: ['Succeeded'] }),
              // Valor estimado: horas × preço por hora das salas e dos equipamentos, quantidade × preço por unidade dos consumíveis
              Somar_valor: { runAfter: { Juntar_tipo: ['Succeeded'] }, type: 'IncrementVariable', inputs: { name: 'valor', value: `@if(${CONSUMIVEL_R},mul(float(coalesce(${RR}?['${c('precounidade')}'],0)),${Q}),mul(float(coalesce(${RR}?['${c('precohora')}'],0)),${HORAS}))` } },
            } }),
        },
      },
      Ha_erros: se({ greater: ["@length(variables('erros'))", 0] }, { Validar_linhas: ['Succeeded'] }, recusar("Não foi possível registar a reserva. @{join(variables('erros'),'; ')}.", 'erros')),
      Criar_reserva: criar(RES, {
        [`${PFX}_Cliente@odata.bind`]: `/${CLI}(@{${CLIENTE_R}?['${c('clienteid')}']})`,
        [`${PFX}_RegistadaPor@odata.bind`]: `/${UT}(@{${QUEM_ID}})`,
        [c('tipopedido')]: `@if(contains(variables('tipos'),${TIPO_RECURSO.sala}),${TIPO_PEDIDO.sala},${TIPO_PEDIDO.equipamento})`,
        [c('origem')]: `@${valorDe(ORIGEM, ORIG)}`,
        [c('inicio')]: `@{${ISO(3)}}`, [c('fim')]: `@{${ISO(4)}}`,
        [c('estado')]: ESTADO_RESERVA.porvalidar,
        [c('valorestimado')]: "@float(formatNumber(variables('valor'),'0.00','en-US'))",
        [c('observacoes')]: ouNulo(`not(empty(${LIMPA(6)}))`, LIMPA(6)),
      }, { Ha_erros: ['Succeeded'] }),
      Criar_linhas: {
        runAfter: { Criar_reserva: ['Succeeded'] }, type: 'Foreach', foreach: "@variables('linhas')",
        actions: {
          Criar_linha: criar(LIN, {
            [c('nome')]: "@{if(items('Criar_linhas')?['consumivel'],concat(items('Criar_linhas')?['nome'],' (',string(items('Criar_linhas')?['quantidade']),')'),items('Criar_linhas')?['nome'])}",
            [c('inicio')]: `@{${ISO(3)}}`, [c('fim')]: `@{${ISO(4)}}`,
            [c('quantidade')]: "@items('Criar_linhas')?['quantidade']",
            [`${PFX}_Reserva@odata.bind`]: `/${RES}(@{outputs('Criar_reserva')?['body/${c('reservaid')}']})`,
            [`${PFX}_Recurso@odata.bind`]: `/${REC}(@{items('Criar_linhas')?['recurso']})`,
          }),
        },
      },
      // Se uma linha falha, a reserva sem linhas não fica: apaga-se (as linhas já criadas vão com ela, em cascata)
      Apagar_reserva: dv('DeleteRecord', { entityName: RES, recordId: `@outputs('Criar_reserva')?['body/${c('reservaid')}']` }, { Criar_linhas: ['Failed', 'TimedOut'] }),
      Responder_falha_linhas: responder({ resultado: 'erro', mensagem: 'Não foi possível gravar os recursos da reserva, por isso a reserva não ficou registada. Tenta de novo.' }, { Apagar_reserva: ['Succeeded', 'Failed', 'TimedOut'] }),
      Terminar_falha_linhas: terminar({ Responder_falha_linhas: ['Succeeded'] }),
      Responder_criada: responder({
        resultado: 'ok', id: `@{outputs('Criar_reserva')?['body/${c('reservaid')}']}`,
        mensagem: `Reserva @{${NUMERO_NOVO}} registada. Fica Por validar até o Gestor a confirmar. Valor estimado: @{formatNumber(variables('valor'),'N2','pt-PT')} €.`,
      }, { Criar_linhas: ['Succeeded'] }),
      ...depoisDaResposta('criada', { Responder_criada: ['Succeeded'] }, {
        Atividade_criada: atividade('Reserva criada', 'Reserva', `@{${NUMERO_NOVO}}`,
          `Cliente @{${CLIENTE_R}?['${c('nome')}']}. @{length(variables('linhas'))} recurso(s). De @{${ISO(3)}} a @{${ISO(4)}} (UTC).`, QUEM_ID, {}),
      }),
    }),
    ...erroTecnico('Não foi possível registar a reserva. Confirma o dia, as horas e os recursos (um deles pode ter sido apagado) e tenta de novo.'),
  },
};

// 8 · EvReq_Reserva_Decidir -------------------------------------------------------------------------------------------------
// Entradas: 0 Token, 1 ReservaId, 2 Acao (validar, rejeitar, cancelar), 3 Motivo, 4 EstadoVisto
// Validar e rejeitar: só o Gestor, e só Por validar (rejeitar e cancelar pedem motivo, que vai no e-mail ao cliente). Cancelar: o Gestor cancela Por validar ou
// Confirmada; o Funcionário só a Por validar que ele próprio registou. EstadoVisto é o estado que a app mostrava (rótulo,
// por exemplo «Por validar»): se a reserva mudou entretanto, recusa em vez de gravar por cima, como no EvReq_Conta_Decidir.
// Ao validar, a verificação de conflitos repete-se com o estado de agora (outra reserva pode ter sido registada entretanto).
const RV = "outputs('Ler_reserva')?['body']";
const RV_ID = `${RV}?['${c('reservaid')}']`;
const RV_NUM = `${RV}?['${c('numero')}']`;
const RV_ESTADO = `${RV}?['${c('estado')}']`;
const D_ACAO = `toLower(${LIMPA(2)})`;
const D_MOTIVO = LIMPA(3);
const D_VISTO = `toLower(${LIMPA(4)})`;
const PERFIL_Q = `${QUEM}?['${c('perfil')}']`;
const LD = "items('Rever_linhas')";
const RD = "outputs('Ler_recurso_d')?['body']";
const CLIENTE_D = "outputs('Ler_cliente_d')?['body']";
const EMAIL_D = `coalesce(${CLIENTE_D}?['${c('email')}'],'')`;
const PALAVRA_D = `if(equals(${D_ACAO},'validar'),'confirmada',if(equals(${D_ACAO},'rejeitar'),'rejeitada','cancelada'))`;
const reservaDecidir = {
  gatilho: gatilhoApp([
    ['Token', 'Testemunho de sessão'], ['ReservaId', 'GUID da reserva'], ['Acao', 'validar, rejeitar ou cancelar'],
    ['Motivo', 'Obrigatório para rejeitar e cancelar (3 a 2000 carateres)'], ['EstadoVisto', 'Estado que a app mostrava, por exemplo Por validar'],
  ]),
  acoes: {
    ...comVariaveis({ Iniciar_erros_d: variavel('erros', 'array', []) }, {
      ...validarSessao(0),
      So_equipa: se({ not: { contains: [`@createArray(${PERFIL.funcionario},${PERFIL.gestor})`, `@${PERFIL_Q}`] } }, { Quem_inativo: ['Succeeded'] }, recusar('Só o Funcionário e o Gestor decidem reservas.', 'so_equipa')),
      Ler_reserva: dv('GetItem', { entityName: RES, recordId: `@{${LIMPA(1)}}`, $select: [c('reservaid'), c('numero'), c('estado'), c('inicio'), c('fim'), `_${c('cliente')}_value`, `_${c('registadapor')}_value`].join(',') }, { So_equipa: ['Succeeded'] }),
      Ler_linhas_reserva: dv('ListRecords', { entityName: LIN, $select: [c('nome'), c('quantidade'), c('inicio'), c('fim'), `_${c('recurso')}_value`].join(','), $filter: `_${c('reserva')}_value eq @{${RV_ID}}` }, { Ler_reserva: ['Succeeded'] }),
      Validar: {
        runAfter: { Ler_linhas_reserva: ['Succeeded'] }, type: 'Switch',
        expression: `@if(not(contains(createArray('validar','rejeitar','cancelar'),${D_ACAO})),'acao',if(not(equals(${D_VISTO},toLower(${nomeEstadoReserva(RV_ESTADO)}))),'mudou',if(and(contains(createArray('validar','rejeitar'),${D_ACAO}),not(equals(${PERFIL_Q},${PERFIL.gestor}))),'so_gestor',if(and(contains(createArray('validar','rejeitar'),${D_ACAO}),not(equals(${RV_ESTADO},${ESTADO_RESERVA.porvalidar}))),'nao_pendente',if(and(contains(createArray('rejeitar','cancelar'),${D_ACAO}),less(length(${D_MOTIVO}),3)),'motivo',if(greater(length(${D_MOTIVO}),2000),'motivo_longo',if(and(equals(${D_ACAO},'cancelar'),not(contains(createArray(${ESTADO_RESERVA.porvalidar},${ESTADO_RESERVA.confirmada}),${RV_ESTADO}))),'nao_cancela',if(and(equals(${D_ACAO},'cancelar'),not(equals(${PERFIL_Q},${PERFIL.gestor})),or(not(equals(${RV_ESTADO},${ESTADO_RESERVA.porvalidar})),not(equals(toLower(coalesce(${RV}?['_${c('registadapor')}_value'],'')),toLower(${QUEM_ID}))))),'func_cancela',if(and(equals(${D_ACAO},'validar'),less(ticks(${RV}?['${c('inicio')}']),ticks(utcNow()))),'passou','ok')))))))))`,
        cases: {
          acao: { case: 'acao', ...recusar('Ação desconhecida.', 'acao') },
          mudou: { case: 'mudou', ...recusar('Esta reserva mudou entretanto (outra pessoa decidiu-a). A lista foi atualizada: confirma o estado e decide de novo.', 'mudou') },
          so_gestor: { case: 'so_gestor', ...recusar('Só o Gestor valida e rejeita reservas.', 'so_gestor') },
          nao_pendente: { case: 'nao_pendente', ...recusar('Só uma reserva Por validar se valida ou rejeita.', 'nao_pendente') },
          motivo: { case: 'motivo', ...recusar('Para rejeitar ou cancelar é preciso escrever o motivo (o cliente recebe-o por e-mail).', 'motivo') },
          motivo_longo: { case: 'motivo_longo', ...recusar('O motivo tem no máximo 2000 carateres.', 'motivo_longo') },
          nao_cancela: { case: 'nao_cancela', ...recusar('Só se cancela uma reserva Por validar ou Confirmada.', 'nao_cancela') },
          func_cancela: { case: 'func_cancela', ...recusar('O Funcionário só cancela reservas Por validar que ele próprio registou. Pede ao Gestor.', 'func_cancela') },
          passou: { case: 'passou', ...recusar('O início desta reserva já passou: rejeita-a ou cancela-a.', 'passou') },
        },
        default: { actions: {} },
      },
      Rever: se({ equals: [`@${D_ACAO}`, 'validar'] }, { Validar: ['Succeeded'] }, {
        actions: {
          Listar_ativas_d: dv('ListRecords', { entityName: RES, $select: `${c('reservaid')},${c('numero')}`, $filter: `${RES_ATIVAS} and ${c('reservaid')} ne @{${RV_ID}} and ${c('inicio')} lt @{${RV}?['${c('fim')}']} and ${c('fim')} gt @{${RV}?['${c('inicio')}']}` }),
          Ids_ativas_d: escolher("@outputs('Listar_ativas_d')?['body/value']", `@item()?['${c('reservaid')}']`, { Listar_ativas_d: ['Succeeded'] }),
          Rever_linhas: {
            runAfter: { Ids_ativas_d: ['Succeeded'] }, type: 'Foreach', foreach: "@outputs('Ler_linhas_reserva')?['body/value']", runtimeConfiguration: { concurrency: { repetitions: 1 } },
            actions: {
              Ler_recurso_d: dv('GetItem', { entityName: REC, recordId: `@{${LD}?['_${c('recurso')}_value']}`, $select: ['recursoid', 'nome', 'tipo', 'estado', 'stock'].map(c).join(',') }),
              Listar_sobrepostas_d: dv('ListRecords', { entityName: LIN, $select: `_${c('reserva')}_value`, $filter: `_${c('recurso')}_value eq @{${RD}?['${c('recursoid')}']} and _${c('reserva')}_value ne @{${RV_ID}} and ${c('inicio')} lt @{${LD}?['${c('fim')}']} and ${c('fim')} gt @{${LD}?['${c('inicio')}']}` }, { Ler_recurso_d: ['Succeeded'] }),
              Em_conflito_d: filtrar("@outputs('Listar_sobrepostas_d')?['body/value']", `@contains(body('Ids_ativas_d'),item()?['_${c('reserva')}_value'])`, { Listar_sobrepostas_d: ['Succeeded'] }),
              Reserva_em_conflito_d: filtrar("@outputs('Listar_ativas_d')?['body/value']", `@equals(item()?['${c('reservaid')}'],first(body('Em_conflito_d'))?['_${c('reserva')}_value'])`, { Em_conflito_d: ['Succeeded'] }),
              Problema_d: { runAfter: { Reserva_em_conflito_d: ['Succeeded'] }, type: 'Compose', inputs: problemaLinha(RD, `int(coalesce(${LD}?['${c('quantidade')}'],1))`, 'Em_conflito_d', 'Reserva_em_conflito_d', false) },
              Linha_com_problema_d: se({ not: { equals: ["@empty(outputs('Problema_d'))", true] } }, { Problema_d: ['Succeeded'] }, { actions: { Juntar_erro_d: juntar('erros', "@{outputs('Problema_d')}") } }),
            },
          },
          Ha_erros_d: se({ greater: ["@length(variables('erros'))", 0] }, { Rever_linhas: ['Succeeded'] }, recusar("Não é possível confirmar a reserva. @{join(variables('erros'),'; ')}.", 'erros_d')),
        },
      }),
      Ler_cliente_d: dv('GetItem', { entityName: CLI, recordId: `@${RV}?['_${c('cliente')}_value']`, $select: `${c('clienteid')},${c('nome')},${c('email')}` }, { Rever: ['Succeeded'] }),
      Aplicar: {
        runAfter: { Ler_cliente_d: ['Succeeded'] }, type: 'Switch', expression: `@${D_ACAO}`,
        cases: {
          Validar_reserva: { case: 'validar', actions: { Gravar_validar: atualizar(RES, `@${RV_ID}`, { [c('estado')]: ESTADO_RESERVA.confirmada, [`${PFX}_ValidadaPor@odata.bind`]: `/${UT}(@{${QUEM_ID}})` }) } },
          Rejeitar_reserva: { case: 'rejeitar', actions: { Gravar_rejeitar: atualizar(RES, `@${RV_ID}`, { [c('estado')]: ESTADO_RESERVA.rejeitada, [c('motivorejeicao')]: `@{${D_MOTIVO}}`, [`${PFX}_ValidadaPor@odata.bind`]: `/${UT}(@{${QUEM_ID}})` }) } },
          Cancelar_reserva: { case: 'cancelar', actions: { Gravar_cancelar: atualizar(RES, `@${RV_ID}`, { [c('estado')]: ESTADO_RESERVA.cancelada, [c('motivorejeicao')]: `@{${D_MOTIVO}}` }) } },
        },
        default: { actions: {} },
      },
      Responder_ok: responder({
        resultado: 'ok', id: `@{${RV_ID}}`,
        mensagem: `Reserva @{${RV_NUM}} @{if(equals(${D_ACAO},'validar'),'confirmada',if(equals(${D_ACAO},'rejeitar'),'rejeitada','cancelada'))}.@{if(empty(${EMAIL_D}),' O cliente não tem e-mail: avisa-o por telefone.',' Segue um e-mail para o cliente.')}`,
      }, { Aplicar: ['Succeeded'] }),
      ...depoisDaResposta('decidida', { Responder_ok: ['Succeeded'] }, {
        Atividade_decidida: atividade(`Reserva: @{${D_ACAO}}`, 'Reserva', `@{${RV_NUM}}`, `Cliente @{${CLIENTE_D}?['${c('nome')}']}. Motivo: @{${D_MOTIVO}}`, QUEM_ID, {}),
        Nomes_recursos: escolher("@outputs('Ler_linhas_reserva')?['body/value']", `@item()?['${c('nome')}']`, {}),
        // RF11: e-mail ao cliente na confirmação, na rejeição e no cancelamento (com o motivo), se o cliente tiver e-mail.
        // O cancelamento também avisa: o cliente pode já contar com uma reserva Confirmada (pedido de 16/12).
        Avisar_cliente: se({ not: { equals: [`@empty(${EMAIL_D})`, true] } }, { Nomes_recursos: ['Succeeded'] }, {
          actions: {
            Email_cliente: enviarEmail('cliente', `@{${EMAIL_D}}`, `DACEventReq: reserva @{${RV_NUM}} @{${PALAVRA_D}}`,
              `<p>Olá, @{${html(`${CLIENTE_D}?['${c('nome')}']`)}}.</p>`
              + `<p>A reserva <b>@{${RV_NUM}}</b> foi <b>@{${PALAVRA_D}}</b> pela GesEventos.</p>`
              + `<p>Período: de @{${horaPT(`${RV}?['${c('inicio')}']`)}} a @{${horaPT(`${RV}?['${c('fim')}']`)}}</p>`
              + `<p>Recursos: @{${html("join(body('Nomes_recursos'),', ')")}}</p>`
              + `@{if(equals(${D_ACAO},'validar'),'',concat('<p>Motivo: ',${html(D_MOTIVO)},'</p>'))}`
              + '<p>Para qualquer dúvida, responde a este e-mail ou contacta a GesEventos.</p>', {}),
          },
        }),
      }),
    }),
    ...erroTecnico('Não foi possível decidir a reserva. Confirma que ainda existe e tenta de novo.'),
  },
};

// 9 · Criar ou atualizar os fluxos e ativá-los -------------------------------------------------------------------------------
const FLUXOS = [
  { nome: 'EvReq_Recurso_Guardar', desc: 'DACEventReq · RF15. O Gestor cria ou altera um recurso. O perfil vem da sessão.', refs: { ...ref('dv') }, def: def(recursoGuardar) },
  { nome: 'EvReq_Cliente_Guardar', desc: 'DACEventReq · RF15. O Funcionário ou o Gestor cria ou altera um cliente. O perfil vem da sessão.', refs: { ...ref('dv') }, def: def(clienteGuardar) },
  { nome: 'EvReq_Reserva_Criar', desc: 'DACEventReq · RF05 e RF06. O Funcionário ou o Gestor regista uma reserva Por validar, com verificação de conflitos e valor estimado.', refs: { ...ref('dv') }, def: def(reservaCriar) },
  { nome: 'EvReq_Reserva_Decidir', desc: 'DACEventReq · RF07 e RF11. O Gestor valida ou rejeita; o Funcionário ou o Gestor cancela com motivo. E-mail ao cliente nos três casos.', refs: { ...ref('dv'), ...ref('ol') }, def: def(reservaDecidir) },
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
