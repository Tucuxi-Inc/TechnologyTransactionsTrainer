// The Mac build contacts nothing but the provider, by construction (M4 Task 3, PRD §13 item 5). These read what the app is built
// from exactly as the app's binary embeds it: `tauri::generate_context!()` is the macro main.rs runs, so the config and the page's
// files here are the bundled ones (tauri.conf.json, and app/dist-desktop as `npm run build:desktop` left it; run that first).
//   the page:          its policy lets it open no connection but Tauri's IPC channel;
//   the native client: allows only the provider hosts (src/provider_hosts.rs and native_fetch.rs's own tests);
//   one launched run:  desktop/scripts/privacy-check.sh.
// And the self-test drive (app/src/platform/mac-selftest.ts) is not among the bundled files, and the identifier, which names the
// WebView's data folder, is the fixed one (the update test, desktop/scripts/update-check.sh, shows what changing it does).
use tauri::utils::assets::AssetKey;

/// app/src/platform/mac-selftest.ts's MAC_SELFTEST_MARKER (app/src/platform/mac-selftest.build.test.ts holds the two equal).
const MAC_SELFTEST_MARKER: &str = "ttt-mac-selftest-9b4e";
const SELFTEST_COMMANDS: [&str; 4] = ["selftest_mode", "selftest_say", "selftest_quit", "selftest_step"];
const IDENTIFIER: &str = "com.tucuxi.technologytransactionstrainer";

fn context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

/// The policy's directives, by name.
fn directives(csp: &str) -> Vec<(String, Vec<String>)> {
    csp.split(';')
        .filter_map(|d| {
            let mut words = d.split_whitespace();
            let name = words.next()?.to_string();
            Some((name, words.map(str::to_string).collect()))
        })
        .collect()
}

/// A source that lets the page reach somewhere other than itself and the IPC channel.
fn reaches_out(source: &str) -> bool {
    let s = source.to_ascii_lowercase();
    s == "*" || s.contains("://") && s != "http://ipc.localhost" || ["http:", "https:", "ws:", "wss:", "blob:", "filesystem:"].contains(&s.as_str())
}

fn check_policy(csp: &str) {
    let ds = directives(csp);
    let get = |n: &str| ds.iter().find(|(name, _)| name == n).map(|(_, v)| v.clone());
    assert_eq!(get("connect-src"), Some(vec!["ipc:".to_string(), "http://ipc.localhost".to_string()]), "connect-src in {csp}");
    assert_eq!(get("default-src"), Some(vec!["'self'".to_string()]), "default-src in {csp}");
    for (name, sources) in &ds {
        for s in sources {
            assert!(!reaches_out(s), "{name} allows {s} in {csp}");
        }
    }
    for d in ["worker-src", "object-src"] {
        assert_eq!(get(d), Some(vec!["'none'".to_string()]), "{d} in {csp}");
    }
}

fn html_policy(html: &str) -> Vec<String> {
    let mut out = vec![];
    let mut rest = html;
    while let Some(at) = rest.find("http-equiv=\"Content-Security-Policy\"") {
        let tag_end = rest[at..].find('>').map(|e| at + e).expect("an unclosed meta tag");
        let tag = &rest[at..tag_end];
        let content = tag.split("content=\"").nth(1).and_then(|c| c.split('"').next()).expect("a CSP meta tag with no content");
        out.push(content.to_string());
        rest = &rest[tag_end..];
    }
    out
}

#[test]
fn the_built_apps_bundled_csp_allows_no_network() {
    let ctx = context();
    // The policy Tauri serves with the page.
    let csp = ctx.config().app.security.csp.as_ref().expect("the bundled config has a CSP").to_string();
    check_policy(&csp);
    // And the one the page carries itself, in the bundled index.html: exactly one, the same.
    let html = ctx.assets().get(&AssetKey::from("index.html")).expect("the bundled page has an index.html");
    let html = String::from_utf8(html.into_owned()).expect("index.html is text");
    assert_eq!(html_policy(&html), vec![csp.clone()], "the bundled page's own policy");
    // The identifier is the fixed one: the WebView's stored data is kept under it, so an update that changed it would lose it.
    assert_eq!(ctx.config().identifier, IDENTIFIER);
    // The page may call only the app's own commands: no plugin and no core permission is granted (capabilities/default.json),
    // and none of the self-test's.
    assert!(ctx.config().app.security.capabilities.is_empty(), "the release config adds no capability of its own");
}

#[test]
fn the_test_only_drive_is_absent_from_the_bundled_page() {
    let ctx = context();
    let mut looked = 0;
    for (key, _) in ctx.assets().iter() {
        let key = key.to_string();
        let bytes = ctx.assets().get(&AssetKey::from(key.as_str())).unwrap_or_else(|| panic!("the bundled {key} cannot be read"));
        let text = String::from_utf8_lossy(&bytes);
        assert!(!text.contains(MAC_SELFTEST_MARKER), "{key} holds the self-test drive ({MAC_SELFTEST_MARKER})");
        for c in SELFTEST_COMMANDS {
            assert!(!text.contains(c), "{key} names the self-test command {c}");
        }
        if key.ends_with(".js") {
            looked += 1;
        }
    }
    // Never pass by looking at nothing: the page's scripts were read.
    assert!(looked > 3, "only {looked} scripts in the bundled page");
}
