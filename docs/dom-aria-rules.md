# Regras determinísticas DOM/ARIA

A primitiva segura `run_dom_rules` executa um catálogo fechado de verificações no DOM da página atual. O protocolo não fornece JavaScript, expressões ou regras arbitrárias; ele apenas solicita a execução da versão instalada do catálogo.

O catálogo inicial verifica referências de ID inexistentes em:

- `aria-labelledby`, relacionado a WCAG 1.3.1 e 4.1.2;
- `aria-describedby`, relacionado a WCAG 1.3.1;
- `aria-controls`, relacionado a WCAG 4.1.2.

Uma ocorrência registra seletor reproduzível, HTML do elemento e IDs ausentes. O resultado bruto é preservado em um artefato `.dom-rules.json`, com nome e versão do motor no registro de evidência. O Evidence Store aplica a mesma redação obrigatória usada nos demais artefatos.

## Conversão e escopo

Uma violação só vira finding quando ao menos um de seus critérios WCAG está declarado no teste que solicitou a regra. O finding é `confirmed_automated`, usa o detector `deterministic_rule` e mantém página, ocorrência, evidência e proveniência científica. A regra não infere ownership nem impacto sobre a jornada. `finalPriority` é calculada pelo Priority Engine; `critical` continua reservado para bloqueio confirmado da jornada.

Esses checks complementam o axe em relações simples que podem ser concluídas diretamente pelo DOM. O catálogo deve permanecer pequeno: uma nova regra exige condição observável, orientação inequívoca, critério documentado e fixtures positiva/negativa. Qualidade contextual do nome, comportamento de teclado e interpretação visual não pertencem a este motor.
