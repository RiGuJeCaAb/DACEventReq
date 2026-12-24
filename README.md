# DACEventReq

App Power Apps (canvas) de pedidos e reservas de salas, equipamentos e consumíveis para a **GesEventos S.A.**, uma empresa
fictícia que aluga espaços para eventos. É o trabalho final da UC de Desenvolvimento de Aplicações na Cloud (DAC), com
ligação à UC de Sistemas Empresariais e Gestão de Processos (SEGP).

> Este repositório é a cópia segura do projeto: documentação, kit de construção (scripts do Dataverse e ecrãs para colar no
> Studio), testes e, no fim, a solução desempacotada. É **público**, por isso nenhuma chave, palavra-passe, nome de pessoa,
> endereço do ambiente ou dado pessoal entra aqui.

## Perfis da app

- **Cliente** (interno ou externo): acompanha as suas reservas em «Os meus pedidos». *Em construção:* registar pedidos
  carregando um ficheiro, sem escrever os dados à mão, porque a app lê-os da ficha de pedido (XLSX, DOCX, ODT ou PDF
  preenchível, até 20 MB).
- **Funcionário**: consulta a disponibilidade, gere clientes, regista reservas e cancela as que registou e ainda estão por
  validar, e regista a saída e a devolução de equipamento (com o QR da etiqueta na app móvel).
- **Gestor**: tudo o que o Funcionário faz, mais validar, rejeitar e cancelar reservas, gerir recursos e aprovar contas, e os
  alertas (devoluções em atraso, stock baixo, por validar e conflitos) com a reposição de stock, e as estatísticas.

Os perfis são da app (tabela Utilizador), não do Microsoft Entra ID. As funções de segurança do Dataverse só controlam o que
a identidade Microsoft que abre a app pode ler.

## Estado (24/12/2026)

| Parte | Estado |
|---|---|
| Incremento 1: criar conta, entrar, recuperar palavra-passe, sessão de 2 h, aprovação de contas, painel por perfil, a minha conta | Feito e testado (T01 a T14) |
| Entrega A: recursos (códigos automáticos), clientes, disponibilidade | Feito e testado (A-T01 a A-T09) |
| Entrega B: reservas, validação e rejeição com e-mail ao cliente, cancelamento com motivo e e-mail, os meus pedidos | Feito e testado (B-T01 a B-T10) |
| Interface responsiva (computador, tablet, telemóvel de pé e deitado) | Feito, validado no Studio e num telemóvel |
| Dados de exemplo (clientes, recursos, reservas) | Feito (scripts 05 e 06) |
| Dados para os testes D1 a D4 (reservas, recursos e pedidos com datas a contar do dia dos testes) | Feito (script 13), corrido no ambiente a 23/12 |
| Entrega C1: o Cliente envia pedidos com a ficha (Excel, Word, ODT, PDF) ou preenche-os na app, com anexos no SharePoint e leitura automática da ficha | Feito e testado (C1-T01 a C1-T14) |
| Entrega C2: a equipa trata os pedidos dos clientes (começar a tratar, criar a reserva a partir do pedido, recusar com motivo e e-mail) | Feito e testado (C2-T01 a C2-T15) |
| Entrega D1: saídas e devoluções (QR na app móvel, stock dos consumíveis, manutenção com danos, reserva Em uso e Concluída) | Feito e publicado. D1-T01 a T11 e T13 validados, T12 e T14 à espera de validação |
| Entrega D2: alertas (atrasadas, stock, por validar, conflitos), reposição de stock e avisos por e-mail ao Gestor | Feito e publicado. D2-T01 a T07 e T09 validados, T08 por repetir depois da correção e T10 por testar |
| Entrega D3: estatísticas por período (tipo de pedido, origem, estado, cliente, pedidos e tipo de ficheiro) com exportação CSV para o Excel | Feito e publicado. D3-T01 a T07 validados, T08 por repetir depois da correção |
| Entrega D4: requisição e fatura em PDF (IVA 23 %, CSV para o ERP, fatura do Funcionário validada pelo Gestor) e menu ⋯ em cada reserva | Feito e publicado. D4-T02 a T09, T11 e T12 validados, T10 à espera de validação e T01 por testar |
| Solução exportada e desempacotada em `src/` | No fim |

O detalhe de cada parte, com os passos e os testes, está em [`construcao/README.md`](construcao/README.md).

## Restrições do trabalho

- Autenticação própria, sem Entra ID: as palavras-passe são verificadas por um serviço de hash no Azure App Service, com
  sessão de 2 h.
- Palavra-passe com mínimo de 15 carateres (NIST SP 800-63B rev. 4), bloqueio de 5 min após 5 falhas (com relógio até ao
  desbloqueio), contas novas pendentes até aprovação.
- Sem Encodian, sem Azure Function, sem conector Aprovações.
- Tipo de letra Open Sans, tema verde (tokens `ev*`).
- A IA que ajuda no projeto não entra com perfis da app nem escreve palavras-passe.
- Entrega a 17/01/2027.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `docs/` | Decisões, referências ao plano e aos mockups |
| `docs/mockups/` | Exportação dos mockups do planeamento e capturas de ecrã da app publicada, no fim do projeto |
| `construcao/dataverse/` | Scripts colados na consola do ambiente: modelo, funções de segurança, fluxos, dados de exemplo |
| `construcao/app/` | Gerador (`gerar.py`) e os ecrãs `.pa.yaml` para colar no Power Apps Studio |
| `construcao/testes/` | Simulação da Web API e verificações dos ecrãs |
| `src/` | Solução Power Platform desempacotada (`pac solution unpack`) |
| `servicos/` | Código de apoio próprio deste projeto (vazio: o serviço de hash vive no seu próprio repositório) |

## Verificar o kit sem tocar no ambiente

Precisas de Node.js e de Python 3 com o pytest e o PyYAML (`python3 -m pip install pytest pyyaml`).

```bash
node construcao/testes/simular.mjs        # corre os scripts contra uma Web API simulada
node construcao/testes/dados13.mjs        # corre os dados de teste (13) contra um Dataverse em memória
python3 -m pytest -q construcao/testes    # regenera os ecrãs e verifica-os
```

## Como guardar uma versão da app

1. Tira o valor atual das variáveis de ambiente da solução (levam dados do tenant). Enquanto estiverem vazias, os e-mails
   dos fluxos não levam a ligação certa para a app, por isso faz os passos seguintes de seguida.
2. No Power Apps, exporta a solução DACEventReq (não gerida) para um `.zip`.
3. Desempacota com a Power Platform CLI:
   ```bash
   pac solution unpack --zipfile DACEventReq.zip --folder src/solution --packagetype Unmanaged
   ```
4. Volta a pôr o valor atual das variáveis no ambiente.
5. Confirma que não ficaram valores de variáveis nem ligações no que foi desempacotado e faz commit com uma mensagem que
   diga o que mudou.

Para voltar a importar, usa `pac solution pack` e importa o `.zip` gerado. Nunca edites os ficheiros da solução à mão.
