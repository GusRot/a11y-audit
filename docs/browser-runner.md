# Browser Runner

O Browser Runner encapsula Playwright/Chromium e aceita somente `BrowserActionDefinition`. Protocolos não recebem acesso a `page.evaluate`, funções ou JavaScript arbitrário.

O dispatcher interno distribui o catálogo fechado entre handlers de navegação/interação, observação, auditoria e compra. Eles recebem capacidades tipadas, nunca o runner completo. Guardas internos de destino/rede e stop points são dependências obrigatórias. A fachada conserva recursos, estado de foco/produto, validação de risco e tradução de erros; o contrato de `BrowserRunnerError` continua compatível.

Comportamento inicial:

- inicia Chromium headless ou headed;
- cria um contexto novo por execução e configura viewport e timeouts;
- recusa downloads, mantém CSP/TLS estritos e bloqueia service workers;
- usa locale `en-US`, timezone UTC e cache HTTP desabilitado por padrão;
- aceita autenticação somente como `storage_state` em memória ou `none`;
- mantém `navigator.webdriver` inalterado por padrão;
- resolve navegação e valores de digitação por inputs já sanitizados da jornada;
- oferece navegação, foco, teclado, clique, preenchimento e esperas;
- limita `press_repeatedly` por `max` e exige avaliador explícito para `stopWhen`;
- captura elemento ativo, fragmento DOM, snapshot ARIA e screenshot em memória;
- observa mutações DOM/ARIA e regiões live dentro de uma janela explícita e limitada;
- executa axe-core no estado atual com tags, regras e exclusões declaradas;
- executa o catálogo interno de regras DOM/ARIA sem código vindo do protocolo;
- bloqueia novamente qualquer ação com risco diferente de `safe`;
- encerra página, contexto e browser de forma idempotente.

O runner executa JavaScript apenas em implementações internas revisadas, como a leitura delimitada de `document.activeElement`. Nenhum código do YAML é avaliado.

`run_axe` e `run_dom_rules` devolvem resultados completos ao executor, que os preserva como evidência antes de qualquer interpretação. `capture_focus`, `capture_dom`, `capture_accessibility_tree`, `take_screenshot`, `capture_dom_changes` e a sequência produzida por `press_repeatedly` também são persistidos pelo coletor comportamental. A ação genérica `capture` continua declarando os tipos desejados, mas não produz observação sem uma primitiva de captura correspondente.

Seletores explícitos continuam sendo dados do protocolo/adaptador. O runner tenta landmarks semânticos antes desse fallback, aplica restrição de origem e redirects e aceita apenas condições de jornada de um avaliador fechado; nenhum JavaScript ou seletor pode ser inventado pelo YAML.

Cookies, localStorage e estado de autenticação pertencem somente ao contexto que os recebeu. Encerrar o runner descarta contexto e estado. O runner não lê nem grava arquivos de autenticação; carregamento seguro de credenciais será responsabilidade da camada de configuração.

## Suppression opcional de `navigator.webdriver`

`BrowserRunnerOptions.suppressWebdriver` remove a propriedade `webdriver` do protótipo de `Navigator` antes de qualquer script da página quando recebe explicitamente `true`. A opção existe para auditorias autorizadas em destinos cujo anti-bot bloqueia automação conhecida; o padrão permanece `false`/ausente, preservando o comportamento observável do Chromium automatizado.

Essa suppression é uma compatibilidade limitada, não uma promessa de navegador indetectável. Ela não altera user agent, argumentos de inicialização nem outros sinais de automação. Também não concede autorização para contornar controles de acesso ou termos do destino.

A opção atua somente na criação do contexto. Política de destino, bloqueio de ações com risco diferente de `safe` e stop points obrigatórios continuam sendo avaliados nos mesmos caminhos, independentemente dela.

## Confiança restrita em certificado local

Ambientes locais podem usar uma autoridade certificadora privada que o Chromium do Playwright não reconhece. A opção `trustedCertificateSpki` aceita um único digest SHA-256 SPKI em base64 e o entrega ao Chromium por `--ignore-certificate-errors-spki-list`. Somente o certificado cuja chave pública corresponde ao pin recebe a exceção; `ignoreHTTPSErrors` permanece desabilitado e outros certificados inválidos continuam bloqueados.

Na CLI, use `--trusted-certificate-spki <sha256-base64>`. O valor precisa ser o digest canônico de 32 bytes e não é persistido; o manifesto registra apenas `trusted_certificate_spki_count` como `0` ou `1`. Essa opção deve ser usada apenas para certificados conhecidos em ambientes autorizados, nunca para contornar um erro TLS desconhecido em produção.

## Descoberta autônoma da jornada

A jornada de compra usa uma resolução em camadas: override do adapter, semântica HTML/ARIA, dados e estrutura observáveis e, por último, um provedor opcional de decisão. Cada candidato registra estratégia, sinais e confiança. Uma decisão só é aceita quando aponta para um candidato previamente descoberto na mesma origem.

O provedor de IA não recebe autoridade para inventar seletores, URLs ou ações. Ele pode apenas escolher um identificador da lista segura apresentada pelo motor. A política de destino e os stop points `place_order`, `confirm_purchase` e `submit_payment` continuam sendo aplicados depois da decisão e não podem ser substituídos pelo adapter ou pela IA.

O protocolo `protocols/ecommerce-full-flow.yaml` demonstra a jornada segura: audita a homepage, descobre um produto, seleciona variantes nativas ou ARIA, confirma a inclusão, navega ao carrinho por um destino semântico verificado e alcança somente o primeiro passo do checkout.

### Cobertura por múltiplas rotas

`runMultipleRouteJourney` delega a [`multiple-route-orchestrator.ts`](../src/browser/multiple-route-orchestrator.ts). O planner seleciona um probe direto `homepage → PDP` e uma rota longa completa `homepage → pesquisa/categoria → PLP → PDP → carrinho → checkout_start`, priorizando estados distintos, confiança e menor repetição.

Descoberta e cada cenário recebem runners novos a partir do baseline configurado, incluindo autenticação original; mutações do pai ou de outro cenário não são copiadas. Dentro da rota, produto, carrinho e checkout compartilham a sessão. Todos os runners temporários fecham em `finally`; falha de ação no probe direto não impede a rota longa.

A busca usa query explícita ou o nome do primeiro produto direto descoberto. O runner conserva submissão, espera e checagem de destino. Antes de registrar `product_listing`, o observador read-only exige links de produtos visíveis em contexto de listagem no conteúdo principal; URL ou nome da categoria não bastam. Compara um fingerprint com o baseline da homepage e aguarda resultados dinâmicos por até 2 s, limitado pelo timeout configurado. Navegação, conteúdo periférico, recomendações de PDP e cartões ocultos não comprovam cobertura.

A transição registra a quantidade amostrada de links únicos. Sem confirmação ou mudança de conteúdo, registra `product_listing_not_observed` ou `product_listing_unchanged` e encerra a rota antes de selecionar produtos. É uma heurística conservadora: listagens vazias, produtos apenas em iframe/shadow DOM e estruturas não reconhecidas permanecem sem cobertura verificada; isso não constitui finding de acessibilidade. Fingerprints ficam somente em memória; valores de formulário não entram na comparação.

Para calcular o pin de um certificado PEM:

```bash
openssl x509 -in certificate.pem -pubkey -noout \
  | openssl pkey -pubin -outform DER \
  | openssl dgst -sha256 -binary \
  | base64 -w0
```
