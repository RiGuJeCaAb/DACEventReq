# Kit de construção

Cada parte da app chega como um kit: scripts que colas na consola do ambiente e ecrãs que colas no Power Apps Studio, com os
passos e os testes. As partes estão por ordem, e cada uma assume que as anteriores já correram.

| Parte | Scripts | Ecrãs | Estado (28/12/2026) |
|---|---|---|---|
| [Incremento 1 · acesso e autenticação](#incremento-1--acesso-e-autenticação) | 01, 02, 03 | Entrar, Criar conta, Recuperar, Painel, Utilizadores, A minha conta | Testado (T01 a T14) |
| [Entrega A · recursos, clientes e disponibilidade](#entrega-a--recursos-clientes-e-disponibilidade) | 02, 04 | Recursos, Clientes, Disponibilidade | Testado (A-T01 a A-T09) |
| [Entrega B · reservas, validação e os meus pedidos](#entrega-b--reservas-validação-e-os-meus-pedidos) | 04 | Reservas, Os meus pedidos | Testado (B-T01 a B-T10) |
| [Entrega C1 · o Cliente envia pedidos com ficheiros](#entrega-c1--o-cliente-envia-pedidos-com-ficheiros) | 07, 08, 02 | Enviar pedido, Os meus pedidos | Testado a 18/12 (C1-T01 a C1-T14) |
| [Entrega C2 · a equipa trata os pedidos dos clientes](#entrega-c2--a-equipa-trata-os-pedidos-dos-clientes) | 04, 08 | Pedidos dos clientes, Reservas, Painel | C2-T01 a T19 validados (T16, T17 e T19 a 28/12) |
| [Entrega D1 · saídas e devoluções](#entrega-d1--saídas-e-devoluções) | 09 | Saídas e devoluções, Painel | D1-T01 a T14 validados até 24/12 |
| [Entrega D2 · alertas e reposição de stock](#entrega-d2--alertas-e-reposição-de-stock) | 10 | Alertas, Painel, Saídas, Reservas, Recursos | D2-T01 a T10 validados até 24/12 |
| [Entrega D3 · estatísticas](#entrega-d3--estatísticas) | 11 | Estatísticas, Painel | D3-T01 a T10 validados até 24/12 |
| [Entrega D4 · requisição, fatura e menu das reservas](#entrega-d4--requisição-fatura-e-menu-das-reservas) | 12, 04, 09 | Reservas, Recursos | D4-T01 a T12 validados até 24/12 |
| [Acertos da revisão geral](#acertos-da-revisão-geral-29122026) | 03 | Entrar, A minha conta, Enviar pedido, Os meus pedidos, Pedidos dos clientes, Disponibilidade | Por correr e publicar |
| [Dados de exemplo](#dados-de-exemplo-05_dados_exemplojs) | 05, 06 | nenhum | Corrido |
| [Dados para os testes D1 a D4](#dados-para-os-testes-d1-a-d4-13_dados_testesjs) | 13 | nenhum | Corrido a 23/12 |

Na primeira montagem do objeto App segue o passo 6 do incremento 1 (`App.pt.txt`, bloco a bloco). Quando uma atualização
muda as fórmulas partilhadas, cola só `app/ecras/App.Formulas.pt.txt` na barra de fórmulas da propriedade Formulas: o
`App.pa.yaml` nunca se cola inteiro, porque colado nas Formulas deu milhares de erros. Quando muda um ecrã, elimina no Studio
a versão antiga e cola o `.pa.yaml` novo desse ecrã, como diz o passo da parte respetiva.

---

# Incremento 1 · acesso e autenticação

Este é o kit para montares o incremento 1 da DACEventReq no teu ambiente: tabelas do Dataverse e relações, funções de segurança, criar conta, entrar, recuperar a palavra-passe, sessão de 2 horas, aprovação de contas e painel por perfil. No fim entras com cada perfil e vês o painel certo, como pede o plano (secção 3).

O Claude não entra com os teus perfis nem escreve palavras-passe, por isso tudo o que mexe no ambiente corre com a tua sessão: três scripts que colas na consola do navegador e seis ecrãs que colas no Power Apps Studio. Os scripts são idempotentes, por isso podes repetir qualquer passo depois de um erro. Conta com umas 3 horas, que dá para partir em duas sessões (passos 0 a 4 e passos 5 a 9).

| Pasta | Conteúdo |
|---|---|
| `dataverse/01_modelo.js` | Editor GesEventos (prefixo `gev`), solução DACEventReq e as sete tabelas que não dependem da prova de conceito |
| `dataverse/02_funcoes_seguranca.js` | Funções DACEventReq Cliente, Funcionário e Gestor, a partir da matriz da secção 8 do plano, e DACEventReq Abrir app |
| `dataverse/03_fluxos.js` | Referências de ligação, variável de ambiente e os sete fluxos da autenticação |
| `app/ecras/` | `App.pt.txt` e os ecrãs em `.pa.yaml` (seis neste incremento), gerados por `app/gerar.py` |
| `testes/` | Simulação da Web API (`simular.mjs`) e verificações: ecrãs (`test_ecras.py`), folgas do desenho em todas as larguras (`test_folgas.py`), contraste (`test_contraste.py`) e o guião que traz a app para `src/` (`test_trazer_app.py`) |

## O que ficou para as entregas seguintes

Este incremento não cria tabelas de ficheiros nem de alertas. O plano previa três, **Ficheiro**, **Leitura do pedido** e **Alerta**, e a construção seguiu outro caminho: a entrega C1 criou **Pedido do cliente** e **Ficheiro do pedido**, a leitura da ficha guarda-se no próprio pedido, e os alertas da entrega D2 calculam-se na hora, sem tabela. O aviso ao Gestor de uma conta nova vai por e-mail.

## 0. Antes de começar: o serviço de hash com 15 carateres

O plano manda corrigir o serviço antes de se criar qualquer conta (secção 8, lacuna de 8 de dezembro). A correção está no [PR 13 do DAC2627](https://github.com/RiGuJeCaAb/DAC2627/pull/13).

1. Revê e faz merge do PR 13.
2. Publica no App Service com o guia de deploy (`guias/deploy-ler-ficha.md` nos ficheiros do projeto), começando pelo passo 0, que confirma `NODE|22-lts` e o arranque `node server.js`.
3. Confirma na Cloud Shell, com a chave lida para a variável `CHAVE` como no passo 6 desse guia, que uma palavra-passe de 14 carateres é recusada e uma de 15 é aceite:

```bash
curl -s -w "  %{http_code}\n" -X POST "$URL/api/hash" -H "x-api-key: $CHAVE" -H "Content-Type: application/json" -d '{"password":"catorze-carate"}'
curl -s -o /dev/null -w "%{http_code}\n" -X POST "$URL/api/hash" -H "x-api-key: $CHAVE" -H "Content-Type: application/json" -d '{"password":"quinze-caratere"}'
unset CHAVE
```

A primeira deve dar `400` com «pelo menos 15 caracteres» e a segunda `200`. Os valores de teste não são palavras-passe de ninguém.

Uma consequência a registar: o serviço é partilhado com a app das fichas (DAC2627), que ainda validava 8 carateres. O fluxo `DAC2627_Utilizador_DefinirPassword` e o ecrã da conta dessa app passaram também a pedir 15, a 12 e 13 de dezembro. As palavras-passe que já existiam continuam a entrar.

## 1. Abrir a consola no endereço da organização

1. Em [make.powerapps.com](https://make.powerapps.com), escolhe o ambiente da DAC2627.
2. Na roda dentada, **Detalhes da sessão**, copia o **URL da instância** (`https://org….crm4.dynamics.com`) e abre-o num separador novo, com a tua conta.
3. Abre as ferramentas de programador (F12) e o separador **Consola**. Da primeira vez que colares código, o Chrome e o Edge pedem que escrevas `allow pasting` (ou `permitir colar`). É uma proteção do navegador contra colagens de terceiros: só o fazes com estes ficheiros, que podes ler antes.

Cada script mostra no fim a lista do que criou ou saltou. Se parar com um erro, ele diz o pedido e a resposta do Dataverse: corrige a causa e corre o mesmo script outra vez.

## 2. Modelo de dados (`01_modelo.js`)

Abre o ficheiro no GitHub, carrega em **Raw**, copia tudo, cola na consola e carrega em Enter. Demora uns 3 a 5 minutos, porque cada coluna é um pedido.

Confirma em **Soluções › DACEventReq**:

- o editor é **GesEventos S.A.** e as tabelas começam por `gev_`. Se já tinhas criado o editor com outro prefixo na prova de conceito, o script usa esse prefixo e diz qual no fim;
- há sete tabelas: Utilizador, Sessão, Atividade, Cliente, Recurso, Reserva e Linha de reserva;
- na tabela **Utilizador**, as colunas Resumo da palavra-passe, Sal da palavra-passe e Código de recuperação, e na **Sessão** a coluna Testemunho, mostram o cadeado da segurança de coluna;
- a coluna **Número** da Reserva é de numeração automática com o formato `R-{SEQNUM:4}`;
- as chaves alternativas (E-mail único, NIF único, Código único) ficam **Ativas**. O Dataverse constrói-as em segundo plano e podem demorar uns minutos.

## 3. Funções de segurança (`02_funcoes_seguranca.js`)

Cola e corre da mesma forma. Cria ou atualiza as funções na unidade de negócio raiz, cada uma só com os privilégios da matriz:

| Tabela | Cliente | Funcionário | Gestor |
|---|---|---|---|
| Utilizador | nenhum | ler, ser associado (organização) | ler, ser associado (organização) |
| Sessão | nenhum | nenhum | ler (organização) |
| Atividade | nenhum | criar, associar (próprio) | criar, ler, associar (organização) |
| Cliente | ler (próprio) | criar, ler, alterar, associar (organização) | tudo (organização) |
| Recurso | ler (organização) | ler, alterar, associar (organização) | tudo (organização) |
| Reserva | ler (próprio) | criar, ler, alterar, associar, atribuir (organização) | tudo (organização) |
| Linha de reserva | ler (próprio) | criar, ler, alterar, associar (organização) | tudo (organização) |
| Pedido do cliente e Ficheiro do pedido (depois do 08) | ler (próprio) | ler (organização) | ler (organização) |

Ninguém altera nem elimina a Atividade, e só os fluxos escrevem na Sessão e no Utilizador. A matriz está no topo do script: se quiseres mudar alguma coisa, muda lá e corre outra vez, porque uma alteração feita à mão no portal é substituída na execução seguinte.

**Estas funções não são os perfis da app.** Os perfis Cliente, Funcionário e Gestor vivem na coluna Perfil da tabela Utilizador e são dados e mudados dentro da app, no ecrã Utilizadores, como na DAC2627. Quem entra na app entra com o e-mail e a palavra-passe da app, verificados pelo serviço de hash, sem Entra ID. As funções do Dataverse só se aplicam à identidade Microsoft que abre a app no Power Apps, que é a tua (e, se a partilhares, a do docente). O Power Apps não abre uma app de tela sem essa identidade, e é por isso que ela existe, mas não serve para autenticar ninguém na app. Por isso o script cria uma quarta função, **DACEventReq Abrir app**, que só lê Utilizador, Cliente, Recurso, Reserva, Linha de reserva e, depois do 08, Pedido do cliente e Ficheiro do pedido (o que os ecrãs leem diretamente). É a única que dás, com Utilizador Básico, a uma conta não administradora que precise de abrir a app. Não lhe dês a DACEventReq Gestor: daria a essa identidade escrita direta no Dataverse, por fora das regras de sessão e perfil dos fluxos.

## 4. Fluxos (`03_fluxos.js`)

O script não cria ligações. Reaproveita as três que a solução DAC2627 já usa (Dataverse, Office 365 Outlook e o conector DAC2627-ServicoHash, que guarda a chave do serviço) e cria referências da DACEventReq para elas. Acrescenta também o conector personalizado à solução DACEventReq, para a exportação o levar.

Cola e corre. No fim, confirma em **Soluções › DACEventReq › Fluxos de cloud** que os sete estão **Ativados**:

| Fluxo | Faz | Requisitos |
|---|---|---|
| `EvReq_Conta_Criar` | Cria a conta Pendente com o resumo PBKDF2 e avisa os Gestores por e-mail | RF01, RNF01, RNF03 |
| `EvReq_Sessao_Entrar` | Verifica a palavra-passe, bloqueia 5 minutos à quinta falha, abre a sessão de 2 horas | RF02, RNF02, RNF15 |
| `EvReq_Sessao_Terminar` | Sair | RNF15 |
| `EvReq_Conta_Decidir` | O Gestor aprova, recusa, bloqueia, desbloqueia ou muda o perfil | RF19 |
| `EvReq_Recuperar_Pedir` | Envia um código de 6 algarismos, válido 15 minutos | RF03 |
| `EvReq_Recuperar_Definir` | Define a palavra-passe nova com o código e termina as sessões abertas | RF03 |
| `EvReq_Conta_MudarPassword` | Quem tem sessão muda a sua palavra-passe, com a atual (A minha conta), e as outras sessões terminam | RF03, RNF03 |

Se a linha `ativar …` de algum fluxo mostrar um erro de ligação, abre esse fluxo no portal: ele pede para confirmares as ligações, e depois ativas com **Ativar**. Abre também o `EvReq_Sessao_Entrar` em modo de edição e confirma que a ação **Verificar** e o gatilho mostram o cadeado das entradas e saídas seguras.

Quando o script atualiza um fluxo que já existia e as entradas dele mudaram (por exemplo o `EvReq_Conta_Decidir`, que passou a ter sete), a app tem de ser atualizada logo a seguir: no Studio, painel **Power Automate**, nos três pontos do fluxo, **Atualizar**. Depois cola de novo os ecrãs que o chamam e publica. Até lá, a versão publicada da app chama o fluxo com as entradas antigas e falha.

## 5. Contas de teste

As contas de teste são contas **da app**, criadas na própria app em **Pedir acesso** e aprovadas por um Gestor no ecrã Utilizadores (passo 8 e testes T02 e T04). Não se cria nenhuma conta no tenant nem se atribuem funções no centro de administração. Abres sempre a app com a tua identidade Microsoft e, lá dentro, entras com a conta da app do perfil que estás a testar. Para cada perfil precisas de um e-mail diferente onde recebas os avisos (por exemplo endereços com `+cliente` e `+funcionario` no teu e-mail pessoal, se o fornecedor os aceitar).

## 6. A app no Studio

1. Em **Soluções › DACEventReq › Novo › Aplicação › Aplicação de tela**, nome `DACEventReq`, formato **Tablet**.
2. **Dados › Adicionar dados**: as tabelas **Utilizadores** e **Clientes**.
3. **Power Automate › Adicionar fluxo**: os sete fluxos `EvReq_…` do `03_fluxos.js` (incluindo o `EvReq_Conta_MudarPassword`, que o ecrã A minha conta chama).
4. Abre `app/ecras/App.pt.txt`. Seleciona o objeto **App** na Vista de árvore e cola cada bloco na **barra de fórmulas** da propriedade com o mesmo nome (Formulas, OnStart, StartScreen), a substituir o que lá estiver. Na barra de fórmulas, não na árvore: colado na árvore, o Studio lê o texto como YAML e dá `PA1001`.
5. Cola os ecrãs por esta ordem: `scrEntrar`, `scrCriarConta`, `scrRecuperar`, `scrPainel`, `scrUtilizadores`, `scrConta`. Para cada um, abre o ficheiro no GitHub, **Raw**, copia tudo, clica na Vista de árvore e faz Ctrl+V. O Studio converte as fórmulas para o formato português ao colar, e só aceita a colagem com um Ctrl+V teu.
6. Elimina o `Screen1` que vem com a app nova (eliminar, nunca renomear).
7. **Guardar**, fechar o Studio e voltar a abrir a app. Os ecrãs referem-se uns aos outros (o `scrEntrar` abre o `scrPainel` e o `scrPainel` volta ao `scrEntrar`), por isso os primeiros podem mostrar um erro de nome desconhecido até os outros entrarem. Ao recarregar, esses erros desaparecem. Se algum ficar, o **Verificador de aplicações** mostra o texto do erro e o controlo onde está.
8. No Verificador, os avisos de acessibilidade esperados são só os de tabulação em etiquetas decorativas. O Desempenho deve ficar a zero.

## 7. Publicar e partilhar

1. **Publicar**. Copia a ligação de reprodução em **Detalhes** da app.
2. Em **Soluções › DACEventReq › Variáveis de ambiente**, abre **Ligação à app DACEventReq** e define o **Valor atual** com essa ligação. É a ligação que vai nos e-mails.
3. Partilhar só é preciso se outra pessoa (por exemplo o docente) for abrir a app com a identidade dela: partilha como **Utilizador**, nunca como coproprietário, e se essa conta não for administradora dá-lhe no ambiente as funções **Utilizador Básico** e **DACEventReq Abrir app**.

## 8. O primeiro Gestor

Antes de haver um Gestor, ninguém aprova contas. É a única intervenção à mão, e fica no relatório:

1. Na app, com a tua conta, cria uma conta em **Pedir acesso**, com o perfil Funcionário.
2. Em **Tabelas › Utilizador › Editar**, nessa linha, muda **Perfil** para Gestor e **Estado da conta** para Ativa.
3. Entra na app com essa conta. A partir daqui, as outras contas aprovam-se no ecrã Utilizadores.

## 9. Testes do incremento

Cada linha é um critério do plano (secção 5.3). Guarda uma captura da app e do histórico do fluxo em cada uma. Antes de qualquer captura com dados reais, anonimiza (RNF11).

| N.º | Requisito | Passos | Resultado esperado |
|---|---|---|---|
| T01 | RNF01 | Pedir acesso com uma palavra-passe de 14 carateres | O contador diz «Falta 1 caratere» e a app recusa antes de chamar o fluxo |
| T02 | RF01 | Pedir acesso com uma de 15 ou mais carateres | Mensagem de pedido registado, conta Pendente na tabela, e-mail ao Gestor |
| T03 | RF01 | Entrar com a conta Pendente e a palavra-passe certa | «A tua conta ainda aguarda a aprovação do Gestor» |
| T04 | RF19 | O Gestor aprova, com perfil Cliente e um cliente escolhido | Conta Ativa, e-mail de aprovação, linha na Atividade |
| T05 | RF02 | Entrar com cada perfil | Abre o painel do perfil, com a hora de fim da sessão (2 horas depois) |
| T06 | RNF02 | Cinco palavras-passe erradas seguidas, depois a certa | À quinta, «Conta bloqueada… 5 minutos», com a hora do desbloqueio e o relógio a descer. Antes, «Tentativa falhada n de 5». A certa também é recusada até passarem 5 minutos |
| T07 | RNF02 | Com o App Service parado (ou o URL errado na ligação), tentar entrar | «O serviço de verificação não respondeu. Esta tentativa não conta», e Tentativas falhadas não sobe |
| T07a | RNF03 | Em Entrar, Pedir acesso, Recuperar e A minha conta, carregar no olho ao lado de cada palavra-passe | Mostra o que se escreveu; outra vez, esconde. Depois de enviar volta a esconder |
| T07b | RNF03 | Em Pedir acesso, Recuperar (passo 2) e A minha conta, «Sugerir uma palavra-passe» | Os dois campos ficam com o mesmo valor no formato xxxxx-xxxxx-xxxxx (17 carateres, com maiúsculas, minúsculas e algarismos, sem I, O, i, l, o, 0 e 1), à vista, e o contador diz «Comprimento válido» |
| T08 | RNF03 | Abrir a linha do utilizador e o histórico do `EvReq_Sessao_Entrar` | Nenhuma palavra-passe em lado nenhum. No histórico, entradas e saídas protegidas aparecem ocultas |
| T09 | RF03 | Recuperar a palavra-passe com o código do e-mail | Palavra-passe nova aceite, e-mail de aviso, sessões anteriores deixam de valer |
| T10 | RF03 | Usar o mesmo código outra vez, um com mais de 15 minutos ou um errado | «Código inválido ou expirado. Confirma o último e-mail recebido ou pede um código novo.» A resposta é a mesma para um e-mail sem conta |
| T11 | RF19 | O Gestor bloqueia uma conta com sessão aberta | Na conta bloqueada, a ação seguinte responde «A sessão expirou ou não é válida» |
| T12 | RNF15 | Mudar à mão a coluna Expira em de uma sessão para o passado e tentar decidir uma conta | O fluxo recusa e a app pede nova entrada |
| T13 | RNF06 | Com uma sessão de Cliente ou Funcionário, forçar o `EvReq_Conta_Decidir` (no portal, **Testar › Manualmente**, com o Testemunho dessa sessão lido na tabela Sessão e um traço nos campos que não interessam) | «Só o Gestor decide contas.» O perfil vem da sessão no Dataverse, não da app. No fim, **Sair** com essa conta para o testemunho deixar de valer |
| T14 | RF19 | O Gestor tenta decidir a própria conta | Na app os botões não aparecem e lê-se «Esta é a tua conta. As decisões sobre ela são de outro Gestor.» Forçando o fluxo, «Não podes decidir a tua própria conta» |

## 10. Fechar o incremento

1. Exporta a solução DACEventReq não gerida.
2. Corre `python3 construcao/trazer_app.py` com o `.zip`, como no `README.md` da raiz. O script retira os valores atuais e predefinidos das variáveis e os endereços do ambiente, e para se encontrar algum no resultado.
3. Vê as diferenças, faz commit e apaga o `.zip`, que leva a chave do serviço.

## Decisões técnicas deste incremento

**O testemunho da sessão fica numa coluna protegida, não como resumo.** A primeira versão do plano dizia que o Dataverse guardava só o resumo do testemunho. O Power Automate não tem nenhuma função de hash, por isso cada ação teria de chamar o serviço do App Service só para calcular o resumo, e o plano F1 adormece (14 segundos no primeiro pedido). A alternativa adotada, que já correu bem na DAC2627, guarda o testemunho aleatório de 64 carateres numa coluna com segurança de coluna, sem perfil de segurança de colunas para ninguém. Só os fluxos o leem, e uma identidade Microsoft não administradora que abra a app (por exemplo a do docente, com a função DACEventReq Abrir app) também não o vê pela API. O risco que fica é o de um administrador do sistema, que lê tudo, incluindo quem publica a app, e isso entra no relatório.

Confirmado a 12/12: fica assim, também porque a coluna com o cadeado mostra na avaliação que o testemunho está protegido.

**Dois Gestores não gravam um por cima do outro.** A app envia ao `EvReq_Conta_Decidir` o estado e o perfil que o Gestor tinha no ecrã (entrada EstadoVisto, por exemplo `Pendente|Cliente`). O fluxo lê a conta de novo e, se ela já não está assim, recusa com «Esta conta mudou entretanto» e a app relê a lista. Fica uma janela de milissegundos entre a leitura e a gravação, que o relatório refere. Como a comparação usa os rótulos das escolhas (Pendente, Ativa, Recusada, Bloqueada e Cliente, Funcionário, Gestor), esses rótulos não se mudam no Dataverse sem mudar também o fluxo.

**Primeiro terminam as sessões, depois grava-se a palavra-passe.** No `EvReq_Recuperar_Definir` e no `EvReq_Conta_MudarPassword`, as sessões abertas terminam antes de a palavra-passe nova ser gravada, e um segundo varrimento logo a seguir à gravação termina qualquer sessão criada entretanto com a palavra-passe antiga (as criadas até esse instante). Só depois o fluxo responde «ok». Se alguma coisa falhar antes da gravação, a palavra-passe fica a antiga. Se falhar no segundo varrimento, já é a nova, e por isso a mensagem de erro diz que não foi possível confirmar a mudança e sugere entrar com a nova.

**Os fluxos decidem, a app organiza.** Cada fluxo que altera dados em nome de quem já entrou lê o perfil na sessão guardada no Dataverse, nunca do que a app envia. A app esconde botões por perfil, mas não é ela que garante a regra.

**As mesmas mensagens para o que não se deve revelar.** E-mail inexistente e palavra-passe errada recebem a mesma resposta, um pedido de conta com um e-mail que já existe responde como se fosse novo (e avisa o dono do e-mail), o pedido de código responde sempre da mesma forma e um código errado responde como um e-mail sem conta. O estado da conta (Pendente, Recusada, Bloqueada) só se diz a quem acertou na palavra-passe.

**O código segue para o e-mail guardado na conta.** O Dataverse [não distingue acentos](https://learn.microsoft.com/power-platform/admin/language-collations) quando compara textos, por isso um e-mail escrito com um acento a mais pode encontrar a conta de outra pessoa. O `EvReq_Recuperar_Pedir` e o aviso de pedido repetido do `EvReq_Conta_Criar` escrevem por isso ao endereço que está na conta, e nunca ao que foi escrito na app.

**Um Gestor não decide a própria conta.** Evita que o único Gestor se bloqueie por engano ou mude o próprio perfil.

## Verificar o kit sem tocar no ambiente

```bash
node construcao/testes/simular.mjs        # corre os scripts 01 a 12 contra uma Web API simulada
python3 -m pytest -q construcao/testes    # regenera os ecrãs e cruza-os com os fluxos
```

A simulação apanha erros de JavaScript, ações dos fluxos que apontam para ações inexistentes, dados sensíveis sem proteção e chamadas da app com o número errado de argumentos. Não prova que o Dataverse aceita os pedidos: isso só se vê ao correr no ambiente.

---

# Entrega A · recursos, clientes e disponibilidade

Âmbito acordado a 12/12: o catálogo de recursos (salas, equipamentos e consumíveis), a gestão de clientes e a consulta de
disponibilidade (RF04). As reservas, a validação e o e-mail ao cliente vêm na entrega B.

| Ecrã | Quem abre | Quem altera | Escreve por |
|---|---|---|---|
| `scrRecursos` | Funcionário, Gestor | só o Gestor | `EvReq_Recurso_Guardar` |
| `scrClientes` | Funcionário, Gestor | Funcionário, Gestor | `EvReq_Cliente_Guardar` |
| `scrDisponibilidade` | Funcionário, Gestor | ninguém (só consulta) | lê Recursos, Reservas e Linhas de reserva |

O Cliente que tente abrir estes ecrãs volta ao painel. Os fluxos voltam a confirmar a sessão e o perfil no servidor.

## A1. Funções de segurança outra vez (`02_funcoes_seguranca.js`)

A função **DACEventReq Abrir app** passou a ler também Recurso, Reserva e Linha de reserva. Corre o 02 de novo: é idempotente.

## A2. Script `04_recursos_reservas.js`

Precisa das referências de ligação do 03 e para logo no início, sem mudar nada, se elas faltarem. Faz três coisas:

1. muda o nome a mostrar da coluna Estado do Recurso para **Estado do recurso** e da Reserva para **Estado da reserva**, porque
   «Estado» colidia com a coluna Estado do sistema (statecode) e o Studio mostrava duas colunas com o mesmo nome;
2. publica essas duas tabelas;
3. cria e ativa `EvReq_Recurso_Guardar` e `EvReq_Cliente_Guardar`. O código da etiqueta de cada recurso é gerado pelo
   fluxo ao criar: SL- para salas, EQ- para equipamentos, CN- para consumíveis, e o número seguinte ao maior que já existe com
   esse prefixo (SL-0001, SL-0002…). Depois de criado, o código não muda.

Correr outra vez não muda nada que já esteja certo.

## A3. App no Studio

1. **Dados › Adicionar dados**: **Recursos**, **Reservas** e **Linhas de reserva**. Se Recursos ou Reservas já lá estavam, carrega nos três pontos de cada uma e **Atualizar**, para o Studio ver o nome novo da coluna.
2. **Power Automate › Adicionar fluxo**: `EvReq_Recurso_Guardar` e `EvReq_Cliente_Guardar`.
3. Cola primeiro os ecrãs novos, `scrRecursos`, `scrClientes` e `scrDisponibilidade`. Só depois, porque a barra lateral nova já
   abre esses ecrãs, substitui `scrPainel`, `scrUtilizadores` e `scrConta`: elimina cada um e cola a versão nova. Colar um
   ecrã com um nome que já existe não o substitui.
4. Guardar, fechar, abrir, Verificador de aplicações e publicar.

## A4. Testes

| Teste | Passos | Esperado |
|---|---|---|
| A-T01 | Gestor cria uma sala com capacidade 40 e preço 25,50 | Aparece em Salas com um código SL- automático, «40 lugares» e o preço 25,5 |
| A-T02 | Gestor cria outra sala e um equipamento | A sala recebe o número seguinte (SL-…) e o equipamento começa em EQ-0001 |
| A-T03 | Funcionário abre Recursos | Vê a lista e os dados, sem botões de criar nem guardar |
| A-T04 | Funcionário cria um cliente externo com e-mail | Aparece em Externos |
| A-T05 | Cliente com o NIF de outro cliente | Erro «Já existe outro cliente com este NIF» |
| A-T06 | Disponibilidade, hoje, 09:00 às 18:00 | Todas as salas ativas «Livre» (ainda não há reservas) |
| A-T07 | Gestor põe uma sala Em manutenção | Na Disponibilidade a sala sai da lista e conta em «n em manutenção» (até 15/12 aparecia na lista com o aviso) |
| A-T08 | Gestor põe um recurso Inativo | Desaparece da Disponibilidade, continua em Recursos |
| A-T09 | Entrar com uma conta Cliente | No painel e na barra lateral não aparecem Recursos, Clientes nem Disponibilidade |

A disponibilidade com reservas só se testa a sério na entrega B, quando houver reservas.

No teste A-T01, escolhe depois um equipamento com preço e confirma que o detalhe mostra o preço e o n.º de série. Se aparecerem vazios, não graves sem saberes porquê.

# Entrega B · reservas, validação e os meus pedidos

Âmbito acordado a 12/12: registar reservas (RF05), validá-las ou rejeitá-las com e-mail ao cliente (RF11), cancelar, e a
área «Os meus pedidos» do Cliente. O «Novo pedido» do próprio Cliente chega com os ficheiros.

| Ecrã | Quem abre | O que faz | Escreve por |
|---|---|---|---|
| `scrReservas` | Funcionário, Gestor | lista, detalhe, nova reserva, validar, rejeitar, cancelar | `EvReq_Reserva_Criar`, `EvReq_Reserva_Decidir` |
| `scrPedidos` | Cliente | as reservas do próprio cliente, só leitura | nada |

Regras:

- Ocupam o recurso as reservas **Por validar**, **Confirmada** e **Em uso**. O fluxo procura conflitos ao registar e volta a
  procurar ao validar, sem contar a própria reserva.
- Todas as linhas têm o início e o fim da reserva. Salas e equipamentos levam 1 unidade, os consumíveis não entram nos
  conflitos e a quantidade não pode passar o stock.
- Valor estimado = horas × preço/hora das salas e equipamentos (desde a D4 soma também os consumíveis, ao preço por unidade).
  O tipo de pedido é Sala se houver pelo menos uma sala.
- Funcionário e Gestor registam. Só o Gestor valida ou rejeita, e a rejeição pede motivo. O Funcionário cancela só as Por
  validar que registou, o Gestor cancela qualquer uma antes de Em uso. O cancelamento pede motivo e confirmação (dois toques).
- Se a reserva mudou de estado desde que a abriste, o fluxo recusa e pede para atualizar.
- Na validação, na rejeição e no cancelamento o cliente recebe um e-mail pela ligação Outlook do 03, se tiver e-mail. Rejeitar e
  cancelar pedem motivo, que vai no e-mail e fica na reserva (coluna Motivo da rejeição, que guarda também o do cancelamento).

## B1. Script `04_recursos_reservas.js` outra vez

Cria e ativa `EvReq_Reserva_Criar` e `EvReq_Reserva_Decidir`. Os dois fluxos da entrega A ficam como estão.

## B2. App no Studio

1. **Power Automate › Adicionar fluxo**: `EvReq_Reserva_Criar` e `EvReq_Reserva_Decidir`.
2. Confirma em **Dados** que tens Reservas, Linhas de reserva, Clientes, Recursos e Utilizadores.
3. Cola primeiro os ecrãs novos, `scrReservas` e `scrPedidos`. Depois substitui `scrPainel`, `scrUtilizadores`, `scrConta`,
   `scrRecursos`, `scrClientes` e `scrDisponibilidade`, porque a barra lateral e o painel passaram a abrir Reservas e Os meus
   pedidos: elimina cada um e cola a versão nova.
4. Guardar, fechar, abrir, Verificador de aplicações e publicar.

## B3. Testes

| Teste | Passos | Esperado |
|---|---|---|
| B-T01 | Funcionário regista uma reserva amanhã, 10:00–12:00, uma sala com preço | Aparece em Por validar com número R-… e valor = 2 × preço |
| B-T02 | Outra reserva para a mesma sala, 11:00–13:00 | Recusada: «já está reservado nesse período (R-…)» |
| B-T03 | Reserva com um consumível acima do stock | Recusada com a quantidade disponível |
| B-T04 | Disponibilidade, amanhã, 09:00–18:00 | A sala de B-T01 não aparece entre as livres e conta em «n ocupadas» |
| B-T05 | Funcionário abre a reserva de B-T01 | Vê Cancelar, não vê Validar nem Rejeitar |
| B-T06 | Gestor valida a reserva de B-T01 | Passa a Confirmada, o cliente recebe o e-mail de confirmação |
| B-T07 | Gestor rejeita outra reserva sem motivo, depois com motivo | Primeiro recusa, depois Rejeitada e e-mail com o motivo |
| B-T08 | Funcionário tenta cancelar uma Confirmada | Sem botão Cancelar (o fluxo também recusaria) |
| B-T09 | Gestor cancela uma Confirmada, primeiro sem motivo, depois com motivo | Primeiro recusa, depois Cancelada, e-mail com o motivo e a sala volta a aparecer livre |
| B-T10 | Entrar como Cliente com reservas | Em Os meus pedidos vê só as suas, sem botões de alterar |

Antes do B-T06, confirma que o cliente da reserva tem um e-mail teu, de teste. O e-mail sai mesmo.

# Entrega C1 · o Cliente envia pedidos com ficheiros

O Cliente abre **Os meus pedidos › Enviar pedido**, junta a ficha de pedido preenchida e até 4 anexos (20 MB cada) e envia. O
fluxo `EvReq_Pedido_Enviar` confirma a sessão e o perfil no Dataverse, grava cada ficheiro no SharePoint em
`/Pedidos/01-Recebidos/<cliente>/<AAAA>/<MM>`, regista o pedido (P-0001…) e o ficheiro no Dataverse e responde à app. Só depois
manda a ficha ao `/api/ler-ficha` e grava o que leu no pedido, por isso a leitura não conta para o tempo de espera da app. Do
lado direito do ecrã o Cliente vê os pedidos que enviou, o que se leu da ficha, os ficheiros e, enquanto o pedido estiver
Recebido, pode juntar mais anexos. Transformar o pedido em reserva é da entrega C2, a da equipa.

Desde 18/12 há dois caminhos no mesmo ecrã. **Carregar a ficha**: o Cliente descarrega a ficha em branco (XLSX, DOCX, ODT ou
PDF, da biblioteca **Modelos** do site), preenche-a e junta-a. **Preencher aqui**: escreve os mesmos campos num formulário da
app (tipo de pedido, sala ou equipamento, dia, início, fim, pessoas, equipamento extra, observações e contacto). O fluxo
`EvReq_Pedido_Preencher` cria o pedido com os dados nas mesmas colunas da leitura e o estado da leitura **Preenchido na app**,
e os anexos juntam-se como num pedido com ficha. O endereço da biblioteca Modelos chega à app pelo fluxo `EvReq_Pedido_Modelos`,
que o lê da variável de ambiente do site: nenhum endereço do SharePoint fica escrito na app nem no repositório. A ficha em
branco abre-se com a conta Microsoft de quem usa a app, que por isso precisa de leitura no site do SharePoint (neste
trabalho, tu e o docente).

Custos: nenhum novo. O fluxo usa o conector Dataverse e a ação HTTP, que são premium, mas um fluxo chamado por uma app do
Power Apps corre no contexto da app e fica coberto pela licença do Power Apps de quem a usa ([Power Automate licensing FAQ,
Microsoft Learn](https://learn.microsoft.com/power-platform/admin/power-automate-licensing/faqs#power-apps-license-questions)).
O SharePoint é standard.

## C0. Site SharePoint (`sharepoint/07_site_pedidos.js`)

Abre uma página qualquer do SharePoint do teu tenant (`https://<tenant>.sharepoint.com`, sem `-admin`), F12 › Consola, cola o
script e Enter. O tenant é o do ambiente da DACEventReq e a conta tem de ser a mesma do make.powerapps.com. Para saberes o endereço, vê o valor
da variável **Site SharePoint** da prova de conceito, ou abre o SharePoint pelo menu das aplicações do office.com. O erro
AADSTS50020 («does not exist in tenant») quer dizer que abriste o SharePoint de outro tenant. Se fizeste a prova de conceito, ele diz «já existe» no que encontra (site, bibliotecas e pastas) e só volta a gravar as quatro fichas em branco. Senão cria o site de comunicação
«GesEventos DACEventReq», a biblioteca **Pedidos** e as pastas 01-Recebidos, 02-EmValidacao, 03-Confirmados e 09-Rejeitados.
Cria também a biblioteca **Modelos** e grava nela as quatro fichas em branco (vão dentro do script, iguais às de
`sharepoint/modelos/`). As fichas são sempre gravadas por cima, para ficarem iguais às do repositório. Com isso, a lista de recursos da
ficha Excel volta aos exemplos, até gravares um recurso na app, mesmo sem mudar nada, que é o que acorda o fluxo
`EvReq_Modelos_Recursos`. Por isso não corras o 07 outra vez sem ser preciso. As fichas são feitas pelos geradores de
`sharepoint/fichas/` (`gerar_ficha_xlsx.py` e `gerar_fichas_texto.py` para Word, ODT e PDF): se mudares uma ficha, volta a meter o Base64 no 07.
No fim mostra o endereço do site: copia-o para o C1. Se na prova de conceito deste outro endereço ao site, muda a linha
`SITE_CAMINHO` no topo do script antes de o correr.

## C1. Tabelas, variáveis e fluxo (`dataverse/08_pedidos_cliente.js`)

1. Corre o 08 na consola do endereço da organização, como os outros. Cria as tabelas **Pedido do cliente** e **Ficheiro do
   pedido**, as variáveis de ambiente que faltarem e os fluxos `EvReq_Pedido_Enviar`, `EvReq_Pedido_Preencher` e
   `EvReq_Pedido_Modelos`. Numa coluna Estado da leitura que já existia, junta só a opção nova «Preenchido na app». Se parar com «Não encontrei nenhuma ligação
   ao SharePoint», segue o caminho que a mensagem dá (Soluções › DACEventReq › Novo › Mais › Referência de ligação ›
   SharePoint, Nova ligação com a tua conta) e corre-o outra vez.
2. No fim aparece «POR FAZER» com as variáveis sem valor. Em make.powerapps.com › Soluções › DACEventReq › Variáveis de
   ambiente, abre cada uma e em **Valor atual** escolhe **+ Novo valor**:
   - **Site SharePoint**: o endereço que o C0 mostrou.
   - **URL do serviço de leitura**: o endereço do App Service do serviço de hash (o mesmo do conector), sem `/` no fim.
   - **Chave do serviço de leitura**: o valor da definição `DAC_CHAVE_API` do App Service (portal do Azure › App Service ›
     Definições › Variáveis de ambiente). Copia-a de lá diretamente para aqui. Não a escrevas em mais lado nenhum.
3. Corre o 08 outra vez. Desliga e liga o fluxo, para ele ler os valores novos, e já não deve haver «POR FAZER». A Microsoft
   avisa que um valor novo pode levar até uma hora a chegar aos fluxos ([Environment variables,
   FAQ](https://learn.microsoft.com/power-apps/maker/data-platform/environmentvariables#frequently-asked-questions)): se o
   C1-T03 disser «ainda não está configurado», espera um pouco e tenta de novo.
4. O `.zip` de uma exportação leva os valores atuais destas variáveis, incluindo a chave. Para o repositório passa sempre pelo
   `trazer_app.py`, que os retira. Para um `.zip` sem valores, antes de exportar faz em cada variável **Valor atual › … ›
   Remover desta solução**: o valor fica no teu ambiente e não vai no ficheiro.

5. **Lista de recursos da ficha Excel** (fluxo `EvReq_Modelos_Recursos`). A ficha Excel em branco tem uma folha escondida
   «Listas» com a tabela `tblRecursos`, e o campo Recurso mostra essa lista (se o nome escrito não estiver lá, o Excel só avisa).
   O fluxo, com gatilho do Dataverse, reescreve a tabela sempre que um recurso é criado, alterado ou apagado: salas e
   equipamentos que não estão inativos. Usa o conector Excel Online (Business), que é standard
   ([referência](https://learn.microsoft.com/connectors/excelonlinebusiness/)). Se o 08 avisar que não há ligação ao Excel
   Online (Business), cria-a como a do SharePoint (Soluções › DACEventReq › Novo › Mais › Referência de ligação › Excel Online
   (Business), Nova ligação com a tua conta) e corre o 08 outra vez. Atenção: escolher «Nova ligação» dentro do painel só cria a
   ligação. Abre o painel outra vez, escolhe a ligação criada e carrega em Create, senão a referência não fica gravada.
   O fluxo precisa também da variável **Biblioteca Modelos (id)**, que o 08 cria vazia: o valor é o identificador `b!…` que o 07
   mostra no fim (Valor atual › + Novo valor). O fluxo não o consegue ler sozinho porque a política de dados do tenant da
   escola bloqueia a ação «Enviar um pedido HTTP ao SharePoint». Sem esse valor, o 08 deixa o fluxo de fora e diz porquê.
   Depois de o 07 voltar a gravar as fichas, a lista volta aos
   recursos de exemplo: para a pôr igual ao Dataverse, abre um recurso na app e grava-o sem mudar nada. O conector pode deixar
   o ficheiro bloqueado até 6 minutos depois de mexer nele: se o 07 der erro 423 a gravar o xlsx, espera e corre-o de novo.

A chave fica numa variável de texto (o tipo Segredo exige o Azure Key Vault, fora deste trabalho). A ação HTTP que a usa tem as
entradas protegidas, por isso não aparece no histórico das execuções.

Risco que fica para o relatório: a função Utilizador Básico do Dataverse traz, por omissão, privilégios sobre as variáveis de
ambiente ([Environment variables, Segurança](https://learn.microsoft.com/power-apps/maker/data-platform/environmentvariables#security)).
A página não diz até onde vai esse acesso, por isso conta com a hipótese de uma identidade Microsoft com acesso ao ambiente (a
tua, a do docente) conseguir ler a chave pela API. A melhoria a fazer é guardá-la no Azure Key Vault, numa variável do tipo
Segredo. Uma operação nova «LerFicha» no conector DAC2627-ServicoHash, que já guarda a chave na ligação, também evitava o
risco, mas só para fichas pequenas: a Microsoft indica cerca de 3 MB como máximo por pedido de um conector personalizado
([Custom connector FAQ](https://learn.microsoft.com/connectors/custom-connectors/faq)) e as fichas podem ter 20 MB.

## C2. Funções de segurança outra vez (`02_funcoes_seguranca.js`)

Corre o 02 depois do 08: junta a leitura das tabelas novas às quatro funções (a DACEventReq Abrir app passa a ler os Pedidos do
cliente e os Ficheiros dos pedidos). Ninguém escreve nelas diretamente: só o fluxo.

## C3. App no Studio

1. Se o Studio ainda não tiver os controlos modernos ligados: **Definições › Atualizações › Novo › Controlos e temas
   modernos**. O controlo Anexos moderno (`ModernAttachments`) só cola com eles ligados.
2. **Dados › Adicionar dados**: Pedidos do cliente e Ficheiros dos pedidos.
3. **Power Automate › Adicionar fluxo**: `EvReq_Pedido_Enviar`, `EvReq_Pedido_Preencher` e `EvReq_Pedido_Modelos`. Os dados
   Recursos já lá estão (a lista de salas e equipamentos do formulário).
4. Cola o ecrã novo `scrNovoPedido`. Depois elimina `scrPedidos` e cola a versão nova (tem o botão Enviar pedido e a nota
   nova). Os outros ecrãs não mudam.
5. Não abras o fluxo no designer para mexer no Gravar_sharepoint ou no Ler_ficha: o designer esconde o `base64ToBinary` e,
   se editares esses campos, tira-o (está documentado na referência das funções da Microsoft). Muda sempre no 08.
6. Guardar, fechar, abrir, Verificador de aplicações e publicar.

## C4. Testes

| Teste | Passos | Esperado |
|---|---|---|
| C1-T01 | Correr o 07 e o 08 duas vezes cada | A segunda vez diz «já existe» e não cria nada em duplicado |
| C1-T02 | Entrar como Funcionário e olhar para o menu | Não aparece «Os meus pedidos» nem há forma de chegar a Enviar pedido (se lá chegasse por outro caminho, o ecrã devolvia-o ao painel) |
| C1-T03 | Cliente envia uma ficha .xlsx preenchida, sem anexos | Mensagem «Pedido P-… enviado», o pedido aparece Recebido com leitura Por ler e, depois de Atualizar, Lida ou Incompleta com os campos da ficha |
| C1-T04 | Ver no SharePoint | O ficheiro está em Pedidos › 01-Recebidos › cliente › ano › mês, com o nome AAAAMMDD-HHmmss_xxxxxxxx_ficha_nome.xlsx (xxxxxxxx são 8 carateres ao acaso) |
| C1-T05 | Ficha com 3 anexos (PDF, JPG e DOCX) | O pedido mostra 4 ficheiros e a ficha com SHA-256 (vê-se no Dataverse) |
| C1-T06 | Tentar juntar um ficheiro de 25 MB e um .exe | O controlo recusa os dois antes de enviar |
| C1-T07 | Ficha em JPG | Pedido criado com leitura Sem leitura e a mensagem «a equipa vai abri-lo» |
| C1-T08 | Juntar 1 anexo a um pedido Recebido | Aparece nos ficheiros; com 5 ficheiros a área Juntar anexos desaparece |
| C1-T09 | Mudar o valor da URL do serviço para `desligado` (texto sem https://, não apagar: um valor apagado pode continuar a ser usado), correr o 08 e esperar que o histórico de uma execução mostre esse valor no parâmetro. Depois enviar uma ficha | O pedido é criado e fica Sem leitura com o aviso «a leitura automática ainda não está configurada» |
| C1-T10 | Cliente A tenta ver os pedidos do cliente B | Só vê os do seu cliente |
| C1-T11 | Em Carregar a ficha, carregar em Excel, Word, ODT e PDF | Cada botão descarrega a ficha em branco nesse formato |
| C1-T12 | Em Preencher aqui, três tentativas: sem sala, com o fim antes do início e com -5 pessoas | Cada tentativa mostra a sua mensagem e nenhum pedido é criado |
| C1-T13 | Em Preencher aqui, enviar um pedido completo com 1 anexo | «Pedido P-… enviado», o pedido aparece Recebido com leitura Preenchido na app, os campos escritos e o anexo |
| C1-T14 | Como Gestor, criar um recurso «Sala Teste» e, uns minutos depois, descarregar a ficha XLSX e abrir a lista do campo Recurso | «Sala Teste» aparece na lista. Pôr o recurso Inativo e repetir: desaparece. Em Power Automate, as execuções do `EvReq_Modelos_Recursos` estão a verde |

Repõe o valor verdadeiro da URL do serviço depois do C1-T09 e corre o 08 outra vez.

# Entrega C2 · a equipa trata os pedidos dos clientes

O Funcionário e o Gestor têm um ecrã novo, **Pedidos dos clientes**, no menu. A lista abre em **Por tratar** (Recebidos e Em
análise, os mais antigos primeiro) e tem também Convertidos, Recusados e Todos, com pesquisa pelo número ou pelo cliente. O
detalhe mostra o mesmo que o Cliente vê (o que se leu da ficha ou o que ele escreveu na app), quem enviou, a reserva ligada e
os ficheiros, cada um com o olho que o abre no SharePoint. Há três ações:

- **Começar a tratar**: o pedido passa a Em análise e os ficheiros vão para `02-EmValidacao`.
- **Criar reserva**: abre o ecrã Reservas com uma reserva nova já preenchida (cliente, origem «Área do cliente», dia, horas
  arredondadas à meia hora da lista, o recurso lido se houver um disponível com esse nome, e as observações com o número do
  pedido, o equipamento extra, as pessoas e o contacto). A equipa confirma ou corrige e carrega em Registar reserva. A
  reserva cria-se pelo `EvReq_Reserva_Criar`, como as outras (fica Por validar), e logo a seguir o pedido passa a
  **Convertido em reserva**, ligado a ela. Os ficheiros vão para `03-Confirmados`.
- **Recusar pedido**: com motivo obrigatório e dois toques, como o cancelamento das reservas. O pedido fica Recusado e os
  ficheiros vão para `09-Rejeitados`.

Converter e recusar mandam e-mail ao cliente (se tiver e-mail). Tudo isto passa pelo fluxo novo `EvReq_Pedido_Decidir`, que
confirma a sessão, o perfil, o estado atual do pedido (se outra pessoa já o tratou, recusa) e, ao converter, que a reserva é do
mesmo cliente. Os ficheiros mudam de pasta depois de o fluxo responder à app: lê-se o conteúdo, grava-se na pasta nova (com a
mesma subpasta do cliente, do ano e do mês), atualiza-se o registo e só depois se apaga o original. Se alguma cópia falhar, o
original fica onde estava, o registo continua a apontar para ele e fica uma atividade «ficheiros por mover». Não se usa a ação
«Enviar um pedido HTTP ao SharePoint», que a política do tenant bloqueia.

Custos: nenhum novo. O e-mail usa a mesma ligação Outlook do 03.

## C5. Scripts `04_recursos_reservas.js` e `08_pedidos_cliente.js` outra vez

1. Corre o 04: o `EvReq_Reserva_Criar` passa a aceitar a origem `app` (opção «Área do cliente», que já existe na coluna
   Origem desde o 01). Não cria colunas.
2. Corre o 08: cria o fluxo `EvReq_Pedido_Decidir` e liga-o. Usa a referência do Outlook do 03 (`gev_DACEventReqOutlook`):
   se o 08 parar a dizer que falta, corre o 03 primeiro. Os outros fluxos do 08 são atualizados sem mudanças.

O 02 não precisa de correr outra vez: a leitura das duas tabelas dos pedidos já está na função Abrir app desde o passo C2 da entrega C1.

## C6. App no Studio

1. **Power Automate › Adicionar fluxo**: `EvReq_Pedido_Decidir`. Se o `EvReq_Reserva_Criar` mostrar aviso, carrega em
   **Atualizar** ao lado dele (as entradas não mudaram).
2. Cola primeiro o ecrã novo `scrPedidosClientes`. É ele que define a variável `gblDoPedido` que o ecrã Reservas lê.
3. Elimina `scrReservas` e cola a versão nova. Depois elimina `scrPainel` e cola a versão nova (tem o mosaico novo).
4. Os outros ecrãs com sessão só mudaram na barra lateral (o item «Pedidos dos clientes»). Podes colá-los de novo ou deixá-los
   como estão: sem isso, a barra lateral desses ecrãs não mostra o item novo, mas não há erros.
5. Guardar, fechar, abrir, Verificador de aplicações e publicar.

## C7. Testes

| Teste | Passos | Esperado |
|---|---|---|
| C2-T01 | Correr o 04 e o 08 duas vezes cada | O 08 cria e liga o `EvReq_Pedido_Decidir`; à segunda diz «fluxo atualizado» e não cria nada em duplicado |
| C2-T02 | Entrar como Cliente, depois como Funcionário e como Gestor | O Cliente não vê «Pedidos dos clientes». O Funcionário e o Gestor veem-no no painel e na barra lateral |
| C2-T03 | Como Funcionário, abrir Pedidos dos clientes e pesquisar «P-100» e o nome de um cliente | Por tratar mostra os Recebidos e Em análise, do mais antigo para o mais recente; a pesquisa filtra pelos dois |
| C2-T04 | Escolher um pedido Recebido, abrir um ficheiro com o olho e carregar em Começar a tratar | O ficheiro abre no SharePoint. O pedido passa a Em análise. Uns segundos depois, no SharePoint, os ficheiros estão em 02-EmValidacao › cliente › ano › mês, e o olho continua a abri-los |
| C2-T05 | Num pedido com a ficha Lida, carregar em Criar reserva | O ecrã Reservas abre em Nova reserva com a faixa «A partir do pedido P-…», o cliente, a origem Área do cliente, o dia, as horas, o recurso lido e as observações com o número do pedido |
| C2-T06 | Registar essa reserva | Mensagem com a reserva e «Pedido P-… ligado à reserva R-…». A reserva fica Por validar com origem Área do cliente. No Pedidos dos clientes o pedido está em Convertidos, com a reserva no detalhe, e os ficheiros em 03-Confirmados. O cliente recebe e-mail |
| C2-T07 | Criar reserva noutro pedido e carregar em Cancelar; depois Nova reserva | Volta à lista sem criar nada. A Nova reserva abre vazia, com origem Telefone, e o pedido continua Por tratar |
| C2-T08 | Recusar sem motivo; depois com motivo, dois toques | Primeiro a mensagem de erro. Com motivo, o botão pede confirmação e à segunda o pedido fica Recusado; o Cliente vê o motivo no Enviar pedido, os ficheiros vão para 09-Rejeitados e o cliente recebe e-mail com o motivo |
| C2-T09 | Duas sessões de equipa no mesmo pedido Recebido: a primeira começa a tratar, a segunda (sem atualizar) também | A segunda recebe «Este pedido já foi tratado» e nada muda |
| C2-T10 | Como Cliente, abrir Os meus pedidos depois do C2-T06; como Gestor, validar a reserva | A reserva aparece Por validar e depois Confirmada; o cliente recebe o segundo e-mail |
| C2-T11 | Um pedido com horas 09:15 e 17:10 (ficha Excel), Criar reserva | As horas aparecem 09:00 e 17:30 |

## C8. Retoques de 21/12 (pedidos depois do C7)

**Os meus pedidos mostra os pedidos e as reservas.** Até aqui o Cliente só via o estado dos pedidos no Enviar pedido. Agora o
ecrã Os meus pedidos abre na pílula **Pedidos** (os pedidos enviados na app, os mais recentes primeiro, com o estado na pílula,
o que se leu da ficha e os ficheiros com o olho) e tem as pílulas **Em curso** e **Reservas**. Um pedido
convertido mostra a reserva e o botão **Ver a reserva**; uma reserva que veio de um pedido mostra o **Pedido de origem** e o
botão **Ver o pedido**. O Enviar pedido continua igual (é lá que se juntam anexos a um pedido Recebido).

**A sessão dura 2 horas** (eram 8). A hora de fim é gravada pelo `EvReq_Sessao_Entrar`, e a app lê-a da resposta, por isso
basta correr o `03_fluxos.js` outra vez. As sessões já abertas acabam à hora antiga.

Passos:

1. Corre o `03_fluxos.js` (atualiza os fluxos sem criar nada novo).
2. No Studio, elimina `scrPedidos` e cola a versão nova. Os outros ecrãs com sessão só mudaram no aviso «A sessão de 2 horas
   terminou»: cola-os quando quiseres, até lá dizem 8 horas.
3. Guardar, Verificador de aplicações e publicar.

| Teste | Passos | Esperado |
|---|---|---|
| C2-T12 | Entrar como Cliente e abrir Os meus pedidos | Abre na pílula Pedidos com os pedidos do cliente, cada um com o estado. Ao escolher um, vê o que se leu, os ficheiros (o olho abre-os) e, se estiver Convertido, a reserva |
| C2-T13 | Num pedido Convertido, carregar em Ver a reserva | Muda para Reservas com a reserva escolhida, que mostra o Pedido de origem. Ver o pedido volta ao pedido |
| C2-T14 | Pílulas Em curso e Reservas, num telemóvel ao alto | As mesmas listas de antes. O título fica em cima, Atualizar e Enviar pedido por baixo, sem nada cortado |
| C2-T15 | Entrar outra vez depois de correr o 03 | O painel mostra «Sessão até» 2 horas depois da entrada; passado esse tempo a app volta ao Entrar com «A sessão de 2 horas terminou» |
| C2-T16 | Como Funcionário, Criar reserva a partir de um pedido. Juntar um segundo recurso, tirar o que veio da ficha e registar | O Cliente continua bloqueado. A lista Juntar recurso abre e deixa escolher. A reserva fica com o recurso escolhido e o pedido passa a Convertido, ligado a ela |
| C2-T17 | Em Reservas, abrir uma reserva criada a partir de um pedido com observações (por exemplo a R-1074) | As Observações aparecem inteiras, com todas as linhas, no computador e no telemóvel |
| C2-T18 | Como Gestor, num computador, percorrer o menu lateral em todos os ecrãs. Repetir numa janela mais baixa | As 11 áreas estão à vista, cada título numa linha, e o item ativo fica dentro da margem direita do menu. Numa janela muito baixa aparece a barra de deslocamento |
| C2-T19 | Em Reservas, ver as pílulas de estado e, numa reserva nova, o botão «Juntar à reserva». Repetir nas pílulas dos outros ecrãs, no computador e no telemóvel | O contorno de cada pílula e de cada botão vê-se inteiro nos quatro lados. No Painel, a vírgula de «Boa tarde,» não aparece cortada |

Fica para o relatório: o registo da reserva e a ligação do pedido são duas chamadas. Se a segunda falhar (rede, sessão), a
reserva fica criada e a app diz «Mas o pedido não ficou ligado à reserva»: nesse caso recusa o pedido com o motivo «reserva
R-… criada à mão», em vez de criar outra. Como no `EvReq_Reserva_Decidir`, duas pessoas a decidir o mesmo pedido no mesmo
segundo podem passar as duas (o Power Automate não tem gravação condicional atómica).

# Entrega D1 · saídas e devoluções

O Funcionário e o Gestor têm um ecrã novo, **Saídas e devoluções**, no menu (o mosaico deixa de dizer «em breve»). A lista
tem três pílulas: **Para sair** (reservas Confirmadas que começam nas próximas 24 horas), **Fora** (reservas Em uso, com as
que já passaram do fim marcadas **Atrasada** a vermelho) e **Concluídas**. Por cima há o campo **Reserva ou código da
etiqueta** com o botão **Procurar**: com R-0001 abre essa reserva, com EQ-0003 abre a reserva por sair ou fora em que o
recurso está. Na app Power Apps do telemóvel, o botão **Ler QR** (que inseres à mão, passo S2) lê a etiqueta e procura logo.

O detalhe mostra o cliente, o período, o estado e os recursos, cada um com o seu ponto: Por sair, Fora desde (hora e quem) ou
Voltou (hora e estado). Há duas ações:

- **Registar saída**: saem todos os recursos da reserva que ainda não saíram. A saída regista-se a partir de 24 horas antes
  do início e até ao fim. Salas e equipamentos têm de estar Disponíveis. Os consumíveis **descontam-se do stock aqui** (e não
  ao criar a reserva, decisão de 21/12) e só saem se houver stock. A primeira saída põe a reserva **Em uso**.
- **Registar devolução** (reservas Em uso): em cada recurso que está fora escolhes como volta (**Bom**, **Com danos**, **Em
  falta** ou **Ainda não volta**, que o deixa fora). Nos consumíveis indicas quantos sobraram, que voltam ao stock. Um recurso
  que volta com danos ou em falta passa a **Em manutenção** e deixa de se poder reservar até o Gestor o pôr Disponível. A
  reserva fica **Concluída** quando nada está fora e já não há recursos por sair (ou o fim já passou).

Tudo passa pelo fluxo novo `EvReq_Saida_Registar`, que confirma a sessão, o perfil e o estado da reserva e verifica todas as
linhas antes de gravar: se uma tiver um problema (já saiu, sem stock, em manutenção), nenhuma é gravada e a mensagem diz qual.
Grava a hora e quem fez (colunas Saída em, Saída por, Devolução em, Devolução por e Estado do equipamento, que a Linha de
reserva tem desde o 01, por isso não há colunas novas) e deixa uma linha no registo de atividade.

O leitor de QR é o controlo **Leitor de código de barras** (Barcode reader) do Power Apps, que só lê na app móvel Power Apps
(iOS, Android e Windows), não no navegador ([Microsoft Learn](https://learn.microsoft.com/power-apps/maker/canvas-apps/controls/control-barcodereader),
[limitações dos controlos](https://learn.microsoft.com/power-apps/maker/canvas-apps/control-limitations)). Por isso o campo
aceita sempre o código escrito à mão. O controlo foi inserido à mão no passo S2. Desde 30/12/2026 o YAML do ecrã já o traz, tal
como o Studio o exportou (`BarcodeReader@1.0.25`, em `src/app/scrSaidas.pa.yaml`).

Custos: nenhum. O fluxo usa só o conector Dataverse, como os outros.

## S1. Script `09_saidas_devolucoes.js`

Corre o 09 na consola do endereço da organização, como os outros. Cria o fluxo `EvReq_Saida_Registar` e liga-o. Não cria
tabelas nem colunas e o 02 não precisa de correr outra vez (a equipa já pode ler e escrever as linhas de reserva).

## S2. App no Studio

1. **Power Automate › Adicionar fluxo**: `EvReq_Saida_Registar`.
2. Cola o ecrã novo `scrSaidas`. Depois elimina `scrPainel` e cola a versão nova (o mosaico Saídas e devoluções passa a abrir).
   Os outros ecrãs com sessão só mudaram na barra lateral (o item Saídas e devoluções): cola-os quando quiseres.
3. **Leitor de QR.** O `scrSaidas` já o traz. Se o Studio não o aceitar ao colar, insere-o à mão: na Vista de árvore, escolhe o
   contentor `conSaiProcura` (no `conSaiLista`). **Inserir › Multimédia › Leitor de código de barras**. Confirma que ficou dentro
   do `conSaiProcura`, à direita do Procurar, e muda:
   - nome: `bcrSaiLer`
   - **Text**: `"Ler QR"`
   - **Width**: `120` (o campo do código conta com 120) e **Height**: `44`
   - **BarcodeType**: QR code (no painel de propriedades)
   - **OnScan**: `UpdateContext({locCodigo: First(Self.Barcodes).Value});; Reset(txtSaiCodigo);; Select(btnSaiProcurar)`
   - **BorderFillColor** `evVerde` e **BorderThickness** `1` (opcional, só aspeto). O leitor não tem Fill nem Color: a cor e a
     letra do botão são **FillColor**, **TextColor** e **FontSize**. Na app publicada ficaram com os valores de origem, e por isso
     o botão aparece azul e com letra maior do que a dos outros.
   No Studio aparece o aviso de que o controlo só funciona em dispositivos móveis: é esperado.
4. Guardar, Verificador de aplicações e publicar. O leitor só se testa no telemóvel, na app Power Apps (a versão publicada).

## S3. Testes

Antes dos testes, confirma que há uma reserva Confirmada a começar nas próximas 24 horas com **um equipamento, outro recurso
que não seja consumível (uma sala ou um segundo equipamento) e um consumível com quantidade 2 ou mais** (regista uma nova e
valida-a como Gestor, se for preciso). Só uma sala não chega, porque o D1-T07 precisa dos três. Anota o stock do consumível
em Recursos.

| Teste | Passos | Esperado |
|---|---|---|
| D1-T01 | Correr o 09 duas vezes | Cria e liga o `EvReq_Saida_Registar` («ativar … 204»); à segunda diz «fluxo atualizado» e não cria nada em duplicado |
| D1-T02 | Entrar como Cliente, depois como Funcionário | O Cliente não vê Saídas e devoluções. O Funcionário vê o mosaico e o item da barra lateral, e o ecrã abre em Para sair |
| D1-T03 | Escrever o número da reserva e Procurar; depois o código de um recurso dela; depois `XX-9999` | Os dois primeiros abrem a reserva. O terceiro diz «Não há nenhum recurso com o código XX-9999.» |
| D1-T04 | Registar saída | Mensagem «Saída registada na reserva R-…: n recursos. A reserva está Em uso.» Os recursos mostram «Fora desde» com a hora e o teu nome. Em Recursos, o stock do consumível desceu a quantidade da reserva. A reserva está em Fora |
| D1-T05 | Numa reserva Confirmada que começa daqui a mais de 24 horas, procurar e Registar saída | «Ainda é cedo: a saída regista-se a partir de 24 horas antes do início da reserva.» Nada muda |
| D1-T06 | Pôr o stock de um consumível abaixo da quantidade de uma reserva e Registar saída dessa reserva | «Não foi possível registar a saída: … só há n em stock.» Nenhum recurso da reserva sai |
| D1-T07 | Na reserva do D1-T04, devolver o equipamento **Com danos**, o consumível em **Volta agora** com 2 sobras, e deixar o outro recurso em **Ainda não volta** | Mensagem com «Passaram a Em manutenção: …». O equipamento fica Em manutenção em Recursos, o stock do consumível sobe 2, e o recurso que ficou mostra-se ainda Fora |
| D1-T08 | Devolver o que ficou, **Bom** | «A reserva ficou Concluída.» Sai de Fora e aparece em Concluídas. Todos os recursos mostram «Voltou» |
| D1-T09 | No telemóvel, na app Power Apps publicada, Ler QR com a etiqueta de um recurso de uma reserva Fora | Abre essa reserva sem escrever nada e a lista passa para a pílula dela (Fora). Se o recurso estiver em mais do que uma, abre a que começa primeiro |
| D1-T10 | Uma reserva Em uso cujo fim já passou | Na pílula Fora aparece «Atrasada» a vermelho, e o detalhe diz «(atrasada: o fim já passou)» |
| D1-T11 | Abrir uma reserva, depois Procurar `R-9999` | «Não há nenhuma reserva R-9999.» e o detalhe volta a «Escolhe uma reserva na lista ou procura-a» (a anterior não fica escolhida) |
| D1-T12 | Numa devolução com um consumível fora, pôr o consumível em **Ainda não volta** e devolver só o resto | O consumível continua Fora e o stock não muda |
| D1-T13 | Com uma reserva Confirmada das próximas 24 horas aberta em dois separadores, cancelá-la como Gestor num e Registar saída no outro sem Atualizar | «Só saem recursos de reservas Confirmadas ou Em uso. Confirma o estado da reserva.» Nada sai. (A mensagem «mudou de estado entretanto» só aparece se o cancelamento acontecer durante os segundos em que o fluxo verifica as linhas.) |
| D1-T14 | Percorrer as reservas de Para sair, Fora e Concluídas | O botão **Acertar estado da reserva** não aparece em nenhuma reserva feita na app. Só surge numa reserva de exemplo do script 06 criada Em uso sem a saída da sala e dos consumíveis (é dos dados, não é erro), ou quando uma gravação falhou a meio (linhas fora com a reserva ainda Confirmada, ou tudo devolvido com a reserva ainda Em uso), e então põe a reserva no estado certo |

Fica para o relatório: o stock lê-se e grava-se em dois passos, porque o Power Automate não tem gravação condicional atómica.
O [pedido de alterações em grupo](https://learn.microsoft.com/power-automate/dataverse/change-set) do Dataverse grava tudo ou
nada, mas não admite leituras nem ciclos. Por isso duas saídas do mesmo consumível no mesmo segundo podem ler o mesmo valor,
e duas pessoas a registar a mesma linha no mesmo segundo podem ambas passar. Para encurtar essas janelas o fluxo relê a
reserva e o stock mesmo antes de gravar: um consumível cujo stock já não chega fica por sair («Não saíram por falta de stock:
…»), e uma reserva que o Gestor cancelou entretanto não é tocada. Se uma gravação falhar a meio, um recurso com danos já
ficou Em manutenção (vem antes da linha), o estado da reserva repara-se com **Acertar estado da reserva** e o stock com
**Repor stock** nos Alertas, que só soma, ou no ecrã Recursos. A saída é de todos os recursos por sair de uma vez; a
devolução pode ser parcial.

# Entrega D2 · alertas e reposição de stock

O Gestor tem um ecrã novo, **Alertas**, no menu (o mosaico deixa de dizer «em breve»). Os alertas calculam-se na hora, sem
tabela nova, e dividem-se em quatro pílulas, cada uma com a contagem:

- **Atrasadas**: reservas Em uso cujo fim já passou (há recursos por devolver).
- **Stock**: consumíveis que não estão Inativos com o Stock abaixo do Stock mínimo.
- **Por validar**: reservas Por validar que começam nas próximas 24 horas (ou já começaram).
- **Conflitos**: recursos de reservas Por validar ou Confirmadas, ainda por sair e por acabar, que estão Em manutenção ou
  Inativos (por exemplo, um projetor que voltou com danos e tem outra reserva amanhã).

O detalhe mostra a reserva ou o consumível e leva ao ecrã onde se resolve: **Abrir em Saídas e devoluções** (atrasadas),
**Abrir em Reservas** (por validar e conflitos) e **Abrir o recurso em Recursos** (conflitos e stock), que abrem logo com o
registo escolhido. No stock há o campo **Unidades que chegaram** com o botão **Repor stock**: as unidades somam-se ao stock
pelo fluxo `EvReq_Stock_Repor` (só o Gestor, de 1 a 100 000) e ficam no registo de atividade («Reposição de stock»).

Há dois avisos por e-mail para os Gestores com conta Ativa, pela ligação Outlook do 03:

- `EvReq_Stock_Aviso` corre quando o stock ou o stock mínimo de um recurso muda (saídas, devoluções, reposições ou o Gestor em
  Recursos) e avisa se um consumível ficou abaixo do mínimo (RF21).
- `EvReq_Alertas_Resumo` corre todos os dias às 8:00 (hora de Lisboa) e envia um resumo com os quatro alertas. Sem nenhum
  alerta não envia nada (RF15).

Custos: nenhum. Os fluxos usam só os conectores Dataverse e Office 365 Outlook, como os outros. O fluxo agendado conta para
os limites de pedidos do Power Automate como qualquer outro, e uma execução por dia está muito abaixo deles.

## A1. Script `10_alertas_stock.js`

Corre o 10 na consola do endereço da organização, como os outros. Cria e liga os três fluxos. Não cria tabelas nem colunas.

## A2. App no Studio

1. **Power Automate › Adicionar fluxo**: `EvReq_Stock_Repor` (os outros dois não são chamados pela app).
2. Cola o ecrã novo `scrAlertas`. Depois elimina e cola de novo `scrPainel` (o mosaico Alertas passa a abrir), `scrSaidas`,
   `scrReservas` e `scrRecursos` (abrem a reserva ou o recurso escolhido nos Alertas). O `scrSaidas` traz o leitor de QR (D1,
   passo S2). Os outros ecrãs com sessão só mudaram na barra lateral.
3. Guardar, Verificador de aplicações e publicar.

## A3. Testes

Antes dos testes, como Gestor em Recursos, põe um consumível com o Stock abaixo do Stock mínimo e um equipamento que esteja numa
reserva Confirmada futura Em manutenção. Confirma que a tua conta de Gestor tem um e-mail que consegues ler.

| Teste | Passos | Esperado |
|---|---|---|
| D2-T01 | Correr o 10 duas vezes | Cria e liga os três fluxos («ativar … 204»); à segunda diz «fluxo atualizado» e não cria nada em duplicado |
| D2-T02 | Entrar como Funcionário, depois como Gestor | O Funcionário não vê Alertas. O Gestor vê o mosaico e o item da barra lateral, e o ecrã abre em Atrasadas com as contagens nas pílulas |
| D2-T03 | Pílula Stock, escolher o consumível | Mostra o código, o stock e o mínimo. Ao gravar o stock abaixo do mínimo em Recursos chegou o e-mail «DACEventReq: stock baixo de …» |
| D2-T04 | Repor stock com `abc`, depois com `0` | «Escreve as unidades que chegaram: um número inteiro de 1 a 100 000.» Nada muda |
| D2-T05 | Repor stock com unidades que não chegam ao mínimo | «Stock de … reposto: a → b. Continua abaixo do mínimo (m).» Chega outro e-mail de stock baixo |
| D2-T06 | Repor stock até ficar acima do mínimo | O consumível sai da pílula Stock. Em Atividade há «Reposição de stock» com o código e «+n (a → b, mínimo m)» |
| D2-T07 | Pílula Conflitos, escolher a linha do equipamento em manutenção, Abrir o recurso em Recursos | O ecrã Recursos abre com esse equipamento escolhido. Pô-lo Disponível, voltar aos Alertas e Atualizar: o conflito desaparece |
| D2-T08 | Pílula Por validar (com uma reserva Por validar a começar amanhã), Abrir em Reservas | O ecrã Reservas abre em Por validar com a reserva escolhida e a pesquisa vazia, mesmo que lá estivesse texto de antes |
| D2-T09 | Pílula Atrasadas (uma reserva Em uso com o fim já passado, do D1-T10), Abrir em Saídas e devoluções | O ecrã Saídas abre em Fora com a reserva escolhida |
| D2-T10 | Em Power Automate, abrir `EvReq_Alertas_Resumo` e **Executar** (ou esperar pelas 8:00) | Chega o e-mail «DACEventReq: n alertas de hoje» com as quatro secções que têm alertas |

Fica para o relatório: o aviso de stock chega a cada mudança que deixa o consumível abaixo do mínimo (o gatilho do Dataverse não
traz o valor anterior), por isso duas saídas seguidas dão dois avisos. Os alertas não se guardam numa tabela: calculam-se na hora,
no ecrã e no resumo, e por isso nunca ficam desatualizados nem precisam de ser fechados à mão.

# Entrega D3 · estatísticas

O Gestor tem um ecrã novo, **Estatísticas**, no menu (o mosaico deixa de dizer «em breve»). Escolhe o período (**De** e
**Até**, por omissão o mês em curso) e carrega em **Calcular**. O ecrã mostra quatro cartões com os números do período
(reservas, valor estimado, pedidos e ficheiros) e sete gráficos: colunas com as reservas ao longo do período (por dia até 31
dias, por semana até 26 semanas, por mês daí para cima), anéis, barras, uma barra partida e colunas. As percentagens são sobre
o total do período, os estados seguem a ordem do processo e cada valor tem sempre a mesma cor. Os anéis e as colunas são
imagens SVG desenhadas pelas fórmulas num controlo Image, sem serviços externos nem licenças. O CSV leva as seis contagens
abaixo e não leva as colunas por dia:

- Reservas por **tipo de pedido**, por **origem**, por **estado** e por **cliente** (os 10 com mais reservas). As reservas
  contam pelo dia de início.
- **Pedidos dos clientes** por estado e **ficheiros dos pedidos por tipo** (extensão). Contam pelo dia em que chegaram.

**Exportar para Excel (CSV)** manda essas contagens ao fluxo `EvReq_Estatisticas_Exportar` (só o Gestor), que grava
`Estatisticas_AAAAMMDD-HHmmss.csv` na pasta **Estatisticas** da biblioteca **Pedidos** do SharePoint (a pasta cria-se na
primeira exportação). O botão **Descarregar o CSV** abre o ficheiro. O CSV leva ponto e vírgula entre colunas e a marca UTF-8,
por isso o Excel em português abre as colunas Dimensão, Valor e Quantidade e os acentos sem passos extra. A exportação fica no
registo de atividade.

Custos: nenhum. O fluxo usa os conectores Dataverse e SharePoint, como os do 08.

## E1. Script `11_estatisticas.js`

Corre o 11 na consola do endereço da organização, depois do 08 (usa a referência do SharePoint e a variável Site SharePoint).
Cria e liga o fluxo. Não cria tabelas, colunas nem variáveis.

## E2. App no Studio

1. **Power Automate › Adicionar fluxo**: `EvReq_Estatisticas_Exportar`.
2. Cola o ecrã novo `scrEstatisticas` e cola de novo o `scrPainel` (o mosaico Estatísticas passa a abrir).
3. Guardar, Verificador de aplicações e publicar. Os avisos de delegação nos `ForAll` sobre `Filter` são esperados: o filtro do
   período é delegável e o ForAll só trabalha as linhas que vieram (até ao limite de linhas da app, 500 por omissão).

## E3. Testes

| Teste | Passos | Esperado |
|---|---|---|
| D3-T01 | Correr o 11 duas vezes | Cria e liga o `EvReq_Estatisticas_Exportar`; à segunda diz «fluxo atualizado» |
| D3-T02 | Entrar como Funcionário, depois como Gestor | O Funcionário não vê Estatísticas. O Gestor vê o mosaico e o ecrã abre com o mês em curso já calculado |
| D3-T03 | Período de 01/12/2026 a hoje | O cartão Reservas conta as que começam no período. A soma das barras de cada gráfico de reservas dá esse número (no cartão Cliente, se houver mais de 10 clientes, só os 10 primeiros) |
| D3-T04 | Comparar o cartão Reservas por estado com o ecrã Reservas, pílula Todas | Os números batem com as reservas desse período |
| D3-T05 | Cartão Ficheiros por tipo | As extensões dos ficheiros enviados no período (por exemplo xlsx, pdf, docx), com a contagem |
| D3-T06 | Pôr Até antes de De e Calcular | «A data final é anterior à data inicial.» |
| D3-T07 | Exportar para Excel (CSV), depois Descarregar o CSV | «Estatísticas exportadas (n linhas) para Estatisticas_….csv…». O ficheiro abre no Excel com as colunas Dimensão, Valor e Quantidade e os acentos certos. Em Atividade há «Exportação de estatísticas» |
| D3-T08 | Um período sem dados (por exemplo um mês de 2025) e Exportar | O valor estimado mostra 0,00 €, os cartões dizem «Sem dados neste período.» e a exportação diz «Não há estatísticas para exportar neste período.» |
| D3-T09 | Abrir Estatísticas num ecrã largo e no telemóvel | Colunas azuis por dia de início, anéis para tipo de pedido e origem, barras para estado e cliente, uma barra partida para os pedidos e colunas para os ficheiros. Dois gráficos por linha no ecrã largo, um no telemóvel, com a legenda por baixo do anel. Nada cortado e a contagem do centro dos anéis igual à do cartão Reservas |
| D3-T10 | Calcular um período de 3 meses e outro de 1 ano | O primeiro gráfico passa a «por semana» e a «por mês». A soma das colunas dá o cartão Reservas |

Fica para o relatório: as estatísticas calculam-se na app sobre as linhas do período, até ao limite de linhas da app (500 por
omissão, 10 000 no máximo segundo o Microsoft Learn, em Definições › Geral). Para volumes maiores, o passo seguinte seria uma vista agregada no Dataverse
ou um relatório Power BI. O Power BI dentro da app ficou de fora a 24/12: quem o vê precisa de licença paga e de acesso
próprio ao painel, com a conta Microsoft em vez do perfil da app (Microsoft Learn, Power BI tile control).

# Entrega D4 · requisição, fatura e menu das reservas

Cada reserva da lista do ecrã **Reservas** ganha um botão **⋯** à direita (RF14). Abre um cartão por cima do ecrã com as ações
que o teu perfil pode fazer no estado dessa reserva. O que não se pode fazer não aparece:

| Ação | Quem | Quando |
|---|---|---|
| Ver o detalhe | Funcionário e Gestor | Sempre |
| Validar a reserva, Rejeitar a reserva… | Gestor | Por validar |
| Cancelar a reserva… | Gestor (Por validar e Confirmada), Funcionário (Por validar que registou) | Como o botão do detalhe |
| Registar a saída ou a devolução | Funcionário e Gestor | Confirmada ou Em uso (abre as Saídas nessa reserva) |
| Emitir a requisição em PDF | Funcionário e Gestor | Confirmada, Em uso, Concluída ou Faturada |
| Preparar a fatura (vai ao Gestor) | Funcionário | Concluída e ainda sem fatura, ou com a fatura por validar (refaz-se) |
| Preparar e emitir a fatura | Gestor | Concluída e ainda sem fatura, ou com a fatura por validar («Preparar de novo e emitir») |
| Validar e emitir a fatura | Gestor | Concluída com a fatura por validar |
| Abrir a última requisição, Abrir a fatura, Abrir o ficheiro para o ERP | Funcionário e Gestor | Quando o ficheiro existe |

Rejeitar e cancelar fecham o menu e pedem o motivo no campo do detalhe (no telemóvel, por baixo da lista), porque o motivo vai
no e-mail ao cliente.

Os PDF fazem-se sem Encodian: o fluxo escreve a requisição ou a fatura em HTML, cria o ficheiro numa pasta temporária
`DACEventReq` do teu OneDrive, converte-o para PDF com a ação **Converter ficheiro** do conector OneDrive for Business, grava o
PDF na biblioteca **Pedidos** do SharePoint (pastas **Requisicoes** e **Faturas**). O HTML apaga-se logo depois da conversão,
corra ela bem ou mal. A app manda abrir o PDF logo a seguir. O navegador pode bloquear essa janela, e nesse caso o PDF abre-se no
menu, em **Abrir a última requisição** ou **Abrir a fatura**.

A fatura (RF13) só se faz numa reserva **Concluída** (todos os recursos devolvidos). Salas e equipamentos: preço por hora ×
horas da reserva × quantidade, sempre, mesmo sem saída registada (as salas muitas vezes não a têm). Consumíveis: preço por
unidade × (quantidade que saiu − quantidade devolvida), e um consumível que não chegou a sair não se cobra. Soma-se o IVA à
taxa normal de 23 % (artigo 18.º do Código do IVA). A preparada pelo Funcionário fica **Por validar**: o PDF diz «Fatura por
validar» e o Gestor valida-a no menu. Na validação o fluxo volta a calcular e recusa se o total mudou entretanto (por exemplo,
um preço alterado), para o Gestor nunca emitir um valor que não viu. Emitida, a reserva fica **Faturada** e grava-se também
um CSV para o ERP (ponto e vírgula, vírgula decimal, marca UTF-8, como o das estatísticas). A referência da fatura é o número
da reserva: o número legal da fatura atribui-o o ERP, que é o programa certificado.

Colunas novas: na Reserva, Estado da fatura (Por validar, Emitida), Fatura sem IVA, IVA da fatura, Total da fatura, Fatura em
PDF, Fatura para o ERP (CSV), Requisição em PDF, Fatura emitida em, Fatura preparada por e Fatura emitida por. No Recurso,
Preço por unidade (€), só para os consumíveis. Na Linha de reserva, Quantidade devolvida.

Custos: nenhum. O OneDrive for Business é um conector padrão, incluído na licença do Microsoft 365, como o SharePoint e o
Dataverse que já usas.

## F1. Referência de ligação do OneDrive

Antes do 12: em **make.powerapps.com › Soluções › DACEventReq › Novo › Mais › Referência de ligação**, escolhe o conector
**OneDrive for Business**, em Ligação carrega em **Nova ligação**, entra com a tua conta da escola e grava. Dá-lhe o nome a
mostrar `DACEventReq · OneDrive for Business` (o nome lógico fica o que o Power Apps propuser, por exemplo
`gev_DACEventReqOneDriveBusiness`). O 12 usa a referência da solução cujo nome a mostrar começa por «DACEventReq», com o nome
lógico exato que ela tiver. Se não houver nenhuma assim, aproveita a ligação de outra referência ao OneDrive que ainda exista
e cria a sua. Ligações apagadas saltam-se. Sem nenhuma ligação válida, o 12 para logo no início com esta mesma instrução e
não mexe em nada.

## F2. Scripts

Na consola do endereço da organização, por esta ordem (num ambiente novo, monta primeiro tudo até à D3 e só depois
esta parte: o 04 e o 09 novos usam colunas que só o 12 cria):

1. **12** (`12_requisicao_fatura.js`): cria as colunas, as duas relações, publica, cria e liga os fluxos
   `EvReq_Requisicao_Emitir` e `EvReq_Fatura_Preparar`. Precisa do 08 (referência do SharePoint e variável Site SharePoint).
2. **04** outra vez: o `EvReq_Recurso_Guardar` passa a gravar o preço dos consumíveis em Preço por unidade, e o
   `EvReq_Reserva_Criar` passa a calcular o valor estimado dos consumíveis por unidade.
3. **09** outra vez: a devolução passa a gravar a quantidade devolvida dos consumíveis (a fatura precisa dela).

## F3. App no Studio

1. **Power Automate › Adicionar fluxo**: `EvReq_Requisicao_Emitir` e `EvReq_Fatura_Preparar`.
2. **Dados**: atualiza as tabelas Reservas, Recursos e Linhas de reserva (os três pontos › Atualizar), para a app ver as
   colunas novas.
3. Cola o `App.Formulas.pt.txt` na propriedade Formulas do objeto App (há um token novo, `evVeu`, a cor do véu por trás do
   menu).
4. Elimina e cola de novo `scrReservas` e `scrRecursos`.
5. Guardar, Verificador de aplicações e publicar.
6. Em **Recursos**, abre cada consumível e preenche o **Preço por unidade (€)**. Sem preço, a linha da fatura sai a 0,00 € e
   o fluxo avisa na mensagem.

## F4. Testes

| Teste | Passos | Esperado |
|---|---|---|
| D4-T01 | Correr o 12 duas vezes | Na primeira cria 10 colunas, 2 relações e os 2 fluxos ligados. Na segunda diz que já existem e «fluxo atualizado» |
| D4-T02 | Em Recursos, abrir um consumível e depois uma sala | O campo diz «Preço por unidade (€)» no consumível e «Preço por hora (€)» na sala |
| D4-T03 | Como Funcionário, ⋯ numa reserva Por validar que registou | Vê «Ver o detalhe» e «Cancelar a reserva…». Não vê Validar nem Rejeitar |
| D4-T04 | Como Gestor, ⋯ numa reserva Por validar, depois «Validar a reserva» | O menu fecha, a reserva fica Confirmada e o cliente recebe o e-mail, como no botão do detalhe |
| D4-T05 | ⋯ numa Confirmada, «Registar a saída ou a devolução» | Abre as Saídas com essa reserva escolhida |
| D4-T06 | ⋯ numa Confirmada, «Emitir a requisição em PDF» | «A criar a requisição…», depois a mensagem com o nome do ficheiro e o PDF abre, com o cliente, o período e os recursos. Está em Pedidos › Requisicoes. O ⋯ passa a ter «Abrir a última requisição» |
| D4-T07 | ⋯ numa Por validar | Não há «Emitir a requisição» |
| D4-T08 | Como Funcionário, ⋯ numa Concluída, «Preparar a fatura (vai ao Gestor)» | O PDF diz «Fatura por validar», com as linhas, o subtotal, o IVA de 23 % e o total. O detalhe mostra «Fatura: Por validar · … € com IVA» e «Fatura preparada por» |
| D4-T09 | Como Gestor, ⋯ nessa reserva, «Validar e emitir a fatura» | A reserva fica Faturada, o PDF diz «Fatura», e há «Abrir o ficheiro para o ERP (CSV)». O CSV abre no Excel com as colunas e o total certos |
| D4-T10 | Preparar como Funcionário. Como Gestor, mudar em Recursos o preço de um recurso da reserva (o Funcionário só consulta) e validar a fatura | O Gestor recebe a recusa a dizer que os valores mudaram. Com «Preparar de novo e emitir», emite com o preço novo |
| D4-T11 | Como Gestor, ⋯ noutra Concluída, «Preparar e emitir a fatura» | Emite logo: Faturada, PDF e CSV |
| D4-T12 | Contas de um consumível: sair 10, devolver 3, preço 2,00 € | A linha da fatura diz 7 unidades e 14,00 € |

Fica para o relatório: a conversão para PDF passa pelo OneDrive de quem é dono da ligação (a pasta temporária esvazia-se a cada
PDF). A Microsoft documenta que a conversão às vezes falha logo depois de criar o ficheiro, por isso o fluxo espera 3 segundos e,
se falhar, repete até 3 vezes. A fatura é um documento de apoio: a fatura legal sai do ERP certificado, com os dados do CSV.

# Acertos da revisão geral (29/12/2026)

A revisão do projeto antes da entrega deu origem a três acertos, que se publicam por esta ordem. Não há tabelas, colunas nem
fluxos novos, e as entradas e as saídas dos fluxos não mudam. Escolhe uma altura em que ninguém esteja a usar a app.

## R1. Script `03_fluxos.js` outra vez

Corre-o na consola do endereço da organização. No fim aparecem sete linhas «fluxo atualizado» e sete linhas «ativar» com 200
ou 204. Enquanto corre, durante cerca de um minuto, as entradas na app ficam desligadas. O que muda:

- O código de recuperação e o aviso de pedido de conta repetido seguem para o e-mail guardado na conta.
- Um código errado responde o mesmo que um e-mail sem conta.
- O nome, o e-mail e o motivo que alguém escreveu entram nos e-mails como texto simples.

## R2. Serviço de hash e de leitura das fichas

A versão nova está em `azure/servico-hash`, no [DAC2627](https://github.com/RiGuJeCaAb/DAC2627). O zip de publicação passa a ter
**seis** ficheiros: sem o `ficha_fio.js` o serviço não arranca e ninguém entra na app.

## R3. App no Studio

Mudam os 16 ecrãs: nove propriedades do comportamento, na primeira tabela, e os valores do desenho, nas outras duas. Elimina e cola de
novo um ecrã de cada vez, como nas outras partes, e publica uma só vez, no fim. A ordem é esta: `scrEntrar`, `scrPainel`,
`scrAlertas`, `scrClientes`, `scrConta`, `scrCriarConta`, `scrDisponibilidade`, `scrEstatisticas`, `scrNovoPedido`, `scrPedidos`,
`scrPedidosClientes`, `scrRecuperar`, `scrRecursos`, `scrReservas`, `scrUtilizadores` e `scrSaidas`.

O `scrEntrar` vai primeiro porque é ele que define a `gblSessao`, que o desenho dos outros lê. O `scrPedidosClientes` vai antes do
`scrReservas` por causa da `gblDoPedido`, e o `scrSaidas` fica para o fim por causa do leitor de QR. Depois dos dois primeiros, abre
a pré-visualização e confirma o desenho antes de colar os outros: os botões ficam ao lado da saudação, os campos têm as quatro
linhas do contorno e as pílulas mostram o delas. Enquanto um ecrã está eliminado, os menus dos outros dão erro. Desaparece quando o
novo entra com o mesmo nome. Se entrar com `_1` no fim, o antigo ainda lá estava: elimina os dois e cola outra vez.

| Ecrã | Controlo e propriedade | O que passa a fazer |
|---|---|---|
| `scrEntrar` | o ecrã, `OnVisible` | Esquece a reserva que a conta anterior deixou a meio |
| `scrEntrar` | `btnEntrar.OnSelect` | O relógio do bloqueio de um e-mail não aparece quando se escreve outro |
| `scrConta` | o ecrã, `OnVisible` | Limpa as palavras-passe escritas e não enviadas |
| `scrNovoPedido` | o ecrã, `OnVisible` | Limpa o pedido por enviar quando entra outra conta |
| `scrNovoPedido` | `drpNovRecurso.Items` | Só mostra salas e equipamentos |
| `scrNovoPedido` | `lblNovModelosNota.Text` | Diz que as fichas em branco demoram uns segundos a ficar prontas |
| `scrPedidos` | `tmrPedidosGuarda.OnTimerEnd` | Lê os pedidos e as reservas de novo ao abrir |
| `scrPedidosClientes` | `tmrPedidosClientesGuarda.OnTimerEnd` | Lê os pedidos e os ficheiros de novo ao abrir |
| `scrDisponibilidade` | `tmrDisponibilidadeGuarda.OnTimerEnd` | Lê as reservas e os recursos de novo antes de dizer o que está livre |

O desenho foi acertado depois de ver a app com o Windows a 125 % (29/12):

| O que se via | Causa | O que muda |
|---|---|---|
| Botões do Painel cortados. Em janelas baixas, o detalhe desaparecia por baixo da lista | As larguras das filas que quebram somavam exatamente a do contentor. A 110, 125 ou 150 % falta uma fração de píxel, e o último elemento desce para uma linha sem altura | Cada fila tem pelo menos 1 px de folga |
| Contornos cortados nos campos, nos botões e nos cartões | O contorno desenha-se metade fora da caixa, e o contentor corta essa metade | 1 px de margem onde há contornos encostados |
| Pílulas e cartões da Disponibilidade sem contorno | O Power Apps não desenha o contorno de um botão em `DisplayMode.View` | Passam a `DisplayMode.Disabled`, com as mesmas cores |
| Títulos cortados em telemóveis estreitos, e textos a quebrar num Mac ou num iPad | Lá a app mostra a Open Sans, mais larga do que a Segoe UI do Windows | Tamanho, largura ou altura de cada texto |

O `test_folgas.py` confirma as três primeiras linhas em todas as larguras de 360 a 1900 px.

Depois: Guardar, Verificador de aplicações e publicar. Confirma também num ecrã a 125 ou 150 %, e não só a 100 %.

### Fundos, telemóveis e janelas baixas (30/12)

Com a app publicada a 30/12 às 12:42, vista de 360 a 1855 px de largura, acertaram-se os pontos da tabela. Mudam outra vez
os 16 ecrãs, que se colam pela mesma ordem e se publicam uma só vez. A App não muda. Começa por colar só o `scrNovoPedido`, que tem
uma peça de cada, e confirma-o na pré-visualização com uma sessão de Cliente e um pedido escolhido, a 375 e a 1366 px, antes de
colar os outros.

| O que se via | Causa | O que muda |
|---|---|---|
| Cartões e botões a tocar no fundo da janela | Num contentor que desliza, o Power Apps não desenha a margem de baixo (`PaddingBottom`) | Um espaço no fim de cada página (`con…Fim`). Nos cartões, quem desliza passa a ser um contentor por dentro (`con…Corpo`), e o cartão guarda a margem |
| No telemóvel, textos cortados na borda de um cartão com a sua própria barra, ou um vazio no fim dele | A altura do cartão era um número fixo | Empilhados, os cartões têm a altura do que levam dentro, e só a página desliza |
| No telemóvel, contactos e observações partidos em linhas curtas | O nome do campo ocupava 140 px ao lado do valor | Com menos de 420 px o nome fica por cima do valor. A partir daí ficam lado a lado, com 150 a 197 px para o nome |
| Nomes com reticências nas listas, sem maneira de os ler | Só têm uma linha | O texto inteiro aparece ao passar o rato. Num telemóvel, onde não há rato, aparece na faixa das mensagens quando se toca nele, nas listas que não abrem um detalhe |
| O contorno direito das listas cortado em telemóveis de 360 e 375 px, e o dos cartões da Disponibilidade até aos 390 | Uma galeria que estica, sem largura mínima escrita, não desce dos 320 px que o Studio lhe dá | `LayoutMinWidth = 0` em 23 galerias |
| Em Utilizadores, com o telemóvel deitado, o botão da direita (Recusar ou Bloquear) só com metade do contorno | Os dois botões enchiam a fila ao píxel, e os 2 px de margem estavam todos do lado esquerdo | 1 px de cada lado |
| Em janelas com menos de 538 px de altura (um portátil Full HD com o Windows a 150 %), o botão Sair a sair pelo fundo do menu. Contas feitas com as medidas do `.msapp` | A galeria do menu enche o que sobra e, sem altura mínima escrita, não desce dos 287 px | `LayoutMinHeight = 0` nas 13 galerias `galNav…`, e a letra do menu com menos 1 ponto quando a barra de deslocamento aparece |
| «Confirmadas» em duas linhas no separador | O mínimo de 96 px era curto para o texto | 101 ou 109 nas Reservas, 122 nos Recursos e na Disponibilidade |
| Pormenores: margem a mais em «Convertido em reserva», duas linhas quase coladas no fim dos pedidos enviados, nomes de ficheiros encostados à linha de baixo, o título de Os meus pedidos acima do meio dos botões | Valores contados à letra ou fixos | Largura das pílulas compridas, linhas de 56 px, o traço só quando a lista está vazia e a altura do título |
| O título «Conta bloqueada por 5 tentativas falhadas» sem a segunda linha, em todas as larguras, e noutros textos a última linha tapada só em algumas: «Departamento de Marketing» em Clientes com o telemóvel deitado, o e-mail de uma conta, «Funcionário» em A minha conta | A altura destes textos é uma conta (letras a dividir pela largura) que por vezes dava uma linha a menos | Contas que chegam sempre. Em A minha conta a pílula «Ativa» passa para a linha do perfil, e o nome fica com a largura toda |
| «Aparece à direita» em Enviar pedido, que num telemóvel fica em baixo, e «validar» no mosaico Reservas de quem não valida | Texto igual para todos | «Aparece em Pedidos enviados» e «Registar e acompanhar reservas e requisições» |
| «e-mail» partido no hífen, no primeiro passo de Recuperar, em todos os computadores e tablets | O cartão tem 460 px de largura e a frase quebrava aí | A mesma frase por outra ordem: «Enviamos para o e-mail da conta um código de uso único. Vale 15 minutos.» |
| Cinco textos que não diziam bem o que se passava: «Período de .» enquanto as Estatísticas calculam, «Não há reservas neste separador.» quando foi a pesquisa que não encontrou nada, «2 ocupados» por baixo de Salas, «Ainda não volta deixa-o fora.» na devolução e um mosaico do Cliente sem falar em enviar pedidos | Textos fixos, anotados na revisão de 29/12 | «A calcular o período.», «Sem resultados neste separador.» nas cinco listas com pesquisa, «2 ocupadas» e «1 livre», «Com «Ainda não volta», o recurso continua fora.» e «Enviar pedidos e acompanhar o estado de cada um.» |

A sugestão de palavra-passe junta agora maiúsculas, minúsculas e algarismos (teste T07b). A app continua a pedir só os 15 carateres.

Há 27 contentores novos e não sai nenhum controlo. Quinze são o espaço do fim da página, um em cada ecrã menos no Painel, e dez são
os `con…Corpo` dos cartões. Os outros dois são o `conNovJuntar`, que dá folga ao contorno do botão «Juntar anexos», e o
`conContaDadosPerfil`, a linha do perfil e da pílula em A minha conta. Um contentor novo que divide uma linha com outro precisa de
`LayoutMinWidth = 0`, senão fica com os 250 px que o Studio lhe dá e tapa o que está ao lado.

Quem mexer nestas alturas tem de respeitar duas regras. A barra de deslocamento tira 15 px à largura, os textos ocupam mais linhas e os
cartões crescem. Por isso, empilhada, a página desliza sempre, nem que sejam 2 px, e a largura dos dados vem do cartão e não do
contentor que desliza. Sem isso a barra podia aparecer e desaparecer sem parar em alguns tamanhos de janela.

O `test_folgas.py` tem um teste para as sete primeiras linhas da tabela, para os separadores e para estas duas regras. Tem outro que faz,
de 360 a 1900 px, a conta das linhas de cada texto sem altura automática, com os nomes e os e-mails dos dados de exemplo.

## R4. Testes

| Teste | Passos | Esperado |
|---|---|---|
| R-T01 | Em Esqueci-me da palavra-passe, pedir um código com o e-mail de uma conta que existe. Escrever 000000 no código e, nos dois campos, a mesma palavra-passe inventada com pelo menos 15 carateres, e carregar em Definir palavra-passe. Repetir tudo com um e-mail sem conta | O código chega ao e-mail guardado na conta. Das duas vezes a resposta é «Código inválido ou expirado. Confirma o último e-mail recebido ou pede um código novo.» |
| R-T02 | Depois de publicar o serviço, entrar com uma conta que já existia | Abre o Painel |
| R-T03 | Como Cliente, enviar a ficha Word preenchida só nos cinco campos obrigatórios e carregar em Atualizar | A leitura fica «Lida», com o tipo, o recurso e o dia com as horas, e mais nenhum campo. Com a versão antiga do serviço ficava «Incompleta», com as instruções da ficha nos campos opcionais |
| R-T04 | Falhar cinco vezes a entrada com um e-mail e depois uma vez com outro | O segundo mostra «Tentativa falhada 1 de 5», sem o relógio |
| R-T05 | Em A minha conta, escrever nos três campos, ir ao Painel e voltar | Os campos aparecem vazios |
| R-T06 | Em Enviar pedido, Preencher aqui, abrir a lista «Sala ou equipamento» | Não aparecem consumíveis |
| R-T07 | Como Funcionário, Criar reserva a partir de um pedido, sair sem registar, entrar outra vez e abrir Reservas | Abre a lista das reservas, e não o formulário |
| R-T08 | Abrir Disponibilidade | «A consultar…» durante um instante e depois os resultados |

# Dados de exemplo (`05_dados_exemplo.js`)

Corre na consola, depois do 04. Cria 12 clientes (4 departamentos internos e 8 externos), 10 salas, 10 equipamentos e 10
consumíveis, todos inventados. Uma sala e um equipamento ficam Em manutenção, e as Pilhas AA ficam abaixo do stock mínimo,
para testar os alertas mais tarde. Os códigos seguem a regra do fluxo (SL-, EQ-, CN- e o número seguinte ao maior que já
existe). Correr outra vez não duplica nada: um cliente com o mesmo NIF ou um recurso com o mesmo nome fica como está.

Os e-mails usam o domínio reservado `.example`, que não entrega mensagens. Para receberes os e-mails de confirmação e
rejeição, muda em Clientes o e-mail de um deles para um teu, de teste.

O script não cria contas da app. Para testar como Cliente, regista uma conta nova na app, e depois o Gestor aprova-a em
Utilizadores com o perfil Cliente e associa-a a um destes clientes.

# Reservas de exemplo (`06_reservas_exemplo.js`)

Corre na consola, depois do 05. Cria 4 reservas para cada um dos 12 clientes (48 ao todo), com datas contadas a partir do dia
em que corres o script, em dias úteis, das 09:00 às 13:00 ou das 14:00 às 18:00:

- duas no passado, Concluída, Faturada, Cancelada ou Rejeitada (com motivo);
- duas a partir de hoje: duas ficam Em uso e decorrem agora (começaram há uma hora, acabam daqui a três), as outras ficam
  Confirmada, Por validar, Rejeitada ou Cancelada nos dias úteis seguintes.

Cada cliente tem reservas só de sala, de sala com equipamento e consumíveis, de sala com consumíveis e requisições só de
equipamento. Só entram recursos no estado Disponível: os que estão em manutenção no teu ambiente ficam de fora e o registo
do script diz quais. O valor estimado conta só as horas × preço/hora das salas e dos equipamentos (desde a D4 o fluxo da app
soma também os consumíveis, que este script deixa de fora). Nos equipamentos das reservas Em uso fica a hora de saída, e nas
Concluídas e Faturadas também a devolução, em bom estado.

Nenhum recurso fica com duas reservas ativas (Por validar, Confirmada, Em uso) ao mesmo tempo, contando também as que já
existiam no ambiente: o script lê as linhas ativas e salta os recursos ocupados. Os consumíveis nunca passam do stock, e um
nome de recurso repetido fica de fora. Para testar um conflito, cria na app uma reserva por cima de uma Confirmada destas,
com o mesmo recurso.

Correr outra vez não duplica nada, mesmo noutro dia: cada reserva leva nas observações a marca «Exemplo E-01» a «Exemplo
E-48». Para recomeçar, apaga as reservas com essa marca. O script não cria contas, por isso «Registada por» e «Validada
por» ficam vazios.


# Dados para os testes D1 a D4 (`13_dados_testes.js`)

O 13 cria as reservas, os recursos e os pedidos de que os testes D1-T07 a D4-T12 precisam, com todos os campos preenchidos.
Corre-o na consola do endereço da organização **no dia em que fazes os testes**, depois do 05, do 06 e do 12: as datas contam a
partir da hora a que o corres, e as reservas de «agora» e das «próximas 24 horas» deixam de servir no dia seguinte. É
idempotente (marca «Teste T-nn» nas observações das reservas e «Teste P-nn» nas observações dos pedidos). Para repetir noutro
dia, apaga as reservas «Teste T-» e os pedidos «Teste P-» em make.powerapps.com, nas tabelas Reserva e Pedido do cliente (a app
não apaga registos), e corre outra vez. Num ciclo novo o 13 volta a pôr o Projetor portátil Em manutenção e os Sacos de oferta
com 6 unidades, e avisa no registo dos equipamentos que ficaram Em manutenção. Não cria contas: usa o primeiro
Funcionário ativo em Registada por, Saída por, Devolução por e Fatura preparada por, o primeiro Gestor ativo em Validada por e
Fatura emitida por, e as contas de Cliente que já existem nos pedidos.

**Antes de repetir, repõe o stock no ecrã Recursos:** apagar as reservas não devolve o que elas gastaram. Cada corrida gasta 80
Cordões para crachá, 65 Crachás em PVC, 54 Garrafas de água, 8 Marcadores para flipchart e 7 Pacotes de café. Os testes gastam
mais 10 Pacotes de café na T-01: saem 12 no D1-T04 e voltam 2 no D1-T07. Com o stock do 05, à sexta corrida seguida já não há
para a T-10 nem para a T-14, e o registo diz que consumível falta.

**Recursos novos:** Sala Arrábida (22 €/h), Coluna de som portátil (12 €/h), Projetor portátil (18 €/h, **Em manutenção**),
Pacotes de café (2,00 €/un., stock 200, mínimo 20) e Sacos de oferta (1,50 €/un., stock 6, **abaixo do mínimo** de 25). Os
consumíveis do 05 sem preço por unidade ficam com um preço (os que já preencheste não mudam).

| Marca | Estado e quando | Para os testes |
|---|---|---|
| T-01 | Confirmada, a começar na próxima hora cheia (4 h), sala + equipamento + 12 pacotes de café | D1-T04 (saída), D1-T07, D1-T08 |
| T-02 | Em uso desde há uma hora, sala + equipamento + 30 garrafas de água, tudo fora | D1-T09 (QR do equipamento), D1-T12 |
| T-03 | Em uso, no dia útil anterior das 14:00 às 18:00, dois equipamentos fora | D1-T10 e D2-T09 (atrasada) |
| T-04 | Confirmada, a começar daqui a 3 horas (2 h), sala | D1-T13 (cancelar num separador, sair no outro) |
| T-05 | Confirmada, no dia útil seguinte à tarde, Área do cliente, ligada ao pedido Teste P-04 | D4-T05, D4-T06 |
| T-06 | Por validar, a começar nas próximas 24 horas | D2-T08, D4-T07 |
| T-07 | Por validar, daqui a 3 dias úteis | D4-T04 (o Gestor valida pelo ⋯) |
| T-08 | Por validar, daqui a 4 dias úteis, registada pelo Funcionário | D4-T03 |
| T-09 | Confirmada, daqui a 2 dias úteis, com o Projetor portátil (em manutenção) | D2-T07 (conflito) |
| T-10 | Concluída há 2 dias úteis, sala + equipamento + 30 garrafas (6 devolvidas) | D4-T08, D4-T09 |
| T-11 | Concluída há 3 dias úteis, sala + equipamento | D4-T10 (mudar o preço entre preparar e validar) |
| T-12 | Concluída há 4 dias úteis, equipamento + 80 crachás (15 devolvidos) | D4-T11 |
| T-13 | Concluída no dia útil anterior, sala + 10 pacotes de café (3 devolvidos) | D4-T12: a linha do café dá 7 un. e 14,00 € |
| T-14, T-15 | Faturadas a 8 e 10 dias úteis, com a fatura emitida (sem IVA, IVA e total) | D3-T03, D3-T04 |
| T-16, T-17 | Rejeitada e Cancelada, com motivo | D3-T03, D3-T04 |

**Pedidos (Preenchido na app, sem ficheiros):** Teste P-01 Recebido, P-02 Em análise, P-03 Recusado (com motivo) e P-04
Convertido em reserva (T-05). O D3-T05 conta os ficheiros reais que enviaste a 18/12 (P-1004 a P-1007).

O registo diz, para cada reserva, o número, o horário, o cliente, os códigos das etiquetas e o valor. Guarda-o: o D1-T09
precisa do código do equipamento da T-02 para o QR. O 13 corre a seco com `node construcao/testes/dados13.mjs` (há teste).

