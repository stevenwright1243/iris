// In libwebrtc's own package, `org.webrtc`, because the decoder it makes
// (AndroidVideoDecoder) and the codec wrappers it takes are private to that
// package: this is the only way in without building libwebrtc ourselves.
// DroidDeck and XStreaming do the same (research/own-picture-pipeline.md).
package org.webrtc

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaCrypto
import android.media.MediaFormat
import android.os.Build
import android.os.Bundle
import android.view.Surface
import androidx.annotation.RequiresApi
import java.nio.ByteBuffer

/**
 * The phone app's video decoders: libwebrtc's own hardware decoders
 * (MediaCodecVideoDecoderFactory's), with two changes for the picture:
 *
 * - **H.264's High profile is offered** whenever there's a hardware H.264
 *   decoder, both plain High (what Chromium sends) and Constrained High.
 *   libwebrtc offers only Constrained High, and only for decoders named
 *   `OMX.qcom.` or `OMX.Exynos.`, older names than the S24+'s (`c2.qti.`,
 *   `c2.exynos.`), so the PC would fall back to Baseline, for which
 *   Chromium skips NVIDIA's encoder.
 * - **Android's low-latency decoding is asked for** while [lowLatency]
 *   says so: a decoder that hands each frame back as soon as it's decoded,
 *   rather than holding a few (Moonlight's keys: Android's own, then
 *   Qualcomm's or Samsung's Exynos ones by the decoder's name). A decoder
 *   that refuses them is set up again without them.
 *
 * [onMode] hears how the last decoder was set up, for the readout.
 */
class IrisVideoDecoderFactory(
    private val sharedContext: EglBase.Context?,
    private val lowLatency: () -> Boolean,
    private val onMode: (String) -> Unit,
) : VideoDecoderFactory {
    override fun createDecoder(info: VideoCodecInfo): VideoDecoder? {
        val type = VideoCodecMimeType.valueOf(info.name)
        val codec = findDecoder(type) ?: return null
        val colorFormat =
            MediaCodecUtils.selectColorFormat(
                MediaCodecUtils.DECODER_COLOR_FORMATS,
                codec.getCapabilitiesForType(type.mimeType()),
            ) ?: return null
        // Android's low-latency key came with Android 11 (the S24+ has 14
        // or later); before that, decoders are set up as libwebrtc does.
        val wrappers =
            if (lowLatency() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                LowLatencyWrappers(onMode)
            } else {
                PlainWrappers(onMode)
            }
        return AndroidVideoDecoder(wrappers, codec.name, type, colorFormat, sharedContext)
    }

    override fun getSupportedCodecs(): Array<VideoCodecInfo> {
        val codecs = mutableListOf<VideoCodecInfo>()
        for (type in OFFERED) {
            if (findDecoder(type) == null) continue
            if (type == VideoCodecMimeType.H264) {
                // Plain High first: it's the only High entry Chromium sends
                // (`640032`, checked in the PC app's Electron, 2026-12-03),
                // and profiles must match. libwebrtc's own High entry is
                // Constrained High (`640c1f`), which Chromium doesn't list;
                // offering only that left the PC on Baseline and software
                // encoding (the user's first try). The level doesn't matter
                // for the match.
                val high = HashMap(MediaCodecUtils.getCodecProperties(type, true))
                high[VideoCodecInfo.H264_FMTP_PROFILE_LEVEL_ID] = "64001f"
                codecs += VideoCodecInfo(type.name, high, ArrayList())
                codecs += VideoCodecInfo(type.name, MediaCodecUtils.getCodecProperties(type, true), ArrayList())
            }
            codecs += VideoCodecInfo(type.name, MediaCodecUtils.getCodecProperties(type, false), ArrayList())
        }
        return codecs.toTypedArray()
    }

    // The hardware decoder for `type` that libwebrtc can use (one with a
    // colour format it knows), preferring, when low latency is wanted, one
    // that says it can do it: some Qualcomm phones list a separate
    // `.low_latency` decoder after the standard one (Moonlight's notes).
    private fun findDecoder(type: VideoCodecMimeType): MediaCodecInfo? {
        val usable =
            MediaCodecList(MediaCodecList.ALL_CODECS).codecInfos.filter { codec ->
                !codec.isEncoder &&
                    MediaCodecUtils.codecSupportsType(codec, type) &&
                    MediaCodecUtils.isHardwareAccelerated(codec) &&
                    MediaCodecUtils.selectColorFormat(
                        MediaCodecUtils.DECODER_COLOR_FORMATS,
                        codec.getCapabilitiesForType(type.mimeType()),
                    ) != null
            }
        if (lowLatency() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            usable
                .firstOrNull { codec ->
                    codec
                        .getCapabilitiesForType(type.mimeType())
                        .isFeatureSupported(MediaCodecInfo.CodecCapabilities.FEATURE_LowLatency)
                }?.let { return it }
        }
        return usable.firstOrNull()
    }

    private companion object {
        // The kinds of video offered, in libwebrtc's own order.
        val OFFERED =
            listOf(
                VideoCodecMimeType.VP8,
                VideoCodecMimeType.VP9,
                VideoCodecMimeType.H264,
                VideoCodecMimeType.AV1,
                VideoCodecMimeType.H265,
            )
    }
}

// Decoders set up as libwebrtc sets them up.
private class PlainWrappers(
    private val onMode: (String) -> Unit,
) : MediaCodecWrapperFactory {
    override fun createByCodecName(name: String): MediaCodecWrapper {
        onMode("low-latency mode off")
        return MediaCodecWrapperFactoryImpl().createByCodecName(name)
    }
}

// Decoders set up asking for low latency (Android 11 and later).
@RequiresApi(Build.VERSION_CODES.R)
private class LowLatencyWrappers(
    private val onMode: (String) -> Unit,
) : MediaCodecWrapperFactory {
    override fun createByCodecName(name: String): MediaCodecWrapper = LowLatencyCodec(name, onMode)
}

/**
 * A decoder that, when libwebrtc sets it up, adds the low-latency keys to
 * its format. If it refuses them, a fresh one of the same name is set up
 * without them. Everything else goes straight to the decoder.
 */
@RequiresApi(Build.VERSION_CODES.R)
private class LowLatencyCodec(
    private val name: String,
    private val onMode: (String) -> Unit,
) : MediaCodecWrapper {
    private var codec: MediaCodecWrapper = MediaCodecWrapperFactoryImpl().createByCodecName(name)

    override fun configure(
        format: MediaFormat,
        surface: Surface?,
        crypto: MediaCrypto?,
        flags: Int,
    ) {
        val plain = MediaFormat(format)
        try {
            codec.configure(withLowLatency(format), surface, crypto, flags)
            onMode("low-latency mode asked for")
        } catch (refused: Exception) {
            Logging.w(TAG, "$name refused the low-latency keys; setting it up without them", refused)
            codec.release()
            codec = MediaCodecWrapperFactoryImpl().createByCodecName(name)
            codec.configure(plain, surface, crypto, flags)
            onMode("low-latency mode refused by the decoder")
        }
    }

    // The keys Moonlight sets: Android's own, the real-time priority, then
    // the chip maker's own by the decoder's name.
    private fun withLowLatency(format: MediaFormat): MediaFormat {
        format.setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
        format.setInteger(MediaFormat.KEY_PRIORITY, 0)
        val lower = name.lowercase()
        if (lower.startsWith("c2.qti") || lower.startsWith("omx.qcom")) {
            format.setInteger("vendor.qti-ext-dec-picture-order.enable", 1)
            format.setInteger("vendor.qti-ext-dec-low-latency.enable", 1)
        }
        if (lower.startsWith("c2.exynos") || lower.startsWith("omx.exynos")) {
            format.setInteger("vendor.rtc-ext-dec-low-latency.enable", 1)
        }
        return format
    }

    override fun start() = codec.start()

    override fun flush() = codec.flush()

    override fun stop() = codec.stop()

    override fun release() = codec.release()

    override fun dequeueInputBuffer(timeoutUs: Long) = codec.dequeueInputBuffer(timeoutUs)

    override fun queueInputBuffer(
        index: Int,
        offset: Int,
        size: Int,
        presentationTimeUs: Long,
        flags: Int,
    ) = codec.queueInputBuffer(index, offset, size, presentationTimeUs, flags)

    override fun dequeueOutputBuffer(
        info: MediaCodec.BufferInfo,
        timeoutUs: Long,
    ) = codec.dequeueOutputBuffer(info, timeoutUs)

    override fun releaseOutputBuffer(
        index: Int,
        render: Boolean,
    ) = codec.releaseOutputBuffer(index, render)

    override fun getInputFormat(): MediaFormat = codec.inputFormat

    override fun getOutputFormat(): MediaFormat = codec.outputFormat

    override fun getOutputFormat(index: Int): MediaFormat = codec.getOutputFormat(index)

    override fun getInputBuffer(index: Int): ByteBuffer = codec.getInputBuffer(index)

    override fun getOutputBuffer(index: Int): ByteBuffer = codec.getOutputBuffer(index)

    override fun createInputSurface(): Surface = codec.createInputSurface()

    override fun setParameters(params: Bundle) = codec.setParameters(params)

    override fun getCodecInfo(): MediaCodecInfo = codec.codecInfo

    private companion object {
        const val TAG = "IrisVideoDecoder"
    }
}
