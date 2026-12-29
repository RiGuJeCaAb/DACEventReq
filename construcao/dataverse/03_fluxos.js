// DACEventReq · Incremento 1 · 03 · Referências de ligação, variável de ambiente e fluxos da autenticação própria.
//
// Corre na consola do navegador, no endereço da organização, depois do 01_modelo.js e do 02_funcoes_seguranca.js.
// Idempotente: um fluxo que já existe é atualizado com a mesma definição.
//
// Ligações. O script não cria ligações nem lê chaves. Reaproveita as ligações que já usas na solução DAC2627 (Dataverse,
// Office 365 Outlook e o conector personalizado DAC2627-ServicoHash, que tem a chave do serviço de hash): lê o identificador
// de cada ligação nas referências de ligação dessa solução e cria referências novas, da DACEventReq, para as mesmas
// ligações. Se alguma não existir, o script para e diz qual criar em make.powerautomate.com › Ligações.
// O conector personalizado é também acrescentado à solução DACEventReq, para a exportação o levar.
//
// Fluxos (gatilho Power Apps V2, todos respondem com o mesmo esquema: resultado, mensagem, token, nome, perfil,
// utilizadorid, clienteid, expira; o EvReq_Sessao_Entrar junta falha e bloqueadoate, para a app contar e mostrar o bloqueio):
//   EvReq_Conta_Criar          criar conta (fica Pendente), confirmar e avisar                       RF01, RNF01, RNF03
//   EvReq_Sessao_Entrar        verificar a palavra-passe, bloquear à 5.ª falha, abrir sessão de 2 h      RF02, RNF02, RNF15
//   EvReq_Sessao_Terminar      sair (a sessão deixa de valer)                                           RNF15
//   EvReq_Conta_Decidir        o Gestor aprova, recusa, bloqueia, desbloqueia ou muda o perfil          RF19
//   EvReq_Recuperar_Pedir      enviar um código de uso único por e-mail (15 minutos)                    RF03
//   EvReq_Recuperar_Definir    definir a palavra-passe nova com o código                                RF03
//   EvReq_Conta_MudarPassword  quem tem sessão muda a palavra-passe com a atual (A minha conta)          RF03, RNF03
// As entradas e saídas que levam palavras-passe, resumos, testemunhos ou códigos estão protegidas (secure inputs/outputs):
// o histórico de execuções mostra-as ocultas (RNF03). O perfil de quem pede vem sempre da sessão no Dataverse, nunca da app.

{ // bloco: as declarações ficam só aqui dentro, por isso podes colar os três scripts no mesmo separador sem F5
const SOLUCAO = 'DACEventReq';
// Referências de ligação da solução DAC2627 de onde se copia o identificador da ligação (não é segredo: a chave fica na ligação)
const ORIGEM = { dv: 'dac_dac2627dataverse', ol: 'dac_dac2627outlook', hs: 'dac_dac2627servicohash' };
// Identificador interno do conector personalizado DAC2627-ServicoHash (criado pelo portal a 23/11/2026, dataverse/fluxos.md do DAC2627)
const HASH_API = 'shared_dac-5Fdac2627-2Dservicohash-5F8e4ce826bfe060bc';

const API = '/api/data/v9.2/';
const H = { 'Content-Type': 'application/json; charset=utf-8', 'OData-MaxVersion': '4.0', 'OData-Version': '4.0', Accept: 'application/json', 'MSCRM.SolutionUniqueName': SOLUCAO, Prefer: 'return=representation' };
const log = [];
const get = (u) => fetch(API + u, { headers: { Accept: 'application/json' } }).then(async (r) => { if (!r.ok) throw new Error(`GET ${u} ${r.status} ${(await r.text()).slice(0, 300)}`); return r.json(); });
async function chamar(metodo, p, b) {
  const r = await fetch(API + p, { method: metodo, headers: H, body: b ? JSON.stringify(b) : undefined });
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
const PERFIL = { cliente: OPC, funcionario: OPC + 1, gestor: OPC + 2 };
const CONTA = { pendente: OPC, ativa: OPC + 1, recusada: OPC + 2, bloqueada: OPC + 3 };

// 1 · Conector na solução e referências de ligação ---------------------------------------------------------------------
const conector = (await get(`connectors?$select=connectorid&$filter=connectorinternalid eq '${HASH_API}'`)).value[0];
if (!conector) throw new Error('O conector DAC2627-ServicoHash não foi encontrado neste ambiente.');
await chamar('POST', 'AddSolutionComponent', { ComponentId: conector.connectorid, ComponentType: 372, SolutionUniqueName: SOLUCAO, AddRequiredComponents: false, DoNotIncludeSubcomponents: false });
log.push('conector DAC2627-ServicoHash na solução');

const REFS = {
  dv: { nome: c('DACEventReqDataverse'), mostra: 'DACEventReq · Dataverse', api: 'shared_commondataserviceforapps' },
  ol: { nome: c('DACEventReqOutlook'), mostra: 'DACEventReq · Office 365 Outlook', api: 'shared_office365' },
  hs: { nome: c('DACEventReqServicoHash'), mostra: 'DACEventReq · Serviço de hash', api: HASH_API, conector: conector.connectorid },
};
for (const [k, r] of Object.entries(REFS)) {
  const origem = (await get(`connectionreferences?$select=connectionid&$filter=connectionreferencelogicalname eq '${ORIGEM[k]}'`)).value[0];
  if (!origem || !origem.connectionid) throw new Error(`Não encontrei a ligação de ${r.mostra} (referência ${ORIGEM[k]}). Cria a ligação em make.powerautomate.com › Ligações e volta a correr.`);
  const corpo = { connectionreferencedisplayname: r.mostra, connectorid: '/providers/Microsoft.PowerApps/apis/' + r.api, connectionid: origem.connectionid, ...(r.conector ? { 'CustomConnectorId@odata.bind': `/connectors(${r.conector})` } : {}) };
  const ex = (await get(`connectionreferences?$select=connectionreferenceid&$filter=connectionreferencelogicalname eq '${r.nome}'`)).value[0];
  if (ex) { await chamar('PATCH', `connectionreferences(${ex.connectionreferenceid})`, corpo); log.push('referência atualizada ' + r.nome); }
  else { await chamar('POST', 'connectionreferences', { connectionreferencelogicalname: r.nome, ...corpo }); log.push('referência criada ' + r.nome); }
}
const ref = (k) => ({ [REFS[k].api]: { runtimeSource: 'embedded', connection: { connectionReferenceLogicalName: REFS[k].nome }, api: { name: REFS[k].api } } });

// 2 · Variável de ambiente com o endereço da app (para os e-mails). Preenche-a depois de criares a app. -----------------
const VAR = `${PFX}_LigacaoApp`;
if (!(await get(`environmentvariabledefinitions?$select=environmentvariabledefinitionid&$filter=schemaname eq '${VAR}'`)).value.length) {
  await chamar('POST', 'environmentvariabledefinitions', { schemaname: VAR, displayname: 'Ligação à app DACEventReq', description: 'Endereço de reprodução da app, usado nos e-mails. Preencher depois de publicar a app.', type: 100000000, defaultvalue: 'https://apps.powerapps.com' });
  log.push('variável criada ' + VAR);
}
const PARAM_APP = `Ligação à app DACEventReq (${VAR})`;
const LIGACAO = `<p><a href="@{parameters('${PARAM_APP}')}">Abrir a app DACEventReq</a></p>`;

// 3 · Peças comuns das definições ---------------------------------------------------------------------------------------
const AUTH = "@parameters('$authentication')";
const host = (k, op) => ({ connectionName: REFS[k].api, operationId: op, apiId: '/providers/Microsoft.PowerApps/apis/' + REFS[k].api });
const baseParams = { $connections: { defaultValue: {}, type: 'Object' }, $authentication: { defaultValue: {}, type: 'SecureObject' } };
const paramApp = { [PARAM_APP]: { defaultValue: 'https://apps.powerapps.com', type: 'String', metadata: { schemaName: VAR, description: 'Endereço da app nos e-mails' } } };
const def = (actions, comApp = false) => ({ $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#', contentVersion: '1.0.0.0', parameters: { ...baseParams, ...(comApp ? paramApp : {}) }, triggers: actions.gatilho, actions: actions.acoes });
const SEGURO = { secureData: { properties: ['inputs', 'outputs'] } };
const SEGURO_ENTRADAS = { secureData: { properties: ['inputs'] } };
const comCampos = (campos) => Object.fromEntries(Object.entries(campos).map(([k, v]) => ['item/' + k, v]));
const dv = (op, parameters, runAfter = {}, runtimeConfiguration) => ({ runAfter, type: 'OpenApiConnection', inputs: { host: host('dv', op), parameters, authentication: AUTH }, ...(runtimeConfiguration ? { runtimeConfiguration } : {}) });
// Criar e atualizar devolvem a linha inteira, com resumos, sal, códigos e testemunhos: em Utilizador e Sessao as entradas e as
// saídas ficam sempre protegidas, para não aparecerem no histórico de execuções (RNF03)
const protegido = (conj, seguro) => seguro || (conj === UT || conj === SES ? SEGURO : undefined);
const atualizar = (conj, id, campos, runAfter = {}, seguro) => dv('UpdateOnlyRecord', { entityName: conj, recordId: id, ...comCampos(campos) }, runAfter, protegido(conj, seguro));
const criar = (conj, campos, runAfter = {}, seguro) => dv('CreateRecord', { entityName: conj, ...comCampos(campos) }, runAfter, protegido(conj, seguro));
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
const EMAIL = (i) => `toLower(${LIMPA(i)})`;

const CAMPOS = ['resultado', 'mensagem', 'token', 'nome', 'perfil', 'utilizadorid', 'clienteid', 'expira'];
// O EvReq_Sessao_Entrar acrescenta falha e bloqueadoate (CAMPOS_ENTRAR): todos os Response de um fluxo têm o mesmo esquema
const responder = (valores, runAfter = {}, seguro = false, campos = CAMPOS) => ({
  runAfter, type: 'Response', kind: 'PowerApp', ...(seguro ? { runtimeConfiguration: SEGURO_ENTRADAS } : {}),
  inputs: {
    statusCode: 200,
    body: Object.fromEntries(campos.map((k) => [k, valores[k] ?? ''])),
    schema: { type: 'object', properties: Object.fromEntries(campos.map((k) => [k, { title: k, type: 'string', 'x-ms-dynamically-added': true }])) },
  },
});
// Cada recusa responde e termina. Os nomes das ações são únicos no fluxo inteiro, por isso levam o nome do ramo.
const recusar = (msg, ramo, campos = CAMPOS, extra = {}) => ({ actions: { [`Responder_${ramo}`]: responder({ resultado: 'erro', mensagem: msg, ...extra }, {}, false, campos), [`Terminar_${ramo}`]: terminar({ [`Responder_${ramo}`]: ['Succeeded'] }) } });
const se = (expression, runAfter, ramoSim, ramoNao = { actions: {} }) => ({ runAfter, type: 'If', expression, ...ramoSim, else: ramoNao });
const erroTecnico = (msg, campos = CAMPOS) => ({ Tratar_erro: { runAfter: { Tentar: ['Failed', 'TimedOut'] }, type: 'Scope', actions: { Responder_erro: responder({ resultado: 'erro', mensagem: msg }, {}, false, campos) } } });
const tentar = (actions) => ({ Tentar: { runAfter: {}, type: 'Scope', actions } });
// Registos e e-mails depois de a app já ter a resposta. Correm num âmbito próprio seguido de um passo que aceita qualquer
// desfecho: uma falha aqui fica no histórico mas não faz o Tratar_erro responder uma segunda vez.
const depoisDaResposta = (sufixo, runAfter, actions) => ({
  [`Depois_${sufixo}`]: { runAfter, type: 'Scope', actions },
  [`Fim_${sufixo}`]: { runAfter: { [`Depois_${sufixo}`]: ['Succeeded', 'Failed', 'Skipped', 'TimedOut'] }, type: 'Compose', inputs: 'fim' },
});
const nomePerfil = (expr) => `if(equals(${expr},${PERFIL.gestor}),'Gestor',if(equals(${expr},${PERFIL.funcionario}),'Funcionário','Cliente'))`;
const atividade = (acao, registo, detalhe, quem, runAfter) => criar(ATI, {
  [c('acao')]: acao, [c('tabela')]: 'Utilizador', [c('registo')]: registo, [c('detalhe')]: detalhe,
  // quem é uma expressão: tem de ir dentro de @{…}, senão o Dataverse recebe o texto da expressão (erro 0x80060888)
  ...(quem ? { [`${PFX}_Utilizador@odata.bind`]: `/${UT}(@{${quem}})` } : {}),
}, runAfter);
const enviarEmail = (nome, para, assunto, corpo, runAfter, seguro) => ({
  runAfter, type: 'OpenApiConnection', ...(seguro ? { runtimeConfiguration: SEGURO_ENTRADAS } : {}),
  inputs: { host: host('ol', 'SendEmailV2'), parameters: { 'emailMessage/To': para, 'emailMessage/Subject': assunto, 'emailMessage/Body': corpo, 'emailMessage/Importance': 'Normal' }, authentication: AUTH },
});
// Termina todas as sessões abertas de um utilizador (bloqueio, mudança de perfil, palavra-passe nova)
const terminarSessoes = (sufixo, idUtilizador, runAfter, filtroExtra = '') => ({
  [`Ler_sessoes_${sufixo}`]: dv('ListRecords', { entityName: SES, $select: c('sessaoid'), $filter: `_${c('utilizador')}_value eq @{${idUtilizador}} and ${c('terminadaem')} eq null and ${c('expiraem')} gt @{utcNow()}${filtroExtra}` }, runAfter),
  [`Terminar_sessoes_${sufixo}`]: {
    runAfter: { [`Ler_sessoes_${sufixo}`]: ['Succeeded'] }, type: 'Foreach', foreach: `@outputs('Ler_sessoes_${sufixo}')?['body/value']`,
    actions: { [`Terminar_sessao_${sufixo}`]: atualizar(SES, `@items('Terminar_sessoes_${sufixo}')?['${c('sessaoid')}']`, { [c('terminadaem')]: '@utcNow()' }) },
  },
});
// Sessão de quem chama: testemunho válido, não terminado e não expirado, e conta Ativa. Deixa QUEM com a linha do utilizador.
const SESSAO = "first(outputs('Ler_sessao')?['body/value'])";
const QUEM = "outputs('Ler_quem')?['body']";
// Todas menos a sessão de quem está a pedir (para o MudarPassword)
const OUTRAS = ` and ${c('sessaoid')} ne @{${SESSAO}?['${c('sessaoid')}']}`;
const validarSessao = (iToken) => ({
  Ler_sessao: dv('ListRecords', {
    entityName: SES, $top: 1, $select: `${c('sessaoid')},_${c('utilizador')}_value`,
    $filter: `${c('testemunho')} eq '@{${aspas(LIMPA(iToken))}}' and ${c('expiraem')} gt @{utcNow()} and ${c('terminadaem')} eq null`,
  }, {}, SEGURO),
  Sem_sessao: se({ equals: ["@length(outputs('Ler_sessao')?['body/value'])", 0] }, { Ler_sessao: ['Succeeded'] }, recusar('A sessão expirou ou não é válida. Entra de novo.', 'sem_sessao')),
  Ler_quem: dv('GetItem', { entityName: UT, recordId: `@${SESSAO}?['_${c('utilizador')}_value']`, $select: `${c('utilizadorid')},${c('nome')},${c('email')},${c('perfil')},${c('estadoconta')}` }, { Sem_sessao: ['Succeeded'] }),
  Quem_inativo: se({ not: { equals: [`@${QUEM}?['${c('estadoconta')}']`, CONTA.ativa] } }, { Ler_quem: ['Succeeded'] }, recusar('A tua conta já não está ativa. Fala com o Gestor.', 'quem_inativo')),
});

// 4 · EvReq_Conta_Criar ---------------------------------------------------------------------------------------------------
const PERFIL_PEDIDO = `toLower(${LIMPA(2)})`;
// O que alguém escreveu e vai para um e-mail em HTML: sem <, > nem & por escapar
const html = (e) => `replace(replace(replace(string(${e}),'&','&amp;'),'<','&lt;'),'>','&gt;')`;
const NOME_HTML = html(LIMPA(0));
const PEDIDO_OK = 'Pedido de conta registado. Quando o Gestor o aprovar, recebes um e-mail e podes entrar.';
const contaCriar = {
  gatilho: gatilhoApp([
    ['Nome', 'Nome completo'], ['Email', 'E-mail de entrada'], ['Perfil', 'cliente ou funcionario'],
    ['Password', 'Palavra-passe, 15 a 128 carateres (não fica guardada nem no histórico)'],
  ]),
  acoes: {
    ...tentar({
      Validar: {
        runAfter: {}, type: 'Switch',
        expression: `@if(or(less(length(${LIMPA(0)}),2),greater(length(${LIMPA(0)}),100)),'nome',if(or(greater(length(${EMAIL(1)}),100),not(contains(${EMAIL(1)},'@')),contains(${EMAIL(1)},' ')),'email',if(not(contains(createArray('cliente','funcionario'),${PERFIL_PEDIDO})),'perfil',if(less(length(coalesce(${ENTRADA(3)},'')),15),'curta',if(greater(length(coalesce(${ENTRADA(3)},'')),128),'longa','ok')))))`,
        cases: {
          nome: { case: 'nome', ...recusar('Escreve o teu nome (2 a 100 carateres).', 'nome') },
          email: { case: 'email', ...recusar('O e-mail não parece válido.', 'email') },
          perfil: { case: 'perfil', ...recusar('Escolhe o perfil Cliente ou Funcionário. O perfil Gestor é dado por um Gestor.', 'perfil') },
          curta: { case: 'curta', ...recusar('A palavra-passe tem de ter pelo menos 15 carateres.', 'curta') },
          longa: { case: 'longa', ...recusar('A palavra-passe não pode ter mais de 128 carateres.', 'longa') },
        },
        default: { actions: {} },
      },
      Procurar: dv('ListRecords', { entityName: UT, $top: 1, $select: `${c('utilizadorid')},${c('email')}`, $filter: `${c('email')} eq '@{${aspas(EMAIL(1))}}'` }, { Validar: ['Succeeded'] }),
      // Um e-mail que já tem conta recebe a mesma resposta, para a app não revelar que contas existem. O dono do e-mail é avisado.
      Ja_existe: se({ greater: ["@length(outputs('Procurar')?['body/value'])", 0] }, { Procurar: ['Succeeded'] }, {
        actions: {
          Responder_ja_existe: responder({ resultado: 'ok', mensagem: PEDIDO_OK }, {}),
          // O Dataverse não distingue acentos ao comparar: o aviso vai para o endereço gravado na conta, não para o que foi escrito
          Avisar_dono: enviarEmail('dono', `@{first(outputs('Procurar')?['body/value'])?['${c('email')}']}`, 'DACEventReq: pedido de conta com o teu e-mail', `<p>Alguém pediu uma conta na app DACEventReq da GesEventos com este e-mail, que já tem conta. Não foi criada outra.</p><p>Nome indicado no pedido (escrito por quem pediu, não verificado): <b>@{${NOME_HTML}}</b></p><p>Se não foste tu, não precisas de fazer nada. Se esqueceste a palavra-passe, usa «Esqueci-me da palavra-passe» no ecrã de entrada.</p>${LIGACAO}`, { Responder_ja_existe: ['Succeeded'] }),
          Terminar_ja_existe: terminar({ Avisar_dono: ['Succeeded', 'Failed'] }),
        },
      }),
      Gerar_resumo: {
        runAfter: { Ja_existe: ['Succeeded'] }, type: 'OpenApiConnection', runtimeConfiguration: SEGURO,
        inputs: { host: host('hs', 'GerarHash'), parameters: { 'body/password': `@${ENTRADA(3)}` }, authentication: AUTH },
      },
      Criar_utilizador: criar(UT, {
        [c('nome')]: `@{${LIMPA(0)}}`, [c('email')]: `@{${EMAIL(1)}}`,
        [c('perfil')]: `@if(equals(${PERFIL_PEDIDO},'funcionario'),${PERFIL.funcionario},${PERFIL.cliente})`, [c('estadoconta')]: CONTA.pendente,
        [c('resumopassword')]: "@body('Gerar_resumo')?['hash']", [c('salpassword')]: "@body('Gerar_resumo')?['salt']",
        [c('iteracoes')]: "@body('Gerar_resumo')?['iteracoes']", [c('algoritmo')]: "@body('Gerar_resumo')?['algoritmo']", [c('tentativasfalhadas')]: 0,
      }, { Gerar_resumo: ['Succeeded'] }, SEGURO),
      Registar_atividade: atividade('Conta pedida (Pendente)', `@{outputs('Criar_utilizador')?['body/${c('utilizadorid')}']}`, `Perfil pedido: @{${PERFIL_PEDIDO}}`, `outputs('Criar_utilizador')?['body/${c('utilizadorid')}']`, { Criar_utilizador: ['Succeeded'] }),
      // Uma falha a registar a atividade não anula a conta que já foi criada
      Responder_ok: responder({ resultado: 'ok', mensagem: PEDIDO_OK }, { Registar_atividade: ['Succeeded', 'Failed'] }),
      // Os e-mails vêm depois da resposta: a app não fica à espera deles. Primeiro a confirmação a quem pediu.
      ...depoisDaResposta('resposta', { Responder_ok: ['Succeeded'] }, {
      Confirmar_pedido: enviarEmail('pedido', `@{${EMAIL(1)}}`, 'DACEventReq: recebemos o teu pedido de conta', `<p>Olá, @{${NOME_HTML}}.</p><p>Recebemos o teu pedido de conta na app DACEventReq da GesEventos, com o perfil <b>@{if(equals(${PERFIL_PEDIDO},'funcionario'),'Funcionário','Cliente')}</b>. A conta fica pendente até um Gestor a aprovar, e recebes outro e-mail nessa altura.</p><p>Se não foste tu a pedir, não precisas de fazer nada: a conta não fica ativa sem aprovação.</p>`, {}),
      Ler_gestores: dv('ListRecords', { entityName: UT, $select: c('email'), $filter: `${c('perfil')} eq ${PERFIL.gestor} and ${c('estadoconta')} eq ${CONTA.ativa}` }, { Confirmar_pedido: ['Succeeded', 'Failed'] }),
      Emails_gestores: { runAfter: { Ler_gestores: ['Succeeded'] }, type: 'Select', inputs: { from: "@outputs('Ler_gestores')?['body/value']", select: `@item()?['${c('email')}']` } },
      Ha_gestores: se({ greater: ["@length(body('Emails_gestores'))", 0] }, { Emails_gestores: ['Succeeded'] }, {
        actions: { Avisar_gestores: enviarEmail('gestores', "@{join(body('Emails_gestores'),';')}", 'DACEventReq: conta nova à espera de aprovação', `<p><b>@{${NOME_HTML}}</b> (@{${html(EMAIL(1))}}) pediu uma conta com o perfil <b>@{if(equals(${PERFIL_PEDIDO},'funcionario'),'Funcionário','Cliente')}</b>.</p><p>Aprova ou recusa em Utilizadores.</p>${LIGACAO}`, {}) },
      }),
      }),
    }),
    ...erroTecnico('Não foi possível registar o pedido de conta. Tenta de novo dentro de momentos.'),
  },
};

// 5 · EvReq_Sessao_Entrar ----------------------------------------------------------------------------------------------
const U = "first(outputs('Procurar')?['body/value'])";
const INVALIDO = 'E-mail ou palavra-passe incorretos.'; // a mesma mensagem para e-mail inexistente e palavra-passe errada
const MINUTOS_BLOQUEIO = 5; // à 5.ª falha seguida a conta fica bloqueada este tempo (entrada e mudança de palavra-passe)
const BLOQUEIO = `Conta bloqueada por 5 tentativas falhadas. Tenta de novo dentro de ${MINUTOS_BLOQUEIO} minutos.`;
const BLOQUEADA = 'Conta bloqueada temporariamente por tentativas falhadas. Espera até à hora indicada.';
// falha: credenciais (e-mail ou palavra-passe errados, a app conta as tentativas), bloqueado (a app mostra até quando) ou vazio.
// O e-mail que não existe responde igual à palavra-passe errada. A app conta as tentativas do seu lado, por e-mail escrito,
// para que a contagem não revele se a conta existe.
const CAMPOS_ENTRAR = [...CAMPOS, 'falha', 'bloqueadoate'];
const CREDENCIAIS = { falha: 'credenciais' };
const entrar = {
  gatilho: gatilhoApp([['Email', 'E-mail de entrada'], ['Password', 'Palavra-passe (não fica guardada nem no histórico)']]),
  acoes: {
    ...tentar({
      Procurar: dv('ListRecords', {
        entityName: UT, $top: 1,
        $select: ['utilizadorid', 'nome', 'perfil', 'estadoconta', 'resumopassword', 'salpassword', 'iteracoes', 'tentativasfalhadas', 'bloqueadoate'].map(c).join(',') + `,_${c('cliente')}_value`,
        $filter: `${c('email')} eq '@{${aspas(EMAIL(0))}}'`,
      }, {}, SEGURO),
      Inexistente: se({ or: [
        { equals: ["@length(outputs('Procurar')?['body/value'])", 0] },
        { equals: [`@empty(${U}?['${c('resumopassword')}'])`, true] },
      ] }, { Procurar: ['Succeeded'] }, recusar(INVALIDO, 'inexistente', CAMPOS_ENTRAR, CREDENCIAIS)),
      Bloqueado: se({ greater: [`@ticks(coalesce(${U}?['${c('bloqueadoate')}'],'1900-01-01T00:00:00Z'))`, '@ticks(utcNow())'] }, { Inexistente: ['Succeeded'] },
        recusar(BLOQUEADA, 'bloqueado', CAMPOS_ENTRAR, { falha: 'bloqueado', bloqueadoate: `@{${U}?['${c('bloqueadoate')}']}` })),
      // Se o serviço falhar, a ação falha, o âmbito Tentar falha e responde o Tratar_erro: a tentativa não conta (RNF02)
      Verificar: {
        runAfter: { Bloqueado: ['Succeeded'] }, type: 'OpenApiConnection', runtimeConfiguration: SEGURO,
        inputs: { host: host('hs', 'VerificarPassword'), parameters: { 'body/password': `@${ENTRADA(1)}`, 'body/salt': `@${U}?['${c('salpassword')}']`, 'body/hash': `@${U}?['${c('resumopassword')}']`, 'body/iteracoes': `@${U}?['${c('iteracoes')}']` }, authentication: AUTH },
      },
      Certa: se({ equals: ["@body('Verificar')?['valido']", true] }, { Verificar: ['Succeeded'] }, {
        actions: {
          Zerar_tentativas: atualizar(UT, `@${U}?['${c('utilizadorid')}']`, { [c('tentativasfalhadas')]: 0, [c('bloqueadoate')]: null }),
          // O estado da conta só se revela a quem sabe a palavra-passe
          Conforme_o_estado: {
            runAfter: { Zerar_tentativas: ['Succeeded'] }, type: 'Switch', expression: `@string(${U}?['${c('estadoconta')}'])`,
            cases: {
              Pendente: { case: String(CONTA.pendente), ...recusar('A tua conta ainda aguarda a aprovação do Gestor. Recebes um e-mail quando for aprovada.', 'pendente', CAMPOS_ENTRAR) },
              Recusada: { case: String(CONTA.recusada), ...recusar('O pedido desta conta foi recusado. Fala com a GesEventos.', 'recusada', CAMPOS_ENTRAR) },
              Bloqueada: { case: String(CONTA.bloqueada), ...recusar('Esta conta foi bloqueada pelo Gestor. Fala com a GesEventos.', 'bloqueada', CAMPOS_ENTRAR) },
            },
            default: { actions: {} },
          },
          // O testemunho é gerado na própria criação (protegida) e lido da resposta dela: um Compose não aceita proteção
          Abrir_sessao: criar(SES, {
            [c('nome')]: `@{${U}?['${c('nome')}']} · @{formatDateTime(utcNow(),'yyyy-MM-dd HH:mm')} UTC`,
            [c('testemunho')]: "@replace(concat(guid(),guid()),'-','')", [c('expiraem')]: '@addHours(utcNow(),2)',
            [`${PFX}_Utilizador@odata.bind`]: `/${UT}(@{${U}?['${c('utilizadorid')}']})`,
          }, { Conforme_o_estado: ['Succeeded'] }, SEGURO),
          Registar_acesso: atualizar(UT, `@${U}?['${c('utilizadorid')}']`, { [c('ultimoacesso')]: '@utcNow()' }, { Abrir_sessao: ['Succeeded'] }),
          Responder_ok: responder({
            resultado: 'ok', mensagem: '', token: `@{outputs('Abrir_sessao')?['body/${c('testemunho')}']}`,
            nome: `@{${U}?['${c('nome')}']}`, perfil: `@{${nomePerfil(`${U}?['${c('perfil')}']`)}}`,
            utilizadorid: `@{${U}?['${c('utilizadorid')}']}`, clienteid: `@{coalesce(${U}?['_${c('cliente')}_value'],'')}`,
            expira: `@{outputs('Abrir_sessao')?['body/${c('expiraem')}']}`,
          }, { Registar_acesso: ['Succeeded'] }, true, CAMPOS_ENTRAR),
          ...depoisDaResposta('entrada', { Responder_ok: ['Succeeded'] }, {
            Registar_atividade: atividade('Entrada', `@{${U}?['${c('utilizadorid')}']}`, '', `${U}?['${c('utilizadorid')}']`, {}),
          }),
        },
      }, {
        actions: {
          Contar_falhas: { runAfter: {}, type: 'Compose', inputs: `@add(coalesce(${U}?['${c('tentativasfalhadas')}'],0),1)` },
          Quinta_falha: se({ greaterOrEquals: ["@outputs('Contar_falhas')", 5] }, { Contar_falhas: ['Succeeded'] }, {
            actions: {
              Fim_do_bloqueio: { runAfter: {}, type: 'Compose', inputs: `@addMinutes(utcNow(),${MINUTOS_BLOQUEIO},'yyyy-MM-ddTHH:mm:ssZ')` },
              Bloquear: atualizar(UT, `@${U}?['${c('utilizadorid')}']`, { [c('tentativasfalhadas')]: 0, [c('bloqueadoate')]: "@outputs('Fim_do_bloqueio')" }, { Fim_do_bloqueio: ['Succeeded'] }),
              Responder_quinta_falha: responder({ resultado: 'erro', mensagem: BLOQUEIO, falha: 'bloqueado', bloqueadoate: "@{outputs('Fim_do_bloqueio')}" }, { Bloquear: ['Succeeded'] }, false, CAMPOS_ENTRAR),
              ...depoisDaResposta('bloqueio', { Responder_quinta_falha: ['Succeeded'] }, {
                Atividade_bloqueio: atividade(`Bloqueio de ${MINUTOS_BLOQUEIO} minutos (5 falhas)`, `@{${U}?['${c('utilizadorid')}']}`, '', `${U}?['${c('utilizadorid')}']`, {}),
              }),
            },
          }, {
            actions: {
              Registar_falha: atualizar(UT, `@${U}?['${c('utilizadorid')}']`, { [c('tentativasfalhadas')]: "@outputs('Contar_falhas')" }),
              Responder_invalido: responder({ resultado: 'erro', mensagem: INVALIDO, ...CREDENCIAIS }, { Registar_falha: ['Succeeded'] }, false, CAMPOS_ENTRAR),
            },
          }),
        },
      }),
    }),
    ...erroTecnico('O serviço de verificação não respondeu. Esta tentativa não conta para o bloqueio. Tenta de novo dentro de momentos.', CAMPOS_ENTRAR),
  },
};

// 6 · EvReq_Sessao_Terminar ---------------------------------------------------------------------------------------------
const sair = {
  gatilho: gatilhoApp([['Token', 'Testemunho de sessão devolvido pelo fluxo de entrada']]),
  acoes: {
    ...tentar({
      Ler_sessao: dv('ListRecords', { entityName: SES, $top: 1, $select: c('sessaoid'), $filter: `${c('testemunho')} eq '@{${aspas(LIMPA(0))}}' and ${c('terminadaem')} eq null` }, {}, SEGURO),
      Ha_sessao: se({ greater: ["@length(outputs('Ler_sessao')?['body/value'])", 0] }, { Ler_sessao: ['Succeeded'] }, {
        actions: { Terminar_sessao: atualizar(SES, `@first(outputs('Ler_sessao')?['body/value'])?['${c('sessaoid')}']`, { [c('terminadaem')]: '@utcNow()' }) },
      }),
      Responder_ok: responder({ resultado: 'ok', mensagem: 'Saíste da app.' }, { Ha_sessao: ['Succeeded'] }),
    }),
    ...erroTecnico('Não foi possível terminar a sessão no servidor. Ela expira sozinha ao fim de 2 horas.'),
  },
};

// 7 · EvReq_Conta_Decidir (só Gestor) ---------------------------------------------------------------------------------
const A = "outputs('Ler_alvo')?['body']";
const ACAO = `toLower(${LIMPA(2)})`;
const NOVO_PERFIL = `toLower(${LIMPA(3)})`;
const CLIENTE_ID = LIMPA(4);
const MOTIVO = LIMPA(5);
// O que o Gestor tinha no ecrã quando decidiu: «Estado|Perfil» com os rótulos, por exemplo «Pendente|Cliente»
const VISTO = `toLower(${LIMPA(6)})`;
const nomeEstado = (expr) => `if(equals(${expr},${CONTA.ativa}),'Ativa',if(equals(${expr},${CONTA.recusada}),'Recusada',if(equals(${expr},${CONTA.bloqueada}),'Bloqueada','Pendente')))`;
const ATUAL = `toLower(concat(${nomeEstado(`${A}?['${c('estadoconta')}']`)},'|',${nomePerfil(`${A}?['${c('perfil')}']`)}))`;
const PERFIL_FINAL = `if(empty(${NOVO_PERFIL}),${A}?['${c('perfil')}'],if(equals(${NOVO_PERFIL},'gestor'),${PERFIL.gestor},if(equals(${NOVO_PERFIL},'funcionario'),${PERFIL.funcionario},${PERFIL.cliente})))`;
const bindCliente = `@if(and(equals(${PERFIL_FINAL},${PERFIL.cliente}),not(empty(${CLIENTE_ID}))),concat('/${CLI}(',${CLIENTE_ID},')'),null)`;
const avisoConta = (sufixo, assunto, corpo, runAfter) => enviarEmail(sufixo, `@{${A}?['${c('email')}']}`, assunto, corpo, runAfter);
const decidir = {
  gatilho: gatilhoApp([
    ['Token', 'Testemunho de sessão'], ['UtilizadorId', 'GUID da conta a decidir'],
    ['Acao', 'aprovar, recusar, bloquear, desbloquear ou perfil'], ['Perfil', 'cliente, funcionario, gestor ou vazio (mantém)'],
    ['ClienteId', 'GUID do cliente (perfil Cliente) ou vazio'], ['Motivo', 'Obrigatório para recusar e bloquear'],
    ['EstadoVisto', 'Estado e perfil que o Gestor via, por exemplo Pendente|Cliente'],
  ]),
  acoes: {
    ...tentar({
      ...validarSessao(0),
      So_gestor: se({ not: { equals: [`@${QUEM}?['${c('perfil')}']`, PERFIL.gestor] } }, { Quem_inativo: ['Succeeded'] }, recusar('Só o Gestor decide contas.', 'so_gestor')),
      Ler_alvo: dv('GetItem', { entityName: UT, recordId: `@{${LIMPA(1)}}`, $select: ['utilizadorid', 'nome', 'email', 'perfil', 'estadoconta'].map(c).join(',') }, { So_gestor: ['Succeeded'] }),
      Validar: {
        runAfter: { Ler_alvo: ['Succeeded'] }, type: 'Switch',
        expression: `@if(equals(toLower(${A}?['${c('utilizadorid')}']),toLower(${QUEM}?['${c('utilizadorid')}'])),'proprio',if(not(contains(createArray('aprovar','recusar','bloquear','desbloquear','perfil'),${ACAO})),'acao',if(and(not(empty(${NOVO_PERFIL})),not(contains(createArray('cliente','funcionario','gestor'),${NOVO_PERFIL}))),'perfil_invalido',if(and(equals(${ACAO},'perfil'),empty(${NOVO_PERFIL})),'perfil_vazio',if(and(contains(createArray('recusar','bloquear'),${ACAO}),empty(${MOTIVO})),'motivo',if(not(equals(${VISTO},${ATUAL})),'mudou',if(and(equals(${ACAO},'aprovar'),not(equals(${A}?['${c('estadoconta')}'],${CONTA.pendente}))),'nao_pendente',if(and(equals(${ACAO},'recusar'),not(equals(${A}?['${c('estadoconta')}'],${CONTA.pendente}))),'nao_pendente',if(and(equals(${ACAO},'desbloquear'),not(equals(${A}?['${c('estadoconta')}'],${CONTA.bloqueada}))),'nao_bloqueada',if(and(contains(createArray('aprovar','perfil'),${ACAO}),equals(${PERFIL_FINAL},${PERFIL.cliente}),empty(${CLIENTE_ID})),'sem_cliente','ok'))))))))))`,
        cases: {
          proprio: { case: 'proprio', ...recusar('Não podes decidir a tua própria conta. Pede a outro Gestor.', 'proprio') },
          acao: { case: 'acao', ...recusar('Ação desconhecida.', 'acao') },
          perfil_invalido: { case: 'perfil_invalido', ...recusar('Perfil desconhecido.', 'perfil_invalido') },
          perfil_vazio: { case: 'perfil_vazio', ...recusar('Escolhe o perfil novo.', 'perfil_vazio') },
          motivo: { case: 'motivo', ...recusar('Para recusar ou bloquear é preciso escrever o motivo.', 'motivo') },
          // Outro Gestor decidiu esta conta depois de a lista ter sido lida: recusa em vez de gravar por cima
          mudou: { case: 'mudou', ...recusar('Esta conta mudou entretanto (outro Gestor decidiu-a). A lista foi atualizada: confirma o estado e decide de novo.', 'mudou') },
          nao_pendente: { case: 'nao_pendente', ...recusar('Só uma conta Pendente é aprovada ou recusada.', 'nao_pendente') },
          nao_bloqueada: { case: 'nao_bloqueada', ...recusar('Esta conta não está bloqueada.', 'nao_bloqueada') },
          sem_cliente: { case: 'sem_cliente', ...recusar('Uma conta com o perfil Cliente tem de ficar associada a um cliente.', 'sem_cliente') },
        },
        default: { actions: {} },
      },
      Aplicar: {
        runAfter: { Validar: ['Succeeded'] }, type: 'Switch', expression: `@${ACAO}`,
        cases: {
          Aprovar: {
            case: 'aprovar', actions: {
              Gravar_aprovar: atualizar(UT, `@${A}?['${c('utilizadorid')}']`, { [c('estadoconta')]: CONTA.ativa, [c('perfil')]: `@${PERFIL_FINAL}`, [`${PFX}_Cliente@odata.bind`]: bindCliente, [c('motivodecisao')]: null }),
              Email_aprovar: avisoConta('aprovar', 'DACEventReq: a tua conta foi aprovada', `<p>A tua conta na app DACEventReq da GesEventos foi aprovada com o perfil <b>@{${nomePerfil(PERFIL_FINAL)}}</b>. Já podes entrar com o teu e-mail e a palavra-passe que escolheste.</p>${LIGACAO}`, { Gravar_aprovar: ['Succeeded'] }),
            },
          },
          Recusar: {
            case: 'recusar', actions: {
              Gravar_recusar: atualizar(UT, `@${A}?['${c('utilizadorid')}']`, { [c('estadoconta')]: CONTA.recusada, [c('motivodecisao')]: `@{${MOTIVO}}` }),
              Email_recusar: avisoConta('recusar', 'DACEventReq: pedido de conta recusado', `<p>O teu pedido de conta na app DACEventReq foi recusado.</p><p>Motivo: @{${html(MOTIVO)}}</p>`, { Gravar_recusar: ['Succeeded'] }),
            },
          },
          Bloquear: {
            case: 'bloquear', actions: {
              Gravar_bloquear: atualizar(UT, `@${A}?['${c('utilizadorid')}']`, { [c('estadoconta')]: CONTA.bloqueada, [c('motivodecisao')]: `@{${MOTIVO}}` }),
              ...terminarSessoes('bloquear', `${A}?['${c('utilizadorid')}']`, { Gravar_bloquear: ['Succeeded'] }),
            },
          },
          Desbloquear: {
            case: 'desbloquear', actions: {
              Gravar_desbloquear: atualizar(UT, `@${A}?['${c('utilizadorid')}']`, { [c('estadoconta')]: CONTA.ativa, [c('tentativasfalhadas')]: 0, [c('bloqueadoate')]: null, [c('motivodecisao')]: null }),
            },
          },
          Perfil: {
            case: 'perfil', actions: {
              Gravar_perfil: atualizar(UT, `@${A}?['${c('utilizadorid')}']`, { [c('perfil')]: `@${PERFIL_FINAL}`, [`${PFX}_Cliente@odata.bind`]: bindCliente }),
              // Um perfil novo pede entrada nova, para a app carregar os ecrãs certos
              ...terminarSessoes('perfil', `${A}?['${c('utilizadorid')}']`, { Gravar_perfil: ['Succeeded'] }),
            },
          },
        },
        default: { actions: {} },
      },
      Registar_atividade: atividade(`Conta: @{${ACAO}}`, `@{${A}?['${c('utilizadorid')}']}`, `Conta de @{${A}?['${c('email')}']}. Perfil: @{${nomePerfil(PERFIL_FINAL)}}. Motivo: @{${MOTIVO}}`, `${QUEM}?['${c('utilizadorid')}']`, { Aplicar: ['Succeeded'] }),
      Responder_ok: responder({
        resultado: 'ok',
        mensagem: `Conta de @{${A}?['${c('nome')}']}: @{if(equals(${ACAO},'aprovar'),'aprovada',if(equals(${ACAO},'recusar'),'recusada',if(equals(${ACAO},'bloquear'),'bloqueada',if(equals(${ACAO},'desbloquear'),'desbloqueada','perfil alterado'))))}.`,
      }, { Registar_atividade: ['Succeeded', 'Failed'] }),
    }),
    ...erroTecnico('Não foi possível gravar a decisão. Confirma que a conta ainda existe e tenta de novo.'),
  },
};

// 8 · EvReq_Recuperar_Pedir --------------------------------------------------------------------------------------------
const R = "first(outputs('Procurar')?['body/value'])";
const PEDIR_OK = 'Se este e-mail tiver uma conta ativa, vais receber um código válido durante 15 minutos.';
const recuperarPedir = {
  gatilho: gatilhoApp([['Email', 'E-mail da conta']]),
  acoes: {
    ...tentar({
      Procurar: dv('ListRecords', { entityName: UT, $top: 1, $select: `${c('utilizadorid')},${c('nome')},${c('email')}`, $filter: `${c('email')} eq '@{${aspas(EMAIL(0))}}' and ${c('estadoconta')} eq ${CONTA.ativa}` }),
      Ha_conta: se({ greater: ["@length(outputs('Procurar')?['body/value'])", 0] }, { Procurar: ['Succeeded'] }, {
        actions: {
          // Código de 6 algarismos gerado na própria atualização (protegida) e lido da resposta dela
          Gravar_codigo: atualizar(UT, `@${R}?['${c('utilizadorid')}']`, { [c('codigorecuperacao')]: '@{rand(100000,1000000)}', [c('codigoexpira')]: '@addMinutes(utcNow(),15)', [c('codigotentativas')]: 0 }, {}, SEGURO),
          // O Dataverse não distingue acentos ao comparar («joão@» encontra «joao@»): o código vai sempre para o endereço gravado na conta
          Enviar_codigo: enviarEmail('codigo', `@{${R}?['${c('email')}']}`, 'DACEventReq: código para recuperar a palavra-passe', `<p>O teu código é <b style="font-size:20px">@{outputs('Gravar_codigo')?['body/${c('codigorecuperacao')}']}</b>.</p><p>Vale 15 minutos e só uma vez. Se não pediste este código, ignora este e-mail: a tua palavra-passe não muda.</p>`, { Gravar_codigo: ['Succeeded'] }, true),
          Atividade_pedir: atividade('Código de recuperação pedido', `@{${R}?['${c('utilizadorid')}']}`, '', `${R}?['${c('utilizadorid')}']`, { Enviar_codigo: ['Succeeded'] }),
        },
      }),
      Responder_ok: responder({ resultado: 'ok', mensagem: PEDIR_OK }, { Ha_conta: ['Succeeded'] }),
    }),
    ...erroTecnico('Não foi possível enviar o código. Tenta de novo dentro de momentos.'),
  },
};

// 9 · EvReq_Recuperar_Definir ------------------------------------------------------------------------------------------
const INVALIDO_COD = 'Código inválido ou expirado. Confirma o último e-mail recebido ou pede um código novo.';
const recuperarDefinir = {
  gatilho: gatilhoApp([['Email', 'E-mail da conta'], ['Codigo', 'Código de 6 algarismos recebido por e-mail'], ['NovaPassword', 'Palavra-passe nova, 15 a 128 carateres']]),
  acoes: {
    ...tentar({
      Procurar: dv('ListRecords', {
        entityName: UT, $top: 1, $select: ['utilizadorid', 'email', 'codigorecuperacao', 'codigoexpira', 'codigotentativas'].map(c).join(','),
        $filter: `${c('email')} eq '@{${aspas(EMAIL(0))}}' and ${c('estadoconta')} eq ${CONTA.ativa}`,
      }, {}, SEGURO),
      Sem_codigo: se({ or: [
        { equals: ["@length(outputs('Procurar')?['body/value'])", 0] },
        { equals: [`@empty(${R}?['${c('codigorecuperacao')}'])`, true] },
        { less: [`@ticks(coalesce(${R}?['${c('codigoexpira')}'],'1900-01-01T00:00:00Z'))`, '@ticks(utcNow())'] },
        { greaterOrEquals: [`@coalesce(${R}?['${c('codigotentativas')}'],0)`, 5] },
      ] }, { Procurar: ['Succeeded'] }, recusar(INVALIDO_COD, 'sem_codigo')),
      Codigo_errado: se({ not: { equals: [`@${LIMPA(1)}`, `@${R}?['${c('codigorecuperacao')}']`] } }, { Sem_codigo: ['Succeeded'] }, {
        actions: {
          Contar_erro: atualizar(UT, `@${R}?['${c('utilizadorid')}']`, { [c('codigotentativas')]: `@add(coalesce(${R}?['${c('codigotentativas')}'],0),1)` }),
          Responder_codigo_errado: responder({ resultado: 'erro', mensagem: INVALIDO_COD }, { Contar_erro: ['Succeeded'] }),
          Terminar_codigo_errado: terminar({ Responder_codigo_errado: ['Succeeded'] }),
        },
      }),
      Tamanho: se({ or: [{ less: [`@length(coalesce(${ENTRADA(2)},''))`, 15] }, { greater: [`@length(coalesce(${ENTRADA(2)},''))`, 128] }] }, { Codigo_errado: ['Succeeded'] }, recusar('A palavra-passe nova tem de ter entre 15 e 128 carateres.', 'tamanho')),
      Gerar_resumo: {
        runAfter: { Tamanho: ['Succeeded'] }, type: 'OpenApiConnection', runtimeConfiguration: SEGURO,
        inputs: { host: host('hs', 'GerarHash'), parameters: { 'body/password': `@${ENTRADA(2)}` }, authentication: AUTH },
      },
      // Primeiro terminam as sessões abertas e só depois se grava a palavra-passe nova: se algo falhar a meio, nenhuma
      // sessão antiga fica viva com a palavra-passe já mudada
      ...terminarSessoes('recuperar', `${R}?['${c('utilizadorid')}']`, { Gerar_resumo: ['Succeeded'] }),
      Gravar_resumo: atualizar(UT, `@${R}?['${c('utilizadorid')}']`, {
        [c('resumopassword')]: "@body('Gerar_resumo')?['hash']", [c('salpassword')]: "@body('Gerar_resumo')?['salt']",
        [c('iteracoes')]: "@body('Gerar_resumo')?['iteracoes']", [c('algoritmo')]: "@body('Gerar_resumo')?['algoritmo']",
        [c('codigorecuperacao')]: null, [c('codigoexpira')]: null, [c('codigotentativas')]: 0, [c('tentativasfalhadas')]: 0, [c('bloqueadoate')]: null,
      }, { Terminar_sessoes_recuperar: ['Succeeded'] }, SEGURO),
      // Segundo varrimento: uma entrada com a palavra-passe antiga feita durante os segundos entre o primeiro e a gravação
      Gravada_em: { runAfter: { Gravar_resumo: ['Succeeded'] }, type: 'Compose', inputs: "@addSeconds(utcNow(),1,'yyyy-MM-ddTHH:mm:ssZ')" }, // arredonda para cima, em segundos inteiros para o filtro OData
      ...terminarSessoes('recuperar_depois', `${R}?['${c('utilizadorid')}']`, { Gravada_em: ['Succeeded'] }, " and createdon le @{outputs('Gravada_em')}"),
      Responder_ok: responder({ resultado: 'ok', mensagem: 'Palavra-passe definida. Já podes entrar com ela.' }, { Terminar_sessoes_recuperar_depois: ['Succeeded'] }),
      ...depoisDaResposta('resposta', { Responder_ok: ['Succeeded'] }, {
      Atividade_definir: atividade('Palavra-passe redefinida com código', `@{${R}?['${c('utilizadorid')}']}`, '', `${R}?['${c('utilizadorid')}']`, {}),
      Avisar_mudanca: enviarEmail('mudanca', `@{${R}?['${c('email')}']}`, 'DACEventReq: a tua palavra-passe mudou', '<p>A palavra-passe da tua conta na app DACEventReq foi redefinida com um código de recuperação. Se não foste tu, fala de imediato com a GesEventos.</p>', { Atividade_definir: ['Succeeded', 'Failed'] }),
      }),
    }),
    ...erroTecnico('Não foi possível confirmar a mudança: o servidor ou o serviço de verificação não respondeu. Experimenta entrar com a palavra-passe nova e, se não der, tenta de novo dentro de momentos.'),
  },
};

// 10 · EvReq_Conta_MudarPassword (quem tem sessão muda a sua palavra-passe) --------------------------------------------
const EU = "outputs('Ler_credenciais')?['body']";
const mudarPassword = {
  gatilho: gatilhoApp([['Token', 'Testemunho de sessão'], ['Atual', 'Palavra-passe atual (não fica guardada nem no histórico)'], ['Nova', 'Palavra-passe nova, 15 a 128 carateres']]),
  acoes: {
    ...tentar({
      ...validarSessao(0),
      Tamanho: se({ or: [
        { less: [`@length(coalesce(${ENTRADA(2)},''))`, 15] }, { greater: [`@length(coalesce(${ENTRADA(2)},''))`, 128] },
        { equals: [`@${ENTRADA(2)}`, `@${ENTRADA(1)}`] },
      ] }, { Quem_inativo: ['Succeeded'] }, recusar('A palavra-passe nova tem de ter entre 15 e 128 carateres e ser diferente da atual.', 'tamanho')),
      Ler_credenciais: dv('GetItem', { entityName: UT, recordId: `@${QUEM}?['${c('utilizadorid')}']`, $select: ['utilizadorid', 'resumopassword', 'salpassword', 'iteracoes', 'tentativasfalhadas', 'bloqueadoate'].map(c).join(',') }, { Tamanho: ['Succeeded'] }, SEGURO),
      // Durante um bloqueio de 5 minutos (entradas ou mudanças falhadas) não se tenta a palavra-passe atual
      Bloqueado_mudar: se({ greater: [`@ticks(coalesce(${EU}?['${c('bloqueadoate')}'],'1900-01-01T00:00:00Z'))`, '@ticks(utcNow())'] }, { Ler_credenciais: ['Succeeded'] }, recusar(BLOQUEIO, 'bloqueado_mudar')),
      Verificar: {
        runAfter: { Bloqueado_mudar: ['Succeeded'] }, type: 'OpenApiConnection', runtimeConfiguration: SEGURO,
        inputs: { host: host('hs', 'VerificarPassword'), parameters: { 'body/password': `@${ENTRADA(1)}`, 'body/salt': `@${EU}?['${c('salpassword')}']`, 'body/hash': `@${EU}?['${c('resumopassword')}']`, 'body/iteracoes': `@${EU}?['${c('iteracoes')}']` }, authentication: AUTH },
      },
      // Palavra-passe atual errada: conta como falha de entrada. À quinta, bloqueia 5 minutos e termina as sessões.
      Atual_errada: se({ not: { equals: ["@body('Verificar')?['valido']", true] } }, { Verificar: ['Succeeded'] }, {
        actions: {
          Contar_falhas_mudar: { runAfter: {}, type: 'Compose', inputs: `@add(coalesce(${EU}?['${c('tentativasfalhadas')}'],0),1)` },
          Quinta_falha_mudar: se({ greaterOrEquals: ["@outputs('Contar_falhas_mudar')", 5] }, { Contar_falhas_mudar: ['Succeeded'] }, {
            actions: {
              Bloquear_mudar: atualizar(UT, `@${QUEM}?['${c('utilizadorid')}']`, { [c('tentativasfalhadas')]: 0, [c('bloqueadoate')]: `@addMinutes(utcNow(),${MINUTOS_BLOQUEIO})` }),
              ...terminarSessoes('bloqueio', `${QUEM}?['${c('utilizadorid')}']`, { Bloquear_mudar: ['Succeeded'] }),
              Responder_bloqueio_mudar: responder({ resultado: 'erro', mensagem: BLOQUEIO, token: 'sem_sessao' }, { Terminar_sessoes_bloqueio: ['Succeeded'] }),
            },
          }, {
            actions: {
              Registar_falha_mudar: atualizar(UT, `@${QUEM}?['${c('utilizadorid')}']`, { [c('tentativasfalhadas')]: "@outputs('Contar_falhas_mudar')" }),
              Responder_atual_errada: responder({ resultado: 'erro', mensagem: 'A palavra-passe atual não está certa.' }, { Registar_falha_mudar: ['Succeeded'] }),
            },
          }),
          Terminar_atual_errada: terminar({ Quinta_falha_mudar: ['Succeeded'] }),
        },
      }),
      Gerar_resumo: {
        runAfter: { Atual_errada: ['Succeeded'] }, type: 'OpenApiConnection', runtimeConfiguration: SEGURO,
        inputs: { host: host('hs', 'GerarHash'), parameters: { 'body/password': `@${ENTRADA(2)}` }, authentication: AUTH },
      },
      // As outras sessões terminam antes de gravar a palavra-passe nova (a de quem mudou continua)
      ...terminarSessoes('outras', `${QUEM}?['${c('utilizadorid')}']`, { Gerar_resumo: ['Succeeded'] }, OUTRAS),
      Gravar_resumo: atualizar(UT, `@${QUEM}?['${c('utilizadorid')}']`, {
        [c('resumopassword')]: "@body('Gerar_resumo')?['hash']", [c('salpassword')]: "@body('Gerar_resumo')?['salt']",
        [c('iteracoes')]: "@body('Gerar_resumo')?['iteracoes']", [c('algoritmo')]: "@body('Gerar_resumo')?['algoritmo']",
        [c('tentativasfalhadas')]: 0, [c('codigorecuperacao')]: null, [c('codigoexpira')]: null, [c('codigotentativas')]: 0,
      }, { Terminar_sessoes_outras: ['Succeeded'] }, SEGURO),
      // Segundo varrimento, para uma entrada com a palavra-passe antiga feita entre o primeiro e a gravação
      Gravada_em: { runAfter: { Gravar_resumo: ['Succeeded'] }, type: 'Compose', inputs: "@addSeconds(utcNow(),1,'yyyy-MM-ddTHH:mm:ssZ')" }, // arredonda para cima, em segundos inteiros para o filtro OData
      ...terminarSessoes('outras_depois', `${QUEM}?['${c('utilizadorid')}']`, { Gravada_em: ['Succeeded'] }, `${OUTRAS} and createdon le @{outputs('Gravada_em')}`),
      Responder_ok: responder({ resultado: 'ok', mensagem: 'Palavra-passe mudada. As outras sessões abertas com esta conta foram terminadas.' }, { Terminar_sessoes_outras_depois: ['Succeeded'] }),
      ...depoisDaResposta('resposta', { Responder_ok: ['Succeeded'] }, {
      Atividade_mudar: atividade('Palavra-passe mudada pelo próprio', `@{${QUEM}?['${c('utilizadorid')}']}`, '', `${QUEM}?['${c('utilizadorid')}']`, {}),
      Avisar_mudanca_propria: enviarEmail('mudanca_propria', `@{${QUEM}?['${c('email')}']}`, 'DACEventReq: a tua palavra-passe mudou', '<p>A palavra-passe da tua conta na app DACEventReq foi mudada em «A minha conta». Se não foste tu, fala de imediato com a GesEventos.</p>', { Atividade_mudar: ['Succeeded', 'Failed'] }),
      }),
    }),
    ...erroTecnico('Não foi possível confirmar a mudança: o servidor ou o serviço de verificação não respondeu. Experimenta entrar com a palavra-passe nova e, se não der, tenta de novo dentro de momentos.'),
  },
};

// 11 · Criar ou atualizar os fluxos e ativá-los -------------------------------------------------------------------------
const FLUXOS = [
  { nome: 'EvReq_Conta_Criar', desc: 'DACEventReq · RF01. Cria a conta Pendente com o resumo PBKDF2 do serviço de hash e avisa os Gestores.', refs: { ...ref('dv'), ...ref('hs'), ...ref('ol') }, def: def(contaCriar, true) },
  { nome: 'EvReq_Sessao_Entrar', desc: 'DACEventReq · RF02. Verifica a palavra-passe no serviço de hash, bloqueia 5 minutos à quinta falha e abre uma sessão de 2 horas.', refs: { ...ref('dv'), ...ref('hs') }, def: def(entrar) },
  { nome: 'EvReq_Sessao_Terminar', desc: 'DACEventReq · RNF15. Termina a sessão (sair).', refs: { ...ref('dv') }, def: def(sair) },
  { nome: 'EvReq_Conta_Decidir', desc: 'DACEventReq · RF19. O Gestor aprova, recusa, bloqueia, desbloqueia ou muda o perfil de uma conta. O perfil vem da sessão.', refs: { ...ref('dv'), ...ref('ol') }, def: def(decidir, true) },
  { nome: 'EvReq_Recuperar_Pedir', desc: 'DACEventReq · RF03. Envia um código de uso único, válido 15 minutos, para recuperar a palavra-passe.', refs: { ...ref('dv'), ...ref('ol') }, def: def(recuperarPedir) },
  { nome: 'EvReq_Recuperar_Definir', desc: 'DACEventReq · RF03. Define a palavra-passe nova com o código e termina as sessões abertas.', refs: { ...ref('dv'), ...ref('hs'), ...ref('ol') }, def: def(recuperarDefinir) },
  { nome: 'EvReq_Conta_MudarPassword', desc: 'DACEventReq · RF03. Quem tem sessão muda a sua palavra-passe, com a atual. Termina as outras sessões.', refs: { ...ref('dv'), ...ref('hs'), ...ref('ol') }, def: def(mudarPassword) },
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
