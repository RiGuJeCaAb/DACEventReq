# DACEventReq

App Power Apps (canvas) de pedidos e reservas de salas e equipamentos para a **GesEventos S.A.**, desenvolvida como trabalho final da UC de DAC (com ligação à UC de SEGP, Sistemas Empresariais e Gestão de Processos).

> Serve de cópia segura do projeto: documentação, exportações da solução, fluxos e código de apoio. Nenhuma chave ou palavra-passe entra aqui.

## O que a app faz

- **Cliente** (interno ou externo): carrega o pedido (ficha de pedido em XLSX, DOCX, ODT ou PDF preenchível, até 20 MB) e acompanha o estado. Não escreve dados à mão: a app lê-os do ficheiro.
- **Utilizador**: consulta disponibilidade, regista reservas e saídas de equipamento.
- **Gestor / admin**: valida pedidos, gere clientes e utilizadores, recebe alertas e vê estatísticas (por tipo de ficheiro, tipo de pedido, origem, estado e cliente).
- Power Automate envia e-mail na confirmação, gera requisição e fatura em PDF para o ERP e trata a reposição de inventário.

## Restrições do trabalho

- Autenticação própria, sem Entra ID: serviço de hash no Azure App Service, sessão de 8 h.
- Palavra-passe com mínimo de 15 caracteres, bloqueio de 5 min após 5 falhas (com relógio até ao desbloqueio), contas novas pendentes até aprovação.
- Sem Encodian, sem Azure Function, sem conector Aprovações.
- Tipo de letra Open Sans, tema verde (tokens `ev*`).
- Entrega a 17/01/2027.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `docs/` | Plano, decisões e referências aos mockups |
| `docs/mockups/` | Exportações dos mockups (PNG/PDF) |
| `construcao/` | Kit de cada incremento: scripts do Dataverse, ecrãs para colar no Studio e guia de execução e testes |
| `src/` | Solução Power Platform desempacotada (`pac solution unpack`) e `.msapp` |
| `servicos/` | Código de apoio (ex.: endpoint de leitura de fichas no App Service) |

## Como guardar uma versão da app

1. No Power Apps, exporta a solução (não gerida) para um `.zip`.
2. Desempacota com a Power Platform CLI:
   ```bash
   pac solution unpack --zipfile DACEventReq.zip --folder src/solution --packagetype Unmanaged
   ```
3. Faz commit com uma mensagem que diga o que mudou.

Para voltar a importar, usa `pac solution pack` e importa o `.zip` gerado. Nunca edites os ficheiros da solução à mão.
