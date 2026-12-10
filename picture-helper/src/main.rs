//! Iris's picture helper: captures the LG
//! and encodes it on the graphics card, the way Apollo does, so a game
//! using the card can't hold the picture back (Chromium's capture managed
//! about 32 frames a second beside one; see research/gpu-capture.md).
//!
//! - `iris-picture serve`: sends the picture to the phone app by WebRTC,
//!   for the PC app (serve.rs says how they talk).
//! - `iris-picture measure [seconds] [file]`: captures and encodes without
//!   sending, and prints each second how many frames came and went and how
//!   long encoding took. With a file, the first 10 seconds of video go
//!   there (H.264 as Annex B, AV1 as OBUs), to check the picture with ffplay.
//! - `iris-picture mic-test [seconds] [device]`: plays a tone into the virtual
//!   mic the phone's mic goes to (mic.rs), or the device named, to check that
//!   path without the phone.
//!
//! AV1 is preferred, H.264 the fallback; `IRIS_PICTURE_CODEC=h264` (or
//! `av1`) allows only that one, to compare them.

mod capture;
mod encode;
mod gpu;
mod mic;
mod picture;
mod rate;
mod serve;
mod slow_link;
mod sound;

use std::fs::File;
use std::io::Write;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail};
use windows::Win32::System::Threading::{
    GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_HIGHEST,
};

use crate::capture::Tick;
use crate::encode::Codec;

/// The picture's frames a second, at most.
pub const FRAME_RATE: u32 = 60;

/// The codecs allowed, most wanted first: `IRIS_PICTURE_CODEC` names one,
/// or both, AV1 first.
pub fn codecs_allowed() -> Result<Vec<Codec>> {
    match std::env::var("IRIS_PICTURE_CODEC").ok().as_deref() {
        None | Some("") => Ok(vec![Codec::Av1, Codec::H264]),
        Some("av1") => Ok(vec![Codec::Av1]),
        Some("h264") => Ok(vec![Codec::H264]),
        Some(other) => bail!("IRIS_PICTURE_CODEC must be av1 or h264, not {other}"),
    }
}
/// The encoder's bitrate while measuring, in bits a second.
const MEASURE_BITRATE: u32 = 40_000_000;
/// How many seconds of H.264 go to the file, when one is given.
const SAVED_SECONDS: u64 = 10;

fn main() -> Result<()> {
    gpu::set_up_process();
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("serve") => serve::serve(),
        Some("measure") => {
            let seconds = match args.get(2) {
                Some(given) => given.parse().context("seconds must be a whole number")?,
                None => 30,
            };
            measure(seconds, args.get(3).map(String::as_str))
        }
        Some("mic-test") => {
            let seconds = match args.get(2) {
                Some(given) => given.parse().context("seconds must be a whole number")?,
                None => 10,
            };
            mic::test(seconds, args.get(3).cloned())
        }
        _ => bail!(
            "usage: iris-picture serve | iris-picture measure [seconds] [file] | iris-picture mic-test [seconds] [device]"
        ),
    }
}

/// One second's counts.
#[derive(Default)]
struct Second {
    new: u32,
    repeated: u32,
    bytes: usize,
    encode_ms: f64,
    longest_encode_ms: f64,
    longest_gap_ms: f64,
}

fn measure(seconds: u64, file: Option<&str>) -> Result<()> {
    let _ = unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST) };
    let picture::Picture {
        lg,
        capture,
        mut feed,
    } = picture::start(codecs_allowed()?[0], MEASURE_BITRATE)?;
    println!(
        "LG: {}x{}, sent at {}x{} in {}",
        lg.width,
        lg.height,
        feed.encoder.width,
        feed.encoder.height,
        feed.encoder.codec.name()
    );
    let mut saved = match file {
        Some(path) => Some(File::create(path).with_context(|| format!("can't write {path}"))?),
        None => None,
    };
    let started = Instant::now();
    let mut second = Second::default();
    let mut second_started = Instant::now();
    let mut last_new: Option<Instant> = None;
    capture.run(
        || started.elapsed() < Duration::from_secs(seconds),
        |tick| {
            let begun = Instant::now();
            match tick {
                Tick::New(texture) => {
                    feed.take(texture)?;
                    second.new += 1;
                    if let Some(last) = last_new {
                        let gap = (begun - last).as_secs_f64() * 1000.0;
                        second.longest_gap_ms = second.longest_gap_ms.max(gap);
                    }
                    last_new = Some(begun);
                }
                Tick::Repeat => second.repeated += 1,
            }
            let bytes = feed.encoder.encode(false)?;
            if let Some(out) = saved.as_mut()
                && started.elapsed() < Duration::from_secs(SAVED_SECONDS)
            {
                out.write_all(&bytes)?;
            }
            second.bytes += bytes.len();
            let ms = begun.elapsed().as_secs_f64() * 1000.0;
            second.encode_ms += ms;
            second.longest_encode_ms = second.longest_encode_ms.max(ms);
            if second_started.elapsed() >= Duration::from_secs(1) {
                let (came, skipped) = capture.take_counts();
                let n = (second.new + second.repeated).max(1) as f64;
                println!(
                    "{:>3} s: {} from Windows, {} encoded (longest gap {:.1} ms), {} repeated, copy+encode {:.1} ms (longest {:.1}), {:.1} Mbps{}",
                    started.elapsed().as_secs(),
                    came,
                    second.new,
                    second.longest_gap_ms,
                    second.repeated,
                    second.encode_ms / n,
                    second.longest_encode_ms,
                    second.bytes as f64 * 8.0 / 1e6,
                    if skipped > 0 {
                        format!(", {skipped} frames of another size skipped")
                    } else {
                        String::new()
                    },
                );
                second = Second::default();
                second_started = Instant::now();
            }
            Ok(())
        },
    )
}
