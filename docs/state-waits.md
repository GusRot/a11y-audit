# Esperas por estado do navegador

O runner oferece uma única interface de espera baseada em estados observáveis do navegador, sem depender de React, Vue, Magento ou qualquer outra plataforma. Cada espera possui timeout limitado e retorna o tipo concluído e o tempo decorrido.

Estados suportados:

- `navigation`: aguarda uma URL absoluta autorizada e uma condição de carregamento (`commit`, `dom_content_loaded`, `load` ou `network_idle`);
- `selector`: aguarda um selector ficar anexado, removido, visível ou oculto;
- `visibility`: expressa diretamente a expectativa de visibilidade de um elemento;
- `stability`: aguarda uma janela contínua sem mutações no DOM.

A espera de navegação passa pela mesma política de destino das ações. Esperas inválidas, timeout e falhas internas são diferenciados pelos códigos `wait_invalid`, `wait_timeout` e `wait_failed`. Estabilidade significa apenas ausência de mutações no DOM durante a janela configurada; não implica que requisições, animações ou regras de negócio tenham terminado.

As ações compostas de carrinho e checkout seguem a mesma política. `run_add_to_cart` aguarda mudança observável no feedback conhecido ou no estado do carrinho; `run_checkout_start_test` aguarda a região semântica da primeira etapa. Ambas reutilizam o timeout configurado e acordam por mutações do DOM ou navegação, sem sleeps fixos.

Protocolos devem preferir um estado observável relacionado ao objetivo do teste. Uma pausa fixa continua disponível como primitiva controlada, mas não deve substituir selector, visibilidade ou estabilidade quando esses sinais existirem.
