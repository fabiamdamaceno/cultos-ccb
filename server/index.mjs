import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(__dirname, 'data');
const CHURCHES_FILE = path.join(DATA_DIR, 'churches.json');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

// Load .env from project root without external dependencies (keeps keys strictly on PC / Raspberry Pi)
function loadEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

const HOST = (process.env.HOST || '127.0.0.1').trim();
const PORT = Number(process.env.PORT || 3001);
const ADMIN_TOKEN = (process.env.ADMIN_TOKEN || '').trim();
const GOOGLE_MAPS_API_KEY = (process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

const OVERPASS_ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

fs.mkdirSync(DATA_DIR, { recursive: true });

function readStore() {
  try {
    if (!fs.existsSync(CHURCHES_FILE)) return {};
    return JSON.parse(fs.readFileSync(CHURCHES_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function writeStore(byId) {
  fs.writeFileSync(CHURCHES_FILE, JSON.stringify(byId, null, 2), 'utf8');
}

function haversineMeters(a, b) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function mergeIntoStore(incomingList) {
  const store = readStore();
  const existingValues = Object.values(store);
  let added = 0;

  for (const c of incomingList) {
    if (!c || !c.id || typeof c.lat !== 'number' || typeof c.lng !== 'number') continue;
    if (store[c.id]) {
      // Never overwrite user-confirmed schedules with unconfirmed auto-discovered data
      if (store[c.id].source === 'usuario' && c.source !== 'usuario') continue;
      store[c.id] = { ...store[c.id], ...c };
      continue;
    }
    const nearDup = existingValues.find(
      (ex) => haversineMeters({ lat: ex.lat, lng: ex.lng }, { lat: c.lat, lng: c.lng }) < 85
    );
    if (nearDup && c.source !== 'usuario') continue;
    store[c.id] = c;
    existingValues.push(c);
    added++;
  }

  writeStore(store);
  return { store, added };
}

async function fetchFromGooglePlaces(bounds) {
  if (!GOOGLE_MAPS_API_KEY) return [];
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location',
    },
    body: JSON.stringify({
      textQuery: 'Congregação Cristã no Brasil',
      languageCode: 'pt-BR',
      maxResultCount: 20,
      locationRestriction: {
        rectangle: {
          low: { latitude: bounds.south, longitude: bounds.west },
          high: { latitude: bounds.north, longitude: bounds.east },
        },
      },
    }),
  });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.places || []).map((p) => {
    const rawName = p.displayName?.text || 'Casa de Oração CCB';
    const cleanName = rawName
      .replace(/^Congrega[çc][ãa]o Crist[ãa] no Brasil\s*[-–—:]?\s*/i, '')
      .replace(/^CCB\s*[-–—:]?\s*/i, '')
      .trim();
    return {
      id: `gplace-${p.id}`,
      name: cleanName || 'Casa de Oração CCB',
      neighborhood: '',
      city: '',
      state: '',
      address: p.formattedAddress || '',
      lat: p.location?.latitude,
      lng: p.location?.longitude,
      schedules: [],
      source: 'openstreetmap',
      schedulesConfirmed: false,
      notes: 'Encontrada via Google Places (servidor local)',
    };
  });
}

async function fetchFromOverpass(bounds) {
  const bbox = `${bounds.south.toFixed(5)},${bounds.west.toFixed(5)},${bounds.north.toFixed(5)},${bounds.east.toFixed(5)}`;
  const query = `
[out:json][timeout:18];
(
  nwr["amenity"="place_of_worship"]["name"~"Congrega[çc][ãa]o Crist[ãa]|\\bCCB\\b",i](${bbox});
  nwr["amenity"="place_of_worship"]["operator"~"Congrega[çc][ãa]o Crist[ãa]|\\bCCB\\b",i](${bbox});
  nwr["name"~"Congrega[çc][ãa]o Crist[ãa] no Brasil",i](${bbox});
);
out center 80;
`;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'ccb-relatorio-mapa-server/1.0',
          Accept: 'application/json',
        },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) continue;
      const json = await res.json();
      return (json.elements || [])
        .map((el) => {
          const lat = el.lat ?? el.center?.lat;
          const lng = el.lon ?? el.center?.lon;
          if (lat === undefined || lng === undefined) return null;
          const tags = el.tags || {};
          const rawName = tags.name || tags.official_name || 'Casa de Oração CCB';
          const cleanName = rawName
            .replace(/^Congrega[çc][ãa]o Crist[ãa] no Brasil\s*[-–—:]?\s*/i, '')
            .replace(/^CCB\s*[-–—:]?\s*/i, '')
            .trim();
          const street = tags['addr:street'] || '';
          const houseNum = tags['addr:housenumber'] || '';
          const suburb = tags['addr:suburb'] || tags['addr:neighbourhood'] || '';
          const city = tags['addr:city'] || '';
          const state = tags['addr:state'] || '';
          const addr = [
            street ? (houseNum ? `${street}, ${houseNum}` : street) : '',
            suburb,
            city ? (state ? `${city} - ${state}` : city) : '',
          ]
            .filter(Boolean)
            .join(' · ');

          return {
            id: `osm-${el.type}-${el.id}`,
            name: cleanName || suburb || 'Casa de Oração CCB',
            neighborhood: suburb || 'Região local',
            city: city || 'Brasil',
            state,
            address: addr || `Coordenadas ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
            lat,
            lng,
            schedules: [],
            source: 'openstreetmap',
            schedulesConfirmed: false,
          };
        })
        .filter(Boolean);
    } catch {
      // try next mirror
    }
  }
  return [];
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_048_576) {
        req.destroy();
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (!req.url) return sendJson(res, 400, { error: 'Missing URL' });
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);

  try {
    if (url.pathname === '/api/health' && req.method === 'GET') {
      const store = readStore();
      return sendJson(res, 200, {
        ok: true,
        serverMode: 'local-pc-or-raspberry-pi',
        storedChurches: Object.keys(store).length,
        googlePlacesConfiguredOnServer: Boolean(GOOGLE_MAPS_API_KEY),
      });
    }

    if (url.pathname === '/api/churches' && req.method === 'GET') {
      const store = readStore();
      return sendJson(res, 200, { churches: Object.values(store) });
    }

    if (url.pathname === '/api/churches' && req.method === 'POST') {
      if (ADMIN_TOKEN && req.headers.authorization !== `Bearer ${ADMIN_TOKEN}`) {
        return sendJson(res, 401, { error: 'Não autorizado.' });
      }
      const body = JSON.parse(await readBody(req));
      const list = Array.isArray(body) ? body : Array.isArray(body.churches) ? body.churches : [body];
      const { store, added } = mergeIntoStore(list);
      return sendJson(res, 200, { ok: true, added, total: Object.keys(store).length, churches: Object.values(store) });
    }

    if (url.pathname === '/api/churches/region' && req.method === 'GET') {
      const south = Number(url.searchParams.get('south'));
      const west = Number(url.searchParams.get('west'));
      const north = Number(url.searchParams.get('north'));
      const east = Number(url.searchParams.get('east'));
      if ([south, west, north, east].some(Number.isNaN)) {
        return sendJson(res, 400, { error: 'Parâmetros south/west/north/east inválidos.' });
      }
      const bounds = { south, west, north, east };

      const [googleHits, osmHits] = await Promise.all([
        fetchFromGooglePlaces(bounds).catch(() => []),
        fetchFromOverpass(bounds).catch(() => []),
      ]);

      const { store, added } = mergeIntoStore([...googleHits, ...osmHits]);
      return sendJson(res, 200, {
        ok: true,
        added,
        discoveredNow: googleHits.length + osmHits.length,
        usedGooglePlaces: googleHits.length > 0,
        churches: Object.values(store),
      });
    }

    if (url.pathname.startsWith('/api/')) {
      return sendJson(res, 404, { error: 'Endpoint não encontrado.' });
    }

    // Serve built PWA static assets from dist/ com validação segura contra Path Traversal
    if (fs.existsSync(DIST_DIR)) {
      const safeRel = decodeURIComponent(url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, ''));
      const resolvedDist = path.resolve(DIST_DIR);
      let filePath = path.resolve(resolvedDist, safeRel);
      if (
        (filePath !== resolvedDist && !filePath.startsWith(resolvedDist + path.sep)) ||
        !fs.existsSync(filePath) ||
        fs.statSync(filePath).isDirectory()
      ) {
        filePath = path.join(resolvedDist, 'index.html');
      }
      const ext = path.extname(filePath);
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
      });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error('[CCB Server] Erro interno:', err);
    sendJson(res, 500, { error: 'Erro interno no servidor.' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[CCB Server] Rodando em http://${HOST}:${PORT}`);
  console.log(
    `[CCB Server] Google Places API no servidor: ${
      GOOGLE_MAPS_API_KEY ? 'ATIVA (chave protegida no servidor)' : 'não configurada (usando OpenStreetMap gratuito)'
    }`
  );
  console.log(`[CCB Server] Banco compartilhado: ${CHURCHES_FILE}`);
});
