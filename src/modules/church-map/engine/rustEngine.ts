import wasmUrl from '../wasm/ccb_core.wasm?url';
import {
  Church,
  DayOfWeek,
  EvaluatedChurch,
  GeoPoint,
  NextServiceEvaluation,
  ServiceSchedule,
  UrgencyLevel,
} from '../types';
import {
  createScheduleTimeContext,
  DAY_SHORT_LABELS,
  formatCountdown,
  formatCountdownLong,
  matchesMonthlyRecurrenceFast,
  parseRecurrenceMask,
  SERVICE_TYPE_SHORT,
} from './scheduleEngine';

interface CcbWasmExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  wasm_alloc: (len: number) => number;
  wasm_dealloc: (ptr: number, len: number) => void;
  engine_reset: (capacity: number) => void;
  engine_add_church: (lat: number, lng: number, haystackPtr: number, haystackLen: number) => number;
  engine_add_schedule: (
    churchIdx: number,
    daysMask: number,
    startMin: number,
    durationMin: number,
    recurrenceCode: number
  ) => void;
  engine_count: () => number;
  engine_evaluate_all: (
    hasUser: number,
    userLat: number,
    userLng: number,
    todayDow: number,
    tomorrowDow: number,
    nowMinutes: number,
    todayNth: number,
    todayIsLast: number,
    tomorrowNth: number,
    tomorrowIsLast: number
  ) => number;
  engine_eval_ptr: () => number;
  engine_search_today: (queryPtr: number, queryLen: number) => number;
  engine_search_ptr: () => number;
}

const URGENCY_BY_CODE: UrgencyLevel[] = [
  'live',
  'soon',
  'today',
  'tomorrow',
  'later',
  'unconfirmed',
];

const EVAL_STRIDE = 8;
const EMPTY_SCHEDULES: ServiceSchedule[] = [];
const textEncoder = new TextEncoder();

let wasmExports: CcbWasmExports | null = null;
let loadPromise: Promise<boolean> | null = null;
let syncedChurchesRef: Church[] | null = null;
let lastEvalDurationMs = 0;

function parseRecurrenceCode(note?: string): number {
  const mask = parseRecurrenceMask(note);
  return mask === 0 ? 0 : 0x80 | mask;
}

function parseStartMin(hhmm: string): number {
  const idx = hhmm.indexOf(':');
  if (idx <= 0) return 0;
  return (Number(hhmm.slice(0, idx)) || 0) * 60 + (Number(hhmm.slice(idx + 1)) || 0);
}

/**
 * Loads and instantiates the compiled Rust `ccb_core.wasm` binary from local bundle assets.
 * Safe to call multiple times — resolves in ~1-3ms inside Android WebView and modern browsers.
 */
export function initRustWasmEngine(): Promise<boolean> {
  if (wasmExports) return Promise.resolve(true);
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      if (typeof WebAssembly === 'undefined') return false;
      const res = await fetch(wasmUrl);
      if (!res.ok) return false;
      const bytes = await res.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, {});
      wasmExports = instance.exports as CcbWasmExports;
      return true;
    } catch {
      return false;
    }
  })();

  return loadPromise;
}

export function isRustWasmReady(): boolean {
  return wasmExports !== null;
}

export function getLastRustEvalMs(): number {
  return lastEvalDurationMs;
}

function writeUtf8(exp: CcbWasmExports, text: string): { ptr: number; len: number } {
  const encoded = textEncoder.encode(text);
  const len = encoded.length;
  if (len === 0) return { ptr: 0, len: 0 };
  const ptr = exp.wasm_alloc(len);
  new Uint8Array(exp.memory.buffer, ptr, len).set(encoded);
  return { ptr, len };
}

function ensureChurchesSynced(exp: CcbWasmExports, churches: Church[]): void {
  if (syncedChurchesRef === churches && exp.engine_count() === churches.length) {
    return;
  }
  exp.engine_reset(churches.length);

  for (let i = 0; i < churches.length; i++) {
    const c = churches[i];
    const haystack = `${c.name} ${c.neighborhood} ${c.city} ${c.address}`;
    const { ptr, len } = writeUtf8(exp, haystack);
    const idx = exp.engine_add_church(c.lat, c.lng, ptr, len);
    if (len > 0) exp.wasm_dealloc(ptr, len);

    const schedules = c.schedules;
    for (let j = 0; j < schedules.length; j++) {
      const s = schedules[j];
      let mask = 0;
      for (let d = 0; d < s.days.length; d++) {
        mask |= 1 << s.days[d];
      }
      exp.engine_add_schedule(
        idx,
        mask,
        parseStartMin(s.startTime),
        s.durationMinutes ?? 75,
        parseRecurrenceCode(s.recurrenceNote)
      );
    }
  }

  syncedChurchesRef = churches;
}

/**
 * Evaluates & sorts ALL churches inside compiled Rust WebAssembly (`ccb-core`).
 * Returns `null` only if WASM hasn't finished initializing yet (first ~2ms of cold start).
 */
export function evaluateChurchesWithRust(
  churches: Church[],
  userLocation: GeoPoint | null,
  now: Date
): EvaluatedChurch[] | null {
  const exp = wasmExports;
  if (!exp) return null;

  const t0 = performance.now();
  ensureChurchesSynced(exp, churches);

  const ctx = createScheduleTimeContext(now);
  const count = exp.engine_evaluate_all(
    userLocation ? 1 : 0,
    userLocation ? userLocation.lat : 0,
    userLocation ? userLocation.lng : 0,
    ctx.todayDow,
    ctx.tomorrowDow,
    ctx.nowMinutes,
    ctx.todayNth,
    ctx.todayIsLastWeek ? 1 : 0,
    ctx.tomorrowNth,
    ctx.tomorrowIsLastWeek ? 1 : 0
  );

  const ptr = exp.engine_eval_ptr();
  const flat = new Int32Array(exp.memory.buffer, ptr, count * EVAL_STRIDE);

  const results: EvaluatedChurch[] = new Array(count);

  for (let i = 0; i < count; i++) {
    const base = i * EVAL_STRIDE;
    const churchIdx = flat[base];
    const urgencyCode = flat[base + 1];
    const schedIdx = flat[base + 2];
    const minutesUntilStart = flat[base + 3];
    const minutesRemaining = flat[base + 4];
    const hasTomorrow = flat[base + 5] === 1;
    const nextDow = flat[base + 6];
    const distanceMetersRaw = flat[base + 7];

    const church = churches[churchIdx];
    const urgency = URGENCY_BY_CODE[urgencyCode] ?? 'later';
    const schedule = schedIdx >= 0 && schedIdx < church.schedules.length ? church.schedules[schedIdx] : null;

    let statusLabel = 'Cultos em outros dias';
    let pinBadgeText: string | null = null;

    if (urgency === 'unconfirmed') {
      statusLabel = 'Horários não confirmados · consulte o Relatório Digital';
    } else if (urgency === 'live' && schedule) {
      pinBadgeText = 'AGORA';
      statusLabel = `${SERVICE_TYPE_SHORT[schedule.type]} acontecendo agora · ${schedule.startTime}`;
    } else if (urgency === 'soon' && schedule) {
      pinBadgeText = formatCountdown(minutesUntilStart);
      statusLabel = `${SERVICE_TYPE_SHORT[schedule.type]} começa ${formatCountdownLong(minutesUntilStart)} · ${schedule.startTime}`;
    } else if (urgency === 'today' && schedule) {
      pinBadgeText = schedule.startTime;
      statusLabel = `${SERVICE_TYPE_SHORT[schedule.type]} hoje às ${schedule.startTime}`;
    } else if (urgency === 'tomorrow' && schedule) {
      pinBadgeText = 'Amanhã';
      statusLabel = `Amanhã (${DAY_SHORT_LABELS[ctx.tomorrowDow]}) às ${schedule.startTime} · ${SERVICE_TYPE_SHORT[schedule.type]}`;
    } else if (urgency === 'later' && schedule && nextDow >= 0 && nextDow <= 6) {
      statusLabel = `Próximo: ${DAY_SHORT_LABELS[nextDow as DayOfWeek]} às ${schedule.startTime} · ${SERVICE_TYPE_SHORT[schedule.type]}`;
    }

    const evaluation: NextServiceEvaluation = {
      urgency,
      schedule,
      minutesUntilStart: minutesUntilStart === -9999 ? null : minutesUntilStart,
      minutesRemaining: minutesRemaining >= 0 ? minutesRemaining : null,
      nextDate: null,
      pinBadgeText,
      statusLabel,
      todayServices:
        urgency === 'live' || urgency === 'soon' || urgency === 'today'
          ? church.schedules.filter(
              (s) =>
                s.days.includes(ctx.todayDow) &&
                matchesMonthlyRecurrenceFast(s, ctx.todayNth, ctx.todayIsLastWeek)
            )
          : EMPTY_SCHEDULES,
      tomorrowServices: hasTomorrow
        ? church.schedules.filter(
            (s) =>
              s.days.includes(ctx.tomorrowDow) &&
              matchesMonthlyRecurrenceFast(s, ctx.tomorrowNth, ctx.tomorrowIsLastWeek)
          )
        : EMPTY_SCHEDULES,
    };

    results[i] = {
      church,
      evaluation,
      distanceMeters: distanceMetersRaw >= 0 ? distanceMetersRaw : null,
    };
  }

  lastEvalDurationMs = performance.now() - t0;
  return results;
}

/**
 * Accent-insensitive Portuguese search inside compiled Rust WASM (`"bras"` -> `"Brás"`, `"sacoma"` -> `"Sacomã"`).
 * Returns matching Church IDs ordered by urgency + proximity, or `null` if WASM is not yet synced.
 */
export function searchTodayIdsWithRust(churches: Church[], query: string): string[] | null {
  const exp = wasmExports;
  if (!exp || syncedChurchesRef !== churches) return null;

  const { ptr, len } = writeUtf8(exp, query);
  const count = exp.engine_search_today(ptr, len);
  if (len > 0) exp.wasm_dealloc(ptr, len);

  const outPtr = exp.engine_search_ptr();
  const indices = new Uint32Array(exp.memory.buffer, outPtr, count);
  const ids = new Array<string>(count);
  for (let i = 0; i < count; i++) {
    ids[i] = churches[indices[i]].id;
  }
  return ids;
}
