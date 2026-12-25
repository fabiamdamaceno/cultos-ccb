//! Servidor nativo em Rust para o CCB Mapa Cultos (PC local e futuro Raspberry Pi).
//! - Compartilha o mesmo motor `ccb-core` usado no WebAssembly do app Android.
//! - Mantém a base em memória (RwLock) para respostas em sub-milissegundo e gravação atômica em disco.
//! - Serve API REST + arquivos estáticos do PWA (`dist/`, incluindo `.wasm`).

use ccb_core::{fold_pt_lower, haversine_meters, is_within_meters};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::env;
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, RwLock};
use std::thread;
use std::time::Duration;
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

const OVERPASS_ENDPOINTS: &[&str] = &[
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServiceSchedule {
    id: String,
    #[serde(rename = "type")]
    kind: String,
    days: Vec<u8>,
    start_time: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    duration_minutes: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    recurrence_note: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Church {
    id: String,
    name: String,
    #[serde(default)]
    neighborhood: String,
    #[serde(default)]
    city: String,
    #[serde(default)]
    state: String,
    #[serde(default)]
    address: String,
    lat: f64,
    lng: f64,
    #[serde(default)]
    schedules: Vec<ServiceSchedule>,
    #[serde(default = "default_source")]
    source: String,
    #[serde(default)]
    schedules_confirmed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    administration: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    updated_at: Option<String>,
}

fn default_source() -> String {
    "openstreetmap".to_string()
}

struct AppState {
    store: RwLock<HashMap<String, Church>>,
    churches_file: PathBuf,
    dist_dir_canon: Option<PathBuf>,
    google_key: String,
    admin_token: String,
}

fn load_env_file(root: &Path) {
    let env_path = root.join(".env");
    let Ok(content) = fs::read_to_string(env_path) else {
        return;
    };
    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = line.split_once('=') {
            let key = k.trim();
            let val = v.trim().trim_matches('"').trim_matches('\'');
            if !key.is_empty() && env::var(key).is_err() {
                env::set_var(key, val);
            }
        }
    }
}

fn read_store(path: &Path) -> HashMap<String, Church> {
    let Ok(raw) = fs::read_to_string(path) else {
        return HashMap::new();
    };
    serde_json::from_str::<HashMap<String, Church>>(&raw).unwrap_or_default()
}

fn write_store_atomic(path: &Path, store: &HashMap<String, Church>) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let tmp = path.with_extension("json.tmp");
    if let Ok(json) = serde_json::to_string_pretty(store) {
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, path);
        }
    }
}

fn merge_into_store(state: &AppState, incoming: Vec<Church>) -> (Vec<Church>, usize) {
    let mut store = state.store.write().unwrap();
    let mut coords: Vec<(f64, f64)> = store.values().map(|c| (c.lat, c.lng)).collect();
    let mut added = 0usize;

    for c in incoming {
        if c.id.is_empty() || !c.lat.is_finite() || !c.lng.is_finite() {
            continue;
        }
        if let Some(existing) = store.get(&c.id) {
            if existing.source == "usuario" && c.source != "usuario" {
                continue;
            }
            store.insert(c.id.clone(), c);
            continue;
        }
        let near_dup = coords
            .iter()
            .any(|&(lat, lng)| is_within_meters(lat, lng, c.lat, c.lng, 85.0));
        if near_dup && c.source != "usuario" {
            continue;
        }
        coords.push((c.lat, c.lng));
        store.insert(c.id.clone(), c);
        added += 1;
    }

    write_store_atomic(&state.churches_file, &store);
    let all: Vec<Church> = store.values().cloned().collect();
    (all, added)
}

fn clean_ccb_name(raw: &str) -> String {
    let lower = fold_pt_lower(raw);
    let stripped = if lower.starts_with("congregacao crista no brasil") {
        raw.get("Congregação Cristã no Brasil".len()..).unwrap_or(raw)
    } else if lower.starts_with("ccb") {
        raw.get(3..).unwrap_or(raw)
    } else {
        raw
    };
    stripped
        .trim_start_matches(|ch: char| ch == '-' || ch == '–' || ch == '—' || ch == ':' || ch.is_whitespace())
        .trim()
        .to_string()
}

fn fetch_from_overpass(south: f64, west: f64, north: f64, east: f64) -> Vec<Church> {
    let bbox = format!("{south:.5},{west:.5},{north:.5},{east:.5}");
    let query = format!(
        "[out:json][timeout:18];(\
         nwr[\"amenity\"=\"place_of_worship\"][\"name\"~\"Congrega[çc][ãa]o Crist[ãa]|\\\\bCCB\\\\b\",i]({bbox});\
         nwr[\"amenity\"=\"place_of_worship\"][\"operator\"~\"Congrega[çc][ãa]o Crist[ãa]|\\\\bCCB\\\\b\",i]({bbox});\
         nwr[\"name\"~\"Congrega[çc][ãa]o Crist[ãa] no Brasil\",i]({bbox});\
         );out center 80;"
    );

    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(18))
        .user_agent("ccb-relatorio-mapa-rust-server/0.1")
        .build();

    for endpoint in OVERPASS_ENDPOINTS {
        let resp = agent
            .post(endpoint)
            .set("Accept", "application/json")
            .send_form(&[("data", &query)]);
        let Ok(resp) = resp else {
            continue;
        };
        let Ok(json) = resp.into_json::<Value>() else {
            continue;
        };
        let Some(elements) = json.get("elements").and_then(|v| v.as_array()) else {
            continue;
        };

        let mut out = Vec::with_capacity(elements.len());
        for el in elements {
            let lat = el
                .get("lat")
                .and_then(|v| v.as_f64())
                .or_else(|| el.pointer("/center/lat").and_then(|v| v.as_f64()));
            let lng = el
                .get("lon")
                .and_then(|v| v.as_f64())
                .or_else(|| el.pointer("/center/lon").and_then(|v| v.as_f64()));
            let (Some(lat), Some(lng)) = (lat, lng) else {
                continue;
            };
            let el_type = el.get("type").and_then(|v| v.as_str()).unwrap_or("node");
            let el_id = el.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
            let tags = el.get("tags");
            let tag = |k: &str| {
                tags.and_then(|t| t.get(k))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
            };

            let raw_name = match tag("name") {
                "" => match tag("official_name") {
                    "" => "Casa de Oração CCB",
                    s => s,
                },
                s => s,
            };
            let clean = clean_ccb_name(raw_name);
            let suburb = tag("addr:suburb");
            let neighborhood = if !suburb.is_empty() {
                suburb
            } else {
                tag("addr:neighbourhood")
            };
            let city = tag("addr:city");
            let state = tag("addr:state");
            let street = tag("addr:street");
            let house_num = tag("addr:housenumber");

            let mut addr_parts = Vec::new();
            if !street.is_empty() {
                if !house_num.is_empty() {
                    addr_parts.push(format!("{street}, {house_num}"));
                } else {
                    addr_parts.push(street.to_string());
                }
            }
            if !neighborhood.is_empty() {
                addr_parts.push(neighborhood.to_string());
            }
            if !city.is_empty() {
                if !state.is_empty() {
                    addr_parts.push(format!("{city} - {state}"));
                } else {
                    addr_parts.push(city.to_string());
                }
            }

            let name = if !clean.is_empty() {
                clean
            } else if !neighborhood.is_empty() {
                neighborhood.to_string()
            } else {
                "Casa de Oração CCB".to_string()
            };

            out.push(Church {
                id: format!("osm-{el_type}-{el_id}"),
                name,
                neighborhood: if neighborhood.is_empty() {
                    "Região local".to_string()
                } else {
                    neighborhood.to_string()
                },
                city: if city.is_empty() {
                    "Brasil".to_string()
                } else {
                    city.to_string()
                },
                state: state.to_string(),
                address: if addr_parts.is_empty() {
                    format!("Coordenadas {lat:.4}, {lng:.4}")
                } else {
                    addr_parts.join(" · ")
                },
                lat,
                lng,
                schedules: Vec::new(),
                source: "openstreetmap".to_string(),
                schedules_confirmed: false,
                notes: None,
                administration: None,
                updated_at: None,
            });
        }
        return out;
    }

    Vec::new()
}

fn fetch_from_google_places(key: &str, south: f64, west: f64, north: f64, east: f64) -> Vec<Church> {
    if key.is_empty() {
        return Vec::new();
    }
    let body = json!({
        "textQuery": "Congregação Cristã no Brasil",
        "languageCode": "pt-BR",
        "maxResultCount": 20,
        "locationRestriction": {
            "rectangle": {
                "low": { "latitude": south, "longitude": west },
                "high": { "latitude": north, "longitude": east }
            }
        }
    });
    let Ok(resp) = ureq::post("https://places.googleapis.com/v1/places:searchText")
        .set("X-Goog-Api-Key", key)
        .set("X-Goog-FieldMask", "places.id,places.displayName,places.formattedAddress,places.location")
        .send_json(body)
    else {
        return Vec::new();
    };
    let Ok(data) = resp.into_json::<Value>() else {
        return Vec::new();
    };
    let Some(places) = data.get("places").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    places
        .iter()
        .filter_map(|p| {
            let id = p.get("id")?.as_str()?;
            let lat = p.pointer("/location/latitude")?.as_f64()?;
            let lng = p.pointer("/location/longitude")?.as_f64()?;
            let raw_name = p
                .pointer("/displayName/text")
                .and_then(|v| v.as_str())
                .unwrap_or("Casa de Oração CCB");
            let clean = clean_ccb_name(raw_name);
            Some(Church {
                id: format!("gplace-{id}"),
                name: if clean.is_empty() {
                    "Casa de Oração CCB".to_string()
                } else {
                    clean
                },
                neighborhood: String::new(),
                city: String::new(),
                state: String::new(),
                address: p
                    .get("formattedAddress")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                lat,
                lng,
                schedules: Vec::new(),
                source: "openstreetmap".to_string(),
                schedules_confirmed: false,
                notes: Some("Encontrada via Google Places (servidor Rust)".to_string()),
                administration: None,
                updated_at: None,
            })
        })
        .collect()
}

fn parse_query_params(query: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            map.insert(k.to_string(), percent_decode(v));
        }
    }
    map
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                if let Ok(val) = u8::from_str_radix(&input[i + 1..i + 3], 16) {
                    out.push(val);
                    i += 3;
                } else {
                    out.push(b'%');
                    i += 1;
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8(out).unwrap_or_else(|_| input.to_string())
}

fn cors_headers() -> Vec<Header> {
    vec![
        Header::from_bytes("Access-Control-Allow-Origin", "*").unwrap(),
        Header::from_bytes("Access-Control-Allow-Methods", "GET,POST,OPTIONS").unwrap(),
        Header::from_bytes("Access-Control-Allow-Headers", "Content-Type").unwrap(),
    ]
}

fn respond_json(req: Request, status: u16, payload: Value) {
    let body = serde_json::to_string(&payload).unwrap_or_else(|_| "{}".to_string());
    let mut resp = Response::from_string(body).with_status_code(StatusCode(status));
    resp.add_header(Header::from_bytes("Content-Type", "application/json; charset=utf-8").unwrap());
    for h in cors_headers() {
        resp.add_header(h);
    }
    let _ = req.respond(resp);
}

fn mime_for(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "wasm" => "application/wasm",
        "svg" => "image/svg+xml",
        "json" => "application/json; charset=utf-8",
        "png" => "image/png",
        "ico" => "image/x-icon",
        _ => "application/octet-stream",
    }
}

fn handle_request(mut req: Request, state: &AppState) {
    if req.method() == &Method::Options {
        let mut resp = Response::empty(StatusCode(204));
        for h in cors_headers() {
            resp.add_header(h);
        }
        let _ = req.respond(resp);
        return;
    }

    let raw_url = req.url().to_string();
    let (path, query_str) = raw_url.split_once('?').unwrap_or((&raw_url, ""));

    match (req.method(), path) {
        (&Method::Get, "/api/health") => {
            let count = state.store.read().unwrap().len();
            respond_json(
                req,
                200,
                json!({
                    "ok": true,
                    "engine": "rust-native",
                    "serverMode": "local-pc-or-raspberry-pi",
                    "storedChurches": count,
                    "googlePlacesConfiguredOnServer": !state.google_key.is_empty(),
                }),
            );
        }
        (&Method::Get, "/api/churches") => {
            let all: Vec<Church> = state.store.read().unwrap().values().cloned().collect();
            respond_json(req, 200, json!({ "churches": all }));
        }
        (&Method::Post, "/api/churches") => {
            if !state.admin_token.is_empty() {
                let auth_ok = req
                    .headers()
                    .iter()
                    .find(|h| h.field.equiv("Authorization"))
                    .map(|h| h.value.as_str() == format!("Bearer {}", state.admin_token))
                    .unwrap_or(false);
                if !auth_ok {
                    respond_json(req, 401, json!({ "error": "Não autorizado." }));
                    return;
                }
            }
            const MAX_BODY_BYTES: u64 = 1_048_576;
            let mut body_str = String::new();
            if req
                .as_reader()
                .take(MAX_BODY_BYTES + 1)
                .read_to_string(&mut body_str)
                .is_err()
            {
                respond_json(req, 400, json!({ "error": "Falha ao ler corpo" }));
                return;
            }
            if body_str.len() as u64 > MAX_BODY_BYTES {
                respond_json(req, 413, json!({ "error": "Payload excede 1 MB" }));
                return;
            }
            let Ok(val) = serde_json::from_str::<Value>(&body_str) else {
                respond_json(req, 400, json!({ "error": "JSON inválido" }));
                return;
            };
            let list: Vec<Church> = if val.is_array() {
                serde_json::from_value(val).unwrap_or_default()
            } else if let Some(arr) = val.get("churches") {
                serde_json::from_value(arr.clone()).unwrap_or_default()
            } else {
                serde_json::from_value::<Church>(val).into_iter().collect()
            };
            let (all, added) = merge_into_store(state, list);
            let total = all.len();
            respond_json(req, 200, json!({ "ok": true, "added": added, "total": total, "churches": all }));
        }
        (&Method::Get, "/api/churches/region") => {
            let params = parse_query_params(query_str);
            let parse_f = |k: &str| params.get(k).and_then(|s| s.parse::<f64>().ok());
            let (Some(south), Some(west), Some(north), Some(east)) = (
                parse_f("south"),
                parse_f("west"),
                parse_f("north"),
                parse_f("east"),
            ) else {
                respond_json(req, 400, json!({ "error": "Parâmetros south/west/north/east inválidos." }));
                return;
            };

            let google_hits = fetch_from_google_places(&state.google_key, south, west, north, east);
            let osm_hits = fetch_from_overpass(south, west, north, east);
            let used_google = !google_hits.is_empty();
            let discovered_now = google_hits.len() + osm_hits.len();
            let mut combined = google_hits;
            combined.extend(osm_hits);

            let (all, added) = merge_into_store(state, combined);
            respond_json(
                req,
                200,
                json!({
                    "ok": true,
                    "engine": "rust-native",
                    "added": added,
                    "discoveredNow": discovered_now,
                    "usedGooglePlaces": used_google,
                    "churches": all,
                }),
            );
        }
        (&Method::Get, "/api/churches/nearby") => {
            let params = parse_query_params(query_str);
            let lat = params.get("lat").and_then(|s| s.parse::<f64>().ok());
            let lng = params.get("lng").and_then(|s| s.parse::<f64>().ok());
            let radius_m = params
                .get("radius_m")
                .and_then(|s| s.parse::<f64>().ok())
                .unwrap_or(5000.0)
                .clamp(100.0, 100_000.0);

            let (Some(lat), Some(lng)) = (lat, lng) else {
                respond_json(req, 400, json!({ "error": "Parâmetros lat e lng obrigatórios." }));
                return;
            };

            let store = state.store.read().unwrap();
            let mut hits: Vec<(f64, Church)> = store
                .values()
                .filter_map(|c| {
                    if !is_within_meters(lat, lng, c.lat, c.lng, radius_m) {
                        return None;
                    }
                    let d = haversine_meters(lat, lng, c.lat, c.lng);
                    Some((d, c.clone()))
                })
                .collect();
            hits.sort_by(|a, b| a.0.total_cmp(&b.0));

            let churches: Vec<Value> = hits
                .into_iter()
                .map(|(d, c)| json!({ "distanceMeters": d.round() as i64, "church": c }))
                .collect();
            respond_json(req, 200, json!({ "engine": "rust-native", "count": churches.len(), "results": churches }));
        }
        (&Method::Get, "/api/churches/search") => {
            let params = parse_query_params(query_str);
            let q = fold_pt_lower(params.get("q").map(|s| s.as_str()).unwrap_or("").trim());
            let store = state.store.read().unwrap();
            let matches: Vec<Church> = store
                .values()
                .filter(|c| {
                    if q.is_empty() {
                        return true;
                    }
                    let hay = fold_pt_lower(&format!("{} {} {} {}", c.name, c.neighborhood, c.city, c.address));
                    hay.contains(&q)
                })
                .take(100)
                .cloned()
                .collect();
            respond_json(req, 200, json!({ "engine": "rust-native", "count": matches.len(), "churches": matches }));
        }
        (_, p) if p.starts_with("/api/") => {
            respond_json(req, 404, json!({ "error": "Endpoint não encontrado" }));
        }
        (&Method::Get, _) if state.dist_dir_canon.is_some() => {
            let canon_dist = state.dist_dir_canon.as_ref().unwrap();
            let rel = if path == "/" { "index.html" } else { path.trim_start_matches('/') };
            // Rejeita componentes perigosos (.., prefixos absolutos) e valida canonicalize contra dist/
            let rel_path = Path::new(rel);
            let safe_rel = rel_path
                .components()
                .all(|c| matches!(c, Component::Normal(_)));
            let candidate = if safe_rel {
                fs::canonicalize(canon_dist.join(rel_path)).ok()
            } else {
                None
            };
            let file_path = match candidate {
                Some(p) if p.starts_with(canon_dist) && p.is_file() => p,
                _ => canon_dist.join("index.html"),
            };
            if let Ok(bytes) = fs::read(&file_path) {
                let mut resp = Response::from_data(bytes);
                resp.add_header(Header::from_bytes("Content-Type", mime_for(&file_path)).unwrap());
                resp.add_header(Header::from_bytes("X-Content-Type-Options", "nosniff").unwrap());
                resp.add_header(Header::from_bytes("X-Frame-Options", "DENY").unwrap());
                resp.add_header(Header::from_bytes("Cache-Control", "public, max-age=3600").unwrap());
                let _ = req.respond(resp);
            } else {
                respond_json(req, 404, json!({ "error": "Not found" }));
            }
        }
        _ => respond_json(req, 404, json!({ "error": "Not found" })),
    }
}

fn main() {
    let cwd = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let root_dir = if cwd.join("server").exists() {
        cwd
    } else if cwd.parent().map(|p| p.join("server").exists()).unwrap_or(false) {
        cwd.parent().unwrap().to_path_buf()
    } else {
        cwd
    };

    load_env_file(&root_dir);

    let port: u16 = env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(3001);
    let google_key = env::var("GOOGLE_MAPS_API_KEY")
        .or_else(|_| env::var("VITE_GOOGLE_MAPS_API_KEY"))
        .unwrap_or_default()
        .trim()
        .to_string();

    let host = env::var("HOST").unwrap_or_else(|_| "127.0.0.1".to_string());
    let admin_token = env::var("ADMIN_TOKEN").unwrap_or_default().trim().to_string();

    let churches_file = root_dir.join("server").join("data").join("churches.json");
    let dist_dir = root_dir.join("dist");
    let dist_dir_canon = fs::canonicalize(&dist_dir).ok();
    let initial = read_store(&churches_file);
    let initial_count = initial.len();

    let state = Arc::new(AppState {
        store: RwLock::new(initial),
        churches_file: churches_file.clone(),
        dist_dir_canon,
        google_key,
        admin_token,
    });

    let addr = format!("{host}:{port}");
    let server = Server::http(&addr).expect("Falha ao iniciar servidor HTTP Rust");

    println!("[CCB Rust Server] Rodando em http://{addr} ({initial_count} igrejas em memória)");
    println!(
        "[CCB Rust Server] Google Places API: {}",
        if state.google_key.is_empty() {
            "não configurada (usando OpenStreetMap gratuito)"
        } else {
            "ATIVA (chave protegida no servidor)"
        }
    );
    println!("[CCB Rust Server] Banco compartilhado: {}", churches_file.display());

    for req in server.incoming_requests() {
        let st = Arc::clone(&state);
        thread::spawn(move || handle_request(req, &st));
    }
}
