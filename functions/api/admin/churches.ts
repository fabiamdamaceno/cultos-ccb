import { jsonResponse, PagesContext, SECURITY_HEADERS, timingSafeEqualStr } from '../_types';
import { invalidateDatasetMemoryCache } from '../_version';

const MAX_BATCH_ITEMS = 500;
const MAX_TEXT_LEN = 260;

interface IncomingChurch {
  id: string;
  name: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  address?: string;
  lat: number;
  lng: number;
  schedules?: unknown[];
  source?: string;
  schedulesConfirmed?: boolean;
  notes?: string;
  administration?: string;
  updatedAt?: string;
}

function clampStr(value: unknown, maxLen = MAX_TEXT_LEN): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

/**
 * Rota administrativa não expõe CORS público (`Access-Control-Allow-Origin: *`).
 */
export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      ...SECURITY_HEADERS,
      'Cache-Control': 'no-store',
    },
  });
}

/**
 * POST /api/admin/churches
 * Endpoint protegido por Bearer ADMIN_TOKEN (secret na Cloudflare) com comparação constant-time,
 * validação estrita de payload e limite de lote para atualizar o D1 sem redeploy.
 */
export async function onRequestPost(context: PagesContext): Promise<Response> {
  const expected = context.env.ADMIN_TOKEN?.trim();
  if (!expected) {
    return jsonResponse(
      { error: 'Serviço administrativo não habilitado.' },
      503,
      { 'Cache-Control': 'no-store' },
      { publicCors: false }
    );
  }

  const auth = context.request.headers.get('Authorization') || '';
  const isAuthorized = await timingSafeEqualStr(auth, `Bearer ${expected}`);
  if (!isAuthorized) {
    return jsonResponse(
      { error: 'Não autorizado.' },
      401,
      { 'Cache-Control': 'no-store' },
      { publicCors: false }
    );
  }

  try {
    const rawBody = await context.request.text();
    if (rawBody.length > 1_000_000) {
      return jsonResponse(
        { error: 'Payload excede o limite máximo de 1 MB.' },
        413,
        { 'Cache-Control': 'no-store' },
        { publicCors: false }
      );
    }

    const body = JSON.parse(rawBody) as
      | IncomingChurch
      | IncomingChurch[]
      | { churches?: IncomingChurch[] };
    const list: IncomingChurch[] = Array.isArray(body)
      ? body
      : body && typeof body === 'object' && 'churches' in body && Array.isArray(body.churches)
      ? body.churches
      : [body as IncomingChurch];

    if (list.length > MAX_BATCH_ITEMS) {
      return jsonResponse(
        { error: `Envie no máximo ${MAX_BATCH_ITEMS} comuns por requisição.` },
        400,
        { 'Cache-Control': 'no-store' },
        { publicCors: false }
      );
    }

    const today = new Date().toISOString().slice(0, 10);
    const stmt = context.env.DB.prepare(
      `INSERT OR REPLACE INTO churches
        (id, name, neighborhood, city, state, address, lat, lng, tile, schedules_json, source, schedules_confirmed, notes, administration, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const batch = [];
    for (const c of list) {
      if (!c || typeof c !== 'object') continue;
      const id = clampStr(c.id, 120);
      const name = clampStr(c.name, 160);
      if (!id || !name) continue;
      if (
        typeof c.lat !== 'number' ||
        typeof c.lng !== 'number' ||
        !Number.isFinite(c.lat) ||
        !Number.isFinite(c.lng) ||
        c.lat < -90 ||
        c.lat > 90 ||
        c.lng < -180 ||
        c.lng > 180
      ) {
        continue;
      }

      const schedules = Array.isArray(c.schedules) ? c.schedules.slice(0, 24) : [];
      const schedulesJson = JSON.stringify(schedules);
      if (schedulesJson.length > 8192) continue;

      const tile = `${Math.floor(c.lat * 2)}_${Math.floor(c.lng * 2)}`;
      const state = clampStr(c.state, 4).toUpperCase();
      batch.push(
        stmt.bind(
          id,
          name,
          clampStr(c.neighborhood, 120),
          clampStr(c.city, 120),
          state,
          clampStr(c.address, 260),
          c.lat,
          c.lng,
          tile,
          schedulesJson,
          clampStr(c.source, 32) || 'relatorio_curado',
          c.schedulesConfirmed === false ? 0 : schedules.length > 0 ? 1 : 0,
          c.notes ? clampStr(c.notes, 260) : null,
          c.administration ? clampStr(c.administration, 120) : null,
          clampStr(c.updatedAt, 32) || today
        )
      );
    }

    if (batch.length === 0) {
      return jsonResponse(
        { error: 'Nenhuma comum válida enviada.' },
        400,
        { 'Cache-Control': 'no-store' },
        { publicCors: false }
      );
    }

    const newVersion = String(Date.now());
    batch.push(
      context.env.DB.prepare(
        "INSERT OR REPLACE INTO dataset_meta (key, value) VALUES ('version', ?)"
      ).bind(newVersion)
    );

    for (let i = 0; i < batch.length; i += 100) {
      await context.env.DB.batch(batch.slice(i, i + 100));
    }

    // Atualiza `stored_count` para que `/api/health` nunca precise fazer COUNT(*) full-scan!
    const countRow = await context.env.DB.prepare('SELECT COUNT(*) as total FROM churches').first<{
      total: number;
    }>();
    if (countRow && typeof countRow.total === 'number') {
      await context.env.DB.prepare(
        "INSERT OR REPLACE INTO dataset_meta (key, value) VALUES ('stored_count', ?)"
      )
        .bind(String(countRow.total))
        .run();
    }

    invalidateDatasetMemoryCache();

    return jsonResponse(
      { ok: true, upserted: batch.length - 1, version: newVersion },
      200,
      { 'Cache-Control': 'no-store' },
      { publicCors: false }
    );
  } catch (err) {
    console.error('[api/admin/churches] write error:', err);
    return jsonResponse(
      { error: 'Erro interno ao processar requisição.' },
      500,
      { 'Cache-Control': 'no-store' },
      { publicCors: false }
    );
  }
}
