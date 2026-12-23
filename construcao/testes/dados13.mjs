// Corre o 13_dados_testes.js a seco contra um Dataverse em memória (clientes e recursos do 05, um Gestor, um Funcionário e
// um Cliente) e verifica: todas as reservas com linhas, nenhuma sobreposição ativa, faturas com IVA de 23 %, idempotência.
// Uso: node construcao/testes/dados13.mjs (sai com código 1 se alguma verificação falhar).
import fs from 'fs';
const OPC = 727270000, P = 'gev';
const sets = { Cliente: 'gev_clientes', Recurso: 'gev_recursos', Reserva: 'gev_reservas', LinhaReserva: 'gev_linhareservas', Utilizador: 'gev_utilizadors', PedidoCliente: 'gev_pedidoclientes' };
const T = Object.fromEntries(Object.values(sets).map((s) => [s, []]));
let seq = 1; const guid = () => `00000000-0000-0000-0000-${String(seq++).padStart(12, '0')}`;
const idk = (s) => Object.keys(sets).find((k) => sets[k] === s).toLowerCase() + 'id';
const ins = (s, o) => { o[`gev_${idk(s)}`] = guid(); T[s].push(o); return o; };
// dados do 05 e contas
const nifs = ['INT-MARKETING','INT-RH','INT-FINANCEIRA','INT-COMERCIAL','509812376','513274650','507643186','518930246','504127969','515682039','506398714','512745307'];
nifs.forEach((n, i) => ins(sets.Cliente, { gev_nome: 'Cliente ' + i, gev_nif: n, gev_email: i === 6 ? null : `c${i}@x.example`, gev_telefone: '210' }));
const s05 = fs.readFileSync(new URL('../dataverse/05_dados_exemplo.js', import.meta.url), 'utf8');
let n = 0;
for (const m of s05.matchAll(/\['([^']+)', '(disponivel|manutencao)', (\w+), (\w+|'[^']*'), (\w+|[\d.]+)(?:, (\w+), (\w+))?\]/g)) {
  const nome = m[1]; const tipo = /^Sala|Auditório|Estúdio/.test(nome) ? 0 : /lm|Ecrã|som|microfones|Câmara|Portátil|Videowall|Kit/.test(nome) ? 1 : 2;
  ins(sets.Recurso, { gev_nome: nome, gev_codigo: ['SL','EQ','CN'][tipo] + '-' + String(++n).padStart(4,'0'), gev_tipo: OPC + tipo, gev_estado: m[2] === 'manutencao' ? OPC + 1 : OPC,
    gev_precohora: tipo < 2 ? Number(m[5]) : null, gev_stock: tipo === 2 ? Number(m[6]) : null, gev_stockminimo: tipo === 2 ? Number(m[7]) : null, gev_precounidade: nome === 'Pilhas AA' ? 0.95 : null });
}
const cli = T[sets.Cliente];
ins(sets.Utilizador, { gev_nome: 'Gestor', gev_perfil: OPC + 2, gev_estadoconta: OPC + 1, createdon: 1 });
ins(sets.Utilizador, { gev_nome: 'Func', gev_perfil: OPC + 1, gev_estadoconta: OPC + 1, createdon: 2 });
ins(sets.Utilizador, { gev_nome: 'Cli', gev_perfil: OPC, gev_estadoconta: OPC + 1, _gev_cliente_value: cli[5].gev_clienteid, createdon: 3 });
// reserva existente a ocupar a Sala Arrábida? (não existe ainda) -> ocupa Sala Atlântico agora
const now = new Date(); const ini = new Date(now); ini.setMinutes(0,0,0); const fim = new Date(+ini + 8*3600e3);
const rAt = T[sets.Recurso].find((r) => r.gev_nome === 'Sala Atlântico');
const resX = ins(sets.Reserva, { gev_estado: OPC + 1, gev_observacoes: 'x' });
ins(sets.LinhaReserva, { _gev_recurso_value: rAt.gev_recursoid, _gev_reserva_value: resX.gev_reservaid, gev_inicio: ini.toISOString(), gev_fim: fim.toISOString() });
const bind = (o) => { for (const k of Object.keys(o)) if (k.endsWith('@odata.bind')) { const col = k.split('@')[0].toLowerCase(); const v = o[k].match(/\(([^)]+)\)/)[1]; o[`_${col}_value`] = v; delete o[k]; } return o; };
const attrs = { recurso: ['gev_precounidade'], reserva: ['gev_estadofatura'], linhareserva: ['gev_quantidadedevolvida'] };
function filtra(rows, f) {
  if (!f) return rows;
  const conds = f.split(' and ');
  return rows.filter((r) => conds.every((cd) => {
    let m;
    if ((m = cd.match(/^startswith\((\w+),'(.*)'\)$/))) return String(r[m[1]] ?? '').startsWith(m[2].replace(/''/g, "'"));
    if ((m = cd.match(/^contains\((\w+),'(.*)'\)$/))) return String(r[m[1]] ?? '').includes(m[2]);
    if ((m = cd.match(/^(\w+) eq '(.*)'$/))) return r[m[1]] === m[2].replace(/''/g, "'");
    if ((m = cd.match(/^(\w+) eq (\d+)$/))) return r[m[1]] === Number(m[2]);
    throw new Error('filtro? ' + cd);
  }));
}
const resp = (st, b) => ({ ok: st < 300, status: st, text: async () => (b === undefined ? '' : JSON.stringify(b)), json: async () => b });
globalThis.fetch = async (u, o = {}) => {
  const url = new URL(u, 'https://org.example'); const p = decodeURIComponent(url.pathname.replace('/api/data/v9.2/', '')); const q = Object.fromEntries(url.searchParams);
  const m = o.method || 'GET';
  if (p === 'publishers') return resp(200, { value: [{ customizationprefix: P, customizationoptionvalueprefix: 72727 }] });
  let mm;
  if ((mm = p.match(/^EntityDefinitions\(LogicalName='gev_(\w+)'\)\/Attributes\(LogicalName='(\w+)'\)/))) return resp((attrs[mm[1]] || []).includes(mm[2]) ? 200 : 404, {});
  if ((mm = p.match(/^EntityDefinitions\(LogicalName='gev_(\w+)'\)/))) { const k = Object.keys(sets).find((x) => x.toLowerCase() === mm[1]); return resp(200, { EntitySetName: sets[k] }); }
  if ((mm = p.match(/^(\w+)\(([^)]+)\)$/))) { const row = T[mm[1]].find((r) => r[`gev_${idk(mm[1])}`] === mm[2]); if (!row) return resp(404);
    if (m === 'GET') return resp(200, row); if (m === 'PATCH') { Object.assign(row, bind(JSON.parse(o.body))); return resp(200, row); }
    if (m === 'DELETE') { T[mm[1]].splice(T[mm[1]].indexOf(row), 1); return resp(204); } }
  if (T[p]) {
    if (m === 'POST') { const b = bind(JSON.parse(o.body)); if (p === sets.Reserva) b.gev_numero = 'R-' + String(T[p].length + 100); if (p === sets.PedidoCliente) b.gev_numero = 'P-' + String(T[p].length + 2000);
      for (const [k, v] of Object.entries(b)) if (v === undefined) throw new Error('undefined ' + k);
      return resp(201, ins(p, b)); }
    let rows = filtra(T[p], q.$filter);
    if (q.$expand) rows = rows.map((r) => ({ ...r, gev_Reserva: T[sets.Reserva].find((x) => x.gev_reservaid === r._gev_reserva_value) }));
    return resp(200, { value: rows });
  }
  throw new Error('rota? ' + m + ' ' + p);
};
const codigo = fs.readFileSync(new URL('../dataverse/13_dados_testes.js', import.meta.url), 'utf8');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const erros = [];
const calado = { log: () => {} };
await new AsyncFunction('console', codigo.replace(/\(\{ log \}\);\s*\}\s*$/, 'return log; }'))(calado);
// verificações
const res = T[sets.Reserva].filter((r) => r.gev_observacoes?.startsWith('Teste'));
for (const r of res) { const ls = T[sets.LinhaReserva].filter((l) => l._gev_reserva_value === r.gev_reservaid); if (!ls.length) erros.push('sem linhas: ' + r.gev_observacoes); }
// sobreposições ativas
const L = T[sets.LinhaReserva].filter((l) => { const e = T[sets.Reserva].find((x) => x.gev_reservaid === l._gev_reserva_value).gev_estado; return e !== OPC + 5 && e !== OPC + 6; });
for (const a of L) for (const b of L) if (a !== b && a._gev_recurso_value === b._gev_recurso_value && T[sets.Recurso].find(x=>x.gev_recursoid===a._gev_recurso_value).gev_tipo !== OPC+2 && new Date(a.gev_inicio) < new Date(b.gev_fim) && new Date(b.gev_inicio) < new Date(a.gev_fim)) erros.push('sobreposto: ' + a.gev_nome);
const f = res.filter((r) => r.gev_estadofatura); f.forEach((r) => { if (Math.abs(r.gev_faturaiva - Math.round(r.gev_faturasubtotal * 23) / 100) > 0.005 || Math.abs(r.gev_faturatotal - r.gev_faturasubtotal - r.gev_faturaiva) > 0.005) erros.push('fatura: ' + r.gev_observacoes); });
if (res.length !== 17) erros.push(`reservas: ${res.length} em vez de 17`);
if (T[sets.PedidoCliente].length !== 4) erros.push('pedidos: ' + T[sets.PedidoCliente].length);
const cafe = T[sets.LinhaReserva].find((l) => l.gev_quantidade === 10 && l.gev_quantidadedevolvida === 3);
if (!cafe) erros.push('falta a linha do D4-T12 (10 saídas, 3 devolvidas)');
// segunda corrida: idempotente
const n1 = T[sets.Reserva].length, n2 = T[sets.Recurso].length, n3 = T[sets.PedidoCliente].length;
await new AsyncFunction('console', codigo.replace(/\(\{ log \}\);\s*\}\s*$/, 'return log; }'))(calado);
if (!(n1 === T[sets.Reserva].length && n2 === T[sets.Recurso].length && n3 === T[sets.PedidoCliente].length)) erros.push('a segunda corrida criou registos');
if (erros.length) { console.error(erros.join('\n')); process.exit(1); }
console.log(`ok · 13 a seco: ${res.length} reservas, ${T[sets.PedidoCliente].length} pedidos, sem sobreposições, idempotente`);
