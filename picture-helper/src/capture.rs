//! Windows Graphics Capture of the LG, and the picture's pace: each new
//! frame as it comes, up to FRAME_RATE a second, and the last one again
//! while the LG is still.

use std::cell::Cell;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use anyhow::Result;
use windows::Foundation::{TimeSpan, TypedEventHandler};
use windows::Graphics::Capture::{
    Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession,
};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Win32::Graphics::Direct3D11::{D3D11_TEXTURE2D_DESC, ID3D11Device, ID3D11Texture2D};
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::System::WinRT::Direct3D11::{
    CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess,
};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
use windows::core::{IInspectable, Interface};

use crate::FRAME_RATE;
use crate::gpu::Lg;

/// How many frames' credit can build up (see `run`): enough that the wait
/// before the first repeat never wastes any, so the count stays at
/// FRAME_RATE. (At 1.5, with a video playing, 55 a second went.)
const CREDIT_CAP: f64 = 2.5;
/// While the LG is still, the last frame is sent again once this many
/// ticks have passed without a new one (then as the credit allows, a tick
/// apart), so the phone's view of it keeps moving smoothly: the phone can't
/// draw a frame again by itself. Not after just one, or a game's frame a
/// little late would lose its place to a repeat.
const FIRST_REPEAT_TICKS: f64 = 1.5;

/// What `run` hands over at each tick.
pub enum Tick<'a> {
    /// A new frame from Windows, the LG's size.
    New(&'a ID3D11Texture2D),
    /// Nothing new: send the last frame again.
    Repeat,
}

pub struct Capture {
    pool: Direct3D11CaptureFramePool,
    session: GraphicsCaptureSession,
    arrived: Arc<(Mutex<bool>, Condvar)>,
    size: (u32, u32),
    /// Frames Windows handed over, and frames of another size skipped
    /// (the LG's resolution changed), since `take_counts`.
    came: Cell<u32>,
    skipped: Cell<u32>,
}

impl Capture {
    /// Starts capturing the LG with the cursor and without the yellow
    /// border.
    pub fn start(device: &ID3D11Device, lg: &Lg) -> Result<Self> {
        let interop = windows::core::factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?;
        let item: GraphicsCaptureItem = unsafe { interop.CreateForMonitor(lg.monitor)? };
        let d3d: IDirect3DDevice =
            unsafe { CreateDirect3D11DeviceFromDXGIDevice(&device.cast::<IDXGIDevice>()?)? }
                .cast()?;
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &d3d,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            2,
            item.Size()?,
        )?;
        let session = pool.CreateCaptureSession(&item)?;
        let _ = session.SetIsBorderRequired(false);
        session.SetIsCursorCaptureEnabled(true)?;
        // As often as the LG changes, up to its own refresh rate (165 Hz):
        // `run` paces it. (A limit of 1/60 s here gave about 52: Windows
        // rounds up to the LG's next refresh, 18 ms. Microsoft: it must be
        // set to something non-zero.)
        session.SetMinUpdateInterval(TimeSpan { Duration: 10_000 })?;
        // Each new frame wakes `run` at once.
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
        session.StartCapture()?;
        Ok(Self {
            pool,
            session,
            arrived,
            size: (lg.width, lg.height),
            came: Cell::new(0),
            skipped: Cell::new(0),
        })
    }

    /// Frames Windows handed over, and frames of another size skipped,
    /// since the last call.
    pub fn take_counts(&self) -> (u32, u32) {
        (self.came.take(), self.skipped.take())
    }

    /// Hands each tick to `each` while `keep_going` says so (it's asked at
    /// least every 100 ms). Each new frame goes at once, paid for by a
    /// credit that grows by one frame each 1/FRAME_RATE s, up to
    /// CREDIT_CAP: a game at 60 a second gets all its frames even when
    /// one comes up to half a tick early, and the desktop at the LG's
    /// 165 Hz gets 60 evenly spread. Repeats are paid from the same credit,
    /// so they keep to its pace however late this thread wakes. (A fixed
    /// 60 Hz timer of our own beat against a game's 60: some ticks found
    /// two frames and dropped one, others none, 41 to 61 a second.)
    pub fn run(
        &self,
        keep_going: impl Fn() -> bool,
        mut each: impl FnMut(Tick) -> Result<()>,
    ) -> Result<()> {
        let period = 1.0 / FRAME_RATE as f64;
        let mut credit = 1.0f64;
        let mut credited = Instant::now();
        // When the last new frame went: repeats start FIRST_REPEAT_TICKS
        // after it (none before the first).
        let mut last_new: Option<Instant> = None;
        let mut newest = None;
        while keep_going() {
            {
                let now = Instant::now();
                // Until the credit pays for a frame; with none waiting, also
                // until a frame comes or the first repeat is due.
                let paid = Duration::from_secs_f64(((1.0 - credit) * period).max(0.0));
                let wait = if newest.is_some() {
                    paid
                } else if let Some(at) = last_new {
                    let first = at + Duration::from_secs_f64(period * FIRST_REPEAT_TICKS);
                    paid.max(first.saturating_duration_since(now))
                } else {
                    Duration::from_millis(100)
                }
                .min(Duration::from_millis(100));
                let (flag, signal) = &*self.arrived;
                let mut has = flag.lock().unwrap();
                if !*has && !wait.is_zero() {
                    has = signal.wait_timeout(has, wait).unwrap().0;
                }
                *has = false;
            }
            // Every frame waiting, oldest first; only the newest is kept.
            while let Ok(frame) = self.pool.TryGetNextFrame() {
                self.came.set(self.came.get() + 1);
                newest = Some(frame);
            }
            let now = Instant::now();
            credit = (credit + (now - credited).as_secs_f64() / period).min(CREDIT_CAP);
            credited = now;
            if credit < 1.0 {
                continue;
            }
            if let Some(frame) = newest.take() {
                let texture: ID3D11Texture2D = unsafe {
                    frame
                        .Surface()?
                        .cast::<IDirect3DDxgiInterfaceAccess>()?
                        .GetInterface()?
                };
                let mut desc = D3D11_TEXTURE2D_DESC::default();
                unsafe { texture.GetDesc(&mut desc) };
                if (desc.Width, desc.Height) != self.size {
                    self.skipped.set(self.skipped.get() + 1);
                    continue;
                }
                credit -= 1.0;
                each(Tick::New(&texture))?;
                last_new = Some(now);
            } else if let Some(at) = last_new
                && now >= at + Duration::from_secs_f64(period * FIRST_REPEAT_TICKS)
            {
                credit -= 1.0;
                each(Tick::Repeat)?;
            }
        }
        Ok(())
    }
}

impl Drop for Capture {
    fn drop(&mut self) {
        let _ = self.session.Close();
        let _ = self.pool.Close();
    }
}
