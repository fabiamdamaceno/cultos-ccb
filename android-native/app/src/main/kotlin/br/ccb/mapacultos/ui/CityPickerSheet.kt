package br.ccb.mapacultos.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.MyLocation
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import br.ccb.mapacultos.data.ChurchRepository
import br.ccb.mapacultos.model.BRAZIL_CITY_PRESETS
import br.ccb.mapacultos.model.CityPreset
import br.ccb.mapacultos.model.GeoPoint
import kotlinx.coroutines.launch

@Composable
fun CityPickerSheet(
    onDismiss: () -> Unit,
    onUseGps: () -> Unit,
    onSelectCity: (label: String, target: GeoPoint) -> Unit
) {
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var searching by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    fun submitSearch() {
        val q = query.trim()
        if (q.isEmpty() || searching) return
        searching = true
        errorMsg = null
        scope.launch {
            val found = ChurchRepository.geocodeBrazil(q)
            searching = false
            if (found != null) {
                onSelectCity(q, found)
                onDismiss()
            } else {
                errorMsg = "Cidade ou bairro não encontrado."
            }
        }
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
                .fillMaxHeight(0.75f)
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
                    .fillMaxSize()
                    .padding(horizontal = 18.dp, vertical = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Escolher cidade ou bairro",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        color = CcbColors.Navy
                    )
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

                // Busca por cidade ou bairro
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 44.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(CcbColors.TileBg)
                            .border(1.dp, CcbColors.Border, RoundedCornerShape(10.dp))
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Search,
                            contentDescription = null,
                            tint = CcbColors.TextMuted,
                            modifier = Modifier.size(18.dp)
                        )
                        Box(modifier = Modifier.weight(1f)) {
                            if (query.isEmpty()) {
                                Text(
                                    text = "Digite a cidade ou bairro...",
                                    fontSize = 14.5.sp,
                                    color = CcbColors.TextMuted
                                )
                            }
                            BasicTextField(
                                value = query,
                                onValueChange = { query = it; errorMsg = null },
                                singleLine = true,
                                textStyle = TextStyle(fontSize = 14.5.sp, color = CcbColors.TextPrimary),
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                                keyboardActions = KeyboardActions(onSearch = { submitSearch() }),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }

                    Button(
                        onClick = { submitSearch() },
                        enabled = !searching,
                        modifier = Modifier.heightIn(min = 44.dp),
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = CcbColors.Navy,
                            contentColor = Color.White
                        )
                    ) {
                        Text(
                            text = if (searching) "..." else "Ir",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }

                if (errorMsg != null) {
                    Text(
                        text = errorMsg!!,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(0xFFB91C1C)
                    )
                }

                // Botão usar GPS atual
                OutlinedButton(
                    onClick = {
                        onUseGps()
                        onDismiss()
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 46.dp),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.5.dp, CcbColors.Navy),
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = CcbColors.CueTodaySoft,
                        contentColor = CcbColors.Navy
                    )
                ) {
                    Icon(
                        imageVector = Icons.Rounded.MyLocation,
                        contentDescription = null,
                        modifier = Modifier.size(17.dp)
                    )
                    Spacer(Modifier.width(7.dp))
                    Text(
                        text = "Usar minha localização atual (GPS)",
                        fontSize = 14.5.sp,
                        fontWeight = FontWeight.Bold
                    )
                }

                // Lista rápida de capitais / bairros
                LazyColumn(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(7.dp)
                ) {
                    items(BRAZIL_CITY_PRESETS, key = { it.label }) { city: CityPreset ->
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 46.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(CcbColors.Card)
                                .border(1.dp, CcbColors.Border, RoundedCornerShape(10.dp))
                                .clickable {
                                    onSelectCity(city.shortName, GeoPoint(city.lat, city.lng, city.label))
                                    onDismiss()
                                }
                                .padding(horizontal = 14.dp, vertical = 12.dp),
                            contentAlignment = Alignment.CenterStart
                        ) {
                            Text(
                                text = city.label,
                                fontSize = 14.5.sp,
                                fontWeight = FontWeight.Medium,
                                color = CcbColors.TextPrimary
                            )
                        }
                    }
                }
            }
        }
    }
}
