package io.github.stevenwright1243.iris

import android.app.Application
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import io.github.stevenwright1243.iris.data.AndroidArtemisLauncher
import io.github.stevenwright1243.iris.data.AndroidWebPageOpener
import io.github.stevenwright1243.iris.data.ArtemisLauncher
import io.github.stevenwright1243.iris.data.DataStoreFoldStore
import io.github.stevenwright1243.iris.data.DataStorePcAddressStore
import io.github.stevenwright1243.iris.data.FoldStore
import io.github.stevenwright1243.iris.data.PcAddressStore
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.RealPcLink
import io.github.stevenwright1243.iris.data.WebPageOpener

// The app as a whole (named in AndroidManifest.xml): made once, before any
// screen, and holds what every screen shares. `by lazy` makes each the first
// time it's asked for.
class IrisApp : Application() {
    val pcAddressStore: PcAddressStore by lazy { DataStorePcAddressStore(this) }
    val pcLink: PcLink by lazy { RealPcLink(pcAddressStore.address) }
    val artemis: ArtemisLauncher by lazy { AndroidArtemisLauncher(this) }
    val foldStore: FoldStore by lazy { DataStoreFoldStore(this) }
    val webPages: WebPageOpener by lazy { AndroidWebPageOpener(this) }
}

/** The app object, from inside a screen. */
@Composable
fun irisApp(): IrisApp = LocalContext.current.applicationContext as IrisApp
