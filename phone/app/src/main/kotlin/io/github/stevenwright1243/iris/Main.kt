package io.github.stevenwright1243.iris

import androidx.navigation3.runtime.NavKey
import kotlinx.serialization.Serializable

// The main screen's key on the back stack (Navigation.kt). Each screen gets
// one; once there are several they can share a NavigationKeys.kt.
@Serializable data object Main : NavKey
