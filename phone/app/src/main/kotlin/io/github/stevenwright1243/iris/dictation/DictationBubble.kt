package io.github.stevenwright1243.iris.dictation

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import io.github.stevenwright1243.iris.R
import kotlin.math.abs
import kotlin.math.hypot

/** The button's height, and its width while idle, in dp. */
const val BUBBLE_DP = 52

// Held this long without moving, it listens with what's playing paused
// (0.3 s, the user's choice, 2026-12-13: down from a second; 0.2 s was
// near a slow tap, 0.05-0.15 s, and Android's own touch-and-hold is 0.4 s).
private const val HOLD_MS = 300L

// Held on this long, it opens the card for adding a word to the
// dictionary instead (3 s, the user's choice, 2026-12-17): long enough that
// a finger resting on the button while speaking doesn't reach it by chance.
private const val DICTIONARY_MS = 3000L

// The button's colours: its back, its edge, what's live on it, and its
// ink. Its card (DictionaryCard.kt) has the last three too.
private const val BACK = 0xF02B2540.toInt()
internal const val EDGE = 0xFF6A5A9C.toInt()
internal const val LIVE = 0xFFC3ADFF.toInt()
internal const val INK = 0xFFF3EEFF.toInt()

/** What the user does to the button. */
interface BubbleTouches {
    /** Tapped while idle. */
    fun tapped()

    /** Held a moment ([HOLD_MS]) while idle: listens as for a tap, with what the phone's playing paused. */
    fun held()

    /** Held on, 3 s in all ([DICTIONARY_MS]): the card for adding a word is wanted, not that dictation. */
    fun heldLong()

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
    private val levels = LevelBars(context)
    private val done = icon(R.drawable.ic_check, R.string.dictation_done) { touches.done() }
    private val again = icon(R.drawable.ic_refresh, R.string.dictation_again) { touches.again() }
    private val working = ProgressBar(context).apply { indeterminateTintList = tint(LIVE) }
    private val words =
        TextView(context).apply {
            setTextColor(INK)
            textSize = 14f
            maxWidth = dp(200)
            setPadding(dp(16), dp(6), dp(8), dp(6))
        }

    init {
        gravity = Gravity.CENTER
        background =
            GradientDrawable().apply {
                cornerRadius = BUBBLE_DP / 2 * density
                setColor(BACK)
                setStroke(dp(1), EDGE)
            }
        minimumHeight = dp(BUBBLE_DP)
        val square = LayoutParams(dp(BUBBLE_DP), dp(BUBBLE_DP))
        addView(mic, square)
        addView(words, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
        addView(again, square)
        addView(drop, square)
        addView(levels, LayoutParams(dp(72), dp(BUBBLE_DP)))
        addView(working, LayoutParams(dp(BUBBLE_DP), dp(28)))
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

    /** Shows [state]; and while idle, [note] if there is one (a word was added), in the mic's place. */
    fun show(
        state: DictationState,
        note: String? = null,
    ) {
        // (`takeIf`: the note, or null unless idle.)
        val noted = note.takeIf { state == DictationState.Idle }
        val listening = state == DictationState.Listening
        mic.shown(state == DictationState.Idle && noted == null)
        drop.shown(listening || state is DictationState.Failed)
        levels.shown(listening)
        done.shown(listening)
        working.shown(state == DictationState.Working)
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
                    noted ?: ""
                }
            }
        words.text = text
        words.shown(text.isNotEmpty())
    }

    private fun View.shown(shown: Boolean) {
        visibility = if (shown) VISIBLE else GONE
    }

    /** Shows how loud the user is, 0 to 1. */
    fun loudness(loud: Float) = levels.show(loud)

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

    // The finger is still down 3 s on: a longer buzz, and the card.
    private val openDictionary =
        Runnable {
            performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
            touches.heldLong()
        }

    private fun stopWaiting() {
        removeCallbacks(startHold)
        removeCallbacks(openDictionary)
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = event.rawX
                downY = event.rawY
                dragging = false
                holding = false
                if (mic.visibility == VISIBLE) {
                    postDelayed(startHold, HOLD_MS)
                    postDelayed(openDictionary, DICTIONARY_MS)
                }
            }

            MotionEvent.ACTION_MOVE -> {
                if (!holding && !dragging && hypot(event.rawX - downX, event.rawY - downY) > slop) {
                    dragging = true
                    stopWaiting()
                }
                if (dragging) touches.dragged(event.rawX, event.rawY)
            }

            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                stopWaiting()
                when {
                    // Already listening: letting go changes nothing.
                    holding -> {}

                    dragging -> {
                        touches.dragEnded(event.rawX, event.rawY)
                    }

                    event.actionMasked == MotionEvent.ACTION_UP -> {
                        performClick()
                    }
                }
                holding = false
                dragging = false
            }
        }
        return true
    }

    // Taken off the screen mid-touch: nothing more comes of that touch.
    override fun onDetachedFromWindow() {
        stopWaiting()
        super.onDetachedFromWindow()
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

// The bars that grow with the user's voice, the middle ones tallest, each
// dancing by itself, or rippling a little while nobody speaks.
private class LevelBars(
    context: Context,
) : View(context) {
    private val paint =
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = LIVE
            strokeCap = Paint.Cap.ROUND
        }

    // The voice's level, and how high the bars stand, on their way to it.
    private var loud = 0f
    private var standing = 0f
    private val began = System.nanoTime()
    private var drawn = 0f

    fun show(loudness: Float) {
        loud = loudness
    }

    override fun onDraw(canvas: Canvas) {
        val seconds = (System.nanoTime() - began) / 1e9f
        standing = glide(standing, loud, seconds - drawn)
        drawn = seconds
        val step = width / (BARS + 1f)
        paint.strokeWidth = step / 2
        for (n in 0 until BARS) {
            val middle = 1 - abs(n - (BARS - 1) / 2f) / BARS
            val dancing = standing * 0.28f * middle * danceOf(n, seconds)
            val rippling = (1 - standing) * 0.035f * rippleOf(n, seconds)
            val half = height * (0.03f + dancing + rippling)
            val x = step * (n + 1)
            canvas.drawLine(x, height / 2f - half, x, height / 2f + half, paint)
        }
        // And again next frame. (Out of sight, Android doesn't draw it, so
        // it stops by itself.)
        postInvalidateOnAnimation()
    }

    private companion object {
        const val BARS = 7
    }
}
