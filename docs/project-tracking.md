# Projetos e acompanhamento longitudinal

Um run é um snapshot imutável. Um projeto agrupa runs do mesmo alvo e mantém um backlog de issues; findings pertencem ao run, issues pertencem ao projeto.

```text
projects/<project-id>/
  project.json
  backlog.json
  history.jsonl
  runs/<run-id>/{run.json,report.json,report.md,report.html,report.sarif,snapshot.json,evidence/}
```

## Contratos e invariantes

`project.json` contém identidade, origem HTTP(S), protocolo, configuração não secreta e versões das políticas. Credenciais, cookies, tokens e storage state nunca são persistidos. A origem é normalizada sem rota, query ou fragmento.

Cada run recebe um ID reservado antes da execução e nunca é reutilizado. Depois de persistidos `run.json` e `report.json`, `snapshot.json` guarda o inventário ordenado com tamanho e SHA-256. A verificação detecta alteração, remoção ou adição posterior.

Issues usam IDs estáveis (`<PROJECT>-A11Y-0001`) e fingerprint versionada. A fingerprint usa regra, detector, origem/rota normalizada, estado, componente semântico, seletor estrutural, ownership e causa; não usa UUID, prioridade ou texto. A versão anterior permanece como alias quando o algoritmo muda.

## Reconciliação

1. Match exato por fingerprint.
2. Match aproximado somente entre mesma origem, estado e causa/componente.
3. Score automático `>= 0.85`; faixa `0.65–0.849999` é ambígua; abaixo disso cria issue nova.
4. Empates ou diferença menor que `0.05` permanecem ambíguos.
5. Toda decisão registra score, sinais e candidatos; decisão ambígua não altera o backlog.

Uma issue resolvida que reaparece vira `regressed`; uma issue `not_observed` volta a `open`. Workflows manuais não são sobrescritos silenciosamente.

## Cobertura e resolução

Ausência só conta quando origem, protocolo, viewport, navegador, instrumentos, sessão, teste, estado e evidência são comparáveis. Run bloqueado, incompleto ou incompatível produz `verification_blocked` e não resolve issue.

Por padrão, a primeira ausência comparável vira `not_observed`; a segunda, em outro run comparável, vira `resolved`. Reprocessar o mesmo run não conta novamente. Reaparecimento limpa ausências e preserva todo o histórico.

Estados de workflow: `open`, `needs_review`, `not_observed`, `resolved`, `regressed`, `accepted_risk` e `false_positive`. Cada transição exige timestamp, run, ator e motivo.

## Histórico e interface

`history.jsonl` é append-only e valida cada linha. Eventos repetidos, transições sem mudança, outro projeto, corrupção e links simbólicos são rejeitados. Observações guardam finding, fingerprint, prioridade, status científico e evidências.

A CLI oferece `project create`, `list`, `show`, `run`, `import`, `dashboard`, `export` e `effort`. O dashboard mostra contadores, tendência, histórico, regressões, filtros e diff por `issue_id`; os relatórios dos runs continuam imutáveis. Exportações preservam issue ID e finding ID.

`engineering_effort` é o único campo humano editável: `1, 2, 3, 5, 8, 13, 21`. A mudança exige ator, é registrada no histórico e não altera o finding original.

## Aceite

- duas observações equivalentes formam uma issue, não duas;
- run bloqueado não resolve issue;
- duas ausências comparáveis resolvem pela política padrão;
- reaparecimento produz regressão sem apagar histórico;
- runs, evidências e relatórios permanecem navegáveis e imutáveis.
