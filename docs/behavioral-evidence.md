# Evidências comportamentais

O primeiro incremento do Marco 4 preserva fatos observados durante ações controladas do navegador. A coleta não conclui acessibilidade por si só: regras determinísticas e avaliadores posteriores devem citar os IDs destas evidências.

## Focus Tracker

`capture_focus` registra o elemento ativo com seletor reproduzível, tag, role explícita ou implícita, nome e descrição acessíveis derivados de relações DOM conhecidas, texto, `tabIndex`, estados ARIA, visibilidade, bounding box e estilos relevantes ao indicador de foco.

`accessibleNameSource` registra a origem vencedora do nome na precedência `aria-labelledby`, `aria-label`, `label`, `alt`, `title` e texto. Ausência de nome produz `none`. Quando o elemento focado é um iframe HTTP(S) de outra origem, a fonte é `heuristic_iframe_cross_origin`, deixando explícito que o nome foi resolvido somente no elemento hospedeiro e não pelo algoritmo ACCNAME dentro do frame.

`press_repeatedly` registra uma entrada para cada tecla realmente pressionada. Cada entrada contém número sequencial, tecla e o mesmo snapshot do elemento ativo. O limite `max` continua obrigatório; quando `stop_when` é configurado, a sequência termina depois do primeiro passo que satisfaz a condição.

O cálculo de nome acessível é uma observação conservadora para evidência e não substitui o algoritmo completo da plataforma de acessibilidade ou a avaliação do axe.

## Artefatos persistidos

| Resultado do navegador               | Evidência                      | Artefato              |
| ------------------------------------ | ------------------------------ | --------------------- |
| `press_repeatedly`                   | `focus_sequence`               | JSON                  |
| `capture_focus`                      | `active_element`               | JSON                  |
| `capture_screen_reader_announcement` | `screen_reader_announcement`   | JSON                  |
| `capture_dom`                        | `dom_snippet`                  | HTML sanitizado       |
| `capture_accessibility_tree`         | `accessibility_tree`           | snapshot ARIA textual |
| `take_screenshot`                    | `screenshot`                   | PNG                   |
| `capture_dom_changes`                | `dom_changes`                  | JSON                  |
| `run_modal_focus_test`               | `modal_focus`                  | JSON                  |
| `run_keyboard_navigation_test`       | `focus_sequence`               | JSON                  |
| `run_visible_focus_test`             | `computed_styles`              | JSON + 2 PNGs         |
| `run_dynamic_content_test`           | `dom_changes`                  | JSON                  |
| `run_add_to_cart`                    | `dom_changes`                  | JSON                  |
| `run_cart_test`                      | `visible_interactive_elements` | JSON                  |
| `run_checkout_start_test`            | `visible_interactive_elements` | JSON                  |
| `run_transactional_components_test`  | `visible_interactive_elements` | JSON                  |

Cada evidência registra run, teste, página, etapa da jornada, ação e metadados mínimos da captura. DOM e JSON passam pela redação textual do Evidence Store. Screenshots são binários e devem preferir um `target` limitado; o metadado `scope` distingue elemento, viewport e página inteira. Protocolos reais devem evitar regiões que possam conter dados pessoais.

## Rastro único multicategoria

Toda evidência produzida durante uma passagem recebe uma referência opcional `transition`, composta por ID estável dentro do teste, sequência e etapas de origem/destino. Observações consecutivas no mesmo estado reutilizam a referência; ações que avançam a jornada, como selecionar o produto, adicionar ao carrinho, abrir o carrinho e iniciar o checkout, criam a transição seguinte.

O campo `categories` classifica quais dimensões a observação pode sustentar. Por exemplo, um snapshot de foco pode contribuir para teclado e rotulagem semântica; um anúncio do leitor virtual pode contribuir para semântica e conteúdo dinâmico; resultados axe podem contribuir para contraste, foco, teclado, conteúdo dinâmico ou semântica conforme os critérios WCAG das violações retornadas. A categoria declarada pelo teste também é preservada.

Consumidores correlacionam evidências pelo mesmo `transition.id` e formam a união de suas categorias. Os artefatos continuam persistidos uma única vez e findings de categorias diferentes podem citar seus IDs originais. O rastro não afirma que todas as categorias foram verificadas: ele registra apenas as que possuem uma observação naquela transição.

IDs são opacos, paths permanecem relativos ao run e o Evidence Store completa tamanho e SHA-256 sem permitir substituição de arquivos existentes.

## Observação dinâmica

`start_dom_observation` abre uma janela de observação limitada a `body` ou ao alvo declarado. `capture_dom_changes` encerra essa janela e preserva, em ordem, alterações de texto, adição/remoção de nós e mudanças em atributos ARIA, role, `hidden`, `class` e `style`.

O artefato também registra regiões `aria-live`, `status` e `alert` antes e depois da janela, os seletores das regiões que receberam mutações e `silentLiveRegions`, com as regiões já declaradas no início que não foram alvo de nenhuma mutação observada. Isso permite distinguir uma simples mudança visual, uma atualização com infraestrutura semântica de anúncio e uma região viva que permaneceu silenciosa. Essa última condição é evidência; isoladamente, ainda não prova que uma atualização relevante deixou de ser anunciada.

A coleta é limitada a 500 mutações; exceder o limite marca `truncated: true` em vez de consumir memória indefinidamente.

Iniciar uma nova janela encerra o observador anterior. Tentar capturar sem uma janela ativa é erro de execução, não finding de acessibilidade.

## Foco em modal

`run_modal_focus_test` recebe seletores declarados de gatilho, modal e fechamento, além de um número limitado de passos com Tab. O teste registra o foco antes da abertura, semântica básica do modal, foco inicial, cada passo de contenção e foco após o fechamento.

Três regras são avaliadas sem IA:

- o foco inicial pertence ao modal visível;
- todos os passos de Tab permanecem dentro do modal;
- depois do fechamento, o foco retorna exatamente ao gatilho.

Uma falha gera um único finding `confirmed_behavioral`, ligado à evidência `modal_focus`, que enumera as fases reprovadas. Um modal que satisfaz as três regras preserva a evidência, mas não gera finding nem afirma conformidade geral. Como a ação ativa controles, a declaração de risco continua obrigatória e cenários `destructive` são bloqueados.

Quando `repetitions` é maior que um, o cenário completo de abertura, navegação e fechamento é repetido de forma limitada. A evidência registra o resultado de cada tentativa e a `reproductionRate`; o finding informa a quantidade de falhas e tentativas, sem esconder comportamento intermitente.

## Navegação principal e ciclos de foco

`run_keyboard_navigation_test` recebe o ponto inicial, o contêiner da navegação, uma lista de alvos obrigatórios e o limite de Tab. Cada passo registra o elemento ativo, sua relação com a navegação e os alvos alcançados.

Controles que declaram `aria-haspopup` ou `aria-controls` são ativados com Enter. A regra confirma mudança de `aria-expanded` ou visibilidade do painel controlado. Outros links e controles não são ativados automaticamente.

Se um seletor de foco se repete antes que todos os alvos sejam alcançados, o teste registra `cycleDetected` e encerra a sequência imediatamente. Assim, um focus trap produz evidência e finding sem manter o navegador preso. Alvos inacessíveis, submenus inoperáveis e ciclos sem progresso formam verificações determinísticas independentes no mesmo finding.

### Operação estrita por teclado

As ações `run_add_to_cart` e `run_checkout_start_test` aceitam `interaction_mode: keyboard`. Nesse modo, `KeyboardOnlyOperator` procura o controle exclusivamente pela ordem de foco com `Tab` e, se necessário, `Shift+Tab`; não usa `focus()`, `click()`, `tap()` nem eventos sintéticos de pointer. Depois de alcançar o alvo, ativa controles comuns com `Enter` e checkbox, radio ou switch com `Space`.

O artefato registra `interactionMode` e `keyboardOperation`, incluindo as teclas efetivamente enviadas, se o alvo foi alcançado e se foi ativado. A descoberta de produto usa as mesmas heurísticas de candidatos, mas abre o link selecionado com `Enter`; não sonda o candidato por `goto()` no modo estrito. Uma tentativa que não chega a uma PDP retorna com `Alt+ArrowLeft`.

Variantes nativas e ARIA também evitam `selectOption()`, `check()` e `click()`: selects e listboxes usam `Home`, `ArrowDown` e `Enter`, enquanto radios são ativados com `Space`. O resultado de `select_product_variants` passou a ser evidência persistida, incluindo todas essas operações. A jornada só poderá ser classificada como integral quando entrada e operação do carrinho compartilharem a restrição, overlays comprovarem `Escape` e falhas de transição gerarem finding determinístico.

No carrinho, `run_cart_test` com `interaction_mode: keyboard` ativa o candidato produzido pelo `JourneyDiscoveryEngine` por meio do operador estrito, em vez de abrir sua URL diretamente. O artefato preserva a operação de entrada no carrinho e as observações de produto, quantidade, preço, ações disponíveis e controle de checkout.

A regra determinística `keyboard-only-purchase-journey` avalia produto/variantes, adição, carrinho e início do checkout. Alvo inalcançável, ativação ausente ou estado obrigatório não confirmado produz finding comportamental com `journeyImpact: blocking`; a sequência registrada é citada como evidência. Assim, uma falha no modo estrito não fica escondida como resultado booleano.

Na mesma passagem, o modo estrito exercita até três gatilhos visíveis que declarem `aria-haspopup="menu"` ou `aria-haspopup="dialog"`. Cada controle é alcançado pela ordem de foco, aberto com `Enter`, recebe `ArrowDown` quando aberto e é fechado com `Escape`. A observação comprova separadamente abertura, operação da seta, fechamento e retorno de foco ao gatilho. Sites sem um gatilho declarado não recebem uma conclusão fictícia sobre overlays; simplesmente não apresentam essa verificação na evidência.

## Foco visível

`run_visible_focus_test` limita a captura ao elemento declarado. A evidência composta contém estilos e bounding box antes/depois, screenshot anterior e screenshot com foco. Tamanho e SHA-256 são registrados para os três artefatos.

A regra combina dois sinais independentes. `styleIndicatorDetected` compara outline, box shadow, borda, cores de texto e fundo; `pixelIndicatorDetected` decodifica os PNGs recortados e conta pixels cujo canal RGBA mudou acima do limiar registrado. `pixelDifference` preserva dimensões, quantidade, proporção e limiar usados na decisão, incluindo mudanças de tamanho do recorte.

O finding determinístico é gerado somente quando ambos os sinais permanecem inalterados. Assim, indicadores implementados por `::before`/`::after`, filtro, transformação ou imagem podem ser observados mesmo sem alterar as propriedades CSS monitoradas. Uma diferença preserva a evidência sem afirmar que o indicador é perceptível ou possui contraste suficiente; esses casos continuam destinados à avaliação visual contextual.

Quando as únicas propriedades renderizadas alteradas são `color` e/ou `backgroundColor`, a regra calcula luminância relativa e contraste entre os estados sem foco e com foco. `colorOnlyContrast` registra as razões por propriedade, a maior razão observada, o mínimo 3:1 e o resultado. Uma diferença abaixo de 3:1 não é aceita como indicador válido, mesmo que o diff de pixels detecte a mudança. Cores com transparência ou formato que não possa ser resolvido com segurança ficam inconclusivas para esta regra, sem produzir reprovação automática.

Cores de outline cujo estilo seja `none` ou cuja largura seja zero não contam como sinal renderizado. A cor da borda também só é considerada quando existe largura de borda, evitando que valores computados baseados em `currentColor` criem sinais visuais fictícios.

`indicatorType` classifica a causa primária observada como `outline`, `shadow`, `border`, `fill` ou `undefined`, nessa ordem de precedência. `fill` cobre mudanças de foreground/background. `undefined` é deliberado quando apenas o diff de pixels encontra a mudança, pois a captura não deve atribuir uma implementação CSS que não conseguiu observar. A classificação é persistida tanto para resultados aprovados quanto reprovados, permitindo recomendações posteriores mais específicas.

Antes de confiar nesses sinais, runs que contêm `run_visible_focus_test` validam uma vez que o Tab sintético move foco para um controle conhecido e ativa `:focus-visible`. Falha nessa sanidade é bloqueio ambiental `focus_visible_unsupported`, não finding de acessibilidade.

## Conteúdo dinâmico

`run_dynamic_content_test` registra o conteúdo declarado antes e depois de ativar um gatilho controlado. Uma mudança é considerada semanticamente comunicada quando o alvo pertence a uma região `aria-live`, `status` ou `alert`, ou quando o foco é deliberadamente transferido para o novo conteúdo.

Quando o conteúdo muda sem um desses mecanismos, a regra gera um finding `confirmed_behavioral` ligado à evidência `dom_changes`. Ausência de mudança preserva a observação sem produzir um falso positivo. Seletores e texto incluídos no finding passam pela redação de dados sensíveis.

## Anúncios de estados relevantes

A regra `relevant-state-announcement` cobre estados da jornada para os quais já existe confirmação comportamental. Uma inclusão confirmada no carrinho gera finding quando o feedback alterado não pertence a uma região viva. Um novo passo de checkout renderizado na mesma URL gera finding quando não há navegação, região viva ou transferência de foco para o conteúdo. Erros de formulário e outros conteúdos configurados usam a mesma regra conservadora de `run_dynamic_content_test`.

A mera existência de `silentLiveRegions` não gera finding: ela é evidência auxiliar, pois uma região declarada pode legitimamente não precisar anunciar nada naquela janela. Mudanças não confirmadas também não são tratadas como falhas de anúncio.

## Componentes transacionais intermediários

`run_transactional_components_test` descobre por nome, role e atributos Web até o limite declarado de filtros, ordenação, controles de carrossel, paginação, seletores de produto e quantidade. Cada componente é alcançado sem pointer e operado com a tecla adequada: `Enter`, `Space`, setas ou a operação nativa do controle.

O resultado preserva alcance, `:focus-visible`, teclas, mudança de estado, presença de estado acessível e alteração observada em regiões vivas. Filtro, sort e outros controles não são obrigados indiscriminadamente a usar live region quando o próprio estado semântico já comunica a alteração; `dynamicallyAnnounced` é um sinal separado para regras contextuais. Falha determinística de teclado, foco ou estado acessível gera finding comportamental específico para o componente.

O catálogo determinístico complementar limita esta etapa a 1.1.1, 1.3.1, 4.1.2 e 4.1.3. Ele sinaliza conteúdo não textual sem nome, salto de heading, landmark repetido sem rótulo e role de controle sem nome; o axe continua sendo preferido pela deduplicação quando oferece um diagnóstico equivalente mais específico.

## Limites atuais

A ação genérica `capture` apenas declara tipos desejados. Ela não sintetiza observações que não tenham uma ação específica. As regras determinísticas são deliberadamente conservadoras: a presença de evidência sem finding não equivale a aprovação geral, e avaliações visuais ou contextuais permanecem para os marcos posteriores.
