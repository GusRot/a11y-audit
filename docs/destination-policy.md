# Política de destino

Cada Browser Runner recebe uma URL autorizada e permite navegação somente dentro de sua origem (`scheme + host + port`). Paths, queries e fragments dentro da mesma origem são aceitos. Origens adicionais precisam ser declaradas explicitamente pela configuração do run.

A política bloqueia:

- URL relativa ou inválida;
- protocolos diferentes de HTTP(S);
- credenciais embutidas na URL;
- origem não autorizada;
- redirects ou navegações iniciadas por clique que saiam das origens permitidas.

A intenção é validada antes de `page.goto`. Além disso, a sessão CDP da página principal protege suas navegações e redirects, enquanto uma rota no contexto protege documentos de iframes e novas páginas, incluindo popups ainda sem frame associado. Requisições proibidas são abortadas antes do contato com o destino. A URL final também permanece sujeita à mesma política.

Um documento cross-origin solicitado por iframe passivo é abortado, mas não invalida sozinho a auditoria da página principal: o elemento permanece observável e sua cobertura é limitada explicitamente. Já uma navegação top-level ou popup que tente sair das origens autorizadas bloqueia a ação e o run. Essa distinção permite auditar páginas com embeds sem permitir que a jornada controlada escape da política.

Subrecursos externos — imagens, fontes, scripts e APIs de CDN — não são tratados como mudança de página e continuam disponíveis. Política de rede para subrecursos é uma preocupação separada; bloquear todos os terceiros impediria a renderização representativa de muitos e-commerces.

Mensagens públicas informam o motivo do bloqueio sem reproduzir a URL, query ou credenciais. A política é independente de plataforma de e-commerce.

`DestinationPolicy` decide sobre URLs; o guard interno em [`browser-destination-guard.ts`](../src/browser/browser-destination-guard.ts) aplica a interceptação e mantém o bloqueio observado. O runner conserva o ciclo de vida de contexto/CDP e os pontos de checagem das ações e screenshots.
