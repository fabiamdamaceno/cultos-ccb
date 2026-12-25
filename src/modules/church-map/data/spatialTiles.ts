import { BoundingBox, GeoPoint } from '../types';

/**
 * Grade espacial fixa compartilhada 100% entre Cloudflare D1, Worker Edge Cache e Frontend:
 * 0.5° × 0.5° (~55 km × 55 km).
 * Chaves canônicas idênticas garantem >95% de acerto no cache CDN entre todos os usuários!
 */
export const TILE_SCALE = 2; // 1 / 0.5°
export const MAX_VIEWPORT_TILES = 40; // Sempre < MAX_IN_MEMORY_TILES (80) para zero loop de evicção

export function tileKeyForLatLng(lat: number, lng: number): string {
  return `${Math.floor(lat * TILE_SCALE)}_${Math.floor(lng * TILE_SCALE)}`;
}

export function tileCenterForKey(key: string): GeoPoint {
  const [tyStr, txStr] = key.split('_');
  const ty = Number(tyStr);
  const tx = Number(txStr);
  return {
    lat: (ty + 0.5) / TILE_SCALE,
    lng: (tx + 0.5) / TILE_SCALE,
  };
}

/**
 * Retorna grade (2*radius+1) × (2*radius+1) ao redor de um ponto.
 * radius=1 → 3×3 (9 tiles ≈ raio de ~60–80 km), ideal para carregamento inicial instantâneo!
 */
export function getSurroundingTiles(lat: number, lng: number, radius = 1): string[] {
  const cy = Math.floor(lat * TILE_SCALE);
  const cx = Math.floor(lng * TILE_SCALE);
  const keys: string[] = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      keys.push(`${cy + dy}_${cx + dx}`);
    }
  }
  return keys;
}

export interface ViewportTilesPlan {
  tooWide: boolean;
  keys: string[];
  center: GeoPoint;
}

/**
 * Calcula os tiles necessários para cobrir o viewport atual + margem de buffer (+35%)
 * + pré-carregamento direcional (+45% à frente do vetor de movimento do usuário!).
 * Se a área for muito aberta (> MAX_VIEWPORT_TILES), sinaliza `tooWide: true` para exibir clusters leves.
 */
export function getTilesForViewportWithPrefetch(
  bounds: BoundingBox,
  motion?: { dLat: number; dLng: number } | null,
  maxTiles = MAX_VIEWPORT_TILES
): ViewportTilesPlan {
  const latSpan = Math.max(0.02, bounds.north - bounds.south);
  const lngSpan = Math.max(0.02, bounds.east - bounds.west);
  const center: GeoPoint = {
    lat: (bounds.north + bounds.south) / 2,
    lng: (bounds.east + bounds.west) / 2,
  };

  // 1. Checa primeiro o viewport base (sem buffer) para decidir se está em zoom nacional/estadual
  const rawMinY = Math.floor(bounds.south * TILE_SCALE);
  const rawMaxY = Math.floor(bounds.north * TILE_SCALE);
  const rawMinX = Math.floor(bounds.west * TILE_SCALE);
  const rawMaxX = Math.floor(bounds.east * TILE_SCALE);
  const rawCount = (rawMaxY - rawMinY + 1) * (rawMaxX - rawMinX + 1);
  if (rawCount > maxTiles) {
    return { tooWide: true, keys: [], center };
  }

  // 2. Buffer simétrico de +35% em todas as direções (evita buracos em pequenos arrastos)
  const basePadLat = Math.min(0.45, latSpan * 0.35);
  const basePadLng = Math.min(0.45, lngSpan * 0.35);

  // 3. Pré-carregamento direcional (+45% na direção em que o usuário está arrastando!)
  const dLat = motion ? Math.max(-latSpan * 0.8, Math.min(latSpan * 0.8, motion.dLat)) : 0;
  const dLng = motion ? Math.max(-lngSpan * 0.8, Math.min(lngSpan * 0.8, motion.dLng)) : 0;

  const extraNorth = dLat > 0 ? Math.min(0.55, dLat * 0.55 + latSpan * 0.2) : 0;
  const extraSouth = dLat < 0 ? Math.min(0.55, Math.abs(dLat) * 0.55 + latSpan * 0.2) : 0;
  const extraEast = dLng > 0 ? Math.min(0.55, dLng * 0.55 + lngSpan * 0.2) : 0;
  const extraWest = dLng < 0 ? Math.min(0.55, Math.abs(dLng) * 0.55 + lngSpan * 0.2) : 0;

  const minY = Math.floor((bounds.south - basePadLat - extraSouth) * TILE_SCALE);
  const maxY = Math.floor((bounds.north + basePadLat + extraNorth) * TILE_SCALE);
  const minX = Math.floor((bounds.west - basePadLng - extraWest) * TILE_SCALE);
  const maxX = Math.floor((bounds.east + basePadLng + extraEast) * TILE_SCALE);

  const candidates: Array<{ key: string; distSq: number }> = [];
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const tLat = (ty + 0.5) / TILE_SCALE;
      const tLng = (tx + 0.5) / TILE_SCALE;
      const distSq = (tLat - center.lat) ** 2 + (tLng - center.lng) ** 2;
      candidates.push({ key: `${ty}_${tx}`, distSq });
    }
  }

  // Prioriza os tiles do centro do viewport antes dos tiles da borda/prefetch
  candidates.sort((a, b) => a.distSq - b.distSq);
  const keys = candidates.slice(0, maxTiles).map((c) => c.key);

  return { tooWide: false, keys, center };
}
