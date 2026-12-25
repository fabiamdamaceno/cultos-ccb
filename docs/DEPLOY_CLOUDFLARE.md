# Deploy **Cultos CCB** na Cloudflare (Workers + Static Assets + D1)

Arquitetura 100% compatível com o plano gratuito da Cloudflare (**R$ 0/mês**, sem hibernar).

---

## 1. Configuração inicial (1ª vez)

```bash
npx wrangler login
npx wrangler d1 create cultos-ccb-db
```

Copie o modelo [wrangler.toml.example](../wrangler.toml.example) para `wrangler.toml` e preencha o `database_id` retornado acima (`wrangler.toml` fica ignorado no `.gitignore`).

Em seguida, crie o schema e (opcionalmente) carregue o seed de exemplo:

```bash
npx wrangler d1 execute cultos-ccb-db --remote --file=cloudflare/schema.sql
npx wrangler d1 execute cultos-ccb-db --remote --file=cloudflare/seed.example.sql
```

---

## 2. Publicar o site (1 comando)

```bash
npm run deploy:cf
```

*(Executa `npm run build && npx wrangler deploy`, publicando o front-end `dist/`, os headers de segurança `public/_headers` e o Worker `/api/*` vinculado ao D1.)*

---

## 3. Atualizar comuns no banco D1 (sem redeploy do site)

### Via geração de SQL a partir de um JSON local
```bash
node cloudflare/generate-seed-sql.mjs --input minhas_comuns.json
npx wrangler d1 execute cultos-ccb-db --remote --file=cloudflare/seed.sql
```

### Via API administrativa protegida (`POST /api/admin/churches`)
1. Defina o segredo (1 vez):
   ```bash
   npx wrangler secret put ADMIN_TOKEN
   ```
2. Envie o JSON de comuns (máx. 500 por requisição, até 1 MB):
   ```bash
   curl -X POST "https://<SEU-WORKER>.workers.dev/api/admin/churches" \
     -H "Authorization: Bearer <SEU_ADMIN_TOKEN>" \
     -H "Content-Type: application/json" \
     --data-binary @minha_cidade.json
   ```

---

## 4. Consultar contagem no D1 pelo terminal

```bash
npx wrangler d1 execute cultos-ccb-db --remote --command="SELECT state, COUNT(*) AS total FROM churches GROUP BY state ORDER BY total DESC;"
```

## 5. Rodar localmente com Wrangler D1

```bash
npx wrangler d1 execute cultos-ccb-db --local --file=cloudflare/schema.sql
npx wrangler d1 execute cultos-ccb-db --local --file=cloudflare/seed.example.sql
npm run build
npx wrangler dev
```
