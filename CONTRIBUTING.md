# Como Contribuir

Obrigado pelo interesse em melhorar o **Cultos CCB**! Este guia resume os princípios do projeto e como enviar contribuições limpas.

## Princípios do Projeto

1. **Simplicidade para 25 a 80 anos:** qualquer nova interface precisa ser legível com `A+` (`1,32×`), ter alvos de toque `≥ 44px` e evitar menus ou siglas confusas.
2. **Performance em celulares simples:** mantenha o bundle leve, evite criar centenas de elementos DOM no mapa (use `ChurchSpriteLayer.ts` em `<canvas>`) e respeite os limites de cache/RAM.
3. **Privacidade estrita (Zero PII):** nunca inclua nomes de ministério, telefones ou dados pessoais em código, seeds ou PRs.
4. **Módulo desacoplado:** mantenha o núcleo do mapa isolado em `src/modules/church-map/` para continuar facilmente embutível em outros aplicativos.

## Fluxo de Desenvolvimento

```bash
# 1. Instale as dependências
npm install

# 2. Crie sua branch a partir da main
git checkout -b feat/minha-melhoria

# 3. Rode localmente
npm run dev

# 4. Antes de abrir o PR, valide build e testes
npm run build
npm run test:rust
```

## O Que NÃO Commitar

- Segredos (`.env`, `.dev.vars`, tokens da Cloudflare).
- Datasets locais massivos e scripts privados (`server/data/`, `cloudflare/seed_batches/`, `local-scripts/`).
- Artefatos compilados (`dist/`, `rust/target/`, `android-native/app/build/`, `.wrangler/`).

O `.gitignore` já bloqueia todos esses diretórios automaticamente.
