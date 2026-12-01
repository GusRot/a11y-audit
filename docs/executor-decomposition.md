# Decomposição dos executores

`BrowserRunner` e `BrowserAuditTestExecutor` são fachadas públicas estáveis; coordenam componentes internos com capacidades limitadas.

Fronteiras atuais:

- [`keyboard-journey-assessment.ts`](../src/run/keyboard-journey-assessment.ts): avaliação pura de teclado/transições; export anterior do helper de carrinho preservado pela fachada.
- [`automatic-evidence-recorder.ts`](../src/run/automatic-evidence-recorder.ts): evidências axe/DOM, score e screenshots; sanitização, hashes e imutabilidade pertencem ao store.
- [`browser-evidence-collector.ts`](../src/run/browser-evidence-collector.ts): evidências comportamentais e catálogo único de observações, compartilhado entre classificação runtime e tipos; sem listas paralelas nas fachadas.
- [`behavioral-finding-pipeline.ts`](../src/run/behavioral-finding-pipeline.ts): conversores determinísticos, ordem/IDs/disposições e sinal de fallback contextual; sem coleta ou deduplicação.
- [`contextual-finding-evaluator.ts`](../src/run/contextual-finding-evaluator.ts): payloads, opt-in e conversão contextual; revisão humana de foco sem provider e erros propagados à fachada.
- [`multiple-route-orchestrator.ts`](../src/browser/multiple-route-orchestrator.ts): planner existente, descoberta e cenários sequenciais isolados, transições e cleanup. Recebe factories/capacidades controladas; busca, página e contexto continuam no runner.
- [`product-listing-observer.ts`](../src/browser/product-listing-observer.ts): observação read-only de cartões visíveis e contexto de listagem, com baseline e espera limitada; sem navegação ou seleção de produto.
- [`browser-action-dispatcher.ts`](../src/browser/browser-action-dispatcher.ts): catálogo fechado em quatro handlers (interação/navegação, observação, auditorias e compra), com capacidades tipadas e guardas obrigatórios. Recursos, estado mutável e classificação de erros permanecem na fachada; `BrowserRunnerError` mantém os imports públicos anteriores.
- [`browser-destination-guard.ts`](../src/browser/browser-destination-guard.ts) e [`stop-point-guard.ts`](../src/browser/stop-point-guard.ts): interceptação de documentos, estado de bloqueio e barreiras antes de ativação; sem ownership dos recursos do navegador. Os handlers continuam recebendo guardas obrigatórios.

## Invariantes

- Página, contexto, Chromium e CDP pertencem ao `BrowserRunner`.
- Destinos e redirects são validados; stop points precedem ações irreversíveis.
- Isolamento de cenários e continuidade explícita da sessão são preservados.
- Códigos `policy_blocked`, `environment_blocked` e `execution_error` não mudam.
- Evidências preservam IDs, hashes, paths, sanitização e vínculos com findings.
- Evidência inconclusiva não vira defeito confirmado por efeito da refatoração.
- As interfaces públicas permanecem compatíveis; módulos extraídos recebem somente as capacidades necessárias.

## Validação de mudanças

Tipos, lint, formatação e suíte completa devem passar. Caracterização cobre sucesso, política, ambiente e timeout aplicáveis. Comparar ações, evidências, categorias, estados e bloqueios do protocolo, ignorando apenas IDs e timestamps gerados. Uma execução real comparável confirma a paridade observada antes de prosseguir.
