"""Verificações dos ecrãs gerados (construcao/app/ecras). Uso: python3 -m pytest -q construcao/testes

Não substitui o Studio: confirma só regras que se podem ver no texto (cores, acessibilidade, chamadas aos fluxos).
"""
import json
import os
import re
import subprocess
import sys

import yaml

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ECRAS = os.path.join(RAIZ, 'app', 'ecras')
SAIDA_FLUXOS = os.path.join(RAIZ, 'testes', 'saida')
INTERATIVOS = ('Classic/Button', 'Classic/TextInput', 'Classic/DropDown', 'Classic/DatePicker', 'Gallery', 'Classic/Icon')


def setup_module():
    subprocess.run([sys.executable, os.path.join(RAIZ, 'app', 'gerar.py')], check=True, capture_output=True)
    subprocess.run(['node', os.path.join(RAIZ, 'testes', 'simular.mjs')], check=True, capture_output=True)


def ficheiros():
    return {f: yaml.safe_load(open(os.path.join(ECRAS, f), encoding='utf-8')) for f in sorted(os.listdir(ECRAS)) if f.endswith('.pa.yaml')}


def controlos(no):
    for item in no or []:
        (nome, corpo), = item.items()
        yield nome, corpo
        yield from controlos(corpo.get('Children'))


def todos():
    for f, d in ficheiros().items():
        for ecra in (d.get('Screens') or {}).values():
            yield ecra.get('Properties', {}), None
            yield from controlos(ecra.get('Children'))


def formulas():
    for props, corpo in [(p, None) for p, _ in []]:
        pass
    for _, corpo in todos():
        if corpo is None:
            continue
        for v in corpo.get('Properties', {}).values():
            yield str(v)


def test_tokens_definidos_e_sem_cores_soltas():
    app = ficheiros()['App.pa.yaml']['App']['Properties']['Formulas']
    definidos = set(re.findall(r'^(ev\w+) =', app.lstrip('='), re.M))
    texto = ''.join(open(os.path.join(ECRAS, f), encoding='utf-8').read() for f in ficheiros() if f != 'App.pa.yaml')
    # As cores dos gráficos das Estatísticas também entram em SVG, que só aceita texto: vivem no EST_COR do gerador
    graficos = re.compile(r'ColorValue\((?:Switch\(ThisItem\.valor|"#C98524"\))')
    assert not re.search(r'ColorValue|RGBA\(', graficos.sub('', texto)), 'cor solta fora de App.Formulas'
    usados = set(re.findall(r'\bev[A-Z]\w*', texto))
    assert usados <= definidos, f'tokens por definir: {usados - definidos}'


def test_nomes_unicos_e_acessibilidade():
    vistos = set()
    for nome, corpo in todos():
        if corpo is None:
            continue
        assert nome not in vistos, f'nome repetido: {nome}'
        vistos.add(nome)
        p = corpo.get('Properties', {})
        tipo = corpo['Control']
        decorativo = p.get('DisplayMode') in ('=DisplayMode.View', '=DisplayMode.Disabled') or (tipo.startswith('Classic/Icon') and 'OnSelect' not in p)
        if tipo.startswith(INTERATIVOS) and not decorativo:
            assert p.get('TabIndex') == '=0', f'{nome} sem TabIndex 0'
        if tipo.startswith(('Classic/TextInput', 'Classic/DropDown', 'Classic/DatePicker', 'Gallery')) or (tipo.startswith('Classic/Icon') and 'OnSelect' in p):
            assert p.get('AccessibleLabel'), f'{nome} sem AccessibleLabel'


def test_cada_ecra_tem_anunciador_vivo():
    for f, d in ficheiros().items():
        for nome, ecra in (d.get('Screens') or {}).items():
            vivos = [n for n, c in controlos(ecra['Children']) if c['Properties'].get('Live')]
            assert vivos, f'{nome} sem etiqueta anunciadora'


def test_chamadas_aos_fluxos_batem_com_as_entradas():
    entradas = {}
    for f in os.listdir(SAIDA_FLUXOS):
        d = json.load(open(os.path.join(SAIDA_FLUXOS, f), encoding='utf-8'))
        if 'manual' not in d['properties']['definition']['triggers']:
            continue  # fluxo automático (gatilho Dataverse), a app não o chama
        entradas[f[:-5]] = len(d['properties']['definition']['triggers']['manual']['inputs']['schema']['properties'])
    usados = set()
    for v in formulas():
        for m in re.finditer(r'(EvReq_\w+)\.Run\(', v):
            fluxo = m.group(1)
            assert fluxo in entradas, f'fluxo inexistente: {fluxo}'
            # contar os argumentos de topo da chamada
            i, nivel, args, aspas = m.end(), 1, 1, False
            while nivel:
                ch = v[i]
                if ch == '"':
                    aspas = not aspas
                elif not aspas:
                    # registos e tabelas também abrem nível: {name: …, contentBytes: …} é um só argumento
                    nivel += ch in '({[' or 0
                    nivel -= ch in ')}]' or 0
                    if ch == ',' and nivel == 1:
                        args += 1
                i += 1
            assert args == entradas[fluxo], f'{fluxo}: {args} argumentos na app, {entradas[fluxo]} entradas no fluxo'
            usados.add(fluxo)
    assert usados == set(entradas), f'fluxos sem uso na app: {set(entradas) - usados}'


def test_password_nunca_guardada_na_app():
    for v in formulas():
        assert not re.search(r'Set\(\w+,\s*txt\w*(Password|Nova|Confirmar)', v), 'palavra-passe guardada numa variável'
        assert 'Collect(' not in v or 'Password' not in v


# Propriedades e versões que o Studio recusou ao colar (PA2108, PA2105). Só os controlos destes tipos aceitam Radius*.
COM_RAIO = ('Classic/Button', 'Classic/TextInput', 'GroupContainer', 'Image')
VERSOES = {'Timer': '2.1.1', 'Classic/DatePicker': '2.6.0'}


def test_propriedades_e_versoes_aceites_pelo_studio():
    for nome, corpo in todos():
        if corpo is None:
            continue
        tipo, _, versao = corpo['Control'].partition('@')
        if tipo in VERSOES:
            assert versao == VERSOES[tipo], f'{nome}: {tipo}@{versao}, o Studio usa {VERSOES[tipo]}'
        raios = [p for p in corpo.get('Properties', {}) if p.startswith('Radius')]
        assert not raios or tipo.startswith(COM_RAIO), f'{nome}: {tipo} não tem {raios[0]} (PA2108)'


def equilibrada(formula):
    """Aspas fechadas e (), {}, [] equilibrados fora das cadeias de texto."""
    pilha, dentro, pares = [], False, {')': '(', '}': '{', ']': '['}
    for c in formula:
        if c == '"':
            dentro = not dentro
        elif not dentro and c in '({[':
            pilha.append(c)
        elif not dentro and c in pares:
            if not pilha or pilha.pop() != pares[c]:
                return False
    return not dentro and not pilha


def test_formulas_com_aspas_e_parenteses_equilibrados():
    erros = []
    for f in ficheiros():
        texto = open(os.path.join(ECRAS, f), encoding='utf-8').read()
        if re.search(r'"\}\)\w', texto):
            erros.append(f + ': mensagem partida ("}) seguido de texto)')

    def percorre(valor, onde):
        if isinstance(valor, dict):
            for k, v in valor.items():
                percorre(v, onde + '.' + str(k))
        elif isinstance(valor, list):
            for v in valor:
                percorre(v, onde)
        elif isinstance(valor, str) and valor.lstrip().startswith('=') and not equilibrada(valor):
            erros.append(onde)
    for f, dados in ficheiros().items():
        percorre(dados, f)
    assert not erros, erros


def test_onvisible_sem_navigate():
    """O Studio recusa Navigate no OnVisible («A navegação não pode ser utilizada…»): a guarda vai num temporizador."""
    erros = [f for f, dados in ficheiros().items() for nome, ecra in (dados.get('Screens') or {}).items()
             if re.search(r'\bnavigate\s*\(', ecra.get('Properties', {}).get('OnVisible', ''), re.I)]
    assert not erros, erros


def test_variaveis_de_contexto_definidas_e_usadas():
    """Cada loc* lida num ecrã tem de ser definida com UpdateContext nesse ecrã, e cada loc* definida tem de ser lida."""
    erros = []
    for f in ficheiros():
        if f == 'App.pa.yaml':
            continue
        texto = open(os.path.join(ECRAS, f), encoding='utf-8').read()
        definidas = set(re.findall(r'\b(loc\w+)\s*:', texto))
        lidas = set(re.findall(r'\b(loc\w+)\b(?!\s*:)', texto))
        if lidas - definidas:
            erros.append(f'{f}: lidas sem UpdateContext {sorted(lidas - definidas)}')
        if definidas - lidas:
            erros.append(f'{f}: definidas e nunca lidas {sorted(definidas - lidas)}')
    assert not erros, erros


def test_ecras_com_sessao_visiveis_no_editor():
    """No editor do Studio não correm o OnVisible nem os temporizadores: nada pode esconder o ecrã à espera da guarda,
    e as listas por perfil mostram tudo com gblSessao vazio. Os dados de contas só se leem com sessão de Gestor."""
    for f in ('scrPainel.pa.yaml', 'scrUtilizadores.pa.yaml', 'scrConta.pa.yaml', 'scrRecursos.pa.yaml', 'scrClientes.pa.yaml', 'scrDisponibilidade.pa.yaml'):
        texto = open(os.path.join(ECRAS, f), encoding='utf-8').read()
        ecra = next(iter(yaml.safe_load(texto)['Screens'].values()))
        raiz = next(iter(ecra['Children'][0].values()))
        assert 'Visible' not in raiz['Properties'], f
        assert 'locEscondido' not in texto and 'locPodeVer' not in texto, f
        assert 'gblSessao.perfil in Split' not in texto.replace('IsBlank(gblSessao.perfil) || gblSessao.perfil in Split', ''), f
    texto = open(os.path.join(ECRAS, 'scrUtilizadores.pa.yaml'), encoding='utf-8').read()
    assert '=If(gblSessao.perfil = "Gestor", Sort(' in texto


def test_contentores_com_scroll_comecam_no_topo():
    """Contentor vertical com scroll e conteúdo ao centro corta o topo quando o conteúdo não cabe (aconteceu no scrCriarConta)."""
    erros = []
    for f, dados in ficheiros().items():
        for ecra in (dados.get('Screens') or {}).values():
            for nome, corpo in controlos(ecra.get('Children')):
                p = corpo.get('Properties', {})
                if p.get('LayoutOverflowY') == '=LayoutOverflow.Scroll' and p.get('LayoutJustifyContent', '=LayoutJustifyContent.Start') != '=LayoutJustifyContent.Start':
                    erros.append(f'{f}: {nome}')
    assert not erros, erros


def test_expressoes_dos_fluxos_dentro_de_arroba():
    """Um valor com outputs(…), body(…) ou triggerBody(…) tem de ser expressão (@… ou @{…}), senão vai como texto (erro 0x80060888)."""
    erros = []
    funcoes = re.compile(r"\b(outputs|body|triggerBody|first|variables|items)\(")

    def percorre(valor, onde):
        if isinstance(valor, dict):
            for k, v in valor.items():
                if k not in ('expression',):
                    percorre(v, onde + '/' + k)
        elif isinstance(valor, list):
            for v in valor:
                percorre(v, onde)
        elif isinstance(valor, str) and funcoes.search(valor) and not valor.startswith('@') and '@{' not in valor:
            erros.append(f'{onde}: {valor[:80]}')
    for f in sorted(os.listdir(SAIDA_FLUXOS)):
        if f.endswith('.json'):
            percorre(json.load(open(os.path.join(SAIDA_FLUXOS, f), encoding='utf-8')), f)
    assert not erros, erros


def test_propriedades_da_galeria_nao_lidas_de_fora():
    """O Studio não deixa ler WrapCount nem TemplateHeight fora da galeria, e prefere AllItemsCount a CountRows(AllItems)."""
    erros = []
    for nome, corpo in todos():
        for k, v in ((corpo or {}).get('Properties') or {}).items():
            if re.search(r'\bgal\w+\.(WrapCount|TemplateHeight|TemplateSize)\b', str(v)) or re.search(r'CountRows\(\s*gal\w+\.AllItems\s*\)', str(v)):
                erros.append(f'{nome}.{k}')
    assert not erros, erros


def test_sem_tabulacao_negativa():
    """O Verificador marca «Tabulação em falta» em qualquer controlo com TabIndex negativo (aconteceu em btnPainelMosIcone).
    Um botão só decorativo fica em DisplayMode.View ou, se tiver contorno, em DisplayMode.Disabled, sem TabIndex."""
    erros = [nome for nome, corpo in todos() if corpo and re.match(r'^=\s*-', str(corpo.get('Properties', {}).get('TabIndex', '')))]
    assert not erros, erros


def _acoes(fluxo):
    d = json.load(open(os.path.join(SAIDA_FLUXOS, fluxo + '.json'), encoding='utf-8'))
    return d['properties']['definition']['actions']['Tentar']['actions']


def _todas_as_acoes(fluxo):
    """As ações de um fluxo pelo nome, também as que estão dentro de condições, âmbitos e casos."""
    saida = {}

    def entrar(no):
        for nome, a in (no.get('actions') or {}).items():
            saida[nome] = a
            entrar(a)
        for ramo in [no.get('else'), no.get('default'), *(no.get('cases') or {}).values()]:
            if ramo:
                entrar(ramo)

    entrar(json.load(open(os.path.join(SAIDA_FLUXOS, fluxo + '.json'), encoding='utf-8'))['properties']['definition'])
    return saida


def test_decidir_recusa_conta_que_mudou():
    a = _acoes('EvReq_Conta_Decidir')
    assert "triggerBody()?['text_6']" in a['Validar']['expression']
    assert 'mudou' in a['Validar']['cases']
    assert "'mudou'" in a['Validar']['expression']


def test_sessoes_terminam_antes_e_depois_de_gravar_a_palavra_passe():
    for fluxo, suf in [('EvReq_Recuperar_Definir', 'recuperar'), ('EvReq_Conta_MudarPassword', 'outras')]:
        a = _acoes(fluxo)
        assert a[f'Ler_sessoes_{suf}']['runAfter'] == {'Gerar_resumo': ['Succeeded']}, fluxo
        assert a['Gravar_resumo']['runAfter'] == {f'Terminar_sessoes_{suf}': ['Succeeded']}, fluxo
        assert a['Gravada_em']['runAfter'] == {'Gravar_resumo': ['Succeeded']}, fluxo
        assert 'createdon le' in json.dumps(a[f'Ler_sessoes_{suf}_depois']), fluxo
        assert a['Responder_ok']['runAfter'] == {f'Terminar_sessoes_{suf}_depois': ['Succeeded']}, fluxo
    # no MudarPassword a sessão de quem muda nunca é terminada
    a = _acoes('EvReq_Conta_MudarPassword')
    for suf in ('outras', 'outras_depois'):
        assert 'sessaoid ne' in json.dumps(a[f'Ler_sessoes_{suf}']['inputs']), suf


def test_listas_da_equipa_so_leem_com_sessao_da_equipa():
    """Recursos, Clientes e Disponibilidade só leem as tabelas com sessão de Funcionário ou Gestor, e mandam o Cliente para o painel."""
    for f in ('scrRecursos.pa.yaml', 'scrClientes.pa.yaml', 'scrDisponibilidade.pa.yaml'):
        texto = open(os.path.join(ECRAS, f), encoding='utf-8').read()
        assert re.search(r'=If\(gblSessao\.perfil in \["Funcionário", "Gestor"\], (ShowColumns\()?Sort\(', texto), f
        assert '!(gblSessao.perfil in ["Funcionário", "Gestor"]), Navigate(scrPainel' in texto, f


def test_todas_as_areas_prontas_tem_ecra():
    """Cada área marcada como pronta abre um ecrã que existe (senão o Studio dá erro na barra lateral de todos os ecrãs)."""
    sys.path.insert(0, os.path.join(RAIZ, 'app'))
    import gerar
    prontas = {i for i, *_, pr in gerar.MOSAICOS if pr}
    assert prontas <= set(gerar.ECRA_DA_AREA), prontas - set(gerar.ECRA_DA_AREA)
    for ecra in gerar.ECRA_DA_AREA.values():
        assert ecra + '.pa.yaml' in gerar.ECRAS, ecra
    # o Cliente envia os pedidos a partir de Os meus pedidos, e o mosaico tem de o dizer
    assert next(texto for i, _, texto, *_ in gerar.MOSAICOS if i == 'pedidos').startswith('Enviar pedidos')


def test_preco_vai_com_ponto_decimal():
    texto = open(os.path.join(ECRAS, 'scrRecursos.pa.yaml'), encoding='utf-8').read()
    assert 'Substitute(Trim(txtRecursoPreco.Text), ",", ".")' in texto


def test_codigo_do_recurso_gerado_so_ao_criar():
    """O código da etiqueta é gerado pelo fluxo ao criar (prefixo do tipo e número seguinte) e nunca se altera depois."""
    a = _acoes('EvReq_Recurso_Guardar')['Gravar']
    criar = a['actions']
    assert list(criar)[:3] == ['Listar_codigos', 'Numeros', 'Criar']
    assert "formatNumber(add(max(union(body('Numeros'),createArray(0))),1),'0000')" in criar['Criar']['inputs']['parameters']['item/gev_codigo']
    assert criar['Criar']['runAfter'] == {'Numeros': ['Succeeded']}
    assert criar['Numeros']['runAfter'] == {'Listar_codigos': ['Succeeded']}
    assert 'gev_codigo' not in json.dumps(a['else'])
    # o tipo também só se grava ao criar, para o prefixo do código corresponder sempre ao tipo
    assert 'item/gev_tipo' in criar['Criar']['inputs']['parameters']
    assert 'gev_tipo' not in json.dumps(a['else']['actions']['Alterar'])
    # a mensagem e a atividade levam o código calculado (a resposta de Criar não é usada para isso)
    assert "body('Numeros')" in json.dumps(criar['Responder_criado'])
    texto = open(os.path.join(ECRAS, 'scrRecursos.pa.yaml'), encoding='utf-8').read()
    assert 'txtRecursoCodigo' not in texto


def test_todas_as_propriedades_comecam_por_igual():
    """Na gramática YAML do Power Fx, cada fórmula começa por «=». Sem ele, o Studio dá erro ao colar (quase aconteceu nas pílulas da Disponibilidade)."""
    erros = []
    for nome, corpo in todos():
        if corpo is None:
            continue
        for k, v in corpo.get('Properties', {}).items():
            if not str(v).startswith('='):
                erros.append(f'{nome}.{k}')
    assert not erros, erros


def test_textos_automaticos_em_contentores_com_altura_calculada():
    """Um rótulo com AutoHeight cresce num ecrã estreito: o contentor que o tem não pode ter altura fixa (cortava-o)."""
    for nome, corpo in todos():
        if corpo is None or not str(corpo.get('Control', '')).startswith('GroupContainer'):
            continue
        altura = str((corpo.get('Properties') or {}).get('Height', ''))
        if not re.fullmatch(r'=\s*[\d\s+*()-]+', altura):
            continue
        # contentores com scroll crescem por dentro, não cortam
        if 'Scroll' in str((corpo.get('Properties') or {}).get('LayoutOverflowY', '')):
            continue
        for filho, c in controlos(corpo.get('Children')):
            if (c.get('Properties') or {}).get('AutoHeight') == '=true':
                assert False, f'{nome} tem altura fixa ({altura}) e contém o texto automático {filho}'


def test_dicas_dos_campos_cabem_num_telemovel():
    """A dica de um campo de uma linha não quebra: num telemóvel (cerca de 280 px úteis) corta-se a partir de uns 26 carateres."""
    for nome, corpo in todos():
        if corpo is None or not str(corpo.get('Control', '')).startswith('Classic/TextInput'):
            continue
        p = corpo.get('Properties') or {}
        if 'MultiLine' in str(p.get('Mode', '')):
            continue
        dica = re.findall(r'"([^"]*)"', str(p.get('HintText', '')))
        assert all(len(d) <= 26 for d in dica), f'{nome}: dica longa demais ({dica})'


def test_reserva_criar_valida_tudo_antes_de_gravar():
    """As variáveis ficam fora do Tentar (o Power Automate só aceita InitializeVariable no topo), os laços com variáveis
    correm um de cada vez, e se uma linha falhar a reserva é apagada antes de responder."""
    d = json.load(open(os.path.join(SAIDA_FLUXOS, 'EvReq_Reserva_Criar.json'), encoding='utf-8'))['properties']['definition']['actions']
    assert all(d[k]['type'] == 'InitializeVariable' for k in d if k.startswith('Iniciar_'))
    assert d['Tentar']['runAfter'] == {'Iniciar_valor': ['Succeeded']}
    a = d['Tentar']['actions']
    assert a['Validar_linhas']['runtimeConfiguration']['concurrency']['repetitions'] == 1
    for caso in ('cliente', 'origem', 'linhas', 'periodo', 'passado', 'longo', 'repetido'):
        assert caso in a['Validar']['cases'], caso
    assert a['Criar_reserva']['runAfter'] == {'Ha_erros': ['Succeeded']}
    assert a['Apagar_reserva']['runAfter'] == {'Criar_linhas': ['Failed', 'TimedOut']}
    assert a['Terminar_falha_linhas']['inputs']['runStatus'] == 'Succeeded'
    assert a['Responder_criada']['runAfter'] == {'Criar_linhas': ['Succeeded']}


def test_reserva_decidir_regras_acordadas():
    """Só o Gestor valida ou rejeita, o Funcionário só cancela as suas Por validar, a rejeição pede motivo, a decisão
    recusa uma reserva que mudou entretanto, e a validação volta a procurar conflitos."""
    a = _acoes('EvReq_Reserva_Decidir')
    for caso in ('acao', 'mudou', 'so_gestor', 'nao_pendente', 'motivo', 'nao_cancela', 'func_cancela', 'passou'):
        assert caso in a['Validar']['cases'], caso
    assert "triggerBody()?['text_4']" in a['Validar']['expression']
    assert a['Rever']['runAfter'] == {'Validar': ['Succeeded']}
    assert 'Rever_linhas' in json.dumps(a['Rever'])
    filtro = a['Rever']['actions']['Listar_ativas_d']['inputs']['parameters']['$filter']
    assert "reservaid ne @{outputs('Ler_reserva')" in filtro  # a própria reserva fica de fora


def test_reservas_so_para_a_equipa_e_pedidos_so_do_cliente():
    res = open(os.path.join(ECRAS, 'scrReservas.pa.yaml'), encoding='utf-8').read()
    assert '!(gblSessao.perfil in ["Funcionário", "Gestor"]), Navigate(scrPainel' in res
    assert 'EvReq_Reserva_Criar.Run(' in res and 'EvReq_Reserva_Decidir.Run(' in res
    ped = open(os.path.join(ECRAS, 'scrPedidos.pa.yaml'), encoding='utf-8').read()
    assert 'GUID(gblSessao.clienteid)' in ped
    assert 'EvReq_Reserva_' not in ped


def test_fluxos_so_usam_funcoes_que_existem():
    """O simulador não avalia expressões. Uma função que não existe (como round) só falharia ao ativar o fluxo."""
    wdl = set('''actions add addDays base64ToBinary addHours addMinutes addSeconds and array base64 body bool coalesce concat contains convertFromUtc
        convertTimeZone convertToUtc createArray dataUri decodeUriComponent div empty encodeUriComponent endsWith equals first
        float formatDateTime formatNumber greater greaterOrEquals guid if indexOf int intersection isFloat isInt item items
        join json last lastIndexOf length less lessOrEquals max min mod mul not or rand outputs parameters replace result skip split startsWith
        string sub substring take ticks toLower toUpper trigger triggerBody trim union uriComponent utcNow variables workflow xml'''.split())
    erros = set()
    for f in os.listdir(SAIDA_FLUXOS):
        texto = open(os.path.join(SAIDA_FLUXOS, f), encoding='utf-8').read()
        for expr in re.findall(r'@\{[^}]*\}|"@[^"]*"', texto):
            for nome in re.findall(r'(?<![\w/.$])([a-zA-Z]+)\(', expr):
                if nome not in wdl:
                    erros.add(f'{f}: {nome}')
    assert not erros, sorted(erros)


def test_listas_pendentes_mostram_coluna_pelo_nome_logico():
    """O Studio só aceita o nome lógico em Items.Value. Com o nome a mostrar («Nome») ignorava-o e escolhia outra coluna:
    a Nova reserva mostrava o e-mail dos clientes (vazio) e o código dos recursos."""
    erros = [nome for nome, corpo in todos() if corpo and 'Items.Value' in corpo.get('Properties', {})
             and not re.match(r'^=gev_[a-z]+$', corpo['Properties']['Items.Value'])]
    assert not erros, erros


def test_campos_dentro_de_contentores_podem_encolher():
    """Sem LayoutMinWidth, o Studio dá 328 px às listas pendentes num contentor, e em colunas estreitas a seta ficava cortada."""
    def andar(no, dentro=False, erros=None):
        erros = [] if erros is None else erros
        for item in no or []:
            for nome, corpo in item.items():
                if corpo['Control'].startswith(('Classic/DropDown', 'Classic/TextInput', 'Classic/DatePicker')) and dentro and 'LayoutMinWidth' not in corpo['Properties']:
                    erros.append(nome)
                # o modelo de uma galeria não é um contentor automático: lá dentro os campos têm X, Y e largura próprios
                galeria = corpo['Control'].startswith('Gallery')
                andar(corpo.get('Children'), not galeria and (dentro or corpo['Control'].startswith('GroupContainer')), erros)
        return erros
    erros = []
    for d in ficheiros().values():
        for ecra in (d.get('Screens') or {}).values():
            erros += andar(ecra.get('Children'))
    assert not erros, erros


def test_pilulas_das_listas_tem_largura_pelo_texto():
    # Com largura fixa (150) a pílula tirava espaço ao nome e ao detalhe («50 luga…»), e «manutençã» não cabia na de 140
    for nome, c in todos():
        if isinstance(nome, str) and re.match(r'btn\w+GEstado$', nome) and nome != 'btnDispGEstado':  # a dos cartões da Disponibilidade sai quando é estreito
            assert c['Properties']['Width'] == '=Min(Len(Self.Text) * 9, 20 + Len(Self.Text) * 7.5) + If(App.Width <= 600, 20, 32)', nome
            assert 'Self.Width' in c['Properties']['X'], nome
            # numa lista estreita a pílula desce para a linha do detalhe e o nome fica com a largura toda
            assert 'Parent.TemplateWidth < 520' in c['Properties']['Y'], nome
            # na linha escolhida (fundo verde-claro) a pílula fica branca, senão desaparecia
            assert c['Properties']['Fill'].startswith('=If(!IsBlank(loc') and 'Color.White' in c['Properties']['Fill'], nome


def test_altura_do_bloco_da_saudacao_nao_le_o_contentor_de_dentro():
    # O contentor de dentro estica para a altura do de fora: ler a altura dele prendia o valor e cortava o subtítulo
    for nome, c in todos():
        if nome == 'conPainelOla':
            assert 'conPainelOlaTexto.Height' not in c['Properties']['Height']
            assert 'lblPainelPerfil.Height' in c['Properties']['Height']
            return
    raise AssertionError('conPainelOla não encontrado')


def test_listas_vazias_escondem_a_galeria():
    # No Studio uma galeria vazia mostra uma linha fantasma (ponto, traço e pílula vazia) e empurra o aviso para o fundo
    listas = {n: c for n, c in todos() if isinstance(n, str) and re.match(r'gal\w+Lista$', n)}
    assert {'galUtilLista', 'galRecursoLista', 'galCliLista', 'galResLista', 'galPedLista'} <= set(listas)
    for nome in ('galUtilLista', 'galRecursoLista', 'galCliLista', 'galResLista', 'galPedLista'):
        # pode juntar uma condição antes (Os meus pedidos mostra uma de duas listas, conforme a pílula escolhida)
        assert listas[nome]['Properties']['Visible'].endswith('!IsEmpty(Self.AllItems)'), nome
    # onde há pesquisa, o aviso não diz que o separador está vazio quando foi a pesquisa que não encontrou nada
    por_nome = {n: c for n, c in todos() if isinstance(n, str)}
    pesquisas = sorted(n for n in por_nome if n.startswith('txt') and n.endswith('Pesquisa'))
    assert len(pesquisas) == 5, pesquisas
    for nome in pesquisas:
        aviso = por_nome['lbl' + nome[3:-len('Pesquisa')] + 'Vazio']['Properties']['Text']
        assert aviso.startswith(f'=If(IsBlank({nome}.Text), ') and aviso.endswith(', "Sem resultados neste separador.")'), aviso


def test_subtitulo_do_painel_tem_altura_pelas_linhas():
    # O AutoHeight media uma linha com o texto em duas, e o bloco da saudação cortava a segunda
    for nome, c in todos():
        if nome == 'lblPainelPerfil':
            assert 'AutoHeight' not in c['Properties']
            assert 'RoundUp(Len(Self.Text)' in c['Properties']['Height']
            return
    raise AssertionError('lblPainelPerfil não encontrado')


def test_contentores_de_largura_fixa_em_filas_que_mudam_de_direcao_dizem_como_alinhar():
    # Numa fila com LayoutDirection calculado, um contentor sem AlignInContainer ficava com a largura da fila toda
    def ver(filhos, pai):
        for item in filhos or []:
            (n, c), = item.items()
            p = c.get('Properties', {})
            if pai and 'If(' in pai.get('LayoutDirection', '') and c['Control'].startswith('GroupContainer') and 'Width' in p:
                assert 'AlignInContainer' in p, n
            ver(c.get('Children'), p if c.get('Variant') == 'AutoLayout' else None)
    for f in sorted(os.listdir(ECRAS)):
        if f.startswith('scr') and f.endswith('.pa.yaml'):
            for ecra in yaml.safe_load(open(os.path.join(ECRAS, f), encoding='utf-8'))['Screens'].values():
                ver(ecra.get('Children'), None)


def test_tamanhos_de_letra_acompanham_a_largura_e_nunca_crescem():
    # Pedido de 15/12: a letra acompanha a responsividade. Só desce, para as alturas fixas continuarem a chegar.
    sys.path.insert(0, os.path.join(RAIZ, 'app'))
    import gerar
    formulas = gerar.app_yaml()['App']['Properties']['Formulas']
    for nome, telemovel, tablet, computador in gerar.TAMANHOS:
        assert telemovel <= tablet <= computador, nome
        assert re.search(rf'^{nome} = If\(App\.Width <= 600, {telemovel}, ', formulas, re.M), nome


def _luminancia(rgb):
    lin = [c / 255 / 12.92 if c / 255 <= 0.04045 else ((c / 255 + 0.055) / 1.055) ** 2.4 for c in rgb]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def _contraste(a, b):
    la, lb = sorted((_luminancia(a), _luminancia(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def _rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def test_paleta_oklch_cumpre_os_contrastes_wcag():
    """A paleta vem de OKLCH: os pares de texto e fundo da app têm de dar 4,5 para 1 e os contornos dos campos 3 para 1."""
    sys.path.insert(0, os.path.join(RAIZ, 'app'))
    import gerar
    c = {n: _rgb(h) for n, h in gerar.CORES.items()}
    branco = (255, 255, 255)
    pares = [('evTexto', 'branco'), ('evTexto', 'evFundo'), ('evTextoSuave', 'branco'), ('evTextoSuave', 'evFundo'), ('evMetalTexto', 'evSuperficie'),
             ('branco', 'evVerde'), ('branco', 'evVerdeEscuro'), ('evVerde', 'branco'), ('evVerdeEscuro', 'evVerdeFundo'), ('evTerraTexto', 'evTerraFundo'),
             ('evFogo', 'branco'), ('evFogoTexto', 'evFogoFundo'), ('evAgua', 'evAguaFundo'), ('evNavTexto', 'evVerdeEscuro'), ('evVerdeEscuro', 'evTerra')]
    for a, b in pares:
        ca, cb = (branco if x == 'branco' else c[x] for x in (a, b))
        assert _contraste(ca, cb) >= 4.5, (a, b, round(_contraste(ca, cb), 2))
    # contornos com alpha: compostos sobre o branco e sobre o fundo
    for nome, base, alpha in gerar.BORDAS:
        for fundo in (branco, c['evFundo']):
            composto = tuple(round(alpha / 100 * x + (1 - alpha / 100) * y) for x, y in zip(c[base], fundo))
            if nome == 'evBorda':
                assert _contraste(composto, fundo) >= 3, (nome, round(_contraste(composto, fundo), 2))
            else:
                assert _contraste(composto, fundo) >= 1.2, nome


def test_raios_dos_cartoes_sao_concentricos_com_o_que_tem_dentro():
    """Raio de fora = raio de dentro + distância ao canto (cartões 10 + 18, listas 10 + 16, mosaicos 12 + 20)."""
    for ficheiro, nome, raio in [('scrPainel', 'btnPainelMosFundo', 32), ('scrPainel', 'btnPainelMosIcone', 12), ('scrDisponibilidade', 'btnDispGFundo', 28),
                                 ('scrDisponibilidade', 'conDispFiltros', 28), ('scrDisponibilidade', 'conDispVazio', 10), ('scrRecursos', 'conRecursoLista', 26)]:
        texto = open(os.path.join(ECRAS, f'{ficheiro}.pa.yaml'), encoding='utf-8').read()
        bloco = texto[texto.index(f'- {nome}:'):]
        bloco = bloco[:bloco.index('\n', bloco.index('RadiusTopLeft'))]
        assert f'RadiusTopLeft: ={raio}' in bloco, (nome, raio)


def test_cartoes_das_contagens_numa_fila_que_quebra_e_com_altura_para_a_legenda():
    # Duas filas aninhadas que trocavam de direção ficavam com alturas antigas no telemóvel (cartões em falta e um buraco)
    kpis = next(c for n, c in todos() if n == 'conPainelKpis')
    assert kpis['Properties']['LayoutWrap'] == '=true' and kpis['Properties']['LayoutDirection'] == '=LayoutDirection.Horizontal'
    filhos = [list(f.items())[0] for f in kpis['Children']]
    assert [n for n, _ in filhos] == ['conPainelKpiPendentes', 'conPainelKpiAtivas', 'conPainelKpiBloqueadas', 'conPainelKpiSessao']
    for _, c in filhos:
        p = c['Properties']
        etiquetas = sum(int(list(e.values())[0]['Properties']['Height'][1:]) for e in c['Children'])
        conteudo = etiquetas + 2 * (len(c['Children']) - 1) + int(p['PaddingTop'][1:]) + int(p['PaddingBottom'][1:]) + 2 * int(p['BorderThickness'][1:])
        assert int(p['Height'][1:]) >= conteudo
        assert 'Parent.Width' in p['Width'] and p['FillPortions'] == '=0'


def test_campos_da_disponibilidade_numa_fila_que_quebra_sem_proporcoes():
    # Com LayoutDirection calculado e FillPortions, o Studio deixava os campos achatados em riscas ao colar e no telemóvel
    campos = next(c for n, c in todos() if n == 'conDispCampos')
    assert campos['Properties']['LayoutWrap'] == '=true' and 'LayoutDirection.Horizontal' in campos['Properties']['LayoutDirection']
    for filho in campos['Children']:
        (nome, c), = filho.items()
        assert c['Properties']['FillPortions'] == '=0' and 'Parent.Width' in c['Properties']['Width'], nome


def test_pilulas_e_separadores_com_cantos_dos_campos():
    # Regra dos raios concêntricos: dentro dos painéis (26 = 10 + 16) e cartões (28 = 10 + 18) tudo tem raio 10, também as pílulas
    for nome, c in todos():
        if isinstance(nome, str) and (re.match(r'btn\w+(GEstado|Sep\w+)$', nome) or nome.startswith('btnDispResumo')):
            assert c['Properties']['RadiusTopLeft'] == '=10', nome


def test_lista_e_detalhe_numa_fila_que_quebra_sem_trocar_de_direcao():
    # Ao rodar o telemóvel, a fila que trocava de direção com painéis por proporções deixava os painéis cortados em baixo
    vistos = set()
    for nome, c in todos():
        if isinstance(nome, str) and re.match(r'con\w+Paineis$', nome):
            vistos.add(nome)
            p = c['Properties']
            assert p['LayoutWrap'] == '=true' and p['LayoutDirection'] == '=LayoutDirection.Horizontal', nome
            for filho in c['Children']:
                (n, f), = filho.items()
                assert f['Properties']['FillPortions'] == '=0' and 'Parent.Width' in f['Properties']['Width'], n
                assert 'LayoutDirection.Vertical, LayoutDirection.Horizontal' not in str(f['Properties']), n
    assert {'conUtilPaineis', 'conRecursoPaineis', 'conCliPaineis', 'conResPaineis', 'conPedPaineis'} <= vistos
    for nome, c in todos():
        if nome == 'conContaCartoes':
            assert c['Properties']['LayoutWrap'] == '=true' and 'If(' not in c['Properties']['LayoutDirection']


def test_dados_das_fichas_quebram_linha_por_baixo_do_rotulo():
    # Com o rótulo à esquerda e o valor numa linha só, o e-mail ficava cortado no telemóvel
    pares = {n: c for n, c in todos() if isinstance(n, str) and re.match(r'con(Util|Conta)Det(Email|Perfil|Estado|Cliente|Acesso|Motivo|Sessao)$', n)}
    assert len(pares) >= 11
    for nome, c in pares.items():
        assert c['Properties']['LayoutDirection'] == '=LayoutDirection.Vertical', nome
        valor = list(c['Children'][1].values())[0]['Properties']
        assert 'RoundUp(Len(Self.Text)' in valor['Height'] and valor.get('Wrap') != '=false', nome


def test_disponibilidade_so_mostra_os_livres():
    gal = next(c for n, c in todos() if n == 'galDispLista')
    assert "'Em manutenção'" in gal['Properties']['Items'] and 'IsBlank(LookUp(colDispOcupacoes' in gal['Properties']['Items']
    # as contagens concordam com o que contam: «1 livre», «2 salas ocupadas» e «2 equipamentos ocupados»
    texto = {n: c['Properties']['Text'] for n, c in todos() if n in ('btnDispResumoLivres', 'btnDispResumoOcupados')}
    assert '" livre", " livres")' in texto['btnDispResumoLivres']
    assert '" ocupad" & If(locTipo = "Equipamentos", "o", "a") & If(oc = 1, "", "s")' in texto['btnDispResumoOcupados']


def test_titulo_que_estica_ao_lado_de_um_botao_pode_encolher():
    # Numa fila, a etiqueta com FillPortions tem largura mínima 150 por omissão e empurra o botão do lado para fora do painel
    # («Novo cliente» cortado com o telemóvel deitado, confirmado no Studio a 15/12)
    vistos = 0
    for nome, c in todos():
        # Só as filas dentro dos painéis (os cabeçalhos do ecrã ocupam a largura toda e não cortam)
        if not (isinstance(nome, str) and nome.endswith('ListaTopo')):
            continue
        filhos = [list(f.items())[0] for f in c.get('Children', [])]
        if not any(f.get('Control', '').startswith('Classic/Button') or f.get('Control', '').startswith('Button') for _, f in filhos):
            continue
        for n, f in filhos:
            fp = f.get('Properties', {})
            if 'Label' in f.get('Control', '') and fp.get('FillPortions', '=0') != '=0':
                vistos += 1
                assert fp.get('LayoutMinWidth') == '=0', n
    assert vistos >= 3


def test_titulos_dos_detalhes_crescem_com_as_linhas():
    # «Escolhe uma reserva na lista» parte em duas linhas com o telemóvel deitado: altura fixa de 32 cortava a de cima
    vistos = set()
    for nome, c in todos():
        if isinstance(nome, str) and re.match(r'lbl\w+DetTitulo$', nome):
            vistos.add(nome)
            assert 'RoundUp(Len(Self.Text)' in c['Properties']['Height'], nome
    assert {'lblResDetTitulo', 'lblPedDetTitulo', 'lblCliDetTitulo', 'lblRecursoDetTitulo'} <= vistos


def test_botoes_que_esticam_numa_fila_podem_encolher():
    # Botões com FillPortions numa fila não encolhem abaixo do mínimo por omissão do Studio: no iPhone ao alto o
    # «Aprovar contas» passava a margem e ficava com os cantos da direita cortados (visto a 16/12)
    for nome, c in todos():
        if not (isinstance(c, dict) and c.get('Control', '').startswith('Classic/Button')):
            continue
        p = c.get('Properties', {})
        if p.get('FillPortions', '=0') != '=0':
            assert p.get('LayoutMinWidth') == '=0', nome
    for n in ('btnPainelConta', 'btnPainelAprovar'):
        (p,) = [c['Properties'] for nome, c in todos() if nome == n]
        assert p['FillPortions'] == '=0' and p['LayoutMinWidth'] == '=0' and 'RoundDown' in p['Width'], n


def test_linhas_das_listas_com_folga_em_baixo_na_lista_estreita():
    # Na lista estreita vão três linhas: nome e detalhe com a largura toda (o detalhe ficava em «· ...») e a pílula por baixo,
    # a 12 px do fundo da linha
    galerias = [(nome, c) for nome, c in todos() if isinstance(nome, str) and re.match(r'gal\w+Lista$', nome)
                and nome != 'galDispLista']  # a Disponibilidade tem cartões de 132 com outro modelo
    assert len(galerias) >= 5
    for nome, c in galerias:
        assert c['Properties']['TemplateSize'] == '=If(Self.Width < 520 + 16, 112, 72)', nome
    estreita = 'Parent.TemplateWidth < 520'
    for nome, c in todos():
        if not (isinstance(nome, str) and nome != 'btnDispGEstado'):
            continue
        p = c.get('Properties', {}) if isinstance(c, dict) else {}
        if re.match(r'btn\w+GEstado$', nome):
            assert p['Y'] == f'=If({estreita}, 72, 22)' and p['Height'] == '=28', nome  # 72 + 28 + 12 = 112
            assert p['X'].startswith(f'=If({estreita}, 21,'), nome  # alinhada com o texto de cima, que tem 5 px de margem interna
        if re.match(r'lbl\w+GInfo$', nome) and nome != 'lblDispGInfo':
            assert p['Width'].startswith(f'=If({estreita}, Parent.TemplateWidth - 32,'), nome


def test_pilulas_com_contorno():
    # Pílula cinzenta numa linha branca e pílula branca na linha escolhida ficavam sem limites visíveis (visto a 16/12)
    vistos = 0
    for nome, c in todos():
        if isinstance(nome, str) and isinstance(c, dict) and re.match(r'btn\w+(GEstado|Estado)$', nome):
            p = c['Properties']
            assert p.get('BorderThickness') == '=1' and p.get('BorderColor', '').startswith('=ColorFade('), nome
            vistos += 1
    assert vistos >= 6


def test_fichas_das_reservas_com_altura_pelas_linhas():
    # «Tipo de pedido» e «Motivo da rejeição» cortavam num rótulo de 120 px com 28 de altura (visto a 16/12)
    vistos = 0
    for nome, c in todos():
        if isinstance(nome, str) and re.match(r'lbl(Res|Ped)Det\w+Rot$', nome):
            assert 'RoundUp(Len(Self.Text)' in c['Properties']['Height'], nome
            vistos += 1
    assert vistos >= 10


def test_cancelar_reserva_pede_motivo():
    (p,) = [c['Properties'] for nome, c in todos() if nome == 'btnResCancelarReserva']
    assert 'Len(Trim(txtResMotivo.Text)) < 3' in p['OnSelect']
    (m,) = [c['Properties'] for nome, c in todos() if nome == 'txtResMotivo']
    assert 'Funcionário' in m['Visible']  # também à vista de quem só pode cancelar


def test_cancelar_reserva_grava_motivo_e_avisa_o_cliente():
    # pedido de 16/12: o cliente recebe e-mail também no cancelamento, com o motivo
    texto = json.dumps(_acoes('EvReq_Reserva_Decidir'), ensure_ascii=False)
    assert "contains(createArray('rejeitar','cancelar')" in texto
    with open(os.path.join(SAIDA_FLUXOS, 'EvReq_Reserva_Decidir.json'), encoding='utf-8') as f:
        d = json.load(f)
    bruto = json.dumps(d, ensure_ascii=False)
    i = bruto.index('"Gravar_cancelar"')
    assert 'motivorejeicao' in bruto[i:i + 600]
    j = bruto.index('"Avisar_cliente"')
    assert "'cancelar'" not in bruto[j:j + 300]
    assert "'cancelada'" in bruto[j:]


def test_nova_reserva_limpa_o_motivo():
    # o motivo escrito numa reserva não pode passar para a reserva nova (Sourcery, PR 28)
    (p,) = [c['Properties'] for nome, c in todos() if nome == 'btnResNova']
    assert 'Reset(txtResMotivo)' in p['OnSelect']


def test_novo_pedido_bate_com_o_fluxo_de_envio():
    """Os tipos e o tamanho que o controlo Anexos aceita são os que o EvReq_Pedido_Enviar aceita, e só o Cliente envia."""
    texto = open(os.path.join(ECRAS, 'scrNovoPedido.pa.yaml'), encoding='utf-8').read()
    script = open(os.path.join(RAIZ, 'dataverse', '08_pedidos_cliente.js'), encoding='utf-8').read()
    tipos_fluxo = re.findall(r"'(\w+)'", re.search(r'const TIPOS = \[([^\]]+)\]', script).group(1))
    controlos_anexos = {n: c for n, c in todos() if c and c['Control'].startswith('ModernAttachments')}
    assert set(controlos_anexos) == {'anxNovFicha', 'anxNovAnexos', 'anxNovJuntar'}
    for nome, c in controlos_anexos.items():
        p = c['Properties']
        assert sorted(re.findall(r'"\.(\w+)"', p['AcceptedFileTypes'])) == sorted(tipos_fluxo), nome
        assert p['MaxAttachmentSize'] == '=20' and 'MAX_BYTES = 20000000' in script, nome
        assert p['Items'] == '=Blank()', nome
    assert controlos_anexos['anxNovFicha']['Properties']['MaxAttachments'] == '=1'
    assert controlos_anexos['anxNovAnexos']['Properties']['MaxAttachments'] == '=4'
    assert 'gblSessao.token, "", "ficha")' in texto and 'gblSessao.token, r.id, "anexo")' in texto
    assert 'gblSessao.perfil <> "Cliente", Navigate(scrPainel' in texto
    assert 'GUID(gblSessao.clienteid)' in texto


def test_ficheiro_vai_ao_fluxo_sem_chave_file():
    """Confirmado no Studio a 16/12: com Run({file: {name, contentBytes}}, …) o Studio dá «coluna contentBytes do tipo
    Blob em falta», com o Value do controlo Anexos e até com uma imagem. Sem a chave file o mesmo valor é aceite."""
    texto = open(os.path.join(ECRAS, 'scrNovoPedido.pa.yaml'), encoding='utf-8').read()
    assert not re.search(r'Run\(\{\s*file\s*:', texto)
    assert re.search(r'EvReq_Pedido_Enviar\.Run\(\{name: [\w.()]+\.DisplayName, contentBytes: [\w.()]+\.Value\}', texto)


def test_icones_existem_no_studio():
    """Icon.Attachment não existe (erro no Studio a 16/12). Só ícones já vistos a funcionar no Studio (View e Hide a 18/12)."""
    validos = {'AddUser', 'ArrowLeft', 'CalendarBlank', 'Cancel', 'Check', 'Clock', 'DetailList', 'Document',
               'DocumentWithContent', 'Folder', 'Hide', 'Home', 'People', 'Person', 'Reload', 'Search', 'View', 'Warning'}
    for nome in os.listdir(ECRAS):
        texto = open(os.path.join(ECRAS, nome), encoding='utf-8').read()
        usados = set(re.findall(r'\bIcon\.(\w+)', texto))
        assert usados <= validos, f'{nome}: ícones por confirmar no Studio {usados - validos}'


def _ecra(nome):
    return open(os.path.join(ECRAS, nome + '.pa.yaml'), encoding='utf-8').read()


def test_entrar_conta_tentativas_e_mostra_bloqueio_com_relogio():
    """Pedido de 18/12: n.º de tentativas falhadas, aviso de bloqueio com data e hora e relógio de 5 minutos."""
    t = _ecra('scrEntrar')
    assert '"Tentativa falhada " & locFalhas & " de 5.' in t
    assert 'r.falha = "bloqueado"' in t and 'DateTimeValue(r.bloqueadoate)' in t
    # contagem local por e-mail escrito (não revela se a conta existe) e bloqueio local igual ao do servidor
    assert 'If(Lower(Trim(txtEntrarEmail.Text)) = locFalhasEmail, locFalhas, 0) + 1' in t
    assert 'DateAdd(Now(), 5, TimeUnit.Minutes)' in t
    assert 'Text(locBloqAte, "dd/mm/yyyy")' in t and 'Text(locBloqAte, "hh:mm:ss")' in t
    assert 'tmrEntrarBloqueio' in t and 'Repeat: =true' in t and 'Duration: =1000' in t
    # o IfError tem os mesmos campos que a resposta do fluxo de entrada
    assert 'falha: "", bloqueadoate: ""}' in t


def test_todos_os_campos_de_palavra_passe_tem_olho():
    for nome in ['scrEntrar', 'scrCriarConta', 'scrRecuperar', 'scrConta']:
        t = _ecra(nome)
        campos = re.findall(r'- (txt\w+):\n\s+Control: Classic/TextInput@[\d.]+\n\s+Properties:\n((?:\s+\w[\w.]*: .*\n)+)', t)
        senhas = [n for n, props in campos if 'TextMode.Password' in props]
        assert senhas, nome
        for n in senhas:
            assert f'Mode: =If(locVer{n[3:]}, TextMode.SingleLine, TextMode.Password)' in t, n
            assert f'ico{n[3:]}Ver:' in t, n


def test_sugestao_de_palavra_passe_so_onde_se_escolhe():
    for nome in ['scrCriarConta', 'scrRecuperar', 'scrConta']:
        t = _ecra(nome)
        assert 'Concat(Sequence(3), Concat(Sequence(5), Mid(a, RandBetween(1, Len(a)), 1)), "-")' in t, nome
        assert 'locSugestao: ""' in t, nome  # limpa antes dos Reset
    assert 'Sequence(3)' not in _ecra('scrEntrar')
    # formato xxxxx-xxxxx-xxxxx: 17 carateres, acima do mínimo de 15, com maiúsculas, minúsculas e algarismos (pedido de
    # 30/12) e sem carateres que se confundem. Cada um aparece uma vez na lista, para saírem todos com a mesma probabilidade
    for nome in ['scrCriarConta', 'scrRecuperar', 'scrConta']:
        alfabeto = re.search(r'With\(\{a: "(\w+)"\}, Concat\(Sequence\(3\)', _ecra(nome)).group(1)
        assert sorted(alfabeto) == sorted(set('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789') - set('IOilo01')), nome


def test_novo_pedido_com_ficha_em_branco_e_formulario_na_app():
    t = _ecra('scrNovoPedido')
    for ext in ['xlsx', 'docx', 'odt', 'pdf']:
        assert f'Launch(locModelos & "/Ficha_pedido_GesEventos.{ext}?download=1")' in t
    assert 'EvReq_Pedido_Modelos.Run(gblSessao.token)' in t
    assert 'EvReq_Pedido_Preencher.Run(gblSessao.token, drpNovTipo.Selected.Value, drpNovRecurso.Selected.Nome, Text(dpkNovData.SelectedDate, "yyyy-mm-dd")' in t
    # nenhum endereço do SharePoint escrito na app
    assert 'sharepoint.com' not in t
    # as fichas em branco do repositório são as que o 07 grava
    pasta = os.path.join(os.path.dirname(ECRAS), '..', 'sharepoint', 'modelos')
    assert sorted(os.listdir(pasta)) == sorted(f'Ficha_pedido_GesEventos.{e}' for e in ['docx', 'odt', 'pdf', 'xlsx'])


def test_accessiblelabel_so_em_controlos_que_o_aceitam():
    """Colar deu PA2108 «Unknown property 'AccessibleLabel'» no Label@2.5.1 e no Classic/Button@2.2.0 (18/12).
    Só ficam os tipos já colados no Studio sem erro com esta propriedade."""
    aceitam = {'Gallery@2.15.0', 'Classic/Icon@2.5.0', 'Classic/TextInput@2.3.2', 'Classic/DropDown@2.3.1',
               'Classic/DatePicker@2.6.0', 'ModernAttachments@1.5.0', 'Rectangle@2.3.0',
               'Image'}  # Image: na lista de propriedades do Microsoft Learn, por confirmar ao colar (24/12)
    def andar(n, nome):
        if isinstance(n, dict):
            if 'Control' in n and 'AccessibleLabel' in (n.get('Properties') or {}):
                assert n['Control'] in aceitam, (nome, n['Control'])
            for v in n.values():
                andar(v, nome)
        elif isinstance(n, list):
            for v in n:
                andar(v, nome)
    for nome in os.listdir(ECRAS):
        if nome.endswith(".pa.yaml"):
            andar(yaml.safe_load(open(os.path.join(ECRAS, nome), encoding="utf-8")), nome)


def test_horas_nao_se_comparam_como_texto():
    """«Tipo de argumento inválido» no btnNovEnviar (18/12): <, <=, >, >= com texto dá erro em Power Fx.
    As listas de horas (HORAS) são texto "hh:mm": comparar pelos minutos (minutos() no gerar.py)."""
    for nome in os.listdir(ECRAS):
        if nome.endswith('.pa.yaml'):
            t = open(os.path.join(ECRAS, nome), encoding='utf-8').read()
            assert not re.search(r'(Inicio|Fim)\.Selected\.Value\s*[<>]', t), nome


def test_entrar_abre_limpo():
    """Pedido de 18/12: depois de Sair, o Entrar não mostra o e-mail anterior."""
    e = yaml.safe_load(open(os.path.join(ECRAS, 'scrEntrar.pa.yaml'), encoding='utf-8'))['Screens']['scrEntrar']['Properties']['OnVisible']
    assert 'Reset(txtEntrarEmail)' in e and 'Reset(txtEntrarPassword)' in e and 'locVerEntrarPassword: false' in e


def test_ficha_excel_lista_de_recursos_e_07_igual_ao_repositorio():
    """A ficha Excel em branco tem a folha «Pedido» que o serviço lê e a folha escondida «Listas» com a tabela tblRecursos,
    que o fluxo EvReq_Modelos_Recursos reescreve. O campo Recurso tem lista (aviso, não erro). O 07 grava este mesmo ficheiro."""
    import base64
    from openpyxl import load_workbook
    pasta = os.path.join(os.path.dirname(ECRAS), '..', 'sharepoint')
    xlsx = os.path.join(pasta, 'modelos', 'Ficha_pedido_GesEventos.xlsx')
    wb = load_workbook(xlsx)
    assert wb.sheetnames == ['Pedido', 'Listas'] and wb['Listas'].sheet_state == 'hidden'
    assert [wb['Pedido'][f'A{r}'].value for r in range(6, 15)] == ['Tipo de pedido', 'Recurso', 'Data', 'Início', 'Fim', 'Pessoas',
                                                                   'Equipamento extra', 'Observações', 'Contacto']
    t = wb['Listas'].tables['tblRecursos']
    assert [c.name for c in t.tableColumns] == ['Recurso', 'Lote'] and t.ref.startswith('A1:B')
    assert wb.defined_names['ListaRecursos'].attr_text == 'tblRecursos[Recurso]'
    dv = [d for d in wb['Pedido'].data_validations.dataValidation if str(d.sqref) == 'B7']
    assert len(dv) == 1 and dv[0].type == 'list' and dv[0].formula1 == 'ListaRecursos' and dv[0].errorStyle == 'warning'
    js = open(os.path.join(pasta, '07_site_pedidos.js'), encoding='utf-8').read()
    b64 = re.search(r"\['Ficha_pedido_GesEventos\.xlsx', '([A-Za-z0-9+/=]+)'", js).group(1)
    assert base64.b64decode(b64) == open(xlsx, 'rb').read()


def test_fichas_word_odt_pdf_com_o_que_o_servico_le_e_07_igual_ao_repositorio():
    """Desenho novo (18/12) sem mexer no que o /api/ler-ficha lê: no Word e no ODT uma só tabela «Campo | Valor» com os
    9 rótulos sozinhos na célula (no ODT a tabela chama-se «Pedido»), no PDF os mesmos campos de texto. O 07 grava estes ficheiros."""
    import base64, zipfile
    from pypdf import PdfReader
    pasta = os.path.join(os.path.dirname(ECRAS), '..', 'sharepoint')
    mod = lambda e: os.path.join(pasta, 'modelos', f'Ficha_pedido_GesEventos.{e}')
    rotulos = ['Campo', 'Tipo de pedido', 'Recurso', 'Data', 'Início', 'Fim', 'Pessoas', 'Equipamento extra', 'Observações', 'Contacto']
    limpa = lambda x: re.sub(r'<[^>]+>', '', x)
    doc = zipfile.ZipFile(mod('docx')).read('word/document.xml').decode('utf-8')
    assert len(re.findall(r'<w:tbl>', doc)) == 1
    linhas = [[limpa(c) for c in re.findall(r'<w:tc>.*?</w:tc>', tr)] for tr in re.findall(r'<w:tr[ >].*?</w:tr>', doc)]
    assert [l[0] for l in linhas] == rotulos and all(len(l) == 2 for l in linhas) and linhas[0][1] == 'Valor'
    assert all(l[1] == '' for l in linhas[1:])
    odt = zipfile.ZipFile(mod('odt')).read('content.xml').decode('utf-8')
    assert len(re.findall(r'<table:table ', odt)) == 1 and 'table:name="Pedido"' in odt
    linhas = [[limpa(c) for c in re.findall(r'<table:table-cell .*?</table:table-cell>', tr)] for tr in re.findall(r'<table:table-row[ >].*?</table:table-row>', odt)]
    assert [l[0] for l in linhas] == rotulos and all(len(l) == 2 for l in linhas) and all(l[1] == '' for l in linhas[1:])
    assert zipfile.ZipFile(mod('odt')).namelist()[0] == 'mimetype'
    campos = PdfReader(mod('pdf')).get_fields()
    assert list(campos) == ['tipo_pedido', 'recurso', 'data', 'hora_inicio', 'hora_fim', 'pessoas', 'equipamento_extra', 'observacoes', 'contacto']
    assert all(c.get('/FT') == '/Tx' for c in campos.values())
    js = open(os.path.join(pasta, '07_site_pedidos.js'), encoding='utf-8').read()
    for e in ('docx', 'odt', 'pdf'):
        b64 = re.search(r"\['Ficha_pedido_GesEventos\.%s', '([A-Za-z0-9+/=]+)'" % e, js).group(1)
        assert base64.b64decode(b64) == open(mod(e), 'rb').read(), e


def test_pedidos_dos_clientes_so_equipa_e_reserva_ligada_ao_pedido():
    """C2: o ecrã da equipa só lê os pedidos com sessão de Funcionário ou Gestor, trata-os pelo EvReq_Pedido_Decidir (começar a
    tratar e recusar, com motivo e dois toques), e «Criar reserva» passa o pedido ao ecrã Reservas, que depois de registar liga
    o pedido à reserva (converter) e sai do modo «a partir do pedido» ao limpar o registo."""
    t = _ecra('scrPedidosClientes')
    assert '!(gblSessao.perfil in ["Funcionário", "Gestor"]), Navigate(scrPainel' in t
    assert "=If(gblSessao.perfil in [\"Funcionário\", \"Gestor\"], Switch(" in t
    assert 'EvReq_Pedido_Decidir.Run(gblSessao.token, Text(locPcl.\'Pedido do cliente\'), "analisar"' in t
    assert 'EvReq_Pedido_Decidir.Run(gblSessao.token, Text(locPcl.\'Pedido do cliente\'), "recusar"' in t
    assert 'locConfirmar <> "recusar"' in t and 'Len(Trim(txtPclMotivo.Text)) < 3' in t
    assert 'Set(gblDoPedido, {pedido: Text(locPcl.\'Pedido do cliente\')' in t and 'Navigate(scrReservas' in t
    assert 'galPclFicheiros' in t and 'galNovFicheiros' not in t and 'locEnv' not in t
    r = _ecra('scrReservas')
    assert 'EvReq_Pedido_Decidir.Run(gblSessao.token, gblDoPedido.pedido, "converter", r.id, "")' in r
    assert 'If(drpResOrigem.Selected.Value = "Área do cliente", "app"' in r
    assert r.count('Set(gblDoPedido, Blank())') >= 3  # limpar o registo (Nova e Cancelar), escolher uma reserva e depois de ligar
    for padrao in ('Coalesce(gblDoPedido.cliente, "")', 'Coalesce(gblDoPedido.dia, Today())', 'Coalesce(gblDoPedido.inicio, "09:00")', 'Coalesce(gblDoPedido.fim, "18:00")'):
        assert padrao in r, padrao


def test_horas_do_pedido_caem_na_lista_das_reservas():
    """A hora lida arredonda para a meia hora da lista (07:00 a 23:00): início para baixo, fim para cima."""
    sys.path.insert(0, os.path.join(RAIZ, 'app'))
    import gerar
    def simula(h, para_cima):
        if not re.fullmatch(r'\d{2}:\d{2}', h):
            return '18:00' if para_cima else '09:00'
        m = int(h[:2]) * 60 + int(h[3:])
        meia = (math.ceil(m / 30) if para_cima else math.floor(m / 30)) * 30
        m = max(450 if para_cima else 420, min(1380 if para_cima else 1350, meia))
        return f'{m // 60:02d}:{m % 60:02d}'
    import math
    assert [simula(h, False) for h in ('09:15', '06:00', '23:30', 'x')] == ['09:00', '07:00', '22:30', '09:00']
    assert [simula(h, True) for h in ('17:10', '23:45', '07:00')] == ['17:30', '23:00', '07:30']
    f = gerar.hora_para_lista('h', False, '09:00')
    assert 'RoundDown' in f and 'Max(420, Min(1350' in f and '"09:00"' in f
    f = gerar.hora_para_lista('h', True, '18:00')
    assert 'RoundUp' in f and 'Max(450, Min(1380' in f and '"18:00"' in f


def test_formulas_com_parenteses_e_chavetas_equilibrados():
    """Uma fórmula com «)» ou «}» fora do sítio só se vê ao colar no Studio (16 erros no btnResRegistar a 21/12, de um % do
    Python aplicado antes da concatenação). Fora das aspas, cada (, { e [ fecha pela ordem certa."""
    pares = {')': '(', '}': '{', ']': '['}
    def verificar(formula, onde):
        pilha, aspas, antes = [], False, '='
        for ch in formula:
            if ch == '"':
                # um texto logo a seguir a um fecho, sem operador no meio ( )" " ), também é erro
                assert aspas or antes not in ')}]', f'{onde}: texto colado a «{antes}»'
                aspas = not aspas
            elif not aspas and ch in pares:
                assert antes not in '&+,', f'{onde}: «{antes}{ch}» (falta o que vem depois do operador)'
            if not aspas and not ch.isspace() and ch != '"':
                antes = ch
            elif ch == '"' and not aspas:
                antes = '"'
            if ch == '"':
                continue
            if not aspas and ch in '({[':
                pilha.append(ch)
            elif not aspas and ch in pares:
                assert pilha and pilha[-1] == pares[ch], f'{onde}: «{ch}» fora do sítio'
                pilha.pop()
        assert not pilha and not aspas, f'{onde}: por fechar {pilha}'
    def andar(no, onde):
        if isinstance(no, dict):
            for k, v in no.items():
                andar(v, f'{onde}.{k}')
        elif isinstance(no, list):
            for x in no:
                andar(x, onde)
        elif isinstance(no, str) and no.startswith('='):
            verificar(no, onde)
    for nome in os.listdir(ECRAS):
        if nome.endswith('.pa.yaml'):
            andar(yaml.safe_load(open(os.path.join(ECRAS, nome), encoding='utf-8')), nome)


def test_os_meus_pedidos_mostra_pedidos_e_reservas_ligados():
    """Pedido de 21/12: o Cliente vê o estado dos pedidos em Os meus pedidos (não só no Enviar pedido), com pílulas para as
    reservas, e salta do pedido convertido para a reserva e da reserva para o pedido de origem."""
    ped = open(os.path.join(ECRAS, 'scrPedidos.pa.yaml'), encoding='utf-8').read()
    for texto in ('galPedPedidos:', 'galPedLista:', '"Pedidos"', '"Em curso"', '"Reservas"', 'btnPedVerReserva:', 'btnPedVerPedido:',
                  'galPedPFicheiros:', 'EvReq_Pedido_Modelos.Run(', 'locFiltro: "Pedidos"'):
        assert texto in ped, texto
    assert "LookUp('Pedidos do cliente', Reserva.Reserva = g)" in ped
    assert 'EvReq_Pedido_Decidir' not in ped and 'EvReq_Reserva_' not in ped  # o Cliente só lê


def test_sessao_dura_2_horas():
    """Pedido de 21/12: a sessão passa de 8 para 2 horas (o fluxo grava a hora de fim, a app lê-a da resposta)."""
    fluxos = open(os.path.join(os.path.dirname(__file__), '..', 'dataverse', '03_fluxos.js'), encoding='utf-8').read()
    assert "addHours(utcNow(),2)" in fluxos and "addHours(utcNow(),8)" not in fluxos


def _modo_de(texto, nome):
    """A fórmula DisplayMode de um controlo, lida no YAML do ecrã."""
    bloco = re.split(r'\n\s*- \w+:\n', texto.split(f'- {nome}:\n', 1)[1], maxsplit=1)[0]
    return re.search(r'DisplayMode: (.+)', bloco).group(1)


def test_reserva_do_pedido_confirma_que_ninguem_o_tratou():
    """Revisão de 21/12: com o pedido já convertido ou recusado por outra pessoa, o Registar criava a reserva e só depois o
    Decidir recusava, deixando uma reserva sem pedido. Agora relê o pedido antes de criar, e o cliente fica preso ao do pedido."""
    res = open(os.path.join(ECRAS, 'scrReservas.pa.yaml'), encoding='utf-8').read()
    antes = res.index("If(!IsBlank(gblDoPedido), IfError(Refresh('Pedidos do cliente'), false));")
    assert antes < res.index('EvReq_Reserva_Criar.Run(')
    assert 'Este pedido já foi tratado por outra pessoa' in res
    # só o cliente fica preso ao pedido. A 21/12 o mesmo bloqueio foi parar também à lista dos recursos, e deixou de se poder
    # juntar ou trocar recursos numa reserva criada a partir de um pedido (visto a 24/12)
    assert _modo_de(res, 'drpResCliente') == '=If(locAOcupado || !IsBlank(gblDoPedido), DisplayMode.Disabled, DisplayMode.Edit)'
    for nome in ('drpResOrigem', 'dpkResData', 'drpResInicio', 'drpResFim', 'drpResRecurso', 'txtResQtd', 'btnResJuntar', 'txtResObs', 'btnResRegistar'):
        assert _modo_de(res, nome) == '=If(locAOcupado, DisplayMode.Disabled, DisplayMode.Edit)', nome



def test_saidas_so_para_a_equipa_e_com_as_regras_do_fluxo():
    """D1 (RF12): o ecrã das saídas só abre à equipa, chama o EvReq_Saida_Registar nas duas ações e procura pelo número ou
    pelo código. O leitor de QR vem no YAML igual ao da exportação, para o ecrã se poder colar inteiro: o OnScan grava locCodigo."""
    t = _ecra('scrSaidas')
    assert '!(gblSessao.perfil in ["Funcionário", "Gestor"]), Navigate(scrPainel' in t
    assert 'EvReq_Saida_Registar.Run(gblSessao.token, Text(locSai.Reserva), "saida", JSON(' in t
    assert 'EvReq_Saida_Registar.Run(gblSessao.token, Text(locSai.Reserva), "devolucao", JSON(' in t
    assert 'Default: =locCodigo' in t
    novo, app = [dict(controlos(yaml.safe_load(texto)['Screens']['scrSaidas']['Children']))
                 for texto in (t, open(os.path.join(RAIZ, '..', 'src', 'app', 'scrSaidas.pa.yaml'), encoding='utf-8').read())]
    assert novo['bcrSaiLer'] == app['bcrSaiLer']
    # o rótulo e o campo do código também ficam como estão na app, para colar o ecrã não os mudar (30/12)
    for nome, props in (('lblSaiCodigoRot', ('Height', 'Text', 'VerticalAlign')), ('txtSaiCodigo', ('AlignInContainer', 'Height', 'Width'))):
        for prop in props:
            assert novo[nome]['Properties'].get(prop) == app[nome]['Properties'].get(prop), (nome, prop)
    assert "LookUp(Recursos, 'Código' = c)" in t and "LookUp(Reservas, 'Número' = c)" in t
    # a ajuda diz o nome da opção entre aspas, para não se ler como parte da frase
    assert 'Com «Ainda não volta», o recurso continua fora.' in novo['lblSaiDetSub']['Properties']['Text']
    # as opções da devolução batem com os estados que o fluxo aceita
    assert '"Com danos", "danos", "Em falta", "falta", "bom"' in t and '"Ainda não volta"' in t
    fluxo = json.dumps(_acoes('EvReq_Saida_Registar'), ensure_ascii=False)
    assert "createArray('bom','danos','falta')" in fluxo
    # a lista «Para sair» abre 24 horas antes, como o fluxo
    assert "'Início' <= DateAdd(Now(), 1, TimeUnit.Days)" in t and 'addHours(' in fluxo and ",-24)" in fluxo
    # o QR também só encontra reservas Confirmadas dentro das 24 horas, e uma procura que falha limpa a reserva escolhida
    assert "Confirmada && 'Início' <= DateAdd(Now(), 1, TimeUnit.Days) && Fim > Now()" in t
    assert '=UpdateContext({locSai: Blank()});' in t
    # os consumíveis também podem ficar fora, e só os que voltam agora seguem para o fluxo
    assert '["Volta agora", "Ainda não volta"]' in t and "drpSaiLVolta.Selected.Value <> \"Ainda não volta\"), {linha:" in t
    # o acertar repara uma gravação a meio: não leva linhas e o fluxo aceita-o
    assert 'Text(locSai.Reserva), "acertar", "[]")' in t and "'acertar'" in fluxo


def test_alertas_so_para_o_gestor_e_com_as_regras_do_resumo():
    """D2 (RF15, RF21): o ecrã dos alertas só abre ao Gestor, calcula os mesmos quatro alertas que o resumo diário por e-mail
    e repõe o stock pelo EvReq_Stock_Repor. As ligações para Saídas, Reservas e Recursos passam pelas variáveis gblAbrir…,
    que esses ecrãs leem e limpam depois da guarda."""
    t = _ecra('scrAlertas')
    assert 'gblSessao.perfil <> "Gestor", Navigate(scrPainel' in t
    assert 'EvReq_Stock_Repor.Run(gblSessao.token, Text(locAleRec.Recurso), Trim(txtAleRepor.Text))' in t
    assert "Coalesce(Stock, 0) < Coalesce('Stock mínimo', 0)" in t
    assert "'Estado da reserva' = 'Estado da reserva (Reservas)'.'Em uso', Fim < Now()" in t
    assert "'Início' < DateAdd(Now(), 1, TimeUnit.Days)" in t
    # os conflitos guardam só valores simples e o registo relê-se ao escolher
    assert 'reservaid: a.Reserva' in t and 'LookUp(Reservas, Reserva = g)' in t
    resumo = open(os.path.join(SAIDA_FLUXOS, 'EvReq_Alertas_Resumo.json'), encoding='utf-8').read()
    assert 'addHours(utcNow(),24)' in resumo and 'gev_Recurso/gev_estado ne 727270000' in resumo
    for ecra, var in [('scrSaidas', 'gblAbrirReserva'), ('scrReservas', 'gblAbrirReserva'), ('scrRecursos', 'gblAbrirRecurso')]:
        e = _ecra(ecra)
        assert f'If(!IsBlank({var}), UpdateContext(' in e and f'Set({var}, Blank())' in e, ecra
    assert 'Set(gblAbrirReserva, locAleRes); Navigate(scrSaidas' in t and 'Set(gblAbrirRecurso, locAleRec); Navigate(scrRecursos' in t


def test_estatisticas_so_para_o_gestor_e_exportam_as_linhas_das_barras():
    """D3 (RF18): o ecrã só abre ao Gestor, conta as seis dimensões do período e manda ao EvReq_Estatisticas_Exportar as
    mesmas linhas que desenham as barras. Pedidos e ficheiros filtram-se por createdon (nome lógico, igual em qualquer língua)."""
    t = _ecra('scrEstatisticas')
    assert 'gblSessao.perfil <> "Gestor", Navigate(scrPainel' in t
    for dim in ['Tipo de pedido', 'Origem', 'Estado da reserva', 'Cliente', 'Estado do pedido', 'Tipo de ficheiro']:
        assert f'{{dimensao: "{dim}", valor: x.' in t and f'Filter(colEstGrupos, dimensao = "{dim}")' in t, dim
    assert 'FirstN(Sort(AddColumns(GroupBy(colEstRes, cliente, g), n, CountRows(g)), n, SortOrder.Descending), 10)' in t
    assert "createdon >= d1, createdon < d2" in t and "'Início' >= d1, 'Início' < d2" in t
    assert 'EvReq_Estatisticas_Exportar.Run(gblSessao.token, locEstPeriodo, JSON(colEstGrupos, JSONFormat.Compact))' in t
    # enquanto a primeira conta não acaba o período está vazio: não se lê «Período de .»
    resumo = next(c for n, c in todos() if n == 'lblEstResumo')['Properties']['Text']
    assert resumo.startswith('=If(IsBlank(locEstPeriodo), "A calcular o período.", "Período de " & locEstPeriodo & ".")'), resumo
    fluxo = json.dumps(_acoes('EvReq_Estatisticas_Exportar'), ensure_ascii=False)
    assert "item()?['dimensao']" in fluxo and "item()?['valor']" in fluxo and "item()?['n']" in fluxo


def test_observacoes_contam_as_mudancas_de_linha():
    """24/12: na R-1074 as observações (várias linhas curtas) apareciam cortadas, porque a altura só contava os carateres."""
    vistos = set()
    for nome, c in todos():
        if isinstance(nome, str) and re.match(r'lbl(Res|Ped|PedP|Pcl|Sai|Nov)Det(Obs|Motivo)$', nome):
            assert 'Sum(Split(Self.Text, Char(10)), RoundUp(Max(1, Len(Value)) * 10 /' in c['Properties']['Height'], nome
            vistos.add(nome)
    assert {'lblResDetObs', 'lblPedDetObs', 'lblPedPDetObs', 'lblPclDetObs', 'lblSaiDetObs', 'lblNovDetObs'} <= vistos, vistos


def test_graficos_das_estatisticas():
    """24/12: dois gráficos por linha, percentagem sobre o total do período e estados pela ordem do processo com a sua cor.
    Um estado novo no modelo tem de entrar na ordem, senão ficava no fim e verde."""
    t = {n: c for n, c in todos() if c}
    for suf, col in [('Tipo', 'colEstRes'), ('Cliente', 'colEstRes'), ('Pedidos', 'colEstPed')]:
        assert f'/ Max(1, CountRows({col}))' in t[f'lblEst{suf}N']['Properties']['Text'], suf
    modelos = ''.join(open(os.path.join(os.path.dirname(__file__), '..', 'dataverse', f), encoding='utf-8').read() for f in ('01_modelo.js', '08_pedidos_cliente.js'))
    for suf, padrao in [('Estado', r"'Estado da reserva', \[([^\]]+)\]"), ('Pedidos', r"ESTADOS_PEDIDO = \[([^\]]+)\]")]:
        for n, estado in enumerate(re.findall(r"'([^']+)'", re.search(padrao, modelos).group(1)), 1):
            assert f'"{estado}", {n}' in t[f'galEst{suf}']['Properties']['Items'], estado
    # A cor segue o valor: cada opção do modelo tem a sua, na forma que a desenha
    for controlo, prop, padrao in [('recEstTipoCor', 'Fill', r"'Tipo de pedido', \[([^\]]+)\]"), ('recEstOrigemCor', 'Fill', r"'Origem', \[([^\]]+)\]"),
                                   ('recEstEstadoBarra', 'Fill', r"'Estado da reserva', \[([^\]]+)\]"), ('recEstPedidosCor', 'Fill', r"ESTADOS_PEDIDO = \[([^\]]+)\]"),
                                   ('imgEstTipo', 'Image', r"'Tipo de pedido', \[([^\]]+)\]"), ('imgEstOrigem', 'Image', r"'Origem', \[([^\]]+)\]"),
                                   ('imgEstPedidos', 'Image', r"ESTADOS_PEDIDO = \[([^\]]+)\]")]:
        for opcao in re.findall(r"'([^']+)'", re.search(padrao, modelos).group(1)):
            assert re.search(f'"{re.escape(opcao)}", "#[0-9A-F]{{6}}"', t[controlo]['Properties'][prop]), (controlo, opcao)
    for i in (1, 2, 3):
        assert t[f'conEstPar{i}']['Properties']['LayoutWrap'] == '=true'
    # Um decimal ficaria com vírgula em português e estragava o desenho: as contas que entram no SVG são arredondadas
    for img in ('imgEstTempo', 'imgEstTipo', 'imgEstOrigem', 'imgEstPedidos', 'imgEstFicheiros'):
        f = t[img]['Properties']['Image']
        assert 'EncodeUrl("<svg' in f and 'Round' in f, img


def test_separadores_do_mesmo_grupo_com_a_mesma_largura():
    """No iPhone (22/12) as pílulas de filtro tinham larguras diferentes e uma ficava sozinha na segunda fila. Agora cada grupo
    é uma grelha: todas com a mesma largura, calculada pela largura do contentor, e a altura pelas filas."""
    grupos = {}
    for nome, corpo in todos():
        if corpo and re.match(r'^con\w+Separadores$', nome) and 'Children' in corpo:
            larguras = {list(f.values())[0]['Properties']['Width'] for f in corpo['Children']}
            grupos[nome] = (larguras, corpo['Properties']['Height'])
    assert len(grupos) >= 8, sorted(grupos)
    for nome, (larguras, altura) in grupos.items():
        assert len(larguras) == 1, (nome, larguras)
        assert next(iter(larguras)).startswith('=With({c: RoundUp('), nome
        assert altura.endswith('* 48 - 4'), (nome, altura)


def test_saidas_no_telemovel_sem_textos_cortados():
    """iPhone (22/12): o título e o rótulo do código partiam em duas linhas com altura de uma, e o campo do código ficava com
    80 px entre o Procurar e o leitor de QR."""
    t = {n: c for n, c in todos() if c}
    assert t['lblSaiTitulo']['Properties']['Height'].startswith('=Max(32, 4 + 26 * RoundUp(')
    assert t['conSaiListaTopo']['Properties']['Height'] == '=Max(48, lblSaiTitulo.Height + 4)'
    assert t['lblSaiCodigoRot']['Properties']['Text'] == '="Reserva ou código da etiqueta"'
    assert t['conSaiProcura']['Properties']['LayoutWrap'] == '=true'
    assert t['txtSaiCodigo']['Properties']['FillPortions'] == '=0'
    assert 'Parent.Width - 4' in t['txtSaiCodigo']['Properties']['Width']
    assert t['btnResCancelarReserva']['Properties']['Width'] == '=If(Parent.Width - 40 < 2 * 150 + 8 + 2, Parent.Width - 42, 2 * 150 + 8)'


def test_dados_de_teste_13_correm_a_seco():
    """O 13_dados_testes.js contra um Dataverse em memória: 17 reservas com linhas, sem sobreposições, faturas com IVA, idempotente."""
    r = subprocess.run(['node', os.path.join(RAIZ, 'testes', 'dados13.mjs')], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr


def test_menu_lateral_dentro_da_margem_e_com_todas_as_areas_a_vista():
    # A galeria do menu ficava com os 320 px mínimos do Studio, mais larga do que o menu, e as linhas fixas de 46 px
    # deixavam as últimas áreas do Gestor escondidas (visto a 24/12)
    p = {nome: c['Properties'] for nome, c in todos() if isinstance(nome, str) and re.match(r'(gal|btn|ico|con)Nav\w+$', nome)}
    menus = [n[len('galNav'):] for n in p if n.startswith('galNav')]
    assert len(menus) == 13
    for s in menus:
        gal, item = p[f'galNav{s}'], p[f'btnNav{s}Item']
        assert gal['LayoutMinWidth'] == '=0' and p[f'conNav{s}Sep']['LayoutMinWidth'] == '=0', s
        assert gal['TemplateSize'].startswith('=Max(34, Min(46, RoundDown(Self.Height / Switch(gblSessao.perfil, "Gestor", 11, "Funcionário", 8, 3)'), s
        assert gal['ShowScrollbar'] == '=Self.TemplateHeight <= 34', s
        assert item['Height'] == '=Parent.TemplateHeight - 4' and p[f'icoNav{s}Item']['Y'] == '=Parent.TemplateHeight / 2 - 10', s
        # «Pedidos dos clientes» a negrito numa linha: 183 px com a Open Sans, a letra da app num Mac ou num iPad (30/12)
        assert item['PaddingRight'] == '=0' and 256 - 2 * 14 - int(item['PaddingLeft'][1:]) >= 183 and p[f'conNav{s}']['Width'] == '=256', s
        # Com a barra de deslocamento à vista (linhas no mínimo de 34) sobram menos 15 px. A letra desce 1 ponto: com 14 o nome da área
        # aberta partia-se em duas linhas, cortadas em cima e em baixo, numa janela com pouca altura (30/12)
        assert item['Size'] == '=If(Parent.TemplateHeight <= 34, evTamCorpo - 1, evTamCorpo)', s
        assert 256 - 2 * 14 - 15 - int(item['PaddingLeft'][1:]) >= 183 * 13 / 14, s


def test_graficos_das_estatisticas_cabem_no_telemovel():
    # Sem LayoutMinWidth 0 a galeria fica com 320 px e a percentagem saía do cartão num telemóvel de 390 px. O título do
    # cartão tem 32 px de altura, uma linha (visto a 24/12)
    p = {nome: c['Properties'] for nome, c in todos() if isinstance(nome, str)}
    galerias = [n for n in p if re.match(r'galEst\w+$', n)]
    assert len(galerias) >= 5
    for n in galerias:
        assert p[n]['LayoutMinWidth'] == '=0', n
    for n in (n for n in p if re.match(r'lblEst(Tipo|Origem|Estado|Cliente|Pedidos|Ficheiros)Titulo$', n)):
        assert len(p[n]['Text']) - 3 <= len('Reservas por cliente (top 10)'), n


def test_filas_de_botoes_com_folga_para_o_contorno():
    """O contorno do botão clássico desenha-se por fora da caixa. Encostado ao cimo do contentor desaparecia: «Juntar à reserva»,
    os separadores e «Cancelar» ficavam sem a linha de cima (visto a 24/12)."""
    vistos = 0
    for nome, c in todos():
        if not (c and isinstance(nome, str) and 'Children' in c and c.get('Control', '').startswith('GroupContainer')):
            continue
        p = c['Properties']
        botoes = [list(f.values())[0]['Properties'] for f in c['Children'] if 'Button' in list(f.values())[0]['Control']]
        if re.match(r'con\w+(Separadores|Acoes|Decidir|Juntar|Modos)$', nome) and botoes:
            assert int(p.get('PaddingTop', '=0')[1:]) >= 2, nome
            assert int(p.get('PaddingLeft', '=0')[1:]) >= 1, nome
            vistos += 1
    assert vistos >= 15, vistos


def test_nenhum_botao_com_contorno_encostado_ao_contentor():
    """Rever todas as pílulas (pedido de 28/12, depois de «Pedir acesso» aparecer sem a linha de baixo): nenhum botão pode ter
    a altura toda do contentor em linha sem folga em cima e em baixo. Fica de fora o logótipo, que não tem contorno."""
    vistos = 0
    for nome, c in todos():
        if not (c and isinstance(nome, str) and c.get('Children') and c.get('Control', '').startswith('GroupContainer')):
            continue
        p = c['Properties']
        if p.get('LayoutDirection') == '=LayoutDirection.Vertical':
            continue
        for f in c['Children']:
            (b, d), = f.items()
            q = d.get('Properties', {})
            if 'Button' not in d.get('Control', '') or q.get('BorderThickness') == '=0':
                continue
            alt, alt_b = p.get('Height', ''), q.get('Height', '=0')[1:]
            minimo = re.match(r'=(?:Max\()?(\d+)(?:,|$)', alt)
            if minimo and alt_b.isdigit() and int(minimo.group(1)) - int(alt_b) >= 4 and p.get('LayoutAlignItems') == '=LayoutAlignItems.Center':
                continue  # centrado e com espaço de sobra
            assert int(p.get('PaddingTop', '=0')[1:]) >= 2, (nome, b)
            if re.fullmatch(r'=\d+', alt) and alt_b.isdigit():
                assert int(alt[1:]) >= int(alt_b) + 4, (nome, b)
            vistos += 1
    assert vistos >= 40, vistos


def test_pedir_acesso_e_recuperar_abrem_limpos():
    # Visto a 28/12: depois de pedir uma conta, voltar a «Pedir acesso» mostrava o nome e o e-mail do pedido anterior
    t = {n: c for n, c in todos() if c}
    ler = lambda n: yaml.safe_load(open(os.path.join(ECRAS, f'{n}.pa.yaml'), encoding='utf-8'))['Screens'][n]['Properties']['OnVisible']
    for ecra, campos in {'scrCriarConta': ['txtCriarNome', 'txtCriarEmail', 'drpCriarPerfil', 'txtCriarPassword', 'txtCriarConfirmar'],
                         'scrRecuperar': ['txtRecEmail', 'txtRecCodigo', 'txtRecNova', 'txtRecConfirmar']}.items():
        for campo in campos:
            assert campo in t and f'Reset({campo})' in ler(ecra), campo


def test_saudacao_do_painel_com_altura_da_letra():
    # A 26 pontos a linha tem 42 px mais 10 de margem: com 40 px a vírgula da saudação ficava cortada (visto a 24/12)
    t = {n: c for n, c in todos() if c}
    assert t['lblPainelOla']['Properties']['Height'].startswith('=10 + RoundUp(Self.Size * 1.6, 0) * RoundUp(')


def test_cartao_de_entrada_estreito_e_ao_centro():
    # Visto a 28/12 na app publicada: sem AlignInContainer o Studio estica o cartão e a largura de 460 não conta
    t = {n: c for n, c in todos() if c}
    for s in ['Entrar', 'CriarConta', 'Recuperar']:
        p = t[f'con{s}Cartao']['Properties']
        assert p.get('AlignInContainer') == '=AlignInContainer.Center' and p['Width'] == '=Min(460, Parent.Width - 32)', s
    # O título mais comprido não pode ficar cortado: letra mais pequena e altura que acompanha o texto
    assert t['lblRecuperarTitulo']['Properties'].get('AutoHeight') == '=true'
    assert 'lblRecuperarTitulo.Height' in t['conRecuperarCartao']['Properties']['Height']


def test_os_emails_vao_para_o_endereco_da_conta_e_sem_html_de_quem_escreveu():
    """O Dataverse não distingue acentos ao comparar textos: «joão@» encontra a conta «joao@». O código de recuperação e o aviso
    ao dono seguem por isso para o endereço gravado na conta, e nunca para o que foi escrito na app. O nome, o e-mail e o motivo
    que alguém escreveu entram nos e-mails sem marcas de HTML."""
    gravado = "@{first(outputs('Procurar')?['body/value'])?['gev_email']}"
    for fluxo, acao in (('EvReq_Recuperar_Pedir', 'Enviar_codigo'), ('EvReq_Conta_Criar', 'Avisar_dono')):
        a = _todas_as_acoes(fluxo)
        assert a[acao]['inputs']['parameters']['emailMessage/To'] == gravado, fluxo
        assert 'gev_email' in a['Procurar']['inputs']['parameters']['$select'].split(','), fluxo
    corpo = _todas_as_acoes('EvReq_Conta_Criar')['Avisar_gestores']['inputs']['parameters']['emailMessage/Body']
    assert corpo.count("'&lt;'") == 2, 'o nome e o e-mail escritos por quem pediu'
    assert "'&lt;'" in _todas_as_acoes('EvReq_Conta_Decidir')['Email_recusar']['inputs']['parameters']['emailMessage/Body']


def test_o_codigo_errado_responde_como_uma_conta_que_nao_existe():
    """Na recuperação, o código errado de uma conta que existe e um e-mail sem conta recebem a mesma resposta."""
    respostas = {n: a['inputs']['body']['mensagem'] for n, a in _todas_as_acoes('EvReq_Recuperar_Definir').items() if a['type'] == 'Response'}
    codigo = {n: m for n, m in respostas.items() if 'ódigo' in m}
    assert 'Responder_codigo_errado' in codigo and len(codigo) >= 2 and len(set(codigo.values())) == 1, codigo


def test_nada_escrito_numa_conta_fica_para_a_seguinte():
    """No mesmo separador pode entrar outra pessoa: as palavras-passe, o formulário por enviar e o pedido a meio não passam."""
    abrir = lambda nome: _ecra(nome).split('OnVisible:')[1].split('Children:')[0]
    conta = abrir('scrConta')
    for campo in ('txtContaAtual', 'txtContaNova', 'txtContaConfirmar'):
        assert f'Reset({campo})' in conta, campo
    novo = abrir('scrNovoPedido')
    assert 'If(locQuem <> gblSessao.utilizadorid,' in novo
    for campo in ('anxNovFicha', 'anxNovAnexos', 'anxNovJuntar', 'txtNovObs', 'txtNovContacto', 'txtNovEquip', 'txtNovPessoas'):
        assert f'Reset({campo})' in novo, campo
    entrar = abrir('scrEntrar')
    for v in ('gblDoPedido', 'gblAbrirReserva', 'gblAbrirRecurso'):
        assert f'Set({v}, Blank())' in entrar, v
    # uma palavra-passe errada noutra conta não herda o relógio da conta que ficou bloqueada
    assert re.search(r'UpdateContext\(\{locFalhas: n, locFalhasEmail: [^}]*, locBloqAte: Blank\(\)\}\)', _ecra('scrEntrar'))


def test_as_listas_releem_se_ao_abrir_o_ecra():
    """Uma app de tela só volta a pedir os dados com Refresh. Quem abre os pedidos ou a Disponibilidade vê o que outra conta gravou."""
    esperado = {'scrPedidosClientes': ["'Pedidos do cliente'", "'Ficheiros dos pedidos'"], 'scrPedidos': ["'Pedidos do cliente'", "'Ficheiros dos pedidos'", 'Reservas'],
                'scrDisponibilidade': ['Reservas', "'Linhas de reserva'", 'Recursos']}
    for nome, tabelas in esperado.items():
        guarda = _ecra(nome).split(f"tmr{nome.replace('scr', '')}Guarda:")[1].split('Start: =locGuarda')[0]
        for tab in tabelas:
            assert guarda.index('gblSessao.token') < guarda.index(f'Refresh({tab})'), (nome, tab, 'só se relê depois de a guarda confirmar a sessão')
    # a pesquisa limpa-se antes de reler, para não apagar o que a pessoa escreveu entretanto
    guarda = _ecra('scrPedidosClientes').split('tmrPedidosClientesGuarda:')[1]
    assert guarda.index('Reset(txtPclPesquisa)') < guarda.index("Refresh('Pedidos do cliente')")
    # o botão «Ver disponibilidade» fica desligado enquanto as tabelas se releem, e volta a ligar-se antes da consulta
    guarda = _ecra('scrDisponibilidade').split('tmrDisponibilidadeGuarda:')[1]
    assert guarda.index('locAOcupado: true') < guarda.index('Refresh(Reservas)') < guarda.index('locAOcupado: false') < guarda.index('ClearCollect(')


def test_o_formulario_do_cliente_nao_oferece_consumiveis():
    t = _ecra('scrNovoPedido')
    assert "Tipo <> 'Tipo (Recursos)'.'Consumível'" in t
