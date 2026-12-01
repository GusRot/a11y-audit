# Orquestrador de auditoria

O orquestrador coordena uma execução sem conhecer Playwright, filesystem ou ferramentas de auditoria. Ele recebe protocolo e URL já validados e chama uma porta `AuditTestExecutor` para cada teste, na ordem declarada.

Responsabilidades atuais:

- gerar ID opaco e timestamps de início/fim do run;
- executar cada teste uma única vez e em ordem;
- fornecer run, URL, protocolo, teste e sequência ao executor;
- agregar evidências e findings devolvidos;
- confirmar que evidências pertencem ao run/teste correto;
- rejeitar IDs duplicados e findings com evidência desconhecida;
- interromper após falha, marcar testes restantes como `skipped` e fechar o run;
- não expor mensagem interna de exceções inesperadas no resultado público.

Estados do run são `completed`, `completed_with_blocks` e `failed`. Estados de teste são `completed`, `environment_blocked`, `failed` e `skipped`. Bloqueios ambientais explícitos não interrompem testes independentes nem geram findings; erros inesperados e bloqueios de segurança conservam seus fluxos próprios.

O `BrowserAuditTestExecutor` conecta cada ação do protocolo ao Browser Runner compartilhado pela execução. O serviço `executePreparedBrowserAudit` abre o contexto configurado pela CLI, chama o orquestrador e fecha o navegador em `finally`, inclusive quando uma ação falha.

O executor transforma resultados de `run_axe` e `run_dom_rules` em evidências persistidas pelo Evidence Store e findings automáticos rastreáveis. O orquestrador valida referências, agrega e deduplica os findings antes de a CLI persistir `run.json`. As demais primitivas ainda não possuem coletores completos; relatórios pertencem às próximas etapas.
