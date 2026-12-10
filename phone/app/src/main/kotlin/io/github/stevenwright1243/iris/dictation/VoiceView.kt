package io.github.stevenwright1243.iris.dictation

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RadialGradient
import android.graphics.Rect
import android.graphics.Shader
import android.graphics.SweepGradient
import android.graphics.drawable.Drawable
import android.view.View
import kotlin.math.max
import kotlin.math.min

// The longest a frame counts as having taken, in seconds: after a pause the
// bars go on from where they were.
private const val LONGEST_FRAME = 0.05f

/**
 * The bars that leap about while the user speaks ([VoiceBars]), drawn afresh
 * every frame while they're on screen.
 */
class VoiceView(
    context: Context,
) : View(context) {
    private val bars = VoiceBars()
    private val paint =
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            strokeCap = Paint.Cap.ROUND
        }
    private val glow = Paint()
    private val hsv = floatArrayOf(0f, 0f, 1f)
    private var lastFrame = 0L

    /** The voice's pitch bands just now (`bandsOf`). */
    var bands = FloatArray(BANDS)

    /** Whether the user's done and the PC is at work on it. */
    var working = false

    /** Told each frame how lively it is (0 to 1) and how far its colours have turned (radians). */
    var onFrame: (energy: Float, turn: Float) -> Unit = { _, _ -> }

    /** A dictation begins: off with a bang. */
    fun begin() {
        bands = FloatArray(BANDS)
        lastFrame = 0
        bars.burst()
        invalidate()
    }

    override fun onSizeChanged(
        width: Int,
        height: Int,
        oldWidth: Int,
        oldHeight: Int,
    ) {
        if (width == 0 || height == 0) return
        // White here; each frame gives it its colour and strength.
        glow.shader =
            RadialGradient(
                width / 2f,
                height / 2f,
                height / 2f,
                0x66FFFFFF,
                0x00FFFFFF,
                Shader.TileMode.CLAMP,
            ).apply {
                // Round, then stretched as wide as the view.
                setLocalMatrix(Matrix().apply { setScale(width / height.toFloat(), 1f, width / 2f, height / 2f) })
            }
    }

    private fun colour(
        hue: Float,
        saturation: Float,
        alpha: Float,
    ): Int {
        hsv[0] = (hue + 360) % 360
        hsv[1] = saturation
        return Color.HSVToColor((alpha * 255).toInt().coerceIn(0, 255), hsv)
    }

    override fun onDraw(canvas: Canvas) {
        val now = System.nanoTime()
        val dt = if (lastFrame == 0L) 0.016f else min(LONGEST_FRAME, (now - lastFrame) / 1e9f)
        lastFrame = now
        if (working) bars.work(dt) else bars.hear(bands, dt)

        val middle = height / 2f
        glow.colorFilter =
            android.graphics.PorterDuffColorFilter(
                colour(bars.hue(0), 0.7f, 1f),
                android.graphics.PorterDuff.Mode.SRC_IN,
            )
        glow.alpha = (40 + 215 * bars.energy).toInt().coerceIn(0, 255)
        canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), glow)

        val step = width / BARS.toFloat()
        val thick = step * 0.42f
        for (n in 0 until BARS) {
            val x = step * (n + 0.5f)
            // Less the round ends.
            val half = min(1f, bars.heights[n]) * (middle - thick * 1.1f)
            // Neon: a wide faint line under a bright one.
            paint.strokeWidth = thick * 2.2f
            paint.color = colour(bars.hue(n), 0.8f, 0.28f)
            canvas.drawLine(x, middle - half, x, middle + half, paint)
            paint.strokeWidth = thick
            paint.color = colour(bars.hue(n), 0.55f, 1f)
            canvas.drawLine(x, middle - half, x, middle + half, paint)
        }
        for (spark in bars.sparks) {
            paint.color = colour(spark.hue, 0.35f, max(0f, spark.left))
            canvas.drawCircle(
                spark.x * width,
                middle - spark.y * middle,
                height * 0.035f * (0.4f + spark.left),
                paint,
            )
        }
        onFrame(bars.energy, bars.turn)
        // And again next frame. (Out of sight, Android doesn't draw it, so
        // it stops by itself.)
        postInvalidateOnAnimation()
    }
}

/**
 * The dictation button's background: a dark pill with a quiet edge; live, an
 * edge of neon that spins, thicker the louder the user is.
 */
class PillBackground(
    private val density: Float,
    private val back: Int,
    private val edge: Int,
) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val spin = Matrix()
    private var neon: SweepGradient? = null
    private var live = false
    private var energy = 0f
    private var turn = 0f

    /** Lively by [energy] (0 to 1), its colours turned by [turn] (radians). */
    fun pulse(
        energy: Float,
        turn: Float,
    ) {
        live = true
        this.energy = energy
        this.turn = turn
        invalidateSelf()
    }

    /** Back to the quiet edge. */
    fun rest() {
        live = false
        invalidateSelf()
    }

    override fun onBoundsChange(bounds: Rect) {
        neon =
            SweepGradient(
                bounds.exactCenterX(),
                bounds.exactCenterY(),
                intArrayOf(CYAN, VIOLET, PINK, VIOLET, CYAN, VIOLET, PINK, VIOLET, CYAN),
                null,
            )
    }

    override fun draw(canvas: Canvas) {
        val radius = min(bounds.width(), bounds.height()) / 2f

        fun pill(inset: Float) =
            canvas.drawRoundRect(
                bounds.left + inset,
                bounds.top + inset,
                bounds.right - inset,
                bounds.bottom - inset,
                radius - inset,
                radius - inset,
                paint,
            )
        paint.style = Paint.Style.FILL
        paint.shader = null
        paint.color = back
        pill(0f)
        paint.style = Paint.Style.STROKE
        if (live) {
            spin.setRotate(Math.toDegrees(turn.toDouble()).toFloat(), bounds.exactCenterX(), bounds.exactCenterY())
            neon?.setLocalMatrix(spin)
            paint.color = Color.WHITE
            paint.shader = neon
            paint.strokeWidth = (1.5f + 4 * energy) * density
        } else {
            paint.color = edge
            paint.strokeWidth = density
        }
        pill(paint.strokeWidth / 2)
    }

    override fun setAlpha(alpha: Int) = Unit

    override fun setColorFilter(filter: ColorFilter?) = Unit

    @Deprecated("Android no longer asks.")
    override fun getOpacity() = PixelFormat.TRANSLUCENT

    private companion object {
        const val CYAN = 0xFF4DE3FF.toInt()
        const val VIOLET = 0xFF9B5CFF.toInt()
        const val PINK = 0xFFFF4DC4.toInt()
    }
}
