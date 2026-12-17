// When the pet is on screen. Pure state, driven by the cursor loop, so every
// rule can be tested without a window.
//
// hidden  — the tray's 「隐藏醺儿」: stays hidden until the user shows her again.
// asleep  — 「休眠」: hidden like `hidden`, but wakes by itself the moment a Claude
//           interface opens (closed → open), as well as from the tray or a
//           second launch.
// forced  — shown by hand while 「仅随 Claude 显示」 would keep her away; lasts
//           until Claude next opens, so closing Claude hides her again.
//
// "Claude closed" must hold for CLOSE_DEBOUNCE before it counts, so reloading
// a page or switching chats does not make her blink; "open" counts at once.
use std::time::{Duration, Instant};

pub const CLOSE_DEBOUNCE: Duration = Duration::from_secs(5);

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Command {
    // Left click on the tray icon or its 隐藏/显示 item.
    Toggle,
    // A second launch of the exe.
    Show,
    // Settings, update check or 归位 from the tray: these need her visible.
    Open,
    Sleep,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Visibility {
    hidden: bool,
    asleep: bool,
    forced: bool,
    claude_open: bool,
    // First probe in the current run of "closed" answers.
    closed_since: Option<Instant>,
}

impl Default for Visibility {
    fn default() -> Self {
        Self {
            hidden: false,
            asleep: false,
            forced: false,
            // Until the first probe, assume open so nothing hides at startup.
            claude_open: true,
            closed_since: None,
        }
    }
}

impl Visibility {
    // Returns true when the command should bring her forward (unminimize and
    // focus), false when it only hid her.
    pub fn command(&mut self, command: Command) -> bool {
        match command {
            Command::Sleep => {
                self.asleep = true;
                self.hidden = false;
                self.forced = false;
                false
            }
            Command::Toggle if !self.asleep && !self.hidden && (self.claude_open || self.forced) => {
                self.hidden = true;
                self.forced = false;
                false
            }
            Command::Toggle | Command::Show | Command::Open => {
                self.asleep = false;
                self.hidden = false;
                self.forced = !self.claude_open;
                true
            }
        }
    }

    // Probing costs a window enumeration and a folder scan, so only do it when
    // the answer matters.
    pub fn needs_probe(&self, claude_only: bool) -> bool {
        claude_only || self.asleep
    }

    // A fresh answer to "is a Claude interface open?". The closed → open edge
    // wakes her from sleep and ends a manual override.
    pub fn probe(&mut self, open: bool, now: Instant) {
        if open {
            self.closed_since = None;
            if !self.claude_open {
                self.asleep = false;
                self.forced = false;
            }
            self.claude_open = true;
            return;
        }
        let since = *self.closed_since.get_or_insert(now);
        if now.saturating_duration_since(since) >= CLOSE_DEBOUNCE {
            self.claude_open = false;
        }
    }

    // Nothing depends on Claude right now; forget the last answer.
    pub fn unprobed(&mut self) {
        self.claude_open = true;
        self.closed_since = None;
    }

    pub fn paused(&self, fullscreen: bool, claude_only: bool) -> bool {
        self.hidden
            || self.asleep
            || fullscreen
            || (claude_only && !(self.claude_open || self.forced))
    }

    // The tray item reads 「显示醺儿」 while she is away on purpose.
    pub fn away(&self) -> bool {
        self.hidden || self.asleep
    }

    pub fn asleep(&self) -> bool {
        self.asleep
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // A probe clock: each "closed" answer is followed by enough time for the
    // debounce, so the older tests read as before.
    struct Clock(Instant);
    impl Clock {
        fn new() -> Self {
            Self(Instant::now())
        }
        fn probe(&mut self, v: &mut Visibility, open: bool) {
            v.probe(open, self.0);
            if !open {
                self.0 += CLOSE_DEBOUNCE;
                v.probe(false, self.0);
            }
            self.0 += Duration::from_secs(2);
        }
    }

    fn probed(clock: &mut Clock, open: bool) -> Visibility {
        let mut v = Visibility::default();
        clock.probe(&mut v, open);
        v
    }

    #[test]
    fn sleep_hides_and_wakes_only_on_claude_opening() {
        let c = &mut Clock::new();
        let mut v = probed(c, true);
        assert!(!v.command(Command::Sleep));
        assert!(v.paused(false, false) && v.away() && v.asleep());
        assert!(v.needs_probe(false), "sleep needs probing even without 仅随 Claude");
        c.probe(&mut v, true);
        assert!(v.asleep(), "already open is not an opening");
        c.probe(&mut v, false);
        assert!(v.asleep());
        c.probe(&mut v, true);
        assert!(!v.asleep() && !v.paused(false, false), "closed → open wakes her");
        assert!(!v.needs_probe(false));
    }

    #[test]
    fn tray_and_second_launch_wake_from_sleep_at_once() {
        for command in [Command::Toggle, Command::Show, Command::Open] {
            let c = &mut Clock::new();
            let mut v = probed(c, false);
            v.command(Command::Sleep);
            assert!(v.command(command), "{command:?} brings her forward");
            assert!(!v.asleep() && !v.paused(false, false), "{command:?}");
        }
    }

    #[test]
    fn explicit_hide_does_not_wake_with_claude() {
        let c = &mut Clock::new();
        let mut v = probed(c, true);
        assert!(!v.command(Command::Toggle));
        assert!(v.paused(false, false) && v.away() && !v.asleep());
        c.probe(&mut v, false);
        c.probe(&mut v, true);
        assert!(v.paused(false, false), "only sleep reacts to Claude opening");
        assert!(v.command(Command::Toggle));
        assert!(!v.paused(false, false));
    }

    #[test]
    fn claude_only_follows_claude_with_manual_override() {
        let c = &mut Clock::new();
        let mut v = probed(c, false);
        assert!(v.paused(false, true), "Claude closed: away");
        assert!(!v.away(), "not hidden on purpose");
        assert!(v.command(Command::Toggle), "tray click calls her out");
        assert!(!v.paused(false, true));
        assert!(!v.command(Command::Toggle), "and hides her again");
        assert!(v.paused(false, true));
        v.command(Command::Show);
        c.probe(&mut v, true);
        c.probe(&mut v, false);
        assert!(v.paused(false, true), "override ends once Claude opens and closes");
        c.probe(&mut v, true);
        assert!(!v.paused(false, true));
        assert!(v.paused(true, true), "fullscreen still pauses");
    }

    #[test]
    fn sleeping_with_claude_only_off_still_tracks_the_edge() {
        let c = &mut Clock::new();
        let mut v = Visibility::default();
        v.unprobed();
        v.command(Command::Sleep);
        c.probe(&mut v, false);
        assert!(v.asleep());
        c.probe(&mut v, true);
        assert!(!v.asleep());
        v.unprobed();
        assert!(!v.paused(false, false));
    }

    #[test]
    fn closing_waits_five_seconds_opening_is_immediate() {
        let t = Instant::now();
        let s = Duration::from_secs;
        let mut v = Visibility::default();
        v.probe(true, t);
        v.probe(false, t + s(1));
        v.probe(false, t + s(3));
        assert!(!v.paused(false, true), "4 s of closed: still shown (page reload)");
        v.probe(true, t + s(5));
        v.probe(false, t + s(7));
        v.probe(false, t + s(11));
        assert!(!v.paused(false, true), "a blip of open restarts the 5 s");
        v.probe(false, t + s(12));
        assert!(v.paused(false, true), "5 s closed in a row: away");
        v.probe(true, t + s(13));
        assert!(!v.paused(false, true), "open again: back at once");
        // Asleep: a short close does not arm the wake edge.
        v.command(Command::Sleep);
        v.probe(false, t + s(20));
        v.probe(true, t + s(22));
        assert!(v.asleep(), "closed for 2 s was not really closed");
        v.probe(false, t + s(30));
        v.probe(false, t + s(35));
        v.probe(true, t + s(37));
        assert!(!v.asleep(), "a real close, then open, wakes her");
    }
}
