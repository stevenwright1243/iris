//! How many bits a second the picture is sent at: as many as the phone's
//! connection carries, which it moves with (the user's choice, 2026-12-10).
//! Sent at a steady 40 Mbps before, it lost half its packets and came most
//! of a second late whenever the phone's mobile data carried less (about 20,
//! in the log of that day), though the same connection was perfect minutes
//! before.
//!
//! How much it carries is WebRTC's own estimate (Google's congestion
//! control, in str0m), from when each packet reached the phone: it drops as
//! soon as packets begin to queue on the way, before any are lost, and
//! feels its way back up.

use std::sync::atomic::{AtomicU32, Ordering};

/// The most, in bits a second: measured beside a game at 4K (2026-12-03).
pub const MOST: u32 = 40_000_000;
/// The least: below it a 4K picture is a smear, and no less late.
const LEAST: u32 = 2_000_000;
/// What it starts at, until there's an estimate, a second or so in.
pub const START: u32 = 15_000_000;
/// How much of the estimate the picture takes: the rest is for the sound,
/// packets sent again, and frames bigger than they should be.
const SHARE: f64 = 0.85;

/// What the connection is tried for, in bits a second: enough for the most.
pub fn wanted() -> u64 {
    (f64::from(MOST) / SHARE) as u64
}

/// The rate the picture is to be sent at: set by the network thread, read
/// by the picture's.
pub struct Rate {
    bits: AtomicU32,
    /// `IRIS_PICTURE_BITRATE` (in Mbps) keeps it there, to compare.
    pub steady: bool,
}

impl Rate {
    pub fn new() -> Self {
        let steady = std::env::var("IRIS_PICTURE_BITRATE")
            .ok()
            .and_then(|given| given.parse::<f64>().ok());
        let bits = steady.map_or(START, |mbps| (mbps * 1e6) as u32);
        Self {
            bits: AtomicU32::new(bits),
            steady: steady.is_some(),
        }
    }

    pub fn now(&self) -> u32 {
        self.bits.load(Ordering::Relaxed)
    }

    /// The connection is thought to carry `estimate` bits a second.
    pub fn carries(&self, estimate: f64) {
        if !self.steady {
            let bits = (estimate * SHARE).clamp(f64::from(LEAST), f64::from(MOST));
            self.bits.store(bits as u32, Ordering::Relaxed);
        }
    }

    /// Whether the connection is what holds the picture back.
    pub fn held_back(&self) -> bool {
        self.now() < MOST
    }

    /// How much is to be sent at least, in bits a second, filled up with
    /// empty packets where the picture takes less. While it's held back: a
    /// still screen takes less than it's given, and the estimate only rises
    /// on seeing more carried, so it would stay down.
    pub fn least_sent(&self) -> u64 {
        if self.held_back() {
            self.now().into()
        } else {
            0
        }
    }
}
