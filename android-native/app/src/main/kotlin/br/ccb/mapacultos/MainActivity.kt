package br.ccb.mapacultos

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.*
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import br.ccb.mapacultos.data.ChurchRepository
import br.ccb.mapacultos.engine.RustEngine
import br.ccb.mapacultos.model.*
import br.ccb.mapacultos.ui.CcbApp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Aplicativo 100% Nativo Android (Kotlin + Jetpack Compose + MapLibre GPU + libccb_core.so em Rust).
 * Zero WebView, zero Java — pensado para rodar liso até em celulares simples (2 GB RAM).
 */
class MainActivity : ComponentActivity() {

    private val prefs by lazy { getSharedPreferences("ccb_native_prefs", Context.MODE_PRIVATE) }

    private var churchesState = mutableStateOf<List<Church>>(emptyList())
    private var userLocationState = mutableStateOf<GeoPoint?>(
        GeoPoint(-23.5986, -46.6056, "São Paulo, SP")
    )
    private var minuteTickState = mutableIntStateOf(0)
    private var textScaleState = mutableStateOf(TextScalePreset.NORMAL)

    private var lastRealGps: GeoPoint? = null
    private var activeLocationListener: LocationListener? = null

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val granted = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        if (granted) requestNativeGps()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Barra de status e navegação claras (#D4D9E2) com ícones escuros no Android 15/16
        val chromeArgb = android.graphics.Color.parseColor("#D4D9E2")
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.light(chromeArgb, chromeArgb),
            navigationBarStyle = SystemBarStyle.light(chromeArgb, chromeArgb)
        )

        // Restaura tamanho de fonte preferido (A- / A+)
        textScaleState.value = TextScalePreset.fromKey(prefs.getString("text_scale", "normal"))

        // Carga instantânea das 269 igrejas oficiais + capitais (offline, < 10 ms)
        churchesState.value = ChurchRepository.loadBundledChurches(this)

        // Atualiza relógio dos cultos a cada 60s
        lifecycleScope.launch {
            while (isActive) {
                delay(60_000L)
                minuteTickState.intValue++
            }
        }

        ensureLocationPermissionAndFetch()

        setContent {
            val churches by churchesState
            val userLocation by userLocationState
            val minuteTick by minuteTickState
            val textScale by textScaleState

            // Avaliação e ordenação 100% em Rust nativo ARM (libccb_core.so via JNI)
            val evaluatedItems = remember(churches, userLocation, minuteTick) {
                RustEngine.evaluateAll(churches, userLocation)
            }

            CcbApp(
                churches = churches,
                evaluatedItems = evaluatedItems,
                userLocation = userLocation,
                textScale = textScale,
                onChangeTextScale = { next ->
                    textScaleState.value = next
                    prefs.edit().putString("text_scale", next.key).apply()
                },
                onRequestGps = { ensureLocationPermissionAndFetch() },
                onDiscoverAround = { target -> discoverIfUncovered(target) },
                onOpenGps = { church -> openNativeGpsRoute(church) },
                onShare = { item -> shareChurchInfo(item) }
            )
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        stopLocationUpdates()
    }

    private fun hasLocationPermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED

    private fun ensureLocationPermissionAndFetch() {
        if (hasLocationPermission()) {
            requestNativeGps()
        } else {
            permissionLauncher.launch(
                arrayOf(
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                )
            )
        }
    }

    private fun applyLocation(loc: Location) {
        val next = GeoPoint(loc.latitude, loc.longitude, "Minha localização")
        val prev = lastRealGps
        if (prev != null && RustEngine.nativeHaversineMeters(prev.lat, prev.lng, next.lat, next.lng) < 60.0) {
            return
        }
        lastRealGps = next
        userLocationState.value = next
        discoverIfUncovered(next)
    }

    @SuppressLint("MissingPermission")
    private fun requestNativeGps() {
        if (!hasLocationPermission()) return
        val lm = getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return

        // Estágio 1 (instantâneo): última localização conhecida (rede ou GPS)
        val bestLast = listOf(
            LocationManager.GPS_PROVIDER,
            LocationManager.NETWORK_PROVIDER,
            LocationManager.PASSIVE_PROVIDER
        ).mapNotNull { provider ->
            try {
                if (lm.isProviderEnabled(provider)) lm.getLastKnownLocation(provider) else null
            } catch (_: Exception) {
                null
            }
        }.maxByOrNull { it.time }

        if (bestLast != null) {
            applyLocation(bestLast)
        }

        // Estágio 2: atualização fresca em segundo plano
        stopLocationUpdates()
        val listener = object : LocationListener {
            override fun onLocationChanged(location: Location) {
                applyLocation(location)
                stopLocationUpdates()
            }
        }
        activeLocationListener = listener

        for (provider in listOf(LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER)) {
            try {
                if (lm.isProviderEnabled(provider)) {
                    lm.requestLocationUpdates(provider, 1500L, 25f, listener, mainLooper)
                }
            } catch (_: Exception) {
                // ignore unavailable provider
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun stopLocationUpdates() {
        val listener = activeLocationListener ?: return
        val lm = getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        try {
            lm?.removeUpdates(listener)
        } catch (_: Exception) {
            // ignore
        }
        activeLocationListener = null
    }

    /** Só consulta Overpass quando a cidade/região tiver menos de 5 igrejas locais */
    private fun discoverIfUncovered(target: GeoPoint) {
        val current = churchesState.value
        var nearby = 0
        for (c in current) {
            if (kotlin.math.abs(c.lat - target.lat) < 0.08 && kotlin.math.abs(c.lng - target.lng) < 0.08) {
                nearby++
                if (nearby >= 5) return
            }
        }
        lifecycleScope.launch {
            val updated = withContext(Dispatchers.IO) {
                ChurchRepository.fetchOverpassAround(target, churchesState.value)
            }
            if (updated.size > churchesState.value.size) {
                churchesState.value = updated
            }
        }
    }

    private fun openNativeGpsRoute(church: Church) {
        try {
            val encodedLabel = Uri.encode("CCB ${church.name}")
            val geoUri = Uri.parse("geo:${church.lat},${church.lng}?q=${church.lat},${church.lng}($encodedLabel)")
            val mapIntent = Intent(Intent.ACTION_VIEW, geoUri)
            if (mapIntent.resolveActivity(packageManager) != null) {
                startActivity(mapIntent)
                return
            }
            val webUri = Uri.parse("https://www.google.com/maps/dir/?api=1&destination=${church.lat},${church.lng}")
            startActivity(Intent(Intent.ACTION_VIEW, webUri))
        } catch (_: Exception) {
        }
    }

    private fun shareChurchInfo(item: EvaluatedChurch) {
        val church = item.church
        val lines = mutableListOf(
            "CCB · ${church.name}",
            item.statusLabel,
            "Endereço: ${church.address}"
        )
        val cultos = church.schedules.filter { it.type == "culto_oficial" }
        if (cultos.isNotEmpty()) {
            val txt = cultos.joinToString(" · ") { "${formatDaysList(it.days, it.recurrenceNote)} às ${it.startTime}" }
            lines.add("Cultos: $txt")
        }
        val rjm = church.schedules.filter { it.type == "rjm" }
        if (rjm.isNotEmpty()) {
            val txt = rjm.joinToString(" · ") { "${formatDaysList(it.days, it.recurrenceNote)} às ${it.startTime}" }
            lines.add("RJM (Jovens e Menores): $txt")
        }
        lines.add("Abrir no mapa: https://www.google.com/maps/search/?api=1&query=${church.lat},${church.lng}")

        try {
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, "CCB · ${church.name}")
                putExtra(Intent.EXTRA_TEXT, lines.joinToString("\n"))
            }
            startActivity(Intent.createChooser(send, "Compartilhar igreja"))
        } catch (_: Exception) {
        }
    }
}
