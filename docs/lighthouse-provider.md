# Provider opcional do Lighthouse

Lighthouse é complementar no MVP. Seu score e suas auditorias são metadados de cobertura; não geram finding, aprovação, certificação ou alteração de prioridade.

O núcleo define `LighthouseProvider`, que recebe somente URL, modo `snapshot` e categoria `accessibility`. O provider local oficial usa o Chromium já instalado pelo Playwright e executa somente a categoria de acessibilidade. Ele continua desabilitado por padrão; sem ativação explícita, nenhum segundo navegador é iniciado e o manifesto permanece `not_configured`.

## Importação

O importador aceita um LHR como dado não confiável e valida versão, timestamp, URLs HTTP(S), score entre 0 e 1, referências da categoria de acessibilidade e auditorias correspondentes. Somente os campos abaixo entram nos metadados normalizados:

- versão e horário do Lighthouse;
- URL solicitada e URL final;
- score de acessibilidade, inclusive `null`;
- ID, título, score e modo de exibição das auditorias referenciadas.

O LHR integral é preservado como artefato `.lighthouse.json` e passa pelo Evidence Store, incluindo redação de URLs, PII e segredos. A evidência registra provider e versão. Quando existe evidência Lighthouse no run, o manifesto marca o instrumento como `used`; sem provider, permanece `not_configured`.

## Seleção de estados

Quando habilitada, a CLI sempre coleta a homepage e pode coletar uma URL canônica, observada no próprio run, para `product_listing` e `product_detail`. A seleção exige teste concluído, URL HTTP(S) e mesma origem do alvo. Fragmentos não criam estados duplicados.

`cart` e `checkout_start` são registrados como excluídos da navegação independente porque dependem de cookies, storage e ações anteriores. Eles não recebem score de uma sessão vazia. Captura Lighthouse do estado transacional corrente exigirá uma integração de sessão dedicada.

## Limites operacionais

O provider fake continua provando contrato, validação e persistência sem navegador adicional. O provider local foi comprovado em integração com um LHR real, mas ainda não equivale automaticamente a estados dependentes da sessão principal. Carrinho e checkout só poderão ser atribuídos ao Lighthouse quando forem capturados no próprio estado, sem reabrir a URL em uma sessão vazia. Resultados de PageSpeed Insights não são usados como substitutos silenciosos.

A versão 12.6.1 é usada enquanto o runtime do projeto está em Node 22.16; Lighthouse 13 exige Node 22.19 ou superior. O grafo 12.x possui alertas transitivos ligados ao Puppeteer e à extração/download de navegadores. O provider não usa esse download — aponta diretamente para o Chromium do Playwright —, mas o alerta de supply chain permanece registrado até a atualização do runtime permitir a linha corrigida.
