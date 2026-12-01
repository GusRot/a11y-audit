# A11y Audit

Plataforma de auditoria de acessibilidade para jornadas de e-commerce, com evidências rastreáveis e avaliação contextual opcional. O produto transforma um guia acadêmico em protocolos executáveis, coleta evidências observáveis e gera um backlog técnico priorizado. Ele não certifica conformidade WCAG.

## Registro e autoria

> **Software registrado no INPI.** Certificado de Registro de Programa de Computador, processo **BR512026009568-9**, publicado em 31/08/2026 (Lei 9.609/1998).
>
> **Versão registrada:** `v1.0.0`, commit `247ca395`. O histórico original e a tag registrada são preservados pelos autores. Este repositório público contém uma revisão posterior (`1.1.0`), sem dados de projetos de terceiros.

|             |                                                                                                                                                                                                                              |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Título**  | A11y Audit – Plataforma de Auditoria de Acessibilidade para Jornadas de E-commerce                                                                                                                                           |
| **Titular** | Universidade Federal do Rio Grande do Norte (UFRN)                                                                                                                                                                           |
| **Autores** | Gustavo Lira Rotta · Jean Mário Moreira de Lima                                                                                                                                                                              |
| **Origem**  | Dissertação de mestrado: [Inclusão digital em lojas virtuais: uma análise comparativa da acessibilidade em websites de comércio eletrônico no Brasil e EUA](https://repositorio.ufrn.br/handle/123456789/71138) (UFRN, 2026) |

O código está público para consulta e referência acadêmica. Nenhuma licença de uso, cópia ou redistribuição é concedida por este repositório; para outros usos, contate os autores.

## Estado atual

A versão atual é `1.1.0`, evolução do MVP `1.0.0` registrado no INPI. Os Marcos 1 a 15 estão implementados. O comando `run` abre Chromium isolado, executa jornadas seguras, combina regras automáticas, evidências comportamentais, emulação limitada de leitor de tela e avaliação contextual opcional, e gera backlog longitudinal rastreável em JSON, Markdown, HTML e SARIF. A integração OpenAI permanece desativada por padrão.

- [`docs/product-brief.md`](docs/product-brief.md): requisitos e invariantes do produto.
- [`docs/research-context.md`](docs/research-context.md): fundamentos, método, resultados e limitações da dissertação que origina o produto.
- [`docs/architecture-decisions.md`](docs/architecture-decisions.md): stack e limites adotados.
- [`docs/reference-projects.md`](docs/reference-projects.md): casos práticos autocontidos de auditorias anteriores.
- [`docs/development-conventions.md`](docs/development-conventions.md): convenções técnicas e Definition of Done.
- [`SECURITY.md`](SECURITY.md): versões suportadas, divulgação responsável e escopo de segurança.
- [`docs/run-command.md`](docs/run-command.md): interface e limites atuais do comando de execução.
- [`docs/browser-runner.md`](docs/browser-runner.md): primitivas e isolamento do navegador.
- [`docs/destination-policy.md`](docs/destination-policy.md): limites de origem e redirects.
- [`docs/state-waits.md`](docs/state-waits.md): esperas genéricas por estados observáveis.
- [`docs/journey-adapter.md`](docs/journey-adapter.md): configuração opcional de URLs e seletores da jornada.
- [`docs/run-manifest.md`](docs/run-manifest.md): conteúdo sanitizado e persistência atômica de `run.json`.
- [`docs/evidence-store.md`](docs/evidence-store.md): persistência imutável de evidências e artefatos.
- [`docs/environment-blocks.md`](docs/environment-blocks.md): estados externos que reduzem cobertura sem gerar findings.
- [`docs/sensitive-data-redaction.md`](docs/sensitive-data-redaction.md): sanitização obrigatória antes de persistência ou transmissão.
- [`docs/axe-integration.md`](docs/axe-integration.md): execução e preservação dos resultados brutos do axe-core.
- [`docs/dom-aria-rules.md`](docs/dom-aria-rules.md): catálogo fechado de verificações determinísticas complementares.
- [`docs/ownership-classification.md`](docs/ownership-classification.md): atribuição conservadora baseada em origem de iframe.
- [`docs/lighthouse-provider.md`](docs/lighthouse-provider.md): porta opcional e importação validada de metadados Lighthouse.
- [`docs/behavioral-evidence.md`](docs/behavioral-evidence.md): Focus Tracker e persistência das primeiras observações comportamentais.
- [`docs/operations.md`](docs/operations.md): instalação, operação, interpretação e troubleshooting.
- [`docs/test-observability.md`](docs/test-observability.md): diagnósticos persistentes de testes, timeouts, fases do navegador e artefatos de CI.
- [`docs/openai-operations.md`](docs/openai-operations.md): chave, modelos, custos, retenção, validação real, troubleshooting e desativação da IA.
- [`docs/finding-guidance.md`](docs/finding-guidance.md): geração escalável de textos acionáveis e separação entre backlog e bloqueios de cobertura.
- [`docs/executor-decomposition.md`](docs/executor-decomposition.md): decisão e sequência segura para reduzir os dois maiores executores.
- [`docs/virtual-screen-reader.md`](docs/virtual-screen-reader.md): motor virtual, injeção CSP-safe e limites de fidelidade.
- [`protocols/ecommerce-desktop.yaml`](protocols/ecommerce-desktop.yaml): protocolo canônico desktop.
- [`protocols/demo.yaml`](protocols/demo.yaml): protocolo da demonstração local reproduzível.

## Ambiente

Requer Node.js 22.19 ou superior. Para uma instalação reproduzível a partir do lockfile:

```bash
nvm use
npm ci
npm run install:browsers
cp .env.example .env
npm run check
npm run build
npm run verify:dist
npm run release:inspect
npm run demo
npm run dev -- --help
npm run dev -- run --url https://example.test --protocol protocols/ecommerce-desktop.yaml
npm run report:serve -- runs/<diretorio-do-run>
```

O download do Chromium é explícito para evitar uma instalação pesada e desnecessária durante o bootstrap.

## Integração contínua

O workflow de CI usa Node.js 22, instala o lockfile, roda verificações estáticas/testes, confirma o build e verifica o entry point compilado. Workflows separados executam CodeQL em pushes, pull requests e semanalmente. Os resultados de segurança são publicados na área de code scanning do GitHub; a publicação em repositório privado requer GitHub Advanced Security. Todas as actions usadas pelo projeto estão fixadas por commit imutável. Testes locais que controlam Chromium requerem `npm run install:browsers`.

## Estrutura

```text
src/{cli,protocol,browser,journey,audit,evidence,ai,findings,priority,report}
protocols/
tests/{unit,integration,fixtures}
runs/                         # gerado, ignorado pelo Git
docs/
```

## Próximo incremento recomendado

Ampliar a validação da versão `1.1.0` em sites autorizados, com amostras pré-definidas para medir recall e repetibilidade sem viés, e executar o pacote de verificação com tecnologia assistiva real. A decomposição incremental dos dois maiores executores permanece como dívida arquitetural documentada, sem bloquear o MVP consolidado ou seu depósito técnico.
