// DACEventReq · Dados de exemplo · 06 · Quatro reservas fictícias por cliente, para testar listas, filtros, estados e conflitos.
//
// Corre na consola do navegador, no endereço da organização, depois do 05 (lê os clientes pelo NIF e os recursos pelo nome).
// Cria 48 reservas: duas no passado (Concluída, Faturada, Cancelada ou Rejeitada) e duas a partir de hoje (Em uso hoje,
// Confirmada, Por validar, Rejeitada ou Cancelada) para cada um dos 12 clientes, com salas, equipamentos e consumíveis.
// As datas contam a partir do dia em que corres o script, em dias úteis, das 09:00 às 13:00 ou das 14:00 às 18:00.
// Nenhum recurso fica com duas reservas ativas (Por validar, Confirmada, Em uso) ao mesmo tempo, nem com as que já existiam no
// ambiente: o script lê as linhas ativas e salta os recursos ocupados nesse horário. Os conflitos testas tu, ao criar na app
// uma reserva por cima de uma destas. Só usa recursos no estado Disponível e nunca pede mais consumíveis do que o stock.
//
// Idempotente: cada reserva leva nas observações uma marca própria («Exemplo E-01» a «Exemplo E-48»). Se já existir uma reserva
// com essa marca, fica como está, mesmo que corras o script noutro dia. Para recomeçar, apaga as reservas «Exemplo E-» na
// tabela Reserva, em make.powerapps.com (a app não apaga registos).
// Não cria contas: «Registada por» e «Validada por» ficam vazios. O valor estimado é horas × preço/hora das
// salas e dos equipamentos. Os consumíveis ficam de fora, porque o preço por unidade só chegou depois, com o 12 (desde aí o fluxo
// EvReq_Reserva_Criar também os soma).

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

// 0 · Prefixo, valores das escolhas e conjuntos de entidades (lidos do ambiente) -----------------------------------------
const editor = (await get("publishers?$select=customizationprefix,customizationoptionvalueprefix&$filter=uniquename eq 'GesEventos'")).value[0];
if (!editor) throw new Error('Falta o editor GesEventos: corre primeiro o 01_modelo.js.');
const PFX = editor.customizationprefix;
const OPC = editor.customizationoptionvalueprefix * 10000;
const c = (n) => `${PFX}_${n}`.toLowerCase();
const conjunto = async (t) => (await get(`EntityDefinitions(LogicalName='${c(t)}')?$select=EntitySetName`)).EntitySetName;
const CLI = await conjunto('Cliente');
const REC = await conjunto('Recurso');
const RES = await conjunto('Reserva');
const LIN = await conjunto('LinhaReserva');
// Escolhas pela ordem do 01_modelo.js
const TIPO_RECURSO = { [OPC]: 'sala', [OPC + 1]: 'equipamento', [OPC + 2]: 'consumivel' };
const DISPONIVEL = OPC;
const TIPO_PEDIDO = { sala: OPC, equipamento: OPC + 1 };
const ORIGEM = [OPC, OPC + 1, OPC + 2, OPC + 3]; // E-mail, Telefone, Presencial, Área do cliente
const ESTADO = { porvalidar: OPC, confirmada: OPC + 1, emuso: OPC + 2, concluida: OPC + 3, faturada: OPC + 4, rejeitada: OPC + 5, cancelada: OPC + 6 };
const EQUIP_BOM = OPC;
const aspas = (s) => s.replace(/'/g, "''");

// 1 · Clientes e recursos do 05 ---------------------------------------------------------------------------------------------
const NIFS = ['INT-MARKETING', 'INT-RH', 'INT-FINANCEIRA', 'INT-COMERCIAL', '509812376', '513274650', '507643186', '518930246',
  '504127969', '515682039', '506398714', '512745307'];
const clientes = [];
for (const nif of NIFS) {
  const r = (await get(`${CLI}?$select=${c('clienteid')},${c('nome')}&$filter=${c('nif')} eq '${aspas(nif)}'`)).value[0];
  if (!r) throw new Error(`Falta o cliente com NIF ${nif}: corre primeiro o 05_dados_exemplo.js.`);
  clientes.push({ id: r[c('clienteid')], nome: r[c('nome')], interno: nif.startsWith('INT-') });
}
const NOMES_RECURSOS = {
  sala: ['Auditório Principal', 'Sala Atlântico', 'Sala Douro', 'Sala Tejo', 'Sala Mondego', 'Sala Minho', 'Sala Sado', 'Sala Guadiana',
    'Sala de Formação 1', 'Estúdio de Gravação'],
  equipamento: ['Projetor laser 6000 lm', 'Ecrã de projeção 3 m', 'Sistema de som 2 kW', 'Kit de 4 microfones sem fios', 'Câmara de vídeo 4K',
    'Portátil de apresentação', 'Videowall 2x2', 'Kit de tradução simultânea', 'Kit de iluminação de palco', 'Kit de videoconferência'],
  consumivel: ['Garrafas de água 33 cl', 'Blocos de notas A5', 'Canetas com logótipo', 'Crachás em PVC', 'Cordões para crachá', 'Pilhas AA',
    'Marcadores para flipchart', 'Blocos de flipchart', 'Copos reutilizáveis', 'Fita adesiva de sinalização'],
};
const recursos = { sala: [], equipamento: [], consumivel: [] };
for (const [tipo, nomes] of Object.entries(NOMES_RECURSOS)) {
  for (const nome of nomes) {
    const achados = (await get(`${REC}?$select=${c('recursoid')},${c('nome')},${c('tipo')},${c('estado')},${c('precohora')},${c('stock')}&$filter=${c('nome')} eq '${aspas(nome)}'`)).value;
    if (achados.length > 1) { log.push(`há ${achados.length} recursos com o nome ${nome} (fica de fora, para não escolher um ao acaso)`); continue; }
    const r = achados[0];
    if (!r) { log.push(`recurso em falta (fica de fora): ${nome}`); continue; }
    if (r[c('estado')] !== DISPONIVEL) { log.push(`recurso não disponível (fica de fora): ${nome}`); continue; }
    if (TIPO_RECURSO[r[c('tipo')]] !== tipo) { log.push(`recurso com outro tipo (fica de fora): ${nome}`); continue; }
    recursos[tipo].push({ id: r[c('recursoid')], nome, preco: Number(r[c('precohora')] || 0), stock: r[c('stock')] });
  }
}
for (const [tipo, lista] of Object.entries(recursos)) if (!lista.length) throw new Error(`Não há nenhum recurso disponível do tipo ${tipo}.`);
// Linhas ativas que já existem (de reservas Por validar, Confirmada ou Em uso), para não reservar um recurso ocupado
const ATIVAS = new Set([OPC, OPC + 1, OPC + 2]);
const ocupado = {}; // id do recurso -> [[início, fim], ...]
const ocupar = (id, ini, fim) => (ocupado[id] ??= []).push([+ini, +fim]);
const livre = (id, ini, fim) => !(ocupado[id] || []).some(([a, b]) => a < +fim && +ini < b);
for (let r = await get(`${LIN}?$select=_${c('recurso')}_value,${c('inicio')},${c('fim')}&$expand=${PFX}_Reserva($select=${c('estado')})`); ; r = await get(r['@odata.nextLink'])) {
  for (const l of r.value) if (ATIVAS.has(l[`${PFX}_Reserva`]?.[c('estado')])) ocupar(l[`_${c('recurso')}_value`], new Date(l[c('inicio')]), new Date(l[c('fim')]));
  if (!r['@odata.nextLink']) break;
}

// 2 · Horários: um por reserva, em dias úteis a contar de hoje ---------------------------------------------------------------
const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
function diaUtil(passos) { // passos < 0 para trás, > 0 para a frente, só dias úteis
  const d = new Date(hoje);
  for (let i = 0; i < Math.abs(passos);) { d.setDate(d.getDate() + Math.sign(passos)); if (d.getDay() % 6 !== 0) i++; }
  return d;
}
function horario(dia, tarde) {
  const ini = new Date(dia); ini.setHours(tarde ? 14 : 9, 0, 0, 0);
  const fim = new Date(dia); fim.setHours(tarde ? 18 : 13, 0, 0, 0);
  return [ini, fim];
}

// Estados: as 24 do passado e as 24 a partir de hoje. As duas primeiras estão Em uso e decorrem agora (começaram há uma hora
// e acabam daqui a três), por isso aparecem como em uso a qualquer hora em que corras o script, mesmo ao fim de semana.
const PASSADO = ['concluida', 'faturada', 'concluida', 'cancelada', 'faturada', 'concluida', 'rejeitada', 'faturada', 'concluida', 'cancelada',
  'faturada', 'rejeitada', 'concluida', 'faturada', 'concluida', 'cancelada', 'faturada', 'rejeitada', 'concluida', 'faturada',
  'cancelada', 'concluida', 'rejeitada', 'faturada'];
const FUTURO = ['emuso', 'emuso', 'confirmada', 'porvalidar', 'confirmada', 'porvalidar', 'confirmada', 'rejeitada', 'porvalidar', 'confirmada',
  'porvalidar', 'confirmada', 'cancelada', 'porvalidar', 'confirmada', 'porvalidar', 'confirmada', 'rejeitada', 'porvalidar', 'confirmada',
  'porvalidar', 'confirmada', 'porvalidar', 'confirmada'];
const MOTIVOS = ['O espaço pedido não comporta o número de participantes indicado.', 'Falta o comprovativo de pagamento do sinal.',
  'O evento não se enquadra nas regras de utilização dos espaços.', 'Pedido em duplicado de outro já confirmado.'];
const ASSUNTOS = ['Reunião de equipa', 'Formação interna', 'Apresentação a clientes', 'Workshop', 'Conferência de imprensa', 'Sessão de esclarecimento',
  'Lançamento de produto', 'Assembleia geral', 'Gravação de conteúdos', 'Torneio', 'Jornada de portas abertas', 'Jantar de gala'];

// 3 · Reservas ---------------------------------------------------------------------------------------------------------------
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
const roda = (lista, n) => lista[n % lista.length];
for (let n = 0; n < 48; n++) {
  const cliente = clientes[n % 12];
  const passado = n < 24;
  const k = passado ? n : n - 24;
  // passado: 12 dias úteis para trás, dois horários por dia; futuro: agora (as Em uso) e os 11 dias úteis seguintes
  let ini, fim;
  if (passado || k >= 2) [ini, fim] = horario(diaUtil(passado ? -(Math.floor(k / 2) + 1) : Math.floor(k / 2)), k % 2 === 1);
  else { ini = new Date(); ini.setMinutes(0, 0, 0); ini.setHours(ini.getHours() - 1); fim = new Date(+ini + 4 * 3600000); }
  const estado = passado ? PASSADO[k] : FUTURO[k];
  const marca = `Exemplo E-${String(n + 1).padStart(2, '0')}`;
  const existe = async () => (await get(`${RES}?$select=${c('reservaid')}&$filter=startswith(${c('observacoes')},'${marca} ')`)).value.length > 0;
  if (await existe()) { log.push(`reserva já existe: ${marca} (${cliente.nome})`); continue; }

  // Composição: 0 só sala, 1 sala + equipamento + consumível, 2 só equipamento (requisição), 3 sala + dois consumíveis.
  // Roda também com a volta, para cada cliente ter as quatro composições.
  const tipo = (n + Math.floor(n / 12)) % 4;
  // Cada linha usa o primeiro recurso, a partir da posição n, que não está já na reserva e, se a reserva for ativa, está livre
  const ativa = ['porvalidar', 'confirmada', 'emuso'].includes(estado);
  const linhas = [];
  const escolher = (tipoRecurso, desde, q) => {
    const lista = recursos[tipoRecurso];
    for (let i = 0; i < lista.length; i++) {
      const r = lista[(desde + i) % lista.length];
      if (linhas.some((l) => l.r === r) || (ativa && !livre(r.id, ini, fim))) continue;
      const consumivel = tipoRecurso === 'consumivel';
      if (consumivel && !(r.stock >= 1)) continue;
      return linhas.push({ r, q: consumivel ? Math.min(q, r.stock) : 1, consumivel });
    }
    log.push(`${marca}: sem ${tipoRecurso} livre neste horário (linha fica de fora)`);
  };
  if (tipo !== 2) escolher('sala', n, 1);
  if (tipo === 1 || tipo === 2) escolher('equipamento', n, 1);
  if (tipo === 2) escolher('equipamento', n + 3, 1);
  if (tipo === 1 || tipo === 3) escolher('consumivel', n, 20 + (n % 5) * 20);
  if (tipo === 3) escolher('consumivel', n + 4, 10 + (n % 3) * 10);
  if (!linhas.length) { log.push(`${marca}: nenhum recurso livre, reserva não criada`); continue; }
  const horas = (fim - ini) / 3600000;
  const valor = Math.round(linhas.filter((l) => !l.consumivel).reduce((s, l) => s + l.r.preco * horas, 0) * 100) / 100;

  const corpo = {
    [`${PFX}_Cliente@odata.bind`]: `/${CLI}(${cliente.id})`,
    [c('tipopedido')]: linhas.some((l) => recursos.sala.includes(l.r)) ? TIPO_PEDIDO.sala : TIPO_PEDIDO.equipamento,
    [c('origem')]: cliente.interno ? roda(ORIGEM.slice(0, 3), n) : roda(ORIGEM, n),
    [c('inicio')]: iso(ini), [c('fim')]: iso(fim),
    [c('estado')]: ESTADO[estado],
    [c('valorestimado')]: valor,
    [c('motivorejeicao')]: estado === 'rejeitada' ? roda(MOTIVOS, n) : null,
    [c('observacoes')]: `${marca} · ${roda(ASSUNTOS, n)}${estado === 'cancelada' ? ' · cancelada a pedido do cliente' : ''}`,
  };
  let reserva;
  try { reserva = await chamar('POST', RES, corpo); }
  catch (e) { if (!(await existe())) throw e; log.push(`reserva já existe (criada entretanto): ${marca}`); continue; }
  const id = reserva[c('reservaid')];
  try {
    for (const l of linhas) {
      const equipamento = recursos.equipamento.includes(l.r);
      const saiu = equipamento && ['emuso', 'concluida', 'faturada'].includes(estado);
      const voltou = equipamento && ['concluida', 'faturada'].includes(estado);
      await chamar('POST', LIN, {
        [c('nome')]: l.consumivel ? `${l.r.nome} (${l.q})` : l.r.nome,
        [c('inicio')]: iso(ini), [c('fim')]: iso(fim), [c('quantidade')]: l.q,
        [c('saidaem')]: saiu ? iso(ini) : null,
        [c('devolucaoem')]: voltou ? iso(fim) : null,
        [c('estadoequipamento')]: voltou ? EQUIP_BOM : null,
        [`${PFX}_Reserva@odata.bind`]: `/${RES}(${id})`,
        [`${PFX}_Recurso@odata.bind`]: `/${REC}(${l.r.id})`,
      });
    }
  } catch (e) {
    // Como no fluxo: uma reserva sem as linhas todas não fica (as linhas já criadas vão com ela, em cascata)
    try { await chamar('DELETE', `${RES}(${id})`); }
    catch (e2) { throw new Error(`${e.message}. E não foi possível apagar a reserva incompleta ${marca}: apaga-a na tabela Reserva, em make.powerapps.com, e corre outra vez. ${e2.message}`); }
    throw e;
  }
  if (ativa) for (const l of linhas) ocupar(l.r.id, ini, fim);
  log.push(`reserva ${reserva[c('numero')] || ''} ${marca} criada: ${cliente.nome}, ${estado}, ${linhas.length} linha(s), ${valor} €`);
}

console.log(log.join('\n'));
({ log });
}
