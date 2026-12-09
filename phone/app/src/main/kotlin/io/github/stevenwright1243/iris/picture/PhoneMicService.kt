package io.github.stevenwright1243.iris.picture

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import io.github.stevenwright1243.iris.MainActivity
import io.github.stevenwright1243.iris.R

// The phone's mic while it goes to the PC (.scratch/phone-mic): a foreground
// service of type microphone, so Android lets WebRTC go on recording in
// picture-in-picture, with the screen off or with another app in front (it
// refuses one started from the background, so it's started from the mic
// button's tap); and call mode for as long as it runs, for Android's echo
// cancelling. Call mode needs the call's device picked, as Discord does:
// headphones if any (Bluetooth in its call profile, mono, with its own mic,
// then wired or USB), else the loudspeaker (a call plays on the earpiece
// unless told). With Bluetooth headphones and none picked, Android
// suspends their music profile and plays nothing, so the phone's whole
// sound went silent (phone app 0.68.0, the user's trial, 2026-12-09).
// Android ends call mode by itself if Iris's process goes.

private const val CHANNEL = "mic"

// The call's device, the first of these the phone has: headphones before
// the loudspeaker (never the earpiece).
private val CALL_DEVICES =
    listOf(
        AudioDeviceInfo.TYPE_BLE_HEADSET,
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
        AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_USB_HEADSET,
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER,
    )

// Apart from the watch's (WarningNotifications.kt: 1 to 3).
private const val NOTIFICATION_ID = 9

class PhoneMicService : Service() {
    private var callModeOn = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(
        intent: Intent?,
        flags: Int,
        startId: Int,
    ): Int {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, getString(R.string.mic_channel), NotificationManager.IMPORTANCE_LOW),
            )
        }
        // Tapping it brings Iris back (to the picture, where the button is).
        val open =
            PendingIntent.getActivity(
                this,
                0,
                Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE,
            )
        val notification =
            NotificationCompat
                .Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(getString(R.string.mic_notification))
                .setContentIntent(open)
                .setOngoing(true)
                .build()
        ServiceCompat.startForeground(
            this,
            NOTIFICATION_ID,
            notification,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0,
        )
        if (!callModeOn) {
            callModeOn = true
            callMode(true)
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        if (callModeOn) callMode(false)
        super.onDestroy()
    }

    private fun callMode(on: Boolean) {
        val audio = getSystemService(AudioManager::class.java)
        if (on) {
            audio.mode = AudioManager.MODE_IN_COMMUNICATION
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val devices = audio.availableCommunicationDevices
                CALL_DEVICES
                    .firstNotNullOfOrNull { type -> devices.firstOrNull { it.type == type } }
                    ?.let { audio.setCommunicationDevice(it) }
            } else {
                @Suppress("DEPRECATION")
                if (audio.isBluetoothScoAvailableOffCall && hasBluetoothHeadset(audio)) {
                    audio.startBluetoothSco()
                    audio.isBluetoothScoOn = true
                } else if (!hasWiredHeadset(audio)) {
                    audio.isSpeakerphoneOn = true
                }
            }
        } else {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audio.clearCommunicationDevice()
            } else {
                @Suppress("DEPRECATION")
                audio.isSpeakerphoneOn = false
                @Suppress("DEPRECATION")
                audio.isBluetoothScoOn = false
                @Suppress("DEPRECATION")
                audio.stopBluetoothSco()
            }
            audio.mode = AudioManager.MODE_NORMAL
        }
    }

    private fun outputs(audio: AudioManager) = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).map { it.type }

    private fun hasBluetoothHeadset(audio: AudioManager) = AudioDeviceInfo.TYPE_BLUETOOTH_SCO in outputs(audio)

    private fun hasWiredHeadset(audio: AudioManager) =
        outputs(audio).any {
            it == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                it == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                it == AudioDeviceInfo.TYPE_USB_HEADSET
        }

    companion object {
        /** Starts it: only while Iris is on screen (the mic button's tap). */
        fun start(context: Context) =
            ContextCompat.startForegroundService(context, Intent(context, PhoneMicService::class.java))

        fun stop(context: Context) = context.stopService(Intent(context, PhoneMicService::class.java))
    }
}
