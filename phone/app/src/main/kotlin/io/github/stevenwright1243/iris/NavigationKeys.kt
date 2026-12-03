package io.github.stevenwright1243.iris

import androidx.navigation3.runtime.NavKey
import kotlinx.serialization.Serializable

// Each screen's key on the back stack (Navigation.kt).

@Serializable data object Projects : NavKey

@Serializable data object Settings : NavKey

@Serializable data object AddProject : NavKey

@Serializable data object Picture : NavKey

@Serializable data class EditProject(
    val projectId: String,
) : NavKey
