# Comando `run`

O comando valida a configuração, abre o Browser Runner, executa as ações atualmente suportadas pelo orquestrador e grava `run.json`:

```bash
npm run dev -- run \
  --url https://example.test \
  --protocol protocols/ecommerce-desktop.yaml \
  --output runs/example
```

Opções:

- `--url`: URL absoluta HTTP(S), sem credenciais embutidas;
- `--protocol`: caminho do protocolo YAML validado;
- `--output`: diretório futuro dos artefatos, padrão `runs` e nunca a raiz do filesystem;
- `--headed`: solicita navegador visível; o padrão futuro será headless;
- `--timeout`: limite por operação entre 1.000 e 120.000 ms, padrão 30.000 ms;
- `--ai-provider`: `none` por padrão ou `openai`;
- `--ai-model`: modelo obrigatório quando o provider é `openai`;
- `--ai-timeout`: limite de cada tentativa de IA entre 1.000 e 120.000 ms;
- `--ai-attempts`: uma a cinco tentativas de IA;
- `--ai-max-output-tokens`: limite de saída entre 64 e 16.384 tokens.

Essas opções validam e persistem a configuração operacional. Quando `openai` é selecionado, `OPENAI_API_KEY` precisa existir no ambiente do processo; não há flag para a chave e seu valor não é persistido nem impresso. O evaluator contextual e o fallback confinado da jornada compartilham o mesmo cliente e orçamento. Regras conclusivas continuam locais e não geram chamadas externas. A operação completa está em [`openai-operations.md`](openai-operations.md).

Em projetos configurados com OpenAI, `project run <id> --no-ai` desativa integralmente a IA somente naquele run, sem alterar a configuração persistente do projeto.

A URL da CLI substitui `AUDIT_BASE_URL`. Somente `AUDIT_CATEGORY_URL` e `AUDIT_PRODUCT_URL` são encaminhadas opcionalmente do ambiente. O comando não oferece flag para permitir ações destrutivas.

Erros de argumentos, configuração ou protocolo usam exit code `2`; bloqueios das políticas de risco ou destino usam `3`; falhas inesperadas usam `1`. Erros estruturados do protocolo exibem o caminho e a mensagem de cada detalhe. Findings futuros não mudarão o exit code de uma execução concluída.

A saída resume ID, estado, testes, evidências, findings e caminho do manifesto. `run_axe` e `run_dom_rules` preservam evidências e geram findings automáticos aplicáveis. Ações ou condições ainda não implementadas persistem o run como `failed` e encerram com código `1`, sem expor detalhes internos.
