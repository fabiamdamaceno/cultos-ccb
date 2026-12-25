package br.ccb.mapacultos.data

import android.content.Context
import br.ccb.mapacultos.engine.RustEngine
import br.ccb.mapacultos.model.Church
import br.ccb.mapacultos.model.GeoPoint
import br.ccb.mapacultos.model.ServiceSchedule
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

object ChurchRepository {

    private val OTHER_CAPITALS: List<Church> = listOf(
        Church(
            id = "ccb-sp-campinas-central",
            name = "Campinas — Central",
            neighborhood = "Centro",
            city = "Campinas",
            state = "SP",
            address = "Rua Marechal Deodoro, 1080 — Centro, Campinas - SP",
            lat = -22.9056,
            lng = -47.0608,
            administration = "Administração Campinas",
            schedules = listOf(
                ServiceSchedule("cp1", "culto_oficial", intArrayOf(0, 3, 5), "19:30", 75),
                ServiceSchedule("cp2", "rjm", intArrayOf(0), "10:00", 60),
                ServiceSchedule("cp3", "ensaio_local", intArrayOf(6), "19:00", 80, "1º Sábado")
            )
        ),
        Church(
            id = "ccb-rj-tijuca",
            name = "Tijuca — Central RJ",
            neighborhood = "Tijuca",
            city = "Rio de Janeiro",
            state = "RJ",
            address = "Rua Conde de Bonfim, 720 — Tijuca, Rio de Janeiro - RJ",
            lat = -22.9278,
            lng = -43.2371,
            administration = "Administração Rio de Janeiro",
            schedules = listOf(
                ServiceSchedule("rj1", "culto_oficial", intArrayOf(0, 2, 4, 6), "19:30", 75),
                ServiceSchedule("rj2", "rjm", intArrayOf(0), "10:00", 60)
            )
        ),
        Church(
            id = "ccb-mg-bh-central",
            name = "Belo Horizonte — Central",
            neighborhood = "Barro Preto",
            city = "Belo Horizonte",
            state = "MG",
            address = "Rua Mato Grosso, 815 — Barro Preto, Belo Horizonte - MG",
            lat = -19.9218,
            lng = -43.9511,
            administration = "Administração Belo Horizonte",
            schedules = listOf(
                ServiceSchedule("bh1", "culto_oficial", intArrayOf(0, 3, 5), "19:30", 75),
                ServiceSchedule("bh2", "rjm", intArrayOf(0), "10:00", 60)
            )
        ),
        Church(
            id = "ccb-pr-curitiba-central",
            name = "Curitiba — Central",
            neighborhood = "Rebouças",
            city = "Curitiba",
            state = "PR",
            address = "Rua João Negrão, 1450 — Rebouças, Curitiba - PR",
            lat = -25.4418,
            lng = -49.2642,
            administration = "Administração Curitiba",
            schedules = listOf(
                ServiceSchedule("ct1", "culto_oficial", intArrayOf(0, 2, 5), "19:30", 75),
                ServiceSchedule("ct2", "rjm", intArrayOf(0), "10:00", 60)
            )
        ),
        Church(
            id = "ccb-df-brasilia",
            name = "Brasília — Asa Sul",
            neighborhood = "Asa Sul",
            city = "Brasília",
            state = "DF",
            address = "SGAN 609 — Asa Sul, Brasília - DF",
            lat = -15.8152,
            lng = -47.9012,
            administration = "Administração Brasília",
            schedules = listOf(
                ServiceSchedule("df1", "culto_oficial", intArrayOf(0, 3, 6), "19:30", 75),
                ServiceSchedule("df2", "rjm", intArrayOf(0), "10:00", 60)
            )
        ),
        Church(
            id = "ccb-ba-salvador",
            name = "Salvador — Brotas",
            neighborhood = "Brotas",
            city = "Salvador",
            state = "BA",
            address = "Av. Dom João VI, 420 — Brotas, Salvador - BA",
            lat = -12.9874,
            lng = -38.4912,
            administration = "Administração Salvador",
            schedules = listOf(
                ServiceSchedule("ba1", "culto_oficial", intArrayOf(0, 2, 4), "19:30", 75),
                ServiceSchedule("ba2", "rjm", intArrayOf(0), "10:00", 60)
            )
        )
    )

    fun loadBundledChurches(context: Context): List<Church> {
        val raw = context.assets.open("spOfficialChurches.json").bufferedReader().use { it.readText() }
        val arr = JSONArray(raw)
        val list = ArrayList<Church>(arr.length() + OTHER_CAPITALS.size)

        for (i in 0 until arr.length()) {
            val obj = arr.getJSONObject(i)
            val schedArr = obj.optJSONArray("schedules") ?: JSONArray()
            val schedules = ArrayList<ServiceSchedule>(schedArr.length())
            for (j in 0 until schedArr.length()) {
                val s = schedArr.getJSONObject(j)
                val daysJson = s.optJSONArray("days") ?: JSONArray()
                val days = IntArray(daysJson.length()) { k -> daysJson.getInt(k) }
                schedules.add(
                    ServiceSchedule(
                        id = s.optString("id", "s-$i-$j"),
                        type = s.optString("type", "culto_oficial"),
                        days = days,
                        startTime = s.optString("startTime", "19:30"),
                        durationMinutes = s.optInt("durationMinutes", 75),
                        recurrenceNote = s.optString("recurrenceNote").takeIf { it.isNotBlank() }
                    )
                )
            }
            list.add(
                Church(
                    id = obj.getString("id"),
                    name = obj.getString("name"),
                    neighborhood = obj.optString("neighborhood", ""),
                    city = obj.optString("city", "São Paulo"),
                    state = obj.optString("state", "SP"),
                    address = obj.optString("address", ""),
                    lat = obj.getDouble("lat"),
                    lng = obj.getDouble("lng"),
                    schedules = schedules,
                    source = obj.optString("source", "relatorio_curado"),
                    schedulesConfirmed = obj.optBoolean("schedulesConfirmed", schedules.isNotEmpty()),
                    notes = obj.optString("notes").takeIf { it.isNotBlank() },
                    administration = obj.optString("administration").takeIf { it.isNotBlank() }
                )
            )
        }
        list.addAll(OTHER_CAPITALS)
        return list
    }

    /** Geocodifica qualquer cidade/bairro do Brasil via Nominatim */
    suspend fun geocodeBrazil(query: String): GeoPoint? = withContext(Dispatchers.IO) {
        try {
            val encoded = URLEncoder.encode(query, "UTF-8")
            val conn = URL("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=$encoded")
                .openConnection() as HttpURLConnection
            conn.connectTimeout = 5000
            conn.readTimeout = 6000
            conn.setRequestProperty("User-Agent", "CCBMapaCultosNative/2.0")
            conn.setRequestProperty("Accept", "application/json")
            if (conn.responseCode != 200) return@withContext null
            val text = conn.inputStream.bufferedReader().use { it.readText() }
            val arr = JSONArray(text)
            if (arr.length() == 0) return@withContext null
            val first = arr.getJSONObject(0)
            GeoPoint(
                lat = first.getString("lat").toDouble(),
                lng = first.getString("lon").toDouble(),
                label = query
            )
        } catch (_: Exception) {
            null
        }
    }

    /** Descobre igrejas CCB via Overpass quando o usuário viaja para cidades fora de SP */
    suspend fun fetchOverpassAround(center: GeoPoint, existing: List<Church>): List<Church> =
        withContext(Dispatchers.IO) {
            val pad = 0.045
            val bbox = String.format(
                java.util.Locale.US,
                "%.5f,%.5f,%.5f,%.5f",
                center.lat - pad, center.lng - pad, center.lat + pad, center.lng + pad
            )
            val ql = """
                [out:json][timeout:14];
                (
                  nwr["amenity"="place_of_worship"]["name"~"Congrega[çc][ãa]o Crist[ãa]|\\bCCB\\b",i]($bbox);
                  nwr["amenity"="place_of_worship"]["operator"~"Congrega[çc][ãa]o Crist[ãa]|\\bCCB\\b",i]($bbox);
                );
                out center 80;
            """.trimIndent()

            val endpoints = listOf(
                "https://overpass-api.de/api/interpreter",
                "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
            )

            for (ep in endpoints) {
                try {
                    val conn = URL(ep).openConnection() as HttpURLConnection
                    conn.requestMethod = "POST"
                    conn.doOutput = true
                    conn.connectTimeout = 6000
                    conn.readTimeout = 14000
                    conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded;charset=UTF-8")
                    conn.setRequestProperty("User-Agent", "CCBMapaCultosNative/2.0")
                    val body = "data=" + URLEncoder.encode(ql, "UTF-8")
                    conn.outputStream.use { it.write(body.toByteArray()) }
                    if (conn.responseCode != 200) continue

                    val text = conn.inputStream.bufferedReader().use { it.readText() }
                    val elements = JSONObject(text).optJSONArray("elements") ?: continue

                    val merged = ArrayList(existing)
                    val existingIds = existing.mapTo(HashSet()) { it.id }

                    for (i in 0 until elements.length()) {
                        val el = elements.getJSONObject(i)
                        val centerObj = el.optJSONObject("center")
                        val lat = if (el.has("lat")) el.getDouble("lat") else centerObj?.optDouble("lat") ?: continue
                        val lng = if (el.has("lon")) el.getDouble("lon") else centerObj?.optDouble("lon") ?: continue
                        val id = "osm-${el.optString("type", "node")}-${el.optLong("id")}"
                        if (id in existingIds) continue

                        val isDup = merged.any {
                            kotlin.math.abs(it.lat - lat) < 0.0009 &&
                                kotlin.math.abs(it.lng - lng) < 0.0009 &&
                                RustEngine.nativeHaversineMeters(it.lat, it.lng, lat, lng) < 85.0
                        }
                        if (isDup) continue

                        val tags = el.optJSONObject("tags") ?: JSONObject()
                        val rawName = tags.optString("name").ifBlank { tags.optString("official_name", "Casa de Oração CCB") }
                        val cleanName = rawName
                            .replace(Regex("^Congrega[çc][ãa]o Crist[ãa] no Brasil\\s*[-–—:]?\\s*", RegexOption.IGNORE_CASE), "")
                            .replace(Regex("^CCB\\s*[-–—:]?\\s*", RegexOption.IGNORE_CASE), "")
                            .trim()
                        val suburb = tags.optString("addr:suburb").ifBlank { tags.optString("addr:neighbourhood") }
                        val city = tags.optString("addr:city", "Brasil")
                        val state = tags.optString("addr:state", "")
                        val street = tags.optString("addr:street", "")
                        val num = tags.optString("addr:housenumber", "")
                        val addr = listOfNotNull(
                            street.takeIf { it.isNotBlank() }?.let { if (num.isNotBlank()) "$it, $num" else it },
                            suburb.takeIf { it.isNotBlank() },
                            city.takeIf { it.isNotBlank() }?.let { if (state.isNotBlank()) "$it - $state" else it }
                        ).joinToString(" · ").ifBlank { String.format("Coordenadas %.4f, %.4f", lat, lng) }

                        existingIds.add(id)
                        merged.add(
                            Church(
                                id = id,
                                name = cleanName.ifBlank { suburb.ifBlank { "Casa de Oração CCB" } },
                                neighborhood = suburb.ifBlank { "Região local" },
                                city = city,
                                state = state,
                                address = addr,
                                lat = lat,
                                lng = lng,
                                schedules = emptyList(),
                                source = "openstreetmap",
                                schedulesConfirmed = false
                            )
                        )
                    }
                    return@withContext merged
                } catch (_: Exception) {
                    // try next mirror
                }
            }
            existing
        }
}
