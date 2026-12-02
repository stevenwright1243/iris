package io.github.stevenwright1243.iris

import androidx.compose.runtime.Composable
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.navigation3.rememberViewModelStoreNavEntryDecorator
import androidx.navigation3.runtime.entryProvider
import androidx.navigation3.runtime.rememberNavBackStack
import androidx.navigation3.runtime.rememberSaveableStateHolderNavEntryDecorator
import androidx.navigation3.ui.NavDisplay
import io.github.stevenwright1243.iris.ui.addproject.AddProjectScreen
import io.github.stevenwright1243.iris.ui.addproject.AddProjectViewModel
import io.github.stevenwright1243.iris.ui.editproject.EditProjectScreen
import io.github.stevenwright1243.iris.ui.editproject.EditProjectViewModel
import io.github.stevenwright1243.iris.ui.projects.ProjectsScreen
import io.github.stevenwright1243.iris.ui.projects.ProjectsViewModel
import io.github.stevenwright1243.iris.ui.settings.SettingsScreen
import io.github.stevenwright1243.iris.ui.settings.SettingsViewModel

// The app's screens and the back stack between them (Navigation 3). Each
// screen's state holder is made here, from what the app shares (IrisApp).
@Composable
fun MainNavigation() {
    val backStack = rememberNavBackStack(Projects)
    val app = irisApp()

    NavDisplay(
        backStack = backStack,
        onBack = { backStack.removeLastOrNull() },
        // Each screen on the back stack gets its own saved state and its own
        // state holders (ViewModels), dropped when it leaves the stack.
        // Without the second, a ViewModel lived as long as the app: the Add
        // project screen showed its first scan every time it opened.
        entryDecorators =
            listOf(
                rememberSaveableStateHolderNavEntryDecorator(),
                rememberViewModelStoreNavEntryDecorator(),
            ),
        entryProvider =
            entryProvider {
                entry<Projects> {
                    ProjectsScreen(
                        viewModel = viewModel { ProjectsViewModel(app.pcLink, app.artemis) },
                        onOpenSettings = { backStack.add(Settings) },
                        onAddProject = { backStack.add(AddProject) },
                        onEditProject = { projectId -> backStack.add(EditProject(projectId)) },
                    )
                }
                // `key`: this entry's key, which names the project.
                entry<EditProject> { key ->
                    EditProjectScreen(
                        viewModel = viewModel { EditProjectViewModel(app.pcLink, key.projectId) },
                        onDone = { backStack.removeLastOrNull() },
                    )
                }
                entry<Settings> {
                    SettingsScreen(
                        viewModel = viewModel { SettingsViewModel(app.pcAddressStore, app.pcLink) },
                        onDone = { backStack.removeLastOrNull() },
                    )
                }
                entry<AddProject> {
                    AddProjectScreen(
                        viewModel = viewModel { AddProjectViewModel(app.pcLink) },
                        onDone = { backStack.removeLastOrNull() },
                    )
                }
            },
    )
}
