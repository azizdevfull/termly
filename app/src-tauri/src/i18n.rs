//! Language of what the backend shows by itself: the tray, notifications,
//! system prompts and the Telegram bot. Errors stay in English, since agents
//! read them too; the window translates the ones it shows.

use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Lang {
    #[default]
    En,
    Uz,
}

static UZ: AtomicBool = AtomicBool::new(false);

pub fn set(lang: Lang) {
    UZ.store(lang == Lang::Uz, Ordering::Relaxed);
}

pub fn is_uz() -> bool {
    UZ.load(Ordering::Relaxed)
}

/// The text in the current language.
pub fn tr(en: &'static str, uz: &'static str) -> &'static str {
    if is_uz() { uz } else { en }
}

/// `format!` in the current language: `trf!("Hi {name}", "Salom {name}")`.
macro_rules! trf {
    ($en:literal, $uz:literal $(, $arg:expr)* $(,)?) => {
        if $crate::i18n::is_uz() {
            format!($uz $(, $arg)*)
        } else {
            format!($en $(, $arg)*)
        }
    };
}
pub(crate) use trf;
