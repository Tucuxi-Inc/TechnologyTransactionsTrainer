// The learner's provider key, kept in the macOS Keychain: service SERVICE, account the provider's name. The page can set it, ask
// whether it is there, and delete it (key_set, key_present, key_delete in main.rs). Nothing returns it to the page: there is no
// key_get. Only native_fetch.rs reads it, to add it to a request to the provider's own host.
//
// Every error the page can see is one of KeyError's own sentences. The keyring crate's errors are never passed on: one of them
// (BadEncoding) carries the stored bytes, so its text could hold the key.
//
// The store is behind a trait so the tests run without the Keychain (an in-memory double, MemoryStore); the real Keychain path
// has one #[ignore] test, under a test-only service name, that cleans up what it creates.

#[cfg(test)]
use std::collections::HashMap;
#[cfg(test)]
use std::sync::Mutex;

/// The Keychain service the app's items are filed under (the app's identifier).
#[cfg(not(feature = "selftest"))]
pub const SERVICE: &str = "com.tucuxi.technologytransactionstrainer";
/// A self-test build (desktop/scripts/selftest-build.sh) files under its own service, as its identifier is its own, so it can never
/// read, write or delete the learner's real key.
#[cfg(feature = "selftest")]
pub const SERVICE: &str = "com.tucuxi.technologytransactionstrainer.selftest";

/// The providers that have a key. Ollama needs none.
pub const KEYED_PROVIDERS: &[&str] = &["anthropic"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeyError {
    /// No item for this provider.
    Missing,
    /// The Keychain said no: access denied, locked, or the item could not be read or written.
    Refused,
    /// A provider that has no key, or an empty key.
    Invalid,
}

impl KeyError {
    /// The only text of a Keychain error that leaves this module. The page tells these apart by their first word.
    pub fn message(self) -> &'static str {
        match self {
            KeyError::Missing => "keychain-missing: no key is saved for this provider",
            KeyError::Refused => "keychain-refused: the Keychain did not give access to the key",
            KeyError::Invalid => "keychain-invalid: not a provider key the app keeps",
        }
    }
}

/// Where keys are kept. `get` is for native_fetch only; no command returns its value.
pub trait KeyStore: Send + Sync {
    fn set(&self, account: &str, key: &str) -> Result<(), KeyError>;
    fn get(&self, account: &str) -> Result<String, KeyError>;
    /// Deleting an item that is not there is not an error.
    fn delete(&self, account: &str) -> Result<(), KeyError>;
}

fn keyed(provider: &str) -> Result<(), KeyError> {
    if KEYED_PROVIDERS.contains(&provider) {
        Ok(())
    } else {
        Err(KeyError::Invalid)
    }
}

/// A provider that has a key, and a key that is not empty.
pub fn check_key(provider: &str, key: &str) -> Result<(), String> {
    keyed(provider).map_err(KeyError::message)?;
    if key.trim().is_empty() {
        return Err(KeyError::Invalid.message().into());
    }
    Ok(())
}

/// key_set: the key goes to the store, and nowhere else.
pub fn set(store: &dyn KeyStore, provider: &str, key: &str) -> Result<(), String> {
    check_key(provider, key)?;
    store.set(provider, key).map_err(|e| e.message().to_string())
}

/// key_present: Ok(true) or Ok(false), or Err when the Keychain refused (the page then asks for the key again).
pub fn present(store: &dyn KeyStore, provider: &str) -> Result<bool, String> {
    keyed(provider).map_err(KeyError::message)?;
    match store.get(provider) {
        Ok(_) => Ok(true),
        Err(KeyError::Missing) => Ok(false),
        Err(e) => Err(e.message().into()),
    }
}

/// key_delete.
pub fn delete(store: &dyn KeyStore, provider: &str) -> Result<(), String> {
    keyed(provider).map_err(KeyError::message)?;
    store.delete(provider).map_err(|e| e.message().to_string())
}

/// The macOS Keychain, through the keyring crate.
pub struct Keychain {
    service: String,
}

impl Keychain {
    pub fn new(service: &str) -> Self {
        Keychain { service: service.to_string() }
    }

    fn entry(&self, account: &str) -> Result<keyring::Entry, KeyError> {
        keyring::Entry::new(&self.service, account).map_err(|_| KeyError::Refused)
    }
}

fn from_keyring(e: keyring::Error) -> KeyError {
    match e {
        keyring::Error::NoEntry => KeyError::Missing,
        _ => KeyError::Refused,
    }
}

impl KeyStore for Keychain {
    fn set(&self, account: &str, key: &str) -> Result<(), KeyError> {
        self.entry(account)?.set_password(key).map_err(from_keyring)
    }

    fn get(&self, account: &str) -> Result<String, KeyError> {
        self.entry(account)?.get_password().map_err(from_keyring)
    }

    fn delete(&self, account: &str) -> Result<(), KeyError> {
        match self.entry(account)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(from_keyring(e)),
        }
    }
}

/// The tests' Keychain: a map, which can be told to refuse every call as the Keychain does when the learner denies access or it
/// is locked.
#[cfg(test)]
#[derive(Default)]
pub struct MemoryStore {
    items: Mutex<HashMap<String, String>>,
    refuse: std::sync::atomic::AtomicBool,
}

#[cfg(test)]
impl MemoryStore {
    pub fn refusing(&self, on: bool) {
        self.refuse.store(on, std::sync::atomic::Ordering::SeqCst);
    }

    fn refused(&self) -> bool {
        self.refuse.load(std::sync::atomic::Ordering::SeqCst)
    }
}

#[cfg(test)]
impl KeyStore for MemoryStore {
    fn set(&self, account: &str, key: &str) -> Result<(), KeyError> {
        if self.refused() {
            return Err(KeyError::Refused);
        }
        self.items.lock().unwrap().insert(account.into(), key.into());
        Ok(())
    }

    fn get(&self, account: &str) -> Result<String, KeyError> {
        if self.refused() {
            return Err(KeyError::Refused);
        }
        self.items.lock().unwrap().get(account).cloned().ok_or(KeyError::Missing)
    }

    fn delete(&self, account: &str) -> Result<(), KeyError> {
        if self.refused() {
            return Err(KeyError::Refused);
        }
        self.items.lock().unwrap().remove(account);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RELEASE_SERVICE: &str = "com.tucuxi.technologytransactionstrainer";

    /// A release build files the key under the app's identifier, exactly.
    #[cfg(not(feature = "selftest"))]
    #[test]
    fn a_release_build_files_the_key_under_the_identifier_exactly() {
        assert_eq!(SERVICE, RELEASE_SERVICE);
        let main = include_str!("main.rs");
        assert_eq!(main.matches("Keychain::new(").count(), 1);
        assert!(main.contains("Keychain::new(keychain::SERVICE)"));
    }

    /// Run with `cargo test --features selftest`: the test build's service is its own, never the learner's.
    #[cfg(feature = "selftest")]
    #[test]
    fn a_self_test_build_never_names_the_real_keychain_service() {
        assert_ne!(SERVICE, RELEASE_SERVICE);
        assert_eq!(SERVICE, format!("{RELEASE_SERVICE}.selftest"));
        assert_eq!(Keychain::new(SERVICE).service, "com.tucuxi.technologytransactionstrainer.selftest");
        // And the app's own store is made with it (main.rs's one Keychain::new).
        let main = include_str!("main.rs");
        assert_eq!(main.matches("Keychain::new(").count(), 1);
        assert!(main.contains("Keychain::new(keychain::SERVICE)"));
    }

    #[test]
    fn only_the_anthropic_key_is_kept_and_an_empty_key_is_refused() {
        let s = MemoryStore::default();
        assert!(set(&s, "ollama", "k").is_err());
        assert!(set(&s, "", "k").is_err());
        assert!(set(&s, "anthropic", "  ").is_err());
        assert_eq!(present(&s, "anthropic"), Ok(false));
        set(&s, "anthropic", "sk-ant-test").unwrap();
        assert_eq!(present(&s, "anthropic"), Ok(true));
        delete(&s, "anthropic").unwrap();
        assert_eq!(present(&s, "anthropic"), Ok(false));
        // Deleting what is not there is fine.
        delete(&s, "anthropic").unwrap();
    }

    /// The real Keychain, under a test-only service name. Ignored by default: run with `cargo test -- --ignored`. It removes the
    /// item it creates, whether it passes or fails.
    #[test]
    #[ignore]
    fn the_real_keychain_sets_finds_and_deletes_under_a_test_service() {
        const TEST_SERVICE: &str = "com.tucuxi.technologytransactionstrainer.cargo-test";
        struct Cleanup(Keychain);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = self.0.delete("anthropic");
            }
        }
        let k = Cleanup(Keychain::new(TEST_SERVICE));
        assert_eq!(present(&k.0, "anthropic"), Ok(false));
        set(&k.0, "anthropic", "sk-ant-cargo-test-not-a-key").unwrap();
        assert_eq!(present(&k.0, "anthropic"), Ok(true));
        assert_eq!(k.0.get("anthropic").unwrap(), "sk-ant-cargo-test-not-a-key");
        delete(&k.0, "anthropic").unwrap();
        assert_eq!(present(&k.0, "anthropic"), Ok(false));
    }
}
