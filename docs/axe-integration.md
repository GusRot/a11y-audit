# Integração axe-core

A primitiva segura `run_axe` executa `AxeBuilder` na página e no estado atuais do Browser Runner. O protocolo precisa navegar explicitamente antes da análise; o protocolo canônico usa `goto homepage` para impedir uma auditoria silenciosa de `about:blank`.

A ação pode declarar:

- `tags`, encaminhadas por `withTags`;
- `rules`, encaminhadas por `withRules`;
- `excludedTargets`, aplicados individualmente por `exclude`.

Esses filtros continuam inteiramente declarativos e são verificados antes de abrir o navegador. Tags ou regras desconhecidas tornam a configuração inválida.

## Seleção WCAG

O baseline obrigatório deriva de `standard` no protocolo e, atualmente, suporta WCAG 2.1 AA. Ele sempre inclui as tags `wcag2a`, `wcag2aa`, `wcag21a` e `wcag21aa`. Exceções AAA entram somente quando categoria e critério do teste correspondem ao escopo declarado; por exemplo, 1.4.6 acrescenta `wcag146` apenas ao teste de contraste aplicável.

Tags e regras declaradas pela ação são adicionais. A política resolve todas as tags para IDs concretos do catálogo instalado e cria a união com regras solicitadas. Assim, `rules` não substitui acidentalmente o baseline por causa da semântica `runOnly` do axe. Targets excluídos permanecem explícitos e não alteram a lista de regras.

Cada execução produz uma evidência `axe_results` vinculada ao run, teste, página, etapa da jornada e sequência da ação. O resultado integral retornado pelo axe é serializado em `tests/<test-id>/<evidence-id>.axe.json`; o registro canônico fica em `evidence/<evidence-id>.json`, com tamanho e SHA-256 calculados pelo Evidence Store. A evidência também registra baseline, exceções, solicitações, regras efetivas e targets excluídos.

O registro inclui ainda os contextos de iframe observados, com seletor, origem efetivamente carregada e relação first-party/third-party. Esses metadados sustentam a classificação conservadora de ownership dos findings.

“Resultado bruto” significa a estrutura completa produzida pela ferramenta, antes de conversão, deduplicação ou criação de findings. A redação obrigatória ainda pode substituir dados sensíveis dentro de HTML, targets ou URLs antes da persistência. O manifesto registra axe como `used` somente quando uma evidência dessa origem foi realmente produzida.

## Conversão para findings

Cada violação gera um finding `confirmed_automated`, vinculado à evidência axe que lhe deu origem. A conversão preserva todos os nós em `occurrences`, incluindo selector, HTML, impacto local e resumo da falha; `component` aponta para a primeira ocorrência apenas como referência principal. Esses textos passam novamente pela redação de dados sensíveis porque a conversão opera sobre o resultado em memória, anterior à sanitização do artefato.

O impacto `critical | serious | moderate | minor` do axe é mantido. Quando o instrumento não informa impacto, o conversor usa `moderate` como fallback conservador e explícito. A prioridade inicial serve apenas para produzir um contrato válido: critical vira high, serious vira high quando a prioridade empírica do teste é high e medium nos demais casos, moderate vira medium e minor vira low. `critical` fica reservado para uma barreira confirmada como bloqueante na jornada; essa avaliação pertence ao futuro Priority Engine.

A automação não infere impacto na jornada nem ownership a partir do DOM isolado, portanto inicia esses campos como `none` e `unknown`. O finding também registra regra, versão do axe, orientação técnica oficial, proveniência científica e todos os critérios WCAG do teste.

## Deduplicação rastreável

O executor agrupa resultados axe equivalentes dentro do teste e o orquestrador repete a operação no conjunto completo do run. A assinatura exige a mesma regra, instrumento/versão, guia, categoria, prioridade empírica e conjunto WCAG. Findings comportamentais ou produzidos por outros detectores nunca entram nessa heurística.

O primeiro ID se torna canônico e `source_finding_ids` registra todos os IDs que formaram o grupo. Evidências são unidas sem repetição; cada ocorrência preserva selector, HTML, página/estado e seus próprios IDs de evidência. Ocorrências idênticas na mesma página são consolidadas, mas seus vínculos de evidência são acumulados. Os `finding_ids` de cada teste no manifesto são remapeados para o ID canônico, inclusive quando o agrupamento cruza testes compatíveis.
