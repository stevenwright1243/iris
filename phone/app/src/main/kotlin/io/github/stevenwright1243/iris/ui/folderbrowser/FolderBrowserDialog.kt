package io.github.stevenwright1243.iris.ui.folderbrowser

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.FolderEntry
import io.github.stevenwright1243.iris.data.FolderListing
import io.github.stevenwright1243.iris.ui.theme.IrisTheme

/**
 * The folder browser, over the whole screen (Material's full-screen dialog,
 * for picking something): the folder it's in, Up, and the folders in it to
 * tap into; and a button ([useLabel]) that picks the folder it's in. Back,
 * or the close button, closes it without picking.
 */
@Composable
fun FolderBrowserDialog(
    browsing: Browsing,
    useLabel: String,
    onGo: (String) -> Unit,
    onUse: (FolderListing) -> Unit,
    onRetry: () -> Unit,
    onClose: () -> Unit,
) {
    // `usePlatformDefaultWidth = false`: the whole screen's width, not a
    // pop-up's.
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        FolderBrowserContent(browsing, useLabel, onGo, onUse, onRetry, onClose)
    }
}

// The browser's content, apart from the dialog, for previews.
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun FolderBrowserContent(
    browsing: Browsing,
    useLabel: String,
    onGo: (String) -> Unit = {},
    onUse: (FolderListing) -> Unit = {},
    onRetry: () -> Unit = {},
    onClose: () -> Unit = {},
) {
    val listing = browsing.listing
    Scaffold(
        modifier = Modifier.fillMaxSize(),
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.pick_folder)) },
                navigationIcon = {
                    IconButton(onClick = onClose) {
                        Icon(painterResource(R.drawable.ic_close), contentDescription = stringResource(R.string.close))
                    }
                },
            )
        },
        bottomBar = {
            Surface(tonalElevation = 3.dp) {
                Button(
                    onClick = { if (listing != null) onUse(listing) },
                    enabled = browsing.canUse,
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                ) { Text(useLabel) }
            }
        },
    ) { innerPadding ->
        LazyColumn(Modifier.padding(innerPadding).fillMaxSize()) {
            // Where it is, with a bar while the next folder's on its way.
            item {
                Column {
                    Text(
                        when {
                            listing == null -> ""
                            listing.folder.isEmpty() -> stringResource(R.string.this_pc)
                            else -> listing.folder
                        },
                        style = MaterialTheme.typography.titleMedium,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                    )
                    if (browsing.loading) {
                        LinearProgressIndicator(Modifier.fillMaxWidth())
                    } else {
                        Spacer(Modifier.height(4.dp))
                    }
                }
            }
            val message = browsing.message
            if (message != null) {
                item {
                    Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                        Text(
                            message,
                            color = MaterialTheme.colorScheme.error,
                            style = MaterialTheme.typography.bodyMedium,
                        )
                        // With nothing shown, the way on is to ask again.
                        if (listing == null && !browsing.loading) {
                            TextButton(onClick = onRetry) { Text(stringResource(R.string.try_again)) }
                        }
                    }
                }
            }
            if (listing == null) return@LazyColumn
            val parent = listing.parent
            if (parent != null) {
                item {
                    FolderRow(
                        name = stringResource(R.string.up),
                        icon = R.drawable.ic_arrow_upward,
                        detail = parent.ifEmpty { stringResource(R.string.this_pc) },
                        onClick = { onGo(parent) },
                    )
                }
            }
            if (listing.folders.isEmpty()) {
                item {
                    Text(
                        stringResource(R.string.no_folders),
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(16.dp),
                    )
                }
            }
            items(listing.folders, key = { it.folder }) { entry ->
                FolderRow(name = entry.name, icon = R.drawable.ic_folder, onClick = { onGo(entry.folder) })
            }
        }
    }
}

/** The button that opens the folder browser, at the end of a folder field. */
@Composable
fun BrowseButton(onBrowse: () -> Unit) {
    IconButton(onClick = onBrowse) {
        Icon(painterResource(R.drawable.ic_folder_open), contentDescription = stringResource(R.string.browse))
    }
}

// A row to tap: a folder to go into, or Up.
@Composable
private fun FolderRow(
    name: String,
    icon: Int,
    onClick: () -> Unit,
    detail: String? = null,
) {
    ListItem(
        headlineContent = { Text(name) },
        supportingContent = detail?.let { { Text(it, style = MaterialTheme.typography.bodySmall) } },
        leadingContent = { Icon(painterResource(icon), contentDescription = null) },
        modifier = Modifier.clickable(onClick = onClick),
    )
}

@Preview(showBackground = true, showSystemUi = true)
@Composable
fun FolderBrowserPreview() {
    IrisTheme {
        FolderBrowserContent(
            browsing =
                Browsing(
                    listing =
                        FolderListing(
                            folder = "C:\\AI",
                            parent = "C:\\",
                            folders =
                                listOf(
                                    FolderEntry("hermit-purple", "C:\\AI\\hermit-purple"),
                                    FolderEntry("mobile-novels", "C:\\AI\\mobile-novels"),
                                ),
                        ),
                    asked = "C:\\AI",
                    loading = false,
                ),
            useLabel = "Use this folder",
        )
    }
}
