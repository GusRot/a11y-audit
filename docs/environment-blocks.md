# Bloqueios de ambiente

Condições externas que impedem um teste não são falhas de acessibilidade. O executor representa essas condições como `environment_blocked`, usando um vocabulário fechado:

- `timeout`;
- `captcha`;
- `inventory_unavailable`;
- `authentication_required`;
- `external_service_unavailable`;
- `focus_visible_unsupported`.

Timeouts reconhecidos do Playwright e da camada de espera são classificados automaticamente. O Browser Runner também reconhece um catálogo conservador de sinais semânticos: iframe/controle de CAPTCHA, formulário visível de autenticação com senha, CTA de adicionar desabilitado acompanhado de mensagem de estoque e `alert` de indisponibilidade do serviço. Não são usadas classes específicas de plataforma.

Quando o protocolo solicita teste de foco visível, o startup cria um botão efêmero em `about:blank`, envia o mesmo Tab sintético usado durante a auditoria e verifica foco real e `:focus-visible`. O botão é removido imediatamente. Se qualquer sinal falhar, os testes dependentes são marcados como `focus_visible_unsupported`; nenhum finding é criado a partir de screenshots cuja modalidade de foco não foi validada.

Adapters ainda podem produzir `EnvironmentBlockedError` quando possuem evidência mais precisa. A detecção ocorre depois de cada ação controlada; quando encontra um bloqueio, interrompe somente aquele teste e preserva a causa fechada no manifesto.

Um teste bloqueado registra início, fim e motivo, sem criar finding. O orquestrador continua testes independentes e encerra o run como `completed_with_blocks`; a CLI mantém exit code `0`, pois o manifesto ainda é um resultado utilizável. Falhas de segurança continuam separadas e encerram o run com código `3`; falhas inesperadas continuam `failed`.

O `run.json` preserva cada bloqueio e sua contagem própria. Relatórios futuros deverão apresentar cobertura reduzida e a causa operacional, nunca converter ausência de execução em `pass` ou violação WCAG.
