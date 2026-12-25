import { Env, SECURITY_HEADERS } from '../functions/api/_types';
import * as health from '../functions/api/health';
import * as churches from '../functions/api/churches';
import * as region from '../functions/api/churches/region';
import * as tiles from '../functions/api/churches/tiles';
import * as clusters from '../functions/api/churches/clusters';
import * as adminChurches from '../functions/api/admin/churches';

interface WorkerEnv extends Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

interface WorkerExecCtx {
  waitUntil(promise: Promise<unknown>): void;
}

const APP_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://server.arcgisonline.com https://*.arcgisonline.com",
  "font-src 'self' data:",
  "connect-src 'self' https://nominatim.openstreetmap.org https://overpass-api.de https://overpass.kumi.systems https://server.arcgisonline.com",
  "manifest-src 'self'",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');

function withAssetSecurityHeaders(response: Response, path: string): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(key, value);
  }
  const contentType = headers.get('Content-Type') || '';
  if (contentType.includes('text/html') || path === '/' || !path.includes('.')) {
    headers.set('Content-Security-Policy', APP_CSP);
  }
  // Assets fingerprinted pelo Vite (/assets/*) recebem cache imutável de 1 ano
  if (path.startsWith('/assets/')) {
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: WorkerEnv, execCtx?: WorkerExecCtx): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const ctx = {
      request,
      env,
      waitUntil: execCtx ? (p: Promise<unknown>) => execCtx.waitUntil(p) : undefined,
    };

    if (request.method === 'OPTIONS' && path.startsWith('/api/admin/')) {
      return adminChurches.onRequestOptions();
    }

    if (request.method === 'OPTIONS' && path.startsWith('/api/')) {
      return churches.onRequestOptions();
    }

    if (path === '/api/health' && request.method === 'GET') {
      return health.onRequestGet(ctx);
    }

    if (path === '/api/churches' && request.method === 'GET') {
      return churches.onRequestGet(ctx);
    }

    if (path === '/api/churches/tiles' && request.method === 'GET') {
      return tiles.onRequestGet(ctx);
    }

    if (path === '/api/churches/clusters' && request.method === 'GET') {
      return clusters.onRequestGet(ctx);
    }

    if (path === '/api/churches/region' && request.method === 'GET') {
      return region.onRequestGet(ctx);
    }

    if (path === '/api/admin/churches' && request.method === 'POST') {
      return adminChurches.onRequestPost(ctx);
    }

    // Nunca cair no fallback SPA (index.html 200) para rotas de API!
    if (path.startsWith('/api/')) {
      const knownApiPaths = new Set([
        '/api/health',
        '/api/churches',
        '/api/churches/tiles',
        '/api/churches/clusters',
        '/api/churches/region',
        '/api/admin/churches',
      ]);
      const isMethodNotAllowed = knownApiPaths.has(path);
      return new Response(
        JSON.stringify({
          error: isMethodNotAllowed ? 'Método HTTP não permitido.' : 'Endpoint não encontrado.',
        }),
        {
          status: isMethodNotAllowed ? 405 : 404,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...SECURITY_HEADERS,
            'Cache-Control': 'no-store',
          },
        }
      );
    }

    // Serve static PWA/SPA assets (index.html, JS, CSS, Rust WASM, icon.svg) from dist/
    const assetResponse = await env.ASSETS.fetch(request);
    return withAssetSecurityHeaders(assetResponse, path);
  },
};
