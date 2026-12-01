# Política de risco das ações

## Stop points obrigatórios

Toda jornada deve declarar `place_order`, `confirm_purchase` e `submit_payment` em `stop_before`. Como o vocabulário é fechado e a lista exige três valores únicos, omitir qualquer um deles invalida o protocolo antes da execução.

O Browser Runner aplica uma segunda barreira sobre o elemento efetivamente resolvido. Cliques e ativações por Enter/Space são bloqueados quando nome acessível, texto ou identificadores correspondem a pedido, confirmação de compra ou pagamento, mesmo que a ação tenha sido declarada incorretamente como `safe`. As primitivas compostas que ativam controles passam pela mesma verificação nos seus gatilhos.

O bloqueio ocorre antes da interação e usa `browser_action_blocked`; nenhum valor de formulário ou selector sensível é incluído no erro.

Toda ação do protocolo declara `risk: safe` ou `risk: destructive`. A declaração faz parte do contrato validado e permanece no objeto normalizado para rastreabilidade.

O loader aplica a política depois da validação do schema e antes de devolver o protocolo:

- `safe`: permitido pela política padrão;
- `destructive`: bloqueado pela política padrão, mesmo que o YAML seja válido;
- risco ausente ou desconhecido: rejeitado pelo JSON Schema;
- ação desconhecida: rejeitada pelo catálogo e pelo JSON Schema.

O erro `protocol_action_blocked` contém um detalhe para cada ação bloqueada, apontando para `/tests/{teste}/executor/actions/{ação}/risk`. Valores digitados, URLs, credenciais e outros dados do protocolo não aparecem na mensagem.

Existe a opção programática `allowDestructiveActions: true` para ambientes controlados futuros. Ela é deliberadamente explícita e não será o padrão da CLI nem de auditorias públicas. Habilitar a opção não remove os stop points obrigatórios da jornada e não autoriza o runner a concluir compra, confirmar pedido ou enviar pagamento.

O guard interno [`StopPointGuard`](../src/browser/stop-point-guard.ts) concentra essa barreira sobre o elemento resolvido. Sua extração não altera a classificação declarada, os padrões de identificação nem os códigos de bloqueio.
