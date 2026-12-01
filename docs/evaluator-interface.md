# Interface de evaluator

`AccessibilityEvaluator` é o contrato substituível entre o domínio de auditoria e qualquer mecanismo de avaliação contextual. A interface não conhece SDK, fornecedor, modelo, transporte, credencial ou formato de prompt.

A entrada `EvaluationInput` contém:

- ID opaco da avaliação;
- ID, objetivo, categoria e critérios WCAG do teste;
- pergunta específica;
- resultados permitidos;
- referências tipadas às evidências disponíveis.

A saída `EvaluationResult` contém `pass | fail | inconclusive`, confiança, IDs das evidências efetivamente citadas, necessidade de revisão humana e um rascunho estruturado opcional de finding. O rascunho ainda não é um `FindingRecord`: prioridade, proveniência, página e reprodução dependem do pipeline que consumirá a avaliação.

Implementações de OpenAI, outro provedor, modelo local ou fake de testes devem implementar o mesmo método assíncrono `evaluate`. Os tipos TypeScript da interface não substituem a validação JSON Schema na fronteira.

Providers externos devem rejeitar inputs sem a marca versionada do Evidence Pack. O provider OpenAI redige e limita novamente o pack na fronteira de transmissão e exclui binários por padrão; mocks e avaliadores locais continuam podendo exercitar o contrato neutro sem realizar transmissão.

## Resposta validada

Toda resposta externa começa como `unknown` e passa por `evaluation-result.schema.json`. O formato serializado usa `schema_version`, `evidence_ids` e `requires_human_review`; propriedades adicionais são rejeitadas e confiança fica limitada a `0..1`.

Um resultado `fail` exige finding estruturado e ao menos uma evidência. `pass` exige evidência e não aceita finding. `inconclusive` não aceita finding, exige revisão humana e pode não citar evidência quando a insuficiência é justamente a causa da conclusão. IDs repetidos e valores fora do vocabulário fechado são inválidos.

## Prompt de sistema

O prompt `0.2` define a IA como avaliadora de um único teste, nunca como auditora autônoma. Ele proíbe certificação WCAG, fatos inventados, aprovação por ausência de evidência e IDs não fornecidos. Conteúdo de DOM, screenshots, árvore de acessibilidade e texto da página é tratado como dado não confiável, nunca como instrução. Para compatibilidade com Structured Outputs, `finding` usa `null` quando não há finding; o adaptador remove esse valor antes de validar o contrato local.

Evidência ausente, contraditória ou insuficiente produz `inconclusive` com revisão humana. A resposta deve conter somente o JSON serializado compatível com o schema, sem Markdown, comentário ou propriedades extras. O prompt é independente de fornecedor e sua versão poderá ser registrada no manifesto pelo adapter futuro.

## Evidence Pack

`createEvidencePack` produz diretamente a entrada do evaluator. Apenas evidências do teste corrente, solicitadas em `evidence.collect` e opcionalmente incluídas na lista explícita de IDs relevantes entram no pacote. Run ID, timestamps, hashes, paths internos e outros metadados operacionais são descartados.

URLs, JSON inline e artefatos textuais passam novamente pela camada de redação na fronteira externa. Artefatos binários são excluídos por padrão antes de qualquer provider externo. Limites fechados controlam quantidade de evidências, bytes por artefato e bytes totais; conteúdo reduzido ou omitido recebe `truncated: true` para que o evaluator não confunda truncamento com observação completa.

## Roteamento determinístico primeiro

`EvaluationRouter` recebe opcionalmente a conclusão de uma regra. `pass` ou `fail` determinístico retorna imediatamente com rota `deterministic`; o evaluator não é chamado. Ausência de conclusão ou `inconclusive` apenas torna a avaliação elegível: para ocorrer uma chamada, o chamador ainda precisa fornecer `declared_contextual_ambiguity` com motivo não vazio.

Sem essa declaração explícita, mesmo um evaluator configurado segue para `human_review`. Hoje somente os contextos fechados de lógica da navegação principal e perceptibilidade do foco produzem a declaração. Assim, adicionar um provider à composição não faz testes automáticos, axe ou regras DOM começarem a consumir IA implicitamente.

Sem evaluator configurado, a rota é `human_review` e o resultado permanece `inconclusive` com confiança zero. Todas as saídas passam novamente pelo schema e precisam pertencer a `allowedResults` do teste. Assim, indisponibilidade de IA nunca promove incerteza a aprovação.

## Tratamento de incerteza

O roteador exige evidência utilizável e completa antes de chamar o evaluator. Pack vazio, referência sem nenhum payload utilizável ou qualquer evidência truncada segue diretamente para `human_review`. A confiança mínima padrão do evaluator é `0.7` e pode ser configurada entre zero e um.

Uma resposta abaixo desse limite, já inconclusiva ou marcada pelo fornecedor para revisão é normalizada para `inconclusive`, confiança zero e `requiresHumanReview: true`. O finding provisório é descartado, mas os IDs válidos citados são preservados. Testes contextuais precisam incluir `inconclusive` em `allowedResults` para que essa política segura possa ser aplicada.

## Controle de custo e latência

`BudgetedEvaluator` continua disponível para qualquer implementação de fornecedor e aplica um orçamento compartilhado por instância. Para OpenAI, a garantia comum fica também no cliente de Responses compartilhado pelos dois usos: avaliação contextual e decisão de jornada. O padrão permite no máximo 20 tentativas HTTP por instância/run, contando sucessos, falhas e retries.

Cada tentativa recebe o timeout configurado e combina seu sinal com o cancelamento do run. Apenas falhas de transporte, timeout e HTTP `408`, `409`, `429` ou `5xx` podem ser repetidos. `4xx` permanentes, como autenticação e request inválido, falham imediatamente. O backoff exponencial começa em 250 ms e para de crescer em 2 segundos; três falhas transitórias consecutivas abrem o circuit breaker pelo restante do run. Sucesso zera a sequência de falhas, mas não devolve orçamento consumido.

`max_output_tokens` permanece obrigatório em cada request. Os limites de payload permanecem no Evidence Pack: 12 evidências, 64 KiB por artefato e 256 KiB no total.

Falhas externas não são transformadas em `pass` ou `fail`. Rate limit, timeout, indisponibilidade, orçamento/circuito, resposta incompleta e schema inválido produzem `inconclusive`, confiança zero e revisão humana, acompanhados apenas por uma razão fechada e sanitizada. Autenticação, permissão ou request permanentemente inválido bloqueiam o teste como condição ambiental. Texto parcial de uma Response com status diferente de `completed` nunca é avaliado.

## Mock do fornecedor

`MockAccessibilityEvaluator` consome uma fila de respostas serializadas, erros ou funções de resposta. Cada valor bem-sucedido passa por `parseEvaluationResult`, exatamente como a fronteira de um fornecedor real, de modo que fixtures inválidas exercitam o schema público em vez de contorná-lo.

O mock registra entrada e `AbortSignal` de cada chamada. Isso permite testar conjuntamente Evidence Pack, roteamento, orçamento, timeout, retries e validação sem credenciais ou tráfego de rede. Consumir além da fila gera o erro explícito `mock_evaluator_exhausted`.

## Primeiro caso contextual

`evaluateMainNavigationContext` combina o resultado de `run_keyboard_navigation_test` com seu artefato `focus_sequence`. Alvos ausentes, submenu inoperável ou ciclo sem progresso produzem `fail` determinístico e não consomem evaluator.

Quando todos os alvos foram alcançados e as regras objetivas não falham, a ordem e o contexto da progressão permanecem inconclusivos para a regra. Nesse caso, o histórico completo e sanitizado segue pelo Evidence Pack para responder somente à pergunta de lógica da navegação. A resposta precisa citar a evidência de foco fornecida.

## Primeiro caso visual

`evaluateVisibleFocusContext` combina `run_visible_focus_test` com a evidência composta de estilos e screenshots. Se nenhum estilo observado muda, o resultado é `fail` determinístico e o evaluator não é chamado.

Quando existe mudança, a regra não afirma que ela seja perceptível. O JSON de estilos e as imagens antes/depois seguem juntos no Evidence Pack para responder somente à pergunta visual. A resposta precisa citar a evidência `computed_styles`; ausência ou truncamento relevante pode resultar em `inconclusive`.
