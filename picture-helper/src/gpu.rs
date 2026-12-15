//! The graphics card's side: the LG and the card it's on, a Direct3D 11
//! device there with high priority, the textures the encoder reads, and
//! the scaler that shrinks a 5K2K LG to a width the encoder takes.

use anyhow::{Context, Result, anyhow};
use windows::Win32::Foundation::{HANDLE, HMODULE};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_UNKNOWN;
use windows::Win32::Graphics::Direct3D11::{
    D3D11_BIND_RENDER_TARGET, D3D11_BIND_SHADER_RESOURCE, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
    D3D11_SDK_VERSION, D3D11_TEX2D_VPIV, D3D11_TEX2D_VPOV, D3D11_TEXTURE2D_DESC,
    D3D11_USAGE_DEFAULT, D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE, D3D11_VIDEO_PROCESSOR_CONTENT_DESC,
    D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC, D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC_0,
    D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC, D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC_0,
    D3D11_VIDEO_PROCESSOR_STREAM, D3D11_VIDEO_USAGE_OPTIMAL_SPEED, D3D11_VPIV_DIMENSION_TEXTURE2D,
    D3D11_VPOV_DIMENSION_TEXTURE2D, D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext,
    ID3D11Multithread, ID3D11Texture2D, ID3D11VideoContext, ID3D11VideoDevice,
    ID3D11VideoProcessor, ID3D11VideoProcessorInputView, ID3D11VideoProcessorOutputView,
};
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_RATIONAL, DXGI_SAMPLE_DESC,
};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, IDXGIAdapter1, IDXGIDevice, IDXGIFactory1,
};
use windows::Win32::Graphics::Gdi::HMONITOR;
use windows::Win32::Media::timeBeginPeriod;
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
use windows::Win32::System::Threading::GetCurrentProcess;
use windows::Win32::UI::HiDpi::{
    DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext,
};
use windows::core::{BOOL, Interface, s, w};

use crate::FRAME_RATE;
use crate::encode::Codec;

/// Settings for the whole process, first thing: the monitors' real sizes
/// (without this Windows scales them: the 4K LG at 150% came out as
/// 2560x1440), and waits timed to the millisecond.
pub fn set_up_process() {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let _ = timeBeginPeriod(1);
    }
}

/// The LG: the monitor with the most pixels (or the one asked for: see
/// `find_lg`), with the graphics card it's on.
pub struct Lg {
    pub adapter: IDXGIAdapter1,
    pub monitor: HMONITOR,
    pub width: u32,
    pub height: u32,
}

impl Lg {
    /// The size sent in `codec`: the LG's own, or shrunk to the widest the
    /// encoder takes, even numbers both (video sizes must be even).
    pub fn sent_size(&self, codec: Codec) -> (u32, u32) {
        let even = |n: u32| n / 2 * 2;
        let most = codec.most_width();
        if self.width <= most {
            (even(self.width), even(self.height))
        } else {
            (
                most,
                even((self.height as u64 * most as u64 / self.width as u64) as u32),
            )
        }
    }
}

/// The monitor `IRIS_PICTURE_MONITOR` names by its Windows device name
/// (`\\.\DISPLAY2`, as the PC app's `monitors()` gives it: the HP, for the
/// PC app's HP view), or else the LG, the one with the most pixels. A name
/// no monitor has also gives the LG, with a line saying so.
pub fn find_lg() -> Result<Lg> {
    let wanted = std::env::var("IRIS_PICTURE_MONITOR")
        .ok()
        .filter(|name| !name.is_empty());
    if let Some(name) = &wanted {
        match find_output(|device, _, _| device.eq_ignore_ascii_case(name))? {
            Some(monitor) => return Ok(monitor),
            // stderr: `serve`'s stdout is its messages to the PC app.
            None => eprintln!("No monitor called {name}; sending the LG"),
        }
    }
    let mut most = 0;
    find_output(|_, width, height| {
        // Each monitor bigger than all before it is taken, so the last
        // taken is the biggest.
        let bigger = width * height > most;
        if bigger {
            most = width * height;
        }
        bigger
    })?
    .ok_or_else(|| anyhow!("Windows lists no monitor"))
}

/// The last monitor `take` (given its device name, width and height) says
/// yes to, in Windows' order.
fn find_output(mut take: impl FnMut(&str, u32, u32) -> bool) -> Result<Option<Lg>> {
    let factory: IDXGIFactory1 = unsafe { CreateDXGIFactory1()? };
    let mut best: Option<Lg> = None;
    // (`EnumAdapters1` and `EnumOutputs` fail once past the last one.)
    for a in 0.. {
        let Ok(adapter) = (unsafe { factory.EnumAdapters1(a) }) else {
            break;
        };
        for o in 0.. {
            let Ok(output) = (unsafe { adapter.EnumOutputs(o) }) else {
                break;
            };
            let desc = unsafe { output.GetDesc()? };
            let r = desc.DesktopCoordinates;
            let (width, height) = ((r.right - r.left) as u32, (r.bottom - r.top) as u32);
            // The name ends at its first nul.
            let name = &desc.DeviceName;
            let end = name.iter().position(|&c| c == 0).unwrap_or(name.len());
            let device = String::from_utf16_lossy(&name[..end]);
            if take(&device, width, height) {
                best = Some(Lg {
                    adapter: adapter.clone(),
                    monitor: desc.Monitor,
                    width,
                    height,
                });
            }
        }
    }
    Ok(best)
}

pub fn device_on(adapter: &IDXGIAdapter1) -> Result<(ID3D11Device, ID3D11DeviceContext)> {
    let mut device = None;
    let mut context = None;
    unsafe {
        D3D11CreateDevice(
            adapter,
            D3D_DRIVER_TYPE_UNKNOWN,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            Some(&mut context),
        )?;
    }
    let device = device.context("no D3D11 device")?;
    // Windows' capture calls in from its own threads.
    // (It answers whether it was on before.)
    let _ = unsafe {
        device
            .cast::<ID3D11Multithread>()?
            .SetMultithreadProtected(true)
    };
    Ok((device, context.context("no D3D11 context")?))
}

/// Asks Windows to put this process's work on the graphics card ahead of
/// a game's, as Apollo does: "high" (Apollo's "realtime" can freeze
/// NVIDIA's encoder with hardware-accelerated GPU scheduling on). Says how
/// it went, on stderr; carries on either way.
pub fn raise_gpu_priority(device: &ID3D11Device) {
    const HIGH: i32 = 4; // D3DKMT_SCHEDULINGPRIORITYCLASS_HIGH
    unsafe {
        let set = LoadLibraryW(w!("gdi32.dll"))
            .ok()
            .and_then(|gdi| GetProcAddress(gdi, s!("D3DKMTSetProcessSchedulingPriorityClass")));
        match set {
            Some(set) => {
                let set: extern "system" fn(HANDLE, i32) -> i32 = std::mem::transmute(set);
                let status = set(GetCurrentProcess(), HIGH);
                if status != 0 {
                    eprintln!("GPU priority high: refused (NTSTATUS {status:#x})");
                }
            }
            None => eprintln!("GPU priority high: Windows doesn't offer it"),
        }
        if let Err(e) = device
            .cast::<IDXGIDevice>()
            .and_then(|d| d.SetGPUThreadPriority(7))
        {
            eprintln!("GPU thread priority 7: refused ({e})");
        }
    }
}

/// A BGRA texture on the card, `width` x `height`.
pub fn texture(device: &ID3D11Device, width: u32, height: u32) -> Result<ID3D11Texture2D> {
    let desc = D3D11_TEXTURE2D_DESC {
        Width: width,
        Height: height,
        MipLevels: 1,
        ArraySize: 1,
        Format: DXGI_FORMAT_B8G8R8A8_UNORM,
        SampleDesc: DXGI_SAMPLE_DESC {
            Count: 1,
            Quality: 0,
        },
        Usage: D3D11_USAGE_DEFAULT,
        BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32,
        CPUAccessFlags: 0,
        MiscFlags: 0,
    };
    let mut texture = None;
    unsafe { device.CreateTexture2D(&desc, None, Some(&mut texture))? };
    texture.context("no texture")
}

/// Shrinks one texture into another on the card, with its video processor
/// (the fixed-function scaler video players use).
pub struct Scaler {
    context: ID3D11VideoContext,
    processor: ID3D11VideoProcessor,
    input: ID3D11VideoProcessorInputView,
    output: ID3D11VideoProcessorOutputView,
}

impl Scaler {
    /// From `from` to `to`, whose sizes are fixed from now on.
    pub fn new(
        device: &ID3D11Device,
        context: &ID3D11DeviceContext,
        from: &ID3D11Texture2D,
        to: &ID3D11Texture2D,
    ) -> Result<Self> {
        let size = |t: &ID3D11Texture2D| {
            let mut desc = D3D11_TEXTURE2D_DESC::default();
            unsafe { t.GetDesc(&mut desc) };
            (desc.Width, desc.Height)
        };
        let ((in_w, in_h), (out_w, out_h)) = (size(from), size(to));
        let rate = DXGI_RATIONAL {
            Numerator: FRAME_RATE,
            Denominator: 1,
        };
        let video: ID3D11VideoDevice = device.cast()?;
        unsafe {
            let kinds =
                video.CreateVideoProcessorEnumerator(&D3D11_VIDEO_PROCESSOR_CONTENT_DESC {
                    InputFrameFormat: D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE,
                    InputFrameRate: rate,
                    InputWidth: in_w,
                    InputHeight: in_h,
                    OutputFrameRate: rate,
                    OutputWidth: out_w,
                    OutputHeight: out_h,
                    Usage: D3D11_VIDEO_USAGE_OPTIMAL_SPEED,
                })?;
            let processor = video.CreateVideoProcessor(&kinds, 0)?;
            let mut input = None;
            video.CreateVideoProcessorInputView(
                from,
                &kinds,
                &D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC {
                    FourCC: 0,
                    ViewDimension: D3D11_VPIV_DIMENSION_TEXTURE2D,
                    Anonymous: D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC_0 {
                        Texture2D: D3D11_TEX2D_VPIV {
                            MipSlice: 0,
                            ArraySlice: 0,
                        },
                    },
                },
                Some(&mut input),
            )?;
            let mut output = None;
            video.CreateVideoProcessorOutputView(
                to,
                &kinds,
                &D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC {
                    ViewDimension: D3D11_VPOV_DIMENSION_TEXTURE2D,
                    Anonymous: D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC_0 {
                        Texture2D: D3D11_TEX2D_VPOV { MipSlice: 0 },
                    },
                },
                Some(&mut output),
            )?;
            Ok(Self {
                context: context.cast()?,
                processor,
                input: input.context("no scaler input")?,
                output: output.context("no scaler output")?,
            })
        }
    }

    /// Shrinks what's in `from` now into `to`.
    pub fn scale(&self) -> Result<()> {
        let stream = D3D11_VIDEO_PROCESSOR_STREAM {
            Enable: BOOL(1),
            pInputSurface: std::mem::ManuallyDrop::new(Some(self.input.clone())),
            ..Default::default()
        };
        let streams = [stream];
        let done = unsafe {
            self.context
                .VideoProcessorBlt(&self.processor, &self.output, 0, &streams)
        };
        // The stream held a reference to the input view; give it back.
        let [mut stream] = streams;
        unsafe { std::mem::ManuallyDrop::drop(&mut stream.pInputSurface) };
        done.map_err(Into::into)
    }
}
