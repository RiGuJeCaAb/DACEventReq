# DACEventReq

App Power Apps (canvas) de pedidos e reservas de salas, equipamentos e consumíveis para a **GesEventos S.A.**, uma empresa
fictícia que aluga espaços para eventos. É o trabalho final da UC de Desenvolvimento de Aplicações na Cloud (DAC), com
ligação à UC de Sistemas Empresariais e Gestão de Processos (SEGP).

> Este repositório é a cópia segura do projeto: documentação, kit de construção (scripts do Dataverse e ecrãs para colar no
> Studio), testes e, no fim, a solução desempacotada. É **público**, por isso nenhuma chave, palavra-passe, nome de pessoa,
> endereço do ambiente ou dado pessoal entra aqui.

## Perfis da app

- **Cliente** (interno ou externo): regista pedidos carregando um ficheiro e acompanha o estado em «Os meus pedidos». Não
  escreve os dados à mão: a app lê-os da ficha de pedido (XLSX, DOCX, ODT ou PDF preenchível, até 20 MB).
- **Funcionário**: consulta a disponibilidade, gere clientes, regista reservas e saídas de equipamento.
- **Gestor**: tudo o que o Funcionário faz, mais validar ou rejeitar reservas, gerir recursos e contas, alertas e estatísticas.

Os perfis são da app (tabela Utilizador), não do Microsoft Entra ID. As funções de segurança do Dataverse só controlam o que
a identidade Microsoft que abre a app pode ler.

## Estado (16/12/2026)

| Parte | Estado |
|---|---|
| Incremento 1: criar conta, entrar, recuperar palavra-passe, sessão de 8 h, aprovação de contas, painel por perfil, a minha conta | Feito e testado (T01 a T14) |
| Entrega A: recursos (códigos automáticos), clientes, disponibilidade | Feito e testado (A-T01 a A-T09) |
| Entrega B: reservas, validação e rejeição com e-mail ao cliente, cancelamento com motivo e e-mail, os meus pedidos | Feito e testado (B-T01 a B-T10) |
| Interface responsiva (computador, tablet, telemóvel de pé e deitado) | Feito, validado no Studio e num telemóvel |
| Dados de exemplo (clientes, recursos, reservas) | Feito (scripts 05 e 06) |
| Novo pedido do Cliente com ficheiros (SharePoint, leitura da ficha) | Em construção |
| Saídas e devoluções, alertas, estatísticas | Por fazer |
| Solução exportada e desempacotada em `src/` | No fim |

O detalhe de cada parte, com os passos e os testes, está em [`construcao/README.md`](construcao/README.md).

## Restrições do trabalho

- Autenticação própria, sem Entra ID: as palavras-passe são verificadas por um serviço de hash no Azure App Service, com
  sessão de 8 h.
- Palavra-passe com mínimo de 15 carateres (NIST SP 800-63B rev. 4), bloqueio de 15 min após 5 falhas, contas novas
  pendentes até aprovação.
- Sem Encodian, sem Azure Function, sem conector Aprovações.
- Tipo de letra Open Sans, tema verde (tokens `ev*`).
- A IA que ajuda no projeto não entra com perfis da app nem escreve palavras-passe.
- Entrega a 17/01/2027.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `docs/` | Decisões, referências ao plano e aos mockups |
| `docs/mockups/` | Screenshots da app publicada, no fim do projeto (ver o README da pasta) |
| `construcao/dataverse/` | Scripts colados na consola do ambiente: modelo, funções de segurança, fluxos, dados de exemplo |
| `construcao/app/` | Gerador (`gerar.py`) e os ecrãs `.pa.yaml` para colar no Power Apps Studio |
| `construcao/testes/` | Simulação da Web API e verificações dos ecrãs |
| `src/` | Solução Power Platform desempacotada (`pac solution unpack`) |
| `servicos/` | Código de apoio próprio deste projeto (vazio: o serviço de hash vive no seu próprio repositório) |

## Verificar o kit sem tocar no ambiente

```bash
node construcao/testes/simular.mjs        # corre os scripts contra uma Web API simulada
python3 -m pytest -q construcao/testes    # regenera os ecrãs e verifica-os
```

## Como guardar uma versão da app

1. Tira o valor atual das variáveis de ambiente da solução (levam dados do tenant).
2. No Power Apps, exporta a solução DACEventReq (não gerida) para um `.zip`.
3. Desempacota com a Power Platform CLI:
   ```bash
   pac solution unpack --zipfile DACEventReq.zip --folder src/solution --packagetype Unmanaged
   ```
4. Confirma que não ficaram valores de variáveis nem ligações e faz commit com uma mensagem que diga o que mudou.

Para voltar a importar, usa `pac solution pack` e importa o `.zip` gerado. Nunca edites os ficheiros da solução à mão.
