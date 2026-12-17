package io.github.stevenwright1243.iris.ui.projects

import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.ui.theme.IrisTheme

// A styled row for the top of the projects screen, like a card in a deck
// list: an icon in a square on the left, a white title and a line under it,
// on a dark band with the row's artwork fading in from the right. It can
// open into a dropdown under it. T3 Code's row is the first; projects can
// take the same look later, each with its own icon and artwork.

// The band's usual colour: near black, whatever the phone's theme, so the
// white text and the artwork read the same in light and dark. (Internal:
// the T3 row's thread lines are painted with it, to slide over what's
// behind them when swiped.)
internal val BAND = Color(0xFF121417)

// A soft dark shadow under the white text, so it stands out over the art.
private val TEXT_SHADOW = Shadow(Color.Black, Offset(0f, 2f), blurRadius = 6f)

/**
 * A row's artwork: [painter], drawn [width] by [height] (either may be more
 * than the band, which cuts it) at the band's right end, pushed [past] that
 * end by so much, at [alpha]. It fades in from its left edge, see-through
 * there and solid from [solidFrom] (a fraction of its width) on.
 */
internal data class BannerArt(
    val painter: Painter,
    val width: Dp,
    val height: Dp,
    val past: Dp = 0.dp,
    val alpha: Float = 1f,
    val solidFrom: Float = 0.7f,
)

/**
 * A line under a styled row's title: its [text], after a small [icon] (a
 * drawable) if any. With [runsOn], the text is never cut short with "…":
 * longer than its room, it carries on to the right (under the row's arrow)
 * and is cut only at the row's edge.
 */
internal data class BannerLine(
    val text: String,
    @param:DrawableRes val icon: Int? = null,
    val runsOn: Boolean = false,
)

/**
 * A styled row: [icon] in a square, [title] and under it up to two [lines]
 * (none, too), and [art] behind its right side, on a band of [band]'s
 * colour, with a shadow over its left side so the text reads over the art.
 * [titleFont], if any, is the title's typeface. [subtitleWarns] colours the
 * first line as a problem. [trailing] goes at the right end (small icons).
 * While [expanded] isn't null there's a chevron, and while it's true,
 * [dropdown] shows under the band. [onClick], if any, runs on a tap on the
 * band; [clickLabel] says what it does, for TalkBack.
 */
@Composable
internal fun BannerRow(
    icon: Painter,
    title: String,
    lines: List<BannerLine>,
    art: BannerArt,
    modifier: Modifier = Modifier,
    band: Color = BAND,
    titleFont: FontFamily? = null,
    subtitleWarns: Boolean = false,
    trailing: @Composable RowScope.() -> Unit = {},
    actionsByTitle: Boolean = false,
    expanded: Boolean? = null,
    onClick: (() -> Unit)? = null,
    clickLabel: String? = null,
    dropdown: @Composable ColumnScope.() -> Unit = {},
) {
    // The app's dark colours inside the row, whatever the phone's theme, as
    // it's always on a dark band.
    IrisTheme(darkTheme = true) {
        // The Surface's shape also clips what's drawn inside it (the art).
        Surface(shape = RoundedCornerShape(16.dp), color = band, modifier = modifier.fillMaxWidth()) {
            Column {
                val tap =
                    if (onClick == null) Modifier else Modifier.clickable(onClickLabel = clickLabel, onClick = onClick)
                // `clipToBounds`: the art stays inside the band, not over
                // the dropdown under it.
                Box(
                    Modifier
                        .fillMaxWidth()
                        // A little taller for a second line under the title.
                        .height(if (lines.size > 1) 90.dp else 76.dp)
                        .clipToBounds()
                        .then(tap),
                ) {
                    // The art, perhaps bigger than the band (`requiredSize`
                    // ignores the band's height) and pushed past its right
                    // edge, so only part of it shows. It fades in from its
                    // left edge: drawn on a layer of its own (`Offscreen`),
                    // then a gradient from see-through to solid keeps
                    // (`DstIn`) only as much of it as the gradient is solid.
                    Image(
                        art.painter,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier =
                            Modifier
                                .align(Alignment.CenterEnd)
                                .offset(x = art.past)
                                .requiredSize(art.width, art.height)
                                .graphicsLayer {
                                    alpha = art.alpha
                                    compositingStrategy = CompositingStrategy.Offscreen
                                }.drawWithContent {
                                    drawContent()
                                    drawRect(
                                        Brush.horizontalGradient(0f to Color.Transparent, art.solidFrom to Color.Black),
                                        blendMode = BlendMode.DstIn,
                                    )
                                },
                    )
                    // A shadow over the left side, under the text, so the
                    // text stands out wherever the art reaches it.
                    Box(
                        Modifier.matchParentSize().background(
                            Brush.horizontalGradient(
                                0f to Color.Black.copy(alpha = 0.6f),
                                0.5f to Color.Black.copy(alpha = 0.45f),
                                0.85f to Color.Transparent,
                            ),
                        ),
                    )
                    // T3's actions sit beside the title, leaving the entire second line for activity.
                    val actions: @Composable RowScope.() -> Unit = {
                        trailing()
                        if (expanded != null) {
                            val turn by animateFloatAsState(if (expanded) 180f else 0f, label = "chevron")
                            IconButton(
                                onClick = { onClick?.invoke() },
                                modifier = Modifier.width(40.dp),
                            ) {
                                Icon(
                                    painterResource(R.drawable.ic_expand_more),
                                    contentDescription = clickLabel,
                                    tint = Color.White,
                                    modifier = Modifier.rotate(turn),
                                )
                            }
                        }
                    }
                    Row(
                        Modifier.fillMaxSize().padding(start = 10.dp, end = if (actionsByTitle) 4.dp else 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(if (actionsByTitle) 8.dp else 12.dp),
                    ) {
                        Image(
                            icon,
                            contentDescription = null,
                            modifier =
                                Modifier
                                    .size(
                                        if (actionsByTitle) 48.dp else 54.dp,
                                    ).clip(RoundedCornerShape(12.dp)),
                        )
                        // `weight(1f)`: the text takes the room the icon and
                        // chevron leave.
                        Column(Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    title,
                                    modifier = Modifier.weight(1f),
                                    style = MaterialTheme.typography.titleMedium.copy(shadow = TEXT_SHADOW),
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = titleFont,
                                    color = Color.White,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                if (actionsByTitle) actions()
                            }
                            lines.forEachIndexed { index, line ->
                                val colour =
                                    if (index == 0 && subtitleWarns) {
                                        MaterialTheme.colorScheme.error
                                    } else {
                                        Color.White.copy(alpha = 0.85f)
                                    }
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    line.icon?.let {
                                        Icon(
                                            painterResource(it),
                                            contentDescription = null,
                                            Modifier.size(16.dp),
                                            tint = colour,
                                        )
                                    }
                                    val style = MaterialTheme.typography.bodyMedium.copy(shadow = TEXT_SHADOW)
                                    if (line.runsOn) {
                                        // One line at the usual size that
                                        // takes the width it needs
                                        // (`unbounded`), however little room
                                        // the column gives it; what passes
                                        // the band's edge is cut by the
                                        // band's `clipToBounds`.
                                        Text(
                                            line.text,
                                            modifier = Modifier.wrapContentWidth(Alignment.Start, unbounded = true),
                                            style = style,
                                            color = colour,
                                            softWrap = false,
                                            maxLines = 1,
                                            overflow = TextOverflow.Visible,
                                        )
                                    } else {
                                        Text(
                                            line.text,
                                            style = style,
                                            color = colour,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                            }
                        }
                        if (!actionsByTitle) actions()
                    }
                }
                // The dropdown slides open under the band.
                AnimatedVisibility(visible = expanded == true) {
                    Column(Modifier.fillMaxWidth().padding(bottom = 6.dp)) {
                        HorizontalDivider(color = Color.White.copy(alpha = 0.12f))
                        dropdown()
                    }
                }
            }
        }
    }
}
