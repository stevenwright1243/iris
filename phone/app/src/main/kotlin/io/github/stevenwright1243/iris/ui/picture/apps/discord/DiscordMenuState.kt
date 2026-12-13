package io.github.stevenwright1243.iris.ui.picture.apps.discord

import io.github.stevenwright1243.iris.data.DiscordAction
import io.github.stevenwright1243.iris.data.DiscordStreamsAction
import io.github.stevenwright1243.iris.data.PictureAskDiscord
import io.github.stevenwright1243.iris.data.PictureAskDiscordCall
import io.github.stevenwright1243.iris.data.PictureAskDiscordServers
import io.github.stevenwright1243.iris.data.PictureAskDiscordStreams
import io.github.stevenwright1243.iris.data.PictureDiscord
import io.github.stevenwright1243.iris.data.PictureDiscordCall
import io.github.stevenwright1243.iris.data.PictureDiscordJoin
import io.github.stevenwright1243.iris.data.PictureDiscordServers
import io.github.stevenwright1243.iris.data.PictureDiscordStreams
import io.github.stevenwright1243.iris.data.PictureDiscordStreamsDo
import io.github.stevenwright1243.iris.data.PictureDiscordVoice
import io.github.stevenwright1243.iris.data.PictureFromPc
import io.github.stevenwright1243.iris.data.PictureFromPhone
import io.github.stevenwright1243.iris.data.PictureSetDiscordPerson
import io.github.stevenwright1243.iris.data.PictureSetDiscordStream
import io.github.stevenwright1243.iris.data.View
import io.github.stevenwright1243.iris.ui.picture.apps.ViewControl
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Discord's menu state, as the PC app last said it (null until it has): its
 * voice (muted, deafened), the call's people, the streams in it, and the
 * voice channels of the last servers joined; and what the menu asks of the
 * PC. [send] is the picture session's way to the PC app; [viewControl] is its
 * view, which watching streams changes.
 */
class DiscordMenuState(
    private val send: (PictureFromPhone) -> Unit,
    private val viewControl: ViewControl,
) {
    private val mutableVoice = MutableStateFlow<PictureDiscordVoice?>(null)
    val voice: StateFlow<PictureDiscordVoice?> = mutableVoice.asStateFlow()
    private val mutableCall = MutableStateFlow<PictureDiscordCall?>(null)
    val call: StateFlow<PictureDiscordCall?> = mutableCall.asStateFlow()
    private val mutableStreams = MutableStateFlow<PictureDiscordStreams?>(null)
    val streams: StateFlow<PictureDiscordStreams?> = mutableStreams.asStateFlow()
    private val mutableServers = MutableStateFlow<PictureDiscordServers?>(null)
    val servers: StateFlow<PictureDiscordServers?> = mutableServers.asStateFlow()

    fun ask() = send(PictureAskDiscord)

    fun act(action: DiscordAction) = send(PictureDiscord(action))

    /** Asks for the people in Discord's call; with [approve], Discord asks the user to let Iris in first. */
    fun askCall(approve: Boolean = false) = send(PictureAskDiscordCall(approve))

    /** Sets one person's volume (Discord's percent) or mute, as the PC hears them. */
    fun setPerson(
        id: String,
        volume: Int? = null,
        muted: Boolean? = null,
    ) = send(PictureSetDiscordPerson(id, volume, muted))

    /** Asks for the streams in Discord's call; with [show], Discord opens the call's page first if it shows another. */
    fun askStreams(show: Boolean = false) = send(PictureAskDiscordStreams(show))

    // What showed before a stream was watched: the bounds and the view.
    private var beforeStreams: Pair<View, View>? = null

    /**
     * Watches just the streams [ids], or closes them, back to the call's
     * page. Streams watched fill the LG, so the whole of it shows; closing
     * the last one brings back what showed before.
     */
    fun actOnStreams(
        action: DiscordStreamsAction,
        ids: List<String>,
    ) {
        when (action) {
            DiscordStreamsAction.Watch -> {
                // `?:`: only if nothing is kept from an earlier one.
                beforeStreams = beforeStreams ?: (viewControl.currentBounds to viewControl.currentView)
                viewControl.show(View.WHOLE, View.WHOLE)
            }

            DiscordStreamsAction.Close -> {
                val others =
                    streams.value
                        ?.streams
                        .orEmpty()
                        .any { it.watching && it.id !in ids }
                if (!others) {
                    beforeStreams?.let { (bounds, view) -> viewControl.show(bounds, view) }
                    beforeStreams = null
                }
            }
        }
        send(PictureDiscordStreamsDo(action, ids))
    }

    /** Sets a watched stream's volume (Discord's percent). */
    fun setStream(
        id: String,
        volume: Int,
    ) = send(PictureSetDiscordStream(id, volume))

    /** Asks for the voice channels of the servers joined most recently. */
    fun askServers() = send(PictureAskDiscordServers)

    /** Joins one of them, by the link the PC app listed. */
    fun join(link: String) = send(PictureDiscordJoin(link))

    /** Takes the PC app's message if it is Discord's menu's; the session routes only those here. */
    fun accept(message: PictureFromPc) {
        when (message) {
            is PictureDiscordVoice -> {
                mutableVoice.value = message
            }

            is PictureDiscordCall -> {
                mutableCall.value = message
            }

            is PictureDiscordStreams -> {
                mutableStreams.value = message
            }

            is PictureDiscordServers -> {
                mutableServers.value = message
            }

            else -> {}
        }
    }
}
