// When the pet is on screen. Pure state, driven by the cursor loop, so every
// rule can be tested without a window.
//
// hidden  — the tray's 「隐藏醺儿」: stays hidden until the user shows her again.
// asleep  — 「休眠」: hidden like `hidden`, but wakes by itself the moment a Claude
//           interface opens (closed → open), as well as from the tray or a
//           second launch.
// forced  — shown by hand while 「仅随 Claude 显示」 would keep her away; lasts
//           until Claude next opens, so closing Claude hides her again.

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
}

impl Default for Visibility {
    fn default() -> Self {
        Self {
            hidden: false,
            asleep: false,
            forced: false,
            // Until the first probe, assume open so nothing hides at startup.
            claude_open: true,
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
    pub fn probe(&mut self, open: bool) {
        if open && !self.claude_open {
            self.asleep = false;
            self.forced = false;
        }
        self.claude_open = open;
    }

    // Nothing depends on Claude right now; forget the last answer.
    pub fn unprobed(&mut self) {
        self.claude_open = true;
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

    fn probed(open: bool) -> Visibility {
        let mut v = Visibility::default();
        v.probe(open);
        v
    }

    #[test]
    fn sleep_hides_and_wakes_only_on_claude_opening() {
        let mut v = probed(true);
        assert!(!v.command(Command::Sleep));
        assert!(v.paused(false, false) && v.away() && v.asleep());
        assert!(v.needs_probe(false), "sleep needs probing even without 仅随 Claude");
        v.probe(true);
        assert!(v.asleep(), "already open is not an opening");
        v.probe(false);
        assert!(v.asleep());
        v.probe(true);
        assert!(!v.asleep() && !v.paused(false, false), "closed → open wakes her");
        assert!(!v.needs_probe(false));
    }

    #[test]
    fn tray_and_second_launch_wake_from_sleep_at_once() {
        for command in [Command::Toggle, Command::Show, Command::Open] {
            let mut v = probed(false);
            v.command(Command::Sleep);
            assert!(v.command(command), "{command:?} brings her forward");
            assert!(!v.asleep() && !v.paused(false, false), "{command:?}");
        }
    }

    #[test]
    fn explicit_hide_does_not_wake_with_claude() {
        let mut v = probed(true);
        assert!(!v.command(Command::Toggle));
        assert!(v.paused(false, false) && v.away() && !v.asleep());
        v.probe(false);
        v.probe(true);
        assert!(v.paused(false, false), "only sleep reacts to Claude opening");
        assert!(v.command(Command::Toggle));
        assert!(!v.paused(false, false));
    }

    #[test]
    fn claude_only_follows_claude_with_manual_override() {
        let mut v = probed(false);
        assert!(v.paused(false, true), "Claude closed: away");
        assert!(!v.away(), "not hidden on purpose");
        assert!(v.command(Command::Toggle), "tray click calls her out");
        assert!(!v.paused(false, true));
        assert!(!v.command(Command::Toggle), "and hides her again");
        assert!(v.paused(false, true));
        v.command(Command::Show);
        v.probe(true);
        v.probe(false);
        assert!(v.paused(false, true), "override ends once Claude opens and closes");
        v.probe(true);
        assert!(!v.paused(false, true));
        assert!(v.paused(true, true), "fullscreen still pauses");
    }

    #[test]
    fn sleeping_with_claude_only_off_still_tracks_the_edge() {
        let mut v = Visibility::default();
        v.unprobed();
        v.command(Command::Sleep);
        v.probe(false);
        assert!(v.asleep());
        v.probe(true);
        assert!(!v.asleep());
        v.unprobed();
        assert!(!v.paused(false, false));
    }
}
