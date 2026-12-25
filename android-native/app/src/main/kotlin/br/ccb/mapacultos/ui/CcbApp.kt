package br.ccb.mapacultos.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import br.ccb.mapacultos.map.NativeMapView
import br.ccb.mapacultos.model.*
import java.util.Calendar

enum class AppTab { MAP, TODAY }

@Composable
fun CcbApp(
    churches: List<Church>,
    evaluatedItems: List<EvaluatedChurch>,
    userLocation: GeoPoint?,
    textScale: TextScalePreset,
    onChangeTextScale: (TextScalePreset) -> Unit,
    onRequestGps: () -> Unit,
    onDiscoverAround: (GeoPoint) -> Unit,
    onOpenGps: (Church) -> Unit,
    onShare: (EvaluatedChurch) -> Unit
) {
    var activeTab by remember { mutableStateOf(AppTab.MAP) }
    var filter by remember { mutableStateOf(MapFilterPreset.TODAY) }
    var selectedDays by remember { mutableStateOf<Set<Int>>(emptySet()) }
    var selectedChurchId by remember { mutableStateOf<String?>(null) }
    var activeCityLabel by remember { mutableStateOf("São Paulo") }
    var focusTarget by remember { mutableStateOf<GeoPoint?>(null) }
    var focusNonce by remember { mutableIntStateOf(0) }
    var showCityModal by remember { mutableStateOf(false) }
    var showDaysModal by remember { mutableStateOf(false) }
    var detailSheetHeightPx by remember { mutableIntStateOf(0) }

    val todayDow = remember(evaluatedItems) { Calendar.getInstance().get(Calendar.DAY_OF_WEEK) - 1 }
    val tomorrowDow = (todayDow + 1) % 7

    LaunchedEffect(selectedChurchId) {
        if (selectedChurchId == null) detailSheetHeightPx = 0
    }

    // Centraliza no GPS real na 1ª leitura
    var centeredOnInitialGps by remember { mutableStateOf(false) }
    LaunchedEffect(userLocation) {
        if (userLocation != null && !centeredOnInitialGps) {
            centeredOnInitialGps = true
            focusTarget = userLocation
            focusNonce++
        }
    }

    val visibleChurches = remember(evaluatedItems, filter, selectedDays) {
        when (filter) {
            MapFilterPreset.TODAY -> evaluatedItems.filter {
                it.urgency == UrgencyLevel.LIVE ||
                    it.urgency == UrgencyLevel.SOON ||
                    it.urgency == UrgencyLevel.TODAY
            }
            MapFilterPreset.DAYS -> {
                if (selectedDays.isEmpty()) evaluatedItems
                else evaluatedItems.filter { getScheduleForDays(it.church, selectedDays) != null }
            }
            MapFilterPreset.ALL -> evaluatedItems
        }
    }

    val selectedItem = remember(evaluatedItems, selectedChurchId) {
        selectedChurchId?.let { id -> evaluatedItems.firstOrNull { it.church.id == id } }
    }

    val nearestItem = remember(visibleChurches, selectedItem) {
        if (selectedItem != null) return@remember null
        visibleChurches.minByOrNull { it.distanceMeters ?: Int.MAX_VALUE }
    }

    // Escala tipográfica A- / A+ combinada com a escala nativa de acessibilidade do Android!
    val baseDensity = LocalDensity.current
    val scaledDensity = remember(baseDensity, textScale) {
        Density(
            density = baseDensity.density,
            fontScale = baseDensity.fontScale * textScale.multiplier
        )
    }

    CompositionLocalProvider(LocalDensity provides scaledDensity) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(CcbColors.Chrome)
                .windowInsetsPadding(WindowInsets.systemBars)
                .background(CcbColors.Canvas)
        ) {
            // Cabeçalho oficial CCB (#D4D9E2 + título #033D60 + A- / A+)
            CcbHeader(
                title = if (activeTab == AppTab.MAP) "Mapa de Cultos" else "Cultos de Hoje",
                textScale = textScale,
                onDecrease = {
                    val idx = TextScalePreset.entries.indexOf(textScale)
                    if (idx > 0) onChangeTextScale(TextScalePreset.entries[idx - 1])
                },
                onIncrease = {
                    val idx = TextScalePreset.entries.indexOf(textScale)
                    if (idx < TextScalePreset.entries.lastIndex) {
                        onChangeTextScale(TextScalePreset.entries[idx + 1])
                    }
                }
            )

            // Conteúdo principal: mantém o MapView GPU montado ao trocar para Lista de Hoje!
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                // Camada do Mapa (sempre viva em memória — troca de aba instantânea < 8ms!)
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .zIndex(if (activeTab == AppTab.MAP) 2f else 0f)
                ) {
                    // Faixa superior de 1 linha: [📍 Cidade ▾] + [Hoje | Dias ▾ | Todas]
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(CcbColors.Card)
                            .horizontalScroll(rememberScrollState())
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                        horizontalArrangement = Arrangement.spacedBy(7.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            modifier = Modifier
                                .heightIn(min = 38.dp)
                                .clip(CircleShape)
                                .background(CcbColors.TileBg)
                                .border(1.dp, CcbColors.Border, CircleShape)
                                .clickable { showCityModal = true }
                                .padding(horizontal = 12.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.LocationOn,
                                contentDescription = null,
                                tint = CcbColors.Navy,
                                modifier = Modifier.size(15.dp)
                            )
                            Text(
                                text = "$activeCityLabel ▾",
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = CcbColors.Navy,
                                maxLines = 1
                            )
                        }

                        // Pílula 1: Hoje
                        val todayActive = filter == MapFilterPreset.TODAY
                        Box(
                            modifier = Modifier
                                .heightIn(min = 38.dp)
                                .clip(CircleShape)
                                .background(if (todayActive) CcbColors.Navy else CcbColors.Card)
                                .border(
                                    width = if (todayActive) 1.2.dp else 1.dp,
                                    color = if (todayActive) CcbColors.Navy else CcbColors.Border,
                                    shape = CircleShape
                                )
                                .clickable { filter = MapFilterPreset.TODAY }
                                .padding(horizontal = 15.dp, vertical = 7.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "Hoje",
                                fontSize = 13.5.sp,
                                fontWeight = if (todayActive) FontWeight.Bold else FontWeight.Medium,
                                color = if (todayActive) Color.White else CcbColors.Navy,
                                maxLines = 1
                            )
                        }

                        // Pílula 2: Dias (seleção múltipla Dom..Sáb)
                        val daysActive = filter == MapFilterPreset.DAYS
                        Row(
                            modifier = Modifier
                                .heightIn(min = 38.dp)
                                .clip(CircleShape)
                                .background(if (daysActive) CcbColors.Navy else CcbColors.Card)
                                .border(
                                    width = if (daysActive) 1.2.dp else 1.dp,
                                    color = if (daysActive) CcbColors.Navy else CcbColors.Border,
                                    shape = CircleShape
                                )
                                .clickable { showDaysModal = true }
                                .padding(horizontal = 13.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.CalendarToday,
                                contentDescription = null,
                                tint = if (daysActive) Color.White else CcbColors.Navy,
                                modifier = Modifier.size(14.dp)
                            )
                            Text(
                                text = if (daysActive) {
                                    formatDaysPillLabel(selectedDays, tomorrowDow)
                                } else {
                                    "Dias ▾"
                                },
                                fontSize = 13.5.sp,
                                fontWeight = if (daysActive) FontWeight.Bold else FontWeight.Medium,
                                color = if (daysActive) Color.White else CcbColors.Navy,
                                maxLines = 1
                            )
                        }

                        // Pílula 3: Todas
                        val allActive = filter == MapFilterPreset.ALL
                        Box(
                            modifier = Modifier
                                .heightIn(min = 38.dp)
                                .clip(CircleShape)
                                .background(if (allActive) CcbColors.Navy else CcbColors.Card)
                                .border(
                                    width = if (allActive) 1.2.dp else 1.dp,
                                    color = if (allActive) CcbColors.Navy else CcbColors.Border,
                                    shape = CircleShape
                                )
                                .clickable { filter = MapFilterPreset.ALL }
                                .padding(horizontal = 15.dp, vertical = 7.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "Todas",
                                fontSize = 13.5.sp,
                                fontWeight = if (allActive) FontWeight.Bold else FontWeight.Medium,
                                color = if (allActive) Color.White else CcbColors.Navy,
                                maxLines = 1
                            )
                        }
                    }

                    HorizontalDivider(color = CcbColors.Border, thickness = 1.dp)

                    // Mapa GPU + overlays limpos
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth()
                    ) {
                        NativeMapView(
                            churches = visibleChurches,
                            selectedChurchId = selectedChurchId,
                            selectedDays = if (filter == MapFilterPreset.DAYS) selectedDays else emptySet(),
                            userLocation = userLocation,
                            focusTarget = focusTarget,
                            focusNonce = focusNonce,
                            bottomSheetHeightPx = detailSheetHeightPx,
                            onSelectChurch = { id -> selectedChurchId = id }
                        )

                        // Legenda mínima de 1 linha (canto superior esquerdo)
                        Row(
                            modifier = Modifier
                                .align(Alignment.TopStart)
                                .padding(start = 12.dp, top = 12.dp)
                                .shadow(3.dp, CircleShape)
                                .clip(CircleShape)
                                .background(Color(0xF5FFFFFF))
                                .border(1.dp, CcbColors.Border, CircleShape)
                                .padding(horizontal = 11.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.spacedBy(9.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            if (filter == MapFilterPreset.DAYS && todayDow !in selectedDays) {
                                LegendDot("Com culto nos dias escolhidos", Color(0xFF3E6787))
                            } else {
                                LegendDot("Agora", CcbColors.CueLive)
                                LegendDot("Em breve", CcbColors.CueSoon)
                                LegendDot("Hoje", CcbColors.Navy)
                                if (filter == MapFilterPreset.ALL) {
                                    LegendDot(
                                        "Outro dia",
                                        CcbColors.CueQuietFill,
                                        border = CcbColors.CueQuietStroke
                                    )
                                }
                            }
                        }

                        // Botão rotulado "Onde estou"
                        if (selectedItem == null) {
                            Surface(
                                onClick = {
                                    if (userLocation != null) {
                                        focusTarget = userLocation
                                        focusNonce++
                                    }
                                    onRequestGps()
                                },
                                modifier = Modifier
                                    .align(Alignment.BottomEnd)
                                    .padding(
                                        end = 12.dp,
                                        bottom = if (nearestItem != null) 128.dp else 76.dp
                                    )
                                    .heightIn(min = 42.dp),
                                shape = CircleShape,
                                color = CcbColors.Card,
                                border = BorderStroke(1.5.dp, CcbColors.Navy),
                                shadowElevation = 4.dp
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.MyLocation,
                                        contentDescription = null,
                                        tint = CcbColors.Navy,
                                        modifier = Modifier.size(17.dp)
                                    )
                                    Text(
                                        text = "Onde estou",
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = CcbColors.Navy
                                    )
                                }
                            }
                        }

                        // Cartão calmo da igreja mais próxima no rodapé
                        if (selectedItem == null) {
                            NearestPreviewCard(
                                item = nearestItem,
                                filter = filter,
                                selectedDays = selectedDays,
                                onClick = {
                                    nearestItem?.let {
                                        focusTarget = GeoPoint(it.church.lat, it.church.lng)
                                        focusNonce++
                                        selectedChurchId = it.church.id
                                    }
                                },
                                modifier = Modifier
                                    .align(Alignment.BottomCenter)
                                    .padding(12.dp)
                            )
                        }

                        // Ficha direta ao tocar na igreja (mede altura real para centralizar o pino acima do cartão)
                        if (selectedItem != null) {
                            ChurchDetailSheet(
                                item = selectedItem,
                                onClose = { selectedChurchId = null },
                                onOpenGps = onOpenGps,
                                onShare = onShare,
                                modifier = Modifier
                                    .align(Alignment.BottomCenter)
                                    .onSizeChanged { size -> detailSheetHeightPx = size.height }
                            )
                        }
                    }
                }

                // Aba Lista de Hoje (sobrepõe sem desmontar o MapView GPU!)
                if (activeTab == AppTab.TODAY) {
                    TodayFeedScreen(
                        allChurches = churches,
                        evaluatedItems = evaluatedItems,
                        onOpenOnMap = { churchId ->
                            val found = churches.firstOrNull { it.id == churchId }
                            if (filter == MapFilterPreset.DAYS) filter = MapFilterPreset.TODAY
                            if (found != null) {
                                focusTarget = GeoPoint(found.lat, found.lng)
                                focusNonce++
                            }
                            selectedChurchId = churchId
                            activeTab = AppTab.MAP
                        },
                        modifier = Modifier
                            .fillMaxSize()
                            .zIndex(5f)
                    )
                }

                // Modal de escolha de cidade
                if (showCityModal) {
                    Box(modifier = Modifier.fillMaxSize().zIndex(10f)) {
                        CityPickerSheet(
                            onDismiss = { showCityModal = false },
                            onUseGps = {
                                activeCityLabel = "Perto de mim"
                                if (userLocation != null) {
                                    focusTarget = userLocation
                                    focusNonce++
                                }
                                onRequestGps()
                            },
                            onSelectCity = { label, target ->
                                activeCityLabel = label
                                focusTarget = target
                                focusNonce++
                                onDiscoverAround(target)
                            }
                        )
                    }
                }

                // Modal de escolha múltipla de dias da semana (Dom..Sáb)
                if (showDaysModal) {
                    Box(modifier = Modifier.fillMaxSize().zIndex(11f)) {
                        DaysPickerSheet(
                            initialDays = if (selectedDays.isNotEmpty()) selectedDays else setOf(tomorrowDow),
                            todayDow = todayDow,
                            tomorrowDow = tomorrowDow,
                            allEvaluated = evaluatedItems,
                            onDismiss = { showDaysModal = false },
                            onApply = { chosen ->
                                if (chosen.isEmpty()) {
                                    selectedDays = emptySet()
                                    filter = MapFilterPreset.ALL
                                } else {
                                    selectedDays = chosen
                                    filter = MapFilterPreset.DAYS
                                }
                                showDaysModal = false
                            }
                        )
                    }
                }
            }

            // Barra inferior oficial CCB (#D4D9E2 · 2 abas limpas sem contador gigante)
            CcbBottomBar(
                activeTab = activeTab,
                onSelectTab = { activeTab = it }
            )
        }
    }
}

@Composable
private fun CcbHeader(
    title: String,
    textScale: TextScalePreset,
    onDecrease: () -> Unit,
    onIncrease: () -> Unit
) {
    val canDec = textScale != TextScalePreset.NORMAL
    val canInc = textScale != TextScalePreset.GRANDE

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(CcbColors.Chrome)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = title,
            fontSize = 18.sp,
            fontWeight = FontWeight.SemiBold,
            color = CcbColors.Navy,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f)
        )
        Spacer(Modifier.width(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            FontScaleButton("A-", enabled = canDec, onClick = onDecrease)
            FontScaleButton("A+", enabled = canInc, onClick = onIncrease)
        }
    }
}

@Composable
private fun FontScaleButton(label: String, enabled: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .defaultMinSize(minWidth = 38.dp, minHeight = 34.dp)
            .alpha(if (enabled) 1f else 0.45f)
            .clip(RoundedCornerShape(6.dp))
            .background(CcbColors.Navy)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 9.dp, vertical = 6.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = label,
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            color = Color.White
        )
    }
}

@Composable
private fun LegendDot(label: String, fill: Color, border: Color? = null) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Box(
            modifier = Modifier
                .size(9.dp)
                .clip(CircleShape)
                .background(fill)
                .then(
                    if (border != null) Modifier.border(1.5.dp, border, CircleShape) else Modifier
                )
        )
        Text(
            text = label,
            fontSize = 11.5.sp,
            fontWeight = FontWeight.Bold,
            color = CcbColors.TextPrimary
        )
    }
}

@Composable
private fun NearestPreviewCard(
    item: EvaluatedChurch?,
    filter: MapFilterPreset,
    selectedDays: Set<Int>,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val accentColor = when (item?.urgency) {
        UrgencyLevel.LIVE -> CcbColors.CueLive
        UrgencyLevel.SOON -> CcbColors.CueSoon
        else -> CcbColors.Navy
    }

    Surface(
        onClick = onClick,
        enabled = item != null,
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        color = CcbColors.Card,
        border = BorderStroke(1.dp, CcbColors.Border),
        shadowElevation = 6.dp
    ) {
        if (item != null) {
            Column(
                modifier = Modifier.padding(horizontal = 15.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = when (filter) {
                            MapFilterPreset.TODAY -> "Mais perto com culto hoje"
                            MapFilterPreset.DAYS -> {
                                if (selectedDays.isEmpty()) "Igreja mais próxima"
                                else "Mais perto com culto (${selectedDays.sorted().joinToString(", ") { DAY_SHORT_PT[it] }})"
                            }
                            MapFilterPreset.ALL -> "Igreja mais próxima"
                        },
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = CcbColors.TextMuted
                    )
                    if (item.distanceMeters != null) {
                        Text(
                            text = formatDistancePt(item.distanceMeters),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            color = CcbColors.Navy
                        )
                    }
                }
                Text(
                    text = "${item.church.name} — ${item.statusLabel}",
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                    color = accentColor,
                    lineHeight = 20.sp
                )
                Text(
                    text = "Toque aqui ou em qualquer pino no mapa para ver a rota",
                    fontSize = 12.5.sp,
                    color = CcbColors.TextMuted
                )
            }
        } else {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(14.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = "Toque em uma igreja no mapa para ver o horário do culto",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = CcbColors.Navy
                )
            }
        }
    }
}

@Composable
private fun CcbBottomBar(
    activeTab: AppTab,
    onSelectTab: (AppTab) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(CcbColors.Chrome)
    ) {
        HorizontalDivider(color = CcbColors.Border, thickness = 1.dp)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 62.dp)
        ) {
            BottomTabItem(
                label = "Mapa",
                icon = Icons.Rounded.Map,
                active = activeTab == AppTab.MAP,
                onClick = { onSelectTab(AppTab.MAP) },
                modifier = Modifier.weight(1f)
            )
            BottomTabItem(
                label = "Lista de Hoje",
                icon = Icons.Rounded.FormatListBulleted,
                active = activeTab == AppTab.TODAY,
                onClick = { onSelectTab(AppTab.TODAY) },
                modifier = Modifier.weight(1f)
            )
        }
    }
}

@Composable
private fun BottomTabItem(
    label: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    active: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .heightIn(min = 62.dp)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        if (active) {
            Box(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .width(52.dp)
                    .height(3.5.dp)
                    .clip(RoundedCornerShape(bottomStart = 3.dp, bottomEnd = 3.dp))
                    .background(CcbColors.Navy)
            )
        }
        Column(
            modifier = Modifier
                .alpha(if (active) 1f else 0.72f)
                .padding(vertical = 7.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(3.dp)
        ) {
            Icon(
                imageVector = icon,
                contentDescription = label,
                tint = CcbColors.Navy,
                modifier = Modifier.size(23.dp)
            )
            Text(
                text = label,
                fontSize = 13.sp,
                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                color = CcbColors.Navy
            )
        }
    }
}
