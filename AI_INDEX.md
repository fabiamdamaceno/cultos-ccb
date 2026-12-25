---
versao_contrato: 1
id: cultos-ccb
nome: Cultos CCB
tipo: projeto
categoria: Utilidade comunitária
descricao: Mapa web responsivo (PWA), módulo React desacoplado e protótipo Android nativo para consultar Casas de Oração e horários de culto da CCB no Brasil.
problema: Localizar rapidamente uma Casa de Oração próxima com culto em andamento ou no dia desejado é difícil para pessoas de 25 a 80 anos e em celulares simples quando a consulta exige múltiplos menus ou carrega muitos marcadores pesados.
objetivo: Oferecer consulta visual imediata em mapa tela cheia, acessível e ultraleve, cobrindo o Brasil inteiro com foco em simplicidade, privacidade estrita e custo operacional zero no plano gratuito da Cloudflare.
publico: Membros e visitantes da Congregação Cristã no Brasil (25 a 80 anos, inclusive baixa familiaridade digital e aparelhos de entrada) e equipe técnica interessada em reutilizar o módulo de mapa.
status: MVP funcional
atualizado_em: '2026-12-25T19:23:30-03:00'
tecnologias:
- React 18
- TypeScript
- Vite
- Leaflet
- HTML5 Canvas 2D
- Rust
- WebAssembly (WASM)
- Cloudflare Workers
- Cloudflare D1 (SQLite)
- Kotlin / Jetpack Compose
- MapLibre Native Android
- Rust JNI
progresso:
  percentual: 99
  confianca: alta
  escopo: 'MVP web responsivo (PWA) + módulo <ChurchMapModule /> + API espacial Cloudflare Workers/D1 + motor Rust/WASM publicados, auditados e testados em navegador real.'
  marcos:
  - nome: Mapa, UX acessível e módulo desacoplado
    peso: 30
    atingimento: 100
    evidencia: src/modules/church-map/ChurchMapModule.tsx, ChurchDetailSheet.tsx e TodayFeedView.tsx implementam mapa tela cheia com gaveta puxável mobile, 2 colunas desktop, A-/A+ até 1,32x e filtros Hoje/Dias/Todas sincronizados.
  - nome: Motor de horários Rust/WASM e renderização Canvas
    peso: 25
    atingimento: 100
    evidencia: rust/ccb-core compilado para ccb_core.wasm (20,86 kB gzip) com cargo test 5/5 (incluindo recorrências quinzenais por bitmask) e ChurchSpriteLayer.ts em canvas único 60fps com propostas A1 e B1+B3.
  - nome: Backend espacial Cloudflare Workers + D1 e cache 3 camadas
    peso: 20
    atingimento: 95
    evidencia: worker/index.ts e functions/api/ publicados em https://mapa.cultosccb.workers.dev com tiles 0,5° x 0,5°, Edge Cache 24h e 21.953 comuns ativas; lote final de 68 comuns e recorrências quinzenais aguarda reset diário da cota gratuita de escrita do D1.
  - nome: Qualidade, segurança OWASP e ensaio com personas
    peso: 15
    atingimento: 100
    evidencia: docs/VALIDACAO.md registra cabeçalhos OWASP, autenticação constant-time em /api/admin/churches, npm run build limpo e 4 personas revalidadas em Chromium headless sem erros de console ou sobreposições.
  - nome: Documentação, privacidade Zero-PII e publicação aberta
    peso: 10
    atingimento: 100
    evidencia: Repositório público em https://github.com/fabiamdamaceno/cultos-ccb (MIT) com README.md, SECURITY.md, CONTRIBUTING.md, docs/ARQUITETURA.md e docs/DEPLOY_CLOUDFLARE.md livres de PII e scripts de coleta.
esforco:
  horas_investidas: null
  origem_investidas: Desconhecida. Não há apontamento explícito de horas pelo responsável.
  confianca_investidas: indeterminada
  horas_restantes_min: 1
  horas_restantes_max: 2
  origem_restantes: Carga final dos 7 lotes SQL no D1 após o reset diário da cota gratuita de escrita (21h BRT) e re-geocodificação opcional de 37 endereços em São Paulo.
  confianca_restantes: alta
  complexidade: alta
valor:
  principal: Encontrar rapidamente uma Casa de Oração próxima com culto acontecendo agora ou hoje, sem instalar aplicativo e com leitura confortável em celulares simples.
  tecnico: Renderização de mapas densos em Canvas 60fps sobre Leaflet, motor Rust compartilhado entre WebAssembly e Android JNI, particionamento espacial por tiles e cache em 3 camadas no plano gratuito da Cloudflare.
  educacional: Engenharia de desempenho frontend/mobile, acessibilidade WCAG AA para público sênior, segurança OWASP em Workers e validação com personas reais em Chromium CDP.
  operacional: Aplicação em produção com custo zero mensal, estimada para 15 a 20 mil visitas/dia no plano gratuito da Cloudflare, e módulo React pronto para embutir em outros aplicativos.
  comercial: Iniciativa comunitária gratuita e aberta (licença MIT), sem finalidade comercial.
  hipotese_comercial: null
criterios:
  aprendizado:
    nivel: alto
    justificativa: Integra Rust/WASM, Canvas 2D HiDPI, Cloudflare Workers/D1 com cache espacial em 3 camadas, Kotlin Compose/MapLibre e testes reais via Chromium CDP.
  utilidade:
    nivel: alto
    justificativa: Resolve uma necessidade concreta da irmandade, serve como referência prática enviada à equipe de TI oficial e funciona direto no navegador sem instalação.
  comercial:
    nivel: baixo
    justificativa: Projeto comunitário sem fins lucrativos sob licença MIT.
  portfolio:
    nivel: alto
    justificativa: Produto completo no ar, repositório público limpo com Zero-PII, documentação arquitetural, auditoria OWASP/SRE e evidências reais de testes em navegador.
prontidao:
  apresentacao:
    nivel: pronto
    condicao: Demo pública em https://mapa.cultosccb.workers.dev, repositório público limpo, diagramas exportados e capturas ao vivo em docs/evidencias/.
  mvp:
    nivel: pronto
    condicao: Web PWA, API Cloudflare Workers/D1, motor Rust/WASM, segurança OWASP e ensaios de usabilidade completos e publicados.
  uso_real:
    nivel: pronto
    condicao: Em produção com 21.953 comuns ativas; executar a carga complementar de 68 comuns e recorrências quinzenais após o reset diário de escrita do D1 (21h BRT).
pendencias:
- prioridade: 1
  categoria: dados e implantação
  objetivos:
  - uso_real
  horas_min: 0.5
  horas_max: 1
  acao: Executar a carga complementar no Cloudflare D1 após o reset diário de cota (21h BRT) para atingir 22.021 comuns com recorrências quinzenais e validar /api/health.
- prioridade: 2
  categoria: qualidade de dados
  objetivos:
  - uso_real
  horas_min: 0.5
  horas_max: 1
  acao: Re-geocodificar 37 comuns da capital paulista atualmente agrupadas no centróide da Praça da Sé caso o site continue em operação contínua.
proximo_passo: Executar a carga final complementar no Cloudflare D1 após 21h BRT e conferir /api/health com 22.021 comuns ativas.
consolidacao: ''
relacoes: []
referencias:
- caminho: README.md
  descricao: Visão geral, recursos, política Zero-PII, execução local e embutimento do módulo React
  tipo: documento
- caminho: docs/ARQUITETURA.md
  descricao: Arquitetura de tiles espaciais, cache em 3 camadas, Rust/WASM, Canvas 60fps e diagramas Mermaid
  tipo: documento
- caminho: docs/VALIDACAO.md
  descricao: Evidências de build, testes Rust, endurecimento OWASP, capacidade estimada e ensaios com 4 personas
  tipo: documento
- caminho: docs/DEPLOY_CLOUDFLARE.md
  descricao: Guia de configuração e publicação no plano gratuito da Cloudflare (Workers + D1)
  tipo: documento
- caminho: SECURITY.md
  descricao: Política estrita de privacidade (Zero PII) e controles OWASP implementados
  tipo: documento
- caminho: src/modules/church-map/components/ChurchSpriteLayer.ts
  descricao: Camada única em HTML5 Canvas 60fps com selos A1, redução densa B1+B3 e hit-testing acessível
  tipo: documento
- caminho: rust/ccb-core/src/lib.rs
  descricao: Motor compartilhado em Rust para horários, recorrências quinzenais por bitmask, Haversine e busca sem acento
  tipo: documento
- caminho: worker/index.ts
  descricao: Roteamento do Cloudflare Worker com headers OWASP e integração às rotas /api/*
  tipo: documento
- caminho: docs/diagramas/arquitetura.png
  descricao: Arquitetura do Cultos CCB (Web PWA, Android Nativo, Edge Cache, Worker e Cloudflare D1)
  tipo: visual
  papel: diagrama
  origem: docs/ARQUITETURA.md
  sha256_origem: a19fb2ebd033cec391b19815aff640d4570ccd922d6e6588634b7893bed4c2e8
- caminho: docs/diagramas/fluxo-carregamento.png
  descricao: Fluxo de carregamento espacial por zoom, cache LRU/Edge, motor Rust/WASM e Canvas 60fps
  tipo: visual
  papel: fluxo
  origem: docs/ARQUITETURA.md
  sha256_origem: a19fb2ebd033cec391b19815aff640d4570ccd922d6e6588634b7893bed4c2e8
- caminho: docs/evidencias/desktop-mapa.jpg
  descricao: Visão desktop em 2 colunas (1366 × 768) com mapa em produção e lista de hoje em São Paulo
  tipo: visual
- caminho: docs/evidencias/mobile-mapa-hoje.jpg
  descricao: Visão mobile tela cheia (390 × 720) com pinos de horário, botões A-/A+ e gaveta inferior puxável
  tipo: visual
- caminho: docs/evidencias/mobile-zoom-brasil.jpg
  descricao: Visão mobile nacional com selos numéricos compactos (Proposta A1) somando 21.953 comuns ativas
  tipo: visual
---

# Cultos CCB

## Arquitetura

Confirmado no código e detalhado em `docs/ARQUITETURA.md` (diagramas em `docs/diagramas/arquitetura.png` e `docs/diagramas/fluxo-carregamento.png`):

- **Superfícies clientes:** Web PWA em React + TypeScript (`src/modules/church-map/`, módulo desacoplado `<ChurchMapModule />`) com renderização de marcadores em `<canvas>` único 60fps (`ChurchSpriteLayer.ts`) sobre Leaflet + tiles cartográficos Esri ArcGIS; e protótipo Android nativo (`android-native/`) em Kotlin + Jetpack Compose + MapLibre Native.
- **Motor compartilhado em Rust:** `rust/ccb-core` compilado para `wasm32-unknown-unknown` (`ccb_core.wasm`, ~21 kB gzip) e Android JNI (`libccb_core.so`), com fallback equivalente em TypeScript (`scheduleEngine.ts`).
- **Carregamento espacial e cache em 3 camadas:** Navegador (`localStorage` LRU de 12 tiles) → Cloudflare Edge Cache (`caches.default`, TTL 24h por tile `0,5° × 0,5°` e clusters) → Cloudflare Worker (`worker/index.ts`, `functions/api/*`) → Cloudflare D1 SQLite (`idx_churches_tile` + `dataset_meta`).

## Capacidades confirmadas

- Mapa responsivo tela cheia no celular (gaveta inferior puxável, barra de busca flutuante, legenda sob demanda `?`) e visão em 2 colunas no desktop (`>= 860 px`).
- Sinalização visual de urgência em alto contraste WCAG AA (**Agora**, **Em breve <= 2h**, **Hoje**, **Outro dia**) e filtros sincronizados entre mapa e lista (**Hoje**, seleção múltipla **Dias**, **Todas**).
- Selos numéricos compactos em zoom nacional/estadual (Proposta A1) e redução adaptativa + micro-pontos em centros densos (Proposta B1+B3), sem poluir o mapa nem travar aparelhos de entrada.
- Motor Rust com testes unitários (`cargo test` 5/5) cobrindo recorrências mensais e quinzenais por bitmask, distância Haversine e busca sem acento em português.
- Controles rápidos `A-` / `A+` (até `1,32×`), alvos de toque mínimos de 44 px, navegação por teclado (`Escape`), rota em 1 toque (Google Maps/Waze) e compartilhamento formatado para WhatsApp.
- Endurecimento OWASP completo (`public/_headers`, CSP, HSTS, queries parametrizadas no D1, `ADMIN_TOKEN` constant-time via SHA-256) e política Zero-PII (zero nomes de ministério, telefones ou rastreamento de usuário).

## Demonstração e POC

Aplicação pública ativa em `https://mapa.cultosccb.workers.dev` (Cloudflare Workers + D1) com 21.953 comuns acessíveis no navegador em celular e desktop, além de código-fonte aberto em `https://github.com/fabiamdamaceno/cultos-ccb`. Para reproduzir localmente sem dados externos, executar `cloudflare/schema.sql` e `cloudflare/seed.example.sql` no Wrangler D1 local seguido de `npm run build && npx wrangler dev`.

## Evolução após o MVP

- Concluir o upload complementar de 68 comuns e recorrências quinzenais após o reset diário da cota gratuita de escrita do Cloudflare D1.
- Re-geocodificar 37 endereços da capital paulista atualmente agrupados no centróide da Praça da Sé.
- Eventual diálogo ou aproveitamento de ideias de UX/acessibilidade junto à equipe oficial de TI da CCB (proposta enviada em 25/12/2026 após a atualização 7.12.25 do aplicativo oficial).

## Evidências, limites e bloqueios

- **Confirmado em 25/12/2026 (`docs/VALIDACAO.md`):** `npm run build` (`tsc -b && vite build`) limpo (`32,54 kB` gzip + `20,86 kB` WASM); `cargo test -p ccb-core` 5/5 passando; `GET https://mapa.cultosccb.workers.dev/api/health` retornando HTTP 200 (`ok: true`, `storedChurches: 21953`); 4 cenários de persona revalidados em Chromium headless via CDP com 0 erros de console/página e 0 sobreposições.
- **Limites conhecidos:** a carga complementar final de 68 comuns + recorrências quinzenais no D1 remoto aguarda o reset diário de cota gratuita da Cloudflare (21h BRT); o projeto Android nativo em `android-native/` mantém apenas dataset público reduzido de exemplo no repositório aberto.
- **Desconhecido:** horas investidas (sem apontamento explícito do responsável).

## Histórico relevante

- `916bec8` · 2026-12-25 · Versão pública limpa do Cultos CCB (web PWA, Cloudflare D1, Rust/WASM e Android nativo), sem scripts de coleta nem dados pessoais, publicada em `https://github.com/fabiamdamaceno/cultos-ccb`.
- **2026-12-25:** Revisão geral (segurança OWASP, performance/SRE, UX/WCAG e ensaio real com 4 personas em Chromium), deploy de produção na Cloudflare (`https://mapa.cultosccb.workers.dev`), envio de resumo de insights à equipe de TI oficial e criação do índice vivo `AI_INDEX.md` com diagramas e capturas ao vivo.
