# Modelo de evidência

Evidência é um registro imutável de uma observação feita durante uma execução. Ela não representa uma conclusão de acessibilidade: avaliadores e findings referenciam seus IDs para demonstrar de onde veio uma conclusão.

O contrato público inicial é `schema_version: 0.1`. O modelo interno usa `camelCase`; o JSON persistido usa `snake_case` e é validado antes da leitura e da gravação.

## Rastreabilidade obrigatória

Cada registro contém:

- ID opaco gerado pelo sistema, sem URL, seletor, email ou outro conteúdo auditado;
- tipo de evidência e origem produtora;
- timestamp ISO 8601 em UTC;
- IDs da execução e do teste;
- página, URL, etapa e estado opcional da jornada;
- tipo, sequência e ID opcional da ação que produziu a observação;
- zero ou mais referências a artefatos e/ou um payload JSON inline;
- estado de redação de dados sensíveis.

Uma evidência sem artefato e sem conteúdo inline é inválida. A origem pode identificar browser, axe, Lighthouse, regra determinística, IA ou revisão humana. Quando uma versão de ferramenta é informada, o nome da ferramenta também é obrigatório.

## Artefatos

Referências de artefato registram ID, classe, media type, caminho e opcionalmente tamanho e SHA-256. Paths são sempre relativos ao diretório do run, usam `/`, não aceitam caminho absoluto, `..` ou separador Windows. O Evidence Store valida o path real, escreve o conteúdo sem substituição e completa/verifica tamanho e SHA-256.

O payload inline aceita somente valores JSON. Conteúdo de DOM, árvore de acessibilidade, resultados axe e screenshots não são embutidos indiscriminadamente; seus coletores escolhem o menor artefato suficiente para cada teste.

## Privacidade

`redaction.status` distingue conteúdo que não exigiu redação de conteúdo sanitizado. Quando houver redação, `removed_fields` registra categorias ou caminhos removidos sem preservar seus valores. O Evidence Store aplica a camada textual antes da persistência; screenshots e outros binários ainda exigem minimização ou mascaramento pelo coletor. Transmissores futuros devem aplicar redação novamente em sua própria fronteira.

## Exemplo serializado

```json
{
  "schema_version": "0.1",
  "id": "evidence_01",
  "kind": "screenshot",
  "source": { "type": "browser", "tool": "chromium", "version": "140.0.0" },
  "captured_at": "2026-08-21T21:00:00.000Z",
  "run_id": "run_01",
  "test_id": "keyboard-main-navigation",
  "page": {
    "id": "page_home",
    "url": "https://store.example/",
    "journey_stage": "homepage",
    "state": "main_menu_open"
  },
  "action": {
    "id": "capture-menu",
    "sequence": 3,
    "type": "take_screenshot"
  },
  "artifacts": [
    {
      "id": "artifact_01",
      "kind": "image",
      "path": "tests/keyboard-main-navigation/step-03.png",
      "media_type": "image/png"
    }
  ],
  "redaction": {
    "status": "applied",
    "removed_fields": ["query.email"]
  }
}
```
