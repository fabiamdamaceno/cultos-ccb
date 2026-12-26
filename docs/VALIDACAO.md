# Validação Técnica e de Usabilidade — Cultos CCB

Este documento registra as verificações objetivas executadas sobre o código, a segurança, o desempenho e a experiência de uso do **Cultos CCB**.

## 1. Compilação e Testes Automatizados

- **Frontend TypeScript + Vite (`npm run build`):** compilação estrita (`tsc -b && vite build`) sem erros, produzindo bundle principal de `~32,5 kB` gzip + módulo WebAssembly `ccb_core.wasm` de `20,86 kB` gzip.
- **Motor Rust (`npm run test:rust`):** `cargo test -p ccb-core` com **5/5 testes passando** (`0` falhas), cobrindo:
  - recorrências mensais e quinzenais por bitmask (ex.: *"1º e 3º domingo"*, *"2ª e 4ª quarta"*);
  - normalização sem acentos em português (`fold_pt_lower`);
  - distância Haversine;
  - classificação de urgência temporal (`live`, `soon`, `today`, `tomorrow`, `later`);
  - priorização da comum mais próxima na Lista de Hoje.
- **Servidor local Rust (`rust/ccb-server`):** compilação sem avisos após correções de prevenção contra *path traversal*.

## 2. Revisões de Segurança, Privacidade e Desempenho

- **Cabeçalhos OWASP:** `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy` e `Permissions-Policy` aplicados na borda (`public/_headers`) e nas respostas JSON do Worker (`worker/index.ts`).
- **Endurecimento da API:** consultas parametrizadas (`.bind(...)`) no D1, validação de coordenadas dentro dos limites do Brasil (`400` para tiles inválidos), respostas JSON consistentes `404`/`405` em `/api/*` e autenticação em tempo constante via SHA-256 (`ADMIN_TOKEN`) sem `CORS *` em `POST /api/admin/churches`.
- **Privacidade (Zero PII):** armazenamento restrito a endereços e horários públicos das Casas de Oração; nenhum nome de ministério, telefone ou coordenada de usuário é gravado no servidor.
- **Capacidade estimada no plano gratuito Cloudflare:** cache em 3 camadas (`localStorage` LRU → Edge Cache `caches.default` → D1) dimensionado para suportar ~200–500 usuários simultâneos por minuto (~15.000–20.000 visitas/dia antes de atingir o teto gratuito de 100 mil requisições/dia do Worker, mantendo leituras do D1 abaixo de 2% da cota).

## 3. Ensaio em Navegador Real (4 Personas no Chromium Headless)

A versão compilada (`dist/`) foi exercitada em Chromium headless via Chrome DevTools Protocol (CDP) em quatro cenários contrastantes de uso real, todos revalidados após correções com **0 erros de console, 0 erros de página, 0 sobreposições de controles e 0 alvos de toque abaixo do mínimo**:

1. **Idosa em celular compacto (`360 × 640`, fonte `A+` no máximo, 19:15):** validou abertura, ampliação tipográfica sem corte, abertura de detalhe com rodapé fixo de ações (*Traçar Rota no GPS*, *Compartilhar*, *Ver ficha completa*) e expansão suave da ficha.
2. **Usuário sem GPS às 22:45 (`390 × 720`, GPS negado, busca por Curitiba):** validou aviso não sobreposto aos botões de zoom/GPS, troca para filtro de amanhã, abertura da cidade em `zoom: 12` e sincronização entre filtro do mapa e *Ver lista*.
3. **Usuário em região densa, zoom nacional e metrô offline (`390 × 720`, Centro de SP):** validou renderização densa sem travamento, selos numéricos nacionais sem ponto azul solto, contagem real no rodapé, busca sem acentos e tolerância ao modo offline.
4. **Usuário em desktop (`1366 × 768`, teclado + `Escape`, busca por Londrina):** validou layout em 2 colunas, navegação por teclado, fonte ampliada e retorno limpo à lista.

## 4. Publicação em Produção

- **URL ativa:** https://mapa.cultosccb.workers.dev (Cloudflare Worker + Static Assets + D1).
- **Verificação ao vivo (`GET /api/health` e `GET /api/churches/clusters?level=state` em 26/12/2026):** HTTP `200`, `ok: true`, `engine: "cloudflare-d1"`, `storedChurches: 22021` (`version: "1798254800000"`) cobrindo os **27 estados + DF**, com `21.886` comuns (`99,39%`) de horários confirmados e `546` com regras de recorrência quinzenal/mensal.
- **Observações de escopo:** a versão Android nativa (`android-native/`) mantém dataset reduzido de exemplo no repositório público; 37 endereços da capital paulista permanecem mapeados por aproximação central e podem ser refinados caso haja manutenção contínua futura.
