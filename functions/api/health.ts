import { jsonResponse, PagesContext, PUBLIC_CORS_HEADERS, SECURITY_HEADERS } from './_types';
import { getDatasetSummary, getEdgeCache } from './_version';

const EDGE_HEALTH_KEY = 'https://ccb-tile-cache.internal/health/v1';

/**
 * GET /api/health
 * Cacheado em 2 camadas (Edge Cache 60s + isolate 45s/5m):
 * elimina 99,99% das leituras `COUNT(*)` no D1 mesmo sob picos de usuários simultâneos.
 */
export async function onRequestGet(context: PagesContext): Promise<Response> {
  try {
    const edgeCache = getEdgeCache();
    const cacheReq = new Request(EDGE_HEALTH_KEY);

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
            'Cache-Control': 'public, max-age=45, s-maxage=60, stale-while-revalidate=300',
            'X-CCB-Cache': 'HIT',
          },
        });
      }
    }

    const { version, storedChurches } = await getDatasetSummary(context.env.DB);
    const payload = JSON.stringify({
      ok: true,
      engine: 'cloudflare-d1',
      storedChurches,
      version,
    });

    if (edgeCache) {
      const putPromise = edgeCache
        .put(
          cacheReq,
          new Response(payload, {
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=60',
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
        'Cache-Control': 'public, max-age=45, s-maxage=60, stale-while-revalidate=300',
        'X-CCB-Cache': 'MISS',
      },
    });
  } catch (err) {
    console.error('[api/health] D1 error:', err);
    return jsonResponse({ ok: false, error: 'Serviço temporariamente indisponível.' }, 500);
  }
}
