# Observabilidade dos testes

`npm test` grava diagnósticos em `test-results/<timestamp>-<id>/` e mostra o caminho no terminal. O diretório é local/ignorado pelo Git; CI instala Chromium e preserva os artefatos por sete dias, inclusive quando a execução falha.

- `run.json`: Node/OS, disponibilidade do Chromium, workers, budgets e carga/memória inicial. Começa como `running` e registra o estado final ao encerrar; se o processo for interrompido abruptamente, os eventos incrementais permanecem disponíveis.
- `summary.json` / `summary.md`: resultados, durações, budgets por teste, retries, casos próximos do timeout (≥80%), falhas de suites/hooks e testes mais lentos.
- `events.jsonl`: eventos incrementais de testes, hooks e módulos. Um início sem fim ajuda a localizar interrupções mesmo sem resumo final.
- `phases/*.jsonl`: fases dos testes instrumentados de múltiplas rotas e PLP; distingue launch, ações, jornadas e cleanup, com ID de runner e tentativa. Falhas de escrita não substituem o erro original e aparecem em `phase_write_errors`.

Os artefatos guardam somente metadados: arquivo/linha/ID, classificação de erro e tempos. Não gravam nomes parametrizados dos testes, mensagens/stacks, URLs, DOM, screenshots, cookies, credenciais ou conteúdo de variáveis de ambiente. Não são evidências de uma auditoria de acessibilidade.

## Investigar um timeout

1. Abra `summary.md` e localize o teste por arquivo/linha/ID em `summary.json`.
2. Diferencie `test_timeout`, `hook_timeout`, `browser_timeout`, bloqueio de política/ambiente e assertion. Consulte também `suite_failures` e `unhandled_failures`; testes aprovados não anulam um hook que falhou.
3. No journal da fase, procure um `start` sem `end`. `browser.launch` aponta para inicialização; `browser.execute` identifica a primitiva; `browser.close` aponta para cleanup. A instrumentação não força cleanup nem corrige flakiness sozinha.
4. Reproduza o arquivo isoladamente antes de alterar budgets:

```bash
npm run test:diagnose -- tests/integration/multiple-route-journey.spec.ts
```

Esse comando mantém o reporter de metadados e habilita o diagnóstico nativo de processos pendentes. Logs no terminal seguem o comportamento do Vitest e não fazem parte do pacote sanitizado.

Defaults: um worker para a suíte intensiva em Chromium, teste de 15 s, hook de 10 s e zero retries automáticos. Paralelismo é opt-in (`--maxWorkers=2`); compare os artefatos antes de ampliá-lo. Budgets explícitos por teste/hook continuam válidos. Um teste lento não é chamado de flaky: esse rótulo exige falha seguida de sucesso em retry explícito. Repetições de runs separados não são agregadas automaticamente.

Para novos testes sequenciais de BrowserRunner, use `observeTestBrowsers(context)` em `beforeEach`. Para fases read-only/Playwright específicas, use `testPhases(context).run(...)`. Ambos ficam em `tests/support/observability/`; não alteram o código de produção. Sobrescrever `--reporter` pode remover os artefatos; prefira `test:diagnose`.

O teste `test-observability.spec.ts` executa probes de falha isolados, verifica saída não-zero, retry explícito, timeouts de corpo/cleanup/hooks e ausência de payloads sensíveis. Os probes `.case.ts` não entram na descoberta normal.
