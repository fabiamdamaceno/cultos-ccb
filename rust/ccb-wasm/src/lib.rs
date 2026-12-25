//! Zero-dependency WebAssembly bridge exposing `ccb-core` directly to JS/Android WebView.
//! Compiles with `cargo build --release --target wasm32-unknown-unknown` to ~25 KB!

use ccb_core::{ChurchEngine, TimeContext};
use std::cell::RefCell;

pub const EVAL_STRIDE_I32: usize = 8;

struct WasmState {
    engine: ChurchEngine,
    eval_flat: Vec<i32>,
}

thread_local! {
    static STATE: RefCell<WasmState> = RefCell::new(WasmState {
        engine: ChurchEngine::new(),
        eval_flat: Vec::new(),
    });
}

#[no_mangle]
pub extern "C" fn wasm_alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

#[no_mangle]
pub unsafe extern "C" fn wasm_dealloc(ptr: *mut u8, len: usize) {
    if !ptr.is_null() && len > 0 {
        let _ = Vec::from_raw_parts(ptr, 0, len);
    }
}

#[no_mangle]
pub extern "C" fn engine_reset(capacity: usize) {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        st.engine.reset(capacity);
        st.eval_flat.clear();
    });
}

#[no_mangle]
pub unsafe extern "C" fn engine_add_church(
    lat: f64,
    lng: f64,
    haystack_ptr: *const u8,
    haystack_len: usize,
) -> u32 {
    let haystack = if haystack_ptr.is_null() || haystack_len == 0 {
        ""
    } else {
        let bytes = std::slice::from_raw_parts(haystack_ptr, haystack_len);
        std::str::from_utf8(bytes).unwrap_or("")
    };
    STATE.with(|s| s.borrow_mut().engine.add_church(lat, lng, haystack))
}

#[no_mangle]
pub extern "C" fn engine_add_schedule(
    church_idx: u32,
    days_mask: u8,
    start_min: u16,
    duration_min: u16,
    recurrence_code: u8,
) {
    STATE.with(|s| {
        s.borrow_mut()
            .engine
            .add_schedule(church_idx, days_mask, start_min, duration_min, recurrence_code);
    });
}

#[no_mangle]
pub extern "C" fn engine_count() -> u32 {
    STATE.with(|s| s.borrow().engine.churches.len() as u32)
}

/// Evaluates & sorts all churches in compiled Rust and packs results into a flat i32 buffer
/// with stride 8:
/// [church_idx, urgency, schedule_idx, minutes_until_start, minutes_remaining, has_tomorrow, next_dow, distance_meters]
#[no_mangle]
pub extern "C" fn engine_evaluate_all(
    has_user: u32,
    user_lat: f64,
    user_lng: f64,
    today_dow: u32,
    tomorrow_dow: u32,
    now_minutes: u32,
    today_nth: u32,
    today_is_last: u32,
    tomorrow_nth: u32,
    tomorrow_is_last: u32,
) -> u32 {
    let ctx = TimeContext {
        today_dow: today_dow as u8,
        tomorrow_dow: tomorrow_dow as u8,
        now_minutes: now_minutes as u16,
        today_nth: today_nth as u8,
        today_is_last_week: today_is_last != 0,
        tomorrow_nth: tomorrow_nth as u8,
        tomorrow_is_last_week: tomorrow_is_last != 0,
    };
    let user_loc = if has_user != 0 {
        Some((user_lat, user_lng))
    } else {
        None
    };

    STATE.with(|s| {
        let mut st = s.borrow_mut();
        let count = st.engine.evaluate_all(user_loc, &ctx).len();
        st.eval_flat.clear();
        st.eval_flat.reserve(count * EVAL_STRIDE_I32);
        let WasmState { engine, eval_flat } = &mut *st;
        for row in &engine.last_eval {
            eval_flat.push(row.church_idx as i32);
            eval_flat.push(row.urgency as i32);
            eval_flat.push(row.schedule_idx);
            eval_flat.push(row.minutes_until_start);
            eval_flat.push(row.minutes_remaining);
            eval_flat.push(if row.has_tomorrow { 1 } else { 0 });
            eval_flat.push(row.next_dow as i32);
            eval_flat.push(row.distance_meters);
        }
        count as u32
    })
}

#[no_mangle]
pub extern "C" fn engine_eval_ptr() -> *const i32 {
    STATE.with(|s| s.borrow().eval_flat.as_ptr())
}

#[no_mangle]
pub unsafe extern "C" fn engine_search_today(query_ptr: *const u8, query_len: usize) -> u32 {
    let query = if query_ptr.is_null() || query_len == 0 {
        ""
    } else {
        let bytes = std::slice::from_raw_parts(query_ptr, query_len);
        std::str::from_utf8(bytes).unwrap_or("")
    };
    STATE.with(|s| s.borrow_mut().engine.search_today(query).len() as u32)
}

#[no_mangle]
pub extern "C" fn engine_search_ptr() -> *const u32 {
    STATE.with(|s| s.borrow().engine.last_search.as_ptr())
}
