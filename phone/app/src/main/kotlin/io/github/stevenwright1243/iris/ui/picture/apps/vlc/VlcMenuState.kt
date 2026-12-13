package io.github.stevenwright1243.iris.ui.picture.apps.vlc

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.PictureAskLibrary
import io.github.stevenwright1243.iris.data.PictureAskTitle
import io.github.stevenwright1243.iris.data.PictureAskVlc
import io.github.stevenwright1243.iris.data.PictureFromPc
import io.github.stevenwright1243.iris.data.PictureFromPhone
import io.github.stevenwright1243.iris.data.PicturePlayFromLibrary
import io.github.stevenwright1243.iris.data.PicturePlayWatched
import io.github.stevenwright1243.iris.data.PictureTitleVideos
import io.github.stevenwright1243.iris.data.PictureVideoLibrary
import io.github.stevenwright1243.iris.data.PictureVlc
import io.github.stevenwright1243.iris.data.PictureVlcButton
import io.github.stevenwright1243.iris.data.PictureVlcTrack
import io.github.stevenwright1243.iris.data.PictureVlcVolume
import io.github.stevenwright1243.iris.data.PictureWatchHistory
import io.github.stevenwright1243.iris.data.TrackKind
import io.github.stevenwright1243.iris.data.VlcButton
import io.github.stevenwright1243.iris.data.VlcStateName
import io.github.stevenwright1243.iris.data.WatchedVideo
import io.github.stevenwright1243.iris.ui.picture.Language
import io.github.stevenwright1243.iris.ui.picture.Languages
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The VLC panel's state, as the PC app last said it (null until it has):
 * VLC's own, the video library, a title's videos and the watch history; and
 * what the panel asks of the PC. [send] is the picture session's way to the
 * PC app.
 */
class VlcMenuState(
    private val send: (PictureFromPhone) -> Unit,
) {
    private val mutableState = MutableStateFlow<PictureVlc?>(null)
    val state: StateFlow<PictureVlc?> = mutableState.asStateFlow()
    private val mutableLibrary = MutableStateFlow<PictureVideoLibrary?>(null)
    val library: StateFlow<PictureVideoLibrary?> = mutableLibrary.asStateFlow()
    private val mutableTitleVideos = MutableStateFlow<PictureTitleVideos?>(null)
    val titleVideos: StateFlow<PictureTitleVideos?> = mutableTitleVideos.asStateFlow()
    private val mutableWatchHistory = MutableStateFlow<List<WatchedVideo>?>(null)
    val watchHistory: StateFlow<List<WatchedVideo>?> = mutableWatchHistory.asStateFlow()

    fun ask() = send(PictureAskVlc)

    fun button(button: VlcButton) = send(PictureVlcButton(button))

    fun track(
        kind: TrackKind,
        id: Int,
    ) = send(PictureVlcTrack(kind, id))

    fun askLibrary() = send(PictureAskLibrary)

    fun askTitle(path: String) {
        mutableTitleVideos.value = null
        send(PictureAskTitle(path))
    }

    fun playFromLibrary(file: String) = send(PicturePlayFromLibrary(file))

    /** Plays a video from the watch history again. */
    fun playWatched(file: String) = send(PicturePlayWatched(file))

    /** Takes the PC app's message if it is one of the VLC panel's; the session routes only those here. */
    fun accept(message: PictureFromPc) {
        when (message) {
            is PictureVlc -> {
                mutableState.value = message
            }

            is PictureVlcVolume -> {
                mutableState.value = mutableState.value?.copy(volume = message.volume)
            }

            is PictureVideoLibrary -> {
                mutableLibrary.value = message
            }

            is PictureTitleVideos -> {
                mutableTitleVideos.value = message
            }

            is PictureWatchHistory -> {
                mutableWatchHistory.value = message.videos
            }

            else -> {}
        }
    }

    /** VLC's audio tracks and subtitles, trimmed as the VLC panel's, from what it [said] (null: not yet). */
    fun languages(said: PictureVlc?): Languages {
        val languagesOf = { kind: TrackKind ->
            val tracks = if (kind == TrackKind.Audio) said?.audio else said?.subtitles
            val shown = tracks.orEmpty().worthShowing()
            tracks.orEmpty().map { Language(it.name, it.playing, it !in shown) { track(kind, it.id) } }
        }
        return Languages(
            none =
                when (said?.state) {
                    null -> R.string.asking_the_pc
                    VlcStateName.NoVlc -> R.string.vlc_not_running
                    VlcStateName.NothingOpen -> R.string.vlc_nothing_open
                    VlcStateName.Open -> null
                },
            subtitles = languagesOf(TrackKind.Subtitles),
            audio = languagesOf(TrackKind.Audio),
            ask = this::ask,
        )
    }
}

/** VLC's languages as it says now (collected, so they follow it), for theater's buttons. */
@Composable
fun VlcMenuState.collectLanguages(): Languages {
    val said by state.collectAsStateWithLifecycle()
    return languages(said)
}
