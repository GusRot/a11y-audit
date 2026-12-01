# Adaptador configurável da jornada

URLs e seletores necessários para tornar uma jornada determinística podem ser fornecidos por um `JourneyAdapter`. O contrato usa apenas chaves conceituais definidas pelo protocolo, como `homepage`, `product_detail`, `main_navigation` ou `add_to_cart`; nenhuma chave de fornecedor é exigida pelo núcleo.

O `ConfigurableJourneyAdapter` recebe:

- `id` e `version`, para identificação reproduzível;
- `baseUrl`, usada para normalizar URLs relativas;
- `inputs`, para produto, categoria e termo de busca determinísticos;
- `urls`, um mapa opcional de chave para URL;
- `selectors`, um mapa opcional de chave para selector Playwright;
- `landmarks`, seletores opcionais para navegação principal, busca, conteúdo principal, PLP, PDP, carrinho e checkout;
- `fallback`, outro adaptador opcional consultado quando uma chave não foi configurada.

O Browser Runner consulta URLs somente para navegação e seletores somente para elementos. Entradas resolvidas do protocolo continuam tendo precedência nas navegações. Quando uma chave não é encontrada, o valor original segue para o comportamento universal já existente, permitindo URLs e seletores diretos e, futuramente, descoberta semântica.

O adaptador valida metadados, chaves, protocolos de URL, credenciais e limites de tamanho. A política do Browser Runner continua sendo a autoridade sobre origens permitidas, inclusive para URLs produzidas pelo adaptador.

Entradas são consultadas por `resolveInput`. Landmarks possuem `resolveLandmark` e também participam de `resolveSelector`, para que ações existentes possam usá-los como fallback configurado. Um valor em `selectors` tem precedência sobre um landmark com a mesma chave.

## Descoberta semântica

Para chaves conceituais conhecidas, o Browser Runner procura primeiro elementos visíveis por role, nome acessível e estado. Navegação principal, busca, conteúdo principal, PLP, PDP, carrinho e checkout possuem estratégias semânticas fechadas. Somente quando nenhuma candidata visível é encontrada o runner consulta o selector do adapter ou interpreta o alvo como selector direto.

Essa ordem mantém a jornada portátil entre implementações e usa CSS configurado como fallback determinístico. A descoberta não escolhe elementos ocultos e não transforma texto arbitrário do protocolo em consultas semânticas.

## Produto e variantes

`select_product_variants` obtém o nome do produto de uma entrada resolvida, procura um link visível com esse nome acessível e o ativa. Na página resultante, seleciona a primeira opção válida apenas em controles que declaram obrigatoriedade: `select[required]`, `radiogroup[aria-required=true]` e grupos de radio nativos obrigatórios.

O resultado registra se o produto foi localizado, cada grupo/opção selecionado e grupos obrigatórios sem opção disponível. Controles opcionais são preservados. A regra usa HTML nativo e ARIA, sem classes, estrutura de componentes ou APIs de framework.

## Adicionar ao carrinho

`run_add_to_cart` procura semanticamente o botão de adicionar, o acesso ao carrinho e uma região de feedback. Também aceita alvos configurados para os três componentes. A ação captura texto e nome acessível antes/depois, ativa o CTA e confirma a operação somente quando o estado do carrinho ou o feedback muda.

O resultado registra os dois snapshots, `confirmed` e se o feedback alterado estava exposto por `status`, `alert` ou `aria-live`. Ele é persistido como evidência `dom_changes`, permitindo que falha transacional e falha de comunicação sejam avaliadas separadamente.

## Carrinho

`run_cart_test` observa a região semanticamente nomeada como carrinho e procura o produto configurado, um controle de quantidade, texto com formato monetário, ações de remoção/atualização e um link ou botão de checkout. Nenhum desses controles é ativado.

O resultado estruturado preserva cada observação e marca `complete` somente quando item, quantidade, preço e CTA estão presentes. As ações encontradas são informativas e a evidência usa `visible_interactive_elements`; ausência de um elemento não é convertida automaticamente em finding de acessibilidade.

## Início do checkout

`run_checkout_start_test` ativa somente o link ou botão semanticamente identificado como checkout e observa a primeira etapa carregada. O resultado registra URL anterior/posterior, região de checkout, título, presença de formulário e quantidade de controles interativos.

A ação não preenche campos, não ativa botões internos e não submete o formulário. A evidência `visible_interactive_elements` confirma até onde a jornada chegou sem preservar valores de dados pessoais.

## Portabilidade validada

A regressão multiplataforma executa a mesma sequência — produto/variantes, adição, carrinho e início do checkout — em duas fixtures sem selectors específicos. A primeira usa elementos HTML nativos e a segunda usa regiões e nomes ARIA com estrutura distinta. Ambas dependem apenas do nome de produto configurado e das estratégias semânticas do núcleo.

Configurações devem descrever o site observado, não introduzir decisões de acessibilidade. Um adaptador pode melhorar a robustez de uma jornada, mas sua ausência não impede testes universais.

## Estados universais

O núcleo representa seis estados estáveis e independentes da implementação: `homepage`, `navigation_or_search`, `product_listing`, `product_detail`, `cart` e `checkout_start`. Cada estado possui ID, nome legível e natureza de página ou interação.

`add_to_cart` permanece um estágio do protocolo, mas é tratado como checkpoint de ação, não como estado universal. `projectUniversalJourneyStates` permite obter dos estágios declarados apenas os estados portáveis, preservando a ordem do protocolo. Essa distinção evita modelar uma ação transitória como se fosse uma página e será reutilizada pelas descobertas semânticas e transições dos próximos incrementos.

## Fallback OpenAI confinado

Quando os candidatos determinísticos existem, mas nenhum alcança o limiar de confiança, `OpenAIJourneyDecisionProvider` pode escolher somente um dos IDs já descobertos. O request não concede ferramentas ao modelo e a resposta contém apenas ID, confiança e justificativa. IDs desconhecidos e qualquer propriedade adicional são rejeitados; a seleção ainda passa pelas políticas normais de destino, risco e stop points durante a execução.

O limiar determinístico é `0.8`. Um candidato que alcance esse valor retorna imediatamente sem invocar provider; ausência de candidatos também não chama IA. O fallback só ocorre quando há ao menos uma opção segura previamente descoberta e todas permanecem abaixo do limiar, caracterizando ambiguidade local.
