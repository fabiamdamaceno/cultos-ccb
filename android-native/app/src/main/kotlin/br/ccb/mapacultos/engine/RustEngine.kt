package br.ccb.mapacultos.engine

import android.util.Log
import br.ccb.mapacultos.model.*
import java.util.Calendar

/**
 * Bridge JNI direta para `libccb_core.so` (Rust nativo ARM64 / ARMv7).
 * Executa avaliação de cultos, distâncias Haversine, ordenação e busca sem acento direto na CPU ARM.
 */
object RustEngine {
    private const val TAG = "CCBRustNative"
    private const val EVAL_STRIDE = 8

    init {
        System.loadLibrary("ccb_core")
        Log.i(TAG, "Loaded native Rust library: ${nativeVersion()}")
    }

    @JvmStatic external fun nativeVersion(): String
    @JvmStatic external fun nativeReset(capacity: Int)
    @JvmStatic external fun nativeAddChurch(lat: Double, lng: Double, haystack: String): Int
    @JvmStatic external fun nativeAddSchedule(
        churchIdx: Int,
        daysMask: Int,
        startMin: Int,
        durationMin: Int,
        recurrenceCode: Int
    )
    @JvmStatic external fun nativeEvaluateAll(
        hasUser: Boolean,
        userLat: Double,
        userLng: Double,
        todayDow: Int,
        tomorrowDow: Int,
        nowMinutes: Int,
        todayNth: Int,
        todayIsLast: Boolean,
        tomorrowNth: Int,
        tomorrowIsLast: Boolean
    ): IntArray
    @JvmStatic external fun nativeSearchToday(query: String): IntArray
    @JvmStatic external fun nativeHaversineMeters(
        lat1: Double, lng1: Double, lat2: Double, lng2: Double
    ): Double

    @Volatile
    private var syncedChurches: List<Church> = emptyList()

    private fun parseStartMin(hhmm: String): Int {
        val parts = hhmm.split(':')
        if (parts.size < 2) return 0
        return (parts[0].toIntOrNull() ?: 0) * 60 + (parts[1].toIntOrNull() ?: 0)
    }

    private fun parseRecurrenceCode(note: String?): Int {
        if (note.isNullOrBlank()) return 0
        val lower = note.trim().lowercase()
        if (lower.contains("últim") || lower.contains("ultim")) return 6
        val match = Regex("([1-5])[ºªo°]").find(lower)
        return match?.groupValues?.get(1)?.toIntOrNull() ?: 0
    }

    @Synchronized
    fun syncChurches(churches: List<Church>) {
        if (syncedChurches === churches) return
        nativeReset(churches.size)
        for (c in churches) {
            val haystack = "${c.name} ${c.neighborhood} ${c.city} ${c.address}"
            val idx = nativeAddChurch(c.lat, c.lng, haystack)
            for (s in c.schedules) {
                var mask = 0
                for (d in s.days) {
                    if (d in 0..6) mask = mask or (1 shl d)
                }
                nativeAddSchedule(
                    idx,
                    mask,
                    parseStartMin(s.startTime),
                    s.durationMinutes,
                    parseRecurrenceCode(s.recurrenceNote)
                )
            }
        }
        syncedChurches = churches
    }

    @Synchronized
    fun evaluateAll(churches: List<Church>, userLocation: GeoPoint?): List<EvaluatedChurch> {
        val t0 = System.nanoTime()
        syncChurches(churches)

        val cal = Calendar.getInstance()
        val todayDow = cal.get(Calendar.DAY_OF_WEEK) - 1 // Calendar.SUNDAY=1 -> 0
        val todayDom = cal.get(Calendar.DAY_OF_MONTH)
        val todayMonth = cal.get(Calendar.MONTH)
        val nowMinutes = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
        val todayNth = (todayDom + 6) / 7

        val nextWeekCal = (cal.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, 7) }
        val todayIsLast = nextWeekCal.get(Calendar.MONTH) != todayMonth

        val tomCal = (cal.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, 1) }
        val tomorrowDow = tomCal.get(Calendar.DAY_OF_WEEK) - 1
        val tomorrowDom = tomCal.get(Calendar.DAY_OF_MONTH)
        val tomorrowMonth = tomCal.get(Calendar.MONTH)
        val tomorrowNth = (tomorrowDom + 6) / 7
        val tomNextWeek = (tomCal.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, 7) }
        val tomorrowIsLast = tomNextWeek.get(Calendar.MONTH) != tomorrowMonth

        val flat = nativeEvaluateAll(
            hasUser = userLocation != null,
            userLat = userLocation?.lat ?: 0.0,
            userLng = userLocation?.lng ?: 0.0,
            todayDow = todayDow,
            tomorrowDow = tomorrowDow,
            nowMinutes = nowMinutes,
            todayNth = todayNth,
            todayIsLast = todayIsLast,
            tomorrowNth = tomorrowNth,
            tomorrowIsLast = tomorrowIsLast
        )

        val count = flat.size / EVAL_STRIDE
        val results = ArrayList<EvaluatedChurch>(count)
        for (i in 0 until count) {
            val base = i * EVAL_STRIDE
            val churchIdx = flat[base]
            val urgency = UrgencyLevel.fromCode(flat[base + 1])
            val schedIdx = flat[base + 2]
            val minUntilRaw = flat[base + 3]
            val minRemRaw = flat[base + 4]
            val hasTomorrow = flat[base + 5] == 1
            val nextDow = flat[base + 6]
            val distRaw = flat[base + 7]

            val church = churches[churchIdx]
            val schedule = if (schedIdx in church.schedules.indices) church.schedules[schedIdx] else null
            val minUntil = if (minUntilRaw == -9999) null else minUntilRaw
            val minRem = if (minRemRaw >= 0) minRemRaw else null

            val pinBadgeText: String? = when (urgency) {
                UrgencyLevel.LIVE -> "AGORA"
                UrgencyLevel.SOON, UrgencyLevel.TODAY -> schedule?.startTime
                UrgencyLevel.TOMORROW -> schedule?.startTime ?: "Amanhã"
                else -> null
            }

            val statusLabel = when {
                urgency == UrgencyLevel.UNCONFIRMED -> "Horários não informados"
                urgency == UrgencyLevel.LIVE && schedule != null ->
                    "${serviceTypeShort(schedule.type)} acontecendo agora · ${schedule.startTime}"
                urgency == UrgencyLevel.SOON && schedule != null && minUntil != null ->
                    "${serviceTypeShort(schedule.type)} começa ${formatCountdownLongPt(minUntil)} · ${schedule.startTime}"
                urgency == UrgencyLevel.TODAY && schedule != null ->
                    "${serviceTypeShort(schedule.type)} hoje às ${schedule.startTime}"
                urgency == UrgencyLevel.TOMORROW && schedule != null ->
                    "Amanhã (${DAY_SHORT_PT.getOrElse(tomorrowDow) { "" }}) às ${schedule.startTime} · ${serviceTypeShort(schedule.type)}"
                urgency == UrgencyLevel.LATER && schedule != null && nextDow in 0..6 ->
                    "Próximo: ${DAY_SHORT_PT[nextDow]} às ${schedule.startTime} · ${serviceTypeShort(schedule.type)}"
                else -> "Cultos em outros dias"
            }

            results.add(
                EvaluatedChurch(
                    church = church,
                    urgency = urgency,
                    primarySchedule = schedule,
                    minutesUntilStart = minUntil,
                    minutesRemaining = minRem,
                    hasTomorrow = hasTomorrow,
                    nextDow = nextDow,
                    statusLabel = statusLabel,
                    pinBadgeText = pinBadgeText,
                    distanceMeters = if (distRaw >= 0) distRaw else null
                )
            )
        }

        val elapsedMs = (System.nanoTime() - t0) / 1_000_000.0
        Log.i(TAG, "Evaluated $count churches in Rust ARM in ${String.format("%.2f", elapsedMs)} ms")
        return results
    }

    /** Busca sem acento ("bras" -> "Brás", "sacoma" -> "Sacomã") executada direto em Rust ARM */
    @Synchronized
    fun searchTodayChurches(
        allChurches: List<Church>,
        evaluatedById: Map<String, EvaluatedChurch>,
        query: String
    ): List<EvaluatedChurch> {
        syncChurches(allChurches)
        val indices = nativeSearchToday(query)
        val out = ArrayList<EvaluatedChurch>(indices.size)
        for (idx in indices) {
            val c = allChurches.getOrNull(idx) ?: continue
            evaluatedById[c.id]?.let { out.add(it) }
        }
        return out
    }
}
