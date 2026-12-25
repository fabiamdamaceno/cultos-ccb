-- Schema Cloudflare D1 (SQLite) para o Cultos CCB
-- Fonte central das Casas de Oração fora do código do site e do app

CREATE TABLE IF NOT EXISTS churches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  neighborhood TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  tile TEXT NOT NULL DEFAULT '',
  schedules_json TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL DEFAULT 'relatorio_curado',
  schedules_confirmed INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  administration TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_churches_lat_lng ON churches(lat, lng);
CREATE INDEX IF NOT EXISTS idx_churches_state_city ON churches(state, city);
CREATE INDEX IF NOT EXISTS idx_churches_tile ON churches(tile);

CREATE TABLE IF NOT EXISTS dataset_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO dataset_meta (key, value) VALUES ('version', '1');
