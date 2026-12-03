//! Iris's picture helper (a trial, branch try/gpu-picture): captures the LG
//! and encodes it on the graphics card, the way Apollo does, so a game
//! using the card can't hold the picture back (Chromium's capture managed
//! about 32 frames a second beside one; see research/gpu-capture.md).
//!
//! For now it only measures: `iris-picture measure [seconds] [file.h264]`
//! captures the LG with Windows Graphics Capture, copies each frame on the
//! card into a texture NVIDIA's encoder reads, encodes it as H.264, and
//! prints each second how many frames came and went and how long encoding
//! took. With a file, the first 10 seconds of H.264 go there, to check the
//! picture with ffplay.

use std::fs::File;
use std::io::Write;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use anyhow::{Context, Result, anyhow, bail};
use nvenc::session::{InitParams, Session};
use nvenc::sys::enums::{
    NVencBufferFormat, NVencParamsRcMode, NVencPicStruct, NVencPicType, NVencTuningInfo,
};
use nvenc::sys::guids::{NV_ENC_CODEC_H264_GUID, NV_ENC_PRESET_P1_GUID};
use windows::Foundation::{TimeSpan, TypedEventHandler};
use windows::Graphics::Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Win32::Foundation::{HANDLE, HMODULE};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_UNKNOWN;
use windows::Win32::Graphics::Direct3D11::{
    D3D11_BIND_RENDER_TARGET, D3D11_BIND_SHADER_RESOURCE, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
    D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC, D3D11_USAGE_DEFAULT, D3D11CreateDevice, ID3D11Device,
    ID3D11DeviceContext, ID3D11Multithread, ID3D11Texture2D,
};
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, IDXGIAdapter1, IDXGIDevice, IDXGIFactory1,
};
use windows::Win32::Graphics::Gdi::HMONITOR;
use windows::Win32::Media::timeBeginPeriod;
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
use windows::Win32::System::Threading::{
    GetCurrentProcess, GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_HIGHEST,
};
use windows::Win32::System::WinRT::Direct3D11::{
    CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess,
};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
use windows::Win32::UI::HiDpi::{
    DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext,
};
use windows::core::{IInspectable, Interface, s, w};

/// The most frames a second asked of Windows' capture: the picture's rate.
const FRAME_RATE: u32 = 60;
/// How many frames' credit can build up (see the loop in `measure`).
const CREDIT_CAP: f64 = 1.5;
/// The encoder's bitrate while measuring, in bits a second.
const BITRATE: u32 = 40_000_000;
/// How many seconds of H.264 go to the file, when one is given.
const SAVED_SECONDS: u64 = 10;

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("measure") => {
            let seconds = match args.get(2) {
                Some(given) => given.parse().context("seconds must be a whole number")?,
                None => 30,
            };
            measure(seconds, args.get(3).map(String::as_str))
        }
        _ => bail!("usage: iris-picture measure [seconds] [file.h264]"),
    }
}

/// The LG: the monitor with the most pixels, with the graphics card it's on.
struct Lg {
    adapter: IDXGIAdapter1,
    monitor: HMONITOR,
    width: u32,
    height: u32,
}

fn find_lg() -> Result<Lg> {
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
            if best
                .as_ref()
                .is_none_or(|b| width * height > b.width * b.height)
            {
                best = Some(Lg {
                    adapter: adapter.clone(),
                    monitor: desc.Monitor,
                    width,
                    height,
                });
            }
        }
    }
    best.ok_or_else(|| anyhow!("Windows lists no monitor"))
}

fn device_on(adapter: &IDXGIAdapter1) -> Result<(ID3D11Device, ID3D11DeviceContext)> {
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
/// it went; carries on either way.
fn raise_gpu_priority(device: &ID3D11Device) {
    const HIGH: i32 = 4; // D3DKMT_SCHEDULINGPRIORITYCLASS_HIGH
    unsafe {
        let set = LoadLibraryW(w!("gdi32.dll"))
            .ok()
            .and_then(|gdi| GetProcAddress(gdi, s!("D3DKMTSetProcessSchedulingPriorityClass")));
        match set {
            Some(set) => {
                let set: extern "system" fn(HANDLE, i32) -> i32 = std::mem::transmute(set);
                let status = set(GetCurrentProcess(), HIGH);
                println!(
                    "GPU priority high: {}",
                    if status == 0 {
                        "yes".into()
                    } else {
                        format!("refused (NTSTATUS {status:#x})")
                    }
                );
            }
            None => println!("GPU priority high: Windows doesn't offer it"),
        }
        match device
            .cast::<IDXGIDevice>()
            .and_then(|d| d.SetGPUThreadPriority(7))
        {
            Ok(()) => println!("GPU thread priority 7: yes"),
            Err(e) => println!("GPU thread priority 7: refused ({e})"),
        }
    }
}

/// A texture on the card the size of the LG, which NVIDIA's encoder reads.
fn encoder_texture(device: &ID3D11Device, width: u32, height: u32) -> Result<ID3D11Texture2D> {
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

/// One second's counts.
#[derive(Default)]
struct Second {
    from_windows: u32,
    frames: u32,
    bytes: usize,
    encode_ms: f64,
    longest_encode_ms: f64,
    longest_gap_ms: f64,
}

fn measure(seconds: u64, file: Option<&str>) -> Result<()> {
    unsafe {
        // Real pixels: without this Windows scales the monitors' sizes
        // (the 4K LG at 150% came out as 2560x1440).
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let _ = timeBeginPeriod(1);
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
    }
    let lg = find_lg()?;
    println!("LG: {}x{}", lg.width, lg.height);
    let (device, context) = device_on(&lg.adapter)?;
    raise_gpu_priority(&device);

    // The encoder: NVIDIA's fastest preset, tuned for the lowest delay, a
    // steady bitrate, no B-frames and no key frames but the first.
    let session = Session::open_dx(&device).map_err(|e| anyhow!("NVENC wouldn't open: {e:?}"))?;
    let (session, mut config) = session
        .get_encode_preset_config_ex(
            NV_ENC_CODEC_H264_GUID,
            NV_ENC_PRESET_P1_GUID,
            NVencTuningInfo::UltraLowLatency,
        )
        .map_err(|e| anyhow!("NVENC's preset: {e:?}"))?;
    config.preset_cfg.rc_params.rate_control_mode = NVencParamsRcMode::CBR;
    config.preset_cfg.rc_params.average_bit_rate = BITRATE;
    config.preset_cfg.gop_len = u32::MAX;
    config.preset_cfg.frame_interval_p = 1;
    let encoder = session
        .init_encoder(InitParams {
            encode_guid: NV_ENC_CODEC_H264_GUID,
            preset_guid: NV_ENC_PRESET_P1_GUID,
            aspect_ratio: [lg.width, lg.height],
            encode_config: &mut config.preset_cfg,
            tuning_info: NVencTuningInfo::UltraLowLatency,
            buffer_format: NVencBufferFormat::ARGB,
            frame_rate: [FRAME_RATE, 1],
            resolution: [lg.width, lg.height],
            enable_ptd: true,
            max_encoder_resolution: [0, 0],
        })
        .map_err(|e| anyhow!("NVENC wouldn't start: {e:?}"))?;
    let input = encoder_texture(&device, lg.width, lg.height)?;
    // (NVENC's ARGB is the byte order Windows calls BGRA.)
    let registered = encoder
        .register_resource_dx11(&input, NVencBufferFormat::ARGB, 0)
        .map_err(|e| anyhow!("NVENC wouldn't take the texture: {e:?}"))?;
    let output = encoder
        .create_bitstream_buffer()
        .map_err(|e| anyhow!("NVENC's output: {e:?}"))?;

    // Windows' capture of the LG, at most FRAME_RATE frames a second (it
    // hands over a frame only when something changed), with the cursor and
    // without the yellow border.
    let interop = windows::core::factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?;
    let item: GraphicsCaptureItem = unsafe { interop.CreateForMonitor(lg.monitor)? };
    let d3d: IDirect3DDevice =
        unsafe { CreateDirect3D11DeviceFromDXGIDevice(&device.cast::<IDXGIDevice>()?)? }.cast()?;
    let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
        &d3d,
        DirectXPixelFormat::B8G8R8A8UIntNormalized,
        2,
        item.Size()?,
    )?;
    let capture = pool.CreateCaptureSession(&item)?;
    let _ = capture.SetIsBorderRequired(false);
    capture.SetIsCursorCaptureEnabled(true)?;
    // As often as the LG changes, up to its own refresh rate (165 Hz): the
    // loop below takes the newest at each of its own FRAME_RATE ticks. (A
    // limit of 1/60 s here gave about 52: Windows rounds up to the LG's
    // next refresh, 18 ms. Microsoft: it must be set to something non-zero.)
    capture.SetMinUpdateInterval(TimeSpan { Duration: 10_000 })?;

    // Each new frame wakes the loop below at once.
    let arrived = Arc::new((Mutex::new(false), Condvar::new()));
    let wake = arrived.clone();
    pool.FrameArrived(
        &TypedEventHandler::<Direct3D11CaptureFramePool, IInspectable>::new(move |_, _| {
            let (flag, signal) = &*wake;
            *flag.lock().unwrap() = true;
            signal.notify_one();
            Ok(())
        }),
    )?;
    capture.StartCapture()?;

    let mut saved = match file {
        Some(path) => Some(File::create(path).with_context(|| format!("can't write {path}"))?),
        None => None,
    };
    let started = Instant::now();
    let mut second = Second::default();
    let mut second_started = Instant::now();
    let mut frame_index = 0usize;
    let mut skipped_sizes = 0u32;
    // Each new frame is encoded as it comes, up to FRAME_RATE a second on
    // average: a credit that grows by one frame each 1/FRAME_RATE s, up to
    // CREDIT_CAP, and pays for each frame. A game at 60 a second gets all
    // its frames even when one comes up to half a tick early; the desktop at
    // the LG's 165 gets 60 evenly spread. (A fixed 60 Hz timer of our own
    // beat against a game's 60: some ticks found two frames and dropped one,
    // others none, 41 to 61 a second.)
    let mut credit = 1.0f64;
    let mut credited = Instant::now();
    let mut last_encoded: Option<Instant> = None;
    let mut newest = None;
    while started.elapsed() < Duration::from_secs(seconds) {
        {
            let (flag, signal) = &*arrived;
            let mut has = flag.lock().unwrap();
            // With a frame waiting, until the credit pays for it; otherwise
            // until a frame comes (or the second's report is due).
            let wait = if newest.is_some() {
                Duration::from_secs_f64(((1.0 - credit) / FRAME_RATE as f64).max(0.0))
            } else {
                Duration::from_millis(100)
            };
            if !*has && !wait.is_zero() {
                has = signal.wait_timeout(has, wait).unwrap().0;
            }
            *has = false;
        }
        // Every frame waiting, oldest first; only the newest is kept.
        while let Ok(frame) = pool.TryGetNextFrame() {
            second.from_windows += 1;
            newest = Some(frame);
        }
        let now = Instant::now();
        credit = (credit + (now - credited).as_secs_f64() * FRAME_RATE as f64).min(CREDIT_CAP);
        credited = now;
        if credit < 1.0 {
            continue;
        }
        if let Some(frame) = newest.take() {
            credit -= 1.0;
            if let Some(last) = last_encoded {
                let gap = (now - last).as_secs_f64() * 1000.0;
                second.longest_gap_ms = second.longest_gap_ms.max(gap);
            }
            last_encoded = Some(now);
            let begun = Instant::now();
            let texture: ID3D11Texture2D = unsafe {
                frame
                    .Surface()?
                    .cast::<IDirect3DDxgiInterfaceAccess>()?
                    .GetInterface()?
            };
            let mut desc = D3D11_TEXTURE2D_DESC::default();
            unsafe { texture.GetDesc(&mut desc) };
            if desc.Width != lg.width || desc.Height != lg.height {
                skipped_sizes += 1;
            } else {
                unsafe { context.CopyResource(&input, &texture) };
                drop(frame);
                encoder
                    .encode_picture(
                        &registered,
                        &output,
                        frame_index,
                        frame_index as u64,
                        NVencBufferFormat::ARGB,
                        NVencPicStruct::Frame,
                        NVencPicType::P,
                        None,
                    )
                    .map_err(|e| anyhow!("encoding failed: {e:?}"))?;
                let lock = output
                    .try_lock(true)
                    .map_err(|e| anyhow!("NVENC's output: {e:?}"))?;
                let bytes = lock.as_slice();
                if let Some(out) = saved.as_mut()
                    && started.elapsed() < Duration::from_secs(SAVED_SECONDS)
                {
                    out.write_all(bytes)?;
                }
                second.bytes += bytes.len();
                drop(lock);
                frame_index += 1;
                let ms = begun.elapsed().as_secs_f64() * 1000.0;
                second.frames += 1;
                second.encode_ms += ms;
                second.longest_encode_ms = second.longest_encode_ms.max(ms);
            }
        }
        if second_started.elapsed() >= Duration::from_secs(1) {
            let n = second.frames.max(1) as f64;
            println!(
                "{:>3} s: {} from Windows, {} encoded (longest gap {:.1} ms), copy+encode {:.1} ms (longest {:.1}), {:.1} Mbps{}",
                started.elapsed().as_secs(),
                second.from_windows,
                second.frames,
                second.longest_gap_ms,
                second.encode_ms / n,
                second.longest_encode_ms,
                second.bytes as f64 * 8.0 / 1e6,
                if skipped_sizes > 0 {
                    format!(", {skipped_sizes} frames of another size skipped")
                } else {
                    String::new()
                },
            );
            second = Second::default();
            second_started = Instant::now();
        }
    }
    capture.Close()?;
    pool.Close()?;
    Ok(())
}
