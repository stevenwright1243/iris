package io.github.stevenwright1243.iris.picture

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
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
// Picked again whenever a device comes or goes; never a Bluetooth device
// named "DEA..." (CallDevice.kt), and no call mode at all while one would be
// passed over for the loudspeaker, so the music stays on it. Android ends
// call mode by itself if Iris's process goes.

private const val CHANNEL = "mic"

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

    private val audio by lazy { getSystemService(AudioManager::class.java) }

    // Headphones connected or gone while the mic is on: the call's device
    // picked again (the user's ask, 2026-12-09). Called on the main thread.
    private val devicesChanged =
        object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = pickDevice()

            override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = pickDevice()
        }

    private fun callMode(on: Boolean) {
        if (on) {
            pickDevice()
            audio.registerAudioDeviceCallback(devicesChanged, Handler(Looper.getMainLooper()))
        } else {
            audio.unregisterAudioDeviceCallback(devicesChanged)
            leaveCall()
        }
    }

    // Out of call mode: the call's device let go, and the phone's sound as
    // it was.
    private fun leaveCall() {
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
        if (audio.mode != AudioManager.MODE_NORMAL) audio.mode = AudioManager.MODE_NORMAL
    }

    private fun named(device: AudioDeviceInfo) = CallDevice(device.type, device.productName.toString())

    // The call's device (`pickCallDevice`: headphones, never a "DEA..." one,
    // else the loudspeaker), set only when it changes; and call mode only
    // while `callModeWanted` (not while a "DEA..." device would be passed
    // over for the loudspeaker, so the music stays on it).
    private fun pickDevice() {
        val outputs = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val devices = audio.availableCommunicationDevices
            val picked = pickCallDevice(devices.map(::named))?.let { devices[it] }
            if (!callModeWanted(picked?.let(::named), outputs.map(::named))) {
                leaveCall()
                return
            }
            if (audio.mode != AudioManager.MODE_IN_COMMUNICATION) audio.mode = AudioManager.MODE_IN_COMMUNICATION
            if (picked != null && picked.id != audio.communicationDevice?.id) audio.setCommunicationDevice(picked)
        } else {
            val picked = pickCallDevice(outputs.map(::named))?.let { outputs[it] }
            if (!callModeWanted(picked?.let(::named), outputs.map(::named))) {
                leaveCall()
                return
            }
            if (audio.mode != AudioManager.MODE_IN_COMMUNICATION) audio.mode = AudioManager.MODE_IN_COMMUNICATION
            val type = picked?.type
            val bluetooth = type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
            @Suppress("DEPRECATION")
            if (bluetooth && !audio.isBluetoothScoOn) {
                audio.startBluetoothSco()
                audio.isBluetoothScoOn = true
            } else if (!bluetooth && audio.isBluetoothScoOn) {
                audio.isBluetoothScoOn = false
                audio.stopBluetoothSco()
            }
            @Suppress("DEPRECATION")
            audio.isSpeakerphoneOn = type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
        }
    }

    companion object {
        /** Starts it: only while Iris is on screen (the mic button's tap). */
        fun start(context: Context) =
            ContextCompat.startForegroundService(context, Intent(context, PhoneMicService::class.java))

        fun stop(context: Context) = context.stopService(Intent(context, PhoneMicService::class.java))
    }
}
