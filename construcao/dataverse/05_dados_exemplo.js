// DACEventReq · Dados de exemplo · 05 · Clientes e recursos fictícios para os testes da equipa e do cliente.
//
// Corre na consola do navegador, no endereço da organização, depois do 01 ao 04. Idempotente: um cliente com o mesmo NIF
// ou um recurso com o mesmo nome já existente fica como está, por isso podes correr outra vez sem duplicar nada.
//
// Todos os dados são inventados. Os e-mails usam o domínio reservado .example, que não entrega mensagens: para receberes os
// e-mails de confirmação e rejeição, muda na app o e-mail de um dos clientes para um teu, de teste.
// Os códigos das etiquetas seguem a regra do fluxo EvReq_Recurso_Guardar: SL-, EQ- ou CN- e o número seguinte ao maior que
// já existe com esse prefixo. Não cria contas da app nem reservas: as contas de Cliente criam-se pelo registo e o Gestor
// associa-as a um destes clientes em Utilizadores.
// Corre uma execução de cada vez. Se duas criarem o mesmo registo, a segunda vê que já existe e segue. Se a chave do código
// recusar um código repetido, o script para com o erro: volta a corrê-lo e continua do número seguinte.

{ // bloco: as declarações ficam só aqui dentro, por isso podes colar este script no mesmo separador dos outros sem F5
const API = '/api/data/v9.2/';
const H = { 'Content-Type': 'application/json; charset=utf-8', 'OData-MaxVersion': '4.0', 'OData-Version': '4.0', Accept: 'application/json', Prefer: 'return=representation' };
const log = [];
// u pode ser relativo à API ou o @odata.nextLink absoluto de uma página anterior
const get = (u) => fetch(/^https?:/.test(u) ? u : API + u, { headers: { Accept: 'application/json' } }).then(async (r) => { if (!r.ok) throw new Error(`GET ${u} ${r.status} ${(await r.text()).slice(0, 300)}`); return r.json(); });
async function chamar(metodo, p, b) {
  const r = await fetch(API + p, { method: metodo, headers: H, body: b ? JSON.stringify(b) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${metodo} ${p} ${r.status} ${t.slice(0, 600)}`);
  return t ? JSON.parse(t) : {};
}
// Todas as páginas de uma consulta (o Dataverse devolve no máximo 5000 registos por página e indica a seguinte em @odata.nextLink)
async function todos(u) {
  const out = [];
  for (let r = await get(u); ; r = await get(r['@odata.nextLink'])) { out.push(...r.value); if (!r['@odata.nextLink']) return out; }
}
// Cria o registo. Se o POST falhar mas o registo já existir (outra execução ao mesmo tempo criou-o), regista e segue.
async function criar(conjunto, corpo, existe, texto) {
  try { await chamar('POST', conjunto, corpo); log.push(`${texto} criado`); }
  catch (e) { if (!(await existe())) throw e; log.push(`${texto} já existe (criado entretanto)`); }
}

// 0 · Prefixo, valores das escolhas e conjuntos de entidades (lidos do ambiente) -----------------------------------------
const editor = (await get("publishers?$select=customizationprefix,customizationoptionvalueprefix&$filter=uniquename eq 'GesEventos'")).value[0];
if (!editor) throw new Error('Falta o editor GesEventos: corre primeiro o 01_modelo.js.');
const PFX = editor.customizationprefix;
const OPC = editor.customizationoptionvalueprefix * 10000;
const c = (n) => `${PFX}_${n}`.toLowerCase();
const conjunto = async (t) => (await get(`EntityDefinitions(LogicalName='${c(t)}')?$select=EntitySetName`)).EntitySetName;
const CLI = await conjunto('Cliente');
const REC = await conjunto('Recurso');
// Escolhas pela ordem do 01_modelo.js
const TIPO_CLIENTE = { interno: OPC, externo: OPC + 1 };
const TIPO_RECURSO = { sala: OPC, equipamento: OPC + 1, consumivel: OPC + 2 };
const ESTADO_RECURSO = { disponivel: OPC, manutencao: OPC + 1, inativo: OPC + 2 };
const aspas = (s) => s.replace(/'/g, "''");

// 1 · Clientes ------------------------------------------------------------------------------------------------------------
// Internos: departamentos da própria GesEventos, com um identificador interno no lugar do NIF (a coluna é única).
const CLIENTES = [
  ['Departamento de Marketing', 'INT-MARKETING', 'interno', 'marketing@geseventos.example', '210 000 101', ''],
  ['Recursos Humanos', 'INT-RH', 'interno', 'rh@geseventos.example', '210 000 102', ''],
  ['Direção Financeira', 'INT-FINANCEIRA', 'interno', 'financeira@geseventos.example', '210 000 103', ''],
  ['Departamento Comercial', 'INT-COMERCIAL', 'interno', 'comercial@geseventos.example', '210 000 104', ''],
  ['Aurora Eventos, Lda.', '509812376', 'externo', 'geral@aurora-eventos.example', '220 100 201', 'Rua das Flores, 12, 4050-262 Porto'],
  ['Bairro Alto Produções', '513274650', 'externo', 'producao@bairroalto-prod.example', '213 100 202', 'Travessa da Queimada, 8, 1200-364 Lisboa'],
  ['Clínica Sorriso Atlântico', '507643186', 'externo', 'eventos@sorriso-atlantico.example', '226 100 203', 'Avenida da Boavista, 1500, 4100-114 Porto'],
  ['Associação Cultural Ponte Velha', '518930246', 'externo', 'direcao@pontevelha.example', '239 100 204', 'Largo da Portagem, 3, 3000-337 Coimbra'],
  ['Escola Profissional do Vale', '504127969', 'externo', 'secretaria@ep-vale.example', '232 100 205', 'Rua Formosa, 40, 3500-135 Viseu'],
  ['Nebula Tech, S.A.', '515682039', 'externo', 'office@nebulatech.example', '253 100 206', 'Avenida da Liberdade, 77, 4710-251 Braga'],
  ['Federação Regional de Xadrez', '506398714', 'externo', '', '266 100 207', 'Rua do Raimundo, 5, 7000-661 Évora'],
  ['Hotel Miradouro', '512745307', 'externo', 'reservas@hotel-miradouro.example', '289 100 208', 'Estrada da Praia, 21, 8200-385 Albufeira'],
];
for (const [nome, nif, tipo, email, telefone, morada] of CLIENTES) {
  const existe = async () => (await get(`${CLI}?$select=${c('clienteid')}&$filter=${c('nif')} eq '${aspas(nif)}'`)).value.length > 0;
  if (await existe()) { log.push(`cliente já existe: ${nome}`); continue; }
  await criar(CLI, {
    [c('nome')]: nome, [c('nif')]: nif, [c('tipo')]: TIPO_CLIENTE[tipo], [c('email')]: email || null,
    [c('telefone')]: telefone, [c('moradafaturacao')]: morada || null,
  }, existe, `cliente ${nome}:`);
}

// 2 · Recursos ------------------------------------------------------------------------------------------------------------
// [nome, estado, capacidade, n.º de série, preço/hora, stock, stock mínimo]
const RECURSOS = {
  sala: ['SL', [
    ['Auditório Principal', 'disponivel', 200, null, 85], ['Sala Atlântico', 'disponivel', 60, null, 35],
    ['Sala Douro', 'disponivel', 40, null, 25.5], ['Sala Tejo', 'disponivel', 30, null, 20],
    ['Sala Mondego', 'disponivel', 24, null, 18], ['Sala Minho', 'disponivel', 16, null, 15],
    ['Sala Sado', 'disponivel', 12, null, 12], ['Sala Guadiana', 'disponivel', 10, null, 10],
    ['Sala de Formação 1', 'manutencao', 20, null, 22], ['Estúdio de Gravação', 'disponivel', 8, null, 45],
  ]],
  equipamento: ['EQ', [
    ['Projetor laser 6000 lm', 'disponivel', null, 'PJL-6000-0142', 30], ['Ecrã de projeção 3 m', 'disponivel', null, 'ECR-300-0077', 8],
    ['Sistema de som 2 kW', 'disponivel', null, 'SOM-2K-0019', 40], ['Kit de 4 microfones sem fios', 'disponivel', null, 'MIC-4X-0233', 15],
    ['Câmara de vídeo 4K', 'disponivel', null, 'CAM-4K-0051', 35], ['Portátil de apresentação', 'disponivel', null, 'PRT-14-0308', 10],
    ['Videowall 2x2', 'manutencao', null, 'VWL-22-0004', 60], ['Kit de tradução simultânea', 'disponivel', null, 'TRD-50-0012', 50],
    ['Kit de iluminação de palco', 'disponivel', null, 'ILU-PC-0026', 25], ['Kit de videoconferência', 'disponivel', null, 'VCF-01-0090', 12],
  ]],
  consumivel: ['CN', [
    ['Garrafas de água 33 cl', 'disponivel', null, null, null, 300, 50], ['Blocos de notas A5', 'disponivel', null, null, null, 500, 100],
    ['Canetas com logótipo', 'disponivel', null, null, null, 1000, 200], ['Crachás em PVC', 'disponivel', null, null, null, 400, 80],
    ['Cordões para crachá', 'disponivel', null, null, null, 400, 80], ['Pilhas AA', 'disponivel', null, null, null, 30, 40],
    ['Marcadores para flipchart', 'disponivel', null, null, null, 60, 20], ['Blocos de flipchart', 'disponivel', null, null, null, 40, 10],
    ['Copos reutilizáveis', 'disponivel', null, null, null, 250, 50], ['Fita adesiva de sinalização', 'disponivel', null, null, null, 12, 10],
  ]],
};
for (const [tipo, [prefixo, lista]] of Object.entries(RECURSOS)) {
  // maior número já usado com este prefixo, como no fluxo
  // só contam os sufixos só com algarismos (SL-12a ou SL-X ficam de fora)
  const codigos = (await todos(`${REC}?$select=${c('codigo')}&$filter=startswith(${c('codigo')},'${prefixo}-')`)).map((r) => String(r[c('codigo')]));
  let maior = Math.max(0, ...codigos.map((x) => x.slice(prefixo.length + 1)).filter((n) => /^\d+$/.test(n)).map(Number));
  for (const [nome, estado, capacidade, serie, preco, stock, stockMinimo] of lista) {
    const existe = async () => (await get(`${REC}?$select=${c('recursoid')}&$filter=${c('nome')} eq '${aspas(nome)}'`)).value.length > 0;
    if (await existe()) { log.push(`recurso já existe: ${nome}`); continue; }
    const codigo = `${prefixo}-${String(++maior).padStart(4, '0')}`;
    await criar(REC, {
      [c('nome')]: nome, [c('codigo')]: codigo, [c('tipo')]: TIPO_RECURSO[tipo], [c('estado')]: ESTADO_RECURSO[estado],
      [c('capacidade')]: capacidade, [c('numeroserie')]: serie, [c('precohora')]: preco, [c('stock')]: stock ?? null, [c('stockminimo')]: stockMinimo ?? null,
    }, existe, `recurso ${codigo} ${nome}:`);
  }
}

console.log(log.join('\n'));
({ log });
}
