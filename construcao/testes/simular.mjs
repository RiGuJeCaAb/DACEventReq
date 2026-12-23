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
    // 08 já corrido antes de haver «Preenchido na app»: a coluna existe com as 5 opções antigas
    if (estado.leituraAntiga && /Attributes\(LogicalName='gev_estadoleitura'\)$/.test(u)) return json({ LogicalName: 'gev_estadoleitura' });
    if (estado.leituraAntiga && /Attributes\(LogicalName='gev_estadoleitura'\)\/Microsoft\.Dynamics\.CRM\.PicklistAttributeMetadata/.test(u)) return json({ OptionSet: { Options: [0, 1, 2, 3, 4].map((i) => ({ Value: estado.leituraAntiga + i })) } });
    if (u.startsWith('EntityDefinitions(') || u.startsWith('RelationshipDefinitions(')) return json({}, 404);
    if (u.includes('businessunits?')) return json({ value: [{ businessunitid: guid(900) }] });
    if (u.includes('privileges?')) {
      const nomes = [...u.matchAll(/name eq '([^']+)'/g)].map((m) => m[1]);
      return json({ value: nomes.filter((n) => !estado.semPrivilegios?.test(n)).map((name) => ({ name, privilegeid: guid(contador++) })) });
    }
    if (u.includes('roles?')) return json({ value: [] });
    if (u.includes('connectors?')) return json({ value: [{ connectorid: guid(800) }] });
    // 08: a referência do SharePoint ainda não existe; a ligação reaproveita-se de outra referência (da prova de conceito)
    if (estado.fase08 && u.includes('connectionreferences?') && u.includes('daceventreqsharepoint')) return json({ value: [] });
    if (estado.fase08 && u.includes('connectionreferences?') && u.includes('daceventreqexcel')) return json({ value: estado.excelMaiusculas ? [{ connectionreferenceid: guid(802), connectionid: 'ligacao-xl', connectionreferencelogicalname: 'gev_DACEventReqExcel' }] : [] });
    if (estado.fase08 && u.includes('connectionreferences?') && u.includes('excelonlinebusiness')) return json({ value: estado.comExcel ? [{ connectionreferencelogicalname: 'gev_excel', connectionid: 'ligacao-xl' }] : [] });
    if (estado.fase08 && u.includes('connectionreferences?') && u.includes('connectorid eq')) return json({ value: estado.semSharePoint ? [] : [{ connectionreferencelogicalname: 'gev_prova_sp', connectionid: 'ligacao-sp' }] });
    if (u.includes('connectionreferences?')) return json({ value: u.includes("'dac_") ? [{ connectionid: 'ligacao-de-teste' }] : estado.refsCriadas ? [{ connectionreferenceid: guid(801) }] : [] });
    // 08: o Site e a Chave vêm da prova de conceito (o Site com valor, a Chave com valor que nunca se lê); o URL não existe
    if (u.includes('environmentvariabledefinitions?')) {
      if (!estado.fase08 && !estado.fase11) return json({ value: [] });
      if (decodeURIComponent(u).includes('defaultvalue ne null')) return json({ value: estado.predefinido && decodeURIComponent(u).includes(estado.predefinido) ? [{ environmentvariabledefinitionid: estado.predefinido }] : [] });
      if (u.includes("'gev_SiteSharePoint'")) return json({ value: [{ environmentvariabledefinitionid: guid(950), displayname: 'Site SharePoint' }] });
      if (u.includes("'gev_BibliotecaModelos'") && estado.comExcel) return json({ value: [{ environmentvariabledefinitionid: guid(952), displayname: 'Biblioteca Modelos (id)' }] });
      if (u.includes("'gev_ChaveServico'")) return json({ value: [{ environmentvariabledefinitionid: guid(951), displayname: 'Chave do serviço' }] });
      return json({ value: [] });
    }
    if (u.includes('environmentvariablevalues?')) {
      if (u.includes(guid(950))) return json({ value: [{ environmentvariablevalueid: guid(960), value: estado.valorSite ?? 'https://contoso.sharepoint.com/sites/GesEventosDACEventReq' }] });
      if (u.includes(guid(951))) return json({ value: [{ environmentvariablevalueid: guid(961) }] });
      if (u.includes(guid(952))) return json({ value: [{ environmentvariablevalueid: guid(962), value: 'b!AbCdEfGhIjKlMnOpQrStUvWxYz_-0123' }] });
      return json({ value: [] });
    }
    if (u.includes('workflows?')) return json({ value: [] });
    // 06: os clientes e recursos do 05 já existem. A Sala Douro está em manutenção (como no ambiente) e a reserva E-05 já existe.
    if (estado.fase06 && u.startsWith('gev_clientes?')) {
      const nif = u.match(/gev_nif eq '([^']+)'/)[1];
      return json({ value: [{ gev_clienteid: guid(2000 + NIFS06.indexOf(nif)), gev_nome: 'Cliente ' + nif }] });
    }
    if (estado.fase06 && u.startsWith('gev_recursos?')) {
      const nome = u.match(/gev_nome eq '((?:[^']|'')+)'/)[1].replace(/''/g, "'");
      const r = RECURSOS06[nome];
      if (!r) return json({ value: [] });
      return json({ value: [{ gev_recursoid: guid(3000 + Object.keys(RECURSOS06).indexOf(nome)), gev_nome: nome, gev_tipo: 727270000 + r[0], gev_estado: 727270000 + r[1], gev_precohora: r[2], gev_stock: r[3] ?? null }] });
    }
    // Linhas que já existiam: o Auditório está reservado (Confirmada) durante meses; a Sala Atlântico tem uma linha Cancelada que não conta
    if (estado.fase06 && u.startsWith('gev_linhareservas?')) {
      const lin = (nome, est) => ({ _gev_recurso_value: guid(3000 + Object.keys(RECURSOS06).indexOf(nome)), gev_inicio: '2000-01-01T00:00:00Z', gev_fim: '2100-01-01T00:00:00Z', gev_Reserva: { gev_estado: 727270000 + est } });
      return json({ value: [lin('Auditório Principal', 1), lin('Sala Atlântico', 6)] });
    }
    if (estado.fase06 && u.startsWith('gev_reservas?')) return json({ value: u.includes("'Exemplo E-05 '") ? [{ gev_reservaid: guid(4999) }] : [] });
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
  // 16/12: o POST da relação leva 429 mas fica criado; a nova tentativa responde que o nome de navegação já existe
  if (metodo === 'POST' && u === 'RelationshipDefinitions' && corpo.SchemaName === estado.criouOcupado?.nome) {
    if (estado.criouOcupado.vez++ === 0) {
      estado.meta ??= {};
      estado.meta[corpo.SchemaName.toLowerCase()] = { CascadeConfiguration: corpo.CascadeConfiguration };
      return { ...json({ error: { code: '0x80072321', message: 'Too many requests' } }, 429), headers: { get: () => '1' } };
    }
    return json({ error: { code: '0x80072551', message: `NavigationPropertyName ${corpo.SchemaName} is not unique within an entity` } }, 400);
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
  if (metodo === 'POST' && u === 'gev_reservas') return json({ gev_reservaid: guid(5000 + contador++), gev_numero: 'R-' + String(contador).padStart(4, '0') });
  if (metodo === 'POST' && u === 'environmentvariabledefinitions') return json({ environmentvariabledefinitionid: guid(970 + contador++), displayname: corpo.displayname });
  if (metodo === 'POST' && u === 'workflows') return json({ workflowid: guid(contador++) });
  if (metodo === 'POST' && u === 'roles') return json({ roleid: guid(contador++) });
  return json({});
}
// 06: [tipo, estado, preço/hora] dos recursos do 05, com a Sala Douro em manutenção (como no ambiente de testes)
const NIFS06 = ['INT-MARKETING', 'INT-RH', 'INT-FINANCEIRA', 'INT-COMERCIAL', '509812376', '513274650', '507643186', '518930246', '504127969', '515682039', '506398714', '512745307'];
const RECURSOS06 = {
  'Auditório Principal': [0, 0, 85], 'Sala Atlântico': [0, 0, 35], 'Sala Douro': [0, 1, 25.5], 'Sala Tejo': [0, 0, 20], 'Sala Mondego': [0, 0, 18],
  'Sala Minho': [0, 0, 15], 'Sala Sado': [0, 0, 12], 'Sala Guadiana': [0, 0, 10], 'Sala de Formação 1': [0, 1, 22], 'Estúdio de Gravação': [0, 0, 45],
  'Projetor laser 6000 lm': [1, 0, 30], 'Ecrã de projeção 3 m': [1, 0, 8], 'Sistema de som 2 kW': [1, 0, 40], 'Kit de 4 microfones sem fios': [1, 0, 15],
  'Câmara de vídeo 4K': [1, 0, 35], 'Portátil de apresentação': [1, 0, 10], 'Videowall 2x2': [1, 1, 60], 'Kit de tradução simultânea': [1, 0, 50],
  'Kit de iluminação de palco': [1, 0, 25], 'Kit de videoconferência': [1, 0, 12],
  'Garrafas de água 33 cl': [2, 0, null, 300], 'Blocos de notas A5': [2, 0, null, 500], 'Canetas com logótipo': [2, 0, null, 1000], 'Crachás em PVC': [2, 0, null, 400],
  'Cordões para crachá': [2, 0, null, 400], 'Pilhas AA': [2, 0, null, 30], 'Marcadores para flipchart': [2, 0, null, 60], 'Blocos de flipchart': [2, 0, null, 40],
  'Copos reutilizáveis': [2, 0, null, 250], 'Fita adesiva de sinalização': [2, 0, null, 12],
};
const estado = {};
globalThis.fetch = async (url, o = {}) => {
  const u = String(url).replace(/^.*?\/api\/data\/v9\.2\//, '');
  const corpo = o.body ? JSON.parse(o.body) : undefined;
  pedidos.push({ metodo: o.method || 'GET', url: u, corpo, cabecalhos: o.headers });
  return responder(o.method || 'GET', u, corpo);
};
globalThis.console = { ...console, log: () => {} };

async function correr(ficheiro, pasta = 'dataverse') {
  const codigo = readFileSync(join(raiz, pasta, ficheiro), 'utf8');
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
assert.deepEqual(protegidas, ['gev_CodigoRecuperacao', 'gev_MovimentoPendente', 'gev_ResumoPassword', 'gev_SalPassword', 'gev_Testemunho']);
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
assert.deepEqual(substituicoes.map((p) => p.corpo.Privileges.length), [6, 26, 40, 7]);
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

// 06 · reservas de exemplo
estado.fase06 = true;
const antes6 = pedidos.length;
const r6 = await correr('06_reservas_exemplo.js');
estado.fase06 = false;
const p6 = pedidos.slice(antes6).filter((p) => p.metodo === 'POST');
const res6 = p6.filter((p) => p.url === 'gev_reservas').map((p) => p.corpo);
const lin6 = p6.filter((p) => p.url === 'gev_linhareservas').map((p) => p.corpo);
assert.equal(res6.length, 47, 'a E-05 já existia e não se repete');
assert.ok(r6.log.some((l) => l.startsWith('reserva já existe: Exemplo E-05')), r6.log.join('\n'));
assert.ok(r6.log.includes('recurso não disponível (fica de fora): Sala Douro'));
const porCliente = {};
for (const r of res6) porCliente[r['gev_Cliente@odata.bind']] = (porCliente[r['gev_Cliente@odata.bind']] || 0) + 1;
assert.equal(Object.keys(porCliente).length, 12, 'todos os clientes têm reservas');
assert.ok(Object.values(porCliente).every((x) => x >= 3 && x <= 4), '3 a 4 por cliente');
const est6 = new Set(res6.map((r) => r.gev_estado));
assert.equal(est6.size, 7, 'todos os estados da reserva aparecem');
for (const r of res6) {
  assert.ok(new Date(r.gev_inicio) < new Date(r.gev_fim));
  assert.equal(!!r.gev_motivorejeicao, r.gev_estado === 727270005, 'motivo só nas rejeitadas');
  assert.match(r.gev_observacoes, /^Exemplo E-\d{2} · /);
}
// Nenhum recurso fica com duas linhas ativas sobrepostas, e o Auditório (ocupado por uma reserva que já existia) nunca entra numa ativa
const ESTADOS_ATIVOS = [727270000, 727270001, 727270002];
const reservaDe = new Map(p6.filter((p) => p.url === 'gev_reservas').map((p, i) => [i, p.corpo]));
let ir = -1;
const linhasAtivas = [];
for (const p of p6) {
  if (p.url === 'gev_reservas') ir++;
  else if (p.url === 'gev_linhareservas' && ESTADOS_ATIVOS.includes(reservaDe.get(ir).gev_estado)) linhasAtivas.push(p.corpo);
}
const audit = `/gev_recursos(${guid(3000)})`;
assert.ok(linhasAtivas.length > 20 && linhasAtivas.every((l) => l['gev_Recurso@odata.bind'] !== audit), 'o Auditório estava ocupado');
assert.ok(linhasAtivas.some((l) => l['gev_Recurso@odata.bind'] === `/gev_recursos(${guid(3001)})`), 'a linha Cancelada não ocupa a Sala Atlântico');
for (const a of linhasAtivas) for (const b of linhasAtivas) {
  if (a === b || a['gev_Recurso@odata.bind'] !== b['gev_Recurso@odata.bind']) continue;
  assert.ok(Date.parse(a.gev_fim) <= Date.parse(b.gev_inicio) || Date.parse(b.gev_fim) <= Date.parse(a.gev_inicio), 'recurso com duas reservas ativas ao mesmo tempo');
}
// As Em uso decorrem agora; nenhuma reserva repete um recurso; consumíveis nunca acima do stock (a fita tem 12)
const agora = Date.now();
for (const r of res6.filter((x) => x.gev_estado === 727270002)) assert.ok(Date.parse(r.gev_inicio) <= agora && agora < Date.parse(r.gev_fim), 'Em uso fora do horário');
ir = -1; const porReserva = [];
for (const p of p6) { if (p.url === 'gev_reservas') porReserva[++ir] = []; else if (p.url === 'gev_linhareservas') porReserva[ir].push(p.corpo['gev_Recurso@odata.bind']); }
assert.ok(porReserva.every((l) => new Set(l).size === l.length), 'recurso repetido na mesma reserva');
for (const l of lin6.filter((x) => x.gev_nome.startsWith('Fita adesiva'))) assert.ok(l.gev_quantidade <= 12, 'acima do stock');
// Linhas: só recursos disponíveis, com o intervalo da reserva, e valor estimado = horas × preço das salas e equipamentos
const fora = ['Sala Douro', 'Sala de Formação 1', 'Videowall 2x2'].map((n) => `/gev_recursos(${guid(3000 + Object.keys(RECURSOS06).indexOf(n))})`);
assert.ok(lin6.every((l) => !fora.includes(l['gev_Recurso@odata.bind'])), 'nenhuma linha com recursos em manutenção');
assert.ok(lin6.length >= res6.length * 2 - 12);
for (const l of lin6) {
  assert.ok(Number.isInteger(l.gev_quantidade) && l.gev_quantidade >= 1);
  assert.match(l['gev_Reserva@odata.bind'], /^\/gev_reservas\(/);
}
assert.ok(res6.every((r) => typeof r.gev_valorestimado === 'number' && r.gev_valorestimado > 0));
assert.ok(res6.some((r) => r.gev_tipopedido === 727270001), 'há requisições só de equipamento');
const tiposPorCliente = {};
for (const r of res6) (tiposPorCliente[r['gev_Cliente@odata.bind']] ??= new Set()).add(r.gev_tipopedido);
assert.ok(Object.values(tiposPorCliente).every((t) => t.size === 2), 'cada cliente tem reservas de sala e requisições de equipamento');

// 02 outra vez, antes de o 08 criar as tabelas dos pedidos: deixa-as de fora e diz para o correr outra vez
estado.semPrivilegios = /PedidoCliente|FicheiroPedido/;
const antes2b = pedidos.length;
const r2b = await correr('02_funcoes_seguranca.js');
estado.semPrivilegios = null;
assert.deepEqual(pedidos.slice(antes2b).filter((p) => p.url.endsWith('ReplacePrivilegesRole')).map((p) => p.corpo.Privileges.length), [4, 24, 38, 5]);
assert.ok(r2b.some((l) => l.includes('corre o 02 outra vez depois do 08')), r2b.join('\n'));

// 07 · site SharePoint (corre numa página do SharePoint, com outra API simulada)
const fetchDataverse = globalThis.fetch;
function correrSP(sp) {
  const pedidosSP = [];
  globalThis.location = { hostname: sp.anfitriao || 'contoso.sharepoint.com', origin: 'https://' + (sp.anfitriao || 'contoso.sharepoint.com') };
  globalThis.fetch = async (url, o = {}) => {
    const u = decodeURIComponent(String(url)).replace('https://contoso.sharepoint.com', '');
    const metodo = o.method || 'GET';
    const corpo = typeof o.body === 'string' ? JSON.parse(o.body) : o.body;
    pedidosSP.push({ metodo, url: u, corpo, cabecalhos: o.headers });
    const r = (obj, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(obj) });
    if (u.endsWith('/_api/contextinfo')) return r({ FormDigestValue: 'resumo-de-teste' });
    if (u.startsWith('/_api/SPSiteManager/status')) return r({ SiteStatus: sp.estados.length > 1 ? sp.estados.shift() : sp.estados[0] });
    if (u === '/_api/SPSiteManager/create') return r({ SiteStatus: 1 });
    if (u.startsWith('/sites/GesEventosDACEventReq/_api/web?')) return r({ Title: 'GesEventos DACEventReq' });
    const titulo = u.match(/GetByTitle\('(\w+)'\)/)?.[1];
    if (titulo) return sp.biblioteca && (titulo === 'Pedidos' || sp.modelos) ? r({ Id: 'x', BaseTemplate: sp.biblioteca, RootFolder: { ServerRelativeUrl: '/sites/GesEventosDACEventReq/' + titulo } }) : r({}, 404);
    if (u.endsWith('/_api/web/lists') && metodo === 'POST') return r({ d: { Id: 'nova-' + corpo.Title } });
    const nova = u.match(/lists\(guid'nova-(\w+)'\)\/RootFolder/)?.[1];
    if (nova) return r({ ServerRelativeUrl: '/sites/GesEventosDACEventReq/' + nova });
    if (u.includes('/Files/AddUsingPath(') && metodo === 'POST') return r({});
    if (u.includes('GetFolderByServerRelativePath')) return sp.pastas ? r({ Exists: true }) : r({ error: 'File Not Found' }, 404);
    if (u.endsWith('/_api/web/folders') && metodo === 'POST') return r({});
    if (u.startsWith('/sites/GesEventosDACEventReq/_api/v2.0/drives')) return r({ value: [{ id: 'b!pedidos', name: 'Pedidos' }, { id: 'b!modelos', name: 'Modelos' }] });
    return r({ error: 'não simulado ' + u }, 500);
  };
  globalThis.setTimeout = (f) => esperaAntes(f, 0);
  return correr('07_site_pedidos.js', 'sharepoint').finally(() => { globalThis.fetch = fetchDataverse; globalThis.setTimeout = esperaAntes; delete globalThis.location; }).then((log) => ({ log, pedidosSP }));
}
// Nada existe: cria o site (que demora), a biblioteca e as quatro pastas, sempre com o resumo do formulário
const s7 = await correrSP({ estados: [0, 1, 1, 2] });
const escritas7 = s7.pedidosSP.filter((p) => p.metodo === 'POST' && !p.url.endsWith('contextinfo'));
const MODELOS7 = ['xlsx', 'docx', 'odt', 'pdf'].map((e) => 'Ficha_pedido_GesEventos.' + e);
assert.deepEqual(escritas7.map((p) => p.url.replace('/sites/GesEventosDACEventReq', '').replace(/AddUsingPath\(decodedurl='([^']+)'.*$/, '$1')), ['/_api/SPSiteManager/create', '/_api/web/lists', '/_api/web/folders', '/_api/web/folders', '/_api/web/folders', '/_api/web/folders', '/_api/web/lists',
  ...MODELOS7.map((n) => `/_api/web/GetFolderByServerRelativePath(decodedurl='/sites/GesEventosDACEventReq/Modelos')/Files/${n}`)]);
assert.deepEqual(escritas7.filter((p) => p.url.endsWith('/_api/web/lists')).map((p) => p.corpo.Title), ['Pedidos', 'Modelos']);
// As fichas enviadas são byte a byte as do repositório
for (const [i, n] of MODELOS7.entries()) assert.deepEqual(Buffer.from(escritas7[7 + i].corpo), readFileSync(new URL('../sharepoint/modelos/' + n, import.meta.url)), n);
for (const p of escritas7) assert.equal(p.cabecalhos['X-RequestDigest'], 'resumo-de-teste');
const pedidoSite = escritas7[0].corpo.request;
assert.equal(pedidoSite.Url, 'https://contoso.sharepoint.com/sites/GesEventosDACEventReq');
assert.equal(pedidoSite.WebTemplate, 'SITEPAGEPUBLISHING#0');
assert.equal(pedidoSite.Lcid, 2070);
assert.equal(escritas7[1].corpo.BaseTemplate, 101);
assert.deepEqual(escritas7.slice(2, 6).map((p) => p.corpo.ServerRelativeUrl.split('/').pop()), ['01-Recebidos', '02-EmValidacao', '03-Confirmados', '09-Rejeitados']);
assert.equal(s7.log.at(-1), 'https://contoso.sharepoint.com/sites/GesEventosDACEventReq');
assert.ok(s7.log.includes('b!modelos'), 'o 07 mostra o identificador da biblioteca Modelos');
// Tudo já existe (a prova de conceito): só volta a gravar as 4 fichas, por cima, para ficarem iguais às do repositório
const s7b = await correrSP({ estados: [2], biblioteca: 101, pastas: true, modelos: true });
assert.deepEqual(s7b.pedidosSP.filter((p) => p.metodo === 'POST' && !p.url.endsWith('contextinfo')).map((p) => /overwrite=true/.test(p.url)), [true, true, true, true]);
assert.ok(s7b.log.includes('biblioteca já existe /sites/GesEventosDACEventReq/Pedidos'));
// Uma lista Pedidos que não é biblioteca, o site que não fica pronto e o sítio errado param com uma explicação
await assert.rejects(correrSP({ estados: [2], biblioteca: 100 }), /não é uma biblioteca de documentos/);
await assert.rejects(correrSP({ estados: [1] }), /não ficou pronto ao fim de 5 minutos/);
await assert.rejects(correrSP({ estados: [2], anfitriao: 'contoso-admin.sharepoint.com' }), /Abre primeiro uma página do SharePoint/);

// 08 · pedidos do cliente
estado.fase08 = true;
// Sem nenhuma ligação ao SharePoint: para antes de mudar o que quer que seja e diz como a criar
estado.semSharePoint = true;
const antes8x = pedidos.length;
await assert.rejects(correr('08_pedidos_cliente.js'), /Referência de ligação/);
assert.equal(pedidos.slice(antes8x).filter((p) => p.metodo !== 'GET').length, 0);
estado.semSharePoint = false;
const antes8 = pedidos.length;
estado.criouOcupado = { nome: 'gev_Cliente_PedidoCliente', vez: 0 };
const r8 = await correr('08_pedidos_cliente.js');
assert.equal(estado.criouOcupado.vez, 2, 'a relação criada com 429 foi tentada outra vez');
assert.ok(r8.log.includes('relação já existia (por publicar) gev_Cliente_PedidoCliente'), r8.log.join('\n'));
estado.criouOcupado = undefined;
const p8 = pedidos.slice(antes8);
assert.deepEqual(p8.filter((p) => p.metodo === 'POST' && p.url === 'EntityDefinitions').map((p) => p.corpo.SchemaName), ['gev_PedidoCliente', 'gev_FicheiroPedido']);
assert.equal(p8.find((p) => p.corpo?.SchemaName === 'gev_PedidoCliente').corpo.Attributes[0].AutoNumberFormat, 'P-{SEQNUM:4}');
assert.deepEqual(p8.filter((p) => p.url === 'RelationshipDefinitions').map((p) => p.corpo.SchemaName), ['gev_Cliente_PedidoCliente', 'gev_Cliente_PedidoCliente', 'gev_Utilizador_PedidoCliente_Enviado', 'gev_Reserva_PedidoCliente', 'gev_PedidoCliente_FicheiroPedido']);
for (const p of p8.filter((x) => x.metodo === 'POST' && x.url !== 'PublishXml')) assert.equal(p.cabecalhos['MSCRM.SolutionUniqueName'], 'DACEventReq', p.url);
const refSP = p8.find((p) => p.metodo === 'POST' && p.url === 'connectionreferences');
assert.equal(refSP.corpo.connectionreferencelogicalname, 'gev_daceventreqsharepoint');
assert.equal(refSP.corpo.connectionid, 'ligacao-sp');
// Variáveis: cria só a que falta, junta à solução as da prova de conceito e nunca lê o valor da chave
assert.deepEqual(p8.filter((p) => p.metodo === 'POST' && p.url === 'environmentvariabledefinitions').map((p) => [p.corpo.schemaname, p.corpo.type]), [['gev_UrlServicoLeitura', 100000000], ['gev_BibliotecaModelos', 100000000]]);
assert.deepEqual(p8.filter((p) => p.url === 'AddSolutionComponent').map((p) => [p.corpo.ComponentId, p.corpo.ComponentType]), [[guid(950), 380], [guid(951), 380]]);
const leituraChave = p8.find((p) => p.url.includes('environmentvariablevalues?') && decodeURIComponent(p.url).includes(guid(951)));
assert.ok(!/select=[^&]*value\b(?!id)/.test(decodeURIComponent(leituraChave.url).replace('environmentvariablevalueid', '')), 'o valor da chave não se lê');
assert.ok(r8.avisos.some((a) => a.includes('gev_UrlServicoLeitura')), r8.avisos.join('\n'));
assert.ok(!r8.avisos.some((a) => a.includes('gev_SiteSharePoint') || a.includes('gev_ChaveServico')), r8.avisos.join('\n'));
const fluxos8 = p8.filter((p) => p.url === 'workflows' && p.metodo === 'POST');
assert.deepEqual(fluxos8.map((f) => f.corpo.name), ['EvReq_Pedido_Enviar', 'EvReq_Pedido_Preencher', 'EvReq_Pedido_Modelos', 'EvReq_Pedido_Decidir']);
assert.deepEqual(r8.log.filter((l) => l.startsWith('ativar')), ['Enviar', 'Preencher', 'Modelos', 'Decidir'].map((n) => `ativar EvReq_Pedido_${n} adiado: faltam valores (gev_UrlServicoLeitura)`));
assert.ok(!p8.some((p) => p.metodo === 'PATCH' && p.corpo?.statecode === 1), 'sem valores não se liga o fluxo');
// Um valor do site que não é um endereço https sem / no fim dá aviso
estado.valorSite = 'https://contoso.sharepoint.com/sites/GesEventosDACEventReq/';
const r8b = await correr('08_pedidos_cliente.js');
estado.valorSite = undefined;
assert.ok(r8b.avisos.some((a) => a.includes('sem / no fim')), r8b.avisos.join('\n'));
// Um valor posto em «Valor predefinido» (vai na exportação) conta como valor mas dá aviso para o passar a Valor atual
estado.predefinido = guid(951);
const r8c = await correr('08_pedidos_cliente.js');
estado.predefinido = undefined;
assert.ok(r8c.avisos.some((a) => a.includes('Valor predefinido') && a.includes('Chave')), r8c.avisos.join('\n'));
// Coluna do estado da leitura de uma execução anterior: acrescenta só «Preenchido na app», com o valor seguinte
const opcLeitura = p8.find((p) => p.corpo?.SchemaName === 'gev_EstadoLeitura').corpo.OptionSet.Options;
assert.deepEqual(opcLeitura.map((o) => o.Label.LocalizedLabels[0].Label).at(-1), 'Preenchido na app');
estado.leituraAntiga = opcLeitura[0].Value;
const antes8d = pedidos.length;
await correr('08_pedidos_cliente.js');
estado.leituraAntiga = undefined;
const inseridas = pedidos.slice(antes8d).filter((p) => p.url === 'InsertOptionValue');
// Sem ligação ao Excel o fluxo da lista de recursos fica de fora, com aviso; com ela, entra com a referência nova
assert.ok(r8.avisos.some((a) => a.includes('Excel Online (Business)')), r8.avisos.join('\n'));
estado.comExcel = true;
const antes8e = pedidos.length;
const r8e = await correr('08_pedidos_cliente.js');
estado.comExcel = false;
const p8e = pedidos.slice(antes8e);
assert.ok(!r8e.avisos.some((a) => a.includes('Excel Online (Business)')), r8e.avisos.join('\n'));
assert.deepEqual(p8e.filter((p) => p.metodo === 'POST' && p.url === 'connectionreferences').map((p) => [p.corpo.connectionreferencelogicalname, p.corpo.connectionid]).at(-1), ['gev_daceventreqexcel', 'ligacao-xl']);
const fluxoXl = p8e.find((p) => p.url === 'workflows' && p.metodo === 'POST' && p.corpo.name === 'EvReq_Modelos_Recursos');
assert.ok(fluxoXl, 'fluxo da lista de recursos criado');
fluxos8.push(fluxoXl);
// Referência criada à mão com maiúsculas: o fluxo usa o nome exato que está no Dataverse (o Power Automate distingue)
estado.excelMaiusculas = true; estado.comExcel = true;
const antes8f = pedidos.length;
await correr('08_pedidos_cliente.js');
estado.excelMaiusculas = false; estado.comExcel = false;
const fluxoXlM = pedidos.slice(antes8f).find((p) => p.url === 'workflows' && p.metodo === 'POST' && p.corpo.name === 'EvReq_Modelos_Recursos');
assert.equal(JSON.parse(fluxoXlM.corpo.clientdata).properties.connectionReferences.shared_excelonlinebusiness.connection.connectionReferenceLogicalName, 'gev_DACEventReqExcel');
assert.deepEqual(inseridas.map((p) => [p.corpo.AttributeLogicalName, p.corpo.Value, p.corpo.Label.LocalizedLabels[0].Label]), [['gev_estadoleitura', opcLeitura[0].Value + 5, 'Preenchido na app']]);
estado.fase08 = false;

// 09 · saídas e devoluções: só o fluxo, sem mexer no modelo
const antes9 = pedidos.length;
const r9 = await correr('09_saidas_devolucoes.js');
const p9 = pedidos.slice(antes9);
assert.ok(!p9.some((p) => p.metodo !== 'GET' && /^(EntityDefinitions|RelationshipDefinitions)/.test(p.url)), 'o 09 não mexe no modelo');
const fluxos9 = p9.filter((p) => p.url === 'workflows' && p.metodo === 'POST');
assert.deepEqual(fluxos9.map((f) => f.corpo.name), ['EvReq_Saida_Registar']);
assert.equal(r9.log.filter((l) => l.startsWith('ativar')).length, 1);
// a ativação pede o estado Ativado (statecode 1, statuscode 2) e a resposta tem de ser 2xx
const ativar9 = p9.filter((p) => p.metodo === 'PATCH' && /^workflows\(/.test(p.url) && p.corpo?.statecode === 1);
assert.equal(ativar9.length, 1);
assert.deepEqual(ativar9[0].corpo, { statecode: 1, statuscode: 2 });
assert.match(r9.log.find((l) => l.startsWith('ativar')), /^ativar EvReq_Saida_Registar 2\d\d$/);

// 10 · alertas e reposição de stock: só fluxos, sem mexer no modelo
const antes10 = pedidos.length;
const r10 = await correr('10_alertas_stock.js');
const p10 = pedidos.slice(antes10);
assert.ok(!p10.some((p) => p.metodo !== 'GET' && /^(EntityDefinitions|RelationshipDefinitions)/.test(p.url)), 'o 10 não mexe no modelo');
const fluxos10 = p10.filter((p) => p.url === 'workflows' && p.metodo === 'POST');
assert.deepEqual(fluxos10.map((f) => f.corpo.name), ['EvReq_Stock_Repor', 'EvReq_Stock_Aviso', 'EvReq_Alertas_Resumo']);
assert.equal(r10.log.filter((l) => l.startsWith('ativar')).length, 3);

// 11 · estatísticas: só o fluxo da exportação, sem mexer no modelo
const antes11 = pedidos.length;
estado.fase11 = true; // a variável Site SharePoint e a referência do SharePoint já existem (08)
const r11 = await correr('11_estatisticas.js');
estado.fase11 = false;
const p11 = pedidos.slice(antes11);
assert.ok(!p11.some((p) => p.metodo !== 'GET' && /^(EntityDefinitions|RelationshipDefinitions|environmentvariable)/.test(p.url)), 'o 11 não mexe no modelo nem nas variáveis');
const fluxos11 = p11.filter((p) => p.url === 'workflows' && p.metodo === 'POST');
assert.deepEqual(fluxos11.map((f) => f.corpo.name), ['EvReq_Estatisticas_Exportar']);
assert.equal(r11.log.filter((l) => l.startsWith('ativar')).length, 1);

// 12 · requisição e fatura: colunas novas, referência do OneDrive e dois fluxos
const antes12 = pedidos.length;
estado.fase11 = true;
const r12 = await correr('12_requisicao_fatura.js');
estado.fase11 = false;
const p12 = pedidos.slice(antes12);
const colunas12 = p12.filter((p) => p.metodo === 'POST' && /\/Attributes$/.test(p.url)).map((p) => p.corpo.SchemaName);
assert.deepEqual(colunas12, ['gev_EstadoFatura', 'gev_FaturaSubtotal', 'gev_FaturaIva', 'gev_FaturaTotal', 'gev_FaturaPdf', 'gev_FaturaCsv', 'gev_RequisicaoPdf', 'gev_FaturaEmitidaEm', 'gev_PrecoUnidade', 'gev_QuantidadeDevolvida']);
assert.deepEqual(p12.filter((p) => p.metodo === 'POST' && p.url === 'RelationshipDefinitions').map((p) => p.corpo.Lookup.SchemaName), ['gev_FaturaPreparadaPor', 'gev_FaturaEmitidaPor']);
assert.ok(p12.some((p) => p.url === 'PublishXml'), 'o 12 publica as colunas');
const ef12 = p12.find((p) => p.corpo?.SchemaName === 'gev_EstadoFatura').corpo.OptionSet.Options.map((o) => o.Value);
assert.deepEqual(ef12, [727270000, 727270001]);
const fluxos12 = p12.filter((p) => p.url === 'workflows' && p.metodo === 'POST');
assert.deepEqual(fluxos12.map((f) => f.corpo.name), ['EvReq_Requisicao_Emitir', 'EvReq_Fatura_Preparar']);
assert.equal(r12.log.filter((l) => /^ativar .* 2\d\d$/.test(l)).length, 2);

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
for (const f of [...fluxos, ...fluxos4, ...fluxos8, ...fluxos9, ...fluxos10, ...fluxos11, ...fluxos12]) {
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
  if (def.triggers.manual) assert.ok(def.triggers.manual.runtimeConfiguration.secureData);
  // Todos os Response devolvem o mesmo esquema
  const sessao = ['resultado', 'mensagem', 'token', 'nome', 'perfil', 'utilizadorid', 'clienteid', 'expira'];
  const esquema = fluxos4.includes(f) || fluxos8.includes(f) || fluxos9.includes(f) || fluxos10.includes(f) || fluxos11.includes(f) || fluxos12.includes(f) ? ['resultado', 'mensagem', 'id'] : f.corpo.name === 'EvReq_Sessao_Entrar' ? [...sessao, 'falha', 'bloqueadoate'] : sessao;
  for (const a of Object.values(todas).filter((x) => x.type === 'Response')) assert.deepEqual(Object.keys(a.inputs.body), esquema);
}
// EvReq_Sessao_Entrar: bloqueio de 5 minutos, a app recebe a hora do fim e o tipo de falha
{
  const def = JSON.parse(fluxos.find((f) => f.corpo.name === 'EvReq_Sessao_Entrar').corpo.clientdata).properties.definition;
  const texto = JSON.stringify(def);
  assert.ok(!/addMinutes\(utcNow\(\),15/.test(texto), 'o bloqueio passou a 5 minutos');
  assert.ok(texto.includes("addMinutes(utcNow(),5,'yyyy-MM-ddTHH:mm:ssZ')"));
  const respostas = [];
  const juntar = (acoes) => { for (const a of Object.values(acoes || {})) { if (a.type === 'Response') respostas.push(a.inputs.body); juntar(a.actions); juntar(a.else?.actions); for (const k of Object.values(a.cases || {})) juntar(k.actions); juntar(a.default?.actions); } };
  juntar(def.actions);
  assert.deepEqual(respostas.map((b) => b.falha).sort(), ['', '', '', '', '', 'bloqueado', 'bloqueado', 'credenciais', 'credenciais'].sort());
  assert.ok(respostas.filter((b) => b.falha === 'bloqueado').every((b) => b.bloqueadoate.startsWith('@{')), 'o bloqueio leva a hora do fim');
  const mudar = JSON.stringify(JSON.parse(fluxos.find((f) => f.corpo.name === 'EvReq_Conta_MudarPassword').corpo.clientdata).properties.definition);
  assert.ok(mudar.includes('addMinutes(utcNow(),5)') && !mudar.includes('addMinutes(utcNow(),15)'));
}
// EvReq_Pedido_Enviar: variáveis de ambiente como parâmetros, entradas protegidas, nenhum endereço nem chave escritos à mão
{
  const cd = JSON.parse(fluxos8[0].corpo.clientdata);
  const d = cd.properties.definition;
  const todas = acoesDe(d.actions);
  const params = { site: 'Site SharePoint (gev_SiteSharePoint)', url: 'URL do serviço de leitura (gev_UrlServicoLeitura)', chave: 'Chave do serviço (gev_ChaveServico)' };
  for (const [k, n] of Object.entries(params)) assert.equal(d.parameters[n]?.metadata?.schemaName, n.match(/\((\w+)\)/)[1], k);
  const texto = JSON.stringify(d);
  for (const m of texto.matchAll(/parameters\('([^']+)'\)/g)) assert.ok(d.parameters[m[1]], 'parâmetro não declarado: ' + m[1]);
  assert.ok(!/https:\/\/[a-z0-9-]+\.sharepoint\.com|azurewebsites|x-api-key":"[^@]/.test(texto), 'endereço ou chave escritos no fluxo');
  assert.deepEqual(Object.keys(cd.properties.connectionReferences).sort(), ['shared_commondataserviceforapps', 'shared_sharepointonline']);
  assert.equal(todas.Ler_ficha.type, 'Http');
  for (const n of ['Ler_ficha', 'Gravar_sharepoint', 'Ler_sessao']) assert.ok(todas[n].runtimeConfiguration?.secureData?.properties.includes('inputs'), n + ' sem entradas protegidas');
  assert.equal(todas.Gravar_sharepoint.inputs.host.operationId, 'CreateFile');
  assert.match(todas.Gravar_sharepoint.inputs.parameters.folderPath, /^@\{concat\('\/Pedidos\/01-Recebidos\//);
  assert.equal(d.triggers.manual.inputs.schema.properties.file['x-ms-content-hint'], 'FILE');
  // A leitura só começa depois de responder à app, e um registo falhado apaga o ficheiro do SharePoint
  assert.deepEqual(d.actions.Tentar.actions.Depois_enviado.runAfter, { Responder_ok: ['Succeeded'] });
  assert.deepEqual(todas.Desfazer.runAfter, { Registar: ['Failed', 'TimedOut'] });
  assert.equal(todas.Apagar_ficheiro_sp.inputs.host.operationId, 'DeleteFile');
  // Nome no SharePoint com fragmento único, createArray() sem argumentos não existe, e o serviço só se chama por https://
  assert.match(todas.Gravar_sharepoint.inputs.parameters.name, /variables\('unico'\)/);
  assert.ok(JSON.stringify(todas.Criar_ficheiro).includes("variables('unico')"), 'o registo guarda o mesmo nome do SharePoint');
  assert.ok(!texto.includes('createArray()'), 'createArray() sem argumentos');
  assert.match(JSON.stringify(todas.Servico_configurado.expression), /startsWith\(toLower\(trim/);
  // Os casos do Validar recusam com uma mensagem e terminam
  assert.deepEqual(Object.keys(todas.Validar.cases), ['papel', 'pedido', 'nome', 'nome_longo', 'tipo', 'vazio', 'grande']);
  assert.match(todas.Validar.expression, /greater\(sub\(div\(mul\(length\(.*20000000\)/);
}
// EvReq_Modelos_Recursos: gatilho Dataverse no recurso, uma execução de cada vez, nunca esvazia a tabela da ficha
{
  const cd = JSON.parse(fluxos8.find((f) => f.corpo.name === 'EvReq_Modelos_Recursos').corpo.clientdata);
  const d = cd.properties.definition;
  const todas = acoesDe(d.actions);
  const g = d.triggers.Ao_mudar_recurso;
  assert.equal(g.type, 'OpenApiConnectionWebhook');
  assert.equal(g.inputs.host.operationId, 'SubscribeWebhookTrigger');
  assert.equal(g.inputs.parameters['subscriptionRequest/entityname'], 'gev_recurso');
  assert.equal(g.inputs.parameters['subscriptionRequest/message'], 7);
  assert.equal(g.runtimeConfiguration.concurrency.runs, 1);
  assert.deepEqual(Object.keys(cd.properties.connectionReferences).sort(), ['shared_commondataserviceforapps', 'shared_excelonlinebusiness', 'shared_sharepointonline']);
  const texto = JSON.stringify(d);
  assert.ok(!/https:\/\/[a-z0-9-]+\.sharepoint\.com|b![A-Za-z0-9_-]{10}/.test(texto), 'endereço ou biblioteca escritos no fluxo');
  for (const n of ['Ler_linhas', 'Acrescentar_linha', 'Apagar_linha']) {
    assert.equal(todas[n].inputs.host.connectionName, 'shared_excelonlinebusiness');
    assert.equal(todas[n].inputs.parameters.table, 'tblRecursos');
    assert.match(todas[n].inputs.parameters.source, /^@parameters\('Site SharePoint/);
    assert.equal(todas[n].inputs.parameters.drive, "@parameters('Biblioteca Modelos (id) (gev_BibliotecaModelos)')");
  }
  assert.ok(d.parameters['Biblioteca Modelos (id) (gev_BibliotecaModelos)'], 'a variável da biblioteca é parâmetro deste fluxo');
  assert.ok(!Object.values(todas).some((a) => a.inputs?.host?.operationId === 'HttpRequest'), 'a política do tenant bloqueia o pedido HTTP ao SharePoint');
  assert.equal(todas.Ler_ficheiro.inputs.host.operationId, 'GetFileMetadataByPath');
  assert.deepEqual(todas.Apagar_antigas.runAfter, { Acrescentar: ['Succeeded'] }, 'acrescenta antes de apagar');
  assert.equal(todas.Apagar_linha.inputs.parameters.idColumn, 'Lote');
  assert.ok(todas.Sem_recursos && todas.Lista_igual, 'não mexe na tabela sem recursos nem quando a lista é igual');
}
// EvReq_Pedido_Decidir: só a equipa, transições permitidas, reserva do mesmo cliente, ficheiros movidos depois de responder
{
  const cd = JSON.parse(fluxos8.find((f) => f.corpo.name === 'EvReq_Pedido_Decidir').corpo.clientdata);
  const d = cd.properties.definition;
  const todas = acoesDe(d.actions);
  assert.deepEqual(Object.keys(cd.properties.connectionReferences).sort(), ['shared_commondataserviceforapps', 'shared_office365', 'shared_sharepointonline']);
  assert.equal(cd.properties.connectionReferences.shared_office365.connection.connectionReferenceLogicalName, 'gev_daceventreqoutlook');
  assert.deepEqual(Object.keys(todas.Validar.cases), ['acao', 'pedido', 'motivo', 'reserva']);
  assert.match(JSON.stringify(todas.So_equipa.expression), /createArray\('\d+','\d+'\)/);
  for (const n of ['So_equipa', 'Sem_pedido', 'Estado_errado', 'Reserva_alheia']) assert.ok(todas[n], n);
  assert.deepEqual(Object.keys(todas.Aplicar.cases).map((k) => todas.Aplicar.cases[k].case), ['analisar', 'converter', 'recusar']);
  assert.ok(JSON.stringify(todas.Gravar_converter.inputs.parameters).includes('gev_Reserva@odata.bind'));
  assert.ok(JSON.stringify(todas.Gravar_recusar.inputs.parameters).includes('gev_motivorecusa'));
  // Os ficheiros mudam de pasta depois da resposta, um de cada vez: copiar, atualizar o registo e só então apagar o original
  assert.deepEqual(d.actions.Tentar.actions.Depois_decidido.runAfter, { Responder_ok_d: ['Succeeded'] });
  assert.equal(todas.Mover.runtimeConfiguration.concurrency.repetitions, 1);
  assert.equal(todas.Ler_conteudo.inputs.host.operationId, 'GetFileContent');
  assert.equal(todas.Gravar_copia.inputs.host.operationId, 'CreateFile');
  assert.match(todas.Gravar_copia.inputs.parameters.folderPath, /^@\{concat\('\/Pedidos\/',variables\('destino'\)/);
  assert.deepEqual(todas.Apagar_original.runAfter, { Gravar_pasta: ['Succeeded'] });
  assert.deepEqual(todas.Apagar_copia.runAfter, { Gravar_pasta: ['Failed', 'TimedOut'] });
  assert.ok(!Object.values(todas).some((a) => a.inputs?.host?.operationId === 'HttpRequest'), 'a política do tenant bloqueia o pedido HTTP ao SharePoint');
  assert.equal(todas.Email_cliente_d.inputs.host.operationId, 'SendEmailV2');
  assert.ok(!JSON.stringify(d).includes('createArray()'), 'createArray() sem argumentos');
}
// EvReq_Saida_Registar: só a equipa, verifica tudo antes de gravar, stock na saída, manutenção com danos, estado da reserva
{
  const cd = JSON.parse(fluxos9[0].corpo.clientdata);
  const d = cd.properties.definition;
  const todas = acoesDe(d.actions);
  assert.deepEqual(Object.keys(cd.properties.connectionReferences), ['shared_commondataserviceforapps']);
  assert.deepEqual(Object.keys(d.triggers.manual.inputs.schema.properties), ['text', 'text_1', 'text_2', 'text_3']);
  assert.deepEqual(Object.keys(todas.Validar.cases), ['acao', 'nao_acerta', 'linhas', 'repetida', 'nao_sai', 'nao_devolve', 'cedo', 'acabou']);
  assert.ok(todas.So_equipa && todas.Sem_sessao && todas.Quem_inativo);
  // só o Funcionário (727270001) e o Gestor (727270002): o Cliente (727270000) fica de fora
  assert.equal(todas.So_equipa.expression.not.contains[0], '@createArray(727270001,727270002)');
  // o acertar não revê linhas: o ciclo corre sobre uma lista vazia
  assert.match(todas.Rever_linhas.foreach, /^@if\(equals\(toLower\(.*'acertar'\),json\('\[\]'\),outputs\('Ler_pedidas'\)\)$/);
  // a reserva relê-se mesmo antes de gravar e outra vez antes de mudar o estado (cancelamento do Gestor entretanto)
  assert.deepEqual(todas.Mudou_entretanto.runAfter, { Reler_reserva: ['Succeeded'] });
  assert.deepEqual(todas.Aplicar.runAfter, { Mudou_entretanto: ['Succeeded'] });
  assert.deepEqual(todas.Mudar_estado.runAfter, { Reler_reserva_fim: ['Succeeded'] });
  assert.ok(JSON.stringify(todas.Mudar_estado.expression).includes("createArray(727270001,727270002)"), 'só muda reservas Confirmadas ou Em uso');
  // Nada se grava no Rever_linhas: só Query, GetItem, Compose, If e variáveis
  const rever = acoesDe(todas.Rever_linhas.actions);
  assert.ok(Object.values(rever).every((a) => ['Query', 'Compose', 'If', 'AppendToArrayVariable'].includes(a.type) || a.inputs?.host?.operationId === 'GetItem'), 'o Rever_linhas só verifica');
  assert.equal(todas.Rever_linhas.runtimeConfiguration.concurrency.repetitions, 1);
  assert.equal(todas.Aplicar.runtimeConfiguration.concurrency.repetitions, 1);
  // Saída: grava hora e quem, desconta o stock relido (nunca abaixo de 0). Devolução: repõe o que sobrou e põe em manutenção
  const ps = JSON.stringify(todas.Gravar_saida.inputs.parameters);
  assert.ok(ps.includes('gev_saidaem') && ps.includes('gev_SaidaPor@odata.bind'));
  assert.ok(JSON.stringify(todas.Gravar_saida_c.inputs.parameters).includes('gev_saidaem'));
  // o stock relido tem de chegar para a quantidade, senão a linha não sai; depois desconta-se a quantidade da linha
  assert.deepEqual(todas.Ha_stock.expression.greaterOrEquals[1], "@items('Aplicar')?['quantidade']");
  assert.ok(todas.Juntar_sem_stock);
  assert.equal(todas.Gravar_stock_s.inputs.parameters['item/gev_stock'], "@sub(int(coalesce(outputs('Reler_stock')?['body/gev_stock'],0)),items('Aplicar')?['quantidade'])");
  // O mesmo pedido grava o stock e os dados de retoma. Acertar salta Aplicar e retoma sem tocar no stock.
  for (const a of [todas.Gravar_stock_s, todas.Gravar_stock_d]) {
    assert.match(a.inputs.parameters['item/gev_movimentopendente'], /reservaid.*linha.*utcNow.*utilizadorid.*devolvida/);
    assert.ok(a.inputs.parameters['item/gev_reservapendente']);
  }
  assert.match(todas.Ler_pendentes.inputs.parameters.$filter, /startswith.*gev_movimentopendente.*gev_reservaid/);
  assert.deepEqual(todas.Ler_pendentes.runAfter, { Aplicar: ['Succeeded'] });
  assert.deepEqual(todas.Concluir_movimentos.runAfter, { Ler_pendentes: ['Succeeded'] });
  assert.deepEqual(todas.Limpar_movimento.runAfter, { Saida_pendente: ['Succeeded'] });
  assert.deepEqual(todas.Reler_linhas.runAfter, { Concluir_movimentos: ['Succeeded'] });
  assert.equal(todas.Gravar_devolucao_c.inputs.parameters['item/gev_quantidadedevolvida'], "@int(outputs('Movimento')[5])");
  assert.ok(!JSON.stringify(todas.Concluir_movimentos).includes('item/gev_stock'));
  const pd = JSON.stringify(todas.Gravar_devolucao.inputs.parameters);
  assert.ok(pd.includes('gev_devolucaoem') && pd.includes('gev_DevolucaoPor@odata.bind') && pd.includes('gev_estadoequipamento'));
  assert.equal(todas.Gravar_stock_d.inputs.parameters['item/gev_stock'], "@add(int(coalesce(outputs('Reler_stock')?['body/gev_stock'],0)),items('Aplicar')?['devolvida'])");
  // devolução com danos: primeiro Em manutenção, depois a linha
  assert.deepEqual(todas.Gravar_devolucao.runAfter, { Danificado: ['Succeeded'] });
  assert.match(todas.Livre.expression.equals[0], /gev_movimentopendente/);
  assert.equal(todas.Por_em_manutencao.inputs.parameters['item/gev_estado'], 727270001);
  // Estado da reserva: Em uso na primeira saída (727270002), Concluída (727270003) quando nada está fora
  // calculado das linhas: Concluída se já saiu algo, nada está fora e nada falta sair (ou o fim passou); Em uso se já saiu algo
  assert.match(todas.Estado_novo.inputs, /^@if\(and\(greater\(sub\(length\(.*\),727270003,if\(greater\(sub\(length\(.*\),727270002,outputs\('Ler_reserva'\)\?\['body'\]\?\['gev_estado'\]\)\)$/);
  assert.match(todas.Estado_novo.inputs, /equals\(length\(body\('Fora_depois'\)\),0\)/);
  assert.deepEqual(d.actions.Tentar.actions.Depois_registada.runAfter, { Responder_ok: ['Succeeded'] });
  assert.ok(!JSON.stringify(d).includes('createArray()'), 'createArray() sem argumentos');
}
// EvReq_Stock_Repor, EvReq_Stock_Aviso e EvReq_Alertas_Resumo: só o Gestor repõe, avisos por e-mail aos Gestores Ativos
{
  const def10 = (n) => JSON.parse(fluxos10.find((f) => f.corpo.name === n).corpo.clientdata);
  const rp = def10('EvReq_Stock_Repor');
  const tr = acoesDe(rp.properties.definition.actions);
  assert.deepEqual(Object.keys(rp.properties.connectionReferences), ['shared_commondataserviceforapps']);
  assert.deepEqual(Object.keys(rp.properties.definition.triggers.manual.inputs.schema.properties), ['text', 'text_1', 'text_2']);
  assert.ok(tr.So_gestor && tr.Qtd_invalida && tr.Sem_sessao && tr.Quem_inativo);
  assert.deepEqual(Object.keys(tr.Validar.cases), ['tipo', 'inativo', 'maximo']);
  assert.match(tr.Stock_novo.inputs, /^@add\(outputs\('Stock_antes'\)/);
  assert.deepEqual(tr.Gravar_stock.runAfter, { Stock_novo: ['Succeeded'] });
  assert.deepEqual(rp.properties.definition.actions.Tentar.actions.Depois_reposto.runAfter, { Responder_ok: ['Succeeded'] });
  const av = def10('EvReq_Stock_Aviso');
  const g = av.properties.definition.triggers.Ao_mudar_stock;
  assert.equal(g.inputs.host.operationId, 'SubscribeWebhookTrigger');
  assert.equal(g.inputs.parameters['subscriptionRequest/filteringattributes'], 'gev_stock,gev_stockminimo');
  const ta = acoesDe(av.properties.definition.actions);
  assert.deepEqual(Object.keys(av.properties.connectionReferences).sort(), ['shared_commondataserviceforapps', 'shared_office365']);
  assert.match(ta.Ler_gestores.inputs.parameters.$filter, /gev_perfil eq 727270002 and gev_estadoconta eq 727270001/);
  assert.equal(ta.Avisar.inputs.host.operationId, 'SendEmailV2');
  assert.deepEqual(ta.Avisar.runAfter, { Sem_gestores: ['Succeeded'] });
  const rs = def10('EvReq_Alertas_Resumo');
  const t = rs.properties.definition.triggers.Todos_os_dias;
  assert.equal(t.type, 'Recurrence');
  assert.deepEqual([t.recurrence.frequency, t.recurrence.timeZone, t.recurrence.schedule.hours], ['Day', 'GMT Standard Time', ['8']]);
  const tz = acoesDe(rs.properties.definition.actions);
  assert.match(tz.Ler_atrasadas.inputs.parameters.$filter, /gev_estado eq 727270002 and gev_fim lt/);
  assert.match(tz.Ler_por_validar.inputs.parameters.$filter, /gev_estado eq 727270000 and gev_inicio lt @\{addHours\(utcNow\(\),24\)\}/);
  assert.match(tz.Ler_conflitos.inputs.parameters.$filter, /gev_Recurso\/gev_estado ne 727270000/);
  assert.deepEqual(tz.Ler_gestores.runAfter, { Sem_alertas: ['Succeeded'] });
  assert.deepEqual(tz.Enviar_resumo.runAfter, { Lista_conflitos: ['Succeeded'] });
}
// EvReq_Estatisticas_Exportar: só o Gestor, CSV com ; e marca UTF-8, gravado no SharePoint pelo parâmetro do site
{
  const cd = JSON.parse(fluxos11[0].corpo.clientdata);
  const d = cd.properties.definition;
  const t = acoesDe(d.actions);
  assert.deepEqual(Object.keys(cd.properties.connectionReferences).sort(), ['shared_commondataserviceforapps', 'shared_sharepointonline']);
  assert.ok(d.parameters['Site SharePoint (gev_SiteSharePoint)'], 'o site vem da variável de ambiente');
  assert.deepEqual(Object.keys(d.triggers.manual.inputs.schema.properties), ['text', 'text_1', 'text_2']);
  assert.ok(t.So_gestor && t.Linhas_validas && t.Sem_sessao);
  assert.equal(t.Gravar_csv.inputs.host.operationId, 'CreateFile');
  assert.equal(t.Gravar_csv.inputs.parameters.dataset, "@parameters('Site SharePoint (gev_SiteSharePoint)')");
  assert.equal(t.Gravar_csv.inputs.parameters.folderPath, '/Pedidos/Estatisticas');
  assert.match(t.Conteudo_csv.inputs, /^@concat\(decodeUriComponent\('%EF%BB%BF'\),'Estatísticas DACEventReq;'/);
  assert.match(t.Conteudo_csv.inputs, /'Dimensão;Valor;Quantidade'/);
  assert.ok(!JSON.stringify(d).includes('contoso'), 'nenhum endereço escrito no fluxo');
  assert.deepEqual(d.actions.Tentar.actions.Depois_exportadas.runAfter, { Responder_ok: ['Succeeded'] });
}
process.stdout.write(`ok · ${tabelas.length} tabelas, ${colunas.length} colunas, ${funcoes.length} funções, ${fluxos.length + fluxos4.length + fluxos8.length + fluxos9.length + fluxos10.length + fluxos11.length + fluxos12.length} fluxos (definições em construcao/testes/saida)\n`);
