package io.github.stevenwright1243.iris

import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.IntOffset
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
import io.github.stevenwright1243.iris.ui.picture.PictureScreen
import io.github.stevenwright1243.iris.ui.picture.PictureViewModel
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
        // Pages slide sideways, like most Android apps. The library's own
        // defaults were a slow (700 ms) cross-fade, and on the back swipe the
        // old page shrank into a floating card that lingered over the list.
        // The back swipe uses the same slide as tapping back, so the page
        // follows the finger and the one beneath comes in from the left.
        transitionSpec = { pageSlide(back = false) },
        popTransitionSpec = { pageSlide(back = true) },
        predictivePopTransitionSpec = { pageSlide(back = true) },
        entryProvider =
            entryProvider {
                entry<Projects> {
                    ProjectsScreen(
                        viewModel =
                            viewModel {
                                ProjectsViewModel(
                                    app.pcLink,
                                    app.artemis,
                                    app.warningWatch,
                                    app.webPages,
                                )
                            },
                        onOpenSettings = { backStack.add(Settings) },
                        onOpenPicture = { backStack.add(Picture) },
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
                        viewModel =
                            viewModel {
                                SettingsViewModel(
                                    app.pcAddressStore,
                                    app.pcLink,
                                    app.warningSetting,
                                    app.warningWatch,
                                    app.threadNotices,
                                )
                            },
                        onDone = { backStack.removeLastOrNull() },
                    )
                }
                entry<Picture> {
                    PictureScreen(
                        viewModel =
                            viewModel {
                                PictureViewModel(
                                    app.pcAddressStore.address,
                                    app.pictureTransport,
                                    app.picture,
                                    app.pcLink,
                                    app.warningWatch,
                                )
                            },
                        picture = app.picture,
                    )
                }
                entry<AddProject> {
                    AddProjectScreen(
                        viewModel = viewModel { AddProjectViewModel(app.pcLink, app.foldStore) },
                        onDone = { backStack.removeLastOrNull() },
                    )
                }
            },
    )
}

private const val PAGE_SLIDE_MILLIS = 300

// The new page slides in from one side as the old one slides out the other.
// `back`: going back, so pages move left to right. Each offset is worked out
// from the page's width in pixels, so a page moves exactly one screen across.
private fun pageSlide(back: Boolean): ContentTransform {
    val sign = if (back) -1 else 1
    val timing = tween<IntOffset>(PAGE_SLIDE_MILLIS)
    return slideInHorizontally(timing) { width -> sign * width } togetherWith
        slideOutHorizontally(timing) { width -> -sign * width }
}
