//! `iris-picture serve`: sends the LG to the phone app by WebRTC, for the PC
//! app, which starts it when a viewer joins and ends it when the viewer
//! leaves (or closes its stdin).
//!
//! It talks with the PC app in JSON lines, the picture's own messages
//! (contract/README.md). On stdout: `offer` first, then `senderStats` once a
//! second while connected, or `failed` (with a `reason` in words for the
//! user) before it stops. On stdin: the phone's `answer` and `candidate`s.
//! Everything else it says goes to stderr, for the PC app's log.
//!
//! Three threads: the picture (capture and encode, `capture::run`'s pace),
//! the network (str0m, which does WebRTC but no I/O of its own, fed here
//! from one channel), and stdin's reader; plus one reader per UDP socket.

use std::io::{BufRead, Write};
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};

use anyhow::{Context, Result, anyhow};
use serde::Deserialize;
use serde_json::json;
use str0m::change::{SdpAnswer, SdpPendingOffer};
use str0m::media::{Direction, Frequency, MediaKind, MediaTime, Mid, Pt};
use str0m::net::{Protocol, Receive};
use str0m::rtp::Extension;
use str0m::stats::MediaEgressStats;
use str0m::{Candidate, Event, IceConnectionState, Input, Output, Rtc};

use crate::capture::Tick;
use crate::picture::{self, Picture};

/// The picture's bitrate, in bits a second: measured beside a game at 4K
/// (2026-12-03). Fixed for now; WebRTC's estimate of what the network
/// carries isn't used yet.
const BITRATE: u32 = 40_000_000;
/// H.264's High profiles at level 3.1, both offered, the receiver taking the
/// one it knows: Constrained High (`640c1f`) is the one the phone's WebRTC
/// takes, plain High (`64001f`) desktop Chromium's. Our stream is High with
/// no B-frames, which Constrained High is; the level is the receiver's to
/// decode, and level-asymmetry-allowed lets a sender go higher.
const H264_HIGH_PROFILES: [u32; 2] = [0x640c1f, 0x64001f];
/// The playout-delay extension's id in the offer: frames marked "show at
/// once" (up to 100 ms of smoothing), as the Chromium sender did.
const PLAYOUT_DELAY_ID: u8 = 6;
/// What the phone app's readout shows as the encoder.
const ENCODER_NAME: &str = "NVENC (helper)";

/// From the PC app: the phone's answer and candidates.
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum FromPc {
    Answer { sdp: String },
    Candidate { candidate: String },
}

/// One encoded frame, for the network thread.
struct Encoded {
    data: Vec<u8>,
    at: Instant,
    key: bool,
}

/// The picture thread's counts for one second.
#[derive(Default, Clone, Copy)]
struct Second {
    came: u32,
    skipped: u32,
    new: u32,
    repeated: u32,
    bytes: usize,
    encode_ms: f64,
    longest_gap_ms: f64,
}

/// Everything the network thread waits on, in one channel.
enum Msg {
    Packet {
        data: Vec<u8>,
        source: SocketAddr,
        destination: SocketAddr,
    },
    Frame(Encoded),
    Second(Second),
    FromPc(FromPc),
    /// The picture thread stopped, in words for the user.
    Failed(String),
    /// stdin closed: the PC app is done with us.
    Quit,
}

/// One JSON line on stdout, for the PC app.
fn say(message: serde_json::Value) {
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{message}");
    let _ = out.flush();
}

fn fail(reason: &str) -> ! {
    eprintln!("failed: {reason}");
    say(json!({ "type": "failed", "reason": reason }));
    std::process::exit(1);
}

pub fn serve() -> Result<()> {
    let (tx, rx) = mpsc::channel::<Msg>();
    let quit = Arc::new(AtomicBool::new(false));
    let want_key = Arc::new(AtomicBool::new(false));

    // stdin: the PC app's messages, until it closes it.
    let to_net = tx.clone();
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            match serde_json::from_str::<FromPc>(&line) {
                Ok(message) => {
                    let _ = to_net.send(Msg::FromPc(message));
                }
                Err(e) => eprintln!("from the PC app, not understood ({e}): {line}"),
            }
        }
        let _ = to_net.send(Msg::Quit);
    });

    // The picture, on its own thread (its capture lives there); it says
    // once it's ready, with the size it sends, or why it couldn't start.
    let (ready_tx, ready_rx) = mpsc::channel::<Result<(u32, u32), String>>();
    {
        let tx = tx.clone();
        let quit = quit.clone();
        let want_key = want_key.clone();
        std::thread::spawn(move || {
            if let Err(e) = run_picture(&tx, &ready_tx, &quit, &want_key) {
                let _ = ready_tx.send(Err(format!("{e:#}")));
                let _ = tx.send(Msg::Failed(format!("{e:#}")));
            }
        });
    }
    let size = match ready_rx.recv() {
        Ok(Ok(size)) => size,
        Ok(Err(reason)) => fail(&format!("it couldn't capture the LG ({reason}).")),
        Err(_) => fail("its picture thread stopped."),
    };
    eprintln!(
        "sending {}x{} at {} Mbps",
        size.0,
        size.1,
        BITRATE / 1_000_000
    );

    let mut net = Net::start(tx, want_key)?;
    let mut sent = Sent::default();
    let mut timeout = net.drain()?;
    loop {
        let wait = timeout.saturating_duration_since(Instant::now());
        let msg = match rx.recv_timeout(wait) {
            Ok(msg) => msg,
            Err(RecvTimeoutError::Timeout) => {
                net.rtc.handle_input(Input::Timeout(Instant::now()))?;
                timeout = net.drain()?;
                continue;
            }
            Err(RecvTimeoutError::Disconnected) => break,
        };
        match msg {
            Msg::Packet {
                data,
                source,
                destination,
            } => {
                let Ok(contents) = data.as_slice().try_into() else {
                    continue;
                };
                let input = Input::Receive(
                    Instant::now(),
                    Receive {
                        proto: Protocol::Udp,
                        source,
                        destination,
                        contents,
                    },
                );
                if net.rtc.accepts(&input) {
                    net.rtc.handle_input(input)?;
                }
            }
            Msg::Frame(frame) => net.write(frame, &mut sent)?,
            Msg::Second(second) => {
                if net.connected {
                    sent.report(second, size, net.egress.as_ref());
                }
            }
            Msg::FromPc(FromPc::Answer { sdp }) => net.accept_answer(&sdp)?,
            Msg::FromPc(FromPc::Candidate { candidate }) => net.add_candidate(&candidate)?,
            Msg::Failed(reason) => fail(&format!("its picture stopped ({reason}).")),
            Msg::Quit => break,
        }
        timeout = net.drain()?;
    }
    quit.store(true, Ordering::Relaxed);
    // The picture thread notices within 100 ms; nothing to wait for.
    Ok(())
}

/// The picture thread: capture, encode, hand each frame to the network.
fn run_picture(
    tx: &Sender<Msg>,
    ready: &Sender<Result<(u32, u32), String>>,
    quit: &AtomicBool,
    want_key: &AtomicBool,
) -> Result<()> {
    let Picture {
        capture, mut feed, ..
    } = picture::start(BITRATE)?;
    let _ = ready.send(Ok((feed.encoder.width, feed.encoder.height)));
    let mut second = Second::default();
    let mut second_started = Instant::now();
    let mut last_new: Option<Instant> = None;
    capture.run(
        || !quit.load(Ordering::Relaxed),
        |tick| {
            let at = Instant::now();
            match tick {
                Tick::New(texture) => {
                    feed.take(texture)?;
                    second.new += 1;
                    if let Some(last) = last_new {
                        let gap = (at - last).as_secs_f64() * 1000.0;
                        second.longest_gap_ms = second.longest_gap_ms.max(gap);
                    }
                    last_new = Some(at);
                }
                Tick::Repeat => second.repeated += 1,
            }
            let key = want_key.swap(false, Ordering::Relaxed);
            let data = feed.encoder.encode(key)?;
            second.encode_ms += at.elapsed().as_secs_f64() * 1000.0;
            second.bytes += data.len();
            tx.send(Msg::Frame(Encoded { data, at, key }))
                .map_err(|_| anyhow!("the network thread stopped"))?;
            if second_started.elapsed() >= Duration::from_secs(1) {
                (second.came, second.skipped) = capture.take_counts();
                tx.send(Msg::Second(second))
                    .map_err(|_| anyhow!("the network thread stopped"))?;
                second = Second::default();
                second_started = Instant::now();
            }
            Ok(())
        },
    )
}

/// The network thread's side: str0m and the sockets it sends on.
struct Net {
    rtc: Rtc,
    sockets: Vec<UdpSocket>,
    mid: Mid,
    pending: Option<SdpPendingOffer>,
    /// The phone's candidates that came before its answer.
    early: Vec<String>,
    pt: Option<Pt>,
    connected: bool,
    want_key: Arc<AtomicBool>,
    /// The first frame's time: RTP times count from it.
    first: Option<Instant>,
    egress: Option<MediaEgressStats>,
}

impl Net {
    /// Binds a UDP socket on each of this PC's IPv4 addresses (Tailscale's
    /// and the home network's), offers them with the picture, and says the
    /// offer to the PC app.
    fn start(tx: Sender<Msg>, want_key: Arc<AtomicBool>) -> Result<Self> {
        let mut config = Rtc::builder()
            .clear_codecs()
            .set_extension(PLAYOUT_DELAY_ID, Extension::PlayoutDelay)
            // A 4K key frame can be a thousand packets; they're kept for
            // resends too (the default holds 1000).
            .set_send_buffer_video(4000)
            .set_stats_interval(Some(Duration::from_secs(1)));
        for (i, profile) in H264_HIGH_PROFILES.into_iter().enumerate() {
            let pt = 102 + 2 * i as u8;
            config
                .codec_config()
                .add_h264(pt.into(), Some((pt + 1).into()), true, profile);
        }
        let mut rtc = config.build(Instant::now());

        let mut sockets = Vec::new();
        for interface in if_addrs::get_if_addrs().context("this PC's addresses")? {
            let ip = interface.ip();
            let IpAddr::V4(v4) = ip else { continue };
            if v4.is_loopback() || v4.is_link_local() || v4.is_unspecified() {
                continue;
            }
            let socket = match UdpSocket::bind(SocketAddr::new(ip, 0)) {
                Ok(socket) => socket,
                Err(e) => {
                    eprintln!("can't use {ip} ({e})");
                    continue;
                }
            };
            let local = socket.local_addr()?;
            let Ok(candidate) = Candidate::host(local, "udp") else {
                continue;
            };
            rtc.add_local_candidate(candidate);
            eprintln!("offering {local} ({})", interface.name);
            let reader = socket.try_clone()?;
            let tx = tx.clone();
            std::thread::spawn(move || read_socket(reader, local, tx));
            sockets.push(socket);
        }
        if sockets.is_empty() {
            fail("this PC has no network address to send it from.");
        }

        let mut change = rtc.sdp_api();
        let mid = change.add_media(MediaKind::Video, Direction::SendOnly, None, None, None);
        let (offer, pending) = change.apply().context("no offer")?;
        say(json!({ "type": "offer", "sdp": offer.to_sdp_string() }));
        Ok(Self {
            rtc,
            sockets,
            mid,
            pending: Some(pending),
            early: Vec::new(),
            pt: None,
            connected: false,
            want_key,
            first: None,
            egress: None,
        })
    }

    fn accept_answer(&mut self, sdp: &str) -> Result<()> {
        let Some(pending) = self.pending.take() else {
            eprintln!("a second answer, ignored");
            return Ok(());
        };
        let answer = SdpAnswer::from_sdp_string(sdp).context("the phone's answer")?;
        self.rtc
            .sdp_api()
            .accept_answer(pending, answer)
            .context("the phone's answer")?;
        self.pt = self
            .rtc
            .writer(self.mid)
            .and_then(|w| w.payload_params().next().map(|p| p.pt()));
        if self.pt.is_none() {
            fail("the phone took none of the picture's formats (H.264 High).");
        }
        // Each change to str0m is followed by a drain (its rule).
        for candidate in std::mem::take(&mut self.early) {
            self.drain()?;
            self.add_candidate(&candidate)?;
        }
        Ok(())
    }

    fn add_candidate(&mut self, line: &str) -> Result<()> {
        if line.is_empty() {
            return Ok(());
        }
        if self.pending.is_some() {
            self.early.push(line.to_owned());
            return Ok(());
        }
        match Candidate::from_sdp_string(line) {
            Ok(candidate) => self.rtc.add_remote_candidate(candidate),
            Err(e) => eprintln!("the phone's candidate, not understood ({e}): {line}"),
        }
        Ok(())
    }

    /// Sends a frame, once connected; before that it's dropped, and the
    /// first frame after connecting is a key frame.
    fn write(&mut self, frame: Encoded, sent: &mut Sent) -> Result<()> {
        let (true, Some(pt)) = (self.connected, self.pt) else {
            return Ok(());
        };
        let first = *self.first.get_or_insert(frame.at);
        let ticks = (frame.at - first).as_micros() as u64 * 90 / 1000;
        let Some(writer) = self.rtc.writer(self.mid) else {
            return Ok(());
        };
        writer
            .playout_delay(MediaTime::ZERO, MediaTime::from_seconds(0.1))
            .write(
                pt,
                frame.at,
                MediaTime::new(ticks, Frequency::NINETY_KHZ),
                frame.data,
            )
            .context("sending a frame")?;
        if frame.key {
            sent.key_frames += 1;
        }
        Ok(())
    }

    /// Runs str0m until it has nothing more to do now: sends its packets,
    /// handles its events. Hands back when it next wants the time.
    fn drain(&mut self) -> Result<Instant> {
        loop {
            match self.rtc.poll_output()? {
                Output::Timeout(at) => return Ok(at),
                Output::Transmit(t) => {
                    if let Some(socket) = self
                        .sockets
                        .iter()
                        .find(|s| s.local_addr().is_ok_and(|a| a == t.source))
                    {
                        let _ = socket.send_to(&t.contents, t.destination);
                    }
                }
                Output::Event(event) => match event {
                    Event::Connected => {
                        eprintln!("connected");
                        self.connected = true;
                        self.want_key.store(true, Ordering::Relaxed);
                    }
                    Event::IceConnectionStateChange(state) => {
                        eprintln!("connection: {state:?}");
                        if state == IceConnectionState::Disconnected {
                            self.connected = false;
                        }
                    }
                    Event::KeyframeRequest(_) => self.want_key.store(true, Ordering::Relaxed),
                    Event::MediaEgressStats(stats) => self.egress = Some(stats),
                    _ => {}
                },
            }
        }
    }
}

/// Reads one socket's packets into the channel. Windows reports a packet
/// that bounced (ICMP "port unreachable") as an error on the next read;
/// those are passed over.
fn read_socket(socket: UdpSocket, local: SocketAddr, tx: Sender<Msg>) {
    let mut buf = vec![0u8; 2000];
    loop {
        match socket.recv_from(&mut buf) {
            Ok((n, source)) => {
                let packet = Msg::Packet {
                    data: buf[..n].to_vec(),
                    source,
                    destination: local,
                };
                if tx.send(packet).is_err() {
                    return;
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::ConnectionReset => {}
            Err(_) => std::thread::sleep(Duration::from_millis(10)),
        }
    }
}

/// What's been sent, for the senderStats each second and the log every 5.
#[derive(Default)]
struct Sent {
    key_frames: u32,
    seconds: u32,
    /// Sums over the seconds since the last log line.
    span: Second,
    /// The phone's reports at the last log line: asks for key frames,
    /// asks for resends.
    logged_plis: u64,
    logged_nacks: u64,
}

impl Sent {
    fn report(&mut self, s: Second, size: (u32, u32), egress: Option<&MediaEgressStats>) {
        let frames = s.new + s.repeated;
        let round = |n: f64| (n * 10.0).round() / 10.0;
        say(json!({
            "type": "senderStats",
            "encoder": ENCODER_NAME,
            "width": size.0,
            "height": size.1,
            "fps": frames,
            "mbps": round(s.bytes as f64 * 8.0 / 1e6),
            "encodeMs": if frames > 0 { round(s.encode_ms / frames as f64) } else { 0.0 },
            "limitedBy": "none",
            "sound": "none",
        }));
        let span = &mut self.span;
        span.came += s.came;
        span.skipped += s.skipped;
        span.new += s.new;
        span.repeated += s.repeated;
        span.bytes += s.bytes;
        span.encode_ms += s.encode_ms;
        span.longest_gap_ms = span.longest_gap_ms.max(s.longest_gap_ms);
        self.seconds += 1;
        if !self.seconds.is_multiple_of(5) {
            return;
        }
        let frames = span.new + span.repeated;
        let (plis, nacks) = egress.map_or((0, 0), |e| (e.plis, e.nacks));
        eprintln!(
            "5 s: {} captured (longest gap {:.0} ms), {} repeated{}; encoded {:.1} fps, {:.1} Mbps, {:.1} ms a frame; {} key frames (phone asked {}), {} resend asks, loss {}, round trip {}",
            span.came,
            span.longest_gap_ms,
            span.repeated,
            if span.skipped > 0 {
                format!(", {} of another size skipped", span.skipped)
            } else {
                String::new()
            },
            frames as f64 / 5.0,
            span.bytes as f64 * 8.0 / 5.0 / 1e6,
            if frames > 0 {
                span.encode_ms / frames as f64
            } else {
                0.0
            },
            self.key_frames,
            plis.saturating_sub(self.logged_plis),
            nacks.saturating_sub(self.logged_nacks),
            egress
                .and_then(|e| e.loss)
                .map_or("?".into(), |l| format!("{:.1}%", l * 100.0)),
            egress
                .and_then(|e| e.rtt)
                .map_or("?".into(), |r| format!("{} ms", r.as_millis())),
        );
        self.span = Second::default();
        self.key_frames = 0;
        self.logged_plis = plis;
        self.logged_nacks = nacks;
    }
}
