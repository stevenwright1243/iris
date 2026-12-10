//! NVIDIA's encoder, AV1 or H.264, set up the way Apollo sets it up for
//! streaming: the fastest preset tuned for the lowest delay, a steady
//! bitrate (changed as the picture goes on, rate.rs) with room for one frame (so no frame waits behind a big one), no
//! B-frames, and a key frame only at the start and when asked for (after
//! the phone loses one).

use anyhow::{Result, anyhow};
use nvenc::bitstream::BitStream;
use nvenc::encoder::{Encoder as NvEncoder, RegisteredResource};
use nvenc::session::{InitParams, Session};
use nvenc::sys::enums::{
    NVencBufferFormat, NVencParamsRcMode, NVencPicFlags, NVencPicStruct, NVencPicType,
    NVencTuningInfo,
};
use nvenc::sys::guids::{NV_ENC_CODEC_AV1_GUID, NV_ENC_CODEC_H264_GUID, NV_ENC_PRESET_P1_GUID};
use nvenc::sys::structs::{Guid, NVencConfig, NVencPresetConfig};
use windows::Win32::Graphics::Direct3D11::{ID3D11Device, ID3D11Texture2D};

use crate::FRAME_RATE;
use crate::gpu::texture;

/// The kinds of video NVIDIA's encoder makes for the phone.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Codec {
    /// About 30-50% fewer bits than H.264 for the same picture, and up to
    /// 8192 pixels across.
    Av1,
    /// What every phone decodes; up to 4096 across.
    H264,
}

impl Codec {
    /// The widest picture NVIDIA's encoder takes in it: a 5K2K LG (5120
    /// across) is shrunk for H.264.
    pub fn most_width(self) -> u32 {
        match self {
            Codec::Av1 => 8192,
            Codec::H264 => 4096,
        }
    }

    // (A Guid can't be copied: one made each time it's needed.)
    fn guid(self) -> Guid {
        match self {
            Codec::Av1 => NV_ENC_CODEC_AV1_GUID,
            Codec::H264 => NV_ENC_CODEC_H264_GUID,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Codec::Av1 => "AV1",
            Codec::H264 => "H.264",
        }
    }
}

/// One encoder, encoding whatever is in its `input` texture.
pub struct Encoder {
    /// What it encodes: copy (or scale) each frame here first.
    pub input: ID3D11Texture2D,
    pub codec: Codec,
    pub width: u32,
    pub height: u32,
    // (Dropped in this order; each holds the encoder alive itself.)
    registered: RegisteredResource,
    output: BitStream,
    encoder: NvEncoder,
    frame_index: usize,
    /// What it was started with, for changing its bitrate.
    config: Box<NVencPresetConfig>,
    /// Bits a second, now.
    bitrate: u32,
}

fn set_rate(cfg: &mut NVencConfig, bitrate: u32) {
    cfg.rc_params.average_bit_rate = bitrate;
    cfg.rc_params.max_bit_rate = bitrate;
    // Room for one frame's worth of bits: each frame goes out in about
    // one frame's time, a key frame included (Apollo's setting).
    cfg.rc_params.vbv_buffer_size = bitrate / FRAME_RATE;
    cfg.rc_params.vbv_initial_delay = bitrate / FRAME_RATE;
}

fn init_params(codec: Codec, width: u32, height: u32, cfg: &mut NVencConfig) -> InitParams<'_> {
    InitParams {
        encode_guid: codec.guid(),
        preset_guid: NV_ENC_PRESET_P1_GUID,
        aspect_ratio: [width, height],
        encode_config: cfg,
        tuning_info: NVencTuningInfo::UltraLowLatency,
        buffer_format: NVencBufferFormat::ARGB,
        frame_rate: [FRAME_RATE, 1],
        resolution: [width, height],
        enable_ptd: true,
        max_encoder_resolution: [0, 0],
    }
}

impl Encoder {
    /// A `codec` encoder for `width` x `height` at `bitrate` bits a second.
    pub fn new(
        device: &ID3D11Device,
        codec: Codec,
        width: u32,
        height: u32,
        bitrate: u32,
    ) -> Result<Self> {
        let session =
            Session::open_dx(device).map_err(|e| anyhow!("NVENC wouldn't open: {e:?}"))?;
        let (session, config) = session
            .get_encode_preset_config_ex(
                codec.guid(),
                NV_ENC_PRESET_P1_GUID,
                NVencTuningInfo::UltraLowLatency,
            )
            .map_err(|e| anyhow!("NVENC's preset: {e:?}"))?;
        let mut config = Box::new(config);
        let cfg = &mut config.preset_cfg;
        cfg.rc_params.rate_control_mode = NVencParamsRcMode::CBR;
        set_rate(cfg, bitrate);
        cfg.gop_len = u32::MAX;
        cfg.frame_interval_p = 1;
        // (`unsafe`: a union's field, the one for the codec asked for.)
        match codec {
            Codec::Av1 => unsafe { (*cfg.encode_codec_config.av1).idr_period = u32::MAX },
            Codec::H264 => unsafe { (*cfg.encode_codec_config.h264).idr_period = u32::MAX },
        }
        let encoder = session
            .init_encoder(init_params(codec, width, height, cfg))
            .map_err(|e| anyhow!("NVENC wouldn't start: {e:?}"))?;
        let input = texture(device, width, height)?;
        // (NVENC's ARGB is the byte order Windows calls BGRA.)
        let registered = encoder
            .register_resource_dx11(&input, NVencBufferFormat::ARGB, 0)
            .map_err(|e| anyhow!("NVENC wouldn't take the texture: {e:?}"))?;
        let output = encoder
            .create_bitstream_buffer()
            .map_err(|e| anyhow!("NVENC's output: {e:?}"))?;
        Ok(Self {
            input,
            codec,
            width,
            height,
            registered,
            output,
            encoder,
            frame_index: 0,
            config,
            bitrate,
        })
    }

    /// Encodes at about `bitrate` bits a second from the next frame on, as
    /// the picture goes on: nothing is done for a change too small to see.
    pub fn set_bitrate(&mut self, bitrate: u32) -> Result<()> {
        let step = self.bitrate / 25;
        if bitrate.abs_diff(self.bitrate) <= step {
            return Ok(());
        }
        let cfg = &mut self.config.preset_cfg;
        set_rate(cfg, bitrate);
        self.encoder
            .reconfigure(init_params(self.codec, self.width, self.height, cfg))
            .map_err(|e| anyhow!("NVENC wouldn't change its bitrate: {e:?}"))?;
        self.bitrate = bitrate;
        Ok(())
    }

    /// Encodes what's in `input` now, as a key frame (with the stream's
    /// headers before it, so the phone can start from it: H.264's SPS and
    /// PPS, AV1's sequence header) if `key`. Hands back the frame: H.264 as
    /// Annex B (each NAL unit after a start code), AV1 as OBUs.
    pub fn encode(&mut self, key: bool) -> Result<Vec<u8>> {
        let flags = if key {
            NVencPicFlags::ForceIDR as u32 | NVencPicFlags::OutputSpspps as u32
        } else {
            0
        };
        self.encoder
            .encode_picture_flags(
                &self.registered,
                &self.output,
                self.frame_index,
                self.frame_index as u64,
                NVencBufferFormat::ARGB,
                NVencPicStruct::Frame,
                NVencPicType::P,
                flags,
            )
            .map_err(|e| anyhow!("encoding failed: {e:?}"))?;
        self.frame_index += 1;
        let lock = self
            .output
            .try_lock(true)
            .map_err(|e| anyhow!("NVENC's output: {e:?}"))?;
        Ok(lock.as_slice().to_vec())
    }
}
