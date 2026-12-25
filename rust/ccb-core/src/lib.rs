//! Core domain engine for CCB Mapa Cultos — zero external dependencies,
//! shared identically between WebAssembly (`ccb-wasm`) in Android/Web
//! and the native server (`ccb-server`) on PC / Raspberry Pi.

use std::cmp::Ordering;

pub const EARTH_RADIUS_M: f64 = 6_371_000.0;

/// Fast WGS84 Haversine distance in meters.
#[inline]
pub fn haversine_meters(lat1: f64, lng1: f64, lat2: f64, lng2: f64) -> f64 {
    if (lat1 - lat2).abs() < 1e-9 && (lng1 - lng2).abs() < 1e-9 {
        return 0.0;
    }
    let d_lat = (lat2 - lat1).to_radians();
    let d_lng = (lng2 - lng1).to_radians();
    let r_lat1 = lat1.to_radians();
    let r_lat2 = lat2.to_radians();

    let sin_dlat = (d_lat * 0.5).sin();
    let sin_dlng = (d_lng * 0.5).sin();
    let h = sin_dlat * sin_dlat + r_lat1.cos() * r_lat2.cos() * sin_dlng * sin_dlng;
    let clamped = h.clamp(0.0, 1.0);
    2.0 * EARTH_RADIUS_M * clamped.sqrt().atan2((1.0 - clamped).sqrt())
}

/// Fast bounding-box pre-check + Haversine test (~25x faster deduplication).
#[inline]
pub fn is_within_meters(lat1: f64, lng1: f64, lat2: f64, lng2: f64, max_meters: f64) -> bool {
    let deg_pad = max_meters / 110_000.0 + 0.0001;
    if (lat1 - lat2).abs() > deg_pad || (lng1 - lng2).abs() > deg_pad * 1.5 {
        return false;
    }
    haversine_meters(lat1, lng1, lat2, lng2) < max_meters
}

/// Folds Portuguese diacritics to lowercase ASCII for instant accent-insensitive search.
/// Example: "Brás · Aclimação · Sacomã" -> "bras · aclimacao · sacoma".
pub fn fold_pt_lower(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        let mapped = match ch {
            'A'..='Z' => (ch as u8 + 32) as char,
            'á' | 'à' | 'â' | 'ã' | 'ä' | 'Á' | 'À' | 'Â' | 'Ã' | 'Ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' | 'Í' | 'Ì' | 'Î' | 'Ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' | 'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' | 'Ú' | 'Ù' | 'Û' | 'Ü' => 'u',
            'ç' | 'Ç' => 'c',
            'ñ' | 'Ñ' => 'n',
            other => other,
        };
        out.push(mapped);
    }
    out
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Urgency {
    Live = 0,
    Soon = 1,
    Today = 2,
    Tomorrow = 3,
    Later = 4,
    Unconfirmed = 5,
}

/// Bitmask de recorrência mensal:
/// - `0` = toda semana (Weekly)
/// - bits `0..=4` = 1ª..5ª ocorrência do dia da semana no mês
/// - bit `5` (`0x20`) = última ocorrência do mês
/// Suporta múltiplos ordinais (ex.: `"1º e 3º"` -> `0x05`, `"2ª e 4ª"` -> `0x0A`)
/// mantendo compatibilidade com códigos legados `1..=6` no FFI/JNI.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(transparent)]
pub struct RecurrenceRule(pub u8);

impl RecurrenceRule {
    pub const WEEKLY: Self = Self(0);
    pub const LAST_BIT: u8 = 1 << 5;

    #[inline]
    pub fn from_code(code: u8) -> Self {
        if code == 0 {
            return Self::WEEKLY;
        }
        if (code & 0x80) != 0 {
            return Self(code & 0x3F);
        }
        // Retrocompatibilidade com códigos legados 1..=6
        match code {
            1..=5 => Self(1u8 << (code - 1)),
            6 => Self(Self::LAST_BIT),
            _ => Self::WEEKLY,
        }
    }

    pub fn from_note(note: Option<&str>) -> Self {
        let Some(raw) = note else {
            return Self::WEEKLY;
        };
        let lower = fold_pt_lower(raw.trim());
        if lower.is_empty() {
            return Self::WEEKLY;
        }
        let mut mask = 0u8;
        if lower.contains("ultim") {
            mask |= Self::LAST_BIT;
        }
        let bytes = lower.as_bytes();
        for i in 0..bytes.len() {
            if (b'1'..=b'5').contains(&bytes[i]) {
                let rest = &lower[i + 1..];
                if rest.starts_with('º')
                    || rest.starts_with('ª')
                    || rest.starts_with('°')
                    || rest.starts_with('o')
                {
                    mask |= 1u8 << (bytes[i] - b'1');
                }
            }
        }
        Self(mask)
    }

    #[inline]
    pub fn matches(self, nth_week: u8, is_last_week: bool) -> bool {
        if self.0 == 0 {
            return true;
        }
        if (self.0 & Self::LAST_BIT) != 0 && is_last_week {
            return true;
        }
        if (1..=5).contains(&nth_week) {
            return (self.0 & (1u8 << (nth_week - 1))) != 0;
        }
        false
    }
}

#[derive(Clone, Copy, Debug)]
pub struct TimeContext {
    pub today_dow: u8,
    pub tomorrow_dow: u8,
    pub now_minutes: u16,
    pub today_nth: u8,
    pub today_is_last_week: bool,
    pub tomorrow_nth: u8,
    pub tomorrow_is_last_week: bool,
}

#[derive(Clone, Copy, Debug)]
pub struct CompactSchedule {
    /// Original index inside church.schedules array (0..N)
    pub orig_idx: u16,
    /// Bitmask of days (bit 0 = Dom .. bit 6 = Sáb)
    pub days_mask: u8,
    /// Start time in minutes from 00:00 (e.g. 19:30 -> 1170)
    pub start_min: u16,
    /// Duration in minutes (default 75)
    pub duration_min: u16,
    pub recurrence: RecurrenceRule,
}

#[derive(Clone, Debug)]
pub struct CompactChurch {
    pub lat: f64,
    pub lng: f64,
    pub folded_haystack: String,
    pub schedules: Vec<CompactSchedule>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EvalRow {
    pub church_idx: u32,
    pub urgency: Urgency,
    /// Index inside church.schedules or -1
    pub schedule_idx: i32,
    /// Minutes until start (negative if live; -9999 if none)
    pub minutes_until_start: i32,
    /// Minutes remaining if live, else -1
    pub minutes_remaining: i32,
    pub has_tomorrow: bool,
    /// 0..=6 day of week of the next schedule, or 255 if none
    pub next_dow: u8,
    /// Rounded distance in meters, or -1 if no user location
    pub distance_meters: i32,
}

pub fn evaluate_schedules(schedules: &[CompactSchedule], ctx: &TimeContext) -> EvalRow {
    if schedules.is_empty() {
        return EvalRow {
            church_idx: 0,
            urgency: Urgency::Unconfirmed,
            schedule_idx: -1,
            minutes_until_start: -9999,
            minutes_remaining: -1,
            has_tomorrow: false,
            next_dow: 255,
            distance_meters: -1,
        };
    }

    let today_bit = 1u8 << (ctx.today_dow % 7);
    let tomorrow_bit = 1u8 << (ctx.tomorrow_dow % 7);
    let now_min = ctx.now_minutes as i32;

    // Collect today & tomorrow matching indices on stack/small vec
    let mut today_matches: Vec<CompactSchedule> = Vec::with_capacity(4);
    let mut first_tomorrow: Option<CompactSchedule> = None;

    for &s in schedules {
        if (s.days_mask & today_bit) != 0 && s.recurrence.matches(ctx.today_nth, ctx.today_is_last_week) {
            today_matches.push(s);
        }
        if (s.days_mask & tomorrow_bit) != 0
            && s.recurrence.matches(ctx.tomorrow_nth, ctx.tomorrow_is_last_week)
        {
            match first_tomorrow {
                None => first_tomorrow = Some(s),
                Some(prev) if s.start_min < prev.start_min => first_tomorrow = Some(s),
                _ => {}
            }
        }
    }

    if today_matches.len() > 1 {
        today_matches.sort_unstable_by_key(|s| s.start_min);
    }
    let has_tomorrow = first_tomorrow.is_some();

    // 1. LIVE right now?
    for &s in &today_matches {
        let start = s.start_min as i32;
        let dur = s.duration_min as i32;
        if now_min >= start && now_min < start + dur {
            return EvalRow {
                church_idx: 0,
                urgency: Urgency::Live,
                schedule_idx: s.orig_idx as i32,
                minutes_until_start: start - now_min,
                minutes_remaining: start + dur - now_min,
                has_tomorrow,
                next_dow: ctx.today_dow,
                distance_meters: -1,
            };
        }
    }

    // 2. Upcoming TODAY (soon <= 120m, or later today)
    for &s in &today_matches {
        let start = s.start_min as i32;
        if start > now_min {
            let diff = start - now_min;
            return EvalRow {
                church_idx: 0,
                urgency: if diff <= 120 { Urgency::Soon } else { Urgency::Today },
                schedule_idx: s.orig_idx as i32,
                minutes_until_start: diff,
                minutes_remaining: -1,
                has_tomorrow,
                next_dow: ctx.today_dow,
                distance_meters: -1,
            };
        }
    }

    // 3. TOMORROW
    if let Some(s) = first_tomorrow {
        let diff = 24 * 60 - now_min + s.start_min as i32;
        return EvalRow {
            church_idx: 0,
            urgency: Urgency::Tomorrow,
            schedule_idx: s.orig_idx as i32,
            minutes_until_start: diff,
            minutes_remaining: -1,
            has_tomorrow: true,
            next_dow: ctx.tomorrow_dow,
            distance_meters: -1,
        };
    }

    // 4. Next 2..=7 days
    for offset in 2u8..=7u8 {
        let target_dow = (ctx.today_dow + offset) % 7;
        let bit = 1u8 << target_dow;
        let mut best: Option<CompactSchedule> = None;
        for &s in schedules {
            if (s.days_mask & bit) != 0 {
                match best {
                    None => best = Some(s),
                    Some(prev) if s.start_min < prev.start_min => best = Some(s),
                    _ => {}
                }
            }
        }
        if let Some(s) = best {
            let diff = (offset as i32) * 24 * 60 - now_min + s.start_min as i32;
            return EvalRow {
                church_idx: 0,
                urgency: Urgency::Later,
                schedule_idx: s.orig_idx as i32,
                minutes_until_start: diff,
                minutes_remaining: -1,
                has_tomorrow: false,
                next_dow: target_dow,
                distance_meters: -1,
            };
        }
    }

    EvalRow {
        church_idx: 0,
        urgency: Urgency::Later,
        schedule_idx: 0,
        minutes_until_start: -9999,
        minutes_remaining: -1,
        has_tomorrow: false,
        next_dow: 255,
        distance_meters: -1,
    }
}

/// Stateful in-memory engine holding all loaded churches in contiguous memory.
pub struct ChurchEngine {
    pub churches: Vec<CompactChurch>,
    pub last_eval: Vec<EvalRow>,
    pub last_search: Vec<u32>,
}

impl ChurchEngine {
    pub fn new() -> Self {
        Self {
            churches: Vec::new(),
            last_eval: Vec::new(),
            last_search: Vec::new(),
        }
    }

    pub fn reset(&mut self, capacity: usize) {
        self.churches.clear();
        self.churches.reserve(capacity);
        self.last_eval.clear();
        self.last_search.clear();
    }

    pub fn add_church(&mut self, lat: f64, lng: f64, raw_haystack: &str) -> u32 {
        let idx = self.churches.len() as u32;
        self.churches.push(CompactChurch {
            lat,
            lng,
            folded_haystack: fold_pt_lower(raw_haystack),
            schedules: Vec::with_capacity(4),
        });
        idx
    }

    pub fn add_schedule(
        &mut self,
        church_idx: u32,
        days_mask: u8,
        start_min: u16,
        duration_min: u16,
        recurrence_code: u8,
    ) {
        if let Some(c) = self.churches.get_mut(church_idx as usize) {
            let orig_idx = c.schedules.len() as u16;
            c.schedules.push(CompactSchedule {
                orig_idx,
                days_mask,
                start_min,
                duration_min: if duration_min == 0 { 75 } else { duration_min },
                recurrence: RecurrenceRule::from_code(recurrence_code),
            });
        }
    }

    /// Evaluates every church, calculates Haversine distance, and sorts by urgency then proximity.
    pub fn evaluate_all(
        &mut self,
        user_loc: Option<(f64, f64)>,
        ctx: &TimeContext,
    ) -> &[EvalRow] {
        self.last_eval.clear();
        self.last_eval.reserve(self.churches.len());

        for (i, church) in self.churches.iter().enumerate() {
            let mut row = evaluate_schedules(&church.schedules, ctx);
            row.church_idx = i as u32;
            if let Some((ulat, ulng)) = user_loc {
                row.distance_meters = haversine_meters(ulat, ulng, church.lat, church.lng).round() as i32;
            }
            self.last_eval.push(row);
        }

        self.last_eval.sort_by(|a, b| {
            let u = (a.urgency as u8).cmp(&(b.urgency as u8));
            if u != Ordering::Equal {
                return u;
            }
            if a.distance_meters >= 0 && b.distance_meters >= 0 {
                let d = a.distance_meters.cmp(&b.distance_meters);
                if d != Ordering::Equal {
                    return d;
                }
            }
            a.church_idx.cmp(&b.church_idx)
        });

        &self.last_eval
    }

    /// Accent-insensitive search across currently evaluated TODAY churches,
    /// ordered strictly by proximity (nearest first, tie-breaking by urgency)
    /// so a nationwide database never puts a distant state ahead of nearby churches.
    pub fn search_today(&mut self, query: &str) -> &[u32] {
        let needle = fold_pt_lower(query.trim());
        let mut matched: Vec<&EvalRow> = Vec::new();

        for row in &self.last_eval {
            if !matches!(row.urgency, Urgency::Live | Urgency::Soon | Urgency::Today) {
                continue;
            }
            if needle.is_empty() {
                matched.push(row);
            } else if let Some(c) = self.churches.get(row.church_idx as usize) {
                if c.folded_haystack.contains(&needle) {
                    matched.push(row);
                }
            }
        }

        matched.sort_by(|a, b| {
            if a.distance_meters >= 0 && b.distance_meters >= 0 {
                let d = a.distance_meters.cmp(&b.distance_meters);
                if d != Ordering::Equal {
                    return d;
                }
            }
            let u = (a.urgency as u8).cmp(&(b.urgency as u8));
            if u != Ordering::Equal {
                return u;
            }
            a.church_idx.cmp(&b.church_idx)
        });

        self.last_search.clear();
        self.last_search.reserve(matched.len());
        for row in matched {
            self.last_search.push(row.church_idx);
        }

        &self.last_search
    }
}

impl Default for ChurchEngine {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_haversine_ipiranga_to_sacoma() {
        // CCB Ipiranga (-23.598612, -46.605658) -> Metrô Sacomã (-23.6015, -46.6026) ~ 445m
        let d = haversine_meters(-23.598612, -46.605658, -23.6015, -46.6026);
        assert!(d > 400.0 && d < 500.0, "expected ~445m, got {}", d);
        assert!(is_within_meters(-23.5986, -46.6056, -23.5987, -46.6057, 85.0));
        assert!(!is_within_meters(-23.5986, -46.6056, -23.5494, -46.6152, 85.0));
    }

    #[test]
    fn test_fold_pt_lower_accents() {
        assert_eq!(fold_pt_lower("Brás — Aclimação · Sacomã"), "bras — aclimacao · sacoma");
        assert_eq!(fold_pt_lower("SÃO PAULO"), "sao paulo");
    }

    #[test]
    fn test_schedule_live_soon_today_and_monthly_recurrence() {
        let mut eng = ChurchEngine::new();
        // Church 0: Live now (19:30, now = 19:50)
        let c0 = eng.add_church(-23.5986, -46.6056, "Ipiranga São Paulo");
        eng.add_schedule(c0, 1 << 3, 19 * 60 + 30, 75, 0);

        // Church 1: Soon (20:30, now = 19:50 -> 40 min)
        let c1 = eng.add_church(-23.5800, -46.5870, "Vila Prudente");
        eng.add_schedule(c1, 1 << 3, 20 * 60 + 30, 75, 0);

        // Church 2: Monthly 1st Wednesday only (should NOT trigger on 3rd Wednesday)
        let c2 = eng.add_church(-23.5500, -46.6150, "Brás Central");
        eng.add_schedule(c2, 1 << 3, 19 * 60 + 30, 75, 1);

        let ctx = TimeContext {
            today_dow: 3,
            tomorrow_dow: 4,
            now_minutes: 19 * 60 + 50,
            today_nth: 3,
            today_is_last_week: false,
            tomorrow_nth: 3,
            tomorrow_is_last_week: false,
        };

        let rows = eng.evaluate_all(Some((-23.5986, -46.6056)), &ctx);
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0].church_idx, c0);
        assert_eq!(rows[0].urgency, Urgency::Live);
        assert_eq!(rows[0].minutes_remaining, 55);

        assert_eq!(rows[1].church_idx, c1);
        assert_eq!(rows[1].urgency, Urgency::Soon);
        assert_eq!(rows[1].minutes_until_start, 40);

        assert_eq!(rows[2].church_idx, c2);
        assert_eq!(rows[2].urgency, Urgency::Later);

        // Accent-insensitive search
        let hits = eng.search_today("sao paulo");
        assert_eq!(hits, &[c0]);
    }

    #[test]
    fn test_biweekly_recurrence_bitmask() {
        let r13 = RecurrenceRule::from_note(Some("1º e 3º"));
        assert!(r13.matches(1, false));
        assert!(!r13.matches(2, false));
        assert!(r13.matches(3, false));
        assert!(!r13.matches(4, false));

        let r24 = RecurrenceRule::from_code(0x80 | (1 << 1) | (1 << 3));
        assert!(!r24.matches(1, false));
        assert!(r24.matches(2, false));
        assert!(!r24.matches(3, false));
        assert!(r24.matches(4, false));

        // Legacy code 6 = LastOfMonth still works
        let last = RecurrenceRule::from_code(6);
        assert!(last.matches(4, true));
        assert!(!last.matches(2, false));
    }

    #[test]
    fn test_today_list_prefers_nearest_church_even_across_brazil() {
        let mut eng = ChurchEngine::new();
        // Distant church in Manaus LIVE right now (~2700 km away)
        let manaus = eng.add_church(-3.1190, -60.0217, "Manaus AM");
        eng.add_schedule(manaus, 1 << 3, 19 * 60 + 30, 75, 0);

        // Nearby church in Ipiranga starting later today (~400 m away)
        let ipiranga = eng.add_church(-23.5986, -46.6056, "Ipiranga São Paulo");
        eng.add_schedule(ipiranga, 1 << 3, 21 * 60 + 00, 75, 0);

        let ctx = TimeContext {
            today_dow: 3,
            tomorrow_dow: 4,
            now_minutes: 19 * 60 + 45,
            today_nth: 2,
            today_is_last_week: false,
            tomorrow_nth: 2,
            tomorrow_is_last_week: false,
        };

        eng.evaluate_all(Some((-23.5990, -46.6050)), &ctx);
        let ordered = eng.search_today("");
        assert_eq!(ordered, &[ipiranga, manaus]);
    }
}
