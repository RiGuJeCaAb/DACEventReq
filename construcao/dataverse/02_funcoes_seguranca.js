// DACEventReq · Incremento 1 · 02 · Funções de segurança do Dataverse (menor privilégio, RNF06).
//
// Corre na consola do navegador, no endereço da organização, depois do 01_modelo.js. Idempotente: cada função fica
// exatamente com os privilégios da matriz abaixo (ReplacePrivilegesRole). Se acrescentares privilégios à mão no portal,
// uma nova execução tira-os, por isso muda a matriz aqui e volta a correr.
//
// Estas funções NÃO são os perfis da app. Os perfis (Cliente, Funcionário, Gestor) estão na coluna Perfil da tabela
// Utilizador e geridos dentro da app, com autenticação própria e sem Entra ID. Estas funções só se aplicam à identidade
// Microsoft que abre a app no Power Apps (a de quem publica e, se partilhar, a do docente). Na prática usa-se só a
// DACEventReq Abrir app, com «Utilizador Básico», para uma conta não administradora que abra a app.
// Profundidade: U = só os registos do próprio utilizador, O = toda a organização. Matriz: secção 8 do plano.
//
// Segurança de coluna: o resumo e o sal da palavra-passe, o testemunho de sessão e o código de recuperação estão protegidos
// (01_modelo.js) e não há perfil de segurança de colunas para os utilizadores da app. Quem os lê são os fluxos, que correm com
// a ligação do dono da solução. Um administrador do sistema lê tudo, e isso fica registado como risco no relatório.

{ // bloco: as declarações ficam só aqui dentro, por isso podes colar os três scripts no mesmo separador sem F5
const SOLUCAO = 'DACEventReq';
const API = '/api/data/v9.2/';
const H = { 'Content-Type': 'application/json; charset=utf-8', 'OData-MaxVersion': '4.0', 'OData-Version': '4.0', Accept: 'application/json', 'MSCRM.SolutionUniqueName': SOLUCAO };
const log = [];
const ler = (p) => fetch(API + p, { headers: { Accept: 'application/json' } }).then(async (r) => { if (!r.ok) throw new Error(`GET ${p} ${r.status} ${(await r.text()).slice(0, 300)}`); return r.json(); });
async function chamar(metodo, p, b) {
  const r = await fetch(API + p, { method: metodo, headers: { ...H, Prefer: 'return=representation' }, body: b ? JSON.stringify(b) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${metodo} ${p} ${r.status} ${t.slice(0, 600)}`);
  return t ? JSON.parse(t) : {};
}

const editor = (await ler("publishers?$select=customizationprefix&$filter=uniquename eq 'GesEventos'")).value[0];
if (!editor) throw new Error('Falta o editor GesEventos: corre primeiro o 01_modelo.js.');
const PFX = editor.customizationprefix;

// Letras: C criar, R ler, W alterar, D eliminar, A acrescentar (Append), T ser acrescentado (Append To), S atribuir, P partilhar.
// Cada entrada é 'letras:profundidade', separadas por espaço.
const MATRIZ = {
  'DACEventReq Cliente': {
    Cliente: 'R:U', Recurso: 'R:O', Reserva: 'R:U', LinhaReserva: 'R:U',
  },
  'DACEventReq Funcionário': {
    Utilizador: 'RT:O', Atividade: 'CA:U', Cliente: 'CRWAT:O', Recurso: 'RWAT:O', Reserva: 'CRWATS:O', LinhaReserva: 'CRWAT:O',
  },
  'DACEventReq Gestor': {
    Utilizador: 'RT:O', Sessao: 'R:O', Atividade: 'CRA:O', Cliente: 'CRWDATSP:O', Recurso: 'CRWDATSP:O', Reserva: 'CRWDATSP:O', LinhaReserva: 'CRWDATSP:O',
  },
  // A que se dá a uma identidade Microsoft não administradora que abra a app (por exemplo a do docente): só lê o que os
  // ecrãs leem diretamente (Utilizadores, Clientes, Recursos, Reservas e Linhas de reserva). Tudo o que escreve passa pelos
  // fluxos, com o perfil da sessão.
  'DACEventReq Abrir app': {
    Utilizador: 'R:O', Cliente: 'R:O', Recurso: 'R:O', Reserva: 'R:O', LinhaReserva: 'R:O',
  },
};
const VERBO = { C: 'Create', R: 'Read', W: 'Write', D: 'Delete', A: 'Append', T: 'AppendTo', S: 'Assign', P: 'Share' };
const PROF = { U: 'Basic', O: 'Global' };

// Unidade de negócio raiz (as funções criam-se nela e herdam-se nas outras)
const raiz = (await ler('businessunits?$select=businessunitid&$filter=_parentbusinessunitid_value eq null')).value[0].businessunitid;

// Nomes dos privilégios precisos, por exemplo prvCreategev_Reserva
const pedidos = [];
for (const tabelas of Object.values(MATRIZ)) {
  for (const [t, regra] of Object.entries(tabelas)) {
    const [letras] = regra.split(':');
    for (const l of letras) pedidos.push(`prv${VERBO[l]}${PFX}_${t}`);
  }
}
const ids = {};
const unicos = [...new Set(pedidos)];
for (let i = 0; i < unicos.length; i += 20) {
  const filtro = unicos.slice(i, i + 20).map((n) => `name eq '${n}'`).join(' or ');
  for (const p of (await ler(`privileges?$select=privilegeid,name&$filter=${encodeURIComponent(filtro)}`)).value) ids[p.name.toLowerCase()] = p.privilegeid;
}
const faltam = unicos.filter((n) => !ids[n.toLowerCase()]);
if (faltam.length) throw new Error('Privilégios não encontrados (as tabelas existem e estão publicadas?): ' + faltam.join(', '));

for (const [funcao, tabelas] of Object.entries(MATRIZ)) {
  let papel = (await ler(`roles?$select=roleid&$filter=${encodeURIComponent(`name eq '${funcao}' and _businessunitid_value eq ${raiz}`)}`)).value[0];
  if (!papel) {
    papel = await chamar('POST', 'roles', { name: funcao, description: `Função da app DACEventReq (${funcao.replace('DACEventReq ', '')}). Dar junto com «Utilizador Básico».`, 'businessunitid@odata.bind': `/businessunits(${raiz})` });
    log.push('função criada ' + funcao);
  } else log.push('função existe ' + funcao);
  const privilegios = [];
  for (const [t, regra] of Object.entries(tabelas)) {
    const [letras, p] = regra.split(':');
    for (const l of letras) privilegios.push({ Depth: PROF[p], PrivilegeId: ids[`prv${VERBO[l]}${PFX}_${t}`.toLowerCase()], BusinessUnitId: raiz });
  }
  await chamar('POST', `roles(${papel.roleid})/Microsoft.Dynamics.CRM.ReplacePrivilegesRole`, { Privileges: privilegios });
  log.push(`  ${privilegios.length} privilégios`);
}
console.log(log.join('\n'));
log;
}
