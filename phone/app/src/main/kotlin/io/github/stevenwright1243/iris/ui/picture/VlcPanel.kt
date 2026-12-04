package io.github.stevenwright1243.iris.ui.picture

import android.text.format.DateUtils
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.PictureTitleVideos
import io.github.stevenwright1243.iris.data.PictureVideoLibrary
import io.github.stevenwright1243.iris.data.PictureVlc
import io.github.stevenwright1243.iris.data.VlcButton
import io.github.stevenwright1243.iris.data.VlcStateName
import io.github.stevenwright1243.iris.data.VlcTrack
import io.github.stevenwright1243.iris.data.VlcTrackKind
import io.github.stevenwright1243.iris.data.WatchedVideo
import kotlinx.coroutines.delay
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

// Hermit Purple's VLC panel, opened by the keys bar's VLC button in the
// controls' place: playing (back and forward 5 s, play/pause), the volume,
// VLC's Open shortcuts, Close VLC (two taps), previous and next video and
// chapter, the open video's audio and subtitle tracks (English and
// Japanese ones, Disable and the one playing, with Show all), the watch
// history, and the video library (the torrents folder's titles, up next, a
// title's videos).

private val SHAPE = RoundedCornerShape(10.dp)
private val GAP = 6.dp

/** What the VLC panel does on the PC. */
interface VlcPanelActions {
    fun askVlc()

    fun vlcButton(button: VlcButton)

    fun vlcTrack(
        kind: VlcTrackKind,
        id: Int,
    )

    fun askLibrary()

    fun askTitle(path: String)

    fun playFromLibrary(file: String)

    /** Plays a video from the watch history again. */
    fun playWatched(file: String)
}

/**
 * The VLC panel; VLC is asked for its state as it opens (and the PC app
 * sends the [watchHistory] with it, null until then).
 */
@Composable
fun VlcPanel(
    vlc: PictureVlc?,
    library: PictureVideoLibrary?,
    titleVideos: PictureTitleVideos?,
    watchHistory: List<WatchedVideo>?,
    actions: VlcPanelActions,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var showLibrary by rememberSaveable { mutableStateOf(false) }
    // Asked again a moment after a video starts from the library, so its
    // tracks show (`played` counts them, to start the wait afresh).
    var played by rememberSaveable { mutableIntStateOf(0) }
    LaunchedEffect(played) {
        if (played > 0) delay(1500)
        actions.askVlc()
    }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(GAP)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            MenuTitle(AppMenu.Vlc, stringResource(R.string.vlc), Modifier.weight(1f))
            if (!showLibrary) {
                OutlinedButton(onClick = {
                    actions.askLibrary()
                    showLibrary = true
                }) { Text(stringResource(R.string.vlc_videos)) }
            }
            OutlinedButton(onClick = onClose) { Text(stringResource(R.string.close)) }
        }
        if (showLibrary) {
            VideoLibrary(library, titleVideos, actions, onBack = { showLibrary = false }) {
                showLibrary = false
                played++
            }
        } else {
            Controls(vlc, actions)
            // The videos last played in VLC, folded away under the controls
            // (back here from the quadrants' panel, the user's ask,
            // 2026-12-04). Playing one asks VLC again, for its tracks.
            WatchHistory(watchHistory) { file ->
                actions.playWatched(file)
                played++
            }
        }
    }
}

@Composable
private fun Controls(
    vlc: PictureVlc?,
    actions: VlcPanelActions,
) {
    // Close VLC asks twice, like Hermit Purple's Quit: the first tap arms it.
    var closeArmed by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(closeArmed) {
        if (closeArmed) {
            delay(3000)
            closeArmed = false
        }
    }
    val tap = { button: VlcButton -> actions.vlcButton(button) }
    Row(horizontalArrangement = Arrangement.spacedBy(GAP)) {
        Pad(stringResource(R.string.vlc_back_5)) { tap(VlcButton.Back5) }
        Pad(stringResource(R.string.vlc_play_pause), weight = 2f) { tap(VlcButton.PlayPause) }
        Pad(stringResource(R.string.vlc_forward_5)) { tap(VlcButton.Forward5) }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(GAP), verticalAlignment = Alignment.CenterVertically) {
        Pad(stringResource(R.string.vlc_volume_down)) { tap(VlcButton.VolumeDown) }
        Text(
            vlc?.volume?.let { "$it%" } ?: "–",
            Modifier.weight(1f),
            style = MaterialTheme.typography.titleMedium,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        )
        Pad(stringResource(R.string.vlc_volume_up)) { tap(VlcButton.VolumeUp) }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(GAP)) {
        Pad(stringResource(R.string.vlc_open_file)) { tap(VlcButton.OpenFile) }
        Pad(stringResource(R.string.vlc_open_files)) { tap(VlcButton.OpenFiles) }
        Pad(stringResource(R.string.vlc_enqueue)) { tap(VlcButton.Enqueue) }
        Pad(
            stringResource(if (closeArmed) R.string.vlc_close_again else R.string.vlc_close),
            lit = closeArmed,
        ) {
            if (closeArmed) {
                closeArmed = false
                tap(VlcButton.Close)
            } else {
                closeArmed = true
            }
        }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(GAP)) {
        Pad(stringResource(R.string.vlc_previous_video)) { tap(VlcButton.PreviousVideo) }
        Pad(stringResource(R.string.vlc_previous_chapter)) { tap(VlcButton.PreviousChapter) }
        Pad(stringResource(R.string.vlc_next_chapter)) { tap(VlcButton.NextChapter) }
        Pad(stringResource(R.string.vlc_next_video)) { tap(VlcButton.NextVideo) }
    }
    when (vlc?.state) {
        null -> {
            Text(stringResource(R.string.asking_the_pc), style = MaterialTheme.typography.bodyMedium)
        }

        VlcStateName.NoVlc -> {
            Text(stringResource(R.string.vlc_not_running), style = MaterialTheme.typography.bodyMedium)
        }

        VlcStateName.NothingOpen -> {
            Text(stringResource(R.string.vlc_nothing_open), style = MaterialTheme.typography.bodyMedium)
        }

        VlcStateName.Open -> {
            Text(vlc.file, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Tracks(stringResource(R.string.vlc_audio), vlc.audio) { actions.vlcTrack(VlcTrackKind.Audio, it) }
            Tracks(
                stringResource(R.string.vlc_subtitles),
                vlc.subtitles,
            ) { actions.vlcTrack(VlcTrackKind.Subtitles, it) }
        }
    }
}

// English or Japanese, by name or language code, as a word of its own (so
// "en" doesn't match inside "Opening"): Hermit Purple's trim, the user's pick.
// A video file, by its extension (the PC app's list).
private val VIDEO = Regex("""\.(mkv|mp4|m4v|avi|webm|mov|wmv|flv|mpe?g|m2ts|ogv)$""", RegexOption.IGNORE_CASE)

private val WANTED = Regex("""\b(english|eng|en|japanese|jpn|ja|jp)\b|日本語""", RegexOption.IGNORE_CASE)

// A track list, trimmed to Disable, the one playing and English or Japanese
// ones, with Show all for the rest; the one playing lit. A tap picks one.
@Composable
private fun Tracks(
    heading: String,
    tracks: List<VlcTrack>,
    onPick: (Int) -> Unit,
) {
    var all by rememberSaveable(heading) { mutableStateOf(false) }
    val shown = if (all) tracks else tracks.filter { it.id == -1 || it.playing || WANTED.containsMatchIn(it.name) }
    Text(heading, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
    for (track in shown) {
        val colors = if (track.playing) ButtonDefaults.buttonColors() else ButtonDefaults.filledTonalButtonColors()
        Button(onClick = { onPick(track.id) }, colors = colors, shape = SHAPE, modifier = Modifier.fillMaxWidth()) {
            Text(track.name, Modifier.fillMaxWidth(), maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
    val hidden = tracks.size - shown.size
    if (hidden > 0) {
        OutlinedButton(onClick = { all = true }) { Text(stringResource(R.string.vlc_show_all, hidden)) }
    }
}

// The video library: the titles (newest first, or A to Z), up next on top;
// a title's videos grouped by subfolder, watched ones ticked and dimmed.
@Composable
private fun VideoLibrary(
    library: PictureVideoLibrary?,
    titleVideos: PictureTitleVideos?,
    actions: VlcPanelActions,
    onBack: () -> Unit,
    onPlayed: () -> Unit,
) {
    var title by rememberSaveable { mutableStateOf<String?>(null) }
    var byName by rememberSaveable { mutableStateOf(false) }
    val play = { file: String ->
        actions.playFromLibrary(file)
        title = null
        onPlayed()
    }
    val open = title
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(onClick = {
            if (open !=
                null
            ) {
                title = null
            } else {
                onBack()
            }
        }) { Text(stringResource(R.string.back)) }
        Text(
            if (open !=
                null
            ) {
                library
                    ?.titles
                    ?.firstOrNull { it.path == open }
                    ?.name
                    .orEmpty()
            } else {
                stringResource(R.string.vlc_videos)
            },
            Modifier.weight(1f),
            style = MaterialTheme.typography.titleMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (open == null) {
            OutlinedButton(onClick = { byName = !byName }) {
                Text(stringResource(if (byName) R.string.vlc_newest_first else R.string.vlc_a_to_z))
            }
        }
    }
    when {
        library == null -> {
            Text(stringResource(R.string.asking_the_pc), style = MaterialTheme.typography.bodyMedium)
        }

        !library.found -> {
            Text(stringResource(R.string.vlc_no_folder, library.folder), style = MaterialTheme.typography.bodyMedium)
        }

        open != null -> {
            TitleVideos(titleVideos?.takeIf { it.path == open }, play)
        }

        else -> {
            library.upNext?.let { next ->
                Button(onClick = { play(next.file) }, shape = SHAPE, modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.fillMaxWidth()) {
                        Text(
                            stringResource(R.string.vlc_up_next, next.name),
                            style = MaterialTheme.typography.titleSmall,
                        )
                        Text(next.title, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            val titles =
                if (byName) {
                    library.titles.sortedBy {
                        it.name.lowercase()
                    }
                } else {
                    library.titles.sortedByDescending { it.addedAt }
                }
            for (each in titles) {
                FilledTonalButton(
                    onClick = {
                        // A film (a video straight in the folder) plays straight away.
                        if (VIDEO.containsMatchIn(each.path)) {
                            play(each.path)
                        } else {
                            title = each.path
                            actions.askTitle(each.path)
                        }
                    },
                    shape = SHAPE,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.fillMaxWidth()) {
                        Text(
                            each.name,
                            style = MaterialTheme.typography.titleSmall,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val count =
                            if (each.videos == 1) {
                                stringResource(R.string.vlc_one_video)
                            } else {
                                pluralStringResource(R.plurals.vlc_videos_count, each.videos, each.videos)
                            }
                        val added = addedAgo(each.addedAt)
                        Text(
                            if (added !=
                                null
                            ) {
                                "$count · $added"
                            } else {
                                count
                            },
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                }
            }
        }
    }
}

// A title's videos, each subfolder a heading; a tap plays one.
@Composable
private fun TitleVideos(
    videos: PictureTitleVideos?,
    onPlay: (String) -> Unit,
) {
    if (videos == null) {
        Text(stringResource(R.string.asking_the_pc), style = MaterialTheme.typography.bodyMedium)
        return
    }
    var group: String? = null
    for (video in videos.videos) {
        if (video.group != group) {
            group = video.group
            if (video.group.isNotEmpty()) {
                Text(video.group, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            }
        }
        FilledTonalButton(
            onClick = { onPlay(video.file) },
            shape = SHAPE,
            modifier = Modifier.fillMaxWidth().height(44.dp).alpha(if (video.watched) 0.6f else 1f),
        ) {
            Text(
                (if (video.watched) "✓ " else "") + video.name,
                Modifier.fillMaxWidth(),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

// A pad button: its words, lit while [lit].
@Composable
private fun androidx.compose.foundation.layout.RowScope.Pad(
    words: String,
    weight: Float = 1f,
    lit: Boolean = false,
    onClick: () -> Unit,
) {
    val colors = if (lit) ButtonDefaults.buttonColors() else ButtonDefaults.filledTonalButtonColors()
    Button(
        onClick = onClick,
        colors = colors,
        shape = SHAPE,
        contentPadding = PaddingValues(4.dp),
        modifier = Modifier.weight(weight).height(48.dp),
    ) {
        Text(
            words,
            style = MaterialTheme.typography.labelLarge,
            maxLines = 2,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        )
    }
}

// "3 days ago" for an ISO time as the PC app writes it (always UTC).
private fun addedAgo(iso: String): CharSequence? {
    val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    format.timeZone = TimeZone.getTimeZone("UTC")
    val time = runCatching { format.parse(iso)?.time }.getOrNull() ?: return null
    return DateUtils.getRelativeTimeSpanString(time, System.currentTimeMillis(), DateUtils.DAY_IN_MILLIS)
}
