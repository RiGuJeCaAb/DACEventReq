"""Gera os ecrãs da app DACEventReq em YAML do Power Apps (.pa.yaml), para colar no Studio.

Uso: python3 construcao/app/gerar.py   (escreve construcao/app/ecras/*.pa.yaml)

Os ficheiros gerados são o ponto de partida dos ecrãs: colam-se no Power Apps Studio (guia, passo 6). Depois disso a app
vive no Studio, e as versões seguintes voltam ao repositório por exportação e `pac solution unpack` para `src/`, como manda o
CLAUDE.md. Este gerador não toca em `src/`.

Convenções (iguais às da APP DAC2627):
- fórmulas no formato invariante (`,` entre argumentos e `;` a encadear). O Studio em português converte ao colar;
- cores só pelas fórmulas com nome `ev*` de App.Formulas (o teste falha com ColorValue ou RGBA fora dali);
- `TabIndex = 0` em tudo o que é interativo, `AccessibleLabel` nas entradas, galerias e ícones com ação;
- mensagens anunciadas por uma etiqueta 1 × 1 sempre visível, com `Live` fixo;
- tipo de letra: a Open Sans é a letra por omissão dos controlos clássicos, por isso não se escreve `Font`.
"""
from __future__ import annotations

import json
import math
import os
import re

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, 'ecras')

CABECALHO = """# ************************************************************************************************
# DACEventReq · gerado por construcao/app/gerar.py. Colar no Power Apps Studio (guia, passo 6).
# Não editar à mão: mudar o gerador e gerar outra vez.
# ************************************************************************************************
"""

# ---------------------------------------------------------------------------------------------------------------------
# Tokens. A paleta é escolhida em OKLCH (luminosidade L percebida, croma C e tom h) e convertida para hex, porque o
# Power Apps não lê OKLCH. Cada família tem um só tom, e os fundos, hovers e textos variam só L e C: os degraus ficam
# iguais à vista e o contraste muda de forma previsível. Os contrastes WCAG 2.2 são verificados nos testes.
PALETA = [  # (nome, L, C, h)
    ('Madeira: ação principal', [('evVerde', 0.479, 0.078, 161), ('evVerdeEscuro', 0.372, 0.060, 161), ('evVerdeHover', 0.425, 0.068, 161),
                                 ('evVerdeFundo', 0.939, 0.016, 161)]),
    ('Terra: marca e destaques (sem texto claro por cima)', [('evTerra', 0.833, 0.101, 82), ('evTerraFundo', 0.943, 0.030, 82), ('evTerraTexto', 0.463, 0.094, 70)]),
    ('Água: texto e informação', [('evTexto', 0.279, 0.025, 235), ('evTextoSuave', 0.507, 0.021, 235), ('evAgua', 0.421, 0.086, 250), ('evAguaFundo', 0.939, 0.016, 250)]),
    ('Metal: fundos', [('evFundo', 0.967, 0.007, 86), ('evSuperficie', 0.944, 0.009, 86), ('evMetalTexto', 0.402, 0.018, 235), ('evDesativado', 0.725, 0.004, 86)]),
    ('Fogo: só erros e bloqueios e rejeições', [('evFogo', 0.474, 0.137, 33), ('evFogoTexto', 0.412, 0.117, 33), ('evFogoFundo', 0.938, 0.021, 33)]),
    ('Barra lateral e cabeçalho escuro', [('evNavTexto', 0.905, 0.018, 161), ('evNavSuave', 0.795, 0.036, 161)]),
]
# Contornos com transparência: a cor do texto (ou do fogo) com alpha, em vez de um cinzento sólido. Sobre o branco e sobre
# o fundo creme a linha fica do mesmo peso, porque deixa ver o que está por baixo. Alpha em percentagem inteira (o Studio
# em português escreve 0,12 e o YAML 0.12, por isso evitam-se decimais).
BORDAS = [  # (nome, cor base, alpha %)
    ('evLinha', 'evTexto', 13),      # divisórias e contornos de cartões
    ('evBorda', 'evTexto', 55),      # contorno dos campos: pelo menos 3 para 1 com o branco e com o fundo (WCAG 1.4.11)
    ('evFogoBorda', 'evFogo', 35),   # contorno de avisos e cartões ocupados
    ('evVeu', 'evTexto', 45),        # véu por trás dos menus (escurece o ecrã sem o esconder)
]


def _oklch_para_rgb(L: float, C: float, h: float) -> tuple:
    """OKLCH para sRGB 0–255 (Björn Ottosson, 2020). Fora da gama, baixa o croma até caber, para manter L e h."""
    def converter(c):
        a, b = c * math.cos(math.radians(h)), c * math.sin(math.radians(h))
        l_, m_, s_ = L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.2914855480 * b
        l, m, s = l_ ** 3, m_ ** 3, s_ ** 3
        lin = (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
               -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
        return [12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055 for x in lin]
    while True:
        rgb = converter(C)
        if all(-0.0005 <= x <= 1.0005 for x in rgb) or C <= 0:
            return tuple(round(min(1, max(0, x)) * 255) for x in rgb)
        C -= 0.002


def cor_hex(L: float, C: float, h: float) -> str:
    return '#%02X%02X%02X' % _oklch_para_rgb(L, C, h)


CORES = {n: cor_hex(L, C, h) for _, grupo in PALETA for n, L, C, h in grupo}
# Compatibilidade: a lista (título, [(nome, hex)]) que o resto do gerador e os testes usam
TOKENS = [(titulo, [(n, CORES[n]) for n, *_ in grupo]) for titulo, grupo in PALETA]

# Raios concêntricos: um elemento dentro de outro tem raio = raio de fora − distância ao canto. Fixa-se o raio dos
# componentes (campos e botões 10, mosaicos de ícone 12) e os contentores ganham raio = interior + margem interior.
RAIO_CAMPO = 10
RAIO_ICONE = 12


def raios(r: int) -> dict:
    return {f'Radius{c}': f'={r}' for c in ('TopLeft', 'TopRight', 'BottomLeft', 'BottomRight')}


def concentrico(interior: int, margem: int) -> dict:
    """Raios de um contentor cujo filho mais perto do canto tem raio `interior` e está a `margem` px dele."""
    return raios(interior + margem)


# Tamanhos de letra que acompanham a largura da app: telemóvel (até 600), tablet (até 1199) e computador.
# Só descem abaixo do computador, por isso as alturas fixas e as larguras pelo texto (9 px por carácter) continuam a chegar.
# Confirmado no Studio a 15/12: uma fórmula com nome que lê App.Width recalcula quando o tamanho do ecrã muda.
TAMANHOS = [('evTamTitulo', 22, 24, 26), ('evTamSeccao', 15, 16, 16), ('evTamCorpo', 13, 14, 14), ('evTamMeta', 11, 12, 12)]


def tamanho_formula(telemovel: int, tablet: int, computador: int) -> str:
    if telemovel == tablet == computador:
        return str(computador)
    if tablet == computador:
        return f'If(App.Width <= 600, {telemovel}, {computador})'
    return f'If(App.Width <= 600, {telemovel}, App.Width < 1200, {tablet}, {computador})'
VERSAO = '0.1.0'


def app_yaml() -> dict:
    linhas = ['// Paleta da DACEventReq (tema verde da GesEventos). Todas as cores da app passam por aqui.']
    for titulo, cores in TOKENS:
        linhas.append(f'// {titulo}')
        linhas += [f'{n} = ColorValue("{h}");' for n, h in cores]
    linhas.append('// Contornos com transparência (a cor de base com alpha): o mesmo peso sobre o branco e sobre o fundo')
    for n, base, alpha in BORDAS:
        r, g, b = (int(CORES[base][i:i + 2], 16) for i in (1, 3, 5))
        linhas.append(f'{n} = RGBA({r}, {g}, {b}, {alpha}/100);')
    linhas.append('// Tamanhos de letra (Open Sans), mais pequenos no telemóvel e no tablet')
    linhas += [f'{n} = {tamanho_formula(*v)};' for n, *v in TAMANHOS]
    linhas.append('// Regras que a app mostra ao utilizador (o servidor volta a verificá-las nos fluxos)')
    linhas.append('evMinPassword = 15;')
    linhas.append('evMaxPassword = 128;')
    linhas.append(f'evVersao = "{VERSAO}";')
    return {'App': {'Properties': {
        'Formulas': '=' + '\n'.join(linhas),
        'OnStart': '=Set(gblSessao, Blank()); Set(gblAviso, ""); Set(gblAvisoTipo, "")',
        'StartScreen': '=scrEntrar',
        'Theme': '=PowerAppsTheme',
    }}}


# ---------------------------------------------------------------------------------------------------------------------
# Peças
def ctl(nome, controlo, props, filhos=None, variante=None):
    corpo = {'Control': controlo}
    if variante:
        corpo['Variant'] = variante
    if controlo.startswith('Gallery'):
        # o foco por omissão é um contorno azul-escuro grosso que aparece ao tocar na lista: fica verde e fino, mas visível
        props = dict(sorted({'FocusedBorderColor': '=evVerde', 'FocusedBorderThickness': '=1', **props}.items()))
    corpo['Properties'] = props
    if filhos:
        corpo['Children'] = filhos
    return {nome: corpo}


# Dentro de um contentor, o Studio dá a estes controlos uma largura mínima por omissão (328 px nas listas pendentes, 320 nas
# galerias) e eles não encolhem abaixo dela: numa coluna estreita ou num telemóvel ficavam cortados à direita (setas de Das e Às
# nas Reservas, e o contorno direito das listas a 360 e 375 px, visto a 30/12).
ENCOLHEM = ('Classic/DropDown', 'Classic/TextInput', 'Classic/DatePicker', 'Gallery')


def caixa(nome, props, filhos, direcao='Vertical'):
    p = {'DropShadow': '=DropShadow.None', 'LayoutDirection': f'=LayoutDirection.{direcao}'}
    p.update(props)
    for filho in filhos or []:
        (corpo,) = filho.values()
        if corpo['Control'].startswith(ENCOLHEM) and 'LayoutMinWidth' not in corpo['Properties']:
            corpo['Properties'] = dict(sorted({**corpo['Properties'], 'LayoutMinWidth': '=0'}.items()))
    return ctl(nome, 'GroupContainer@1.5.0', dict(sorted(p.items())), filhos, 'AutoLayout')


def linha_sep(nome, **o):
    return caixa(nome, {'AlignInContainer': '=AlignInContainer.Stretch', 'Fill': '=evLinha', 'FillPortions': '=0', 'Height': '=1', **o}, None)


def espaco_fim(nome, altura, **o):
    """Espaço no fim de um contentor que desliza. A margem de baixo dele (PaddingBottom) não se desenha, e o último cartão encostava
    ao fundo da janela (visto na app publicada a 30/12). Com o intervalo entre filhos (LayoutGap) dá a mesma margem que há em cima."""
    return caixa(nome, {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': f'={altura}', **o}, None)


def etiqueta(nome, texto, **o):
    p = {'Color': o.pop('cor', '=evTexto'), 'FocusedBorderThickness': '=2', 'Text': texto}
    # Texto que pode quebrar linha num ecrã estreito: a altura acompanha o texto (Height passa a ser só a de referência,
    # e quem soma alturas usa nome.Height). O contentor que o tem tem de ter altura calculada, nunca fixa.
    if o.pop('auto', False):
        p['AutoHeight'] = '=true'
        o.setdefault('VerticalAlign', '=VerticalAlign.Top')
    if o.pop('esticar', True):
        p['AlignInContainer'] = '=AlignInContainer.Stretch'
    p.update(o)
    return ctl(nome, 'Label@2.5.1', dict(sorted(p.items())))


def rotulo(nome, texto, **o):
    return etiqueta(nome, f'="{texto}"', cor='=evTexto', FontWeight='=FontWeight.Semibold', Height=o.pop('Height', '=24'), Size='=evTamCorpo', **o)


def entrada(nome, rotulo_acessivel, dica='', senha=False, **o):
    p = {
        'AccessibleLabel': f'="{rotulo_acessivel}"', 'AlignInContainer': '=AlignInContainer.Stretch', 'BorderColor': '=evBorda',
        'Color': '=evTexto', 'Default': '=""', 'Height': '=48', 'HintText': f'="{dica}"', 'HoverBorderColor': '=evVerde',
        'FocusedBorderColor': '=evVerde', 'FocusedBorderThickness': '=2', 'Size': '=evTamCorpo', 'TabIndex': '=0',
        'RadiusBottomLeft': '=10', 'RadiusBottomRight': '=10', 'RadiusTopLeft': '=10', 'RadiusTopRight': '=10',
    }
    if senha:
        p['Mode'] = '=TextMode.Password'
    p.update(o)
    return ctl(nome, 'Classic/TextInput@2.3.2', dict(sorted(p.items())))


def botao(nome, texto, ao_selecionar, tipo='primario', **o):
    cores = {
        'primario': {'Fill': '=evVerde', 'Color': '=Color.White', 'BorderColor': '=evVerde', 'HoverFill': '=evVerdeEscuro', 'HoverColor': '=Color.White', 'PressedFill': '=evVerdeEscuro', 'PressedColor': '=Color.White'},
        'secundario': {'Fill': '=Color.White', 'Color': '=evTexto', 'BorderColor': '=evBorda', 'HoverFill': '=evSuperficie', 'HoverColor': '=evTexto', 'PressedFill': '=evSuperficie', 'PressedColor': '=evTexto'},
        'perigo': {'Fill': '=Color.White', 'Color': '=evFogo', 'BorderColor': '=evFogoBorda', 'HoverFill': '=evFogoFundo', 'HoverColor': '=evFogoTexto', 'PressedFill': '=evFogoFundo', 'PressedColor': '=evFogoTexto'},
        'ligacao': {'Fill': '=Color.Transparent', 'Color': '=evVerde', 'BorderColor': '=Color.Transparent', 'HoverFill': '=Color.Transparent', 'HoverColor': '=evVerdeEscuro', 'PressedFill': '=Color.Transparent', 'PressedColor': '=evVerdeEscuro'},
    }[tipo]
    p = {
        'BorderThickness': '=1', 'DisabledFill': '=evSuperficie', 'DisabledColor': '=evTextoSuave', 'DisabledBorderColor': '=evLinha',
        'FontWeight': '=FontWeight.Semibold', 'Height': '=44', 'OnSelect': ao_selecionar, 'Size': '=evTamCorpo', 'TabIndex': '=0', 'Text': texto,
        'RadiusBottomLeft': '=10', 'RadiusBottomRight': '=10', 'RadiusTopLeft': '=10', 'RadiusTopRight': '=10',
    }
    if tipo == 'ligacao':
        p['Align'] = "=Align.Left"
        p['PaddingLeft'] = '=5'  # igual às etiquetas e à margem da direita: com 0 o texto encostava ao contorno
    p.update(cores)
    p.update(o)
    return ctl(nome, 'Classic/Button@2.2.0', dict(sorted(p.items())))


def lista(nome, rotulo_acessivel, itens, padrao, **o):
    p = {
        'AccessibleLabel': f'="{rotulo_acessivel}"', 'AlignInContainer': '=AlignInContainer.Stretch', 'BorderColor': '=evBorda',
        'ChevronBackground': '=evVerde', 'ChevronFill': '=Color.White', 'Color': '=evTexto', 'Default': padrao, 'Height': '=48',
        'HoverFill': '=evVerdeFundo', 'Items': itens, 'PressedColor': '=Color.White', 'PressedFill': '=evVerde',
        'SelectionColor': '=Color.White', 'SelectionFill': '=evVerde', 'Size': '=evTamCorpo', 'TabIndex': '=0',
    }
    p.update(o)
    return ctl(nome, 'Classic/DropDown@2.3.1', dict(sorted(p.items())))


def mensagens(ecra: str, y='76') -> list:
    """Faixa de mensagem (erro, sucesso ou o texto inteiro de uma linha cortada), temporizador de 6 s, que só o erro não usa, e
    etiqueta anunciadora sempre visível.
    Nos ecrãs com sessão, em ecrã grande fica em y=4, por cima da barra do topo (só título e pílulas, nada para carregar), para não tapar
    o título da lista nem os botões. No telemóvel fica logo abaixo do cabeçalho escuro, que tem «Sair» e «Voltar»."""
    s = ecra
    return [
        caixa(f'con{s}Mensagem', {
            'DropShadow': '=DropShadow.Regular', 'Fill': '=Switch(locMsgTipo, "erro", evFogoFundo, "texto", evAguaFundo, evVerdeFundo)',
            'Height': f'=Max(56, lbl{s}Mensagem.Height + 16)', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=12',
            'PaddingBottom': '=8', 'PaddingLeft': '=16', 'PaddingRight': '=8', 'PaddingTop': '=8',
            'RadiusBottomLeft': '=10', 'RadiusBottomRight': '=10', 'RadiusTopLeft': '=10', 'RadiusTopRight': '=10',
            'Visible': '=!IsBlank(locMsg)', 'Width': '=Min(600, Parent.Width - 32)', 'X': '=(Parent.Width - Self.Width) / 2', 'Y': f'={y}',
        }, [
            ctl(f'ico{s}MsgIcone', 'Classic/Icon@2.5.0', {
                'AccessibleLabel': '=Switch(locMsgTipo, "erro", "Erro", "texto", "Texto completo", "Sucesso")', 'Color': '=Switch(locMsgTipo, "erro", evFogo, "texto", evAgua, evVerde)',
                'Height': '=24', 'Icon': '=Switch(locMsgTipo, "erro", Icon.Warning, "texto", Icon.View, Icon.Check)', 'Width': '=24'}),
            etiqueta(f'lbl{s}Mensagem', '=locMsg', esticar=False, AutoHeight='=true', FillPortions='=1', FontWeight='=FontWeight.Semibold',
                     cor='=Switch(locMsgTipo, "erro", evFogoTexto, "texto", evAgua, evVerdeEscuro)'),
            ctl(f'ico{s}FecharMsg', 'Classic/Icon@2.5.0', {
                'AccessibleLabel': '="Fechar mensagem"', 'Color': '=evTextoSuave', 'Height': '=44', 'Icon': '=Icon.Cancel',
                'OnSelect': '=UpdateContext({locMsg: "", locMsgTempo: false})', 'TabIndex': '=0', 'Width': '=44'}),
        ], 'Horizontal'),
        ctl(f'tmr{s}Mensagem', 'Timer@2.1.1', {'Duration': '=6000', 'OnTimerEnd': '=UpdateContext({locMsg: "", locMsgTempo: false})', 'Start': '=locMsgTempo', 'Visible': '=false'}),
        etiqueta(f'lbl{s}Anuncio', '=locMsg', esticar=False, cor='=Color.Transparent', Height='=1', Live='=Live.Assertive', Width='=1', X='=0', Y='=0'),
    ]


ERRO = 'UpdateContext({locMsgTipo: "erro", locMsgTempo: false, locMsg: %s})'
OK = 'UpdateContext({locMsgTipo: "ok", locMsgTempo: true, locMsg: %s})'
FALHA_FLUXO = '{resultado: "erro", mensagem: "Não foi possível contactar o servidor. " & FirstError.Message, token: "", nome: "", perfil: "", utilizadorid: "", clienteid: "", expira: ""}'
# Os fluxos dos recursos, clientes e reservas respondem só resultado, mensagem e id
# O EvReq_Sessao_Entrar responde também falha (credenciais, bloqueado ou vazio) e bloqueadoate (fim do bloqueio, UTC)
FALHA_ENTRAR = FALHA_FLUXO[:-1] + ', falha: "", bloqueadoate: ""}'
FALHA_ID = '{resultado: "erro", mensagem: "Não foi possível contactar o servidor. " & FirstError.Message, id: ""}'
AO_ABRIR_PUBLICO = 'UpdateContext({locAOcupado: false, locMsg: gblAviso, locMsgTipo: gblAvisoTipo, locMsgTempo: gblAvisoTipo = "ok"}); Set(gblAviso, ""); Set(gblAvisoTipo, "")'


def contador_password(nome, caixa_txt):
    return etiqueta(nome, f'=If(Len({caixa_txt}.Text) < evMinPassword, If(evMinPassword - Len({caixa_txt}.Text) = 1, "Falta 1 caratere", "Faltam " & (evMinPassword - Len({caixa_txt}.Text)) & " carateres") & " (mínimo " & evMinPassword & "). Uma frase longa é mais fácil de lembrar do que símbolos.", If(Len({caixa_txt}.Text) > evMaxPassword, "Passa " & (Len({caixa_txt}.Text) - evMaxPassword) & " carateres do máximo de " & evMaxPassword & ".", "Comprimento válido."))',
                    cor=f'=If(Len({caixa_txt}.Text) >= evMinPassword && Len({caixa_txt}.Text) <= evMaxPassword, evVerdeEscuro, evTextoSuave)', auto=True, Height='=40', Size='=evTamMeta')


def ver_var(caixa_txt):
    return 'locVer' + caixa_txt[3:]


ALTURA_SENHA = 1 + 48 + 1


# Campos dos cartões de Entrar, Pedir acesso e Recuperar: 1 px para dentro de cada lado, alinhados com os de palavra-passe
NO_CARTAO = {'AlignInContainer': '=AlignInContainer.Center', 'Width': '=Parent.Width - 64 - 2'}


def campo_senha(nome, rotulo_acessivel, dica, sugestao=False, **o):
    """Campo de palavra-passe com o botão do olho ao lado: mostra ou esconde o que se escreveu (locVer<Campo>).
    Com sugestao=True o valor inicial é locSugestao, que o botão «Sugerir» preenche (ver sugerir())."""
    v = ver_var(nome)
    visivel = o.pop('Visible', None)
    extra = {'Default': '=locSugestao'} if sugestao else {}
    campo = entrada(nome, rotulo_acessivel, dica, senha=True, FillPortions='=1', Mode=f'=If({v}, TextMode.SingleLine, TextMode.Password)', **extra, **o)
    olho = ctl(f'ico{nome[3:]}Ver', 'Classic/Icon@2.5.0', {
        'AccessibleLabel': f'=If({v}, "Esconder a palavra-passe", "Mostrar a palavra-passe")', 'Color': '=evTextoSuave', 'Height': '=44',
        'HoverColor': '=evVerde', 'Icon': f'=If({v}, Icon.Hide, Icon.View)', 'OnSelect': f'=UpdateContext({{{v}: !{v}}})',
        'PaddingBottom': '=10', 'PaddingLeft': '=10', 'PaddingRight': '=10', 'PaddingTop': '=10', 'TabIndex': '=0', 'Width': '=44'})
    # 1 px em cima, em baixo e à esquerda: o contorno do campo (2 px) desenha-se metade fora da caixa e o contentor cortava-o
    # (visto a 29/12, com o Windows a 125 %)
    props = {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': f'={ALTURA_SENHA}', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=4',
             'PaddingBottom': '=1', 'PaddingLeft': '=1', 'PaddingTop': '=1'}
    if visivel:
        props['Visible'] = visivel
    return caixa(f'con{nome[3:]}Campo', props, [campo, olho], 'Horizontal')


# Sugestão de palavra-passe no formato xxxxx-xxxxx-xxxxx (17 carateres, acima do mínimo de 15): maiúsculas, minúsculas e
# algarismos, sem os que se confundem (I, O, i, l, o, 0, 1). 55^15, cerca de 2^86 combinações. Rand() do Power Fx não é
# criptográfico: serve de sugestão, a palavra-passe é sempre escolhida e confirmada pela pessoa. Fica só em memória, em
# locSugestao, e é limpa antes de qualquer Reset dos campos e ao abrir o ecrã.
SUGESTAO = ('With({a: "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"}, '
            'Concat(Sequence(3), Concat(Sequence(5), Mid(a, RandBetween(1, Len(a)), 1)), "-"))')
LIMPAR_SUGESTAO = 'UpdateContext({locSugestao: ""})'


def sugerir(nome, campos, **o):
    """Botão de ligação que gera a sugestão, a põe nos campos e os mostra (para a pessoa a ver e guardar)."""
    mostrar = ', '.join(f'{ver_var(c)}: true' for c in campos)
    resets = '; '.join(f'Reset({c})' for c in campos)
    acao = f'=UpdateContext({{locSugestao: {SUGESTAO}, {mostrar}}}); {resets}; ' + OK % '"Sugestão preenchida nos dois campos. Guarda-a num gestor de palavras-passe antes de continuar."'
    return botao(nome, '="Sugerir uma palavra-passe"', acao, 'ligacao', AlignInContainer='=AlignInContainer.Stretch', **o)


def ecra_publico(nome, cartao_filhos, altura_cartao, ao_abrir=AO_ABRIR_PUBLICO):
    """Ecrãs antes de entrar: painel da marca à esquerda (escondido no telemóvel) e cartão branco ao centro."""
    s = nome.replace('scr', '')
    marca = caixa(f'con{s}Marca', {
        'Fill': '=evVerdeEscuro', 'FillPortions': '=0', 'LayoutGap': '=20', 'PaddingBottom': '=48', 'PaddingLeft': '=48', 'PaddingRight': '=48', 'PaddingTop': '=48',
        'Visible': f'={nome}.Size >= ScreenSize.Large', 'Width': '=460',
    }, [
        caixa(f'con{s}Logo', {'FillPortions': '=0', 'Height': '=44', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=12'}, [
            ctl(f'btn{s}Logo', 'Classic/Button@2.2.0', {'BorderThickness': '=0', 'Color': '=evVerdeEscuro', 'DisplayMode': '=DisplayMode.View', 'Fill': '=evTerra',
                                                     'FontWeight': '=FontWeight.Bold', 'Height': '=44', 'RadiusBottomLeft': '=12', 'RadiusBottomRight': '=12', 'RadiusTopLeft': '=12', 'RadiusTopRight': '=12',
                                                     'Text': '="DE"', 'Width': '=44'}),
            etiqueta(f'lbl{s}Marca', '="DACEventReq"', esticar=False, cor='=Color.White', FillPortions='=1', FontWeight='=FontWeight.Semibold', Height='=44', Size='=18'),
        ], 'Horizontal'),
        etiqueta(f'lbl{s}Lema', '="Salas e equipamentos, reservados sem papel."', cor='=Color.White', AutoHeight='=true', FontWeight='=FontWeight.Bold', Height='=130', Size='=30', PaddingTop='=40', VerticalAlign='=VerticalAlign.Top'),
        etiqueta(f'lbl{s}LemaTexto', '="Consulta a disponibilidade, regista pedidos e acompanha cada reserva até à fatura."', cor='=evNavTexto', AutoHeight='=true', Height='=80', Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Top'),
        caixa(f'con{s}Espaco', {'FillPortions': '=1'}, None),
        etiqueta(f'lbl{s}Rodape', '="GesEventos S.A. · funcionários e clientes com conta aprovada · v" & evVersao', cor='=evNavSuave', Height='=40', Size='=evTamMeta'),
    ])
    # Cada texto automático soma ao cartão o que crescer além da altura de referência
    extra = ''
    for filho in cartao_filhos:
        (n, c), = filho.items()
        pr = c.get('Properties', {})
        if pr.get('AutoHeight') == '=true':
            extra += f" + If({n}.Visible, {n}.Height - {pr['Height'][1:]}, 0)"
    altura_cartao = f'{altura_cartao}{extra}'
    cartao = caixa(f'con{s}Cartao', {
        # Sem isto o Studio põe Stretch e a largura de 460 não conta: o cartão enchia o ecrã
        'AlignInContainer': '=AlignInContainer.Center', 'BorderColor': '=evLinha', 'BorderThickness': '=1', 'Fill': '=Color.White', 'FillPortions': '=0', 'Height': f'={altura_cartao}',
        'LayoutGap': '=12', 'PaddingBottom': '=32', 'PaddingLeft': '=32', 'PaddingRight': '=32', 'PaddingTop': '=32',
        'RadiusBottomLeft': '=28', 'RadiusBottomRight': '=28', 'RadiusTopLeft': '=28', 'RadiusTopRight': '=28',
        'Width': f'=Min(460, Parent.Width - 32)',
    }, cartao_filhos)
    principal = caixa(f'con{s}Principal', {
        # Cartão encostado ao topo: com Center e scroll, o Studio corta o topo do cartão quando ele não cabe no ecrã
        'FillPortions': '=1', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutJustifyContent': '=LayoutJustifyContent.Start',
        'LayoutOverflowY': '=LayoutOverflow.Scroll', 'PaddingTop': '=32',
    }, [cartao, espaco_fim(f'con{s}Fim', 32)])
    raiz = caixa(f'con{s}Ecra', {'Fill': '=evFundo', 'Height': '=Parent.Height', 'Width': '=Parent.Width'}, [marca, principal], 'Horizontal')
    return {'Screens': {nome: {'Properties': {'Fill': '=evFundo', 'OnVisible': '=' + ao_abrir}, 'Children': [raiz] + mensagens(s, 24)}}}


def titulo_cartao(s, titulo, sub):
    return [
        etiqueta(f'lbl{s}Titulo', f'="{titulo}"', FontWeight='=FontWeight.Bold', Height='=36', Size='=evTamTitulo'),
        etiqueta(f'lbl{s}Sub', f'="{sub}"', auto=True, cor='=evTextoSuave', Height='=44', Size='=evTamCorpo'),
    ]


# ---------------------------------------------------------------------------------------------------------------------
# scrEntrar
def ecra_entrar():
    # Tentativas e bloqueio (RNF02). O servidor conta e bloqueia de verdade (5 falhas, 5 minutos). A app conta do seu lado as
    # falhas seguidas do mesmo e-mail escrito, porque o servidor responde igual a e-mail inexistente e a palavra-passe errada:
    # assim a contagem não revela se a conta existe. À 5.ª falha local, sem bloqueio do servidor (e-mail sem conta, ou falhas
    # antigas já perdoadas), a app bloqueia na mesma 5 minutos, para o comportamento ser igual. Quando o servidor diz até quando
    # está bloqueada, vale a hora dele.
    q = chr(34)
    email = 'Lower(Trim(txtEntrarEmail.Text))'
    entrar = (
        'If(\n'
        '    IsBlank(Trim(txtEntrarEmail.Text)) || IsBlank(txtEntrarPassword.Text),\n'
        f'    {ERRO % (q + "Escreve o e-mail e a palavra-passe." + q)},\n'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        f'        {{r: IfError(EvReq_Sessao_Entrar.Run({email}, txtEntrarPassword.Text), {FALHA_ENTRAR}),\n'
        f'         n: If({email} = locFalhasEmail, locFalhas, 0) + 1}},\n'
        '        Reset(txtEntrarPassword);\n'
        '        UpdateContext({locAOcupado: false, locVerEntrarPassword: false});\n'
        '        If(\n'
        '            r.resultado = "ok",\n'
        '            UpdateContext({locFalhas: 0, locFalhasEmail: "", locBloqAte: Blank()});\n'
        '            Set(gblSessao, {token: r.token, nome: r.nome, perfil: r.perfil, utilizadorid: r.utilizadorid, clienteid: r.clienteid, expira: DateTimeValue(r.expira)});\n'
        '            Navigate(scrPainel, ScreenTransition.Fade),\n'
        '            r.falha = "bloqueado",\n'
        f'            UpdateContext({{locFalhas: 0, locFalhasEmail: {email}, locBloqAte: DateTimeValue(r.bloqueadoate), locAgora: Now()}});\n'
        f'            {ERRO % "r.mensagem"},\n'
        '            r.falha = "credenciais" && n >= 5,\n'
        f'            UpdateContext({{locFalhas: 0, locFalhasEmail: {email}, locBloqAte: DateAdd(Now(), 5, TimeUnit.Minutes), locAgora: Now()}});\n'
        f'            {ERRO % (q + "Conta bloqueada por 5 tentativas falhadas. Tenta de novo dentro de 5 minutos." + q)},\n'
        '            r.falha = "credenciais",\n'
        f'            UpdateContext({{locFalhas: n, locFalhasEmail: {email}, locBloqAte: Blank()}});\n'
        f'            {ERRO % "r.mensagem"},\n'
        f'            {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        ')'
    )
    s = 'Entrar'
    bloqueado = f'!IsBlank(locBloqAte) && locAgora < locBloqAte && {email} = locFalhasEmail'
    segundos = 'Max(0, DateDiff(locAgora, locBloqAte, TimeUnit.Seconds))'
    filhos = titulo_cartao(s, 'Entrar', 'Usa o e-mail e a palavra-passe da tua conta da app.') + [
        rotulo('lblEntrarEmailRot', 'E-mail'),
        entrada('txtEntrarEmail', 'E-mail', 'nome@exemplo.pt', **NO_CARTAO),
        rotulo('lblEntrarPasswordRot', 'Palavra-passe'),
        campo_senha('txtEntrarPassword', 'Palavra-passe', 'A tua palavra-passe'),
        etiqueta('lblEntrarTentativas', f'="Tentativa falhada " & locFalhas & " de 5. À quinta, a conta fica bloqueada 5 minutos."', auto=True, cor='=evFogoTexto',
                 FontWeight='=FontWeight.Semibold', Height='=22', Size='=evTamMeta', Visible=f'=locFalhas > 0 && {email} = locFalhasEmail && !({bloqueado})'),
        # Aviso de bloqueio com a data e hora do desbloqueio e o relógio a descer (o temporizador acerta locAgora a cada segundo).
    # O Label e o Classic/Button não têm AccessibleLabel (erro PA2108 ao colar, 18/12): o leitor de ecrã lê o próprio texto.
        caixa('conEntrarBloqueio', {
            'AlignInContainer': '=AlignInContainer.Stretch', 'BorderColor': '=evFogoBorda', 'BorderThickness': '=1', 'Fill': '=evFogoFundo', 'FillPortions': '=0',
            'Height': '=12 + lblEntrarBloqTitulo.Height + 4 + lblEntrarBloqAte.Height + 4 + 40 + 12', 'LayoutGap': '=4', 'PaddingBottom': '=12', 'PaddingLeft': '=16', 'PaddingRight': '=16', 'PaddingTop': '=12',
            **raios(RAIO_CAMPO), 'Visible': f'={bloqueado}',
        }, [
            # o título faz duas linhas em todas as larguras, e com 24 de altura só se via metade de cada uma (visto a 30/12)
            etiqueta('lblEntrarBloqTitulo', '="Conta bloqueada por 5 tentativas falhadas"', cor='=evFogoTexto', FontWeight='=FontWeight.Bold', Height=f'={ALTURA_LINHAS_NEGRITO}', Size='=evTamCorpo',
                     VerticalAlign='=VerticalAlign.Top'),
            etiqueta('lblEntrarBloqAte', '="Podes tentar de novo a partir de " & Text(locBloqAte, "dd/mm/yyyy") & " às " & Text(locBloqAte, "hh:mm:ss") & "."', auto=True,
                     cor='=evFogoTexto', Height='=22', Size='=evTamMeta'),
            etiqueta('lblEntrarBloqRelogio', f'=With({{t: {segundos}}}, Text(RoundDown(t / 60, 0), "00") & ":" & Text(Mod(t, 60), "00"))',
                     cor='=evFogo', FontWeight='=FontWeight.Bold', Height='=40', Size='=26'),
        ]),
        botao('btnEntrarRecuperar', '="Esqueci-me da palavra-passe"', '=Navigate(scrRecuperar, ScreenTransition.Fade)', 'ligacao', AlignInContainer='=AlignInContainer.End', Width='=Min(290, Parent.Width - 64)', Align='=Align.Right'),
        botao('btnEntrar', '=If(locAOcupado, "A verificar…", ' + f'{bloqueado}, "Bloqueada", "Entrar")', '=' + entrar, AlignInContainer='=AlignInContainer.Stretch',
              DisplayMode=f'=If(locAOcupado || ({bloqueado}), DisplayMode.Disabled, DisplayMode.Edit)', Height='=48'),
        linha_sep('conEntrarSep'),
        # no telemóvel a frase e a ligação ficam uma por cima da outra
        caixa('conEntrarConta', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=If(Self.Width < 220 + 4 + 120, 2 * 44, 44) + 4', 'LayoutAlignItems': '=LayoutAlignItems.Center',
                                 'PaddingBottom': '=2', 'PaddingLeft': '=2', 'PaddingRight': '=2', 'PaddingTop': '=2',  # folga para o contorno do botão
                                 'LayoutDirection': '=If(Self.Width < 220 + 4 + 120, LayoutDirection.Vertical, LayoutDirection.Horizontal)', 'LayoutGap': '=0', 'LayoutJustifyContent': '=LayoutJustifyContent.Center'}, [
            etiqueta('lblEntrarSemConta', '="Ainda não tens conta?"', esticar=False, Align='=If(conEntrarConta.Width < 220 + 4 + 120, Align.Center, Align.Right)', Height='=44',
                     Width='=If(conEntrarConta.Width < 220 + 4 + 120, Min(220, conEntrarConta.Width), 184)'),  # 184: a frase à justa, para o par ficar ao centro
            botao('btnEntrarPedir', '="Pedir acesso"', '=Navigate(scrCriarConta, ScreenTransition.Fade)', 'ligacao', Align='=Align.Center', Width='=120'),
        ], 'Horizontal'),
    ]
    # O aviso de bloqueio e a linha das tentativas só existem às vezes: somam-se aqui quando estão visíveis (o ecra_publico
    # junta depois o que a linha das tentativas crescer além dos 22 de referência)
    ecra = ecra_publico('scrEntrar', filhos, f'{64 + 36 + 44 + 24 + 48 + 24 + ALTURA_SENHA + 44 + 48 + 1 + 48 + 10 * 12} + If(conEntrarConta.Width < 220 + 4 + 120, 44, 0)'
                        ' + If(conEntrarBloqueio.Visible, conEntrarBloqueio.Height + 12, 0) + If(lblEntrarTentativas.Visible, 22 + 12, 0)',
                        # Pedido de 18/12: ao sair da app, ou ao voltar de outro ecrã, o Entrar aparece limpo. As falhas e o
                        # bloqueio continuam guardados por e-mail (locFalhasEmail): ao escrever o mesmo e-mail o aviso volta.
                        ao_abrir=AO_ABRIR_PUBLICO + '; Reset(txtEntrarEmail); Reset(txtEntrarPassword); Set(gblDoPedido, Blank()); Set(gblAbrirReserva, Blank()); Set(gblAbrirRecurso, Blank()); UpdateContext({locVerEntrarPassword: false})')
    # Temporizador do relógio: corre de segundo a segundo enquanto há bloqueio e para sozinho quando ele acaba
    ecra['Screens']['scrEntrar']['Children'].append(ctl('tmrEntrarBloqueio', 'Timer@2.1.1', {
        'AutoStart': '=false', 'Duration': '=1000', 'OnTimerEnd': '=UpdateContext({locAgora: Now()})', 'Repeat': '=true',
        'Start': '=!IsBlank(locBloqAte) && locAgora < locBloqAte', 'Visible': '=false'}))
    return ecra


# scrCriarConta
def ecra_criar():
    perfil = 'If(drpCriarPerfil.Selected.Value = "Funcionário", "funcionario", "cliente")'
    pedir = (
        'If(\n'
        f'    Len(Trim(txtCriarNome.Text)) < 2, {ERRO % (chr(34) + "Escreve o teu nome." + chr(34))},\n'
        f'    !IsMatch(Trim(txtCriarEmail.Text), Match.Email), {ERRO % (chr(34) + "O e-mail não parece válido." + chr(34))},\n'
        f'    Len(txtCriarPassword.Text) < evMinPassword, {ERRO % (chr(34) + "A palavra-passe tem de ter pelo menos " + chr(34) + " & evMinPassword & " + chr(34) + " carateres." + chr(34))},\n'
        f'    Len(txtCriarPassword.Text) > evMaxPassword, {ERRO % (chr(34) + "A palavra-passe não pode ter mais de " + chr(34) + " & evMaxPassword & " + chr(34) + " carateres." + chr(34))},\n'
        f'    txtCriarPassword.Text <> txtCriarConfirmar.Text, {ERRO % (chr(34) + "As duas palavras-passe não são iguais." + chr(34))},\n'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        f'        {{r: IfError(EvReq_Conta_Criar.Run(Trim(txtCriarNome.Text), Lower(Trim(txtCriarEmail.Text)), {perfil}, txtCriarPassword.Text), {FALHA_FLUXO})}},\n'
        '        UpdateContext({locSugestao: ""}); Reset(txtCriarPassword); Reset(txtCriarConfirmar);\n'
        '        UpdateContext({locAOcupado: false});\n'
        '        If(\n'
        '            r.resultado = "ok",\n'
        '            Set(gblAviso, r.mensagem); Set(gblAvisoTipo, "ok"); Navigate(scrEntrar, ScreenTransition.Fade),\n'
        f'            {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        ')'
    )
    s = 'CriarConta'
    filhos = titulo_cartao(s, 'Pedir acesso', 'A conta fica pendente até o Gestor a aprovar. Recebes um e-mail quando puderes entrar.') + [
        rotulo('lblCriarNomeRot', 'Nome'),
        entrada('txtCriarNome', 'Nome', 'Nome e apelido', **NO_CARTAO),
        rotulo('lblCriarEmailRot', 'E-mail'),
        entrada('txtCriarEmail', 'E-mail', 'nome@exemplo.pt', **NO_CARTAO),
        rotulo('lblCriarPerfilRot', 'Perfil pedido'),
        lista('drpCriarPerfil', 'Perfil pedido', '=["Cliente", "Funcionário"]', '="Cliente"', **NO_CARTAO),
        etiqueta('lblCriarPerfilAjuda', '=If(drpCriarPerfil.Selected.Value = "Funcionário", "Funcionário: regista reservas, saídas e devoluções. O Gestor confirma o perfil.", "Cliente: faz pedidos e acompanha o estado dos seus. O Gestor associa-te ao teu cliente.")',
                 auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamMeta'),
        rotulo('lblCriarPasswordRot', 'Palavra-passe'),
        campo_senha('txtCriarPassword', 'Palavra-passe', 'Pelo menos 15 carateres', sugestao=True),
        contador_password('lblCriarContador', 'txtCriarPassword'),
        sugerir('btnCriarSugerir', ['txtCriarPassword', 'txtCriarConfirmar']),
        rotulo('lblCriarConfirmarRot', 'Repetir a palavra-passe'),
        campo_senha('txtCriarConfirmar', 'Repetir a palavra-passe', 'A mesma palavra-passe', sugestao=True),
        botao('btnCriarPedir', '=If(locAOcupado, "A enviar…", "Pedir conta")', '=' + pedir, AlignInContainer='=AlignInContainer.Stretch', DisplayMode='=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)', Height='=48'),
        botao('btnCriarVoltar', '="Já tenho conta: entrar"', '=Navigate(scrEntrar, ScreenTransition.Fade)', 'ligacao', Align='=Align.Center', AlignInContainer='=AlignInContainer.Stretch'),
    ]
    altura = 64 + 36 + 44 + 5 * 24 + 3 * 48 + 2 * ALTURA_SENHA + 40 + 40 + 44 + 48 + 44 + 17 * 12
    return ecra_publico('scrCriarConta', filhos, altura, AO_ABRIR_PUBLICO + '; UpdateContext({locSugestao: "", locVerCriarPassword: false, locVerCriarConfirmar: false}); Reset(txtCriarPassword); Reset(txtCriarConfirmar); Reset(txtCriarNome); Reset(txtCriarEmail); Reset(drpCriarPerfil)')


# scrRecuperar (dois passos: pedir o código, definir a palavra-passe nova)
def ecra_recuperar():
    pedir = (
        'If(\n'
        f'    !IsMatch(Trim(txtRecEmail.Text), Match.Email), {ERRO % (chr(34) + "Escreve o e-mail da tua conta." + chr(34))},\n'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        f'        {{r: IfError(EvReq_Recuperar_Pedir.Run(Lower(Trim(txtRecEmail.Text))), {FALHA_FLUXO})}},\n'
        '        UpdateContext({locAOcupado: false});\n'
        f'        If(r.resultado = "ok", UpdateContext({{locPasso: 2}}); {OK % "r.mensagem"}, {ERRO % "r.mensagem"})\n'
        '    )\n'
        ')'
    )
    definir = (
        'If(\n'
        f'    !IsMatch(Trim(txtRecCodigo.Text), "\\d{{6}}"), {ERRO % (chr(34) + "O código tem 6 algarismos." + chr(34))},\n'
        f'    Len(txtRecNova.Text) < evMinPassword || Len(txtRecNova.Text) > evMaxPassword, {ERRO % (chr(34) + "A palavra-passe nova tem de ter entre " + chr(34) + " & evMinPassword & " + chr(34) + " e " + chr(34) + " & evMaxPassword & " + chr(34) + " carateres." + chr(34))},\n'
        f'    txtRecNova.Text <> txtRecConfirmar.Text, {ERRO % (chr(34) + "As duas palavras-passe não são iguais." + chr(34))},\n'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        f'        {{r: IfError(EvReq_Recuperar_Definir.Run(Lower(Trim(txtRecEmail.Text)), Trim(txtRecCodigo.Text), txtRecNova.Text), {FALHA_FLUXO})}},\n'
        '        UpdateContext({locSugestao: ""}); Reset(txtRecNova); Reset(txtRecConfirmar);\n'
        '        UpdateContext({locAOcupado: false});\n'
        '        If(\n'
        '            r.resultado = "ok",\n'
        '            Set(gblAviso, r.mensagem); Set(gblAvisoTipo, "ok"); Reset(txtRecCodigo); Navigate(scrEntrar, ScreenTransition.Fade),\n'
        f'            {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        ')'
    )
    s = 'Recuperar'
    p2 = '=locPasso = 2'
    filhos = [
        # título comprido: letra que cabe numa linha do cartão de 460, e a altura acompanha se quebrar no telemóvel
        etiqueta('lblRecuperarTitulo', '="Recuperar a palavra-passe"', AutoHeight='=true', FontWeight='=FontWeight.Bold', Height='=36', Size='=Min(evTamTitulo, 23)'),
        etiqueta('lblRecuperarSub', '=If(locPasso = 2, "Escreve o código que recebeste por e-mail e a palavra-passe nova.", "Enviamos para o e-mail da conta um código de uso único. Vale 15 minutos.")',
                 auto=True, cor='=evTextoSuave', Height='=44', Size='=evTamCorpo'),
        rotulo('lblRecEmailRot', 'E-mail'),
        entrada('txtRecEmail', 'E-mail', 'nome@exemplo.pt', DisplayMode='=If(locPasso = 2, DisplayMode.View, DisplayMode.Edit)', **NO_CARTAO),
        botao('btnRecPedir', '=If(locAOcupado, "A enviar…", "Enviar código")', '=' + pedir, AlignInContainer='=AlignInContainer.Stretch', DisplayMode='=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)', Height='=48', Visible='=locPasso <> 2'),
        etiqueta('lblRecCodigoRot', '="Código"', FontWeight='=FontWeight.Semibold', Height='=24', Visible=p2),
        entrada('txtRecCodigo', 'Código de 6 algarismos', '000000', Visible=p2, Format='=TextFormat.Number', **NO_CARTAO),
        etiqueta('lblRecNovaRot', '="Palavra-passe nova"', FontWeight='=FontWeight.Semibold', Height='=24', Visible=p2),
        campo_senha('txtRecNova', 'Palavra-passe nova', 'Pelo menos 15 carateres', sugestao=True, Visible=p2),
        {**contador_password('lblRecContador', 'txtRecNova')},
        sugerir('btnRecSugerir', ['txtRecNova', 'txtRecConfirmar'], Visible=p2),
        etiqueta('lblRecConfirmarRot', '="Repetir a palavra-passe nova"', FontWeight='=FontWeight.Semibold', Height='=24', Visible=p2),
        campo_senha('txtRecConfirmar', 'Repetir a palavra-passe nova', 'A mesma palavra-passe', sugestao=True, Visible=p2),
        botao('btnRecDefinir', '=If(locAOcupado, "A gravar…", "Definir palavra-passe")', '=' + definir, AlignInContainer='=AlignInContainer.Stretch', DisplayMode='=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)', Height='=48', Visible=p2),
        botao('btnRecOutro', '="Pedir outro código"', '=UpdateContext({locPasso: 1, locMsg: ""}); Reset(txtRecCodigo)', 'ligacao', Align='=Align.Center', AlignInContainer='=AlignInContainer.Stretch', Visible=p2),
        botao('btnRecVoltar', '="Voltar a entrar"', '=Navigate(scrEntrar, ScreenTransition.Fade)', 'ligacao', Align='=Align.Center', AlignInContainer='=AlignInContainer.Stretch'),
    ]
    # o contador só aparece no passo 2
    filhos[9]['lblRecContador']['Properties']['Visible'] = p2
    altura = f'=64 + 36 + 44 + 24 + 48 + 44 + If(locPasso = 2, 3 * 24 + 48 + 2 * {ALTURA_SENHA} + 40 + 44 + 48 + 44 + 10 * 12, 48 + 12) + 5 * 12'
    return ecra_publico('scrRecuperar', filhos, altura[1:], AO_ABRIR_PUBLICO + '; UpdateContext({locPasso: 1, locSugestao: "", locVerRecNova: false, locVerRecConfirmar: false}); Reset(txtRecCodigo); Reset(txtRecNova); Reset(txtRecConfirmar); Reset(txtRecEmail)')


# ---------------------------------------------------------------------------------------------------------------------
# Ecrãs com sessão: cabeçalho comum, guarda de sessão e temporizador de expiração (RNF15)
GUARDA = ('If(IsBlank(gblSessao.token) || Now() >= gblSessao.expira, '
          'Set(gblAviso, If(IsBlank(gblSessao.token), "Entra para continuar.", "A sessão de 2 horas terminou. Entra de novo.")); Set(gblAvisoTipo, "erro"); '
          'Set(gblSessao, Blank()); Navigate(scrEntrar, ScreenTransition.None))')
SAIR = ('IfError(EvReq_Sessao_Terminar.Run(gblSessao.token), Blank()); Set(gblSessao, Blank()); '
        'Set(gblAviso, "Saíste da app."); Set(gblAvisoTipo, "ok"); Navigate(scrEntrar, ScreenTransition.Fade)')


def cabecalho(s, nome_ecra, titulo, voltar=None):
    """Cabeçalho escuro abaixo de 900 px (ScreenSize.Large): telemóvel e tablet. Daí para cima a barra lateral faz o mesmo papel.

    Nos telemóveis mais estreitos o título ficava cortado («Saídas e devoluçõ»): o quadrado DE sai abaixo de 428 px e a letra desce."""
    filhos = []
    if voltar:
        filhos.append(ctl(f'ico{s}Voltar', 'Classic/Icon@2.5.0', {'AccessibleLabel': '="Voltar ao painel"', 'Color': '=Color.White', 'Height': '=44', 'Icon': '=Icon.ArrowLeft',
                                                               'OnSelect': f'=Navigate({voltar}, ScreenTransition.UnCover)', 'TabIndex': '=0', 'Width': '=44'}))
    filhos += [
        ctl(f'btn{s}Logo', 'Classic/Button@2.2.0', {'BorderThickness': '=0', 'Color': '=evVerdeEscuro', 'DisplayMode': '=DisplayMode.View', 'Fill': '=evTerra',
                                                 'FontWeight': '=FontWeight.Bold', 'Height': '=40', 'RadiusBottomLeft': '=10', 'RadiusBottomRight': '=10', 'RadiusTopLeft': '=10', 'RadiusTopRight': '=10',
                                                 'Text': '="DE"', 'Visible': '=App.Width >= 428', 'Width': '=40'}),
        etiqueta(f'lbl{s}Cab', f'="{titulo}"', esticar=False, cor='=Color.White', FillPortions='=1', FontWeight='=FontWeight.Semibold', Height='=44',
                 Size='=If(App.Width < 390, 13, App.Width < 440, 15, 16)', Wrap='=false'),
        botao(f'btn{s}Sair', '="Sair"', '=' + SAIR, 'secundario', Width='=80'),
    ]
    return caixa(f'conCab{s}', {'Fill': '=evVerdeEscuro', 'FillPortions': '=0', 'Height': '=64', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=12',
                                'PaddingLeft': '=12', 'PaddingRight': '=12', 'Visible': f'={nome_ecra}.Size < ScreenSize.Large'}, filhos, 'Horizontal')


# Largura das pílulas pelo texto: 9 px por caráter no tamanho evTamMeta em seminegrito, mais 16 de margem de cada lado
# (confirmado no Studio a 15/12: «Em manutenção» cabe numa linha e «Inativo» deixa de ocupar o espaço de 150 px).
KPI_ALTURA = 130
# Filas que quebram com cartões ou painéis de largura calculada. Os filhos somam no máximo a largura menos 2 px: 1 px fica à
# esquerda, para a metade do contorno que se desenha fora da caixa, e o outro fica livre à direita. Esse tem de sobrar: o Power
# Apps arredonda a largura que dá às fórmulas (1184,8 lê-se 1185), e sem folga faltava uma fração, o último filho passava para a
# linha de baixo e ficava cortado (visto a 29/12 no Painel, com o Windows a 125 %).
FOLGA = {'PaddingLeft': '=1', 'PaddingTop': '=1'}
# No telemóvel a letra das pílulas desce para 11, mas 7 px por carácter partiam «Em manutenção» em duas linhas no iPhone
# (visto a 15/12 às 15:00): 9 px por carácter em todos os tamanhos e menos margem no telemóvel, para «Externo» não ficar largo.
# Num texto comprido as letras estreitas fazem média, e «Convertido em reserva» ficava com mais margem do que as outras (visto a
# 30/12): a partir de 14 carateres conta 7,5 px por cada um a mais.
PILULA = '=Min(Len(Self.Text) * 9, 20 + Len(Self.Text) * 7.5) + If(App.Width <= 600, 20, 32)'
NOME_CURTO = 'With({n: Split(Trim(gblSessao.nome), " ")}, First(n).Value & If(CountRows(n) > 1, " " & Last(n).Value, ""))'


def altura_linhas(letra, folga, base=10, linha=22):
    """Altura de um texto que quebra linha, pelas linhas que ele faz. letra: os píxeis que cada letra ocupa em média. folga: o que se
    desconta à largura, que são as margens (10) e o que a quebra por palavras costuma deixar por encher no fim de cada linha. Só com as
    margens, a última linha ficava de fora em algumas larguras (visto a 30/12). Os números de cada uso são os menores em que isso não
    acontece com os nomes, os e-mails e as frases da app, dos 360 aos 1900 px, com a letra do Windows e com a do iPhone."""
    return f'{base} + {linha} * RoundUp(Len(Self.Text) * {letra} / Max(1, Self.Width - {folga}), 0)'


# Títulos dos painéis de detalhe (evTamSeccao em negrito): quebram linha e a altura vai pelas linhas (26 por linha)
TITULO_LINHAS = f'=Max(32, {altura_linhas("Self.Size * 0.72", 30, 4, 26)})'
# Linhas das listas estreitas (telemóvel): o nome passa a ter a largura toda e a pílula desce para a linha do detalhe
LINHA_ESTREITA = 'Parent.TemplateWidth < 520'
# Altura das linhas das listas. Na lista estreita vão três linhas: o nome e o detalhe com a largura toda e a pílula por baixo.
# Com a pílula ao lado do detalhe, este ficava em «16/12 14:00 – 18:00 · ...» (visto a 16/12 num ecrã vertical), e com 72 de altura
# a pílula encostava ao fundo da linha. 12 + 28 + 2 + 24 + 6 + 28 + 12 = 112.
# (520 + 16: a largura da galeria inclui a barra de deslocamento, a do modelo não)
ALTURA_LINHA_LISTA = '=If(Self.Width < 520 + 16, 112, 72)'
# Altura de um texto de 14 pt que quebra linha, calculada pela largura (o AutoHeight não chega aos contentores no Studio)
ALTURA_LINHAS = altura_linhas(9, 10)
ALTURA_LINHAS_NEGRITO = altura_linhas(10, 10)
# O mesmo para textos com mudanças de linha: as observações de uma reserva vinda de um pedido trazem Char(10), e contar só os
# carateres do texto todo cortava-as no detalhe (visto a 24/12). Conta cada linha à parte.
# 10 por caratere e não 9: a 900 px a quebra por palavras gastava mais uma linha e a última ficava cortada (visto a 28/12).
ALTURA_PARAGRAFOS = '10 + 22 * Sum(Split(Self.Text, Char(10)), RoundUp(Max(1, Len(Value)) * 10 / Max(1, Self.Width - 10), 0))'
COM_PARAGRAFOS = ('Obs', 'Motivo')  # campos escritos em caixas de várias linhas
# Nas listas, o que não cabe numa linha acaba em reticências (pedido de 30/12). No computador o texto inteiro aparece ao passar o rato.
# Num telemóvel não há rato: numa lista que abre um detalhe basta tocar na linha, nas outras o toque mostra-o na faixa das mensagens.
# 11 px por letra, como nos títulos: conta por cima, porque um texto cortado sem aviso é pior do que um repetido.
NAO_CABE = 'Len(Self.Text) * 11 > Self.Width - 10'
UMA_LINHA = {'Tooltip': f'=If({NAO_CABE}, Self.Text)', 'Wrap': '=false'}
UMA_LINHA_AO_TOQUE = {**UMA_LINHA, 'OnSelect': f'=If({NAO_CABE}, UpdateContext({{locMsgTipo: "texto", locMsgTempo: true, locMsg: Self.Text}}))'}


def chip(nome, texto, fundo, cor, largura=PILULA, **o):
    """Etiqueta de estado (botão só de leitura, porque o Rectangle clássico não tem cantos redondos). Cantos de RAIO_CAMPO, como
    os campos e os botões: está dentro dos mesmos painéis (26 = 10 + 16) e cartões (28 = 10 + 18), por isso segue a mesma regra
    dos raios concêntricos (com 14, meia altura, era a única peça com cantos diferentes, visto a 15/12)."""
    # Contorno da cor do texto, esbatido: a pílula cinzenta numa linha branca e a branca na linha escolhida não tinham limites
    # visíveis (visto a 16/12). ColorFade aclara a cor do texto sem a trocar por um cinzento sólido.
    # Disabled e não View: em View o Power Apps não desenha o contorno do botão, e as pílulas nunca o mostraram (visto a 29/12).
    # Com as cores de Disabled iguais às normais, só muda isso: nos dois modos o botão não recebe cliques nem o foco do teclado.
    borda = f'=ColorFade({cor[1:]}, 0.6)'
    p = {'BorderColor': borda, 'BorderThickness': '=1', 'Color': cor, 'DisabledBorderColor': borda, 'DisabledColor': cor, 'DisabledFill': fundo, 'DisplayMode': '=DisplayMode.Disabled', 'Fill': fundo, 'LayoutMinWidth': '=0',
         'FontWeight': '=FontWeight.Semibold', 'Height': '=28', **raios(RAIO_CAMPO), 'Size': '=evTamMeta', 'Text': texto, 'Width': largura}
    p.update(o)
    return ctl(nome, 'Classic/Button@2.2.0', dict(sorted(p.items())))


def par_dado(caixa_nome, rot_nome, valor_nome, rot, valor):
    """Um dado de uma ficha: o rótulo por cima e o valor por baixo, com a largura toda do painel. O valor quebra linha e a altura
    vai pelas linhas. Com o rótulo à esquerda (120–130 px) e o valor numa linha só, os e-mails ficavam cortados no telemóvel,
    deitado ou de pé (visto no iPhone a 15/12)."""
    return caixa(caixa_nome, {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': f'=20 + 2 + {valor_nome}.Height', 'LayoutGap': '=2'}, [
        etiqueta(rot_nome, f'="{rot}"', cor='=evTextoSuave', FillPortions='=0', FontWeight='=FontWeight.Semibold', Height='=20', Size='=evTamMeta', VerticalAlign='=VerticalAlign.Middle'),
        etiqueta(valor_nome, valor, FillPortions='=0', Height=f'=Max(32, {altura_linhas(9.23, 18)})', VerticalAlign='=VerticalAlign.Top'),
    ])


def topo(s, nome_ecra, titulo):
    """Barra branca por cima do conteúdo (ecrã grande): título da página, perfil e fim da sessão."""
    return caixa(f'conTopo{s}', {'Fill': '=Color.White', 'FillPortions': '=0', 'Height': '=64', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=12',
                                 'PaddingLeft': '=32', 'PaddingRight': '=32', 'Visible': f'={nome_ecra}.Size >= ScreenSize.Large'}, [
        etiqueta(f'lbl{s}Topo', f'="{titulo}"', esticar=False, FillPortions='=1', FontWeight='=FontWeight.Semibold', Height='=40', Size='=18'),
        chip(f'btn{s}TopoPerfil', '=gblSessao.perfil', '=evVerdeFundo', '=evVerdeEscuro', '=110'),
        chip(f'btn{s}TopoSessao', '="Sessão até " & Text(gblSessao.expira, "hh:mm")', '=evSuperficie', '=evMetalTexto', '=150'),
    ], 'Horizontal')


# Áreas da app (painel e barra lateral). «pronto» diz se a área já abre; as outras aparecem com «em breve».
MOSAICOS = [
    # id, título, texto, perfis, incremento do plano, ícone, pronto
    ('utilizadores', 'Utilizadores', 'Aprovar, recusar e bloquear contas e mudar perfis.', 'Gestor', 1, 'People', True),
    ('conta', 'A minha conta', 'Os teus dados e a mudança da palavra-passe.', 'Cliente,Funcionário,Gestor', 1, 'Person', True),
    ('disponibilidade', 'Disponibilidade', 'Salas e equipamentos livres por dia, hora, tipo e capacidade.', 'Funcionário,Gestor', 2, 'CalendarBlank', True),
    ('recursos', 'Recursos', 'Salas, equipamentos e consumíveis, com o código da etiqueta.', 'Funcionário,Gestor', 2, 'DetailList', True),
    ('clientes', 'Clientes', 'Clientes internos e externos e os contactos para os avisos.', 'Funcionário,Gestor', 2, 'AddUser', True),
    ('pedidos', 'Os meus pedidos', 'Enviar pedidos e acompanhar o estado de cada um.', 'Cliente', 2, 'Folder', True),
    ('pedidoscli', 'Pedidos dos clientes', 'Ler os pedidos que os clientes enviaram na app, criar a reserva ou recusar.', 'Funcionário,Gestor', 2, 'DocumentWithContent', True),
    ('reservas', 'Reservas', 'Registar e acompanhar reservas e requisições.', 'Funcionário,Gestor', 2, 'Clock', True),
    ('saidas', 'Saídas e devoluções', 'Registar a saída e a devolução de equipamento com o código QR.', 'Funcionário,Gestor', 3, 'Reload', True),
    ('alertas', 'Alertas', 'Conflitos, devoluções em atraso e consumíveis abaixo do mínimo.', 'Gestor', 3, 'Warning', True),
    ('estatisticas', 'Estatísticas', 'Pedidos por tipo de ficheiro, tipo de pedido, origem, estado e cliente.', 'Gestor', 3, 'Search', True),
]
ECRA_DA_AREA = {'inicio': 'scrPainel', 'utilizadores': 'scrUtilizadores', 'conta': 'scrConta', 'disponibilidade': 'scrDisponibilidade',
                'recursos': 'scrRecursos', 'clientes': 'scrClientes', 'reservas': 'scrReservas', 'pedidos': 'scrPedidos', 'pedidoscli': 'scrPedidosClientes',
                'saidas': 'scrSaidas', 'alertas': 'scrAlertas', 'estatisticas': 'scrEstatisticas'}
ABRIR_AREA = 'Switch(ThisItem.id, ' + ', '.join(f'"{i}", Navigate({e}, ScreenTransition.None)' for i, e in ECRA_DA_AREA.items()) + ')'


def tabela_areas(com_inicio=False):
    linhas = [('inicio', 'Início', 'Painel', 'Cliente,Funcionário,Gestor', 1, 'Home', True)] if com_inicio else []
    linhas += MOSAICOS
    tabela = 'Table(\n' + ',\n'.join(
        f'        {{id: "{i}", titulo: "{t}", texto: "{x}", perfis: "{p}", incremento: {n}, icone: Icon.{ic}, pronto: {"true" if pr else "false"}}}' for i, t, x, p, n, ic, pr in linhas) + '\n    )'
    return f'Filter(\n    {tabela},\n    IsBlank(gblSessao.perfil) || gblSessao.perfil in Split(perfis, ",").Value\n)'


def navegacao(s, nome_ecra, ativo):
    """Barra lateral (a partir de 900 px, ScreenSize.Large), como nos mockups v3: marca, áreas do perfil e a pessoa com sessão."""
    # As linhas encolhem de 46 até 34 px para caberem todas as áreas do perfil. Abaixo disso aparece a barra de deslocamento.
    # LayoutMinWidth 0: sem isto o Studio dá 320 px à galeria e o item ativo passava da margem direita do menu (visto a 24/12).
    # LayoutMinHeight 0: sem isto o Studio dá-lhe 287 px de altura (lido no .msapp de 28/12), o menu precisa de 538 e, numa janela mais
    # baixa, o botão Sair sai pelo fundo.
    # 256 de largura, 42 à esquerda e PaddingRight 0: «Pedidos dos clientes» a negrito cabe numa linha também com a Open Sans, a letra
    # que a app mostra num Mac ou num iPad (183 px, contra 174 com a Segoe UI do Windows). Com 248 e 44 quebrava lá para uma segunda.
    # Com a barra de deslocamento à vista há menos 15 px, e a letra desce 1 ponto: com 14 o nome da área aberta partia-se em duas
    # linhas, cortadas em cima e em baixo (30/12).
    areas = {p: 1 + sum(p in m[3].split(',') for m in MOSAICOS) for p in ('Gestor', 'Funcionário', 'Cliente')}
    linha = f'Max(34, Min(46, RoundDown(Self.Height / Switch(gblSessao.perfil, "Gestor", {areas["Gestor"]}, "Funcionário", {areas["Funcionário"]}, {areas["Cliente"]}), 0)))'
    sim = f'ThisItem.id = "{ativo}"'
    cor = f'=If({sim}, evVerdeEscuro, If(ThisItem.pronto, evNavTexto, evNavSuave))'
    galeria = ctl(f'galNav{s}', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Áreas da app"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=1', 'Items': '=' + tabela_areas(True), 'LayoutMinHeight': '=0', 'LayoutMinWidth': '=0',
        'OnSelect': f'=If(ThisItem.pronto, {ABRIR_AREA})', 'ShowScrollbar': '=Self.TemplateHeight <= 34', 'TabIndex': '=0', 'TemplatePadding': '=0', 'TemplateSize': '=' + linha,
    }, [
        ctl(f'btnNav{s}Item', 'Classic/Button@2.2.0', {
            'Align': '=Align.Left', 'BorderThickness': '=0', 'Color': cor, 'DisabledColor': '=evNavSuave', 'DisabledFill': '=Color.Transparent',
            'DisplayMode': '=If(ThisItem.pronto, DisplayMode.Edit, DisplayMode.Disabled)', 'Fill': f'=If({sim}, evFundo, Color.Transparent)',
            'FontWeight': f'=If({sim}, FontWeight.Semibold, FontWeight.Normal)', 'Height': '=Parent.TemplateHeight - 4', 'HoverColor': f'=If({sim}, evVerdeEscuro, Color.White)',
            'HoverFill': f'=If({sim}, evFundo, evVerdeHover)', 'OnSelect': '=Select(Parent)', 'PaddingLeft': '=42', 'PaddingRight': '=0', 'PressedColor': '=Color.White', 'PressedFill': '=evVerde',
            'RadiusBottomLeft': '=10', 'RadiusBottomRight': '=10', 'RadiusTopLeft': '=10', 'RadiusTopRight': '=10', 'Size': '=If(Parent.TemplateHeight <= 34, evTamCorpo - 1, evTamCorpo)', 'TabIndex': '=0',
            'Text': '=ThisItem.titulo', 'Width': '=Parent.TemplateWidth', 'X': '=0', 'Y': '=2'}),
        ctl(f'icoNav{s}Item', 'Classic/Icon@2.5.0', {'Color': cor, 'Height': '=20', 'Icon': '=ThisItem.icone', 'Width': '=20', 'X': '=14', 'Y': '=Parent.TemplateHeight / 2 - 10'}),
        etiqueta(f'lblNav{s}Breve', '="em breve"', esticar=False, cor='=evNavSuave', Align='=Align.Right', FocusedBorderThickness='=0', Height='=42',
                 Size='=11', Visible='=!ThisItem.pronto', Width='=70', X='=Parent.TemplateWidth - 80', Y='=2'),
    ], 'Vertical')
    iniciais = 'Upper(Left(gblSessao.nome, 1) & If(CountRows(Split(Trim(gblSessao.nome), " ")) > 1, Left(Last(Split(Trim(gblSessao.nome), " ")).Value, 1), ""))'
    return caixa(f'conNav{s}', {
        'Fill': '=evVerdeEscuro', 'FillPortions': '=0', 'LayoutGap': '=8', 'PaddingBottom': '=16', 'PaddingLeft': '=14', 'PaddingRight': '=14', 'PaddingTop': '=18',
        'Visible': f'={nome_ecra}.Size >= ScreenSize.Large', 'Width': '=256',
    }, [
        caixa(f'conNav{s}Marca', {'FillPortions': '=0', 'Height': '=48', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=10'}, [
            ctl(f'btnNav{s}Logo', 'Classic/Button@2.2.0', {'BorderThickness': '=0', 'Color': '=evVerdeEscuro', 'DisplayMode': '=DisplayMode.View', 'Fill': '=evTerra',
                                                       'FontWeight': '=FontWeight.Bold', 'Height': '=40', 'RadiusBottomLeft': '=10', 'RadiusBottomRight': '=10', 'RadiusTopLeft': '=10', 'RadiusTopRight': '=10',
                                                       'Text': '="DE"', 'Width': '=40'}),
            caixa(f'conNav{s}MarcaTexto', {'FillPortions': '=1', 'Height': '=46'}, [
                etiqueta(f'lblNav{s}App', '="DACEventReq"', cor='=Color.White', FontWeight='=FontWeight.Semibold', Height='=26', Size='=evTamSeccao'),
                etiqueta(f'lblNav{s}Empresa', '="GesEventos S.A."', cor='=evNavSuave', Height='=20', Size='=evTamMeta'),
            ]),
        ], 'Horizontal'),
        etiqueta(f'lblNav{s}Seccao', '=Upper(gblSessao.perfil)', cor='=evNavSuave', FontWeight='=FontWeight.Semibold', Height='=36', PaddingLeft='=14', Size='=11', VerticalAlign='=VerticalAlign.Bottom'),
        galeria,
        caixa(f'conNav{s}Sep', {'AlignInContainer': '=AlignInContainer.Stretch', 'Fill': '=evVerde', 'FillPortions': '=0', 'Height': '=1', 'LayoutMinWidth': '=0'}, None),
        caixa(f'conNav{s}Pessoa', {'FillPortions': '=0', 'Height': '=52', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=10'}, [
            ctl(f'btnNav{s}Avatar', 'Classic/Button@2.2.0', {'BorderThickness': '=0', 'Color': '=evVerdeEscuro', 'DisplayMode': '=DisplayMode.View', 'Fill': '=evTerra',
                                                         'FontWeight': '=FontWeight.Bold', 'Height': '=36', 'RadiusBottomLeft': '=18', 'RadiusBottomRight': '=18', 'RadiusTopLeft': '=18', 'RadiusTopRight': '=18',
                                                         'Size': '=evTamMeta', 'Text': '=' + iniciais, 'Width': '=36'}),
            caixa(f'conNav{s}PessoaTexto', {'FillPortions': '=1', 'Height': '=44', 'LayoutMinWidth': '=0'}, [
                # primeiro e último nome: o nome completo cortava a meio («Bruno Afonso Borreg», visto a 16/12)
                etiqueta(f'lblNav{s}Nome', '=' + NOME_CURTO, cor='=Color.White', FontWeight='=FontWeight.Semibold', Height='=24', Wrap='=false'),
                etiqueta(f'lblNav{s}Perfil', '=gblSessao.perfil & " · até " & Text(gblSessao.expira, "hh:mm")', cor='=evNavSuave', Height='=20', Size='=evTamMeta', Wrap='=false'),
            ]),
        ], 'Horizontal'),
        botao(f'btnNav{s}Sair', '="Sair"', '=' + SAIR, 'secundario', AlignInContainer='=AlignInContainer.Stretch', BorderColor='=evNavSuave', Color='=Color.White',
              Fill='=Color.Transparent', HoverColor='=Color.White', HoverFill='=evVerdeHover', PressedColor='=Color.White', PressedFill='=evVerde', Height='=40'),
    ])


def temporizador_sessao(s):
    return ctl(f'tmr{s}Sessao', 'Timer@2.1.1', {'AutoStart': '=true', 'Duration': '=60000', 'OnTimerEnd': '=' + GUARDA, 'Repeat': '=true', 'Visible': '=false'})


def temporizador_guarda(s, guarda_extra='', depois=''):
    """O Studio não deixa usar Navigate no OnVisible. O OnVisible liga locGuarda e este temporizador faz a guarda logo a seguir."""
    # O ecrã não se esconde à espera da guarda: no editor do Studio nem o OnVisible nem os temporizadores correm, e um ecrã
    # escondido por uma variável ficava em branco. Os dados sensíveis só se leem no fim da guarda (depois) ou dependem do perfil.
    ramos = [r for r in (guarda_extra, depois) if r]
    guarda = GUARDA[:-1] + ''.join(', ' + r for r in ramos) + ')'
    return ctl(f'tmr{s}Guarda', 'Timer@2.1.1', {'Duration': '=1', 'OnTimerEnd': '=UpdateContext({locGuarda: false}); ' + guarda, 'Start': '=locGuarda', 'Visible': '=false'})


def ecra_sessao(nome, titulo, conteudo, contexto='', voltar=None, guarda_extra='', ativo='inicio', depois='', sobre=None, limpar=''):
    """sobre: controlos por cima do ecrã (o menu de contexto das reservas), abaixo só das mensagens.
    limpar: Reset dos campos que não podem guardar o que se escreveu antes (palavras-passe e pesquisas)."""
    s = nome.replace('scr', '')
    coluna = caixa(f'con{s}Coluna', {'FillPortions': '=1'}, [cabecalho(s, nome, titulo, voltar), topo(s, nome, titulo), linha_sep(f'con{s}TopoLinha'), conteudo])
    raiz = caixa(f'con{s}Ecra', {'Fill': '=evFundo', 'Height': '=Parent.Height', 'Width': '=Parent.Width'}, [navegacao(s, nome, ativo), coluna], 'Horizontal')
    ocupado = 'locAOcupado: false, ' if 'locAOcupado' in repr(raiz) else ''
    abrir = 'UpdateContext({' + ocupado + 'locMsg: "", locMsgTipo: "ok", locMsgTempo: false' + (', ' + contexto if contexto else '') + '}); ' + (limpar + '; ' if limpar else '') + 'UpdateContext({locGuarda: true})'
    return {'Screens': {nome: {'Properties': {'Fill': '=evFundo', 'OnVisible': '=' + abrir}, 'Children': [raiz] + (sobre or []) + [temporizador_sessao(s), temporizador_guarda(s, guarda_extra, depois)] + mensagens(s, f'If({nome}.Size >= ScreenSize.Large, 4, 64 + 8)')}}}


def cartao(nome, props, filhos, direcao='Vertical'):
    """Cartão branco: contorno fino, 18 de margem interior e cantos concêntricos com os campos (10 + 18 = 28)."""
    p = {'BorderColor': '=evLinha', 'BorderThickness': '=1', 'Fill': '=Color.White', 'PaddingBottom': '=18', 'PaddingLeft': '=18', 'PaddingRight': '=18', 'PaddingTop': '=18',
         'RadiusBottomLeft': '=28', 'RadiusBottomRight': '=28', 'RadiusTopLeft': '=28', 'RadiusTopRight': '=28'}
    p.update(props)
    return caixa(nome, p, filhos, direcao)


def margens_conteudo(maximo=1200):
    lado = f'=Max(24, (Parent.Width - {maximo}) / 2)'
    return {'LayoutOverflowY': '=LayoutOverflow.Scroll', 'PaddingLeft': lado, 'PaddingRight': lado, 'PaddingTop': '=24'}


# scrPainel: saudação, números do dia e as áreas do perfil
def ecra_painel():
    gestor = 'gblSessao.perfil = "Gestor"'
    est = "'Estado da conta (Utilizadores)'"
    conta = lambda e: f"CountRows(Filter(Utilizadores, 'Estado da conta' = {est}.{e}))"
    # As contagens leem-se uma vez, depois da guarda, e só para o Gestor (os outros perfis não precisam da tabela)
    # Refresh: uma conta pedida noutro ecrã ou dispositivo só aparece depois de reler a tabela
    contar = f'If({gestor}, If(IsError(Refresh(Utilizadores)), UpdateContext({{locMsgTipo: "erro", locMsgTempo: false, locMsg: "Não foi possível atualizar a lista de contas. Os números podem estar desatualizados: volta a abrir o ecrã."}})); UpdateContext({{locPendentes: {conta("Pendente")}, locAtivas: {conta("Ativa")}, locBloqueadas: {conta("Bloqueada")}}}))'
    # Cartões dos números: quatro lado a lado só com 230 px cada (o rótulo «Áreas do teu perfil» e o valor «Funcionário» cabem
    # numa linha), senão dois por linha, e um por linha no telemóvel. Duas filas de dois cartões, que se põem lado a lado ou
    # uma por baixo da outra.
    quatro = 'conPainelKpis.Width >= 4 * 230 + 3 * 12 + 2'
    um = 'conPainelKpis.Width < 2 * 200 + 12 + 2'
    # A altura do bloco da saudação soma a das etiquetas e não lê conPainelOlaTexto.Height: esse contentor estica para a
    # altura deste, e o Studio ficava preso no valor antigo (100), cortando a segunda linha do subtítulo (visto a 15/12).
    ola_altura = '(22 + lblPainelOla.Height + lblPainelPerfil.Height + 4)'
    # Largura dos botões (com 2 de folga para o contorno do último). A saudação e os botões vão numa fila que quebra, com larguras
    # calculadas: a fila que trocava de direção deixava, ao rodar o telemóvel, a saudação cortada e o canto do «Aprovar contas» de fora.
    acoes_l = f'If({gestor}, 342, 172)'
    ola_e = f'conPainelOla.Width - 2 < 260 + 12 + {acoes_l}'
    kpis = [
        # nome, rótulo, valor, legenda, cor do valor
        ('Pendentes', f'If({gestor}, "Contas por aprovar", "O teu perfil")', f'If({gestor}, Text(locPendentes), gblSessao.perfil)',
         f'If({gestor}, "À tua espera", "Definido pelo Gestor")', f'If({gestor} && locPendentes > 0, evTerraTexto, evTexto)'),
        ('Ativas', f'If({gestor}, "Contas ativas", "Áreas do teu perfil")', f'If({gestor}, Text(locAtivas), Text(galPainelMosaicos.AllItemsCount))',
         f'If({gestor}, "Com acesso à app", "Na lista em baixo")', 'evTexto'),
        ('Bloqueadas', f'If({gestor}, "Contas bloqueadas", "Já disponíveis")', f'If({gestor}, Text(locBloqueadas), Text(CountRows(Filter(galPainelMosaicos.AllItems, pronto))))',
         f'If({gestor}, "Sem acesso à app", "Prontas a usar")', f'If({gestor} && locBloqueadas > 0, evFogoTexto, evTexto)'),
        ('Sessao', '"Sessão válida até"', 'Text(gblSessao.expira, "hh:mm")', '"Depois, entra de novo"', 'evTexto'),
    ]
    # Altura do cartão: 22 + 46 + 20 das etiquetas, 2 × 2 de espaço, 2 × 18 de margem e 2 × 1 de contorno (com 124 a legenda ficava cortada)
    por_linha = 'If(Parent.Width >= 4 * 230 + 3 * 12 + 2, 4, Parent.Width < 2 * 200 + 12 + 2, 1, 2)'
    cartoes = [cartao(f'conPainelKpi{n}', {'AlignInContainer': '=AlignInContainer.Start', 'FillPortions': '=0', 'Height': f'={KPI_ALTURA}', 'LayoutGap': '=2', 'LayoutMinWidth': '=0',
                                         'Width': f'=RoundDown((Parent.Width - 2 - ({por_linha} - 1) * 12) / {por_linha}, 0)'}, [
        etiqueta(f'lblPainelKpi{n}Rot', '=' + r, cor='=evTextoSuave', Height='=22', Size='=13', Wrap='=false'),
        # O perfil («Funcionário») é texto e não cabe a 32 num cartão estreito, nem a 24 abaixo dos 204 px
        etiqueta(f'lblPainelKpi{n}Valor', '=' + v, cor='=' + c, FontWeight='=FontWeight.Bold', Height='=46',
                 Size=f'=If({gestor} || "{n}" = "Sessao", 32, Min(24, RoundDown((Self.Width - 5) / 8, 0)))', Wrap='=false'),
        etiqueta(f'lblPainelKpi{n}Leg', '=' + l, cor='=evTextoSuave', Height='=20', Size='=evTamMeta', Wrap='=false'),
    ]) for n, r, v, l, c in kpis]
    abrir = ('If(ThisItem.pronto, ' + ABRIR_AREA + ', '
             + OK % 'ThisItem.titulo & " chega numa das próximas versões. Por agora estão ligadas as áreas marcadas como disponíveis."' + ')')
    disponivel = 'ThisItem.pronto'
    estado = f'If(ThisItem.id = "utilizadores", locPendentes & " por aprovar", {disponivel}, "Disponível", "Em breve")'
    # WrapCount e TemplateHeight não se podem ler de fora da galeria (o Studio diz «nome não válido»)
    colunas = 'Max(1, Min(3, RoundDown(Self.Width / 300, 0)))'
    galeria = ctl('galPainelMosaicos', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Áreas da app"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0',
        'Height': f'=RoundUp(galPainelMosaicos.AllItemsCount / {colunas}, 0) * (230 + 8) + 8',
        'Items': '=Sort(' + tabela_areas() + ', If(pronto, 0, incremento))', 'OnSelect': '=' + abrir, 'ShowScrollbar': '=false', 'TabIndex': '=0', 'TemplatePadding': '=8', 'TemplateSize': '=230',
        'WrapCount': '=' + colunas,
    }, [
        ctl('btnPainelMosFundo', 'Classic/Button@2.2.0', {
            'BorderColor': f'=If({disponivel}, evLinha, evSuperficie)', 'BorderThickness': '=1', 'Fill': f'=If({disponivel}, Color.White, evSuperficie)',
            'Height': '=Parent.TemplateHeight - 16', 'HoverBorderColor': f'=If({disponivel}, evVerde, evBorda)', 'HoverFill': f'=If({disponivel}, evVerdeFundo, evSuperficie)',
            'OnSelect': '=Select(Parent)', 'PressedFill': f'=If({disponivel}, evVerdeFundo, evSuperficie)', 'RadiusBottomLeft': '=32', 'RadiusBottomRight': '=32',
            'RadiusTopLeft': '=32', 'RadiusTopRight': '=32', 'TabIndex': '=0', 'Text': '=ThisItem.titulo', 'Width': '=Parent.TemplateWidth - 16', 'X': '=0', 'Y': '=0',
            # o texto do botão é o nome da área para o leitor de ecrã; a cor transparente deixa ver as etiquetas por cima
            'Color': '=Color.Transparent', 'HoverColor': '=Color.Transparent', 'PressedColor': '=Color.Transparent'}),
        ctl('btnPainelMosIcone', 'Classic/Button@2.2.0', {
            'BorderThickness': '=0', 'DisplayMode': '=DisplayMode.View', 'Fill': f'=If({disponivel}, evVerdeFundo, evLinha)', 'Height': '=44',
            'RadiusBottomLeft': '=12', 'RadiusBottomRight': '=12', 'RadiusTopLeft': '=12', 'RadiusTopRight': '=12', 'Text': '=""', 'Width': '=44', 'X': '=20', 'Y': '=20'}),
        ctl('icoPainelMosIcone', 'Classic/Icon@2.5.0', {'Color': f'=If({disponivel}, evVerde, evTextoSuave)', 'Height': '=24', 'Icon': '=ThisItem.icone', 'Width': '=24', 'X': '=30', 'Y': '=30'}),
        chip('btnPainelMosEstado', '=' + estado, f'=If({disponivel}, If(ThisItem.id = "utilizadores" && locPendentes > 0, evTerraFundo, evVerdeFundo), evFundo)',
             f'=If({disponivel}, If(ThisItem.id = "utilizadores" && locPendentes > 0, evTerraTexto, evVerdeEscuro), evTextoSuave)', '=130',
             X='=Parent.TemplateWidth - 16 - 20 - Self.Width', Y='=28'),
        etiqueta('lblPainelMosTitulo', '=ThisItem.titulo', esticar=False, cor=f'=If({disponivel}, evTexto, evMetalTexto)', FocusedBorderThickness='=0', FontWeight='=FontWeight.Semibold',
                 Height='=28', OnSelect='=Select(Parent)', Size='=evTamSeccao', Width='=Parent.TemplateWidth - 56', X='=20', Y='=78'),
        # até 4 linhas de 14 pt (cartões de ~280 px a 1200): com 70 a terceira linha cortava (visto a 15/12)
        etiqueta('lblPainelMosTexto', '=ThisItem.texto', esticar=False, cor='=evTextoSuave', FocusedBorderThickness='=0', Height='=100', OnSelect='=Select(Parent)',
                 Size='=evTamCorpo', VerticalAlign='=VerticalAlign.Top', Width='=Parent.TemplateWidth - 56', X='=20', Y='=106'),
    ], 'Vertical')
    saudacao = 'If(Hour(Now()) < 12, "Bom dia", Hour(Now()) < 20, "Boa tarde", "Boa noite") & ", " & First(Split(Trim(gblSessao.nome), " ")).Value'
    # PaddingBottom não se desenha num contentor que desliza. Aqui a margem do fim é a da galeria (8) mais a do mosaico (16)
    conteudo = caixa('conPainelConteudo', {'FillPortions': '=1', 'LayoutGap': '=16', 'PaddingBottom': '=32', **margens_conteudo()}, [
        caixa('conPainelOla', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': f'=If({ola_e.replace("conPainelOla.", "Self.")}, {ola_altura} + 12 + 48, Max({ola_altura}, 48))',
                               # sem margem à direita: os filhos somam menos 2 px do que a largura, e essa folga é que segura a fila (ver FOLGA)
                               'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=12', 'LayoutWrap': '=true'}, [
            caixa('conPainelOlaTexto', {'AlignInContainer': '=AlignInContainer.Start', 'FillPortions': '=0', 'Height': '=' + ola_altura, 'LayoutMinWidth': '=0',
                                        'Width': f'=If({ola_e}, Parent.Width - 2, Parent.Width - 2 - 12 - {acoes_l})'}, [
                etiqueta('lblPainelData', '=Text(Today(), "dddd, d", "pt-PT") & " de " & Text(Today(), "mmmm", "pt-PT")', cor='=evTextoSuave', Height='=22', Size='=evTamMeta'),
                # a saudação quebra linha com nomes longos: altura pelas linhas (0,74 px por letra e por ponto, medido em negrito com a
                # Segoe UI e a Open Sans). Com 15 px fixos a segunda linha ficava cortada a 26 pt.
                etiqueta('lblPainelOla', '=' + saudacao, FontWeight='=FontWeight.Bold', Height='=10 + RoundUp(Self.Size * 1.6, 0) * RoundUp(Len(Self.Text) * Self.Size * 0.74 / Max(1, Self.Width - 10), 0)',
                         Size='=evTamTitulo', VerticalAlign='=VerticalAlign.Top'),
                # Altura pelas linhas e não AutoHeight: o Studio media uma linha (34) com o texto em duas e o bloco cortava «novas»
                # (visto a 15/12).
                etiqueta('lblPainelPerfil', '=Switch(gblSessao.perfil, "Gestor", "Validas reservas, geres recursos e clientes e aprovas as contas novas.", "Funcionário", "Consultas a disponibilidade, registas reservas e tratas das saídas e devoluções.", "Fazes pedidos e acompanhas o estado dos pedidos do teu cliente.")',
                         cor='=evTextoSuave', Height=f'={altura_linhas("Self.Size * 0.63", 34)}', Size='=evTamCorpo', VerticalAlign='=VerticalAlign.Top'),
            ]),
            # Sem AlignInContainer explícito o Studio esticava o contentor à largura toda da fila (908 px em vez de 342) e
            # espremia a saudação a 260 px, com o botão «Aprovar contas» fora do ecrã (visto a 15/12 a 1200 px)
            # 2 px à volta: com a fila da altura do botão (44) o contorno de «A minha conta» ficava cortado em baixo (visto a 21/12)
            caixa('conPainelAcoes', {'AlignInContainer': '=AlignInContainer.Center', 'FillPortions': '=0', 'Height': '=48', 'LayoutGap': '=8', 'LayoutMinWidth': '=0',
                                     'PaddingBottom': '=2', 'PaddingLeft': '=2', 'PaddingRight': '=2', 'PaddingTop': '=2',
                                     'Width': f'=If({ola_e}, Parent.Width - 2, {acoes_l})'}, [
                # Larguras calculadas e LayoutMinWidth 0: com FillPortions o Studio não encolhia os botões abaixo do mínimo por omissão
                # e, no iPhone ao alto, o «Aprovar contas» passava a margem e ficava com os cantos da direita cortados (visto a 16/12)
                botao('btnPainelConta', '="A minha conta"', '=Navigate(scrConta, ScreenTransition.None)', 'secundario', FillPortions='=0', LayoutMinWidth='=0',
                      Width=f'=If({gestor}, RoundDown((Parent.Width - 4 - 8) / 2, 0), Parent.Width - 4)'),
                botao('btnPainelAprovar', '="Aprovar contas"', '=Navigate(scrUtilizadores, ScreenTransition.None)', Visible='=' + gestor, FillPortions='=0', LayoutMinWidth='=0',
                      Width='=RoundDown((Parent.Width - 4 - 8) / 2, 0)'),
            ], 'Horizontal'),
        ], 'Horizontal'),
        # Uma só fila que quebra (4, 2 ou 1 cartões por linha, com largura calculada). As duas filas aninhadas que trocavam de
        # direção ficavam com alturas antigas no telemóvel (cartões em falta e um buraco entre eles, visto a 15/12 a 430 px).
        caixa('conPainelKpis', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0',
                                'Height': f'=With({{linhas: If({quatro.replace("conPainelKpis.", "Self.")}, 1, {um.replace("conPainelKpis.", "Self.")}, 4, 2)}}, linhas * {KPI_ALTURA} + (linhas - 1) * 12) + 2',
                                'LayoutGap': '=12', 'LayoutWrap': '=true', **FOLGA}, cartoes, 'Horizontal'),
        caixa('conPainelAreasTitulo', {'FillPortions': '=0', 'Height': '=28 + lblPainelAreasSub.Height', 'LayoutGap': '=0'}, [
            etiqueta('lblPainelAreas', '="Áreas da app"', FontWeight='=FontWeight.Bold', Height='=28', Size='=evTamSeccao'),
            etiqueta('lblPainelAreasSub', '="Escolhe uma área para a abrir."', auto=True, cor='=evTextoSuave', Height='=24', Size='=evTamMeta'),
        ]),
        galeria,
    ])
    return ecra_sessao('scrPainel', 'Painel', conteudo, 'locPendentes: 0, locAtivas: 0, locBloqueadas: 0', depois=contar)


# scrUtilizadores (só Gestor): lista com filtros à esquerda, detalhe e decisões à direita
def decidir(acao, perfil_expr='""', cliente_expr='""', motivo_obrigatorio=False):
    verificacao = f'IsBlank(Trim(txtUtilMotivo.Text)), {ERRO % (chr(34) + "Escreve o motivo antes de " + ("recusar" if acao == "recusar" else "bloquear") + "." + chr(34))},\n    ' if motivo_obrigatorio else ''
    return (
        '=If(\n'
        f'    Now() >= gblSessao.expira, {GUARDA},\n'
        f'    {verificacao}'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        f'        {{r: IfError(EvReq_Conta_Decidir.Run(gblSessao.token, Text(locUtil.Utilizador), "{acao}", {perfil_expr}, {cliente_expr}, Trim(txtUtilMotivo.Text), Text(locUtil.\'Estado da conta\') & "|" & Text(locUtil.Perfil)), {FALHA_FLUXO})}},\n'
        '        UpdateContext({locAOcupado: false});\n'
        # Relê sempre a conta: se outro Gestor a decidiu entretanto, o fluxo recusa e o ecrã mostra o estado novo
        '        IfError(Refresh(Utilizadores), false);\n'
        '        UpdateContext({locUtil: LookUp(Utilizadores, Utilizador = locUtil.Utilizador)});\n'
        '        If(\n'
        '            r.resultado = "ok",\n'
        '            Reset(txtUtilMotivo);\n'
        f'            {OK % "r.mensagem"},\n'
        f'            {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        ')'
    )


def ecra_utilizadores():
    est = "'Estado da conta (Utilizadores)'"
    filtro = lambda e: f"Filter(Utilizadores, 'Estado da conta' = {est}.{e}, StartsWith(Nome, txtUtilPesquisa.Text))"
    # Só lê a tabela com sessão de Gestor (no editor gblSessao está vazio e a lista fica vazia, o resto do ecrã vê-se)
    itens = ('=If(gblSessao.perfil = "Gestor", Sort(\n    Switch(\n        locFiltro,\n'
             f'        "Pendentes", {filtro("Pendente")},\n'
             f'        "Ativas", {filtro("Ativa")},\n'
             f'        "Bloqueadas", {filtro("Bloqueada")},\n'
             f'        "Recusadas", {filtro("Recusada")},\n'
             '        Filter(Utilizadores, StartsWith(Nome, txtUtilPesquisa.Text))\n    ),\n    Nome\n))')
    fundo = lambda x: f"Switch({x}, {est}.Pendente, evTerraFundo, {est}.Ativa, evVerdeFundo, {est}.Bloqueada, evFogoFundo, evSuperficie)"
    texto_cor = lambda x: f"Switch({x}, {est}.Pendente, evTerraTexto, {est}.Ativa, evVerdeEscuro, {est}.Bloqueada, evFogoTexto, evMetalTexto)"
    separadores = []
    for f in ['Pendentes', 'Ativas', 'Bloqueadas', 'Recusadas', 'Todas']:
        separadores.append(ctl(f'btnUtilSep{f}', 'Classic/Button@2.2.0', {
            'BorderColor': f'=If(locFiltro = "{f}", evVerde, evLinha)', 'BorderThickness': '=1', 'Color': f'=If(locFiltro = "{f}", Color.White, evTexto)',
            'Fill': f'=If(locFiltro = "{f}", evVerde, Color.White)', 'Height': '=40', 'HoverColor': f'=If(locFiltro = "{f}", Color.White, evTexto)',
            'HoverFill': f'=If(locFiltro = "{f}", evVerdeEscuro, evSuperficie)', 'OnSelect': f'=UpdateContext({{locFiltro: "{f}", locUtil: Blank()}})',
            'PressedColor': '=Color.White', 'PressedFill': '=evVerdeEscuro', **raios(RAIO_CAMPO),
            'Size': '=evTamMeta', 'TabIndex': '=0', 'Text': f'="{f}"', 'Width': '=104'}))
    galeria = ctl('galUtilLista', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Contas"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=1', 'Items': itens, 'LayoutMinHeight': '=120',
        'OnSelect': '=UpdateContext({locUtil: ThisItem, locMsg: ""}); Reset(drpUtilPerfil); Reset(drpUtilCliente); Reset(txtUtilMotivo)',
        'TabIndex': '=0', 'TemplateFill': '=If(!IsBlank(locUtil) && ThisItem.Utilizador = locUtil.Utilizador, evVerdeFundo, Color.White)', 'TemplatePadding': '=0', 'TemplateSize': ALTURA_LINHA_LISTA, 'Visible': '=!IsEmpty(Self.AllItems)',
    }, linha_galeria('Util', '=ThisItem.Nome', "=ThisItem.'E-mail' & \"  ·  \" & Text(ThisItem.Perfil)", "=Text(ThisItem.'Estado da conta')",
                     '=' + fundo("ThisItem.'Estado da conta'"), '=' + texto_cor("ThisItem.'Estado da conta'"), '!IsBlank(locUtil) && ThisItem.Utilizador = locUtil.Utilizador'), 'Vertical')
    lista_painel = painel_branco('conUtilLista', {'altura': 600, 'LayoutGap': '=12'}, [
        etiqueta('lblUtilTitulo', '="Contas"', FontWeight='=FontWeight.Bold', Height='=32', Size='=evTamSeccao'),
        # 5 separadores de 104 com 8 de intervalo: as filas contam-se pela largura (com 140 fixos sobrava uma fila vazia, visto a 15/12)
        grelha_separadores('conUtilSeparadores', separadores, 104),
        entrada('txtUtilPesquisa', 'Pesquisar pelo início do nome', 'Pesquisar nome', DelayOutput='=true'),
        aviso_sem_resultados('Util', 'Não há contas neste separador.'),
        galeria,
    ])
    sel = '!IsBlank(locUtil)'
    perfil_sel = 'Switch(drpUtilPerfil.Selected.Value, "Gestor", "gestor", "Funcionário", "funcionario", "cliente")'
    cliente_sel = 'If(drpUtilPerfil.Selected.Value = "Cliente" && !IsBlank(drpUtilCliente.Selected), Text(drpUtilCliente.Selected.Cliente), "")'
    pendente = f"{sel} && locUtil.'Estado da conta' = {est}.Pendente"
    ativa = f"{sel} && locUtil.'Estado da conta' = {est}.Ativa"
    bloqueada = f"{sel} && locUtil.'Estado da conta' = {est}.Bloqueada"
    proprio = f"{sel} && Text(locUtil.Utilizador) = gblSessao.utilizadorid"
    ocupado = '=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)'

    def par(n, rot, valor):
        return par_dado(f'conUtilDet{n}', f'lblUtilDet{n}Rot', f'lblUtilDet{n}', rot, valor)

    detalhe = painel_branco('conUtilDetalhe', {'altura': 980, 'LayoutOverflowY': '=LayoutOverflow.Scroll', 'PaddingLeft': '=20', 'PaddingRight': '=20'}, [
        etiqueta('lblUtilDetTitulo', '=If(IsBlank(locUtil), "Escolhe uma conta na lista", locUtil.Nome)', FontWeight='=FontWeight.Bold', Height=TITULO_LINHAS, Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Top'),
        par('Email', 'E-mail', "=locUtil.'E-mail'"),
        par('Perfil', 'Perfil atual', '=Text(locUtil.Perfil)'),
        par('Estado', 'Estado', "=Text(locUtil.'Estado da conta')"),
        par('Cliente', 'Cliente', '=If(IsBlank(locUtil) || IsBlank(locUtil.Cliente), "—", locUtil.Cliente.Nome)'),
        par('Acesso', 'Último acesso', "=If(IsBlank(locUtil.'Último acesso'), \"—\", Text(locUtil.'Último acesso', \"dd/mm/yyyy hh:mm\"))"),
        par('Motivo', 'Motivo anterior', "=Coalesce(locUtil.'Motivo da decisão', \"—\")"),
        linha_sep('conUtilSep1'),
        etiqueta('lblUtilProprio', '="Esta é a tua conta. As decisões sobre ela são de outro Gestor."', auto=True, cor='=evTerraTexto', Height='=40', Size='=evTamMeta', Visible='=' + proprio),
        rotulo('lblUtilPerfilRot', 'Perfil'),
        lista('drpUtilPerfil', 'Perfil da conta', '=["Cliente", "Funcionário", "Gestor"]', '=If(IsBlank(locUtil), "Cliente", Text(locUtil.Perfil))', DisplayMode=f'=If({sel} && !({proprio}), DisplayMode.Edit, DisplayMode.Disabled)'),
        etiqueta('lblUtilClienteRot', '="Cliente associado"', FontWeight='=FontWeight.Semibold', Height='=24', Visible='=drpUtilPerfil.Selected.Value = "Cliente"'),
        lista('drpUtilCliente', 'Cliente associado à conta', '=Sort(Clientes, Nome)', '=If(IsBlank(locUtil.Cliente), Blank(), locUtil.Cliente.Nome)',
              **{'Items.Value': '=gev_nome', 'AllowEmptySelection': '=true', 'Visible': '=drpUtilPerfil.Selected.Value = "Cliente"', 'DisplayMode': f'=If({sel} && !({proprio}), DisplayMode.Edit, DisplayMode.Disabled)'}),
        rotulo('lblUtilMotivoRot', 'Motivo (obrigatório para recusar ou bloquear)', auto=True),
        entrada('txtUtilMotivo', 'Motivo da decisão', 'Explica a decisão em poucas palavras', Mode='=TextMode.MultiLine', Height='=72', DisplayMode=f'=If({sel} && !({proprio}), DisplayMode.Edit, DisplayMode.Disabled)'),
        # 1 px de cada lado e não 2 à esquerda: com o iPhone deitado, dois botões de 140 enchem os 290 px e o da direita perdia o contorno
        caixa('conUtilAcoes', {'FillPortions': '=0', 'Height': '=100', 'LayoutGap': '=8', 'LayoutWrap': '=true', 'PaddingLeft': '=1', 'PaddingRight': '=1', 'PaddingTop': '=2'}, [
            botao('btnUtilAprovar', '="Aprovar"', decidir('aprovar', perfil_sel, cliente_sel), DisplayMode=ocupado, Visible=f'={pendente} && !({proprio})', Width='=140'),
            botao('btnUtilRecusar', '="Recusar"', decidir('recusar', motivo_obrigatorio=True), 'perigo', DisplayMode=ocupado, Visible=f'={pendente} && !({proprio})', Width='=140'),
            botao('btnUtilPerfil', '="Mudar perfil"', decidir('perfil', perfil_sel, cliente_sel), 'secundario', DisplayMode=ocupado, Visible=f'={ativa} && !({proprio})', Width='=140'),
            botao('btnUtilBloquear', '="Bloquear"', decidir('bloquear', motivo_obrigatorio=True), 'perigo', DisplayMode=ocupado, Visible=f'={ativa} && !({proprio})', Width='=140'),
            botao('btnUtilDesbloquear', '="Desbloquear"', decidir('desbloquear'), DisplayMode=ocupado, Visible=f'={bloqueada} && !({proprio})', Width='=140'),
        ], 'Horizontal'),
        etiqueta('lblUtilNota', '="Aprovar envia um e-mail à pessoa. Bloquear e mudar o perfil terminam as sessões abertas dessa conta."', auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamMeta'),
    ])
    conteudo = conteudo_lista_detalhe('Util', 'scrUtilizadores', lista_painel, detalhe)
    # Só o Gestor abre este ecrã: os outros perfis voltam ao painel (a função de segurança também não lhes dá escrita)
    return ecra_sessao('scrUtilizadores', 'Utilizadores', conteudo, 'locFiltro: "Pendentes", locUtil: Blank()', voltar='scrPainel',
                       guarda_extra='gblSessao.perfil <> "Gestor", Navigate(scrPainel, ScreenTransition.None)', ativo='utilizadores',
                       depois='If(IsError(Refresh(Utilizadores)), UpdateContext({locMsgTipo: "erro", locMsgTempo: false, locMsg: "Não foi possível atualizar a lista de contas. A lista pode estar desatualizada: volta a abrir o ecrã."}))')


# scrConta («A minha conta»): dados da conta e mudança da palavra-passe (todos os perfis)
def ecra_conta():
    q = chr(34)
    mudar = (
        'If(\n'
        f'    Now() >= gblSessao.expira, {GUARDA},\n'
        f'    IsBlank(txtContaAtual.Text), {ERRO % (q + "Escreve a palavra-passe atual." + q)},\n'
        f'    Len(txtContaNova.Text) < evMinPassword || Len(txtContaNova.Text) > evMaxPassword, {ERRO % (q + "A palavra-passe nova tem de ter entre " + q + " & evMinPassword & " + q + " e " + q + " & evMaxPassword & " + q + " carateres." + q)},\n'
        f'    txtContaNova.Text = txtContaAtual.Text, {ERRO % (q + "A palavra-passe nova tem de ser diferente da atual." + q)},\n'
        f'    txtContaNova.Text <> txtContaConfirmar.Text, {ERRO % (q + "As duas palavras-passe novas não são iguais." + q)},\n'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        f'        {{r: IfError(EvReq_Conta_MudarPassword.Run(gblSessao.token, txtContaAtual.Text, txtContaNova.Text), {FALHA_FLUXO})}},\n'
        '        UpdateContext({locSugestao: "", locVerContaAtual: false}); Reset(txtContaAtual); Reset(txtContaNova); Reset(txtContaConfirmar);\n'
        '        UpdateContext({locAOcupado: false});\n'
        '        If(\n'
        f'            r.resultado = "ok", {OK % "r.mensagem"},\n'
        '            r.token = "sem_sessao", Set(gblAviso, r.mensagem); Set(gblAvisoTipo, "erro"); Set(gblSessao, Blank()); Navigate(scrEntrar, ScreenTransition.Fade),\n'
        f'            {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        ')'
    )
    # Os dois cartões não cabem lado a lado. 306: com 300, «Repetir a palavra-passe nova» fazia duas linhas e só se via uma
    pequeno = 'conContaCartoes.Width < 2 * 306 + 16 + 2'

    def par(n, rot, valor):
        return par_dado(f'conContaDet{n}', f'lblContaDet{n}Rot', f'lblContaDet{n}', rot, valor)

    est = "'Estado da conta (Utilizadores)'"
    # Os dois cartões numa fila que quebra, com a largura calculada (antes a fila trocava de direção e os cartões repartiam a largura
    # por proporções: no telemóvel deitado ficavam com alturas antigas e cortados em baixo, visto a 15/12)
    largura = f'=If({pequeno.replace("conContaCartoes.", "Parent.")}, Parent.Width - 2, RoundDown((Parent.Width - 2 - 16) / 2, 0))'
    lado = {'AlignInContainer': '=AlignInContainer.Start', 'FillPortions': '=0', 'LayoutMinWidth': '=0', 'Width': largura}
    dados_pares = ['Email', 'Perfil', 'Cliente', 'Acesso', 'Sessao']
    # margens 36, contorno 2, topo (64 ou mais, com o nome em duas linhas), linha 1, título 32, os dados, a nota e 8 intervalos de 6
    dados_altura = '=36 + 2 + conContaDadosTopo.Height + 1 + 32 + ' + ' + '.join(f'conContaDet{n}.Height' for n in dados_pares) + ' + lblContaDadosNota.Height + 8 * 6'
    dados = cartao('conContaDados', {**lado, 'Height': dados_altura, 'LayoutGap': '=6'}, [
        # O nome tem a largura toda e a pílula fica na linha do perfil. Ao lado do nome, a pílula deixava-lhe 127 px com o telemóvel ao alto
        # ou deitado, e um «Funcionário» perdia as últimas letras (visto a 30/12)
        caixa('conContaDadosTopo', {'FillPortions': '=0', 'Height': '=Max(64, 2 + lblContaNome.Height + 32)', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=14'}, [
            ctl('btnContaAvatar', 'Classic/Button@2.2.0', {'BorderThickness': '=0', 'Color': '=evVerdeEscuro', 'DisplayMode': '=DisplayMode.View', 'Fill': '=evTerra',
                                                       'FontWeight': '=FontWeight.Bold', 'Height': '=52', 'RadiusBottomLeft': '=26', 'RadiusBottomRight': '=26', 'RadiusTopLeft': '=26', 'RadiusTopRight': '=26',
                                                       'Size': '=evTamSeccao', 'Text': '=Upper(Left(gblSessao.nome, 1))', 'Width': '=52'}),
            caixa('conContaDadosNome', {'FillPortions': '=1', 'Height': '=lblContaNome.Height + 32', 'LayoutMinWidth': '=0'}, [
                # Altura pelas linhas a 18 pt (30 por linha), feita para nunca faltar uma. Quando sobra, sobra por cima: o nome assenta no perfil.
                etiqueta('lblContaNome', '=gblSessao.nome', FontWeight='=FontWeight.Bold',
                         Height='=Max(36, 4 + 30 * With({t: Len(Self.Text) * Self.Size}, If(t * 0.8 <= Self.Width - 10, 1, Max(2, RoundUp(t * 0.74 / Max(1, Self.Width - 80), 0)))))',
                         Size='=18', VerticalAlign='=VerticalAlign.Bottom'),
                # 32 e 2 à direita: a pílula tem 28, e o contorno precisa de 2 px até ao limite do contentor
                caixa('conContaDadosPerfil', {'FillPortions': '=0', 'Height': '=32', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=8', 'LayoutMinWidth': '=0', 'PaddingRight': '=2'}, [
                    etiqueta('lblContaPerfilTexto', '=gblSessao.perfil', esticar=False, cor='=evTextoSuave', FillPortions='=1', Height='=22', LayoutMinWidth='=0', Size='=evTamMeta'),
                    chip('btnContaEstado', "=If(IsBlank(locEu), \"—\", Text(locEu.'Estado da conta'))",
                         f"=If(locEu.'Estado da conta' = {est}.Ativa, evVerdeFundo, evTerraFundo)", f"=If(locEu.'Estado da conta' = {est}.Ativa, evVerdeEscuro, evTerraTexto)"),
                ], 'Horizontal'),
            ]),
        ], 'Horizontal'),
        linha_sep('conContaSep1'),
        etiqueta('lblContaDadosTitulo', '="Os teus dados"', FontWeight='=FontWeight.Bold', Height='=32', Size='=evTamSeccao'),
        par('Email', 'E-mail', "=locEu.'E-mail'"),
        par('Perfil', 'Perfil', '=Text(locEu.Perfil)'),
        par('Cliente', 'Cliente', '=If(IsBlank(locEu.Cliente), "—", locEu.Cliente.Nome)'),
        par('Acesso', 'Último acesso', "=If(IsBlank(locEu.'Último acesso'), \"—\", Text(locEu.'Último acesso', \"dd/mm/yyyy hh:mm\"))"),
        par('Sessao', 'Sessão até', '=Text(gblSessao.expira, "dd/mm/yyyy hh:mm")'),
        etiqueta('lblContaDadosNota', '="O perfil é mudado pelo Gestor. O nome e o e-mail não se mudam na app. Se algum estiver errado, fala com ele."', auto=True, cor='=evTextoSuave', Height='=44', Size='=evTamMeta'),
    ])
    senha = cartao('conContaSenha', {**lado, 'Height': f'={520 + 3 * (ALTURA_SENHA - 48)} + 44 + 8 + lblContaSenhaSub.Height - 44 + lblContaContador.Height - 40', 'LayoutGap': '=8'}, [
        etiqueta('lblContaSenhaTitulo', '="Mudar a palavra-passe"', FontWeight='=FontWeight.Bold', Height='=32', Size='=evTamSeccao'),
        etiqueta('lblContaSenhaSub', '="Precisas da atual. As outras sessões abertas com esta conta terminam e recebes um e-mail a confirmar."', auto=True, cor='=evTextoSuave', Height='=44', Size='=evTamMeta'),
        rotulo('lblContaAtualRot', 'Palavra-passe atual'),
        campo_senha('txtContaAtual', 'Palavra-passe atual', 'A que usas para entrar'),
        rotulo('lblContaNovaRot', 'Palavra-passe nova'),
        campo_senha('txtContaNova', 'Palavra-passe nova', 'Pelo menos 15 carateres', sugestao=True),
        contador_password('lblContaContador', 'txtContaNova'),
        sugerir('btnContaSugerir', ['txtContaNova', 'txtContaConfirmar']),
        rotulo('lblContaConfirmarRot', 'Repetir a palavra-passe nova'),
        campo_senha('txtContaConfirmar', 'Repetir a palavra-passe nova', 'A mesma palavra-passe', sugestao=True),
        botao('btnContaMudar', '=If(locAOcupado, "A gravar…", "Mudar a palavra-passe")', '=' + mudar, AlignInContainer='=AlignInContainer.Stretch',
              DisplayMode='=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)', Height='=48'),
    ])
    conteudo = caixa('conContaConteudo', {'FillPortions': '=1', 'LayoutGap': '=16', **margens_conteudo(1000)}, [
        caixa('conContaTitulo', {'FillPortions': '=0', 'Height': '=40 + lblContaSub.Height + 6'}, [
            etiqueta('lblContaTitulo', '="A minha conta"', FontWeight='=FontWeight.Bold', Height='=40', Size='=evTamTitulo'),
            etiqueta('lblContaSub', '="Os dados da tua conta da app e a palavra-passe com que entras."', auto=True, cor='=evTextoSuave', Height='=26', Size='=evTamCorpo'),
        ]),
        caixa('conContaCartoes', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': f'=If({pequeno.replace("conContaCartoes.", "Self.")}, conContaDados.Height + 16 + conContaSenha.Height, Max(conContaDados.Height, conContaSenha.Height)) + 2',
                                  'LayoutGap': '=16', 'LayoutWrap': '=true', **FOLGA}, [dados, senha], 'Horizontal'),
        espaco_fim('conContaFim', 8),
    ])
    # locEu só se lê depois de a guarda confirmar a sessão
    return ecra_sessao('scrConta', 'A minha conta', conteudo, 'locEu: Blank(), locSugestao: "", locVerContaAtual: false, locVerContaNova: false, locVerContaConfirmar: false',
                       voltar='scrPainel', ativo='conta', limpar='Reset(txtContaAtual); Reset(txtContaNova); Reset(txtContaConfirmar)',
                       depois='UpdateContext({locEu: LookUp(Utilizadores, Utilizador = GUID(gblSessao.utilizadorid))})')


# ---------------------------------------------------------------------------------------------------------------------
# Peças comuns dos ecrãs de lista e detalhe (Recursos e Clientes)
EQUIPA = 'gblSessao.perfil in ["Funcionário", "Gestor"]'
SO_EQUIPA = f'!({EQUIPA}), Navigate(scrPainel, ScreenTransition.None)'


def separador(nome, texto, var, valor, largura, extra='', sim=None, depois=''):
    sim = sim or f'{var} = "{valor}"'
    return ctl(nome, 'Classic/Button@2.2.0', {
        'BorderColor': f'=If({sim}, evVerde, evLinha)', 'BorderThickness': '=1', 'Color': f'=If({sim}, Color.White, evTexto)',
        'Fill': f'=If({sim}, evVerde, Color.White)', 'Height': '=40', 'HoverColor': f'=If({sim}, Color.White, evTexto)',
        'HoverFill': f'=If({sim}, evVerdeEscuro, evSuperficie)', 'OnSelect': f'=UpdateContext({{{var}: "{valor}"{extra}}})' + (f'; {depois}' if depois else ''),
        'PressedColor': '=Color.White', 'PressedFill': '=evVerdeEscuro', **raios(RAIO_CAMPO),
        'Size': '=evTamMeta', 'TabIndex': '=0', 'Text': f'="{texto}"', 'Width': f'={largura}'})


def grelha_separadores(nome, seps, minimo, props=None):
    """Separadores (pílulas de filtro) todos com a mesma largura, numa grelha que quebra pela largura do contentor.
    Com larguras próprias por texto, no iPhone ficavam pílulas de tamanhos diferentes e uma sozinha na segunda fila (visto a 22/12
    em Saídas e devoluções). As filas equilibram-se: 4 pílulas que não cabem numa fila ficam 2 + 2 e não 3 + 1.
    minimo: a largura do texto mais comprido na Open Sans, a letra mais larga das que a app mostra, mais 10 px. Um botão mais
    estreito parte o texto em duas linhas (visto a 30/12: «Confirmadas» não coube em 100 px e coube em 103). No máximo 180 px cada."""
    n = len(seps)
    def filas(w):
        maximo = f'Max(1, Min({n}, RoundDown(({w} - 2 + 8) / ({minimo} + 8), 0)))'
        return f'RoundUp({n} / {maximo}, 0)'
    colunas = f'RoundUp({n} / {filas("Parent.Width")}, 0)'
    for sep in seps:
        (corpo,) = sep.values()
        # o limite de 180 só numa fila: com várias filas um limite deixava caber mais uma pílula na primeira e partia 3 + 1
        corpo['Properties']['Width'] = f'=With({{c: {colunas}}}, With({{w: RoundDown((Parent.Width - 2 - (c - 1) * 8) / c, 0)}}, If(c = {n}, Min(180, w), w)))'
    o = {'FillPortions': '=0', 'Height': f'={filas("Self.Width")} * 48 - 4', 'LayoutGap': '=8', 'LayoutWrap': '=true',
         'PaddingLeft': '=1', 'PaddingTop': '=2'}  # folga: o contorno do botão desenha-se por fora e o contentor cortava-o (24/12)
    o.update(props or {})
    return caixa(nome, o, seps, 'Horizontal')


def aviso_sem_resultados(p, vazio):
    """Aviso no lugar de uma lista sem linhas. Com uma pesquisa escrita, o separador pode ter linhas e ser ela a não encontrar nada."""
    return etiqueta(f'lbl{p}Vazio', f'=If(IsBlank(txt{p}Pesquisa.Text), "{vazio}", "Sem resultados neste separador.")',
                    cor='=evTextoSuave', Height='=32', Visible=f'=IsEmpty(gal{p}Lista.AllItems)')


def painel_branco(nome, props, filhos):
    """Cartão branco dos ecrãs com lista e detalhe. Quando o conteúdo pode não caber (LayoutOverflowY), quem desliza é um contentor por
    dentro do cartão (…Corpo): se fosse o próprio cartão, a margem de baixo não se desenhava e o último botão encostava à borda (visto
    na app publicada a 30/12). Assim as margens de cima e de baixo ficam sempre à vista, e a barra não passa pelos cantos redondos.
    altura: a do cartão numa janela baixa, com a página a deslizar. None quando também aí tem a altura do que leva dentro."""
    p = {'BorderColor': '=evLinha', 'BorderThickness': '=1', 'Fill': '=Color.White', 'LayoutGap': '=10', 'LayoutMinWidth': '=If(Parent.Width < 2 * 320 + 16 + 32, 0, 320)',
         'PaddingBottom': '=16', 'PaddingLeft': '=16', 'PaddingRight': '=16', 'PaddingTop': '=16',
         'RadiusBottomLeft': '=26', 'RadiusBottomRight': '=26', 'RadiusTopLeft': '=26', 'RadiusTopRight': '=26'}
    p.update(props)
    empilhado = baixo = p.pop('altura', 560)
    p.pop('LayoutMinWidth')
    if 'LayoutOverflowY' in p:
        # empilhado (telemóvel), o cartão tem a altura do que leva dentro. A margem de baixo, que agora conta, são mais 16
        empilhado = f"{altura_do_conteudo(filhos, int(p['LayoutGap'][1:]), 16)} + 16"
        baixo = baixo and baixo + 16
        dentro = {k: p.pop(k) for k in ('LayoutGap', 'LayoutJustifyContent', 'LayoutOverflowY', 'PaddingLeft', 'PaddingRight') if k in p}
        filhos = [caixa(f'{nome}Corpo', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=1', 'LayoutMinHeight': '=0', 'LayoutMinWidth': '=0', **dentro}, filhos)]
    painel = caixa(nome, p, filhos)
    painel[nome]['_altura'] = (empilhado, baixo)  # lida (e tirada) por conteudo_lista_detalhe
    return painel


def altura_do_conteudo(filhos, intervalo, margem):
    """Altura que os controlos de uma coluna ocupam, com a margem de cima e os intervalos: o que se vê sempre, mais o que depende de
    cada condição (lida no primeiro controlo que a tem). Um texto que quebra (AutoHeight) entra com a altura que tiver nessa largura,
    mais 1 px: a altura que se lê é arredondada, e um píxel a menos fazia aparecer a barra de deslocamento, que estreita os textos e
    muda outra vez a altura. Serve para um cartão ter o tamanho do que leva dentro, em vez de um número escolhido à mão, que deixa de
    chegar quando se junta um campo e deixa um vazio quando há poucos dados."""
    grupos = {}
    for filho in filhos:
        ((nome, corpo),) = filho.items()
        grupos.setdefault(corpo['Properties'].get('Visible'), []).append((nome, corpo['Properties']))
    def soma(grupo, mais=0):
        numeros, lidas = mais, []
        for nome, q in grupo:
            texto, fixa = q.get('AutoHeight') == '=true', re.fullmatch(r'=\d+( \+ \d+)*', q['Height'])
            numeros += intervalo + (1 if texto else sum(int(n) for n in re.findall(r'\d+', q['Height'])) if fixa else 0)
            lidas += [f'{nome}.Height'] if texto or not fixa else []
        return ' + '.join([str(numeros), *lidas])
    sempre = soma(grupos.pop(None), margem - intervalo)
    return ' + '.join([sempre] + [f'If({grupo[0][0]}.Visible, {soma(grupo)}, 0)' for grupo in grupos.values()])


def linha_galeria(p, titulo, info, chip_texto, chip_fundo, chip_cor, selecionado, menu=None):
    """Modelo de linha das listas: nome, uma linha de detalhe e o estado numa pílula à direita.
    selecionado: condição da linha escolhida. Essa linha tem fundo verde-claro, igual ao de várias pílulas, que desapareciam nela
    («Externo» nos Clientes, visto no iPhone a 15/12): na linha escolhida a pílula fica branca.
    menu: OnSelect de um botão «⋯» na ponta direita da linha (menu de contexto, RF14). Na lista larga o nome, o detalhe e a pílula
    recuam 48. Na estreita o botão vai para a linha da pílula, à direita, e o nome e o detalhe ficam com a largura toda."""
    m = 48 if menu else 0
    ao_lado = f'Parent.TemplateWidth - btn{p}GEstado.Width - 48 - {m}' if m else f'Parent.TemplateWidth - btn{p}GEstado.Width - 48'
    estreita = 'Parent.TemplateWidth - 32'
    fundo = f'=If({selecionado}, Color.White, {chip_fundo[1:]})'
    linha = [
        # o nome e o detalhe vão até à pílula, que tem a largura do texto (com 150 fixos cortavam «50 lugares» e os nomes).
        # Numa lista estreita o nome e o detalhe ficam com a largura toda e a pílula desce para uma linha própria.
        etiqueta(f'lbl{p}GNome', titulo, esticar=False, FontWeight='=FontWeight.Semibold', Height='=28', OnSelect='=Select(Parent)',
                 Width=f'=If({LINHA_ESTREITA}, {estreita}, {ao_lado})', X='=16', Y=f'=If({LINHA_ESTREITA}, 12, 8)', FocusedBorderThickness='=0', **UMA_LINHA),
        etiqueta(f'lbl{p}GInfo', info, esticar=False, cor='=evTextoSuave', Height='=24', OnSelect='=Select(Parent)', Size='=evTamMeta', Width=f'=If({LINHA_ESTREITA}, {estreita}, {ao_lado})', X='=16', Y=f'=If({LINHA_ESTREITA}, 42, 38)', FocusedBorderThickness='=0', **UMA_LINHA),
        chip(f'btn{p}GEstado', chip_texto, fundo, chip_cor, DisabledFill=fundo, X=f'=If({LINHA_ESTREITA}, 21, Parent.TemplateWidth - 16 - {m} - Self.Width)' if m else f'=If({LINHA_ESTREITA}, 21, Parent.TemplateWidth - 16 - Self.Width)', Y=f'=If({LINHA_ESTREITA}, 72, 22)'),
        ctl(f'rec{p}GLinha', 'Rectangle@2.3.0', {'Fill': '=evLinha', 'Height': '=1', 'OnSelect': '=Select(Parent)', 'Width': '=Parent.TemplateWidth', 'X': '=0', 'Y': '=Parent.TemplateHeight - 1'}),
    ]
    if menu:
        # 44 × 44: a área de toque mínima (WCAG 2.5.5 e as regras da Apple). Ao meio da linha larga; na estreita (112) de 64 a 108,
        # ao lado da pílula (72 a 100). O Button clássico não tem AccessibleLabel: o Tooltip diz o que faz.
        linha.insert(3, botao(f'btn{p}GMenu', '="⋯"', menu, 'secundario', BorderColor='=Color.Transparent', Fill='=Color.Transparent', Height='=44',
                              PaddingLeft='=0', PaddingRight='=0', Size='=evTamSeccao', Tooltip='="Ações desta reserva"', Width='=44',
                              X='=Parent.TemplateWidth - 8 - 44', Y=f'=If({LINHA_ESTREITA}, 64, (Parent.TemplateHeight - 44) / 2)'))
    return linha


# Rótulo por cima e campo por baixo: 1 px de cada lado e em baixo (4 de intervalo passam a 3) para a metade do contorno que se
# desenha fora da caixa do campo. Sem ele o contentor cortava uma das linhas, conforme a ampliação do ecrã (visto a 29/12)
CAIXA_CAMPO = {'LayoutGap': '=3', 'PaddingLeft': '=1', 'PaddingRight': '=1'}


def campo(p, n, rot, controlo, visivel=None, base=None, altura=None):
    """Rótulo e controlo, juntos numa caixa para aparecerem e desaparecerem juntos. base: só se vê com um registo escolhido ou novo."""
    (nome_c, corpo_c), = controlo.items()
    altura = altura or (f'Max(48, {nome_c}.Height)' if corpo_c.get('Properties', {}).get('AutoHeight') == '=true' else ('120' if n == 'Morada' else '48'))
    o = {'FillPortions': '=0', 'Height': f'=24 + 4 + {altura}', **CAIXA_CAMPO}
    conds = [f'({c})' for c in (base, visivel) if c]
    if conds:
        o['Visible'] = '=' + ' && '.join(conds)
    return caixa(f'con{p}Campo{n}', o, [rotulo(f'lbl{p}{n}Rot', rot), controlo])


def guardar_registo(fluxo, argumentos, validacoes, tabela, var, chave, colunas):
    """Valida na app (o fluxo volta a validar), chama o fluxo e mostra o registo gravado."""
    q = chr(34)
    linhas = ''.join(f'    {cond}, {ERRO % (q + msg + q)},\n' for cond, msg in validacoes)
    return (
        '=If(\n'
        f'    Now() >= gblSessao.expira, {GUARDA},\n'
        f'{linhas}'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        f'        {{r: IfError({fluxo}.Run(gblSessao.token, {", ".join(argumentos)}), {FALHA_ID})}},\n'
        '        UpdateContext({locAOcupado: false});\n'
        '        If(\n'
        '            r.resultado = "ok",\n'
        f'            IfError(Refresh({tabela}), false);\n'
        f'            UpdateContext({{locNovo: false, {var}: With({{g: GUID(r.id)}}, LookUp({tabela}, {chave} = g))}});\n'
        f'            {OK % "r.mensagem"},\n'
        f'            {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        ')'
    )


def conteudo_lista_detalhe(p, nome_ecra, lista_painel, detalhe):
    """Lista e detalhe numa fila que quebra, com larguras e alturas calculadas e sem FillPortions.
    Antes o contentor trocava de direção pela largura (lado a lado ou empilhados) e os painéis repartiam o espaço por proporções:
    ao rodar o telemóvel ou ao colar, o Studio deixava alturas antigas e os painéis ficavam cortados em baixo (visto no iPhone a 15/12).
    Lado a lado ocupam a altura do ecrã. Num ecrã baixo (telemóvel deitado, portátil pequeno) têm uma altura fixa, e empilhados (ecrã
    estreito) têm a altura do que levam dentro: nos dois casos é a página que desliza."""
    nome = f'con{p}Conteudo'
    empilha = f'{nome}.Width - 32 - 2 < 2 * 320 + 16'
    baixo = f'{nome}.Height - 32 < 560'
    (nome_a, a), (nome_b, b) = [c for painel in (lista_painel, detalhe) for c in painel.items()]
    (empilhado_a, baixo_a), (empilhado_b, baixo_b) = a.pop('_altura'), b.pop('_altura')
    # Lado a lado os dois têm a mesma altura, e só o primeiro a calcula. As alturas vêm do contentor de fora e a da fila vem delas:
    # se um cartão lesse a altura da fila (Parent.Height), uma dependia da outra e o Studio dava erro de referência circular.
    if baixo_a:
        altura_a = f'If({empilha}, {empilhado_a}, {baixo}, {max(baixo_a, baixo_b)} - 2, {nome}.Height - 34)'
    else:  # o formulário do Novo pedido: também numa janela baixa tem de caber todo
        altura_a = f'If({empilha} || {baixo}, Max({empilhado_a}, If({empilha}, 0, {baixo_b} - 2)), {nome}.Height - 34)'
    for corpo, altura in ((a, altura_a), (b, f'If({empilha}, {empilhado_b}, {nome_a}.Height)')):
        props = {k: v for k, v in corpo['Properties'].items() if k not in ('FillPortions', 'Height', 'LayoutMinWidth')}
        props.update({'AlignInContainer': '=AlignInContainer.Start', 'FillPortions': '=0', 'Height': f'={altura}', 'LayoutMinWidth': '=0',
                      'Width': f'=If({empilha}, Parent.Width - 2, RoundDown((Parent.Width - 2 - 16) / 2, 0))'})
        corpo['Properties'] = dict(sorted(props.items()))
    paineis = caixa(f'con{p}Paineis', {
        'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'LayoutGap': '=16', 'LayoutWrap': '=true', **FOLGA,
        # 2 para os contornos. Empilhados, mais os 16 de intervalo
        'Height': f'=If({empilha}, {nome_a}.Height + 16 + {nome_b}.Height, {nome_a}.Height) + 2',
    }, [lista_painel, detalhe], 'Horizontal')
    # Empilhados, a página desliza sempre, nem que sejam 2 px. A barra de deslocamento tira 15 px à largura, os textos ocupam mais linhas
    # e os cartões crescem: se ela aparecesse e desaparecesse conforme essa altura, o desenho podia não assentar (simulação de 30/12).
    fim = f'If({empilha}, Max(16, {nome}.Height - 14 - con{p}Paineis.Height), 16)'
    return caixa(nome, {
        'FillPortions': '=1', 'LayoutGap': '=0', 'LayoutJustifyContent': '=LayoutJustifyContent.Start', 'LayoutOverflowY': '=LayoutOverflow.Scroll',
        'PaddingLeft': '=16', 'PaddingRight': '=16', 'PaddingTop': '=16',
    }, [paineis, espaco_fim(f'con{p}Fim', fim, Visible=f'={empilha} || {baixo}')])


# scrRecursos: catálogo de salas, equipamentos e consumíveis. O Funcionário consulta, só o Gestor cria e altera.
def ecra_recursos():
    p = 'Recurso'
    T = "'Tipo (Recursos)'"
    E = "'Estado do recurso (Recursos)'"
    procura = "StartsWith(Nome, txtRecursoPesquisa.Text) || StartsWith('Código', txtRecursoPesquisa.Text)"
    filtro = lambda t: f'Filter(Recursos, Tipo = {T}.{t}, {procura})'
    # Só lê a tabela com sessão da equipa (no editor gblSessao está vazio e a lista fica vazia, o resto do ecrã vê-se)
    # Sem ShowColumns: no Studio, ThisItem deixava de reconhecer as colunas (Recurso, Nome…). O ecrã Utilizadores usa o mesmo padrão sem ele.
    colunas = "Recurso, Nome, 'Código', Tipo, Capacidade, 'N.º de série', 'Estado do recurso', 'Preço por hora (€)', 'Preço por unidade (€)', Stock, 'Stock mínimo'"
    itens = (f'=If({EQUIPA}, Sort(\n    Switch(\n        locFiltro,\n'
             f'        "Salas", {filtro("Sala")},\n'
             f'        "Equipamentos", {filtro("Equipamento")},\n'
             f"        \"Consumíveis\", {filtro(chr(39) + 'Consumível' + chr(39))},\n"
             f'        Filter(Recursos, {procura})\n    ),\n    Nome\n))')
    baixo = f"(ThisItem.Tipo = {T}.'Consumível' && ThisItem.Stock < ThisItem.'Stock mínimo')"
    # numa lista estreita «Em manutenção» encurta para «Manutenção», para sobrar espaço ao código e ao tipo
    estado_txt = f"=If({baixo}, \"Stock baixo\", {LINHA_ESTREITA} && ThisItem.'Estado do recurso' = {E}.'Em manutenção', \"Manutenção\", Text(ThisItem.'Estado do recurso'))"
    estado_fundo = f"=If({baixo}, evTerraFundo, Switch(ThisItem.'Estado do recurso', {E}.'Disponível', evVerdeFundo, {E}.'Em manutenção', evTerraFundo, evSuperficie))"
    estado_cor = f"=If({baixo}, evTerraTexto, Switch(ThisItem.'Estado do recurso', {E}.'Disponível', evVerdeEscuro, {E}.'Em manutenção', evTerraTexto, evMetalTexto))"
    info = (f"=ThisItem.'Código' & \"  ·  \" & Text(ThisItem.Tipo) & Switch(ThisItem.Tipo, {T}.Sala, \"  ·  \" & ThisItem.Capacidade & \" lugares\", "
            f"{T}.'Consumível', \"  ·  stock \" & ThisItem.Stock, \"\")")
    entradas = ['txtRecursoNome', 'drpRecursoTipo', 'txtRecursoCapacidade', 'txtRecursoSerie', 'txtRecursoPreco', 'txtRecursoStock', 'txtRecursoStockMin', 'drpRecursoEstado']
    limpar = '; '.join(f'Reset({n})' for n in entradas)
    galeria = ctl('galRecursoLista', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Recursos"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=1', 'Items': itens, 'LayoutMinHeight': '=120',
        'OnSelect': f'=UpdateContext({{locRec: ThisItem, locNovo: false, locMsg: ""}}); {limpar}',
        'TabIndex': '=0', 'TemplateFill': '=If(!IsBlank(locRec) && ThisItem.Recurso = locRec.Recurso, evVerdeFundo, Color.White)', 'TemplatePadding': '=0', 'TemplateSize': ALTURA_LINHA_LISTA, 'Visible': '=!IsEmpty(Self.AllItems)',
    }, linha_galeria(p, '=ThisItem.Nome', info, estado_txt, estado_fundo, estado_cor, '!IsBlank(locRec) && ThisItem.Recurso = locRec.Recurso'), 'Vertical')
    gestor = 'gblSessao.perfil = "Gestor"'
    seps = [separador(f'btnRecursoSep{n}', t, 'locFiltro', t, w, ', locRec: Blank(), locNovo: false', depois=limpar) for n, t, w in
            [('Todos', 'Todos', 84), ('Salas', 'Salas', 84), ('Equip', 'Equipamentos', 136), ('Consum', 'Consumíveis', 124)]]
    lista_painel = painel_branco('conRecursoLista', {'LayoutGap': '=12'}, [
        caixa('conRecursoListaTopo', {'FillPortions': '=0', 'Height': '=48', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=8', 'PaddingBottom': '=2', 'PaddingRight': '=2', 'PaddingTop': '=2'}, [
            etiqueta('lblRecursoTitulo', '="Recursos"', esticar=False, FillPortions='=1', LayoutMinWidth='=0', FontWeight='=FontWeight.Bold', Height='=32', Size='=evTamSeccao'),
            botao('btnRecursoNovo', '="Novo recurso"', f'=UpdateContext({{locRec: Blank(), locNovo: true, locMsg: ""}}); {limpar}', Visible='=' + gestor, Width='=150'),
        ], 'Horizontal'),
        grelha_separadores('conRecursoSeparadores', seps, 122),
        entrada('txtRecursoPesquisa', 'Pesquisar pelo início do nome ou do código', 'Pesquisar nome ou código', DelayOutput='=true'),
        aviso_sem_resultados('Recurso', 'Não há recursos neste separador.'),
        galeria,
    ])
    # O Gestor edita o recurso escolhido ou o novo. O Funcionário vê os mesmos campos só para leitura.
    editar = f'{gestor} && (locNovo || !IsBlank(locRec))'
    modo = f'=If({editar}, If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit), DisplayMode.View)'
    tipo = 'drpRecursoTipo.Selected.Value'
    validacoes = [
        ('Len(Trim(txtRecursoNome.Text)) < 2', 'Escreve o nome do recurso (pelo menos 2 carateres).'),
        (f'{tipo} = "Sala" && !IsMatch(Trim(txtRecursoCapacidade.Text), "\\d{{1,5}}")', 'Indica a capacidade da sala em lugares (número inteiro).'),
        (f'!IsBlank(Trim(txtRecursoPreco.Text)) && !IsMatch(Trim(txtRecursoPreco.Text), "\\d{{1,7}}([.,]\\d{{1,2}})?")',
         'O preço é um número com até duas casas decimais (ex.: 25,50).'),
        (f'{tipo} = "Consumível" && (!IsMatch(Trim(txtRecursoStock.Text), "\\d{{1,6}}") || !IsMatch(Trim(txtRecursoStockMin.Text), "\\d{{1,6}}"))',
         'Indica o stock e o stock mínimo em unidades (números inteiros).'),
    ]
    argumentos = [
        'If(locNovo, "", Text(locRec.Recurso))', 'Trim(txtRecursoNome.Text)', '""',
        f'Switch({tipo}, "Sala", "sala", "Equipamento", "equipamento", "consumivel")', 'Trim(txtRecursoCapacidade.Text)', 'Trim(txtRecursoSerie.Text)',
        'Switch(drpRecursoEstado.Selected.Value, "Disponível", "disponivel", "Em manutenção", "manutencao", "inativo")',
        # o fluxo recebe o preço com ponto decimal, seja qual for a língua do browser
        'Substitute(Trim(txtRecursoPreco.Text), ",", ".")', 'Trim(txtRecursoStock.Text)', 'Trim(txtRecursoStockMin.Text)',
    ]
    guardar = guardar_registo('EvReq_Recurso_Guardar', argumentos, validacoes, 'Recursos', 'locRec', 'Recurso', colunas)
    campo_preco = campo(p, 'Preco', 'Preço por hora (€)', entrada('txtRecursoPreco', 'Preço em euros', 'Ex.: 25,50', DisplayMode=modo,
                        Default=f"=Text(If({tipo} = \"Consumível\", locRec.'Preço por unidade (€)', locRec.'Preço por hora (€)'))"), base='locNovo || !IsBlank(locRec)')
    campo_preco['conRecursoCampoPreco']['Children'][0]['lblRecursoPrecoRot']['Properties']['Text'] = f'=If({tipo} = "Consumível", "Preço por unidade (€)", "Preço por hora (€)")'
    detalhe = painel_branco('conRecursoDetalhe', {'altura': 900, 'LayoutJustifyContent': '=LayoutJustifyContent.Start', 'LayoutOverflowY': '=LayoutOverflow.Scroll', 'PaddingLeft': '=20', 'PaddingRight': '=20'}, [
        etiqueta('lblRecursoDetTitulo', '=If(locNovo, "Novo recurso", IsBlank(locRec), "Escolhe um recurso na lista", locRec.Nome)', FontWeight='=FontWeight.Bold', Height=TITULO_LINHAS, Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Top'),
        etiqueta('lblRecursoDetSub', f'=If({gestor}, If(IsBlank(locRec) && !locNovo, "Escolhe um recurso na lista para ver os dados, ou carrega em Novo recurso.", "Preenche os campos e grava. O tipo escolhe-se só ao criar e o código é automático."), If(IsBlank(locRec), "Escolhe um recurso na lista para ver os dados.", "Só o Gestor cria e altera recursos. Aqui consultas os dados."))',
                 auto=True, cor='=evTextoSuave', Height='=24', Size='=evTamMeta'),
        campo(p, 'Nome', 'Nome', entrada('txtRecursoNome', 'Nome do recurso', 'Ex.: Sala Atlântico', Default='=locRec.Nome', DisplayMode=modo, MaxLength='=160'), base='locNovo || !IsBlank(locRec)'),
        # O código é gerado pelo fluxo ao criar (SL-0001, EQ-0001, CN-0001) e nunca muda
        campo(p, 'Codigo', 'Código da etiqueta', etiqueta('lblRecursoCodigo', "=If(locNovo, \"Atribuído ao criar: SL-, EQ- ou CN- e o número seguinte\", locRec.'Código')",
                                                          auto=True, cor="=If(locNovo, evTextoSuave, evTexto)", Height='=48', Size='=evTamCorpo', VerticalAlign='=VerticalAlign.Middle'), base='locNovo || !IsBlank(locRec)'),
        campo(p, 'Tipo', 'Tipo', lista('drpRecursoTipo', 'Tipo de recurso', '=["Sala", "Equipamento", "Consumível"]', '=If(IsBlank(locRec), "Sala", Text(locRec.Tipo))',
                                       DisplayMode=f'=If({gestor} && locNovo && !locAOcupado, DisplayMode.Edit, DisplayMode.View)'), base='locNovo || !IsBlank(locRec)'),
        campo(p, 'Capacidade', 'Capacidade (lugares)', entrada('txtRecursoCapacidade', 'Capacidade em lugares', 'Ex.: 40', Default='=Text(locRec.Capacidade)', DisplayMode=modo), f'{tipo} = "Sala"', base='locNovo || !IsBlank(locRec)'),
        campo(p, 'Serie', 'N.º de série', entrada('txtRecursoSerie', 'Número de série', 'Opcional', Default="=locRec.'N.º de série'", DisplayMode=modo, MaxLength='=60'), f'{tipo} = "Equipamento"', base='locNovo || !IsBlank(locRec)'),
        # nos consumíveis o mesmo campo é o preço por unidade (coluna do script 12, para a fatura da D4); o fluxo grava-o na coluna certa
        campo_preco,
        campo(p, 'Stock', 'Stock (unidades)', entrada('txtRecursoStock', 'Stock em unidades', 'Ex.: 200', Default='=Text(locRec.Stock)', DisplayMode=modo), f'{tipo} = "Consumível"', base='locNovo || !IsBlank(locRec)'),
        campo(p, 'StockMin', 'Stock mínimo', entrada('txtRecursoStockMin', 'Stock mínimo em unidades', 'Avisa abaixo disto', Default="=Text(locRec.'Stock mínimo')", DisplayMode=modo), f'{tipo} = "Consumível"', base='locNovo || !IsBlank(locRec)'),
        campo(p, 'Estado', 'Estado', lista('drpRecursoEstado', 'Estado do recurso', '=["Disponível", "Em manutenção", "Inativo"]',
                                           "=If(IsBlank(locRec), \"Disponível\", Text(locRec.'Estado do recurso'))", DisplayMode=modo), base='locNovo || !IsBlank(locRec)'),
        caixa('conRecursoAcoes', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=If(Self.Width < 190 + 8 + 120 + 2, 2 * 44 + 8, 44) + 4', 'LayoutAlignItems': '=LayoutAlignItems.Start', 'LayoutGap': '=8', 'PaddingLeft': '=1', 'PaddingRight': '=1', 'PaddingTop': '=2',
                                 'LayoutDirection': '=If(Self.Width < 190 + 8 + 120 + 2, LayoutDirection.Vertical, LayoutDirection.Horizontal)', 'Visible': '=' + editar}, [
            botao('btnRecursoGuardar', '=If(locAOcupado, "A gravar…", If(locNovo, "Criar recurso", "Guardar alterações"))', guardar,
                  DisplayMode='=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)', FillPortions='=0', LayoutMinWidth='=0', Width='=If(Parent.Width < 190 + 8 + 120 + 2, Parent.Width - 2, 190)'),
            botao('btnRecursoCancelar', '="Cancelar"', f'=UpdateContext({{locNovo: false, locMsg: ""}}); {limpar}', 'secundario',
                  DisplayMode='=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)', FillPortions='=0', LayoutMinWidth='=0', Width='=If(Parent.Width < 190 + 8 + 120 + 2, Parent.Width - 2, 120)'),
        ], 'Horizontal'),
        etiqueta('lblRecursoNota', '="Inativo tira o recurso da disponibilidade e das reservas novas, sem apagar o histórico."', auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamMeta'),
    ])
    conteudo = conteudo_lista_detalhe(p, 'scrRecursos', lista_painel, detalhe)
    # gblAbrirRecurso: o Gestor abriu este recurso a partir dos Alertas (stock baixo ou conflito, D2)
    abrir = f'If(!IsBlank(gblAbrirRecurso), UpdateContext({{locRec: gblAbrirRecurso, locNovo: false, locFiltro: "Todos"}}); Reset(txtRecursoPesquisa); {limpar}; Set(gblAbrirRecurso, Blank()))'
    return ecra_sessao('scrRecursos', 'Recursos', conteudo, 'locFiltro: "Todos", locRec: Blank(), locNovo: false', voltar='scrPainel',
                       guarda_extra=SO_EQUIPA, ativo='recursos', depois=abrir)


# scrClientes: clientes internos e externos (Funcionário e Gestor criam e alteram)
def ecra_clientes():
    p = 'Cli'
    T = "'Tipo (Clientes)'"
    procura = 'StartsWith(Nome, txtCliPesquisa.Text) || StartsWith(NIF, txtCliPesquisa.Text)'
    colunas = "Cliente, Nome, NIF, Tipo, 'E-mail', Telefone, 'Morada de faturação'"
    itens = (f'=If({EQUIPA}, Sort(\n    Switch(\n        locFiltro,\n'
             f'        "Internos", Filter(Clientes, Tipo = {T}.Interno, {procura}),\n'
             f'        "Externos", Filter(Clientes, Tipo = {T}.Externo, {procura}),\n'
             f'        Filter(Clientes, {procura})\n    ),\n    Nome\n))')
    entradas = ['txtCliNome', 'txtCliNif', 'drpCliTipo', 'txtCliEmail', 'txtCliTelefone', 'txtCliMorada']
    limpar = '; '.join(f'Reset({n})' for n in entradas)
    info = "=\"NIF \" & ThisItem.NIF & If(IsBlank(ThisItem.'E-mail'), \"\", \"  ·  \" & ThisItem.'E-mail')"
    galeria = ctl('galCliLista', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Clientes"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=1', 'Items': itens, 'LayoutMinHeight': '=120',
        'OnSelect': f'=UpdateContext({{locCli: ThisItem, locNovo: false, locMsg: ""}}); {limpar}',
        'TabIndex': '=0', 'TemplateFill': '=If(!IsBlank(locCli) && ThisItem.Cliente = locCli.Cliente, evVerdeFundo, Color.White)', 'TemplatePadding': '=0', 'TemplateSize': ALTURA_LINHA_LISTA, 'Visible': '=!IsEmpty(Self.AllItems)',
    }, linha_galeria(p, '=ThisItem.Nome', info, '=Text(ThisItem.Tipo)', f'=If(ThisItem.Tipo = {T}.Interno, evSuperficie, evVerdeFundo)',
                     f'=If(ThisItem.Tipo = {T}.Interno, evMetalTexto, evVerdeEscuro)', '!IsBlank(locCli) && ThisItem.Cliente = locCli.Cliente'), 'Vertical')
    seps = [separador(f'btnCliSep{t}', t, 'locFiltro', t, 104, ', locCli: Blank(), locNovo: false', depois=limpar) for t in ['Todos', 'Internos', 'Externos']]
    lista_painel = painel_branco('conCliLista', {'LayoutGap': '=12'}, [
        caixa('conCliListaTopo', {'FillPortions': '=0', 'Height': '=48', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=8', 'PaddingBottom': '=2', 'PaddingRight': '=2', 'PaddingTop': '=2'}, [
            etiqueta('lblCliTitulo', '="Clientes"', esticar=False, FillPortions='=1', LayoutMinWidth='=0', FontWeight='=FontWeight.Bold', Height='=32', Size='=evTamSeccao'),
            botao('btnCliNovo', '="Novo cliente"', f'=UpdateContext({{locCli: Blank(), locNovo: true, locMsg: ""}}); {limpar}', Width='=150'),
        ], 'Horizontal'),
        etiqueta('lblCliAjuda', '="Cliente é a entidade para quem se reserva (departamento ou empresa). Quem entra na app é um Utilizador: o perfil Cliente fica ligado a um destes clientes."',
                 auto=True, cor='=evTextoSuave', FillPortions='=0', Height='=40', Size='=evTamMeta'),
        grelha_separadores('conCliSeparadores', seps, 88),
        entrada('txtCliPesquisa', 'Pesquisar pelo início do nome ou do NIF', 'Pesquisar nome ou NIF', DelayOutput='=true'),
        aviso_sem_resultados('Cli', 'Não há clientes neste separador.'),
        galeria,
    ])
    editar = 'locNovo || !IsBlank(locCli)'
    modo = f'=If({editar}, If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit), DisplayMode.View)'
    nif = 'Substitute(Trim(txtCliNif.Text), " ", "")'
    validacoes = [
        ('Len(Trim(txtCliNome.Text)) < 2', 'Escreve o nome do cliente (pelo menos 2 carateres).'),
        (f'Len({nif}) < 5 || Len({nif}) > 20', 'O NIF tem entre 5 e 20 carateres.'),
        ('!IsBlank(Trim(txtCliEmail.Text)) && !IsMatch(Trim(txtCliEmail.Text), Match.Email)', 'O e-mail não parece válido.'),
    ]
    argumentos = ['If(locNovo, "", Text(locCli.Cliente))', 'Trim(txtCliNome.Text)', f'Upper({nif})', 'Lower(drpCliTipo.Selected.Value)',
                  'Lower(Trim(txtCliEmail.Text))', 'Trim(txtCliTelefone.Text)', 'Trim(txtCliMorada.Text)']
    guardar = guardar_registo('EvReq_Cliente_Guardar', argumentos, validacoes, 'Clientes', 'locCli', 'Cliente', colunas)
    detalhe = painel_branco('conCliDetalhe', {'altura': 820, 'LayoutJustifyContent': '=LayoutJustifyContent.Start', 'LayoutOverflowY': '=LayoutOverflow.Scroll', 'PaddingLeft': '=20', 'PaddingRight': '=20'}, [
        etiqueta('lblCliDetTitulo', '=If(locNovo, "Novo cliente", IsBlank(locCli), "Escolhe um cliente na lista", locCli.Nome)', FontWeight='=FontWeight.Bold', Height=TITULO_LINHAS, Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Top'),
        etiqueta('lblCliDetSub', '="Só os dados precisos para as reservas e a faturação. O e-mail recebe os avisos de confirmação e rejeição."',
                 auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamMeta'),
        campo(p, 'Nome', 'Nome', entrada('txtCliNome', 'Nome do cliente', 'Empresa ou pessoa', Default='=locCli.Nome', DisplayMode=modo, MaxLength='=160'), base='locNovo || !IsBlank(locCli)'),
        campo(p, 'Nif', 'NIF', entrada('txtCliNif', 'NIF do cliente', 'Ex.: 500000000', Default='=locCli.NIF', DisplayMode=modo, MaxLength='=20'), base='locNovo || !IsBlank(locCli)'),
        campo(p, 'Tipo', 'Tipo', lista('drpCliTipo', 'Tipo de cliente', '=["Externo", "Interno"]', '=If(IsBlank(locCli), "Externo", Text(locCli.Tipo))', DisplayMode=modo), base='locNovo || !IsBlank(locCli)'),
        campo(p, 'Email', 'E-mail para os avisos', entrada('txtCliEmail', 'E-mail do cliente', 'Opcional', Default="=locCli.'E-mail'", DisplayMode=modo, MaxLength='=100'), base='locNovo || !IsBlank(locCli)'),
        campo(p, 'Telefone', 'Telefone', entrada('txtCliTelefone', 'Telefone do cliente', 'Opcional', Default='=locCli.Telefone', DisplayMode=modo, MaxLength='=30'), base='locNovo || !IsBlank(locCli)'),
        campo(p, 'Morada', 'Morada de faturação', entrada('txtCliMorada', 'Morada de faturação', 'Opcional', Default="=locCli.'Morada de faturação'", DisplayMode=modo,
                                                         MaxLength='=500', Mode='=TextMode.MultiLine', Height='=120'), base='locNovo || !IsBlank(locCli)'),
        caixa('conCliAcoes', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=If(Self.Width < 190 + 8 + 120 + 2, 2 * 44 + 8, 44) + 4', 'LayoutAlignItems': '=LayoutAlignItems.Start', 'LayoutGap': '=8', 'PaddingLeft': '=1', 'PaddingRight': '=1', 'PaddingTop': '=2',
                                 'LayoutDirection': '=If(Self.Width < 190 + 8 + 120 + 2, LayoutDirection.Vertical, LayoutDirection.Horizontal)', 'Visible': '=' + editar}, [
            botao('btnCliGuardar', '=If(locAOcupado, "A gravar…", If(locNovo, "Criar cliente", "Guardar alterações"))', guardar,
                  DisplayMode='=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)', FillPortions='=0', LayoutMinWidth='=0', Width='=If(Parent.Width < 190 + 8 + 120 + 2, Parent.Width - 2, 190)'),
            botao('btnCliCancelar', '="Cancelar"', f'=UpdateContext({{locNovo: false, locMsg: ""}}); {limpar}', 'secundario',
                  DisplayMode='=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)', FillPortions='=0', LayoutMinWidth='=0', Width='=If(Parent.Width < 190 + 8 + 120 + 2, Parent.Width - 2, 120)'),
        ], 'Horizontal'),
    ])
    conteudo = conteudo_lista_detalhe(p, 'scrClientes', lista_painel, detalhe)
    return ecra_sessao('scrClientes', 'Clientes', conteudo, 'locFiltro: "Todos", locCli: Blank(), locNovo: false', voltar='scrPainel',
                       guarda_extra=SO_EQUIPA, ativo='clientes')


# scrDisponibilidade: salas e equipamentos livres num dia, entre duas horas (RF04). Só consulta, não reserva.
def ecra_disponibilidade():
    T = "'Tipo (Recursos)'"
    E = "'Estado do recurso (Recursos)'"
    R = "'Estado da reserva (Reservas)'"
    minutos = lambda d: f'Value(Left({d}.Selected.Value, 2)) * 60 + Value(Right({d}.Selected.Value, 2))'
    # Ocupam o recurso as reservas Por validar, Confirmadas e Em uso cujas linhas se cruzam com o período (início < fim pedido e fim > início pedido)
    consultar = (
        f'With(\n'
        f'    {{i: {minutos("drpDispInicio")}, f: {minutos("drpDispFim")}}},\n'
        '    If(\n'
        f'        IsBlank(dpkDispData.SelectedDate), {ERRO % (chr(34) + "Escolhe o dia." + chr(34))},\n'
        f'        f <= i, {ERRO % (chr(34) + "A hora de fim tem de ser depois da hora de início." + chr(34))},\n'
        f'        !IsBlank(Trim(txtDispCapacidade.Text)) && !IsMatch(Trim(txtDispCapacidade.Text), "\\d{{1,5}}"), {ERRO % (chr(34) + "A capacidade mínima é um número de lugares." + chr(34))},\n'
        '        With(\n'
        '            {pIni: DateAdd(dpkDispData.SelectedDate, i, TimeUnit.Minutes), pFim: DateAdd(dpkDispData.SelectedDate, f, TimeUnit.Minutes)},\n'
        # o período vai primeiro para variáveis: o Studio só envia ao Dataverse comparações com valores já calculados
                # locAOcupado bloqueia o botão até ao fim (duas consultas sobrepostas misturavam períodos). Se uma leitura falha,
        # locVer fica falso e não se mostra nada, porque sem as reservas todos os recursos pareceriam livres.
        '            UpdateContext({locAOcupado: true, locFalhou: false, locVer: false, locIni: pIni, locFim: pFim, locCapMin: If(IsBlank(Trim(txtDispCapacidade.Text)), 0, Value(Trim(txtDispCapacidade.Text))), locMsg: ""});\n'
        "            If(IsError(ClearCollect(colDispReservas, Filter(Reservas, 'Início' < locFim, Fim > locIni, "
        f"'Estado da reserva' = {R}.'Por validar' || 'Estado da reserva' = {R}.Confirmada || 'Estado da reserva' = {R}.'Em uso'))), UpdateContext({{locFalhou: true}}));\n"
        "            If(!locFalhou, If(IsError(ClearCollect(colDispLinhas, Filter('Linhas de reserva', 'Início' < locFim, Fim > locIni))), UpdateContext({locFalhou: true})));\n"
        # os recursos ativos vão para uma coleção: a lista mostra só os livres e as contagens dizem quantos ficaram de fora
        f"            If(!locFalhou, If(IsError(ClearCollect(colDispRecursos, Filter(Recursos, 'Estado do recurso' <> {E}.Inativo))), UpdateContext({{locFalhou: true}})));\n"
        '            If(!locFalhou, ClearCollect(\n'
        '                colDispOcupacoes,\n'
        '                ForAll(\n'
        '                    Filter(colDispLinhas As l, !IsBlank(LookUp(colDispReservas As v, v.Reserva = l.Reserva.Reserva))) As m,\n'
        "                    {recurso: m.Recurso.Recurso, numero: LookUp(colDispReservas As v, v.Reserva = m.Reserva.Reserva).'Número', inicio: m.'Início', fim: m.Fim}\n"
        '                )\n'
        '            ));\n'
        f'            If(locFalhou, {ERRO % (chr(34) + "Não foi possível ler as reservas. Os resultados não se mostram para não parecerem livres. Tenta de novo." + chr(34))}, UpdateContext({{locVer: true}}));\n'
        '            UpdateContext({locAOcupado: false})\n'
        '        )\n'
        '    )\n'
        ')'
    )
    # Recursos do separador (da coleção lida na consulta). A lista mostra só os livres em todo o período: os em manutenção e os
    # ocupados apareciam com o aviso, mas quer-se ver só o que se pode reservar (15/12). As contagens dizem quantos ficaram de fora.
    do_tipo = (f'If(locTipo = "Equipamentos", Filter(colDispRecursos, Tipo = {T}.Equipamento), '
               f'Filter(colDispRecursos, Tipo = {T}.Sala, locCapMin = 0 || Capacidade >= locCapMin))')
    manut_r = f"r.'Estado do recurso' = {E}.'Em manutenção'"
    livre_r = f'!({manut_r}) && IsBlank(LookUp(colDispOcupacoes, recurso = r.Recurso))'
    itens = f'=If({EQUIPA}, Sort(Filter({do_tipo} As r, {livre_r}), Nome))'
    pequeno = 'scrDisponibilidade.Size = ScreenSize.Small'
    # Estado de cada recurso no período: «—» antes da consulta, depois manutenção, livre ou ocupado (por esta ordem)
    ocup = 'LookUp(colDispOcupacoes, recurso = ThisItem.Recurso)'
    manut = f"ThisItem.'Estado do recurso' = {E}.'Em manutenção'"
    porEstado = lambda antes, m, livre, ocupado: f'=With({{o: {ocup}}}, If(!locVer, {antes}, {manut}, {m}, IsBlank(o), {livre}, {ocupado}))'
    estado = porEstado('"—"', '"Em manutenção"', '"Livre"', '"Ocupado"')
    fundo = porEstado('evSuperficie', 'evTerraFundo', 'evVerdeFundo', 'evFogoFundo')
    cor = porEstado('evMetalTexto', 'evTerraTexto', 'evVerdeEscuro', 'evFogoTexto')
    icone = porEstado('Icon.CalendarBlank', 'Icon.Warning', 'Icon.Check', 'Icon.Cancel')
    borda = porEstado('evLinha', 'evTerra', 'evLinha', 'evFogoBorda')
    dados = f"=ThisItem.'Código' & If(ThisItem.Tipo = {T}.Sala, \"  ·  \" & ThisItem.Capacidade & \" lugares\", \"\")"
    detalhe = (f"=With({{o: {ocup}, n: CountRows(Filter(colDispOcupacoes, recurso = ThisItem.Recurso))}}, If(!locVer, \"Carrega em «Ver disponibilidade».\", {manut}, \"Em manutenção: não se pode reservar.\", "
               "IsBlank(o), \"Livre em todo o período.\", "
               # se a reserva começa ou acaba noutro dia, mostra também o dia
               "\"Reserva \" & o.numero & \", \" & If(Text(o.inicio, \"yyyymmdd\") = Text(locIni, \"yyyymmdd\") && Text(o.fim, \"yyyymmdd\") = Text(locIni, \"yyyymmdd\"), "
               "Text(o.inicio, \"hh:mm\") & \"–\" & Text(o.fim, \"hh:mm\"), Text(o.inicio, \"dd/mm hh:mm\") & \"–\" & Text(o.fim, \"dd/mm hh:mm\")) "
               "& If(n > 1, \" (e mais \" & (n - 1) & \")\", \"\")))")
    # Grelha de cartões, como os mosaicos do painel: colunas pelo tamanho do ecrã (WrapCount não se lê de fora da galeria)
    # com menos recursos do que colunas, os cartões ocupam a largura toda (um cartão sozinho ficava a meia largura)
    colunas = 'Max(1, Min(3, RoundDown(galDispLista.Width / 340, 0), galDispLista.AllItemsCount))'
    # a pílula só aparece com folga: abaixo de 460 (duas colunas a 900 px) cortava o nome e os dados do recurso
    largo = 'Parent.TemplateWidth >= 460'
    galeria = ctl('galDispLista', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Disponibilidade dos recursos"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0',
        'Height': f'=If(!locVer, 0, RoundUp(galDispLista.AllItemsCount / {colunas}, 0) * 132)', 'Items': itens, 'ShowScrollbar': '=false',
        'TabIndex': '=0', 'TemplatePadding': '=0', 'TemplateSize': '=132', 'WrapCount': '=' + colunas.replace('galDispLista.', 'Self.'),
    }, [
        # fundo do cartão: botão sem ação, porque o Rectangle clássico não tem cantos redondos. Disabled para mostrar o contorno (ver chip)
        ctl('btnDispGFundo', 'Classic/Button@2.2.0', {
            'BorderColor': borda, 'BorderThickness': '=1', 'DisabledBorderColor': borda, 'DisabledFill': '=Color.White', 'DisplayMode': '=DisplayMode.Disabled', 'Fill': '=Color.White',
            'Height': '=Parent.TemplateHeight - 16', 'RadiusBottomLeft': '=28', 'RadiusBottomRight': '=28', 'RadiusTopLeft': '=28', 'RadiusTopRight': '=28',
            'Text': '=""', 'Width': '=Parent.TemplateWidth - 16', 'X': '=8', 'Y': '=8'}),
        ctl('btnDispGIcone', 'Classic/Button@2.2.0', {
            'BorderThickness': '=0', 'DisabledFill': fundo, 'DisplayMode': '=DisplayMode.View', 'Fill': fundo, 'Height': '=44',
            'RadiusBottomLeft': '=12', 'RadiusBottomRight': '=12', 'RadiusTopLeft': '=12', 'RadiusTopRight': '=12', 'Text': '=""', 'Width': '=44', 'X': '=24', 'Y': '=24'}),
        ctl('icoDispGIcone', 'Classic/Icon@2.5.0', {'Color': cor, 'Height': '=22', 'Icon': icone, 'Width': '=22', 'X': '=35', 'Y': '=35'}),
        etiqueta('lblDispGNome', '=ThisItem.Nome', esticar=False, FocusedBorderThickness='=0', FontWeight='=FontWeight.Semibold', Height='=26', **UMA_LINHA_AO_TOQUE,
                 # no telemóvel a letra desce para «Kit de 4 microfones sem fios» caber
                 Size='=If(Parent.TemplateWidth < 370, evTamCorpo, evTamSeccao)', Width=f'=Parent.TemplateWidth - 16 - 80 - If({largo}, btnDispGEstado.Width + 32, 16)', X='=80', Y='=20'),
        etiqueta('lblDispGDados', dados, esticar=False, cor='=evTextoSuave', FocusedBorderThickness='=0', Height='=22', Size='=evTamMeta',
                 Width=f'=Parent.TemplateWidth - 16 - 80 - If({largo}, btnDispGEstado.Width + 32, 16)', X='=80', Y='=46', **UMA_LINHA_AO_TOQUE),
        # em cartões estreitos a pílula sai: o ícone, a cor e a linha de baixo já dizem o estado
        chip('btnDispGEstado', estado, fundo, cor, Visible='=' + largo, X='=Parent.TemplateWidth - 8 - 16 - Self.Width', Y='=24'),
        ctl('recDispGLinha', 'Rectangle@2.3.0', {'Fill': '=evLinha', 'Height': '=1', 'Width': '=Parent.TemplateWidth - 16 - 32', 'X': '=24', 'Y': '=80'}),
        etiqueta('lblDispGDetalhe', detalhe, esticar=False, cor=cor, FocusedBorderThickness='=0', Height='=28', Size='=evTamMeta',
                 Width='=Parent.TemplateWidth - 16 - 32', X='=24', Y='=88', **UMA_LINHA_AO_TOQUE),
    ], 'Vertical')
    horas = '=ForAll(Sequence(33, 14), Text(DateAdd(Date(2000, 1, 1), Value * 30, TimeUnit.Minutes), "hh:mm"))'
    # Filtros em duas linhas de controlos diretos (sem caixas dentro de caixas): uma de rótulos e outra de campos, com as
    # mesmas proporções e larguras mínimas, para as colunas ficarem alinhadas. O botão está na linha dos campos, por isso
    # fica sempre à altura deles. Num telemóvel os campos empilham e os rótulos dão lugar a uma linha de ajuda.
    fixo = {'FillPortions': '=0'}
    mudou = '=UpdateContext({locVer: false})'
    sem_equip = 'locTipo <> "Equipamentos"'
    colunas_f = [  # nome, rótulo, proporção, largura mínima, visível
        # mínimos medidos no Studio: com 120 e 76 o dia («15/12/20…») e as horas («09:0…») ficavam cortados no tablet
        ('Data', 'Dia', 3, 150, None), ('Inicio', 'Das', 2, 96, None), ('Fim', 'Às', 2, 96, None),
        ('Capacidade', 'Lugares (mínimo)', 2, 160, sem_equip), ('Acao', '', 3, 180, None)]
    # Empilha no telemóvel e sempre que a linha não cabe (senão o botão ficava de fora). Empilhados, as proporções passam a 0:
    # num contentor vertical valeriam para a altura.
    precisa = 'If(locTipo = "Equipamentos", 150 + 96 + 96 + 180 + 3 * 12, 150 + 96 + 96 + 160 + 180 + 4 * 12)'
    estreito = f'({pequeno} || conDispFiltros.Width - 36 < {precisa})'
    # Larguras calculadas (mínimo + parte da sobra pelas proporções), sem FillPortions: a linha de campos é uma fila que quebra e
    # nunca troca de direção. Com LayoutDirection calculado, ao colar e no telemóvel o Studio deixava os campos achatados em riscas
    # (visto a 15/12 no iPhone e no Studio a 600 px). Empilhados, cada campo ocupa a linha toda.
    equip = 'locTipo = "Equipamentos"'
    soma_min = f'If({equip}, 150 + 96 + 96 + 180, 150 + 96 + 96 + 160 + 180)'
    soma_p = f'If({equip}, 10, 12)'
    gaps = f'If({equip}, 3, 4) * 12'
    largura = lambda p, m: f'=If({estreito}, Parent.Width, {m} + RoundDown((Parent.Width - {gaps} - {soma_min}) * {p} / {soma_p}, 0))'
    medida = {n: {'AlignInContainer': '=AlignInContainer.Start', 'FillPortions': '=0', 'LayoutMinWidth': '=0', 'Width': largura(p, m), **({'Visible': '=' + v} if v else {})} for n, _, p, m, v in colunas_f}
    # Os campos cedem 3 px de largura: 1 de margem à esquerda e 2 à direita, para o contorno, que se desenha metade fora da caixa, e para
    # a fração de píxel que falta quando o Windows está a 110, 125 ou 150 %
    medida_c = {n: {**d, 'Width': d['Width'].replace('Parent.Width', '(Parent.Width - 3)')} for n, d in medida.items()}
    rotulos = caixa('conDispRotulos', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=28', 'LayoutAlignItems': '=LayoutAlignItems.Stretch', 'LayoutGap': '=12', 'Visible': f'=!{estreito}'}, [
        etiqueta(f'lblDisp{n}Rot', f'="{r}"', FontWeight='=FontWeight.Semibold', Height='=28', PaddingBottom='=2', PaddingTop='=0', Size='=evTamCorpo',
                 VerticalAlign='=VerticalAlign.Middle', Wrap='=false', **medida[n])
        for n, r, *_ in colunas_f], 'Horizontal')
    empilhados = '(If(locTipo = "Equipamentos", 4, 5) * 48 + If(locTipo = "Equipamentos", 3, 4) * 12)'
    campos = caixa('conDispCampos', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': f'=If({estreito}, {empilhados}, 48) + 4',
                                     'LayoutGap': '=12', 'LayoutWrap': '=true', 'PaddingBottom': '=2', 'PaddingLeft': '=1', 'PaddingTop': '=2'}, [
        ctl('dpkDispData', 'Classic/DatePicker@2.6.0', dict(sorted({
            'AccessibleLabel': '="Dia"', 'AlignInContainer': '=AlignInContainer.Stretch', 'BorderColor': '=evBorda', 'Color': '=evTexto', 'DefaultDate': '=Today()',
            'Format': '=DateTimeFormat.ShortDate', 'Height': '=48', 'IconBackground': '=evVerde', 'IconFill': '=Color.White', 'OnChange': mudou, 'Size': '=evTamCorpo',
            'TabIndex': '=0', **medida_c['Data']}.items()))),
        lista('drpDispInicio', 'Hora de início', horas, '="09:00"', OnChange=mudou, **medida_c['Inicio']),
        lista('drpDispFim', 'Hora de fim', horas, '="18:00"', OnChange=mudou, **medida_c['Fim']),
        entrada('txtDispCapacidade', 'Capacidade mínima em lugares', 'Ex.: 20', OnChange=mudou, **medida_c['Capacidade']),
        botao('btnDispVer', '=If(locAOcupado, "A consultar…", "Ver disponibilidade")', '=' + consultar,
              DisplayMode='=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)', Height='=48', **medida_c['Acao']),
    ], 'Horizontal')
    ajuda = etiqueta('lblDispAjuda', '="Dia, hora de início, hora de fim e lugares mínimos (só salas)."', auto=True, cor='=evTextoSuave', Height='=20', Size='=evTamMeta',
                     Visible='=' + estreito, FillPortions='=0')
    filtros = cartao('conDispFiltros', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'LayoutGap': '=12',
                                        'Height': f'=36 + 44 + 12 + If({estreito.replace("conDispFiltros.", "Self.")}, lblDispAjuda.Height + 12 + {empilhados}, 28 + 12 + 48) + 4'}, [
        grelha_separadores('conDispSeparadores', [
            separador('btnDispSepSalas', 'Salas', 'locTipo', 'Salas', 120, sim=sem_equip), separador('btnDispSepEquip', 'Equipamentos', 'locTipo', 'Equipamentos', 140)], 122,
            {'AlignInContainer': '=AlignInContainer.Stretch', 'LayoutAlignItems': '=LayoutAlignItems.Center'}),
        rotulos, ajuda, campos,
    ])
    # Resumo do período: contagens por estado (a manutenção conta antes da ocupação, como no cartão)
    em_manut = f"CountRows(Filter({do_tipo} As r, {manut_r}))"
    ocupados = f'CountRows(Filter({do_tipo} As r, !({manut_r}), !IsBlank(LookUp(colDispOcupacoes, recurso = r.Recurso))))'
    contagens = f'With({{n: CountRows({do_tipo}), m: {em_manut}, oc: {ocupados}}}, '
    # Contagens por baixo do título, sempre: o cabeçalho que trocava de direção (lado a lado ou empilhado) ficava, no telemóvel,
    # com a altura antiga e a galeria tapava as pílulas (visto a 15/12 a 430 e 600 px). Num cabeçalho estreito vão as palavras curtas.
    curto = 'conDispResCabeca.Width < 460'
    livres = '(n - m - oc) & If(n - m - oc = 1, " livre", " livres")'
    resumo_chip = lambda n, texto, curto_txt, fundo_c, cor_c: chip(f'btnDispResumo{n}', '=' + contagens + f'If(!locVer, "—", {curto}, {curto_txt}, {texto}))',
                                                                 '=' + fundo_c, '=' + cor_c, FillPortions='=0',
                                                                 # num ecrã muito estreito (320) as três não cabiam: cada uma fica com no máximo um terço da fila
                                                                 Width=f'=Min({PILULA[1:]}, RoundDown((Parent.Width - 2 - 2 * 8) / 3, 0))')
    periodo = ('=If(locVer, Text(locIni, "dd/mm/yyyy") & ", das " & Text(locIni, "hh:mm") & " às " & Text(locFim, "hh:mm")'
               ', "Ainda sem consulta")')
    cabeca = caixa('conDispResCabeca', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=If(locVer, 52 + 8 + 32, 52)', 'LayoutGap': '=8'}, [
        caixa('conDispResTexto', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=52', 'LayoutMinWidth': '=0'}, [
            etiqueta('lblDispResumo', '=If(locTipo = "Equipamentos", "Equipamentos", "Salas")', FontWeight='=FontWeight.Bold', Height='=28', Size='=evTamSeccao', **fixo),
            etiqueta('lblDispPeriodo', periodo, cor='=evTextoSuave', Height='=24', Size='=evTamMeta', Wrap='=false', **fixo),
        ]),
        caixa('conDispResContagens', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=32', 'LayoutGap': '=8', 'LayoutMinWidth': '=0',
                                       'PaddingBottom': '=2', 'PaddingLeft': '=1', 'PaddingRight': '=1', 'PaddingTop': '=2', 'Visible': '=locVer'}, [
            resumo_chip('Livres', livres, livres, 'evVerdeFundo', 'evVerdeEscuro'),
            resumo_chip('Ocupados', 'oc & " ocupad" & If(locTipo = "Equipamentos", "o", "a") & If(oc = 1, "", "s")', 'oc & " ocup."', 'evFogoFundo', 'evFogoTexto'),
            resumo_chip('Manutencao', 'm & " em manutenção"', 'm & " manut."', 'evTerraFundo', 'evTerraTexto'),
        ], 'Horizontal'),
    ])
    # Estado vazio: antes da primeira consulta (e no editor) e quando nenhum recurso cumpre os critérios
    vazio = caixa('conDispVazio', {'AlignInContainer': '=AlignInContainer.Stretch', 'Fill': '=evFundo', 'FillPortions': '=0', 'Height': '=176 - 40 - 26 + lblDispVazioTitulo.Height + lblDispVazioTexto.Height', 'LayoutAlignItems': '=LayoutAlignItems.Center',
                                    'LayoutGap': '=6', 'LayoutJustifyContent': '=LayoutJustifyContent.Center', 'RadiusBottomLeft': '=10', 'RadiusBottomRight': '=10', 'RadiusTopLeft': '=10',
                                    'RadiusTopRight': '=10', 'Visible': '=!locVer || IsEmpty(galDispLista.AllItems)'}, [
        caixa('conDispVazioIcone', {'AlignInContainer': '=AlignInContainer.Center', 'Fill': '=evVerdeFundo', 'FillPortions': '=0', 'Height': '=48', 'LayoutAlignItems': '=LayoutAlignItems.Center',
                                    'LayoutJustifyContent': '=LayoutJustifyContent.Center', 'RadiusBottomLeft': '=24', 'RadiusBottomRight': '=24', 'RadiusTopLeft': '=24', 'RadiusTopRight': '=24', 'Width': '=48'}, [
            ctl('icoDispVazio', 'Classic/Icon@2.5.0', {'AlignInContainer': '=AlignInContainer.Center', 'Color': '=evVerde', 'FillPortions': '=0', 'Height': '=24', 'Icon': '=Icon.CalendarBlank', 'Width': '=24'}),
        ]),
        etiqueta('lblDispVazioTitulo', '=If(!locVer, "Ainda sem consulta para estes critérios", "Nenhum recurso livre com estes critérios")', Align='=Align.Center', FontWeight='=FontWeight.Semibold',
                 # no telemóvel o título quebra em duas linhas e tapava o texto de baixo: altura pelas linhas (10 px por letra a 15–16)
                 Height=f'={altura_linhas(10, 10, 10, 26)}', Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Top', **fixo),
        etiqueta('lblDispVazioTexto', '=If(!locVer, "Escolhe o dia e as horas e carrega em «Ver disponibilidade».", "Experimenta outro tipo, menos lugares ou outro período. As contagens acima dizem quantos estão ocupados ou em manutenção.")',
                 Align='=Align.Center', auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamCorpo', **fixo),
    ])
    legenda = etiqueta('lblDispLegenda', '="Só aparecem os recursos livres em todo o período. Ocupam o recurso as reservas Por validar, Confirmadas e Em uso. Para reservar, usa a área Reservas."',
                       auto=True, cor='=evTextoSuave', Height='=36', Size='=evTamMeta', **fixo)
    resultados = cartao('conDispResultados', {'AlignInContainer': '=AlignInContainer.Stretch', 
        'FillPortions': '=0', 'LayoutGap': '=12',
        'Height': '=36 + conDispResCabeca.Height + 12 + galDispLista.Height + If(conDispVazio.Visible, conDispVazio.Height + 12, 0) + 12 + lblDispLegenda.Height'}, [cabeca, galeria, vazio, legenda])
    conteudo = caixa('conDispConteudo', {'FillPortions': '=1', 'LayoutGap': '=16', **margens_conteudo(1100)}, [
        caixa('conDispTitulo', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=44 + lblDispSub.Height + 6'}, [
            etiqueta('lblDispTitulo', '="Disponibilidade"', FontWeight='=FontWeight.Bold', Height='=44', Size='=evTamTitulo'),
            etiqueta('lblDispSub', '="Salas e equipamentos livres num dia, entre duas horas."', auto=True, cor='=evTextoSuave', Height='=26', Size='=evTamCorpo'),
        ]),
        filtros, resultados, espaco_fim('conDispFim', 8),
    ])
    # A primeira consulta corre logo a seguir à guarda (hoje, das 09:00 às 18:00), depois de reler as tabelas: outra conta pode ter reservado
    reler = "UpdateContext({locAOcupado: true}); IfError(Refresh(Reservas), false); IfError(Refresh('Linhas de reserva'), false); IfError(Refresh(Recursos), false); UpdateContext({locAOcupado: false}); "
    return ecra_sessao('scrDisponibilidade', 'Disponibilidade', conteudo, 'locTipo: "Salas", locVer: false, locFalhou: false, locIni: Blank(), locFim: Blank(), locCapMin: 0',
                       voltar='scrPainel', guarda_extra=SO_EQUIPA, ativo='disponibilidade', depois=reler + consultar)


# ---------------------------------------------------------------------------------------------------------------------
# Reservas (entrega B): scrReservas para a equipa e scrPedidos para o Cliente
R_EST = "'Estado da reserva (Reservas)'"
HORAS = '=ForAll(Sequence(33, 14), Text(DateAdd(Date(2000, 1, 1), Value * 30, TimeUnit.Minutes), "hh:mm"))'
ATIVAS_RES = f"('Estado da reserva' = {R_EST}.'Por validar' || 'Estado da reserva' = {R_EST}.Confirmada || 'Estado da reserva' = {R_EST}.'Em uso')"


def minutos(d):
    return f'(Value(Left({d}.Selected.Value, 2)) * 60 + Value(Right({d}.Selected.Value, 2)))'


def cores_estado_reserva(x):
    fundo = f"Switch({x}, {R_EST}.'Por validar', evTerraFundo, {R_EST}.Confirmada, evVerdeFundo, {R_EST}.'Em uso', evAguaFundo, {R_EST}.Rejeitada, evFogoFundo, evSuperficie)"
    cor = f"Switch({x}, {R_EST}.'Por validar', evTerraTexto, {R_EST}.Confirmada, evVerdeEscuro, {R_EST}.'Em uso', evAgua, {R_EST}.Rejeitada, evFogoTexto, evMetalTexto)"
    return '=' + fundo, '=' + cor


def periodo_reserva(r, ano=True):
    f = 'dd/mm/yyyy hh:mm' if ano else 'dd/mm hh:mm'
    return (f"Text({r}.'Início', \"{f}\") & \" – \" & If(Text({r}.'Início', \"yyyymmdd\") = Text({r}.Fim, \"yyyymmdd\"), "
            f"Text({r}.Fim, \"hh:mm\"), Text({r}.Fim, \"{f}\"))")


def par_reserva(p, n, rot, valor, visivel):
    """Um dado de uma ficha, com o nome e o valor. Numa coluna larga ficam lado a lado, com 150 a 197 px para o nome (com 140 fixos,
    «Sala ou equipamento» partia-se com espaço livre ao lado). Numa estreita o nome fica por cima e o valor tem a largura toda, para um
    e-mail caber inteiro num telemóvel (visto na app publicada a 30/12). O limite são 420 px, a partir dos quais um e-mail de 30 letras
    cabe ao lado do nome. Numa janela de 1280 sobram 439 ou 447. rot: texto, ou fórmula com «=».
    É um contentor de posição livre (ManualLayout), porque um automático que troca de direção deixava alturas antigas (visto a 15/12).
    A largura é a do cartão menos as margens, e não a que sobra ao lado da barra de deslocamento, que cabe na margem direita. Se os textos
    mudassem de linhas quando a barra aparece, a altura também mudava, e o desenho podia não assentar (simulação de 30/12).
    A altura de cada texto é a que ele ocupa (AutoHeight). A fórmula em Height é a estimativa pelas letras, para o caso de ainda não
    ter sido medido."""
    nome, r, v, estreito = f'con{p}Det{n}', f'lbl{p}Det{n}Rot', f'lbl{p}Det{n}', 'Parent.Width < 420'
    cartao = {'Nov': 'conNovLista', 'PedP': 'conPedDetalhe'}.get(p, f'con{p}Detalhe')
    return ctl(nome, 'GroupContainer@1.5.0', {
        'AlignInContainer': '=AlignInContainer.Start', 'DropShadow': '=DropShadow.None', 'FillPortions': '=0',
        'Height': f'=If(Self.Width < 420, {r}.Height + {v}.Height, Max({r}.Height, {v}.Height))', 'Visible': '=' + visivel, 'Width': f'={cartao}.Width - 40',
    }, [
        etiqueta(r, rot if rot.startswith('=') else f'="{rot}"', auto=True, esticar=False, cor='=evTextoSuave', FontWeight='=FontWeight.Semibold',
                 Height=f'=If({estreito}, 27, Max(28, {ALTURA_LINHAS}))', PaddingBottom='=0', PaddingRight='=0', Size='=evTamMeta',
                 Width=f'=If({estreito}, Parent.Width, Max(150, Min(197, Parent.Width - 270)))', X='=0', Y='=0'),
        etiqueta(v, valor, auto=True, esticar=False, Height=f'=Max(28, {ALTURA_PARAGRAFOS if n in COM_PARAGRAFOS else ALTURA_LINHAS})', PaddingRight='=0',
                 Width=f'=If({estreito}, Parent.Width, Parent.Width - {r}.Width)', X=f'=If({estreito}, 0, {r}.Width)', Y=f'=If({estreito}, {r}.Height, 0)'),
    ], 'ManualLayout')


def detalhe_reserva(p, var, ver, equipa):
    """Dados de uma reserva, só de leitura, e os recursos dela. Serve à equipa (scrReservas) e ao Cliente (scrPedidos)."""
    pares = [
        ('Estado', 'Estado', f"=Text({var}.'Estado da reserva')", ver),
        ('Periodo', 'Período', '=' + periodo_reserva(var), ver),
        ('Tipo', 'Tipo de pedido', f"=Text({var}.'Tipo de pedido')", ver),
        ('Origem', 'Origem', f'=Text({var}.Origem)', ver),
        ('Valor', 'Valor estimado', f"=If(IsBlank({var}.'Valor estimado (€)'), \"—\", Text({var}.'Valor estimado (€)', \"#,##0.00\", \"pt-PT\") & \" €\")", ver),
        ('Obs', 'Observações', f'={var}.\'Observações\'', f"{ver} && !IsBlank({var}.'Observações')"),
        # a coluna guarda o motivo da rejeição e, desde 16/12, também o do cancelamento
        ('Motivo', f"=If({var}.'Estado da reserva' = {R_EST}.Cancelada, \"Motivo do cancelamento\", \"Motivo da rejeição\")", f"={var}.'Motivo da rejeição'", f"{ver} && !IsBlank({var}.'Motivo da rejeição')"),
    ]
    if equipa:
        pares.insert(0, ('Cliente', 'Cliente', f'={var}.Cliente.Nome', ver))
        # as reservas de exemplo (script 06) não têm quem as registou: o rótulo ficava sozinho, sem valor (iPhone, 22/12)
        pares.append(('Registada', 'Registada por', f"={var}.'Registada por'.Nome", f"{ver} && !IsBlank({var}.'Registada por')"))
        pares.append(('Validada', 'Decidida por', f"={var}.'Validada por'.Nome", f"{ver} && !IsBlank({var}.'Validada por')"))
        # D4: o estado e o total da fatura, e quem a preparou (o Funcionário prepara, o Gestor valida e emite)
        pares.append(('Fatura', 'Fatura', f"=Text({var}.'Estado da fatura') & If(IsBlank({var}.'Total da fatura (€)'), \"\", \"  ·  \" & Text({var}.'Total da fatura (€)', \"#,##0.00\", \"pt-PT\") & \" € com IVA\")",
                      f"{ver} && !IsBlank({var}.'Estado da fatura')"))
        pares.append(('FatPrep', 'Fatura preparada por', f"={var}.'Fatura preparada por'.Nome", f"{ver} && !IsBlank({var}.'Fatura preparada por')"))
    filhos = [par_reserva(p, n, r, v, vis) for n, r, v, vis in pares]
    galeria = ctl(f'gal{p}Linhas', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Recursos da reserva"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0',
        'Height': f'=Max(1, gal{p}Linhas.AllItemsCount) * 56',
        # o GUID sai do registo antes do Filter, para o Studio enviar ao Dataverse uma comparação com um valor já calculado
        'Items': f"=With({{g: {var}.Reserva}}, Filter('Linhas de reserva', Reserva.Reserva = g))",
        'ShowScrollbar': '=false', 'TabIndex': '=0', 'TemplatePadding': '=0', 'TemplateSize': '=56', 'Visible': '=' + ver,
    }, [
        ctl(f'ico{p}LIcone', 'Classic/Icon@2.5.0', {'Color': '=evVerde', 'Height': '=20', 'Icon': '=Icon.DetailList', 'Width': '=20', 'X': '=4', 'Y': '=18'}),
        etiqueta(f'lbl{p}LNome', '=ThisItem.Nome', esticar=False, FocusedBorderThickness='=0', Height='=26', Width='=Parent.TemplateWidth - 40', X='=36', Y='=4', **UMA_LINHA_AO_TOQUE),
        etiqueta(f'lbl{p}LCodigo', "=ThisItem.Recurso.'Código'", esticar=False, cor='=evTextoSuave', FocusedBorderThickness='=0', Height='=22', Size='=evTamMeta',
                 Width='=Parent.TemplateWidth - 40', X='=36', Y='=28', **UMA_LINHA_AO_TOQUE),
        ctl(f'rec{p}LLinha', 'Rectangle@2.3.0', {'Fill': '=evLinha', 'Height': '=1', 'Width': '=Parent.TemplateWidth', 'X': '=0', 'Y': '=Parent.TemplateHeight - 1'}),
    ], 'Vertical')
    return filhos + [
        etiqueta(f'lbl{p}LinhasTitulo', '="Recursos"', FontWeight='=FontWeight.Semibold', Height='=32', Size='=evTamSeccao', Visible='=' + ver, VerticalAlign='=VerticalAlign.Middle'),
        galeria,
    ]


def linha_reserva_galeria(p, titulo, var, menu=None):
    fundo, cor = cores_estado_reserva("ThisItem.'Estado da reserva'")
    # na lista, o tipo em forma curta: «Requisição de equipamento» cortava num telemóvel ao alto (validado a 16/12, 430 px)
    tipo = "If(Text(ThisItem.'Tipo de pedido') = \"Reserva de sala\", \"Sala\", \"Equipamento\")"
    info = '=' + periodo_reserva('ThisItem', ano=False) + f" & \"  ·  \" & {tipo}"
    return linha_galeria(p, titulo, info, "=Text(ThisItem.'Estado da reserva')", fundo, cor, f'!IsBlank({var}) && ThisItem.Reserva = {var}.Reserva', menu)


# scrReservas (Funcionário e Gestor): lista, registo de reservas novas, validação, rejeição e cancelamento
def decidir_reserva(acao, motivo=False):
    q = chr(34)
    texto = 'Escreve o motivo ' + ('do cancelamento' if acao == 'cancelar' else 'da rejeição') + ' (vai no e-mail ao cliente).'
    verificacao = f'    Len(Trim(txtResMotivo.Text)) < 3, {ERRO % (q + texto + q)},\n' if motivo else ''
    return (
        'If(\n'
        f'    Now() >= gblSessao.expira, {GUARDA},\n'
        f'{verificacao}'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        # EstadoVisto: o estado que o ecrã mostrava; se outra pessoa decidiu entretanto, o fluxo recusa
        f"        {{r: IfError(EvReq_Reserva_Decidir.Run(gblSessao.token, Text(locRes.Reserva), \"{acao}\", Trim(txtResMotivo.Text), Text(locRes.'Estado da reserva')), {FALHA_ID})}},\n"
        '        UpdateContext({locAOcupado: false, locConfirmar: ""});\n'
        '        IfError(Refresh(Reservas), false);\n'
        '        UpdateContext({locRes: With({g: locRes.Reserva}, LookUp(Reservas, Reserva = g))});\n'
        '        If(\n'
        '            r.resultado = "ok",\n'
        '            Reset(txtResMotivo);\n'
        f'            {OK % "r.mensagem"},\n'
        f'            {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        ')'
    )


def ecra_reservas():
    p = 'Res'
    E = "'Estado do recurso (Recursos)'"
    T = "'Tipo (Recursos)'"
    gestor = 'gblSessao.perfil = "Gestor"'
    procura = "StartsWith('Número', txtResPesquisa.Text)"
    filtro = lambda e: f"Sort(Filter(Reservas, 'Estado da reserva' = {R_EST}.{e}, {procura}), 'Início')"
    itens = (f'=If({EQUIPA}, Switch(\n    locFiltro,\n'
             f'    "Por validar", {filtro(chr(39) + "Por validar" + chr(39))},\n'
             f'    "Confirmadas", {filtro("Confirmada")},\n'
             f"    Sort(Filter(Reservas, {procura}), 'Início', SortOrder.Descending)\n))")
    form = ['drpResCliente', 'drpResOrigem', 'dpkResData', 'drpResInicio', 'drpResFim', 'drpResRecurso', 'txtResQtd', 'txtResObs']
    # o motivo também se limpa: escrito numa reserva, ficava no campo e ia parar à decisão da reserva nova (Sourcery, PR 28)
    # gblDoPedido: a reserva nova vem de um pedido do cliente (scrPedidosClientes, C2). Sai-se dela ao limpar o registo.
    repor_form = '; '.join(f'Reset({n})' for n in form)
    limpar_form = 'Set(gblDoPedido, Blank()); Clear(colResLinhas); ' + repor_form + '; Reset(txtResMotivo)'
    galeria = ctl('galResLista', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Reservas"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=1', 'Items': itens, 'LayoutMinHeight': '=120',
        'OnSelect': '=UpdateContext({locRes: ThisItem, locNovo: false, locConfirmar: "", locMsg: ""}); Set(gblDoPedido, Blank()); Reset(txtResMotivo)',
        'TabIndex': '=0', 'TemplateFill': '=If(!IsBlank(locRes) && ThisItem.Reserva = locRes.Reserva, evVerdeFundo, Color.White)', 'TemplatePadding': '=0', 'TemplateSize': ALTURA_LINHA_LISTA, 'Visible': '=!IsEmpty(Self.AllItems)',
    }, linha_reserva_galeria(p, "=ThisItem.'Número' & \"  ·  \" & ThisItem.Cliente.Nome", 'locRes',
                             '=UpdateContext({locRes: ThisItem, locMenu: ThisItem, locNovo: false, locConfirmar: "", locMsg: ""}); Set(gblDoPedido, Blank()); Reset(txtResMotivo)'), 'Vertical')
    seps = [separador(f'btnResSep{n}', t, 'locFiltro', t, w, ', locRes: Blank(), locNovo: false, locConfirmar: ""') for n, t, w in
            [('PorValidar', 'Por validar', 120), ('Confirmadas', 'Confirmadas', 130), ('Todas', 'Todas', 90)]]
    lista_painel = painel_branco('conResLista', {'LayoutGap': '=12'}, [
        caixa('conResListaTopo', {'FillPortions': '=0', 'Height': '=48', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=8', 'PaddingBottom': '=2', 'PaddingRight': '=2', 'PaddingTop': '=2'}, [
            etiqueta('lblResTitulo', '="Reservas"', esticar=False, FillPortions='=1', LayoutMinWidth='=0', FontWeight='=FontWeight.Bold', Height='=32', Size='=evTamSeccao'),
            botao('btnResNova', '="Nova reserva"', f'=UpdateContext({{locRes: Blank(), locNovo: true, locConfirmar: "", locMsg: ""}}); {limpar_form}', Width='=150'),
        ], 'Horizontal'),
        grelha_separadores('conResSeparadores', seps, 'If(App.Width <= 600, 101, 109)'),
        entrada('txtResPesquisa', 'Pesquisar pelo início do número', 'Pesquisar número (R-0001)', DelayOutput='=true'),
        aviso_sem_resultados('Res', 'Não há reservas neste separador.'),
        galeria,
    ])

    # --- detalhe de uma reserva escolhida
    ver = '!locNovo && !IsBlank(locRes)'
    pv = f"locRes.'Estado da reserva' = {R_EST}.'Por validar'"
    conf = f"locRes.'Estado da reserva' = {R_EST}.Confirmada"
    meu = "Text(locRes.'Registada por'.Utilizador) = gblSessao.utilizadorid"
    decide = f'{ver} && {gestor} && {pv}'
    cancela = f'{ver} && (({gestor} && ({pv} || {conf})) || (gblSessao.perfil = "Funcionário" && {pv} && {meu}))'
    ocupado = '=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)'
    # o motivo pede-se logo no primeiro toque: vai no e-mail ao cliente, que pode já contar com a reserva (pedido de 16/12)
    q = chr(34)
    cancelar = (f'=If(Len(Trim(txtResMotivo.Text)) < 3, {ERRO % (q + "Escreve o motivo do cancelamento (vai no e-mail ao cliente)." + q)}, '
                'locConfirmar <> "cancelar", UpdateContext({locConfirmar: "cancelar", locMsg: ""}), ' + decidir_reserva('cancelar', motivo=True) + ')')
    ver_filhos = detalhe_reserva(p, 'locRes', ver, True) + [
        rotulo('lblResMotivoRot', 'Motivo', Text=f'=If({decide}, "Motivo (obrigatório para rejeitar ou cancelar)", "Motivo do cancelamento (obrigatório)")',
               Height=f'=Max(24, {ALTURA_LINHAS_NEGRITO})', VerticalAlign='=VerticalAlign.Top', Visible=f'=({decide}) || ({cancela})'),
        entrada('txtResMotivo', 'Motivo da rejeição ou do cancelamento', 'Vai no e-mail ao cliente', Mode='=TextMode.MultiLine', Height='=72', MaxLength='=2000', DisplayMode=ocupado,
                Visible=f'=({decide}) || ({cancela})'),
        caixa('conResDecidir', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=If(Self.Width < 2 * 150 + 8 + 2, 2 * 44 + 8, 44) + 4', 'LayoutGap': '=8',
                                'LayoutDirection': '=If(Self.Width < 2 * 150 + 8 + 2, LayoutDirection.Vertical, LayoutDirection.Horizontal)', 'PaddingLeft': '=1', 'PaddingRight': '=1', 'PaddingTop': '=2', 'Visible': '=' + decide}, [
            botao('btnResValidar', '=If(locAOcupado, "A gravar…", "Validar")', '=' + decidir_reserva('validar'), DisplayMode=ocupado, FillPortions='=0', LayoutMinWidth='=0',
                  Width='=If(Parent.Width < 2 * 150 + 8 + 2, Parent.Width - 2, 150)'),
            botao('btnResRejeitar', '="Rejeitar"', '=' + decidir_reserva('rejeitar', motivo=True), 'perigo', DisplayMode=ocupado, FillPortions='=0', LayoutMinWidth='=0',
                  Width='=If(Parent.Width < 2 * 150 + 8 + 2, Parent.Width - 2, 150)'),
        ], 'Horizontal'),
        botao('btnResCancelarReserva', '=If(locConfirmar = "cancelar", "Confirmar o cancelamento", "Cancelar reserva")', cancelar, 'perigo',
              AlignInContainer='=AlignInContainer.Start', DisplayMode=ocupado, Visible='=' + cancela,
              # a mesma largura do Validar e do Rejeitar: no telemóvel a toda a largura, no ecrã largo a dos dois juntos (iPhone, 22/12)
              Width='=If(Parent.Width - 40 < 2 * 150 + 8 + 2, Parent.Width - 42, 2 * 150 + 8)'),
        etiqueta('lblResNotaVer', f'=If({decide}, "Validar confirma a reserva e avisa o cliente por e-mail. Rejeitar e cancelar também avisam, com o motivo. Os conflitos voltam a verificar-se ao validar.", "Só o Gestor valida e rejeita. O Funcionário cancela as reservas Por validar que registou. Cancelar avisa o cliente por e-mail, com o motivo.")',
                 auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamMeta', Visible='=' + ver),
    ]

    # --- registo de uma reserva nova
    novo = 'locNovo'
    cons = f"drpResRecurso.Selected.Tipo = {T}.'Consumível'"
    q = chr(34)
    juntar = (
        '=If(\n'
        f'    IsBlank(drpResRecurso.Selected.Recurso), {ERRO % (q + "Escolhe o recurso a juntar." + q)},\n'
        f'    !IsBlank(LookUp(colResLinhas, recurso = drpResRecurso.Selected.Recurso)), {ERRO % (q + "Este recurso já está na reserva." + q)},\n'
        f'    CountRows(colResLinhas) >= 20, {ERRO % (q + "Uma reserva tem no máximo 20 recursos." + q)},\n'
        f'    {cons} && (!IsMatch(Trim(txtResQtd.Text), "\\d{{1,6}}") || Value(Trim(txtResQtd.Text)) < 1), {ERRO % (q + "Indica a quantidade (número inteiro, 1 ou mais)." + q)},\n'
        f'    {cons} && Value(Trim(txtResQtd.Text)) > Coalesce(drpResRecurso.Selected.Stock, 0), {ERRO % (q + "Só há " + q + " & Coalesce(drpResRecurso.Selected.Stock, 0) & " + q + " em stock." + q)},\n'
        "    Collect(colResLinhas, {recurso: drpResRecurso.Selected.Recurso, nome: drpResRecurso.Selected.Nome, codigo: drpResRecurso.Selected.'Código', "
        f"consumivel: {cons}, quantidade: If({cons}, Value(Trim(txtResQtd.Text)), 1), preco: If({cons}, Coalesce(drpResRecurso.Selected.'Preço por unidade (€)', 0), Coalesce(drpResRecurso.Selected.'Preço por hora (€)', 0))}});\n"
        '    Reset(drpResRecurso); Reset(txtResQtd); UpdateContext({locMsg: ""})\n'
        ')'
    )
    i, f = minutos('drpResInicio'), minutos('drpResFim')
    horas_txt = f'(({f} - {i}) / 60)'
    registar = (
        '=If(\n'
        f'    Now() >= gblSessao.expira, {GUARDA},\n'
        f'    IsBlank(drpResCliente.Selected.Cliente), {ERRO % (q + "Escolhe o cliente." + q)},\n'
        f'    IsBlank(dpkResData.SelectedDate), {ERRO % (q + "Escolhe o dia." + q)},\n'
        f'    {f} <= {i}, {ERRO % (q + "A hora de fim tem de ser depois da hora de início." + q)},\n'
        f'    DateAdd(dpkResData.SelectedDate, {i}, TimeUnit.Minutes) < Now(), {ERRO % (q + "O início já passou: escolhe outra hora ou outro dia." + q)},\n'
        f'    IsEmpty(colResLinhas), {ERRO % (q + "Junta pelo menos um recurso." + q)},\n'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        # vindo de um pedido: confirma, com os dados lidos agora, que ninguém o tratou entretanto. Sem isto ficava uma reserva
        # criada e sem pedido quando outra pessoa já o tinha convertido ou recusado (revisão de 21/12)
        "    If(!IsBlank(gblDoPedido), IfError(Refresh('Pedidos do cliente'), false));\n"
        '    If(\n'
        f'    {PEDIDO_TRATADO},\n'
        f'    UpdateContext({{locAOcupado: false}}); {ERRO % (q + "Este pedido já foi tratado por outra pessoa (convertido ou recusado). Volta aos Pedidos dos clientes e carrega em Atualizar." + q)},\n'
        '    With(\n'
        '        {r: IfError(EvReq_Reserva_Criar.Run(gblSessao.token, Text(drpResCliente.Selected.Cliente), '
        'If(drpResOrigem.Selected.Value = "Área do cliente", "app", Substitute(Lower(drpResOrigem.Selected.Value), "-", "")), '
        # as horas vão em UTC (ISO 8601), seja qual for o fuso do browser
        f'Text(DateAdd(dpkResData.SelectedDate, {i}, TimeUnit.Minutes), DateTimeFormat.UTC), Text(DateAdd(dpkResData.SelectedDate, {f}, TimeUnit.Minutes), DateTimeFormat.UTC), '
        f'JSON(ForAll(colResLinhas, {{recurso: Text(recurso), quantidade: quantidade}}), JSONFormat.Compact), Trim(txtResObs.Text)), {FALHA_ID})}},\n'
        '        UpdateContext({locAOcupado: false});\n'
        '        If(\n'
        '            r.resultado = "ok",\n'
        '            IfError(Refresh(Reservas), false);\n'
        '            Clear(colResLinhas);\n'
        '            UpdateContext({locNovo: false, locFiltro: "Por validar", locRes: With({g: GUID(r.id)}, LookUp(Reservas, Reserva = g))});\n'
        # reserva criada a partir de um pedido do cliente: o pedido fica Convertido em reserva e ligado a ela
        '            If(\n'
        f'                IsBlank(gblDoPedido), {OK % "r.mensagem"},\n'
        f'                With({{d: IfError(EvReq_Pedido_Decidir.Run(gblSessao.token, gblDoPedido.pedido, "converter", r.id, ""), {FALHA_ID})}},\n'
        '                    Set(gblDoPedido, Blank());\n'
        f'                    If(d.resultado = "ok", {OK % ("r.mensagem & " + chr(34) + " " + chr(34) + " & d.mensagem")}, '
        f'{ERRO % ("r.mensagem & " + chr(34) + " Mas o pedido não ficou ligado à reserva: " + chr(34) + " & d.mensagem")}))\n'
        '            ),\n'
        f'            {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        '    )\n'
        ')'
    )
    modo = ocupado
    horas_campo = lambda n, rot, d, padrao: caixa(f'conResCampo{n}', {'FillPortions': '=1', 'Height': '=24 + 4 + 48 + 2', 'LayoutMinWidth': '=0', **CAIXA_CAMPO}, [
        rotulo(f'lblRes{n}Rot', rot), lista(d, rot, HORAS, padrao, DisplayMode=modo)])
    novas = ctl('galResNovas', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Recursos da reserva nova"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=CountRows(colResLinhas) * 56',
        'Items': '=colResLinhas', 'ShowScrollbar': '=false', 'TabIndex': '=0', 'TemplatePadding': '=0', 'TemplateSize': '=56', 'Visible': f'={novo} && !IsEmpty(colResLinhas)',
    }, [
        etiqueta('lblResNNome', '=ThisItem.nome', esticar=False, FocusedBorderThickness='=0', Height='=26', Width='=Parent.TemplateWidth - 56', X='=4', Y='=4', **UMA_LINHA_AO_TOQUE),
        etiqueta('lblResNInfo', '=ThisItem.codigo & "  ·  " & If(ThisItem.consumivel, ThisItem.quantidade & " unidades" & If(ThisItem.preco > 0, " a " & Text(ThisItem.preco, "#,##0.00", "pt-PT") & " €", ""), If(ThisItem.preco > 0, Text(ThisItem.preco, "#,##0.00", "pt-PT") & " € por hora", "sem preço"))',
                 esticar=False, cor='=evTextoSuave', FocusedBorderThickness='=0', Height='=22', Size='=evTamMeta', Width='=Parent.TemplateWidth - 56', X='=4', Y='=28', **UMA_LINHA_AO_TOQUE),
        ctl('icoResNTirar', 'Classic/Icon@2.5.0', {'AccessibleLabel': '="Tirar " & ThisItem.nome & " da reserva"', 'Color': '=evFogo', 'Height': '=44', 'Icon': '=Icon.Cancel',
                                                  'OnSelect': '=Remove(colResLinhas, ThisItem)', 'TabIndex': '=0', 'Width': '=44', 'X': '=Parent.TemplateWidth - 48', 'Y': '=6'}),
        ctl('recResNLinha', 'Rectangle@2.3.0', {'Fill': '=evLinha', 'Height': '=1', 'Width': '=Parent.TemplateWidth', 'X': '=0', 'Y': '=Parent.TemplateHeight - 1'}),
    ], 'Vertical')
    # salas e equipamentos: preço por hora × horas. Consumíveis: preço por unidade × quantidade (desde a D4, como na fatura)
    valor = f'Sum(Filter(colResLinhas, !consumivel), preco) * Max(0, {horas_txt}) + Sum(Filter(colResLinhas, consumivel), preco * quantidade)'
    novo_filhos = [
        etiqueta('lblResDoPedido', '="A partir do pedido " & gblDoPedido.numero & " de " & gblDoPedido.cliente & ". Confirma o dia, as horas e os recursos: o que a ficha não trazia ficou com os valores de sempre."',
                 auto=True, cor='=evAgua', FontWeight='=FontWeight.Semibold', Height='=40', Size='=evTamMeta', Visible=f'={novo} && !IsBlank(gblDoPedido)'),
        campo(p, 'Cliente', 'Cliente', lista('drpResCliente', 'Cliente da reserva', f'=If({EQUIPA}, Sort(Clientes, Nome))', '=Coalesce(gblDoPedido.cliente, "")',
                                             # vindo de um pedido, o cliente é o do pedido (o fluxo recusa ligar a reserva a um pedido de outro cliente)
                                             **{'Items.Value': '=gev_nome', 'AllowEmptySelection': '=true', 'DisplayMode': '=If(locAOcupado || !IsBlank(gblDoPedido), DisplayMode.Disabled, DisplayMode.Edit)'}), base=novo),
        campo(p, 'Origem', 'Origem do pedido', lista('drpResOrigem', 'Origem do pedido', '=If(IsBlank(gblDoPedido), ["Telefone", "E-mail", "Presencial"], ["Área do cliente"])',
                                                    '=If(IsBlank(gblDoPedido), "Telefone", "Área do cliente")', DisplayMode=modo), base=novo),
        campo(p, 'Data', 'Dia', ctl('dpkResData', 'Classic/DatePicker@2.6.0', dict(sorted({
            'AccessibleLabel': '="Dia da reserva"', 'AlignInContainer': '=AlignInContainer.Stretch', 'BorderColor': '=evBorda', 'Color': '=evTexto', 'DefaultDate': '=Coalesce(gblDoPedido.dia, Today())',
            'DisplayMode': modo, 'Format': '=DateTimeFormat.ShortDate', 'Height': '=48', 'IconBackground': '=evVerde', 'IconFill': '=Color.White', 'Size': '=evTamCorpo', 'TabIndex': '=0'}.items()))), base=novo),
        caixa('conResHoras', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=24 + 4 + 48 + 2', 'LayoutGap': '=12', 'PaddingRight': '=2', 'Visible': '=' + novo}, [
            horas_campo('Inicio', 'Das', 'drpResInicio', '=Coalesce(gblDoPedido.inicio, "09:00")'), horas_campo('Fim', 'Às', 'drpResFim', '=Coalesce(gblDoPedido.fim, "18:00")')], 'Horizontal'),
        campo(p, 'Recurso', 'Juntar recurso', lista('drpResRecurso', 'Recurso a juntar', f"=If({EQUIPA}, Sort(Filter(Recursos, 'Estado do recurso' = {E}.'Disponível'), Nome))", '=""',
                                                   # sempre editável, também vindo de um pedido: a ficha só traz um recurso, que pode não estar disponível
                                             **{'Items.Value': '=gev_nome', 'AllowEmptySelection': '=true', 'DisplayMode': modo}), base=novo),
        etiqueta('lblResRecursoInfo', f"=If(IsBlank(drpResRecurso.Selected.Recurso), \"Só aparecem os recursos disponíveis. Os conflitos verificam-se ao registar.\", drpResRecurso.Selected.'Código' & \"  ·  \" & If({cons}, \"stock \" & Coalesce(drpResRecurso.Selected.Stock, 0) & \" unidades\", If(IsBlank(drpResRecurso.Selected.'Preço por hora (€)'), \"sem preço por hora\", Text(drpResRecurso.Selected.'Preço por hora (€)', \"#,##0.00\", \"pt-PT\") & \" € por hora\")))",
                 auto=True, cor='=evTextoSuave', Height='=20', Size='=evTamMeta', Visible='=' + novo),
        caixa('conResJuntar', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=44 + 4', 'LayoutAlignItems': '=LayoutAlignItems.Start', 'LayoutGap': '=8', 'PaddingLeft': '=2', 'PaddingRight': '=2', 'PaddingTop': '=2', 'Visible': '=' + novo}, [
            entrada('txtResQtd', 'Quantidade do consumível', 'Quantidade', Visible='=' + cons, Width='=120', FillPortions='=0', AlignInContainer='=AlignInContainer.Center', Height='=44', DisplayMode=modo),
            # largura calculada: com FillPortions o contorno do canto de cima à esquerda desaparecia (visto a 16/12)
            botao('btnResJuntar', '="Juntar à reserva"', juntar, 'secundario', DisplayMode=modo, FillPortions='=0', LayoutMinWidth='=0',
                  Width=f'=Parent.Width - 4 - If({cons}, 120 + 8, 0)'),
        ], 'Horizontal'),
        etiqueta('lblResNovasTitulo', '="Recursos da reserva (" & CountRows(colResLinhas) & ")"', FontWeight='=FontWeight.Semibold', Height='=32', Size='=evTamSeccao', Visible='=' + novo, VerticalAlign='=VerticalAlign.Middle'),
        novas,
        etiqueta('lblResNovasVazio', '="Ainda sem recursos: escolhe um em cima e carrega em «Juntar à reserva»."', auto=True, cor='=evTextoSuave', Height='=24', Size='=evTamMeta',
                 Visible=f'={novo} && IsEmpty(colResLinhas)'),
        etiqueta('lblResValor', f'="Valor estimado: " & Text({valor}, "#,##0.00", "pt-PT") & " € (" & With({{h: Max(0, {horas_txt})}}, If(Mod(h, 1) = 0, Text(h, "0"), Text(h, "0.0", "pt-PT"))) & " h × preço por hora das salas e equipamentos, mais os consumíveis por unidade; sem IVA)"',
                 auto=True, FontWeight='=FontWeight.Semibold', Height='=24', Size='=evTamMeta', Visible='=' + novo),
        campo(p, 'Obs', 'Observações', entrada('txtResObs', 'Observações da reserva', 'Opcional', Mode='=TextMode.MultiLine', Height='=96', MaxLength='=4000', DisplayMode=modo, Default='=Coalesce(gblDoPedido.obs, "")'), base=novo, altura='96'),
        caixa('conResAcoes', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=If(Self.Width < 190 + 8 + 120 + 2, 2 * 44 + 8, 44) + 4', 'LayoutAlignItems': '=LayoutAlignItems.Start', 'LayoutGap': '=8', 'PaddingLeft': '=1', 'PaddingRight': '=1', 'PaddingTop': '=2',
                              'LayoutDirection': '=If(Self.Width < 190 + 8 + 120 + 2, LayoutDirection.Vertical, LayoutDirection.Horizontal)', 'Visible': '=' + novo}, [
            botao('btnResRegistar', '=If(locAOcupado, "A registar…", "Registar reserva")', registar, DisplayMode=ocupado, FillPortions='=0', LayoutMinWidth='=0',
                  Width='=If(Parent.Width < 190 + 8 + 120 + 2, Parent.Width - 2, 190)'),
            botao('btnResCancelarNova', '="Cancelar"', '=UpdateContext({locNovo: false, locMsg: ""}); ' + limpar_form, 'secundario', DisplayMode=ocupado, FillPortions='=0', LayoutMinWidth='=0',
                  Width='=If(Parent.Width < 190 + 8 + 120 + 2, Parent.Width - 2, 120)'),
        ], 'Horizontal'),
    ]
    detalhe = painel_branco('conResDetalhe', {'altura': 900, 'LayoutJustifyContent': '=LayoutJustifyContent.Start', 'LayoutOverflowY': '=LayoutOverflow.Scroll', 'PaddingLeft': '=20', 'PaddingRight': '=20'}, [
        etiqueta('lblResDetTitulo', "=If(locNovo, \"Nova reserva\", IsBlank(locRes), \"Escolhe uma reserva na lista\", locRes.'Número')", FontWeight='=FontWeight.Bold', Height=TITULO_LINHAS, Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Top'),
        etiqueta('lblResDetSub', '=If(locNovo, "Fica Por validar até o Gestor a confirmar. Todos os recursos ficam com o mesmo dia e as mesmas horas.", IsBlank(locRes), "Escolhe uma reserva para ver os recursos e decidir, ou carrega em Nova reserva.", "")',
                 auto=True, cor='=evTextoSuave', Height='=24', Size='=evTamMeta', Visible='=locNovo || IsBlank(locRes)'),
    ] + ver_filhos + novo_filhos)
    conteudo = conteudo_lista_detalhe(p, 'scrReservas', lista_painel, detalhe)
    # Vindo de «Criar reserva» (scrPedidosClientes): abre o registo de uma reserva nova com o que se leu do pedido e junta o
    # recurso lido, se for um recurso disponível com esse nome. Os campos repõem-se para lerem o gblDoPedido.
    linha_lida = ("With({x: LookUp(Recursos, Nome = gblDoPedido.recurso && 'Estado do recurso' = " + E + ".'Disponível')}, If(!IsBlank(x), "
                  "Collect(colResLinhas, {recurso: x.Recurso, nome: x.Nome, codigo: x.'Código', consumivel: x.Tipo = " + T + ".'Consumível', quantidade: 1, "
                  "preco: If(x.Tipo = " + T + ".'Consumível', Coalesce(x.'Preço por unidade (€)', 0), Coalesce(x.'Preço por hora (€)', 0))})))")
    do_pedido = ('Clear(colResLinhas); If(!IsBlank(gblDoPedido), UpdateContext({locNovo: true, locRes: Blank(), locConfirmar: ""}); '
                 + repor_form + '; Reset(txtResMotivo); ' + linha_lida + ')')
    # gblAbrirReserva: o Gestor abriu esta reserva a partir dos Alertas (por validar ou com conflito, D2)
    do_pedido += ('; If(!IsBlank(gblAbrirReserva), UpdateContext({locRes: gblAbrirReserva, locNovo: false, locConfirmar: "", locFiltro: '
                  f"Switch(gblAbrirReserva.'Estado da reserva', {R_EST}.'Por validar', \"Por validar\", {R_EST}.Confirmada, \"Confirmadas\", \"Todas\")}}); "
                  'Reset(txtResPesquisa); Set(gblAbrirReserva, Blank()))')
    return ecra_sessao('scrReservas', 'Reservas', conteudo, 'locFiltro: "Por validar", locRes: Blank(), locNovo: false, locConfirmar: "", locMenu: Blank()', voltar='scrPainel',
                       guarda_extra=SO_EQUIPA, ativo='reservas', depois=do_pedido, sobre=menu_reserva(gestor, decide, cancela, pv, conf))


# Menu de contexto de uma reserva (RF14): o botão «⋯» de cada linha abre um cartão por cima do ecrã com as ações que o perfil
# pode fazer no estado da reserva. A lista das ações é uma tabela filtrada: o que não se pode fazer não aparece (em vez de
# aparecer desligado). As ações que pedem o motivo (rejeitar, cancelar) levam ao campo do detalhe, onde já se decide hoje.
EF = "'Estado da fatura (Reservas)'"


def correr_pdf(fluxo, args, aviso):
    """Chama um fluxo que cria um PDF (demora uns segundos), relê a reserva e abre o ficheiro."""
    q = chr(34)
    return (
        f'If(Now() >= gblSessao.expira, {GUARDA}, '
        f'With({{m: locRes}}, UpdateContext({{locMenu: Blank(), locAOcupado: true, locMsgTipo: "ok", locMsgTempo: false, locMsg: {q}{aviso}{q}}}); '
        f'With({{r: IfError({fluxo}.Run(gblSessao.token, Text(m.Reserva){args}), {FALHA_ID})}}, '
        'UpdateContext({locAOcupado: false}); IfError(Refresh(Reservas), false); '
        'UpdateContext({locRes: With({g: m.Reserva}, LookUp(Reservas, Reserva = g))}); '
        f'If(r.resultado = "ok", {OK % "r.mensagem"}; Launch(r.id), {ERRO % "r.mensagem"}))))'
    )


def menu_reserva(gestor, decide, cancela, pv, conf):
    r = 'locRes'
    em_uso = f"{r}.'Estado da reserva' = {R_EST}.'Em uso'"
    concl = f"{r}.'Estado da reserva' = {R_EST}.'Concluída'"
    fat = f"{r}.'Estado da reserva' = {R_EST}.Faturada"
    sem_fatura = f"IsBlank({r}.'Estado da fatura')"
    fat_pv = f"{r}.'Estado da fatura' = {EF}.'Por validar'"
    q = chr(34)
    acoes = [
        ('ver', '"Ver o detalhe"', 'true'),
        ('validar', '"Validar a reserva"', decide),
        ('rejeitar', '"Rejeitar a reserva…"', decide),
        ('cancelar', '"Cancelar a reserva…"', cancela),
        ('saida', '"Registar a saída ou a devolução"', f'{conf} || {em_uso}'),
        ('requisicao', '"Emitir a requisição em PDF"', f'{conf} || {em_uso} || {concl} || {fat}'),
        ('abrir_req', '"Abrir a última requisição"', f"!IsBlank({r}.'Requisição em PDF')"),
        # o Gestor emite logo; o do Funcionário fica Por validar e refaz-se até o Gestor a validar. O Gestor também a pode
        # refazer e emitir (quando a validação é recusada por os valores terem mudado, revisão de 22/12)
        ('fatura', f'If({gestor} && {fat_pv}, "Preparar de novo e emitir", {gestor}, "Preparar e emitir a fatura", {fat_pv}, "Preparar de novo a fatura", "Preparar a fatura (vai ao Gestor)")',
         f'{concl} && ({sem_fatura} || {fat_pv})'),
        ('validar_fatura', '"Validar e emitir a fatura"', f'{gestor} && {concl} && {fat_pv}'),
        ('abrir_fat', f'If({fat_pv}, "Abrir a fatura por validar", "Abrir a fatura em PDF")', f"!IsBlank({r}.'Fatura em PDF')"),
        ('abrir_csv', '"Abrir o ficheiro para o ERP (CSV)"', f"!IsBlank({r}.'Fatura para o ERP (CSV)')"),
    ]
    itens = '=Filter(Table(\n' + ',\n'.join(f'    {{a: "{a}", t: {t}, v: {v}}}' for a, t, v in acoes) + '\n), v)'
    fechar = 'UpdateContext({locMenu: Blank()})'
    # sem SetFocus: o txtResMotivo está dentro de contentores, onde o SetFocus não chega (Microsoft Learn, revisão de 22/12)
    motivo = lambda botao_txt: f'{fechar}; {OK % (q + "Escreve o motivo no detalhe da reserva e carrega em " + botao_txt + "." + q)}'
    ao_tocar = (
        '=Switch(\n    ThisItem.a,\n'
        f'    "ver", {fechar},\n'
        f'    "validar", {fechar}; {decidir_reserva("validar")},\n'
        f'    "rejeitar", {motivo("Rejeitar")},\n'
        f'    "cancelar", {motivo("Cancelar reserva")},\n'
        f'    "saida", {fechar}; Set(gblAbrirReserva, {r}); Navigate(scrSaidas, ScreenTransition.None),\n'
        f'    "requisicao", {correr_pdf("EvReq_Requisicao_Emitir", "", "A criar a requisição em PDF. Demora uns segundos…")},\n'
        f'    "fatura", {correr_pdf("EvReq_Fatura_Preparar", ", " + q + "preparar" + q, "A preparar a fatura em PDF. Demora uns segundos…")},\n'
        f'    "validar_fatura", {correr_pdf("EvReq_Fatura_Preparar", ", " + q + "validar" + q, "A emitir a fatura e o ficheiro para o ERP. Demora uns segundos…")},\n'
        f"    \"abrir_req\", {fechar}; Launch({r}.'Requisição em PDF'),\n"
        f"    \"abrir_fat\", {fechar}; Launch({r}.'Fatura em PDF'),\n"
        f"    \"abrir_csv\", {fechar}; Launch({r}.'Fatura para o ERP (CSV)' & \"?download=1\")\n"
        ')'
    )
    aberto = '!IsBlank(locMenu)'
    perigo = 'ThisItem.a in ["rejeitar", "cancelar"]'
    galeria = ctl('galResMenu', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Ações da reserva"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', # com o telemóvel deitado (430 de altura) as seis ações não cabiam: a lista fica com o que sobra e desliza
        'Height': '=Min(Max(1, galResMenu.AllItemsCount) * 48, Max(96, App.Height - 16 * 2 - 18 * 2 - lblResMenuTitulo.Height - 24 - 44 - 3 * 8 - 2))',
        'Items': itens, 'TabIndex': '=0', 'TemplatePadding': '=0', 'TemplateSize': '=48',
    }, [
        botao('btnResMenuAcao', '=ThisItem.t', ao_tocar, 'secundario', Align='=Align.Left', BorderColor='=Color.Transparent', Color=f'=If({perigo}, evFogo, evTexto)',
              DisplayMode='=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)', FontWeight='=FontWeight.Normal', Height='=44',
              HoverColor=f'=If({perigo}, evFogoTexto, evTexto)', PaddingLeft='=12', PressedColor=f'=If({perigo}, evFogoTexto, evTexto)',
              Width='=Parent.TemplateWidth', X='=0', Y='=2'),
    ], 'Vertical')
    cartao_menu = cartao('conResMenu', {
        'DropShadow': '=DropShadow.Bold', 'LayoutGap': '=8', 'Visible': '=' + aberto, 'Width': '=Min(400, Parent.Width - 32)',
        'Height': '=18 + lblResMenuTitulo.Height + 8 + 24 + 8 + galResMenu.Height + 8 + 44 + 18 + 2',
        'X': '=(Parent.Width - Self.Width) / 2', 'Y': '=Max(16, (Parent.Height - Self.Height) / 2)',
    }, [
        etiqueta('lblResMenuTitulo', "=locMenu.'Número' & \"  ·  \" & locMenu.Cliente.Nome", FontWeight='=FontWeight.Bold', Height=TITULO_LINHAS, Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Top'),
        etiqueta('lblResMenuEstado', f"=Text(locRes.'Estado da reserva') & If(IsBlank(locRes.'Estado da fatura'), \"\", \"  ·  fatura \" & Lower(Text(locRes.'Estado da fatura')))",
                 cor='=evTextoSuave', Height='=24', Size='=evTamMeta'),
        galeria,
        botao('btnResMenuFechar', '="Fechar"', '=' + fechar, 'secundario', AlignInContainer='=AlignInContainer.Stretch'),
    ])
    # tocar fora do cartão fecha o menu (o «Fechar» faz o mesmo para quem usa o teclado ou um leitor de ecrã)
    # O véu fecha o menu ao toque, por isso é um botão para o Verificador: precisa de etiqueta e de TabIndex 0 (Microsoft Learn,
    # «Shape and Icon controls», acessibilidade). Visto no Verificador a 23/12.
    veu = ctl('recResMenuVeu', 'Rectangle@2.3.0', {'AccessibleLabel': '="Fechar o menu"', 'TabIndex': '=0', 'Fill': '=evVeu', 'Height': '=Parent.Height', 'OnSelect': '=' + fechar,
                                                   'Visible': '=' + aberto, 'Width': '=Parent.Width', 'X': '=0', 'Y': '=0'})
    return [veu, cartao_menu]


# scrPedidos (Cliente): os pedidos que o cliente enviou na app e as reservas do cliente, só de leitura. pedido de 21/12:
# o estado dos pedidos estava só no Enviar pedido, pouco à mão. Agora a lista abre nos Pedidos, com pílulas para as reservas, e o
# pedido convertido mostra a reserva (e a reserva o pedido de onde veio), com um botão para saltar de um para o outro.
PED_VISTAS = [('Pedidos', 'Pedidos', 100), ('Curso', 'Em curso', 100), ('Todas', 'Reservas', 100)]


def ecra_pedidos():
    p = 'Ped'
    cliente = 'gblSessao.perfil = "Cliente" && !IsBlank(gblSessao.clienteid)'
    vista_pedidos = 'locFiltro = "Pedidos"'
    meus = "Filter(Reservas, Cliente.Cliente = g"
    itens = (f'=If({cliente}, With({{g: GUID(gblSessao.clienteid)}}, Switch(\n    locFiltro,\n'
             f"    \"Em curso\", Sort({meus}, {ATIVAS_RES}), 'Início'),\n"
             f"    Sort({meus}), 'Início', SortOrder.Descending)\n)))")
    galeria = ctl('galPedLista', 'Gallery@2.15.0', {
        'AccessibleLabel': '="As minhas reservas"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=1', 'Items': itens, 'LayoutMinHeight': '=120',
        'OnSelect': '=UpdateContext({locPed: ThisItem, locPedP: Blank()})',
        'TabIndex': '=0', 'TemplateFill': '=If(!IsBlank(locPed) && ThisItem.Reserva = locPed.Reserva, evVerdeFundo, Color.White)', 'TemplatePadding': '=0', 'TemplateSize': ALTURA_LINHA_LISTA,
        'Visible': f'=!({vista_pedidos}) && !IsEmpty(Self.AllItems)',
    }, linha_reserva_galeria(p, "=ThisItem.'Número' & \"  ·  \" & Text(ThisItem.'Tipo de pedido')", 'locPed'), 'Vertical')
    # os pedidos enviados na app, os mais recentes primeiro, com o estado na pílula (as mesmas cores da equipa)
    fundo_p, cor_p = cores_estado_pedido("ThisItem.'Estado do pedido'")
    escolhido_p = "!IsBlank(locPedP) && ThisItem.'Pedido do cliente' = locPedP.'Pedido do cliente'"
    info_p = ("=With({d: ThisItem.'Dia (lido)'}, If(IsMatch(d, \"\\d{4}-\\d{2}-\\d{2}\"), Right(d, 2) & \"/\" & Mid(d, 6, 2) & \"/\" & Left(d, 4), \"Dia por ler\")) & "
              "If(IsBlank(ThisItem.'Tipo de pedido (lido)'), \"\", \"  ·  \" & Substitute(ThisItem.'Tipo de pedido (lido)', \"Requisição de equipamento\", \"Equipamento\"))")
    galeria_p = ctl('galPedPedidos', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Os meus pedidos"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=1', 'LayoutMinHeight': '=120',
        'Items': f"=If({cliente}, With({{g: GUID(gblSessao.clienteid)}}, Sort(Filter('Pedidos do cliente', Cliente.Cliente = g), 'Número', SortOrder.Descending)))",
        'OnSelect': '=UpdateContext({locPedP: ThisItem, locPed: Blank()})',
        'TabIndex': '=0', 'TemplateFill': f'=If({escolhido_p}, evVerdeFundo, Color.White)', 'TemplatePadding': '=0', 'TemplateSize': ALTURA_LINHA_LISTA,
        'Visible': f'={vista_pedidos} && !IsEmpty(Self.AllItems)',
    }, linha_galeria('PedP', "=ThisItem.'Número'", info_p, "=Text(ThisItem.'Estado do pedido')", '=' + fundo_p, '=' + cor_p, escolhido_p), 'Vertical')
    seps = [separador(f'btnPedSep{n}', t, 'locFiltro', t, w, ', locPed: Blank(), locPedP: Blank()') for n, t, w in PED_VISTAS]
    reler = "IfError(Refresh('Pedidos do cliente'), false); IfError(Refresh('Ficheiros dos pedidos'), false); IfError(Refresh(Reservas), false)"
    topo_estreito = 'conPedListaTopo.Width < 180 + 110 + 150 + 2 * 8 + 4'
    lista_painel = painel_branco('conPedLista', {'LayoutGap': '=12'}, [
        # fila que quebra: no telemóvel o título fica em cima e os dois botões por baixo (com os três numa linha o título cortava)
        caixa('conPedListaTopo', {'FillPortions': '=0', 'Height': f'=If({topo_estreito}, 32 + 8 + 48, 48)', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=8', 'LayoutWrap': '=true',
                                  'PaddingBottom': '=2', 'PaddingLeft': '=1', 'PaddingRight': '=2', 'PaddingTop': '=2'}, [
            etiqueta('lblPedTitulo', '="Os meus pedidos"', esticar=False, AlignInContainer='=AlignInContainer.Start', FillPortions='=0', LayoutMinWidth='=0', FontWeight='=FontWeight.Bold', Size='=evTamSeccao',
                     # ao lado dos botões tem a altura deles, senão o título ficava 6 px acima do meio (visto a 30/12)
                     Height=f'=If({topo_estreito}, 32, 44)', VerticalAlign='=VerticalAlign.Middle', Width=f'=If({topo_estreito}, Parent.Width - 4, Parent.Width - 4 - 110 - 150 - 2 * 8)'),
            botao('btnPedAtualizar', '="Atualizar"', f"={reler}; UpdateContext({{locPedP: With({{g: locPedP.'Pedido do cliente'}}, LookUp('Pedidos do cliente', 'Pedido do cliente' = g)), "
                  "locPed: With({g: locPed.Reserva}, LookUp(Reservas, Reserva = g))})", 'secundario', Width='=110'),
            botao('btnPedNovo', '="Enviar pedido"', '=Navigate(scrNovoPedido, ScreenTransition.None)', Width='=150'),
        ], 'Horizontal'),
        grelha_separadores('conPedSeparadores', seps, 96),
        etiqueta('lblPedVazio', '=If(gblSessao.perfil = "Cliente" && IsBlank(gblSessao.clienteid), "A tua conta ainda não está ligada a um cliente. Fala com o Gestor.", '
                 f'{vista_pedidos}, "Ainda não enviaste pedidos pela app. Carrega em Enviar pedido.", "Não há reservas neste separador.")',
                 auto=True, cor='=evTextoSuave', Height='=32', Visible=f'=If({vista_pedidos}, IsEmpty(galPedPedidos.AllItems), IsEmpty(galPedLista.AllItems))'),
        galeria_p,
        galeria,
    ])
    ver = '!IsBlank(locPed)'
    ver_p = '!IsBlank(locPedP)'
    # a reserva de onde veio um pedido, e o pedido de onde veio uma reserva (o pedido guarda a ligação, a reserva não)
    reserva_do_pedido = "With({g: locPedP.Reserva.Reserva}, LookUp(Reservas, Reserva = g))"
    pedido_da_reserva = "With({g: locPed.Reserva}, LookUp('Pedidos do cliente', Reserva.Reserva = g))"
    pares_p = pares_pedido('locPedP', ver_p) + [
        ('Reserva', 'Reserva', "=locPedP.Reserva.'Número' & \"  ·  \" & Text(locPedP.Reserva.'Estado da reserva')", f'{ver_p} && !IsBlank(locPedP.Reserva)')]
    det_reserva = detalhe_reserva(p, 'locPed', ver, False)
    # o pedido de origem fica com os dados da reserva, antes da lista dos recursos
    det_reserva[-2:-2] = [
        par_reserva(p, 'Pedido', 'Pedido de origem', f"={pedido_da_reserva}.'Número'", f"{ver} && !IsBlank({pedido_da_reserva})"),
        botao('btnPedVerPedido', '="Ver o pedido"', f'=UpdateContext({{locFiltro: "Pedidos", locPedP: {pedido_da_reserva}, locPed: Blank()}})', 'secundario',
              AlignInContainer='=AlignInContainer.Start', Visible=f"={ver} && !IsBlank({pedido_da_reserva})", Width='=Min(200, Parent.Width - 42)'),
    ]
    detalhe = painel_branco('conPedDetalhe', {'altura': 1100, 'LayoutJustifyContent': '=LayoutJustifyContent.Start', 'LayoutOverflowY': '=LayoutOverflow.Scroll', 'PaddingLeft': '=20', 'PaddingRight': '=20'}, [
        etiqueta('lblPedDetTitulo', f"=If({ver_p}, \"Pedido \" & locPedP.'Número', {ver}, \"Reserva \" & locPed.'Número', {vista_pedidos}, \"Escolhe um pedido na lista\", \"Escolhe uma reserva na lista\")",
                 FontWeight='=FontWeight.Bold', Height=TITULO_LINHAS, Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Top'),
        etiqueta('lblPedDetSub', f'=If({ver_p}, "Recebido: chegou à GesEventos. Em análise: a equipa está a tratá-lo. Convertido em reserva: vê a reserva em baixo. Recusado: vê o motivo.", '
                 f'{ver}, "Por validar: a GesEventos ainda vai confirmar. Confirmada: está garantida. Rejeitada ou Cancelada: vê o motivo em baixo.", '
                 f'{vista_pedidos}, "Aqui vês o estado de cada pedido que enviaste na app e a reserva que a GesEventos criou a partir dele.", '
                 '"Aqui vês as reservas do teu cliente e os recursos reservados.")',
                 auto=True, cor='=evTextoSuave', Height='=24', Size='=evTamMeta'),
    ] + [par_reserva('PedP', n, r, v, vis) for n, r, v, vis in pares_p] + [
        botao('btnPedVerReserva', '="Ver a reserva"', f'=UpdateContext({{locFiltro: "Reservas", locPed: {reserva_do_pedido}, locPedP: Blank()}})', 'secundario',
              AlignInContainer='=AlignInContainer.Start', Visible=f'={ver_p} && !IsBlank(locPedP.Reserva)', Width='=Min(200, Parent.Width - 42)'),
        etiqueta('lblPedPFicheirosTitulo', '="Ficheiros"', FontWeight='=FontWeight.Semibold', Height='=32', Size='=evTamSeccao', Visible='=' + ver_p, VerticalAlign='=VerticalAlign.Middle'),
        ficheiros_pedido('PedP', 'locPedP', ver_p),
    ] + det_reserva + [
        etiqueta('lblPedNota', f'=If({ver_p} && locPedP.\'Estado do pedido\' = {P_EST}.Recebido, "Para juntar anexos a este pedido, abre Enviar pedido e escolhe-o na lista.", '
                 '"Para um pedido novo, carrega em Enviar pedido: junta a ficha preenchida ou preenche os campos na app. Para mudar um pedido que já tem reserva, contacta a GesEventos por e-mail ou telefone.")',
                 auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamMeta'),
    ])
    conteudo = conteudo_lista_detalhe(p, 'scrPedidos', lista_painel, detalhe)
    # o endereço do site (para o olho que abre cada ficheiro) vem do mesmo fluxo da ficha em branco, depois de a guarda confirmar a sessão
    modelos = 'With({m: IfError(EvReq_Pedido_Modelos.Run(gblSessao.token), ' + FALHA_ID + ')}, UpdateContext({locModelos: If(m.resultado = "ok", m.id, "")}))'
    return ecra_sessao('scrPedidos', 'Os meus pedidos', conteudo, 'locFiltro: "Pedidos", locPed: Blank(), locPedP: Blank()', voltar='scrPainel',
                       guarda_extra='gblSessao.perfil <> "Cliente", Navigate(scrPainel, ScreenTransition.None)', ativo='pedidos', depois="IfError(Refresh('Pedidos do cliente'), false); IfError(Refresh('Ficheiros dos pedidos'), false); IfError(Refresh(Reservas), false); " + modelos)


# scrNovoPedido (Cliente): enviar a ficha de pedido e até 4 anexos, e acompanhar os pedidos enviados (a leitura da ficha e os
# ficheiros). Cada ficheiro vai numa chamada ao EvReq_Pedido_Enviar: a ficha cria o pedido e os anexos juntam-se a ele.
P_EST = "'Estado do pedido (Pedidos do cliente)'"
# vindo de um pedido (gblDoPedido), o pedido já não está Recebido nem Em análise: alguém o converteu ou recusou entretanto
PEDIDO_TRATADO = ("!IsBlank(gblDoPedido) && With({e: With({g: GUID(gblDoPedido.pedido)}, LookUp('Pedidos do cliente', 'Pedido do cliente' = g).'Estado do pedido')}, "
                  f"!(e = {P_EST}.Recebido || e = {P_EST}.'Em análise'))")
TIPOS_FICHEIRO = ['pdf', 'jpg', 'jpeg', 'png', 'gif', 'tif', 'tiff', 'heic', 'webp', 'jxl', 'doc', 'docx', 'rtf', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'txt', 'csv', 'msg', 'eml']
# O serviço devolve os campos em falta com os nomes técnicos da ficha (tipo_pedido, hora_inicio…): a app mostra os rótulos da ficha
CAMPOS_FICHA_NOMES = ('Substitute(Substitute(Substitute(Substitute(Substitute({}, "tipo_pedido", "Tipo de pedido"), "hora_inicio", "Início"), '
                      '"hora_fim", "Fim"), "recurso", "Recurso"), "data", "Data")')
MAX_MB = 20  # como o fluxo e o serviço de leitura (1 MB = 1 000 000 bytes, como o controlo Anexos)


def cores_estado_pedido(x):
    """Cores da pílula do estado de um pedido do cliente (sem o «=»): Recebido terra, Em análise água, Convertido verde, Recusado fogo."""
    fundo = f"Switch({x}, {P_EST}.Recebido, evTerraFundo, {P_EST}.'Em análise', evAguaFundo, {P_EST}.'Convertido em reserva', evVerdeFundo, {P_EST}.Recusado, evFogoFundo, evSuperficie)"
    cor = f"Switch({x}, {P_EST}.Recebido, evTerraTexto, {P_EST}.'Em análise', evAgua, {P_EST}.'Convertido em reserva', evVerdeEscuro, {P_EST}.Recusado, evFogoTexto, evMetalTexto)"
    return fundo, cor


def anexos(nome, rotulo_acessivel, maximo, altura, **o):
    """Controlo Anexos moderno, sem registo por trás (Items em branco): os ficheiros ficam na app até o botão os enviar."""
    p = {
        'AcceptedFileTypes': '=[' + ', '.join(f'".{t}"' for t in TIPOS_FICHEIRO) + ']', 'AccessibleLabel': f'="{rotulo_acessivel}"',
        'AlignInContainer': '=AlignInContainer.Stretch', 'DisplayMode': '=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)',
        'DropZoneVisibility': '=DropZoneVisibility.Auto', 'FillPortions': '=0', 'Height': f'={altura}', 'Items': '=Blank()', 'LayoutMinWidth': '=0',
        'MaxAttachments': f'={maximo}', 'MaxAttachmentSize': f'={MAX_MB}', 'OnError': f'={ERRO % "Self.LastError.Message"}', 'ShowFooter': '=true',
    }
    p.update(o)
    return ctl(nome, 'ModernAttachments@1.5.0', dict(sorted(p.items())))


def enviar_ficheiro(a, pedido, papel):
    return (f'IfError(EvReq_Pedido_Enviar.Run({{name: {a}.DisplayName, contentBytes: {a}.Value}}, gblSessao.token, {pedido}, "{papel}"), {FALHA_ID})')


# Os anexos vão um a um; os que o fluxo recusar ficam numa coleção para a mensagem (ForAll não deixa usar UpdateContext)
def enviar_anexos(controlo, pedido):
    return (f'Clear(colNovFalhas); '
            f'ForAll({controlo}.Attachments As a, With({{x: {enviar_ficheiro("a", pedido, "anexo")}}}, '
            'If(x.resultado <> "ok", Collect(colNovFalhas, {nome: a.DisplayName, mensagem: x.mensagem}))))')


FALHAS = 'Concat(colNovFalhas, nome & ": " & mensagem, " ")'


# Endereço do ficheiro no SharePoint, para abrir ou pré-visualizar (pedido de 18/12). O site chega no locModelos
# (site + "/Modelos", pelo EvReq_Pedido_Modelos). O Caminho é o Path que o SharePoint devolveu ao gravar: relativo ao site
# ("/Pedidos/..."), ou ao servidor ("/sites/..."), ou já completo. ?web=1 abre Word, Excel e PowerPoint no browser; PDF e
# imagens abrem no visualizador do browser. Vazio se faltar o site ou o caminho (o ícone fica desligado).
ABRIR_URL = ("With({c: Trim(ThisItem.'Caminho SharePoint'), s: If(EndsWith(locModelos, \"/Modelos\"), Left(locModelos, Len(locModelos) - 8), \"\")}, "
             "If(IsBlank(c), \"\", StartsWith(c, \"http\"), c, IsBlank(s), \"\", "
             "StartsWith(c, \"/sites/\") || StartsWith(c, \"/teams/\"), Left(s, Find(\"/\", s, 9) - 1) & c, s & If(StartsWith(c, \"/\"), \"\", \"/\") & c) "
             "& If(IsBlank(c) || IsBlank(s) && !StartsWith(c, \"http\"), \"\", \"?web=1\"))")


def pares_pedido(var, ver):
    """Dados de um pedido do cliente, como os leu a ficha (ou como o cliente os escreveu na app). Servem ao Cliente e à equipa."""
    lido = lambda col: f"{ver} && !IsBlank(locEnv.'{col}')"
    pares = [
        ('Estado', 'Estado', "=Text(locEnv.'Estado do pedido')", ver),
        # rótulos curtos: com 140 px, «Leitura da ficha» e «Em falta na ficha» contavam duas linhas e deixavam um buraco (visto a 18/12)
        ('Leitura', 'Leitura', "=Text(locEnv.'Estado da leitura')", ver),
        ('Tipo', 'Tipo de pedido', "=locEnv.'Tipo de pedido (lido)'", lido('Tipo de pedido (lido)')),
        ('Recurso', 'Sala ou equipamento', "=locEnv.'Recurso (lido)'", lido('Recurso (lido)')),
        ('Dia', 'Dia', "=With({d: locEnv.'Dia (lido)'}, If(IsMatch(d, \"\\d{4}-\\d{2}-\\d{2}\"), Right(d, 2) & \"/\" & Mid(d, 6, 2) & \"/\" & Left(d, 4), d)) & If(IsBlank(locEnv.'Hora de início (lida)'), \"\", \", \" & locEnv.'Hora de início (lida)' & \" – \" & locEnv.'Hora de fim (lida)')", lido('Dia (lido)')),
        ('Pessoas', 'Pessoas', "=Text(locEnv.'Pessoas (lido)')", lido('Pessoas (lido)')),
        ('Equip', 'Equipamento extra', "=locEnv.'Equipamento extra (lido)'", lido('Equipamento extra (lido)')),
        ('Obs', 'Observações', "=locEnv.'Observações (lidas)'", lido('Observações (lidas)')),
        ('Contacto', 'Contacto', "=locEnv.'Contacto (lido)'", lido('Contacto (lido)')),
        ('Falta', 'Em falta', '=' + CAMPOS_FICHA_NOMES.format("locEnv.'Campos em falta'"), lido('Campos em falta')),
        ('Avisos', 'Avisos da leitura', "=locEnv.'Avisos da leitura'", lido('Avisos da leitura')),
        ('Motivo', 'Motivo da recusa', "=locEnv.'Motivo da recusa'", lido('Motivo da recusa')),
    ]
    # escritos com locEnv (o ecrã do Cliente) e trocados pela variável de cada ecrã
    return [(n, r, v.replace('locEnv', var), vis.replace('locEnv', var)) for n, r, v, vis in pares]


def ficheiros_pedido(p, var, ver):
    """Ficheiros de um pedido, com o olho que abre cada um no SharePoint (o site chega no locModelos)."""
    g = ctl('galNovFicheiros', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Ficheiros do pedido"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0',
        'Height': '=Max(1, galNovFicheiros.AllItemsCount) * 56',
        'Items': "=With({g: locEnv.'Pedido do cliente'}, Sort(Filter('Ficheiros dos pedidos', Pedido.'Pedido do cliente' = g), Nome))",
        'ShowScrollbar': '=false', 'TabIndex': '=0', 'TemplatePadding': '=0', 'TemplateSize': '=56', 'Visible': '=' + ver,
    }, [
        ctl('icoNovFIcone', 'Classic/Icon@2.5.0', {'Color': '=evVerde', 'Height': '=20', 'Icon': "=If(ThisItem.Papel = 'Papel (Ficheiros dos pedidos)'.'Ficha de pedido', Icon.DocumentWithContent, Icon.Document)", 'Width': '=20', 'X': '=4', 'Y': '=18'}),
        etiqueta('lblNovFNome', "=ThisItem.'Nome original'", esticar=False, FocusedBorderThickness='=0', Height='=26', Width='=Parent.TemplateWidth - 40 - 48', X='=36', Y='=4', **UMA_LINHA_AO_TOQUE),
        etiqueta('lblNovFInfo', "=Text(ThisItem.Papel) & \"  ·  \" & With({b: ThisItem.'Tamanho (bytes)'}, If(b < 1000000, Text(Max(1, RoundUp(b / 1000, 0))) & \" kB\", Text(b / 1000000, \"0.0\") & \" MB\"))", esticar=False, cor='=evTextoSuave',
                 FocusedBorderThickness='=0', Height='=22', Size='=evTamMeta', Width='=Parent.TemplateWidth - 40 - 48', X='=36', Y='=28', **UMA_LINHA_AO_TOQUE),
        ctl('icoNovFAbrir', 'Classic/Icon@2.5.0', {'AccessibleLabel': "=\"Abrir \" & ThisItem.'Nome original'", 'Color': '=evVerde', 'DisplayMode': f"=If({ABRIR_URL} = \"\", DisplayMode.Disabled, DisplayMode.Edit)",
            'Height': '=44', 'Icon': '=Icon.View', 'OnSelect': f'=Launch({ABRIR_URL})', 'PaddingBottom': '=10', 'PaddingLeft': '=10',
            'PaddingRight': '=10', 'PaddingTop': '=10', 'TabIndex': '=0', 'Width': '=44', 'X': '=Parent.TemplateWidth - 44', 'Y': '=6'}),
        ctl('recNovFLinha', 'Rectangle@2.3.0', {'Fill': '=evLinha', 'Height': '=1', 'Width': '=Parent.TemplateWidth', 'X': '=0', 'Y': '=Parent.TemplateHeight - 1'}),
    ], 'Vertical')
    # escrita para o ecrã do Cliente (Nov, locEnv) e trocada pelo prefixo e pela variável de cada ecrã
    return json.loads(json.dumps(g).replace('NovF', p + 'F').replace('galNovFicheiros', f'gal{p}Ficheiros').replace('locEnv', var))


def ecra_novo_pedido():
    p = 'Nov'
    cliente = 'gblSessao.perfil = "Cliente" && !IsBlank(gblSessao.clienteid)'
    reler = "IfError(Refresh('Pedidos do cliente'), false); IfError(Refresh('Ficheiros dos pedidos'), false)"
    m_conta = ERRO % '"Só uma conta de Cliente ligada a um cliente envia pedidos. Fala com o Gestor."'
    m_ficha = ERRO % '"Junta a ficha de pedido preenchida."'
    m_espera = ERRO % '"Espera que os ficheiros acabem de carregar e tenta de novo."'
    m_escolhe = ERRO % '"Escolhe os anexos a juntar."'
    escolher = "UpdateContext({locEnv: With({g: GUID(r.id)}, LookUp('Pedidos do cliente', 'Pedido do cliente' = g))})"
    enviar = (
        '=If(\n'
        f'    Now() >= gblSessao.expira, {GUARDA},\n'
        f'    !({cliente}), {m_conta},\n'
        f'    IsEmpty(anxNovFicha.Attachments), {m_ficha},\n'
        f'    anxNovFicha.IsUploading || anxNovAnexos.IsUploading, {m_espera},\n'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        f'        {{r: {enviar_ficheiro("First(anxNovFicha.Attachments)", chr(34) * 2, "ficha")}}},\n'
        '        If(\n'
        '            r.resultado = "ok",\n'
        f'            {enviar_anexos("anxNovAnexos", "r.id")};\n'
        '            UpdateContext({locAOcupado: false}); Reset(anxNovFicha); Reset(anxNovAnexos);\n'
        f'            {reler}; {escolher};\n'
        f'            If(IsEmpty(colNovFalhas), {OK % "r.mensagem"}, '
        f'{ERRO % ("r.mensagem & " + chr(34) + " Estes anexos não seguiram (junta-os outra vez no pedido, em Pedidos enviados): " + chr(34) + " & " + FALHAS)}),\n'
        f'            UpdateContext({{locAOcupado: false}}); {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        ')'
    )
    juntar = (
        '=If(\n'
        f'    Now() >= gblSessao.expira, {GUARDA},\n'
        f'    IsEmpty(anxNovJuntar.Attachments), {m_escolhe},\n'
        f'    anxNovJuntar.IsUploading, {m_espera},\n'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        f"    {enviar_anexos('anxNovJuntar', 'Text(locEnv.' + chr(39) + 'Pedido do cliente' + chr(39) + ')')};\n"
        f'    UpdateContext({{locAOcupado: false}}); Reset(anxNovJuntar); {reler};\n'
        f"    If(IsEmpty(colNovFalhas), {OK % (chr(34) + 'Anexos juntos ao pedido ' + chr(34) + ' & locEnv.' + chr(39) + 'Número' + chr(39))}, "
        f'{ERRO % (chr(34) + "Estes anexos não seguiram: " + chr(34) + " & " + FALHAS)})\n'
        ')'
    )
    # Dois caminhos para o mesmo pedido: carregar a ficha preenchida (a ficha em branco descarrega-se aqui, da biblioteca Modelos do
    # SharePoint) ou preencher os mesmos campos aqui na app. Os anexos servem aos dois.
    E = "'Estado do recurso (Recursos)'"
    ficha = 'locModo = "ficha"'
    na_app = 'locModo = "app"'
    modo = '=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)'
    q = chr(34)
    MODELOS = [('Xlsx', 'Excel', 'xlsx'), ('Docx', 'Word', 'docx'), ('Odt', 'ODT', 'odt'), ('Pdf', 'PDF', 'pdf')]
    descarregar = lambda ext: f'=Launch(locModelos & "/Ficha_pedido_GesEventos.{ext}?download=1")'
    horas_campo = lambda n, rot, d, padrao: caixa(f'conNovCampo{n}', {'FillPortions': '=1', 'Height': '=24 + 4 + 48 + 2', 'LayoutMinWidth': '=0', **CAIXA_CAMPO}, [
        rotulo(f'lblNov{n}Rot', rot), lista(d, rot, HORAS, padrao, DisplayMode=modo)])
    limpar_app = 'Reset(drpNovTipo); Reset(drpNovRecurso); Reset(dpkNovData); Reset(drpNovInicio); Reset(drpNovFim); Reset(txtNovPessoas); Reset(txtNovEquip); Reset(txtNovObs); Reset(txtNovContacto)'
    preencher = (
        f'    IsBlank(drpNovRecurso.Selected.Nome), {ERRO % (q + "Escolhe a sala ou o equipamento." + q)},\n'
        f'    IsBlank(dpkNovData.SelectedDate) || dpkNovData.SelectedDate < Today(), {ERRO % (q + "Escolhe um dia, de hoje em diante." + q)},\n'
        f'    {minutos("drpNovFim")} <= {minutos("drpNovInicio")}, {ERRO % (q + "A hora de fim tem de ser depois da hora de início." + q)},\n'
        f'    !IsBlank(txtNovPessoas.Text) && !IsMatch(Trim(txtNovPessoas.Text), "\\d{{1,5}}"), {ERRO % (q + "O número de pessoas tem de ser um número inteiro." + q)},\n'
        f'    anxNovAnexos.IsUploading, {m_espera},\n'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        '        {r: IfError(EvReq_Pedido_Preencher.Run(gblSessao.token, drpNovTipo.Selected.Value, drpNovRecurso.Selected.Nome, Text(dpkNovData.SelectedDate, "yyyy-mm-dd"),\n'
        '                drpNovInicio.Selected.Value, drpNovFim.Selected.Value, Trim(txtNovPessoas.Text), Trim(txtNovEquip.Text), Trim(txtNovObs.Text), Trim(txtNovContacto.Text)),\n'
        f'            {FALHA_ID})}},\n'
        '        If(\n'
        '            r.resultado = "ok",\n'
        f'            {enviar_anexos("anxNovAnexos", "r.id")};\n'
        f'            UpdateContext({{locAOcupado: false}}); Reset(anxNovAnexos); {limpar_app};\n'
        f'            {reler}; {escolher};\n'
        f'            If(IsEmpty(colNovFalhas), {OK % "r.mensagem"}, '
        f'{ERRO % ("r.mensagem & " + q + " Estes anexos não seguiram (junta-os outra vez no pedido, em Pedidos enviados): " + q + " & " + FALHAS)}),\n'
        f'            UpdateContext({{locAOcupado: false}}); {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
    )
    enviar_tudo = enviar.replace(f'    IsEmpty(anxNovFicha.Attachments), {m_ficha},\n', f'    {na_app},\n    If(\n' + '\n'.join('    ' + l if l else l for l in preencher.split('\n')) + f'    ),\n    IsEmpty(anxNovFicha.Attachments), {m_ficha},\n')
    formulario = [
        etiqueta('lblNovTitulo', '="Enviar um pedido"', FontWeight='=FontWeight.Bold', Height='=32', Size='=evTamSeccao'),
        caixa('conNovModos', {'FillPortions': '=0', 'Height': '=44', 'LayoutGap': '=8', 'PaddingLeft': '=2', 'PaddingTop': '=2'}, [
            # metade da fila, no máximo 150: com 150 e 140 fixos, «Preencher aqui» saía pela direita num telemóvel de 360 ou 375 px
            separador('btnNovModoFicha', 'Carregar a ficha', 'locModo', 'ficha', 'Min(150, RoundDown((Parent.Width - 12) / 2, 0))'),
            separador('btnNovModoApp', 'Preencher aqui', 'locModo', 'app', 'Min(150, RoundDown((Parent.Width - 12) / 2, 0))'),
        ], 'Horizontal'),
        # Carregar a ficha
        etiqueta('lblNovSub', '="Descarrega a ficha em branco, preenche-a e junta-a em baixo. A GesEventos lê a ficha e confirma o pedido: não precisas de escrever os dados na app."',
                 auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamMeta', Visible='=' + ficha),
        rotulo('lblNovModelosRot', 'Ficha em branco', Visible='=' + ficha),
        # 2 px à volta: com a fila da altura do botão (44) o contorno arredondado ficava cortado nos cantos (visto a 18/12)
        caixa('conNovModelos', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=48', 'LayoutGap': '=8', 'PaddingBottom': '=2',
                                'PaddingLeft': '=2', 'PaddingRight': '=2', 'PaddingTop': '=2', 'Visible': '=' + ficha}, [
            botao(f'btnNovModelo{n}', f'="{t}"', descarregar(ext), 'secundario',
                  DisplayMode='=If(IsBlank(locModelos), DisplayMode.Disabled, DisplayMode.Edit)', FillPortions='=0', LayoutMinWidth='=0',
                  Width='=RoundDown((Parent.Width - 4 - 3 * 8) / 4, 0)')
            for n, t, ext in MODELOS
        ], 'Horizontal'),
        etiqueta('lblNovModelosNota', '=If(IsBlank(locModelos), "As fichas em branco ficam prontas em poucos segundos. Se não ficarem, usa «Preencher aqui».", "Abre com a tua conta Microsoft. Preenche só a coluna Valor, sem mudar os nomes dos campos.")',
                 auto=True, cor='=evTextoSuave', Height='=22', Size='=evTamMeta', Visible='=' + ficha),
        rotulo('lblNovFichaRot', 'Ficha preenchida (obrigatória)', auto=True, Visible='=' + ficha),
        anexos('anxNovFicha', 'Ficha de pedido preenchida', 1, 150, Visible='=' + ficha),
        # Preencher aqui: os mesmos campos da ficha
        etiqueta('lblNovAppSub', '="Os mesmos campos da ficha. Os assinalados com * são obrigatórios. A GesEventos confirma o pedido e cria a reserva."',
                 auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamMeta', Visible='=' + na_app),
        campo(p, 'Tipo', 'Tipo de pedido *', lista('drpNovTipo', 'Tipo de pedido', '=["Reserva de sala", "Requisição de equipamento", "Sala e equipamento"]', '="Reserva de sala"', DisplayMode=modo), base=na_app),
        campo(p, 'Recurso', 'Sala ou equipamento *', lista('drpNovRecurso', 'Sala ou equipamento', f"=Sort(Filter(Recursos, 'Estado do recurso' = {E}.'Disponível', Tipo <> 'Tipo (Recursos)'.'Consumível'), Nome)", '=""',
                                                          **{'Items.Value': '=gev_nome', 'AllowEmptySelection': '=true', 'DisplayMode': modo}), base=na_app),
        campo(p, 'Data', 'Dia *', ctl('dpkNovData', 'Classic/DatePicker@2.6.0', dict(sorted({
            'AccessibleLabel': '="Dia do pedido"', 'AlignInContainer': '=AlignInContainer.Stretch', 'BorderColor': '=evBorda', 'Color': '=evTexto', 'DefaultDate': '=Today()',
            'DisplayMode': modo, 'Format': '=DateTimeFormat.ShortDate', 'Height': '=48', 'IconBackground': '=evVerde', 'IconFill': '=Color.White', 'Size': '=evTamCorpo', 'TabIndex': '=0'}.items()))), base=na_app),
        caixa('conNovHoras', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=24 + 4 + 48 + 2', 'LayoutGap': '=12', 'PaddingRight': '=2', 'Visible': '=' + na_app}, [
            horas_campo('Inicio', 'Início *', 'drpNovInicio', '="09:00"'), horas_campo('Fim', 'Fim *', 'drpNovFim', '="18:00"')], 'Horizontal'),
        campo(p, 'Pessoas', 'Pessoas', entrada('txtNovPessoas', 'Número de pessoas', 'Opcional', Format='=TextFormat.Number', MaxLength='=5', DisplayMode=modo), base=na_app),
        campo(p, 'Equip', 'Equipamento extra', entrada('txtNovEquip', 'Equipamento extra', 'Opcional', Mode='=TextMode.MultiLine', Height='=72', MaxLength='=2000', DisplayMode=modo), base=na_app, altura='72'),
        campo(p, 'Obs', 'Observações', entrada('txtNovObs', 'Observações do pedido', 'Opcional', Mode='=TextMode.MultiLine', Height='=96', MaxLength='=4000', DisplayMode=modo), base=na_app, altura='96'),
        campo(p, 'Contacto', 'Contacto', entrada('txtNovContacto', 'Contacto para este pedido', 'Telefone ou e-mail', MaxLength='=200', DisplayMode=modo), base=na_app),
        # Comum aos dois
        rotulo('lblNovAnexosRot', 'Anexos (opcional, até 4)', auto=True),
        anexos('anxNovAnexos', 'Anexos do pedido', 4, 240),
        etiqueta('lblNovRegras', f'="Até {MAX_MB} MB por ficheiro. Aceitam-se PDF, imagens (JPG, PNG, GIF, TIFF, HEIC, WEBP, JXL), Word, Excel, PowerPoint, OpenDocument, RTF, TXT, CSV, MSG e EML. A ficha lê-se sozinha em Excel, Word, PDF, OpenDocument, TXT, CSV, MSG e EML."',
                 auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamMeta'),
        botao('btnNovEnviar', '=If(locAOcupado, "A enviar…", "Enviar pedido")', enviar_tudo, AlignInContainer='=AlignInContainer.Stretch',
              DisplayMode='=If(locAOcupado || anxNovFicha.IsUploading || anxNovAnexos.IsUploading, DisplayMode.Disabled, DisplayMode.Edit)', FillPortions='=0', LayoutMinWidth='=0'),
        etiqueta('lblNovNota', '="Depois de enviares, o pedido aparece em Pedidos enviados como Recebido. Quando a equipa o tratar, vês a reserva em Os meus pedidos."',
                 auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamMeta'),
    ]
    # sem altura fixa: também numa janela baixa o botão que envia ficava escondido no fim de uma segunda barra de deslocamento (30/12)
    formulario = painel_branco('conNovEnviar', {'altura': None, 'LayoutGap': '=10', 'LayoutJustifyContent': '=LayoutJustifyContent.Start',
                                                'LayoutOverflowY': '=LayoutOverflow.Scroll', 'PaddingLeft': '=20', 'PaddingRight': '=20'}, formulario)
    cores_fundo, cores_texto = cores_estado_pedido("ThisItem.'Estado do pedido'")
    escolhido = "!IsBlank(locEnv) && ThisItem.'Pedido do cliente' = locEnv.'Pedido do cliente'"
    # curto em vez de cortado (pedido de 18/12): na lista estreita «Preenchido na app · Reserva de sala» não cabia
    info = ("=\"Leitura: \" & With({l: Text(ThisItem.'Estado da leitura')}, If(l = \"Preenchido na app\", \"Na app\", l)) & "
            "If(IsBlank(ThisItem.'Tipo de pedido (lido)'), \"\", \"  ·  \" & Substitute(ThisItem.'Tipo de pedido (lido)', \"Requisição de equipamento\", \"Equipamento\"))")
    galeria = ctl('galNovEnv', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Pedidos enviados"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0',
        # todos os pedidos de uma vez: a lista que deslizava dentro do painel escondia os mais antigos (visto a 18/12). Desliza só o painel.
        'Height': '=Max(1, galNovEnv.AllItemsCount) * If(Self.Width < 520 + 16, 112, 72)', 'ShowScrollbar': '=false',
        'Items': f"=If({cliente}, With({{g: GUID(gblSessao.clienteid)}}, Sort(Filter('Pedidos do cliente', Cliente.Cliente = g), 'Número', SortOrder.Descending)))",
        'OnSelect': '=UpdateContext({locEnv: ThisItem}); Reset(anxNovJuntar)',
        'TabIndex': '=0', 'TemplateFill': f'=If({escolhido}, evVerdeFundo, Color.White)', 'TemplatePadding': '=0', 'TemplateSize': ALTURA_LINHA_LISTA, 'Visible': '=!IsEmpty(Self.AllItems)',
    }, linha_galeria(p, "=ThisItem.'Número'", info, "=Text(ThisItem.'Estado do pedido')", '=' + cores_fundo, '=' + cores_texto, escolhido), 'Vertical')
    ver = '!IsBlank(locEnv)'
    pares = pares_pedido('locEnv', ver)
    ficheiros = ficheiros_pedido(p, 'locEnv', ver)
    pode_juntar = f"{ver} && locEnv.'Estado do pedido' = {P_EST}.Recebido && galNovFicheiros.AllItemsCount < 5"
    lista_painel = painel_branco('conNovLista', {'altura': 1100, 'LayoutGap': '=10', 'LayoutJustifyContent': '=LayoutJustifyContent.Start', 'LayoutOverflowY': '=LayoutOverflow.Scroll', 'PaddingLeft': '=20', 'PaddingRight': '=20'}, [
        caixa('conNovListaTopo', {'FillPortions': '=0', 'Height': '=Max(48, lblNovEnvTitulo.Height + 4)', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=8', 'PaddingBottom': '=2', 'PaddingRight': '=2', 'PaddingTop': '=2'}, [  # folga: o contorno do Atualizar ficava cortado (18/12)
            etiqueta('lblNovEnvTitulo', '="Pedidos enviados"', esticar=False, FillPortions='=1', LayoutMinWidth='=0', FontWeight='=FontWeight.Bold', Height=f'=Max(32, {altura_linhas(12, 10, 4, 26)})', Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Middle'),
            botao('btnNovAtualizar', '="Atualizar"', f"={reler}; UpdateContext({{locEnv: With({{g: locEnv.'Pedido do cliente'}}, LookUp('Pedidos do cliente', 'Pedido do cliente' = g))}})", 'secundario', Width='=110'),
        ], 'Horizontal'),
        etiqueta('lblNovVazio', '=If(gblSessao.perfil = "Cliente" && IsBlank(gblSessao.clienteid), "A tua conta ainda não está ligada a um cliente. Fala com o Gestor.", "Ainda não enviaste pedidos pela app.")',
                 auto=True, cor='=evTextoSuave', Height='=32', Visible='=IsEmpty(galNovEnv.AllItems)'),
        galeria,
        # cada linha da lista já acaba com a sua: com pedidos, eram duas linhas quase coladas (visto a 30/12)
        linha_sep('conNovSepDet', Visible='=IsEmpty(galNovEnv.AllItems)'),
        etiqueta('lblNovDetTitulo', "=If(IsBlank(locEnv), \"Escolhe um pedido para ver o que a GesEventos leu da ficha\", \"Pedido \" & locEnv.'Número')", FontWeight='=FontWeight.Bold', Height=TITULO_LINHAS, Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Top'),
        etiqueta('lblNovDetSub', "=If(IsBlank(locEnv), \"\", \"Por ler: a leitura demora uns segundos (carrega em Atualizar). Incompleta: falta algum campo na ficha. Sem leitura: a equipa abre o ficheiro. Preenchido na app: escreveste os dados aqui.\")",
                 auto=True, cor='=evTextoSuave', Height='=24', Size='=evTamMeta', Visible='=' + ver),
    ] + [par_reserva(p, n, r, v, vis) for n, r, v, vis in pares] + [
        etiqueta('lblNovFicheirosTitulo', '="Ficheiros"', FontWeight='=FontWeight.Semibold', Height='=32', Size='=evTamSeccao', Visible='=' + ver, VerticalAlign='=VerticalAlign.Middle'),
        ficheiros,
        rotulo('lblNovJuntarRot', 'Juntar anexos a este pedido', Visible='=' + pode_juntar),
        anexos('anxNovJuntar', 'Anexos a juntar ao pedido escolhido', 'Max(1, 5 - galNovFicheiros.AllItemsCount)', 200, Visible='=' + pode_juntar),
        # folga para o contorno: é o último do cartão, e no fim do que desliza não há margem (ver painel_branco)
        caixa('conNovJuntar', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=44 + 4', 'PaddingBottom': '=2', 'PaddingLeft': '=1', 'PaddingRight': '=1',
                               'PaddingTop': '=2', 'Visible': '=' + pode_juntar}, [
            botao('btnNovJuntar', '=If(locAOcupado, "A enviar…", "Juntar anexos")', juntar, 'secundario', FillPortions='=1', LayoutMinWidth='=0',
                  DisplayMode='=If(locAOcupado || anxNovJuntar.IsUploading, DisplayMode.Disabled, DisplayMode.Edit)')], 'Horizontal'),
    ])
    conteudo = conteudo_lista_detalhe(p, 'scrNovoPedido', formulario, lista_painel)
    # O endereço da ficha em branco vem do fluxo (variável de ambiente do site), depois de a guarda confirmar a sessão
    modelos = 'With({m: IfError(EvReq_Pedido_Modelos.Run(gblSessao.token), ' + FALHA_ID + ')}, UpdateContext({locModelos: If(m.resultado = "ok", m.id, "")}))'
    # O que ficou por enviar só se mantém para a mesma conta: quem entra a seguir no mesmo separador encontra o formulário vazio
    outra_conta = f'If(locQuem <> gblSessao.utilizadorid, Reset(anxNovFicha); Reset(anxNovAnexos); Reset(anxNovJuntar); {limpar_app}; UpdateContext({{locQuem: gblSessao.utilizadorid}}))'
    return ecra_sessao('scrNovoPedido', 'Enviar pedido', conteudo, 'locEnv: Blank(), locModo: "ficha"', voltar='scrPedidos', limpar=outra_conta,
                       guarda_extra='gblSessao.perfil <> "Cliente", Navigate(scrPainel, ScreenTransition.None)', ativo='pedidos', depois=modelos)


# scrPedidosClientes (Funcionário e Gestor, C2): os pedidos que os clientes enviaram na app. A equipa vê o que se leu da ficha e
# os ficheiros, começa a tratar, cria a reserva (no ecrã Reservas, já preenchida) ou recusa com motivo. O EvReq_Pedido_Decidir
# muda o estado, liga a reserva, muda os ficheiros de pasta no SharePoint e avisa o cliente.
def decidir_pedido(acao):
    q = chr(34)
    motivo = f'    Len(Trim(txtPclMotivo.Text)) < 3, {ERRO % (q + "Escreve o motivo da recusa (vai no e-mail ao cliente)." + q)},\n' if acao == 'recusar' else ''
    return (
        'If(\n'
        f'    Now() >= gblSessao.expira, {GUARDA},\n'
        f'{motivo}'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        f"        {{r: IfError(EvReq_Pedido_Decidir.Run(gblSessao.token, Text(locPcl.'Pedido do cliente'), \"{acao}\", \"\", Trim(txtPclMotivo.Text)), {FALHA_ID})}},\n"
        '        UpdateContext({locAOcupado: false, locConfirmar: ""});\n'
        "        IfError(Refresh('Pedidos do cliente'), false); IfError(Refresh('Ficheiros dos pedidos'), false);\n"
        "        UpdateContext({locPcl: With({g: locPcl.'Pedido do cliente'}, LookUp('Pedidos do cliente', 'Pedido do cliente' = g))});\n"
        '        If(\n'
        '            r.resultado = "ok",\n'
        '            Reset(txtPclMotivo);\n'
        f'            {OK % "r.mensagem"},\n'
        f'            {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        ')'
    )


# Hora lida (hh:mm) para a lista de horas das reservas (07:00 às 23:00, de 30 em 30 minutos): o início arredonda para baixo, o
# fim para cima. Fora do formato fica a hora de sempre (09:00 e 18:00).
def hora_para_lista(col, para_cima, padrao):
    m = f"(Value(Left({col}, 2)) * 60 + Value(Right({col}, 2)))"
    meia = f"Round{'Up' if para_cima else 'Down'}({m} / 30, 0) * 30"
    return (f"If(IsMatch({col}, \"\\d{{2}}:\\d{{2}}\"), Text(DateAdd(Date(2000, 1, 1), Max({450 if para_cima else 420}, Min({1380 if para_cima else 1350}, {meia})), TimeUnit.Minutes), \"hh:mm\"), \"{padrao}\")")


def ecra_pedidos_clientes():
    p = 'Pcl'
    reler = "IfError(Refresh('Pedidos do cliente'), false); IfError(Refresh('Ficheiros dos pedidos'), false)"
    procura = "(StartsWith('Número', txtPclPesquisa.Text) || StartsWith(Cliente.Nome, txtPclPesquisa.Text))"
    por_tratar = f"('Estado do pedido' = {P_EST}.Recebido || 'Estado do pedido' = {P_EST}.'Em análise')"
    itens = (f"=If({EQUIPA}, Switch(\n    locFiltro,\n"
             f"    \"Por tratar\", Sort(Filter('Pedidos do cliente', {por_tratar}, {procura}), 'Número'),\n"
             f"    \"Convertidos\", Sort(Filter('Pedidos do cliente', 'Estado do pedido' = {P_EST}.'Convertido em reserva', {procura}), 'Número', SortOrder.Descending),\n"
             f"    \"Recusados\", Sort(Filter('Pedidos do cliente', 'Estado do pedido' = {P_EST}.Recusado, {procura}), 'Número', SortOrder.Descending),\n"
             f"    Sort(Filter('Pedidos do cliente', {procura}), 'Número', SortOrder.Descending)\n))")
    cores_fundo, cores_texto = cores_estado_pedido("ThisItem.'Estado do pedido'")
    escolhido = "!IsBlank(locPcl) && ThisItem.'Pedido do cliente' = locPcl.'Pedido do cliente'"
    info = ("=With({d: ThisItem.'Dia (lido)'}, If(IsMatch(d, \"\\d{4}-\\d{2}-\\d{2}\"), Right(d, 2) & \"/\" & Mid(d, 6, 2), \"Sem dia\")) & \"  ·  \" & "
            "With({l: Text(ThisItem.'Estado da leitura')}, If(l = \"Preenchido na app\", \"Na app\", l))")
    galeria = ctl('galPclLista', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Pedidos dos clientes"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=1', 'Items': itens, 'LayoutMinHeight': '=120',
        'OnSelect': '=UpdateContext({locPcl: ThisItem, locConfirmar: "", locMsg: ""}); Reset(txtPclMotivo)',
        'TabIndex': '=0', 'TemplateFill': f'=If({escolhido}, evVerdeFundo, Color.White)', 'TemplatePadding': '=0', 'TemplateSize': ALTURA_LINHA_LISTA, 'Visible': '=!IsEmpty(Self.AllItems)',
    }, linha_galeria(p, "=ThisItem.'Número' & \"  ·  \" & ThisItem.Cliente.Nome", info, "=Text(ThisItem.'Estado do pedido')", '=' + cores_fundo, '=' + cores_texto, escolhido), 'Vertical')
    seps = [separador(f'btnPclSep{n}', t, 'locFiltro', t, w, ', locPcl: Blank(), locConfirmar: ""') for n, t, w in
            [('PorTratar', 'Por tratar', 110), ('Convertidos', 'Convertidos', 120), ('Recusados', 'Recusados', 110), ('Todos', 'Todos', 80)]]
    lista_painel = painel_branco('conPclLista', {'LayoutGap': '=12'}, [
        # 2 px à volta: com a fila da altura do botão o contorno do Atualizar ficava cortado (visto a 18/12 no Enviar pedido)
        caixa('conPclListaTopo', {'FillPortions': '=0', 'Height': '=Max(48, lblPclTitulo.Height + 4)', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=8', 'PaddingBottom': '=2', 'PaddingRight': '=2', 'PaddingTop': '=2'}, [
            etiqueta('lblPclTitulo', '="Pedidos dos clientes"', esticar=False, FillPortions='=1', LayoutMinWidth='=0', FontWeight='=FontWeight.Bold', Height=f'=Max(32, {altura_linhas(11, 10, 4, 26)})', Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Middle'),
            botao('btnPclAtualizar', '="Atualizar"', f"={reler}; UpdateContext({{locPcl: With({{g: locPcl.'Pedido do cliente'}}, LookUp('Pedidos do cliente', 'Pedido do cliente' = g))}})", 'secundario', Width='=110'),
        ], 'Horizontal'),
        grelha_separadores('conPclSeparadores', seps, 112),
        entrada('txtPclPesquisa', 'Pesquisar pelo número ou pelo cliente', 'Número ou cliente', DelayOutput='=true'),
        aviso_sem_resultados('Pcl', 'Não há pedidos neste separador.'),
        galeria,
    ])

    ver = '!IsBlank(locPcl)'
    recebido = f"locPcl.'Estado do pedido' = {P_EST}.Recebido"
    em_analise = f"locPcl.'Estado do pedido' = {P_EST}.'Em análise'"
    aberto = f'{ver} && ({recebido} || {em_analise})'
    ocupado = '=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)'
    q = chr(34)
    # Criar reserva: o ecrã Reservas abre o registo de uma reserva nova já preenchido com o que se leu do pedido (gblDoPedido) e,
    # depois de registar, liga o pedido à reserva. A equipa confirma os dados e os recursos antes de registar.
    obs = (f"\"Pedido \" & locPcl.'Número' & \" (app).\"" 
           f" & If(IsBlank(locPcl.'Observações (lidas)'), \"\", Char(10) & locPcl.'Observações (lidas)')"
           f" & If(IsBlank(locPcl.'Equipamento extra (lido)'), \"\", Char(10) & \"Equipamento extra: \" & locPcl.'Equipamento extra (lido)')"
           f" & If(IsBlank(locPcl.'Pessoas (lido)'), \"\", Char(10) & \"Pessoas: \" & locPcl.'Pessoas (lido)')"
           f" & If(IsBlank(locPcl.'Contacto (lido)'), \"\", Char(10) & \"Contacto: \" & locPcl.'Contacto (lido)')")
    INICIO_LIDO, FIM_LIDO = "Trim(locPcl.'Hora de início (lida)')", "Trim(locPcl.'Hora de fim (lida)')"
    dia = "With({d: locPcl.'Dia (lido)'}, If(IsMatch(d, \"\\d{4}-\\d{2}-\\d{2}\"), Date(Value(Left(d, 4)), Value(Mid(d, 6, 2)), Value(Right(d, 2))), Blank()))"
    criar = (
        '=If(\n'
        f'    Now() >= gblSessao.expira, {GUARDA},\n'
        f"    Set(gblDoPedido, {{pedido: Text(locPcl.'Pedido do cliente'), numero: locPcl.'Número', cliente: locPcl.Cliente.Nome, dia: {dia}, "
        f"inicio: {hora_para_lista(INICIO_LIDO, False, '09:00')}, fim: {hora_para_lista(FIM_LIDO, True, '18:00')}, "
        f"recurso: locPcl.'Recurso (lido)', obs: {obs}}});\n"
        '    Navigate(scrReservas, ScreenTransition.None)\n'
        ')'
    )
    recusar = (f'=If(Len(Trim(txtPclMotivo.Text)) < 3, {ERRO % (q + "Escreve o motivo da recusa (vai no e-mail ao cliente)." + q)}, '
               'locConfirmar <> "recusar", UpdateContext({locConfirmar: "recusar", locMsg: ""}), ' + decidir_pedido('recusar') + ')')
    pares = [('Cliente', 'Cliente', '=locPcl.Cliente.Nome', ver), ('Enviado', 'Enviado por', "=locPcl.'Enviado por'.Nome", f"{ver} && !IsBlank(locPcl.'Enviado por')")]
    pares += pares_pedido('locPcl', ver)
    pares.append(('Reserva', 'Reserva', "=locPcl.Reserva.'Número' & \"  ·  \" & Text(locPcl.Reserva.'Estado da reserva')", f'{ver} && !IsBlank(locPcl.Reserva)'))
    detalhe = painel_branco('conPclDetalhe', {'altura': 1100, 'LayoutJustifyContent': '=LayoutJustifyContent.Start', 'LayoutOverflowY': '=LayoutOverflow.Scroll', 'PaddingLeft': '=20', 'PaddingRight': '=20'}, [
        etiqueta('lblPclDetTitulo', "=If(IsBlank(locPcl), \"Escolhe um pedido na lista\", \"Pedido \" & locPcl.'Número')", FontWeight='=FontWeight.Bold', Height=TITULO_LINHAS, Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Top'),
        etiqueta('lblPclDetSub', f"=If(IsBlank(locPcl), \"Os pedidos que os clientes enviaram na app. Por tratar: Recebidos e Em análise, os mais antigos primeiro.\", {aberto}, \"Confere o que se leu da ficha e abre os ficheiros. Criar reserva abre o ecrã Reservas já preenchido.\", \"\")",
                 auto=True, cor='=evTextoSuave', Height='=24', Size='=evTamMeta'),
    ] + [par_reserva(p, n, r, v, vis) for n, r, v, vis in pares] + [
        etiqueta('lblPclFicheirosTitulo', '="Ficheiros"', FontWeight='=FontWeight.Semibold', Height='=32', Size='=evTamSeccao', Visible='=' + ver, VerticalAlign='=VerticalAlign.Middle'),
        ficheiros_pedido(p, 'locPcl', ver),
        linha_sep('conPclSepAcoes'),
        caixa('conPclAcoes', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=If(Self.Width < 2 * 180 + 8 + 4, 2 * 44 + 8, 44) + 4', 'LayoutGap': '=8',
                              'LayoutDirection': '=If(Self.Width < 2 * 180 + 8 + 4, LayoutDirection.Vertical, LayoutDirection.Horizontal)',
                              'PaddingBottom': '=2', 'PaddingLeft': '=2', 'PaddingRight': '=2', 'PaddingTop': '=2', 'Visible': '=' + aberto}, [
            botao('btnPclCriar', '="Criar reserva"', criar, DisplayMode=ocupado, FillPortions='=0', LayoutMinWidth='=0', Width='=If(Parent.Width < 2 * 180 + 8 + 4, Parent.Width - 4, 180)'),
            botao('btnPclTratar', '=If(locAOcupado, "A gravar…", "Começar a tratar")', '=' + decidir_pedido('analisar'), 'secundario', DisplayMode=ocupado, FillPortions='=0', LayoutMinWidth='=0',
                  Visible='=' + recebido, Width='=If(Parent.Width < 2 * 180 + 8 + 4, Parent.Width - 4, 180)'),
        ], 'Horizontal'),
        rotulo('lblPclMotivoRot', 'Motivo da recusa (obrigatório para recusar)', Height=f'=Max(24, {ALTURA_LINHAS_NEGRITO})', VerticalAlign='=VerticalAlign.Top', Visible='=' + aberto),
        entrada('txtPclMotivo', 'Motivo da recusa', 'Vai no e-mail ao cliente', Mode='=TextMode.MultiLine', Height='=72', MaxLength='=2000', DisplayMode=ocupado, Visible='=' + aberto),
        botao('btnPclRecusar', '=If(locConfirmar = "recusar", "Confirmar a recusa", "Recusar pedido")', recusar, 'perigo', AlignInContainer='=AlignInContainer.Start',
              DisplayMode=ocupado, Visible='=' + aberto, Width='=Min(240, Parent.Width - 42)'),
        etiqueta('lblPclNota', '="Começar a tratar passa o pedido a Em análise. Criar reserva e Recusar avisam o cliente por e-mail. Os ficheiros mudam de pasta no SharePoint a seguir (Em validação, Confirmados ou Rejeitados)."',
                 auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamMeta', Visible='=' + aberto),
    ])
    conteudo = conteudo_lista_detalhe(p, 'scrPedidosClientes', lista_painel, detalhe)
    # O endereço do site (para abrir os ficheiros) vem do mesmo fluxo da ficha em branco, depois de a guarda confirmar a sessão
    modelos = 'With({m: IfError(EvReq_Pedido_Modelos.Run(gblSessao.token), ' + FALHA_ID + ')}, UpdateContext({locModelos: If(m.resultado = "ok", m.id, "")}))'
    return ecra_sessao('scrPedidosClientes', 'Pedidos dos clientes', conteudo, 'locFiltro: "Por tratar", locPcl: Blank(), locConfirmar: ""', voltar='scrPainel',
                       guarda_extra=SO_EQUIPA, ativo='pedidoscli', depois="Reset(txtPclPesquisa); IfError(Refresh('Pedidos do cliente'), false); IfError(Refresh('Ficheiros dos pedidos'), false); " + modelos)


# scrSaidas (Funcionário e Gestor, D1, RF12): saída e devolução dos recursos de uma reserva. Encontra-se a reserva pela lista
# (Para sair, Fora, Concluídas) ou pelo número da reserva ou o código da etiqueta, escrito ou lido com o QR. O leitor de QR
# (Barcode reader) só lê na app móvel Power Apps. O OnScan grava locCodigo e carrega em Procurar. Foi inserido à mão no Studio (guia
# D1) e desde 30/12 vem neste YAML tal como saiu na exportação. O EvReq_Saida_Registar grava as horas, o stock dos consumíveis e o estado da reserva.
SAI_FORA = "!IsBlank(ThisItem.'Saída em') && IsBlank(ThisItem.'Devolução em')"
SAI_CONSUMIVEL = "ThisItem.Recurso.Tipo = 'Tipo (Recursos)'.'Consumível'"
SAI_VOLTA = ['Bom', 'Com danos', 'Em falta', 'Ainda não volta']
# nos consumíveis só se escolhe se voltam agora (e quantos sobraram) ou ainda não
SAI_VOLTA_CONS = ['Volta agora', 'Ainda não volta']


def registar_saida(acao, linhas, vazio):
    # linhas=None: o acertar não leva linhas (o fluxo recalcula o estado da reserva a partir das que já estão gravadas)
    q = chr(34)
    json_linhas = '"[]"' if linhas is None else f'JSON({linhas}, JSONFormat.Compact)'
    vazio_txt = '' if linhas is None else f'    IsEmpty({linhas}), {ERRO % (q + vazio + q)},\n'
    return (
        '=If(\n'
        f'    Now() >= gblSessao.expira, {GUARDA},\n'
        + vazio_txt +
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        f'        {{r: IfError(EvReq_Saida_Registar.Run(gblSessao.token, Text(locSai.Reserva), "{acao}", {json_linhas}), {FALHA_ID})}},\n'
        '        UpdateContext({locAOcupado: false});\n'
        "        IfError(Refresh('Linhas de reserva'), false); IfError(Refresh(Reservas), false); IfError(Refresh(Recursos), false);\n"
        '        UpdateContext({locSai: With({g: locSai.Reserva}, LookUp(Reservas, Reserva = g))});\n'
        '        If(\n'
        '            r.resultado = "ok",\n'
        f'            {OK % "r.mensagem"},\n'
        f'            {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        ')'
    )


# Largura a partir da qual o campo do código, o Procurar (110) e o leitor de QR (120) cabem numa só fila
SAI_PROCURA = '200 + 8 + 110 + 8 + 120 + 2'


def ecra_saidas():
    p = 'Sai'
    reler = "IfError(Refresh(Reservas), false); IfError(Refresh('Linhas de reserva'), false)"
    em_uso = f"ThisItem.'Estado da reserva' = {R_EST}.'Em uso'"
    atrasada = f'{em_uso} && ThisItem.Fim < Now()'
    itens = (f'=If({EQUIPA}, Switch(\n    locFiltro,\n'
             # a saída abre 24 horas antes do início (regra do EvReq_Saida_Registar)
             f"    \"Para sair\", Sort(Filter(Reservas, 'Estado da reserva' = {R_EST}.Confirmada, 'Início' <= DateAdd(Now(), 1, TimeUnit.Days), Fim > Now()), 'Início'),\n"
             f"    \"Fora\", Sort(Filter(Reservas, 'Estado da reserva' = {R_EST}.'Em uso'), Fim),\n"
             f"    Sort(Filter(Reservas, 'Estado da reserva' = {R_EST}.'Concluída'), Fim, SortOrder.Descending)\n))")
    fundo, cor = cores_estado_reserva("ThisItem.'Estado da reserva'")
    fundo = f'=If({atrasada}, evFogoFundo, {fundo[1:]})'
    cor = f'=If({atrasada}, evFogoTexto, {cor[1:]})'
    escolhido = '!IsBlank(locSai) && ThisItem.Reserva = locSai.Reserva'
    tipo = "If(Text(ThisItem.'Tipo de pedido') = \"Reserva de sala\", \"Sala\", \"Equipamento\")"
    galeria = ctl('galSaiLista', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Reservas para saída e devolução"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=1', 'Items': itens, 'LayoutMinHeight': '=120',
        'OnSelect': '=UpdateContext({locSai: ThisItem, locMsg: ""})',
        'TabIndex': '=0', 'TemplateFill': f'=If({escolhido}, evVerdeFundo, Color.White)', 'TemplatePadding': '=0', 'TemplateSize': ALTURA_LINHA_LISTA, 'Visible': '=!IsEmpty(Self.AllItems)',
    }, linha_galeria(p, "=ThisItem.'Número' & \"  ·  \" & ThisItem.Cliente.Nome", '=' + periodo_reserva('ThisItem', ano=False) + f' & "  ·  " & {tipo}',
                     f"=If({atrasada}, \"Atrasada\", Text(ThisItem.'Estado da reserva'))", fundo, cor, escolhido), 'Vertical')
    seps = [separador(f'btnSaiSep{n}', t, 'locFiltro', t, w, ', locSai: Blank()') for n, t, w in
            [('ParaSair', 'Para sair', 110), ('Fora', 'Fora', 80), ('Concluidas', 'Concluídas', 120)]]
    q = chr(34)
    procurar = (
        # uma procura que falha não deixa a reserva anterior escolhida
        '=UpdateContext({locSai: Blank()});\n'
        'With(\n'
        # o QR escreve em locCodigo e repõe o campo; o que se escreveu à mão ganha
        '    {c: Upper(Trim(Coalesce(txtSaiCodigo.Text, locCodigo)))},\n'
        '    If(\n'
        f'        IsBlank(c), {ERRO % (q + "Escreve o número da reserva (R-0001) ou o código da etiqueta (EQ-0003), ou lê o QR." + q)},\n'
        '        StartsWith(c, "R-"),\n'
        "        With({a: LookUp(Reservas, 'Número' = c)}, If(IsBlank(a), " + (ERRO % '"Não há nenhuma reserva " & c & "."') + ', UpdateContext({locSai: a, locMsg: ""}))),\n'
        "        With({rc: LookUp(Recursos, 'Código' = c)},\n"
        '            If(\n'
        '                IsBlank(rc), ' + (ERRO % '"Não há nenhum recurso com o código " & c & "."') + ',\n'
        '                With(\n'
        '                    {g: rc.Recurso},\n'
        # as linhas do recurso que ainda não voltaram e, delas, a reserva fora ou por sair que começa primeiro
        "                    With({a: First(Sort(Filter(ForAll(Filter('Linhas de reserva', Recurso.Recurso = g, IsBlank('Devolução em')) As l, LookUp(Reservas, Reserva = l.Reserva.Reserva)),\n"
        f"                        'Estado da reserva' = {R_EST}.'Em uso' || ('Estado da reserva' = {R_EST}.Confirmada && 'Início' <= DateAdd(Now(), 1, TimeUnit.Days) && Fim > Now())), 'Início'))}},\n"
        '                        If(IsBlank(a), ' + (ERRO % '"O recurso " & rc.Nome & " (" & c & ") não está em nenhuma reserva por sair (nas próximas 24 horas) nem fora."') + ', UpdateContext({locSai: a, locMsg: ""}))\n'
        '                    )\n'
        '                )\n'
        '            )\n'
        '        )\n'
        '    )\n'
        ');\n'
        # a pílula acompanha a reserva encontrada: no telemóvel a lista fica por cima do detalhe e parecia que nada abria (23/12)
        f"If(!IsBlank(locSai), UpdateContext({{locFiltro: Switch(locSai.'Estado da reserva', {R_EST}.'Em uso', \"Fora\", {R_EST}.'Concluída', \"Concluídas\", {R_EST}.Confirmada, \"Para sair\", locFiltro)}}))"
    )
    lista_painel = painel_branco('conSaiLista', {'LayoutGap': '=12'}, [
        caixa('conSaiListaTopo', {'FillPortions': '=0', 'Height': '=Max(48, lblSaiTitulo.Height + 4)', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=8', 'PaddingBottom': '=2', 'PaddingRight': '=2', 'PaddingTop': '=2'}, [
            etiqueta('lblSaiTitulo', '="Saídas e devoluções"', esticar=False, FillPortions='=1', LayoutMinWidth='=0', FontWeight='=FontWeight.Bold', Height=f'=Max(32, {altura_linhas(11.2, 10, 4, 26)})', Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Middle'),
            botao('btnSaiAtualizar', '="Atualizar"', f"={reler}; UpdateContext({{locSai: With({{g: locSai.Reserva}}, LookUp(Reservas, Reserva = g))}})", 'secundario', Width='=110'),
        ], 'Horizontal'),
        # texto curto: «Número da reserva ou código da etiqueta» partia em duas linhas no iPhone e a segunda ficava cortada (22/12).
        # O rótulo e o AlignInContainer do campo ficam como estão na app, para colar o ecrã não os mudar (30/12)
        rotulo('lblSaiCodigoRot', 'Reserva ou código da etiqueta'),
        # O leitor de QR fica nesta fila, à direita do Procurar. 2 px à volta para o contorno dos botões não cortar.
        # Fila que quebra: num telemóvel o campo fica sozinho na primeira linha, com a largura toda, e o Procurar e o leitor (120 de
        # largura, guia D1) descem. Com FillPortions o campo ficava com 80 px entre os dois botões e a dica cortada (iPhone, 22/12).
        caixa('conSaiProcura', {'FillPortions': '=0', 'Height': f'=If(Self.Width < {SAI_PROCURA}, 48 + 8 + 44 + 4, 52)', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=8',
                                'LayoutWrap': '=true', 'PaddingBottom': '=2', 'PaddingLeft': '=1', 'PaddingRight': '=2', 'PaddingTop': '=2'}, [
            entrada('txtSaiCodigo', 'Número da reserva ou código da etiqueta', 'R-0001 ou EQ-0003', Default='=locCodigo', FillPortions='=0', MaxLength='=20',
                    Width=f'=If(Parent.Width < {SAI_PROCURA}, Parent.Width - 4, Parent.Width - 2 - 110 - 8 - 120 - 8 - 2)'),
            botao('btnSaiProcurar', '="Procurar"', procurar, 'secundario', Width='=110'),
            # tal como o Studio o exporta (src/app/scrSaidas.pa.yaml), para o ecrã se poder colar inteiro sem perder o leitor
            ctl('bcrSaiLer', 'BarcodeReader@1.0.25', {
                'BarcodeType': '="QR code"', 'BorderFillColor': '=evVerde', 'BorderThickness': '=1', 'Height': '=44', 'LayoutMinHeight': '=16', 'LayoutMinWidth': '=16',
                'OnScan': '=UpdateContext({locCodigo: First(Self.Barcodes).Value}); Reset(txtSaiCodigo); Select(btnSaiProcurar)', 'Text': '="Ler QR"', 'Width': '=120'}),
        ], 'Horizontal'),
        grelha_separadores('conSaiSeparadores', seps, 96),
        etiqueta('lblSaiVazio', '=Switch(locFiltro, "Para sair", "Não há reservas Confirmadas a começar nas próximas 24 horas.", "Fora", "Não há nada fora.", "Ainda não há reservas Concluídas.")',
                 auto=True, cor='=evTextoSuave', Height='=32', Visible='=IsEmpty(galSaiLista.AllItems)'),
        galeria,
    ])

    ver = '!IsBlank(locSai)'
    sai_em_uso = f"locSai.'Estado da reserva' = {R_EST}.'Em uso'"
    pode_sair = f"{ver} && (locSai.'Estado da reserva' = {R_EST}.Confirmada || {sai_em_uso})"
    n_sair = "CountIf(galSaiLinhas.AllItems, IsBlank('Saída em'))"
    n_fora = "CountIf(galSaiLinhas.AllItems, !IsBlank('Saída em') && IsBlank('Devolução em'))"
    n_sairam = "CountIf(galSaiLinhas.AllItems, !IsBlank('Saída em'))"
    sair_linhas = "ForAll(Filter(galSaiLinhas.AllItems, IsBlank('Saída em')), {linha: Text(ThisRecord.'Linha de reserva')})"
    volta = ('Switch(drpSaiLVolta.Selected.Value, "Com danos", "danos", "Em falta", "falta", "bom")')
    devolver_linhas = ("ForAll(Filter(galSaiLinhas.AllItems, !IsBlank('Saída em') && IsBlank('Devolução em') && "
                       "drpSaiLVolta.Selected.Value <> \"Ainda não volta\"), "
                       f"{{linha: Text(ThisRecord.'Linha de reserva'), estado: {volta}, devolvida: IfError(Value(txtSaiLSobra.Text), -1)}})")
    ocupado = '=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)'
    estado_linha = ("=ThisItem.Recurso.'Código' & \"  ·  \" & If(IsBlank(ThisItem.'Saída em'), \"Por sair\", IsBlank(ThisItem.'Devolução em'), "
                    "\"Fora desde \" & Text(ThisItem.'Saída em', \"dd/mm hh:mm\") & If(IsBlank(ThisItem.'Saída por'), \"\", \" (\" & ThisItem.'Saída por'.Nome & \")\"), "
                    "\"Voltou \" & Text(ThisItem.'Devolução em', \"dd/mm hh:mm\") & \" · \" & Text(ThisItem.'Estado do equipamento'))")
    linhas = ctl('galSaiLinhas', 'Gallery@2.15.0', {
        'AccessibleLabel': '="Recursos da reserva"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0',
        'Height': f'=Max(1, galSaiLinhas.AllItemsCount) * If({sai_em_uso}, 112, 60)',
        'Items': "=With({g: locSai.Reserva}, Filter('Linhas de reserva', Reserva.Reserva = g))",
        'ShowScrollbar': '=false', 'TabIndex': '=0', 'TemplatePadding': '=0', 'TemplateSize': f'=If({sai_em_uso}, 112, 60)', 'Visible': '=' + ver,
    }, [
        ctl('icoSaiLIcone', 'Classic/Icon@2.5.0', {'Color': f'=If({SAI_FORA}, evAgua, evVerde)', 'Height': '=20', 'Icon': "=If(IsBlank(ThisItem.'Saída em'), Icon.Clock, IsBlank(ThisItem.'Devolução em'), Icon.Reload, Icon.Check)",
                                                  'Width': '=20', 'X': '=4', 'Y': '=10'}),
        etiqueta('lblSaiLNome', '=ThisItem.Nome', esticar=False, FocusedBorderThickness='=0', Height='=26', Width='=Parent.TemplateWidth - 40', X='=36', Y='=4', **UMA_LINHA_AO_TOQUE),
        etiqueta('lblSaiLEstado', estado_linha, esticar=False, cor='=evTextoSuave', FocusedBorderThickness='=0', Height='=22', Size='=evTamMeta',
                 Width='=Parent.TemplateWidth - 40', X='=36', Y='=30', **UMA_LINHA_AO_TOQUE),
        ctl('drpSaiLVolta', 'Classic/DropDown@2.3.1', dict(sorted({
            'AccessibleLabel': '="Como volta " & ThisItem.Nome', 'BorderColor': '=evBorda', 'ChevronBackground': '=evVerde', 'ChevronFill': '=Color.White', 'Color': '=evTexto',
            'Default': f'=If({SAI_CONSUMIVEL}, "Volta agora", "Bom")', 'DisplayMode': ocupado, 'Height': '=44', 'HoverFill': '=evVerdeFundo',
            'Items': f'=If({SAI_CONSUMIVEL}, [' + ', '.join(f'"{v}"' for v in SAI_VOLTA_CONS) + '], [' + ', '.join(f'"{v}"' for v in SAI_VOLTA) + '])',
            'PressedColor': '=Color.White', 'PressedFill': '=evVerde', 'SelectionColor': '=Color.White', 'SelectionFill': '=evVerde', 'Size': '=evTamCorpo', 'TabIndex': '=0',
            'Visible': f'={sai_em_uso} && {SAI_FORA}', 'Width': f'=If({SAI_CONSUMIVEL}, If(Self.Selected.Value = "Ainda não volta", 200, 160), Min(240, Parent.TemplateWidth - 40))', 'X': '=36', 'Y': '=58'}.items()))),
        entrada('txtSaiLSobra', 'Quantos sobraram', '0', AlignInContainer=None, Default='="0"', DisplayMode=ocupado, Format='=TextFormat.Number', Height='=44', MaxLength='=6',
                Visible=f'={sai_em_uso} && {SAI_FORA} && {SAI_CONSUMIVEL} && drpSaiLVolta.Selected.Value <> "Ainda não volta"', Width='=Min(72, Parent.TemplateWidth - 205)', X='=204', Y='=58'),
        # Num painel estreito «de 120 sobraram» ficava cortado em «de 1». Encurta, e abaixo de 340 px sai: a quantidade já está no nome da linha.
        etiqueta('lblSaiLSobraRot', '="de " & ThisItem.Quantidade & If(Parent.TemplateWidth < 420, "", " sobraram")', esticar=False, cor='=evTextoSuave', FocusedBorderThickness='=0', Height='=44', Size='=evTamMeta',
                 VerticalAlign='=VerticalAlign.Middle', Visible=f'={sai_em_uso} && {SAI_FORA} && {SAI_CONSUMIVEL} && drpSaiLVolta.Selected.Value <> "Ainda não volta" && Parent.TemplateWidth >= 340', Width='=Max(40, Parent.TemplateWidth - 284)', Wrap='=false', X='=284', Y='=58'),
        ctl('recSaiLLinha', 'Rectangle@2.3.0', {'Fill': '=evLinha', 'Height': '=1', 'Width': '=Parent.TemplateWidth', 'X': '=0', 'Y': '=Parent.TemplateHeight - 1'}),
    ], 'Vertical')
    # entrada() põe AlignInContainer: dentro de uma galeria não há contentor automático
    (corpo_txt,) = [c for c in linhas['galSaiLinhas']['Children'] if 'txtSaiLSobra' in c]
    corpo_txt['txtSaiLSobra']['Properties'].pop('AlignInContainer')
    pares = [
        ('Cliente', 'Cliente', '=locSai.Cliente.Nome', ver),
        ('Periodo', 'Período', '=' + periodo_reserva('locSai'), ver),
        ('Estado', 'Estado', f"=Text(locSai.'Estado da reserva') & If({sai_em_uso} && locSai.Fim < Now(), \" (atrasada: o fim já passou)\", \"\")", ver),
        ('Obs', 'Observações', "=locSai.'Observações'", f"{ver} && !IsBlank(locSai.'Observações')"),
    ]
    detalhe = painel_branco('conSaiDetalhe', {'altura': 1100, 'LayoutJustifyContent': '=LayoutJustifyContent.Start', 'LayoutOverflowY': '=LayoutOverflow.Scroll', 'PaddingLeft': '=20', 'PaddingRight': '=20'}, [
        etiqueta('lblSaiDetTitulo', "=If(IsBlank(locSai), \"Escolhe uma reserva na lista ou procura-a\", \"Reserva \" & locSai.'Número')", FontWeight='=FontWeight.Bold', Height=TITULO_LINHAS, Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Top'),
        etiqueta('lblSaiDetSub', f"=If(IsBlank(locSai), \"Para sair: reservas Confirmadas que começam nas próximas 24 horas. Fora: reservas Em uso, as atrasadas a vermelho.\", {sai_em_uso}, \"Escolhe como volta cada recurso. Nos consumíveis indica quantos sobraram (voltam ao stock). Com «Ainda não volta», o recurso continua fora.\", \"\")",
                 auto=True, cor='=evTextoSuave', Height='=24', Size='=evTamMeta'),
    ] + [par_reserva(p, n, r, v, vis) for n, r, v, vis in pares] + [
        etiqueta('lblSaiLinhasTitulo', '="Recursos"', FontWeight='=FontWeight.Semibold', Height='=32', Size='=evTamSeccao', Visible='=' + ver, VerticalAlign='=VerticalAlign.Middle'),
        linhas,
        linha_sep('conSaiSepAcoes'),
        botao('btnSaiSair', f'=If(locAOcupado, "A gravar…", "Registar saída (" & {n_sair} & ")")', registar_saida('saida', sair_linhas, 'Já saiu tudo desta reserva.'),
              AlignInContainer='=AlignInContainer.Start', DisplayMode=ocupado, Visible=f'={pode_sair} && {n_sair} > 0', Width='=Min(260, Parent.Width - 42)'),
        botao('btnSaiDevolver', '=If(locAOcupado, "A gravar…", "Registar devolução")', registar_saida('devolucao', devolver_linhas, 'Escolhe pelo menos um recurso que volta agora.'),
              'secundario', AlignInContainer='=AlignInContainer.Start', DisplayMode=ocupado, Visible=f'={ver} && {sai_em_uso} && {n_fora} > 0', Width='=Min(260, Parent.Width - 42)'),
        # Só aparece se uma gravação a meio deixou o estado da reserva por acertar (linhas fora com a reserva Confirmada, ou tudo
        # devolvido com a reserva Em uso): o fluxo recalcula o estado a partir das linhas
        botao('btnSaiAcertar', '=If(locAOcupado, "A gravar…", "Acertar estado da reserva")', registar_saida('acertar', None, ''),
              'secundario', AlignInContainer='=AlignInContainer.Start', DisplayMode=ocupado, Width='=Min(260, Parent.Width - 42)',
              Visible=f"={ver} && ((locSai.'Estado da reserva' = {R_EST}.Confirmada && {n_sairam} > 0) || ({sai_em_uso} && {n_fora} = 0 && ({n_sair} = 0 || locSai.Fim < Now())))"),
        etiqueta('lblSaiNota', '="A saída regista-se a partir de 24 horas antes do início e desconta os consumíveis do stock. Um recurso que volta com danos ou em falta passa a Em manutenção. A reserva fica Concluída quando tudo voltou."',
                 auto=True, cor='=evTextoSuave', Height='=40', Size='=evTamMeta', Visible='=' + ver),
    ])
    conteudo = conteudo_lista_detalhe(p, 'scrSaidas', lista_painel, detalhe)
    # gblAbrirReserva: o Gestor abriu esta reserva a partir dos Alertas (devolução em atraso, D2)
    abrir = f"If(!IsBlank(gblAbrirReserva), UpdateContext({{locSai: gblAbrirReserva, locFiltro: If(gblAbrirReserva.'Estado da reserva' = {R_EST}.'Em uso', \"Fora\", \"Para sair\")}}); Set(gblAbrirReserva, Blank()))"
    return ecra_sessao('scrSaidas', 'Saídas e devoluções', conteudo, 'locFiltro: "Para sair", locSai: Blank(), locCodigo: ""', voltar='scrPainel',
                       guarda_extra=SO_EQUIPA, ativo='saidas', depois=abrir)


# scrAlertas (só o Gestor, D2, RF15 e RF21): os alertas calculam-se na hora, com as mesmas regras do resumo diário por e-mail
# (EvReq_Alertas_Resumo, script 10). Devoluções em atraso, consumíveis abaixo do mínimo (com a reposição do stock), reservas por
# validar nas próximas 24 horas e conflitos (recursos de reservas por sair que estão em manutenção ou inativos). Os dados vão
# para coleções ao abrir e em Atualizar: a comparação Stock < Stock mínimo faz-se na coleção (no Dataverse não é delegável).
ALE_R = "'Estado da reserva (Reservas)'"
ALE_T = "'Tipo (Recursos)'"
ALE_E = "'Estado do recurso (Recursos)'"
ALE_ABAIXO = "Coalesce(Stock, 0) < Coalesce('Stock mínimo', 0)"
# Atrasadas e Por validar leem-se direto do Dataverse (filtros delegáveis). Nos conflitos a coleção só guarda valores simples
# (números, nomes e GUID) e o registo relê-se ao escolher: um registo guardado numa coleção pode vir sem as colunas das tabelas
# ligadas (seleção explícita de colunas do Power Apps).
ALE_ATRASO = f"Sort(Filter(Reservas, 'Estado da reserva' = {ALE_R}.'Em uso', Fim < Now()), Fim)"
ALE_VALIDAR = f"Sort(Filter(Reservas, 'Estado da reserva' = {ALE_R}.'Por validar', 'Início' < DateAdd(Now(), 1, TimeUnit.Days)), 'Início')"
ALE_CARREGAR = (
    "IfError(Refresh(Reservas), false); IfError(Refresh(Recursos), false); IfError(Refresh('Linhas de reserva'), false); "
    f"ClearCollect(colAleStock, Sort(Filter(Recursos, Tipo = {ALE_T}.'Consumível', 'Estado do recurso' <> {ALE_E}.Inativo), Nome)); "
    "Clear(colAleConflitos); "
    f"ForAll(Filter(Recursos, Tipo <> {ALE_T}.'Consumível', 'Estado do recurso' <> {ALE_E}.'Disponível') As r, "
    "With({g: r.Recurso}, ForAll(Filter('Linhas de reserva', Recurso.Recurso = g, Fim > Now(), IsBlank('Saída em')) As l, "
    "With({a: LookUp(Reservas, Reserva = l.Reserva.Reserva)}, "
    f"If(a.'Estado da reserva' = {ALE_R}.'Por validar' || a.'Estado da reserva' = {ALE_R}.Confirmada, "
    "Collect(colAleConflitos, {reservaid: a.Reserva, numero: a.'Número', recursoid: r.Recurso, recurso: r.Nome, estado: Text(r.'Estado do recurso'), inicio: l.'Início'}))))))"
)
ALE_VISTAS = [('Atraso', 'Atrasadas', ALE_ATRASO, 150), ('Stock', 'Stock', f'Filter(colAleStock, {ALE_ABAIXO})', 120),
              ('Validar', 'Por validar', ALE_VALIDAR, 160), ('Conflitos', 'Conflitos', 'colAleConflitos', 150)]


def ecra_alertas():
    p = 'Ale'
    q = chr(34)
    reserva = 'locAleTipo in ["atraso", "validar", "conflito"] && !IsBlank(locAleRes)'
    stock = 'locAleTipo = "stock" && !IsBlank(locAleRec)'

    def lista_alertas(n, vista, itens, ao_escolher, titulo, info, chip_texto, fundo, cor, escolhido, depois=''):
        return ctl(f'galAle{n}', 'Gallery@2.15.0', {
            'AccessibleLabel': f'="Alertas: {vista}"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=1', 'Items': '=' + itens, 'LayoutMinHeight': '=120',
            'OnSelect': f'=UpdateContext({{{ao_escolher}, locMsg: ""}})' + depois, 'TabIndex': '=0', 'TemplateFill': f'=If({escolhido}, evVerdeFundo, Color.White)',
            'TemplatePadding': '=0', 'TemplateSize': ALTURA_LINHA_LISTA, 'Visible': f'=locFiltro = "{vista}" && !IsEmpty(Self.AllItems)',
        }, linha_galeria(f'Ale{n}', titulo, info, chip_texto, fundo, cor, escolhido), 'Vertical')

    galerias = [
        lista_alertas('Atraso', 'Atrasadas', ALE_ATRASO, 'locAleTipo: "atraso", locAleRes: ThisItem, locAleRec: Blank()',
                      "=ThisItem.'Número' & \"  ·  \" & ThisItem.Cliente.Nome", '="O fim foi a " & Text(ThisItem.Fim, "dd/mm hh:mm")',
                      '="Atrasada"', '=evFogoFundo', '=evFogoTexto', '!IsBlank(locAleRes) && locAleTipo = "atraso" && ThisItem.Reserva = locAleRes.Reserva'),
        lista_alertas('Stock', 'Stock', f'Filter(colAleStock, {ALE_ABAIXO})', 'locAleTipo: "stock", locAleRec: With({g: ThisItem.Recurso}, LookUp(Recursos, Recurso = g)), locAleRes: Blank()',
                      '=ThisItem.Nome', "=ThisItem.'Código' & \"  ·  stock \" & Coalesce(ThisItem.Stock, 0) & \" de mínimo \" & Coalesce(ThisItem.'Stock mínimo', 0)",
                      '="Stock baixo"', '=evTerraFundo', '=evTerraTexto', '!IsBlank(locAleRec) && locAleTipo = "stock" && ThisItem.Recurso = locAleRec.Recurso', '; Reset(txtAleRepor)'),
        lista_alertas('Validar', 'Por validar', ALE_VALIDAR, 'locAleTipo: "validar", locAleRes: ThisItem, locAleRec: Blank()',
                      "=ThisItem.'Número' & \"  ·  \" & ThisItem.Cliente.Nome", "=If(ThisItem.'Início' < Now(), \"Já começou a \", \"Começa a \") & Text(ThisItem.'Início', \"dd/mm hh:mm\")",
                      '="Por validar"', '=evTerraFundo', '=evTerraTexto', '!IsBlank(locAleRes) && locAleTipo = "validar" && ThisItem.Reserva = locAleRes.Reserva'),
        lista_alertas('Conflitos', 'Conflitos', 'colAleConflitos',
                      'locAleTipo: "conflito", locAleRes: With({g: ThisItem.reservaid}, LookUp(Reservas, Reserva = g)), locAleRec: With({g: ThisItem.recursoid}, LookUp(Recursos, Recurso = g))',
                      '=ThisItem.numero & "  ·  " & ThisItem.recurso', '="Reservado a partir de " & Text(ThisItem.inicio, "dd/mm hh:mm")',
                      '=ThisItem.estado', '=evFogoFundo', '=evFogoTexto',
                      '!IsBlank(locAleRes) && locAleTipo = "conflito" && ThisItem.reservaid = locAleRes.Reserva && ThisItem.recursoid = locAleRec.Recurso'),
    ]
    seps = [separador(f'btnAleSep{n}', f'{t} (" & CountRows({itens}) & ")', 'locFiltro', t, w, ', locAleTipo: "", locAleRes: Blank(), locAleRec: Blank()') for n, t, itens, w in ALE_VISTAS]
    vazio = 'Switch(locFiltro, ' + ', '.join(f'"{t}", IsEmpty({itens})' for _, t, itens, _ in ALE_VISTAS) + ', false)'
    lista_painel = painel_branco('conAleLista', {'LayoutGap': '=12'}, [
        caixa('conAleListaTopo', {'FillPortions': '=0', 'Height': '=48', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=8', 'PaddingBottom': '=2', 'PaddingRight': '=2', 'PaddingTop': '=2'}, [
            etiqueta('lblAleTitulo', '="Alertas"', esticar=False, FillPortions='=1', LayoutMinWidth='=0', FontWeight='=FontWeight.Bold', Height='=32', Size='=evTamSeccao'),
            botao('btnAleAtualizar', '="Atualizar"', f'={ALE_CARREGAR}; UpdateContext({{locAleTipo: "", locAleRes: Blank(), locAleRec: Blank()}})', 'secundario', Width='=110'),
        ], 'Horizontal'),
        grelha_separadores('conAleSeparadores', seps, 136),
        etiqueta('lblAleVazio', '=Switch(locFiltro, "Atrasadas", "Não há devoluções em atraso.", "Stock", "Nenhum consumível está abaixo do mínimo.", '
                 '"Por validar", "Não há reservas por validar nas próximas 24 horas.", "Não há conflitos: os recursos reservados estão todos Disponíveis.")',
                 auto=True, cor='=evTextoSuave', Height='=32', Visible='=' + vazio),
    ] + galerias)

    abrir_reserva = ("=Set(gblAbrirReserva, locAleRes); Navigate(scrReservas, ScreenTransition.None)")
    abrir_saidas = ("=Set(gblAbrirReserva, locAleRes); Navigate(scrSaidas, ScreenTransition.None)")
    abrir_recurso = ("=Set(gblAbrirRecurso, locAleRec); Navigate(scrRecursos, ScreenTransition.None)")
    ocupado = '=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)'
    repor = (
        '=If(\n'
        f'    Now() >= gblSessao.expira, {GUARDA},\n'
        f'    !IsMatch(Trim(txtAleRepor.Text), "\\d{{1,6}}") || Value(Trim(txtAleRepor.Text)) < 1 || Value(Trim(txtAleRepor.Text)) > 100000, {ERRO % (q + "Escreve as unidades que chegaram: um número inteiro de 1 a 100 000." + q)},\n'
        '    UpdateContext({locAOcupado: true, locMsg: ""});\n'
        '    With(\n'
        f'        {{r: IfError(EvReq_Stock_Repor.Run(gblSessao.token, Text(locAleRec.Recurso), Trim(txtAleRepor.Text)), {FALHA_ID})}},\n'
        '        UpdateContext({locAOcupado: false});\n'
        '        If(\n'
        '            r.resultado = "ok",\n'
        f'            {ALE_CARREGAR};\n'
        '            UpdateContext({locAleRec: With({g: locAleRec.Recurso}, LookUp(Recursos, Recurso = g))});\n'
        '            Reset(txtAleRepor);\n'
        f'            {OK % "r.mensagem"},\n'
        f'            {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        ')'
    )
    pares = [
        ('Cliente', 'Cliente', '=locAleRes.Cliente.Nome', reserva),
        ('Periodo', 'Período', '=' + periodo_reserva('locAleRes'), reserva),
        ('Estado', 'Estado', "=Text(locAleRes.'Estado da reserva')", reserva),
        ('Recurso', 'Recurso', "=locAleRec.Nome & \"  ·  \" & locAleRec.'Código' & \"  ·  \" & Text(locAleRec.'Estado do recurso')", f'locAleTipo = "conflito" && {reserva}'),
        ('Codigo', 'Código', "=locAleRec.'Código'", stock),
        ('Stock', 'Stock', '=Coalesce(locAleRec.Stock, 0) & " unidades"', stock),
        ('Minimo', 'Stock mínimo', "=Coalesce(locAleRec.'Stock mínimo', 0) & \" unidades\"", stock),
    ]
    detalhe = painel_branco('conAleDetalhe', {'altura': 900, 'LayoutJustifyContent': '=LayoutJustifyContent.Start', 'LayoutOverflowY': '=LayoutOverflow.Scroll', 'PaddingLeft': '=20', 'PaddingRight': '=20'}, [
        etiqueta('lblAleDetTitulo', "=Switch(locAleTipo, \"stock\", \"Consumível \" & locAleRec.Nome, \"\", \"Escolhe um alerta na lista\", \"Reserva \" & locAleRes.'Número')",
                 FontWeight='=FontWeight.Bold', Height=TITULO_LINHAS, Size='=evTamSeccao', VerticalAlign='=VerticalAlign.Top'),
        etiqueta('lblAleDetSub', '=Switch(locAleTipo, '
                 '"atraso", "O fim já passou e ainda há recursos fora. Regista a devolução em Saídas e devoluções ou contacta o cliente.", '
                 '"stock", If(Coalesce(locAleRec.Stock, 0) < Coalesce(locAleRec.\'Stock mínimo\', 0), "O stock está abaixo do mínimo.", "O stock já não está abaixo do mínimo.") & " Regista aqui as unidades que chegaram: somam-se ao stock e ficam no registo de atividade.", '
                 '"validar", "Começa nas próximas 24 horas (ou já começou) e ainda não foi validada.", '
                 '"conflito", "Um recurso desta reserva está em manutenção ou inativo. Põe o recurso Disponível, ou rejeita ou cancela a reserva.", '
                 '"Os mesmos alertas seguem por e-mail para os Gestores todos os dias às 8:00. O aviso de stock baixo chega logo que o stock desce.")',
                 auto=True, cor='=evTextoSuave', Height='=24', Size='=evTamMeta'),
    ] + [par_reserva(p, n, r, v, vis) for n, r, v, vis in pares] + [
        rotulo('lblAleReporRot', 'Unidades que chegaram', Visible='=' + stock),
        caixa('conAleRepor', {'FillPortions': '=0', 'Height': '=52', 'LayoutAlignItems': '=LayoutAlignItems.Center', 'LayoutGap': '=8', 'PaddingBottom': '=2', 'PaddingLeft': '=1', 'PaddingRight': '=1',
                              'PaddingTop': '=2', 'Visible': '=' + stock}, [
            entrada('txtAleRepor', 'Unidades que chegaram', 'Ex.: 50', AlignInContainer='=AlignInContainer.Center', DisplayMode=ocupado, Format='=TextFormat.Number', MaxLength='=6', Width='=Min(120, Parent.Width - 160)'),
            botao('btnAleRepor', '=If(locAOcupado, "A gravar…", "Repor stock")', repor, DisplayMode=ocupado, Width='=150'),
        ], 'Horizontal'),
        linha_sep('conAleSepAcoes'),
        botao('btnAleAbrirSaidas', '="Abrir em Saídas e devoluções"', abrir_saidas, 'secundario', AlignInContainer='=AlignInContainer.Start',
              Visible=f'=locAleTipo = "atraso" && {reserva}', Width='=Min(280, Parent.Width - 42)'),
        botao('btnAleAbrirReserva', '="Abrir em Reservas"', abrir_reserva, 'secundario', AlignInContainer='=AlignInContainer.Start',
              Visible=f'=locAleTipo in ["validar", "conflito"] && {reserva}', Width='=Min(280, Parent.Width - 42)'),
        botao('btnAleAbrirRecurso', '="Abrir o recurso em Recursos"', abrir_recurso, 'secundario', AlignInContainer='=AlignInContainer.Start',
              Visible='=locAleTipo in ["conflito", "stock"] && !IsBlank(locAleRec)', Width='=Min(280, Parent.Width - 42)'),
    ])
    conteudo = conteudo_lista_detalhe(p, 'scrAlertas', lista_painel, detalhe)
    return ecra_sessao('scrAlertas', 'Alertas', conteudo, 'locFiltro: "Atrasadas", locAleTipo: "", locAleRes: Blank(), locAleRec: Blank()', voltar='scrPainel',
                       guarda_extra='gblSessao.perfil <> "Gestor", Navigate(scrPainel, ScreenTransition.None)', ativo='alertas', depois=ALE_CARREGAR)


# scrEstatisticas (só o Gestor, D3, RF18): estatísticas de um período, calculadas na app. As reservas contam pelo início, os
# pedidos e os ficheiros pela data de criação (createdon, o nome lógico da coluna do sistema: o nome a mostrar muda com a língua
# do Studio). As linhas contadas vão para colEstGrupos {dimensao, valor, n}, que desenha as barras e segue tal e qual para o
# EvReq_Estatisticas_Exportar (script 11), que grava o CSV no SharePoint.
EST_DIMENSOES = [
    # sufixo, título do cartão, dimensão, coleção, coluna, só os 10 primeiros
    ('Tipo', 'Reservas por tipo de pedido', 'Tipo de pedido', 'colEstRes', 'tipo', False),
    ('Origem', 'Reservas por origem', 'Origem', 'colEstRes', 'origem', False),
    ('Estado', 'Reservas por estado', 'Estado da reserva', 'colEstRes', 'estado', False),
    ('Cliente', 'Reservas por cliente (top 10)', 'Cliente', 'colEstRes', 'cliente', True),
    ('Pedidos', 'Pedidos dos clientes por estado', 'Estado do pedido', 'colEstPed', 'estado', False),
    ('Ficheiros', 'Ficheiros dos pedidos por tipo', 'Tipo de ficheiro', 'colEstFic', 'tipo', False),
]
# O título completo fica para o leitor de ecrã. À vista vai o curto, porque o completo partia em duas linhas no telemóvel.
EST_TITULO_CURTO = {'Pedidos': 'Pedidos por estado', 'Ficheiros': 'Ficheiros por tipo'}


# Cores dos gráficos, em hexadecimal porque também entram no SVG das imagens. A cor segue o valor, nunca a posição: mudar o
# período não repinta a Sala nem o Telefone. Azul, ocre, violeta e terracota passam os testes de daltonismo e de contraste em
# branco. O verde fica só para o que correu bem (confirmada, convertido).
G_AZUL, G_OCRE, G_VIOLETA, G_TERRACOTA = '#3A7CB8', '#C98524', '#7D5BA6', '#B8503A'
G_AMARELO, G_VERDE, G_METAL, G_CINZA = '#E0A640', '#2F6B4F', '#5F6F78', '#B9B8B4'
EST_COR = {
    'Tipo de pedido': [('Reserva de sala', G_VIOLETA), ('Requisição de equipamento', G_OCRE)],
    'Origem': [('E-mail', G_OCRE), ('Telefone', G_AZUL), ('Presencial', G_VIOLETA), ('Área do cliente', G_TERRACOTA)],
    # Estados pela ordem do processo
    'Estado da reserva': [('Por validar', G_AMARELO), ('Confirmada', G_VERDE), ('Em uso', G_AZUL), ('Concluída', G_METAL), ('Faturada', G_METAL),
                          ('Rejeitada', G_TERRACOTA), ('Cancelada', G_CINZA)],
    'Estado do pedido': [('Recebido', G_AMARELO), ('Em análise', G_AZUL), ('Convertido em reserva', G_VERDE), ('Recusado', G_TERRACOTA)],
}
EST_ORDENADAS = ('Estado da reserva', 'Estado do pedido')


def _est_grupo(dim, col, coluna, dez):
    t = f'Sort(AddColumns(GroupBy({col}, {coluna}, g), n, CountRows(g)), n, SortOrder.Descending)'
    if dez:
        t = f'FirstN({t}, 10)'
    return f'ForAll({t} As x, {{dimensao: "{dim}", valor: x.{coluna}, n: x.n}})'


EST_CALCULAR = (
    'If(\n'
    '    dpkEstAte.SelectedDate < dpkEstDe.SelectedDate, ' + ERRO % '"A data final é anterior à data inicial."' + ',\n'
    '    UpdateContext({locAOcupado: true, locMsg: "", locEstFicheiro: ""});\n'
    '    With({d1: dpkEstDe.SelectedDate, d2: DateAdd(dpkEstAte.SelectedDate, 1, TimeUnit.Days)},\n'
    "        ClearCollect(colEstRes, ForAll(Filter(Reservas, 'Início' >= d1, 'Início' < d2) As r, {tipo: Text(r.'Tipo de pedido'), origem: Text(r.Origem), "
    "estado: Text(r.'Estado da reserva'), dia: Date(Year(r.'Início'), Month(r.'Início'), Day(r.'Início')), cliente: Coalesce(r.Cliente.Nome, \"Sem cliente\"), valor: Coalesce(r.'Valor estimado (€)', 0)}));\n"
    "        ClearCollect(colEstPed, ForAll(Filter('Pedidos do cliente', createdon >= d1, createdon < d2) As q, {estado: Text(q.'Estado do pedido')}));\n"
    "        ClearCollect(colEstFic, ForAll(Filter('Ficheiros dos pedidos', createdon >= d1, createdon < d2) As f, {tipo: Lower(Coalesce(f.'Extensão', \"sem extensão\"))}))\n"
    '    );\n'
    '    ClearCollect(colEstGrupos,\n        ' + ',\n        '.join(_est_grupo(d, c, k, dez) for _, _, d, c, k, dez in EST_DIMENSOES) + '\n    );\n'
    # Colunas ao longo do período: por dia até 31 dias, por semana até 26 semanas, por mês daí para cima
    '    With({d1: dpkEstDe.SelectedDate, d2: dpkEstAte.SelectedDate, dias: DateDiff(dpkEstDe.SelectedDate, dpkEstAte.SelectedDate, TimeUnit.Days) + 1},\n'
    '        UpdateContext({locEstPasso: If(dias <= 31, "dia", dias <= 182, "semana", "mês")});\n'
    '        ClearCollect(colEstTempo, ForAll(\n'
    '            Sequence(If(dias <= 31, dias, dias <= 182, RoundUp(dias / 7, 0), DateDiff(d1, d2, TimeUnit.Months) + 1)) As i,\n'
    '            With({a: If(dias <= 31, DateAdd(d1, i.Value - 1, TimeUnit.Days), dias <= 182, DateAdd(d1, 7 * (i.Value - 1), TimeUnit.Days), DateAdd(Date(Year(d1), Month(d1), 1), i.Value - 1, TimeUnit.Months))},\n'
    '                With({b: If(dias <= 31, DateAdd(a, 1, TimeUnit.Days), dias <= 182, DateAdd(a, 7, TimeUnit.Days), DateAdd(a, 1, TimeUnit.Months))},\n'
    '                    {r: If(dias <= 31, Text(Day(a)), dias <= 182, Day(a) & "/" & Month(a), Month(a) & "/" & Right(Text(Year(a)), 2)), n: CountRows(Filter(colEstRes, dia >= a && dia < b))}))))\n'
    '    );\n'
    # Colunas dos ficheiros: no máximo oito, a última junta o resto
    '    With({f: Filter(colEstGrupos, dimensao = "Tipo de ficheiro")},\n'
    '        ClearCollect(colEstFicTipos, ForAll(FirstN(f, If(CountRows(f) > 8, 7, 8)) As k, {r: If(k.valor = "sem extensão", "s/ ext.", k.valor), n: k.n}));\n'
    '        If(CountRows(f) > 8, Collect(colEstFicTipos, {r: "outros", n: Sum(LastN(f, CountRows(f) - 7), n)}))\n'
    '    );\n'
    '    UpdateContext({locAOcupado: false, locEstPeriodo: Text(dpkEstDe.SelectedDate, "dd/mm/yyyy") & " a " & Text(dpkEstAte.SelectedDate, "dd/mm/yyyy")})\n'
    ')'
)


def _svg(corpo, largura, altura, vista=None):
    """Imagem desenhada pela fórmula. Só leva números inteiros: em português um decimal sairia com vírgula e estragava o SVG."""
    vista = vista or f'0 0 " & {largura} & " {altura}'
    return (f'"data:image/svg+xml;utf8," & EncodeUrl("<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'" & {largura} & "\' height=\'{altura}\' viewBox=\'{vista}\'>" & '
            f'{corpo} & "</svg>")')


SVG_LETRA = "font-family='Open Sans,Segoe UI,Arial,sans-serif' text-anchor='middle'"


def _cor_de(dim, v):
    return f'Switch({v}, ' + ', '.join(f'"{n}", "{c}"' for n, c in EST_COR[dim]) + f', "{G_METAL}")'


def svg_anel(itens, dim, legenda):
    """Anel: círculo com perímetro de 10 000 unidades, por isso cada fatia é a fração do total vezes 10 000."""
    return (f'With({{t: {itens}}}, With({{tot: Max(1, Sum(t, n)), folga: If(CountRows(t) > 1, 70, 0)}},\n    '
            + _svg('Concat(Sequence(CountRows(t)) As i, With({x: Index(t, i.Value), antes: Coalesce(Sum(FirstN(t, i.Value - 1), n), 0)},\n        '
                   'With({arco: Max(20, Round(10000 * x.n / tot, 0) - folga)},\n            '
                   f'"<circle cx=\'2100\' cy=\'2100\' r=\'1591.55\' fill=\'none\' stroke-width=\'500\' stroke=\'" & {_cor_de(dim, "x.valor")} & "\' stroke-dasharray=\'" & arco & " " & (10000 - arco)'
                   ' & "\' stroke-dashoffset=\'" & (2500 - Round(10000 * antes / tot, 0)) & "\'/>"))) & '
                   f'"<text x=\'2100\' y=\'2200\' font-size=\'700\' font-weight=\'700\' fill=\'#1C2B33\' {SVG_LETRA}>" & Sum(t, n) & "</text>'
                   f'<text x=\'2100\' y=\'2650\' font-size=\'320\' fill=\'#5A6770\' {SVG_LETRA}>{legenda}</text>"', '170', '170', '0 0 4200 4200')
            + '\n))')


def svg_colunas(tabela, altura, cor, rotulo='34'):
    """Colunas com o número por cima. Os rótulos saltam quando não cabem todos (um dia sim, um dia não no telemóvel)."""
    base = altura - 24
    return (f'With({{t: {tabela}, w: Max(100, RoundDown(Self.Width, 0))}}, With({{passo: w / Max(1, CountRows(t)), maior: Max(1, Max(t, n))}},\n    '
            f'With({{larg: Max(1, Min(56, RoundDown(passo * 0.72, 0))), salto: RoundUp({rotulo} / passo, 0)}},\n    '
            + _svg(f'"<path d=\'M0 {base}H" & w & "\' stroke=\'#D5D3CD\'/>" &\n    '
                   'Concat(Sequence(CountRows(t)) As i, With({x: Index(t, i.Value), px: Round((i.Value - 1) * passo + (passo - larg) / 2, 0), meio: Round((i.Value - 0.5) * passo, 0)},\n        '
                   f'With({{alt: Round({base - 24} * x.n / maior, 0)}}, With({{q: Min(4, alt, RoundDown(larg / 2, 0))}},\n            '
                   f'If(x.n > 0, "<path fill=\'{cor}\' d=\'M" & px & " {base}v-" & (alt - q) & "q0 -" & q & " " & q & " -" & q & "h" & (larg - 2 * q) & "q" & q & " 0 " & q & " " & q & "v" & (alt - q) & "z\'/>") &\n            '
                   f'If(x.n > 0 && passo >= 14, "<text x=\'" & meio & "\' y=\'" & ({base - 6} - alt) & "\' font-size=\'13\' font-weight=\'600\' fill=\'#1C2B33\' {SVG_LETRA}>" & x.n & "</text>") &\n            '
                   f'If(Mod(i.Value - 1, salto) = 0, "<text x=\'" & If(Len(x.r) > 2, Max(18, Min(w - 18, meio)), meio) & "\' y=\'{altura - 6}\' font-size=\'13\' fill=\'#5A6770\' {SVG_LETRA}>" & Substitute(Substitute(x.r, "&", "&amp;"), "<", "&lt;") & "</text>")))))',
                   'w', altura) + '\n)))')


def svg_segmentos(itens, dim, altura):
    """Uma barra só, partida pelos valores (o todo são todos os do período)."""
    return (f'With({{t: {itens}, w: Max(100, RoundDown(Self.Width, 0))}}, With({{tot: Max(1, Sum(t, n))}},\n    '
            + _svg('Concat(Sequence(CountRows(t)) As i, With({x: Index(t, i.Value), antes: Coalesce(Sum(FirstN(t, i.Value - 1), n), 0)},\n        '
                   f'"<rect y=\'0\' height=\'{altura}\' x=\'" & (5 + Round((w - 10) * antes / tot, 0)) & "\' width=\'" & Max(1, Round((w - 10) * x.n / tot, 0) - If(i.Value < CountRows(t), 2, 0)) & "\' fill=\'" & {_cor_de(dim, "x.valor")} & "\'/>"))',
                   'w', altura) + '\n))')


def ecra_estatisticas():
    q = chr(34)
    ocupado = '=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)'

    # Uma data precisa de 137 px (12 de margem, 88 de texto e 33 do calendário). Num telemóvel de 360 ou 375 px as duas não cabem
    # lado a lado: a segunda passa para baixo, em vez de sair pela direita
    duas_datas = '2 * 140 + 12 + 2'

    def data(nome, rotulo_txt, defeito):
        return caixa(f'conEst{nome}', {'AlignInContainer': '=AlignInContainer.Start', 'FillPortions': '=0', 'Height': '=24 + 4 + 48', 'LayoutMinWidth': '=0', **CAIXA_CAMPO,
                                       'Width': f'=If(Parent.Width < {duas_datas}, Parent.Width - 2, RoundDown((Parent.Width - 2 - 12) / 2, 0))'}, [
            rotulo(f'lblEst{nome}Rot', rotulo_txt),
            ctl(f'dpkEst{nome}', 'Classic/DatePicker@2.6.0', dict(sorted({
                'AccessibleLabel': f'="{rotulo_txt}"', 'AlignInContainer': '=AlignInContainer.Stretch', 'BorderColor': '=evBorda', 'Color': '=evTexto', 'DefaultDate': defeito,
                'DisplayMode': ocupado, 'Format': '=DateTimeFormat.ShortDate', 'Height': '=48', 'IconBackground': '=evVerde', 'IconFill': '=Color.White', 'Size': '=evTamCorpo', 'TabIndex': '=0'}.items()))),
        ])

    exportar = (
        '=If(\n'
        f'    Now() >= gblSessao.expira, {GUARDA},\n'
        f'    IsEmpty(colEstGrupos), {ERRO % (q + "Não há estatísticas para exportar neste período." + q)},\n'
        '    UpdateContext({locAOcupado: true, locMsg: "", locEstFicheiro: ""});\n'
        '    With(\n'
        f'        {{r: IfError(EvReq_Estatisticas_Exportar.Run(gblSessao.token, locEstPeriodo, JSON(colEstGrupos, JSONFormat.Compact)), {FALHA_ID})}},\n'
        '        UpdateContext({locAOcupado: false});\n'
        '        If(\n'
        '            r.resultado = "ok",\n'
        '            UpdateContext({locEstFicheiro: r.id});\n'
        f'            {OK % "r.mensagem"},\n'
        f'            {ERRO % "r.mensagem"}\n'
        '        )\n'
        '    )\n'
        ')'
    )

    # Gráficos: dois por linha a partir de 720 px, um por linha abaixo disso. Os dois cartões de um par têm a mesma altura,
    # calculada pelas contagens (nunca pela altura de um contentor que estica). Ao lado do anel cabe a legenda a partir de 420 px.
    linha_h, linha_leg = 46, 44
    TIPO_GRAFICO = {'Tipo': 'anel', 'Origem': 'anel', 'Estado': 'barras', 'Cliente': 'barras', 'Pedidos': 'segmentos', 'Ficheiros': 'colunas'}
    dois = lambda i: f'conEstPar{i}.Width >= 720'
    ao_lado = lambda i: f'If({dois(i)}, (conEstPar{i}.Width - 18) / 2, conEstPar{i}.Width - 2) - 38 >= 420'

    def itens_de(dim):
        itens = f'Filter(colEstGrupos, dimensao = "{dim}")'
        if dim in EST_ORDENADAS:
            itens = f'Sort({itens}, Switch(valor, ' + ', '.join(f'"{v}", {n}' for n, (v, _) in enumerate(EST_COR[dim], 1)) + ', 99))'
        return itens

    def altura_corpo(i, suf, dim):
        n = f'CountRows(Filter(colEstGrupos, dimensao = "{dim}"))'
        return {'anel': f'If({ao_lado(i)}, Max(170, {n} * {linha_leg}), 170 + 8 + Max(1, {n}) * {linha_leg})',
                'barras': f'Max(28, {n} * {linha_h})', 'segmentos': f'28 + 8 + Max(1, {n}) * {linha_leg}', 'colunas': '184'}[TIPO_GRAFICO[suf]]

    altura = lambda i, suf, dim: f'(38 + 32 + 8 + {altura_corpo(i, suf, dim)})'

    def imagem(nome, rotulo_acessivel, svg, visivel, **o):
        """O controlo vai sem versão: o Studio usa a atual (Microsoft Learn, formato pa.yaml)."""
        return ctl(nome, 'Image', dict(sorted({'AccessibleLabel': '=' + rotulo_acessivel, 'Image': '=' + svg, 'ImagePosition': '=ImagePosition.Fit',
                                               'LayoutMinWidth': '=0', 'Visible': f'={visivel}', **o}.items())))

    contagem = lambda col: f'=ThisItem.n & "  ·  " & Text(100 * ThisItem.n / Max(1, CountRows({col})), "0") & "%"'

    def legenda(suf, titulo, dim, col, **o):
        n = f'CountRows(Filter(colEstGrupos, dimensao = "{dim}"))'
        return ctl(f'galEst{suf}', 'Gallery@2.15.0', dict(sorted({
            'AccessibleLabel': f'="{titulo}"', 'FillPortions': '=0', 'Height': f'=Max(1, {n}) * {linha_leg}', 'Items': '=' + itens_de(dim), 'LayoutMinWidth': '=0',
            'ShowScrollbar': '=false', 'TabIndex': '=0', 'TemplatePadding': '=0', 'TemplateSize': f'={linha_leg}', 'Visible': f'={n} > 0', **o}.items())), [
            ctl(f'recEst{suf}Cor', 'Rectangle@2.3.0', {'Fill': f'=ColorValue({_cor_de(dim, "ThisItem.valor")})', 'Height': '=12', 'Width': '=12', 'X': '=5', 'Y': '=16'}),
            etiqueta(f'lblEst{suf}Valor', '=ThisItem.valor', esticar=False, FocusedBorderThickness='=0', Height=f'={linha_leg}', Size='=evTamMeta',
                     VerticalAlign='=VerticalAlign.Middle', Width='=Parent.TemplateWidth - 22 - 96', X='=22', Y='=0'),
            etiqueta(f'lblEst{suf}N', contagem(col), esticar=False, Align='=Align.Right', FocusedBorderThickness='=0', FontWeight='=FontWeight.Semibold',
                     Height=f'={linha_leg}', Size='=evTamMeta', VerticalAlign='=VerticalAlign.Middle', Width='=96', Wrap='=false', X='=Parent.TemplateWidth - 96', Y='=0'),
        ], 'Vertical')

    def corpo_grafico(i, suf, titulo, dim, col):
        itens = itens_de(dim)
        n = f'CountRows(Filter(colEstGrupos, dimensao = "{dim}"))'
        dito = f'"{titulo}: " & Concat({itens}, valor & " " & n, ", ")'
        tipo = TIPO_GRAFICO[suf]
        if tipo == 'anel':
            return [caixa(f'conEst{suf}Corpo', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'LayoutGap': '=8', 'LayoutWrap': '=true',
                                                'Height': '=' + altura_corpo(i, suf, dim), 'Visible': f'={n} > 0'}, [
                imagem(f'imgEst{suf}', dito, svg_anel(itens, dim, 'reservas'), 'true', AlignInContainer='=AlignInContainer.Center', FillPortions='=0', Height='=170',
                       Width=f'=If({ao_lado(i)}, 170, Parent.Width - 2)'),
                legenda(suf, titulo, dim, col, AlignInContainer='=AlignInContainer.Center', Width=f'=If({ao_lado(i)}, Parent.Width - 170 - 8 - 2, Parent.Width - 2)'),
            ], 'Horizontal')]
        esticada = dict(AlignInContainer='=AlignInContainer.Stretch', FillPortions='=0')
        if tipo == 'segmentos':
            return [imagem(f'imgEst{suf}', dito, svg_segmentos(itens, dim, 28), f'{n} > 0', Height='=28', **esticada), legenda(suf, titulo, dim, col, AlignInContainer='=AlignInContainer.Stretch')]
        if tipo == 'colunas':
            return [imagem(f'imgEst{suf}', dito, svg_colunas('colEstFicTipos', 184, G_VIOLETA), f'{n} > 0', Height='=184', **esticada)]
        # Barras: nome e número por cima, barra fina por baixo. O comprimento compara com a maior do cartão e a percentagem é
        # sobre o total do período (no cartão Cliente, as dos 10 primeiros não têm de somar 100).
        cor = _cor_de(dim, 'ThisItem.valor') if dim in EST_COR else f'"{G_OCRE}"'
        return [ctl(f'galEst{suf}', 'Gallery@2.15.0', {
            'AccessibleLabel': f'="{titulo}"', 'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': f'=Max(1, {n}) * {linha_h}',
            'Items': '=' + itens, 'LayoutMinWidth': '=0', 'ShowScrollbar': '=false', 'TabIndex': '=0', 'TemplatePadding': '=0', 'TemplateSize': f'={linha_h}', 'Visible': f'={n} > 0',
        }, [
            etiqueta(f'lblEst{suf}Valor', '=ThisItem.valor', esticar=False, FocusedBorderThickness='=0', Height='=26', Size='=evTamMeta',
                     VerticalAlign='=VerticalAlign.Middle', Width='=Parent.TemplateWidth - 112', X='=0', Y='=2', **UMA_LINHA_AO_TOQUE),
            etiqueta(f'lblEst{suf}N', contagem(col), esticar=False, Align='=Align.Right',
                     FocusedBorderThickness='=0', FontWeight='=FontWeight.Semibold', Height='=26', Size='=evTamMeta',
                     VerticalAlign='=VerticalAlign.Middle', Width='=112', Wrap='=false', X='=Parent.TemplateWidth - 112', Y='=2'),
            ctl(f'recEst{suf}Barra', 'Rectangle@2.3.0', {'Fill': f'=ColorValue({cor})', 'Height': '=10',
                                                     'Width': f'=Max(4, (Parent.TemplateWidth - 10) * ThisItem.n / Max(1, Max(Filter(colEstGrupos, dimensao = "{dim}"), n)))', 'X': '=5', 'Y': '=29'}),
        ], 'Vertical')]

    # letra mais pequena abaixo de 390 px: «Reservas por cliente (top 10)» partia em duas linhas e o cartão só tem altura para uma
    titulo_cartao = lambda suf, t: etiqueta(f'lblEst{suf}Titulo', t, FontWeight='=FontWeight.Bold', Height='=32', Size='=If(App.Width < 390, evTamCorpo, evTamSeccao)')
    vazio = lambda suf, c: etiqueta(f'lblEst{suf}Vazio', '="Sem dados neste período."', cor='=evTextoSuave', Height='=28', Size='=evTamMeta', Visible=f'={c}')

    def grafico(i, par, suf, titulo, dim, col):
        a1, a2 = (altura(i, s, d) for s, d in par)
        return cartao(f'conEst{suf}', {'AlignInContainer': '=AlignInContainer.Start', 'FillPortions': '=0', 'LayoutGap': '=8', 'LayoutMinWidth': '=0',
                                       'Height': f'=If({dois(i)}, Max({a1}, {a2}), {altura(i, suf, dim)})',
                                       'Width': f'=If({dois(i)}, RoundDown((Parent.Width - 2 - 16) / 2, 0), Parent.Width - 2)'},
                      [titulo_cartao(suf, f'="{EST_TITULO_CURTO.get(suf, titulo)}"'), vazio(suf, f'IsEmpty(Filter(colEstGrupos, dimensao = "{dim}"))')] + corpo_grafico(i, suf, titulo, dim, col))

    pares = [cartao('conEstTempo', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': '=38 + 32 + 8 + 200', 'LayoutGap': '=8'}, [
        titulo_cartao('Tempo', '="Reservas por " & locEstPasso & " de início"'),
        vazio('Tempo', 'IsEmpty(colEstRes)'),
        imagem('imgEstTempo', '"Reservas por " & locEstPasso & " de início: " & Concat(Filter(colEstTempo, n > 0), r & " com " & n, ", ")',
               svg_colunas('colEstTempo', 200, G_AZUL, 'If(locEstPasso = "dia", 26, 44)'), '!IsEmpty(colEstRes)', AlignInContainer='=AlignInContainer.Stretch', FillPortions='=0', Height='=200'),
    ])]
    for i in range(1, len(EST_DIMENSOES) // 2 + 1):
        dupla = EST_DIMENSOES[2 * i - 2:2 * i]
        par = [(d[0], d[2]) for d in dupla]
        a1, a2 = (altura(i, s, d) for s, d in par)
        pares.append(caixa(f'conEstPar{i}', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'LayoutGap': '=16', 'LayoutWrap': '=true', **FOLGA,
                                             'Height': f'=If(Self.Width >= 720, Max({a1}, {a2}), {a1} + 16 + {a2}) + 2'},
                           [grafico(i, par, suf, titulo, dim, col) for suf, titulo, dim, col, _, _ in dupla], 'Horizontal'))

    # Números do período em cartões, como no Painel: quatro por linha ou dois
    quatro = 'conEstKpis.Width >= 4 * 200 + 3 * 12 + 2'
    soma = 'Text(Coalesce(Sum(Filter(colEstRes, !(estado in ["Rejeitada", "Cancelada"])), valor), 0), "#,##0.00", "pt-PT") & " €"'
    kpis = caixa('conEstKpis', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'LayoutGap': '=12', 'LayoutWrap': '=true', **FOLGA,
                                'Height': f'=If(Self.Width >= 4 * 200 + 3 * 12 + 2, {KPI_ALTURA}, 2 * {KPI_ALTURA} + 12) + 2'}, [
        cartao(f'conEstKpi{n}', {'AlignInContainer': '=AlignInContainer.Start', 'FillPortions': '=0', 'Height': f'={KPI_ALTURA}', 'LayoutGap': '=2', 'LayoutMinWidth': '=0',
                                 'Width': f'=If({quatro}, RoundDown((Parent.Width - 2 - 36) / 4, 0), RoundDown((Parent.Width - 2 - 12) / 2, 0))'}, [
            etiqueta(f'lblEstKpi{n}Rot', f'="{r}"', cor='=evTextoSuave', Height='=22', Size='=evTamMeta', Wrap='=false'),
            etiqueta(f'lblEstKpi{n}Valor', '=' + v, FontWeight='=FontWeight.Bold', Height='=46', Size='=If(App.Width <= 600, 18, 24)', Wrap='=false'),
            etiqueta(f'lblEstKpi{n}Leg', f'="{l}"', cor='=evTextoSuave', Height='=20', Size='=evTamMeta', Wrap='=false'),
        ]) for n, r, v, l in [
            ('Reservas', 'Reservas', 'Text(CountRows(colEstRes))', 'No período'),
            ('Valor', 'Valor estimado', soma, 'Sem as anuladas'),
            ('Pedidos', 'Pedidos', 'Text(CountRows(colEstPed))', 'Dos clientes'),
            ('Ficheiros', 'Ficheiros', 'Text(CountRows(colEstFic))', 'Nos pedidos'),
        ]], 'Horizontal')

    resumo = ('=If(IsBlank(locEstPeriodo), "A calcular o período.", "Período de " & locEstPeriodo & ".") & " O valor estimado não conta as reservas anuladas (rejeitadas e canceladas)."'
              # O ForAll traz no máximo o limite de linhas de dados da app (500 de origem): avisa em vez de mostrar contas cortadas
              '& If(Max(CountRows(colEstRes), CountRows(colEstPed), CountRows(colEstFic)) >= 500, " Atenção: com 500 ou mais registos as contas podem ficar incompletas (limite de linhas da app). Reduz o período.", "")')
    # Linhas dos botões: o segundo desce abaixo de 392 px e o terceiro, quando aparece, abaixo de 600. Cada linha são 52 px (40 do
    # botão, 8 de intervalo e 4 de margem). Contavam-se no máximo duas, e num telemóvel «Descarregar o CSV» ficava cortado
    linhas_botoes = '1 + If(Self.Width < 150 + 8 + 240 + 4, 1, 0) + If(btnEstAbrir.Visible && Self.Width < 150 + 8 + 240 + 8 + 200 + 4, 1, 0)'
    periodo = cartao('conEstPeriodo', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'LayoutGap': '=12',
                                       'Height': '=36 + conEstDatas.Height + 12 + conEstBotoes.Height + 12 + lblEstResumo.Height'}, [
        caixa('conEstDatas', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': f'=If(Self.Width < {duas_datas}, 2 * 76 + 12, 76)', 'LayoutGap': '=12', 'LayoutWrap': '=true'},
              [data('De', 'De', '=Date(Year(Today()), Month(Today()), 1)'), data('Ate', 'Até', '=Today()')], 'Horizontal'),
        caixa('conEstBotoes', {'AlignInContainer': '=AlignInContainer.Stretch', 'FillPortions': '=0', 'Height': f'=({linhas_botoes}) * 52 - 4',
                               'LayoutGap': '=8', 'LayoutWrap': '=true', 'PaddingBottom': '=2', 'PaddingLeft': '=1', 'PaddingRight': '=2', 'PaddingTop': '=2'}, [
            botao('btnEstCalcular', '=If(locAOcupado, "A calcular…", "Calcular")', '=' + EST_CALCULAR, DisplayMode=ocupado, Height='=40', Width='=150'),
            botao('btnEstExportar', '="Exportar para Excel (CSV)"', exportar, 'secundario', DisplayMode=ocupado, Height='=40', Width='=240'),
            botao('btnEstAbrir', '="Descarregar o CSV"', '=Launch(locEstFicheiro & "?download=1")', 'secundario', Height='=40', Visible='=!IsBlank(locEstFicheiro)', Width='=200'),
        ], 'Horizontal'),
        etiqueta('lblEstResumo', resumo, auto=True, FontWeight='=FontWeight.Semibold', Height='=28'),
    ])
    conteudo = caixa('conEstatisticasConteudo', {'FillPortions': '=1', 'LayoutGap': '=16', **margens_conteudo(1000)}, [
        caixa('conEstTitulo', {'FillPortions': '=0', 'Height': '=40 + lblEstSub.Height + 6'}, [
            etiqueta('lblEstTitulo', '="Estatísticas"', FontWeight='=FontWeight.Bold', Height='=40', Size='=evTamTitulo'),
            etiqueta('lblEstSub', '="Reservas pelo dia de início, pedidos e ficheiros pelo dia em que chegaram. A exportação grava um CSV (abre no Excel) na pasta Estatisticas da biblioteca Pedidos."',
                     auto=True, cor='=evTextoSuave', Height='=26', Size='=evTamCorpo'),
        ]),
        periodo,
        kpis,
    ] + pares + [espaco_fim('conEstFim', 8)])
    return ecra_sessao('scrEstatisticas', 'Estatísticas', conteudo, 'locEstFicheiro: "", locEstPeriodo: "", locEstPasso: "dia"', voltar='scrPainel',
                       guarda_extra='gblSessao.perfil <> "Gestor", Navigate(scrPainel, ScreenTransition.None)', ativo='estatisticas', depois=EST_CALCULAR)


# ---------------------------------------------------------------------------------------------------------------------
# YAML com o aspeto do Studio
SIMPLES = re.compile(r'^[^\n]*$')


def valor(v: str, indent: int) -> str:
    if '\n' in v or ': ' in v or ' #' in v or v.endswith(':'):
        pad = ' ' * (indent + 2)
        return '|-\n' + '\n'.join(pad + l if l else '' for l in v.split('\n'))
    return v


def emitir(no, indent=0) -> list[str]:
    out = []
    pad = ' ' * indent
    if isinstance(no, dict):
        for k, v in no.items():
            if isinstance(v, dict):
                out.append(f'{pad}{k}:')
                out += emitir(v, indent + 2)
            elif isinstance(v, list):
                out.append(f'{pad}{k}:')
                for item in v:
                    (nome, corpo), = item.items()
                    out.append(f'{pad}  - {nome}:')
                    out += emitir(corpo, indent + 6)
            else:
                out.append(f'{pad}{k}: {valor(str(v), indent)}')
    return out


def escrever(nome, arvore):
    os.makedirs(SAIDA, exist_ok=True)
    caminho = os.path.join(SAIDA, nome)
    with open(caminho, 'w', encoding='utf-8', newline='\n') as f:
        f.write(CABECALHO + '\n'.join(emitir(arvore)) + '\n')
    return caminho


ECRAS = {
    'App.pa.yaml': app_yaml,
    'scrEntrar.pa.yaml': ecra_entrar,
    'scrCriarConta.pa.yaml': ecra_criar,
    'scrRecuperar.pa.yaml': ecra_recuperar,
    'scrPainel.pa.yaml': ecra_painel,
    'scrUtilizadores.pa.yaml': ecra_utilizadores,
    'scrConta.pa.yaml': ecra_conta,
    'scrRecursos.pa.yaml': ecra_recursos,
    'scrClientes.pa.yaml': ecra_clientes,
    'scrDisponibilidade.pa.yaml': ecra_disponibilidade,
    'scrReservas.pa.yaml': ecra_reservas,
    'scrPedidos.pa.yaml': ecra_pedidos,
    'scrNovoPedido.pa.yaml': ecra_novo_pedido,
    'scrPedidosClientes.pa.yaml': ecra_pedidos_clientes,
    'scrSaidas.pa.yaml': ecra_saidas,
    'scrAlertas.pa.yaml': ecra_alertas,
    'scrEstatisticas.pa.yaml': ecra_estatisticas,
}

def para_pt(formula: str) -> str:
    """Formato do Studio em português: `;` a encadear passa a `;;` e `,` entre argumentos passa a `;` (fora de aspas)."""
    out, aspas = [], False
    for ch in formula:
        if ch == '"':
            aspas = not aspas
        if not aspas and ch == ';':
            out.append(';;')
        elif not aspas and ch == ',':
            out.append(';')
        else:
            out.append(ch)
    return ''.join(out)


def escrever_app_pt():
    """As propriedades do objeto App, para colar na barra de fórmulas (não na Vista de árvore)."""
    p = app_yaml()['App']['Properties']
    texto = (
        '# Objeto App · colar cada bloco na barra de fórmulas da propriedade indicada, a substituir tudo.\n'
        '# Já vem no formato do Studio em português (; entre argumentos e ;; a encadear).\n\n'
        '## Formulas\n' + para_pt(p['Formulas'][1:]) + '\n\n'
        '## OnStart\n' + para_pt(p['OnStart'][1:]) + '\n\n'
        '## StartScreen\n' + p['StartScreen'][1:] + '\n'
    )
    caminho = os.path.join(SAIDA, 'App.pt.txt')
    with open(caminho, 'w', encoding='utf-8', newline='\n') as f:
        f.write(texto)
    # Só a propriedade Formulas, sem cabeçalhos: copia-se o ficheiro inteiro (Ctrl+A) sem risco de levar outros blocos
    with open(os.path.join(SAIDA, 'App.Formulas.pt.txt'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(para_pt(p['Formulas'][1:]) + '\n')
    return caminho


if __name__ == '__main__':
    for nome, f in ECRAS.items():
        print(escrever(nome, f()))
    print(escrever_app_pt())
