# Política de segurança

## Versões suportadas

Correções de segurança são aplicadas à linha estável `1.0.x` e à versão mais recente disponível no branch `master`.

| Versão | Suporte |
| ------ | ------- |
| 1.0.x  | Sim     |
| < 1.0  | Não     |

## Como relatar uma vulnerabilidade

Não abra uma issue pública com detalhes exploráveis, credenciais, dados pessoais ou evidências obtidas de sistemas de terceiros.

Use a opção **Report a vulnerability** na aba **Security** do [repositório no GitHub](https://github.com/GusRot/a11y-audit/security) para iniciar uma conversa privada com o mantenedor. Se essa opção não estiver disponível, abra uma issue sem detalhes técnicos solicitando um canal privado de contato.

Inclua, quando possível:

- versão, commit e ambiente usados;
- componente e fronteira de segurança afetados;
- pré-condições e passos mínimos para reprodução;
- impacto observado ou plausível;
- prova de conceito sem dados reais, segredos ou ações destrutivas;
- mitigação sugerida, se conhecida.

O projeto fará triagem e comunicação em melhor esforço. Ainda não há SLA de resposta, programa de recompensa ou garantia de embargo por prazo específico. Uma correção aceita será preparada antes da divulgação pública coordenada sempre que isso for viável.

## Escopo de segurança

São considerados relatos de segurança, entre outros:

- fuga das origens autorizadas, bypass da política de destino ou acesso indevido a recursos locais;
- execução de uma ação irreversível apesar dos stop points obrigatórios;
- exposição de credenciais, tokens, cookies, dados pessoais ou conteúdo removido pela camada de redação;
- escrita ou leitura de artefatos fora do diretório de execução, path traversal ou quebra da persistência imutável;
- injeção ativa nos relatórios HTML ou em outras saídas geradas;
- transmissão não autorizada de evidências para avaliadores externos;
- comprometimento relevante por dependências, scripts de build ou workflows do repositório;
- escape do isolamento do navegador ou execução de código no host além do comportamento explicitamente autorizado.

Não são vulnerabilidades deste projeto:

- problemas de acessibilidade encontrados no site auditado;
- resultados incompletos, falsos positivos ou falsos negativos sem consequência de segurança;
- bloqueios por CAPTCHA, anti-bot, autenticação ou limitações do ambiente já representados como cobertura reduzida;
- ataques que exigem modificar previamente o próprio código ou os arquivos locais sob controle integral do operador, sem atravessar uma fronteira de confiança;
- vulnerabilidades exclusivas de um site de terceiro que não sejam causadas ou ampliadas pelo a11y-audit.

Uma falha funcional pode ser reportada em issue pública desde que não exponha informação sensível nem ofereça um caminho de exploração.

## Pesquisa responsável

Teste somente instalações, fixtures e destinos que você possui ou para os quais recebeu autorização explícita. Não acesse dados de terceiros, não persista dados pessoais desnecessários, não degrade serviços e não conclua pedidos, pagamentos ou outras ações irreversíveis.

Interrompa o teste assim que confirmar uma exposição real. Preserve apenas a evidência mínima sanitizada necessária para o relato e exclua qualquer segredo obtido acidentalmente.

Esta política não concede autorização para testar sites auditados, infraestrutura de terceiros ou serviços do GitHub. As regras e políticas desses sistemas continuam aplicáveis.
