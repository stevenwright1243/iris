package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.FilledTonalIconToggleButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.ActiveMonitor
import io.github.stevenwright1243.iris.data.Quadrant
import io.github.stevenwright1243.iris.data.QuadrantChoices
import io.github.stevenwright1243.iris.data.View
import io.github.stevenwright1243.iris.data.quadrantView
import io.github.stevenwright1243.iris.ui.theme.IrisTheme

// Hermit Purple's quadrant buttons and its settings panel's Quadrants' apps.
// A quadrant button shows that quarter of the LG and brings its app forward
// there (an app full screen on the LG stays so, and the whole LG shows); the
// whole-LG button only shows the whole LG (the zoom pad's Fill
// button maximizes the program in focus on it); the last opens the panel, where
// each quadrant's app is picked from the programs open on the PC.

private val ROW_SHAPE = RoundedCornerShape(12.dp)

private val quadrantNames =
    mapOf(
        Quadrant.TopLeft to R.string.quadrant_top_left,
        Quadrant.TopRight to R.string.quadrant_top_right,
        Quadrant.BottomLeft to R.string.quadrant_bottom_left,
        Quadrant.BottomRight to R.string.quadrant_bottom_right,
    )

/**
 * The quadrant row: a button for each quadrant and the whole LG (the one
 * shown lit; none once zoomed or moved elsewhere), the monitor switch
 * (its icon showing the [activeMonitor], as the PC says), Theater, and the
 * panel's button (lit while it's open).
 */
@Composable
fun QuadrantRow(
    view: View,
    choices: QuadrantChoices?,
    panelOpen: Boolean,
    activeMonitor: ActiveMonitor,
    onQuadrant: (Quadrant) -> Unit,
    onWhole: () -> Unit,
    onMonitorSwitch: () -> Unit,
    onTheater: () -> Unit,
    onPanel: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    // Eight buttons: a narrower gap than the zoom pad's, so each keeps
    // about 40 dp at a phone's width.
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        for (quadrant in Quadrant.entries) {
            RowButton(
                QuadrantIcons.quadrant(quadrant),
                stringResource(quadrantNames.getValue(quadrant)),
                lit = view.same(quadrantView(quadrant, choices)),
            ) { onQuadrant(quadrant) }
        }
        RowButton(QuadrantIcons.Whole, stringResource(R.string.show_whole_lg), lit = view.same(View.WHOLE)) {
            onWhole()
        }
        // The monitor switch (the user's ask, 2026-12-15): a tap makes the
        // other monitor the active one. Never lit: its icon fills the active
        // monitor, and its label says what a tap does.
        FilledTonalIconButton(
            onClick = onMonitorSwitch,
            shape = ROW_SHAPE,
            modifier = Modifier.weight(1f).height(48.dp),
        ) {
            // Big, with a clear margin to the button's sides: the user picked
            // 90% of a size that nearly touched them, from drawn options
            // (2026-12-15).
            Icon(
                QuadrantIcons.monitors(activeMonitor),
                stringResource(
                    if (activeMonitor == ActiveMonitor.Hp) R.string.make_lg_active else R.string.make_hp_active,
                ),
                Modifier.size(40.dp),
            )
        }
        // Theater, in Maximize's old place (the user's ask, 2026-12-08), at
        // the row's size; never lit, since theater hides the row.
        RowButton(ZoomPadIcons.Theater, stringResource(R.string.key_theater), lit = false) {
            onTheater()
        }
        RowButton(QuadrantIcons.Settings, stringResource(R.string.quadrant_apps), lit = panelOpen) {
            onPanel(!panelOpen)
        }
    }
}

// One of the row's buttons, lit while [lit].
@Composable
private fun RowScope.RowButton(
    icon: ImageVector,
    label: String,
    lit: Boolean,
    onClick: () -> Unit,
) {
    FilledTonalIconToggleButton(
        checked = lit,
        onCheckedChange = { onClick() },
        shape = ROW_SHAPE,
        modifier = Modifier.weight(1f).height(48.dp),
    ) {
        Icon(icon, label)
    }
}

/**
 * The Quadrants' apps panel: Place all and Close, then a tile for each
 * quadrant naming its app; a tile's tap lists what it can have (None, its
 * app while closed, the programs open now), and a pick saves it and goes
 * back to the tiles. [choices] is null until the PC app has said.
 * [more] is what comes under the tiles.
 */
@Composable
fun QuadrantPanel(
    choices: QuadrantChoices?,
    onPlaceAll: () -> Unit,
    onClose: () -> Unit,
    onPick: (Quadrant, String?) -> Unit,
    modifier: Modifier = Modifier,
    more: @Composable () -> Unit = {},
) {
    // The quadrant whose app is being picked, if any. (`rememberSaveable`:
    // kept when the phone turns.)
    var picking by rememberSaveable { mutableStateOf<Quadrant?>(null) }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                stringResource(R.string.quadrant_apps),
                Modifier.weight(1f),
                style = MaterialTheme.typography.titleLarge,
            )
            OutlinedButton(onClick = onPlaceAll) { Text(stringResource(R.string.place_all)) }
            OutlinedButton(onClick = onClose) { Text(stringResource(R.string.close)) }
        }
        val current = picking
        when {
            choices == null -> {
                Text(stringResource(R.string.asking_the_pc), style = MaterialTheme.typography.bodyMedium)
            }

            current != null -> {
                ProgramList(current, choices, onBack = { picking = null }) { exe ->
                    onPick(current, exe)
                    picking = null
                }
            }

            else -> {
                QuadrantTiles(choices) { picking = it }
                more()
            }
        }
    }
}

// The four tiles, laid out as the LG's quadrants, each its app's name.
@Composable
private fun QuadrantTiles(
    choices: QuadrantChoices,
    onTile: (Quadrant) -> Unit,
) {
    for (row in Quadrant.entries.chunked(2)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (quadrant in row) {
                FilledTonalButton(
                    onClick = { onTile(quadrant) },
                    shape = ROW_SHAPE,
                    modifier = Modifier.weight(1f),
                ) {
                    Column(
                        Modifier.padding(vertical = 8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(
                            stringResource(quadrantNames.getValue(quadrant)),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            choices.quadrants[quadrant]?.name ?: stringResource(R.string.none),
                            style = MaterialTheme.typography.bodyMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

// What a quadrant can have, one per row, the chosen one lit: None, its app
// while it's closed (it stays its app), and each program open now.
@Composable
private fun ProgramList(
    quadrant: Quadrant,
    choices: QuadrantChoices,
    onBack: () -> Unit,
    onPick: (String?) -> Unit,
) {
    val app = choices.quadrants[quadrant]
    val chosen = app?.exe
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(
            stringResource(R.string.quadrants_app, stringResource(quadrantNames.getValue(quadrant))),
            Modifier.weight(1f),
            style = MaterialTheme.typography.titleMedium,
        )
        OutlinedButton(onClick = onBack) { Text(stringResource(R.string.back)) }
    }
    val options =
        buildList {
            add(null to stringResource(R.string.none))
            if (app != null && !app.open) add(app.exe to stringResource(R.string.app_not_open, app.name))
            for (program in choices.programs) add(program.exe to "${program.name} — ${program.title}")
        }
    for ((exe, words) in options) {
        val lit = exe.equals(chosen, ignoreCase = true)
        val colors = if (lit) ButtonDefaults.buttonColors() else ButtonDefaults.filledTonalButtonColors()
        Button(
            onClick = { onPick(exe) },
            colors = colors,
            shape = ROW_SHAPE,
            modifier =
                Modifier.fillMaxWidth().semantics {
                    role = Role.RadioButton
                    selected = lit
                },
        ) {
            Text(words, Modifier.fillMaxWidth(), maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

// The row as the phone shows it, with each monitor active: for checking the
// icons by eye (`android preview render`), as the user's rule on visual
// changes asks.
@Preview(widthDp = 411)
@Composable
private fun QuadrantRowPreview() {
    IrisTheme(darkTheme = true) {
        Column(
            Modifier.background(MaterialTheme.colorScheme.background).padding(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            for (active in ActiveMonitor.entries) {
                QuadrantRow(
                    view = View.WHOLE,
                    choices = null,
                    panelOpen = false,
                    activeMonitor = active,
                    onQuadrant = {},
                    onWhole = {},
                    onMonitorSwitch = {},
                    onTheater = {},
                    onPanel = {},
                )
            }
        }
    }
}
