package io.github.stevenwright1243.pie

import android.app.Application
import io.github.stevenwright1243.pie.data.DataStoreDictationSettingStore
import io.github.stevenwright1243.pie.data.DictationSettingStore
import io.github.stevenwright1243.pie.speech.HttpModelDownloader
import io.github.stevenwright1243.pie.speech.ModelStore
import io.github.stevenwright1243.pie.speech.NativeSpeechEngine
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.first
import java.io.File
import java.io.IOException

/**
 * The app's one set of shared things, made once when the process starts:
 * the screen and the accessibility service both reach them here
 * (`applicationContext as PieApp`).
 */
class PieApp : Application() {
    /** Work that outlives any screen (a model download), and that one failure doesn't take down with it. */
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    val dictationSetting: DictationSettingStore by lazy { DataStoreDictationSettingStore(this) }

    /** The speech engine, with whichever model is picked in Pie's screen (which must be downloaded). */
    val engine: NativeSpeechEngine by lazy {
        NativeSpeechEngine(appScope, modelFile = {
            val model = dictationSetting.model.first()
            modelStore.readyFile(model) ?: throw IOException("Download the speech model in Pie first.")
        })
    }

    // `noBackupFilesDir`: Android leaves it out of backups; the models can be fetched again.
    val modelStore: ModelStore by lazy {
        ModelStore(File(noBackupFilesDir, "models"), appScope, HttpModelDownloader())
    }
}
