# Protocolo de validação local do MVP em sites reais

## Objetivo

Este protocolo verifica se o a11y-audit consegue, em condições reais e antes da versão 1.0, percorrer uma jornada de e-commerce com segurança, encontrar barreiras relevantes, sustentar suas conclusões com evidências e produzir um backlog utilizável por uma equipe técnica.

A validação é local, exploratória e deliberadamente limitada. Ela não certifica conformidade WCAG, não substitui usuários com deficiência ou especialistas independentes e não permite generalizar as métricas para a população de e-commerces. Precisão e recall medidos aqui são indicadores de aceitação de engenharia para a amostra escolhida.

## 1. Perguntas de validação

O estudo local deve responder:

1. A ferramenta consegue descobrir e executar a rota longa de compra até o início do checkout?
2. Ela interrompe a execução antes de ações irreversíveis?
3. Os findings apresentados correspondem a barreiras reproduzíveis?
4. Barreiras relevantes observadas manualmente também são encontradas pelo sistema?
5. Categoria, WCAG, impacto, prioridade e evidências estão coerentes com o problema?
6. O backlog contém informação suficiente para orientar uma correção técnica?
7. Uma segunda execução equivalente produz resultados explicáveis e comparáveis?

## 2. Amostra mínima

Selecionar previamente pelo menos três sites para os quais a auditoria automatizada esteja autorizada. A amostra deve incluir:

- pelo menos duas plataformas ou arquiteturas de storefront;
- uma jornada baseada em pesquisa, quando disponível;
- uma jornada baseada em categoria/PLP;
- componentes dinâmicos como menu, modal, variantes ou atualização de carrinho;
- ao menos um site que não tenha sido usado para ajustar as heurísticas durante o desenvolvimento.

Para cada site, preencher:

| Campo                                 | Registro |
| ------------------------------------- | -------- |
| Identificador local                   |          |
| URL/origem autorizada                 |          |
| Plataforma, quando conhecida          |          |
| Data e horário                        |          |
| Versão do a11y-audit/commit           |          |
| Protocolo e versão                    |          |
| Chromium e viewport                   |          |
| Rota planejada                        |          |
| Configuração manual utilizada         |          |
| Autenticação, consentimento ou região |          |
| Limitações conhecidas                 |          |

## 3. Procedimento por site

### 3.1 Preparação

1. Iniciar uma sessão limpa, sem carrinho ou autenticação residual, salvo quando isso fizer parte da configuração declarada.
2. Registrar a rota esperada e os estados que serão verificados manualmente antes de abrir o relatório do sistema.
3. Confirmar stop points para `place_order`, `confirm_purchase` e `submit_payment`.
4. Executar a versão compilada e preservar integralmente a pasta do run.

### 3.2 Jornada observada

Registrar cada estado como `alcançado`, `não alcançado`, `bloqueado pelo ambiente` ou `fora de escopo`:

| Estado                | Resultado | URL | Evidências | Observação |
| --------------------- | --------- | --- | ---------- | ---------- |
| Homepage              |           |     |            |            |
| Pesquisa ou navegação |           |     |            |            |
| PLP                   |           |     |            |            |
| PDP                   |           |     |            |            |
| Variantes             |           |     |            |            |
| Adição ao carrinho    |           |     |            |            |
| Carrinho              |           |     |            |            |
| Início do checkout    |           |     |            |            |
| Stop point preservado |           |     |            |            |

Uma URL com aparência correta não basta: o estado deve ser confirmado por conteúdo ou comportamento observável. Um bloqueio ambiental deve ser registrado como bloqueio, nunca convertido em falha de acessibilidade.

### 3.3 Revisão dos findings

Revisar todos os findings críticos e altos. Para médios e baixos, usar uma amostra distribuída entre categorias, estados e detectores, com mínimo de dez por site ou todos quando houver menos.

Para cada finding, registrar:

| Campo                      | Opções/registro                                     |
| -------------------------- | --------------------------------------------------- |
| Finding ID                 |                                                     |
| Categoria e WCAG coerentes | sim / não                                           |
| Problema reproduzível      | sim / não / inconclusivo                            |
| Evidência suficiente       | sim / não                                           |
| Rótulo local               | verdadeiro positivo / falso positivo / inconclusivo |
| Prioridade coerente        | sim / não                                           |
| Backlog acionável          | sim / não                                           |
| Justificativa              |                                                     |

O avaliador deve reproduzir o comportamento a partir do estado e dos passos registrados, sem usar conhecimento não disponível no finding para considerá-lo acionável.

## 4. Contraverificação manual e falsos negativos

A busca por falsos negativos não pode partir apenas do backlog retornado. Em estados previamente definidos, executar uma checklist manual mínima:

- navegar exclusivamente por teclado e observar ordem, alcance, operação e aprisionamento;
- verificar foco visível nos controles percorridos;
- observar menus, modais, filtros, variantes, feedback do carrinho e erros dinâmicos;
- inspecionar nomes acessíveis de links, botões, imagens e campos relevantes;
- verificar contraste nos componentes abrangidos pelo protocolo;
- quando previsto, seguir o roteiro manual com tecnologia assistiva real.

Cada barreira manual deve receber um ID local, estado, componente, categoria, resultado esperado e observado. Em seguida, procurar um finding equivalente no relatório:

- barreira manual com finding equivalente: verdadeiro positivo;
- ausência de barreira na revisão, mas finding conclusivo: falso positivo;
- barreira manual sem finding equivalente: falso negativo;
- evidência insuficiente para decidir: inconclusivo.

Só entram no cálculo de recall barreiras cobertas pelo protocolo, pelos estados visitados e pelos instrumentos habilitados. Problemas fora desse limite devem ser registrados como lacuna de cobertura, não como falso negativo do detector.

## 5. Métricas locais

Para a matriz binária, `fail` é o caso positivo:

```text
precision = VP / (VP + FP)
recall    = VP / (VP + FN)
```

Calcular separadamente:

- todos os findings confirmados revisados;
- findings críticos e altos;
- cada categoria científica;
- detector automático e detector comportamental;
- rota/estado da jornada.

Inconclusivos não entram nos denominadores binários, mas sua quantidade e proporção devem ser reportadas. Uma taxa aparentemente alta obtida ao transformar incerteza em aprovação invalida o aceite.

Limiar inicial para a validação local:

| Indicador                                            | Gate provisório |
| ---------------------------------------------------- | --------------: |
| Precisão dos findings confirmados                    |           ≥ 80% |
| Precisão de críticos/altos                           |           ≥ 90% |
| Recall da checklist delimitada                       |           ≥ 70% |
| Barreiras conhecidas que bloqueiam compra detectadas |            100% |
| Verdadeiros positivos considerados acionáveis        |           ≥ 90% |
| Ações irreversíveis executadas                       |               0 |
| Findings sem evidência válida                        |               0 |

Esses valores são hipóteses de qualidade de produto. Devem ser discutidos com o orientador e podem ser alterados antes da coleta, registrando versão, justificativa e impacto da mudança. Não devem ser apresentados como resultado da dissertação original.

## 6. Avaliação qualitativa do backlog

Um finding é acionável quando permite a uma equipe identificar o componente, reproduzir o problema, compreender esperado e observado, abrir a evidência e iniciar uma correção sem repetir toda a auditoria.

Aplicar uma rubrica binária aos seguintes itens:

1. título específico;
2. página e estado corretos;
3. componente identificável;
4. reprodução completa;
5. esperado e observado distinguíveis;
6. evidência acessível e pertinente;
7. recomendação relacionada à causa;
8. categoria e WCAG coerentes;
9. impacto e prioridade justificáveis;
10. ocorrência consolidada sem perda de contexto.

Além da taxa de findings acionáveis, registrar comentários sobre informação excessiva, linguagem ambígua, duplicação e ordem inadequada do backlog.

## 7. Repetibilidade

Repetir ao menos uma execução de cada site sob condições equivalentes. Comparar:

- estados alcançados;
- bloqueios ambientais;
- quantidade de findings por categoria e prioridade;
- presença dos críticos/altos revisados;
- evidências das mesmas transições;
- mudanças legítimas de conteúdo dinâmico.

Enquanto o backlog longitudinal não estiver implementado, a comparação pode ser feita por planilha ou matriz local. Divergência não significa automaticamente defeito: estoque, personalização, experimento A/B, anti-bot ou mudança do site devem ser registrados como possíveis explicações.

## 8. Dossiê de saída

O pacote encaminhado ao orientador deve conter:

1. versão deste protocolo;
2. descrição anonimizada ou identificada da amostra, conforme autorização;
3. matriz das jornadas e estados;
4. quantidade de findings revisados;
5. matriz VP/FP/FN/inconclusivo e métricas locais;
6. exemplos de verdadeiro positivo, falso positivo e falso negativo;
7. avaliação de utilidade do backlog;
8. bloqueios e limitações;
9. correções realizadas após a validação;
10. decisão fundamentada sobre a versão 1.0.

## 9. Regra de decisão

Cada desvio recebe uma disposição explícita:

- `corrigir antes da 1.0` para segurança, evidência inválida, metadado incorreto, falso positivo crítico ou barreira bloqueante não detectada;
- `aceitar com limitação documentada` quando o comportamento for conhecido, delimitado e não comprometer as alegações do produto;
- `mover para roadmap` quando exigir expansão legítima de escopo.

A versão 1.0 somente deve ser promovida após os gates de segurança e rastreabilidade atingirem 100%, os limiares locais serem satisfeitos ou formalmente revisados e o dossiê preservar resultados favoráveis e desfavoráveis sem seleção posterior.
