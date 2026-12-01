# Conjunto de avaliação

O conjunto classificado inicial fica em `tests/fixtures/classified-evaluation-set.ts`. Ele cobre decisões contextuais de navegação e decisões visuais de foco, incluindo `pass`, `fail` e `inconclusive` com indicação explícita de revisão humana.

`runEvaluationSet` executa os casos sequencialmente para preservar a correspondência entre fixture e resposta. Cada saída passa pelo schema público e é comparada com o resultado e a necessidade de revisão esperados. O runner devolve `matched`, `mismatched` ou `error` por caso e continua após respostas inválidas, permitindo enxergar mais de uma regressão na mesma execução.

Cada caso registra a revisão interna que originou o rótulo e sua justificativa. `runEvaluationBenchmark` executa o fornecedor substituível contra o conjunto e devolve os resultados por caso junto às métricas da camada escolhida.

## Métricas por camada

`calculateEvaluationMetrics` recebe observações identificadas como `rule`, `ai` ou `pipeline` e calcula cada camada isoladamente. Para a matriz binária, `fail` é o caso positivo e `pass` o negativo; o resultado inclui verdadeiros/falsos positivos e negativos, precisão, recall e acurácia.

Resultados `inconclusive`, erros de execução e cenários cuja classificação esperada também é inconclusiva têm contadores próprios e ficam fora dos denominadores binários. Quando não há denominador válido, a métrica é `null`, nunca zero. Isso evita apresentar ausência de dados como desempenho ruim ou converter incerteza em acerto/erro artificial.

O conjunto continua não representando validação científica independente nem cobertura WCAG completa. Os rótulos são uma revisão interna de fixtures controladas e o teste reproduzível usa um avaliador mock. Resultados de precisão e recall desse teste validam a implementação das métricas, não estimam desempenho em sites reais. Uma publicação científica exige amostra externa, especialistas independentes e análise de concordância.

## Execução com provider real

O conjunto versionado `0.1` também pode ser executado contra a OpenAI antes de habilitar o provider por padrão. Esse caminho é separado do CI, exige confirmação e consome uma chamada por caso:

```bash
OPENAI_API_KEY='<chave>' npm run test:openai:evaluation-set -- \
  --model '<modelo-suportado>' \
  --output runs/openai-evaluation-report.json \
  --confirm-real-api
```

O arquivo de saída registra versão do conjunto, provider/modelo, comparação sanitizada por caso, precisão, recall, acurácia, inconclusivos, erros, chamadas, tentativas, tokens e latência. Findings, rationale, prompts, evidências e mensagens remotas não são copiados para o relatório. O arquivo não sobrescreve um resultado existente, para preservar execuções anteriores.

Esse benchmark controlado segue o princípio dos [Evals da OpenAI](https://developers.openai.com/api/docs/guides/evals): avaliar mudanças contra dados e critérios explícitos. Ele ainda não mede desempenho em sites reais e seus cinco casos internos são insuficientes para alegações gerais de qualidade.
