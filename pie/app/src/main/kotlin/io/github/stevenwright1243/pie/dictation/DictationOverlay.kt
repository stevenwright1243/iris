package io.github.stevenwright1243.pie.dictation

import android.Manifest
import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.pm.PackageManager
import android.graphics.PixelFormat
import android.os.Build
import android.view.Gravity
import android.view.WindowManager
import android.view.accessibility.AccessibilityNodeInfo
import androidx.annotation.RequiresApi
import androidx.core.content.ContextCompat
import io.github.stevenwright1243.pie.PieApp
import io.github.stevenwright1243.pie.data.BubblePlace
import io.github.stevenwright1243.pie.data.DictationAnswer
import io.github.stevenwright1243.pie.data.DictationFailed
import io.github.stevenwright1243.pie.data.PhoneLog
import io.github.stevenwright1243.pie.speech.pcmToFloats
import io.github.stevenwright1243.pie.text.HowToWrite
import io.github.stevenwright1243.pie.text.tidyDictation
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException

// The gap between the button and the edge of the screen, in dp.
private const val MARGIN_DP = 8

// The keyboard has come to rest once it's been seen in one place this long:
// its slide is seen about every 0.3 s.
private const val SETTLE_MS = 600L

/**
 * The dictation button floating over other apps, in Pie's accessibility
 * service: shown by the keyboard whenever one is up over a field one can
 * dictate into, while the user has dictation on (Pie's screen). The
 * service tells it where the keyboard is ([keyboardAt]) and when the field
 * changes ([fieldChanged]). All on the main thread.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
class DictationOverlay(
    private val service: AccessibilityService,
    /** Has the service look where the keyboard is now. */
    private val lookNow: () -> Unit,
) {
    private val app = service.applicationContext as PieApp
    private val scope = MainScope()
    private val screen = service.getSystemService(WindowManager::class.java)
    private val lock = service.getSystemService(KeyguardManager::class.java)
    private val density = service.resources.displayMetrics.density

    private fun px(dp: Int) = (dp * density).toInt()

    // Whether the mic is to leave out what the phone's playing (Pie's screen).
    // (`@Volatile`: the mic reads it on another thread.)
    @Volatile
    private var ignorePlaying = true
    private val mic = PhoneSpeechSource(service) { ignorePlaying }

    // For the bars: read at the first dictation (`by lazy`), and the user's
    // usual loudness, kept from one dictation to the next.
    private val voiceNumbers by lazy {
        service.assets.open("silero-vad.bin").use { VoiceSense.numbersOf(it.readBytes()) }
    }
    private val voiceLevel = VoiceLevel()
    private val dictation =
        Dictation(
            scope,
            { onPiece ->
                val allowed =
                    ContextCompat.checkSelfPermission(service, Manifest.permission.RECORD_AUDIO) ==
                        PackageManager.PERMISSION_GRANTED
                if (!allowed) throw IOException("Pie may not use the mic.")
                mic.record(onPiece)
            },
            warm = app.engine::warm,
            hear = ::hear,
            newEar = { voiceEar(VoiceSense(voiceNumbers), voiceLevel) },
            putIn = FieldTyper(service)::put,
        )

    // What the engine hears in a recording, tidied as the user likes it
    // (their words and style are read as they are now). Whatever goes wrong
    // is the user's to read on the button: the engine's own message.
    private suspend fun hear(recording: ByteArray): DictationAnswer =
        try {
            val heard = withContext(Dispatchers.Default) { app.engine.hear(pcmToFloats(recording)) }
            val how = HowToWrite(app.dictationSetting.words.first(), app.dictationSetting.style.first())
            tidyDictation(heard, how)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            PhoneLog.say("dictation", "engine failed: $failure")
            DictationFailed(failure.message ?: "Couldn't work out the words.")
        } catch (broken: LinkageError) {
            // The engine's native library wouldn't load (an Error, not an
            // Exception): said on the button rather than ending the service.
            PhoneLog.say("dictation", "no engine: $broken")
            DictationFailed("Pie's speech engine wouldn't start on this phone.")
        }

    private var on = false
    private var place = BubblePlace()

    // Where the keyboard is going to be, however it's sliding.
    private val keyboard = KeyboardSpot()

    // Waiting for the keyboard to come to rest.
    private var settling: Job? = null

    // The keyboard's top on the screen, in pixels, while one is up; and
    // where it last was, for a dictation that outlives it.
    private var keyboardTop: Int? = null
    private var lastTop: Int? = null

    // Dragged away by the user, until the keyboard next opens.
    private var away = false
    private var dragging = false
    private var bubble: DictationBubble? = null

    /** Whether it wants to know where the keyboard is. */
    val wanted get() = on

    init {
        scope.launch {
            app.dictationSetting.on.collect {
                on = it
                if (!on) dictation.cancel()
                lookNow()
                refresh()
            }
        }
        scope.launch { app.dictationSetting.ignorePlaying.collect { ignorePlaying = it } }
        scope.launch {
            app.dictationSetting.place.collect {
                place = it
                refresh()
            }
        }
        scope.launch {
            dictation.state.collect {
                PhoneLog.say("dictation", it.toString())
                refresh()
            }
        }
        scope.launch { dictation.loudness.collect { bubble?.loudness(it) } }
    }

    /** The keyboard's top is here on the screen, in pixels; null: none is up. */
    fun keyboardAt(top: Int?) {
        if (top == null) away = false
        val bounds = screenBounds()
        val news = keyboard.looked(top, bounds.height(), screenName(), field()?.packageName)
        if (news) {
            PhoneLog.say("dictation", "keyboard at $top, button over ${keyboard.top}, field ${field()?.inputType}")
            settling?.cancel()
            if (top != null) {
                settling =
                    scope.launch {
                        delay(SETTLE_MS)
                        // Another look first: anything new starts this again.
                        lookNow()
                        ensureActive()
                        keyboard.settled(screenName(), field()?.packageName)
                        shownOver()
                    }
            }
        }
        shownOver()
    }

    // The button over where the keyboard is, or is going to be.
    private fun shownOver() {
        keyboardTop = keyboard.top
        keyboardTop?.let { lastTop = it }
        refresh()
    }

    // The screen as it's held now: the keyboard's place differs sideways.
    private fun screenName() = screenBounds().let { "${it.width()}x${it.height()}" }

    /** The user has moved to another field. */
    fun fieldChanged() = refresh()

    /** The service is going. */
    fun close() {
        dictation.cancel()
        takeDown()
        scope.cancel()
    }

    private fun field() = service.inputMethod?.currentInputEditorInfo

    private fun refresh() {
        val offered = keyboardTop != null && !away && !lock.isKeyguardLocked && !secretField()
        if (!on || (dictation.state.value == DictationState.Idle && !offered)) {
            takeDown()
            return
        }
        val shown = bubble ?: DictationBubble(service, touches)
        shown.show(dictation.state.value)
        if (dragging) return
        val params = layoutFor(place)
        if (bubble != null) {
            // Only a real move: each is a change in the windows, which
            // brings this here again.
            val now = shown.layoutParams as WindowManager.LayoutParams
            if (now.gravity != params.gravity || now.x != params.x || now.y != params.y) {
                screen.updateViewLayout(shown, params)
            }
            return
        }
        try {
            screen.addView(shown, params)
            bubble = shown
        } catch (refused: WindowManager.BadTokenException) {
            // The service is on its way out.
            PhoneLog.say("dictation", "no button: $refused")
        }
    }

    private fun takeDown() {
        bubble?.let(screen::removeView)
        bubble = null
        dragging = false
    }

    // Whether the field in use is no place to dictate. Where Android hasn't
    // said what it is, whether it's a password is asked of the screen.
    private fun secretField(): Boolean {
        val known = field()
        return if (known != null) {
            notForDictation(known.inputType)
        } else {
            service.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.isPassword == true
        }
    }

    private fun screenBounds() = screen.currentWindowMetrics.bounds

    // At the edge it was left at, that far above the keyboard.
    private fun layoutFor(place: BubblePlace) =
        params().apply {
            val top = lastTop ?: (screenBounds().height() * 3 / 5)
            gravity = Gravity.TOP or if (place.left) Gravity.LEFT else Gravity.RIGHT
            x = px(MARGIN_DP)
            y =
                (top - px(place.aboveDp) - px(BUBBLE_DP))
                    .coerceIn(0, maxOf(0, screenBounds().height() - px(BUBBLE_DP)))
        }

    private fun params() =
        WindowManager
            .LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                // Only an accessibility service's windows; over the keyboard,
                // and needing no permission of their own.
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                // Never takes the keyboard's focus from the field.
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT,
            ).apply {
                // Placed on the whole screen, under the status bar too, as
                // the keyboard's place is given.
                fitInsetsTypes = 0
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
            }

    private val touches =
        object : BubbleTouches {
            override fun tapped() = dictation.start(held = false)

            override fun held() = dictation.start(held = true)

            override fun letGo() = dictation.finish()

            override fun done() = dictation.finish()

            override fun dropped() = dictation.cancel()

            override fun again() = dictation.retry()

            override fun dragged(
                x: Float,
                y: Float,
            ) {
                val shown = bubble ?: return
                dragging = true
                screen.updateViewLayout(
                    shown,
                    params().apply {
                        gravity = Gravity.TOP or Gravity.LEFT
                        this.x = (x - shown.width / 2).toInt()
                        this.y = (y - shown.height / 2).toInt()
                    },
                )
            }

            override fun dragEnded(
                x: Float,
                y: Float,
            ) {
                dragging = false
                val top = keyboardTop
                if (top != null && y > top) {
                    // Onto the keyboard: out of the way until it next opens.
                    away = true
                    refresh()
                    return
                }
                val above = ((lastTop ?: 0) - y) / density - BUBBLE_DP / 2
                place = BubblePlace(left = x < screenBounds().width() / 2, aboveDp = above.toInt().coerceAtLeast(0))
                refresh()
                scope.launch { app.dictationSetting.savePlace(place) }
            }
        }
}
