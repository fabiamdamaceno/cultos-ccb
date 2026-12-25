package br.ccb.mapacultos.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import br.ccb.mapacultos.model.*

@Composable
fun ChurchDetailSheet(
    item: EvaluatedChurch,
    onClose: () -> Unit,
    onOpenGps: (Church) -> Unit,
    onShare: (EvaluatedChurch) -> Unit,
    modifier: Modifier = Modifier
) {
    val church = item.church
    var showFullCard by remember(church.id) { mutableStateOf(false) }

    val cultos = remember(church.id) { church.schedules.filter { it.type == "culto_oficial" } }
    val rjm = remember(church.id) { church.schedules.filter { it.type == "rjm" } }
    val others = remember(church.id) {
        church.schedules.filter { it.type != "culto_oficial" && it.type != "rjm" }
    }

    val (bannerBg, bannerBorder, bannerText) = when (item.urgency) {
        UrgencyLevel.LIVE -> Triple(CcbColors.CueLiveSoft, CcbColors.CueLive, CcbColors.CueLive)
        UrgencyLevel.SOON -> Triple(CcbColors.CueSoonSoft, CcbColors.CueSoon, CcbColors.CueSoon)
        UrgencyLevel.TODAY -> Triple(CcbColors.CueTodaySoft, CcbColors.Navy, CcbColors.Navy)
        else -> Triple(CcbColors.TileBg, CcbColors.Border, CcbColors.TextSecondary)
    }

    Surface(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(max = 520.dp)
            .shadow(16.dp, RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp)),
        shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp),
        color = CcbColors.Card
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .border(
                    width = 1.dp,
                    color = CcbColors.Border,
                    shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp)
                )
        ) {
            // Grab handle
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 10.dp, bottom = 4.dp),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .width(42.dp)
                        .height(4.dp)
                        .clip(CircleShape)
                        .background(CcbColors.Border)
                )
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(start = 18.dp, end = 18.dp, top = 4.dp, bottom = 18.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                // Nome + distância + fechar
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = church.name,
                            fontSize = 19.sp,
                            lineHeight = 23.sp,
                            fontWeight = FontWeight.Bold,
                            color = CcbColors.Navy
                        )
                        if (item.distanceMeters != null) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(CcbColors.TileBg)
                                    .padding(horizontal = 8.dp, vertical = 3.dp)
                            ) {
                                Text(
                                    text = formatDistancePt(item.distanceMeters),
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = CcbColors.TextMuted
                                )
                            }
                        }
                    }

                    Box(
                        modifier = Modifier
                            .size(38.dp)
                            .clip(CircleShape)
                            .background(CcbColors.TileBg)
                            .border(1.dp, CcbColors.Border, CircleShape)
                            .clickable(onClick = onClose),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = "Fechar cartão",
                            tint = CcbColors.TextMuted,
                            modifier = Modifier.size(19.dp)
                        )
                    }
                }

                // Banner principal do próximo culto + endereço
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(bannerBg)
                        .border(1.dp, bannerBorder, RoundedCornerShape(10.dp))
                        .padding(horizontal = 13.dp, vertical = 11.dp),
                    verticalArrangement = Arrangement.spacedBy(5.dp)
                ) {
                    Text(
                        text = item.statusLabel,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = bannerText,
                        lineHeight = 20.sp
                    )
                    Row(
                        verticalAlignment = Alignment.Top,
                        horizontalArrangement = Arrangement.spacedBy(5.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.LocationOn,
                            contentDescription = null,
                            tint = CcbColors.Navy,
                            modifier = Modifier
                                .padding(top = 2.dp)
                                .size(16.dp)
                        )
                        Text(
                            text = church.address,
                            fontSize = 13.5.sp,
                            color = CcbColors.TextPrimary,
                            lineHeight = 18.sp
                        )
                    }
                }

                // Dias de Culto
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(CcbColors.TileBg)
                        .padding(horizontal = 13.dp, vertical = 11.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = "Dias de Culto",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = CcbColors.Navy
                    )
                    if (church.schedules.isEmpty()) {
                        Text(
                            text = "Horários ainda não confirmados para esta igreja. Consulte o Relatório Digital oficial.",
                            fontSize = 13.5.sp,
                            color = CcbColors.TextMuted,
                            lineHeight = 19.sp
                        )
                    } else {
                        if (cultos.isNotEmpty()) {
                            val summary = cultos.joinToString(" · ") {
                                "${formatDaysList(it.days, it.recurrenceNote)} às ${it.startTime}"
                            }
                            Text(
                                text = buildAnnotatedString {
                                    withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Cultos: ") }
                                    append(summary)
                                },
                                fontSize = 14.5.sp,
                                color = CcbColors.TextPrimary,
                                lineHeight = 20.sp
                            )
                        }
                        if (rjm.isNotEmpty()) {
                            val summary = rjm.joinToString(" · ") {
                                "${formatDaysList(it.days, it.recurrenceNote)} às ${it.startTime}"
                            }
                            Text(
                                text = buildAnnotatedString {
                                    withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Jovens e Menores (RJM): ") }
                                    append(summary)
                                },
                                fontSize = 14.sp,
                                color = CcbColors.TextSecondary,
                                lineHeight = 19.sp
                            )
                        }
                        for (o in others) {
                            Text(
                                text = buildAnnotatedString {
                                    withStyle(SpanStyle(fontWeight = FontWeight.Bold)) {
                                        append("${serviceTypeFull(o.type)}: ")
                                    }
                                    append("${formatDaysList(o.days, o.recurrenceNote)} às ${o.startTime}")
                                },
                                fontSize = 13.5.sp,
                                color = CcbColors.TextSecondary,
                                lineHeight = 19.sp
                            )
                        }
                    }
                }

                // Ficha completa opcional
                if (showFullCard) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(CcbColors.Card)
                            .border(1.dp, CcbColors.Border, RoundedCornerShape(10.dp))
                            .padding(horizontal = 13.dp, vertical = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(5.dp)
                    ) {
                        if (!church.administration.isNullOrBlank()) {
                            Text(
                                text = buildAnnotatedString {
                                    withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Registro: ") }
                                    append(church.administration)
                                },
                                fontSize = 13.5.sp,
                                color = CcbColors.TextSecondary
                            )
                        }
                        if (!church.notes.isNullOrBlank()) {
                            Text(
                                text = buildAnnotatedString {
                                    withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Referência: ") }
                                    append(church.notes)
                                },
                                fontSize = 13.5.sp,
                                color = CcbColors.TextSecondary
                            )
                        }
                        Text(
                            text = buildAnnotatedString {
                                withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Localização: ") }
                                append("${church.neighborhood.ifBlank { church.city }} · ${church.city} - ${church.state}")
                            },
                            fontSize = 13.5.sp,
                            color = CcbColors.TextSecondary
                        )
                    }
                }

                // Ação principal + 2 secundárias
                Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                    Button(
                        onClick = { onOpenGps(church) },
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp),
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = CcbColors.Navy,
                            contentColor = Color.White
                        )
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Navigation,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = "Traçar Rota no GPS",
                            fontSize = 15.5.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(9.dp)
                    ) {
                        OutlinedButton(
                            onClick = { onShare(item) },
                            modifier = Modifier
                                .weight(1f)
                                .heightIn(min = 44.dp),
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(1.5.dp, CcbColors.Navy),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = CcbColors.Card,
                                contentColor = CcbColors.Navy
                            ),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Share,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = "Compartilhar",
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1
                            )
                        }

                        Button(
                            onClick = { showFullCard = !showFullCard },
                            modifier = Modifier
                                .weight(1f)
                                .heightIn(min = 44.dp),
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = CcbColors.Chrome,
                                contentColor = CcbColors.Navy
                            ),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp)
                        ) {
                            Text(
                                text = if (showFullCard) "Menos detalhes" else "Ver ficha completa",
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1
                            )
                            Spacer(Modifier.width(3.dp))
                            Icon(
                                imageVector = if (showFullCard) Icons.Rounded.KeyboardArrowUp else Icons.Rounded.KeyboardArrowDown,
                                contentDescription = null,
                                modifier = Modifier.size(17.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}
