#!/usr/bin/env python3
"""Traz a solução exportada do Power Apps para src/, sem segredos nem endereços do ambiente.

Uso: python3 construcao/trazer_app.py DACEventReq_1_0_0_0.zip
Precisa da Power Platform CLI (pac) no PATH, ou do caminho dela na variável de ambiente PAC.

1. Desempacota o .zip com `pac solution unpack` numa pasta temporária.
2. Tira o valor atual e o valor predefinido de todas as variáveis de ambiente.
3. Troca o endereço do Dataverse (dentro do .msapp) e o do App Service (no conector) por endereços fictícios.
4. Procura no resultado, também dentro do .msapp, cada valor retirado, variáveis que ainda tenham um valor e padrões de
   dados do ambiente. Se encontrar algum, para sem tocar em src/. Nunca escreve no ecrã os valores que encontra.
5. Volta a empacotar com `pac solution pack`, para confirmar que a solução continua completa.
6. Só então substitui src/solution (a solução) e src/app (os ecrãs em YAML, só para ler).
"""
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from html import unescape
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PAC = os.environ.get('PAC', 'pac')
ORG_FICTICIA = 'org00000000'
SERVICO_FICTICIO = 'servico-hash.exemplo.invalid'
GUID = r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
PROIBIDOS = {
    'endereço do Dataverse': r'org(?!0{8})[0-9a-f]{8}\b',
    'App Service': r'(?<![\w-])(?!schemastore\.)[\w-]+\.azurewebsites\.net',
    'site SharePoint': r'[\w-]+\.sharepoint\.com',
    'ligação à app': r'apps\.powerapps\.com/play/e/' + GUID,
    'assinatura de endereço': r'[?&]sig=[\w%-]{16,}',
    'biblioteca do SharePoint': r'\bb![\w-]{40,}',
    'identificador do ambiente': r'\bdefault-' + GUID,
    'e-mail': r'[\w.+-]+@(?!exemplo\.pt\b|odata\.)(?:[\w-]+\.)+[a-z]{2,}\b',
}


def correr_pac(*args):
    r = subprocess.run([PAC, 'solution', *map(str, args)], capture_output=True, text=True)
    if r.returncode:
        sys.exit(f'O pac falhou em «{args[0]}»:\n{r.stdout[-2000:]}{r.stderr[-2000:]}')


def refazer_msapp(caminho, troca):
    """Reescreve o .msapp com a mesma ordem e os mesmos nomes, passando cada ficheiro por troca()."""
    saida = io.BytesIO()
    with zipfile.ZipFile(caminho) as antes, zipfile.ZipFile(saida, 'w', zipfile.ZIP_DEFLATED) as depois:
        for item in antes.infolist():
            novo = zipfile.ZipInfo(item.filename, item.date_time)
            novo.filename = item.orig_filename
            novo.compress_type = item.compress_type
            novo.external_attr = item.external_attr
            depois.writestr(novo, troca(antes.read(item)))
    caminho.write_bytes(saida.getvalue())


def limpar(pasta):
    """Retira os valores do ambiente. Devolve os valores retirados, para confirmar que não sobra nenhum."""
    retirados = set()
    variaveis = pasta / 'environmentvariabledefinitions'
    for f in variaveis.glob('*/environmentvariablevalues.json'):
        valores = json.loads(f.read_text('utf-8-sig'))['environmentvariablevalues']['environmentvariablevalue']
        for v in valores if isinstance(valores, list) else [valores]:
            retirados.add(v.get('value', ''))
        f.unlink()
    for f in variaveis.glob('*/environmentvariabledefinition.xml'):
        texto = f.read_bytes().decode('utf-8')
        for tudo, valor in re.findall(r'(\s*<defaultvalue>(.*?)</defaultvalue>)', texto, re.S):
            # A Ligação à app é um endereço longo: basta procurar os identificadores que leva dentro
            retirados.update(re.findall(GUID, valor) if f.parent.name == 'gev_LigacaoApp' else [unescape(valor).strip()])
            texto = texto.replace(tudo, '')
            f.write_bytes(texto.encode('utf-8'))
    for f in (pasta / 'Connectors').glob('*_openapidefinition.json'):
        texto = f.read_bytes().decode('utf-8')
        servico = json.loads(texto.lstrip('\ufeff'))['host']
        retirados.add(servico)
        f.write_bytes(texto.replace(servico, SERVICO_FICTICIO).encode('utf-8'))
    for f in pasta.glob('CanvasApps/*.msapp'):
        with zipfile.ZipFile(f) as z:
            orgs = set(re.findall(rb'https://(org[0-9a-f]{8})\.', z.read('Properties.json')))
        retirados.update(o.decode() for o in orgs)

        def troca(dados):
            for o in orgs:
                dados = dados.replace(o, ORG_FICTICIA.encode())
            return dados
        refazer_msapp(f, troca)
    return {v for v in retirados if len(v) >= 6}


def conteudos(pasta):
    for f in sorted(p for p in pasta.rglob('*') if p.is_file()):
        nome = f.relative_to(pasta).as_posix()
        yield nome, f.read_bytes()
        if f.suffix == '.msapp':
            with zipfile.ZipFile(f) as z:
                for item in z.infolist():
                    yield f'{nome} › {item.filename}', z.read(item)


def procurar(pasta, retirados):
    achados = []
    for nome, dados in conteudos(pasta):
        texto = nome + '\n' + dados.decode('utf-8', 'ignore')
        achados += [f'{nome}: valor retirado que ainda lá está' for v in retirados if v.lower() in texto.lower()]
        if not nome.endswith(('.msapp', '.Png', '_BackgroundImageUri')):
            achados += [f'{nome}: {tipo}' for tipo, padrao in PROIBIDOS.items() if re.search(padrao, texto, re.I)]
        # Das variáveis só fica a definição, sem valores. Se o formato da exportação mudar, para em vez de os deixar passar
        definicao = nome.startswith('environmentvariabledefinitions/')
        if 'environmentvariablevalue' in texto.lower() or definicao and 'defaultvalue' in texto.lower():
            achados.append(f'{nome}: variável de ambiente que ainda tem um valor')
    return achados


def main():
    if len(sys.argv) != 2 or not Path(sys.argv[1]).is_file():
        sys.exit(__doc__)
    with tempfile.TemporaryDirectory() as tmp:
        solucao, app = Path(tmp, 'solution'), Path(tmp, 'app')
        correr_pac('unpack', '--zipfile', Path(sys.argv[1]).resolve(), '--folder', solucao, '--packagetype', 'Unmanaged')
        retirados = limpar(solucao)
        achados = procurar(solucao, retirados)
        if achados:
            sys.exit('Parei sem tocar em src/. Há dados do ambiente em:\n  ' + '\n  '.join(achados))
        correr_pac('pack', '--zipfile', Path(tmp, 'teste.zip'), '--folder', solucao, '--packagetype', 'Unmanaged')
        app.mkdir()
        for f in solucao.glob('CanvasApps/*.msapp'):
            with zipfile.ZipFile(f) as z:
                for item in z.infolist():
                    nome = item.filename.replace('\\', '/')
                    if nome.startswith('Src/') and nome.endswith('.pa.yaml'):
                        (app / Path(nome).name).write_bytes(z.read(item))
        for origem in (solucao, app):
            destino = RAIZ / 'src' / origem.name
            shutil.rmtree(destino, ignore_errors=True)
            shutil.copytree(origem, destino)
    print(f'src/ atualizado. {len(retirados)} valores do ambiente retirados, nenhum encontrado no resultado.')


if __name__ == '__main__':
    main()
