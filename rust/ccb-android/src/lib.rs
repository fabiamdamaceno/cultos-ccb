//! Native Android ARM64/ARMv7 JNI bindings (`libccb_core.so`) exposing `ccb-core`
//! directly to Kotlin without WebView, JS, or WASM overhead.

use ccb_core::{haversine_meters, ChurchEngine, TimeContext};
use jni::objects::{JClass, JIntArray, JString};
use jni::sys::{jboolean, jdouble, jint, jstring, JNI_TRUE};
use jni::JNIEnv;
use std::sync::Mutex;

static ENGINE: Mutex<Option<ChurchEngine>> = Mutex::new(None);

fn with_engine<R>(f: impl FnOnce(&mut ChurchEngine) -> R) -> R {
    let mut guard = ENGINE.lock().unwrap_or_else(|e| e.into_inner());
    let engine = guard.get_or_insert_with(ChurchEngine::new);
    f(engine)
}

#[no_mangle]
pub extern "system" fn Java_br_ccb_mapacultos_engine_RustEngine_nativeVersion<'local>(
    env: JNIEnv<'local>,
    _class: JClass<'local>,
) -> jstring {
    env.new_string("ccb-core Rust Native ARM (JNI)")
        .map(|s| s.into_raw())
        .unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_br_ccb_mapacultos_engine_RustEngine_nativeReset<'local>(
    _env: JNIEnv<'local>,
    _class: JClass<'local>,
    capacity: jint,
) {
    with_engine(|eng| eng.reset(capacity.max(0) as usize));
}

#[no_mangle]
pub extern "system" fn Java_br_ccb_mapacultos_engine_RustEngine_nativeAddChurch<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    lat: jdouble,
    lng: jdouble,
    haystack: JString<'local>,
) -> jint {
    let text: String = env
        .get_string(&haystack)
        .map(|s| s.into())
        .unwrap_or_default();
    with_engine(|eng| eng.add_church(lat, lng, &text) as jint)
}

#[no_mangle]
pub extern "system" fn Java_br_ccb_mapacultos_engine_RustEngine_nativeAddSchedule<'local>(
    _env: JNIEnv<'local>,
    _class: JClass<'local>,
    church_idx: jint,
    days_mask: jint,
    start_min: jint,
    duration_min: jint,
    recurrence_code: jint,
) {
    if church_idx < 0 {
        return;
    }
    with_engine(|eng| {
        eng.add_schedule(
            church_idx as u32,
            (days_mask & 0x7F) as u8,
            start_min.clamp(0, 1440) as u16,
            duration_min.clamp(0, 600) as u16,
            recurrence_code.clamp(0, 6) as u8,
        );
    });
}

#[no_mangle]
pub extern "system" fn Java_br_ccb_mapacultos_engine_RustEngine_nativeEvaluateAll<'local>(
    env: JNIEnv<'local>,
    _class: JClass<'local>,
    has_user: jboolean,
    user_lat: jdouble,
    user_lng: jdouble,
    today_dow: jint,
    tomorrow_dow: jint,
    now_minutes: jint,
    today_nth: jint,
    today_is_last: jboolean,
    tomorrow_nth: jint,
    tomorrow_is_last: jboolean,
) -> JIntArray<'local> {
    let ctx = TimeContext {
        today_dow: (today_dow.rem_euclid(7)) as u8,
        tomorrow_dow: (tomorrow_dow.rem_euclid(7)) as u8,
        now_minutes: now_minutes.clamp(0, 1440) as u16,
        today_nth: today_nth.clamp(1, 5) as u8,
        today_is_last_week: today_is_last == JNI_TRUE,
        tomorrow_nth: tomorrow_nth.clamp(1, 5) as u8,
        tomorrow_is_last_week: tomorrow_is_last == JNI_TRUE,
    };
    let user_loc = if has_user == JNI_TRUE {
        Some((user_lat, user_lng))
    } else {
        None
    };

    let flat: Vec<jint> = with_engine(|eng| {
        let rows = eng.evaluate_all(user_loc, &ctx);
        let mut out = Vec::with_capacity(rows.len() * 8);
        for row in rows {
            out.push(row.church_idx as jint);
            out.push(row.urgency as jint);
            out.push(row.schedule_idx as jint);
            out.push(row.minutes_until_start as jint);
            out.push(row.minutes_remaining as jint);
            out.push(if row.has_tomorrow { 1 } else { 0 });
            out.push(row.next_dow as jint);
            out.push(row.distance_meters as jint);
        }
        out
    });

    let arr = env
        .new_int_array(flat.len() as i32)
        .expect("Failed to allocate JNI IntArray");
    let _ = env.set_int_array_region(&arr, 0, &flat);
    arr
}

#[no_mangle]
pub extern "system" fn Java_br_ccb_mapacultos_engine_RustEngine_nativeSearchToday<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    query: JString<'local>,
) -> JIntArray<'local> {
    let q: String = env
        .get_string(&query)
        .map(|s| s.into())
        .unwrap_or_default();

    let hits: Vec<jint> = with_engine(|eng| {
        eng.search_today(&q).iter().map(|&idx| idx as jint).collect()
    });

    let arr = env
        .new_int_array(hits.len() as i32)
        .expect("Failed to allocate JNI search IntArray");
    let _ = env.set_int_array_region(&arr, 0, &hits);
    arr
}

#[no_mangle]
pub extern "system" fn Java_br_ccb_mapacultos_engine_RustEngine_nativeHaversineMeters<'local>(
    _env: JNIEnv<'local>,
    _class: JClass<'local>,
    lat1: jdouble,
    lng1: jdouble,
    lat2: jdouble,
    lng2: jdouble,
) -> jdouble {
    haversine_meters(lat1, lng1, lat2, lng2)
}
