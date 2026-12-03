//! The picture's set-up, shared by `measure` and `serve`: the LG, a device
//! on its graphics card with high priority, the encoder at the size sent,
//! and the capture.

use anyhow::Result;
use windows::Win32::Graphics::Direct3D11::{ID3D11DeviceContext, ID3D11Texture2D};

use crate::capture::Capture;
use crate::encode::{Codec, Encoder};
use crate::gpu::{self, Lg, Scaler};

pub struct Picture {
    pub lg: Lg,
    pub capture: Capture,
    pub feed: Feed,
}

/// Puts each frame into the encoder: copied, or shrunk first when the LG is
/// wider than the encoder takes.
pub struct Feed {
    context: ID3D11DeviceContext,
    pub encoder: Encoder,
    /// For a wide LG: a texture the LG's size each frame is copied into,
    /// and the scaler from it into the encoder's.
    shrink: Option<(ID3D11Texture2D, Scaler)>,
}

impl Feed {
    /// Puts `frame` (the LG's size) into the encoder's input.
    pub fn take(&self, frame: &ID3D11Texture2D) -> Result<()> {
        match &self.shrink {
            Some((whole, scaler)) => {
                unsafe { self.context.CopyResource(whole, frame) };
                scaler.scale()
            }
            None => {
                unsafe { self.context.CopyResource(&self.encoder.input, frame) };
                Ok(())
            }
        }
    }
}

/// Sets the picture up in `codec` at `bitrate` bits a second, capturing
/// from now on.
pub fn start(codec: Codec, bitrate: u32) -> Result<Picture> {
    let lg = gpu::find_lg()?;
    let (device, context) = gpu::device_on(&lg.adapter)?;
    gpu::raise_gpu_priority(&device);
    let (width, height) = lg.sent_size(codec);
    let encoder = Encoder::new(&device, codec, width, height, bitrate)?;
    let shrink = if (width, height) == (lg.width, lg.height) {
        None
    } else {
        let whole = gpu::texture(&device, lg.width, lg.height)?;
        let scaler = Scaler::new(&device, &context, &whole, &encoder.input)?;
        Some((whole, scaler))
    };
    let capture = Capture::start(&device, &lg)?;
    Ok(Picture {
        lg,
        capture,
        feed: Feed {
            context,
            encoder,
            shrink,
        },
    })
}
