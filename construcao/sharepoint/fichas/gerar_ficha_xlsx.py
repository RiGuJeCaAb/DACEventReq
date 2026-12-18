# Gera a ficha de pedido em Excel (construcao/sharepoint/modelos/Ficha_pedido_GesEventos.xlsx). Uso: python3 gerar_ficha_xlsx.py <saida.xlsx>
# Depois de mudar a ficha, volta a meter o Base64 no 07_site_pedidos.js. A coluna Campo e a folha «Pedido» não mudam: é por elas que o /api/ler-ficha lê.
import sys, datetime
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.table import Table, TableStyleInfo
from openpyxl.workbook.defined_name import DefinedName
V, VE, VF, T, TS, TERRA, TF, FUNDO, BR = '2F6B4F','1F4A36','E2EEE7','1C2B33','5A6770','E9C27A','F6EBD6','F6F4EF','FFFFFF'
wb = Workbook(); ws = wb.active; ws.title = 'Pedido'
ws.sheet_view.showGridLines = False
ws.column_dimensions['A'].width = 30; ws.column_dimensions['B'].width = 62
f = lambda c: PatternFill('solid', fgColor=c)
linha = Side(style='thin', color='C9D3CE'); verde = Side(style='medium', color=V)
def banda(r, txt, fonte, fundo, altura):
    ws.merge_cells(f'A{r}:B{r}'); c = ws[f'A{r}']; c.value = txt; c.font = fonte; c.fill = f(fundo)
    c.alignment = Alignment(vertical='center', indent=1, wrap_text=True); ws[f'B{r}'].fill = f(fundo); ws.row_dimensions[r].height = altura
banda(1, 'DACEventReq  ·  GesEventos S.A.', Font(name='Open Sans', size=10, bold=True, color=TERRA), VE, 22)
banda(2, 'Ficha de pedido de sala e equipamento', Font(name='Open Sans', size=18, bold=True, color=BR), VE, 40)
banda(3, 'Escreve só na coluna Valor e não mudes o texto da coluna Campo: a app lê esta ficha sozinha. '
         'As linhas a verde são obrigatórias. Junta depois a ficha em «Os meus pedidos › Enviar pedido».',
      Font(name='Open Sans', size=10, color=T), TF, 46)
ws.row_dimensions[4].height = 8
for col, txt in (('A', 'Campo'), ('B', 'Valor')):
    c = ws[f'{col}5']; c.value = txt; c.font = Font(name='Open Sans', size=10, bold=True, color=BR); c.fill = f(V)
    c.alignment = Alignment(vertical='center', indent=1)
ws.row_dimensions[5].height = 22
campos = [  # (rótulo igual ao da ficha antiga, obrigatório, dica, altura)
    ('Tipo de pedido', True, 'Escolhe na lista: Reserva de sala, Requisição de equipamento ou Sala e equipamento.', 26),
    ('Recurso', True, 'Escolhe na lista a sala ou o equipamento, como aparecem na Disponibilidade da app.', 26),
    ('Data', True, 'Dia do pedido, por exemplo 22/12/2026. Só de hoje em diante.', 26),
    ('Início', True, 'Escolhe a hora na lista, de meia em meia hora.', 26),
    ('Fim', True, 'Escolhe a hora na lista. Tem de ser depois do início.', 26),
    ('Pessoas', False, 'Número inteiro de pessoas previstas.', 26),
    ('Equipamento extra', False, 'Projetor, microfones, mesas… o que precisares além do recurso.', 44),
    ('Observações', False, 'Tudo o que a equipa deva saber.', 64),
    ('Contacto', False, 'Telefone ou e-mail para a equipa falar contigo.', 26),
]
celula = {}
for i, (rot, obr, dica, alt) in enumerate(campos):
    r = 6 + i; a, b = ws[f'A{r}'], ws[f'B{r}']; celula[rot] = f'B{r}'
    a.value = rot; a.font = Font(name='Open Sans', size=11, bold=True, color=VE if obr else T)
    a.fill = f(VF if obr else FUNDO); a.alignment = Alignment(vertical='center', indent=1)
    b.font = Font(name='Open Sans', size=11, color=T); b.alignment = Alignment(vertical='top' if alt > 30 else 'center', wrap_text=True, indent=1)
    b.fill = f(BR)
    a.border = Border(left=verde if obr else linha, top=linha, bottom=linha, right=linha)
    b.border = Border(top=linha, bottom=linha, right=linha, left=linha)
    ws.row_dimensions[r].height = alt
    dv = DataValidation(type=None, allow_blank=True, showInputMessage=True, promptTitle=rot[:32], prompt=dica[:255]); ws.add_data_validation(dv); dv.add(b)
ultima = 6 + len(campos) - 1
# Listas e regras: os valores continuam a ser os que a app conhece. As horas ficam em texto para o Excel não as passar a fração de dia.
tipos = DataValidation(type='list', formula1='"Reserva de sala,Requisição de equipamento,Sala e equipamento"', allow_blank=True,
                       showErrorMessage=True, errorTitle='Tipo de pedido', error='Escolhe um dos três tipos da lista.',
                       showInputMessage=True, promptTitle='Tipo de pedido', prompt=campos[0][2])
horas = ','.join(f'{(7*60+30*k)//60:02d}:{(30*k)%60:02d}' for k in range(33))
hora_dv = lambda rot, dica: DataValidation(type='list', formula1=f'"{horas}"', allow_blank=True, showErrorMessage=True, errorTitle=rot,
                                           error='Escolhe uma hora da lista (07:00 a 23:00, de meia em meia hora).', showInputMessage=True, promptTitle=rot, prompt=dica)
pessoas = DataValidation(type='whole', operator='between', formula1='1', formula2='99999', allow_blank=True, showErrorMessage=True,
                         errorTitle='Pessoas', error='Escreve um número inteiro.', showInputMessage=True, promptTitle='Pessoas', prompt=campos[5][2])
data = DataValidation(type='date', operator='greaterThanOrEqual', formula1='TODAY()', allow_blank=True, showErrorMessage=True,
                      errorTitle='Data', error='Escreve um dia de hoje em diante, por exemplo 22/12/2026.', showInputMessage=True, promptTitle='Data', prompt=campos[2][2])
# As validações com lista substituem a só de dica nessas células
ws.data_validations.dataValidation = [d for d in ws.data_validations.dataValidation if str(d.sqref) not in
                                      (celula['Tipo de pedido'], celula['Início'], celula['Fim'], celula['Pessoas'], celula['Data'])]
for dv, cel in ((tipos, 'Tipo de pedido'), (hora_dv('Início', campos[3][2]), 'Início'), (hora_dv('Fim', campos[4][2]), 'Fim'), (pessoas, 'Pessoas'), (data, 'Data')):
    ws.add_data_validation(dv); dv.add(celula[cel])
# Recurso: lista da folha escondida «Listas» (tabela tblRecursos). O fluxo EvReq_Modelos_Recursos (08) reescreve-a a partir do
# Dataverse sempre que um recurso muda. Aqui vão os recursos de exemplo do 05 (salas e equipamentos), para a ficha nunca sair vazia.
# Aviso em vez de erro: se a lista estiver atrasada, o Cliente pode escrever outro nome.
RECURSOS_EXEMPLO = ['Auditório Principal', 'Sala Atlântico', 'Sala Douro', 'Sala Tejo', 'Sala Mondego', 'Sala Minho', 'Sala Sado',
                    'Sala Guadiana', 'Sala de Formação 1', 'Estúdio de Gravação', 'Projetor laser 6000 lm', 'Ecrã de projeção 3 m',
                    'Sistema de som 2 kW', 'Kit de 4 microfones sem fios', 'Câmara de vídeo 4K', 'Portátil de apresentação', 'Videowall 2x2',
                    'Kit de tradução simultânea', 'Kit de iluminação de palco', 'Kit de videoconferência']
ls = wb.create_sheet('Listas'); ls.sheet_state = 'hidden'
ls['A1'], ls['B1'] = 'Recurso', 'Lote'
for i, n in enumerate(RECURSOS_EXEMPLO, start=2):
    ls[f'A{i}'], ls[f'B{i}'] = n, 'inicial'
ls.column_dimensions['A'].width = 40
tabela = Table(displayName='tblRecursos', ref=f'A1:B{len(RECURSOS_EXEMPLO) + 1}')
tabela.tableStyleInfo = TableStyleInfo(name='TableStyleLight1', showRowStripes=True); ls.add_table(tabela)
wb.defined_names['ListaRecursos'] = DefinedName('ListaRecursos', attr_text='tblRecursos[Recurso]')
recurso = DataValidation(type='list', formula1='ListaRecursos', allow_blank=True, showErrorMessage=True, errorStyle='warning',
                         errorTitle='Recurso', error='Esse nome não está na lista de recursos da GesEventos. Queres mesmo usá-lo?',
                         showInputMessage=True, promptTitle='Recurso', prompt=campos[1][2])
ws.data_validations.dataValidation = [d for d in ws.data_validations.dataValidation if str(d.sqref) != celula['Recurso']]
ws.add_data_validation(recurso); recurso.add(celula['Recurso'])
for cel in ('Início', 'Fim'):
    ws[celula[cel]].number_format = '@'
ws[celula['Data']].number_format = 'DD/MM/YYYY'
ws.row_dimensions[ultima + 1].height = 10
r = ultima + 2
ws.merge_cells(f'A{r}:B{r}'); c = ws[f'A{r}']
c.value = 'A GesEventos confirma o pedido na app depois de ver a disponibilidade. Acompanha o estado em «Os meus pedidos».'
c.font = Font(name='Open Sans', size=9, italic=True, color=TS); c.alignment = Alignment(wrap_text=True, vertical='center', indent=1); ws.row_dimensions[r].height = 30
ws.page_setup.orientation = 'portrait'; ws.page_setup.paperSize = ws.PAPERSIZE_A4; ws.page_setup.fitToWidth = 1; ws.page_setup.fitToHeight = 0
ws.sheet_properties.pageSetUpPr.fitToPage = True; ws.print_area = f'A1:B{r}'
ws.page_margins.left = ws.page_margins.right = 0.5
ws.oddFooter.center.text = 'GesEventos S.A. · DACEventReq · página &P de &N'
ws.freeze_panes = 'A6'
wb.properties.creator = 'GesEventos'; wb.properties.lastModifiedBy = 'GesEventos'; wb.properties.title = 'Ficha de pedido GesEventos'
fix = datetime.datetime(2026, 12, 18); wb.properties.created = fix; wb.properties.modified = fix
ws.sheet_view.selection[0].activeCell = celula['Tipo de pedido']; ws.sheet_view.selection[0].sqref = celula['Tipo de pedido']
wb.save(sys.argv[1])
