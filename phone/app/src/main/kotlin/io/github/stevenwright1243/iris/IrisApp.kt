package io.github.stevenwright1243.iris

import android.app.Application
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import io.github.stevenwright1243.iris.data.AndroidWebPageOpener
import io.github.stevenwright1243.iris.data.DataStoreDiagnosticsSettingStore
import io.github.stevenwright1243.iris.data.DataStoreDictationSettingStore
import io.github.stevenwright1243.iris.data.DataStoreFoldStore
import io.github.stevenwright1243.iris.data.DataStorePcAddressStore
import io.github.stevenwright1243.iris.data.DataStoreShortcutOrderStore
import io.github.stevenwright1243.iris.data.DataStoreThreadDismissStore
import io.github.stevenwright1243.iris.data.DataStoreThreadNoticeStore
import io.github.stevenwright1243.iris.data.DataStoreWarningSettingStore
import io.github.stevenwright1243.iris.data.DiagnosticsSettingStore
import io.github.stevenwright1243.iris.data.DictationSettingStore
import io.github.stevenwright1243.iris.data.DictationTransport
import io.github.stevenwright1243.iris.data.FoldStore
import io.github.stevenwright1243.iris.data.KtorPcTransport
import io.github.stevenwright1243.iris.data.PcAddressStore
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PictureTransport
import io.github.stevenwright1243.iris.data.RealPcLink
import io.github.stevenwright1243.iris.data.ShortcutOrderStore
import io.github.stevenwright1243.iris.data.ThreadDismissStore
import io.github.stevenwright1243.iris.data.ThreadNoticeStore
import io.github.stevenwright1243.iris.data.WarningSettingStore
import io.github.stevenwright1243.iris.data.WebPageOpener
import io.github.stevenwright1243.iris.data.sendPhoneLog
import io.github.stevenwright1243.iris.picture.WebRtcPicture
import io.github.stevenwright1243.iris.watch.AndroidWarningWatch
import io.github.stevenwright1243.iris.watch.WarningWatch
import io.github.stevenwright1243.iris.watch.saveWatchRunning
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

// The app as a whole (named in AndroidManifest.xml): made once, before any
// screen, and holds what every screen shares. `by lazy` makes each the first
// time it's asked for.
class IrisApp : Application() {
    val pcAddressStore: PcAddressStore by lazy { DataStorePcAddressStore(this) }
    val pcLink: PcLink by lazy { RealPcLink(pcAddressStore.address) }
    val foldStore: FoldStore by lazy { DataStoreFoldStore(this) }
    val threadDismissStore: ThreadDismissStore by lazy { DataStoreThreadDismissStore(this) }
    val shortcutOrderStore: ShortcutOrderStore by lazy { DataStoreShortcutOrderStore(this) }
    val webPages: WebPageOpener by lazy { AndroidWebPageOpener(this) }
    val warningSetting: WarningSettingStore by lazy { DataStoreWarningSettingStore(this) }

    // The picture: WebRTC's engine, made the first time the picture page
    // opens and kept after, and its own connection to the PC app.
    val picture: WebRtcPicture by lazy { WebRtcPicture(this) }
    val pictureTransport: PictureTransport by lazy { KtorPcTransport() }

    // Dictation (dictation/): its settings, and its connection to the PC app.
    val dictationSetting: DictationSettingStore by lazy { DataStoreDictationSettingStore(this) }
    val dictationTransport: DictationTransport by lazy { KtorPcTransport() }

    // For work that outlives a screen (starting the background watch). It
    // lives as long as the app does, so nothing ever cancels it.
    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    val warningWatch: WarningWatch by lazy { AndroidWarningWatch(this, warningSetting, appScope) }
    val threadNotices: ThreadNoticeStore by lazy { DataStoreThreadNoticeStore(this) }

    // The phone's diagnostics (data/PhoneLog.kt), sent to the PC while the
    // user's switch in Settings is on.
    val diagnosticsSetting: DiagnosticsSettingStore by lazy { DataStoreDiagnosticsSettingStore(this) }

    override fun onCreate() {
        super.onCreate()
        appScope.launch { sendPhoneLog(diagnosticsSetting.enabled, pcAddressStore.address, KtorPcTransport()) }
    }

    /**
     * Keeps which thread news has been told, for the background watch's
     * next run. Saved here rather than by the watch itself, so the save
     * still happens when the watch stops straight after.
     */
    fun saveToldThreadNews(told: Set<String>) {
        appScope.launch { threadNotices.saveTold(told) }
    }

    /**
     * Keeps whether the background watch is [running], so an update to Iris
     * starts it again (watch/WatchAfterUpdate.kt). Saved here, as above, so
     * the save outlives the watch.
     */
    fun markWatchRunning(running: Boolean) {
        appScope.launch { saveWatchRunning(this@IrisApp, running) }
    }
}

/** The app object, from inside a screen. */
@Composable
fun irisApp(): IrisApp = LocalContext.current.applicationContext as IrisApp
