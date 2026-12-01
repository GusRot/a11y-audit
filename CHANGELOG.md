# Changelog

As mudanças relevantes do projeto são registradas neste arquivo. O projeto segue versionamento semântico a partir das candidatas anteriores à versão 1.0.

## Não publicado

### Corrigido

- falhas de teste registram em `run.json` (`error.detail`) e no terminal um diagnóstico sanitizado dos erros da própria ferramenta; erros genéricos continuam sem detalhe;
- ações de observação (`capture_dom`, `capture_accessibility_tree`, screenshot de elemento) usam o primeiro elemento visível quando o seletor corresponde a vários, em vez de abortar o teste;
- `select` nativo já na última opção deixava de ser marcado como inoperável por teclado; a seleção original é restaurada após a verificação;
- números longos só são redigidos como cartão quando passam no dígito verificador (Luhn), preservando timestamps em caminhos.

### Alterado

- `npm run demo` usa o CLI compilado e uma loja com seis barreiras cobrindo as cinco categorias da pesquisa;
- remoção de testes duplicados ou sem valor e teste de integração para o protocolo `ecommerce-full-flow.yaml` completo.

## 1.1.0 — 2026-12-01

### Adicionado

- orquestração de múltiplas rotas e verificação de listagens de produto;
- evidências automáticas por screenshot;
- pontuação geral e por página de acessibilidade;
- diagnósticos persistentes de testes e artefatos de CI.

### Alterado

- decomposição do executor do navegador em handlers dedicados e guardas de destino;
- remoção de protocolos e dados de projetos de terceiros para publicação do repositório.

## 1.0.0 — 2026-08-31

Versão registrada no INPI (BR512026009568-9), commit `247ca395`.

## 0.9.0 — 2026-08-28

### Adicionado

- descoberta autônoma de jornadas por rota direta, busca/categoria e PLP;
- execução integral por teclado e testes de componentes transacionais;
- evidências comportamentais, Lighthouse por estado e pacote para verificação com tecnologia assistiva real;
- projetos longitudinais, reconciliação de issues e dashboard de histórico;
- prioridade operacional explicável com esforço manual em story points;
- integração OpenAI opcional com saída estruturada, redaction, orçamento e navegação confinada;
- guidance específico por regra e consistência de categorias nos conversores.

### Segurança e rastreabilidade

- stop points obrigatórios antes de ações irreversíveis;
- política de destino e isolamento do navegador;
- evidências sanitizadas, imutáveis e vinculadas aos findings;
- relatórios HTML com URLs seguras e detalhes de evidência;
- plano incremental para decompor os dois maiores executores.

### Situação

Esta é uma candidata ao depósito técnico. A validação local multissite prevista nos critérios de aceitação do MVP ainda precede a versão `1.0.0`.
