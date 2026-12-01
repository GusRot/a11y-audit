# Decisões de arquitetura do bootstrap

## Stack adotada

- **Node.js 22 + TypeScript estrito (ESM):** mesma linguagem em CLI, automação, schemas e integrações; encaixe direto com Playwright.
- **Playwright + Chromium:** navegador real, teclado, screenshots, DOM e contextos isolados. Os casos práticos observados validam essa escolha, e a automação opera sobre padrões Web sem depender da tecnologia do storefront.
- **`@axe-core/playwright`:** mecanismo automático principal. Violações viram evidência/findings; não substituem testes comportamentais.
- **YAML + JSON Schema + Ajv:** protocolos externos legíveis, mas obrigatoriamente validados antes da execução. `yaml`, `ajv` e `ajv-formats` já estão instalados.
- **Commander:** superfície de CLI pequena e previsível.
- **Vitest:** unitários, integração e fixtures locais deliberadamente acessíveis/quebradas.
- **ESLint + Prettier:** baseline de consistência; sem framework de aplicação ou UI prematuros.

## Adiados de propósito

- **SDK de IA:** o domínio precisa primeiro definir `AccessibilityEvaluator`, `EvaluationInput` e `EvaluationResult`. A implementação deve ser substituível e aceitar somente JSON validável. Nenhuma chave ou PII pode entrar no protocolo/evidência.
- **Lighthouse:** será adaptador complementar. O Accessibility Score é metadado, nunca finding, aprovação ou categoria.
- **Banco de dados e frontend:** arquivos por execução e relatórios JSON/Markdown/HTML bastam para o MVP.
- **Agente autônomo:** o MVP usa jornadas previamente definidas e primitivas controladas; YAML nunca executa JavaScript arbitrário.

## Fronteiras obrigatórias

```text
Protocol Loader -> Orchestrator -> Browser / automated rules
                               -> Evidence Collector
Evidence -> deterministic evaluator OR AI evaluator -> Finding
Finding -> deterministic Priority Engine -> JSON source of truth -> MD/HTML
```

Execução observa; IA interpreta apenas quando regras não bastam; priorização é determinística. Confiança altera o status/revisão, nunca reduz a severidade potencial.

## Independência de plataforma

O domínio é **e-commerce na Web**, não uma implementação específica de e-commerce. Os exemplos históricos vieram de uma única plataforma por disponibilidade, mas o núcleo não pode importar suas convenções.

- Browser Runner, axe, evidências, regras, IA, findings, prioridade e relatórios operam sobre padrões Web.
- Descoberta começa por roles, accessible names, landmarks e estados, não por classes de tema.
- URLs e seletores necessários à jornada pertencem à configuração externa.
- Comportamentos particulares podem ser encapsulados em adaptadores opcionais de site/plataforma.
- Todo adaptador deve implementar contratos genéricos e possuir fallback; o protocolo não referencia APIs internas do fornecedor.
- Metadados podem registrar tecnologia detectada e ownership para diagnóstico, sem alterar categorias, severidade ou contrato do finding.

Exemplos de conceitos universais: `loading_indicator`, `cart_state`, `checkout_step`, `managed_content` e `third_party_component`. Conceitos ou APIs próprios de um fornecedor não entram no modelo central.

## Segurança operacional

- Novo Browser Context por execução; controle explícito de cookies/storage/cache/auth.
- Bloquear por padrão `place_order`, `submit_payment`, exclusões, senha e qualquer ação irreversível.
- Credenciais somente por variáveis de ambiente/secret manager.
- Redigir tokens, cookies, email, endereço e pagamento antes de chamadas externas.
- Preferir DOM mínimo do componente, não o documento completo.
- Falha de API, captcha, estoque ou checkout é `environment_blocked`, não finding automático.
