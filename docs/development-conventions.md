# Convenções de desenvolvimento

## Organização e dependências

Cada diretório em `src/` representa uma responsabilidade:

- `cli/`: parsing de argumentos, saída para terminal e exit codes;
- `protocol/`: contratos, schema, validação, variáveis e carregamento;
- `browser/`: primitivas controladas e observação do navegador;
- `journey/`: estados e progressão da jornada de e-commerce;
- `audit/`: axe, Lighthouse e regras determinísticas;
- `evidence/`: coleta, sanitização, IDs e persistência;
- `ai/`: contratos, prompts e adapters de provedores;
- `findings/`: modelo e construção de findings;
- `priority/`: regras puras de priorização;
- `report/`: fonte de verdade JSON e projeções Markdown, HTML e SARIF.

Dependências devem apontar na direção do domínio:

```text
CLI / browser / providers / reporters
                 -> contracts and domain rules
```

Regras de domínio não importam CLI, Playwright, filesystem ou SDK de IA. Integrações implementam contratos definidos pelo domínio. Dependências específicas de site/plataforma ficam em adapters opcionais.

Evite arquivos genéricos como `utils.ts` ou `helpers.ts`. Nomeie módulos pela responsabilidade concreta. Crie abstração apenas quando houver uma fronteira do domínio, requisito de substituição ou mais de uma implementação real.

## TypeScript

- ESM e imports com extensão `.js` quando o código compilado importar módulos locais.
- `strict`, `noUncheckedIndexedAccess` e `exactOptionalPropertyTypes` permanecem ativos.
- `tsconfig.json` cobre source e testes para typecheck; `tsconfig.build.json` compila somente `src/` para `dist/`.
- Prefira `unknown` a `any`; valide dados externos antes do narrowing.
- Use unions discriminadas para estados e resultados fechados.
- Use `readonly` em contratos e valores que não devem sofrer mutação.
- Não use enums TypeScript; prefira unions literais e constantes `as const`.
- Não use type assertion para contornar validação de protocolo, IA ou artefatos.
- Funções de regras e prioridade devem ser puras sempre que possível.
- Datas persistidas usam ISO 8601 UTC; durações usam milissegundos com nome explícito.
- Paths persistidos nos manifests são relativos ao diretório do run.

## Nomenclatura

- Arquivos TypeScript: `kebab-case.ts`.
- Tipos/interfaces/classes: `PascalCase`.
- Funções, variáveis e propriedades internas: `camelCase`.
- Constantes globais: `UPPER_SNAKE_CASE` somente para valores imutáveis do módulo.
- IDs e valores serializados: `snake_case`, estáveis e em inglês.
- Testes: `<subject>.test.ts` para unidade e `<behavior>.spec.ts` para integração/E2E.
- IDs de protocolo: descritivos e versionados pelo documento, nunca pelo nome do site.
- IDs de evidência: gerados pelo sistema; não derivar de conteúdo sensível.
- IDs de findings: estáveis dentro do run e sem significado de prioridade embutido.

Código e contratos serializados usam inglês. Documentação e mensagens voltadas ao usuário podem usar português enquanto o produto não definir internacionalização.

## Validação nas fronteiras

Todo dado externo começa como `unknown`:

- YAML e variáveis de ambiente;
- respostas de IA;
- resultados de ferramentas;
- configuração de adapters;
- manifests ou evidências carregadas do disco.

Valide estrutura e semântica antes do uso. JSON Schema/Ajv é a fonte de verdade dos formatos públicos. Tipos TypeScript devem ser compatíveis com o schema, mas não substituem validação em runtime.

Mensagens de validação devem informar arquivo/campo, valor esperado e motivo, sem reproduzir segredo ou PII.

## Tratamento de erros

Erros devem preservar causa técnica e classificação operacional. Categorias iniciais:

- `configuration_error`: entrada ou configuração inválida;
- `protocol_error`: schema, ação ou condição inválida;
- `security_blocked`: ação/origem proibida ou dado inseguro;
- `environment_blocked`: captcha, estoque, serviço externo, autenticação ou indisponibilidade;
- `execution_error`: falha inesperada do runner/ferramenta;
- `evaluation_error`: resposta inválida, timeout ou indisponibilidade do avaliador;
- `persistence_error`: falha ao preservar manifest/evidência/relatório.

Não use exceção como finding de acessibilidade. O orquestrador converte erros conhecidos em estado do teste/run e só encerra toda a execução quando não é seguro ou possível continuar.

Ao relançar erro, preserve `cause`. Não esconda stack em logs de diagnóstico, mas não a exponha no relatório humano por padrão.

Exit codes planejados:

- `0`: execução concluída, independentemente de findings;
- `1`: erro inesperado do sistema;
- `2`: configuração ou protocolo inválido;
- `3`: execução bloqueada por segurança;
- `4`: auditoria não pôde produzir resultado utilizável.

Findings não tornam o processo inválido e não devem, por si sós, produzir exit code de erro. Uma opção futura específica de CI poderá aplicar política própria.

## Logging

Logs são eventos estruturados, separados de relatórios e evidências. Todo evento deve poder conter:

```text
timestamp, level, event, runId, testId, actionId, pageId, durationMs
```

Níveis:

- `debug`: detalhes locais de diagnóstico;
- `info`: progresso e transições esperadas;
- `warn`: recuperação, inconclusão ou condição degradada;
- `error`: falha que impede ação, teste ou run.

Regras:

- nunca registrar secret, cookie, token, payload de formulário ou DOM não sanitizado;
- mensagens são estáveis e contexto fica em campos estruturados;
- não duplicar o mesmo erro em múltiplas camadas;
- console humano é uma projeção do evento, não a única fonte de diagnóstico;
- cada chamada externa registra duração e resultado, nunca credencial ou conteúdo sensível integral.

## Evidências e privacidade

- Colete somente o necessário para responder ao teste.
- Prefira subtree/componente relevante ao DOM completo.
- Sanitize antes de persistir e novamente antes de transmitir externamente.
- Preserve o original somente quando explicitamente seguro e necessário.
- Evidência é imutável após persistência; correções criam novo run.
- Todo finding referencia IDs existentes, nunca descrições sem vínculo.
- Screenshots devem evitar endereço, email, documento e dados de pagamento.
- Retenção e exclusão serão configuráveis antes de auditorias com dados reais.

## Testes

Pirâmide esperada:

1. unitários para contratos, regras, sanitização, prioridade e transformação;
2. integração para loader, evidence store, reporters e adapters;
3. browser/E2E contra fixtures locais neutras de plataforma;
4. smoke opcional contra alvos externos explicitamente autorizados.

Cada correção de bug inclui teste que falha antes da correção. Testes não dependem da ordem, rede pública ou relógio real quando isso puder ser controlado.

Fixtures devem incluir caso acessível e quebrado. Estados `pass`, `fail`, `inconclusive` e `environment_blocked` precisam de cobertura. Não use snapshot para ocultar asserts comportamentais importantes.

Testes de navegador preservam trace/screenshot somente conforme a política de evidência; artifacts não entram no Git.

## Protocolos e compatibilidade

- Protocolos são dados declarativos validados, não scripts.
- Toda ação pertence ao catálogo fechado e declara risco.
- Mudança incompatível incrementa a versão do schema/formato.
- Um protocolo registra WCAG e base científica sem copiar severidade para o finding.
- Valores específicos de site entram em configuração, não no protocolo universal.
- Regras desabilitadas e exclusões são explícitas, justificadas e registradas no run.
- Parsers devem rejeitar campos desconhecidos em contratos de segurança.

## IA

- A interface do domínio não conhece fornecedor.
- A entrada contém pergunta específica e IDs de evidência sanitizada.
- A saída é JSON validado; texto livre não é conclusão.
- Resposta inválida pode ser repetida dentro de limite definido e depois vira erro/inconclusão.
- Modelo não escolhe `finalPriority` nem declara conformidade geral.
- Prompts e versões de modelo são registrados para reprodutibilidade.
- Mock/fake é padrão nos testes; chamada real exige teste explicitamente opt-in.

## Segurança operacional

- Ações destrutivas são negadas por padrão, mesmo que apareçam no protocolo.
- Navegação começa em origem autorizada; redirects e recursos externos seguem política explícita.
- Credenciais vêm de ambiente/secret manager e nunca são serializadas.
- Auditoria pública não envia formulários irreversíveis.
- Novos tipos de ação exigem threat review, schema, executor e testes de bloqueio.
- Uma ação cujo risco não pode ser determinado é bloqueada.

## Revisão antes de commitar

Verificar especialmente:

- se a conclusão aponta para evidência concreta;
- se regra determinística seria suficiente antes de IA;
- se site/framework vazou para o núcleo;
- se ausência de dados virou pass indevidamente;
- se prioridade científica foi confundida com severidade;
- se dados sensíveis podem aparecer em log/evidência/relatório.

## Definition of Done

Uma task só está concluída quando:

- [ ] comportamento e limites correspondem ao roadmap/requisito;
- [ ] contratos públicos estão validados em runtime;
- [ ] testes relevantes cobrem sucesso, falha e bordas;
- [ ] `npm run check` passa;
- [ ] `npm run build` passa;
- [ ] documentação e exemplos foram atualizados;
- [ ] segurança, privacidade e ações irreversíveis foram consideradas;
- [ ] erros e logs são estruturados e não expõem dados sensíveis;
- [ ] formatos versionados mantêm compatibilidade ou documentam migração;
- [ ] nenhuma dependência específica de plataforma entrou no núcleo;
- [ ] limitações e estados inconclusivos estão explícitos;
- [ ] roadmap foi atualizado somente após validação da entrega.
