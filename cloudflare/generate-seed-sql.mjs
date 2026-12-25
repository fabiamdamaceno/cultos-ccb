#!/usr/bin/env node
/**
 * Gera `cloudflare/seed.sql` (idempotente) a partir de um arquivo JSON de Casas de Oração.
 *
 * Uso:
 *   node cloudflare/generate-seed-sql.mjs --input caminho/para/churches.json
 *   npx wrangler d1 execute cultos-ccb-db --remote --file=cloudflare/seed.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const inputIdx = process.argv.indexOf('--input');
const inputPath =
  inputIdx !== -1 && process.argv[inputIdx + 1]
    ? path.resolve(process.cwd(), process.argv[inputIdx + 1])
    : path.join(ROOT, 'server/data/churches.json');
const outPath = path.join(__dirname, 'seed.sql');

if (!fs.existsSync(inputPath)) {
  console.error(`[seed] Arquivo JSON não encontrado: ${inputPath}`);
  console.error('Uso: node cloudflare/generate-seed-sql.mjs --input caminho/para/churches.json');
  console.error('Para testar localmente sem dataset externo, use cloudflare/seed.example.sql.');
  process.exit(1);
}

function sqlStr(v) {
  if (v === null || v === undefined || v === '') return 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

function sqlReqStr(v) {
  return `'${String(v ?? '').replace(/'/g, "''")}'`;
}

const raw = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const list = Array.isArray(raw) ? raw : Array.isArray(raw.churches) ? raw.churches : [];

const lines = [
  '-- Seed gerado automaticamente por cloudflare/generate-seed-sql.mjs',
  `-- Total de comuns: ${list.length}`,
  '',
];

for (const c of list) {
  if (!c || !c.id || !c.name || !Number.isFinite(Number(c.lat)) || !Number.isFinite(Number(c.lng))) {
    continue;
  }
  const schedJson = JSON.stringify(Array.isArray(c.schedules) ? c.schedules : []);
  const confirmed = c.schedulesConfirmed === false ? 0 : (Array.isArray(c.schedules) && c.schedules.length > 0 ? 1 : 0);
  const updated = c.updatedAt || new Date().toISOString().slice(0, 10);
  const tile = `${Math.floor(Number(c.lat) * 2)}_${Math.floor(Number(c.lng) * 2)}`;
  lines.push(
    `INSERT OR REPLACE INTO churches (id, name, neighborhood, city, state, address, lat, lng, tile, schedules_json, source, schedules_confirmed, notes, administration, updated_at) VALUES (${sqlReqStr(c.id)}, ${sqlReqStr(c.name)}, ${sqlReqStr(c.neighborhood || '')}, ${sqlReqStr(c.city || '')}, ${sqlReqStr(c.state || '')}, ${sqlReqStr(c.address || '')}, ${Number(c.lat)}, ${Number(c.lng)}, ${sqlReqStr(tile)}, ${sqlReqStr(schedJson)}, ${sqlReqStr(c.source || 'relatorio_curado')}, ${confirmed}, ${sqlStr(c.notes)}, ${sqlStr(c.administration)}, ${sqlReqStr(updated)});`
  );
}

lines.push(`INSERT OR REPLACE INTO dataset_meta (key, value) VALUES ('version', '${Date.now()}');`);
lines.push(`INSERT OR REPLACE INTO dataset_meta (key, value) VALUES ('stored_count', '${list.length}');`);

fs.writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');
console.log(`[seed] Gerado ${outPath} com ${list.length} comuns.`);
