import { jsonResponse, PagesContext, PUBLIC_CORS_HEADERS, SECURITY_HEADERS } from '../_types';
import { getDatasetVersion, getEdgeCache } from '../_version';

const EDGE_CACHE_ORIGIN = 'https://ccb-tile-cache.internal';

// Cache em memória do isolate por (version, level) — evita GROUP BY no D1 mesmo em cold POPs!
const isolateClusterPayload: Record<'state' | 'city', { version: string; payload: string } | null> = {
  state: null,
  city: null,
};

interface StateClusterRow {
  state: string;
  lat: number;
  lng: number;
  cnt: number;
}

interface CityClusterRow {
  state: string;
  city: string;
  lat: number;
  lng: number;
  cnt: number;
}

export interface RegionalCluster {
  id: string;
  state: string;
  label: string;
  level: 'state' | 'city';
  lat: number;
  lng: number;
  count: number;
}

/**
 * GET /api/churches/clusters?level=state|city
 *  - `level=state` (zoom <= 6, visão Brasil): 1 pílula limpa por UF (~1.2 KB, 27 estados).
 *  - `level=city`  (zoom 7..8, visão estadual): polos/cidades reais (~14 KB gzipped) com zero colisão no canvas!
 * 100% cacheado na borda CDN por versão do D1.
 */
export async function onRequestGet(context: PagesContext): Promise<Response> {
  try {
    const url = new URL(context.request.url);
    const levelParam = url.searchParams.get('level') === 'city' ? 'city' : 'state';

    const version = await getDatasetVersion(context.env.DB);
    const etag = `"ccb-clusters-${levelParam}-${version}"`;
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

    const memHit = isolateClusterPayload[levelParam];
    if (memHit && memHit.version === version) {
      return new Response(memHit.payload, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...SECURITY_HEADERS,
          ...PUBLIC_CORS_HEADERS,
          ETag: etag,
          'Cache-Control': 'public, max-age=45, s-maxage=300, stale-while-revalidate=3600',
          'X-CCB-Cache': 'HIT',
        },
      });
    }

    const edgeCache = getEdgeCache();
    const cacheReq = new Request(`${EDGE_CACHE_ORIGIN}/v/${version}/clusters/${levelParam}`);

    if (edgeCache) {
      const hit = await edgeCache.match(cacheReq);
      if (hit) {
        const body = await hit.text();
        isolateClusterPayload[levelParam] = { version, payload: body };
        return new Response(body, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...SECURITY_HEADERS,
            ...PUBLIC_CORS_HEADERS,
            ETag: etag,
            'Cache-Control': 'public, max-age=45, s-maxage=300, stale-while-revalidate=3600',
            'X-CCB-Cache': 'HIT',
          },
        });
      }
    }

    let totalChurches = 0;
    let clusters: RegionalCluster[] = [];

    if (levelParam === 'state') {
      const res = await context.env.DB.prepare(
        `SELECT
           state,
           ROUND(AVG(lat), 4) AS lat,
           ROUND(AVG(lng), 4) AS lng,
           COUNT(*) AS cnt
         FROM churches
         WHERE state != ''
         GROUP BY state
         ORDER BY cnt DESC`
      ).all<StateClusterRow>();

      clusters = res.results
        .filter((r) => typeof r.lat === 'number' && typeof r.lng === 'number' && r.cnt > 0)
        .map((r) => {
          totalChurches += r.cnt;
          return {
            id: `uf_${r.state}`,
            state: r.state,
            label: r.state,
            level: 'state' as const,
            lat: r.lat,
            lng: r.lng,
            count: r.cnt,
          };
        });
    } else {
      const res = await context.env.DB.prepare(
        `SELECT
           state,
           city,
           ROUND(AVG(lat), 4) AS lat,
           ROUND(AVG(lng), 4) AS lng,
           COUNT(*) AS cnt
         FROM churches
         WHERE city != ''
         GROUP BY state, city
         HAVING cnt >= 3 OR state IN ('AC','AP','RR','DF','SE','AL','RN','PB','TO','RO','AM','ES')
         ORDER BY cnt DESC
         LIMIT 1500`
      ).all<CityClusterRow>();

      clusters = res.results
        .filter((r) => typeof r.lat === 'number' && typeof r.lng === 'number' && r.cnt > 0)
        .map((r) => {
          totalChurches += r.cnt;
          return {
            id: `city_${r.state}_${r.city}`,
            state: r.state,
            label: r.city,
            level: 'city' as const,
            lat: r.lat,
            lng: r.lng,
            count: r.cnt,
          };
        });
    }

    const payload = JSON.stringify({
      version,
      level: levelParam,
      totalChurches,
      clusters,
    });
    isolateClusterPayload[levelParam] = { version, payload };

    if (edgeCache) {
      const putPromise = edgeCache
        .put(
          cacheReq,
          new Response(payload, {
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=86400',
            },
          })
        )
        .catch(() => {});
      if (context.waitUntil) {
        context.waitUntil(putPromise);
      } else {
        await putPromise;
      }
    }

    return new Response(payload, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...SECURITY_HEADERS,
        ...PUBLIC_CORS_HEADERS,
        ETag: etag,
        'Cache-Control': 'public, max-age=45, s-maxage=300, stale-while-revalidate=3600',
        'X-CCB-Cache': 'MISS',
      },
    });
  } catch (err) {
    console.error('[api/churches/clusters] D1 error:', err);
    return jsonResponse({ error: 'Erro interno ao gerar clusters regionais.' }, 500);
  }
}
