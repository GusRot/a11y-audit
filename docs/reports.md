# Relatórios

## `report.json`

`report.json` é a fonte de verdade versionada do relatório. A versão inicial contém o manifesto completo da execução e as representações públicas de todas as evidências e findings. O schema referencia diretamente os contratos de manifesto, evidência e finding, evitando versões paralelas dos mesmos dados.

`createJsonReport` valida identidade do run, contagens e referências de evidência antes de validar o documento completo. `persistJsonReport` grava de forma atômica, com permissão `0600`, no mesmo diretório de saída da execução. Nenhum conteúdo bruto adicional é introduzido: redação e serialização continuam sob responsabilidade dos contratos de evidência e finding.

O campo `summary` lista as páginas e estados observados, detalha resultados de testes e bloqueios por motivo e mantém contagens completas por prioridade, status e categoria. Todos os vocabulários aparecem mesmo quando a contagem é zero, facilitando comparação entre runs. Markdown e HTML renderizam esse mesmo resumo, sem recalcular números independentemente.

O campo `coverage` distingue testes executados e não executados, findings inconclusivos, regras e alvos explicitamente excluídos, áreas fora de escopo e stop points da jornada. Limitações metodológicas fixas declaram que o resultado cobre somente o run observado, não substitui testes com pessoas com deficiência ou especialistas, não constitui certificação WCAG e não pode ser generalizado além do alvo, viewport, configuração e momento registrados. Exclusões configuráveis precisam ser fornecidas pelo chamador; o gerador não presume regras ou áreas ausentes.

## `report.md`

`createMarkdownReport` deriva o backlog exclusivamente do `report.json` validado. Findings são agrupados em `critical`, `high`, `medium` e `low`; cada item apresenta status, categoria, WCAG, página, componente, confiança, descrição, reprodução, esperado, observado, recomendação e links relativos para o registro de evidência e seus artefatos.

Texto proveniente da página é escapado e normalizado para não injetar títulos, listas ou HTML no documento. Um relatório sem findings declara explicitamente que isso não certifica acessibilidade. `persistMarkdownReport` grava `report.md` de forma atômica com permissão `0600`.

## `report.html`

`createHtmlReport` produz uma página estática sem JavaScript, também derivada do `report.json`. Ela oferece skip link, landmarks, navegação por prioridade, hierarquia de títulos, listas de reprodução e foco visível. O layout respeita o esquema de cores do sistema e permanece legível sem CSS.

Cada finding apresenta suas evidências em acordeões nativos `<details>/<summary>`, operáveis por teclado e sem JavaScript. Ao expandir, o leitor encontra fonte, captura, teste, página, ação, estado de redação, artefatos com hash/tamanho e dados inline formatados. O registro JSON bruto e cada artefato continuam disponíveis por link.

Screenshots já vinculadas à evidência aparecem diretamente na issue, com legenda e acesso à imagem completa. Capturas de foco distinguem antes/depois; ausência de screenshot é explícita.

`Affected elements` lista cada ocorrência com página, estado, seletor, falha, HTML e evidência. Com `screenshot_policy: on_failure` ou `always`, axe/DOM capturam um elemento representativo por regra/estado, até oito por ação. Capturas são recortadas, mascaram controles de formulário e mantêm hash/tamanho; alvos indisponíveis e frames aninhados podem não produzir imagem.

## Score automatizado

`summary.accessibility_score` (política `0.1`) usa `100 × passed / (passed + failed)` sobre resultados axe, uma vez por regra/estado. Repetições preservam a pior classificação. Checks incompletos/inaplicáveis e verificações DOM, comportamentais ou manuais ficam fora do denominador. Sem resultados conclusivos, o valor é `null`. HTML/Markdown mostram fórmula, contagens e conclusão do protocolo separadamente; conclusão de testes não representa cobertura WCAG. O indicador não equivale ao score ponderado do Lighthouse nem à conformidade do site. Relatórios antigos sem metadados permanecem legíveis e sem score presumido.

No HTML, `View scores by page` expande uma tabela por URL, etapa da jornada e estado, com score e contagens axe pela mesma política. Estados sem resultados conclusivos mostram `Not available`; páginas não observadas não são presumidas. O score geral permanece baseado no conjunto de checks, não na média dos scores por página. O detalhamento deriva das evidências existentes, sem mudar o contrato JSON.

Todo texto e atributo variável é escapado antes da interpolação. Evidências e artefatos usam links relativos, enquanto a URL auditada permanece identificada como link externo. `persistHtmlReport` grava `report.html` atomicamente com permissão `0600`.

## `report.sarif`

`createSarifReport` projeta os findings do `report.json` validado para SARIF 2.1.0. Cada finding vira um resultado e uma regra com o mesmo ID; o ID também é usado como fingerprint parcial estável. URL, componente, descrição, esperado, observado, recomendação, status, prioridades, impactos, confiança, WCAG, evidências, ownership e detectores vêm diretamente do finding serializado.

A adaptação de vocabulário é determinística: `critical`/`high` viram nível `error`, `medium` vira `warning` e `low` vira `note`; findings confirmados ou apoiados por IA usam `fail`, revisão humana e bloqueio ambiental usam `review`, e itens fora de escopo ou não reproduzidos usam `notApplicable`. Esses valores servem à interoperabilidade SARIF e não alteram o status original, que continua preservado em `properties`.

Ocorrências agregadas produzem localizações separadas. Sem ocorrências, a localização usa a página e o seletor ou nome do componente principal. O formato não tenta inventar arquivo-fonte ou número de linha para uma observação feita no DOM de um site remoto. `persistSarifReport` grava `report.sarif` atomicamente com permissão `0600`.

## Pacote de verificação com tecnologia assistiva real

Cada run também gera `manual-at-verification.json` e `manual-at-verification.md`. O pacote seleciona estados com `screen_reader_announcement` ou `accessibility_tree` e findings `requires_human_review` ainda não cobertos por esses estados.

Cada caso contém estado inicial, comandos delimitados para NVDA ou leitor equivalente, resultado esperado, IDs de finding/evidência de origem e um formulário vazio para registrar avaliador, versões, anúncios exatos, resultado e paths de evidência manual. O status inicial da geração é sempre `not_executed`: o software prepara o roteiro, mas nunca afirma ter executado uma tecnologia assistiva real.

## Integração com a CLI

O comando `run` anuncia preparação, execução e geração dos relatórios. Depois persiste `run.json`, `report.json`, `report.md`, `report.html` e `report.sarif`, inclusive quando o run termina com falha controlada. A saída final mostra contagens das quatro prioridades e os caminhos de todos os arquivos; URLs e caminhos passam novamente pela redação antes de serem exibidos.

Os testes de estabilidade exercitam o schema JSON e mantêm um snapshot estrutural das chaves públicas, seções Markdown, landmarks HTML e projeção SARIF. O pipeline de integração abre os quatro relatórios produzidos, confirmando que a entrega não existe apenas nos renderers unitários.
