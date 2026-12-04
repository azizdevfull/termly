//! Touch ID / Windows Hello before a saved password is used.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// How long one confirmation keeps saved passwords usable.
const UNLOCKED_FOR: Duration = Duration::from_secs(15 * 60);
#[cfg(any(windows, target_os = "macos"))]
const PROMPT_TIMEOUT: Duration = Duration::from_secs(120);

pub struct Unlock {
    required: AtomicBool,
    until: Mutex<Option<Instant>>,
    /// One prompt at a time; callers waiting behind it reuse its result.
    prompt: Mutex<()>,
}

impl Unlock {
    pub fn new(required: bool) -> Self {
        Self {
            required: AtomicBool::new(required),
            until: Mutex::new(None),
            prompt: Mutex::new(()),
        }
    }

    pub fn set_required(&self, required: bool) {
        self.required.store(required, Ordering::Relaxed);
        *self.until.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }

    fn unlocked(&self) -> bool {
        self.until
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_some_and(|until| Instant::now() < until)
    }

    /// Asks the user to confirm it is them unless that happened recently.
    /// Blocks until they answer: call it off the main thread.
    pub fn ensure(&self, reason: &str) -> Result<(), String> {
        if !self.required.load(Ordering::Relaxed) || self.unlocked() {
            return Ok(());
        }
        let _prompt = self.prompt.lock().unwrap_or_else(|e| e.into_inner());
        if self.unlocked() {
            return Ok(());
        }
        verify(reason)?;
        *self.until.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now() + UNLOCKED_FOR);
        Ok(())
    }
}

/// Shows the system prompt (Touch ID, Windows Hello, or the account password).
#[cfg(any(windows, target_os = "macos"))]
pub fn verify(reason: &str) -> Result<(), String> {
    use robius_authentication::{AndroidText, Context, Error, PolicyBuilder, Text, WindowsText};

    let describe = |e: Error| match e {
        Error::UserCanceled | Error::AppCanceled | Error::SystemCanceled => {
            "you cancelled the confirmation".to_owned()
        }
        Error::Authentication => "the confirmation failed".to_owned(),
        Error::Exhausted => "too many failed attempts; try again later".to_owned(),
        Error::Unavailable | Error::NotEnrolled | Error::PasscodeNotSet | Error::NotConfigured => {
            "Touch ID / Windows Hello is not set up on this computer".to_owned()
        }
        other => format!("the confirmation failed: {other:?}"),
    };
    let policy = PolicyBuilder::new()
        .build()
        .ok_or("this computer cannot confirm it is you")?;
    let text = Text {
        android: AndroidText {
            title: "Termly",
            subtitle: None,
            description: None,
        },
        apple: reason,
        windows: WindowsText::new_truncated("Termly", reason),
    };
    let (tx, rx) = std::sync::mpsc::channel();
    Context::new(())
        .authenticate(text, &policy, move |result| {
            let _ = tx.send(result);
        })
        .map_err(describe)?;
    match rx.recv_timeout(PROMPT_TIMEOUT) {
        Ok(result) => result.map_err(describe),
        Err(_) => Err("no answer to the confirmation".into()),
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn verify(_reason: &str) -> Result<(), String> {
    Err("Touch ID / Windows Hello is only available on macOS and Windows".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn not_required_never_prompts() {
        assert_eq!(Unlock::new(false).ensure("test"), Ok(()));
    }

    #[test]
    fn a_recent_confirmation_is_reused() {
        let unlock = Unlock::new(true);
        *unlock.until.lock().unwrap() = Some(Instant::now() + UNLOCKED_FOR);
        assert_eq!(unlock.ensure("test"), Ok(()));
    }

    #[test]
    fn changing_the_setting_forgets_the_confirmation() {
        let unlock = Unlock::new(true);
        *unlock.until.lock().unwrap() = Some(Instant::now() + UNLOCKED_FOR);
        unlock.set_required(true);
        assert!(!unlock.unlocked());
    }
}
