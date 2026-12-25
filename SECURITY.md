# Política de Segurança e Privacidade

## Compromisso Zero-PII (Privacidade em Primeiro Lugar)

Este projeto exibe **somente informações públicas** de localização e dias/horários de culto das Casas de Oração.
É estritamente proibido incluir no código, no banco de dados, em pull requests ou em issues:
- Nomes ou dados pessoais de integrantes do Ministério (Anciães, Diáconos, Cooperadores).
- Números de telefone pessoais ou institucionais.
- Chaves de API, tokens Cloudflare (`CLOUDFLARE_API_TOKEN`, `ADMIN_TOKEN`) ou credenciais.

## Controles de Segurança Implementados (OWASP)

- **SQL Injection (A03):** todas as consultas ao Cloudflare D1 utilizam prepared statements com `.bind(...)` e validação estrita de formato para chaves de tile (`/^-?\d{1,3}_-?\d{1,3}$/`), UF e limites geográficos.
- **XSS e CSP (A03/A05):** nenhum uso de `dangerouslySetInnerHTML`, `eval` ou `innerHTML` no frontend; `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` e `Strict-Transport-Security` aplicados na borda CDN (`public/_headers`) e nas rotas `/api/*`.
- **Autenticação Administrativa (A01/A02):** `POST /api/admin/churches` exige `ADMIN_TOKEN` via secret da Cloudflare, validado em tempo constante via SHA-256 (`timingSafeEqualStr`), sem `Access-Control-Allow-Origin: *`, com limite de payload (`1 MB`) e de itens por lote (`500`).
- **Exposição de Erros (A05):** erros internos (`500`) registram detalhes apenas nos logs do Worker e retornam mensagens genéricas ao cliente.
- **Privacidade do Usuário:** a localização GPS é usada exclusivamente no navegador para centralizar o mapa e ordenar distâncias; nenhuma coordenada do usuário é gravada em banco de dados ou enviada para analytics.

## Como Reportar uma Vulnerabilidade

Se encontrar qualquer falha de segurança ou vazamento acidental de dados pessoais:
1. **Não** abra uma issue pública com detalhes exploráveis ou dados sensíveis.
2. Utilize a aba **Security Advisories** do repositório no GitHub (ou entre em contato diretamente com o mantenedor) descrevendo os passos para reprodução.
3. Responderemos o mais rápido possível para validar e corrigir o problema.
