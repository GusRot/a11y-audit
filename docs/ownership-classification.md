# Classificação de ownership

Ownership indica a responsabilidade técnica provável pelo componente observado. Ele não altera impacto, prioridade, status ou inclusão no backlog. Uma barreira de terceiro continua sendo uma barreira para a pessoa que usa o e-commerce.

## Evidência aceita

Durante `run_axe`, o Browser Runner coleta os frames existentes e a origem da URL efetivamente carregada por cada um. O contexto persistido contém seletor do iframe, origem e relação com a página principal:

- iframe com a mesma origem: `first_party`;
- iframe com outra origem: `third_party`;
- nó sem correspondência comprovada com um iframe: `unknown`.

O documento principal permanece `unknown`: estar no DOM principal não prova que o código foi criado pela equipe do site, pois scripts e gerenciadores de tags podem injetar componentes. Também não se tenta reconhecer fornecedores por nomes CSS, texto, hostname conhecido ou tecnologia da plataforma.

## Findings e agrupamento

Uma violação axe com nós em contextos diferentes é dividida em findings por ownership. O campo `detail` registra apenas a origem e se o iframe é same-origin ou cross-origin. A assinatura de deduplicação inclui ownership, impedindo a consolidação de responsabilidades distintas.

Classificações futuras baseadas em configuração explícita ou inventário de fornecedores devem manter a evidência que sustenta a decisão. `unknown` é um resultado válido e preferível a uma atribuição especulativa.
