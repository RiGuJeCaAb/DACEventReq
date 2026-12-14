// Corre os scripts da pasta construcao/dataverse contra uma Web API do Dataverse simulada, para apanhar erros de JavaScript
// e verificar o que cada script enviaria, sem tocar em nenhum ambiente. Uso: node construcao/testes/simular.mjs
// Não prova que o Dataverse aceita os pedidos: isso só se vê ao correr no ambiente (guia, passo 2).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const pedidos = [];
const guid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
let contador = 1;

// Respostas mínimas: nada existe ainda, exceto o que os scripts precisam de encontrar já criado por outros (ligações, conector).
function responder(metodo, url, corpo) {
  const u = decodeURIComponent(url);
  const json = (o, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(o), json: async () => o });
  if (metodo === 'GET') {
    if (u.includes('publishers?')) return json({ value: estado.editor ? [estado.editor] : [] });
    if (u.includes('solutions?')) return json({ value: [] });
    if (/EntityDefinitions\(LogicalName='[^']+'\)\?\$select=EntitySetName/.test(u)) return json({ EntitySetName: u.match(/LogicalName='([^']+)'/)[1] + 's' });
    // Verificação final do 01 (já publicado): responde com o que o script pediu ao criar
    if (/\?\$select=(IsSecured|KeyAttributes|CascadeConfiguration)/.test(u)) {
      const k = u.match(/(?:Attributes\(LogicalName|Keys\(LogicalName|SchemaName)='([^']+)'/)[1].toLowerCase();
      if (k === estado.relPartilha) return json({ CascadeConfiguration: { ...estado.meta[k].CascadeConfiguration, Share: 'Cascade' } });
      if (k === estado.inseguro) return json({ ...estado.meta[k], IsSecured: false });
      return estado.meta?.[k] ? json(estado.meta[k]) : json({}, 404);
    }
    if (estado.relPartilha && u === `RelationshipDefinitions(SchemaName='gev_Cliente_Reserva')`) return json({});
    // 04: definição da coluna Estado (Recurso e Reserva), com o nome antigo ou já mudado
    if (/Attributes\(LogicalName='gev_estado'\)\/Microsoft\.Dynamics\.CRM\.PicklistAttributeMetadata$/.test(u)) {
      const tabela = u.match(/EntityDefinitions\(LogicalName='([^']+)'\)/)[1];
      const rotulo = estado.nomesEstado?.[tabela] || 'Estado';
      return json({ '@odata.context': 'x', MetadataId: guid(700), LogicalName: 'gev_estado', DisplayName: { LocalizedLabels: [{ Label: rotulo, LanguageCode: 2070 }], UserLocalizedLabel: { Label: rotulo, LanguageCode: 2070 } } });
    }
    if (u.startsWith('EntityDefinitions(') || u.startsWith('RelationshipDefinitions(')) return json({}, 404);
    if (u.includes('businessunits?')) return json({ value: [{ businessunitid: guid(900) }] });
    if (u.includes('privileges?')) {
      const nomes = [...u.matchAll(/name eq '([^']+)'/g)].map((m) => m[1]);
      return json({ value: nomes.map((name) => ({ name, privilegeid: guid(contador++) })) });
    }
    if (u.includes('roles?')) return json({ value: [] });
    if (u.includes('connectors?')) return json({ value: [{ connectorid: guid(800) }] });
    if (u.includes('connectionreferences?')) return json({ value: u.includes("'dac_") ? [{ connectionid: 'ligacao-de-teste' }] : estado.refsCriadas ? [{ connectionreferenceid: guid(801) }] : [] });
    if (u.includes('environmentvariabledefinitions?')) return json({ value: [] });
    if (u.includes('workflows?')) return json({ value: [] });
    // 05: clientes e recursos de exemplo. Já existiam SL-0003 (e códigos fora da regra), CN-0002 e, numa segunda página, CN-0007.
    if (u.startsWith('gev_clientes?') || u.startsWith('gev_recursos?')) {
      if (u.includes("startswith(gev_codigo,'SL-')")) return json({ value: [{ gev_codigo: 'SL-0003' }, { gev_codigo: 'SL-X' }, { gev_codigo: 'SL-12a' }] });
      if (u.includes("startswith(gev_codigo,'CN-')")) {
        return u.includes('$skiptoken') ? json({ value: [{ gev_codigo: 'CN-0007' }] })
          : json({ value: [{ gev_codigo: 'CN-0002' }], '@odata.nextLink': 'https://org.example.crm4.dynamics.com/api/data/v9.2/gev_recursos?$select=gev_codigo&$filter=startswith(gev_codigo,\'CN-\')&$skiptoken=2' });
      }
      if (u.includes("gev_nome eq 'Sala Tejo'") || u.includes("gev_nif eq 'INT-RH'")) return json({ value: [{ id: 1 }] });
      if (u.includes("gev_nif eq '509812376'") && estado.corrida === 'criado') return json({ value: [{ id: 2 }] });
      return json({ value: [] });
    }
    return json({}, 404);
  }
  // Metadados criados numa execução anterior que não chegou a publicar: o GET dá 404 mas o POST responde que já existe.
  if (metodo === 'POST' && estado.porPublicar?.test(u + ' ' + (corpo?.SchemaName || ''))) return json({ error: { code: '0x80047013', message: `An attribute with the specified name ${corpo.SchemaName} already exists` } }, 400);
  // Dataverse ocupado com outra alteração de metadados: as duas primeiras tentativas desta relação levam 429
  if (metodo === 'POST' && u === 'RelationshipDefinitions' && corpo.SchemaName === estado.ocupado?.nome && estado.ocupado.falta-- > 0) {
    return { ...json({ error: { code: '0x80071151', message: 'Cannot start another [EntityCustomization] because there is a previous [EntityCustomization] running' } }, 429), headers: { get: () => null } };
  }
  if (metodo === 'POST' && corpo?.SchemaName) {
    estado.meta ??= {};
    estado.meta[corpo.SchemaName.toLowerCase()] = { IsSecured: !!corpo.IsSecured, KeyAttributes: corpo.KeyAttributes, CascadeConfiguration: corpo.CascadeConfiguration };
  }
  if (metodo === 'POST' && u === 'publishers') { estado.editor = { publisherid: guid(1), ...corpo }; return json(estado.editor); }
  if (metodo === 'PUT' && /Attributes\(LogicalName='gev_estado'\)$/.test(u)) {
    estado.nomesEstado ??= {};
    estado.nomesEstado[u.match(/EntityDefinitions\(LogicalName='([^']+)'\)/)[1]] = corpo.DisplayName.LocalizedLabels[0].Label;
    return json({});
  }
  // 05: outra execução criou este cliente entre a verificação e o POST (chave NIF duplicada)
  if (metodo === 'POST' && u === 'gev_clientes' && corpo.gev_nif === '509812376') {
    estado.corrida = 'criado';
    return json({ error: { code: '0x80060892', message: 'A record with matching key values already exists.' } }, 412);
  }
  if (metodo === 'POST' && u === 'workflows') return json({ workflowid: guid(contador++) });
  if (metodo === 'POST' && u === 'roles') return json({ roleid: guid(contador++) });
  return json({});
}
const estado = {};
globalThis.fetch = async (url, o = {}) => {
  const u = String(url).replace(/^.*?\/api\/data\/v9\.2\//, '');
  const corpo = o.body ? JSON.parse(o.body) : undefined;
  pedidos.push({ metodo: o.method || 'GET', url: u, corpo, cabecalhos: o.headers });
  return responder(o.method || 'GET', u, corpo);
};
globalThis.console = { ...console, log: () => {} };

async function correr(ficheiro) {
  const codigo = readFileSync(join(raiz, 'dataverse', ficheiro), 'utf8');
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const linhas = codigo.trimEnd().split('\n');
  assert.equal(linhas[linhas.length - 1], '}', ficheiro + ' tem de acabar no fecho do bloco');
  linhas[linhas.length - 2] = 'return ' + linhas[linhas.length - 2]; // o valor da última linha do bloco, como na consola
  return new AsyncFunction(linhas.join('\n'))();
}

// 01 · modelo
const antes1 = pedidos.length;
await correr('01_modelo.js');
const p1 = pedidos.slice(antes1);
const tabelas = p1.filter((p) => p.metodo === 'POST' && p.url === 'EntityDefinitions').map((p) => p.corpo.SchemaName);
assert.deepEqual(tabelas, ['gev_Utilizador', 'gev_Sessao', 'gev_Atividade', 'gev_Cliente', 'gev_Recurso', 'gev_Reserva', 'gev_LinhaReserva']);
const colunas = p1.filter((p) => p.metodo === 'POST' && /\/Attributes$/.test(p.url));
const protegidas = colunas.filter((p) => p.corpo.IsSecured).map((p) => p.corpo.SchemaName).sort();
assert.deepEqual(protegidas, ['gev_CodigoRecuperacao', 'gev_ResumoPassword', 'gev_SalPassword', 'gev_Testemunho']);
assert.equal(p1.filter((p) => p.url === 'RelationshipDefinitions').length, 10);
assert.equal(p1.filter((p) => /\/Keys$/.test(p.url)).length, 3);
for (const p of p1.filter((x) => x.metodo === 'POST' && x.url !== 'publishers' && x.url !== 'solutions' && x.url !== 'PublishXml')) assert.equal(p.cabecalhos['MSCRM.SolutionUniqueName'], 'DACEventReq', p.url);
const perfil = colunas.find((p) => p.corpo.SchemaName === 'gev_Perfil').corpo.OptionSet.Options.map((o) => o.Value);
assert.deepEqual(perfil, [727270000, 727270001, 727270002]);
const numero = p1.find((p) => p.corpo?.SchemaName === 'gev_Reserva').corpo.Attributes[0];
assert.equal(numero.AutoNumberFormat, 'R-{SEQNUM:4}');

// 01 outra vez, com tabelas e colunas já criadas mas por publicar (o erro 0x80047013 de 10/12): não pode parar
estado.porPublicar = /gev_Utilizador|gev_TentativasFalhadas|gev_Cliente_Utilizador/;
const antesR = pedidos.length;
const logR = await correr('01_modelo.js');
estado.porPublicar = null;
assert.ok(logR.includes('tabela já existia (por publicar) gev_utilizador'), logR.join('\n'));
assert.ok(logR.includes('  coluna já existia (por publicar) gev_tentativasfalhadas'));
assert.ok(logR.includes('relação já existia (por publicar) gev_Cliente_Utilizador'));
assert.ok(pedidos.slice(antesR).some((p) => p.url === 'PublishXml'), 'chega a publicar');

// 01 outra vez, com o Dataverse ocupado (429 0x80071151 de 10/12): espera e tenta de novo em vez de parar
estado.ocupado = { nome: 'gev_Utilizador_Sessao', falta: 2 };
const esperaAntes = globalThis.setTimeout;
const esperas = [];
globalThis.setTimeout = (f, ms) => { esperas.push(ms); return esperaAntes(f, 0); };
await correr('01_modelo.js');
globalThis.setTimeout = esperaAntes;
assert.equal(estado.ocupado.falta, -1, 'tentou três vezes');
assert.deepEqual(esperas, [15000, 15000], 'espera 15 s entre tentativas');
assert.equal(pedidos.filter((p) => p.corpo?.SchemaName === 'gev_Utilizador_Sessao').length >= 3, true);

// 01 outra vez, com uma relação já publicada que partilha em cascata: tem de parar mesmo sem a ter criado agora
estado.relPartilha = 'gev_cliente_reserva';
await assert.rejects(correr('01_modelo.js'), /gev_Cliente_Reserva: Share Cascade em vez de NoCascade/);
estado.relPartilha = null;

// 01 outra vez, com uma coluna sensível que ficou sem segurança de coluna: tem de parar e dizer qual
estado.inseguro = 'gev_resumopassword';
await assert.rejects(correr('01_modelo.js'), /gev_ResumoPassword sem segurança de coluna/);
estado.inseguro = null;

// 02 · funções de segurança
const antes2 = pedidos.length;
await correr('02_funcoes_seguranca.js');
const p2 = pedidos.slice(antes2);
const funcoes = p2.filter((p) => p.url === 'roles' && p.metodo === 'POST').map((p) => p.corpo.name);
assert.deepEqual(funcoes, ['DACEventReq Cliente', 'DACEventReq Funcionário', 'DACEventReq Gestor', 'DACEventReq Abrir app']);
const substituicoes = p2.filter((p) => p.url.endsWith('ReplacePrivilegesRole'));
assert.deepEqual(substituicoes.map((p) => p.corpo.Privileges.length), [4, 24, 38, 5]);
for (const s of substituicoes) for (const pr of s.corpo.Privileges) assert.ok(pr.PrivilegeId && ['Basic', 'Global'].includes(pr.Depth));
// Ninguém altera nem elimina a Atividade; ninguém escreve na Sessão
const nomesPedidos = p2.filter((p) => p.url.startsWith('privileges?')).flatMap((p) => [...decodeURIComponent(p.url).matchAll(/name eq '([^']+)'/g)].map((m) => m[1]));
for (const proibido of ['prvWritegev_Atividade', 'prvDeletegev_Atividade', 'prvWritegev_Sessao', 'prvCreategev_Sessao', 'prvDeletegev_Sessao']) assert.ok(!nomesPedidos.includes(proibido), proibido);

// 03 · fluxos
const antes3 = pedidos.length;
const r3 = await correr('03_fluxos.js');
const p3 = pedidos.slice(antes3);
const fluxos = p3.filter((p) => p.url === 'workflows' && p.metodo === 'POST');
assert.deepEqual(fluxos.map((f) => f.corpo.name), ['EvReq_Conta_Criar', 'EvReq_Sessao_Entrar', 'EvReq_Sessao_Terminar', 'EvReq_Conta_Decidir', 'EvReq_Recuperar_Pedir', 'EvReq_Recuperar_Definir', 'EvReq_Conta_MudarPassword']);
assert.equal(p3.filter((p) => p.url === 'connectionreferences' && p.metodo === 'POST').length, 3);
assert.ok(p3.some((p) => p.url === 'AddSolutionComponent' && p.corpo.ComponentType === 372));
assert.equal(r3.log.filter((l) => l.startsWith('ativar')).length, 7);

// 04 · nomes das colunas Estado e fluxos de recursos e clientes
// 04 antes de haver as referências de ligação do 03: para e diz o que correr
const antes4x = pedidos.length;
await assert.rejects(correr('04_recursos_reservas.js'), /corre primeiro o 03_fluxos.js/);
assert.equal(pedidos.slice(antes4x).filter((p) => p.metodo !== 'GET').length, 0, 'sem referências, o 04 não muda nada');
estado.refsCriadas = true;
const antes4 = pedidos.length;
const r4 = await correr('04_recursos_reservas.js');
const p4 = pedidos.slice(antes4);
const puts = p4.filter((p) => p.metodo === 'PUT');
assert.deepEqual(puts.map((p) => p.corpo.DisplayName.LocalizedLabels[0].Label), ['Estado do recurso', 'Estado da reserva']);
for (const p of puts) {
  assert.equal(p.cabecalhos['MSCRM.MergeLabels'], 'true', 'PUT sem MergeLabels apagava os rótulos noutras línguas');
  assert.equal(p.corpo['@odata.type'], 'Microsoft.Dynamics.CRM.PicklistAttributeMetadata');
  assert.ok(!('@odata.context' in p.corpo) && !('OptionSet' in p.corpo));
}
assert.ok(p4.some((p) => p.url === 'PublishXml'));
const fluxos4 = p4.filter((p) => p.url === 'workflows' && p.metodo === 'POST');
assert.deepEqual(fluxos4.map((f) => f.corpo.name), ['EvReq_Recurso_Guardar', 'EvReq_Cliente_Guardar', 'EvReq_Reserva_Criar', 'EvReq_Reserva_Decidir']);
assert.equal(r4.log.filter((l) => l.startsWith('ativar')).length, 4);
// 04 outra vez: os nomes já estão certos, não volta a mudar (publica sempre, por segurança)
const antes4b = pedidos.length;
const r4b = await correr('04_recursos_reservas.js');
assert.equal(pedidos.slice(antes4b).filter((p) => p.metodo === 'PUT').length, 0);
assert.ok(pedidos.slice(antes4b).some((p) => p.url === 'PublishXml'), 'publica sempre');
assert.ok(r4b.log.includes('nome já certo gev_recurso.gev_estado: Estado do recurso'), r4b.log.join('\n'));

// 05 · dados de exemplo
const antes5 = pedidos.length;
const r5 = await correr('05_dados_exemplo.js');
const p5 = pedidos.slice(antes5).filter((p) => p.metodo === 'POST');
const cli5 = p5.filter((p) => p.url === 'gev_clientes');
const rec5 = p5.filter((p) => p.url === 'gev_recursos');
assert.equal(cli5.length, 11, 'o cliente que já existe não se repete');
assert.equal(rec5.length, 29, 'o recurso que já existe não se repete');
assert.deepEqual(cli5.map((p) => p.corpo.gev_nif).sort(), ['504127969', '506398714', '507643186', '509812376', '512745307', '513274650',
  '515682039', '518930246', 'INT-COMERCIAL', 'INT-FINANCEIRA', 'INT-MARKETING'], 'os NIF esperados, sem o INT-RH que já existia');
const cod5 = rec5.map((p) => p.corpo.gev_codigo);
assert.equal(new Set(cod5).size, 29);
const doPrefixo = (px) => cod5.filter((x) => x.startsWith(px));
assert.deepEqual([doPrefixo('SL-')[0], doPrefixo('SL-').at(-1)], ['SL-0004', 'SL-0012'], 'continua depois de SL-0003 e ignora SL-X e SL-12a');
assert.deepEqual([doPrefixo('EQ-')[0], doPrefixo('EQ-').at(-1)], ['EQ-0001', 'EQ-0010'], 'sem códigos EQ começa no 1');
assert.deepEqual([doPrefixo('CN-')[0], doPrefixo('CN-').at(-1)], ['CN-0008', 'CN-0017'], 'lê a segunda página (CN-0007)');
for (const p of cli5) assert.ok(!p.corpo.gev_email || p.corpo.gev_email.endsWith('.example'), 'só e-mails do domínio reservado');
for (const p of rec5) {
  const consumivel = p.corpo.gev_codigo.startsWith('CN-');
  for (const k of ['gev_stock', 'gev_stockminimo']) {
    assert.equal(Number.isInteger(p.corpo[k]), consumivel, `${p.corpo.gev_nome}: ${k} só nos consumíveis`);
    if (!consumivel) assert.equal(p.corpo[k], null);
  }
}
assert.ok(r5.log.includes('recurso já existe: Sala Tejo'));
assert.ok(r5.log.includes('cliente já existe: Recursos Humanos'), 'o INT-RH continua na lista, só não se repete');
assert.ok(r5.log.includes('cliente Aurora Eventos, Lda.: já existe (criado entretanto)'), r5.log.join('\n'));

// Verificações de cada definição
const saida = join(raiz, 'testes', 'saida');
mkdirSync(saida, { recursive: true });
function acoesDe(no, acc = {}) {
  for (const [nome, a] of Object.entries(no || {})) {
    assert.ok(!acc[nome], `ação repetida: ${nome}`);
    acc[nome] = a;
    acoesDe(a.actions, acc);
    if (a.else) acoesDe(a.else.actions, acc);
    if (a.cases) for (const cs of Object.values(a.cases)) acoesDe(cs.actions, acc);
    if (a.default) acoesDe(a.default.actions, acc);
  }
  return acc;
}
for (const f of [...fluxos, ...fluxos4]) {
  const cd = JSON.parse(f.corpo.clientdata);
  writeFileSync(join(saida, f.corpo.name + '.json'), JSON.stringify(cd, null, 2));
  const def = cd.properties.definition;
  const todas = acoesDe(def.actions);
  // runAfter só aponta para irmãs que existem
  const verificarIrmas = (no) => {
    for (const a of Object.values(no || {})) {
      for (const dep of Object.keys(a.runAfter || {})) assert.ok(no[dep], `${f.corpo.name}: runAfter para ${dep} que não é irmã`);
      verificarIrmas(a.actions); if (a.else) verificarIrmas(a.else.actions);
      if (a.cases) for (const cs of Object.values(a.cases)) verificarIrmas(cs.actions);
      if (a.default) verificarIrmas(a.default.actions);
    }
  };
  verificarIrmas(def.actions);
  // Referências a outras ações só para ações que existem
  const texto = JSON.stringify(def);
  for (const m of texto.matchAll(/(?:outputs|body|items)\('([^']+)'\)/g)) assert.ok(todas[m[1]] || m[1] === 'manual', `${f.corpo.name}: referência a ${m[1]}`);
  // Conectores usados têm referência de ligação
  for (const a of Object.values(todas).filter((x) => x.type === 'OpenApiConnection')) assert.ok(cd.properties.connectionReferences[a.inputs.host.connectionName], `${f.corpo.name}: sem referência para ${a.inputs.host.connectionName}`);
  // Tudo o que mexe em palavras-passe, resumos, testemunhos ou códigos está protegido
  for (const [nome, a] of Object.entries(todas)) {
    const s = JSON.stringify(a.inputs || {});
    const sensivel = /resumopassword|salpassword|gev_testemunho'\]|codigorecuperacao'\]|GerarHash|VerificarPassword|triggerBody\(\)\?\['text_(1|2|3)'\]\b/.test(s) && /password|Password|resumo|testemunho|codigo/.test(s);
    if (sensivel && a.type !== 'If' && a.type !== 'Switch' && a.type !== 'Compose') assert.ok(a.runtimeConfiguration?.secureData, `${f.corpo.name}: ${nome} devia ter dados protegidos`);
  }
  assert.ok(def.triggers.manual.runtimeConfiguration.secureData);
  // Todos os Response devolvem o mesmo esquema
  const esquema = fluxos4.includes(f) ? ['resultado', 'mensagem', 'id'] : ['resultado', 'mensagem', 'token', 'nome', 'perfil', 'utilizadorid', 'clienteid', 'expira'];
  for (const a of Object.values(todas).filter((x) => x.type === 'Response')) assert.deepEqual(Object.keys(a.inputs.body), esquema);
}
process.stdout.write(`ok · ${tabelas.length} tabelas, ${colunas.length} colunas, ${funcoes.length} funções, ${fluxos.length + fluxos4.length} fluxos (definições em construcao/testes/saida)\n`);
