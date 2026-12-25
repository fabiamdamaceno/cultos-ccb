import { Church, DayOfWeek, GeoPoint, ServiceSchedule, ServiceType } from '../types';

const OVERRIDES_KEY = 'ccb_relatorio_mapa_overrides_v1';
const FAVORITES_KEY = 'ccb_relatorio_mapa_favorites_v1';
const OSM_CACHE_KEY = 'ccb_relatorio_mapa_osm_cache_v1';
const API_CACHE_KEY = 'ccb_api_churches_cache_v2';
const SPATIAL_TILE_CACHE_KEY = 'ccb_spatial_tiles_cache_v3';
const LAST_LOCATION_KEY = 'ccb_last_known_location_v1';

const MAX_PERSISTED_TILES = 12;
const MAX_PERSISTED_CHURCHES = 1200;

export interface PersistedTileEntry {
  ts: number;
  churches: Church[];
}

export interface PersistedSpatialCache {
  version: string;
  tiles: Record<string, PersistedTileEntry>;
}

export function loadLastKnownLocation(): GeoPoint | null {
  try {
    const raw = localStorage.getItem(LAST_LOCATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GeoPoint>;
    if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
      return { lat: parsed.lat, lng: parsed.lng, label: parsed.label };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastKnownLocation(point: GeoPoint): void {
  try {
    localStorage.setItem(
      LAST_LOCATION_KEY,
      JSON.stringify({
        lat: Number(point.lat.toFixed(5)),
        lng: Number(point.lng.toFixed(5)),
        label: point.label,
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadSpatialTileCache(): PersistedSpatialCache | null {
  try {
    const raw = localStorage.getItem(SPATIAL_TILE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSpatialCache>;
    if (!parsed || typeof parsed.version !== 'string' || !parsed.tiles || typeof parsed.tiles !== 'object') {
      return null;
    }
    return {
      version: parsed.version,
      tiles: parsed.tiles as Record<string, PersistedTileEntry>,
    };
  } catch {
    return null;
  }
}

/**
 * Salva um cache LRU espacial seguro em `localStorage`:
 * - Mantém os tiles mais recentemente usados (até 12 tiles / ~1.200 comuns)
 * - Nunca estoura a cota de 5 MB de celulares antigos/Safari (reduz automaticamente se necessário)
 */
export function saveSpatialTileCache(version: string, entries: Map<string, PersistedTileEntry>): void {
  const ordered = Array.from(entries.entries()).sort((a, b) => b[1].ts - a[1].ts);
  let maxTiles = MAX_PERSISTED_TILES;
  let maxChurches = MAX_PERSISTED_CHURCHES;

  for (let attempt = 0; attempt < 3; attempt++) {
    const selected: Record<string, PersistedTileEntry> = {};
    let tileCount = 0;
    let churchCount = 0;

    for (const [key, entry] of ordered) {
      if (tileCount >= maxTiles) break;
      const len = entry.churches.length;
      if (len > 0 && churchCount + len > maxChurches && tileCount > 0) continue;
      selected[key] = { ts: entry.ts, churches: entry.churches };
      tileCount++;
      churchCount += len;
    }

    try {
      localStorage.setItem(
        SPATIAL_TILE_CACHE_KEY,
        JSON.stringify({ version, tiles: selected })
      );
      return;
    } catch {
      // Cota apertada no celular → reduz pela metade e tenta novamente
      maxTiles = Math.max(2, Math.floor(maxTiles / 2));
      maxChurches = Math.max(250, Math.floor(maxChurches / 2));
    }
  }
}

export function loadApiCache(): Church[] {
  try {
    const raw = localStorage.getItem(API_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Church[]) : [];
  } catch {
    return [];
  }
}

export function saveApiCache(churches: Church[]): void {
  try {
    // Guarda até 1500 comuns em cache local para reabertura instantânea (0ms)
    localStorage.setItem(API_CACHE_KEY, JSON.stringify(churches.slice(0, 1500)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadUserOverrides(): Record<string, Church> {
  try {
    const raw = localStorage.getItem(OVERRIDES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, Church>) : {};
  } catch {
    return {};
  }
}

export function saveUserOverride(church: Church): Record<string, Church> {
  const current = loadUserOverrides();
  const next = {
    ...current,
    [church.id]: {
      ...church,
      source: 'usuario' as const,
      schedulesConfirmed: church.schedules.length > 0,
      updatedAt: new Date().toISOString().slice(0, 10),
    },
  };
  try {
    localStorage.setItem(OVERRIDES_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function saveBulkOverrides(churches: Church[]): Record<string, Church> {
  const current = loadUserOverrides();
  const next = { ...current };
  for (const c of churches) {
    next[c.id] = {
      ...c,
      source: 'usuario',
      schedulesConfirmed: c.schedules.length > 0,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
  }
  try {
    localStorage.setItem(OVERRIDES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function loadOsmCache(): Church[] {
  try {
    const raw = localStorage.getItem(OSM_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Church[]) : [];
  } catch {
    return [];
  }
}

export function saveOsmCache(churches: Church[]): void {
  try {
    // Cap cache to 400 churches for speed
    localStorage.setItem(OSM_CACHE_KEY, JSON.stringify(churches.slice(0, 400)));
  } catch {
    // ignore
  }
}

export function loadFavorites(): Set<string> {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : ['ccb-sp-bras-central']);
  } catch {
    return new Set(['ccb-sp-bras-central']);
  }
}

export function saveFavorites(ids: Set<string>): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // ignore
  }
}

/**
 * Parses a simple CSV or JSON import so users can bring churches/schedules
 * from their own Relatório Digital notes or spreadsheets.
 *
 * CSV format (semicolon or comma):
 * nome;bairro;cidade;uf;endereco;lat;lng;dias_culto;horario_culto;rjm_horario
 * Ex: "Vila Prudente;Vila Prudente;São Paulo;SP;Rua Ibitirama, 500;-23.584;-46.582;0,3,5;19:30;10:00"
 */
export function parseImportedChurches(rawText: string): Church[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as Church | Church[];
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    return arr
      .filter((c) => typeof c.name === 'string' && typeof c.lat === 'number' && typeof c.lng === 'number')
      .map((c, i) => ({
        ...c,
        id: c.id || `import-json-${Date.now()}-${i}`,
        neighborhood: c.neighborhood || '',
        city: c.city || '',
        state: c.state || '',
        address: c.address || '',
        schedules: Array.isArray(c.schedules) ? c.schedules : [],
        source: 'usuario' as const,
        schedulesConfirmed: Array.isArray(c.schedules) && c.schedules.length > 0,
      }));
  }

  // CSV parser
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const sep = lines[0].includes(';') ? ';' : ',';
  const startIdx = lines[0].toLowerCase().includes('lat') ? 1 : 0;
  const imported: Church[] = [];

  for (let i = startIdx; i < lines.length; i++) {
    const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 7) continue;
    const [name, neighborhood, city, state, address, latStr, lngStr, daysStr, cultoTime, rjmTime] = cols;
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (!name || Number.isNaN(lat) || Number.isNaN(lng)) continue;

    const schedules: ServiceSchedule[] = [];
    if (daysStr && cultoTime) {
      const days = daysStr
        .split(/[\s,/|-]+/)
        .map((d) => Number(d))
        .filter((d) => !Number.isNaN(d) && d >= 0 && d <= 6) as DayOfWeek[];
      if (days.length) {
        schedules.push({
          id: `imp-c-${i}`,
          type: 'culto_oficial' as ServiceType,
          days,
          startTime: cultoTime,
          durationMinutes: 75,
        });
      }
    }
    if (rjmTime) {
      schedules.push({
        id: `imp-rjm-${i}`,
        type: 'rjm',
        days: [0],
        startTime: rjmTime,
        durationMinutes: 60,
      });
    }

    imported.push({
      id: `import-csv-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${i}`,
      name,
      neighborhood: neighborhood || '',
      city: city || '',
      state: state || '',
      address: address || '',
      lat,
      lng,
      schedules,
      source: 'usuario',
      schedulesConfirmed: schedules.length > 0,
    });
  }

  return imported;
}
