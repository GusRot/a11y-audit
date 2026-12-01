# Consistência de categoria dos findings

## Regra

A categoria científica e os critérios WCAG de um finding descrevem a regra que produziu a conclusão, não a categoria genérica do teste que hospedou a ação. O orquestrador aceita essa especialização somente quando todos os critérios declarados resolvem para a mesma categoria.

## Matriz do Marco 15

| Conversor                                    | Origem                   | Categoria resolvida        | WCAG mínimo                 | Teste unitário dedicado                        |
| -------------------------------------------- | ------------------------ | -------------------------- | --------------------------- | ---------------------------------------------- |
| `axe-finding-converter`                      | local automático         | derivada das tags da regra | derivado das tags axe       | `axe-finding-converter.test.ts`                |
| `dom-finding-converter`                      | local automático         | derivada da regra DOM      | derivado da regra DOM       | `axe-finding-converter.test.ts`                |
| `dynamic-content-finding-converter`          | local comportamental     | `dynamic_content`          | 4.1.3                       | `behavioral-converter-category.test.ts`        |
| `keyboard-journey-finding-converter`         | local comportamental     | `keyboard_navigation`      | 2.1.1, 2.4.3                | `keyboard-journey-finding-converter.test.ts`   |
| `keyboard-navigation-finding-converter`      | local comportamental     | `keyboard_navigation`      | 2.1.1, 2.4.3                | `behavioral-converter-category.test.ts`        |
| `modal-focus-finding-converter`              | local comportamental     | `keyboard_navigation`      | 2.1.1, 2.4.3                | `behavioral-converter-category.test.ts`        |
| `state-announcement-finding-converter`       | local comportamental     | `dynamic_content`          | 4.1.3                       | `state-announcement-finding-converter.test.ts` |
| `transactional-component-finding-converter`  | local comportamental     | depende da falha           | 2.1.1/2.4.3, 2.4.7 ou 4.1.2 | `behavioral-converter-category.test.ts`        |
| `visible-focus-finding-converter`            | local comportamental     | `focus_visible`            | 2.4.7                       | `visible-focus-context.test.ts`                |
| `contextual-navigation-finding-converter`    | IA contextual            | `keyboard_navigation`      | 2.1.1, 2.4.3                | `behavioral-converter-category.test.ts`        |
| `contextual-visible-focus-finding-converter` | IA contextual ou revisão | `focus_visible`            | 2.4.7                       | `visible-focus-context.test.ts`                |

Cada teste listado invoca o conversor correspondente e verifica categoria e critérios WCAG. Os testes comportamentais compartilhados usam deliberadamente uma categoria diferente no teste pai, de modo que falham caso o conversor volte a herdar a proveniência genérica.

## Validação no limite do run

Uma proveniência específica é válida quando:

1. guia, versão e prioridade empírica continuam iguais aos do protocolo e teste;
2. existe ao menos um critério WCAG;
3. todos os critérios resolvem para a categoria declarada;
4. todos os IDs de evidência pertencem ao run e ao teste.

Essa regra permite que um teste amplo de jornada produza findings de teclado, foco, conteúdo dinâmico e rotulagem sem permitir combinações arbitrárias de categoria e WCAG.

## Run real de validação

O run `run_0461fdc1-d304-4839-9ef1-c72552fc4323`, foi executado contra uma loja Adobe Commerce em ambiente autorizado, com o protocolo `ecommerce-full-flow@0.1`, Lighthouse 12.6.1 e IA desabilitada.

- status: `completed`;
- 2 testes concluídos;
- 19 evidências;
- 19 findings;
- `keyboard_navigation`: 2;
- `focus_visible`: 3;
- `dynamic_content`: 0;
- `color_contrast`: 1;
- `semantic_labeling`: 13.

Os totais de `summary.findings.by_category` correspondem à contagem direta da proveniência dos 19 findings, incluindo o zero explícito de `dynamic_content`. Esse zero não representa ausência de execução: o run preservou evidência `dom_changes` e seis evidências de ação, mas nenhuma regra de conteúdo dinâmico concluiu uma violação. As três ocorrências de `focus_visible` citam evidências `computed_styles`; as duas de `keyboard_navigation` são findings comportamentais da jornada; contraste e rotulagem vieram das regras automáticas aplicáveis.
