# Leitor de tela virtual

O Marco 10 usa `@guidepup/virtual-screen-reader` como motor JavaScript puro. Ele não inicia NVDA, VoiceOver ou outra tecnologia assistiva do sistema operacional e, portanto, serve para verificar semântica e fluxos reproduzíveis, não compatibilidade real com leitores de tela.

`VirtualScreenReaderEngine` resolve o bundle oficial de navegador, rejeita `import()`, URLs `blob:` e formatos de exportação desconhecidos, e substitui a exportação ESM final por um namespace privado em `globalThis`. O conteúdo resultante é entregue diretamente a `BrowserContext.addInitScript` antes da criação/navegação da página.

Essa estratégia não cria `<script type="module">`, não usa importação dinâmica e não depende de recurso externo. O teste de integração executa sob `Content-Security-Policy: script-src 'none'` para garantir que o motor continua disponível por injeção de automação mesmo em páginas com CSP estrita.

A API instala o motor no contexto, inicia sobre `document.body`, avança o cursor virtual, captura texto/logs falados e encerra a sessão. Ao iniciar, o motor registra um listener nativo de `focusin`: qualquer Tab dirigido pelo Playwright e pelos testadores existentes atualiza automaticamente o cursor e o log falado. Nenhuma chamada de sincronização é feita pelo `FocusTracker` ou após capturas individuais.

## Evidência de anúncio

`capture_screen_reader_announcement` habilita automaticamente o motor antes da primeira página do run e captura item atual, última frase, histórico de itens e histórico falado. A captura também materializa `readingOrder`: uma sequência ordenada com nome acessível, role reconhecida na frase virtual e anúncio de cada item efetivamente visitado pelo cursor durante a jornada. Ela deriva apenas dos logs do motor e não inicia uma varredura adicional da página.

O Evidence Store persiste esse payload JSON como `screen_reader_announcement`, com IDs de run, teste, página e sequência de ação. Roles que não pertençam ao vocabulário reconhecido permanecem `null`, preservando a frase original para análise sem inventar uma classificação.

## Ordem de leitura e foco

O runner mantém uma sequência limitada dos focos produzidos por `focus`, `press`, `press_repeatedly` e `run_keyboard_navigation_test`, reiniciada a cada navegação. Na captura, `focusOrderComparison` procura cada controle focado, em ordem, entre os itens efetivamente visitados pelo leitor virtual. Elementos estruturais extras na leitura são permitidos, pois não pertencem naturalmente à ordem de Tab.

Um controle ausente ou encontrado somente antes do item anterior aparece em `divergences` com `not_visited_or_out_of_order`. O resultado permanece dentro da evidência e não gera finding automático: diferenças entre navegação virtual e foco exigem interpretação contextual.

## Iframes cross-origin

Quando o documento interno de um iframe pertence a outra origem, a captura não tenta atravessar essa fronteira. Ela resolve somente um nome heurístico a partir do elemento `<iframe>` visível no DOM hospedeiro, nesta precedência: `aria-labelledby`, `aria-label`, `label`, `alt`, `title` e texto de fallback.

Cada entrada de `crossOriginIframes` registra seletor, origem do frame, nome ou `null`, `nameSource` e obrigatoriamente `resolution: heuristic`. A URL completa não é persistida e iframes same-origin não passam por essa heurística. O resultado não é apresentado como implementação integral do algoritmo ACCNAME nem como inspeção do conteúdo incorporado.

## Escopo determinístico inicial

Esta primeira versão limita conclusões automáticas relacionadas à leitura aos critérios 1.1.1, 1.3.1, 4.1.2 e 4.1.3. O catálogo DOM verifica nomes de conteúdo não textual, saltos na hierarquia de headings, landmarks repetidos sem rótulo e controles com role interativa sem nome. O observador comportamental cobre regiões vivas silenciosas e mudanças relevantes sem mecanismo de anúncio.

As regras usam apenas fatos DOM conservadores e respeitam os critérios declarados pelo teste no protocolo. Qualidade, clareza, concisão e adequação contextual do anúncio não são aprovadas automaticamente.

## Limitações e não certificação

O motor permanece desabilitado para protocolos que não solicitam essa primitiva. A evidência representa conformidade observável com semântica e comportamento de especificação no ambiente emulado. Ela não representa uma gravação nem comprova compatibilidade com NVDA, VoiceOver, JAWS ou outra tecnologia assistiva real.

A emulação não reproduz integralmente combinações de navegador, sistema operacional, configurações pessoais, modos de navegação, pronúncia ou estratégias de uso. Portanto, não substitui testes manuais com leitores de tela reais, avaliação especializada ou pesquisa com pessoas com deficiência, e não constitui certificação WCAG.

As fixtures `tests/fixtures/screen-reader/accessible.html` e `broken.html` mantêm regressões reproduzíveis para hierarquia de headings, nome de controle, anúncio de atualização dinâmica e evidência do cursor virtual.
