# Versionamento de contratos

Cada execução deve preservar um snapshot das versões que determinam como interpretar suas entradas e saídas. O snapshot é criado por `createRunContractVersions` e será um campo obrigatório do futuro `run.json`.

## Versões registradas

- `protocol.id`: identidade da definição de auditoria utilizada;
- `protocol.definition_version`: versão daquela definição concreta;
- `protocol.schema_version`: versão do formato de protocolo compreendido pelo loader;
- `research_guide.id` e `research_guide.version`: edição do guia científico que fundamentou os testes;
- `evidence_schema_version`: formato dos registros de evidência;
- `finding_schema_version`: formato dos findings;
- `report_format_version`: compatibilidade esperada do relatório.

`protocol.definition_version` e `protocol.schema_version` não são intercambiáveis. Um guia pode evoluir seus testes da versão `0.1` para `0.2` sem alterar o formato YAML. Da mesma forma, o schema pode ganhar uma versão incompatível enquanto uma definição antiga continua identificável.

## Compatibilidade

As versões iniciais usam `major.minor`. Enquanto estão em `0.x`, qualquer evolução precisa declarar explicitamente se leitores anteriores permanecem compatíveis. Mudanças incompatíveis criam nova versão de schema ou formato; não se altera retroativamente o significado de uma versão publicada.

O valor `report_format_version: 0.1` reserva o alvo de compatibilidade do MVP. O schema completo de `report.json` será definido no marco de relatórios. Até lá, o snapshot não afirma que um relatório já possa ser gerado.

O snapshot registra contratos, não instrumentos. Versões de Node.js, Playwright, Chromium, axe, Lighthouse e modelos de IA pertencerão à seção de instrumentos do run manifest.
