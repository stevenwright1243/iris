package io.github.stevenwright1243.iris.ui.picture.apps.crunchyroll

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.CrunchyrollState
import io.github.stevenwright1243.iris.data.PictureAskCrunchyroll
import io.github.stevenwright1243.iris.data.PictureCrunchyroll
import io.github.stevenwright1243.iris.data.PictureCrunchyrollTrack
import io.github.stevenwright1243.iris.data.PictureFromPc
import io.github.stevenwright1243.iris.data.PictureFromPhone
import io.github.stevenwright1243.iris.data.TrackKind
import io.github.stevenwright1243.iris.ui.picture.Language
import io.github.stevenwright1243.iris.ui.picture.Languages
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Crunchyroll's dubs and subtitles, as the PC app last said (the user's ask,
 * 2026-12-10), for Chrome's menu and theater's media buttons. [send] is the
 * picture session's way to the PC app.
 */
class CrunchyrollMenuState(
    private val send: (PictureFromPhone) -> Unit,
) {
    private val mutableState = MutableStateFlow<PictureCrunchyroll?>(null)
    val state: StateFlow<PictureCrunchyroll?> = mutableState.asStateFlow()

    /** Asks again, forgetting what it said (null until it answers): the episode may have changed since. */
    fun ask() {
        mutableState.value = null
        send(PictureAskCrunchyroll)
    }

    fun pick(
        kind: TrackKind,
        name: String,
    ) = send(PictureCrunchyrollTrack(kind, name))

    /** Takes the PC app's message if it is Crunchyroll's; the session routes only those here. */
    fun accept(message: PictureFromPc) {
        if (message is PictureCrunchyroll) mutableState.value = message
    }

    /** Crunchyroll's dubs and subtitles, from what the PC app [said] of them (null: not yet). */
    fun languages(said: PictureCrunchyroll?): Languages {
        val languagesOf = { kind: TrackKind ->
            val tracks = if (kind == TrackKind.Audio) said?.audio else said?.subtitles
            tracks.orEmpty().map { Language(it.name, it.playing) { pick(kind, it.name) } }
        }
        return Languages(
            none =
                when (said?.state) {
                    null -> R.string.asking_the_pc
                    CrunchyrollState.NoPlayer -> R.string.crunchyroll_no_player
                    CrunchyrollState.Open -> null
                },
            subtitles = languagesOf(TrackKind.Subtitles),
            audio = languagesOf(TrackKind.Audio),
            ask = this::ask,
        )
    }
}

/** The languages of what it says now (collected, so they follow it), for the menu or the buttons showing them. */
@Composable
fun CrunchyrollMenuState.collectLanguages(): Languages {
    val said by state.collectAsStateWithLifecycle()
    return languages(said)
}
