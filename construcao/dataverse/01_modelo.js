// DACEventReq · Incremento 1 · 01 · Editor, solução e modelo de dados no Dataverse.
//
// Corre na consola do navegador (F12 › Consola), num separador aberto no endereço da organização do ambiente da DAC2627
// (o https://org….crm4.dynamics.com que aparece em make.powerapps.com › Definições › Detalhes da sessão), com a tua sessão.
// Não pede nem guarda palavras-passe, chaves ou testemunhos. É idempotente: o que já existe é saltado, por isso podes
// correr outra vez depois de um erro.
//
// Cria:
//   · o editor GesEventos (prefixo gev), se ainda não existir, e a solução não gerida DACEventReq;
//   · as sete tabelas que não dependem da prova de conceito dos ficheiros: Utilizador, Sessão, Atividade, Cliente,
//     Recurso, Reserva e Linha de reserva, com as escolhas, as chaves alternativas e as relações da secção 6 do plano.
// Ficam para o incremento 2, depois da prova de conceito: Ficheiro, Leitura do pedido e Alerta (os nomes gev_ficheiro,
// gev_leiturapedido e gev_alerta estão ocupados pela solução DACEventReqPoC até ao portão 2).
//
// As colunas de hash, sal, testemunho de sessão e código de recuperação têm segurança de coluna (IsSecured): nenhum perfil
// de segurança de colunas é dado aos utilizadores da app, por isso só os fluxos (que correm com a ligação do dono da solução)
// leem esses valores. A palavra-passe nunca é guardada.

{ // bloco: as declarações ficam só aqui dentro, por isso podes colar os três scripts no mesmo separador sem F5
const SOLUCAO = 'DACEventReq';
const EDITOR = { uniquename: 'GesEventos', friendlyname: 'GesEventos S.A.', customizationprefix: 'gev', customizationoptionvalueprefix: 72727, description: 'Editor das soluções da app DACEventReq (trabalho final de DAC).' };
const PT = 2070; // português (Portugal)
const API = '/api/data/v9.2/';
const log = [];
const H = (solucao) => ({ 'Content-Type': 'application/json; charset=utf-8', 'OData-MaxVersion': '4.0', 'OData-Version': '4.0', Accept: 'application/json', ...(solucao ? { 'MSCRM.SolutionUniqueName': SOLUCAO } : {}) });
const ESPERA = { ms: 15000, vezes: 10 };
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
// Retry-After em segundos ou como data HTTP; null se não vier.
function esperaPedida(r) {
  const v = r.headers?.get?.('Retry-After');
  if (!v) return null;
  const ms = /^\d+$/.test(v.trim()) ? Number(v) * 1000 : Date.parse(v) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}
async function chamar(metodo, p, b, solucao = true) {
  let r, t;
  // O Dataverse só faz uma alteração de metadados de cada vez e responde 429 (0x80071151 «previous [EntityCustomization]
  // running», ou limite de pedidos) enquanto a anterior não acaba. Espera o Retry-After (ou 15 s) e tenta outra vez, até 10 vezes.
  for (let tentativa = 1; ; tentativa++) {
    r = await fetch(API + p, { method: metodo, headers: { ...H(solucao), Prefer: 'return=representation' }, body: b ? JSON.stringify(b) : undefined });
    t = await r.text();
    const ocupado = r.status === 429 || /0x80071151/.test(t);
    if (!ocupado || tentativa >= ESPERA.vezes) break;
    const ms = esperaPedida(r) ?? ESPERA.ms;
    console.log(`Dataverse ocupado (${metodo} ${p.split('?')[0]}), nova tentativa ${tentativa + 1}/${ESPERA.vezes} daqui a ${Math.round(ms / 1000)} s`);
    await pausa(ms);
  }
  // Uma execução anterior pode ter criado tabelas, colunas, relações ou chaves sem chegar a publicar. Os GET de metadados só
  // veem o que está publicado, por isso existe() responde 404 e o POST diz que já existe: isso conta como «já existe».
  // Só para metadados: no fim, verificar() confirma que o que já existia tem a definição pedida nas partes que importam.
  if (!r.ok && metodo === 'POST' && /^(EntityDefinitions|RelationshipDefinitions)/.test(p) && /0x80047013|0x80072551|already exists|já existe|not unique within an entity/i.test(t)) return { jaExiste: true };
  if (!r.ok) throw new Error(`${metodo} ${p} ${r.status} ${t.slice(0, 600)}`);
  return t ? JSON.parse(t) : {};
}
// GET com nova tentativa nos erros passageiros (429 e 5xx); devolve null num 404 ou noutro erro definitivo.
async function lerResposta(p) {
  for (let tentativa = 1; ; tentativa++) {
    const r = await fetch(API + p, { headers: { Accept: 'application/json' } });
    if ((r.status !== 429 && r.status < 500) || tentativa >= ESPERA.vezes) return r;
    await pausa(esperaPedida(r) ?? ESPERA.ms);
  }
}
const ler = (p) => lerResposta(p).then((r) => (r.ok ? r.json() : null));
const existe = (p) => lerResposta(p).then((r) => r.ok);

// 1 · Editor e solução ------------------------------------------------------------------------------------------------
let editor = (await ler(`publishers?$select=publisherid,customizationprefix,customizationoptionvalueprefix&$filter=uniquename eq '${EDITOR.uniquename}'`)).value[0];
if (!editor) {
  editor = await chamar('POST', 'publishers', EDITOR, false);
  log.push('editor criado ' + EDITOR.uniquename);
} else log.push(`editor existe ${EDITOR.uniquename} (prefixo ${editor.customizationprefix})`);
const PFX = editor.customizationprefix; // gev, salvo se o editor já existia com outro prefixo
const OPC = editor.customizationoptionvalueprefix * 10000; // primeiro valor das escolhas deste editor
if (!(await ler(`solutions?$select=solutionid&$filter=uniquename eq '${SOLUCAO}'`)).value.length) {
  await chamar('POST', 'solutions', { uniquename: SOLUCAO, friendlyname: 'DACEventReq', version: '1.0.0.0', description: 'App DACEventReq da GesEventos S.A.: pedidos e reservas de salas e equipamentos.', 'publisherid@odata.bind': `/publishers(${editor.publisherid})` }, false);
  log.push('solução criada ' + SOLUCAO);
} else log.push('solução existe ' + SOLUCAO);

// 2 · Peças das colunas ----------------------------------------------------------------------------------------------
const lbl = (t) => ({ '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: t, LanguageCode: PT }] });
const obrig = (s) => ({ Value: s ? 'ApplicationRequired' : 'None', CanBeChanged: true, ManagedPropertyLogicalName: 'canmodifyrequirementlevelsettings' });
const nome = (n) => `${PFX}_${n}`;
const base = (tipo, n, mostra, o) => ({ '@odata.type': `Microsoft.Dynamics.CRM.${tipo}`, SchemaName: nome(n), DisplayName: lbl(mostra), Description: lbl(o.desc || mostra), RequiredLevel: obrig(o.obrig) });
const texto = (n, mostra, max, o = {}) => ({ ...base('StringAttributeMetadata', n, mostra, o), MaxLength: max, FormatName: { Value: o.formato || 'Text' }, IsSecured: !!o.secured, ...(o.autonumero ? { AutoNumberFormat: o.autonumero } : {}) });
const memo = (n, mostra, max, o = {}) => ({ ...base('MemoAttributeMetadata', n, mostra, o), MaxLength: max, Format: 'TextArea' });
const inteiro = (n, mostra, min, max, o = {}) => ({ ...base('IntegerAttributeMetadata', n, mostra, o), MinValue: min, MaxValue: max, Format: 'None' });
const decimal = (n, mostra, o = {}) => ({ ...base('DecimalAttributeMetadata', n, mostra, o), MinValue: 0, MaxValue: 1000000000, Precision: 2 });
const dataHora = (n, mostra, o = {}) => ({ ...base('DateTimeAttributeMetadata', n, mostra, o), Format: 'DateAndTime', DateTimeBehavior: { Value: 'UserLocal' } });
const simNao = (n, mostra, def, o = {}) => ({ ...base('BooleanAttributeMetadata', n, mostra, o), DefaultValue: def, OptionSet: { TrueOption: { Value: 1, Label: lbl('Sim') }, FalseOption: { Value: 0, Label: lbl('Não') } } });
// Escolha local. Os valores são OPC, OPC + 1, … pela ordem da lista: os fluxos (03_fluxos.js) calculam-nos da mesma forma.
const escolha = (n, mostra, opcoes, def, o = {}) => ({
  ...base('PicklistAttributeMetadata', n, mostra, o), DefaultFormValue: def === undefined ? -1 : OPC + def,
  OptionSet: { '@odata.type': 'Microsoft.Dynamics.CRM.OptionSetMetadata', IsGlobal: false, OptionSetType: 'Picklist', Options: opcoes.map((t, i) => ({ Value: OPC + i, Label: lbl(t) })) },
});

// 3 · Tabelas ---------------------------------------------------------------------------------------------------------
// primaria: a coluna de nome principal (texto). colunas: as restantes. chaves: chaves alternativas [nome, mostra, [colunas]].
const TABELAS = [
  {
    n: 'Utilizador', plural: 'Utilizadores', desc: 'Contas da app DACEventReq. Autenticação própria: só se guarda o resumo PBKDF2 e o sal, nunca a palavra-passe.',
    primaria: texto('Nome', 'Nome', 100, { obrig: true }),
    colunas: [
      texto('Email', 'E-mail', 100, { obrig: true, formato: 'Email', desc: 'E-mail de entrada, em minúsculas (único)' }),
      escolha('Perfil', 'Perfil', ['Cliente', 'Funcionário', 'Gestor'], 0, { obrig: true, desc: 'Cliente: faz pedidos e vê o estado dos seus. Funcionário: reservas, saídas e devoluções. Gestor: valida, gere e administra.' }),
      escolha('EstadoConta', 'Estado da conta', ['Pendente', 'Ativa', 'Recusada', 'Bloqueada'], 0, { obrig: true, desc: 'Uma conta nova fica Pendente até o Gestor a aprovar. Só a Ativa entra.' }),
      texto('ResumoPassword', 'Resumo da palavra-passe', 100, { secured: true, desc: 'PBKDF2-HMAC-SHA256 em Base64, calculado pelo serviço de hash' }),
      texto('SalPassword', 'Sal da palavra-passe', 100, { secured: true, desc: 'Sal aleatório de 16 bytes em Base64' }),
      inteiro('Iteracoes', 'Iterações', 0, 10000000, { desc: 'Iterações PBKDF2 usadas neste resumo (600 000)' }),
      texto('Algoritmo', 'Algoritmo', 30, { desc: 'Algoritmo do resumo (PBKDF2-SHA256)' }),
      inteiro('TentativasFalhadas', 'Tentativas falhadas', 0, 100, { desc: 'Entradas falhadas seguidas. À quinta, a conta bloqueia 5 minutos.' }),
      dataHora('BloqueadoAte', 'Bloqueado até', { desc: 'Fim do bloqueio temporário de 5 minutos' }),
      dataHora('UltimoAcesso', 'Último acesso'),
      texto('CodigoRecuperacao', 'Código de recuperação', 10, { secured: true, desc: 'Código de uso único enviado por e-mail para recuperar a palavra-passe' }),
      dataHora('CodigoExpira', 'Código expira em', { desc: 'Validade do código de recuperação (15 minutos)' }),
      inteiro('CodigoTentativas', 'Tentativas do código', 0, 100, { desc: 'Tentativas erradas com o código atual. À quinta, o código deixa de valer.' }),
      memo('MotivoDecisao', 'Motivo da decisão', 2000, { desc: 'Motivo indicado pelo Gestor ao recusar ou bloquear a conta' }),
    ],
    chaves: [['ChaveEmail', 'E-mail único', ['Email']]],
  },
  {
    n: 'Sessao', plural: 'Sessões', desc: 'Sessões abertas pelo fluxo de entrada. Valem 2 horas (eram 8 até 21/12). O testemunho só é lido pelos fluxos (segurança de coluna).',
    primaria: texto('Nome', 'Nome', 200, { obrig: true }),
    colunas: [
      texto('Testemunho', 'Testemunho', 64, { secured: true, desc: 'Testemunho aleatório de 64 carateres hexadecimais devolvido à app' }),
      dataHora('ExpiraEm', 'Expira em', { obrig: true, desc: 'Oito horas depois da entrada' }),
      dataHora('TerminadaEm', 'Terminada em', { desc: 'Preenchida quando o utilizador sai ou a palavra-passe muda' }),
    ],
  },
  {
    n: 'Atividade', plural: 'Atividades', desc: 'Registo de atividade: quem fez o quê e quando. Só se acrescenta: nenhuma função de segurança pode alterar nem eliminar.',
    primaria: texto('Acao', 'Ação', 100, { obrig: true }),
    colunas: [
      texto('Tabela', 'Tabela', 100),
      texto('Registo', 'Registo', 100, { desc: 'Identificador ou número do registo afetado' }),
      memo('Detalhe', 'Detalhe', 4000),
    ],
  },
  {
    n: 'Cliente', plural: 'Clientes', desc: 'Clientes da GesEventos (internos ou externos). Dados mínimos, pelo RGPD.',
    primaria: texto('Nome', 'Nome', 160, { obrig: true }),
    colunas: [
      texto('NIF', 'NIF', 20, { obrig: true, desc: 'Número de identificação fiscal (único)' }),
      escolha('Tipo', 'Tipo', ['Interno', 'Externo'], 1, { obrig: true }),
      texto('Email', 'E-mail', 100, { formato: 'Email' }),
      texto('Telefone', 'Telefone', 30, { formato: 'Phone' }),
      memo('MoradaFaturacao', 'Morada de faturação', 500),
    ],
    chaves: [['ChaveNIF', 'NIF único', ['NIF']]],
  },
  {
    n: 'Recurso', plural: 'Recursos', desc: 'Salas, equipamentos e consumíveis. O código é o da etiqueta QR (ex.: EQ-0003).',
    primaria: texto('Nome', 'Nome', 160, { obrig: true }),
    colunas: [
      texto('Codigo', 'Código', 20, { obrig: true, desc: 'Código da etiqueta QR (único)' }),
      escolha('Tipo', 'Tipo', ['Sala', 'Equipamento', 'Consumível'], 0, { obrig: true }),
      inteiro('Capacidade', 'Capacidade', 0, 100000, { desc: 'Lugares (salas)' }),
      texto('NumeroSerie', 'N.º de série', 60),
      escolha('Estado', 'Estado do recurso', ['Disponível', 'Em manutenção', 'Inativo'], 0, { obrig: true, desc: 'Nome próprio para não se confundir com a coluna Estado do sistema (statecode)' }),
      decimal('PrecoHora', 'Preço por hora (€)'),
      inteiro('Stock', 'Stock', 0, 1000000, { desc: 'Só nos consumíveis' }),
      texto('ReservaPendente', 'Reserva pendente', 36, { desc: 'Identificador da reserva a acertar no ecrã Saídas' }),
      texto('MovimentoPendente', 'Movimento pendente', 250, { secured: true, desc: 'Movimento de stock a concluir pelo fluxo 09' }),
      inteiro('StockMinimo', 'Stock mínimo', 0, 1000000, { desc: 'Abaixo deste valor o fluxo de reposição avisa o Gestor (RF21)' }),
    ],
    chaves: [['ChaveCodigo', 'Código único', ['Codigo']]],
  },
  {
    n: 'Reserva', plural: 'Reservas', desc: 'Reservas de salas e requisições de equipamento. É o centro do modelo.',
    primaria: texto('Numero', 'Número', 20, { obrig: false, autonumero: 'R-{SEQNUM:4}', desc: 'Número sequencial atribuído pelo Dataverse (R-0001)' }),
    colunas: [
      escolha('TipoPedido', 'Tipo de pedido', ['Reserva de sala', 'Requisição de equipamento'], 0, { obrig: true }),
      escolha('Origem', 'Origem', ['E-mail', 'Telefone', 'Presencial', 'Área do cliente'], undefined, { obrig: true }),
      dataHora('Inicio', 'Início', { obrig: true }),
      dataHora('Fim', 'Fim', { obrig: true }),
      escolha('Estado', 'Estado da reserva', ['Por validar', 'Confirmada', 'Em uso', 'Concluída', 'Faturada', 'Rejeitada', 'Cancelada'], 0, { obrig: true, desc: 'Nome próprio para não se confundir com a coluna Estado do sistema (statecode)' }),
      memo('MotivoRejeicao', 'Motivo da rejeição', 2000),
      decimal('ValorEstimado', 'Valor estimado (€)'),
      memo('Observacoes', 'Observações', 4000),
    ],
  },
  {
    n: 'LinhaReserva', plural: 'Linhas de reserva', desc: 'Recursos de cada reserva, com o intervalo. Base da verificação de conflitos (RF06) e das saídas e devoluções.',
    primaria: texto('Nome', 'Nome', 200, { obrig: true }),
    colunas: [
      dataHora('Inicio', 'Início', { obrig: true }),
      dataHora('Fim', 'Fim', { obrig: true }),
      inteiro('Quantidade', 'Quantidade', 1, 100000, { obrig: true }),
      dataHora('SaidaEm', 'Saída em'),
      dataHora('DevolucaoEm', 'Devolução em'),
      escolha('EstadoEquipamento', 'Estado do equipamento', ['Bom', 'Com danos', 'Em falta']),
    ],
  },
];

const defTabela = (t) => `EntityDefinitions(LogicalName='${nome(t.n).toLowerCase()}')`;
for (const t of TABELAS) {
  const ln = nome(t.n).toLowerCase();
  if (!(await existe(defTabela(t)))) {
    const r = await chamar('POST', 'EntityDefinitions', {
      '@odata.type': 'Microsoft.Dynamics.CRM.EntityMetadata', SchemaName: nome(t.n),
      DisplayName: lbl(t.n === 'Sessao' ? 'Sessão' : t.n === 'LinhaReserva' ? 'Linha de reserva' : t.n), DisplayCollectionName: lbl(t.plural), Description: lbl(t.desc),
      OwnershipType: 'UserOwned', HasActivities: false, HasNotes: false, IsActivity: false,
      PrimaryNameAttribute: t.primaria.SchemaName.toLowerCase(),
      Attributes: [{ ...t.primaria, IsPrimaryName: true }],
    });
    log.push((r.jaExiste ? 'tabela já existia (por publicar) ' : 'tabela criada ') + ln);
  } else log.push('tabela existe ' + ln);
  for (const c of t.colunas) {
    const cl = c.SchemaName.toLowerCase();
    if (await existe(`${defTabela(t)}/Attributes(LogicalName='${cl}')`)) continue;
    const r = await chamar('POST', `${defTabela(t)}/Attributes`, c);
    log.push((r.jaExiste ? '  coluna já existia (por publicar) ' : '  coluna ') + cl);
  }
}

// 4 · Relações 1:N (pesquisas) -----------------------------------------------------------------------------------------
// paternal = eliminar o pai elimina os filhos (só nas linhas de uma reserva). Nas outras, eliminar o pai só limpa a pesquisa.
const relacoes = [];
async function pesquisa(relacao, filha, coluna, mostra, pai, o = {}) {
  const sn = `${PFX}_${relacao}`;
  relacoes.push([sn, !!o.paternal]); // também as que já existiam: a verificação do fim olha para todas
  if (await existe(`RelationshipDefinitions(SchemaName='${sn}')`)) return;
  const r = await chamar('POST', 'RelationshipDefinitions', {
    '@odata.type': 'Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata', SchemaName: sn,
    ReferencedEntity: nome(pai).toLowerCase(), ReferencingEntity: nome(filha).toLowerCase(),
    CascadeConfiguration: o.paternal
      ? { Assign: 'Cascade', Delete: 'Cascade', Merge: 'Cascade', Reparent: 'Cascade', Share: 'Cascade', Unshare: 'Cascade' }
      : { Assign: 'NoCascade', Delete: 'RemoveLink', Merge: 'NoCascade', Reparent: 'NoCascade', Share: 'NoCascade', Unshare: 'NoCascade' },
    Lookup: { '@odata.type': 'Microsoft.Dynamics.CRM.LookupAttributeMetadata', SchemaName: nome(coluna), DisplayName: lbl(mostra), Description: lbl(o.desc || mostra), RequiredLevel: obrig(o.obrig) },
  });
  log.push((r.jaExiste ? 'relação já existia (por publicar) ' : 'relação ') + sn);
}
await pesquisa('Cliente_Utilizador', 'Utilizador', 'Cliente', 'Cliente', 'Cliente', { desc: 'Só no perfil Cliente: o cliente de quem a conta faz pedidos' });
await pesquisa('Utilizador_Sessao', 'Sessao', 'Utilizador', 'Utilizador', 'Utilizador', { obrig: true });
await pesquisa('Utilizador_Atividade', 'Atividade', 'Utilizador', 'Utilizador', 'Utilizador', { desc: 'Quem fez a ação (vazio quando é um visitante, por exemplo a criar conta)' });
await pesquisa('Cliente_Reserva', 'Reserva', 'Cliente', 'Cliente', 'Cliente', { obrig: true });
await pesquisa('Utilizador_Reserva_Registada', 'Reserva', 'RegistadaPor', 'Registada por', 'Utilizador');
await pesquisa('Utilizador_Reserva_Validada', 'Reserva', 'ValidadaPor', 'Validada por', 'Utilizador');
await pesquisa('Reserva_LinhaReserva', 'LinhaReserva', 'Reserva', 'Reserva', 'Reserva', { obrig: true, paternal: true });
await pesquisa('Recurso_LinhaReserva', 'LinhaReserva', 'Recurso', 'Recurso', 'Recurso', { obrig: true });
await pesquisa('Utilizador_LinhaReserva_Saida', 'LinhaReserva', 'SaidaPor', 'Saída por', 'Utilizador');
await pesquisa('Utilizador_LinhaReserva_Devolucao', 'LinhaReserva', 'DevolucaoPor', 'Devolução por', 'Utilizador');

// 5 · Chaves alternativas (criadas no fim: o Dataverse constrói o índice em segundo plano) ------------------------------
for (const t of TABELAS) {
  for (const [k, mostra, cols] of t.chaves || []) {
    const kl = nome(k).toLowerCase();
    if (await existe(`${defTabela(t)}/Keys(LogicalName='${kl}')`)) continue;
    const r = await chamar('POST', `${defTabela(t)}/Keys`, { SchemaName: nome(k), DisplayName: lbl(mostra), KeyAttributes: cols.map((c) => nome(c).toLowerCase()) });
    log.push((r.jaExiste ? 'chave alternativa já existia ' : 'chave alternativa ') + kl);
  }
}

// 6 · Publicar ---------------------------------------------------------------------------------------------------------
await chamar('POST', 'PublishXml', { ParameterXml: `<importexportxml><entities>${TABELAS.map((t) => `<entity>${nome(t.n).toLowerCase()}</entity>`).join('')}</entities></importexportxml>` }, false);
log.push(`publicado · prefixo ${PFX} · primeiro valor das escolhas ${OPC}`);

// 7 · Verificar, já publicado, o que protege dados: o que vinha de uma execução anterior não foi criado agora por este script
const erros = [];
for (const t of TABELAS) {
  for (const c of t.colunas.filter((x) => x.IsSecured)) {
    const a = await ler(`${defTabela(t)}/Attributes(LogicalName='${c.SchemaName.toLowerCase()}')?$select=IsSecured`);
    if (!a?.IsSecured) erros.push(`coluna ${c.SchemaName} sem segurança de coluna`);
  }
  for (const [k, , cols] of t.chaves || []) {
    const ch = await ler(`${defTabela(t)}/Keys(LogicalName='${nome(k).toLowerCase()}')?$select=KeyAttributes,EntityKeyIndexStatus`);
    const esperado = cols.map((c) => nome(c).toLowerCase()).sort().join(',');
    if ((ch?.KeyAttributes || []).slice().sort().join(',') !== esperado) erros.push(`chave ${nome(k)} não é sobre ${esperado}`);
    else if (ch.EntityKeyIndexStatus === 'Failed') erros.push(`chave ${nome(k)} com o índice em Failed (há valores repetidos em ${esperado}?)`);
  }
}
for (const [sn, paternal] of relacoes) {
  const rel = await ler(`RelationshipDefinitions(SchemaName='${sn}')/Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata?$select=CascadeConfiguration`);
  const cc = rel?.CascadeConfiguration || {};
  const quer = paternal ? { Delete: 'Cascade', Share: 'Cascade', Unshare: 'Cascade' } : { Delete: 'RemoveLink', Share: 'NoCascade', Unshare: 'NoCascade' };
  for (const [acao, valor] of Object.entries(quer)) if (cc[acao] !== valor) erros.push(`relação ${sn}: ${acao} ${cc[acao]} em vez de ${valor}`);
}
if (erros.length) throw new Error('Há metadados com uma definição diferente da pedida. Manda esta lista ao Claude antes de continuar:\n' + erros.join('\n'));
log.push('verificado · segurança de coluna, chaves alternativas e cascatas das relações');
console.log(log.join('\n'));
log;
}
