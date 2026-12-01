# Conhecimento prático preservado

Este documento guarda apenas padrões de barreiras usados para orientar fixtures, regras e revisão manual. Os casos não são uma amostra estatística nem autorizam generalização para todos os e-commerces.

## Padrões observados

| Área        | Barreiras recorrentes                                                                     | Verificação útil                                             |
| ----------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Navegação   | mega-menu mouse-only, submenu fora da ordem de foco, accordion e filtro não operáveis     | Tab/Shift+Tab, Enter/Space, setas e Escape                   |
| Foco        | modal sem foco inicial, foco invisível, etapa sem reposicionamento, retorno incorreto     | sequência de foco, `:focus-visible`, geometria e restauração |
| Nomes       | placeholder como único rótulo, nome técnico, conflito ARIA, texto visual removido do nome | accessible name, fonte do nome e contexto do controle        |
| Formulários | checkbox obrigatório ambíguo, erro não anunciado, autocomplete invisível                  | label, estado, mensagem e anúncio dinâmico                   |
| Conteúdo    | preço não associado ao método, resumo sem estrutura, atualização sem live region          | árvore de acessibilidade, relações ARIA e mutações           |
| Estrutura   | headings fora de ordem, landmarks duplicados, iframe sem nome                             | DOM/ARIA e accessibility tree                                |
| Visual      | contraste por variável compartilhada, foco indicado apenas por cor                        | contraste, pixel diff e estados antes/depois                 |
| Jornada     | recarregamento interrompendo tarefa, estoque/captcha/terceiro bloqueando fluxo            | estado confirmado e classificação ambiental                  |

## Regras derivadas

1. Auditar o estado real depois de hidratação e atualizações dinâmicas.
2. Testar o fluxo inteiro, não somente componentes isolados.
3. Separar ausência de evidência, bloqueio ambiental e defeito confirmado.
4. Relacionar cada finding a uma ação, estado, componente e evidência reproduzível.
5. Tratar componentes compartilhados como possíveis causas comuns, sem agrupar ocorrências incompatíveis.

## Uso atual

Os padrões alimentam fixtures e testes, mas não substituem contraverificação manual. Novos casos devem registrar somente: estado, componente, categoria, resultado esperado, observado, evidência, impacto e decisão de cobertura.
