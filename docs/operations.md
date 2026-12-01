# Operação do MVP

## Instalação

Use Node.js 22 ou superior. Execute `npm ci` (ou `npm install` durante desenvolvimento) e `npm run install:browsers`. Nenhuma credencial é necessária para a demonstração local.

## Configuração e execução

Um run recebe URL HTTP(S), protocolo YAML, diretório de saída e timeout:

```bash
npm run dev -- run --url https://store.example --protocol protocols/ecommerce-desktop.yaml --output runs/store --timeout 30000
```

O Lighthouse local é complementar e permanece desabilitado por padrão. Para habilitá-lo explicitamente, acrescente `--lighthouse`:

```bash
npm run dev -- run --url https://store.example --protocol protocols/ecommerce-full-flow.yaml --lighthouse
```

Sem essa opção, nenhum navegador adicional é iniciado e o manifesto registra o instrumento como `not_configured`.

Para uma origem local autorizada cuja CA privada não seja reconhecida pelo Chromium, calcule o SHA-256 SPKI do certificado conhecido e use `--trusted-certificate-spki`. A exceção fica limitada à chave pública indicada; não use pins obtidos de um destino não confiável.

Variáveis opcionais do protocolo canônico são `AUDIT_CATEGORY_URL` e `AUDIT_PRODUCT_URL`. O alvo deve ser autorizado, os stop points são obrigatórios e ações destrutivas permanecem bloqueadas.

Para uma execução local reproduzível:

```bash
npm run demo
```

O comando sobe uma fixture em porta aleatória, executa `protocols/demo.yaml` e grava `run.json`, `report.json`, `report.md`, `report.html`, `report.sarif` e evidências em `runs/demo-<timestamp>`.

## Interpretação

Comece por `report.html` ou `report.md`, priorizando `critical` e `high`. Confirme status, confiança, reprodução e evidências antes de transformar um finding em tarefa. `environment_blocked` reduz cobertura; `requires_human_review` não é aprovação nem falha confirmada.

Use `report.sarif` para importar o mesmo backlog em consumidores compatíveis, como GitHub Code Scanning. Como a auditoria observa páginas remotas, as localizações apontam para URLs e componentes do DOM, não para linhas presumidas do repositório.

Para consultar HTML e evidências por uma URL local amigável, inicie o servidor restrito a `127.0.0.1`:

```bash
npm run report:serve -- runs/<diretorio-do-run>
```

Abra `http://127.0.0.1:4173/`. Defina outra porta com `REPORT_PORT=8080` quando necessário. O servidor exige um diretório que contenha `report.html`, impede acesso léxico fora dele, desabilita cache e aplica headers restritivos; ele não deve ser exposto como serviço público.

Para a verificação manual com tecnologia assistiva, abra `manual-at-verification.md` dentro do mesmo run. Execute cada caso com NVDA, JAWS, VoiceOver ou TalkBack real e preencha avaliador, versões, anúncios exatos, resultado e evidências. Não altere o status sem realizar os comandos: o arquivo gerado automaticamente é somente um plano.

## Limitações

O resultado vale apenas para páginas, estados, viewport, protocolo e momento observados. Não certifica conformidade WCAG, não substitui especialistas, pessoas com deficiência ou tecnologias assistivas reais e não deve ser generalizado para toda a plataforma.

## Troubleshooting

Para falhas da suíte (não do site auditado), consulte [`test-observability.md`](test-observability.md). `npm test` preserva timings e eventos; `npm run test:diagnose -- <arquivo>` acrescenta diagnóstico de processos pendentes.

- Chromium ausente: execute `npm run install:browsers`.
- Timeout: aumente `--timeout` apenas após verificar o sinal observável esperado.
- Captcha, login, estoque ou serviço indisponível: consulte os bloqueios no relatório e repita em ambiente autorizado/controlado.
- Origem bloqueada: mantenha a jornada na origem autorizada ou corrija URLs do protocolo.
- YAML inválido: execute novamente e use o caminho de schema exibido pela CLI.
- IA indisponível/inválida: preserve a conclusão inconclusiva ou revisão humana; nunca trate como aprovação.
