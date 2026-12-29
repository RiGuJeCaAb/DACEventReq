// DACEventReq · Dados de teste · 13 · Reservas, recursos e pedidos à medida dos testes D1 a D4 que faltam.
//
// Corre na consola do navegador, no endereço da organização, depois do 05, do 06 e do 12 (usa os clientes e os recursos do 05,
// e as colunas de fatura e de preço por unidade do 12). Corre-o NO DIA em que fazes os testes: as datas contam a partir da
// hora a que o corres (as de «agora» e «nas próximas 24 horas» deixam de servir no dia seguinte).
//
// O que cria:
//   · 5 recursos novos: Sala Arrábida, Coluna de som portátil, Projetor portátil (Em manutenção, para o conflito do D2-T07),
//     Pacotes de café (2,00 € por unidade, para o D4-T12) e Sacos de oferta (stock abaixo do mínimo, para o D2-T03 a T06).
//   · Preço por unidade nos consumíveis do 05 que ainda não o têm (os que já preencheste ficam como estão).
//   · 17 reservas, «Teste T-01» a «Teste T-17» nas observações, cada uma com os testes a que serve. Todas com cliente, origem,
//     Registada por (o primeiro Funcionário ativo), Validada por (o primeiro Gestor ativo), linhas com saída e devolução
//     preenchidas conforme o estado, valor estimado pela regra do fluxo, e as faturadas com a fatura emitida.
//   · 4 pedidos «Preenchido na app» (Recebido, Em análise, Recusado e Convertido em reserva), das contas de Cliente que já
//     existem, com todos os campos do formulário. Sem ficheiros: os ficheiros reais são os que enviaste a 18/12.
//
// Idempotente: um recurso com o mesmo nome, uma reserva com a mesma marca «Teste T-nn» ou um pedido com a marca «Teste P-nn»
// ficam como estão. Para repetir os testes noutro dia, apaga as reservas «Teste T-» e os pedidos «Teste P-» nas tabelas Reserva
// e Pedido do cliente, em make.powerapps.com (a app não apaga registos), e corre outra vez. Apagar as reservas não devolve o
// stock que elas gastaram: repõe-no antes no ecrã Recursos (as quantidades estão no README). Não cria contas nem escreve
// palavras-passe. Nenhum recurso fica com duas reservas ao mesmo tempo: o script lê as linhas que já existem e salta o recurso
// ocupado nesse horário.

{ // bloco: as declarações ficam só aqui dentro, por isso podes colar este script no mesmo separador dos outros sem F5
const API = '/api/data/v9.2/';
const H = { 'Content-Type': 'application/json; charset=utf-8', 'OData-MaxVersion': '4.0', 'OData-Version': '4.0', Accept: 'application/json', Prefer: 'return=representation' };
const log = [];
const get = (u) => fetch(/^https?:/.test(u) ? u : API + u, { headers: { Accept: 'application/json' } }).then(async (r) => { if (!r.ok) throw new Error(`GET ${u} ${r.status} ${(await r.text()).slice(0, 300)}`); return r.json(); });
async function chamar(metodo, p, b) {
  const r = await fetch(API + p, { method: metodo, headers: H, body: b ? JSON.stringify(b) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${metodo} ${p} ${r.status} ${t.slice(0, 600)}`);
  return t ? JSON.parse(t) : {};
}
async function todos(u) {
  const out = [];
  for (let r = await get(u); ; r = await get(r['@odata.nextLink'])) { out.push(...r.value); if (!r['@odata.nextLink']) return out; }
}

// 0 · Prefixo, valores das escolhas e conjuntos de entidades (lidos do ambiente) -----------------------------------------
const editor = (await get("publishers?$select=customizationprefix,customizationoptionvalueprefix&$filter=uniquename eq 'GesEventos'")).value[0];
if (!editor) throw new Error('Falta o editor GesEventos: corre primeiro o 01_modelo.js.');
const PFX = editor.customizationprefix;
const OPC = editor.customizationoptionvalueprefix * 10000;
const c = (n) => `${PFX}_${n}`.toLowerCase();
const nav = (n) => `${PFX}_${n}@odata.bind`; // propriedade de navegação de uma pesquisa (nome de esquema, com maiúsculas)
const conjunto = async (t) => (await get(`EntityDefinitions(LogicalName='${c(t)}')?$select=EntitySetName`)).EntitySetName;
const CLI = await conjunto('Cliente');
const REC = await conjunto('Recurso');
const RES = await conjunto('Reserva');
const LIN = await conjunto('LinhaReserva');
const UT = await conjunto('Utilizador');
const PED = await conjunto('PedidoCliente');
// Colunas do 12: sem elas não há preço por unidade nem fatura
const temColuna = async (t, col) => (await fetch(`${API}EntityDefinitions(LogicalName='${c(t)}')/Attributes(LogicalName='${c(col)}')?$select=LogicalName`, { headers: { Accept: 'application/json' } })).ok;
for (const [t, col] of [['Recurso', 'PrecoUnidade'], ['Reserva', 'EstadoFatura'], ['LinhaReserva', 'QuantidadeDevolvida']]) {
  if (!(await temColuna(t, col))) throw new Error(`Falta a coluna ${col} em ${t}: corre primeiro o 12_requisicao_fatura.js.`);
}
// Escolhas pela ordem do 01, do 08 e do 12
const TIPO = { sala: OPC, equipamento: OPC + 1, consumivel: OPC + 2 };
const TIPO_DE = { [OPC]: 'sala', [OPC + 1]: 'equipamento', [OPC + 2]: 'consumivel' };
const EST_REC = { disponivel: OPC, manutencao: OPC + 1 };
const TIPO_PEDIDO = { sala: OPC, equipamento: OPC + 1 };
const ORIGEM = { email: OPC, telefone: OPC + 1, presencial: OPC + 2, app: OPC + 3 };
const ESTADO = { porvalidar: OPC, confirmada: OPC + 1, emuso: OPC + 2, concluida: OPC + 3, faturada: OPC + 4, rejeitada: OPC + 5, cancelada: OPC + 6 };
const BOM = OPC;
const PERFIL = { cliente: OPC, funcionario: OPC + 1, gestor: OPC + 2 };
const ATIVA = OPC + 1;
const FATURA = { porvalidar: OPC, emitida: OPC + 1 };
const PEDIDO = { recebido: OPC, analise: OPC + 1, convertido: OPC + 2, recusado: OPC + 3 };
const PREENCHIDO_NA_APP = OPC + 5;
const aspas = (s) => s.replace(/'/g, "''");
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
const dois = (x) => Math.round(x * 100) / 100;

// 1 · Contas da equipa e dos clientes (só se leem: o script não cria contas) ---------------------------------------------
const contas = await todos(`${UT}?$select=${c('utilizadorid')},${c('nome')},${c('perfil')},_${c('cliente')}_value&$filter=${c('estadoconta')} eq ${ATIVA}&$orderby=createdon`);
const gestor = contas.find((u) => u[c('perfil')] === PERFIL.gestor);
const funcionario = contas.find((u) => u[c('perfil')] === PERFIL.funcionario) || gestor;
if (!gestor) throw new Error('Não há nenhuma conta de Gestor ativa.');
if (funcionario === gestor) log.push('aviso: não há Funcionário ativo, Registada por fica com o Gestor (o D4-T03 e o D4-T08 precisam de um Funcionário)');
const contasCliente = contas.filter((u) => u[c('perfil')] === PERFIL.cliente && u[`_${c('cliente')}_value`]);
const ut = (u) => `/${UT}(${u[c('utilizadorid')]})`;
log.push(`Registada por: ${funcionario[c('nome')]} · Validada por: ${gestor[c('nome')]} · contas de Cliente: ${contasCliente.length}`);

// 2 · Clientes do 05 ---------------------------------------------------------------------------------------------------------
const NIFS = ['INT-MARKETING', 'INT-RH', 'INT-FINANCEIRA', 'INT-COMERCIAL', '509812376', '513274650', '507643186', '518930246',
  '504127969', '515682039', '506398714', '512745307'];
const clientes = [];
for (const nif of NIFS) {
  const r = (await get(`${CLI}?$select=${c('clienteid')},${c('nome')},${c('email')},${c('telefone')}&$filter=${c('nif')} eq '${aspas(nif)}'`)).value[0];
  if (!r) throw new Error(`Falta o cliente com NIF ${nif}: corre primeiro o 05_dados_exemplo.js.`);
  clientes.push({ id: r[c('clienteid')], nome: r[c('nome')], contacto: r[c('email')] || r[c('telefone')] || '', interno: nif.startsWith('INT-') });
}
const externos = clientes.filter((x) => !x.interno);

// 3 · Recursos: os novos e o preço por unidade dos consumíveis ---------------------------------------------------------------
// [nome, tipo, estado, capacidade, n.º de série, preço/hora, stock, stock mínimo, preço por unidade]
const NOVOS = [
  ['Sala Arrábida', 'sala', 'disponivel', 30, null, 22, null, null, null],
  ['Coluna de som portátil', 'equipamento', 'disponivel', null, 'CSP-01-0611', 12, null, null, null],
  ['Projetor portátil', 'equipamento', 'manutencao', null, 'PJP-01-0500', 18, null, null, null],
  ['Pacotes de café', 'consumivel', 'disponivel', null, null, null, 200, 20, 2],
  ['Sacos de oferta', 'consumivel', 'disponivel', null, null, null, 6, 25, 1.5],
];
const PREFIXO = { sala: 'SL', equipamento: 'EQ', consumivel: 'CN' };
for (const [nome, tipo, estado, capacidade, serie, precoHora, stock, minimo, precoUnidade] of NOVOS) {
  const existe = async () => (await get(`${REC}?$select=${c('recursoid')}&$filter=${c('nome')} eq '${aspas(nome)}'`)).value.length > 0;
  if (await existe()) { log.push(`recurso já existe: ${nome}`); continue; }
  const p = PREFIXO[tipo];
  const codigos = (await todos(`${REC}?$select=${c('codigo')}&$filter=startswith(${c('codigo')},'${p}-')`)).map((r) => String(r[c('codigo')]));
  const maior = Math.max(0, ...codigos.map((x) => x.slice(p.length + 1)).filter((n) => /^\d+$/.test(n)).map(Number));
  const codigo = `${p}-${String(maior + 1).padStart(4, '0')}`;
  await chamar('POST', REC, {
    [c('nome')]: nome, [c('codigo')]: codigo, [c('tipo')]: TIPO[tipo], [c('estado')]: EST_REC[estado], [c('capacidade')]: capacidade,
    [c('numeroserie')]: serie, [c('precohora')]: precoHora, [c('stock')]: stock, [c('stockminimo')]: minimo, [c('precounidade')]: precoUnidade,
  });
  log.push(`recurso ${codigo} ${nome} criado${estado === 'manutencao' ? ' (Em manutenção)' : ''}`);
}
// Preço por unidade dos consumíveis do 05 (só onde ainda está vazio)
const PRECO_UNIDADE = { 'Garrafas de água 33 cl': 0.5, 'Blocos de notas A5': 1.2, 'Canetas com logótipo': 0.8, 'Crachás em PVC': 0.6,
  'Cordões para crachá': 0.4, 'Pilhas AA': 0.9, 'Marcadores para flipchart': 1.5, 'Blocos de flipchart': 6, 'Copos reutilizáveis': 0.3,
  'Fita adesiva de sinalização': 3.5 };
for (const [nome, preco] of Object.entries(PRECO_UNIDADE)) {
  const r = (await get(`${REC}?$select=${c('recursoid')},${c('precounidade')}&$filter=${c('nome')} eq '${aspas(nome)}'`)).value;
  if (r.length !== 1) { log.push(`preço por unidade: ${nome} ${r.length ? 'repetido' : 'em falta'} (fica como está)`); continue; }
  if (r[0][c('precounidade')] != null) continue;
  await chamar('PATCH', `${REC}(${r[0][c('recursoid')]})`, { [c('precounidade')]: preco });
  log.push(`preço por unidade de ${nome}: ${preco.toFixed(2)} €`);
}
// Todos os recursos de exemplo, por nome
const NOMES = {
  sala: ['Sala Arrábida', 'Sala Atlântico', 'Sala Douro', 'Sala Tejo', 'Sala Mondego', 'Sala Minho', 'Sala Sado', 'Sala Guadiana', 'Auditório Principal', 'Estúdio de Gravação'],
  equipamento: ['Coluna de som portátil', 'Projetor laser 6000 lm', 'Ecrã de projeção 3 m', 'Sistema de som 2 kW', 'Kit de 4 microfones sem fios',
    'Câmara de vídeo 4K', 'Portátil de apresentação', 'Kit de tradução simultânea', 'Kit de iluminação de palco', 'Kit de videoconferência', 'Projetor portátil'],
  consumivel: ['Pacotes de café', 'Garrafas de água 33 cl', 'Blocos de notas A5', 'Canetas com logótipo', 'Crachás em PVC', 'Cordões para crachá',
    'Marcadores para flipchart', 'Copos reutilizáveis', 'Blocos de flipchart'],
};
const recursos = {};
for (const lista of Object.values(NOMES)) {
  for (const nome of lista) {
    const achados = (await get(`${REC}?$select=${c('recursoid')},${c('nome')},${c('codigo')},${c('tipo')},${c('estado')},${c('precohora')},${c('precounidade')},${c('stock')}&$filter=${c('nome')} eq '${aspas(nome)}'`)).value;
    if (achados.length !== 1) { log.push(`recurso ${nome}: ${achados.length ? 'há mais de um com este nome' : 'em falta'} (fica de fora)`); continue; }
    const r = achados[0];
    recursos[nome] = { id: r[c('recursoid')], nome, codigo: r[c('codigo')], tipo: TIPO_DE[r[c('tipo')]], disponivel: r[c('estado')] === EST_REC.disponivel,
      precoHora: Number(r[c('precohora')] || 0), precoUnidade: Number(r[c('precounidade')] || 0), stock: Number(r[c('stock')] || 0) };
  }
}
// Linhas que já existem (menos as de reservas Rejeitadas ou Canceladas), para não pôr o mesmo recurso em duas reservas ao mesmo tempo
const ocupado = {};
const ocupar = (id, ini, fim) => (ocupado[id] ??= []).push([+ini, +fim]);
const livre = (id, ini, fim) => !(ocupado[id] || []).some(([a, b]) => a < +fim && +ini < b);
for (const l of await todos(`${LIN}?$select=_${c('recurso')}_value,${c('inicio')},${c('fim')}&$expand=${PFX}_Reserva($select=${c('estado')})`)) {
  const e = l[`${PFX}_Reserva`]?.[c('estado')];
  if (e !== ESTADO.rejeitada && e !== ESTADO.cancelada) ocupar(l[`_${c('recurso')}_value`], new Date(l[c('inicio')]), new Date(l[c('fim')]));
}

// 4 · Horários a contar de agora ----------------------------------------------------------------------------------------------
const agora = new Date();
const hoje = new Date(agora); hoje.setHours(0, 0, 0, 0);
// Dias úteis: sem sábados, domingos nem os feriados nacionais de data fixa (a Páscoa e o Corpo de Deus ficam de fora)
const FERIADOS = ['01-01', '04-25', '05-01', '06-10', '08-15', '10-05', '11-01', '12-01', '12-08', '12-25'];
const util = (d) => d.getDay() % 6 !== 0 && !FERIADOS.includes(`${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
function diaUtil(passos) {
  const d = new Date(hoje);
  for (let i = 0; i < Math.abs(passos);) { d.setDate(d.getDate() + Math.sign(passos)); if (util(d)) i++; }
  return d;
}
const turno = (passos, tarde) => { const d = diaUtil(passos); const ini = new Date(d); ini.setHours(tarde ? 14 : 9, 0, 0, 0); const fim = new Date(d); fim.setHours(tarde ? 18 : 13, 0, 0, 0); return [ini, fim]; };
const horaCheia = (desvio) => { const d = new Date(agora); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + desvio); return d; };
const janela = (desvio, horas) => { const ini = horaCheia(desvio); return [ini, new Date(+ini + horas * 3600000)]; };
// Por validar a começar nas próximas 24 horas (D2-T08): amanhã às 09:00 se ainda faltarem menos de 23 horas, senão daqui a 2 horas
const proximas24 = () => { const [ini, fim] = turno(1, false); return ini - agora < 23 * 3600000 ? [ini, fim] : janela(2, 3); };

// 5 · As reservas ---------------------------------------------------------------------------------------------------------------
// linhas: [nome ou tipo, quantidade, devolvidas]. Um tipo («sala», «equipamento») escolhe o primeiro recurso livre desse tipo.
// saiu / voltou: se as linhas têm saída e devolução gravadas. cliente: índice em clientes (ou 'pedido' para a do pedido convertido).
const PLANO = [
  { m: 'T-01', testes: 'D1-T04, D1-T07, D1-T08', estado: 'confirmada', quando: janela(1, 4), origem: 'telefone', cliente: 4,
    linhas: [['sala'], ['equipamento'], ['Pacotes de café', 12]], assunto: 'Workshop de barismo' },
  { m: 'T-02', testes: 'D1-T09, D1-T12', estado: 'emuso', quando: janela(-1, 4), origem: 'presencial', cliente: 5, saiu: true,
    linhas: [['sala'], ['equipamento'], ['Garrafas de água 33 cl', 30]], assunto: 'Apresentação a clientes' },
  { m: 'T-03', testes: 'D1-T10, D2-T09', estado: 'emuso', quando: turno(-1, true), origem: 'email', cliente: 0, saiu: true,
    linhas: [['equipamento'], ['equipamento']], assunto: 'Gravação de conteúdos (atrasada)' },
  { m: 'T-04', testes: 'D1-T13', estado: 'confirmada', quando: janela(3, 2), origem: 'telefone', cliente: 6,
    linhas: [['sala']], assunto: 'Sessão de esclarecimento' },
  { m: 'T-05', testes: 'D4-T05, D4-T06', estado: 'confirmada', quando: turno(1, true), origem: 'app', cliente: 'pedido',
    linhas: [['sala'], ['equipamento'], ['Blocos de notas A5', 40]], assunto: 'Formação de equipas (do pedido Teste P-04)' },
  { m: 'T-06', testes: 'D2-T08, D4-T07', estado: 'porvalidar', quando: proximas24(), origem: 'email', cliente: 7,
    linhas: [['sala'], ['Copos reutilizáveis', 60]], assunto: 'Reunião de direção' },
  { m: 'T-07', testes: 'D4-T04', estado: 'porvalidar', quando: turno(3, false), origem: 'telefone', cliente: 8,
    linhas: [['sala'], ['equipamento']], assunto: 'Conferência de imprensa' },
  { m: 'T-08', testes: 'D4-T03', estado: 'porvalidar', quando: turno(4, true), origem: 'presencial', cliente: 1,
    linhas: [['sala'], ['Canetas com logótipo', 50]], assunto: 'Formação interna' },
  { m: 'T-09', testes: 'D2-T07', estado: 'confirmada', quando: turno(2, true), origem: 'email', cliente: 9,
    linhas: [['sala'], ['Projetor portátil']], assunto: 'Lançamento de produto (projetor em manutenção)' },
  { m: 'T-10', testes: 'D4-T08, D4-T09', estado: 'concluida', quando: turno(-2, false), origem: 'email', cliente: 10, saiu: true, voltou: true,
    linhas: [['sala'], ['equipamento'], ['Garrafas de água 33 cl', 30, 6]], assunto: 'Torneio de xadrez' },
  { m: 'T-11', testes: 'D4-T10', estado: 'concluida', quando: turno(-3, true), origem: 'telefone', cliente: 11, saiu: true, voltou: true,
    linhas: [['sala'], ['equipamento']], assunto: 'Jantar de gala' },
  { m: 'T-12', testes: 'D4-T11', estado: 'concluida', quando: turno(-4, false), origem: 'presencial', cliente: 2, saiu: true, voltou: true,
    linhas: [['equipamento'], ['Crachás em PVC', 80, 15]], assunto: 'Assembleia geral' },
  { m: 'T-13', testes: 'D4-T12', estado: 'concluida', quando: turno(-1, false), origem: 'app', cliente: 4, saiu: true, voltou: true,
    linhas: [['sala'], ['Pacotes de café', 10, 3]], assunto: 'Pequeno-almoço de networking (café: saíram 10, voltaram 3)' },
  { m: 'T-14', testes: 'D3-T03, D3-T04', estado: 'faturada', quando: turno(-8, true), origem: 'app', cliente: 5, saiu: true, voltou: true,
    linhas: [['sala'], ['equipamento'], ['Cordões para crachá', 100, 20]], assunto: 'Jornada de portas abertas' },
  { m: 'T-15', testes: 'D3-T03, D3-T04', estado: 'faturada', quando: turno(-10, false), origem: 'email', cliente: 3, saiu: true, voltou: true,
    linhas: [['sala'], ['Marcadores para flipchart', 12, 4]], assunto: 'Reunião comercial trimestral' },
  { m: 'T-16', testes: 'D3-T03, D3-T04', estado: 'rejeitada', quando: turno(-6, true), origem: 'telefone', cliente: 9,
    linhas: [['sala']], assunto: 'Evento de grande dimensão', motivo: 'O espaço pedido não comporta o número de participantes indicado.' },
  { m: 'T-17', testes: 'D3-T03, D3-T04', estado: 'cancelada', quando: turno(-5, false), origem: 'presencial', cliente: 11,
    linhas: [['equipamento']], assunto: 'Gravação adiada', motivo: 'O cliente adiou o evento para janeiro.' },
];
const ATIVOS = ['porvalidar', 'confirmada', 'emuso'];
const VALIDADA = ['confirmada', 'emuso', 'concluida', 'faturada', 'rejeitada'];
// O cliente do pedido convertido (T-05) é o de uma conta de Cliente, para o pedido aparecer em «Os meus pedidos»
const clientePedidos = contasCliente.map((u) => clientes.find((x) => x.id === u[`_${c('cliente')}_value`])).filter(Boolean);
const clienteDe = (p) => (p.cliente === 'pedido' ? (clientePedidos[0] || externos[0]) : clientes[p.cliente]);
const criadas = {};
const salaDe = {}; // sala usada em cada reserva criada nesta corrida (o pedido convertido diz a mesma)
for (const [k, p] of PLANO.entries()) {
  const marca = `Teste ${p.m}`;
  const ja = (await get(`${RES}?$select=${c('reservaid')},${c('numero')}&$filter=startswith(${c('observacoes')},'${marca} ')`)).value[0];
  if (ja) { criadas[p.m] = ja[c('reservaid')]; log.push(`reserva já existe: ${ja[c('numero')]} ${marca}`); continue; }
  const [ini, fim] = p.quando;
  const horas = (fim - ini) / 3600000;
  const ocupa = p.estado !== 'rejeitada' && p.estado !== 'cancelada';
  const linhas = [];
  let falta = null;
  for (const [quem, q = 1, dev = 0] of p.linhas) {
    let r;
    if (NOMES[quem]) {
      // começa num recurso diferente em cada reserva, para as reservas não ficarem todas na mesma sala
      const roda = NOMES[quem].map((_, i) => NOMES[quem][(i + k * 3) % NOMES[quem].length]);
      r = roda.map((n) => recursos[n]).find((x) => x && x.disponivel && x.tipo === quem && !linhas.some((l) => l.r === x) && (!ocupa || livre(x.id, ini, fim)));
    } else {
      r = recursos[quem];
      if (r && ocupa && r.tipo !== 'consumivel' && !livre(r.id, ini, fim)) r = null;
      if (r && r.tipo === 'consumivel' && p.saiu && r.stock < q - dev) r = null;
    }
    if (!r) { falta = quem; break; }
    linhas.push({ r, q: r.tipo === 'consumivel' ? q : 1, dev: r.tipo === 'consumivel' ? dev : 0 });
  }
  if (falta) {
    log.push(recursos[falta]?.tipo === 'consumivel'
      ? `${marca}: o stock de ${falta} não chega. Reserva não criada: repõe o stock no ecrã Recursos e corre outra vez`
      : `${marca}: sem ${falta} livre no horário (reserva não criada; apaga reservas antigas que estejam por cima ou corre noutro dia)`);
    continue;
  }
  const cliente = clienteDe(p);
  const valor = dois(linhas.reduce((s, l) => s + (l.r.tipo === 'consumivel' ? l.r.precoUnidade * l.q : l.r.precoHora * horas), 0));
  const corpo = {
    [nav('Cliente')]: `/${CLI}(${cliente.id})`,
    [c('tipopedido')]: linhas.some((l) => l.r.tipo === 'sala') ? TIPO_PEDIDO.sala : TIPO_PEDIDO.equipamento,
    [c('origem')]: ORIGEM[p.origem],
    [c('inicio')]: iso(ini), [c('fim')]: iso(fim),
    [c('estado')]: ESTADO[p.estado],
    [c('valorestimado')]: valor,
    [c('motivorejeicao')]: p.motivo || null,
    [c('observacoes')]: `${marca} · ${p.assunto} · para ${p.testes}`,
    [nav('RegistadaPor')]: ut(p.m === 'T-07' ? gestor : funcionario),
  };
  if (VALIDADA.includes(p.estado)) corpo[nav('ValidadaPor')] = ut(gestor);
  if (p.estado === 'faturada') {
    // Fatura emitida pela regra do EvReq_Fatura_Preparar: salas e equipamentos ao preço por hora × horas, consumíveis ao preço
    // por unidade × (saídas − devolvidas), IVA de 23 % sobre o subtotal
    const sub = dois(linhas.reduce((s, l) => s + (l.r.tipo === 'consumivel' ? l.r.precoUnidade * (l.q - l.dev) : l.r.precoHora * horas), 0));
    const iva = dois(sub * 0.23);
    Object.assign(corpo, {
      [c('estadofatura')]: FATURA.emitida, [c('faturasubtotal')]: sub, [c('faturaiva')]: iva, [c('faturatotal')]: dois(sub + iva),
      [c('faturaemitidaem')]: iso(new Date(+fim + 24 * 3600000)),
      [nav('FaturaPreparadaPor')]: ut(funcionario), [nav('FaturaEmitidaPor')]: ut(gestor),
    });
  }
  const reserva = await chamar('POST', RES, corpo);
  const id = reserva[c('reservaid')];
  try {
    for (const l of linhas) {
      await chamar('POST', LIN, {
        [c('nome')]: l.r.tipo === 'consumivel' ? `${l.r.nome} (${l.q})` : l.r.nome,
        [c('inicio')]: iso(ini), [c('fim')]: iso(fim), [c('quantidade')]: l.q,
        [c('saidaem')]: p.saiu ? iso(ini) : null,
        [c('devolucaoem')]: p.voltou ? iso(fim) : null,
        [c('estadoequipamento')]: p.voltou ? BOM : null,
        [c('quantidadedevolvida')]: p.voltou && l.r.tipo === 'consumivel' ? l.dev : null,
        ...(p.saiu ? { [nav('SaidaPor')]: ut(funcionario) } : {}),
        ...(p.voltou ? { [nav('DevolucaoPor')]: ut(funcionario) } : {}),
        [nav('Reserva')]: `/${RES}(${id})`,
        [nav('Recurso')]: `/${REC}(${l.r.id})`,
      });
    }
    // Stock dos consumíveis que saíram, como no EvReq_Saida_Registar (desconta na saída, repõe as sobras na devolução)
    for (const l of linhas.filter((x) => x.r.tipo === 'consumivel' && p.saiu)) {
      const atual = Number((await get(`${REC}(${l.r.id})?$select=${c('stock')}`))[c('stock')] || 0);
      const novo = Math.max(0, atual - (l.q - l.dev));
      await chamar('PATCH', `${REC}(${l.r.id})`, { [c('stock')]: novo });
      l.r.stock = novo;
    }
  } catch (e) {
    try { await chamar('DELETE', `${RES}(${id})`); }
    catch (e2) { throw new Error(`${e.message}. E não foi possível apagar a reserva incompleta ${marca}: apaga-a na tabela Reserva, em make.powerapps.com, e corre outra vez. ${e2.message}`); }
    throw e;
  }
  if (ocupa) for (const l of linhas) if (l.r.tipo !== 'consumivel') ocupar(l.r.id, ini, fim);
  criadas[p.m] = id;
  salaDe[p.m] = linhas.find((l) => l.r.tipo === 'sala')?.r.nome;
  const quando = `${ini.toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}–${fim.toLocaleTimeString('pt-PT', { timeStyle: 'short' })}`;
  log.push(`${reserva[c('numero')] || ''} ${marca} (${p.testes}): ${p.estado}, ${quando}, ${cliente.nome}, ${linhas.map((l) => l.r.codigo + ' ' + l.r.nome + (l.r.tipo === 'consumivel' ? ' ×' + l.q : '')).join(' + ')}, ${valor.toFixed(2)} €`);
}

// Um ciclo novo de testes (a T-01 foi criada agora): repõe as condições que os testes anteriores desfizeram. O Projetor portátil
// volta a Em manutenção (o D2-T07 põe-no Disponível) e os Sacos de oferta voltam a 6 unidades, abaixo do mínimo (o D2-T06 repõe).
if ('T-01' in salaDe) {
  for (const [nome, corpo, texto] of [['Projetor portátil', { [c('estado')]: EST_REC.manutencao }, 'Em manutenção'], ['Sacos de oferta', { [c('stock')]: 6 }, 'stock 6 (mínimo 25)']]) {
    if (!recursos[nome]) continue;
    await chamar('PATCH', `${REC}(${recursos[nome].id})`, corpo);
    log.push(`${nome}: ${texto}, para os testes do D2`);
  }
}
const emManutencao = Object.values(recursos).filter((x) => x.tipo !== 'consumivel' && !x.disponivel && x.nome !== 'Projetor portátil').map((x) => x.nome);
if (emManutencao.length) log.push(`em manutenção (ficaram de fora das reservas): ${emManutencao.join(', ')}. Põe-nos Disponíveis em Recursos se já não precisares deles assim.`);

// 6 · Pedidos preenchidos na app (sem ficheiros) ----------------------------------------------------------------------------------
if (!contasCliente.length) log.push('pedidos: não há contas de Cliente ativas associadas a um cliente, por isso não criei pedidos');
else {
  const d = (n) => { const x = diaUtil(n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const PEDIDOS = [
    { m: 'P-01', estado: 'recebido', tipo: 'Reserva de sala', recurso: 'Sala Douro', dia: d(6), ini: '10:00', fim: '12:00', pessoas: 25, extra: 'Projetor e 25 garrafas de água', obs: 'Apresentação de resultados anuais' },
    { m: 'P-02', estado: 'analise', tipo: 'Requisição de equipamento', recurso: 'Câmara de vídeo 4K', dia: d(7), ini: '14:00', fim: '18:00', pessoas: 4, extra: 'Tripé e microfone de lapela', obs: 'Gravação de entrevistas' },
    { m: 'P-03', estado: 'recusado', tipo: 'Reserva de sala', recurso: 'Auditório Principal', dia: d(-3), ini: '09:00', fim: '18:00', pessoas: 350, extra: 'Sistema de som', obs: 'Congresso regional', motivo: 'O auditório comporta 200 pessoas e o pedido indica 350.' },
    { m: 'P-04', estado: 'convertido', tipo: 'Reserva de sala', recurso: 'Sala Arrábida', dia: d(1), ini: '14:00', fim: '18:00', pessoas: 20, extra: 'Projetor e 40 blocos de notas', obs: 'Formação de equipas', reserva: 'T-05' },
  ];
  for (const [i, x] of PEDIDOS.entries()) {
    const marca = `Teste ${x.m}`;
    const ja = (await get(`${PED}?$select=${c('numero')}&$filter=startswith(${c('observacoeslidas')},'${marca} ')`)).value[0];
    if (ja) { log.push(`pedido já existe: ${ja[c('numero')]} ${marca}`); continue; }
    // P-04 é do mesmo cliente da reserva T-05; os outros rodam pelas contas de Cliente que existem
    const conta = x.reserva ? (contasCliente.find((u) => u[`_${c('cliente')}_value`] === clienteDe(PLANO[4]).id) || contasCliente[0])
      : contasCliente[i % contasCliente.length];
    const cliente = clientes.find((k) => k.id === conta[`_${c('cliente')}_value`]) || { id: conta[`_${c('cliente')}_value`], nome: '(cliente da conta)', contacto: '' };
    if (x.reserva && !criadas[x.reserva]) { log.push(`${marca}: a reserva ${x.reserva} não foi criada, por isso o pedido também não`); continue; }
    const r = await chamar('POST', PED, {
      [nav('Cliente')]: `/${CLI}(${cliente.id})`, [nav('EnviadoPor')]: ut(conta),
      [c('estadopedido')]: PEDIDO[x.estado], [c('estadoleitura')]: PREENCHIDO_NA_APP,
      [c('tipopedidolido')]: x.tipo, [c('recursolido')]: (x.reserva && salaDe[x.reserva]) || x.recurso, [c('datalida')]: x.dia, [c('horainiciolida')]: x.ini, [c('horafimlida')]: x.fim,
      [c('pessoaslidas')]: x.pessoas, [c('equipamentolido')]: x.extra, [c('observacoeslidas')]: `${marca} · ${x.obs}`, [c('contactolido')]: cliente.contacto || conta[c('nome')],
      [c('camposemfalta')]: '', [c('avisosleitura')]: '', [c('motivorecusa')]: x.motivo || null,
      ...(x.reserva ? { [nav('Reserva')]: `/${RES}(${criadas[x.reserva]})` } : {}),
    });
    log.push(`${r[c('numero')] || ''} ${marca}: ${x.estado}, ${cliente.nome}${x.reserva ? ', ligado à reserva ' + x.reserva : ''}`);
  }
}

console.log(log.join('\n'));
({ log });
}
