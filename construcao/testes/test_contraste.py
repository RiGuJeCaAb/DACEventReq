"""Contraste de todos os textos e ícones dos 16 ecrãs publicados (src/app), RNF08.

Uso: python3 -m pytest -q construcao/testes/test_contraste.py
     python3 construcao/testes/test_contraste.py      mostra a tabela dos pares, do mais baixo para o mais alto

Para cada controlo lê a cor do texto e a do que está por trás (o próprio controlo, o contentor, a linha da galeria ou o ecrã),
nos estados normal, com o rato por cima e carregado. Contam também as setas das listas, os ícones dos calendários e o texto
desenhado nos gráficos. Quando as duas cores dependem da mesma condição, só contam as combinações que podem acontecer: um
filtro escolhido tem texto branco sobre verde, nunca branco sobre branco. As áreas da app estão todas prontas, por isso as
cores do «em breve» não aparecem (o teste confirma que nenhuma ficou por acabar).
Fica de fora o que a app não pinta: o texto de ajuda dos campos, a caixa de anexos e o botão «Ler QR» são do Power Apps, tal
como as cores que uma propriedade ausente recebe por omissão.
Também ficam de fora os botões desativados, que a WCAG 2.2 dispensa (critério 1.4.3).
"""
import collections
import glob
import os
import re

import yaml

APP = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'app')
MINIMO = {'texto': 4.5, 'ícone': 3.0}
BRANCO = [((), (255, 255, 255, 1.0), 'branco')]


def cor(e):
    """Cor RGBA de uma expressão simples, ou None."""
    if e in ('Color.White', 'Color.Transparent'):
        return (255, 255, 255, 1.0) if e == 'Color.White' else (0, 0, 0, 0.0)
    m = re.fullmatch(r'ColorValue\("#(\w\w)(\w\w)(\w\w)"\)', e)
    if m:
        return tuple(int(x, 16) for x in m.groups()) + (1.0,)
    m = re.fullmatch(r'RGBA\((\d+), (\d+), (\d+), (\d+)/100\)', e)
    return tuple(int(x) for x in m.groups()[:3]) + (int(m[4]) / 100,) if m else None


def cores_com_nome():
    formulas = yaml.safe_load(open(os.path.join(APP, 'App.pa.yaml'), encoding='utf-8'))['App']['Properties']['Formulas']
    return {m[1]: cor(m[2].strip()) for m in re.finditer(r'(ev\w+)\s*=\s*([^;]+);', formulas) if cor(m[2].strip())}


NOMES = cores_com_nome()


def argumentos(s):
    out, nivel, inicio, aspas = [], 0, 0, None
    for i, ch in enumerate(s):
        if aspas:
            aspas = None if ch == aspas else aspas
        elif ch in '"\'':
            aspas = ch
        elif ch in '({[':
            nivel += 1
        elif ch in ')}]':
            nivel -= 1
        elif ch == ',' and nivel == 0:
            out.append(s[inicio:i].strip())
            inicio = i + 1
    return out + [s[inicio:].strip()]


def ramos(e, cond=()):
    """[(condições, cor, nome)] de uma fórmula de cor. Uma fórmula que não se saiba ler faz falhar o teste."""
    e = re.sub(r'\s+', ' ', e.strip().lstrip('='))
    if e in NOMES:
        return [(cond, NOMES[e], e)]
    if cor(e):
        return [(cond, cor(e), {'Color.White': 'branco'}.get(e, e))]
    m = re.match(r'(If|Switch|With)\(', e)
    assert m and e.endswith(')'), f'fórmula de cor por ler: {e[:120]}'
    a = argumentos(e[len(m[0]):-1])
    if m[1] == 'With':
        return ramos(a[1], cond)
    if a[0] == 'ThisItem.pronto':
        return ramos(a[1], cond)
    out, antes = [], ()
    pares = a if m[1] == 'If' else a[1:]
    for k in range(0, len(pares) - 1, 2):
        aqui = ((pares[k], True),) if m[1] == 'If' else ((a[0], pares[k]),)
        out += ramos(pares[k + 1], cond + antes + aqui)
        antes += ((pares[k], False),) if m[1] == 'If' else ()
    if len(pares) % 2:
        # O ramo final de um Switch vale para tudo menos as opções da sua lista, e cada Switch pode ter uma lista diferente
        out += ramos(pares[-1], cond + (antes if m[1] == 'If' else ((a[0], frozenset(pares[:-1:2])),)))
    return out


def juntas(c1, c2):
    """As duas listas de condições podem ser verdade ao mesmo tempo? Devolve a junção, ou None.

    Cada condição traz o seu valor ou, no ramo final de um Switch, um frozenset com as opções que ficam de fora."""
    d = {}
    for k, v in (*c1, *c2):
        a = d.setdefault(k, v)
        if isinstance(a, frozenset) and isinstance(v, frozenset):
            d[k] = a | v
        elif isinstance(a, frozenset) or isinstance(v, frozenset):
            valor, fora = (v, a) if isinstance(a, frozenset) else (a, v)
            if valor in fora:
                return None
            d[k] = valor
        elif a != v:
            return None
    return tuple(sorted(d.items(), key=str))


def sobre(cima, baixo):
    """A cor que se vê com cima, e a sua transparência, pintada por cima de baixo, que é opaca."""
    return tuple(cima[i] * cima[3] + baixo[i] * (1 - cima[3]) for i in range(3)) + (1.0,)


def compor(fundo, fill):
    """Fundos possíveis depois de pintar fill (com transparência) por cima dos fundos possíveis."""
    if fill is None:
        return fundo
    out = {}
    for c2, k2, n2 in ramos(str(fill)):
        for c1, k1, n1 in fundo:
            j = juntas(c1, c2)
            if j is not None:
                nome = n1 if k2[3] == 0 else n2 if k2[3] == 1 else f'{n2} sobre {n1}'
                out[(j, nome)] = (j, sobre(k2, k1), nome)
    return list(out.values())


def contraste(a, b):
    def luz(c):
        lin = [x / 255 / 12.92 if x / 255 <= 0.04045 else ((x / 255 + 0.055) / 1.055) ** 2.4 for x in c[:3]]
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
    la, lb = sorted((luz(a), luz(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def possiveis(texto, fundo):
    """[(cor do texto, cor do fundo, contraste)] das combinações que podem acontecer. Um texto todo transparente não conta."""
    return [(n1, n2, contraste(sobre(k1, k2), k2)) for c1, k1, n1 in ramos(str(texto)) for c2, k2, n2 in fundo
            if k1[3] and juntas(c1, c2) is not None]


def pares_dos_ecras():
    """{(tipo, estado, cor, fundo): (contraste, {ecrã.controlo})}"""
    pares = collections.defaultdict(lambda: [0, set()])

    def junta(tipo, estado, onde, texto, fundo):
        for n1, n2, valor in possiveis(texto, fundo):
            pares[(tipo, estado, n1, n2)][0] = valor
            pares[(tipo, estado, n1, n2)][1].add(onde)

    def andar(filhos, fundo, ecra, galeria):
        cartao, circulo = fundo, fundo
        for item in filhos or []:
            (nome, corpo), = item.items()
            p, tipo, onde = corpo.get('Properties') or {}, corpo['Control'].split('@')[0], f'{ecra}.{nome}'
            if p.get('Visible') == '=!ThisItem.pronto':
                continue
            meu = compor(cartao, p.get('Fill') if tipo != 'Rectangle' else None)  # os retângulos são linhas e cores de gráficos
            if tipo == 'Gallery':
                andar(corpo.get('Children'), compor(meu, p.get('TemplateFill')), ecra, True)
            elif tipo == 'GroupContainer':
                andar(corpo.get('Children'), meu, ecra, False)
            elif tipo == 'Label':
                junta('texto', 'normal', onde, p['Color'], meu)
            elif tipo == 'Classic/Icon':
                junta('ícone', 'normal', onde, p['Color'], compor(circulo, p.get('Fill')))
                for estado in ('Hover', 'Pressed'):
                    if f'{estado}Color' in p:  # sem um fundo próprio do estado, fica o do estado normal
                        junta('ícone', estado, onde, p[f'{estado}Color'], compor(circulo, p.get(f'{estado}Fill', p.get('Fill'))))
            elif tipo == 'Image':
                for letra in str(p['Image']).split('<text')[1:]:  # os gráficos escrevem fora das barras e dos anéis, no cartão
                    cor_da_letra = re.search(r"fill='(#\w{6})'", letra.split('</text>')[0])
                    assert cor_da_letra, f'texto sem cor no gráfico {onde}'
                    junta('texto', 'normal', onde, f'=ColorValue("{cor_da_letra[1]}")', meu)
            elif tipo == 'Classic/Button':
                if str(p.get('Text')) != '=""':
                    junta('texto', 'normal', onde, p['Color'], meu)
                    for estado in ('Hover', 'Pressed'):
                        if f'{estado}Color' in p:
                            junta('texto', estado, onde, p[f'{estado}Color'], compor(cartao, p[f'{estado}Fill']))
                # Nas galerias, um botão do tamanho da linha é o cartão da linha, e um botão sem texto é o círculo do ícone
                if galeria and 'Parent.TemplateWidth' in str(p.get('Width')) and 'Parent.TemplateHeight' in str(p.get('Height')):
                    cartao = circulo = meu
                elif galeria and str(p.get('Text')) == '=""':
                    circulo = meu
            elif tipo in ('Classic/TextInput', 'Classic/DropDown', 'Classic/DatePicker'):
                junta('texto', 'normal', onde, p['Color'], compor(cartao, p.get('Fill', '=Color.White')))
                if tipo == 'Classic/DropDown':
                    junta('texto', 'escolhida', onde, p['SelectionColor'], compor(cartao, p['SelectionFill']))
                    junta('texto', 'Pressed', onde, p['PressedColor'], compor(cartao, p['PressedFill']))
                    junta('ícone', 'normal', onde, p['ChevronFill'], compor(cartao, p['ChevronBackground']))
                elif tipo == 'Classic/DatePicker':
                    junta('ícone', 'normal', onde, p['IconFill'], compor(cartao, p['IconBackground']))

    ecras = sorted(glob.glob(os.path.join(APP, 'scr*.pa.yaml')))
    assert len(ecras) == 16
    for f in ecras:
        texto = open(f, encoding='utf-8').read()
        assert 'pronto: false' not in texto, f
        for ecra, corpo in yaml.safe_load(texto)['Screens'].items():
            andar(corpo['Children'], compor(BRANCO, corpo['Properties']['Fill']), ecra, False)
    return pares


def test_contraste_de_todos_os_textos_e_icones_dos_16_ecras():
    baixos = {k: round(v, 2) for k, (v, _) in pares_dos_ecras().items() if v < MINIMO[k[0]]}
    assert not baixos, baixos


def test_so_contam_as_combinacoes_que_podem_acontecer():
    def pares(texto, fundo):
        return {(t, f) for t, f, _ in possiveis(texto, compor(BRANCO, fundo))}
    assert pares('=If(locFiltro = "Todas", Color.White, evTexto)', '=If(locFiltro = "Todas", evVerde, Color.White)') == {
        ('branco', 'evVerde'), ('evTexto', 'branco')}
    # Dois Switch com listas diferentes: com «Todas», o texto branco cai no ramo final do fundo, que também é branco
    assert pares('=Switch(locFiltro, "Todas", Color.White, evTexto)', '=Switch(locFiltro, "Fora", evVerde, Color.White)') == {
        ('branco', 'branco'), ('evTexto', 'evVerde'), ('evTexto', 'branco')}
    # A transparência do texto conta: evLinha é quase preto a 13 %, e sobre branco mal se vê
    assert [round(valor, 2) for _, _, valor in possiveis('=evLinha', BRANCO)] == [1.28]


if __name__ == '__main__':
    for (tipo, estado, texto, fundo), (valor, onde) in sorted(pares_dos_ecras().items(), key=lambda x: x[1][0]):
        print(f'{valor:6.2f}  {tipo:6} {estado:9} {texto} sobre {fundo}  ({len(onde)} controlos em {len({o.split(".")[0] for o in onde})} ecrãs)')
