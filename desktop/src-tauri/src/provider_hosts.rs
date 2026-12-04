// The only places native_fetch sends a request: Anthropic's API, and Ollama on this computer, and on each only the paths the app's
// calls use. Any other address is refused before anything is sent. This is not allow.rs, which holds the two addresses the app
// hands to the browser.
//
// The paths, from the app's provider code (app/src/provider): the Anthropic SDK's models.list (GET /v1/models), models.retrieve
// (GET /v1/models/{id}) and messages.create / messages.stream (POST /v1/messages); Ollama's /api/tags and /api/chat.

use reqwest::Url;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Provider {
    /// https://api.anthropic.com: the key is added natively.
    Anthropic,
    /// http://localhost:11434 or http://127.0.0.1:11434: no key.
    Ollama,
}

/// A model id as Anthropic writes them: letters, digits, `.`, `_` and `-`, and not only dots. Nothing percent-encoded (an encoded
/// `/` or `..` would reach another path), and nothing else.
fn model_id(id: &str) -> bool {
    !id.is_empty()
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        && !id.bytes().all(|b| b == b'.')
}

fn anthropic_path(path: &str) -> bool {
    match path {
        "/v1/messages" | "/v1/models" => true,
        _ => path.strip_prefix("/v1/models/").is_some_and(model_id),
    }
}

fn ollama_path(path: &str) -> bool {
    path == "/api/tags" || path == "/api/chat"
}

/// Which provider `url` is on, or None for any other address. Scheme, host and port must match exactly, the address may carry
/// no user name or password, and the path must be one the app uses there.
pub fn provider_for(url: &str) -> Option<Provider> {
    let u = Url::parse(url).ok()?;
    if !u.username().is_empty() || u.password().is_some() {
        return None;
    }
    let host = u.host_str()?;
    match (u.scheme(), host, u.port_or_known_default()) {
        ("https", "api.anthropic.com", Some(443)) if anthropic_path(u.path()) => Some(Provider::Anthropic),
        ("http", "localhost" | "127.0.0.1", Some(11434)) if u.port() == Some(11434) && ollama_path(u.path()) => Some(Provider::Ollama),
        _ => None,
    }
}
