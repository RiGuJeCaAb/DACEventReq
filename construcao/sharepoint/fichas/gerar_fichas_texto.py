# Gera as fichas de pedido em Word, ODT e PDF com o desenho da ficha Excel (gerar_ficha_xlsx.py).
# Uso: python3 gerar_fichas_texto.py <pasta>   (normalmente construcao/sharepoint/modelos)
# O que o /api/ler-ficha lê NÃO muda:
#   - Word e ODT: UMA só tabela de 2 colunas, linha «Campo | Valor» e os 9 rótulos abaixo, cada um sozinho na sua célula
#     (a tabela do ODT chama-se «Pedido»). As dicas ficam FORA da tabela, senão entravam no rótulo ou no valor.
#   - PDF: campos de formulário de texto com os nomes tipo_pedido … contacto.
# Depois de mudar, volta a meter o Base64 no 07_site_pedidos.js.
import datetime, os, sys, zipfile
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, Cm, RGBColor
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

V, VE, VF, T, TS, TERRA, TF, FUNDO, BR, LINHA = '2F6B4F', '1F4A36', 'E2EEE7', '1C2B33', '5A6770', 'E9C27A', 'F6EBD6', 'F6F4EF', 'FFFFFF', 'C9D3CE'
CABECA = 'DACEventReq  ·  GesEventos S.A.'
TITULO = 'Ficha de pedido de sala e equipamento'
INSTRUCAO = ('Escreve só na coluna Valor e não mudes o texto da coluna Campo: a app lê esta ficha sozinha. '
             'As linhas a verde são obrigatórias. Junta depois a ficha em «Os meus pedidos › Enviar pedido».')
RODAPE = ('A GesEventos confirma o pedido na app. Até lá a sala ou o equipamento não ficam reservados. '
          'Podes acompanhar o estado em «Os meus pedidos».')
# (rótulo, nome do campo no PDF, obrigatório, dica, linhas da caixa)
CAMPOS = [
    ('Tipo de pedido', 'tipo_pedido', True, 'Reserva de sala, Requisição de equipamento ou Sala e equipamento.', 1),
    ('Recurso', 'recurso', True, 'A sala ou o equipamento, com o nome que aparece na Disponibilidade da app.', 1),
    ('Data', 'data', True, 'Dia do pedido, por exemplo 22/12/2026. Só de hoje em diante.', 1),
    ('Início', 'hora_inicio', True, 'Hora no formato hh:mm, de meia em meia hora, por exemplo 09:30.', 1),
    ('Fim', 'hora_fim', True, 'Hora no formato hh:mm. Tem de ser depois do início.', 1),
    ('Pessoas', 'pessoas', False, 'Número inteiro de pessoas previstas.', 1),
    ('Equipamento extra', 'equipamento_extra', False, 'Projetor, microfones, mesas… o que precisares além do recurso.', 2),
    ('Observações', 'observacoes', False, 'Tudo o que a equipa deva saber.', 3),
    ('Contacto', 'contacto', False, 'Telefone ou e-mail para a equipa falar contigo.', 1),
]


# ---------- Word ----------
def _sombra(el_pr, cor):
    shd = OxmlElement('w:shd'); shd.set(qn('w:val'), 'clear'); shd.set(qn('w:color'), 'auto'); shd.set(qn('w:fill'), cor); el_pr.append(shd)


def _bordas_celula(celula, esquerda=None):
    tc_pr = celula._tc.get_or_add_tcPr(); b = OxmlElement('w:tcBorders')
    for lado in ('top', 'left', 'bottom', 'right'):
        e = OxmlElement(f'w:{lado}'); cor, sz = (V, '18') if (lado == 'left' and esquerda) else (LINHA, '4')
        e.set(qn('w:val'), 'single'); e.set(qn('w:sz'), sz); e.set(qn('w:color'), cor); b.append(e)
    tc_pr.append(b)


def _par(doc, texto, tam, cor, fundo=None, negrito=False, antes=0, depois=0):
    p = doc.add_paragraph(); r = p.add_run(texto); r.font.size = Pt(tam); r.font.bold = negrito; r.font.color.rgb = RGBColor.from_string(cor)
    r.font.name = 'Open Sans'
    pf = p.paragraph_format; pf.space_before = Pt(antes); pf.space_after = Pt(depois)
    if fundo:
        pf.left_indent = Cm(0.25); pf.right_indent = Cm(0.25); ppr = p._p.get_or_add_pPr()
        # borda da mesma cor do fundo: dá margem interna em cima e em baixo (o sombreado sozinho fica colado ao texto)
        bd = OxmlElement('w:pBdr')
        for lado in ('top', 'left', 'bottom', 'right'):
            e = OxmlElement(f'w:{lado}'); e.set(qn('w:val'), 'single'); e.set(qn('w:sz'), '4'); e.set(qn('w:space'), '6' if lado in ('top', 'bottom') else '4')
            e.set(qn('w:color'), fundo); bd.append(e)
        ppr.append(bd); _sombra(ppr, fundo)
    return p


def _texto_celula(celula, texto, tam, cor, negrito=False, fundo=None):
    celula.text = ''; p = celula.paragraphs[0]; r = p.add_run(texto)
    r.font.size = Pt(tam); r.font.bold = negrito; r.font.color.rgb = RGBColor.from_string(cor); r.font.name = 'Open Sans'
    p.paragraph_format.space_before = Pt(3); p.paragraph_format.space_after = Pt(3)
    if fundo:
        _sombra(celula._tc.get_or_add_tcPr(), fundo)


def gerar_docx(caminho):
    doc = Document()
    sec = doc.sections[0]; sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.left_margin = sec.right_margin = Cm(2); sec.top_margin = sec.bottom_margin = Cm(1.8)
    doc.core_properties.title = TITULO; doc.core_properties.author = 'GesEventos S.A.'
    doc.core_properties.created = doc.core_properties.modified = datetime.datetime(2026, 12, 18)  # ficheiro igual em cada geração
    doc.core_properties.last_modified_by = 'GesEventos S.A.'
    estilo = doc.styles['Normal']; estilo.font.name = 'Open Sans'; estilo.font.size = Pt(11)
    _par(doc, CABECA, 9, TERRA, VE, negrito=True)
    _par(doc, TITULO, 20, BR, VE, negrito=True, depois=0)
    _par(doc, INSTRUCAO, 10, T, TF, antes=0, depois=10)
    tab = doc.add_table(rows=1 + len(CAMPOS), cols=2); tab.alignment = WD_TABLE_ALIGNMENT.CENTER; tab.autofit = False
    larguras = (Cm(5.2), Cm(11.8))
    for linha in tab.rows:
        for c, w in zip(linha.cells, larguras):
            c.width = w
    for c, txt in zip(tab.rows[0].cells, ('Campo', 'Valor')):
        _texto_celula(c, txt, 10, BR, negrito=True, fundo=V); _bordas_celula(c)
    for i, (rot, _, obr, _, linhas) in enumerate(CAMPOS, start=1):
        a, b = tab.rows[i].cells
        _texto_celula(a, rot, 11, VE if obr else T, negrito=True, fundo=VF if obr else FUNDO); _bordas_celula(a, esquerda=obr)
        _texto_celula(b, '', 11, T); _bordas_celula(b)
        tr_pr = tab.rows[i]._tr.get_or_add_trPr(); h = OxmlElement('w:trHeight'); h.set(qn('w:val'), str(420 + 300 * (linhas - 1))); tr_pr.append(h)
    _par(doc, 'Como preencher', 12, VE, negrito=True, antes=14, depois=4)
    for rot, _, obr, dica, _ in CAMPOS:
        p = doc.add_paragraph(); p.paragraph_format.space_after = Pt(2)
        r = p.add_run(rot + (' (obrigatório)' if obr else '') + ': '); r.font.bold = True; r.font.size = Pt(9.5); r.font.color.rgb = RGBColor.from_string(VE if obr else T)
        r = p.add_run(dica); r.font.size = Pt(9.5); r.font.color.rgb = RGBColor.from_string(TS)
    _par(doc, RODAPE, 9, TS, FUNDO, antes=12)
    doc.save(caminho)


# ---------- ODT (escrito à mão, sem dependências) ----------
def _esc(s):
    return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')


def gerar_odt(caminho):
    ns = ('xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" '
          'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
          'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" '
          'xmlns:dc="http://purl.org/dc/elements/1.1/"')
    borda = f'0.5pt solid #{LINHA}'
    def ps(nome, tam, cor, fundo=None, negrito=False, antes='0cm', depois='0cm'):
        f = f' fo:background-color="#{fundo}" fo:padding="0.18cm"' if fundo else ''
        n = ' fo:font-weight="bold"' if negrito else ''
        return (f'<style:style style:name="{nome}" style:family="paragraph"><style:paragraph-properties fo:margin-top="{antes}" fo:margin-bottom="{depois}"{f}/>'
                f'<style:text-properties style:font-name="Open Sans" fo:font-family="\'Open Sans\'" fo:font-size="{tam}pt" fo:color="#{cor}"{n}/></style:style>')
    def cs(nome, fundo, esquerda=borda):
        return (f'<style:style style:name="{nome}" style:family="table-cell"><style:table-cell-properties fo:background-color="#{fundo}" '
                f'fo:border-top="{borda}" fo:border-bottom="{borda}" fo:border-right="{borda}" fo:border-left="{esquerda}" fo:padding="0.14cm"/></style:style>')
    estilos = ''.join([
        ps('Cabeca', 9, TERRA, VE, True), ps('Titulo', 20, BR, VE, True), ps('Instrucao', 10, T, TF, depois='0.35cm'),
        ps('SubTitulo', 12, VE, negrito=True, antes='0.5cm', depois='0.15cm'), ps('Dica', 9.5, TS, depois='0.07cm'),
        ps('Rodape', 9, TS, FUNDO, antes='0.4cm'),
        ps('PCab', 10, BR, negrito=True), ps('PObr', 11, VE, negrito=True), ps('POpc', 11, T, negrito=True), ps('PVal', 11, T),
        '<style:style style:name="Forte" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>',
        '<style:style style:name="FObr" style:family="text"><style:text-properties fo:font-weight="bold" fo:color="#1F4A36"/></style:style>',
        '<style:style style:name="Pedido" style:family="table"><style:table-properties style:width="17cm" table:align="center"/></style:style>',
        '<style:style style:name="ColA" style:family="table-column"><style:table-column-properties style:column-width="5.2cm"/></style:style>',
        '<style:style style:name="ColB" style:family="table-column"><style:table-column-properties style:column-width="11.8cm"/></style:style>',
        cs('CCab', V), cs('CObr', VF, f'2pt solid #{V}'), cs('COpc', FUNDO), cs('CVal', BR),
        *(f'<style:style style:name="L{n}" style:family="table-row"><style:table-row-properties style:min-row-height="{0.75 + 0.53 * (n - 1):.2f}cm"/></style:style>' for n in (1, 2, 3)),
    ])
    celula = lambda est, par, txt: f'<table:table-cell table:style-name="{est}" office:value-type="string"><text:p text:style-name="{par}">{_esc(txt)}</text:p></table:table-cell>'
    linhas = [f'<table:table-row table:style-name="L1">{celula("CCab", "PCab", "Campo")}{celula("CCab", "PCab", "Valor")}</table:table-row>']
    for rot, _, obr, _, n in CAMPOS:
        linhas.append(f'<table:table-row table:style-name="L{n}">{celula("CObr" if obr else "COpc", "PObr" if obr else "POpc", rot)}{celula("CVal", "PVal", "")}</table:table-row>')
    dicas = ''.join(f'<text:p text:style-name="Dica"><text:span text:style-name="{"FObr" if obr else "Forte"}">{_esc(rot + (" (obrigatório)" if obr else "") + ": ")}</text:span>{_esc(dica)}</text:p>'
                    for rot, _, obr, dica, _ in CAMPOS)
    conteudo = (f'<?xml version="1.0" encoding="UTF-8"?><office:document-content {ns} office:version="1.3">'
                f'<office:font-face-decls><style:font-face style:name="Open Sans" svg:font-family="\'Open Sans\'" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"/></office:font-face-decls>'
                f'<office:automatic-styles>{estilos}</office:automatic-styles><office:body><office:text>'
                f'<text:p text:style-name="Cabeca">{_esc(CABECA)}</text:p><text:p text:style-name="Titulo">{_esc(TITULO)}</text:p>'
                f'<text:p text:style-name="Instrucao">{_esc(INSTRUCAO)}</text:p>'
                f'<table:table table:name="Pedido" table:style-name="Pedido"><table:table-column table:style-name="ColA"/><table:table-column table:style-name="ColB"/>'
                f'{"".join(linhas)}</table:table>'
                f'<text:p text:style-name="SubTitulo">Como preencher</text:p>{dicas}<text:p text:style-name="Rodape">{_esc(RODAPE)}</text:p>'
                f'</office:text></office:body></office:document-content>')
    estilos_pag = (f'<?xml version="1.0" encoding="UTF-8"?><office:document-styles {ns} office:version="1.3"><office:automatic-styles>'
                   '<style:page-layout style:name="A4"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" '
                   'fo:margin-top="1.8cm" fo:margin-bottom="1.8cm" fo:margin-left="2cm" fo:margin-right="2cm"/></style:page-layout>'
                   '</office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="A4"/>'
                   '</office:master-styles></office:document-styles>')
    meta = (f'<?xml version="1.0" encoding="UTF-8"?><office:document-meta {ns} office:version="1.3"><office:meta>'
            f'<dc:title>{_esc(TITULO)}</dc:title><meta:initial-creator>GesEventos S.A.</meta:initial-creator></office:meta></office:document-meta>')
    manifesto = ('<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">'
                 '<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>'
                 '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>'
                 '<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>'
                 '<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/></manifest:manifest>')
    with zipfile.ZipFile(caminho, 'w') as z:
        z.writestr(zipfile.ZipInfo('mimetype', (2026, 12, 18, 0, 0, 0)), 'application/vnd.oasis.opendocument.text', compress_type=zipfile.ZIP_STORED)
        for nome, txt in (('META-INF/manifest.xml', manifesto), ('content.xml', conteudo), ('styles.xml', estilos_pag), ('meta.xml', meta)):
            z.writestr(zipfile.ZipInfo(nome, (2026, 12, 18, 0, 0, 0)), txt.encode('utf-8'), compress_type=zipfile.ZIP_DEFLATED)


# ---------- PDF ----------
def _quebrar(c, texto, fonte, tam, largura):
    palavras, linhas, atual = texto.split(), [], ''
    for p in palavras:
        t = (atual + ' ' + p).strip()
        if c.stringWidth(t, fonte, tam) <= largura:
            atual = t
        else:
            linhas.append(atual); atual = p
    return linhas + [atual] if atual else linhas


def gerar_pdf(caminho):
    W, H = A4; M = 2 * 28.3465; L = W - 2 * M
    c = canvas.Canvas(caminho, pagesize=A4, invariant=1)
    c.setTitle(TITULO); c.setAuthor('GesEventos S.A.'); c.setSubject('Ficha de pedido para a app DACEventReq')
    hx = lambda h: HexColor('#' + h)
    y = H - M
    # faixa verde com cabeçalho e título
    c.setFillColor(hx(VE)); c.roundRect(M, y - 70, L, 70, 10, stroke=0, fill=1)
    c.setFillColor(hx(TERRA)); c.setFont('Helvetica-Bold', 9); c.drawString(M + 14, y - 20, CABECA)
    c.setFillColor(hx(BR)); c.setFont('Helvetica-Bold', 19); c.drawString(M + 14, y - 50, TITULO)
    y -= 80
    linhas = _quebrar(c, INSTRUCAO, 'Helvetica', 9.5, L - 28)
    alt = 14 * len(linhas) + 16
    c.setFillColor(hx(TF)); c.roundRect(M, y - alt, L, alt, 8, stroke=0, fill=1)
    c.setFillColor(hx(T)); c.setFont('Helvetica', 9.5)
    for i, t in enumerate(linhas):
        c.drawString(M + 14, y - 18 - 14 * i, t)
    y -= alt + 12
    col_a = 150; xa, xb = M, M + col_a
    c.setFillColor(hx(V)); c.rect(M, y - 22, L, 22, stroke=0, fill=1)
    c.setFillColor(hx(BR)); c.setFont('Helvetica-Bold', 10); c.drawString(xa + 10, y - 15, 'Campo'); c.drawString(xb + 10, y - 15, 'Valor')
    y -= 22
    form = c.acroForm
    for rot, nome, obr, dica, n in CAMPOS:
        alt = 40 + 15 * (n - 1)
        c.setFillColor(hx(VF if obr else FUNDO)); c.rect(xa, y - alt, col_a, alt, stroke=0, fill=1)
        c.setStrokeColor(hx(LINHA)); c.setLineWidth(0.6); c.rect(xa, y - alt, L, alt, stroke=1, fill=0); c.line(xb, y, xb, y - alt)
        if obr:
            c.setStrokeColor(hx(V)); c.setLineWidth(3); c.line(xa + 1.5, y, xa + 1.5, y - alt)
        c.setFillColor(hx(VE if obr else T)); c.setFont('Helvetica-Bold', 10.5); c.drawString(xa + 10, y - 17, rot)
        c.setFillColor(hx(TS)); c.setFont('Helvetica', 7.5); c.drawString(xa + 10, y - 29, 'obrigatório' if obr else 'opcional')
        form.textfield(name=nome, tooltip=f'{rot}: {dica}', x=xb + 6, y=y - alt + 5, width=L - col_a - 12, height=alt - 10,
                       fontName='Helvetica', fontSize=10.5, borderWidth=0, fillColor=hx(BR), textColor=hx(T),
                       fieldFlags='multiline' if n > 1 else '', forceBorder=False)
        y -= alt
    y -= 18
    c.setFillColor(hx(VE)); c.setFont('Helvetica-Bold', 11.5); c.drawString(M, y, 'Como preencher'); y -= 16
    for rot, _, obr, dica, _ in CAMPOS:
        cab = rot + (' (obrigatório)' if obr else '') + ': '
        c.setFillColor(hx(VE if obr else T)); c.setFont('Helvetica-Bold', 8.5); c.drawString(M, y, cab)
        w = c.stringWidth(cab, 'Helvetica-Bold', 8.5)
        c.setFillColor(hx(TS)); c.setFont('Helvetica', 8.5); c.drawString(M + w, y, dica); y -= 12.5
    y -= 8
    linhas = _quebrar(c, RODAPE, 'Helvetica', 8.5, L - 24)
    alt = 12 * len(linhas) + 12
    c.setFillColor(hx(FUNDO)); c.roundRect(M, y - alt, L, alt, 8, stroke=0, fill=1)
    c.setFillColor(hx(TS)); c.setFont('Helvetica', 8.5)
    for i, t in enumerate(linhas):
        c.drawString(M + 12, y - 15 - 12 * i, t)
    c.showPage(); c.save()


if __name__ == '__main__':
    pasta = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'modelos')
    gerar_docx(os.path.join(pasta, 'Ficha_pedido_GesEventos.docx'))
    gerar_odt(os.path.join(pasta, 'Ficha_pedido_GesEventos.odt'))
    gerar_pdf(os.path.join(pasta, 'Ficha_pedido_GesEventos.pdf'))
