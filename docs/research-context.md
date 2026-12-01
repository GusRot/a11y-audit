# Contexto científico do produto

Este documento preserva somente o contexto acadêmico da dissertação de Gustavo Lira Rotta que é necessário para desenvolver e avaliar o produto: método de auditoria, categorias, evidências, barreiras, priorização e limitações.

As afirmações abaixo são descrições da pesquisa original. Elas não devem ser interpretadas como certificação ou evidência de que o novo software já foi validado.

## Origem e propósito da pesquisa

A pesquisa parte da acessibilidade como condição de autonomia, segurança e participação em igualdade de oportunidades. Adota a perspectiva social segundo a qual a deficiência emerge também da interação entre características da pessoa e barreiras ambientais, comunicacionais ou tecnológicas.

O e-commerce foi escolhido porque não é apenas informacional: sua jornada reúne busca, filtros, variantes, formulários, autenticação, carrinho, entrega, pagamento e checkout. Uma barreira pode impedir uma transação autônoma, e não somente dificultar a leitura de conteúdo.

Objetivos da pesquisa diretamente relacionados ao produto:

- identificar falhas técnicas recorrentes em e-commerce por avaliações manuais e automatizadas;
- converter os achados em diretrizes e em um Guia de Verificação Prioritária aplicável por equipes de desenvolvimento.

O software deste repositório é a evolução computacional desse último produto: transforma o guia estático em protocolo executável, coleta evidências durante a jornada e gera um backlog técnico priorizado.

## Base técnica de acessibilidade

A pesquisa adotou **WCAG 2.1** como referência única para os testes, nos níveis A e AA, acrescentando o critério **1.4.6, nível AAA**, somente à análise de contraste. WCAG 2.2 aparece como atualização do estado da arte, mas nenhum critério exclusivo dela participou da coleta.

Os quatro princípios WCAG — perceptível, operável, compreensível e robusto — constituem o enquadramento conceitual. A acessibilidade deve ser tratada como requisito de qualidade incorporado desde a concepção, em consonância com Desenho Universal, e não como correção cosmética posterior.

## Desenho metodológico original

- Pesquisa aplicada e exploratória.
- Estudo de casos múltiplos com métodos mistos.
- 80 websites B2C públicos.
- Amostra intencional e não probabilística, formada por grandes lojas de diferentes segmentos.
- Critérios de inclusão: consumidor final, acesso público e fluxo comparável com catálogo/categoria, produto, carrinho e checkout.
- Avaliações realizadas entre setembro de 2025 e maio de 2026.
- Ambiente exclusivamente desktop.
- Mesmo percurso funcional aplicado a todos os websites.
- Avaliação manual conduzida por um único avaliador.
- Leitor de tela NVDA nas verificações assistivas.
- WAVE para ocorrências estruturais, semânticas e de contraste.
- PageSpeed Insights/Lighthouse para o Accessibility Score.
- Score coletado somente na homepage.

O percurso manual começava na homepage e avançava por busca ou categoria, PDP, carrinho e etapas disponíveis do checkout. Incluía header, conteúdo principal, banners, carrosséis, footer, seleção de produto, login, entrega e pagamento. Não era necessário concluir compra real nem inserir dados pessoais/pagamento.

O protocolo registrava data, hora, navegador/versão, ferramentas, ambiente e condições da sessão. A tese recomenda manter instrumentos, versões e modo de execução entre sessões; resultados obtidos com configurações diferentes não devem ser comparados sem ressalva.

## Indicadores da pesquisa

Cinco indicadores binários representaram as verificações prioritárias; o sexto indicador foi uma métrica complementar:

| Indicador             | WCAG usada no guia                  | Natureza original                 |
| --------------------- | ----------------------------------- | --------------------------------- |
| Navegação por teclado | 2.1.1, 2.1.2, 2.4.3                 | manual, fluxo completo            |
| Foco visível          | 2.4.7                               | manual, observado durante o fluxo |
| Conteúdos dinâmicos   | 2.1.1                               | manual, observado durante o fluxo |
| Contraste de cores    | 1.4.3, 1.4.6, 1.4.11                | WAVE + confirmação contextual     |
| Rotulagem semântica   | 1.1.1, 1.3.1, 4.1.2                 | NVDA + WAVE + inspeção            |
| Accessibility Score   | conjunto automatizado do Lighthouse | quantitativo e complementar       |

O score não é categoria científica independente porque agrega aspectos presentes nas demais. Ele não cobre a totalidade das WCAG e não substitui avaliação manual.

## Procedimento original do guia

1. Registrar contexto, página/etapa, data, navegador, versão, instrumentos e ambiente.
2. Percorrer o fluxo uma vez com teclado e leitor de tela, observando em paralelo:
   - alcance, operação, ordem e traps;
   - indicação visual, contraste, clipping e continuidade do foco;
   - percepção/operação/comunicação de mudanças dinâmicas;
   - nome, função, estado, valor, alternativas e labels.
3. Executar WAVE, registrar erros/alertas e confirmar contextualmente os pontos relevantes.
4. Executar Lighthouse de modo consistente e registrar score/apontamentos apenas como apoio.
5. Consolidar por página, componente, barreira, método, evidência, prioridade e recomendação.

O percurso único e simultâneo é importante: na prática, foco, teclado, conteúdo dinâmico e semântica interagem. O software pode modularizar coletores e avaliadores, mas deve preservar a cronologia comum da jornada para não perder relações causais.

## Resultados empíricos que fundamentam a prioridade científica

Para construir o guia, a pesquisa utilizou as frequências de conformidade do conjunto de referência que apresentou mais barreiras. O agrupamento natural dessas frequências definiu:

- **prioridade científica alta:** rotulagem semântica, contraste e teclado (42,5%–55,0%);
- **prioridade científica média:** conteúdos dinâmicos e foco visível (57,5%–60,0%);
- ponto de corte empírico: lacuna entre 55,0% e 57,5%.

Essa classificação indica recorrência empírica, não gravidade de uma ocorrência, custo de correção ou ordem rígida do backlog. Um checkout bloqueado por foco — categoria científica média — continua sendo um finding crítico.

O Accessibility Score confirmou sua utilidade somente como visão automatizada complementar. Pontuações elevadas coexistiram com barreiras encontradas no percurso manual, reforçando que o score não representa a acessibilidade da jornada completa.

## Barreiras recorrentes descritas pela tese

- menus expansíveis/hambúrguer dependentes de mouse ou hover;
- foco preso em componente ou ordem de tabulação sem lógica;
- controles alcançáveis sem qualquer foco visual;
- efeito hover sem equivalente de foco;
- impossibilidade de selecionar cor, tamanho, voltagem ou quantidade por teclado;
- botão de adicionar ao carrinho ou etapas do checkout inacessíveis;
- carrosséis/banners automáticos sem pausa, escape ou controle por teclado;
- modais e cookie dialogs inacessíveis ou que interrompem o fluxo;
- atualizações de carrinho, erros e sucessos não comunicados;
- textos/botões sobre fundos com contraste insuficiente;
- uma decisão de design system propagando dezenas de falhas;
- banners promocionais informativos sem alternativa textual;
- campos essenciais baseados apenas em placeholder;
- ícones de quantidade, busca ou ação sem nome acessível;
- mensagens de validação sem associação ao campo;
- nome, role, estado ou valor de componentes customizados indisponíveis.

Os casos mostram que barreiras frequentemente estão em componentes comuns e reutilizados. Corrigir um componente ou token central pode remover muitas ocorrências; por isso o backlog deve distinguir número de nós, número de páginas e possível causa compartilhada.

## Taxonomia extraída da planilha de observações

Uma planilha complementar preserva, para os mesmos 80 websites, os cinco indicadores, o Accessibility Score e anotações livres sobre falhas encontradas. Das 80 linhas, 77 possuem observação textual útil, duas estão vazias e uma registra apenas ausência de observação.

As contagens abaixo foram obtidas por agrupamento heurístico de palavras e expressões equivalentes nas anotações. Elas representam **quantas linhas mencionam a família**, não número total de elementos afetados, incidência validada ou nova medição estatística. Uma linha pode pertencer a várias famílias.

| Família mencionada nas observações           | Linhas com menção | Exemplos de manifestação                                                             |
| -------------------------------------------- | ----------------: | ------------------------------------------------------------------------------------ |
| Alternativas de imagem                       |                39 | `alt` ausente, imagem-link sem alternativa, spacer com texto inadequado              |
| Contraste                                    |                35 | texto/controle com contraste baixo, grande propagação do mesmo estilo                |
| Nome acessível ou controle vazio             |                32 | botão/link vazio, ícone sem nome, link incompreensível                               |
| ARIA                                         |                29 | referência quebrada, role inválida, atributo proibido ou obrigatório ausente         |
| Teclado, menu, modal e continuidade do fluxo |                26 | menu inacessível, popup impossível de fechar, dropdown persistente, compra bloqueada |
| Headings, landmarks e skip link              |                22 | hierarquia quebrada, ausência de `h1`/main, heading vazio, skip link inválido        |
| Tamanho de alvo e zoom                       |                15 | área de toque insuficiente ou zoom desativado                                        |
| Semântica redundante                         |                12 | alt, link ou title repetido e navegação excessivamente verbosa                       |
| Labels de formulário                         |                11 | label ausente, vazio, múltiplo ou sem associação                                     |
| Foco explicitamente citado                   |                 9 | foco invisível, fora de ordem ou reiniciado após interação                           |

Essas frequências de texto não substituem os cinco indicadores binários. Por exemplo, foco pode ter falhado sem aparecer no campo de observação, e uma única anotação pode registrar dezenas ou centenas de ocorrências automáticas. Também houve registro explícito de falsos positivos de contraste e de ferramenta indisponível; portanto, ausência ou presença de palavra não equivale a pass/fail confirmado.

### Consequências para os detectores

A taxonomia sugere uma combinação de detectores, em vez de uma única varredura genérica:

| Família                | Primeira abordagem                   | Evidência mínima                                                           |
| ---------------------- | ------------------------------------ | -------------------------------------------------------------------------- |
| Alternativas de imagem | axe/regra DOM                        | tipo da imagem, contexto, accessible name, `alt`, link/controle ancestral  |
| Contraste              | axe/cálculo + confirmação contextual | cores computadas, razão, tamanho/peso do texto, screenshot e fundo real    |
| Nome acessível         | axe + accessible tree                | role, nome calculado, conteúdo visual, ícone, destino/efeito               |
| ARIA                   | axe + DOM pós-hidratação             | role, atributos, referências resolvidas, estados e relação pai/filho       |
| Teclado/fluxo          | execução comportamental              | ações, sequência de foco, estado visível, URL e progresso da jornada       |
| Headings/landmarks     | DOM + accessible tree                | níveis percebidos, ordem, nomes e destinos de skip links                   |
| Alvo/zoom              | regra geométrica/configuração        | bounding box, espaçamento, viewport e meta viewport                        |
| Redundância            | regra + análise contextual           | destinos, nomes, conteúdo adjacente e posição na ordem de leitura          |
| Labels                 | axe + accessible name                | label visível, associação, instrução, erro e campo correspondente          |
| Foco                   | regra visual/comportamental          | active element, estilos, bounding box, clipping e screenshots antes/depois |

Falhas estruturais claras devem ser confirmadas sem IA. Qualidade do texto alternativo, propósito do nome, redundância semântica e perceptibilidade visual podem exigir avaliação contextual depois que a evidência objetiva estiver disponível.

### Estados da jornada que precisam ser exercitados

As anotações mostram que muitas falhas só aparecem depois de interação. O protocolo e as fixtures devem cobrir, no mínimo:

- menu e submenu abertos, incluindo entrada, saída e fechamento;
- autocomplete/dropdown de busca aberto e fechado;
- modal de cookie, promoção ou newsletter, com fechamento e restauração de foco;
- carrossel/slider em movimento e seus controles;
- seleção de variante com estado selecionado perceptível e programático;
- quantidade alterada e confirmação do novo valor;
- produto adicionado e feedback do carrinho;
- minicart aberto, operável e fechável;
- validação de formulário com erro associado ao campo;
- progressão entre etapas até o início do checkout;
- navegação de retorno que não reinicia ou perde o foco inesperadamente.

Isso reforça que axe deve ser executado também em estados interativos, e não apenas na homepage recém-carregada.

### Fixtures prioritárias derivadas das observações

Além das fixtures já previstas, o conjunto controlado deve incluir pares acessível/quebrado para:

1. imagem informativa, decorativa e imagem-link;
2. botão de ícone com e sem nome contextual;
3. ARIA com referência válida/quebrada e role compatível/incompatível;
4. headings e landmarks com outline lógico/quebrado;
5. campo com label, instrução e erro corretamente associados;
6. menu, dropdown e modal operáveis/inoperáveis por teclado;
7. seletor de variante que comunica ou oculta estado selecionado;
8. atualização de carrinho anunciada/silenciosa;
9. foco visível, invisível, encoberto e reiniciado;
10. contraste isolado e contraste propagado por token de design;
11. links/imagens redundantes que geram leitura excessiva;
12. viewport que permite ou bloqueia zoom.

Cada fixture deve permitir uma conclusão esperada conhecida e preservar também casos corretos, evitando um benchmark composto apenas por falhas.

## Prioridade, impacto e complexidade

A tese ressalta que prioridade de acessibilidade e complexidade de correção não são equivalentes:

- botão de ícone sem nome: prioridade alta, complexidade possivelmente baixa;
- contraste isolado: prioridade alta, complexidade baixa;
- menu sem teclado: prioridade alta, complexidade alta;
- modal com foco incorreto: impacto potencial alto e complexidade alta;
- conteúdo dinâmico não anunciado: prioridade científica média, complexidade média/alta;
- checkout impossível por teclado: caso mais severo, independentemente da categoria.

Ao ordenar ocorrências, considerar:

1. bloqueio do acesso ou conclusão da compra;
2. impacto sobre autonomia e segurança;
3. etapa da jornada;
4. recorrência do componente e páginas afetadas;
5. prioridade científica da categoria;
6. confiança/evidência;
7. complexidade como dado de planejamento, não como redutor de severidade.

Isso fundamenta a separação do produto entre `researchPriority`, `technicalImpact`, `journeyImpact`, `finalPriority`, `confidence` e, futuramente, `estimatedRemediationComplexity`.

## Cuidados de interpretação científica

O produto deve preservar as limitações declaradas pela pesquisa:

- a amostra não representa estatisticamente todos os e-commerces;
- grandes lojas podem diferir de pequenos e médios negócios;
- o desenho observacional não permite atribuir causalidade às barreiras;
- websites mudam continuamente; achados são temporais;
- um único avaliador limita controle de subjetividade;
- não houve confiabilidade interavaliador;
- não houve teste com usuários reais de tecnologias assistivas;
- ferramentas automáticas geram falsos positivos e negativos;
- o score de homepage não representa a jornada completa;
- resultados desktop não são transferíveis para mobile;
- o guia não foi validado externamente com equipes ou usuários;
- o estudo teve capacidade limitada para efeitos menores;
- conformidade técnica não equivale a usabilidade efetiva.

Logo, o software não pode declarar que reproduz uma auditoria humana, que certifica WCAG, que mede acessibilidade total ou que seu resultado se generaliza além das páginas, estados, viewport, navegador e protocolo executados.

## O que a tese demonstrou e o que o produto ainda precisa demonstrar

| Status científico       | Afirmação                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------- |
| Demonstrado na amostra  | As cinco categorias apresentaram barreiras recorrentes em e-commerce desktop.           |
| Demonstrado na amostra  | Score alto não eliminou barreiras manuais.                                              |
| Demonstrado na amostra  | As verificações manuais revelaram barreiras não representadas adequadamente pelo score. |
| Proposto pela tese      | O guia prioritário é uma forma rastreável de transformar achados em checklist.          |
| Não validado pela tese  | Clareza, reprodutibilidade e utilidade do guia entre diferentes equipes.                |
| Não validado pela tese  | Capacidade da IA de interpretar evidências de acessibilidade.                           |
| Não validado pela tese  | Precisão/recall do software frente a especialistas ou usuários reais.                   |
| Não validado pela tese  | Impacto das correções sobre conversão, receita ou abandono de carrinho.                 |
| Fora do escopo original | Mobile, cobertura WCAG integral e aspectos cognitivos amplos.                           |

## Requisitos de rastreabilidade derivados

Cada execução deve registrar:

- protocolo/schema e respectivas versões;
- URL, páginas e estados efetivamente auditados;
- data/hora, viewport, navegador e versão;
- versões de Playwright, browser, axe, Lighthouse e modelo/provedor de IA;
- configuração e adaptadores utilizados;
- ações e ordem temporal;
- evidências que sustentam cada resultado;
- regras excluídas e justificativas;
- bloqueios e testes não executados;
- origem da conclusão: automática, comportamental, IA ou humana.

Cada finding deve manter a cadeia:

```text
finding -> teste do protocolo -> categoria científica -> WCAG
        -> ação/estado da jornada -> evidências -> avaliador/regra
        -> prioridade determinística -> relatório
```

**Limitação atual de implementação:** essa cadeia é reforçada em tempo de
execução por `validateExecutorOutput` (`src/run/orchestrator.ts`), que só
permite que um finding resolva `categoria`/`WCAG` por regra individual
(diferente da categoria única declarada no teste do protocolo) quando o
detector é `axe` ou `deterministic_rule` com status `confirmed_automated`
(ver `createRuleScientificProvenance` em `src/audit/finding-provenance.ts`).
Findings comportamentais (`confirmed_behavioral`) e assistidos por IA
(`ai_supported`) sempre herdam a categoria única declarada no teste do
protocolo YAML, mesmo quando a falha detectada é mais específica (ex.: uma
falha de operabilidade por teclado dentro de um teste declarado como
`dynamic_content`). Isso preserva a prioridade final corretamente (que usa
`researchPriority` do teste diretamente), mas torna o `by_category` do
relatório mais grosseiro do que a diversidade real de verificações sempre
que um teste do protocolo mistura ações de mais de uma categoria sob uma
única declaração — um `by_category` com contagem 0 numa categoria não
significa que ela não foi exercitada. Corrigir isso exige uma decisão de
produto (dividir testes de protocolo por categoria, ou relaxar essa
validação para uma tabela auditada de regras comportamentais), não um ajuste
pontual de conversor — ver a limitação correspondente em
`SCIENTIFIC_REPORT_LIMITATIONS` (`src/report/json-report.ts`).

## Agenda de validação do produto de pesquisa

Para que o software se torne uma contribuição científica avaliada, e não apenas uma implementação do guia, recomenda-se:

1. construir fixtures conhecidas como acessíveis/quebradas;
2. formar benchmark rotulado por especialistas independentes;
3. medir precisão, recall, falsos positivos, falsos negativos e inconclusivos;
4. medir concordância entre software, especialistas e, quando possível, usuários de tecnologias assistivas;
5. separar desempenho de regra, IA e pipeline completo;
6. executar testes repetidos para estabilidade/não determinismo;
7. avaliar clareza e utilidade do backlog com equipes de desenvolvimento;
8. validar em e-commerces de plataformas, portes e arquiteturas diferentes;
9. realizar estudo longitudinal antes/depois das correções;
10. tratar mobile e dimensões cognitivas como protocolos futuros próprios.

O benchmark deve preservar também casos corretos, pois reduzir falsos positivos é tão importante quanto encontrar defeitos conhecidos. Resultados inconclusivos devem ser avaliados separadamente, sem serem contabilizados como pass.

## Consequências para o MVP

- As cinco categorias e sua prioridade científica são invariantes de origem.
- O percurso desktop até checkout é a unidade de análise, não a homepage isolada.
- Lighthouse permanece complementar e deve ser executado de forma reprodutível.
- O uso de axe no produto é uma evolução técnica em relação ao WAVE original; os resultados não são intercambiáveis sem estudo de equivalência.
- Automação comportamental aproxima o procedimento manual, mas não substitui NVDA, especialista ou usuário real por simples declaração.
- IA é hipótese de produto a ser medida, nunca pressuposto científico da tese.
- A ausência de evidência resulta em `inconclusive`, não conformidade presumida.
- O relatório deve declarar escopo e limitações da execução junto dos findings.
- O próprio relatório HTML deve ser acessível, coerente com a finalidade inclusiva do produto.
