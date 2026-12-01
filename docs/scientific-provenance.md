# Proveniência científica

A proveniência conecta cada finding ao Guia de Verificação Prioritária que fundamentou o teste, sem transformar frequência da pesquisa em severidade local.

O protocolo declara em `research_basis`:

- identidade estável do guia;
- versão explícita do guia;
- desenho e tamanho da amostra, quando aplicáveis;
- nota metodológica opcional.

Cada teste declara categoria, `research_priority` e critérios WCAG. Ao produzir um finding, `createScientificProvenance` combina esses dados em:

```json
{
  "guide": {
    "id": "priority_accessibility_verification_guide",
    "version": "0.1"
  },
  "category": "semantic_labeling",
  "empirical_priority": "high",
  "wcag_criteria": ["1.1.1", "1.3.1", "4.1.2"]
}
```

`empirical_priority` registra recorrência no conjunto de referência da pesquisa. Ela não representa impacto técnico, impacto na jornada, confiança ou prioridade final. Essas dimensões permanecem como campos irmãos no finding e serão calculadas por regras próprias.

A versão `0.1` identifica a primeira representação executável do guia neste produto. Ela não é uma edição da dissertação, versão WCAG, versão do schema YAML ou versão do software.
