package io.github.stevenwright1243.iris.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

// The picture's messages: the Kotlin side of the contract's `/picture`
// WebSocket (contract/README.md). They carry WebRTC's set-up between the
// phone app and the PC app's picture sender, the view asked for, and the
// viewer's clicks and keys; the picture and sound themselves go by WebRTC.

/**
 * The parts of the LG the picture can show: the whole LG or a quarter, each
 * starting at [left], [top] and [size] across and down, in fractions of the
 * LG.
 */
@Serializable
enum class View(
    val left: Double,
    val top: Double,
    val size: Double,
) {
    @SerialName("whole")
    Whole(0.0, 0.0, 1.0),

    @SerialName("q1")
    Q1(0.0, 0.0, 0.5),

    @SerialName("q2")
    Q2(0.5, 0.0, 0.5),

    @SerialName("q3")
    Q3(0.0, 0.5, 0.5),

    @SerialName("q4")
    Q4(0.5, 0.5, 0.5),
    ;

    /**
     * A point on the picture ([x], [y]: fractions of it, 0 to 1) as a
     * point on the whole LG.
     */
    fun onLg(
        x: Double,
        y: Double,
    ): Pair<Double, Double> = (left + x * size) to (top + y * size)
}

/** What the PC app sends on `/picture`. */
@Serializable
sealed interface PictureFromPc

/** What the phone app sends on `/picture`. */
@Serializable
sealed interface PictureFromPhone

/** The PC app's offer: what it will send (WebRTC's session description). */
@Serializable
@SerialName("offer")
data class PictureOffer(
    val sdp: String,
) : PictureFromPc

/** The phone app's answer to the offer: what it will take. */
@Serializable
@SerialName("answer")
data class PictureAnswer(
    val sdp: String,
) : PictureFromPhone

/**
 * An address one side can be reached at (WebRTC's ICE candidate), sent
 * either way; [sdpMid] and [sdpMLineIndex] say which media it's for.
 */
@Serializable
@SerialName("candidate")
data class PictureCandidate(
    val candidate: String,
    val sdpMid: String?,
    val sdpMLineIndex: Int?,
) : PictureFromPc,
    PictureFromPhone

/** The phone app asks for a view; the picture switches to it. */
@Serializable
@SerialName("view")
data class PictureViewRequest(
    val view: View,
) : PictureFromPhone

/** The mouse button a click uses: left for a tap, right for a long press. */
@Serializable
enum class MouseButton {
    @SerialName("left")
    Left,

    @SerialName("right")
    Right,
}

/**
 * A click on the LG at [x], [y]: fractions (0 to 1) of the whole LG from its
 * top left, worked out from the view shown.
 */
@Serializable
@SerialName("click")
data class PictureClick(
    val x: Double,
    val y: Double,
    val button: MouseButton,
) : PictureFromPhone

/** Text typed on the phone, for the program with keyboard focus on the PC. */
@Serializable
@SerialName("text")
data class PictureText(
    val text: String,
) : PictureFromPhone

/** The keys the phone app can press on the PC, beside typed text. */
@Serializable
enum class PictureKeyName {
    @SerialName("enter")
    Enter,

    @SerialName("backspace")
    Backspace,
}

/** A key pressed [times] times (1 to 200) on the PC. */
@Serializable
@SerialName("key")
data class PictureKey(
    val key: PictureKeyName,
    val times: Int,
) : PictureFromPhone

/**
 * What the PC app's encoder is doing, once a second while connected, for the
 * readout: its name, the size and rate sent, the time to encode a frame,
 * what's holding it back (`none`, `bandwidth`, `cpu` or `other`), and
 * whether the sound goes in stereo (`stereo`, `mono` or `none`).
 */
@Serializable
@SerialName("senderStats")
data class SenderStats(
    val encoder: String = "",
    val width: Int = 0,
    val height: Int = 0,
    val fps: Int = 0,
    val mbps: Double = 0.0,
    val encodeMs: Double = 0.0,
    val limitedBy: String = "",
    val sound: String = "",
) : PictureFromPc

/** Why the picture can't be sent (`pictureFailed`), in words for the user. */
@Serializable
@SerialName("error")
data class PictureError(
    val code: String,
    val message: String,
) : PictureFromPc

// As for the PC app's other messages: fields this version doesn't know are
// skipped, and an unknown value in a field with a default becomes it.
private val pictureJson =
    Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
    }

/** Reads one message from the PC app on `/picture`; throws if it isn't one. */
fun decodePictureFromPc(text: String): PictureFromPc = pictureJson.decodeFromString(PictureFromPc.serializer(), text)

/** The text of a message to the PC app on `/picture`. */
fun encodePictureFromPhone(message: PictureFromPhone): String =
    pictureJson.encodeToString(PictureFromPhone.serializer(), message)
