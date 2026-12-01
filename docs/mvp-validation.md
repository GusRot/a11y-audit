# Validação automatizada do MVP

Esta página resume o aceite interno já implementado. A validação em sites reais é uma atividade posterior e usa [`local-mvp-validation.md`](local-mvp-validation.md).

## Cobertura concluída

Fixtures e testes cobrem:

- axe, regras DOM/ARIA e findings com evidência;
- modal, teclado, foco visível, conteúdo dinâmico e componentes transacionais;
- jornada homepage → produto → carrinho → início do checkout;
- duas implementações de jornada e descoberta por múltiplas rotas;
- leitor de tela virtual e pacote para verificação manual com AT real;
- bloqueio de compra, pagamento, submissão, origem não autorizada e redirects;
- redaction, snapshots, relatórios JSON/Markdown/HTML/SARIF e acessibilidade do HTML;
- timeout, captcha, estoque, serviço indisponível e respostas inválidas da IA;
- projetos longitudinais, prioridade operacional e exportação do backlog.

## Limites

O sistema não certifica WCAG, não substitui usuários ou especialistas, não prova recall em toda a Web e não trata ausência de finding como aprovação. Bloqueios ambientais e cobertura incompleta permanecem explícitos.

## Comandos

```bash
npm run check
npm run build
npm run demo
```

Os testes que controlam Chromium exigem `npm run install:browsers`.
