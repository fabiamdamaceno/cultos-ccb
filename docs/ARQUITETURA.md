# Arquitetura Técnica — Cultos CCB

Este documento descreve como os dados, o cache, a engine de horários e a renderização do mapa funcionam juntos para entregar carregamento instantâneo com custo zero no plano gratuito da Cloudflare.

## Visão Geral

Diagrama exportado em [diagramas/arquitetura.png](diagramas/arquitetura.png).

```mermaid
flowchart LR
    Web["Web PWA (React + Canvas 60fps + Rust/WASM)"]
    Android["Android Nativo (Kotlin Compose + MapLibre + Rust JNI)"]
    LS["Navegador localStorage (LRU 12 tiles)"]
    Edge["Cloudflare Edge Cache (caches.default + _headers OWASP)"]
    Worker["Cloudflare Worker (worker/index.ts + functions/api/*)"]
    D1["Cloudflare D1 SQLite (índice espacial tile + dataset_meta)"]
    Tiles["Esri ArcGIS Map Tiles (CDN)"]

    Web --> LS
    Web --> Tiles
    Web --> Edge
    Android --> Edge
    Edge -- "Cache MISS" --> Worker
    Worker --> D1
```

## Fluxo de Carregamento Espacial e Renderização

Diagrama exportado em [diagramas/fluxo-carregamento.png](diagramas/fluxo-carregamento.png).

```mermaid
flowchart LR
    Input["Abertura, busca, pan ou zoom"] --> Zoom{"Nível de zoom"}
    Zoom -- "zoom ≤ 8 (Brasil/Estados)" --> Clusters["GET /api/churches/clusters"]
    Clusters --> Seals["Selos numéricos compactos (Proposta A1)"]
    Zoom -- "zoom ≥ 9 (Cidades/Bairros)" --> Grid["Grade espacial 0,5° × 0,5° (3×3 inicial + buffer direcional)"]
    Grid --> Cache{"localStorage LRU"}
    Cache -- "HIT (0 ms)" --> Engine["Rust/WASM (horários, urgência e busca sem acento)"]
    Cache -- "MISS" --> ApiTiles["GET /api/churches/tiles (Edge 24h → D1)"]
    ApiTiles --> Engine
    Engine --> Canvas["Canvas HiDPI 60fps (B1+B3 em áreas densas / gotas ao aproximar)"]
```

## 1. Grade Espacial (`0.5° × 0.5°`) e Cache em 3 Camadas

Para evitar baixar o banco inteiro do Brasil (~8 MB) no celular do usuário:

1. **Particionamento por Tile Espacial (`tile = floor(lat * 2) + "_" + floor(lng * 2)`):**
   - Cada tile cobre `~55 km × 55 km`.
   - Na abertura do site, o cliente solicita uma grade `3×3` (**9 tiles ≈ 60–80 km em todas as direções**) em uma única requisição `GET /api/churches/tiles?k=...`.
   - Ao arrastar o mapa, [spatialTiles.ts](../src/modules/church-map/data/spatialTiles.ts) aplica buffer de `+35%` e pré-carregamento direcional de `+45%` na direção do movimento, com deduplicação in-flight.
2. **Camada 1 — Navegador (`localStorage` LRU):**
   - [localStore.ts](../src/modules/church-map/data/localStore.ts) guarda os 12 tiles mais recentes (máx. ~1.200 comuns) e a última localização conhecida (`0ms` no boot).
   - Na abertura da sessão, consulta `/api/health` (cacheado na borda) para comparar `version` do D1 e invalidar silenciosamente tiles antigos sem piscar o mapa.
3. **Camada 2 — Cloudflare Edge Cache (`caches.default`):**
   - Cada tile individual é salvo sob a chave versionada `/v/<version>/tile/<key>` com TTL de `24h` (incluindo *negative caching* para tiles vazios no mar/zonas rurais).
   - `GET /api/health` e `GET /api/churches/clusters` também são cacheados na borda e na memória do isolate (`45s–60s`), evitando `SELECT COUNT(*)` repetidos no D1.
4. **Camada 3 — Cloudflare D1 (SQLite):**
   - Índice B-Tree `idx_churches_tile` atende apenas os tiles que deram `MISS` na borda em um único `WHERE tile IN (...)`.

## 2. Engine de Horários em Rust (WASM + Android JNI)

A mesma crate `rust/ccb-core` é compilada para:
- **Web (`wasm32-unknown-unknown`):** `ccb_core.wasm` (~20 kB gzip) avalia urgência (`live`, `soon`, `today`, `tomorrow`, `later`) e busca sem acento em `< 1 ms`.
- **Android (`aarch64` / `armv7`):** `libccb_core.so` via JNI no app nativo Kotlin + Jetpack Compose + MapLibre (`android-native/`).

Caso o WASM não esteja disponível em algum navegador legado, há fallback automático equivalente em TypeScript ([scheduleEngine.ts](../src/modules/church-map/engine/scheduleEngine.ts)).

## 3. Renderização do Mapa em `<canvas>` Único (60fps)

Em vez de criar centenas de marcadores DOM do Leaflet (que travam celulares antigos), [ChurchSpriteLayer.ts](../src/modules/church-map/components/ChurchSpriteLayer.ts) desenha todos os marcadores em um único `<canvas>` sincronizado com a matriz de transformações do Leaflet:

- **`zoom ≤ 6` (Brasil) e `zoom 7–8` (Estados):** selos numéricos compactos (Proposta A1) com fusão automática de contagens em colisões.
- **`zoom 9–10`:** pontos limpos coloridos por urgência.
- **`zoom 11–13` (regiões densas):** mini-gotas espaçadas para cultos prioritários (`Agora` / `Em breve`) com anti-colisão de etiquetas + pontos discretos de fundo para o restante.
- **`zoom 14–15+` (bairro/rua):** gotas completas Proposta B com horários.
- **Hit-testing acessível:** área clicável mínima `≥ 44×44 px` escolhendo o alvo mais próximo do ponto exato tocado.

## 4. Endpoints da API

| Rota | Método | Cache | Descrição |
| :--- | :---: | :---: | :--- |
| `/api/health` | `GET` | Edge 60s + Isolate 45s | Status, versão atual do dataset e contagem total |
| `/api/churches/tiles?k=...` | `GET` | Edge 24h/tile + ETag | Busca até 24 tiles espaciais por requisição |
| `/api/churches/clusters?level=state\|city` | `GET` | Edge 24h + ETag | Agregações por estado (27) ou polos municipais |
| `/api/churches` | `GET` | Edge 1h + ETag | Compatibilidade legada (bbox até `2.5°` ou `state`) |
| `/api/churches/region` | `GET` | Edge 1h | Compatibilidade legada por bbox (`≤ 2.5°`) |
| `/api/admin/churches` | `POST` | `no-store` (sem CORS `*`) | Upsert administrativo protegido por `ADMIN_TOKEN` (constant-time) |
