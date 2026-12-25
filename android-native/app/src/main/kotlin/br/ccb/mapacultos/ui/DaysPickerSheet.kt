package br.ccb.mapacultos.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import br.ccb.mapacultos.model.*

@Composable
fun DaysPickerSheet(
    initialDays: Set<Int>,
    todayDow: Int,
    tomorrowDow: Int,
    allEvaluated: List<EvaluatedChurch>,
    onDismiss: () -> Unit,
    onApply: (Set<Int>) -> Unit
) {
    var draftDays by remember { mutableStateOf(initialDays) }

    val matchCount = remember(draftDays, allEvaluated) {
        if (draftDays.isEmpty()) allEvaluated.size
        else allEvaluated.count { getScheduleForDays(it.church, draftDays) != null }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0x6B1A1D20))
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onDismiss
            ),
        contentAlignment = Alignment.BottomCenter
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 580.dp)
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = {}
                ),
            shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp),
            color = CcbColors.Card
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 18.dp, vertical = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Escolher dias de culto",
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                            color = CcbColors.Navy
                        )
                        Text(
                            text = "Você pode marcar um ou mais dias da semana",
                            fontSize = 13.sp,
                            color = CcbColors.TextMuted
                        )
                    }
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(CcbColors.TileBg)
                            .border(1.dp, CcbColors.Border, CircleShape)
                            .clickable(onClick = onDismiss),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = "Fechar",
                            tint = CcbColors.TextMuted,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }

                Column(
                    modifier = Modifier
                        .weight(1f, fill = false)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(7.dp)
                ) {
                    for (dow in 0..6) {
                        val checked = dow in draftDays
                        val hint = when (dow) {
                            todayDow -> "Hoje"
                            tomorrowDow -> "Amanhã"
                            else -> null
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (checked) CcbColors.CueTodaySoft else CcbColors.Card)
                                .border(
                                    width = if (checked) 1.5.dp else 1.dp,
                                    color = if (checked) CcbColors.Navy else CcbColors.Border,
                                    shape = RoundedCornerShape(10.dp)
                                )
                                .clickable {
                                    draftDays = if (checked) draftDays - dow else draftDays + dow
                                }
                                .padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(
                                    text = DAY_FULL_PT[dow],
                                    fontSize = 15.sp,
                                    fontWeight = if (checked) FontWeight.Bold else FontWeight.Medium,
                                    color = if (checked) CcbColors.Navy else CcbColors.TextPrimary
                                )
                                if (hint != null) {
                                    Box(
                                        modifier = Modifier
                                            .clip(CircleShape)
                                            .background(if (checked) CcbColors.Navy else CcbColors.TileBg)
                                            .padding(horizontal = 8.dp, vertical = 2.dp)
                                    ) {
                                        Text(
                                            text = hint,
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = if (checked) Color.White else CcbColors.TextMuted
                                        )
                                    }
                                }
                            }

                            Box(
                                modifier = Modifier
                                    .size(22.dp)
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(if (checked) CcbColors.Navy else Color.Transparent)
                                    .then(
                                        if (!checked) Modifier.border(
                                            1.5.dp,
                                            CcbColors.Border,
                                            RoundedCornerShape(6.dp)
                                        ) else Modifier
                                    ),
                                contentAlignment = Alignment.Center
                            ) {
                                if (checked) {
                                    Icon(
                                        imageVector = Icons.Rounded.Check,
                                        contentDescription = null,
                                        tint = Color.White,
                                        modifier = Modifier.size(15.dp)
                                    )
                                }
                            }
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Button(
                        onClick = { draftDays = emptySet() },
                        modifier = Modifier.heightIn(min = 46.dp),
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = CcbColors.TileBg,
                            contentColor = CcbColors.TextSecondary
                        )
                    ) {
                        Text(
                            text = "Limpar",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }

                    Button(
                        onClick = { onApply(draftDays) },
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 46.dp),
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = CcbColors.Navy,
                            contentColor = Color.White
                        )
                    ) {
                        Text(
                            text = if (draftDays.isEmpty()) "Ver todas as igrejas" else "Ver no mapa ($matchCount)",
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }
    }
}
