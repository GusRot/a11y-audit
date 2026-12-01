# Guidance acionável dos findings

Os conversores de axe e regras DOM usam um resolvedor comum para produzir `expected`, `observed` e `recommendation`. O objetivo é transformar evidência técnica em orientação de engenharia sem manter um texto manual para cada regra.

## Resolução em camadas

O resolvedor recebe regra, detector, categoria, WCAG, seletor, HTML redigido, resumos de falha, recomendação nativa e referência. A decisão usa, nesta ordem:

1. contexto extraído da ocorrência, como seletor, atributo ARIA e IDs ausentes;
2. família técnica inferida a partir dos metadados da regra;
3. recomendação específica fornecida pelo detector;
4. guidance genérico da categoria somente como fallback declarado.

As famílias iniciais cobrem texto alternativo, referências ARIA, estrutura de listas, controles interativos aninhados, landmarks, nomes acessíveis, contraste, teclado/foco e conteúdo dinâmico. Novas regras que compartilhem a mesma estratégia de correção reutilizam a família; não exigem um template individual.

Uma família não pode esconder causas de implementação diferentes. Dentro de `accessible_name`, os IDs abaixo possuem templates próprios:

- `button-name`: texto do botão ou nome de botão somente com ícone;
- `link-name`: texto que descreve destino ou propósito, incluindo imagem vinculada;
- `select-name`: associação de `label[for]`/`id` ou label envolvente;
- `aria-command-name`: nome e semântica de comandos ARIA, preferindo controles nativos;
- `role-control-name`: nome DOM-resolvível e comportamento de teclado de controles ARIA customizados;
- `label-content-name-mismatch`: correspondência entre texto visível e nome acessível.

Uma regra de nome acessível ainda desconhecida usa o template da família com `specificity: family`; regras conhecidas retornam `specificity: contextual`.

## Gate de acionabilidade

Antes da serialização, guidance de axe/DOM precisa conter:

- localização observada;
- condição observada;
- ação de implementação;
- procedimento explícito de verificação.

O gerador mantém expected e observed em campos distintos e centraliza singular/plural. Informações ausentes não podem ser inventadas.

## Backlog e cobertura

Somente findings confirmados por automação, comportamento ou IA validada entram nas faixas de prioridade e no SARIF. `environment_blocked`, `requires_human_review`, `out_of_scope` e `not_reproduced` continuam no JSON completo e aparecem em uma seção própria de cobertura/revisão no HTML e Markdown.

O reconciliador longitudinal também ignora estados não confirmados ao criar ou atualizar issues. Um bloqueio de descoberta continua rastreável como resultado do run, mas não vira tarefa atribuída ao time responsável pelo site.

## Testes

Os testes são organizados por família e por propriedades, cobrindo localização, ação, verificação, singular/plural, extração de referências ARIA, separação de cobertura e ausência de bloqueios no SARIF/backlog longitudinal.
