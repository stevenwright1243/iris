package io.github.stevenwright1243.iris.ui.projects

import android.graphics.BitmapFactory
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationVector2D
import androidx.compose.animation.core.VectorConverter
import androidx.compose.animation.core.VisibilityThreshold
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.round
import androidx.compose.ui.unit.sp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.ShortcutKind
import io.github.stevenwright1243.iris.data.ShortcutState
import io.github.stevenwright1243.iris.data.inOrder
import kotlinx.coroutines.launch

// The shortcut grid at the bottom of the projects screen: five tiles to a
// row (two rows hold ten; the user's choice, 2026-12-03), each a program's own icon on a tile that's lit while it's on or
// running and dim while it's off, with a badge (a check, a question mark,
// an exclamation mark) and a word under its name, so the state reads
// without telling colours apart. Held down, a tile can be dragged to
// another place; the order is kept on the phone.

/** How many tiles to a row. */
private const val PER_ROW = 5

// The badge's green for on, the same in light and dark: the Autopilot
// desktop icon's check.
private val OnGreen = Color(0xFF2E9E4F)

// The gaps between tiles across a row, and between rows.
private val GAP_ACROSS = 4.dp
private val GAP_DOWN = 8.dp

// How a moved tile settles into its place: quick, with a little bounce.
private val SETTLE = spring(dampingRatio = 0.7f, stiffness = 900f, visibilityThreshold = IntOffset.VisibilityThreshold)

// How a held tile lifts and lands: a springier pop.
private val LIFT = spring<Float>(dampingRatio = 0.45f, stiffness = 700f)

/**
 * The grid. A tile held down lifts (a buzz, bigger, with a shadow) and
 * follows the finger; the others slide out of its way, with a tick as each
 * place changes, and on letting go it springs into its new place and the
 * new order goes to [onMove] (the tiles' ids, in order) to be kept. With
 * TalkBack, each tile's actions move it one place instead.
 */
@Composable
internal fun ShortcutGrid(
    tiles: List<ShortcutTile>,
    onTap: (shortcutId: String) -> Unit,
    modifier: Modifier = Modifier,
    onMove: (ids: List<String>) -> Unit = {},
) {
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    val ids = tiles.map { it.id }
    // The order while a tile is held, and after, until the order kept comes
    // back in [tiles]; null otherwise.
    var moved by remember { mutableStateOf<List<String>?>(null) }
    // The tile held, by id; null while none is.
    var held by remember { mutableStateOf<String?>(null) }
    // Where the finger is, in the grid; and where it took hold of the tile.
    var finger by remember { mutableStateOf(Offset.Zero) }
    var grip by remember { mutableStateOf(Offset.Zero) }
    // The grid's measurements, from its last layout, and each tile's place
    // as drawn (moving towards its slot), by id.
    val slots = remember { Slots() }
    val places = remember { mutableMapOf<String, Animatable<IntOffset, AnimationVector2D>>() }
    // The tile let go of last, drawn over the others while it lands.
    var landing by remember { mutableStateOf<String?>(null) }
    val shown = moved?.let { order -> ids.inOrder(order) { it } } ?: ids
    // `rememberUpdatedState`: the touch handling below starts once, so it
    // reads these through it to see their latest values.
    val latestIds by rememberUpdatedState(ids)
    val latestOnMove by rememberUpdatedState(onMove)

    // Once the order kept has come back, the grid follows [tiles] again.
    LaunchedEffect(ids, held) {
        if (held == null && moved == ids) moved = null
    }

    fun lift(id: String) {
        val at = shown.indexOf(id)
        if (at < 0) return
        moved = shown
        held = id
        landing = null
        grip = finger - slots.origin(at)
    }

    // The held tile under the finger: when it's over another place, the
    // tiles between shift along one, with a tick.
    fun follow() {
        val id = held ?: return
        val order = moved ?: return
        val from = order.indexOf(id)
        val to = slots.under(finger - grip, order.size)
        if (from < 0 || to == from) return
        moved = order.toMutableList().apply { add(to, removeAt(from)) }
        haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
    }

    fun drop() {
        val id = held ?: return
        val at = slots.clamp(finger - grip).round()
        landing = id
        // Its drawn place starts where it was let go, then springs to its
        // slot (in the layout below); `held` is cleared only after, so it
        // doesn't jump back to where it was picked up first.
        scope.launch {
            places[id]?.snapTo(at)
            held = null
        }
        haptics.performHapticFeedback(HapticFeedbackType.GestureEnd)
        moved?.takeIf { it != latestIds }?.let(latestOnMove)
    }

    // One place along for TalkBack's Move earlier and Move later.
    fun step(
        id: String,
        by: Int,
    ) {
        val order = shown.toMutableList()
        val from = order.indexOf(id)
        if (from < 0 || from + by !in order.indices) return
        order.add(from + by, order.removeAt(from))
        moved = order
        onMove(order)
    }

    Layout(
        content = {
            // `key`: each tile stays the same composable as it moves, so its
            // lift and icon carry over.
            for (tile in tiles) {
                key(tile.id) {
                    val at = shown.indexOf(tile.id)
                    ShortcutTileView(
                        tile,
                        onTap,
                        Modifier.layoutId(tile.id),
                        lifted = tile.id == held,
                        onLift = { lift(tile.id) },
                        onEarlier = { step(tile.id, -1) }.takeIf { at > 0 },
                        onLater = { step(tile.id, 1) }.takeIf { at < shown.size - 1 },
                    )
                }
            }
        },
        // Watches the finger before the tiles do (`Initial`): while a tile
        // is held, it moves the tile, and takes the touch so the tile's tap
        // and the screen's scroll don't act on it too.
        modifier =
            modifier.pointerInput(Unit) {
                awaitPointerEventScope {
                    while (true) {
                        val event = awaitPointerEvent(PointerEventPass.Initial)
                        finger = event.changes.first().position
                        if (held == null) continue
                        event.changes.forEach { it.consume() }
                        if (event.changes.none { it.pressed }) drop() else follow()
                    }
                }
            },
    ) { measurables, constraints ->
        val across = GAP_ACROSS.roundToPx()
        val down = GAP_DOWN.roundToPx()
        val width = ((constraints.maxWidth - across * (PER_ROW - 1)) / PER_ROW).coerceAtLeast(0)
        val placeables = measurables.map { it.layoutId as String to it.measure(Constraints.fixedWidth(width)) }
        val height = placeables.maxOfOrNull { it.second.height } ?: 0
        val rows = ((placeables.size + PER_ROW - 1) / PER_ROW).coerceAtLeast(1)
        val gridHeight = rows * height + (rows - 1) * down
        slots.measured(width, height, across, down, rows, constraints.maxWidth, gridHeight)
        layout(constraints.maxWidth, gridHeight) {
            for ((id, placeable) in placeables) {
                // The held tile goes where the finger has it, over the rest.
                if (id == held) {
                    placeable.place(slots.clamp(finger - grip).round(), zIndex = 2f)
                    continue
                }
                val target = slots.origin(shown.indexOf(id)).round()
                val place = places.getOrPut(id) { Animatable(target, IntOffset.VectorConverter) }
                if (place.targetValue != target) scope.launch { place.animateTo(target, SETTLE) }
                placeable.place(place.value, zIndex = if (id == landing) 1f else 0f)
            }
        }
    }
}

// Where the grid's places are, from its last layout: a tile's size, the
// gaps, how many rows, and the grid's own size, in pixels.
private class Slots {
    private var width = 0
    private var height = 0
    private var across = 0
    private var down = 0
    private var rows = 1
    private var gridWidth = 0
    private var gridHeight = 0

    fun measured(
        width: Int,
        height: Int,
        across: Int,
        down: Int,
        rows: Int,
        gridWidth: Int,
        gridHeight: Int,
    ) {
        this.width = width
        this.height = height
        this.across = across
        this.down = down
        this.rows = rows
        this.gridWidth = gridWidth
        this.gridHeight = gridHeight
    }

    /** The top left of the [index]th place. */
    fun origin(index: Int) =
        Offset(
            ((index % PER_ROW) * (width + across)).toFloat(),
            ((index / PER_ROW) * (height + down)).toFloat(),
        )

    /** [at] (a tile's top left) kept inside the grid. */
    fun clamp(at: Offset) =
        Offset(
            at.x.coerceIn(0f, (gridWidth - width).coerceAtLeast(0).toFloat()),
            at.y.coerceIn(0f, (gridHeight - height).coerceAtLeast(0).toFloat()),
        )

    /** The place a tile with its top left [at] is over: the one its middle is in, of [count]. */
    fun under(
        at: Offset,
        count: Int,
    ): Int {
        val middle = clamp(at) + Offset(width / 2f, height / 2f)
        val column = (middle.x / (width + across)).toInt().coerceIn(0, PER_ROW - 1)
        val row = (middle.y / (height + down)).toInt().coerceIn(0, rows - 1)
        return (row * PER_ROW + column).coerceIn(0, (count - 1).coerceAtLeast(0))
    }
}

// One tile: its icon on a rounded square with its badge, then its name and
// state word. A long press lifts it ([onLift]); [lifted] while held.
@Composable
private fun ShortcutTileView(
    tile: ShortcutTile,
    onTap: (shortcutId: String) -> Unit,
    modifier: Modifier,
    lifted: Boolean,
    onLift: () -> Unit,
    onEarlier: (() -> Unit)?,
    onLater: (() -> Unit)?,
) {
    val colours = MaterialTheme.colorScheme
    val lit = tile.state == ShortcutState.On
    // 0 resting, 1 lifted; the spring overshoots a little, for a pop.
    val lift by animateFloatAsState(if (lifted) 1f else 0f, LIFT, label = "lift")
    val shape = RoundedCornerShape(12.dp)
    val earlierLabel = stringResource(R.string.shortcut_move_earlier)
    val laterLabel = stringResource(R.string.shortcut_move_later)
    Column(
        modifier
            .graphicsLayer {
                scaleX = 1f + 0.12f * lift
                scaleY = 1f + 0.12f * lift
                shadowElevation = 10.dp.toPx() * lift.coerceIn(0f, 1f)
                this.shape = shape
            }.clip(shape)
            .background(colours.surfaceContainerHighest.copy(alpha = lift.coerceIn(0f, 1f)))
            // A tap acts only when it can (not while busy, or with the PC
            // out of reach); a long press can always lift the tile, so
            // it's not `enabled = false`, and has no ripple then instead.
            .combinedClickable(
                interactionSource = null,
                indication = if (tile.canTap) ripple() else null,
                role = Role.Button,
                onLongClickLabel = stringResource(R.string.shortcut_move),
                onLongClick = onLift,
                onClick = { if (tile.canTap) onTap(tile.id) },
            ).semantics {
                if (!tile.canTap) disabled()
                customActions =
                    listOfNotNull(
                        onEarlier?.let { move ->
                            CustomAccessibilityAction(earlierLabel) {
                                move()
                                true
                            }
                        },
                        onLater?.let { move ->
                            CustomAccessibilityAction(laterLabel) {
                                move()
                                true
                            }
                        },
                    )
            }.padding(vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.size(60.dp), contentAlignment = Alignment.Center) {
            val square = RoundedCornerShape(16.dp)
            val tileLook =
                Modifier
                    .size(56.dp)
                    .clip(square)
                    .background(if (lit) colours.primaryContainer else colours.surfaceContainerHigh)
            Box(
                if (lit) tileLook.border(2.dp, colours.primary, square) else tileLook,
                contentAlignment = Alignment.Center,
            ) {
                TileIcon(tile, Modifier.size(40.dp).alpha(if (lit) 1f else 0.45f))
            }
            if (tile.state == ShortcutState.Busy || tile.state == ShortcutState.Starting) {
                CircularProgressIndicator(Modifier.size(60.dp), strokeWidth = 3.dp)
            }
            Badge(tile, Modifier.align(Alignment.BottomEnd).offset(x = 2.dp, y = 2.dp))
        }
        Text(
            tile.name,
            style = MaterialTheme.typography.labelMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
            // The tile's own width (about 70 dp at five to a row on the S24+).
            modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
        )
        Text(
            stateWord(tile),
            style = MaterialTheme.typography.labelSmall,
            color =
                if ((tile.failed && tile.kind == ShortcutKind.Action) || tile.warning != null) {
                    colours.error
                } else {
                    colours.onSurfaceVariant
                },
            maxLines = 1,
        )
    }
}

// The program's icon once fetched; until then (or with none), the first
// letter of its name.
@Composable
private fun TileIcon(
    tile: ShortcutTile,
    modifier: Modifier,
) {
    // Decoded once per icon, not on every redraw (`remember` keyed by it).
    val image =
        remember(tile.icon) {
            tile.icon?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }
        }
    if (image != null) {
        Image(image, contentDescription = null, modifier = modifier)
    } else {
        Box(modifier, contentAlignment = Alignment.Center) {
            Text(
                tile.name.take(1).uppercase(),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
            )
        }
    }
}

// The badge in the tile's corner: a green check while on, a question mark
// when it can't be told, an exclamation mark when the last tap didn't
// work; none otherwise.
@Composable
private fun Badge(
    tile: ShortcutTile,
    modifier: Modifier,
) {
    val colours = MaterialTheme.colorScheme
    val (glyph, background) =
        when {
            tile.state == ShortcutState.Busy || tile.state == ShortcutState.Starting -> return
            tile.failed || tile.warning != null -> "!" to colours.error
            tile.state == ShortcutState.On -> "✓" to OnGreen
            tile.state == ShortcutState.Unknown -> "?" to colours.outline
            else -> return
        }
    Box(
        modifier
            .size(20.dp)
            .clip(CircleShape)
            .background(background)
            .border(2.dp, colours.surface, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Text(glyph, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
    }
}

// The word under a tile's name: what its state means for its kind. A switch
// or app says its state even after a tap that didn't work (the badge says
// that); an action, which has no state, says it didn't work.
@Composable
private fun stateWord(tile: ShortcutTile): String =
    stringResource(
        when {
            tile.state == ShortcutState.Busy -> R.string.shortcut_busy
            tile.state == ShortcutState.Starting -> R.string.shortcut_starting
            tile.warning != null -> R.string.shortcut_needs_you
            tile.kind == ShortcutKind.Action && tile.failed -> R.string.shortcut_didnt_work
            tile.state == ShortcutState.Unknown -> R.string.shortcut_unknown
            tile.kind == ShortcutKind.Action -> R.string.shortcut_ready
            tile.kind == ShortcutKind.App && tile.state == ShortcutState.On -> R.string.shortcut_running
            tile.kind == ShortcutKind.App -> R.string.shortcut_closed
            tile.state == ShortcutState.On -> R.string.shortcut_on
            else -> R.string.shortcut_off
        },
    )

/**
 * Asks before an action that would cut short what's at work (Stop AI while
 * ComfyUI renders): now, gracefully (each engine once it's idle), or not.
 */
@Composable
internal fun AskFirstDialog(
    tile: ShortcutTile,
    onAnswer: (AskAnswer) -> Unit,
) {
    AlertDialog(
        onDismissRequest = { onAnswer(AskAnswer.Cancel) },
        title = { Text(stringResource(R.string.ask_first_title, tile.name)) },
        text = { Text(stringResource(R.string.ask_first_text, tile.askFirst.orEmpty())) },
        confirmButton = {
            Row {
                TextButton(
                    onClick = { onAnswer(AskAnswer.WhenIdle) },
                ) { Text(stringResource(R.string.ask_first_when_idle)) }
                TextButton(onClick = { onAnswer(AskAnswer.Now) }) { Text(stringResource(R.string.ask_first_now)) }
            }
        },
        dismissButton = {
            TextButton(
                onClick = { onAnswer(AskAnswer.Cancel) },
            ) { Text(stringResource(R.string.cancel)) }
        },
    )
}

/** Asks before closing an app: closing can lose what isn't saved in it. */
@Composable
internal fun CloseAppDialog(
    tile: ShortcutTile,
    onAnswer: (close: Boolean) -> Unit,
) {
    AlertDialog(
        onDismissRequest = { onAnswer(false) },
        title = { Text(stringResource(R.string.close_app_title, tile.name)) },
        text = { Text(stringResource(R.string.close_app_text)) },
        confirmButton = { TextButton(onClick = { onAnswer(true) }) { Text(stringResource(R.string.close)) } },
        dismissButton = { TextButton(onClick = { onAnswer(false) }) { Text(stringResource(R.string.cancel)) } },
    )
}
