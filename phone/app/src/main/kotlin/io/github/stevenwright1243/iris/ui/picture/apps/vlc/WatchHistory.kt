package io.github.stevenwright1243.iris.ui.picture.apps.vlc

import android.text.format.DateUtils
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.WatchedVideo
import io.github.stevenwright1243.iris.ui.picture.Folded
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

private val ROW_SHAPE = RoundedCornerShape(12.dp)

/**
 * The watch history (in VLC's menu), folded away under its heading (how
 * many while folded); a tap on a video plays it again in VLC ([onPlay],
 * with its file). [videos] is null until the PC app has said.
 */
@Composable
fun WatchHistory(
    videos: List<WatchedVideo>?,
    onPlay: (file: String) -> Unit,
) {
    val count = videos?.size ?: 0
    Folded(stringResource(R.string.watch_history), "($count)") {
        WatchedVideos(videos, count, onPlay)
    }
}

// The watch history's videos, newest first.
@Composable
private fun WatchedVideos(
    videos: List<WatchedVideo>?,
    count: Int,
    onPlay: (file: String) -> Unit,
) {
    if (count == 0) {
        Text(stringResource(R.string.watch_history_empty), style = MaterialTheme.typography.bodyMedium)
    }
    for (video in videos.orEmpty()) {
        FilledTonalButton(onClick = {
            onPlay(video.file)
        }, shape = ROW_SHAPE, modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.fillMaxWidth()) {
                Text(
                    video.name,
                    style = MaterialTheme.typography.titleSmall,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                whenWatched(video.watchedAt)?.let { Text(it.toString(), style = MaterialTheme.typography.bodySmall) }
            }
        }
    }
}

// "3 days ago" for an ISO time as the PC app writes it (JavaScript's
// toISOString, always in UTC); null if it doesn't read.
private fun whenWatched(iso: String): CharSequence? {
    val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    format.timeZone = TimeZone.getTimeZone("UTC")
    val time = runCatching { format.parse(iso)?.time }.getOrNull() ?: return null
    return DateUtils.getRelativeTimeSpanString(time, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS)
}
