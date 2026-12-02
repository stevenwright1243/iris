// Top-level build file where you can add configuration options common to all sub-projects/modules.
// `libs.plugins.…` are entries in gradle/libs.versions.toml (the version
// catalog, which holds every version in one place); `apply false` only makes
// each plugin available here, and app/build.gradle.kts applies it.
plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.compose.compiler) apply false
    alias(libs.plugins.kotlin.serialization) apply false
    alias(libs.plugins.ktlint) apply false
}
