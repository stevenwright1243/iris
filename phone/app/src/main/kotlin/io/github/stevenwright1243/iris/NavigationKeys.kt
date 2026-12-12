package io.github.stevenwright1243.iris

import androidx.navigation3.runtime.NavKey
import kotlinx.serialization.Serializable

// Each screen's key on the back stack (Navigation.kt).

@Serializable data object Projects : NavKey

@Serializable data object Settings : NavKey

@Serializable data object AddProject : NavKey

@Serializable data object Picture : NavKey

// A guest page's screen (ADR 0005), showing [address] for the project [name].
@Serializable data class GuestPage(
    val name: String,
    val address: String,
) : NavKey

@Serializable data class EditProject(
    val projectId: String,
) : NavKey
