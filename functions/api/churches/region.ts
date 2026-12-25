import { ChurchRow, jsonResponse, PagesContext, PUBLIC_CORS_HEADERS, rowToChurch, SECURITY_HEADERS } from '../_types';
import { getDatasetVersion, getEdgeCache } from '../_version';

const EDGE_CACHE_ORIGIN = 'https://ccb-tile-cache.internal';
const MAX_BBOX_SPAN_DEG = 2.5;

export async function onRequestGet(context: PagesContext): Promise<Response> {
  try {
    const url = new URL(context.request.url);
    const south = Number(url.searchParams.get('south'));
    const west = Number(url.searchParams.get('west'));
    const north = Number(url.searchParams.get('north'));
    const east = Number(url.searchParams.get('east'));

    if (
      ![south, west, north, east].every(Number.isFinite) ||
      south < -90 || north > 90 || west < -180 || east > 180 ||
      south >= north || west >= east ||
      north - south > MAX_BBOX_SPAN_DEG || east - west > MAX_BBOX_SPAN_DEG
    ) {
      return jsonResponse({ error: 'Parâmetros south/west/north/east inválidos ou área muito ampla.' }, 400);
    }

    const version = await getDatasetVersion(context.env.DB);
    const cacheKey = `${south.toFixed(2)}_${west.toFixed(2)}_${north.toFixed(2)}_${east.toFixed(2)}`;
    const edgeCache = getEdgeCache();
    const cacheReq = new Request(`${EDGE_CACHE_ORIGIN}/v/${version}/region/${cacheKey}`);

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
            'Cache-Control': 'public, max-age=120, s-maxage=300, stale-while-revalidate=3600',
            'X-CCB-Cache': 'HIT',
          },
        });
      }
    }

    const res = await context.env.DB.prepare(
      'SELECT * FROM churches WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? LIMIT 600'
    )
      .bind(south, north, west, east)
      .all<ChurchRow>();

    const payload = JSON.stringify({
      ok: true,
      source: 'cloudflare-d1',
      count: res.results.length,
      churches: res.results.map(rowToChurch),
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
        'Cache-Control': 'public, max-age=120, s-maxage=300, stale-while-revalidate=3600',
        'X-CCB-Cache': 'MISS',
      },
    });
  } catch (err) {
    console.error('[api/churches/region] D1 error:', err);
    return jsonResponse({ error: 'Erro interno na consulta por região.' }, 500);
  }
}
