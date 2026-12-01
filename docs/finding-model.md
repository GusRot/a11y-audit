# Modelo de finding

Um finding é uma conclusão rastreável sobre uma barreira, bloqueio ou condição observada durante a auditoria. Ele não representa certificação WCAG nem uma pontuação geral do site. O contrato público inicial usa `schema_version: 0.1`.

## Dimensões independentes

- `scientific_provenance` agrupa versão do guia, categoria, prioridade empírica e critérios WCAG;
- `technical_impact` representa a consequência técnica local;
- `journey_impact` representa o efeito sobre a jornada auditada;
- `final_priority` é a prioridade operacional calculada posteriormente pelo Priority Engine;
- `confidence` varia de `0` a `1` e mede confiança na conclusão, não severidade.

Esses campos científicos não contêm severidade local. Uma categoria de prioridade empírica média pode gerar finding crítico quando bloqueia a jornada. Baixa confiança deve encaminhar o resultado para revisão, sem reduzir automaticamente seu impacto potencial.

## Rastreabilidade mínima

Todo finding registra página e estado da jornada, componente, descrição, resultado esperado e observado, passos ordenados de reprodução, WCAG, detectores, ownership e pelo menos um ID de evidência. O orquestrador verifica se os IDs referenciados existem no mesmo run.

`assertStructuredReproduction` aplica as invariantes que não cabem apenas no schema: a URL deve ser HTTP(S) absoluta, o estado inicial e os resultados precisam conter texto, e as ações devem formar uma sequência contígua iniciada em 1. Evidências são obrigatórias e não podem se repetir. Tanto parsing quanto serialização executam essa validação, portanto producers internos e consumidores externos recebem o mesmo contrato.

`occurrences` é opcional para manter compatibilidade com produtores que observam uma única condição. Quando presente, preserva cada nó afetado com selector, HTML, impacto local, resumo da falha, página e evidências próprias. O componente continua sendo a referência principal, não um substituto para a lista completa de ocorrências.

Quando findings automáticos equivalentes são agrupados, `source_finding_ids` registra a linhagem completa do ID canônico. Evidências do finding e das ocorrências permanecem disponíveis; deduplicação nunca significa descartar os locais em que a barreira foi observada.

`groupFindingsByCause` usa uma assinatura conservadora para regras automáticas: identificador da regra, tipo/nome/versão do detector, proveniência científica e ownership precisam coincidir. Isso permite consolidar a mesma causa detectada por axe ou por regra DOM em páginas diferentes sem agrupar findings comportamentais por semelhança textual. O alias histórico `deduplicateFindings` permanece disponível.

Na consolidação, o primeiro ID continua canônico; `sourceFindingIds`, evidências e ocorrências são unidos sem repetição. O maior impacto técnico, impacto de jornada e prioridade são preservados, impedindo que o agrupamento esconda a ocorrência mais grave.

Os status iniciais são:

- `confirmed_automated`;
- `confirmed_behavioral`;
- `ai_supported`;
- `requires_human_review`;
- `environment_blocked`;
- `out_of_scope`;
- `not_reproduced`.

Não existe status `passed`: ausência de finding não prova conformidade e ausência de evidência nunca deve produzir aprovação.

`deriveFindingStatus` centraliza a classificação. Uma conclusão confirmada exige informar se a evidência é automática, comportamental ou assistida por IA; as demais disposições mapeiam diretamente para revisão humana, bloqueio ambiental, fora de escopo ou não reproduzido. `isConfirmedFindingStatus` separa conclusões de estados de workflow, e `findingStatusRequiresHumanReview` evita que consumidores mantenham listas próprias.

- `confirmed_automated`: regra automática determinística confirmou a falha;
- `confirmed_behavioral`: comportamento observável confirmou a falha;
- `ai_supported`: interpretação contextual com evidência e confiança suficientes;
- `requires_human_review`: evidência ou confiança insuficiente para confirmação;
- `environment_blocked`: o ambiente impediu a conclusão do teste;
- `out_of_scope`: a condição observada não pertence ao escopo declarado;
- `not_reproduced`: a tentativa controlada não reproduziu a condição.

## Detecção e ownership

Detectores registram tipo, nome e versão opcional. Os tipos reconhecidos são axe, regra determinística, IA e revisão humana. Uma conclusão pode registrar mais de um detector.

Ownership distingue `first_party`, `third_party` e `unknown`. Terceiros continuam no relatório; a classificação indica responsabilidade provável, não permissão para ignorar impacto. A automação só atribui ownership quando a origem efetivamente carregada de um iframe sustenta a decisão; o documento principal permanece desconhecido.

## Recomendações técnicas

`createTechnicalRecommendation` oferece orientação por categoria em dois campos: abordagem de implementação e forma de verificação. O modelo não possui campo para código ou patch específico, portanto a automação explica o tipo de correção sem presumir framework, arquitetura ou arquivos do produto auditado.

`formatTechnicalRecommendation` converte a orientação estruturada para o campo textual do contrato público. Uma referência HTTP(S) pode ser preservada — por exemplo, a documentação de uma regra axe — sem transformar a recomendação em edição automática.

## Limites desta etapa

O schema valida estrutura, vocabulários, confiança, WCAG e presença de evidência. O Priority Engine calcula severidade e revisão por confiança, enquanto o orquestrador confirma a existência das evidências. A correspondência semântica entre detector e status continua na camada produtora, pois uma regra determinística pode sustentar tanto uma conclusão automática quanto um teste comportamental.
