# Regras do repositório DACEventReq

- Escrita em português europeu (PT-PT). Trata o utilizador por tu.
- **Nenhum segredo no repositório**: nada de chaves, palavras-passe, cadeias de ligação, tokens nem a `DAC_CHAVE_API`. Usa variáveis de ambiente da solução ou definições do App Service, e documenta só o nome da variável.
- Não edites à mão ficheiros `.msapp` nem a solução desempacotada em `src/`. Alterações à app fazem-se no Power Apps e voltam por `pac solution unpack`.
- A IA não entra com perfis da app nem escreve palavras-passe.
- Restrições do trabalho: sem Entra ID (autenticação própria com hash no App Service), sem Encodian, sem Azure Function, sem conector Aprovações.
- Commits pequenos, com mensagem que diga o que mudou.
