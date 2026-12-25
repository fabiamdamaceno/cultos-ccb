import { fetchFromBackend } from '../../../config/mapsConfig';
import { haversineMeters } from '../engine/geoEngine';
import {
  BoundingBox,
  Church,
  ChurchDataProvider,
  GeoPoint,
  RegionalCluster,
  ViewportFetchResult,
} from '../types';
import { CURATED_CHURCHES } from './curatedChurches';
import {
  loadApiCache,
  loadLastKnownLocation,
  loadOsmCache,
  loadSpatialTileCache,
  loadUserOverrides,
  PersistedTileEntry,
  saveApiCache,
  saveOsmCache,
  saveSpatialTileCache,
  saveUserOverride,
} from './localStore';
import { fetchCCBChurchesByBounds } from './overpassProvider';
import {
  getSurroundingTiles,
  getTilesForViewportWithPrefetch,
  tileCenterForKey,
} from './spatialTiles';

const DEFAULT_FALLBACK_CENTER: GeoPoint = { lat: -23.5986, lng: -46.6056 };
const MAX_IN_MEMORY_TILES = 80; // Limite seguro de RAM para celulares simples mesmo explorando regiões amplas
const TILES_PER_HTTP_BATCH = 24;

interface TilesApiResponse {
  version?: string;
  count?: number;
  tiles?: Record<string, Church[]>;
}

interface ClustersApiResponse {
  version?: string;
  totalChurches?: number;
  clusters?: RegionalCluster[];
}

/**
 * Mescla comuns da API (Cloudflare D1 / servidor) + descobertas OSM + edições locais,
 * deduplicando igrejas a menos de 85m com pré-filtro rápido por bounding-box.
 */
export function mergeChurches(
  primary: Church[],
  discoveredList: Church[],
  overrides: Record<string, Church>
): Church[] {
  const byId = new Map<string, Church>();

  for (const c of primary) {
    byId.set(c.id, overrides[c.id] ?? c);
  }

  for (const ov of Object.values(overrides)) {
    if (!byId.has(ov.id)) {
      byId.set(ov.id, ov);
    }
  }

  if (discoveredList.length === 0) {
    return Array.from(byId.values());
  }

  const existing = Array.from(byId.values());
  for (const item of discoveredList) {
    if (byId.has(item.id)) {
      if (item.source === 'usuario' && !overrides[item.id]) {
        byId.set(item.id, item);
      }
      continue;
    }
    const userVer = overrides[item.id];
    if (userVer) {
      byId.set(item.id, userVer);
      continue;
    }
    let isDuplicate = false;
    for (let i = 0; i < existing.length; i++) {
      const ex = existing[i];
      if (Math.abs(ex.lat - item.lat) > 0.0009 || Math.abs(ex.lng - item.lng) > 0.0009) {
        continue;
      }
      if (haversineMeters({ lat: ex.lat, lng: ex.lng }, { lat: item.lat, lng: item.lng }) < 85) {
        isDuplicate = true;
        break;
      }
    }
    if (!isDuplicate) {
      byId.set(item.id, item);
      existing.push(item);
    }
  }

  return Array.from(byId.values());
}

/**
 * Provider espacial inteligente com cache em 3 camadas:
 *  1. Boot instantâneo (0ms) via cache LRU espacial no `localStorage` da última região visitada.
 *  2. Carregamento inicial enxuto (~20–80 KB): busca só a grade 3×3 (~80 km) ao redor do GPS/cidade
 *     em `/api/churches/tiles`, cacheada por tile na borda CDN da Cloudflare.
 *  3. Exploração contínua com pré-carregamento direcional, deduplicação in-flight, negative caching
 *     de tiles vazios, invalidação automática por versão do D1 e evicção LRU de memória.
 */
export class CompositeChurchProvider implements ChurchDataProvider {
  private datasetVersion: string | null = null;
  private tileCache = new Map<string, PersistedTileEntry>();
  private staleTileKeys = new Set<string>();
  private inFlightTiles = new Map<string, Promise<void>>();
  private memChurches: Church[] | null = null;
  private cachedClusters: Record<'state' | 'city', { version: string | null; items: RegionalCluster[] } | null> = {
    state: null,
    city: null,
  };
  private inFlightClusters: Partial<Record<'state' | 'city', Promise<RegionalCluster[]>>> = {};
  private persistTimer: number | null = null;
  private tilesEndpointUnsupported = false;
  private hydratedFromDisk = false;
  private versionCheckedAt = 0;
  private versionCheckInFlight: Promise<void> | null = null;

  private schedulePersistSpatialCache(): void {
    if (!this.datasetVersion) return;
    if (this.persistTimer !== null) window.clearTimeout(this.persistTimer);
    this.persistTimer = window.setTimeout(() => {
      this.persistTimer = null;
      if (this.datasetVersion) {
        saveSpatialTileCache(this.datasetVersion, this.tileCache);
      }
    }, 400);
  }

  private hydrateSpatialCacheOnce(): void {
    if (this.hydratedFromDisk) return;
    this.hydratedFromDisk = true;
    const saved = loadSpatialTileCache();
    if (!saved) return;
    this.datasetVersion = saved.version;
    for (const [key, entry] of Object.entries(saved.tiles)) {
      if (entry && Array.isArray(entry.churches)) {
        this.tileCache.set(key, { ts: entry.ts || Date.now(), churches: entry.churches });
      }
    }
  }

  private rebuildMergedList(): Church[] {
    const overrides = loadUserOverrides();
    const byId = new Map<string, Church>();

    for (const entry of this.tileCache.values()) {
      for (const c of entry.churches) {
        byId.set(c.id, overrides[c.id] ?? c);
      }
    }

    for (const ov of Object.values(overrides)) {
      if (!byId.has(ov.id)) {
        byId.set(ov.id, ov);
      }
    }

    if (byId.size === 0) {
      const legacyApi = loadApiCache();
      const base = legacyApi.length > 0 ? legacyApi : CURATED_CHURCHES;
      const cachedOsm = loadOsmCache();
      this.memChurches =
        cachedOsm.length === 0 && Object.keys(overrides).length === 0
          ? base
          : mergeChurches(base, cachedOsm, overrides);
      return this.memChurches;
    }

    this.memChurches = Array.from(byId.values());
    return this.memChurches;
  }

  /**
   * Quando o D1 publica novos dados (ex.: novo estado coletado), `version` muda.
   * Mantemos os pinos já visíveis na tela (ZERO piscada!), mas marcamos tiles antigos
   * e descartamos tiles vazios para recarregarem os novos dados suavemente!
   */
  private handleServerVersion(serverVersion?: string): void {
    if (!serverVersion) return;
    if (this.datasetVersion && this.datasetVersion !== serverVersion) {
      for (const [key, entry] of this.tileCache.entries()) {
        if (entry.churches.length === 0) {
          this.tileCache.delete(key);
        } else {
          this.staleTileKeys.add(key);
        }
      }
      this.cachedClusters.state = null;
      this.cachedClusters.city = null;
    }
    this.datasetVersion = serverVersion;
  }

  /**
   * Limita RAM em sessões longas explorando o Brasil inteiro:
   * descarta os tiles mais distantes do foco atual e da localização do usuário.
   */
  private evictDistantTiles(focusCenter: GeoPoint, userAnchor?: GeoPoint | null): void {
    if (this.tileCache.size <= MAX_IN_MEMORY_TILES) return;

    const scored = Array.from(this.tileCache.entries()).map(([key, entry]) => {
      const tc = tileCenterForKey(key);
      const distFocus = (tc.lat - focusCenter.lat) ** 2 + (tc.lng - focusCenter.lng) ** 2;
      const distUser = userAnchor
        ? (tc.lat - userAnchor.lat) ** 2 + (tc.lng - userAnchor.lng) ** 2
        : distFocus;
      return { key, keepScore: Math.min(distFocus, distUser), ts: entry.ts };
    });

    // Mantém os mais próximos (menor distância); se empatar, mantém os mais recentes
    scored.sort((a, b) => a.keepScore - b.keepScore || b.ts - a.ts);
    const keepSet = new Set(scored.slice(0, MAX_IN_MEMORY_TILES).map((s) => s.key));
    for (const key of Array.from(this.tileCache.keys())) {
      if (!keepSet.has(key)) {
        this.tileCache.delete(key);
        this.staleTileKeys.delete(key);
      }
    }
  }

  /**
   * Garante que o cache salvo no localStorage não fique preso em versão antiga do banco D1
   * (ex.: quando o usuário visitou antes de um novo estado subir e depois recarregou com F5).
   * Consulta leve (~70 bytes em /api/health), no máximo 1x a cada 60s.
   */
  private async revalidateDatasetVersionIfNeeded(): Promise<void> {
    const now = Date.now();
    if (now - this.versionCheckedAt < 60_000) return;
    if (this.versionCheckInFlight) return this.versionCheckInFlight;

    this.versionCheckInFlight = (async () => {
      try {
        const res = await fetchFromBackend('/api/health', { timeoutMs: 3500 });
        if (res && res.ok) {
          const data = (await res.json()) as { version?: string };
          if (data.version) {
            this.handleServerVersion(data.version);
            this.versionCheckedAt = Date.now();
          }
        }
      } catch {
        // offline — mantém cache local atual
      } finally {
        this.versionCheckInFlight = null;
      }
    })();

    return this.versionCheckInFlight;
  }

  /**
   * Garante o carregamento de um conjunto de tiles com deduplicação in-flight.
   * Retorna `true` se houve nova busca na rede.
   */
  private async ensureTilesLoaded(
    keys: string[],
    focusCenter: GeoPoint,
    userAnchor?: GeoPoint | null
  ): Promise<boolean> {
    this.hydrateSpatialCacheOnce();
    // Em cold start sem cache local, pula /api/health para economizar 1 RTT inteiro (/tiles já retorna `version`!)
    if (this.tileCache.size > 0) {
      await this.revalidateDatasetVersionIfNeeded();
    }
    if (this.tilesEndpointUnsupported || keys.length === 0) return false;

    const now = Date.now();
    const toFetch: string[] = [];
    const pendingPromises: Promise<void>[] = [];

    for (const key of keys) {
      const inflight = this.inFlightTiles.get(key);
      if (inflight) {
        pendingPromises.push(inflight);
        continue;
      }
      const cached = this.tileCache.get(key);
      if (cached && !this.staleTileKeys.has(key)) {
        // Atualiza timestamp LRU
        cached.ts = now;
        continue;
      }
      toFetch.push(key);
    }

    let fetchedNew = false;

    if (toFetch.length > 0) {
      fetchedNew = true;
      const chunks: string[][] = [];
      for (let i = 0; i < toFetch.length; i += TILES_PER_HTTP_BATCH) {
        chunks.push(toFetch.slice(i, i + TILES_PER_HTTP_BATCH));
      }

      const batchPromise = (async () => {
        try {
          await Promise.all(
            chunks.map(async (chunkKeys) => {
              const qs = encodeURIComponent(chunkKeys.join(','));
              const res = await fetchFromBackend(`/api/churches/tiles?k=${qs}`, { timeoutMs: 6500 });
              if (!res) return;
              const ct = res.headers.get('content-type') || '';
              if (res.status === 404 || !ct.includes('application/json')) {
                this.tilesEndpointUnsupported = true;
                return;
              }
              if (!res.ok) return;
              const data = (await res.json()) as TilesApiResponse;
              this.handleServerVersion(data.version);
              if (data.version) this.versionCheckedAt = Date.now();

              const returnedTiles = data.tiles || {};
              const stamp = Date.now();
              for (const key of chunkKeys) {
                const list = Array.isArray(returnedTiles[key]) ? returnedTiles[key] : [];
                // Salva tanto tiles populados quanto vazios (negative caching!)
                this.tileCache.set(key, { ts: stamp, churches: list });
                this.staleTileKeys.delete(key);
              }
            })
          );

          this.evictDistantTiles(focusCenter, userAnchor);
          this.schedulePersistSpatialCache();
          this.rebuildMergedList();
        } catch {
          // Sem conexão — mantém o cache local atual sem quebrar o mapa
        } finally {
          for (const key of toFetch) {
            this.inFlightTiles.delete(key);
          }
        }
      })();

      for (const key of toFetch) {
        this.inFlightTiles.set(key, batchPromise);
      }
      pendingPromises.push(batchPromise);
    }

    if (pendingPromises.length > 0) {
      await Promise.all(pendingPromises);
    }

    return fetchedNew;
  }

  /** Retorna cache local instantaneamente (0ms) — zero lista chumbada no código do site! */
  getBundledChurchesSync(): Church[] {
    this.hydrateSpatialCacheOnce();
    if (this.memChurches) return this.memChurches;
    return this.rebuildMergedList();
  }

  async getInitialChurches(): Promise<Church[]> {
    const center = loadLastKnownLocation() ?? DEFAULT_FALLBACK_CENTER;
    return this.getInitialChurchesForLocation(center);
  }

  /**
   * Carregamento inicial inteligente: busca apenas os 9 tiles (grade 3×3 ≈ 60–80 km)
   * ao redor da posição real do usuário (~20–80 KB compactado, ~50ms via Edge Cache!).
   */
  async getInitialChurchesForLocation(center: GeoPoint): Promise<Church[]> {
    this.hydrateSpatialCacheOnce();
    const keys = getSurroundingTiles(center.lat, center.lng, 1);
    await this.ensureTilesLoaded(keys, center, center);

    // Fallback limpo caso o backend local (dev) ainda não tenha a rota /api/churches/tiles
    if (this.tilesEndpointUnsupported) {
      try {
        const res = await fetchFromBackend('/api/churches', { timeoutMs: 6500 });
        if (res) {
          const data = (await res.json()) as { churches?: Church[] };
          if (Array.isArray(data.churches) && data.churches.length > 0) {
            saveApiCache(data.churches);
            const overrides = loadUserOverrides();
            const cachedOsm = loadOsmCache();
            this.memChurches = mergeChurches(data.churches, cachedOsm, overrides);
            return this.memChurches;
          }
        }
      } catch {
        // offline
      }
    }

    return this.rebuildMergedList();
  }

  /**
   * Exploração contínua do mapa: busca somente os tiles novos no viewport + margem de 35%
   * + pré-carregamento direcional na direção do movimento do dedo/mouse.
   */
  async fetchTilesForViewport(
    bounds: BoundingBox,
    motion?: { dLat: number; dLng: number } | null,
    anchor?: GeoPoint | null
  ): Promise<ViewportFetchResult> {
    const plan = getTilesForViewportWithPrefetch(bounds, motion);
    if (plan.tooWide) {
      return {
        churches: this.rebuildMergedList(),
        tooWide: true,
        fetchedNew: false,
      };
    }

    const fetchedNew = await this.ensureTilesLoaded(plan.keys, plan.center, anchor);
    return {
      churches: fetchedNew || !this.memChurches ? this.rebuildMergedList() : this.memChurches,
      tooWide: false,
      fetchedNew,
    };
  }

  /**
   * Clusters limpos por estado (zoom <= 6) ou por cidade/polo (zoom 7..8), cacheados na borda CDN
   * com deduplicação in-flight para nunca disparar chamadas concorrentes idênticas.
   */
  async fetchRegionalClusters(level: 'state' | 'city' = 'state'): Promise<RegionalCluster[]> {
    const existing = this.cachedClusters[level];
    if (existing) {
      await this.revalidateDatasetVersionIfNeeded();
      if (!this.datasetVersion || existing.version === this.datasetVersion) {
        return existing.items;
      }
    }

    const inflight = this.inFlightClusters[level];
    if (inflight) return inflight;

    const promise = (async () => {
      try {
        const res = await fetchFromBackend(`/api/churches/clusters?level=${level}`, { timeoutMs: 5000 });
        if (res && res.ok) {
          const data = (await res.json()) as ClustersApiResponse;
          this.handleServerVersion(data.version);
          if (data.version) this.versionCheckedAt = Date.now();
          const items = Array.isArray(data.clusters) ? data.clusters : [];
          this.cachedClusters[level] = { version: data.version ?? this.datasetVersion, items };
          return items;
        }
      } catch {
        // sem conexão
      } finally {
        delete this.inFlightClusters[level];
      }
      return this.cachedClusters[level]?.items ?? [];
    })();

    this.inFlightClusters[level] = promise;
    return promise;
  }

  /** Compatibilidade legada: usa tiles quando disponível; cai para /region + Overpass se necessário. */
  async fetchByBounds(bounds: BoundingBox): Promise<Church[]> {
    if (!this.tilesEndpointUnsupported) {
      const res = await this.fetchTilesForViewport(bounds);
      if (!res.tooWide && res.churches.length > 0) {
        return res.churches;
      }
    }

    const overrides = loadUserOverrides();
    const cachedApi = loadApiCache();

    try {
      const params = new URLSearchParams({
        south: String(bounds.south),
        west: String(bounds.west),
        north: String(bounds.north),
        east: String(bounds.east),
      });
      const res = await fetchFromBackend(`/api/churches/region?${params.toString()}`, {
        timeoutMs: 4500,
      });
      if (res) {
        const data = (await res.json()) as { churches?: Church[] };
        if (Array.isArray(data.churches) && data.churches.length >= 1) {
          const merged = mergeChurches(cachedApi, data.churches, overrides);
          saveApiCache(merged);
          this.memChurches = merged;
          return merged;
        }
      }
    } catch {
      // fallback Overpass abaixo
    }

    const freshOsm = await fetchCCBChurchesByBounds(bounds);
    const prevCache = loadOsmCache();
    const mapById = new Map<string, Church>();
    for (const c of prevCache) mapById.set(c.id, c);
    for (const c of freshOsm) mapById.set(c.id, c);
    const combinedOsm = Array.from(mapById.values());
    saveOsmCache(combinedOsm);

    const merged = mergeChurches(cachedApi, combinedOsm, overrides);
    this.memChurches = merged;
    return merged;
  }

  async saveUserOverride(church: Church): Promise<void> {
    saveUserOverride(church);
    this.rebuildMergedList();
  }
}

export const defaultChurchProvider = new CompositeChurchProvider();
