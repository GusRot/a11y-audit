# Run manifest

Cada execução que alcança o orquestrador preserva seu estado final em `run.json`, validado pelo schema público `0.1`. O arquivo é escrito no diretório indicado por `--output`, primeiro em um temporário exclusivo e depois renomeado atomicamente, com permissão inicial `0600`.

O manifesto registra:

- ID, status e horários UTC do run;
- origem autorizada, modo do navegador, timeout e viewport;
- nomes dos inputs de jornada efetivamente configurados, nunca seus valores;
- provider de IA e sua versão de configuração, modelo e limites efetivamente selecionados, sem credenciais;
- stop points destrutivos;
- versões do protocolo, schema, guia científico, evidência, finding e relatório;
- versões de Node.js, Playwright e Chromium efetivamente usados;
- estado e versão de axe, Lighthouse, adaptadores de jornada e avaliador de IA;
- resultado sanitizado de cada teste, incluindo bloqueios ambientais;
- contagens de testes, evidências e findings.

Para reduzir exposição, `target_origin` não contém path, query ou fragment. O manifesto também não recebe caminho do protocolo, diretório absoluto de saída, valores dos inputs, nomes de variáveis de ambiente, cookies, storage ou credenciais.

O estado dos instrumentos evita falsa proveniência: axe aparece como `used` somente quando o run produziu evidência axe e como `available_not_used` nos demais casos. Lighthouse aparece como `used` somente quando uma evidência importada por provider registra sua versão; sem provider permanece `not_configured`. A configuração em `configuration.ai` não implica uso: `instruments.ai_evaluator` muda somente quando o avaliador participa de fato do run. Adaptadores usados formam uma lista versionada.

Uma execução `failed` também produz manifesto antes de a CLI retornar exit code diferente de zero. Runs `completed_with_blocks` preservam motivos e contagem de bloqueios, sem tratá-los como findings. Falhas anteriores à criação de um resultado de run, como configuração inválida ou impossibilidade de iniciar o navegador, ainda não possuem estado final que possa ser persistido.
