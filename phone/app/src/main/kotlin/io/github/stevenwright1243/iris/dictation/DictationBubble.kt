package io.github.stevenwright1243.iris.dictation

import android.annotation.SuppressLint
import android.content.Context
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import io.github.stevenwright1243.iris.R
import kotlin.math.hypot

/** The button's height, and its width while idle, in dp. */
const val BUBBLE_DP = 52

// The bars' size while the user speaks.
private const val BARS_WIDE_DP = 150
private const val BARS_TALL_DP = 60

// Held this long without moving, it listens until let go.
private const val HOLD_MS = 300L

private const val BACK = 0xF02B2540.toInt()
private const val EDGE = 0xFF6A5A9C.toInt()
private const val INK = 0xFFF3EEFF.toInt()

/** What the user does to the button. */
interface BubbleTouches {
    /** Tapped while idle. */
    fun tapped()

    /** Held, and (below) let go again. */
    fun held()

    fun letGo()

    /** Its ✓, its ✕, and its "try again". */
    fun done()

    fun dropped()

    fun again()

    /** Dragged to this point of the screen, in pixels (the finger's), and let go there. */
    fun dragged(
        x: Float,
        y: Float,
    )

    fun dragEnded(
        x: Float,
        y: Float,
    )
}

/**
 * The dictation button as it's drawn: a round mic while idle, a pill with
 * what's going on otherwise. Plain Android views, not Compose, which needs a
 * screen of the app's to live in; this floats over other apps.
 */
@SuppressLint("ViewConstructor")
class DictationBubble(
    context: Context,
    private val touches: BubbleTouches,
) : LinearLayout(context) {
    private val density = resources.displayMetrics.density

    private fun dp(size: Int) = (size * density).toInt()

    private val mic = icon(R.drawable.ic_mic, R.string.dictate)
    private val drop = icon(R.drawable.ic_close, R.string.dictation_drop) { touches.dropped() }
    private val pill = PillBackground(density, BACK, EDGE)
    private val bars = VoiceView(context).apply { onFrame = ::beat }
    private val done = icon(R.drawable.ic_check, R.string.dictation_done) { touches.done() }
    private val again = icon(R.drawable.ic_refresh, R.string.dictation_again) { touches.again() }
    private val words =
        TextView(context).apply {
            setTextColor(INK)
            textSize = 14f
            maxWidth = dp(200)
            setPadding(dp(16), dp(6), dp(8), dp(6))
        }

    init {
        gravity = Gravity.CENTER
        background = pill
        minimumHeight = dp(BUBBLE_DP)
        val square = LayoutParams(dp(BUBBLE_DP), dp(BUBBLE_DP))
        addView(mic, square)
        addView(words, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
        addView(again, square)
        addView(drop, square)
        addView(bars, LayoutParams(dp(BARS_WIDE_DP), dp(BARS_TALL_DP)).apply { setMargins(dp(10), 0, dp(10), 0) })
        addView(done, square)
        show(DictationState.Idle)
    }

    private fun tint(color: Int) =
        android.content.res.ColorStateList
            .valueOf(color)

    // One icon; [onTap] makes it a button.
    private fun icon(
        @DrawableRes drawable: Int,
        @StringRes description: Int,
        onTap: (() -> Unit)? = null,
    ) = ImageView(context).apply {
        setImageResource(drawable)
        imageTintList = tint(INK)
        scaleType = ImageView.ScaleType.CENTER
        contentDescription = context.getString(description)
        if (onTap != null) {
            setOnClickListener {
                buzz()
                onTap()
            }
        }
    }

    private fun buzz() = performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)

    /** Shows [state]. */
    fun show(state: DictationState) {
        val tapped = state is DictationState.Listening && !state.held
        mic.shown(state == DictationState.Idle)
        drop.shown(tapped || state is DictationState.Failed)
        showBars(state)
        done.shown(tapped)
        again.shown(state is DictationState.Failed)
        val text =
            when (state) {
                is DictationState.Failed -> {
                    state.message ?: context.getString(R.string.dictation_unreachable)
                }

                is DictationState.Says -> {
                    context.getString(
                        when (state.what) {
                            DictationSays.NoMic -> R.string.dictation_no_mic
                            DictationSays.NoSound -> R.string.dictation_no_sound
                            DictationSays.NoWords -> R.string.dictation_no_words
                            DictationSays.Copied -> R.string.dictation_copied
                        },
                    )
                }

                else -> {
                    ""
                }
            }
        words.text = text
        words.shown(text.isNotEmpty())
    }

    private fun View.shown(shown: Boolean) {
        visibility = if (shown) VISIBLE else GONE
    }

    /** Shows the user's voice, by its pitch [bands] (`bandsOf`). */
    fun voice(bands: FloatArray) {
        bars.bands = bands
    }

    // Whether the bars are on show, the pill beating with them.
    private var live = false

    private fun showBars(state: DictationState) {
        val was = live
        live = state is DictationState.Listening || state == DictationState.Working
        bars.working = state == DictationState.Working
        bars.shown(live)
        if (live && !was) bars.begin()
        if (!live) {
            pill.rest()
            scaleX = 1f
            scaleY = 1f
        }
    }

    // Each frame of the bars: the pill's edge glows, and the whole of it
    // swells with the voice (from a little small, as it can't grow past its
    // window).
    private fun beat(
        energy: Float,
        turn: Float,
    ) {
        if (!live) return
        pill.pulse(energy, turn)
        val size = 0.94f + 0.06f * energy.coerceIn(0f, 1f)
        scaleX = size
        scaleY = size
    }

    // --- Touch: only what no button of its own takes ---------------------------

    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private var downX = 0f
    private var downY = 0f
    private var dragging = false
    private var holding = false
    private val startHold =
        Runnable {
            holding = true
            buzz()
            touches.held()
        }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = event.rawX
                downY = event.rawY
                dragging = false
                holding = false
                if (mic.visibility == VISIBLE) postDelayed(startHold, HOLD_MS)
            }

            MotionEvent.ACTION_MOVE -> {
                if (!holding && !dragging && hypot(event.rawX - downX, event.rawY - downY) > slop) {
                    dragging = true
                    removeCallbacks(startHold)
                }
                if (dragging) touches.dragged(event.rawX, event.rawY)
            }

            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                removeCallbacks(startHold)
                when {
                    holding -> touches.letGo()
                    dragging -> touches.dragEnded(event.rawX, event.rawY)
                    event.actionMasked == MotionEvent.ACTION_UP -> performClick()
                }
                holding = false
                dragging = false
            }
        }
        return true
    }

    override fun performClick(): Boolean {
        super.performClick()
        if (mic.visibility == VISIBLE) {
            buzz()
            touches.tapped()
        }
        return true
    }
}
