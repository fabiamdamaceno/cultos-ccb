package br.ccb.mapacultos.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import br.ccb.mapacultos.engine.RustEngine
import br.ccb.mapacultos.model.Church
import br.ccb.mapacultos.model.EvaluatedChurch
import br.ccb.mapacultos.model.UrgencyLevel
import br.ccb.mapacultos.model.formatDistancePt

private const val PAGE_SIZE = 10

@Composable
fun TodayFeedScreen(
    allChurches: List<Church>,
    evaluatedItems: List<EvaluatedChurch>,
    onOpenOnMap: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    var query by remember { mutableStateOf("") }
    var visibleLimit by remember { mutableIntStateOf(PAGE_SIZE) }

    val evaluatedById = remember(evaluatedItems) {
        evaluatedItems.associateBy { it.church.id }
    }

    // Ordenado estritamente por distância (mais perto primeiro) no motor Rust ARM,
    // com busca sem acento valendo para todas as igrejas do Brasil com culto hoje!
    val todayItems = remember(allChurches, evaluatedItems, query) {
        RustEngine.searchTodayChurches(allChurches, evaluatedById, query)
    }

    val shownItems = remember(todayItems, visibleLimit) {
        if (todayItems.size <= visibleLimit) todayItems else todayItems.take(visibleLimit)
    }
    val hasMore = todayItems.size > shownItems.size

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(CcbColors.Canvas)
            .padding(12.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .shadow(2.dp, RoundedCornerShape(12.dp))
                .clip(RoundedCornerShape(12.dp))
                .background(CcbColors.Card)
                .border(1.dp, CcbColors.Border, RoundedCornerShape(12.dp))
        ) {
            // Caixa Pesquisar (fiel ao app oficial CCB)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 44.dp)
                        .shadow(1.dp, RoundedCornerShape(8.dp))
                        .clip(RoundedCornerShape(8.dp))
                        .background(CcbColors.Card)
                        .border(1.dp, CcbColors.Border, RoundedCornerShape(8.dp))
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Search,
                        contentDescription = null,
                        tint = CcbColors.TextMuted,
                        modifier = Modifier.size(19.dp)
                    )
                    Box(modifier = Modifier.weight(1f)) {
                        if (query.isEmpty()) {
                            Text(
                                text = "Pesquisar bairro, cidade ou igreja",
                                fontSize = 15.sp,
                                color = CcbColors.TextMuted
                            )
                        }
                        BasicTextField(
                            value = query,
                            onValueChange = {
                                query = it
                                visibleLimit = PAGE_SIZE
                            },
                            singleLine = true,
                            textStyle = TextStyle(fontSize = 15.sp, color = CcbColors.TextPrimary),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    if (query.isNotEmpty()) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = "Limpar busca",
                            tint = CcbColors.TextMuted,
                            modifier = Modifier
                                .size(20.dp)
                                .clickable {
                                    query = ""
                                    visibleLimit = PAGE_SIZE
                                }
                        )
                    }
                }

                Text(
                    text = if (query.isBlank()) {
                        "Mais próximas de você com culto hoje · toque para ver no mapa"
                    } else {
                        "${todayItems.size} ${if (todayItems.size == 1) "igreja encontrada" else "igrejas encontradas"} com culto hoje"
                    },
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium,
                    color = CcbColors.TextMuted
                )
            }

            HorizontalDivider(color = CcbColors.TileBg, thickness = 1.dp)

            if (todayItems.isEmpty()) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(24.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = "Nenhuma igreja com culto hoje encontrada para esta busca.",
                        fontSize = 15.sp,
                        color = CcbColors.TextMuted,
                        textAlign = TextAlign.Center
                    )
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 16.dp)
                ) {
                    items(shownItems, key = { it.church.id }) { item ->
                        val isLive = item.urgency == UrgencyLevel.LIVE
                        val isSoon = item.urgency == UrgencyLevel.SOON
                        val iconTint = when {
                            isLive -> CcbColors.CueLive
                            isSoon -> CcbColors.CueSoon
                            else -> CcbColors.ListHouseMuted
                        }
                        val statusColor = when {
                            isLive -> CcbColors.CueLive
                            isSoon -> CcbColors.CueSoon
                            else -> CcbColors.TextMuted
                        }

                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { onOpenOnMap(item.church.id) }
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 13.dp, horizontal = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Home,
                                    contentDescription = null,
                                    tint = iconTint,
                                    modifier = Modifier.size(26.dp)
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            text = item.church.name,
                                            fontSize = 15.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = CcbColors.TextPrimary,
                                            modifier = Modifier.weight(1f)
                                        )
                                        if (item.distanceMeters != null) {
                                            Spacer(Modifier.width(8.dp))
                                            Text(
                                                text = formatDistancePt(item.distanceMeters),
                                                fontSize = 13.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                color = CcbColors.TextMuted
                                            )
                                        }
                                    }
                                    Spacer(Modifier.height(2.dp))
                                    Text(
                                        text = item.statusLabel,
                                        fontSize = 13.5.sp,
                                        fontWeight = if (isLive || isSoon) FontWeight.Bold else FontWeight.Normal,
                                        color = statusColor
                                    )
                                }
                            }
                            HorizontalDivider(color = CcbColors.TileBg, thickness = 1.dp)
                        }
                    }

                    // Rodapé claro deixando explícito que existem mais igrejas além das exibidas
                    if (hasMore) {
                        item(key = "load-more-footer") {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(top = 14.dp, bottom = 6.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(
                                    text = "Mostrando as ${shownItems.size} mais próximas · há mais igrejas com culto hoje",
                                    fontSize = 12.5.sp,
                                    color = CcbColors.TextMuted,
                                    textAlign = TextAlign.Center
                                )
                                Button(
                                    onClick = { visibleLimit += PAGE_SIZE },
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .heightIn(min = 46.dp),
                                    shape = RoundedCornerShape(10.dp),
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = CcbColors.Chrome,
                                        contentColor = CcbColors.Navy
                                    )
                                ) {
                                    Text(
                                        text = "Ver mais igrejas próximas",
                                        fontSize = 14.5.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                    Spacer(Modifier.width(6.dp))
                                    Icon(
                                        imageVector = Icons.Rounded.ExpandMore,
                                        contentDescription = null,
                                        modifier = Modifier.size(20.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
