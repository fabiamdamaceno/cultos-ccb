import { haversineMeters } from './geoEngine';
import { Church, GeoPoint, NextServiceEvaluation } from '../types';

export interface NearbyTransitStop {
  id: string;
  name: string;
  kind: 'metro' | 'train' | 'bus';
  lat: number;
  lng: number;
  distanceMeters: number;
  walkMinutes: number;
  lineHint?: string;
}

export type ReturnFeasibility = 'tranquilo' | 'moderado' | 'atencao';

export interface ReturnHomeCheck {
  feasibility: ReturnFeasibility;
  headline: string;
  /** Estimated end time of the culto, e.g. "20:45" */
  estimatedEndTime: string | null;
  nearestBus: NearbyTransitStop | null;
  nearestRail: NearbyTransitStop | null;
  /** All nearby stops to optionally render on the map */
  stops: NearbyTransitStop[];
  /** Distance from the church to final destination (home) */
  distanceToHomeMeters: number | null;
  walkToHomeMinutes: number | null;
  canWalkHome: boolean;
  /** Quick recommended return options */
  returnOptions: Array<{
    mode: 'walk' | 'bus' | 'metro' | 'rideshare';
    label: string;
    detail: string;
    recommended?: boolean;
  }>;
  source: 'curado' | 'openstreetmap';
}

interface RawStop {
  id: string;
  name: string;
  kind: 'metro' | 'train' | 'bus';
  lat: number;
  lng: number;
  lineHint?: string;
}

/**
 * Curated real São Paulo & major capital metro/train/bus stops near our seed CCBs
 * so the return-home check works instantaneously offline too!
 */
const CURATED_TRANSIT_STOPS: RawStop[] = [
  // Brás / Mooca / Centro
  { id: 'sp-m-bras', name: 'Estação Brás (Metrô/CPTM)', kind: 'metro', lat: -23.5456, lng: -46.6166, lineHint: 'L3 Vermelha · CPTM' },
  { id: 'sp-b-visconde', name: 'Ponto R. Visconde de Parnaíba (na porta)', kind: 'bus', lat: -23.5491, lng: -46.6156, lineHint: 'Linhas Centro / Zona Leste' },
  { id: 'sp-m-bresser', name: 'Metrô Bresser-Mooca', kind: 'metro', lat: -23.5464, lng: -46.6071, lineHint: 'L3 Vermelha' },
  { id: 'sp-b-mooca', name: 'Ponto Rua da Mooca (em frente)', kind: 'bus', lat: -23.5560, lng: -46.6022, lineHint: 'Linhas 3112 / 373T / 573H' },
  // Liberdade / Sé / Bela Vista
  { id: 'sp-m-liberdade', name: 'Metrô Japão-Liberdade', kind: 'metro', lat: -23.5553, lng: -46.6356, lineHint: 'L1 Azul' },
  { id: 'sp-m-saojoaquim', name: 'Metrô São Joaquim', kind: 'metro', lat: -23.5618, lng: -46.6386, lineHint: 'L1 Azul' },
  { id: 'sp-b-gloria', name: 'Ponto Rua da Glória (70 m)', kind: 'bus', lat: -23.5574, lng: -46.6345, lineHint: 'Corredor Liberdade / Centro' },
  { id: 'sp-b-treze', name: 'Ponto Rua Treze de Maio (na esquina)', kind: 'bus', lat: -23.5584, lng: -46.6472, lineHint: 'Linhas Bela Vista / Paulista' },
  { id: 'sp-m-brigadeiro', name: 'Metrô Brigadeiro', kind: 'metro', lat: -23.5681, lng: -46.6479, lineHint: 'L2 Verde' },
  // Aclimação / Vila Mariana / Ipiranga
  { id: 'sp-b-lavapes', name: 'Ponto Rua Lavapés (na porta)', kind: 'bus', lat: -23.5683, lng: -46.6256, lineHint: 'Corredor Cambuci / Centro' },
  { id: 'sp-m-anarosa', name: 'Metrô Ana Rosa', kind: 'metro', lat: -23.5818, lng: -46.6383, lineHint: 'L1 Azul · L2 Verde' },
  { id: 'sp-m-vilamariana', name: 'Metrô Vila Mariana', kind: 'metro', lat: -23.5895, lng: -46.6346, lineHint: 'L1 Azul' },
  { id: 'sp-b-domingos', name: 'Ponto Av. Domingos de Morais (50 m)', kind: 'bus', lat: -23.5884, lng: -46.6365, lineHint: 'Corredor V. Mariana / Jabaquara' },
  { id: 'sp-m-sacoma', name: 'Metrô Sacomã', kind: 'metro', lat: -23.6015, lng: -46.6026, lineHint: 'L2 Verde · 425 m da CCB Ipiranga' },
  { id: 'sp-m-tamanduatei', name: 'Estação Tamanduateí (Metrô/CPTM)', kind: 'metro', lat: -23.5929, lng: -46.5896, lineHint: 'L2 Verde · L10 Turquesa' },
  { id: 'sp-b-bompastor', name: 'Ponto Rua Bom Pastor (na porta)', kind: 'bus', lat: -23.5984, lng: -46.6054, lineHint: 'Linhas Ipiranga / Sacomã / Centro' },
  { id: 'sp-b-silvabueno', name: 'Ponto Rua Silva Bueno', kind: 'bus', lat: -23.5910, lng: -46.6056, lineHint: 'Linhas Ipiranga / Centro' },
  { id: 'sp-m-vilaprudente', name: 'Metrô Vila Prudente', kind: 'metro', lat: -23.5844, lng: -46.5820, lineHint: 'L2 Verde · L15 Prata' },
  { id: 'sp-b-chamanta', name: 'Ponto Rua Chamantá (na porta)', kind: 'bus', lat: -23.5792, lng: -46.5872, lineHint: 'Corredor Vila Prudente' },
  // Tatuapé / Pinheiros / Santana / Lapa / Santo Amaro
  { id: 'sp-m-tatuape', name: 'Metrô Tatuapé', kind: 'metro', lat: -23.5403, lng: -46.5766, lineHint: 'L3 Vermelha · CPTM' },
  { id: 'sp-b-tuiuti', name: 'Ponto Rua Tuiuti (60 m)', kind: 'bus', lat: -23.5414, lng: -46.5760, lineHint: 'Terminal Tatuapé' },
  { id: 'sp-m-fradique', name: 'Metrô Fradique Coutinho', kind: 'metro', lat: -23.5662, lng: -46.6843, lineHint: 'L4 Amarela' },
  { id: 'sp-b-teodoro', name: 'Ponto Rua Teodoro Sampaio (na porta)', kind: 'bus', lat: -23.5630, lng: -46.6865, lineHint: 'Corredor Pinheiros / Clínicas' },
  { id: 'sp-m-santana', name: 'Metrô Santana', kind: 'metro', lat: -23.5026, lng: -46.6248, lineHint: 'L1 Azul' },
  { id: 'sp-b-voluntarios', name: 'Ponto Voluntários da Pátria (80 m)', kind: 'bus', lat: -23.5021, lng: -46.6254, lineHint: 'Terminal Santana' },
  { id: 'sp-t-lapa', name: 'Estação Lapa (CPTM)', kind: 'train', lat: -23.5205, lng: -46.7012, lineHint: 'Linha 7 / 8' },
  { id: 'sp-b-clelia', name: 'Ponto Rua Clélia (na porta)', kind: 'bus', lat: -23.5266, lng: -46.6980, lineHint: 'Linhas Lapa / Barra Funda' },
  { id: 'sp-m-adolfo', name: 'Metrô Adolfo Pinheiro', kind: 'metro', lat: -23.6500, lng: -46.7042, lineHint: 'L5 Lilás' },
  { id: 'sp-b-adolfo', name: 'Ponto Av. Adolfo Pinheiro (60 m)', kind: 'bus', lat: -23.6501, lng: -46.7018, lineHint: 'Corredor Santo Amaro' },
  // Rio / BH / Curitiba / Brasília / Campinas / Salvador
  { id: 'rj-m-saens', name: 'Metrô Saens Peña', kind: 'metro', lat: -22.9241, lng: -43.2325, lineHint: 'Linha 1' },
  { id: 'rj-b-bonfim', name: 'Ponto Conde de Bonfim (na porta)', kind: 'bus', lat: -22.9276, lng: -43.2370, lineHint: 'Corredor Tijuca / Centro' },
  { id: 'bh-b-matogrosso', name: 'Ponto Rua Mato Grosso (90 m)', kind: 'bus', lat: -19.9214, lng: -43.9508, lineHint: 'MOVE / Barro Preto' },
  { id: 'ct-b-negrao', name: 'Estação-Tubo João Negrão', kind: 'bus', lat: -25.4414, lng: -49.2638, lineHint: 'RIT Curitiba' },
  { id: 'cp-b-deodoro', name: 'Ponto Av. Marechal Deodoro (80 m)', kind: 'bus', lat: -22.9052, lng: -47.0604, lineHint: 'Terminal Central Campinas' },
  { id: 'df-m-asasul', name: 'Ponto Eixo W / Asa Sul', kind: 'bus', lat: -15.8148, lng: -47.9016, lineHint: 'Linhas Rodoviária / W3' },
  { id: 'ba-m-brotas', name: 'Metrô Brotas', kind: 'metro', lat: -12.9810, lng: -38.4902, lineHint: 'Linha 1' },
];

const liveCache = new Map<string, NearbyTransitStop[]>();

function toNearbyStop(raw: RawStop, churchPos: GeoPoint): NearbyTransitStop {
  const distanceMeters = Math.round(haversineMeters(churchPos, { lat: raw.lat, lng: raw.lng }));
  // ~75 m/min comfortable walking pace
  const walkMinutes = Math.max(1, Math.round(distanceMeters / 75));
  return {
    ...raw,
    distanceMeters,
    walkMinutes,
  };
}

function estimateCultoEndTime(evaluation: NextServiceEvaluation): {
  endLabel: string | null;
  endMinutesOfDay: number | null;
} {
  const s = evaluation.schedule;
  if (!s) return { endLabel: null, endMinutesOfDay: null };
  const [h, m] = s.startTime.split(':').map(Number);
  const startMin = (h || 0) * 60 + (m || 0);
  const endMin = (startMin + (s.durationMinutes ?? 75)) % (24 * 60);
  const eh = Math.floor(endMin / 60);
  const em = endMin % 60;
  return {
    endLabel: `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`,
    endMinutesOfDay: endMin,
  };
}

/**
 * Synchronous check using curated stops (instant UI render) — can be upgraded
 * asynchronously via `fetchLiveNearbyTransit()` for any church anywhere in Brazil!
 */
export function buildReturnHomeCheck(
  church: Church,
  evaluation: NextServiceEvaluation,
  homeDestination: GeoPoint | null,
  overrideStops?: NearbyTransitStop[]
): ReturnHomeCheck {
  const churchPos: GeoPoint = { lat: church.lat, lng: church.lng };

  const stops: NearbyTransitStop[] = overrideStops
    ? overrideStops
    : CURATED_TRANSIT_STOPS.map((s) => toNearbyStop(s, churchPos))
        .filter((s) => s.distanceMeters <= 1100)
        .sort((a, b) => a.distanceMeters - b.distanceMeters);

  const nearestBus = stops.find((s) => s.kind === 'bus') ?? null;
  const nearestRail = stops.find((s) => s.kind === 'metro' || s.kind === 'train') ?? null;

  const distanceToHomeMeters = homeDestination
    ? Math.round(haversineMeters(churchPos, homeDestination))
    : null;
  const walkToHomeMinutes =
    distanceToHomeMeters !== null ? Math.max(1, Math.round(distanceToHomeMeters / 75)) : null;
  const canWalkHome = distanceToHomeMeters !== null && distanceToHomeMeters <= 1400;

  const { endLabel, endMinutesOfDay } = estimateCultoEndTime(evaluation);
  const isLateExit = endMinutesOfDay !== null && (endMinutesOfDay >= 22 * 60 || endMinutesOfDay < 5 * 60);

  const busAtDoor = nearestBus !== null && nearestBus.distanceMeters <= 250;
  const railClose = nearestRail !== null && nearestRail.distanceMeters <= 750;

  let feasibility: ReturnFeasibility = 'moderado';
  let headline = 'Verifique as linhas de volta para casa';

  if (canWalkHome) {
    feasibility = 'tranquilo';
    headline = `Volta tranquila · Dá para voltar a pé (${walkToHomeMinutes} min até o destino)`;
  } else if (railClose && busAtDoor) {
    feasibility = 'tranquilo';
    headline = `Volta muito tranquila · Ônibus a ${nearestBus.distanceMeters} m e Metrô a ${nearestRail.walkMinutes} min`;
  } else if (railClose) {
    feasibility = 'tranquilo';
    headline = `Volta tranquila · ${nearestRail.name} a ${nearestRail.walkMinutes} min a pé`;
  } else if (busAtDoor) {
    feasibility = isLateExit ? 'moderado' : 'tranquilo';
    headline = isLateExit
      ? `Ônibus a ${nearestBus.distanceMeters} m · saída tardia (~${endLabel}), confira frequência`
      : `Volta tranquila · Ponto de ônibus a ${nearestBus.distanceMeters} m (na porta)`;
  } else if (nearestBus && nearestBus.distanceMeters <= 600) {
    feasibility = 'moderado';
    headline = `Ponto de ônibus a ${nearestBus.distanceMeters} m (${nearestBus.walkMinutes} min) · carro por app disponível`;
  } else {
    feasibility = 'atencao';
    headline = 'Sem metrô/ponto mapeado ao lado · recomenda-se carro por app ou checar linhas';
  }

  const returnOptions: ReturnHomeCheck['returnOptions'] = [];

  if (canWalkHome && walkToHomeMinutes !== null) {
    returnOptions.push({
      mode: 'walk',
      label: `Ir a pé para casa (${walkToHomeMinutes} min)`,
      detail: `${distanceToHomeMeters} m até o destino`,
      recommended: true,
    });
  }

  if (nearestBus) {
    returnOptions.push({
      mode: 'bus',
      label:
        nearestBus.distanceMeters <= 200
          ? `Ônibus na porta (${nearestBus.distanceMeters} m)`
          : `Ponto de ônibus (${nearestBus.distanceMeters} m · ${nearestBus.walkMinutes} min)`,
      detail: nearestBus.lineHint ? `${nearestBus.name} · ${nearestBus.lineHint}` : nearestBus.name,
      recommended: !canWalkHome && busAtDoor,
    });
  }

  if (nearestRail) {
    returnOptions.push({
      mode: 'metro',
      label: `${nearestRail.name} (${nearestRail.walkMinutes} min a pé)`,
      detail: nearestRail.lineHint
        ? `${nearestRail.distanceMeters} m · ${nearestRail.lineHint}`
        : `${nearestRail.distanceMeters} m · operação regular até ~00h`,
      recommended: !canWalkHome && railClose,
    });
  }

  // Always offer rideshare fallback (Uber/99) especially after evening culto
  returnOptions.push({
    mode: 'rideshare',
    label: 'Voltar de Uber / 99',
    detail:
      endLabel && distanceToHomeMeters
        ? `Saída ~${endLabel} · ${(distanceToHomeMeters / 1000).toFixed(1).replace('.', ',')} km até casa`
        : 'Opção segura caso o culto termine tarde ou chova',
    recommended: feasibility === 'atencao' || isLateExit,
  });

  return {
    feasibility,
    headline,
    estimatedEndTime: endLabel,
    nearestBus,
    nearestRail,
    stops,
    distanceToHomeMeters,
    walkToHomeMinutes,
    canWalkHome,
    returnOptions,
    source: overrideStops ? 'openstreetmap' : 'curado',
  };
}

interface OverpassTransitEl {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/**
 * Live OpenStreetMap Overpass query for real bus stops & metro/train stations
 * within 750m of any CCB church anywhere in Brazil!
 */
export async function fetchLiveNearbyTransit(church: Church): Promise<NearbyTransitStop[]> {
  if (liveCache.has(church.id)) {
    return liveCache.get(church.id)!;
  }

  const query = `
[out:json][timeout:12];
(
  node["highway"="bus_stop"](around:450,${church.lat},${church.lng});
  node["public_transport"="platform"]["bus"="yes"](around:450,${church.lat},${church.lng});
  nwr["railway"~"station|subway_entrance|halt"](around:850,${church.lat},${church.lng});
  nwr["station"="subway"](around:850,${church.lat},${church.lng});
);
out center 25;
`;

  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: `data=${encodeURIComponent(query)}`,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { elements?: OverpassTransitEl[] };
  const churchPos = { lat: church.lat, lng: church.lng };

  const stops: NearbyTransitStop[] = (data.elements ?? [])
    .map((el): NearbyTransitStop | null => {
      const lat = el.lat ?? el.center?.lat;
      const lng = el.lon ?? el.center?.lon;
      if (lat === undefined || lng === undefined) return null;
      const tags = el.tags ?? {};
      const isRail =
        tags.railway === 'station' ||
        tags.railway === 'subway_entrance' ||
        tags.railway === 'halt' ||
        tags.station === 'subway';

      const kind: NearbyTransitStop['kind'] = isRail
        ? tags.station === 'subway' || tags.railway === 'subway_entrance'
          ? 'metro'
          : 'train'
        : 'bus';

      const name =
        tags.name ||
        (kind === 'bus' ? 'Ponto de ônibus próximo' : 'Estação de metrô/trem');
      const distanceMeters = Math.round(haversineMeters(churchPos, { lat, lng }));
      return {
        id: `osm-t-${el.id}`,
        name,
        kind,
        lat,
        lng,
        distanceMeters,
        walkMinutes: Math.max(1, Math.round(distanceMeters / 75)),
        lineHint: tags.route_ref || tags.network || tags.operator || undefined,
      };
    })
    .filter((s): s is NearbyTransitStop => s !== null)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);

  liveCache.set(church.id, stops);
  return stops;
}
