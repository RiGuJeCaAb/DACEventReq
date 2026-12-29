"""O trazer_app.py é a última rede antes de um repositório público: nenhum valor do ambiente pode passar."""
import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / 'construcao'))
import trazer_app  # noqa: E402

GUID = '0a1b2c3d-1111-2222-3333-444455556666'
DEFINICAO = '<environmentvariabledefinition schemaname="{0}">\n  <defaultvalue>{1}</defaultvalue>\n  <type>100000000</type>\n</environmentvariabledefinition>\n'


def _solucao(pasta, predefinidos, atuais=()):
    for nome, valor in predefinidos.items():
        d = pasta / 'environmentvariabledefinitions' / nome
        d.mkdir(parents=True)
        (d / 'environmentvariabledefinition.xml').write_text(DEFINICAO.format(nome, valor), 'utf-8')
        if nome in atuais:
            valores = {'environmentvariablevalues': {'environmentvariablevalue': {'value': atuais[nome]}}}
            (d / 'environmentvariablevalues.json').write_text(json.dumps(valores), 'utf-8')
    return pasta


def test_tira_o_valor_atual_e_o_predefinido_de_todas_as_variaveis(tmp_path):
    p = _solucao(tmp_path, {'gev_ChaveServico': 'chave-inventada-123', 'gev_UrlServicoLeitura': 'https://outro.exemplo/a?b=1&amp;c=2',
                            'gev_LigacaoApp': f'https://apps.powerapps.com/play/e/default-{GUID}/a/{GUID}'},
                 {'gev_ChaveServico': 'valor-atual-inventado'})
    retirados = trazer_app.limpar(p)
    assert retirados == {'chave-inventada-123', 'https://outro.exemplo/a?b=1&c=2', 'valor-atual-inventado', GUID}
    assert not list(p.rglob('environmentvariablevalues.json'))
    assert all('defaultvalue' not in f.read_text('utf-8') for f in p.rglob('*.xml'))
    assert trazer_app.procurar(p, retirados) == []


def test_para_se_um_valor_ou_um_endereco_ficar_noutro_ficheiro(tmp_path):
    p = _solucao(tmp_path, {'gev_ChaveServico': 'chave-inventada-123'})
    retirados = trazer_app.limpar(p)
    casos = {'chave': 'x chave-inventada-123 y', 'ambiente': f'Default-{GUID}', 'pt': 'alguem@escola.exemplo.pt',
             'subdominio': 'alguem@alunos.example.org', 'terminacao': 'alguem@empresa.example'}
    for nome, texto in casos.items():
        (p / f'{nome}.json').write_text(texto, 'utf-8')
    achados = trazer_app.procurar(p, retirados)
    assert {a.split('.json')[0] for a in achados} == set(casos)
    # Se o formato da exportação mudar, a limpeza pode não ver o valor. Nesse caso o script tem de parar
    for nome, texto in {'environmentvariabledefinition.xml': '<defaultvalue xml:space="preserve">outra-chave</defaultvalue>',
                        'environmentvariablevalues.xml': '<value>outra-chave</value>'}.items():
        q = _solucao(tmp_path / nome, {'gev_ChaveServico': ''})
        (q / 'environmentvariabledefinitions' / 'gev_ChaveServico' / nome).write_text(texto, 'utf-8')
        assert trazer_app.procurar(q, trazer_app.limpar(q)), nome


def test_a_solucao_do_repositorio_esta_limpa():
    assert trazer_app.procurar(RAIZ / 'src' / 'solution', set()) == []
