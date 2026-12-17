import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.compose.compiler)
    alias(libs.plugins.ktlint)
}

// The app's signing key, kept outside the repo (losing it means
// uninstalling the app, which wipes its data). It's the Iris phone app's key,
// which is fine for another app id. `keystore.properties` beside it says
// where the key is and holds its passwords; IRIS_KEYSTORE_PROPERTIES can
// point somewhere else. Without the file (on GitHub's runners), builds fall
// back to the standard debug key: fine for the checks, but such a build can't
// update the app installed on the phone.
val keystoreProperties =
    file(
        System.getenv("IRIS_KEYSTORE_PROPERTIES")
            ?: "${System.getProperty("user.home")}/Documents/Keys/Iris/keystore.properties",
    )

android {
    namespace = "io.github.stevenwright1243.pie"
    // Android 17's 37.1 platform, which Compose BOM 2026.11.01 needs.
    compileSdk {
        version =
            release(37) {
                minorApiLevel = 1
            }
    }
    defaultConfig {
        applicationId = "io.github.stevenwright1243.pie"
        // Android 13: the first where an accessibility service can type into
        // the field in use, which dictation needs.
        minSdk = 33
        targetSdk = 37
        // 0.1.1 (2): a word it writes as another is put right ("Melo = mellow").
        versionCode = 2
        versionName = "0.1.1"
        // Only the phone's kind of processor (an S24+ is 64-bit Arm).
        ndk { abiFilters += "arm64-v8a" }
        // The speech engine (app/src/main/cpp/), always optimised, debug
        // build or not: ggml unoptimised is many times slower. The C++
        // library goes inside Pie's own (`c++_static`), as it's the only one.
        externalNativeBuild {
            cmake {
                arguments += listOf("-DCMAKE_BUILD_TYPE=Release", "-DANDROID_STL=c++_static")
            }
        }
    }

    // The NDK (Android's kit for building C and C++) and CMake versions the
    // speech engine is built with; Android Studio's SDK manager, or the
    // `android sdk install` command, puts them in place.
    ndkVersion = "30.0.16248370"
    externalNativeBuild {
        cmake {
            path = file("src/main/cpp/CMakeLists.txt")
            version = "4.1.2"
        }
    }

    // Names the built APK after the version (`pie-0.1.0-debug.apk`), so it's
    // clear on the phone which file is which.
    base.archivesName = "pie-${defaultConfig.versionName}"

    signingConfigs {
        if (keystoreProperties.exists()) {
            create("pie") {
                val properties = Properties().apply { keystoreProperties.inputStream().use { load(it) } }
                storeFile = file(properties.getProperty("storeFile"))
                storePassword = properties.getProperty("storePassword")
                keyAlias = properties.getProperty("keyAlias")
                keyPassword = properties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        // Debug and release builds share the one key, so either can update
        // the other on the phone.
        val pie = signingConfigs.findByName("pie")
        debug {
            if (pie != null) signingConfig = pie
        }
        release {
            if (pie != null) signingConfig = pie
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        aidl = false
        buildConfig = false
        shaders = false
    }

    // The voice sense's numbers, for dictation's bars: Iris's repo shares
    // them (voice-sense/README.md).
    sourceSets
        .getByName("main")
        .assets.directories
        .add("../../voice-sense/assets")

    // Unit tests run on the computer, where Android's own classes (here, the
    // `Log` that PhoneLog writes to) are empty shells that would throw;
    // with this they do nothing and answer 0 or null instead.
    testOptions {
        unitTests.isReturnDefaultValues = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

kotlin {
    jvmToolchain(17)
}

ktlint {
    version.set(libs.versions.ktlint)
}

dependencies {
    val composeBom = platform(libs.androidx.compose.bom)
    implementation(composeBom)
    androidTestImplementation(composeBom)

    // Core Android dependencies
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.activity.compose)

    // Arch Components
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)

    // Compose
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    // Tooling
    debugImplementation(libs.androidx.compose.ui.tooling)
    // Instrumented tests
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    debugImplementation(libs.androidx.compose.ui.test.manifest)

    // Local tests: jUnit, coroutines, and JSON for the voice sense's example
    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.kotlinx.serialization.json)

    // Instrumented tests: jUnit rules and runners
    androidTestImplementation(libs.androidx.test.core)
    androidTestImplementation(libs.androidx.test.ext.junit)
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.espresso.core)

    // Pie's settings (on the phone, in a file of its own).
    implementation(libs.androidx.datastore.preferences)
}

// The unit tests read the voice sense's numbers and example (the repo's
// `voice-sense/` folder, shared with the Iris apps' tests) from where this
// property says, and run again whenever those files change. (The name is
// Iris's, so VoiceSenseTest is the same file.)
tasks.withType<Test>().configureEach {
    val voiceSense = rootProject.layout.projectDirectory.dir("../voice-sense")
    inputs.dir(voiceSense).withPropertyName("voiceSense").withPathSensitivity(PathSensitivity.RELATIVE)
    systemProperty("iris.voiceSense", voiceSense.asFile.absolutePath)
}
