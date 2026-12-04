#![cfg(feature = "selftest")]
// The self-test's native side (M4 Task 3). Compiled only with the `selftest` cargo feature, which only desktop/scripts/selftest-build.sh
// turns on; a release build has none of this, and desktop/scripts/check-app.sh fails a release .app whose binary holds these names.
// The page's half is app/src/platform/mac-selftest.ts, in a page built with VITE_MAC_SELFTEST=1.
//   selftest_mode   what TTT_MAC_SELFTEST says at launch ("" when unset: a test build launched by hand is the app as it is);
//   selftest_say    one line to standard output, prefixed, for the check that launched the app to read;
//   selftest_quit   ends the app with the code the drive chose;
//   selftest_step   the step the drive has reached, kept for the deadline below.
// The test build grants these four through `tauri build --config` (an inline capability), never through capabilities/.
//
// The deadline. About 7 s after launch WebKit suspends the page's process, and with it the drive's own timers: a drive that stalls
// then never says `fail`, and a drive that has said its line may never get to selftest_quit. So when TTT_MAC_SELFTEST is set, a
// native thread, which is not suspended with the page, gives the whole run DEADLINE. Only selftest_quit cancels it. When it passes:
//   the page has said its line (`result` or `fail`): the app ends with that line's code (0 or 1) and nothing more is printed, since
//     the checks read every `ttt-selftest: ` line and a second one would break their reading;
//   it has not: a `fail` line naming the last step the page reported (or that it reported none), and the app ends with code 1.
// The page's lines and the deadline's line are printed under one lock, and once the deadline has ended the run nothing more is
// printed: whichever comes first decides, and there are never two lines from a race between them.
use std::sync::{Condvar, Mutex, PoisonError};
use std::time::Duration;

use tauri::ipc::Invoke;
use tauri::Wry;

/// The environment variable a check sets when it launches the test build.
pub const ENV: &str = "TTT_MAC_SELFTEST";
/// The prefix of every line the self-test prints.
pub const PREFIX: &str = "ttt-selftest: ";
const COMMANDS: [&str; 4] = ["selftest_mode", "selftest_say", "selftest_quit", "selftest_step"];

/// The whole run's deadline. A passing drive says its line in 1 to 2 s (3.5 s with drive-ollama's model list and its pause) and
/// quits HOLD_OPEN_MS (3 s) later; the page's own step wait is 30 s, so a drive that is running but lost says its own `fail` first.
/// 90 s leaves room for a slow cold launch of WebKit, and ends well inside the 300 s that privacy-check.sh and update-check.sh
/// allow, so a stall is named, not timed out in silence.
pub const DEADLINE: Duration = Duration::from_secs(90);

/// The run as the native side knows it: the last step reached, the code of the line the page said (if it has), whether it quit,
/// and whether the deadline has ended it.
pub struct Watchdog {
    state: Mutex<Progress>,
    quit_now: Condvar,
}

struct Progress {
    last: Option<String>,
    said: Option<i32>,
    quit: bool,
    ended: bool,
}

/// How the wait ended.
#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// selftest_quit came in time.
    Quit,
    /// The deadline passed after the page said its line, whose code this is (0 for `result`, 1 for `fail`).
    Said(i32),
    /// The deadline passed before the page said a line; the last step reached, if any.
    Stalled(Option<String>),
}

/// What the deadline does: the line to print, if any, and the code to end the app with.
#[derive(Debug, PartialEq, Eq)]
pub struct Ending {
    pub line: Option<String>,
    pub code: i32,
}

impl Watchdog {
    pub const fn new() -> Self {
        Self { state: Mutex::new(Progress { last: None, said: None, quit: false, ended: false }), quit_now: Condvar::new() }
    }

    /// The page reached a step. Ignored once it has said its line.
    pub fn step(&self, name: &str) {
        let mut s = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        if s.said.is_none() {
            s.last = Some(name.to_string());
        }
    }

    /// The page says a line: printed with `print` and recorded, under the lock, unless the deadline has already ended the run (then
    /// nothing is printed). A `result` or `fail` line is the page's line, and the first one counts; the deadline still runs.
    pub fn say(&self, line: &str, print: &mut dyn FnMut(&str)) {
        let mut s = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        if s.ended {
            return;
        }
        print(line);
        if s.said.is_none() {
            s.said = line_code(line);
        }
    }

    /// The page quit: the deadline is cancelled. Gives whether the page's own exit should be asked for: false once the deadline has
    /// ended the run, so that the deadline's code stands (each exit request overwrites the code).
    pub fn quit(&self) -> bool {
        let mut s = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        s.quit = true;
        self.quit_now.notify_all();
        !s.ended
    }

    /// Waits until the page quits or `deadline` has passed. If the page quit, None. Otherwise the run is ended (no later line is
    /// printed), the ending's line, if it has one, is printed with `print` under the same lock, and its exit code is given.
    pub fn expire(&self, deadline: Duration, print: &mut dyn FnMut(&str)) -> Option<i32> {
        let s = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let (mut s, _) = self.quit_now.wait_timeout_while(s, deadline, |s| !s.quit).unwrap_or_else(PoisonError::into_inner);
        let outcome = match (s.quit, s.said) {
            (true, _) => Outcome::Quit,
            (false, Some(code)) => Outcome::Said(code),
            (false, None) => Outcome::Stalled(s.last.clone()),
        };
        let end = ending(outcome, deadline)?;
        s.ended = true;
        if let Some(line) = &end.line {
            print(line);
        }
        Some(end.code)
    }
}

/// The deadline's ending for an outcome: none if the page quit; the line's own code and no line if the page had said one; else the
/// stall line and code 1.
pub fn ending(outcome: Outcome, deadline: Duration) -> Option<Ending> {
    match outcome {
        Outcome::Quit => None,
        Outcome::Said(code) => Some(Ending { line: None, code }),
        Outcome::Stalled(last) => Some(Ending { line: Some(stall_line(last.as_deref(), deadline)), code: 1 }),
    }
}

/// The `fail` line for a stall: the last step reached, or that none was.
pub fn stall_line(last: Option<&str>, deadline: Duration) -> String {
    let secs = deadline.as_secs();
    match last {
        Some(step) => format!("fail the drive stalled after step \"{step}\" (deadline {secs} s)"),
        None => format!("fail the drive stalled before it reached any step (deadline {secs} s)"),
    }
}

/// The code a line the page says implies: 0 for its `result`, 1 for its `fail`, none for any other line.
fn line_code(line: &str) -> Option<i32> {
    if line.starts_with("result ") {
        Some(0)
    } else if line.starts_with("fail ") {
        Some(1)
    } else {
        None
    }
}

static WATCH: Watchdog = Watchdog::new();

/// One line to standard output, prefixed.
fn print_line(line: &str) {
    use std::io::Write;
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{PREFIX}{}", line.replace('\n', " "));
    let _ = out.flush();
}

#[tauri::command]
fn selftest_mode() -> String {
    std::env::var(ENV).unwrap_or_default()
}

#[tauri::command]
fn selftest_say(line: String) {
    WATCH.say(&line, &mut print_line);
}

#[tauri::command]
fn selftest_quit(app: tauri::AppHandle, code: i32) {
    if WATCH.quit() {
        app.exit(code);
    }
}

#[tauri::command]
fn selftest_step(name: String) {
    WATCH.step(&name);
}

/// The app's setup hook in a test build: when the app was launched for a self-test (TTT_MAC_SELFTEST set, in any mode, `count`
/// included, since every mode waits on the page), starts the deadline on its own thread. A test build launched by hand has none.
pub fn start(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    if std::env::var(ENV).unwrap_or_default().is_empty() {
        return Ok(());
    }
    let handle = app.handle().clone();
    std::thread::Builder::new().name("selftest-deadline".into()).spawn(move || {
        if let Some(code) = WATCH.expire(DEADLINE, &mut print_line) {
            handle.exit(code);
            // If the event loop does not end the app, this thread does.
            std::thread::sleep(Duration::from_secs(5));
            std::process::exit(code);
        }
    })?;
    Ok(())
}

fn own_commands() -> impl Fn(Invoke<Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![selftest_mode, selftest_say, selftest_quit, selftest_step]
}

/// The app's own handler, with the four self-test commands added in front of it.
pub fn with_selftest(app: impl Fn(Invoke<Wry>) -> bool + Send + Sync + 'static) -> impl Fn(Invoke<Wry>) -> bool + Send + Sync + 'static {
    let own = own_commands();
    move |invoke: Invoke<Wry>| {
        if COMMANDS.contains(&invoke.message.command()) {
            own(invoke)
        } else {
            app(invoke)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::time::Instant;

    const SHORT: Duration = Duration::from_millis(60);

    /// A run that went as `run` says, its deadline waited out on SHORT (the line is worded with DEADLINE): every line printed, by
    /// the page or by the deadline, and the deadline's exit code, if it ended the run.
    fn ends(run: impl Fn(&Watchdog, &mut dyn FnMut(&str))) -> (Vec<String>, Option<i32>) {
        let w = Watchdog::new();
        let mut printed = Vec::new();
        run(&w, &mut |l: &str| printed.push(l.to_string()));
        let code = w.expire_worded(SHORT, DEADLINE, &mut |l: &str| printed.push(l.to_string()));
        (printed, code)
    }

    impl Watchdog {
        /// expire, waited on `wait` but worded with `worded`, so a test need not wait 90 s to read the real line.
        fn expire_worded(&self, wait: Duration, worded: Duration, print: &mut dyn FnMut(&str)) -> Option<i32> {
            let mut line = None;
            let code = self.expire(wait, &mut |l: &str| line = Some(l.to_string()));
            if let Some(l) = line {
                print(&l.replace(&format!("(deadline {} s)", wait.as_secs()), &format!("(deadline {} s)", worded.as_secs())));
            }
            code
        }
    }

    #[test]
    fn no_line_said_prints_the_stall_line_naming_the_last_step_and_exits_1() {
        let (printed, code) = ends(|w, _| {
            w.step("press Start");
            w.step("press /New lawyer/");
        });
        assert_eq!(printed, ["fail the drive stalled after step \"press /New lawyer/\" (deadline 90 s)"]);
        assert_eq!(code, Some(1));
    }

    #[test]
    fn no_step_reached_says_so() {
        let (printed, code) = ends(|_, _| {});
        assert_eq!(printed, ["fail the drive stalled before it reached any step (deadline 90 s)"]);
        assert_eq!(code, Some(1));
    }

    #[test]
    fn a_result_said_and_no_quit_exits_0_and_prints_nothing_more() {
        let (printed, code) = ends(|w, p| {
            w.step("read what is stored");
            w.say("result {\"mode\":\"drive\"}", p);
            w.step("a step after the line");
        });
        assert_eq!(printed, ["result {\"mode\":\"drive\"}"]);
        assert_eq!(code, Some(0));
    }

    #[test]
    fn a_fail_said_and_no_quit_exits_1_and_prints_nothing_more() {
        let (printed, code) = ends(|w, p| {
            w.step("press Start");
            w.say("fail waited 30 s for the button Start (screen: )", p);
        });
        assert_eq!(printed, ["fail waited 30 s for the button Start (screen: )"]);
        assert_eq!(code, Some(1));
    }

    #[test]
    fn the_first_line_counts_and_other_lines_are_not_a_line() {
        let (_, code) = ends(|w, p| {
            w.say("fail one", p);
            w.say("result {}", p);
        });
        assert_eq!(code, Some(1));
        let (printed, code) = ends(|w, p| w.say("failing", p));
        assert_eq!(printed.len(), 2);
        assert!(printed[1].starts_with("fail the drive stalled"));
        assert_eq!(code, Some(1));
    }

    #[test]
    fn once_the_deadline_has_ended_the_run_a_later_say_prints_nothing() {
        let w = Watchdog::new();
        let mut printed: Vec<String> = Vec::new();
        w.step("press Start");
        assert_eq!(w.expire(SHORT, &mut |l: &str| printed.push(l.to_string())), Some(1));
        w.say("result {\"mode\":\"drive\"}", &mut |l: &str| printed.push(l.to_string()));
        w.say("fail too late", &mut |l: &str| printed.push(l.to_string()));
        assert_eq!(printed.len(), 1, "{printed:?}");
        assert!(printed[0].starts_with("fail the drive stalled after step \"press Start\""));
    }

    #[test]
    fn quitting_after_the_deadline_has_ended_the_run_does_not_ask_to_exit() {
        let w = Watchdog::new();
        w.step("press Start");
        assert_eq!(w.expire(SHORT, &mut |_: &str| {}), Some(1));
        assert!(!w.quit(), "a quit after the deadline's ending would overwrite its exit code");
    }

    #[test]
    fn quitting_before_the_deadline_asks_to_exit() {
        let w = Watchdog::new();
        w.say("result {}", &mut |_: &str| {});
        assert!(w.quit());
        assert_eq!(w.expire(SHORT, &mut |_: &str| {}), None);
    }

    #[test]
    fn quitting_cancels_it_whether_or_not_a_line_was_said() {
        assert_eq!(ends(|w, _| { w.step("press Start"); w.quit(); }), (vec![], None));
        assert_eq!(ends(|w, p| { w.say("result {}", p); w.quit(); }), (vec!["result {}".to_string()], None));
    }

    #[test]
    fn a_quit_while_waiting_wakes_the_wait_at_once() {
        let w = Arc::new(Watchdog::new());
        let other = Arc::clone(&w);
        let at = Instant::now();
        let ender = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(20));
            other.say("result {}", &mut |_: &str| {});
            std::thread::sleep(Duration::from_millis(20));
            other.quit();
        });
        assert_eq!(w.expire(Duration::from_secs(10), &mut |_: &str| {}), None);
        assert!(at.elapsed() < Duration::from_secs(5));
        ender.join().unwrap();
    }

    #[test]
    fn the_line_is_worded_with_the_deadline() {
        assert_eq!(stall_line(Some("press Start"), DEADLINE), "fail the drive stalled after step \"press Start\" (deadline 90 s)");
    }

    #[test]
    fn the_deadline_is_well_inside_the_checks_300_s_and_beyond_the_pages_own_30_s() {
        assert!(DEADLINE > Duration::from_secs(30) && DEADLINE <= Duration::from_secs(150));
    }
}
