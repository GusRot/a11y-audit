# Brief autocontido do produto

## Proveniência científica

Este software é o produto de pesquisa derivado de uma dissertação de mestrado que avaliou 80 e-commerces desktop por métodos manuais e automatizados. A pesquisa produziu o Guia de Verificação Prioritária que este projeto transforma em protocolo computacional executável.

A tese fundamenta as cinco categorias e suas prioridades empíricas, mas não validou automação comportamental, IA, precisão do software ou utilidade do backlog gerado. Essas são hipóteses e entregas do novo produto, não resultados que podem ser assumidos. Método, números, limitações e agenda de validação estão preservados em [`research-context.md`](research-context.md).

## Propósito e narrativa

A dissertação identificou quais barreiras aparecem com maior frequência e quais verificações merecem prioridade. Este software responde, para um site específico, quais dessas barreiras estão presentes e o que deve ser corrigido primeiro:

```text
pesquisa -> guia prioritário -> protocolo YAML -> execução -> evidências
         -> interpretação contextual -> priorização -> backlog técnico
```

O produto é uma **plataforma de auditoria prioritária assistida por IA**, não uma interface de Lighthouse/axe, um certificador WCAG ou substituto integral de auditor humano. Sua saída principal é um Accessibility Issue Backlog; score é apenas indicador complementar.

## MVP e jornada

Entrada: URL + protocolo validado + configuração mínima determinística do site. Desktop web/e-commerce somente, sem restrição de plataforma, framework, fornecedor ou arquitetura de storefront.

O motor deve funcionar sobre padrões da Web observáveis no navegador. Conhecimento específico de plataforma é permitido apenas em adaptadores opcionais. A ausência de um adaptador nunca deve impedir a execução das verificações universais.

```text
Homepage -> navegação/busca -> PLP -> PDP -> adicionar ao carrinho
         -> carrinho -> início do checkout -> PARAR antes de compra/pagamento
```

O MVP deve abrir Chromium, executar axe e regras próprias, navegar por teclado, coletar evidências, usar IA apenas para contexto inconclusivo por regra, validar a resposta da IA, priorizar por regras e gerar `report.json` mais Markdown ou HTML.

Fora do MVP: compra real, pagamento, mobile, cobertura WCAG completa, certificação, patches automáticos, exploração autônoma e análise cognitiva ampla. O score complementar pós-MVP mede somente a taxa de checks axe conclusivos aprovados nos estados observados; fórmula e limites em [`reports.md`](reports.md).

## Cinco categorias científicas preservadas

| Categoria             | Prioridade da pesquisa | WCAG relacionada     |
| --------------------- | ---------------------: | -------------------- |
| Rotulagem semântica   |                   alta | 1.1.1, 1.3.1, 4.1.2  |
| Contraste de cores    |                   alta | 1.4.3, 1.4.6, 1.4.11 |
| Navegação por teclado |                   alta | 2.1.1, 2.1.2, 2.4.3  |
| Conteúdos dinâmicos   |                  média | 2.1.1                |
| Foco visível          |                  média | 2.4.7                |

`researchPriority` expressa recorrência na pesquisa. Não equivale a `finalPriority`: uma falha de categoria média pode ser crítica se bloquear checkout.

A prioridade científica foi derivada das taxas de conformidade do conjunto empírico de referência que apresentou mais barreiras: semântica 42,5%, contraste 50,0%, teclado 55,0%, conteúdos dinâmicos 57,5% e foco 60,0%. O corte alta/média resulta da lacuna entre 55,0% e 57,5%; não é limiar universal nem fórmula de severidade.

## Contratos centrais

Um protocolo define id/versão/escopo, jornada e stop points; cada teste define categoria, WCAG, prioridade científica, objetivo, ações controladas, evidências e avaliador/condições. Primitivas iniciais: `goto`, `press`, `press_repeatedly`, `click`, `type`, `wait`, `wait_for_selector`, `focus`, `capture`, `run_axe`, `run_dom_rules`, `capture_focus`, `capture_dom`, `capture_accessibility_tree`, `take_screenshot`, `start_dom_observation`, `capture_dom_changes`, `run_modal_focus_test`, `run_keyboard_navigation_test`, `run_visible_focus_test`, `run_dynamic_content_test`, `select_product_variants`, `run_add_to_cart`, `run_cart_test`, `run_checkout_start_test`.

Evidências possíveis: URL/timestamp/ação, screenshot, DOM relevante, elemento focado, role/name/description/state, bounding box, computed styles, visibilidade, sequência de foco, alterações DOM, accessibility tree e resultados axe/Lighthouse. Toda conclusão aponta para IDs de evidência.

Resultado de avaliação: `pass | fail | inconclusive`. Falta de evidência sempre produz `inconclusive` + revisão humana, nunca `pass`. A IA avalia somente a pergunta específica, não inventa observações nem declara o site acessível.

Estados de finding:

- `confirmed_automated`
- `confirmed_behavioral`
- `ai_supported`
- `requires_human_review`
- `environment_blocked`
- `out_of_scope`
- `not_reproduced`

Campos mínimos do finding: id, título, categoria, `researchPriority`, `finalPriority`, `technicalImpact`, `journeyImpact`, status, confiança, WCAG, página/URL, componente, descrição, reprodução, expected/observed, IDs de evidência, recomendação, detectores e ownership (`first_party | third_party | unknown`).

## Priorização determinística inicial

- **critical:** `journeyImpact = blocking`.
- **high:** impacto técnico crítico; ou pesquisa alta + técnico ao menos sério; ou jornada major.
- **medium:** impacto técnico moderado; ou pesquisa média sem bloqueio.
- **low:** baixo impacto/boa prática.

Vocabulários: impacto técnico `critical | serious | moderate | minor`; jornada `blocking | major | moderate | minor | none`; confiança `0..1`. Baixa confiança não rebaixa prioridade: muda para revisão humana.

## Demonstração mínima convincente

1. Rotulagem semântica automática via axe.
2. Modal/foco por regra determinística (`activeElement` dentro do modal).
3. Mega-menu por teclado com evidência + IA.
4. Foco visível com computed styles/screenshots + IA.
5. Backlog consolidado e rastreável.

## Organização de uma execução

```text
runs/<timestamp>/
  run.json
  pages/<page>/{screenshot.png,dom.html,axe.json}
  tests/<test>/{focus-sequence.json,accessibility-tree.json,step-*.png,ai-evaluation.json}
  findings/A11Y-*.json
  report.{json,md,html}
```

JSON é a fonte de verdade. Todo finding precisa de URL, estado inicial, ações, esperado, observado e evidências para reprodução.

## Fases

1. CLI, loader/validação YAML, Playwright, axe, evidências, finding e JSON — sem IA.
2. Navegação principal por teclado + primeiro AI Evaluator.
3. Cinco categorias.
4. Jornada completa até início do checkout.
5. Priority Engine.
6. Backlog humano em Markdown/HTML.

Fixtures futuras: menus/modal/foco/formulário, cada um em variante acessível e quebrada. Elas devem ser neutras de plataforma e representar diferentes formas de implementação — HTML renderizado no servidor, componente hidratado e atualização dinâmica — para evitar que o produto aprenda apenas os padrões dos exemplos históricos. Um benchmark acadêmico posterior pode medir precision, recall, falsos positivos/negativos e concordância contra classificação especialista.

## Invariantes

1. Evidência antes de conclusão.
2. Regra determinística antes de IA.
3. IA somente para contexto/significado.
4. Ausência de evidência não é aprovação.
5. Nunca certificar conformidade WCAG.
6. Rastrear finding -> teste -> categoria/WCAG -> evidência.
7. Separar prioridade científica de severidade local.
8. Evoluir o guia por protocolo validado, não por hardcode.
9. Manter o núcleo independente de plataforma; particularidades pertencem a configuração ou adaptadores opcionais.
