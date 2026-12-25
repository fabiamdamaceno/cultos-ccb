# Instruções para agentes

## Regras do projeto

- Trabalhe em português do Brasil na documentação e na interface voltada ao usuário.
- Preserve a política estrita de privacidade (Zero PII): nunca armazene, registre ou exiba nomes de ministério, telefones ou dados pessoais de usuários.
- Mantenha o módulo de mapa desacoplado em `src/modules/church-map/` e a engine compartilhada em `rust/ccb-core/`.
- Não versione segredos (`wrangler.toml`, `.env`, `.dev.vars`), dumps massivos (`server/data/`) nem scripts privados (`local-scripts/`).
- Valide alterações com `npm run build` e `npm run test:rust` antes de publicar.

## Índice vivo do projeto

- Consulte o `AI_INDEX.md` ao iniciar trabalho relevante.
- Atualize o `AI_INDEX.md` sempre que houver mudança material de funcionalidades, arquitetura, maturidade, evidências, valor, esforço ou próximos passos. Mantenha as três prontidões e pendências coerentes com o estado real.
- Registre progresso por marcos verificáveis do MVP e separe evolução posterior. Aponte as fontes e diferencie confirmação, inferência e desconhecimento. Informe horas investidas somente com registro ou informação explícita do responsável.
- Preserve o identificador estável (`cultos-ccb`), atualize a data de análise (`atualizado_em`) e, se editar `docs/ARQUITETURA.md`, regenere os diagramas em `docs/diagramas/` e atualize `sha256_origem`. Consulte `../project-atlas/documentacao/contrato.md` para o formato completo.
