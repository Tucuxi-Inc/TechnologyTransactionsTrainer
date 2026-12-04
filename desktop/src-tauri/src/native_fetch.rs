// Every provider call the Mac app makes. The page has no network (connect-src is the IPC channel only), so its Anthropic SDK and
// its Ollama calls are given `nativeFetch` (app/src/platform/desktop.ts), which hands each request here:
//   - only the provider hosts (provider_hosts.rs) are reached; anything else is refused before a connection is made;
//   - to Anthropic, the key is read from the Keychain (keychain.rs) and set as x-api-key, and any x-api-key or authorization the
//     page sent is dropped. A key that cannot be read is an error: the request is not sent, with the page's header or without;
//   - no redirect is followed;
//   - the reply's status and headers come back as the command's answer, and its body in frames on a channel, as it arrives:
//     DATA + bytes, then END, or FAILED if the connection broke. The key is never in any of them, nor in an error: errors are
//     this module's own sentences, never the HTTP library's;
//   - native_cancel ends a request, before or after its reply began: the task holding the connection is aborted, which closes it.
//     A page that has gone (the channel refuses a frame) ends it too;
//   - during setup the page asks for the pending key instead (`pending_key`): the key the learner has just typed, held here in
//     memory (key_pending_set), never in the Keychain. Only key_commit, after a check that passed, moves it to the Keychain;
//     key_pending_clear, a page load, or a commit drops it, and the saved key is left as it was until then;
//   - no proxy is used, whatever *_PROXY says: provider traffic goes straight to the provider.
// Nothing here writes a log line.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::{redirect, Client, Method};
use serde::{Deserialize, Serialize};
use tokio::sync::oneshot;
use tokio::task::AbortHandle;

use crate::keychain::{self, KeyError, KeyStore};
use crate::provider_hosts::Provider;

/// A frame of the reply's body: these bytes follow.
pub const DATA: u8 = 0;
/// The body ended normally.
pub const END: u8 = 1;
/// The connection broke before the body ended.
pub const FAILED: u8 = 2;

pub const REFUSED_HOST: &str = "refused: not a provider address";
pub const MALFORMED: &str = "refused: not a request the app sends";
pub const NETWORK: &str = "network: the provider could not be reached";
pub const CANCELLED: &str = "cancelled";

/// What the page asks for. `id` is the page's, and names the request to native_cancel.
#[derive(Debug, Deserialize)]
pub struct NativeRequest {
    pub id: u32,
    pub url: String,
    pub method: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
    /// Setup only: send the pending key (key_pending_set) instead of the Keychain's.
    #[serde(default, rename = "pendingKey")]
    pub pending_key: bool,
}

/// The reply's status and headers, sent back once they arrive.
#[derive(Debug, Serialize, PartialEq)]
pub struct NativeHead {
    pub status: u16,
    pub headers: Vec<(String, String)>,
}

/// Where the body's frames go (the page's channel). False when the page is no longer listening.
pub type Sink = Arc<dyn Fn(Vec<u8>) -> bool + Send + Sync>;

/// Which provider an address is on (provider_hosts::provider_for, in the app).
pub type Allow<'a> = &'a (dyn Fn(&str) -> Option<Provider> + Sync);

/// Headers the page may not set: the key and any other credential, and those the connection itself owns.
const DROPPED_FROM_PAGE: &[&str] = &[
    "x-api-key",
    "authorization",
    "proxy-authorization",
    "cookie",
    "host",
    "content-length",
    "connection",
    "keep-alive",
    "transfer-encoding",
    "te",
    "upgrade",
    "accept-encoding",
];

/// Reply headers the page is not given.
const DROPPED_FROM_REPLY: &[&str] = &["x-api-key", "set-cookie", "connection", "keep-alive", "transfer-encoding"];

/// A cancel can arrive before its request has registered (the two commands are not ordered); it is remembered this long.
const EARLY_CANCEL_KEPT: Duration = Duration::from_secs(60);

struct Slot {
    abort: Option<AbortHandle>,
    cancelled: bool,
    at: Instant,
}

pub struct Natives {
    client: Client,
    store: Arc<dyn KeyStore>,
    inflight: Arc<Mutex<HashMap<u32, Slot>>>,
    /// Setup's pending keys, by provider: in memory only.
    pending: Mutex<HashMap<String, String>>,
}

fn prune(m: &mut HashMap<u32, Slot>) {
    m.retain(|_, s| !(s.abort.is_none() && s.cancelled && s.at.elapsed() > EARLY_CANCEL_KEPT));
}

impl Natives {
    pub fn new(store: Arc<dyn KeyStore>) -> Self {
        let client = Client::builder()
            .redirect(redirect::Policy::none())
            .no_proxy()
            .build()
            .expect("the HTTP client could not be built");
        Natives { client, store, inflight: Arc::new(Mutex::new(HashMap::new())), pending: Mutex::new(HashMap::new()) }
    }

    pub fn store(&self) -> &dyn KeyStore {
        self.store.as_ref()
    }

    /// key_pending_set: hold `key` for setup's calls. It replaces any pending key; the Keychain is not touched.
    pub fn pending_set(&self, provider: &str, key: &str) -> Result<(), String> {
        keychain::check_key(provider, key)?;
        self.pending.lock().unwrap().insert(provider.to_string(), key.to_string());
        Ok(())
    }

    /// key_pending_clear: drop the pending key. The saved key is left as it was.
    pub fn pending_clear(&self, provider: &str) {
        self.pending.lock().unwrap().remove(provider);
    }

    /// Drop every pending key (the page is reloading or has gone).
    pub fn pending_clear_all(&self) {
        self.pending.lock().unwrap().clear();
    }

    /// key_commit: move the pending key to the Keychain. With none pending it is an error. If the Keychain refuses, nothing is
    /// changed: the saved key stays and the pending key is kept, so the learner can try again.
    pub fn commit(&self, provider: &str) -> Result<(), String> {
        let key = self.pending.lock().unwrap().get(provider).cloned().ok_or_else(|| KeyError::Missing.message().to_string())?;
        keychain::set(self.store.as_ref(), provider, &key)?;
        self.pending.lock().unwrap().remove(provider);
        Ok(())
    }

    /// native_cancel: ends request `id`, whether it is waiting for its reply or streaming it. Unknown ids are remembered briefly,
    /// in case the request itself has not registered yet.
    pub fn cancel(&self, id: u32) {
        let mut m = self.inflight.lock().unwrap();
        prune(&mut m);
        match m.get_mut(&id) {
            Some(s) => {
                s.cancelled = true;
                if let Some(a) = s.abort.take() {
                    a.abort();
                    m.remove(&id);
                }
            }
            None => {
                m.insert(id, Slot { abort: None, cancelled: true, at: Instant::now() });
            }
        }
    }

    /// Ends every request: the page is reloading or has gone.
    pub fn cancel_all(&self) {
        let mut m = self.inflight.lock().unwrap();
        for (_, s) in m.drain() {
            if let Some(a) = s.abort {
                a.abort();
            }
        }
    }

    /// How many requests hold a connection or are on their way to one.
    #[allow(dead_code)]
    pub fn running(&self) -> usize {
        self.inflight.lock().unwrap().values().filter(|s| !s.cancelled).count()
    }

    fn forget(&self, id: u32) {
        self.inflight.lock().unwrap().remove(&id);
    }

    /// native_fetch.
    pub async fn fetch(&self, req: NativeRequest, sink: Sink, allow: Allow<'_>) -> Result<NativeHead, String> {
        let id = req.id;
        {
            let mut m = self.inflight.lock().unwrap();
            prune(&mut m);
            match m.get(&id) {
                Some(s) if s.cancelled => {
                    m.remove(&id);
                    return Err(CANCELLED.into());
                }
                Some(_) => return Err(MALFORMED.into()),
                None => {
                    m.insert(id, Slot { abort: None, cancelled: false, at: Instant::now() });
                }
            }
        }
        let built = match self.build(req, allow).await {
            Ok(b) => b,
            Err(e) => {
                self.forget(id);
                return Err(e);
            }
        };
        let (head_tx, head_rx) = oneshot::channel();
        {
            let mut m = self.inflight.lock().unwrap();
            let cancelled = m.get(&id).map_or(true, |s| s.cancelled);
            if cancelled {
                m.remove(&id);
                return Err(CANCELLED.into());
            }
            let task = tokio::spawn(run(built.0, built.1, head_tx, sink, self.inflight.clone(), id));
            if let Some(s) = m.get_mut(&id) {
                s.abort = Some(task.abort_handle());
            }
        }
        head_rx.await.unwrap_or_else(|_| Err(CANCELLED.into()))
    }

    /// The request as it goes out, and the key when there is one (to keep it out of the reply's headers).
    async fn build(&self, req: NativeRequest, allow: Allow<'_>) -> Result<(reqwest::RequestBuilder, Option<String>), String> {
        let provider = allow(&req.url).ok_or_else(|| REFUSED_HOST.to_string())?;
        let method = match req.method.to_ascii_uppercase().as_str() {
            "GET" => Method::GET,
            "POST" => Method::POST,
            _ => return Err(MALFORMED.into()),
        };
        let mut headers = HeaderMap::new();
        for (name, value) in &req.headers {
            let name = HeaderName::from_bytes(name.as_bytes()).map_err(|_| MALFORMED.to_string())?;
            if DROPPED_FROM_PAGE.contains(&name.as_str()) {
                continue;
            }
            let value = HeaderValue::from_str(value).map_err(|_| MALFORMED.to_string())?;
            headers.append(name, value);
        }
        let mut key = None;
        if provider == Provider::Anthropic {
            let k = if req.pending_key {
                self.pending.lock().unwrap().get("anthropic").cloned().ok_or_else(|| KeyError::Missing.message().to_string())?
            } else {
                let store = self.store.clone();
                let read = tokio::task::spawn_blocking(move || store.get("anthropic"))
                    .await
                    .map_err(|_| KeyError::Refused.message().to_string())?;
                read.map_err(|e| e.message().to_string())?
            };
            let mut v = HeaderValue::from_str(&k).map_err(|_| KeyError::Refused.message().to_string())?;
            v.set_sensitive(true);
            headers.insert(HeaderName::from_static("x-api-key"), v);
            key = Some(k);
        }
        let mut rb = self.client.request(method, &req.url).headers(headers);
        if let Some(body) = req.body {
            rb = rb.body(body);
        }
        Ok((rb, key))
    }
}

async fn run(
    rb: reqwest::RequestBuilder,
    key: Option<String>,
    head_tx: oneshot::Sender<Result<NativeHead, String>>,
    sink: Sink,
    inflight: Arc<Mutex<HashMap<u32, Slot>>>,
    id: u32,
) {
    let done = || {
        inflight.lock().unwrap().remove(&id);
    };
    let mut res = match rb.send().await {
        Ok(r) => r,
        Err(_) => {
            let _ = head_tx.send(Err(NETWORK.into()));
            done();
            return;
        }
    };
    let headers = res
        .headers()
        .iter()
        .filter(|(n, _)| !DROPPED_FROM_REPLY.contains(&n.as_str()))
        .filter_map(|(n, v)| v.to_str().ok().map(|v| (n.as_str().to_string(), v.to_string())))
        // A header whose value holds the key, in any case, is not passed on.
        .filter(|(_, v)| key.as_deref().map_or(true, |k| !v.to_ascii_lowercase().contains(&k.to_ascii_lowercase())))
        .collect();
    drop(key);
    // No backpressure: each piece is sent to the page as it arrives, without waiting for the page to read it. The replies here are
    // small (a mentor's reply, a model list), so the page never holds much; a page that has gone stops the loop (the sink refuses).
    if head_tx.send(Ok(NativeHead { status: res.status().as_u16(), headers })).is_err() {
        done();
        return;
    }
    loop {
        match res.chunk().await {
            Ok(Some(bytes)) => {
                if bytes.is_empty() {
                    continue;
                }
                let mut frame = Vec::with_capacity(bytes.len() + 1);
                frame.push(DATA);
                frame.extend_from_slice(&bytes);
                if !sink(frame) {
                    break;
                }
            }
            Ok(None) => {
                sink(vec![END]);
                break;
            }
            Err(_) => {
                sink(vec![FAILED]);
                break;
            }
        }
    }
    done();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::keychain::{self, MemoryStore};
    use crate::provider_hosts::provider_for;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::{TcpListener, TcpStream};

    const KEY: &str = "sk-ant-api03-THE-LEARNERS-KEY-0123456789";

    /// What the test server does once it has read a request.
    #[derive(Clone)]
    enum Reply {
        /// One whole reply. Headers are raw lines.
        Whole { status: u16, headers: Vec<String>, body: String },
        /// A chunked reply that sends a piece every 20ms until the connection is closed.
        Endless,
        /// Never answers.
        Silent,
        /// Answers with headers and half a body, then drops the connection.
        Broken,
    }

    #[derive(Default)]
    struct Seen {
        requests: Mutex<Vec<String>>,
        connections: AtomicUsize,
        closed_by_client: AtomicBool,
    }

    async fn read_request(s: &mut TcpStream) -> Option<String> {
        let mut buf = Vec::new();
        let mut tmp = [0u8; 4096];
        loop {
            let n = s.read(&mut tmp).await.ok()?;
            if n == 0 {
                return None;
            }
            buf.extend_from_slice(&tmp[..n]);
            if let Some(end) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                let head = String::from_utf8_lossy(&buf[..end]).to_string();
                let len = head
                    .lines()
                    .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap()))
                    .unwrap_or(0);
                while buf.len() < end + 4 + len {
                    let n = s.read(&mut tmp).await.ok()?;
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&tmp[..n]);
                }
                return Some(String::from_utf8_lossy(&buf).to_string());
            }
        }
    }

    async fn serve(reply: Reply) -> (u16, Arc<Seen>) {
        let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = l.local_addr().unwrap().port();
        let seen = Arc::new(Seen::default());
        let s2 = seen.clone();
        tokio::spawn(async move {
            loop {
                let (mut sock, _) = l.accept().await.unwrap();
                s2.connections.fetch_add(1, Ordering::SeqCst);
                let seen = s2.clone();
                let reply = reply.clone();
                tokio::spawn(async move {
                    let Some(req) = read_request(&mut sock).await else { return };
                    seen.requests.lock().unwrap().push(req);
                    match reply {
                        Reply::Whole { status, headers, body } => {
                            let mut out = format!("HTTP/1.1 {status} X\r\ncontent-length: {}\r\nconnection: close\r\n", body.len());
                            for h in headers {
                                out.push_str(&h);
                                out.push_str("\r\n");
                            }
                            out.push_str("\r\n");
                            out.push_str(&body);
                            let _ = sock.write_all(out.as_bytes()).await;
                        }
                        Reply::Endless => {
                            let _ = sock
                                .write_all(b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ntransfer-encoding: chunked\r\n\r\n")
                                .await;
                            loop {
                                let piece = b"5\r\npiece\r\n";
                                if sock.write_all(piece).await.is_err() || sock.flush().await.is_err() {
                                    seen.closed_by_client.store(true, Ordering::SeqCst);
                                    return;
                                }
                                tokio::time::sleep(Duration::from_millis(20)).await;
                            }
                        }
                        Reply::Silent => {
                            let mut b = [0u8; 16];
                            // Returns 0 (or an error) once the client closes the connection.
                            loop {
                                match sock.read(&mut b).await {
                                    Ok(0) | Err(_) => {
                                        seen.closed_by_client.store(true, Ordering::SeqCst);
                                        return;
                                    }
                                    Ok(_) => {}
                                }
                            }
                        }
                        Reply::Broken => {
                            let _ = sock.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 100\r\n\r\nhalf").await;
                            let _ = sock.flush().await;
                        }
                    }
                });
            }
        });
        (port, seen)
    }

    /// The test's provider list: the test server's /anthropic/ paths stand for Anthropic, its /ollama/ paths for Ollama.
    fn test_hosts(port: u16) -> impl Fn(&str) -> Option<Provider> + Sync {
        move |u: &str| {
            if u.starts_with(&format!("http://127.0.0.1:{port}/anthropic/")) {
                Some(Provider::Anthropic)
            } else if u.starts_with(&format!("http://127.0.0.1:{port}/ollama/")) {
                Some(Provider::Ollama)
            } else {
                None
            }
        }
    }

    fn natives_with_key() -> (Natives, Arc<MemoryStore>) {
        let store = Arc::new(MemoryStore::default());
        keychain::set(store.as_ref(), "anthropic", KEY).unwrap();
        (Natives::new(store.clone()), store)
    }

    fn collecting() -> (Sink, Arc<Mutex<Vec<Vec<u8>>>>) {
        let got = Arc::new(Mutex::new(Vec::new()));
        let g = got.clone();
        (Arc::new(move |f: Vec<u8>| {
            g.lock().unwrap().push(f);
            true
        }), got)
    }

    fn request(id: u32, url: String, headers: &[(&str, &str)], body: Option<&str>) -> NativeRequest {
        NativeRequest {
            id,
            url,
            method: "POST".into(),
            headers: headers.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect(),
            body: body.map(str::to_string),
            pending_key: false,
        }
    }

    async fn settle(f: impl Fn() -> bool) -> bool {
        for _ in 0..200 {
            if f() {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        f()
    }

    fn body_of(frames: &[Vec<u8>]) -> Vec<u8> {
        frames.iter().filter(|f| f[0] == DATA).flat_map(|f| f[1..].to_vec()).collect()
    }

    #[tokio::test]
    async fn native_fetch_refuses_other_hosts() {
        // The three origins, any path.
        for ok in [
            "https://api.anthropic.com/v1/messages",
            "https://api.anthropic.com:443/v1/models?limit=20",
            "https://api.anthropic.com/v1/models/claude-sonnet-4-5-20250929",
            "https://api.anthropic.com/v1/models/claude-3.5_x",
        ] {
            assert_eq!(provider_for(ok), Some(Provider::Anthropic), "{ok}");
        }
        for ok in ["http://localhost:11434/api/chat", "http://127.0.0.1:11434/api/tags"] {
            assert_eq!(provider_for(ok), Some(Provider::Ollama), "{ok}");
        }
        for bad in [
            "",
            "api.anthropic.com/v1/messages",
            "http://api.anthropic.com/v1/messages",
            "https://api.anthropic.com:8443/v1/messages",
            "https://api.anthropic.com./v1/messages",
            "https://api.anthropic.com.example.com/v1/messages",
            "https://evil.example/https://api.anthropic.com/",
            "https://user:pass@api.anthropic.com/v1/messages",
            "https://anthropic.com/v1/messages",
            "https://console.anthropic.com/",
            "wss://api.anthropic.com/",
            "http://localhost/api/chat",
            "http://localhost:11435/api/chat",
            "https://localhost:11434/api/chat",
            "http://0.0.0.0:11434/api/chat",
            "http://[::1]:11434/api/chat",
            "http://127.0.0.2:11434/api/chat",
            "http://ollama.com/api/chat",
            "https://ollama.com/api/chat",
            "http://x@localhost:11434/api/chat",
            // The right hosts, at paths the app does not use.
            "https://api.anthropic.com/",
            "https://api.anthropic.com/v1/complete",
            "https://api.anthropic.com/v1/files",
            "https://api.anthropic.com/v1/messages/batches",
            "https://api.anthropic.com/v1/messages/count_tokens",
            "https://api.anthropic.com/v1/models/",
            "https://api.anthropic.com/v1/models/claude-x/extra",
            "https://api.anthropic.com/v1/models/../files",
            // A model id carrying percent-encoding: an encoded slash or dot-dot, or any other escape.
            "https://api.anthropic.com/v1/models/a%2fb",
            "https://api.anthropic.com/v1/models/a%2Fb",
            "https://api.anthropic.com/v1/models/%2e%2e",
            "https://api.anthropic.com/v1/models/%2E%2E%2Ffiles",
            "https://api.anthropic.com/v1/models/claude%20x",
            "https://api.anthropic.com/v1/models/..",
            "https://api.anthropic.com/v1/organizations/me",
            "http://localhost:11434/",
            "http://localhost:11434/api/pull",
            "http://localhost:11434/api/delete",
            "http://127.0.0.1:11434/api/generate",
            "file:///etc/passwd",
            "ipc://localhost/",
        ] {
            assert_eq!(provider_for(bad), None, "allowed {bad:?}");
        }

        // With the app's own list, a request to any other address is refused and nothing is sent.
        let (port, seen) = serve(Reply::Whole { status: 200, headers: vec![], body: "ok".into() }).await;
        let (n, _) = natives_with_key();
        let (sink, frames) = collecting();
        let r = n
            .fetch(request(1, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &[], Some("{}")), sink, &provider_for)
            .await;
        assert_eq!(r, Err(REFUSED_HOST.to_string()));
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert_eq!(seen.connections.load(Ordering::SeqCst), 0);
        assert!(frames.lock().unwrap().is_empty());
        assert_eq!(n.running(), 0);

        // A provider's redirect is not followed: the page gets the 3xx, and the other address is never reached.
        let (other, other_seen) = serve(Reply::Whole { status: 200, headers: vec![], body: "elsewhere".into() }).await;
        let (port, _) = serve(Reply::Whole {
            status: 307,
            headers: vec![format!("location: http://127.0.0.1:{other}/anywhere")],
            body: String::new(),
        })
        .await;
        let (sink, _) = collecting();
        let head = n
            .fetch(request(2, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &[], Some("{}")), sink, &test_hosts(port))
            .await
            .unwrap();
        assert_eq!(head.status, 307);
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert_eq!(other_seen.connections.load(Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn the_key_is_added_natively_and_the_pages_header_is_dropped() {
        let (port, seen) = serve(Reply::Whole { status: 200, headers: vec!["content-type: application/json".into()], body: "{\"ok\":true}".into() }).await;
        let (n, store) = natives_with_key();
        let page_headers = [
            ("x-api-key", "placeholder-from-the-page"),
            ("X-Api-Key", "a-second-from-the-page"),
            ("Authorization", "Bearer from-the-page"),
            ("Proxy-Authorization", "Basic from-the-page"),
            ("Cookie", "session=from-the-page"),
            ("content-type", "application/json"),
            ("anthropic-version", "2023-06-01"),
        ];
        let (sink, frames) = collecting();
        let head = n
            .fetch(
                request(7, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &page_headers, Some("{\"model\":\"m\"}")),
                sink,
                &test_hosts(port),
            )
            .await
            .unwrap();
        assert_eq!(head.status, 200);
        assert!(settle(|| frames.lock().unwrap().last().map(|f| f[0]) == Some(END)).await);
        assert_eq!(body_of(&frames.lock().unwrap()), b"{\"ok\":true}");

        let req = seen.requests.lock().unwrap()[0].to_ascii_lowercase();
        let keys: Vec<&str> = req.lines().filter(|l| l.starts_with("x-api-key:")).collect();
        assert_eq!(keys, vec![format!("x-api-key: {}", KEY.to_ascii_lowercase()).as_str()]);
        assert!(!req.contains("from-the-page"), "{req}");
        assert!(!req.lines().any(|l| l.starts_with("authorization:")));
        assert!(req.contains("anthropic-version: 2023-06-01"));
        assert!(req.contains("content-type: application/json"));
        assert!(req.ends_with("{\"model\":\"m\"}"));

        // To Ollama: no key at all, the page's dropped too, and the Keychain is not needed (it refuses here).
        store.refusing(true);
        let (sink, frames) = collecting();
        let head = n
            .fetch(request(8, format!("http://127.0.0.1:{port}/ollama/api/chat"), &page_headers, Some("{}")), sink, &test_hosts(port))
            .await
            .unwrap();
        assert_eq!(head.status, 200);
        assert!(settle(|| frames.lock().unwrap().last().map(|f| f[0]) == Some(END)).await);
        let req = seen.requests.lock().unwrap()[1].to_ascii_lowercase();
        assert!(!req.contains("x-api-key"), "{req}");
        assert!(!req.contains("from-the-page"), "{req}");
    }

    #[tokio::test]
    async fn no_reply_error_or_log_line_carries_the_key() {
        let lower = KEY.to_ascii_lowercase();
        let holds_key = |s: &str| s.to_ascii_lowercase().contains(&lower);
        let (n, store) = natives_with_key();

        // A provider that echoes the key in its reply's headers: the page is not given those headers.
        let (port, _) = serve(Reply::Whole {
            status: 401,
            headers: vec![
                format!("x-api-key: {KEY}"),
                format!("x-echo: you sent {KEY}"),
                // The key in another case is still the key.
                format!("x-echo-upper: {}", KEY.to_ascii_uppercase()),
                "request-id: req_1".into(),
            ],
            body: "{\"type\":\"error\",\"error\":{\"type\":\"authentication_error\"}}".into(),
        })
        .await;
        let (sink, frames) = collecting();
        let head = n
            .fetch(request(1, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &[], Some("{}")), sink, &test_hosts(port))
            .await
            .unwrap();
        // The provider's status and body reach the page; request headers do not.
        assert_eq!(head.status, 401);
        assert!(head.headers.iter().any(|(k, v)| k == "request-id" && v == "req_1"));
        assert!(settle(|| frames.lock().unwrap().last().map(|f| f[0]) == Some(END)).await);
        let mut everything = format!("{head:?}");
        everything.push_str(&String::from_utf8_lossy(&body_of(&frames.lock().unwrap())));

        // Every error the page can be given: no connection, a broken body, a cancel, a malformed request, a refused host, and
        // the Keychain missing or refusing.
        let closed = {
            let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            l.local_addr().unwrap().port()
        };
        let e = n
            .fetch(request(2, format!("http://127.0.0.1:{closed}/anthropic/v1/messages"), &[], Some("{}")), collecting().0, &test_hosts(closed))
            .await
            .unwrap_err();
        assert_eq!(e, NETWORK);
        everything.push_str(&e);

        let (bport, _) = serve(Reply::Broken).await;
        let (sink, frames) = collecting();
        let h = n
            .fetch(request(3, format!("http://127.0.0.1:{bport}/anthropic/v1/messages"), &[], None), sink, &test_hosts(bport))
            .await
            .unwrap();
        everything.push_str(&format!("{h:?}"));
        assert!(settle(|| frames.lock().unwrap().last().map(|f| f[0]) == Some(FAILED)).await);
        everything.push_str(&String::from_utf8_lossy(&frames.lock().unwrap().concat()));

        let e = n
            .fetch(request(4, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &[("bad header", "x")], None), collecting().0, &test_hosts(port))
            .await
            .unwrap_err();
        everything.push_str(&e);
        let e = n
            .fetch(request(5, format!("https://example.com/?k={KEY}"), &[], None), collecting().0, &test_hosts(port))
            .await
            .unwrap_err();
        assert_eq!(e, REFUSED_HOST);
        everything.push_str(&e);

        n.cancel(6);
        let e = n
            .fetch(request(6, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &[], None), collecting().0, &test_hosts(port))
            .await
            .unwrap_err();
        assert_eq!(e, CANCELLED);
        everything.push_str(&e);

        store.refusing(true);
        let e = n
            .fetch(request(9, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &[], None), collecting().0, &test_hosts(port))
            .await
            .unwrap_err();
        everything.push_str(&e);
        everything.push_str(&keychain::present(store.as_ref(), "anthropic").unwrap_err());
        everything.push_str(&keychain::set(store.as_ref(), "anthropic", KEY).unwrap_err());
        everything.push_str(&keychain::delete(store.as_ref(), "anthropic").unwrap_err());
        store.refusing(false);
        keychain::delete(store.as_ref(), "anthropic").unwrap();
        let e = n
            .fetch(request(10, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &[], None), collecting().0, &test_hosts(port))
            .await
            .unwrap_err();
        everything.push_str(&e);

        assert!(!everything.is_empty());
        assert!(!holds_key(&everything), "the key reached the page: {everything}");
        assert!(!everything.to_ascii_lowercase().contains("x-api-key"), "{everything}");

        // And nothing on this side writes a log line, here or in the commands.
        for (name, src) in [
            ("native_fetch.rs", include_str!("native_fetch.rs")),
            ("keychain.rs", include_str!("keychain.rs")),
            ("main.rs", include_str!("main.rs")),
        ] {
            let code = src.split("#[cfg(test)]\nmod tests").next().unwrap();
            for mac in ["println!", "eprintln!", "print!", "eprint!", "dbg!", "log::", "tracing::"] {
                // As a word: `dialog::` is not `log::`.
                let used = code.match_indices(mac).any(|(i, _)| {
                    !code[..i].chars().next_back().is_some_and(|c| c.is_alphanumeric() || c == '_')
                });
                assert!(!used, "{name} writes a log line ({mac})");
            }
        }
    }

    #[tokio::test]
    async fn cancelling_ends_the_request_natively() {
        // Mid-stream: the connection is closed on the native side, and no more of the body is sent to the page.
        let (port, seen) = serve(Reply::Endless).await;
        let (n, _) = natives_with_key();
        let (sink, frames) = collecting();
        let head = n
            .fetch(request(11, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &[], Some("{}")), sink, &test_hosts(port))
            .await
            .unwrap();
        assert_eq!(head.status, 200);
        assert!(settle(|| frames.lock().unwrap().len() >= 2).await);
        assert_eq!(n.running(), 1);
        n.cancel(11);
        assert!(settle(|| seen.closed_by_client.load(Ordering::SeqCst)).await, "the server is still sending");
        assert_eq!(n.running(), 0);
        let after = frames.lock().unwrap().len();
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert_eq!(frames.lock().unwrap().len(), after, "body still reaching the page after the cancel");

        // Before the reply began: the waiting request ends, cancelled, and its connection is closed.
        let (port, seen) = serve(Reply::Silent).await;
        let n = Arc::new(n);
        let n2 = n.clone();
        let waiting = tokio::spawn(async move {
            n2.fetch(request(12, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &[], Some("{}")), collecting().0, &test_hosts(port))
                .await
        });
        assert!(settle(|| !seen.requests.lock().unwrap().is_empty()).await);
        n.cancel(12);
        let r = tokio::time::timeout(Duration::from_secs(2), waiting).await.expect("the request did not end").unwrap();
        assert_eq!(r, Err(CANCELLED.to_string()));
        assert!(settle(|| seen.closed_by_client.load(Ordering::SeqCst)).await, "the connection is still open");
        assert_eq!(n.running(), 0);

        // A page that has gone (its channel refuses a frame) ends the request too.
        let (port, seen) = serve(Reply::Endless).await;
        let gone: Sink = Arc::new(|_| false);
        n.fetch(request(13, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &[], Some("{}")), gone, &test_hosts(port))
            .await
            .unwrap();
        assert!(settle(|| seen.closed_by_client.load(Ordering::SeqCst)).await);
        assert_eq!(n.running(), 0);

        // The page reloading or closing ends whatever it left running.
        let (port, seen) = serve(Reply::Endless).await;
        let (sink, frames) = collecting();
        n.fetch(request(14, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &[], Some("{}")), sink, &test_hosts(port))
            .await
            .unwrap();
        assert!(settle(|| frames.lock().unwrap().len() >= 2).await);
        assert_eq!(n.running(), 1);
        n.cancel_all();
        assert!(settle(|| seen.closed_by_client.load(Ordering::SeqCst)).await);
        assert_eq!(n.running(), 0);
    }

    #[tokio::test]
    async fn a_refused_or_missing_keychain_item_is_an_error_not_a_fallback() {
        let (port, seen) = serve(Reply::Whole { status: 200, headers: vec![], body: "ok".into() }).await;
        let store = Arc::new(MemoryStore::default());
        let n = Natives::new(store.clone());
        let page = [("x-api-key", "a-key-the-page-still-had")];

        // Missing: no item. Not present, and a request to Anthropic is not sent, with the page's key or without one.
        assert_eq!(keychain::present(store.as_ref(), "anthropic"), Ok(false));
        let e = n
            .fetch(request(21, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &page, Some("{}")), collecting().0, &test_hosts(port))
            .await
            .unwrap_err();
        assert!(e.starts_with("keychain-missing"), "{e}");

        // Refused: denied, or locked. key_present is an error (the page asks again), not "absent" and not a stored copy.
        keychain::set(store.as_ref(), "anthropic", KEY).unwrap();
        store.refusing(true);
        assert!(keychain::present(store.as_ref(), "anthropic").unwrap_err().starts_with("keychain-refused"));
        assert!(keychain::set(store.as_ref(), "anthropic", "another").unwrap_err().starts_with("keychain-refused"));
        let e = n
            .fetch(request(22, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &page, Some("{}")), collecting().0, &test_hosts(port))
            .await
            .unwrap_err();
        assert!(e.starts_with("keychain-refused"), "{e}");

        tokio::time::sleep(Duration::from_millis(50)).await;
        assert_eq!(seen.connections.load(Ordering::SeqCst), 0, "a request went out without the Keychain's key");
        assert_eq!(n.running(), 0);

        // Once the Keychain answers again, the same request goes, with its key.
        store.refusing(false);
        n.fetch(request(23, format!("http://127.0.0.1:{port}/anthropic/v1/messages"), &page, Some("{}")), collecting().0, &test_hosts(port))
            .await
            .unwrap();
        assert!(settle(|| seen.requests.lock().unwrap().len() == 1).await);
        assert!(seen.requests.lock().unwrap()[0].contains(KEY));
    }

    /// The x-api-key line the server received, if any.
    fn sent_key(req: &str) -> Option<String> {
        req.lines().find_map(|l| l.to_ascii_lowercase().starts_with("x-api-key:").then(|| l[10..].trim().to_string()))
    }

    #[tokio::test]
    async fn the_pending_key_is_never_written_to_the_keychain_until_commit() {
        const SAVED: &str = "sk-ant-api03-the-saved-key";
        const TYPED: &str = "sk-ant-api03-the-key-just-typed";
        let (port, seen) = serve(Reply::Whole { status: 200, headers: vec![], body: "ok".into() }).await;
        let store = Arc::new(MemoryStore::default());
        keychain::set(store.as_ref(), "anthropic", SAVED).unwrap();
        let n = Natives::new(store.clone());
        let url = format!("http://127.0.0.1:{port}/anthropic/v1/models");
        let pending = |id: u32| NativeRequest { pending_key: true, ..request(id, url.clone(), &[], None) };

        // Held natively: setup's calls carry it, ordinary calls still carry the saved key, and the Keychain is not touched.
        n.pending_set("anthropic", TYPED).unwrap();
        assert_eq!(store.get("anthropic").unwrap(), SAVED);
        n.fetch(pending(31), collecting().0, &test_hosts(port)).await.unwrap();
        n.fetch(request(32, url.clone(), &[], None), collecting().0, &test_hosts(port)).await.unwrap();
        assert!(settle(|| seen.requests.lock().unwrap().len() == 2).await);
        assert_eq!(sent_key(&seen.requests.lock().unwrap()[0]).as_deref(), Some(TYPED));
        assert_eq!(sent_key(&seen.requests.lock().unwrap()[1]).as_deref(), Some(SAVED));
        assert_eq!(store.get("anthropic").unwrap(), SAVED);

        // Dropped (a failed check, another provider, leaving setup): the saved key stays, and setup's calls have no key to send.
        n.pending_clear("anthropic");
        assert_eq!(store.get("anthropic").unwrap(), SAVED);
        let e = n.fetch(pending(33), collecting().0, &test_hosts(port)).await.unwrap_err();
        assert!(e.starts_with("keychain-missing"), "{e}");
        assert_eq!(n.commit("anthropic").unwrap_err(), KeyError::Missing.message());
        assert_eq!(store.get("anthropic").unwrap(), SAVED);

        // A page load drops it too.
        n.pending_set("anthropic", TYPED).unwrap();
        n.pending_clear_all();
        assert!(n.commit("anthropic").is_err());
        assert_eq!(store.get("anthropic").unwrap(), SAVED);

        // A Keychain that refuses the commit changes nothing, and keeps the pending key for another try.
        n.pending_set("anthropic", TYPED).unwrap();
        store.refusing(true);
        assert!(n.commit("anthropic").unwrap_err().starts_with("keychain-refused"));
        store.refusing(false);
        assert_eq!(store.get("anthropic").unwrap(), SAVED);

        // Only the commit writes it, and then it is pending no more.
        n.commit("anthropic").unwrap();
        assert_eq!(store.get("anthropic").unwrap(), TYPED);
        let e = n.fetch(pending(34), collecting().0, &test_hosts(port)).await.unwrap_err();
        assert!(e.starts_with("keychain-missing"), "{e}");

        // Never for a provider without a key, and never empty.
        assert!(n.pending_set("ollama", "k").is_err());
        assert!(n.pending_set("anthropic", " ").is_err());
    }

    #[tokio::test]
    async fn a_proxy_in_the_environment_is_not_used() {
        // A "proxy" that records any connection, named by every proxy variable reqwest reads.
        let (proxy, proxy_seen) = serve(Reply::Whole { status: 200, headers: vec![], body: "from the proxy".into() }).await;
        let (port, seen) = serve(Reply::Whole { status: 200, headers: vec![], body: "direct".into() }).await;
        let p = format!("http://127.0.0.1:{proxy}");
        for v in ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"] {
            std::env::set_var(v, &p);
        }
        for v in ["NO_PROXY", "no_proxy"] {
            std::env::remove_var(v);
        }
        let n = Natives::new(Arc::new(MemoryStore::default()));
        for v in ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"] {
            std::env::remove_var(v);
        }
        let (sink, frames) = collecting();
        // `localhost`, not 127.0.0.1, so no loopback exception can stand in for the setting.
        let hosts = move |u: &str| u.starts_with(&format!("http://localhost:{port}/ollama/")).then_some(Provider::Ollama);
        n.fetch(request(41, format!("http://localhost:{port}/ollama/api/tags"), &[], None), sink, &hosts).await.unwrap();
        assert!(settle(|| frames.lock().unwrap().last().map(|f| f[0]) == Some(END)).await);
        assert_eq!(body_of(&frames.lock().unwrap()), b"direct");
        assert_eq!(seen.requests.lock().unwrap().len(), 1);
        assert_eq!(proxy_seen.connections.load(Ordering::SeqCst), 0);
    }
}
