//! The PC's sound: everything Windows plays on its default output, captured
//! (WASAPI's loopback, following the default device when it changes) and
//! encoded as stereo Opus in 10 ms packets, as WebRTC sends it.

use std::collections::VecDeque;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, anyhow};
use opus_pure::{Application, OpusEncoder};
use wasapi::{AudioClient, Direction, SampleType, StreamMode, WaveFormat, initialize_mta};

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

/// One Opus packet: when it was made, and its first sample's number (the
/// RTP time, at RATE).
pub struct Packet {
    pub data: Vec<u8>,
    pub at: Instant,
    pub sample: u64,
    /// Its loudest sample, from 0 (silence) to 1 (full scale), for the log.
    pub peak: f32,
}

/// Captures and encodes, handing each packet to `each`, while `keep_going`
/// says so (it's asked every 5 ms).
pub fn run(
    keep_going: impl Fn() -> bool,
    mut each: impl FnMut(Packet) -> Result<()>,
) -> Result<()> {
    initialize_mta()
        .ok()
        .map_err(|e| anyhow!("Windows' audio wouldn't start ({e})"))?;
    // A render device, captured: its loopback.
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
        .map_err(|e| anyhow!("the sound's capture wouldn't start ({e})"))?;
    let capture = client
        .get_audiocaptureclient()
        .map_err(|e| anyhow!("the sound's capture ({e})"))?;
    client
        .start_stream()
        .map_err(|e| anyhow!("the sound's capture wouldn't start ({e})"))?;

    let mut encoder =
        OpusEncoder::new(RATE as i32, CHANNELS, Application::Audio).context("Opus's encoder")?;
    encoder.bitrate_bps = BITRATE;

    let started = Instant::now();
    // The samples captured and not yet encoded, as Windows' bytes.
    let mut waiting: VecDeque<u8> = VecDeque::new();
    // The number of the next sample to encode.
    let mut next: u64 = 0;
    let mut buf = Vec::new();
    let mut pcm = vec![0f32; FRAME * CHANNELS];
    let mut packet = vec![0u8; 1500];
    while keep_going() {
        std::thread::sleep(Duration::from_millis(5));
        while let Some(frames) = capture
            .get_next_packet_size()
            .map_err(|e| anyhow!("the sound's capture ({e})"))?
            && frames > 0
        {
            buf.resize(frames as usize * BYTES_PER_SAMPLE, 0);
            let (read, _) = capture
                .read_from_device(&mut buf)
                .map_err(|e| anyhow!("the sound's capture ({e})"))?;
            waiting.extend(&buf[..read as usize * BYTES_PER_SAMPLE]);
        }
        // Windows hands over nothing while nothing plays: silence fills the
        // gap, so the sound keeps time with the clock. (Within two packets
        // of it, the capture is taken as on time.)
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
    let _ = client.stop_stream();
    Ok(())
}
