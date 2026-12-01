# Operação da integração OpenAI

## Estado e padrão seguro

A integração é opcional. O padrão da CLI e de novos projetos é `provider = none`; nesse modo o processo não lê `OPENAI_API_KEY`, não cria cliente OpenAI e não transmite dados externos. Ativar o provider não substitui axe, regras determinísticas, políticas de destino, política de risco ou stop points.

O `run` compõe um único cliente compartilhado pelo evaluator contextual e pelo fallback confinado da jornada. Chamadas só ocorrem nos contextos ambíguos declarados e quando heurísticas locais não são conclusivas. Os comandos reais de smoke test e evaluation set são separados e nunca fazem parte do CI normal.

## Chave de API

Crie e administre a chave na [página de API keys da OpenAI](https://platform.openai.com/api-keys). Não coloque a chave em argumento, YAML, `project.json`, shell history, relatório ou arquivo versionado. O projeto lê exclusivamente `OPENAI_API_KEY` do ambiente do processo e não carrega `.env` automaticamente.

Exemplo temporário para um único comando:

```bash
OPENAI_API_KEY='<chave>' npm run dev -- run \
  --url https://example.test \
  --protocol protocols/ecommerce-desktop.yaml \
  --output runs/example-openai \
  --ai-provider openai \
  --ai-model '<modelo>'
```

Prefira um secret manager do ambiente de execução. Em caso de exposição, revogue a chave no painel da OpenAI, remova-a do local exposto e gere outra; apagar apenas o arquivo local não revoga a credencial.

## Modelos suportados

O projeto não mantém uma allowlist, alias “latest” ou modelo padrão. O operador deve escolher explicitamente um modelo disponível para sua organização que suporte Responses API e Structured Outputs com JSON Schema estrito. Consulte o [catálogo oficial de modelos](https://developers.openai.com/api/docs/models) imediatamente antes da configuração, pois disponibilidade e capacidades podem mudar.

Valide um modelo primeiro com o smoke test de duas chamadas. Somente depois execute o evaluation set de cinco casos e compare as métricas antes de habilitá-lo em uma auditoria. Trocar modelo, snapshot ou prompt exige uma nova execução do evaluation set; resultados anteriores não devem ser atribuídos ao novo conjunto.

## Custos e limites

Consulte os [preços oficiais da API](https://developers.openai.com/api/docs/pricing) antes de cada validação. O projeto não embute preços porque eles podem mudar. A telemetria calcula custo apenas quando o chamador fornece taxas explícitas; ausência de preço produz campo ausente, nunca custo zero inventado.

- `run`: orçamento padrão de 20 tentativas HTTP compartilhadas por run;
- smoke test: exatamente duas chamadas e nenhuma repetição;
- evaluation set `0.1`: até cinco chamadas e nenhuma repetição;
- `max_output_tokens`, timeout e tentativas são limitados pela configuração;
- rate limit, timeout e falha transitória nunca viram conclusão de acessibilidade.

Tokens e latência do evaluation set são gravados no relatório sanitizado. Defina limites de gasto e alertas também na conta OpenAI; o orçamento local limita este processo, não outros consumidores da mesma organização.

## Dados transmitidos e retenção

Antes da transmissão, o projeto exige Evidence Pack redigido, reaplica sanitização, limita quantidade/tamanho e exclui binários. Decisões da jornada usam aliases efêmeros e somente candidatos previamente descobertos. A lista exata de campos permitidos está em [`openai-provider.md`](openai-provider.md#privacidade-por-padrão).

Todos os requests usam `store: false`. Isso impede o armazenamento da resposta para recuperação posterior pela API, mas não deve ser interpretado como garantia isolada de Zero Data Retention. Verifique controles, elegibilidade e retenção aplicáveis à organização na documentação oficial de [dados da API](https://developers.openai.com/api/docs/guides/your-data) antes de processar conteúdo regulado ou confidencial.

## Comandos de validação real

Smoke test da avaliação e da decisão confinada:

```bash
OPENAI_API_KEY='<chave>' npm run test:openai:real -- \
  --model '<modelo>' \
  --confirm-real-api
```

Benchmark contra o conjunto rotulado:

```bash
OPENAI_API_KEY='<chave>' npm run test:openai:evaluation-set -- \
  --model '<modelo>' \
  --output runs/openai-evaluation-report.json \
  --confirm-real-api
```

Ambos recusam execução quando `CI` está definido. O relatório do evaluation set é criado com exclusividade e não sobrescreve arquivo existente.

## Desativação integral

Para um `run` direto, omita todas as opções `--ai-*` ou use `--ai-provider none`. Para um projeto configurado com OpenAI, use `project run <id> --no-ai`; isso desativa IA somente naquela execução sem alterar o contrato longitudinal do projeto.

Como defesa adicional, remova `OPENAI_API_KEY` do ambiente. Um run configurado como `openai` então falha antes de abrir o navegador; um run com `provider = none` continua normalmente. Confirme `configuration.ai.provider = "none"` no `run.json`. Não basta desconectar a rede: isso produziria revisão humana/bloqueio, não uma desativação declarada.

## Troubleshooting

| Sintoma                         | Diagnóstico seguro                          | Ação                                                                                          |
| ------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `OPENAI_API_KEY is required`    | Chave ausente, vazia ou inválida            | Configure a variável somente no processo ou use `provider = none`                             |
| HTTP `401`/`403`                | Autenticação ou permissão                   | Verifique chave, projeto/organização e acesso ao modelo; não imprima a chave                  |
| HTTP `429`                      | Rate limit ou quota                         | Verifique limites da conta, reduza concorrência e aguarde; o resultado permanece inconclusivo |
| Timeout/`5xx`                   | Serviço ou rede transitória                 | Revise conectividade e timeout; retries do run são limitados                                  |
| Resposta `incomplete` ou recusa | Provider não produziu conclusão utilizável  | Preserve revisão humana; não use texto parcial                                                |
| Schema inválido                 | Modelo/capacidade incompatível ou regressão | Confirme suporte a Structured Outputs e execute novamente o evaluation set                    |
| Circuit breaker aberto          | Falhas transitórias consecutivas            | Corrija a causa e inicie outro run; o circuito não é reaberto no mesmo run                    |
| Orçamento esgotado              | Limite local de chamadas alcançado          | Revise por que houve ambiguidades; não aumente o limite sem avaliar custo                     |
| Evaluation report já existe     | Proteção contra sobrescrita                 | Escolha um novo caminho para preservar o resultado anterior                                   |
| Comando real recusado no CI     | Proteção intencional                        | Execute manualmente fora do CI com confirmação explícita                                      |

Mensagens públicas preservam somente códigos, status HTTP e razões fechadas. Corpos remotos, prompts, respostas, evidências e credenciais não devem ser adicionados a logs para “facilitar” diagnóstico.

## Checklist antes de habilitar

1. Confirmar autorização para transmitir o subconjunto redigido de dados.
2. Confirmar modelo compatível, acesso da organização, retenção e preço atuais.
3. Executar smoke test e revisar telemetria sanitizada.
4. Executar evaluation set e registrar a decisão de habilitação.
5. Definir timeout, tentativas e limite de tokens proporcionais ao run.
6. Manter revisão humana para inconclusivos, recusas e falhas externas.
7. Confirmar que `--no-ai`/`provider = none` restaura uma execução totalmente local.
