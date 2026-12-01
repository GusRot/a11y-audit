# Catálogo de primitivas de ação

Protocolos declarativos não executam JavaScript, funções ou comandos fornecidos pelo YAML. Eles podem solicitar somente as primitivas fechadas abaixo. O Browser Runner associa cada nome a uma implementação interna revisada.

| Primitiva                            | Classe        | Executor           | Limite do contrato                                        |
| ------------------------------------ | ------------- | ------------------ | --------------------------------------------------------- |
| `goto`                               | navegação     | browser            | destino declarado; validação de origem pertence ao runner |
| `focus`                              | interação     | browser            | elemento selecionado                                      |
| `press`                              | interação     | browser            | uma tecla, opcionalmente em um elemento                   |
| `press_repeatedly`                   | interação     | browser            | repetição limitada por `max`                              |
| `click`                              | interação     | browser            | elemento selecionado                                      |
| `type`                               | interação     | browser            | valor vindo de input da jornada, nunca código             |
| `wait`                               | sincronização | browser            | duração máxima validada pelo schema                       |
| `wait_for_selector`                  | sincronização | browser            | estado e timeout declarados                               |
| `capture`                            | observação    | browser            | tipos de evidência conhecidos                             |
| `run_axe`                            | auditoria     | automático/browser | tags, regras e exclusões declaradas                       |
| `run_dom_rules`                      | auditoria     | browser            | catálogo interno fechado; sem código fornecido no YAML    |
| `capture_focus`                      | observação    | browser            | elemento atualmente focado                                |
| `capture_screen_reader_announcement` | observação    | browser            | item, frase e históricos do cursor virtual                |
| `capture_dom`                        | observação    | browser            | fragmento limitado pelo seletor                           |
| `capture_accessibility_tree`         | observação    | browser            | página ou alvo declarado                                  |
| `take_screenshot`                    | observação    | browser            | página ou alvo declarado                                  |
| `start_dom_observation`              | observação    | browser            | inicia janela limitada à página ou subtree                |
| `capture_dom_changes`                | observação    | browser            | encerra a janela e preserva as mudanças observadas        |
| `run_modal_focus_test`               | auditoria     | browser            | gatilho, modal, fechamento e número de Tabs declarados    |
| `run_keyboard_navigation_test`       | auditoria     | browser            | início, navegação, alvos e número máximo de Tabs          |
| `run_visible_focus_test`             | auditoria     | browser            | alvo com estilos, geometria e imagens antes/depois        |
| `run_dynamic_content_test`           | auditoria     | browser            | gatilho e conteúdo cuja mudança deve ser comunicada       |
| `select_product_variants`            | interação     | browser            | produto configurado e variantes obrigatórias semânticas   |
| `run_add_to_cart`                    | interação     | browser            | CTA, estado do carrinho e feedback antes/depois           |
| `run_cart_test`                      | auditoria     | browser            | item, quantidade, preço, ações e CTA de checkout          |
| `run_checkout_start_test`            | auditoria     | browser            | primeira etapa do checkout sem preencher ou submeter      |
| `run_transactional_components_test`  | auditoria     | browser            | componentes intermediários descobertos; máximo declarado  |

O catálogo em `src/protocol/action-primitives.ts`, os tipos discriminados e o JSON Schema formam três barreiras complementares: descoberta em runtime, segurança de tipos e rejeição do arquivo de entrada. Campos desconhecidos e nomes de ação fora do catálogo são inválidos.

As primitivas observacionais específicas originam `EvidenceRecord` e artefatos imutáveis por meio do coletor comportamental. A primitiva genérica `capture` declara a intenção do protocolo; cada tipo solicitado ainda precisa de uma ação ou coletor concreto correspondente. `run_axe` e `run_dom_rules` possuem persistência própria.

`safe` não significa que todo uso de uma primitiva seja inofensivo. Por exemplo, um `click` pode iniciar uma ação irreversível. `run_modal_focus_test` também ativa os seletores declarados de gatilho e fechamento, por isso aceita a mesma classificação de risco de uma interação e é bloqueada quando declarada `destructive`. A política que confere a declaração de risco e bloqueia ações destrutivas é uma etapa separada do roadmap.

## Evolução

Uma nova primitiva exige revisão de ameaça, tipo de domínio, tipo serializado, JSON Schema, entrada no catálogo, implementação explícita no runner e testes de aceitação e bloqueio. Não haverá primitiva genérica como `evaluate`, `javascript` ou `execute_script` no MVP.
