# Evidence Store

O `EvidenceStore` preserva registros e artefatos imutáveis dentro de um único diretório de run. Ele recebe uma evidência já sanitizada e um `Map` que associa exatamente cada ID de artefato ao seu conteúdo textual ou binário.

Antes da escrita, o store:

- valida o contrato público da evidência;
- confirma que `runId` pertence ao store;
- exige correspondência exata entre referências e payloads;
- calcula tamanho e SHA-256 de cada artefato;
- rejeita metadados declarados que não correspondam ao conteúdo;
- confirma que os paths são únicos e relativos ao diretório do run;
- resolve o diretório pai real para impedir escape por symlink.

Artefatos mantêm o path relativo declarado pela evidência. O registro canônico fica em `evidence/<evidence-id>.json`. Cada arquivo é criado como temporário com permissão `0600` e publicado por hard link, operação que falha se o destino já existir. Dessa forma, uma nova escrita não substitui evidência ou artefato anterior. Arquivos criados pela operação corrente são removidos caso uma etapa posterior falhe.

O resultado devolvido contém a evidência enriquecida com `bytes` e `sha256`, além do path relativo de seu JSON. Os IDs continuam sendo gerados pelo modelo de evidência e não derivam de URL, conteúdo ou dados pessoais.

O store aplica redação a URLs, JSON e artefatos textuais antes de calcular hash e persistir. Coletores ainda devem minimizar o conteúdo de origem e são responsáveis por mascarar screenshots e outros binários; a redação textual não inspeciona pixels.
