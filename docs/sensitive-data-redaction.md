# Redação de dados sensíveis

A camada de privacidade remove dados sensíveis antes da persistência textual e fornece a mesma API para futuras transmissões externas. O Evidence Store chama essa camada obrigatoriamente antes de validar hash e escrever conteúdo; portanto, hash e tamanho descrevem o artefato sanitizado, não o original.

A redação cobre:

- credenciais embutidas, query e fragment da URL da página e de campos JSON `url` (inclusive em resultados axe/DOM);
- emails, JWTs, headers Basic/Bearer e cookies em texto;
- números com formato de cartão e documentos rotulados;
- campos estruturados de senha, segredo, token, autenticação, cookie, contato, endereço, documento e pagamento;
- valores de formulário e atributos sensíveis em HTML;
- JSON inline e artefatos JSON recursivamente;
- PII reconhecível em paths de artefato.

Valores removidos viram `[REDACTED]`. A evidência recebe `redaction.status: applied` e caminhos/categorias em `removedFields`, sem preservar o conteúdo anterior. Regras são conservadoras: podem remover dados que pareçam sensíveis, pois minimização tem precedência sobre conveniência diagnóstica.

Não é seguro inferir PII arbitrária em pixels. Screenshots e outros binários passam intactos pela camada textual e só podem ser persistidos depois que o coletor responsável enquadrar, mascarar ou confirmar que a região não contém dados pessoais. O estado de redação não substitui essa revisão visual.

A CLI também remove credenciais, query, fragment e PII reconhecível antes de exibir a URL. Manifests armazenam apenas a origem autorizada. Novos transmissores, incluindo avaliadores de IA, devem chamar os redatores de JSON/texto novamente na sua própria fronteira.
