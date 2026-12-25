# Cultos CCB · Mapa de Cultos no Brasil

Aplicação web responsiva (PWA) e módulo React desacoplado para visualizar no mapa as **Casas de Oração da Congregação Cristã no Brasil (CCB)** com dias e horários de culto, pensado para funcionar rápido e com clareza para pessoas de **25 a 80 anos** — inclusive em celulares simples.

**Protótipo navegável:** [https://mapa.cultosccb.workers.dev](https://mapa.cultosccb.workers.dev)

> **Aviso de projeto comunitário independente:** este repositório é uma iniciativa independente de código aberto, **sem vínculo oficial** com a administração da Congregação Cristã no Brasil. O código e o módulo `<ChurchMapModule />` foram estruturados para poderem ser integrados ou servir de referência para o aplicativo oficial caso haja interesse da equipe responsável.

---

## Principais Recursos

- **Mapa em tela cheia (Mobile & Desktop):**
  - **Mobile:** layout estilo mapa (topo flutuante com busca de cidade e ajuste de letra `A-` / `A+`, chips `Hoje` / `Dias ▾` / `Todas`, legenda sob demanda `?` e gaveta puxável com a Lista de Hoje).
  - **Desktop (`≥ 860px`):** visão em 2 colunas com lista/detalhes à esquerda e mapa panorâmico à direita.
- **Sinais visuais claros de horário (WCAG AA):**
  - **Agora** (`#0A6850`) · **Em breve (≤ 2h)** (`#B45309`) · **Hoje** (`#033D60`) · **Outro dia** (`#DCE2EC`)
- **Filtro flexível por dias da semana:** `Hoje`, seleção múltipla `Dias ▾` (Dom..Sáb) ou `Todas`.
- **Visualização sem poluição em qualquer zoom:**
  - **Brasil (`≤ 6`) e Estados (`7–8`):** selos numéricos compactos (Proposta A1) sem repetir nomes já visíveis no mapa.
  - **Regiões densas (`11–13`, ex.: Centro de SP):** escala adaptativa + foco nos cultos urgentes e micro-pontos de fundo (Proposta B1 + B3), abrindo gotas completas ao aproximar (`14–15+`).
- **Rota em 1 toque e compartilhamento:** abre direto no Google Maps / Waze e compartilha horários + endereço pelo WhatsApp.
- **Acessibilidade:** controles `A-` / `A+` (até `1,32×`), zoom nativo liberado (`WCAG 1.4.4`), alvos de toque `≥ 44px`, navegação por teclado (`ESC`) e atributos ARIA.
- **Ultra-leve e rápido:**
  - Motor de horários e busca sem acento compilado em **Rust → WebAssembly (`~20 kB` gzip)**.
  - Renderização de centenas de pinos em **1 único `<canvas>` HiDPI a 60fps**.
  - **Cache em 3 camadas:** LRU espacial no navegador (`localStorage`) → Cloudflare Edge Cache por tile `0.5° × 0.5°` → Cloudflare D1 (SQLite).

---

## Política Estrita de Privacidade (Zero PII)

Este projeto armazena e exibe **exclusivamente dados públicos institucionais de localização e horários de culto**:
- Nome da Casa de Oração, endereço público, cidade/UF, coordenadas e dias/horários de culto (Culto Oficial, RJM, Mocidade, Ensaios, Libras).
- **Nunca** coleta, armazena ou expõe nomes de Ministério (Anciães, Diáconos, Cooperadores) nem telefones.

Veja mais detalhes em [SECURITY.md](SECURITY.md).

---

## Arquitetura do Repositório

```text
.
├── src/                        # Frontend React + TypeScript + Vite
│   ├── modules/church-map/     # Módulo desacoplado e plugável (<ChurchMapModule />)
│   │   ├── components/         # Mapa, Canvas 60fps (ChurchSpriteLayer), ficha e filtros
│   │   ├── data/               # Provider espacial (tiles 0.5° + LRU cache + fallback)
│   │   ├── engine/             # Regras de horário, geo, bridge Rust/WASM e ações nativas
│   │   └── wasm/               # Binário Rust compilado (ccb_core.wasm)
│   └── views/                  # Lista de Hoje (TodayFeedView)
├── worker/                     # Cloudflare Worker (roteamento /api/* + assets estáticos)
├── functions/api/              # Handlers HTTP: /health, /churches/tiles, /clusters, /admin
├── cloudflare/                 # Schema D1 SQLite, migrações e seed de exemplo
├── rust/                       # Workspace Rust (ccb-core, ccb-wasm, ccb-android, ccb-server)
├── android-native/             # App Android 100% nativo (Kotlin + Compose + MapLibre + Rust JNI)
└── docs/                       # Documentação técnica e de deploy
```

Leia a documentação técnica detalhada em [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

---

## Como Rodar Localmente

### Pré-requisitos
- Node.js `20+`
- *(Opcional)* Rust (`cargo` + target `wasm32-unknown-unknown`) se for alterar `rust/ccb-core`
- *(Opcional)* Conta gratuita na Cloudflare (`wrangler`) para testar com D1 local

### 1. Instalar dependências e subir com Cloudflare Worker + D1 local (recomendado)

```bash
npm install

# Copie o modelo de configuração do Wrangler
cp wrangler.toml.example wrangler.toml

# Crie e popule o banco D1 local com as 8 comuns públicas de exemplo
npx wrangler d1 execute cultos-ccb-db --local --file=cloudflare/schema.sql
npx wrangler d1 execute cultos-ccb-db --local --file=cloudflare/seed.example.sql

# Compile o frontend e inicie o Worker local (API + SPA juntos)
npm run build
npx wrangler dev
```

### 2. Desenvolvimento rápido com hot-reload (Vite)

```bash
npm run dev
```

Acesse `http://localhost:5173` (o Vite encaminha `/api/*` para `http://127.0.0.1:3001`, onde você pode rodar `npm run server:node` ou `npm run server`).

### 3. Rodar testes e checagem de tipos

```bash
npm run build       # TypeScript (tsc -b) + Vite production build
npm run test:rust   # Testes unitários do motor de horários/distância em Rust
```

---

## Deploy na Cloudflare (Plano Gratuito)

O projeto foi desenhado para rodar 100% no plano gratuito de **Cloudflare Workers + Static Assets + D1**:

```bash
npx wrangler login
npx wrangler d1 create cultos-ccb-db
# Cole o database_id gerado em wrangler.toml
npx wrangler d1 execute cultos-ccb-db --remote --file=cloudflare/schema.sql
npm run deploy:cf
```

Guia completo em [docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md).

---

## Como Embutir o Módulo em Outro App React

O mapa é um componente isolado que aceita qualquer fonte de dados implementando `ChurchDataProvider`:

```tsx
import { ChurchMapModule, ChurchDataProvider } from './modules/church-map';

const meuProviderOficial: ChurchDataProvider = {
  async getInitialChurches() {
    // Retorne a lista vinda da API / banco local do aplicativo hospedeiro
    return [];
  },
};

export function AbaMapaIntegrada() {
  return <ChurchMapModule provider={meuProviderOficial} height="100%" />;
}
```

---

## Contribuição e Licença

- Contribuições são bem-vindas! Veja [CONTRIBUTING.md](CONTRIBUTING.md).
- Distribuído sob a licença **MIT** — veja [LICENSE](LICENSE).
