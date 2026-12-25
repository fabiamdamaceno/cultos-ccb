import { D1Database } from './_types';

const VERSION_TTL_MS = 45_000;
const COUNT_TTL_MS = 300_000; // 5 min em memória do isolate (evita COUNT(*) repetido no D1!)

let cachedVersion: { value: string; expiresAt: number } | null = null;
let cachedCount: { value: number; version: string; expiresAt: number } | null = null;

/**
 * Lê `dataset_meta.version` com micro-cache de 45s na memória do isolate Worker.
 * Evita bater no D1 a cada requisição quando os tiles já estão quentes no Edge Cache,
 * mantendo invalidação automática global em no máximo 45s após qualquer publicação!
 */
export async function getDatasetVersion(db: D1Database): Promise<string> {
  const now = Date.now();
  if (cachedVersion && now < cachedVersion.expiresAt) {
    return cachedVersion.value;
  }
  try {
    const row = await db
      .prepare("SELECT value FROM dataset_meta WHERE key = 'version'")
      .first<{ value: string }>();
    const value = row?.value || '1';
    cachedVersion = { value, expiresAt: now + VERSION_TTL_MS };
    return value;
  } catch {
    return cachedVersion?.value || '1';
  }
}

/**
 * Retorna `{ version, storedChurches }` sem disparar `SELECT COUNT(*)` a cada visita!
 * Prioriza:
 *  1. Memória do isolate (TTL 5 min por versão → 0 D1 reads)
 *  2. Chave `stored_count` em `dataset_meta` (1 única leitura de linha)
 *  3. Fallback `SELECT COUNT(*)` apenas uma vez por versão e armazena no cache
 */
export async function getDatasetSummary(
  db: D1Database
): Promise<{ version: string; storedChurches: number }> {
  const version = await getDatasetVersion(db);
  const now = Date.now();

  if (cachedCount && cachedCount.version === version && now < cachedCount.expiresAt) {
    return { version, storedChurches: cachedCount.value };
  }

  try {
    const metaRow = await db
      .prepare("SELECT value FROM dataset_meta WHERE key = 'stored_count'")
      .first<{ value: string }>();
    const parsedMeta = metaRow?.value ? Number(metaRow.value) : NaN;

    let total: number;
    if (Number.isFinite(parsedMeta) && parsedMeta > 0) {
      total = parsedMeta;
    } else {
      const countRow = await db
        .prepare('SELECT COUNT(*) as total FROM churches')
        .first<{ total: number }>();
      total = countRow?.total ?? 0;
    }

    cachedCount = { value: total, version, expiresAt: now + COUNT_TTL_MS };
    return { version, storedChurches: total };
  } catch {
    return { version, storedChurches: cachedCount?.value ?? 0 };
  }
}

export function invalidateDatasetMemoryCache(): void {
  cachedVersion = null;
  cachedCount = null;
}

export function getEdgeCache(): Cache | null {
  try {
    const cs = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
    return cs?.default ?? null;
  } catch {
    return null;
  }
}
