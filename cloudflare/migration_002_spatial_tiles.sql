-- Migração 002: Coluna espacial `tile` (grade fixa 0.5° × 0.5° ≈ 55km) + índice B-Tree
-- Permite consultas O(log N) por quadrante (`WHERE tile IN (...)`) com cache >95% na CDN Cloudflare!

ALTER TABLE churches ADD COLUMN tile TEXT NOT NULL DEFAULT '';

UPDATE churches
SET tile = (CAST(lat * 2 AS INTEGER) - (lat * 2 < CAST(lat * 2 AS INTEGER)))
           || '_' ||
           (CAST(lng * 2 AS INTEGER) - (lng * 2 < CAST(lng * 2 AS INTEGER)))
WHERE tile = '';

CREATE INDEX IF NOT EXISTS idx_churches_tile ON churches(tile);

-- Garante compatibilidade automática caso algum processo antigo insira sem informar `tile`
CREATE TRIGGER IF NOT EXISTS trg_churches_tile_ins
AFTER INSERT ON churches
WHEN NEW.tile = ''
BEGIN
  UPDATE churches
  SET tile = (CAST(NEW.lat * 2 AS INTEGER) - (NEW.lat * 2 < CAST(NEW.lat * 2 AS INTEGER)))
             || '_' ||
             (CAST(NEW.lng * 2 AS INTEGER) - (NEW.lng * 2 < CAST(NEW.lng * 2 AS INTEGER)))
  WHERE id = NEW.id;
END;
