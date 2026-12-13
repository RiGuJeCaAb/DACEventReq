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
const PERFIL = { cliente: OPC, funcionario: OPC + 1, gestor: OPC + 2 };
const CONTA = { ativa: OPC + 1 };
// Escolhas das tabelas Recurso e Cliente, pela ordem do 01_modelo.js
const TIPO_RECURSO = { sala: OPC, equipamento: OPC + 1, consumivel: OPC + 2 };
const ESTADO_RECURSO = { disponivel: OPC, manutencao: OPC + 1, inativo: OPC + 2 };
const TIPO_CLIENTE = { interno: OPC, externo: OPC + 1 };

// 1 · Referências de ligação (criadas pelo 03). Confirma-se antes de mudar qualquer coisa -------------------------------
const REFS = { dv: { nome: c('DACEventReqDataverse'), api: 'shared_commondataserviceforapps' } };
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
    ['Estado', 'disponivel, manutencao ou inativo'], ['PrecoHora', 'Preço por hora (salas e equipamentos), com ponto decimal, ou vazio'],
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
          preco: { case: 'preco', ...recusar('O preço por hora é um número entre 0 e 1 000 000, com até duas casas decimais.', 'preco') },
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

// 6 · Criar ou atualizar os fluxos e ativá-los -------------------------------------------------------------------------------
const FLUXOS = [
  { nome: 'EvReq_Recurso_Guardar', desc: 'DACEventReq · RF15. O Gestor cria ou altera um recurso. O perfil vem da sessão.', refs: { ...ref('dv') }, def: def(recursoGuardar) },
  { nome: 'EvReq_Cliente_Guardar', desc: 'DACEventReq · RF15. O Funcionário ou o Gestor cria ou altera um cliente. O perfil vem da sessão.', refs: { ...ref('dv') }, def: def(clienteGuardar) },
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
