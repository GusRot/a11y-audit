# Provider OpenAI

## Objetivo

O Marco 14 conecta a avaliação contextual existente à OpenAI sem transformar o núcleo em uma aplicação dependente do SDK ou de um modelo fixo. `OpenAIAccessibilityEvaluator` continua implementando o mesmo contrato `AccessibilityEvaluator` usado pelo mock, pelo roteador e pelo controle de orçamento.

## Limites desta primeira etapa

O provider recebe duas dependências explícitas:

- um `OpenAIResponsesClient`, interface mínima que representa a operação `create` da Responses API;
- um nome de modelo fornecido pelo chamador, nunca embutido no evaluator.

`FetchOpenAIResponsesClient` é o adaptador HTTP padrão para `POST /v1/responses`. Essa separação permite substituir o transporte em testes ou por um SDK futuro sem alterar avaliação, roteamento ou findings. Nenhuma chamada real faz parte dos testes normais.

O request contém o system prompt versionado e um input JSON serializado. Artefatos textuais permanecem UTF-8; binários são representados como base64 com encoding explícito. O provider solicita `store: false`, encaminha `AbortSignal`, extrai itens `output_text` e valida novamente o JSON retornado com o schema local `evaluation-result.schema.json`.

O provider aceita tanto o campo agregado `output_text` quanto os itens textuais da lista `output`. Resposta ausente, texto que não seja JSON e contrato local inválido falham explicitamente; não são convertidos em pass, finding ou conclusão fabricada.

## Segurança atual

O cliente HTTP:

- exige endpoint HTTPS;
- mantém a chave em campo privado;
- não inclui corpo de erro remoto nem credencial em mensagens de exceção;
- encaminha apenas status HTTP para diagnóstico.

A leitura exclusiva de `OPENAI_API_KEY` do ambiente, a classificação detalhada de falhas e a telemetria sanitizada são tratadas nas seções abaixo.

## Structured Outputs

Os dois providers enviam `text.format.type = json_schema` e `strict: true`, conforme a [referência oficial da Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create/). Os schemas seguem o subconjunto aceito pelo modo estrito: raiz como objeto, todas as propriedades obrigatórias e `additionalProperties: false` em cada objeto.

Na avaliação, `finding` é obrigatório no formato do provider e aceita objeto ou `null`; `pass` e `inconclusive` usam `null`, que é removido antes da validação pelo contrato local. Assim, o schema AJV existente continua soberano sobre as regras condicionais: `fail` exige finding, `pass` o proíbe e `inconclusive` exige revisão humana.

Na jornada, o enum de `candidate_id` é construído a cada request exclusivamente com os IDs seguros presentes naquele contexto. Depois da resposta estruturada, o provider ainda valida tipos, limites, propriedades exatas e associação à lista original. Structured Outputs reduz respostas malformadas, mas não substitui validação no limite da aplicação.

## Decisão limitada da jornada

`OpenAIJourneyDecisionProvider` implementa o fallback já previsto por `JourneyDecisionProvider`. Ele recebe somente `current_url`, estado-alvo e a lista de candidatos produzida pelas heurísticas locais. Cada candidato mantém ID, tipo, nome acessível, sinais, confiança e, quando já existente, URL ou seletor.

A resposta aceita apenas `candidate_id`, `confidence` e `rationale`. O provider rejeita propriedades extras e exige que o ID retornado pertença exatamente à lista enviada. Portanto, uma resposta não pode introduzir URL, seletor, ação ou destino. O `JourneyDiscoveryEngine` repete essa checagem ao resolver o ID, mantendo defesa em profundidade antes das políticas de destino e stop points do navegador.

O provider não é chamado quando uma heurística determinística já encontrou candidato com confiança suficiente. A quantidade total de chamadas por run continua sendo uma etapa separada do marco.

## Configuração explícita `0.1`

A CLI e o contrato persistente de projeto aceitam `provider`, modelo, timeout, tentativas e limite de tokens de saída. O padrão é `provider = none`; selecionar `openai` exige um modelo explícito. Os limites aceitos são timeout de 1.000 a 120.000 ms, uma a cinco tentativas e 64 a 16.384 tokens de saída.

As opções correspondentes são `--ai-provider`, `--ai-model`, `--ai-timeout`, `--ai-attempts` e `--ai-max-output-tokens`. O transporte configurado aplica timeout por tentativa, respeita cancelamento do chamador e limita `max_output_tokens` nos requests. Tentativas adicionais não ocultam o último erro recebido.

O projeto preserva essa configuração para runs posteriores. Cada `run.json` registra a versão `0.1` e os valores efetivamente selecionados em `configuration.ai`, independentemente de o instrumento ter sido usado. A seção `instruments.ai_evaluator` continua registrando separadamente o uso real do avaliador, evitando confundir configuração com execução.

Credenciais nunca fazem parte da configuração persistida nem do manifesto.

## Credencial segura

Quando `provider = openai`, a preparação exige `OPENAI_API_KEY` no ambiente do processo. Não existe opção CLI, campo de projeto, protocolo ou arquivo `.env` carregado automaticamente para informar a chave. O valor não entra em `PreparedRunConfiguration`, `project.json`, `run.json`, relatórios ou mensagens de diagnóstico.

Uma fronteira única cria o cliente HTTP a partir do ambiente e mantém a chave em campo privado somente para formar o header `Authorization`. Valores ausentes, vazios ou contendo quebra de linha são rejeitados com diagnóstico fixo que nunca reproduz o conteúdo recebido. O provider desativado não lê nem exige a variável.

Exemplo de execução opt-in no shell:

```bash
OPENAI_API_KEY='<chave>' npm run dev -- run \
  --url https://example.test \
  --protocol protocols/ecommerce-desktop.yaml \
  --output runs/example \
  --ai-provider openai \
  --ai-model '<modelo>'
```

O cliente seguro já pode ser composto a partir da configuração, mas o roteamento dos testes contextuais e das decisões ambíguas continua sendo tratado nos próximos itens do marco.

## Privacidade por padrão

Nenhum `EvaluationInput` arbitrário pode alcançar a OpenAI. O evaluator exige a marca de um Evidence Pack `0.1` produzido pelo pipeline local e, imediatamente antes do request, aplica novamente redaction e os limites de 12 evidências, 64 KiB por artefato e 256 KiB no total. Artefatos binários — inclusive screenshots — são excluídos por padrão; a evidência é marcada como truncada para que a ausência não seja confundida com conteúdo completo.

Na avaliação contextual, somente estes dados podem sair do ambiente local:

- prompt de sistema e schema estruturado versionados;
- ID do pack e contexto do teste: ID, objetivo redigido, categoria, critérios WCAG, pergunta redigida e resultados permitidos;
- por evidência: ID, tipo, URL sem credenciais/query/fragment/PII detectável, etapa da jornada, tipo e sequência da ação;
- `inline_data` redigido e artefatos textuais/JSON redigidos dentro dos limites;
- modelo, `store: false` e limite de tokens de saída.

Não são transmitidos conteúdo binário, paths locais, hashes, timestamps, run ID, cookies, headers, storage, credencial OpenAI ou campos sensíveis reconhecidos pelo redactor.

Na decisão da jornada, IDs reais dos candidatos são substituídos por aliases efêmeros (`candidate_1`, `candidate_2`, ...). Podem sair: URL atual redigida, estado-alvo e, para cada candidato, alias, tipo, nome acessível redigido, URL/seletor redigidos quando existentes, confiança, estratégia e sinais redigidos. A resposta por alias é mapeada localmente ao ID original.

`store: false` é enviado em todos os requests. Conforme a [referência da Responses API](https://developers.openai.com/api/reference/cli/resources/responses/methods/create), esse campo controla se a resposta fica armazenada para recuperação posterior pela API. Ele não equivale por si só a Zero Data Retention; políticas da organização e comportamento de prompt caching precisam ser verificados separadamente antes de uso com dados regulados.

## Roteamento determinístico primeiro

Configurar OpenAI não autoriza chamadas gerais. Na avaliação, `pass` ou `fail` produzido por regra encerra a rota imediatamente. Uma conclusão ausente ou inconclusiva ainda exige uma declaração `declared_contextual_ambiguity` emitida por um contexto fechado; sem ela, o caso segue para revisão humana sem request. Os contextos atualmente autorizados são lógica da navegação principal e perceptibilidade do indicador de foco.

Na jornada, candidatos com confiança igual ou superior a `0.8` vencem deterministicamente. O provider só pode ser consultado quando existem candidatos seguros, nenhum alcança esse limiar e a escolha permanece ambígua. Axe, regras DOM, findings determinísticos e testes sem declaração contextual nunca são encaminhados à OpenAI.

## Limites operacionais

Uma única instância de `ConfiguredOpenAIResponsesClient` deve ser compartilhada pelos providers de avaliação e jornada durante o run. Ela mantém orçamento fechado de 20 tentativas HTTP, incluindo retries, e expõe somente contagens — nunca payload ou credencial. Esgotar o orçamento bloqueia novas chamadas localmente.

Cada tentativa combina timeout configurado com o cancelamento do chamador. Repetição é limitada por `max_attempts` e aceita somente falhas transitórias: transporte, timeout, HTTP `408`, `409`, `429` e `5xx`. O backoff exponencial usa 250, 500, 1.000 e no máximo 2.000 ms. Erros permanentes como `400`, `401`, `403`, `404` e `422` não são repetidos.

Três falhas transitórias consecutivas abrem o circuit breaker para o restante daquela instância/run; uma resposta bem-sucedida zera a sequência antes da abertura. `max_output_tokens` é incluído pelos dois providers em todos os requests. Essa política acompanha a orientação da [documentação oficial da OpenAI](https://developers.openai.com/api/reference/ruby), que trata conexão, timeout, `408`, `409`, `429` e `5xx` como condições retryable com backoff curto.

## Tratamento de falhas

Respostas são aceitas somente quando `status` está ausente no mock legado ou é `completed` no contrato real, sem objeto `error`. Estados `incomplete`, `failed`, `cancelled`, `queued` ou `in_progress` são rejeitados antes de extrair texto, mesmo que exista conteúdo parcial. A [Responses API](https://developers.openai.com/api/reference/cli/resources/responses/methods/retrieve) define esses estados e expõe `incomplete_details`; o projeto não usa texto parcial como conclusão.

O mapeamento sanitizado é:

- `401` ou `403`: bloqueio ambiental `authentication_required`;
- outros `4xx` permanentes: bloqueio `external_service_unavailable`;
- `429`, timeout, falha de transporte, `5xx`, orçamento esgotado ou circuit breaker: `inconclusive` com revisão humana;
- resposta incompleta, texto ausente, JSON malformado, schema inválido, candidato inventado ou baixa integridade: `inconclusive` com revisão humana.

Na avaliação, a rota inclui apenas provider e razão fechada da falha; a conclusão tem confiança zero e nenhum finding fabricado. Na jornada, candidatos locais são preservados, `decision` fica ausente e `usedAiFallback` permanece falso. Mensagens e corpos remotos nunca são incorporados ao resultado público.

## Telemetria sanitizada

O cliente configurado pode receber um `OpenAITelemetrySink` compartilhado pelo run. Ele emite um evento fechado por chamada lógica, depois do sucesso ou do esgotamento das tentativas, contendo somente response ID validado, modelo configurado localmente, latência, contagem de tokens, número de tentativas, rota (`evaluation` ou `journey_decision`), resultado operacional e custo estimado.

Prompt, resposta textual, evidências, URL, seletores, credencial, mensagens de erro e corpos remotos não fazem parte do contrato. IDs fora do formato seguro e contagens de tokens malformadas são descartados. O collector entrega snapshots, evitando que consumidores alterem seu histórico interno.

O custo só é calculado quando o chamador fornece os preços por milhão de tokens de entrada e saída aplicáveis ao modelo. A fórmula usa o `usage` retornado pela API; sem usage íntegro ou tabela de preço, o campo fica ausente em vez de fabricar valor. Isso é intencional porque preços mudam independentemente da versão do projeto.

## Proveniência assistida

Uma avaliação aceita recebe proveniência local somente depois que status, JSON, Structured Output e schema da aplicação foram validados. O registro liga a conclusão ao ID do Evidence Pack, aos IDs de evidência efetivamente citados, ao provider, modelo configurado, ID sanitizado da resposta e à versão do prompt de sistema. Um SHA-256 determinístico da saída normalizada permite verificar posteriormente qual conclusão validada foi usada sem persistir o texto bruto retornado.

Findings contextuais copiam essa proveniência para `assisted_provenance`, separada de `scientific_provenance`: a primeira explica qual execução assistida sustentou a conclusão; a segunda continua identificando guia, categoria, prioridade empírica e critérios WCAG. Respostas inconclusivas ou inválidas não recebem proveniência de conclusão.

Decisões assistidas da jornada registram os mesmos provider, modelo, prompt, response ID e hash validado. Como essa rota não usa Evidence Pack, sua entrada é identificada por um hash do conjunto redigido de candidatos seguros. O resultado da descoberta carrega esse registro junto da decisão selecionada; ele não inclui URL, seletor, rationale ou conteúdo bruto na própria proveniência.

## Navegação confinada

Structured Outputs limita a resposta OpenAI a `candidate_id`, confiança e justificativa, e o parser local rejeita propriedades adicionais. Essa garantia de formato não concede autoridade de navegação ao provider: a decisão identifica apenas um candidato já descoberto pelo núcleo.

O engine entrega ao provider uma cópia isolada dos candidatos. Depois da resposta, valida novamente tipos, propriedades, confiança e justificativa, e resolve o ID exclusivamente contra o snapshot local original. Assim, nem mutação em runtime nem campos extras conseguem substituir URL, seletor, estado-alvo, ação ou destino. A URL local ainda precisa usar HTTP(S), mesma origem e nenhuma credencial embutida.

O resultado continua sendo apenas uma proposta. A execução no navegador permanece submetida à `DestinationPolicy`, à política de risco das primitivas e aos stop points obrigatórios. A IA não recebe método para clicar, navegar, submeter, autenticar, comprar ou relaxar qualquer uma dessas políticas.

## Testes offline

A suíte normal e o CI usam exclusivamente implementações em memória de `OpenAIResponsesClient`; nenhum teste depende de `OPENAI_API_KEY`, DNS, endpoint remoto ou disponibilidade da OpenAI. O transporte HTTP também é testado com um `fetch` injetado, nunca com rede real.

Uma matriz única cobre sucesso, recusa, baixa confiança, timeout, rate limit e resposta inválida. Recusas no conteúdo estruturado são reconhecidas antes da extração de texto e viram revisão humana com razão sanitizada `refusal`; o texto da recusa não entra no resultado. Os demais cenários preservam a mesma regra: falhas externas nunca fabricam pass, fail ou finding.

## Teste real opt-in

O smoke test real é um executável separado e não faz parte de `npm test`, `npm run check` ou do workflow normal de CI. Ele recusa execução quando a variável `CI` está definida e exige simultaneamente modelo explícito, `OPENAI_API_KEY` no ambiente e a confirmação `--confirm-real-api`:

```bash
OPENAI_API_KEY='<chave>' npm run test:openai:real -- \
  --model '<modelo-suportado>' \
  --confirm-real-api
```

O comando faz exatamente duas chamadas, sem retries: uma avaliação contextual sobre um Evidence Pack sintético e uma escolha entre um único candidato local seguro. Não abre navegador, não visita site externo e não executa a decisão. A saída contém somente resultado, confiança, candidato local, response IDs e telemetria sanitizada; prompt e resposta textual não são impressos.

Esse comando consome API e pode gerar cobrança. A disponibilidade do modelo e os custos devem ser verificados antes da execução; o projeto não escolhe modelo nem preço automaticamente. A configuração da chave por variável de ambiente segue o [quickstart oficial da OpenAI](https://developers.openai.com/api/docs/quickstart).

O comando complementar `npm run test:openai:evaluation-set` executa o provider real contra todos os casos rotulados do conjunto `0.1`. Ele possui as mesmas travas de CI, credencial e confirmação e grava métricas e consumo sanitizados em um arquivo novo. O procedimento e suas limitações estão documentados em [`evaluation-set.md`](evaluation-set.md).
