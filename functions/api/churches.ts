import { ChurchRow, jsonResponse, PagesContext, PUBLIC_CORS_HEADERS, rowToChurch, SECURITY_HEADERS } from './_types';
import { getDatasetVersion, getEdgeCache } from './_version';

const EDGE_CACHE_ORIGIN = 'https://ccb-tile-cache.internal';
const STATE_RE = /^[A-Z]{2}$/;
const MAX_BBOX_SPAN_DEG = 2.5;

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      ...SECURITY_HEADERS,
      ...PUBLIC_CORS_HEADERS,
    },
  });
}

/**
 * GET /api/churches (compatibilidade legada — prefira `/api/churches/tiles` para máxima performance)
 * Suporta:
 *   - ?south=...&west=...&north=...&east=... (máx 2.5° × 2.5°, até 600 registros)
 *   - ?state=SP (até 1.000 registros, cacheado na borda)
 *   - sem filtro: até 500 registros (proteção contra scraping/full-scan acidental)
 */
export async function onRequestGet(context: PagesContext): Promise<Response> {
  try {
    const url = new URL(context.request.url);
    const stateParam = url.searchParams.get('state')?.trim().toUpperCase() || '';
    const south = url.searchParams.get('south');
    const west = url.searchParams.get('west');
    const north = url.searchParams.get('north');
    const east = url.searchParams.get('east');

    if (stateParam && !STATE_RE.test(stateParam)) {
      return jsonResponse({ error: 'Parâmetro state inválido (use UF de 2 letras, ex.: SP).' }, 400);
    }

    let bbox: { s: number; w: number; n: number; e: number } | null = null;
    if (south !== null || west !== null || north !== null || east !== null) {
      const s = Number(south);
      const w = Number(west);
      const n = Number(north);
      const e = Number(east);
      if (
        ![s, w, n, e].every(Number.isFinite) ||
        s < -90 || n > 90 || w < -180 || e > 180 ||
        s >= n || w >= e ||
        n - s > MAX_BBOX_SPAN_DEG || e - w > MAX_BBOX_SPAN_DEG
      ) {
        return jsonResponse(
          { error: 'Parâmetros geográficos inválidos ou área muito ampla (use /api/churches/tiles).' },
          400
        );
      }
      bbox = { s, w, n, e };
    }

    const version = await getDatasetVersion(context.env.DB);
    const cacheKeyPart = bbox
      ? `bb_${bbox.s.toFixed(2)}_${bbox.w.toFixed(2)}_${bbox.n.toFixed(2)}_${bbox.e.toFixed(2)}`
      : stateParam
      ? `uf_${stateParam}`
      : 'sample';
    const etag = `"ccb-v-${version}-${cacheKeyPart}"`;
    const inm = context.request.headers.get('If-None-Match')?.trim().replace(/^W\//, '');

    if (inm === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ...SECURITY_HEADERS,
          ...PUBLIC_CORS_HEADERS,
          ETag: etag,
          'Cache-Control': 'public, max-age=120, s-maxage=300, stale-while-revalidate=3600',
          'X-CCB-Cache': 'REVALIDATED',
        },
      });
    }

    const edgeCache = getEdgeCache();
    const cacheReq = new Request(`${EDGE_CACHE_ORIGIN}/v/${version}/legacy/${cacheKeyPart}`);
    if (edgeCache) {
      const hit = await edgeCache.match(cacheReq);
      if (hit) {
        const body = await hit.text();
        return new Response(body, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...SECURITY_HEADERS,
            ...PUBLIC_CORS_HEADERS,
            ETag: etag,
            'Cache-Control': 'public, max-age=120, s-maxage=300, stale-while-revalidate=3600',
            'X-CCB-Cache': 'HIT',
          },
        });
      }
    }

    let rows: ChurchRow[];
    if (bbox) {
      const res = await context.env.DB.prepare(
        'SELECT * FROM churches WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? LIMIT 600'
      )
        .bind(bbox.s, bbox.n, bbox.w, bbox.e)
        .all<ChurchRow>();
      rows = res.results;
    } else if (stateParam) {
      const res = await context.env.DB.prepare(
        'SELECT * FROM churches WHERE state = ? LIMIT 1000'
      )
        .bind(stateParam)
        .all<ChurchRow>();
      rows = res.results;
    } else {
      const res = await context.env.DB.prepare(
        'SELECT * FROM churches LIMIT 500'
      ).all<ChurchRow>();
      rows = res.results;
    }

    const payload = JSON.stringify({
      version,
      count: rows.length,
      churches: rows.map(rowToChurch),
    });

    if (edgeCache) {
      const putPromise = edgeCache
        .put(
          cacheReq,
          new Response(payload, {
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=3600',
            },
          })
        )
        .catch(() => {});
      if (context.waitUntil) context.waitUntil(putPromise);
      else await putPromise;
    }

    return new Response(payload, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...SECURITY_HEADERS,
        ...PUBLIC_CORS_HEADERS,
        ETag: etag,
        'Cache-Control': 'public, max-age=120, s-maxage=300, stale-while-revalidate=3600',
        'X-CCB-Cache': 'MISS',
      },
    });
  } catch (err) {
    console.error('[api/churches] D1 error:', err);
    return jsonResponse({ error: 'Erro interno ao consultar dados.' }, 500);
  }
}
