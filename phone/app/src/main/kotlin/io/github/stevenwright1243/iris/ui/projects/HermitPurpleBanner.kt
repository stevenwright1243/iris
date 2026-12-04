package io.github.stevenwright1243.iris.ui.projects

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.ui.theme.IrisTheme

// Hermit Purple's row, under T3 Code's: the way to the Picture page, which
// shows and drives the PC's screen (the page took over from the old Hermit
// Purple app, and now has its name). The camera and the thorns are cut from
// the user's mockup. Under its name, what's worth knowing about the PC (the
// video playing, the LG when it's off, Discord's voice channel); on its
// right, Discord's mic and the virtual mic. A tap opens the page while the
// PC is in reach.

// The band's colour: the mockup's dark slate purple.
private val HERMIT_PURPLE_BAND = Color(0xFF1D172C)

// Discord's own blurple, for its mic while live, and its red while muted
// or deafened; amber for the virtual mic's warning.
private val DISCORD_BLURPLE = Color(0xFF5865F2)
private val DISCORD_RED = Color(0xFFDA373C)
private val WARNING_AMBER = Color(0xFFFFB300)

// The dark circle behind the virtual mic's logo.
private val BADGE_BACKDROP = Color(0xCC0E0B16)

@Composable
internal fun HermitPurpleBanner(
    card: HermitPurpleCard,
    connected: Boolean,
    onOpen: () -> Unit,
    modifier: Modifier = Modifier,
) {
    BannerRow(
        icon = painterResource(R.drawable.hermit_purple_icon),
        title = stringResource(R.string.hermit_purple),
        // Out of reach, only that; otherwise what's worth knowing, or nothing.
        lines =
            if (connected) {
                listOfNotNull(
                    card.video?.let {
                        BannerLine(
                            it.text,
                            if (it.playing) R.drawable.ic_play_arrow else R.drawable.ic_pause,
                        )
                    },
                    card.note?.let { BannerLine(it) },
                )
            } else {
                listOf(BannerLine(stringResource(R.string.hermit_purple_offline)))
            },
        // The thorns, taller than the band, on its right side, clear of the
        // text (cut from a longer strip of them).
        art = BannerArt(painterResource(R.drawable.hermit_purple_art), 230.dp, 92.dp, solidFrom = 0.5f),
        modifier = modifier,
        band = HERMIT_PURPLE_BAND,
        // A bold serif, as in the mockup.
        titleFont = FontFamily.Serif,
        trailing = {
            if (connected) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    card.discordMic?.let { DiscordMicBadge(it) }
                    card.virtualMic?.let { VirtualMicBadge(it) }
                }
            }
        },
        // The page needs the PC app, so it opens only while it's in reach.
        onClick = if (connected) onOpen else null,
        clickLabel = stringResource(R.string.hermit_purple_open),
    )
}

// Discord's mic, in a small circle: a mic on blurple while live, a crossed
// mic on red while muted, a crossed headset on red while deafened.
@Composable
private fun DiscordMicBadge(mic: DiscordMic) {
    val (glyph, colour, said) =
        when (mic) {
            DiscordMic.Live -> Triple(R.drawable.ic_mic, DISCORD_BLURPLE, R.string.discord_mic_live)
            DiscordMic.Muted -> Triple(R.drawable.ic_mic_off, DISCORD_RED, R.string.discord_mic_muted)
            DiscordMic.Deafened -> Triple(R.drawable.ic_headset_off, DISCORD_RED, R.string.discord_mic_deafened)
        }
    Box(Modifier.size(28.dp).clip(CircleShape).background(colour), contentAlignment = Alignment.Center) {
        Icon(painterResource(glyph), stringResource(said), Modifier.size(18.dp), tint = Color.White)
    }
}

// The virtual mic: AudioRelay's logo (the Voice switch's icon), in full
// colour while on and connected, with an amber dot while AudioRelay is
// disconnected, greyed while off. A mic glyph until the logo is fetched.
@Composable
private fun VirtualMicBadge(mic: VirtualMic) {
    val said =
        stringResource(
            when (mic.state) {
                VirtualMicState.On -> R.string.virtual_mic_on
                VirtualMicState.Disconnected -> R.string.virtual_mic_disconnected
                VirtualMicState.Off -> R.string.virtual_mic_off
            },
        )
    val off = mic.state == VirtualMicState.Off
    // Grey: a colour matrix with no saturation.
    val grey = remember { ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0f) }) }
    val logo = remember(mic.icon) { mic.icon?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
    Box(Modifier.size(28.dp).semantics { contentDescription = said }) {
        // On a dark circle, so it stands out over the art.
        Box(
            Modifier.size(28.dp).clip(CircleShape).background(BADGE_BACKDROP),
            contentAlignment = Alignment.Center,
        ) {
            val look = Modifier.size(20.dp).alpha(if (off) 0.5f else 1f)
            if (logo != null) {
                Image(logo, contentDescription = null, modifier = look, colorFilter = if (off) grey else null)
            } else {
                Icon(painterResource(R.drawable.ic_mic), null, look, tint = Color.White)
            }
        }
        if (mic.state == VirtualMicState.Disconnected) {
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .size(10.dp)
                    .clip(CircleShape)
                    .background(WARNING_AMBER),
            )
        }
    }
}

@Preview(showBackground = true)
@Composable
fun HermitPurpleBannerPreview() {
    IrisTheme {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            HermitPurpleBanner(
                HermitPurpleCard(
                    VideoLine("Frieren Episode 3 Reaction · Chrome", playing = true),
                    "LG off · Live in General (serfer)",
                    DiscordMic.Live,
                    VirtualMic(VirtualMicState.Disconnected),
                ),
                connected = true,
                onOpen = {},
            )
            HermitPurpleBanner(
                HermitPurpleCard(
                    VideoLine("Show - 01.mkv · VLC", playing = false),
                    null,
                    DiscordMic.Deafened,
                    VirtualMic(VirtualMicState.Off),
                ),
                connected = true,
                onOpen = {},
            )
            HermitPurpleBanner(HermitPurpleCard(discordMic = DiscordMic.Muted), connected = true, onOpen = {})
        }
    }
}
