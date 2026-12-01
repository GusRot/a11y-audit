# Priority Engine

`calculateFinalPriority` é a única função responsável por combinar prioridade da pesquisa, impacto técnico e impacto na jornada. A ordem das regras é deliberada:

1. `journeyImpact = blocking` produz `critical`.
2. Impacto técnico crítico, impacto major na jornada ou pesquisa alta com impacto técnico sério produzem `high`.
3. Impacto técnico ou de jornada moderado e pesquisa média produzem `medium`.
4. Os demais casos de baixo impacto produzem `low`.

A prioridade científica continua preservada em `scientificProvenance` e é somente um dos fatores. Confiança não é entrada do engine: incerteza deve alterar status e necessidade de revisão, nunca reduzir a prioridade potencial.

## Confiança separada da severidade

`decideFindingPriority` calcula `finalPriority` exclusivamente a partir dos três impactos acima e avalia confiança em uma etapa separada. A confiança mínima padrão é `0.7` e pode ser configurada entre zero e um.

Abaixo do limiar, a prioridade potencial é preservada e somente o status muda para `requires_human_review`. Um status de revisão já atribuído também é preservado mesmo com confiança alta. A decisão expõe `requiresHumanReview` explicitamente para consumidores que precisem montar filas de revisão sem reinterpretar o status.

Os conversores automáticos e comportamentais já usam o engine. Neste momento eles registram `journeyImpact = none`; incrementos seguintes poderão enriquecer esse fator sem recriar regras locais de prioridade.

## Matriz de regressão

A suíte percorre as 40 combinações possíveis entre duas prioridades de pesquisa, quatro impactos técnicos e cinco impactos de jornada. Uma tabela explícita de resultados esperados — independente da implementação condicional do engine — protege as fronteiras entre `critical`, `high`, `medium` e `low`.

Casos adicionais repetem as quatro prioridades com confiança baixa e confirmam que somente o status muda para revisão humana. Assim, alterações futuras na política de confiança não podem rebaixar silenciosamente a severidade potencial.
