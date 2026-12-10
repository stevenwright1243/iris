//! A made-up slow connection, for testing the rate (rate.rs) without the
//! phone: `IRIS_PICTURE_SLOW_LINK` names how many megabits a second it
//! carries, for 15 seconds each, the last from then on (`40,20,5,40`).
//! Everything sent goes through it, as through the phone's mobile data in
//! the log of 2026-12-10: what doesn't fit queues, up to three quarters of
//! a second, and what doesn't fit in the queue is lost.

use std::net::{SocketAddr, UdpSocket};
use std::sync::mpsc::{self, Sender};
use std::time::{Duration, Instant};

const EACH: Duration = Duration::from_secs(15);
const QUEUE: Duration = Duration::from_millis(750);
/// How long a packet takes with no queue.
const DELAY: Duration = Duration::from_millis(110);

struct Packet {
    due: Instant,
    from: SocketAddr,
    to: SocketAddr,
    data: Vec<u8>,
}

pub struct SlowLink {
    mbps: Vec<f64>,
    started: Instant,
    /// When the last packet in the queue will have gone.
    free: Instant,
    queue: Sender<Packet>,
}

impl SlowLink {
    /// The connection asked for, if one is, over `sockets`.
    pub fn asked_for(sockets: &[UdpSocket]) -> Option<Self> {
        let given = std::env::var("IRIS_PICTURE_SLOW_LINK").ok()?;
        let mbps: Vec<f64> = given.split(',').filter_map(|n| n.parse().ok()).collect();
        if mbps.is_empty() {
            return None;
        }
        eprintln!("a made-up slow connection: {mbps:?} Mbps");
        let sockets: Vec<_> = sockets.iter().filter_map(|s| s.try_clone().ok()).collect();
        let (queue, packets) = mpsc::channel::<Packet>();
        std::thread::spawn(move || {
            for packet in packets {
                std::thread::sleep(packet.due.saturating_duration_since(Instant::now()));
                let socket = sockets
                    .iter()
                    .find(|s| s.local_addr().is_ok_and(|a| a == packet.from));
                if let Some(socket) = socket {
                    let _ = socket.send_to(&packet.data, packet.to);
                }
            }
        });
        let now = Instant::now();
        Some(Self {
            mbps,
            started: now,
            free: now,
            queue,
        })
    }

    pub fn send(&mut self, from: SocketAddr, to: SocketAddr, data: &[u8]) {
        let now = Instant::now();
        let start = self.free.max(now);
        if start - now > QUEUE {
            return;
        }
        let turn = (self.started.elapsed().as_secs() / EACH.as_secs()) as usize;
        let mbps = self.mbps[turn.min(self.mbps.len() - 1)];
        self.free = start + Duration::from_secs_f64(data.len() as f64 * 8.0 / (mbps * 1e6));
        let _ = self.queue.send(Packet {
            due: self.free + DELAY,
            from,
            to,
            data: data.to_vec(),
        });
    }
}
