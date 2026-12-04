package io.github.stevenwright1243.iris.ui.projects

import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.ui.theme.IrisTheme

// Hermit Purple's row, under T3 Code's: the way to the Picture page, which
// shows and drives the PC's screen (the page took over from the old Hermit
// Purple app, and now has its name). The camera and the thorns are cut from
// the user's mockup. A tap opens the page while the PC is in reach.

// The band's colour: the mockup's dark slate purple.
private val HERMIT_PURPLE_BAND = Color(0xFF1D172C)

@Composable
internal fun HermitPurpleBanner(
    connected: Boolean,
    onOpen: () -> Unit,
    modifier: Modifier = Modifier,
) {
    BannerRow(
        icon = painterResource(R.drawable.hermit_purple_icon),
        title = stringResource(R.string.hermit_purple),
        subtitle = stringResource(if (connected) R.string.hermit_purple_info else R.string.hermit_purple_offline),
        // The thorns, the band's height, on its right side, clear of the
        // text (cut from a longer strip of them).
        art = BannerArt(painterResource(R.drawable.hermit_purple_art), 230.dp, 77.dp, solidFrom = 0.5f),
        modifier = modifier,
        band = HERMIT_PURPLE_BAND,
        // A bold serif, as in the mockup.
        titleFont = FontFamily.Serif,
        // The page needs the PC app, so it opens only while it's in reach.
        onClick = if (connected) onOpen else null,
        clickLabel = stringResource(R.string.hermit_purple_open),
    )
}

@Preview(showBackground = true)
@Composable
fun HermitPurpleBannerPreview() {
    IrisTheme {
        HermitPurpleBanner(connected = true, onOpen = {}, modifier = Modifier.padding(12.dp))
    }
}
