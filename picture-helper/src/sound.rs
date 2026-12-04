//! The PC's sound: everything Windows plays on its default output, captured
//! (WASAPI's loopback) and encoded as stereo Opus in 10 ms packets, as
//! WebRTC sends it. When the output changes (a headset switched to, a
//! device unplugged), the capture opens the new one.

use std::collections::VecDeque;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, anyhow};
use opus_pure::{Application, OpusEncoder};
use wasapi::{
    AudioCaptureClient, AudioClient, DeviceEnumerator, Direction, SampleType, StreamMode,
    WaveFormat, initialize_mta,
};

/// Opus's own rate: what WebRTC's Opus always runs at.
pub const RATE: u32 = 48_000;
const CHANNELS: usize = 2;
/// Samples (per channel) in a packet: 10 ms, half WebRTC's usual 20, for
/// less delay.
const FRAME: usize = 480;
/// One sample of both channels as Windows hands it over: two 32-bit floats.
const BYTES_PER_SAMPLE: usize = CHANNELS * 4;
/// Opus's bitrate, bits a second: music-grade stereo.
const BITRATE: i32 = 128_000;
/// The most sound kept waiting to be encoded; beyond it, the oldest goes,
/// so the sound never drifts behind the picture.
const MOST_WAITING: usize = FRAME * 4;
/// How often a capture that wouldn't open is tried again.
const RETRY: Duration = Duration::from_secs(1);

/// One Opus packet: when it was made, and its first sample's number (the
/// RTP time, at RATE).
pub struct Packet {
    pub data: Vec<u8>,
    pub at: Instant,
    pub sample: u64,
    /// Its loudest sample, from 0 (silence) to 1 (full scale), for the log.
    pub peak: f32,
}

/// The loopback capture of the output Windows plays on now.
struct Loopback {
    client: AudioClient,
    capture: AudioCaptureClient,
}

impl Loopback {
    /// Opens the default output's loopback. Windows' automatic routing
    /// doesn't move a loopback to a new default output: its stream ends
    /// instead (AUDCLNT_E_DEVICE_INVALIDATED), and then a new one is opened.
    fn open() -> Result<Self> {
        let mut client = AudioClient::new_default_device_client(Direction::Render)
            .map_err(|e| anyhow!("no sound output to capture ({e})"))?;
        let format = WaveFormat::new(32, 32, SampleType::Float, RATE as usize, CHANNELS, None);
        client
            .initialize_client(
                &format,
                Direction::Capture,
                // Windows converts whatever the output runs at into 48 kHz
                // stereo floats; up to 100 ms held for us between reads.
                StreamMode::PollingShared {
                    autoconvert: true,
                    buffer_duration_hns: 1_000_000,
                },
                None,
            )
            .map_err(|e| anyhow!("the capture wouldn't start ({e})"))?;
        let capture = client
            .get_audiocaptureclient()
            .map_err(|e| anyhow!("the capture wouldn't start ({e})"))?;
        client
            .start_stream()
            .map_err(|e| anyhow!("the capture wouldn't start ({e})"))?;
        Ok(Self { client, capture })
    }

    /// Adds what Windows captured since the last read to `waiting`.
    fn read(&self, waiting: &mut VecDeque<u8>, buf: &mut Vec<u8>) -> Result<()> {
        while let Some(frames) = self
            .capture
            .get_next_packet_size()
            .map_err(|e| anyhow!("{e}"))?
            && frames > 0
        {
            buf.resize(frames as usize * BYTES_PER_SAMPLE, 0);
            let (read, _) = self
                .capture
                .read_from_device(buf)
                .map_err(|e| anyhow!("{e}"))?;
            waiting.extend(&buf[..read as usize * BYTES_PER_SAMPLE]);
        }
        Ok(())
    }
}

impl Drop for Loopback {
    fn drop(&mut self) {
        let _ = self.client.stop_stream();
    }
}

/// The default output's id and name (None if Windows won't say).
fn default_output() -> Option<(String, String)> {
    let device = DeviceEnumerator::new()
        .and_then(|devices| devices.get_default_device(Direction::Render))
        .ok()?;
    Some((
        device.get_id().ok()?,
        device.get_friendlyname().unwrap_or_default(),
    ))
}

/// Captures and encodes, handing each packet to `each`, while `keep_going`
/// says so (it's asked every 5 ms). Without an output to capture, it sends
/// silence and keeps trying.
pub fn run(
    keep_going: impl Fn() -> bool,
    mut each: impl FnMut(Packet) -> Result<()>,
) -> Result<()> {
    initialize_mta()
        .ok()
        .map_err(|e| anyhow!("Windows' audio wouldn't start ({e})"))?;
    let mut encoder =
        OpusEncoder::new(RATE as i32, CHANNELS, Application::Audio).context("Opus's encoder")?;
    encoder.bitrate_bps = BITRATE;

    let started = Instant::now();
    let mut source: Option<Loopback> = None;
    // When to try opening the capture again, and whether the last try's
    // failure is already in the log.
    let mut open_at = started;
    let mut failure_said = false;
    // The output captured (its id), and when to next ask Windows which is
    // the default: an output left behind may stay open and only go quiet.
    let mut captured: Option<String> = None;
    let mut check_at = started;
    // The samples captured and not yet encoded, as Windows' bytes.
    let mut waiting: VecDeque<u8> = VecDeque::new();
    // The number of the next sample to encode.
    let mut next: u64 = 0;
    let mut buf = Vec::new();
    let mut pcm = vec![0f32; FRAME * CHANNELS];
    let mut packet = vec![0u8; 1500];
    while keep_going() {
        std::thread::sleep(Duration::from_millis(5));
        if source.is_none() && Instant::now() >= open_at {
            match Loopback::open() {
                Ok(opened) => {
                    let output = default_output();
                    eprintln!(
                        "the sound: capturing {}",
                        output
                            .as_ref()
                            .map_or("the default output", |(_, name)| name)
                    );
                    captured = output.map(|(id, _)| id);
                    check_at = Instant::now() + RETRY;
                    source = Some(opened);
                    failure_said = false;
                }
                Err(e) => {
                    if !failure_said {
                        eprintln!("the sound: {e:#}; trying again every second");
                        failure_said = true;
                    }
                    open_at = Instant::now() + RETRY;
                }
            }
        }
        if let Some(loopback) = &source
            && let Err(e) = loopback.read(&mut waiting, &mut buf)
        {
            eprintln!("the sound's output went ({e:#}); opening the current one");
            source = None;
        }
        if source.is_some() && Instant::now() >= check_at {
            check_at = Instant::now() + RETRY;
            if let Some((id, name)) = default_output()
                && captured.as_ref() != Some(&id)
            {
                eprintln!("the sound's output changed to {name}");
                source = None;
            }
        }
        // Windows hands over nothing while nothing plays (or while no
        // output is captured): silence fills the gap, so the sound keeps
        // time with the clock. (Within two packets of it, the capture is
        // taken as on time.)
        let due = (started.elapsed().as_secs_f64() * RATE as f64) as u64;
        let have = next + (waiting.len() / BYTES_PER_SAMPLE) as u64;
        if have + 2 * FRAME as u64 <= due {
            let gap = (due - FRAME as u64 - have) as usize;
            waiting.extend(std::iter::repeat_n(0u8, gap * BYTES_PER_SAMPLE));
        }
        // Too much waiting (sound came back on top of the silence): the
        // oldest goes, skipping its time.
        let samples = waiting.len() / BYTES_PER_SAMPLE;
        if samples > MOST_WAITING {
            let extra = samples - MOST_WAITING;
            waiting.drain(..extra * BYTES_PER_SAMPLE);
            next += extra as u64;
        }
        while waiting.len() >= FRAME * BYTES_PER_SAMPLE {
            let bytes = waiting.make_contiguous();
            for (value, four) in pcm.iter_mut().zip(bytes.as_chunks::<4>().0) {
                *value = f32::from_le_bytes(*four);
            }
            waiting.drain(..FRAME * BYTES_PER_SAMPLE);
            let n = encoder
                .encode(&pcm, FRAME, &mut packet)
                .context("Opus's encoder")?;
            each(Packet {
                data: packet[..n].to_vec(),
                at: Instant::now(),
                sample: next,
                peak: pcm.iter().fold(0f32, |peak, v| peak.max(v.abs())),
            })?;
            next += FRAME as u64;
        }
    }
    Ok(())
}
