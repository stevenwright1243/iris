//! The phone's mic: its Opus packets, as WebRTC hands them over, decoded
//! and played into a virtual mic's playback end, so Windows' apps hear the
//! phone at the other end. Steam's is the one used: what's played into
//! "Speakers (Steam Streaming Microphone)" comes out of "Microphone (Steam
//! Streaming Microphone)" (.scratch/phone-mic/spec.md).
//!
//! A thread of its own plays it. The device is opened when the first
//! packet comes and closed after a while without any, so it's held only
//! while the phone's mic is on.

use std::collections::VecDeque;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::{Result, anyhow};
use opus_pure::OpusDecoder;
use wasapi::{
    AudioClient, AudioRenderClient, DeviceEnumerator, Direction, SampleType, StreamMode,
    WaveFormat, initialize_mta,
};

/// The virtual mic's playback end.
pub const DEVICE: &str = "Speakers (Steam Streaming Microphone)";
/// Opus's rate, and the rate played at (Windows converts to the device's).
const RATE: usize = 48_000;
/// The most samples one Opus packet holds: 120 ms.
const MOST_IN_PACKET: usize = 5_760;
/// Sound held before playing starts, or starts again after running dry:
/// 60 ms, three of WebRTC's usual packets. Vibepollo holds two, but with
/// two `mic-test` ran dry every few seconds into Steam's device, a 22 ms
/// gap now and then; with three, none in 11 s (2026-12-09).
const PREBUFFER: usize = RATE * 60 / 1000;
/// Each time it runs dry, what's held grows by this much, up to
/// MOST_PREBUFFER: a phone connection's unevenness needs more than home
/// Wi-Fi's.
const PREBUFFER_STEP: usize = RATE * 20 / 1000;
const MOST_PREBUFFER: usize = RATE * 160 / 1000;
/// This much waiting (in the device and here) beyond what's held, as after
/// a stall, and the oldest here is cut.
const MOST_OVER: usize = RATE * 100 / 1000;
/// How much faster it plays for each sample waiting over what's held (or
/// slower, for each under): 1.2% at 20 ms, about what a Galaxy S24 sends
/// over 50 packets a second (50.6, 2026-12-09). Cutting that instead
/// skipped every couple of seconds.
const PACE_GAIN: f64 = 0.012 / (RATE as f64 * 0.020);
/// The most it's sped up or slowed down, too little to hear.
const MOST_PACE: f64 = 0.03;
/// The device's own buffer: 100 ms, in 100-ns units; what's in it is what
/// plays next.
const DEVICE_BUFFER_HNS: i64 = 1_000_000;
/// With no packet for this long, the device is closed.
const IDLE: Duration = Duration::from_secs(2);
/// How often a device that wouldn't open is tried again.
const RETRY: Duration = Duration::from_secs(1);

/// One packet from the phone, and whether any were lost before it.
pub struct Arrival {
    pub data: Vec<u8>,
    pub contiguous: bool,
}

/// What happened since the last look, for the log and the PC app.
#[derive(Default, Clone, Copy)]
pub struct Counts {
    pub packets: u32,
    /// Gaps before a packet (each concealed as one lost packet).
    pub lost: u32,
    /// Times it ran dry and waited to fill again.
    pub dry: u32,
    /// Times too much was waiting and some was cut.
    pub cut: u32,
    /// The loudest sample, 0 (silence) to 1 (full scale).
    pub peak: f32,
    /// Whether the device is open now.
    pub playing: bool,
}

/// The mic's player, on its own thread.
pub struct Mic {
    tx: Sender<Arrival>,
    counts: Arc<Mutex<Counts>>,
}

impl Mic {
    /// Starts the player, playing into the device named `device`; it ends
    /// when this is dropped.
    pub fn start(device: String) -> Self {
        let (tx, rx) = mpsc::channel();
        let counts = Arc::new(Mutex::new(Counts::default()));
        let shared = counts.clone();
        std::thread::spawn(move || {
            if let Err(e) = play(&device, &rx, &shared) {
                eprintln!("the mic stopped: {e:#}");
            }
        });
        Self { tx, counts }
    }

    pub fn take(&self, arrival: Arrival) {
        let _ = self.tx.send(arrival);
    }

    /// The counts since the last call (the device's state as it is now).
    pub fn take_counts(&self) -> Counts {
        let mut counts = self.counts.lock().unwrap_or_else(|e| e.into_inner());
        let taken = *counts;
        *counts = Counts {
            playing: counts.playing,
            ..Counts::default()
        };
        taken
    }
}

/// The virtual mic's playback end, open.
struct Output {
    client: AudioClient,
    render: AudioRenderClient,
}

impl Output {
    fn open(name: &str) -> Result<Self> {
        let device = DeviceEnumerator::new()
            .and_then(|devices| devices.get_device_collection(Direction::Render))
            .and_then(|devices| devices.get_device_with_name(name))
            .map_err(|e| anyhow!("no {name} ({e})"))?;
        let mut client = device
            .get_iaudioclient()
            .map_err(|e| anyhow!("{name} wouldn't open ({e})"))?;
        // Stereo floats at 48 kHz, the same sound on both sides. Steam's
        // device hands sound on as it's given, and Windows would play mono
        // on the left only.
        let format = WaveFormat::new(32, 32, SampleType::Float, RATE, 2, None);
        client
            .initialize_client(
                &format,
                Direction::Render,
                StreamMode::PollingShared {
                    autoconvert: true,
                    buffer_duration_hns: DEVICE_BUFFER_HNS,
                },
                None,
            )
            .map_err(|e| anyhow!("{name} wouldn't start ({e})"))?;
        let render = client
            .get_audiorenderclient()
            .map_err(|e| anyhow!("{name} wouldn't start ({e})"))?;
        client
            .start_stream()
            .map_err(|e| anyhow!("{name} wouldn't start ({e})"))?;
        Ok(Self { client, render })
    }

    /// Samples handed to the device and not yet played.
    fn queued(&self) -> Result<usize> {
        Ok(self
            .client
            .get_current_padding()
            .map_err(|e| anyhow!("{e}"))? as usize)
    }

    /// Hands the device as much of `waiting` as it has room for, at `pace`.
    fn write(
        &self,
        waiting: &mut VecDeque<f32>,
        pace: &mut Pace,
        bytes: &mut Vec<u8>,
    ) -> Result<()> {
        let room = self
            .client
            .get_available_space_in_frames()
            .map_err(|e| anyhow!("{e}"))? as usize;
        bytes.clear();
        for _ in 0..room {
            let Some(sample) = pace.next(waiting) else {
                break;
            };
            bytes.extend(sample.to_le_bytes());
            bytes.extend(sample.to_le_bytes());
        }
        self.render
            .write_to_device(bytes, None)
            .map_err(|e| anyhow!("{e}"))
    }
}

impl Drop for Output {
    fn drop(&mut self) {
        let _ = self.client.stop_stream();
    }
}

/// How fast the sound is played: a little faster or slower than it came,
/// so that what's waiting stays at what's held.
struct Pace {
    /// How much is held: PREBUFFER, or more after running dry.
    held: usize,
    /// What's been waiting, averaged over about half a second (packets
    /// come 20 ms at a time).
    waiting: f64,
    /// Samples taken for each one played.
    step: f64,
    /// Where the next sample played falls, between the second and third
    /// waiting.
    at: f64,
    /// Whether it's filling up to `held` before playing.
    filling: bool,
}

impl Pace {
    fn new() -> Self {
        Self {
            held: PREBUFFER,
            waiting: PREBUFFER as f64,
            step: 1.0,
            at: 0.0,
            filling: true,
        }
    }

    /// Sets the pace, with `waiting` samples left to play in all.
    fn follow(&mut self, waiting: usize) {
        self.waiting += (waiting as f64 - self.waiting) * 0.01;
        let over = self.waiting - self.held as f64;
        self.step = 1.0 + (over * PACE_GAIN).clamp(-MOST_PACE, MOST_PACE);
    }

    /// The next sample to play: on a smooth curve (a cubic) through the
    /// four around it. None when too few are waiting.
    fn next(&mut self, waiting: &mut VecDeque<f32>) -> Option<f32> {
        if waiting.len() < 4 {
            return None;
        }
        let (a, b, c, d) = (waiting[0], waiting[1], waiting[2], waiting[3]);
        let t = self.at as f32;
        let sample = b + 0.5
            * t
            * (c - a + t * (2.0 * a - 5.0 * b + 4.0 * c - d + t * (3.0 * (b - c) + d - a)));
        self.at += self.step;
        while self.at >= 1.0 {
            self.at -= 1.0;
            waiting.pop_front();
        }
        Some(sample)
    }
}

fn play(device: &str, rx: &Receiver<Arrival>, counts: &Mutex<Counts>) -> Result<()> {
    initialize_mta()
        .ok()
        .map_err(|e| anyhow!("Windows' audio wouldn't start ({e})"))?;
    let mut decoder =
        OpusDecoder::new(RATE as i32, 1).map_err(|e| anyhow!("Opus's decoder ({e})"))?;
    let mut waiting: VecDeque<f32> = VecDeque::new();
    let mut output: Option<Output> = None;
    let mut open_at = Instant::now();
    let mut failure_said = false;
    let mut last_arrival: Option<Instant> = None;
    // The last packet's length, for concealing a lost one.
    let mut last_frame = RATE / 50;
    let mut pace = Pace::new();
    let mut pcm = vec![0f32; MOST_IN_PACKET];
    let mut bytes = Vec::new();
    loop {
        let first = match rx.recv_timeout(Duration::from_millis(5)) {
            Ok(arrival) => Some(arrival),
            Err(RecvTimeoutError::Timeout) => None,
            Err(RecvTimeoutError::Disconnected) => return Ok(()),
        };
        let mut c = counts.lock().unwrap_or_else(|e| e.into_inner());
        for arrival in first
            .into_iter()
            .chain(std::iter::from_fn(|| rx.try_recv().ok()))
        {
            if arrival.data.is_empty() {
                // Padding, not sound.
                continue;
            }
            last_arrival = Some(Instant::now());
            c.packets += 1;
            if !arrival.contiguous {
                // An empty packet: Opus makes up what was lost.
                if let Ok(n) = decoder.decode(&[], last_frame, &mut pcm[..last_frame]) {
                    waiting.extend(&pcm[..n]);
                }
                c.lost += 1;
            }
            match decoder.decode(&arrival.data, MOST_IN_PACKET, &mut pcm) {
                Ok(n) => {
                    last_frame = n.max(1);
                    c.peak = pcm[..n].iter().fold(c.peak, |peak, v| peak.max(v.abs()));
                    waiting.extend(&pcm[..n]);
                }
                Err(e) => eprintln!("the mic: a packet that wouldn't decode ({e})"),
            }
        }
        let recent = last_arrival.is_some_and(|at| at.elapsed() < IDLE);
        if output.is_some() && !recent {
            eprintln!(
                "the mic: nothing from the phone for {} s; closed",
                IDLE.as_secs()
            );
            output = None;
            waiting.clear();
            pace = Pace::new();
        }
        if output.is_none() && recent && Instant::now() >= open_at {
            match Output::open(device) {
                Ok(opened) => {
                    eprintln!("the mic: playing into {device}");
                    output = Some(opened);
                    failure_said = false;
                    // What gathered while it opened: only the newest is
                    // kept, so the mic starts with no delay to work off.
                    if waiting.len() > PREBUFFER {
                        waiting.drain(..waiting.len() - PREBUFFER);
                    }
                }
                Err(e) => {
                    if !failure_said {
                        eprintln!("the mic: {e:#}; trying again every second");
                        failure_said = true;
                    }
                    open_at = Instant::now() + RETRY;
                    // Nothing plays it meanwhile: only the newest is kept.
                    if waiting.len() > PREBUFFER {
                        waiting.drain(..waiting.len() - PREBUFFER);
                    }
                }
            }
        }
        c.playing = output.is_some();
        if let Some(out) = &output
            && let Err(e) = feed(out, &mut waiting, &mut pace, &mut bytes, &mut c)
        {
            eprintln!("the mic's device went ({e:#}); opening it again");
            output = None;
            pace.filling = true;
        }
    }
}

/// The device named `name`'s own format, in words (for `mic-test`).
fn format_of(name: &str, direction: Direction) -> String {
    let format = DeviceEnumerator::new()
        .and_then(|devices| devices.get_device_collection(direction))
        .and_then(|devices| devices.get_device_with_name(name))
        .and_then(|device| device.get_device_format());
    match format {
        Ok(f) => format!(
            "{} Hz, {} channels, {} bits",
            f.get_samplespersec(),
            f.get_nchannels(),
            f.get_validbitspersample()
        ),
        Err(e) => format!("unknown ({e})"),
    }
}

/// `iris-picture mic-test [seconds] [device]`: plays a 440 Hz tone into the
/// virtual mic (or the device named) for `seconds`, through the same path as
/// the phone's (Opus in 20 ms packets, 50.6 a second as the phone's come, one
/// in 50 lost on purpose), printing the counts each second. To hear it at the
/// other end, record "Microphone (Steam Streaming Microphone)" meanwhile
/// (ffmpeg's dshow input) and look at its pitch, not only its level: with the
/// two ends' formats different, the level was right and the sound unusable.
pub fn test(seconds: u64, device: Option<String>) -> Result<()> {
    let _ = initialize_mta();
    println!("{DEVICE}: {}", format_of(DEVICE, Direction::Render));
    let capture = DEVICE.replacen("Speakers", "Microphone", 1);
    println!("{capture}: {}", format_of(&capture, Direction::Capture));
    let mut encoder = opus_pure::OpusEncoder::new(RATE as i32, 1, opus_pure::Application::Voip)
        .map_err(|e| anyhow!("Opus's encoder ({e})"))?;
    let mic = Mic::start(device.unwrap_or(DEVICE.to_owned()));
    let frame = RATE / 50;
    let mut pcm = vec![0f32; frame];
    let mut packet = vec![0u8; 1500];
    let started = Instant::now();
    let mut next_second = Duration::from_secs(1);
    let mut lost_one = false;
    for n in 0u64.. {
        let due = Duration::from_secs_f64(n as f64 / 50.6);
        if due >= Duration::from_secs(seconds) {
            break;
        }
        if let Some(wait) = due.checked_sub(started.elapsed()) {
            std::thread::sleep(wait);
        }
        for (i, v) in pcm.iter_mut().enumerate() {
            let t = (n as usize * frame + i) as f64 / RATE as f64;
            *v = 0.25 * (2.0 * std::f64::consts::PI * 440.0 * t).sin() as f32;
        }
        let size = encoder
            .encode(&pcm, frame, &mut packet)
            .map_err(|e| anyhow!("Opus's encoder ({e})"))?;
        if n % 50 == 49 {
            lost_one = true;
            continue;
        }
        mic.take(Arrival {
            data: packet[..size].to_vec(),
            contiguous: !std::mem::take(&mut lost_one),
        });
        if started.elapsed() >= next_second {
            next_second += Duration::from_secs(1);
            let c = mic.take_counts();
            println!(
                "{:>3} s: {} packets, {} lost, {} dry, {} cut, peak {:.2}, {}",
                started.elapsed().as_secs(),
                c.packets,
                c.lost,
                c.dry,
                c.cut,
                c.peak,
                if c.playing { "playing" } else { "not playing" }
            );
        }
    }
    Ok(())
}

/// Keeps the device fed: nothing until `pace.held` has gathered, then all
/// that comes; run dry (the device empty), it gathers again, and more; too
/// much waiting, the oldest goes.
fn feed(
    out: &Output,
    waiting: &mut VecDeque<f32>,
    pace: &mut Pace,
    bytes: &mut Vec<u8>,
    c: &mut Counts,
) -> Result<()> {
    let queued = out.queued()?;
    if !pace.filling && queued == 0 {
        pace.filling = true;
        pace.held = (pace.held + PREBUFFER_STEP).min(MOST_PREBUFFER);
        c.dry += 1;
    }
    if pace.filling {
        if waiting.len() < pace.held {
            return Ok(());
        }
        pace.filling = false;
        pace.waiting = pace.held as f64;
    }
    let mut total = queued + waiting.len();
    if total > pace.held + MOST_OVER {
        let extra = (total - pace.held).min(waiting.len());
        waiting.drain(..extra);
        total -= extra;
        pace.waiting = pace.held as f64;
        c.cut += 1;
    }
    pace.follow(total);
    out.write(waiting, pace, bytes)
}
