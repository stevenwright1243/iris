package io.github.stevenwright1243.iris.dictation

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.os.Build
import android.text.InputType
import android.view.Gravity
import android.view.KeyEvent
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.RequiresApi
import androidx.annotation.StringRes
import androidx.core.widget.doAfterTextChanged
import io.github.stevenwright1243.iris.R

// The card's own colours, beside the button's: its back (the button's, but
// solid: an app's words showing through the boxes got in the way of what's
// typed there), a field's faint fill, the ink of its labels and hints, an
// error's red, and Add's ink and its look while there's nothing to add.
private const val CARD = 0xFF2B2540.toInt()
private const val FIELD = 0x0FFFFFFF
private const val LABEL = 0xCCF3EEFF.toInt()
private const val HINT = 0x73F3EEFF
private const val WRONG = 0xFFFFB4AB.toInt()
private const val ON_LIVE = 0xFF2B2540.toInt()
private const val LIVE_OFF = 0x40C3ADFF
private const val INK_OFF = 0x80F3EEFF.toInt()

/** What the user does with the card. */
interface CardTouches {
    /** Add pressed: the word as they write it, and what dictation writes in its place (null: nothing given). */
    fun add(
        word: String,
        heard: String?,
    )

    /** Cancel, or Back. */
    fun cancel()
}

/**
 * The card the dictation button opens when held 3 seconds: two boxes to
 * type in, for a word and what dictation writes in its place, and Add. In
 * the button's colours. Plain Android views, as the button is
 * ([DictationBubble] says why).
 */
@SuppressLint("ViewConstructor")
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
class DictionaryCard(
    context: Context,
    private val touches: CardTouches,
) : LinearLayout(context) {
    private val density = resources.displayMetrics.density

    private fun dp(size: Int) = (size * density).toInt()

    private val word = field(R.string.dictionary_word_hint, EditorInfo.IME_ACTION_NEXT)
    private val heard = field(R.string.dictionary_heard_hint, EditorInfo.IME_ACTION_DONE)
    private val problem =
        TextView(context).apply {
            setTextColor(WRONG)
            textSize = 13f
            maxLines = 3
            visibility = GONE
        }
    private val add =
        button(R.string.add) { pressAdd() }.apply {
            background =
                StateListDrawable().apply {
                    // A list of looks by state: the first that fits is drawn.
                    addState(intArrayOf(android.R.attr.state_enabled), rounded(dp(20), LIVE))
                    addState(intArrayOf(), rounded(dp(20), LIVE_OFF))
                }
            setTextColor(
                ColorStateList(
                    arrayOf(intArrayOf(android.R.attr.state_enabled), intArrayOf()),
                    intArrayOf(ON_LIVE, INK_OFF),
                ),
            )
        }

    // Waiting on the PC's answer.
    private var busy = false

    init {
        orientation = VERTICAL
        background = rounded(dp(BUBBLE_DP / 2), CARD, EDGE)
        setPadding(dp(14), dp(14), dp(14), dp(12))
        val wide = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
        addView(
            TextView(context).apply {
                setText(R.string.dictionary_title)
                setTextColor(INK)
                textSize = 15f
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                setPadding(dp(4), 0, dp(4), dp(10))
            },
            wide,
        )
        addView(label(R.string.dictionary_word), wide)
        addView(word, LayoutParams(LayoutParams.MATCH_PARENT, dp(44)).apply { bottomMargin = dp(10) })
        addView(label(R.string.dictionary_heard), wide)
        addView(heard, LayoutParams(LayoutParams.MATCH_PARENT, dp(44)).apply { bottomMargin = dp(10) })
        addView(problem, LayoutParams(wide).apply { setMargins(dp(4), 0, dp(4), dp(10)) })
        addView(
            LinearLayout(context).apply {
                gravity = Gravity.END or Gravity.CENTER_VERTICAL
                addView(button(R.string.cancel) { touches.cancel() })
                addView(add, LayoutParams(LayoutParams.WRAP_CONTENT, dp(40)).apply { marginStart = dp(6) })
            },
            wide,
        )
        // Add only with a word to add.
        word.doAfterTextChanged { enable() }
        heard.setOnEditorActionListener { _, action, _ ->
            if (action == EditorInfo.IME_ACTION_DONE) pressAdd()
            true
        }
        enable()
    }

    // A filled shape with round corners, and an edge if [edge] is given.
    private fun rounded(
        radius: Int,
        fill: Int,
        edge: Int? = null,
        edgeDp: Int = 1,
    ) = GradientDrawable().apply {
        cornerRadius = radius.toFloat()
        setColor(fill)
        if (edge != null) setStroke(dp(edgeDp), edge)
    }

    private fun label(
        @StringRes text: Int,
    ) = TextView(context).apply {
        setText(text)
        setTextColor(LABEL)
        textSize = 12f
        setPadding(dp(4), 0, dp(4), dp(4))
    }

    // One box to type in: a single line, written just as typed (a name is
    // no word the keyboard knows, so it isn't to correct it).
    private fun field(
        @StringRes hint: Int,
        action: Int,
    ) = EditText(context).apply {
        background =
            StateListDrawable().apply {
                addState(intArrayOf(android.R.attr.state_focused), rounded(dp(12), FIELD, LIVE, edgeDp = 2))
                addState(intArrayOf(), rounded(dp(12), FIELD, EDGE))
            }
        setPadding(dp(12), 0, dp(12), 0)
        gravity = Gravity.CENTER_VERTICAL
        setTextColor(INK)
        setHintTextColor(HINT)
        setHint(hint)
        textSize = 16f
        isSingleLine = true
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        imeOptions = action
        highlightColor = LIVE_OFF
        textCursorDrawable =
            GradientDrawable().apply {
                setColor(LIVE)
                setSize(dp(2), 0)
            }
    }

    // A button of words; [onTap] is what it does.
    private fun button(
        @StringRes text: Int,
        onTap: () -> Unit,
    ) = TextView(context).apply {
        setText(text)
        setTextColor(INK)
        textSize = 14f
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        gravity = Gravity.CENTER
        minimumHeight = dp(40)
        setPadding(dp(18), 0, dp(18), 0)
        setOnClickListener { onTap() }
    }

    private fun enable() {
        add.isEnabled = !busy && word.text.isNotBlank()
    }

    private fun pressAdd() {
        if (!add.isEnabled) return
        touches.add(
            word.text.toString().trim(),
            heard.text
                .toString()
                .trim()
                .ifEmpty { null },
        )
    }

    /** Sent to the PC: Add waits for its answer. */
    fun sending() {
        busy = true
        problem.visibility = GONE
        enable()
    }

    /** It wasn't added: [why], in words for the user. What's typed stays, to try again. */
    fun failed(why: String) {
        busy = false
        problem.text = context.getString(R.string.dictionary_not_added, why)
        problem.visibility = VISIBLE
        add.setText(R.string.dictation_again)
        enable()
    }

    // The keyboard comes to the first box as soon as the card has the
    // screen's attention.
    override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
        super.onWindowFocusChanged(hasWindowFocus)
        if (!hasWindowFocus) return
        val box = if (heard.hasFocus()) heard else word
        box.requestFocus()
        context.getSystemService(InputMethodManager::class.java).showSoftInput(box, 0)
    }

    // Back closes the card (the keyboard takes a first Back for itself).
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_BACK) {
            if (event.action == KeyEvent.ACTION_UP) touches.cancel()
            return true
        }
        return super.dispatchKeyEvent(event)
    }
}
