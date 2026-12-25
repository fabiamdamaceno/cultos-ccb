package br.ccb.mapacultos.map

import android.graphics.RectF
import android.view.Gravity
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import br.ccb.mapacultos.model.EvaluatedChurch
import br.ccb.mapacultos.model.GeoPoint
import br.ccb.mapacultos.model.UrgencyLevel
import br.ccb.mapacultos.model.getScheduleForDays
import br.ccb.mapacultos.ui.CcbColors
import java.util.Calendar
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style
import org.maplibre.android.style.expressions.Expression.get
import org.maplibre.android.style.layers.CircleLayer
import org.maplibre.android.style.layers.Property
import org.maplibre.android.style.layers.PropertyFactory.*
import org.maplibre.android.style.layers.SymbolLayer
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.Point

private const val CHURCH_SOURCE_ID = "ccb-churches-source"
private const val CHURCH_LAYER_ID = "ccb-churches-layer"
private const val USER_SOURCE_ID = "ccb-user-source"
private const val USER_HALO_LAYER_ID = "ccb-user-halo-layer"
private const val USER_DOT_LAYER_ID = "ccb-user-dot-layer"

// Estilo raster Esri World Street Map direto na GPU do MapLibre (cache nativo SQLite, zero API key!)
private const val ESRI_STYLE_JSON = """
{
  "version": 8,
  "name": "CCB Street Map",
  "sources": {
    "esri-streets": {
      "type": "raster",
      "tiles": [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"
      ],
      "tileSize": 256,
      "maxzoom": 19,
      "attribution": "Tiles © Esri"
    }
  },
  "layers": [
    {
      "id": "esri-streets-layer",
      "type": "raster",
      "source": "esri-streets"
    }
  ]
}
"""

@Composable
fun NativeMapView(
    churches: List<EvaluatedChurch>,
    selectedChurchId: String?,
    selectedDays: Set<Int> = emptySet(),
    userLocation: GeoPoint?,
    focusTarget: GeoPoint?,
    focusNonce: Int,
    bottomSheetHeightPx: Int,
    onSelectChurch: (String?) -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current

    // Garante inicialização única do MapLibre Native antes de instanciar MapView
    remember { MapLibre.getInstance(context.applicationContext) }

    val mapRef = remember { mutableStateOf<MapLibreMap?>(null) }
    val styleReadyRef = remember { mutableStateOf<Style?>(null) }
    val uploadedIconIds = remember { mutableSetOf<String>() }

    val latestChurches = rememberUpdatedState(churches)
    val latestSelectedId = rememberUpdatedState(selectedChurchId)
    val latestSelectedDays = rememberUpdatedState(selectedDays)
    val latestOnSelect = rememberUpdatedState(onSelectChurch)
    val latestSheetHeightPx = rememberUpdatedState(bottomSheetHeightPx)

    val mapView = remember {
        MapView(context).apply {
            onCreate(null)
        }
    }

    fun computeSheetBottomPadPx(): Double {
        val density = context.resources.displayMetrics.density.toDouble()
        val viewH = mapView.height.toDouble()
        val measured = latestSheetHeightPx.value.toDouble()
        // Garante espaço suficiente acima do cartão + pílula de horário (28dp) mesmo antes da 1ª medição
        val baseSheet = if (measured > 120.0) measured else viewH * 0.56
        val maxAllowed = (viewH - 130.0 * density).coerceAtLeast(0.0)
        return (baseSheet + 28.0 * density).coerceAtMost(maxAllowed).coerceAtLeast(0.0)
    }

    fun computeTopPadPx(): Double {
        return 62.0 * context.resources.displayMetrics.density.toDouble()
    }

    // Ciclo de vida nativo do MapView vinculado ao Lifecycle do Android
    DisposableEffect(lifecycleOwner, mapView) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> mapView.onStart()
                Lifecycle.Event.ON_RESUME -> mapView.onResume()
                Lifecycle.Event.ON_PAUSE -> mapView.onPause()
                Lifecycle.Event.ON_STOP -> mapView.onStop()
                Lifecycle.Event.ON_DESTROY -> mapView.onDestroy()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        mapView.onStart()
        mapView.onResume()

        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            mapView.onPause()
            mapView.onStop()
            mapView.onDestroy()
        }
    }

    // Atualiza GeoJSON + atlas GPU de sprites Proposta B sempre que filtro, dias ou seleção mudam
    fun syncPinsToStyle(
        style: Style,
        items: List<EvaluatedChurch>,
        selectedId: String?,
        daysFilter: Set<Int>
    ) {
        val todayDow = if (daysFilter.isNotEmpty()) {
            Calendar.getInstance().get(Calendar.DAY_OF_WEEK) - 1
        } else {
            -1
        }
        val todaySelected = todayDow in daysFilter

        val features = ArrayList<Feature>(items.size)
        for (item in items) {
            val isSelected = item.church.id == selectedId
            var displayUrgency = item.urgency
            var displayBadge = item.pinBadgeText

            if (daysFilter.isNotEmpty()) {
                val isTodayActive = item.urgency == UrgencyLevel.LIVE ||
                    item.urgency == UrgencyLevel.SOON ||
                    item.urgency == UrgencyLevel.TODAY
                if (!(todaySelected && isTodayActive)) {
                    val daySched = getScheduleForDays(item.church, daysFilter)
                    if (daySched != null) {
                        displayUrgency = UrgencyLevel.TOMORROW
                        displayBadge = daySched.startTime
                    }
                }
            }

            val iconKey = PinBitmapFactory.iconId(displayUrgency, displayBadge, isSelected)
            if (iconKey !in uploadedIconIds) {
                val bmp = PinBitmapFactory.createBitmap(
                    context.resources,
                    displayUrgency,
                    displayBadge,
                    isSelected
                )
                style.addImage(iconKey, bmp)
                uploadedIconIds.add(iconKey)
            }
            val sortZ = if (isSelected) 1000.0 else displayUrgency.sortZ
            val feat = Feature.fromGeometry(Point.fromLngLat(item.church.lng, item.church.lat)).apply {
                addStringProperty("id", item.church.id)
                addStringProperty("iconId", iconKey)
                addNumberProperty("sortZ", sortZ)
            }
            features.add(feat)
        }
        val source = style.getSourceAs<GeoJsonSource>(CHURCH_SOURCE_ID)
        source?.setGeoJson(FeatureCollection.fromFeatures(features))
    }

    fun syncUserDot(style: Style, loc: GeoPoint?) {
        val source = style.getSourceAs<GeoJsonSource>(USER_SOURCE_ID) ?: return
        if (loc == null) {
            source.setGeoJson(FeatureCollection.fromFeatures(emptyList()))
        } else {
            val feat = Feature.fromGeometry(Point.fromLngLat(loc.lng, loc.lat))
            source.setGeoJson(FeatureCollection.fromFeature(feat))
        }
    }

    // Sincroniza pinos na GPU quando dados, dias ou seleção mudam
    LaunchedEffect(churches, selectedChurchId, selectedDays, styleReadyRef.value) {
        val style = styleReadyRef.value ?: return@LaunchedEffect
        syncPinsToStyle(style, churches, selectedChurchId, selectedDays)
    }

    // Sincroniza ponto azul do usuário
    LaunchedEffect(userLocation, styleReadyRef.value) {
        val style = styleReadyRef.value ?: return@LaunchedEffect
        syncUserDot(style, userLocation)
    }

    // Move câmera suavemente quando houver foco explícito (GPS, cidade ou Lista de Hoje)
    // Quando há igreja selecionada, aplica padding inferior do cartão para o pino ficar sempre visível acima!
    LaunchedEffect(focusTarget, focusNonce, mapRef.value) {
        val map = mapRef.value ?: return@LaunchedEffect
        val target = focusTarget ?: return@LaunchedEffect
        val zoom = maxOf(map.cameraPosition.zoom, 14.0)
        val hasSelection = latestSelectedId.value != null
        val topPad = if (hasSelection) computeTopPadPx() else 0.0
        val bottomPad = if (hasSelection) computeSheetBottomPadPx() else 0.0
        map.animateCamera(
            CameraUpdateFactory.newCameraPosition(
                CameraPosition.Builder()
                    .target(LatLng(target.lat, target.lng))
                    .zoom(zoom)
                    .padding(0.0, topPad, 0.0, bottomPad)
                    .build()
            ),
            300
        )
    }

    // Reajusta padding caso a altura real do cartão mude (ex.: expandir "Ver ficha completa" ou fechar o cartão)
    LaunchedEffect(selectedChurchId, bottomSheetHeightPx, mapRef.value) {
        val map = mapRef.value ?: return@LaunchedEffect
        if (selectedChurchId == null) {
            map.animateCamera(CameraUpdateFactory.paddingTo(0.0, 0.0, 0.0, 0.0), 220)
        } else if (bottomSheetHeightPx > 0) {
            val selected = latestChurches.value.firstOrNull { it.church.id == selectedChurchId }
            if (selected != null) {
                map.animateCamera(
                    CameraUpdateFactory.newLatLngPadding(
                        LatLng(selected.church.lat, selected.church.lng),
                        0.0,
                        computeTopPadPx(),
                        0.0,
                        computeSheetBottomPadPx()
                    ),
                    240
                )
            }
        }
    }

    Box(modifier = modifier.fillMaxSize()) {
        AndroidView(
            factory = {
                mapView.getMapAsync { map ->
                    mapRef.value = map
                    map.uiSettings.apply {
                        isRotateGesturesEnabled = false
                        isTiltGesturesEnabled = false
                        isCompassEnabled = false
                        isLogoEnabled = false
                        isAttributionEnabled = true
                        attributionGravity = Gravity.BOTTOM or Gravity.END
                        setAttributionMargins(0, 0, 12, 12)
                    }

                    val initialCenter = userLocation ?: GeoPoint(-23.5986, -46.6056)
                    map.cameraPosition = CameraPosition.Builder()
                        .target(LatLng(initialCenter.lat, initialCenter.lng))
                        .zoom(13.6)
                        .build()

                    map.setStyle(Style.Builder().fromJson(ESRI_STYLE_JSON)) { style ->
                        // Camada do ponto azul do usuário
                        style.addSource(GeoJsonSource(USER_SOURCE_ID))
                        style.addLayer(
                            CircleLayer(USER_HALO_LAYER_ID, USER_SOURCE_ID).withProperties(
                                circleRadius(17f),
                                circleColor("#1D72E8"),
                                circleOpacity(0.18f)
                            )
                        )
                        style.addLayer(
                            CircleLayer(USER_DOT_LAYER_ID, USER_SOURCE_ID).withProperties(
                                circleRadius(7f),
                                circleColor("#1D72E8"),
                                circleStrokeColor("#FFFFFF"),
                                circleStrokeWidth(2.5f)
                            )
                        )

                        // Camada GPU única de pinos Proposta B · Gota Clássica CCB
                        style.addSource(GeoJsonSource(CHURCH_SOURCE_ID))
                        style.addLayer(
                            SymbolLayer(CHURCH_LAYER_ID, CHURCH_SOURCE_ID).withProperties(
                                iconImage(get("iconId")),
                                iconAllowOverlap(true),
                                iconIgnorePlacement(true),
                                iconAnchor(Property.ICON_ANCHOR_BOTTOM),
                                iconOffset(arrayOf(0f, PinBitmapFactory.BOTTOM_BADGE_SLOT_DP)),
                                symbolSortKey(get("sortZ"))
                            )
                        )

                        styleReadyRef.value = style
                        syncUserDot(style, userLocation)
                        syncPinsToStyle(
                            style,
                            latestChurches.value,
                            latestSelectedId.value,
                            latestSelectedDays.value
                        )
                    }

                    // Hit-test generoso (52x52dp) pensado para idosos
                    map.addOnMapClickListener { latLng ->
                        val screenPt = map.projection.toScreenLocation(latLng)
                        val hitRadiusPx = 26f * context.resources.displayMetrics.density
                        val hitRect = RectF(
                            screenPt.x - hitRadiusPx,
                            screenPt.y - hitRadiusPx,
                            screenPt.x + hitRadiusPx,
                            screenPt.y + hitRadiusPx
                        )
                        val hits = map.queryRenderedFeatures(hitRect, CHURCH_LAYER_ID)
                        if (hits.isNotEmpty()) {
                            val topHit = hits.maxByOrNull { f ->
                                f.getNumberProperty("sortZ")?.toDouble() ?: 0.0
                            } ?: hits.first()
                            val id = topHit.getStringProperty("id")
                            latestOnSelect.value(id)

                            // Centraliza o pino clicado na faixa visível acima do cartão de descrição
                            val selected = latestChurches.value.firstOrNull { it.church.id == id }
                            if (selected != null) {
                                map.animateCamera(
                                    CameraUpdateFactory.newLatLngPadding(
                                        LatLng(selected.church.lat, selected.church.lng),
                                        0.0,
                                        computeTopPadPx(),
                                        0.0,
                                        computeSheetBottomPadPx()
                                    ),
                                    240
                                )
                            }
                            true
                        } else {
                            latestOnSelect.value(null)
                            false
                        }
                    }
                }
                mapView
            },
            modifier = Modifier.fillMaxSize()
        )

        // Botões grandes e acessíveis de Zoom (+ / −) no topo direito (48x48dp)
        Column(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(top = 12.dp, end = 12.dp)
                .shadow(4.dp, RoundedCornerShape(12.dp))
                .clip(RoundedCornerShape(12.dp))
                .background(CcbColors.Card)
                .border(1.dp, CcbColors.Border, RoundedCornerShape(12.dp))
        ) {
            Box(
                modifier = Modifier
                    .size(48.dp)
                    .clickable {
                        mapRef.value?.let { map ->
                            map.animateCamera(CameraUpdateFactory.zoomIn(), 200)
                        }
                    },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Rounded.Add,
                    contentDescription = "Aproximar mapa",
                    tint = CcbColors.Navy,
                    modifier = Modifier.size(24.dp)
                )
            }
            HorizontalDivider(color = CcbColors.Border, thickness = 1.dp, modifier = Modifier.width(48.dp))
            Box(
                modifier = Modifier
                    .size(48.dp)
                    .clickable {
                        mapRef.value?.let { map ->
                            map.animateCamera(CameraUpdateFactory.zoomOut(), 200)
                        }
                    },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Rounded.Remove,
                    contentDescription = "Afastar mapa",
                    tint = CcbColors.Navy,
                    modifier = Modifier.size(24.dp)
                )
            }
        }
    }
}
