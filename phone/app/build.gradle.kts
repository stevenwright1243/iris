import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.compose.compiler)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ktlint)
}

// The phone app's own signing key, kept outside the repo (losing it means
// uninstalling the app, which wipes its data). `keystore.properties` beside
// it says where the key is and holds its passwords; IRIS_KEYSTORE_PROPERTIES
// can point somewhere else. Without the file (on GitHub's runners), builds
// fall back to the standard debug key: fine for the checks, but such a build
// can't update the app installed on the phone.
val keystoreProperties =
    file(
        System.getenv("IRIS_KEYSTORE_PROPERTIES")
            ?: "${System.getProperty("user.home")}/Documents/Keys/Iris/keystore.properties",
    )

android {
    namespace = "io.github.stevenwright1243.iris"
    // Android 17's 37.1 platform, which Compose BOM 2026.11.01 needs.
    compileSdk {
        version =
            release(37) {
                minorApiLevel = 1
            }
    }
    defaultConfig {
        applicationId = "io.github.stevenwright1243.iris"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        minSdk = 24
        targetSdk = 37
        // Raise both before building an APK to send to the phone
        // (docs/agents/phone-trial.md): the Settings screen shows the name.
        // (101, 0.79.0, was the neon bars, taken back.)
        // 1.0.0 (128) marks mobile novels' page joining Iris as a guest page
        // (ADR 0005; the user's choice, 2026-12-12).
        // (1.0.1, 129: the same, sent again; the phone's file manager showed
        // 1.0.0 with no icon, so the user asked for a fresh one.)
        // 1.0.2 (130): the guest page says when the PC hasn't answered.
        // 1.0.3 (131): the guest page hides the status bar.
        // 1.0.4 (132): and the navigation bar.
        // 1.0.5 (133): the guest page sees the screen's whole height.
        // 1.0.6 (134): and asks for Android 17's local network permission.
        // 1.0.7 (135): and honours the page's viewport tag (1080 wide).
        // 1.0.8 (136): and can be inspected from the PC's Chrome.
        // 1.0.9 (137): Chrome's resources line has OneTab.
        // 1.0.10 (138): holding the dictation button pauses what's playing.
        // 1.0.11 (139): T3's row lists the threads that stopped last, with how long ago.
        // 1.0.12 (140): the T3 notifications' taps: the summary opens the row, a thread's opens it in T3.
        // 1.0.13 (141): a finished thread's notification has a Settle button.
        // 1.0.14 (142): the header says who holds what first, what's in use under it.
        // 1.0.15 (143): T3's row has a plus that opens T3 Code's start page.
        // 1.0.16 (144): the watching notification has a New thread button.
        // 1.0.17 (145): both open T3 Code's app (t3code://new), not Chrome.
        // 1.0.18 (146): the dictation button's hold is 0.2 s, not a second.
        // 1.0.19 (147): 0.3 s.
        // 1.4.0 (160): the dictation button, held 3 s, adds a word to the dictionary.
        versionCode = 160
        versionName = "1.4.0"
        // Only the phone's kind of processor: WebRTC's native library is
        // about 12 MB for each kind, and the phone (an S24+) is 64-bit Arm.
        ndk { abiFilters += "arm64-v8a" }
    }

    // Names the built APK after the version (`iris-0.2.1-debug.apk`), so
    // it's clear on the phone which file is which.
    base.archivesName = "iris-${defaultConfig.versionName}"

    signingConfigs {
        if (keystoreProperties.exists()) {
            create("iris") {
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
        val iris = signingConfigs.findByName("iris")
        debug {
            if (iris != null) signingConfig = iris
        }
        release {
            if (iris != null) signingConfig = iris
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

    // The voice sense's numbers, for dictation's bars: the PC app has them
    // too (voice-sense/README.md).
    sourceSets
        .getByName("main")
        .assets.directories
        .add("../../voice-sense/assets")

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

    // Local tests: jUnit, coroutines, Android runner
    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)

    // Instrumented tests: jUnit rules and runners
    androidTestImplementation(libs.androidx.test.core)
    androidTestImplementation(libs.androidx.test.ext.junit)
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.espresso.core)

    // Navigation
    implementation(libs.androidx.navigation3.ui)
    implementation(libs.androidx.navigation3.runtime)
    implementation(libs.androidx.lifecycle.viewmodel.navigation3)

    // The PC link: Ktor's client on OkHttp (plain requests and the
    // WebSocket), with the messages read by kotlinx.serialization.
    implementation(libs.ktor.client.okhttp)
    implementation(libs.ktor.client.websockets)
    implementation(libs.kotlinx.serialization.json)

    // The phone app's own settings (the PC's Tailscale name).
    implementation(libs.androidx.datastore.preferences)

    // The picture: WebRTC, native (org.webrtc), so the phone's decoder can
    // be put in its low-latency mode, which a WebView can't.
    implementation(libs.webrtc.android)
}

// The unit tests read the contract's example files (the repo's `contract/`
// folder, shared with the PC app's tests) from where this property says,
// and run again whenever those files change.
tasks.withType<Test>().configureEach {
    val contract = rootProject.layout.projectDirectory.dir("../contract")
    inputs.dir(contract).withPropertyName("contract").withPathSensitivity(PathSensitivity.RELATIVE)
    systemProperty("iris.contract", contract.asFile.absolutePath)
    // The same for the voice sense's numbers and example.
    val voiceSense = rootProject.layout.projectDirectory.dir("../voice-sense")
    inputs.dir(voiceSense).withPropertyName("voiceSense").withPathSensitivity(PathSensitivity.RELATIVE)
    systemProperty("iris.voiceSense", voiceSense.asFile.absolutePath)
}
