# DACEventReq

App Power Apps (canvas) de pedidos e reservas de salas, equipamentos e consumíveis para a **GesEventos S.A.**, uma empresa
fictícia que aluga espaços para eventos. É o trabalho final da UC de Desenvolvimento de Aplicações na Cloud (DAC), com
ligação à UC de Sistemas Empresariais e Gestão de Processos (SEGP).

> Este repositório é a cópia segura do projeto: documentação, kit de construção (scripts do Dataverse e ecrãs para colar no
> Studio), testes e a solução publicada, desempacotada em `src/`. É **público**, por isso nenhuma chave, palavra-passe, nome
> de pessoa, endereço do ambiente ou dado pessoal entra aqui.

## Perfis da app

- **Cliente** (interno ou externo): envia pedidos e acompanha as suas reservas em «Os meus pedidos». Pode carregar a ficha de
  pedido (XLSX, DOCX, ODT ou PDF preenchível, até 20 MB), que a app lê sozinha, ou preencher os mesmos campos na app.
- **Funcionário**: consulta a disponibilidade e os recursos, gere clientes, trata os pedidos dos clientes, regista reservas e
  cancela as que registou e ainda estão por validar, regista a saída e a devolução de equipamento (com o QR da etiqueta na app
  móvel), emite a requisição e prepara a fatura.
- **Gestor**: tudo o que o Funcionário faz, mais validar, rejeitar e cancelar reservas, validar e emitir faturas, gerir recursos
  e aprovar contas, os alertas (devoluções em atraso, stock baixo, por validar e conflitos) com a reposição de stock, e as
  estatísticas.

Os perfis são da app (tabela Utilizador), não do Microsoft Entra ID. As funções de segurança do Dataverse só controlam o que
a identidade Microsoft que abre a app pode ler.

## Estado (28/12/2026)

| Parte | Estado |
|---|---|
| Incremento 1: criar conta, entrar, recuperar palavra-passe, sessão de 2 h, aprovação de contas, painel por perfil, a minha conta | Feito e testado (T01 a T14) |
| Entrega A: recursos (códigos automáticos), clientes, disponibilidade | Feito e testado (A-T01 a A-T09) |
| Entrega B: reservas, validação e rejeição com e-mail ao cliente, cancelamento com motivo e e-mail, os meus pedidos | Feito e testado (B-T01 a B-T10) |
| Interface responsiva (computador, tablet, telemóvel de pé e deitado) | Feito, validado no Studio e num telemóvel |
| Dados de exemplo (clientes, recursos, reservas) | Feito (scripts 05 e 06) |
| Dados para os testes D1 a D4 (reservas, recursos e pedidos com datas a contar do dia dos testes) | Feito (script 13), corrido no ambiente a 23/12 |
| Entrega C1: o Cliente envia pedidos com a ficha (Excel, Word, ODT, PDF) ou preenche-os na app, com anexos no SharePoint e leitura automática da ficha | Feito e testado (C1-T01 a C1-T14) |
| Entrega C2: a equipa trata os pedidos dos clientes (começar a tratar, criar a reserva a partir do pedido, recusar com motivo e e-mail) | Feito e publicado. C2-T01 a T18 validados |
| Entrega D1: saídas e devoluções (QR na app móvel, stock dos consumíveis, manutenção com danos, reserva Em uso e Concluída) | Feito e publicado. D1-T01 a T14 validados |
| Entrega D2: alertas (atrasadas, stock, por validar, conflitos), reposição de stock e avisos por e-mail ao Gestor | Feito e publicado. D2-T01 a T10 validados |
| Entrega D3: estatísticas por período, com sete gráficos (colunas, anéis e barras) e exportação CSV para o Excel | Feito e publicado. D3-T01 a T10 validados |
| Correção dos contornos cortados nas pílulas e nos botões, e da vírgula na saudação do Painel | Feito, publicado e validado a 28/12 (C2-T19) |
| Acertos da tarde de 28/12: cartão centrado e campos limpos em Entrar, Pedir acesso e Recuperar, observações inteiras no tablet e nota de A minha conta | Feito, publicado e visto na app publicada |
| Entrega D4: requisição e fatura em PDF (IVA 23 %, CSV para o ERP, fatura do Funcionário validada pelo Gestor) e menu ⋯ em cada reserva | Feito e publicado. D4-T01 a T12 validados |
| Solução exportada e desempacotada em `src/` | Feito a 28/12, com a última versão publicada nesse dia |

O detalhe de cada parte, com os passos e os testes, está em [`construcao/README.md`](construcao/README.md).

## Restrições do trabalho

- Autenticação própria, sem Entra ID: as palavras-passe são verificadas por um serviço de hash no Azure App Service, com
  sessão de 2 h.
- Palavra-passe com mínimo de 15 carateres (NIST SP 800-63B rev. 4), bloqueio de 5 min após 5 falhas (com relógio até ao
  desbloqueio), contas novas pendentes até aprovação.
- Sem Encodian, sem Azure Function, sem conector Aprovações.
- Tema verde (tokens `ev*`). O plano previa a Open Sans, mas os controlos usam a letra do tema do Power Apps
  (`App.Theme.Font`), que no Windows aparece como Segoe UI. A 29/12/2026 decidiu-se mantê-la.
- A IA que ajuda no projeto não entra com perfis da app nem escreve palavras-passe.
- Entrega marcada para 10/01/2027. O limite oficial é 17/01/2027, sem defesa.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `docs/` | Decisões, referências ao plano e aos mockups |
| `docs/mockups/` | Para a exportação dos mockups do planeamento e as capturas de ecrã da app publicada (por juntar) |
| `construcao/dataverse/` | Scripts colados na consola do ambiente: modelo, funções de segurança, fluxos, dados de exemplo |
| `construcao/sharepoint/` | Script do site de SharePoint (07), as quatro fichas em branco e os seus geradores |
| `construcao/app/` | Gerador (`gerar.py`) e os ecrãs `.pa.yaml` para colar no Power Apps Studio |
| `construcao/testes/` | Simulação da Web API e verificações dos ecrãs e do `trazer_app.py` |
| `construcao/trazer_app.py` | Traz para `src/` a solução exportada, sem segredos nem endereços do ambiente |
| `src/solution/` | Solução Power Platform desempacotada (`pac solution unpack`): app, 23 fluxos, 9 tabelas, 4 funções de segurança e conector |
| `src/app/` | Os 16 ecrãs e a App em YAML, tirados do `.msapp`, só para ler |
| `servicos/` | Vazia. O serviço que verifica as palavras-passe e lê as fichas está no repositório DAC2627, na pasta [`azure/servico-hash`](https://github.com/RiGuJeCaAb/DAC2627/tree/main/azure/servico-hash) |

## Verificar o kit sem tocar no ambiente

Precisas de Node.js e de Python 3 com o pytest, o PyYAML, o openpyxl e o pypdf
(`python3 -m pip install pytest pyyaml openpyxl pypdf`). Sem os dois últimos, falham dois testes das fichas de pedido.

```bash
node construcao/testes/simular.mjs        # corre os scripts contra uma Web API simulada
node construcao/testes/dados13.mjs        # corre os dados de teste (13) contra um Dataverse em memória
python3 -m pytest -q construcao/testes    # regenera os ecrãs e verifica-os
```

## Como guardar uma versão da app

1. No Power Apps, exporta a solução DACEventReq (não gerida) para um `.zip`. O `.zip` leva os valores atuais das variáveis
   de ambiente, incluindo a chave do serviço: não o partilhes e apaga-o no fim.
2. Com a Power Platform CLI (`pac`) e o Python 3 instalados, corre:
   ```bash
   python3 construcao/trazer_app.py DACEventReq_1_0_0_0.zip
   ```
   O script desempacota com `pac solution unpack`, retira os valores atuais e predefinidos das variáveis, troca os endereços do
   Dataverse e do App Service por endereços fictícios, confirma que não sobrou nenhum, volta a empacotar para testar e só então
   atualiza `src/`.
3. Vê as diferenças e faz commit com uma mensagem que diga o que mudou.

Para voltar a importar, empacota com `pac solution pack --zipfile DACEventReq.zip --folder src/solution --packagetype Unmanaged`.
Antes de importar é preciso pôr o endereço real do App Service no campo `host` do conector, porque o do repositório é fictício.
Na importação escolhem-se as ligações e preenchem-se as variáveis de ambiente. Esta importação ainda não foi testada noutro
ambiente. Nunca edites os ficheiros de `src/` à mão.
