package br.ccb.mapacultos.model

enum class UrgencyLevel(val code: Int, val sortZ: Double) {
    LIVE(0, 600.0),
    SOON(1, 500.0),
    TODAY(2, 400.0),
    TOMORROW(3, 300.0),
    LATER(4, 200.0),
    UNCONFIRMED(5, 180.0);

    companion object {
        fun fromCode(code: Int): UrgencyLevel = entries.getOrElse(code) { LATER }
    }
}

enum class MapFilterPreset(val label: String) {
    TODAY("Hoje"),
    DAYS("Dias"),
    ALL("Todas")
}

enum class TextScalePreset(val key: String, val multiplier: Float) {
    NORMAL("normal", 1.0f),
    MAIOR("maior", 1.16f),
    GRANDE("grande", 1.32f);

    companion object {
        fun fromKey(key: String?): TextScalePreset =
            entries.firstOrNull { it.key == key } ?: NORMAL
    }
}

data class GeoPoint(
    val lat: Double,
    val lng: Double,
    val label: String? = null
)

data class ServiceSchedule(
    val id: String,
    val type: String,
    val days: IntArray,
    val startTime: String,
    val durationMinutes: Int = 75,
    val recurrenceNote: String? = null
)

data class Church(
    val id: String,
    val name: String,
    val neighborhood: String,
    val city: String,
    val state: String,
    val address: String,
    val lat: Double,
    val lng: Double,
    val schedules: List<ServiceSchedule>,
    val source: String = "relatorio_curado",
    val schedulesConfirmed: Boolean = true,
    val notes: String? = null,
    val administration: String? = null
)

data class EvaluatedChurch(
    val church: Church,
    val urgency: UrgencyLevel,
    val primarySchedule: ServiceSchedule?,
    val minutesUntilStart: Int?,
    val minutesRemaining: Int?,
    val hasTomorrow: Boolean,
    val nextDow: Int,
    val statusLabel: String,
    val pinBadgeText: String?,
    val distanceMeters: Int?
)

data class CityPreset(
    val label: String,
    val shortName: String,
    val lat: Double,
    val lng: Double
)

val BRAZIL_CITY_PRESETS = listOf(
    CityPreset("São Paulo · Ipiranga", "São Paulo", -23.5986, -46.6056),
    CityPreset("São Paulo · Centro/Brás", "São Paulo", -23.5565, -46.6285),
    CityPreset("São Paulo · Vila Mariana", "São Paulo", -23.5887, -46.6368),
    CityPreset("São Paulo · Pinheiros", "São Paulo", -23.5632, -46.6868),
    CityPreset("Campinas, SP", "Campinas", -22.9056, -47.0608),
    CityPreset("Rio de Janeiro, RJ", "Rio de Janeiro", -22.9278, -43.2371),
    CityPreset("Belo Horizonte, MG", "Belo Horizonte", -19.9218, -43.9511),
    CityPreset("Curitiba, PR", "Curitiba", -25.4418, -49.2642),
    CityPreset("Brasília, DF", "Brasília", -15.8152, -47.9012),
    CityPreset("Salvador, BA", "Salvador", -12.9874, -38.4912)
)

val DAY_SHORT_PT = arrayOf("Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb")
val DAY_FULL_PT = arrayOf(
    "Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira",
    "Quinta-feira", "Sexta-feira", "Sábado"
)

fun serviceTypeShort(type: String): String = when (type) {
    "culto_oficial" -> "Culto Oficial"
    "rjm" -> "RJM"
    "mocidade" -> "Mocidade"
    "ensaio_local" -> "Ensaio Local"
    "ensaio_regional" -> "Ensaio Reg."
    "libras" -> "Libras"
    "batismo" -> "Batismo"
    else -> "Culto"
}

fun serviceTypeFull(type: String): String = when (type) {
    "culto_oficial" -> "Culto Oficial"
    "rjm" -> "Reunião de Jovens e Menores (RJM)"
    "mocidade" -> "Reunião da Mocidade"
    "ensaio_local" -> "Ensaio Local (Músicos)"
    "ensaio_regional" -> "Ensaio Regional"
    "libras" -> "Culto com Intérprete (Libras)"
    "batismo" -> "Batismo"
    else -> "Culto"
}

fun formatDaysList(days: IntArray, recurrenceNote: String?): String {
    if (!recurrenceNote.isNullOrBlank()) return recurrenceNote
    val sorted = days.sorted()
    if (sorted.size == 1) return DAY_FULL_PT.getOrElse(sorted[0]) { "" }
    return sorted.joinToString(", ") { DAY_SHORT_PT.getOrElse(it) { "" } }
}

fun formatDistancePt(meters: Int?): String {
    if (meters == null || meters < 0) return ""
    if (meters < 1000) return "${((meters + 5) / 10) * 10} m"
    val km = meters / 1000.0
    return String.format("%.1f km", km).replace('.', ',')
}

fun formatCountdownLongPt(minutes: Int): String {
    if (minutes <= 0) return "agora"
    if (minutes < 60) return "em $minutes min"
    val h = minutes / 60
    val m = minutes % 60
    if (m == 0) return if (h == 1) "em 1 hora" else "em $h horas"
    return "em ${h}h ${m}min"
}

fun getScheduleForDays(church: Church, selectedDays: Set<Int>): ServiceSchedule? {
    if (selectedDays.isEmpty() || church.schedules.isEmpty()) return null
    var best: ServiceSchedule? = null
    var bestScore = Int.MAX_VALUE
    for (s in church.schedules) {
        if (!s.days.any { it in selectedDays }) continue
        val parts = s.startTime.split(':')
        val mins = (parts.getOrNull(0)?.toIntOrNull() ?: 0) * 60 + (parts.getOrNull(1)?.toIntOrNull() ?: 0)
        val score = (if (s.type == "culto_oficial") 0 else 2000) + mins
        if (score < bestScore) {
            bestScore = score
            best = s
        }
    }
    return best
}

fun formatDaysPillLabel(selectedDays: Set<Int>, tomorrowDow: Int): String {
    if (selectedDays.isEmpty()) return "Dias ▾"
    val sorted = selectedDays.sorted()
    if (sorted.size == 1) {
        return if (sorted[0] == tomorrowDow) "Amanhã ▾" else "${DAY_SHORT_PT[sorted[0]]} ▾"
    }
    if (sorted.size == 2) {
        return "${DAY_SHORT_PT[sorted[0]]}, ${DAY_SHORT_PT[sorted[1]]} ▾"
    }
    return "${sorted.size} dias ▾"
}
