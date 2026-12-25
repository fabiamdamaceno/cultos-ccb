// Tipagens leves do ambiente Cloudflare Pages Functions + D1 (zero dependência extra no tsc)
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ success: boolean }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
}

export interface Env {
  DB: D1Database;
  ADMIN_TOKEN?: string;
}

export interface PagesContext {
  request: Request;
  env: Env;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export interface ChurchRow {
  id: string;
  name: string;
  neighborhood: string;
  city: string;
  state: string;
  address: string;
  lat: number;
  lng: number;
  tile?: string;
  schedules_json: string;
  source: string;
  schedules_confirmed: number;
  notes: string | null;
  administration: string | null;
  updated_at: string;
}

export function rowToChurch(r: ChurchRow) {
  let schedules: unknown[] = [];
  try {
    const parsed = JSON.parse(r.schedules_json);
    if (Array.isArray(parsed)) schedules = parsed;
  } catch {
    schedules = [];
  }
  return {
    id: r.id,
    name: r.name,
    neighborhood: r.neighborhood,
    city: r.city,
    state: r.state,
    address: r.address,
    lat: r.lat,
    lng: r.lng,
    schedules,
    source: r.source,
    schedulesConfirmed: r.schedules_confirmed === 1,
    notes: r.notes ?? undefined,
    administration: r.administration ?? undefined,
    updatedAt: r.updated_at,
  };
}

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=(), payment=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

export const PUBLIC_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

/**
 * Comparação constant-time via SHA-256 para evitar timing attacks na validação de segredos.
 */
export async function timingSafeEqualStr(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

export function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
  options: { publicCors?: boolean } = {}
): Response {
  const includePublicCors = options.publicCors !== false;
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...SECURITY_HEADERS,
      ...(includePublicCors ? PUBLIC_CORS_HEADERS : {}),
      ...extraHeaders,
    },
  });
}
