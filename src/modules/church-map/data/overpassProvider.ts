import { BoundingBox, Church, DayOfWeek, GeoPoint, ServiceSchedule } from '../types';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const OSM_DAY_MAP: Record<string, DayOfWeek> = {
  su: 0,
  dom: 0,
  mo: 1,
  seg: 1,
  tu: 2,
  ter: 2,
  we: 3,
  qua: 3,
  th: 4,
  qui: 4,
  fr: 5,
  sex: 5,
  sa: 6,
  sab: 6,
};

/**
 * Best-effort parser for OSM `service_times` / `opening_hours` strings
 * e.g. "We,Fr,Su 19:30; Su 10:00"
 */
function parseOsmSchedules(raw?: string): ServiceSchedule[] {
  if (!raw) return [];
  const results: ServiceSchedule[] = [];
  const segments = raw.split(';').map((s) => s.trim()).filter(Boolean);

  segments.forEach((seg, idx) => {
    const timeMatch = seg.match(/(\d{1,2}:\d{2})/);
    if (!timeMatch) return;
    const startTime = timeMatch[1].padStart(5, '0');
    const tokens = seg.toLowerCase().match(/\b(su|mo|tu|we|th|fr|sa|dom|seg|ter|qua|qui|sex|sab)\b/g);
    if (!tokens || tokens.length === 0) return;

    const days = Array.from(new Set(tokens.map((t) => OSM_DAY_MAP[t]).filter((d) => d !== undefined))) as DayOfWeek[];
    if (days.length === 0) return;

    const hour = Number(startTime.split(':')[0]);
    const isMorningSunday = days.length === 1 && days[0] === 0 && hour <= 11;
    results.push({
      id: `osm-s-${idx}`,
      type: isMorningSunday ? 'rjm' : 'culto_oficial',
      days,
      startTime,
      durationMinutes: isMorningSunday ? 60 : 75,
    });
  });

  return results;
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/**
 * Fetches REAL Congregação Cristã no Brasil (CCB) churches from OpenStreetMap
 * inside the given map bounding box. Works across ALL of Brazil!
 */
export async function fetchCCBChurchesByBounds(bounds: BoundingBox): Promise<Church[]> {
  // Clamp bounding box span to avoid overloading Overpass
  const latSpan = bounds.north - bounds.south;
  const lngSpan = bounds.east - bounds.west;
  if (latSpan > 1.2 || lngSpan > 1.2) {
    throw new Error('Aproxime um pouco mais o mapa para buscar Casas de Oração nesta região.');
  }

  const bbox = `${bounds.south.toFixed(5)},${bounds.west.toFixed(5)},${bounds.north.toFixed(5)},${bounds.east.toFixed(5)}`;
  const query = `
[out:json][timeout:18];
(
  nwr["amenity"="place_of_worship"]["name"~"Congrega[çc][ãa]o Crist[ãa]|\\bCCB\\b",i](${bbox});
  nwr["amenity"="place_of_worship"]["operator"~"Congrega[çc][ãa]o Crist[ãa]|\\bCCB\\b",i](${bbox});
  nwr["amenity"="place_of_worship"]["denomination"~"congrega[çc][ãa]o|ccb",i](${bbox});
);
out center 120;
`;

  let lastError: unknown = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { elements?: OverpassElement[] };
      const elements = json.elements ?? [];

      return elements
        .map((el): Church | null => {
          const lat = el.lat ?? el.center?.lat;
          const lng = el.lon ?? el.center?.lon;
          if (lat === undefined || lng === undefined) return null;
          const tags = el.tags ?? {};
          const rawName = tags.name || tags.official_name || 'Casa de Oração CCB';
          const cleanName = rawName
            .replace(/^Congrega[çc][ãa]o Crist[ãa] no Brasil\s*[-–—:]?\s*/i, '')
            .replace(/^CCB\s*[-–—:]?\s*/i, '')
            .trim();

          const neighborhood = tags['addr:suburb'] || tags['addr:neighbourhood'] || '';
          const city = tags['addr:city'] || '';
          const state = tags['addr:state'] || '';
          const street = tags['addr:street'] || '';
          const houseNum = tags['addr:housenumber'] || '';
          const addressParts = [
            street ? (houseNum ? `${street}, ${houseNum}` : street) : '',
            neighborhood,
            city ? (state ? `${city} - ${state}` : city) : '',
          ].filter(Boolean);

          const parsedSchedules = parseOsmSchedules(tags.service_times || tags.opening_hours);

          return {
            id: `osm-${el.type}-${el.id}`,
            name: cleanName || neighborhood || 'Casa de Oração CCB',
            neighborhood: neighborhood || 'Região local',
            city: city || 'Brasil',
            state,
            address: addressParts.join(' · ') || `Coordenadas ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
            lat,
            lng,
            schedules: parsedSchedules,
            source: 'openstreetmap',
            schedulesConfirmed: parsedSchedules.length > 0,
            notes: tags.description || undefined,
          };
        })
        .filter((c): c is Church => c !== null);
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Não foi possível consultar o mapa aberto neste momento.');
}

/**
 * Geocodes a Brazilian address, neighborhood, or metro station via Nominatim
 * (used for search & "No meu caminho" origin/destination).
 */
export async function geocodePlaceBrazil(query: string): Promise<GeoPoint | null> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(
    query
  )}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const items = (await res.json()) as Array<{ lat: string; lon: string; display_name: string }>;
  if (!items.length) return null;
  return {
    lat: Number(items[0].lat),
    lng: Number(items[0].lon),
    label: items[0].display_name.split(',').slice(0, 2).join(', '),
  };
}
