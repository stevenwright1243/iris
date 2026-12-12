package io.github.stevenwright1243.iris

import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.IntOffset
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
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
import io.github.stevenwright1243.iris.ui.guestpage.GuestPageScreen
import io.github.stevenwright1243.iris.ui.picture.FloatingPlayer
import io.github.stevenwright1243.iris.ui.picture.PictureScreen
import io.github.stevenwright1243.iris.ui.picture.PictureViewModel
import io.github.stevenwright1243.iris.ui.picture.rememberIsInPictureInPicture
import io.github.stevenwright1243.iris.ui.projects.OpenThreads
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
    // The picture's state holder belongs to the activity, not the Picture
    // page, so the picture can go on in the in-app floating player after the
    // page has gone (Back from theater). Made the first time it's needed;
    // the call runs only while something shows it.
    val activityOwner = checkNotNull(LocalViewModelStoreOwner.current)
    val pictureViewModel = @Composable {
        viewModel(viewModelStoreOwner = activityOwner) {
            PictureViewModel(
                app.pcAddressStore.address,
                app.pictureTransport,
                app.picture,
                app.pcLink,
                app.warningWatch,
            )
        }
    }
    // Whether the Picture page has been opened (so the picture's state holder,
    // and WebRTC's engine with it, are made only once it has).
    var pictureUsed by rememberSaveable { mutableStateOf(false) }
    val inPictureInPicture = rememberIsInPictureInPicture()
    val openPicture: () -> Unit = {
        pictureUsed = true
        backStack.add(Picture)
    }
    // A T3 Code notification's tap: back to the projects screen, whose T3
    // row then opens its dropdown (OpenThreads.kt).
    val threadsAsked by OpenThreads.asked.collectAsStateWithLifecycle()
    LaunchedEffect(threadsAsked) {
        if (threadsAsked) {
            while (backStack.size > 1) backStack.removeLastOrNull()
        }
    }

    Box(Modifier.fillMaxSize()) {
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
                                        app.warningWatch,
                                        app.threadDismissStore,
                                        app.shortcutOrderStore,
                                        app.webPages,
                                    )
                                },
                            onOpenSettings = { backStack.add(Settings) },
                            onOpenPicture = openPicture,
                            onOpenGuestPage = { name, address -> backStack.add(GuestPage(name, address)) },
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
                        val viewModel = pictureViewModel()
                        // Opening the page ends the floating player: the page has it.
                        LaunchedEffect(viewModel) { viewModel.stopFloatingInApp() }
                        PictureScreen(
                            viewModel = viewModel,
                            picture = app.picture,
                            onBack = { backStack.removeLastOrNull() },
                        )
                    }
                    // Back (the system's) leaves it, as there's no bar.
                    entry<GuestPage> { key -> GuestPageScreen(key.name, key.address) }
                    entry<AddProject> {
                        AddProjectScreen(
                            viewModel = viewModel { AddProjectViewModel(app.pcLink, app.foldStore) },
                            onDone = { backStack.removeLastOrNull() },
                        )
                    }
                },
        )
        // The in-app floating player, over every page but the Picture page's.
        if (pictureUsed) {
            val viewModel = pictureViewModel()
            val floatingInApp by viewModel.floatingInApp.collectAsStateWithLifecycle()
            if (floatingInApp && backStack.lastOrNull() != Picture) {
                FloatingPlayer(
                    viewModel = viewModel,
                    picture = app.picture,
                    floating = inPictureInPicture,
                    onOpen = {
                        viewModel.setTheater(true)
                        openPicture()
                    },
                )
            }
        }
    }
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
