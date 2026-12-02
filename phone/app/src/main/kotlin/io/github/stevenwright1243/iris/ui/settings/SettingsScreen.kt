package io.github.stevenwright1243.iris.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R

// The Settings screen: the PC's Tailscale name, kept on the phone.
@Composable
fun SettingsScreen(
    viewModel: SettingsViewModel,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val saved by viewModel.savedAddress.collectAsStateWithLifecycle()
    SettingsScreen(
        savedAddress = saved,
        onSave = { address ->
            viewModel.save(address)
            onDone()
        },
        modifier = modifier,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SettingsScreen(
    savedAddress: String?,
    onSave: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    // What's typed; it starts as the saved address once that's been read.
    // `rememberSaveable` keeps it through a rotation.
    var address by rememberSaveable(savedAddress) { mutableStateOf(savedAddress.orEmpty()) }
    Scaffold(
        modifier = modifier,
        topBar = { TopAppBar(title = { Text(stringResource(R.string.settings)) }) },
    ) { innerPadding ->
        Column(
            modifier = Modifier.padding(innerPadding).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            OutlinedTextField(
                value = address,
                onValueChange = { address = it },
                label = { Text(stringResource(R.string.pc_address)) },
                supportingText = { Text(stringResource(R.string.pc_address_help)) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { onSave(address) }),
                modifier = Modifier.fillMaxWidth(),
            )
            Button(onClick = { onSave(address) }, enabled = address.isNotBlank()) {
                Text(stringResource(R.string.save))
            }
        }
    }
}
