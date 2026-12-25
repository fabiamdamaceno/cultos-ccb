-- Dataset mínimo de exemplo (somente endereços e horários públicos) para testar localmente com Wrangler D1:
--   npx wrangler d1 execute cultos-ccb-db --local --file=cloudflare/schema.sql
--   npx wrangler d1 execute cultos-ccb-db --local --file=cloudflare/seed.example.sql

INSERT OR REPLACE INTO churches
  (id, name, neighborhood, city, state, address, lat, lng, tile, schedules_json, source, schedules_confirmed, notes, administration, updated_at)
VALUES
  ('sample-sp-bras', 'Brás (Central)', 'Brás', 'São Paulo', 'SP', 'Rua Visconde de Parnaíba, 1616 — Brás — São Paulo - SP', -23.5458, -46.6152, '-48_-94',
   '[{"id":"s1","type":"culto_oficial","days":[0,2,4,6],"startTime":"19:30","durationMinutes":75},{"id":"s2","type":"rjm","days":[0],"startTime":"10:00","durationMinutes":60}]',
   'relatorio_curado', 1, NULL, 'Exemplo público · SP', '2026-01-01'),
  ('sample-sp-ipiranga', 'Ipiranga', 'Ipiranga', 'São Paulo', 'SP', 'Rua Silva Bueno — Ipiranga — São Paulo - SP', -23.5912, -46.6063, '-48_-94',
   '[{"id":"s1","type":"culto_oficial","days":[0,3,5],"startTime":"19:30","durationMinutes":75},{"id":"s2","type":"rjm","days":[0],"startTime":"10:00","durationMinutes":60}]',
   'relatorio_curado', 1, NULL, 'Exemplo público · SP', '2026-01-01'),
  ('sample-pr-curitiba', 'Curitiba — Central', 'Centro', 'Curitiba', 'PR', 'Curitiba - PR', -25.4284, -49.2733, '-51_-99',
   '[{"id":"s1","type":"culto_oficial","days":[0,2,5],"startTime":"19:30","durationMinutes":75},{"id":"s2","type":"rjm","days":[0],"startTime":"10:00","durationMinutes":60}]',
   'relatorio_curado', 1, NULL, 'Exemplo público · PR', '2026-01-01'),
  ('sample-rj-tijuca', 'Tijuca', 'Tijuca', 'Rio de Janeiro', 'RJ', 'Tijuca — Rio de Janeiro - RJ', -22.9249, -43.2324, '-46_-87',
   '[{"id":"s1","type":"culto_oficial","days":[0,3,5],"startTime":"19:30","durationMinutes":75}]',
   'relatorio_curado', 1, NULL, 'Exemplo público · RJ', '2026-01-01'),
  ('sample-mg-bh', 'Belo Horizonte — Central', 'Centro', 'Belo Horizonte', 'MG', 'Belo Horizonte - MG', -19.9191, -43.9386, '-40_-88',
   '[{"id":"s1","type":"culto_oficial","days":[0,2,4,6],"startTime":"19:30","durationMinutes":75}]',
   'relatorio_curado', 1, NULL, 'Exemplo público · MG', '2026-01-01'),
  ('sample-ba-salvador', 'Salvador — Central', 'Centro', 'Salvador', 'BA', 'Salvador - BA', -12.9718, -38.5011, '-26_-78',
   '[{"id":"s1","type":"culto_oficial","days":[0,3,5],"startTime":"19:30","durationMinutes":75}]',
   'relatorio_curado', 1, NULL, 'Exemplo público · BA', '2026-01-01'),
  ('sample-al-maceio', 'Maceió — Central', 'Centro', 'Maceió', 'AL', 'Maceió - AL', -9.6658, -35.7353, '-20_-72',
   '[{"id":"s1","type":"culto_oficial","days":[0,2,5],"startTime":"19:30","durationMinutes":75}]',
   'relatorio_curado', 1, NULL, 'Exemplo público · AL', '2026-01-01'),
  ('sample-df-brasilia', 'Brasília — Plano Piloto', 'Asa Sul', 'Brasília', 'DF', 'Brasília - DF', -15.7939, -47.8828, '-32_-96',
   '[{"id":"s1","type":"culto_oficial","days":[0,3,5],"startTime":"19:30","durationMinutes":75}]',
   'relatorio_curado', 1, NULL, 'Exemplo público · DF', '2026-01-01');

INSERT OR REPLACE INTO dataset_meta (key, value) VALUES ('version', 'sample-1');
INSERT OR REPLACE INTO dataset_meta (key, value) VALUES ('stored_count', '8');
