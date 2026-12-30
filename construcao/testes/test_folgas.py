"""Folgas do desenho: filas de controlos, contornos e pílulas. Uso: python3 -m pytest -q construcao/testes/test_folgas.py

Visto a 29/12 na app publicada, com o Windows a 125 %: os botões do Painel cortados, os campos sem uma das linhas do contorno
e as pílulas sem contorno nenhum. As capturas a 1366, 900 e 430 não o mostravam, porque a 100 % todas as larguras são inteiras.
Aqui as larguras saem das próprias fórmulas, píxel a píxel, do telemóvel ao computador, sem abrir o Studio.
"""
import functools
import itertools
import math
import os
import random
import re
import subprocess
import sys
import unicodedata

import yaml

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ECRAS = os.path.join(RAIZ, 'app', 'ecras')
TELEMOVEL, COMPUTADOR = 360, 1900  # larguras de ecrã, do telemóvel mais estreito que se considera a um computador largo
CAMPOS = ('Classic/TextInput', 'Classic/DropDown', 'Classic/DatePicker', 'Classic/ComboBox')
# A largura mínima que o Studio dá a um controlo que não a diz (lida no .msapp exportado a 28/12)
MINIMO = {'Gallery': 320, 'GroupContainer': 250, 'Classic/Button': 160, 'Label': 150, 'Classic/Icon': 64}
# Largura das letras na Open Sans Semibold, em milésimos do tamanho. É a mais larga das duas letras que a app mostra (Mac, iPad e
# iPhone): no Windows, a Segoe UI ocupa cerca de 5 % menos.
OPEN_SANS = {**dict.fromkeys('0123456789', 572), **dict(zip('abcdefghijklmnopqrstuvxzíABCEFIPRST ()ãçõóDMOVL', (
    580, 623, 497, 623, 576, 362, 554, 635, 279, 279, 573, 279, 954, 635, 610, 623, 623, 432, 487, 396, 635, 534, 551, 479, 279,
    661, 659, 634, 558, 533, 305, 615, 639, 550, 565, 260, 317, 317, 580, 497, 610, 610, 733, 921, 787, 623, 543))),
    **dict(zip('wyGHJKNQUWXYZ.,:;-–·«»…@/—?!%€&*+º#_', (
        815, 535, 726, 751, 300, 638, 783, 787, 743, 945, 623, 592, 576, 274, 272, 274, 274, 322, 500, 274, 556, 556, 816, 897, 390,
        1000, 455, 275, 864, 572, 739, 548, 572, 381, 646, 425)))}
# Um texto inteiro ocupa 97 % disso na letra normal e 104 % em negrito (medido em oito frases e nomes da app)
PESO = {None: 0.97, '=FontWeight.Semibold': 1, '=FontWeight.Bold': 1.04}
# Um e-mail de 30 letras, medido no Chrome: na Open Sans a 13 pt (a letra do telemóvel) e na Segoe UI a 14 pt (a do Windows)
EMAIL = {'telemóvel': 257.2, 'computador': 264.2}
# O que muda com quem entra ou com a escolha feita: as contas fazem-se com todas as combinações
ESCOLHAS = {'gblSessao.perfil': ('Gestor', 'Funcionário'), 'locTipo': ('Salas', 'Equipamentos'), 'locModo': ('app', 'ficha'), 'drpResRecurso.Selected.Tipo': ('Consumível', 'Sala')}
FIXOS = {'ScreenSize.Small': 1, 'ScreenSize.Medium': 2, 'ScreenSize.Large': 3, 'ScreenSize.ExtraLarge': 4, "'Tipo (Recursos)'.'Consumível'": 'Consumível'}


def setup_module():
    subprocess.run([sys.executable, os.path.join(RAIZ, 'app', 'gerar.py')], check=True, capture_output=True)


# ---------------------------------------------------------------- Power Fx para Python, só o que as larguras e as alturas usam

class SemConta(Exception):
    """A fórmula depende de dados (coleções, alturas de textos) e não se calcula aqui."""


SIMBOLO = re.compile(r'''\s*(?:(?P<num>\d+(?:\.\d+)?)|(?P<txt>"(?:[^"]|"")*")|(?P<nome>(?:\w+|'[^']+')(?:\.(?:\w+|'[^']+'))*)|(?P<op><=|>=|<>|&&|\|\||[-+*/=<>!(),{}:]))''')
OPERADORES = [{'||': 'or'}, {'&&': 'and'}, {'=': '==', '<>': '!=', '<': '<', '>': '>', '<=': '<=', '>=': '>='}, {'+': '+', '-': '-'}, {'*': '*', '/': '/'}]
FUNCOES = {'Max': max, 'Min': min, 'Len': len, 'RoundUp': lambda x, casas: math.ceil(x - 1e-9), 'RoundDown': lambda x, casas: math.floor(x + 1e-9)}


class Tradutor:
    def __init__(self, formula):
        self.simbolos, self.locais, i = [], [], 0
        while i < len(formula.rstrip()):
            m = SIMBOLO.match(formula, i)
            if not m:
                raise SemConta(formula[i:i + 20])
            self.simbolos.append((m.lastgroup, m.group(m.lastgroup)))
            i = m.end()
        self.simbolos.append(('fim', None))
        self.python = self.binario()
        assert self.simbolos[0][0] == 'fim', formula

    def tira(self, esperado=None):
        tipo, x = self.simbolos.pop(0)
        assert esperado is None or x == esperado, (x, esperado)
        return tipo, x

    def binario(self, nivel=0):
        if nivel == len(OPERADORES):
            return self.unario()
        esquerda = self.binario(nivel + 1)
        while self.simbolos[0][0] == 'op' and self.simbolos[0][1] in OPERADORES[nivel]:
            esquerda = f'({esquerda} {OPERADORES[nivel][self.tira()[1]]} {self.binario(nivel + 1)})'
        return esquerda

    def unario(self):
        tipo, x = self.tira()
        if tipo == 'num':
            return x
        if tipo == 'txt':
            return repr(x[1:-1].replace('""', '"'))
        if x == '(':
            dentro = self.binario()
            self.tira(')')
            return f'({dentro})'
        if x in ('-', '!'):
            return f'({"-" if x == "-" else "not "}{self.unario()})'
        if tipo != 'nome':
            raise SemConta(x)
        if self.simbolos[0][1] == '(':
            return self.funcao(x)
        return x.capitalize() if x in ('true', 'false') else x if x in self.locais else f'v[{re.sub(r"^scr.+[.]Size$", "ecra.Size", x)!r}]'

    def funcao(self, nome):
        self.tira('(')
        if nome == 'With':
            self.tira('{')
            nomes, valores = [], []
            while not nomes or self.tira()[1] == ',':
                nomes.append(self.tira()[1])
                self.tira(':')
                valores.append(self.binario())
            self.tira(',')
            self.locais += nomes
            corpo = self.binario()
            self.tira(')')
            self.locais = self.locais[:-len(nomes)]
            return f'(lambda {", ".join(nomes)}: {corpo})({", ".join(valores)})'
        args = [self.binario()]
        while self.tira()[1] == ',':
            args.append(self.binario())
        if nome == 'If':
            fim = args.pop() if len(args) % 2 else 'None'
            for condicao, valor in reversed(list(zip(args[::2], args[1::2]))):
                fim = f'({valor} if {condicao} else {fim})'
            return fim
        if nome not in FUNCOES:
            raise SemConta(nome)
        return f'{nome}({", ".join(args)})'


@functools.lru_cache(None)
def traduz(formula):
    try:
        return eval(f'lambda v: {Tradutor(formula).python}', dict(FUNCOES))
    except SemConta as e:
        return e


def conta(formula, v):
    """Valor de uma fórmula de largura ou de altura, com o que ela lê em v (por exemplo, 'Parent.Width')."""
    f = traduz(formula.lstrip('='))
    if isinstance(f, SemConta):
        raise f
    try:
        return f(v)
    except KeyError as e:
        raise SemConta(e) from None


def test_a_conta_das_formulas_esta_certa():
    # O tradutor também se prova: se contasse mal, os testes a seguir não valiam nada
    assert [conta('=If(Self.Width < 340, 1, Self.Width < 700, 2, 4)', {'Self.Width': w}) for w in (339, 340, 700)] == [1, 2, 4]
    assert conta('=With({c: RoundUp(7 / 2, 0), d: 4}, c * 48 - d)', {}) == 188
    assert conta('=Max(1, Min(4, RoundDown((Self.Width - 2 + 8) / (136 + 8), 0)))', {'Self.Width': 569}) == 3
    assert conta('=2 + 3 * 4 - 10 / 5 - 1', {}) == 11 and conta('=If(!false && 1 <> 2 || false, "a", "b")', {}) == 'a'
    assert conta('=Len("dez letras") * 9', {}) == 90 and conta('=scrEntrar.Size >= ScreenSize.Large', {**FIXOS, 'ecra.Size': 3}) is True


# ---------------------------------------------------------------- os contentores e a largura de cada um

@functools.lru_cache(None)
def contentores(variante='AutoLayout'):
    """Cada contentor com o nome, as propriedades, os filhos [(nome, tipo, propriedades)] e os contentores de fora. Os de esquema
    automático põem os filhos em fila ou em coluna. Os de posição livre (ManualLayout) põem-nos por X e Y: são os pares nome e valor."""
    def anda(no, fora):
        for item in no or []:
            (nome, c), = item.items()
            if not c['Control'].startswith('GroupContainer'):
                continue  # o modelo de uma galeria põe os controlos por X e Y, não por filas
            filhos = [(n, d['Control'], d.get('Properties', {})) for f in c.get('Children', []) for n, d in f.items()]
            if c['Variant'] == variante:
                yield nome, c['Properties'], filhos, fora
            yield from anda(c.get('Children'), fora + ((nome, c['Properties']),))
    todos = []
    for f in sorted(os.listdir(ECRAS)):
        if f.startswith('scr') and f.endswith('.pa.yaml'):
            for ecra in yaml.safe_load(open(os.path.join(ECRAS, f), encoding='utf-8'))['Screens'].values():
                todos += anda(ecra.get('Children'), ())
    return todos


def num(p, chave):
    return conta(p.get(chave, '=0'), {})


def margem(p, lado, w=0):
    return conta(p.get(f'Padding{lado}', '=0'), {'Parent.Width': w})


def margens(p, w=0):
    """O que a largura de um contentor perde para dentro. O contorno não conta (medido na captura de «A minha conta»)."""
    return margem(p, 'Left', w) + margem(p, 'Right', w)


def escolhas(propriedades):
    texto = ' '.join(str(q.get(k, '')) for q in propriedades for k in ('Width', 'Height', 'Visible', 'LayoutDirection'))
    todas = {**{n: x for n, x in ESCOLHAS.items() if n in texto}, **{n: (480, 900) for n in re.findall(r'con\w+Conteudo\.Height', texto)}}
    return [dict(zip(todas, x)) for x in itertools.product(*todas.values())]


@functools.lru_cache(None)
def irmaos(pasta):
    """O que cada contentor tem dentro."""
    return {n: filhos for n, _, filhos, _ in contentores()}


def reparte(p, q):
    """O controlo q enche o que sobra na fila p?"""
    return q.get('FillPortions') == '=1' and p.get('LayoutDirection') == '=LayoutDirection.Horizontal' and p.get('LayoutWrap') != '=true'


def sobra(p, filhos, v):
    """Largura de quem enche uma fila: o que os outros deixam, a dividir pelos que a enchem. Conta-se com tudo o que pode estar à vista."""
    filhos = next(a_vista(filhos, v))[0]
    enchem = [n for n, _, q in filhos if reparte(p, q)]
    outros = [largura(q, v) for n, _, q in filhos if n not in enchem]
    return (v['Self.Width'] - margens(p) - sum(outros) - num(p, 'LayoutGap') * (len(filhos) - 1)) / len(enchem)


def medidas_a_volta(nome, p, filhos, fora, ate=COMPUTADOR, base=None):
    """O que as fórmulas de uma fila podem ler, uma vez por cada largura possível. Parte-se da fila que quebra mais próxima por
    fora (ou da própria, se não houver), com todas as larguras inteiras do telemóvel ao computador. Daí para fora somam-se as
    margens, daí para dentro cada contentor tem a largura que a fórmula dele der. base: a posição do contentor de onde se parte."""
    cadeia = fora + ((nome, p),)
    if base is None:
        base = max((i for i, (_, q) in enumerate(fora) if q.get('LayoutWrap') == '=true'), default=len(fora))
    menor = TELEMOVEL
    for _, q in cadeia[:base]:
        menor -= margens(q, menor)
    para_fora = [(n, margens(q)) for n, q in itertools.takewhile(lambda x: not re.search('[A-Z]', str(x[1].get('PaddingLeft', ''))), reversed(cadeia[:base]))]
    para_dentro = [(n, None if 'Width' not in q or q.get('AlignInContainer') == '=AlignInContainer.Stretch' else q['Width'], pai, irmaos(ECRAS)[f] if reparte(pai, q) else None)
                   for (n, q), (f, pai) in zip(cadeia[base + 1:], cadeia[base:])]
    for escolha in escolhas([q for _, q in cadeia] + [q for _, _, q in filhos]):
        for w in range(int(menor), ate):
            ecra = w + TELEMOVEL - menor
            v = {**FIXOS, **escolha, 'App.Width': ecra, 'ecra.Size': 1 + (ecra > 600) + (ecra > 900) + (ecra > 1200), f'{cadeia[base][0]}.Width': w}
            x = w
            for n, m in para_fora:
                v[f'{n}.Width'] = x = x + m
            for n, formula, pai, fila in para_dentro:
                v['Parent.Width'] = v['Self.Width'] = w
                v[f'{n}.Width'] = w = sobra(pai, fila, v) if fila else w - margens(pai) if formula is None else conta(formula, v)
            v['Parent.Width'] = v['Self.Width'] = w
            yield v


def a_vista(filhos, v):
    """Combinações do que pode estar à vista ao mesmo tempo: o que depende dos dados conta com e sem."""
    talvez, fixo = [], {}
    for n, _, p in filhos:
        try:
            fixo[n] = 'Visible' not in p or conta(p['Visible'], v)
        except SemConta:
            talvez.append(n)
    for sim in itertools.product((True, False), repeat=len(talvez)):
        estado = {**fixo, **dict(zip(talvez, sim))}
        visiveis = [f for f in filhos if estado[f[0]]]
        if visiveis:
            yield visiveis, {f'{n}.Visible': x for n, x in estado.items()}


def largura(p, v):
    """Largura de um controlo. As pílulas medem-se pelo texto: o que está escrito, ou o estado mais comprido que os dados têm. Em A minha
    conta é sempre «Ativa», porque com outro estado não se entra."""
    texto = str(p.get('Text', ''))
    fixo = re.fullmatch(r'="([^"]*)"', texto)
    return conta(p['Width'], {**v, 'Self.Text': fixo.group(1) if fixo else 'Ativa' if "locEu.'Estado da conta'" in texto else 'Em manutenção'})


def minimo(tipo, p, v):
    """A largura abaixo da qual um controlo que estica não encolhe: a que ele diz, ou a do Studio."""
    if 'LayoutMinWidth' in p:
        return conta(p['LayoutMinWidth'], v)
    return next((x for t, x in MINIMO.items() if tipo.startswith(t)), 0)


def linhas(larguras, util, intervalo):
    """Quantos controlos ficam em cada linha e quanto ocupam, pela regra do navegador: o que não cabe passa para baixo."""
    feitas = []
    for x in larguras:
        if feitas and feitas[-1][1] + intervalo + x <= util:
            feitas[-1] = (feitas[-1][0] + 1, feitas[-1][1] + intervalo + x)
        else:
            feitas.append((1, x))
    return feitas


# ---------------------------------------------------------------- os testes

def test_filas_que_quebram_cabem_na_altura_em_todas_as_larguras():
    """O Power Apps arredonda a largura que dá às fórmulas (1184,8 lê-se 1185). Se os filhos somarem a largura toda, falta uma
    fração de píxel, o último passa para a linha de baixo e a altura, calculada para uma linha, corta-o. Um píxel de folga chega."""
    vistas, cortadas = 0, {}
    for nome, p, filhos, fora in contentores():
        if p.get('LayoutWrap') != '=true':
            continue
        vistas += 1
        intervalo = num(p, 'LayoutGap')
        # em baixo, a margem ou a metade de fora do contorno, a que for maior
        em_pe = margem(p, 'Top') + max([margem(p, 'Bottom')] + [contorno(t, q) / 2 for _, t, q in filhos])
        for v in medidas_a_volta(nome, p, filhos, fora):
            util = v['Self.Width'] - margens(p)
            for visiveis, estado in a_vista(filhos, v):
                if nome == 'conUtilAcoes' and len(visiveis) > 2:
                    continue  # uma conta tem um só estado, e cada estado mostra no máximo dois botões
                v2 = {**v, **estado}
                larguras = [largura(q, v2) for _, _, q in visiveis]
                apertada = linhas(larguras, util - 0.5, intervalo)  # o que o arredondamento pode esconder
                try:
                    v2['Parent.Height'] = altura = conta(p['Height'], v2)
                    alturas = [conta(q['Height'], {**v2, 'Self.Width': x}) for (_, _, q), x in zip(visiveis, larguras)]
                    precisa, i = em_pe + intervalo * (len(apertada) - 1), 0
                    for quantos, _ in apertada:
                        precisa, i = precisa + max(alturas[i:i + quantos]), i + quantos
                    corta = precisa > altura
                except SemConta as e:  # altura que vem dos dados ou das linhas de um texto: basta que a fração não mude as quebras
                    assert not re.search(r"'(loc|gbl|drp)", str(e)), f'{nome}: falta {e} nas ESCOLHAS, e a altura ficava por ver'
                    corta = [n for n, _ in apertada] != [n for n, _ in linhas(larguras, util, intervalo)] or max(x for _, x in apertada) > util - 0.5
                if corta:
                    cortadas.setdefault(nome, set()).add(int(v['Self.Width']))
    assert vistas >= 30, vistas
    assert not cortadas, {n: f'{len(x)} larguras, de {min(x)} a {max(x)}' for n, x in cortadas.items()}


def test_filas_que_nao_quebram_cabem_na_largura():
    """O que não cabe numa fila sem quebra sai pela direita e fica cortado. De cada filho conta-se a largura, ou o mínimo quando
    ele estica. Inclui as filas que passam a coluna abaixo de uma largura: no limite, os dois botões têm de caber lado a lado."""
    vistas, cortadas = 0, {}
    for nome, p, filhos, fora in contentores():
        if p.get('LayoutWrap') == '=true' or not filhos or p.get('LayoutDirection') == '=LayoutDirection.Vertical':
            continue
        vistas += 1
        muda = re.fullmatch(r'=If\((.+), LayoutDirection\.Vertical, LayoutDirection\.Horizontal\)', p['LayoutDirection'])
        assert muda or p['LayoutDirection'] == '=LayoutDirection.Horizontal', (nome, p['LayoutDirection'])
        for v in medidas_a_volta(nome, p, filhos, fora, ate=1000):  # daí para cima só sobra espaço
            if muda and conta(muda.group(1), v) or not any(a_vista([(nome, '', p)], v)):
                continue
            for visiveis, estado in a_vista(filhos, v):
                v2 = {**v, **estado}
                minimos = [minimo(t, q, v2) if q.get('FillPortions', '=0') != '=0' else largura(q, v2) for _, t, q in visiveis]
                sai = sum(minimos) + num(p, 'LayoutGap') * (len(minimos) - 1) + margens(p) - v['Self.Width']
                if sai > 0:
                    cortadas.setdefault(nome, {})[int(v['Self.Width'])] = sai
    assert vistas >= 110, vistas
    assert not cortadas, {n: f'{len(x)} larguras, de {min(x)} a {max(x)}, até {max(x.values()):g} px' for n, x in cortadas.items()}


def test_o_que_estica_numa_coluna_cabe_na_largura():
    """Visto a 30/12 na app publicada, a 360 e a 375 px: as listas acabavam para lá da caixa de pesquisa e o cartão cortava-lhes o
    contorno do lado direito. Uma galeria sem largura mínima escrita fica com os 320 px do Studio, e num telemóvel a coluna tem
    menos do que isso."""
    vistas, cortadas = 0, {}
    for nome, p, filhos, fora in contentores():
        esticam = [(n, t, q) for n, t, q in filhos if estica(p, t, q) and not so_texto(t, q)]
        if p.get('LayoutDirection') != '=LayoutDirection.Vertical' or not esticam:
            continue
        vistas += 1
        for v in medidas_a_volta(nome, p, filhos, fora, ate=700):  # daí para cima todas as colunas têm mais de 320
            if not any(a_vista([(nome, '', p)], v)):
                continue
            for n, t, q in esticam:
                sai = minimo(t, q, v) + margens(p) - v['Self.Width']
                if sai > 0 and any(a_vista([(n, t, q)], v)):
                    cortadas.setdefault(n, {})[int(v.get('App.Width', 0))] = sai
    assert vistas >= 100, vistas
    assert not cortadas, {n: f'ecrãs de {min(x)} a {max(x)}, até {max(x.values()):g} px' for n, x in cortadas.items()}


def test_separadores_com_o_texto_numa_linha():
    """Visto a 30/12 na app publicada, a 125 % e com 1024 px de largura: «Confirmadas» partia-se em duas linhas num botão de 100 px,
    com 93 de texto. Com 103 já cabia, por isso o botão tem de ter mais 10 px do que o texto."""
    vistas, partidos = 0, {}
    for nome, p, filhos, fora in contentores():
        if not nome.endswith('Separadores'):
            continue
        vistas += 1
        textos = {n: re.match('="([^"]*)"', q['Text']).group(1) + ('99)' if '&' in q['Text'] else '') for n, _, q in filhos}
        medidos = {n: sum(OPEN_SANS[c] for c in x) / 1000 * 4 / 3 for n, x in textos.items()}  # px por cada ponto da letra
        for v in medidas_a_volta(nome, p, filhos, fora):
            for n, _, q in filhos:
                falta = medidos[n] * (11 if v['App.Width'] <= 600 else 12) + 10 - conta(q['Width'], v)  # evTamMeta
                if falta > 0:
                    partidos.setdefault(textos[n], {})[v['App.Width']] = falta
    assert vistas == 9, vistas
    assert not partidos, {n: f'{len(x)} ecrãs, de {min(x)} a {max(x)}, até {max(x.values()):.1f} px' for n, x in partidos.items()}


def test_o_menu_lateral_cabe_em_janelas_baixas():
    """O menu tem alturas fixas e uma galeria que enche o que sobra. Sem altura mínima escrita, ela fica com os 287 px que o Studio
    dá (lido no .msapp de 28/12): o menu precisa de 538, e numa janela mais baixa (um portátil Full HD com o Windows a 150 %) o botão
    Sair sai pelo fundo.
    Com o telemóvel mais largo deitado (932 x 430) também aparece o menu lateral, e o botão tem de lá estar."""
    menus = {nome: (p, filhos) for nome, p, filhos, _ in contentores() if nome.startswith('conNav') and p.get('Width') == '=256'}
    assert len(menus) == 13, sorted(menus)
    for nome, (p, filhos) in menus.items():
        alturas = [num(q, 'Height') if q.get('FillPortions', '=0') == '=0' else num(q, 'LayoutMinHeight') if 'LayoutMinHeight' in q else 287 for _, _, q in filhos]
        precisa = margem(p, 'Top') + sum(alturas) + num(p, 'LayoutGap') * (len(filhos) - 1) + margem(p, 'Bottom')
        assert precisa <= 340, (nome, precisa)


def test_o_fim_do_que_desliza_nao_encosta_a_borda():
    """Visto a 30/12 na app publicada: num contentor que desliza, o Power Apps não desenha a margem de baixo (PaddingBottom). O último
    botão encostava à borda do cartão, e o último cartão ao fundo da janela. A margem tem de vir de outro sítio: do cartão que fica à
    volta de quem desliza, de um espaço no fim da página (con…Fim) ou da própria galeria, no caso do Painel."""
    vistas, encostados = 0, []
    for nome, p, filhos, fora in contentores():
        if p.get('LayoutOverflowY') != '=LayoutOverflow.Scroll':
            continue
        vistas += 1
        (n, tipo, q), (_, pai) = filhos[-1], fora[-1]
        if nome == 'conPainelConteudo':  # 8 de margem da galeria e 16 dentro do mosaico (24 medidos na app)
            assert n == 'galPainelMosaicos' and num(q, 'TemplatePadding') == 8, n
        elif nome.endswith('Corpo'):  # o cartão branco à volta, que não desliza
            if 'LayoutOverflowY' in pai or margem(pai, 'Bottom') < 16 or margem(pai, 'Top') < 16:
                encostados.append(nome)
        elif not n.endswith('Fim'):
            encostados.append(nome)
        elif 'Visible' not in q:
            if num(q, 'Height') + num(p, 'LayoutGap') != margem(p, 'Top'):  # a mesma margem em baixo e em cima
                encostados.append(nome)
        else:  # nos ecrãs de dois painéis só há espaço no fim quando os cartões vão até ao fundo ou passam dele
            (n_p, _, paineis), cartoes = filhos[0], next(f for n2, _, f, _ in contentores() if n2 == filhos[0][0])
            v = {**{f'{n2}.Visible': True for _, _, f, _ in contentores() for n2, _, _ in f}, **{x: 41 for _, _, c in cartoes for x in re.findall(r'\w+\.Height', c['Height'])}}
            for altura in range(300, 1400, 10):
                for w in range(330, 1600, 5):
                    v.update({f'{nome}.Width': w, f'{nome}.Height': altura})
                    for n2, _, c in cartoes:
                        v[f'{n2}.Height'] = conta(c['Height'], v)
                    v[f'{n_p}.Height'] = conta(paineis['Height'], v)
                    antes, onde = margem(p, 'Top') + v[f'{n_p}.Height'], (nome, w, altura)
                    if not conta(q['Visible'], v):
                        assert antes <= altura - 16, onde
                        continue
                    assert conta(q['Height'], v) >= 16, onde
                    # Com a barra de deslocamento à vista há menos 15 px, os textos ocupam mais linhas e os cartões crescem. Se a barra
                    # aparecesse e desaparecesse conforme essa altura, o desenho podia não assentar (visto na simulação a 30/12, em
                    # janelas de 390 a 600 px com nada escolhido). Por isso, com espaço no fim, a página desliza sempre
                    assert antes + conta(q['Height'], v) >= altura + 1, onde
    assert vistas >= 25, vistas
    assert not encostados, encostados


def test_os_cartoes_empilhados_tem_a_altura_do_que_levam():
    """Visto a 30/12 na app publicada, no telemóvel: os cartões de detalhe tinham uma altura fixa. Com mais dados do que isso, o fim
    deles (o botão que envia, as observações de um pedido) ficava numa segunda barra de deslocamento, dentro da página que já desliza,
    e parecia cortado. Com menos, sobravam centenas de píxeis em branco. A altura tem de ser a soma do que está à vista, com os textos
    nas linhas que ocuparem e 1 px por texto, para o arredondamento da altura não fazer aparecer a barra. Lado a lado não muda nada:
    os dois cartões têm a mesma altura."""
    vistos, sorte = [], random.Random(30)
    corpos = {nome: (p, filhos) for nome, p, filhos, _ in contentores() if nome.endswith('Corpo')}
    for nome, p, cartoes, fora in contentores():
        if not nome.endswith('Paineis'):
            continue
        conteudo, (lista, detalhe) = fora[-1][0], cartoes
        for _ in range(60):
            v, precisa = {}, {}
            for n, _, c in cartoes:
                corpo, filhos = corpos.get(f'{n}Corpo', (None, []))
                mostra = {cond: sorte.random() < 0.5 for cond in {q['Visible'] for _, _, q in filhos if 'Visible' in q}}
                visiveis = [f for f in filhos if 'Visible' not in f[2] or mostra[f[2]['Visible']]]
                for x, _, q in filhos:
                    v[f'{x}.Visible'] = 'Visible' not in q or mostra[q['Visible']]
                    try:
                        v[f'{x}.Height'] = num(q, 'Height') if 'AutoHeight' not in q else sorte.randint(20, 120)
                    except SemConta:  # a altura depende da largura, dos dados ou do texto: qualquer uma
                        v[f'{x}.Height'] = sorte.randint(20, 400)
                if corpo:
                    vistos.append(n)
                    textos = len([1 for _, _, q in visiveis if q.get('AutoHeight') == '=true'])
                    precisa[n] = 16 + sum(v[f'{x}.Height'] for x, _, _ in visiveis) + num(corpo, 'LayoutGap') * (len(visiveis) - 1) + 16 + textos
            for largura_c, altura_c in ((390, 700), (1200, 480), (1200, 900)):  # telemóvel, janela baixa e janela alta
                v.update({f'{conteudo}.Width': largura_c, f'{conteudo}.Height': altura_c})
                a, b = (v.setdefault(f'{n}.Height', None) or v.update({f'{n}.Height': conta(c['Height'], v)}) or v[f'{n}.Height'] for n, _, c in cartoes)
                if largura_c == 390:
                    assert {n: v[f'{n}.Height'] for n in precisa} == precisa, nome
                    assert conta(p['Height'], v) == a + 16 + b + 2, nome
                else:
                    assert a == b == conta(p['Height'], v) - 2, (nome, altura_c, a, b)
                    assert altura_c == 480 or a == 900 - 34, (nome, a)
                for n, _, _ in cartoes:
                    v[f'{n}.Height'] = None
    assert len(set(vistos)) == 10, sorted(set(vistos))


def test_cada_dado_com_o_nome_e_o_valor_inteiros():
    """Visto a 30/12 na app publicada. No telemóvel, o nome do dado levava 140 dos 286 px da coluna e um e-mail partia-se a meio, porque
    não cabia no que sobrava. No computador era o nome que se partia («Sala ou equipamento»), com centenas de píxeis livres ao lado.
    Numa coluna estreita o nome fica por cima e o valor tem a largura toda. Numa coluna larga ficam lado a lado, e a disposição não
    muda de um registo para outro só porque apareceu uma barra de deslocamento."""
    vistos, formas = 0, {}
    for nome, p, filhos, fora in contentores('ManualLayout'):
        vistos += 1
        # A largura vem do cartão, e não de quem desliza dentro dele. A barra de deslocamento tira 15 px a quem desliza: se a quebra dos
        # textos mudasse com ela, a altura também mudava, e o desenho podia não assentar (simulação de 30/12). A barra cabe na margem direita
        (cartao, _), (_, corpo) = fora[-2:]
        assert corpo['LayoutOverflowY'] == '=LayoutOverflow.Scroll' and margem(corpo, 'Right') >= 17, nome
        assert p['AlignInContainer'] == '=AlignInContainer.Start' and p['Width'] == f'={cartao}.Width - {margens(corpo)}', nome
        (r, _, q), (x, _, s) = filhos
        curto = lambda d: {k: str(f).replace(f'{r}.', 'nome.').replace(f'{x}.', 'valor.') for k, f in d.items() if k in ('Height', 'Width', 'X', 'Y', 'PaddingLeft', 'PaddingRight')}
        nomes = max((sum(OPEN_SANS[c] for c in t) / 1000 * 4 / 3 for t in re.findall('"([^"]+)"', q['Text'])))
        chave = (fora[-1][0], *(tuple(curto(d).items()) for d in (p, q, s)))  # os pares do mesmo cartão são todos iguais: basta o nome mais comprido
        if chave not in formas or formas[chave][0] < nomes:
            formas[chave] = nomes, (nome, p, filhos, fora), [curto(d) for d in (p, q, s)]
    assert vistos >= 70 and len(formas) >= 7, (vistos, len(formas))
    for letras, (nome, p, filhos, fora), (dp, dq, ds) in formas.values():
        lados = [sum(conta(d.get(f'Padding{lado}', '=5'), {}) for lado in ('Left', 'Right')) for d in (dq, ds)]
        for v in medidas_a_volta(nome, p, filhos, fora):
            w, telemovel, onde = v['Self.Width'], v['App.Width'] <= 600, (nome, v['App.Width'], v['Self.Width'])
            v['nome.Width'] = largura_n = conta(dq['Width'], v)
            for v['nome.Height'], v['valor.Height'] in ((28, 28), (22, 71), (50, 28)):
                x, y, largura_v = conta(ds['X'], v), conta(ds['Y'], v), conta(ds['Width'], v)
                assert largura_n <= w and x + largura_v <= w, onde
                if y:  # o nome por cima: nenhum tapa o outro, e o valor tem a largura toda
                    assert y >= v['nome.Height'] and x == 0 and largura_v == w and conta(dp['Height'], v) == y + v['valor.Height'], onde
                else:
                    assert x >= largura_n and conta(dp['Height'], v) == max(v['nome.Height'], v['valor.Height']), onde
            if telemovel or not y:
                assert largura_v >= EMAIL['telemóvel' if telemovel else 'computador'] + lados[1], onde
            if 439 <= w <= 447 and not telemovel:  # o que sobra numa janela de 1280 px, com e sem a barra de deslocamento da página
                assert not y, onde
            if y or w >= 470:
                assert largura_n >= letras * (11 if telemovel else 12) + lados[0], onde  # evTamMeta


def comprimento(texto):
    """Quantos emes mede um texto na Open Sans Semibold. O acento não muda a largura da letra."""
    return sum(OPEN_SANS[c if c in OPEN_SANS else unicodedata.normalize('NFD', c)[0]] for c in texto) / 1000


PERFIS = ('Gestor', 'Funcionário', 'Cliente')
PESSOAS = ('Filipe Funcionário', 'Glória Gestora', 'Clara Cliente', 'Maximiliano Vasconcelos', 'Maria Fernandes Monteiro', 'Inês Rodrigues')


def exemplos():
    """Os nomes e os e-mails dos dados de exemplo, que são os que os títulos e as fichas mostram."""
    guiao = open(os.path.join(RAIZ, 'dataverse', '05_dados_exemplo.js'), encoding='utf-8').read()
    return re.findall(r"\['([^']{4,})', '(?:INT-|\d{9}|disponivel|manutencao)", guiao), re.findall(r"'([\w.-]+@[\w.-]+)'", guiao)


@functools.lru_cache(None)
def linhas_do_texto(texto, util, letra):
    """Linhas que um texto ocupa. O navegador muda de linha nos espaços e depois dos hífenes, e parte a meio a palavra que não cabe
    sozinha. letra: os píxeis que um eme mede, já com o peso. O 1 % a mais é o erro da conta das letras, quase sempre por excesso."""
    feitas, x, util = 1, 0, util * 1.01
    for pedaco in re.findall(r'\S+?-(?=\w)|\S+\s*', texto):
        sem, com = comprimento(pedaco.rstrip()) * letra, comprimento(pedaco) * letra
        if x and x + sem > util:
            feitas, x = feitas + 1, 0
        if sem > util:
            feitas, com = feitas + math.ceil(sem / util) - 1, sem % util
        x += com
    return feitas


def fora_da_etiqueta(texto, linhas, pixeis, altura, alinha):
    """Quantos píxeis da última linha ficam de fora, ou da primeira, se o texto assenta em baixo. Cada linha mede 1,2 da letra (medido no
    iPhone a 30/12), e o traço de um «p» desce até 1,23. alinha: o texto fica a 5 px do topo, a 5 px do fundo ou ao meio."""
    linhas_todas = 1.2 * linhas * pixeis
    if alinha == '=VerticalAlign.Bottom':
        return linhas_todas + 5 - altura
    fundo = 1.23 if re.search('[gjpqyçQ,;()]', texto) else 1.01
    topo = 5 if alinha == '=VerticalAlign.Top' else (altura - linhas_todas) / 2
    return topo + linhas_todas + (fundo - 1.2) * pixeis - altura


def etiquetas_de_altura_calculada():
    """Cada etiqueta sem altura automática que ocupa a largura de uma coluna, ou o que sobra numa fila, com essa largura em cada ecrã:
    (nome, propriedades, {(largura do ecrã, largura da etiqueta)}). Nas filas conta-se com tudo o que pode estar à vista. Nenhuma fica
    com menos do que o mínimo dela (150, se não disser outro). O menu lateral tem uma largura fixa e fica de fora."""
    for nome, p, filhos, fora in contentores():
        if nome.startswith('conNav'):
            continue
        coluna = p.get('LayoutDirection') == '=LayoutDirection.Vertical'
        etiquetas = [(n, q) for n, t, q in filhos if t.startswith('Label') and 'AutoHeight' not in q and q.get('Width') != '=1'
                     and (estica(p, t, q) if coluna else reparte(p, q))]
        if not etiquetas:
            continue
        # um cartão de largura limitada (Entrar, Pedir acesso, Recuperar) conta a partir da página que o tem
        base = next((i - 1 for i, (_, q) in enumerate(fora) if str(q.get('Width')).startswith('=Min(')), None)
        medidas = {n: set() for n, _ in etiquetas}
        for v in medidas_a_volta(nome, p, filhos, fora, base=base):
            if not any(a_vista([(nome, '', p)], v)):  # a barra do topo só existe no computador
                continue
            w = v['Self.Width'] - margens(p) if coluna else sobra(p, filhos, v)
            for n, q in etiquetas:
                medidas[n].add((v['App.Width'], max(w, minimo('Label', q, v))))
        for n, q in etiquetas:
            yield n, q, medidas[n]


def test_os_textos_de_altura_calculada_cabem_na_altura():
    """A altura destas etiquetas é uma conta (letras a dividir pela largura) ou um número. Com uma linha a menos, a última palavra não se
    vê. Visto a 30/12 na simulação: com o iPhone deitado, o título «Departamento de Marketing» em Clientes e o e-mail de uma conta. E em
    todas as larguras, o título «Conta bloqueada por 5 tentativas falhadas» do ecrã Entrar."""
    nomes, emails = exemplos()
    vistas, cortadas = 0, {}
    for n, q, medidas in etiquetas_de_altura_calculada():
        texto = str(q['Text'])
        amostras = [t for t in re.findall('"([^"]*)"', re.sub(r'\[[^]]*\]|(?<=.)=\s*"[^"]*"', '', texto)) if t.strip()]  # sem os que só servem para comparar
        amostras += PESSOAS if texto == '=gblSessao.nome' else emails if "'E-mail'" in texto else nomes if '.Nome' in texto else ()
        amostras += PERFIS if re.search(r'(^=|, )gblSessao\.perfil(\)|$)', texto) else ()
        vistas += 1
        for ecra, w in medidas:
            pequeno = ecra <= 600
            v = {'Self.Width': w, 'App.Width': ecra, 'evTamMeta': 12 - pequeno, 'evTamCorpo': 14 - pequeno, 'evTamSeccao': 16 - pequeno,
                 'evTamTitulo': 22 if pequeno else 24 if ecra < 1200 else 26}
            for t in amostras:
                try:
                    v['gblSessao.perfil'] = t if t in PERFIS else 'Gestor'
                    v['Self.Size'] = conta(q.get('Size', '=13'), v)
                    altura = conta(q['Height'], {**v, 'Self.Text': t})
                except SemConta:
                    continue
                pixeis = v['Self.Size'] * 4 / 3
                letra = pixeis * PESO[q.get('FontWeight')]
                util = w - margem(q, 'Left') - margem(q, 'Right') - 10
                numa_linha = q.get('Wrap') == '=false'
                feitas = 1 if numa_linha else linhas_do_texto(t, util, letra)
                falta = fora_da_etiqueta(t, feitas, pixeis, altura, q.get('VerticalAlign'))
                if numa_linha and 'Tooltip' not in q:
                    falta = max(falta, comprimento(t) * letra - util - 5)  # o texto pode ocupar a margem da direita
                if falta > 1.5:
                    cortadas.setdefault((n, t), []).append(ecra)
    assert vistas >= 180, vistas
    assert not cortadas, {x: f'{len(e)} ecrãs, de {min(e)} a {max(e)}' for x, e in cortadas.items()}


SO_NUMEROS = r'lblEst\w+N|lblSaiLSobraRot'  # contas curtas, feitas para caber: «12 · 34%» e «de 120 sobraram»


def test_o_texto_que_nao_cabe_numa_linha_ve_se_inteiro():
    """Pedido de 30/12: nas listas, o que não cabe numa linha acaba em reticências. No computador o texto inteiro aparece ao passar o
    rato (Tooltip). Num telemóvel não há rato: numa lista que abre um detalhe basta tocar na linha, nas outras o toque no texto
    mostra-o na faixa das mensagens. Só quando o texto não cabe, senão qualquer toque abria a faixa."""
    vistos, maus = {True: 0, False: 0}, []
    nao_cabe = 'Len(Self.Text) * 11 > Self.Width - 10'
    for f in sorted(os.listdir(ECRAS)):
        for lista, abre, n, p in linhas_das_listas(f) if f.startswith('scr') else ():
            if p.get('Wrap') != '=false' or re.fullmatch(SO_NUMEROS, n):
                continue
            vistos[abre] += 1
            toque = '=Select(Parent)' if abre else f'=If({nao_cabe}, UpdateContext({{locMsgTipo: "texto", locMsgTempo: true, locMsg: Self.Text}}))'
            if p.get('Tooltip') != f'=If({nao_cabe}, Self.Text)' or p.get('OnSelect') != toque:
                maus.append(n)
    assert vistos[True] >= 24 and vistos[False] >= 17, vistos
    assert not maus, maus


def linhas_das_listas(ficheiro):
    """As etiquetas que estão no modelo de cada galeria, e se tocar numa linha dessa galeria abre alguma coisa."""
    def anda(no, galeria=None):
        for item in no or []:
            (nome, c), = item.items()
            if galeria and c['Control'].startswith('Label'):
                yield *galeria, nome, c['Properties']
            yield from anda(c.get('Children'), (nome, 'OnSelect' in c['Properties']) if c['Control'].startswith('Gallery') else galeria)
    for ecra in yaml.safe_load(open(os.path.join(ECRAS, ficheiro), encoding='utf-8'))['Screens'].values():
        yield from anda(ecra.get('Children'))


def so_texto(tipo, q):
    """Uma etiqueta não tem caixa à vista: com o texto curto ou numa linha só, passar da coluna não corta nada que se veja."""
    return tipo.startswith('Label') and (q.get('Wrap') == '=false' or re.fullmatch('="[^"]{1,12}"', q.get('Text', '')))


def estica(p, tipo, q):
    alinha = q.get('AlignInContainer', '=AlignInContainer.SetByContainer').split('.')[-1]
    if alinha == 'SetByContainer':  # um contentor sem alinhamento estica (visto a 28/12), os outros seguem o contentor de fora
        return tipo.startswith('GroupContainer') or p.get('LayoutAlignItems') == '=LayoutAlignItems.Stretch'
    return alinha == 'Stretch'


def contorno(tipo, p):
    """Espessura do contorno que se desenha. Os campos têm 2 por omissão. Em DisplayMode.View o botão não o desenha."""
    if p.get('BorderColor') in ('=Color.Transparent', '=RGBA(0, 0, 0, 0)') or p.get('DisplayMode') == '=DisplayMode.View':
        return 0
    return num(p, 'BorderThickness') if 'BorderThickness' in p else 2 if tipo.startswith(CAMPOS) else 0


def test_contornos_com_espaco_para_a_metade_de_fora():
    """O Power Apps desenha o contorno centrado na aresta: metade fica fora da caixa do controlo, e o contentor corta o que passa
    dele. Um campo encostado ao contentor ficava sem uma das linhas (visto a 29/12 nos campos de palavra-passe). Vê-se cada lado
    em que o controlo encosta, e em baixo o que sobra quando a altura do contentor é um número."""
    encostados = {}
    for nome, p, filhos, _ in contentores():
        coluna, quebra = p.get('LayoutDirection') == '=LayoutDirection.Vertical', p.get('LayoutWrap') == '=true'
        ao_centro = 'Center' in p.get('LayoutJustifyContent', '')
        for i, (n, tipo, q) in enumerate(filhos):
            metade = contorno(tipo, q) / 2
            if not metade:
                continue
            alinha = q.get('AlignInContainer', '=AlignInContainer.Stretch' if tipo.startswith('GroupContainer') else '=AlignInContainer.Start').split('.')[-1]
            encosta = {'Top', 'Left'} if quebra else set()  # qualquer um pode começar uma linha
            if alinha == 'Stretch':
                encosta |= {'Left', 'Right'} if coluna else {'Top', 'Bottom'}
            elif coluna and alinha == 'Start':
                encosta.add('Left')
            if not ao_centro and all('Visible' in f[2] for f in filhos[:i]):
                encosta.add('Top' if coluna else 'Left')  # é o primeiro, ou pode ficar em primeiro
            lados = {x for x in encosta if margem(p, x) < metade}
            try:
                altura = num(p, 'Height')
                usado = sum(num(f[2], 'Height') for f in filhos) + num(p, 'LayoutGap') * (len(filhos) - 1) if coluna else num(q, 'Height')
                if altura and alinha != 'Stretch' * (not coluna) and (i == len(filhos) - 1 or not coluna) and altura - margem(p, 'Top') - usado < metade:
                    lados.add('Bottom')
            except SemConta:
                pass
            if lados:
                encostados[n] = (nome, sorted(lados))
    assert not encostados, f'{len(encostados)}: ' + ', '.join(f'{n} em {c} ({"/".join(x)})' for n, (c, x) in encostados.items())


def test_o_contorno_da_direita_cabe_em_todas_as_larguras():
    """Numa fila, o último de cada linha pode encostar à direita, e o contentor tapa-lhe a metade de fora do contorno. Visto a 30/12 em
    Utilizadores, com o iPhone deitado (710 px): os dois botões enchiam a fila ao píxel, e o da direita ficava com o contorno a meio."""
    vistas, cortadas = 0, {}
    for nome, p, filhos, fora in contentores():
        if p.get('LayoutDirection') == '=LayoutDirection.Vertical' or p.get('LayoutDirection') is None or not any(contorno(t, q) for _, t, q in filhos):
            continue
        vistas += 1
        quebra, intervalo = p.get('LayoutWrap') == '=true', num(p, 'LayoutGap')
        muda = re.fullmatch(r'=If\((.+), LayoutDirection\.Vertical, LayoutDirection\.Horizontal\)', p['LayoutDirection'])
        for v in medidas_a_volta(nome, p, filhos, fora):
            if muda and conta(muda.group(1), v) or not any(a_vista([(nome, '', p)], v)):
                continue
            util = v['Self.Width'] - margens(p)
            for visiveis, estado in a_vista(filhos, v):
                if nome == 'conUtilAcoes' and len(visiveis) > 2:
                    continue  # uma conta tem um só estado, e cada estado mostra no máximo dois botões
                v2 = {**v, **estado}
                enche = any(q.get('FillPortions', '=0') != '=0' for _, _, q in visiveis)
                larguras = [0 if q.get('FillPortions', '=0') != '=0' else largura(q, v2) for _, _, q in visiveis]
                i = 0
                for quantos, usado in linhas(larguras, util, intervalo) if quebra else [(len(visiveis), util if enche else sum(larguras) + intervalo * (len(larguras) - 1))]:
                    i += quantos
                    _, tipo, q = visiveis[i - 1]
                    if util - usado + margem(p, 'Right') < contorno(tipo, q) / 2:
                        cortadas.setdefault((nome, visiveis[i - 1][0]), set()).add(v['App.Width'])
    assert vistas >= 40, vistas
    assert not cortadas, {n: f'{len(x)} ecrãs, de {min(x)} a {max(x)}' for n, x in cortadas.items()}


def test_pilulas_mostram_o_contorno():
    """Em DisplayMode.View o Power Apps não desenha o contorno do botão: as pílulas e os cartões da Disponibilidade nunca o
    mostraram (visto a 29/12, e nas capturas de 28/12). Em Disabled desenha, com a DisabledBorderColor, e continua sem clique nem
    paragem no teclado. As cores de Disabled têm de ser as normais, senão a pílula ficava desmaiada."""
    vistas = 0
    for nome, tipo, p in ((n, t, q) for f in sorted(os.listdir(ECRAS)) if f.startswith('scr') for n, t, q in todos_os_controlos(f)):
        if not tipo.startswith('Classic/Button') or num(p, 'BorderThickness') == 0:
            continue
        assert p.get('DisplayMode') != '=DisplayMode.View', nome
        if p.get('DisplayMode') == '=DisplayMode.Disabled':
            vistas += 1
            for cor in ('Color', 'Fill', 'BorderColor'):
                assert p.get(f'Disabled{cor}') == p.get(cor), (nome, cor)
    assert vistas >= 40, vistas


def todos_os_controlos(ficheiro):
    def anda(no):
        for item in no or []:
            (nome, c), = item.items()
            yield nome, c['Control'], c.get('Properties', {})
            yield from anda(c.get('Children'))
    for ecra in yaml.safe_load(open(os.path.join(ECRAS, ficheiro), encoding='utf-8'))['Screens'].values():
        yield from anda(ecra.get('Children'))
