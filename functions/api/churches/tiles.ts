import { ChurchRow, jsonResponse, PagesContext, PUBLIC_CORS_HEADERS, rowToChurch, SECURITY_HEADERS } from '../_types';
import { getDatasetVersion, getEdgeCache } from '../_version';

const TILE_KEY_RE = /^-?\d{1,3}_-?\d{1,3}$/;
const MAX_TILES_PER_REQUEST = 24;
const EDGE_CACHE_ORIGIN = 'https://ccb-tile-cache.internal';
// Limites geográficos do Brasil na grade 0.5° (lat -35..+6 -> -70..12, lng -75..-34 -> -150..-68)
// Bloqueia cache-busting com milhões de chaves aleatórias fora do país!
const MIN_TILE_LAT_IDX = -70;
const MAX_TILE_LAT_IDX = 12;
const MIN_TILE_LNG_IDX = -150;
const MAX_TILE_LNG_IDX = -68;
const MAX_ISOLATE_TILES = 120;

let isolateTileVersion = '';
const isolateTileCache = new Map<string, ReturnType<typeof rowToChurch>[]>();

function isValidBrazilTileKey(key: string): boolean {
  if (!TILE_KEY_RE.test(key)) return false;
  const sep = key.indexOf('_');
  const latIdx = Number(key.slice(0, sep));
  const lngIdx = Number(key.slice(sep + 1));
  return (
    latIdx >= MIN_TILE_LAT_IDX &&
    latIdx <= MAX_TILE_LAT_IDX &&
    lngIdx >= MIN_TILE_LNG_IDX &&
    lngIdx <= MAX_TILE_LNG_IDX
  );
}

function getIsolateTile(version: string, key: string) {
  if (isolateTileVersion !== version) {
    isolateTileVersion = version;
    isolateTileCache.clear();
    return undefined;
  }
  const hit = isolateTileCache.get(key);
  if (hit !== undefined) {
    // Atualiza ordem LRU
    isolateTileCache.delete(key);
    isolateTileCache.set(key, hit);
  }
  return hit;
}

function setIsolateTile(version: string, key: string, rows: ReturnType<typeof rowToChurch>[]) {
  if (isolateTileVersion !== version) {
    isolateTileVersion = version;
    isolateTileCache.clear();
  }
  isolateTileCache.set(key, rows);
  if (isolateTileCache.size > MAX_ISOLATE_TILES) {
    const oldest = isolateTileCache.keys().next().value;
    if (oldest !== undefined) isolateTileCache.delete(oldest);
  }
}

/**
 * GET /api/churches/tiles?k=-48_-94,-48_-93,...
 *
 * Arquitetura de cache em 3 camadas:
 *  1. Browser HTTP Cache: `max-age=300, stale-while-revalidate=86400` + ETag versionada.
 *  2. Cloudflare Edge Cache (`caches.default`) POR TILE INDIVIDUAL versionado (`v/<version>/tile/<key>`):
 *     - Tiles já quentes na borda respondem em ~1ms com ZERO leitura no D1.
 *     - Tiles vazios (mar / área rural sem comuns) recebem negative caching (`[]`).
 *     - Qualquer atualização no D1 muda `version` → invalidação instantânea sem dados velhos!
 *  3. Cloudflare D1 (somente para os tiles que deram MISS na borda, em 1 único `WHERE tile IN (...)`).
 */
export async function onRequestGet(context: PagesContext): Promise<Response> {
  try {
    const url = new URL(context.request.url);
    const rawKeys = (url.searchParams.get('k') || url.searchParams.get('t') || '').trim();
    if (!rawKeys) {
      return jsonResponse({ error: 'Informe o parâmetro k com 1 a 24 tiles (ex: ?k=-48_-94).' }, 400);
    }

    const uniqueKeys = Array.from(
      new Set(
        rawKeys
          .split(',')
          .map((s) => s.trim())
          .filter((s) => isValidBrazilTileKey(s))
      )
    )
      .sort()
      .slice(0, MAX_TILES_PER_REQUEST);

    if (uniqueKeys.length === 0) {
      return jsonResponse({ error: 'Nenhum tile válido informado.' }, 400);
    }

    const version = await getDatasetVersion(context.env.DB);
    const etag = `"ccb-tiles-${version}-${uniqueKeys.join('.')}"`;
    const inm = context.request.headers.get('If-None-Match')?.trim().replace(/^W\//, '');

    if (inm === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ...SECURITY_HEADERS,
          ...PUBLIC_CORS_HEADERS,
          ETag: etag,
          'Cache-Control': 'public, max-age=45, s-maxage=300, stale-while-revalidate=3600',
          'X-CCB-Cache': 'REVALIDATED',
        },
      });
    }

    const edgeCache = getEdgeCache();
    const tilesMap: Record<string, ReturnType<typeof rowToChurch>[]> = {};
    const edgeLookupKeys: string[] = [];
    const missedKeys: string[] = [];
    let edgeHits = 0;

    // 1a. Micro-cache LRU em memória do isolate (0ms, 0 I/O)
    for (const key of uniqueKeys) {
      const memHit = getIsolateTile(version, key);
      if (memHit !== undefined) {
        tilesMap[key] = memHit;
        edgeHits++;
      } else {
        edgeLookupKeys.push(key);
      }
    }

    // 1b. Consulta Cloudflare Edge Cache em paralelo para os tiles restantes
    if (edgeCache && edgeLookupKeys.length > 0) {
      const lookups = await Promise.all(
        edgeLookupKeys.map(async (key) => {
          const cacheReq = new Request(`${EDGE_CACHE_ORIGIN}/v/${version}/tile/${key}`);
          const hit = await edgeCache.match(cacheReq);
          return { key, hit };
        })
      );

      for (const { key, hit } of lookups) {
        if (hit) {
          try {
            const parsed = (await hit.json()) as ReturnType<typeof rowToChurch>[];
            tilesMap[key] = parsed;
            setIsolateTile(version, key, parsed);
            edgeHits++;
            continue;
          } catch {
            // fallback para D1 se payload corrompido
          }
        }
        missedKeys.push(key);
      }
    } else {
      missedKeys.push(...edgeLookupKeys);
    }

    // 2. Busca no D1 APENAS os tiles que deram MISS (em 1 única consulta O(log N) pelo índice `tile`)
    if (missedKeys.length > 0) {
      for (const k of missedKeys) {
        tilesMap[k] = [];
      }

      const placeholders = missedKeys.map(() => '?').join(',');
      const res = await context.env.DB.prepare(
        `SELECT id, name, neighborhood, city, state, address, lat, lng, tile,
                schedules_json, source, schedules_confirmed, notes, administration, updated_at
         FROM churches
         WHERE tile IN (${placeholders})`
      )
        .bind(...missedKeys)
        .all<ChurchRow>();

      for (const row of res.results) {
        const key = row.tile || `${Math.floor(row.lat * 2)}_${Math.floor(row.lng * 2)}`;
        if (tilesMap[key]) {
          tilesMap[key].push(rowToChurch(row));
        }
      }

      for (const key of missedKeys) {
        setIsolateTile(version, key, tilesMap[key] || []);
      }

      // 3. Salva cada tile (incluindo tiles vazios = negative cache!) no Edge Cache sem atrasar a resposta
      if (edgeCache) {
        const puts = missedKeys.map((key) => {
          const cacheReq = new Request(`${EDGE_CACHE_ORIGIN}/v/${version}/tile/${key}`);
          const payload = JSON.stringify(tilesMap[key] || []);
          const cacheResp = new Response(payload, {
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              // Versionado na chave → 24h de TTL na borda sem risco de dado desatualizado!
              'Cache-Control': 'public, max-age=86400',
            },
          });
          return edgeCache.put(cacheReq, cacheResp);
        });
        const allPuts = Promise.all(puts).catch(() => {});
        if (context.waitUntil) {
          context.waitUntil(allPuts);
        } else {
          await allPuts;
        }
      }
    }

    let totalCount = 0;
    for (const key of uniqueKeys) {
      totalCount += (tilesMap[key] || []).length;
    }

    const cacheStatus =
      missedKeys.length === 0 ? 'HIT' : edgeHits > 0 ? 'PARTIAL' : 'MISS';

    return jsonResponse(
      {
        version,
        count: totalCount,
        tiles: tilesMap,
      },
      200,
      {
        ETag: etag,
        'Cache-Control': 'public, max-age=45, s-maxage=300, stale-while-revalidate=3600',
        'X-CCB-Cache': cacheStatus,
        'X-CCB-Edge-Hits': String(edgeHits),
        'X-CCB-DB-Misses': String(missedKeys.length),
      }
    );
  } catch (err) {
    console.error('[api/churches/tiles] D1 error:', err);
    return jsonResponse({ error: 'Erro interno ao consultar tiles.' }, 500);
  }
}
