# Revisão do modelo de priorização

## Decisão

A prioridade científica da pesquisa é preservada como proveniência. A ordem operacional usa sinais observáveis do produto e não transforma a categoria científica diretamente em esforço ou gravidade.

O contrato `priority_policy` é versionado no projeto e registra pesos, escalas, thresholds e algoritmo. O ranking pode ser reproduzido sem depender de defaults atuais da aplicação.

## Sinais

O modelo considera severidade, criticidade da etapa, alcance, exposição, persistência e regressão. Valores ausentes permanecem `unknown`; confiança informa revisão e incerteza, mas não reduz silenciosamente a severidade.

`engineering_effort` é informado pela equipe em story points `1, 2, 3, 5, 8, 13, 21`. O sistema não estima esforço automaticamente.

## Ranking

Há duas visões derivadas da mesma issue:

- `impact-first`: impacto e severidade dominam;
- `delivery`: preserva o piso de severidade, coloca issues sem esforço estimado primeiro e usa esforço para ordenar dentro da mesma faixa.

Um `critical` continua acima de qualquer `high`, independentemente dos pontos. Quick wins não promovem falhas menores acima de bloqueios.

## Validação

Os testes cobrem combinações de impacto, valores desconhecidos, conflitos, sensibilidade dos pesos e estabilidade do ranking. A calibração é uma verificação de consistência da heurística, não prova de validade externa.

Implementação: [`src/priority/backlog-ranking.ts`](../src/priority/backlog-ranking.ts) e [`src/priority/priority-calibration.ts`](../src/priority/priority-calibration.ts).
