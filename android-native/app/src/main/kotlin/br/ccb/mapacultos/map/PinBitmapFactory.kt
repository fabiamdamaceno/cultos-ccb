package br.ccb.mapacultos.map

import android.content.res.Resources
import android.graphics.*
import br.ccb.mapacultos.model.UrgencyLevel
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Gera bitmaps HiDPI nativos da Proposta B · Gota Clássica CCB para o atlas de textura GPU do MapLibre.
 * - Agora: gota verde (#0A6850, 38x46dp) + selo AGORA
 * - Em breve: gota âmbar (#B45309, 38x46dp) + selo horário
 * - Hoje: gota branca + borda/casa azul-marinho (#033D60, 34x42dp) + selo horário
 * - Amanhã: gota branca + borda/casa azul-ardósia (#3E6787, 33x40dp) + selo horário
 * - Outro dia: gota cinza oficial ampliada (#DCE2EC / #4F5B66 / #333E48, 32x39dp) sem selo
 */
object PinBitmapFactory {

    // Espaço reservado abaixo da ponta da gota para a pílula de horário (mesma âncora em todos os pinos!)
    const val BOTTOM_BADGE_SLOT_DP = 24f

    private data class VisualSpec(
        val pinWidthDp: Float,
        val pinHeightDp: Float,
        val fillColor: Int,
        val strokeColor: Int,
        val strokeWidthVb: Float,
        val houseFillColor: Int,
        val pillBgColor: Int?,
        val haloColor: Int?
    )

    private val SPECS = mapOf(
        UrgencyLevel.LIVE to VisualSpec(
            pinWidthDp = 38f, pinHeightDp = 46f,
            fillColor = Color.parseColor("#0A6850"),
            strokeColor = Color.WHITE, strokeWidthVb = 2.5f,
            houseFillColor = Color.WHITE,
            pillBgColor = Color.parseColor("#0A6850"),
            haloColor = Color.parseColor("#0A6850")
        ),
        UrgencyLevel.SOON to VisualSpec(
            pinWidthDp = 38f, pinHeightDp = 46f,
            fillColor = Color.parseColor("#B45309"),
            strokeColor = Color.WHITE, strokeWidthVb = 2.5f,
            houseFillColor = Color.WHITE,
            pillBgColor = Color.parseColor("#B45309"),
            haloColor = Color.parseColor("#B45309")
        ),
        UrgencyLevel.TODAY to VisualSpec(
            pinWidthDp = 34f, pinHeightDp = 42f,
            fillColor = Color.WHITE,
            strokeColor = Color.parseColor("#033D60"), strokeWidthVb = 2.8f,
            houseFillColor = Color.parseColor("#033D60"),
            pillBgColor = Color.parseColor("#033D60"),
            haloColor = null
        ),
        UrgencyLevel.TOMORROW to VisualSpec(
            pinWidthDp = 33f, pinHeightDp = 40f,
            fillColor = Color.WHITE,
            strokeColor = Color.parseColor("#3E6787"), strokeWidthVb = 2.6f,
            houseFillColor = Color.parseColor("#3E6787"),
            pillBgColor = Color.parseColor("#3E6787"),
            haloColor = null
        ),
        UrgencyLevel.LATER to VisualSpec(
            pinWidthDp = 32f, pinHeightDp = 39f,
            fillColor = Color.parseColor("#DCE2EC"),
            strokeColor = Color.parseColor("#4F5B66"), strokeWidthVb = 2.4f,
            houseFillColor = Color.parseColor("#333E48"),
            pillBgColor = null,
            haloColor = null
        ),
        UrgencyLevel.UNCONFIRMED to VisualSpec(
            pinWidthDp = 32f, pinHeightDp = 39f,
            fillColor = Color.parseColor("#DCE2EC"),
            strokeColor = Color.parseColor("#4F5B66"), strokeWidthVb = 2.4f,
            houseFillColor = Color.parseColor("#333E48"),
            pillBgColor = null,
            haloColor = null
        )
    )

    fun iconId(urgency: UrgencyLevel, label: String?, selected: Boolean): String {
        val safeLabel = label?.replace(":", "") ?: "none"
        return "ccb_${urgency.code}_${safeLabel}_${if (selected) 1 else 0}"
    }

    private fun buildTeardropPath(): Path = Path().apply {
        // viewBox 44 x 55: M22 2.5 C11.8 2.5 3.5 10.6 3.5 20.6 C3.5 33.8 22 50.8 22 50.8 C22 50.8 40.5 33.8 40.5 20.6 C40.5 10.6 32.2 2.5 22 2.5 Z
        moveTo(22f, 2.5f)
        cubicTo(11.8f, 2.5f, 3.5f, 10.6f, 3.5f, 20.6f)
        cubicTo(3.5f, 33.8f, 22f, 50.8f, 22f, 50.8f)
        cubicTo(22f, 50.8f, 40.5f, 33.8f, 40.5f, 20.6f)
        cubicTo(40.5f, 10.6f, 32.2f, 2.5f, 22f, 2.5f)
        close()
    }

    private fun buildHousePath(): Path = Path().apply {
        // Silhueta sólida da casinha oficial CCB com porta em arco
        moveTo(22f, 10.4f)
        lineTo(12.3f, 18.8f)
        lineTo(14.9f, 18.8f)
        lineTo(14.9f, 28.8f)
        lineTo(19.4f, 28.8f)
        lineTo(19.4f, 23.3f)
        cubicTo(19.4f, 21.9f, 20.56f, 20.75f, 22f, 20.75f)
        cubicTo(23.44f, 20.75f, 24.6f, 21.9f, 24.6f, 23.3f)
        lineTo(24.6f, 28.8f)
        lineTo(29.1f, 28.8f)
        lineTo(29.1f, 18.8f)
        lineTo(31.7f, 18.8f)
        close()
    }

    fun createBitmap(
        resources: Resources,
        urgency: UrgencyLevel,
        label: String?,
        selected: Boolean
    ): Bitmap {
        val dm = resources.displayMetrics
        val density = dm.density
        val spec = SPECS[urgency] ?: SPECS[UrgencyLevel.LATER]!!
        val scaleMul = if (selected) 1.15f else 1.0f

        val pinW = spec.pinWidthDp * scaleMul
        val pinH = spec.pinHeightDp * scaleMul
        val padTop = 7f
        val padSide = 10f

        val pillPaintText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = 11.5f * density
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            textAlign = Paint.Align.CENTER
        }

        val showPill = !label.isNullOrBlank() && spec.pillBgColor != null
        val pillTextW = if (showPill) pillPaintText.measureText(label) / density else 0f
        val pillW = if (showPill) pillTextW + 14f else 0f
        val pillH = 20f

        val totalWDp = max(pinW + padSide * 2f, pillW + 8f)
        val totalHDp = padTop + pinH + BOTTOM_BADGE_SLOT_DP

        val bmpW = ceil(totalWDp * density).toInt().coerceAtLeast(1)
        val bmpH = ceil(totalHDp * density).toInt().coerceAtLeast(1)

        val bitmap = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888)
        bitmap.density = dm.densityDpi
        val canvas = Canvas(bitmap)

        val cxPx = bmpW / 2f
        val pinLeftPx = cxPx - (pinW * density) / 2f
        val pinTopPx = padTop * density
        val sx = (pinW * density) / 44f
        val sy = (pinH * density) / 55f

        val paint = Paint(Paint.ANTI_ALIAS_FLAG)

        canvas.save()
        canvas.translate(pinLeftPx, pinTopPx)
        canvas.scale(sx, sy)

        // Sombra suave no chão abaixo da ponta
        paint.style = Paint.Style.FILL
        paint.color = Color.argb(60, 3, 61, 96)
        canvas.drawOval(RectF(14.4f, 50.2f, 29.6f, 54.6f), paint)

        // Halo estático suave para Agora / Em breve
        spec.haloColor?.let { hc ->
            paint.style = Paint.Style.FILL
            paint.color = Color.argb(46, Color.red(hc), Color.green(hc), Color.blue(hc))
            canvas.drawCircle(22f, 20.6f, 21.5f, paint)
        }

        val teardropPath = buildTeardropPath()

        // Anel de destaque quando selecionado
        if (selected) {
            paint.style = Paint.Style.STROKE
            paint.color = Color.argb(88, 3, 61, 96)
            paint.strokeWidth = 5.4f
            paint.strokeJoin = Paint.Join.ROUND
            canvas.drawPath(teardropPath, paint)
        }

        // Gota principal
        paint.style = Paint.Style.FILL
        paint.color = spec.fillColor
        canvas.drawPath(teardropPath, paint)

        paint.style = Paint.Style.STROKE
        paint.color = spec.strokeColor
        paint.strokeWidth = spec.strokeWidthVb
        paint.strokeJoin = Paint.Join.ROUND
        canvas.drawPath(teardropPath, paint)

        // Silhueta sólida da casinha oficial CCB
        paint.style = Paint.Style.FILL
        paint.color = spec.houseFillColor
        canvas.drawPath(buildHousePath(), paint)

        canvas.restore()

        // Pílula de horário logo abaixo da ponta da gota
        if (showPill && label != null && spec.pillBgColor != null) {
            val pillTopPx = (padTop + pinH + 1f) * density
            val pillLeftPx = cxPx - (pillW * density) / 2f
            val pillRightPx = cxPx + (pillW * density) / 2f
            val pillBottomPx = pillTopPx + pillH * density
            val cornerPx = 6f * density

            // Sombra sutil da pílula
            paint.style = Paint.Style.FILL
            paint.color = Color.argb(56, 3, 61, 96)
            canvas.drawRoundRect(
                RectF(pillLeftPx, pillTopPx + 1.5f * density, pillRightPx, pillBottomPx + 1.5f * density),
                cornerPx, cornerPx, paint
            )

            // Corpo colorido + borda branca
            val pillRect = RectF(pillLeftPx, pillTopPx, pillRightPx, pillBottomPx)
            paint.style = Paint.Style.FILL
            paint.color = spec.pillBgColor
            canvas.drawRoundRect(pillRect, cornerPx, cornerPx, paint)

            paint.style = Paint.Style.STROKE
            paint.color = Color.WHITE
            paint.strokeWidth = 1.5f * density
            canvas.drawRoundRect(pillRect, cornerPx, cornerPx, paint)

            val fm = pillPaintText.fontMetrics
            val baselineY = pillRect.centerY() - (fm.ascent + fm.descent) / 2f
            canvas.drawText(label, cxPx, baselineY, pillPaintText)
        }

        return bitmap
    }
}
