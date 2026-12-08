// Technology Transactions Trainer, the Mac app. The app's desktop build (../../app/dist-desktop) is the whole app; the page has no
// network (the policy in tauri.conf.json) and calls only the ten commands below (capabilities/default.json). The first three use a
// plugin on the page's behalf, so the page itself holds no plugin permission:
//   open_outside  hands the releases page or the Mapper to the browser (the opener plugin), and refuses any other address (allow.rs);
//   save_file     the export's Save As (the dialog plugin), then the one file the learner chose is written. The window ignores a
//                 download link, so this is how an export leaves the Mac app. Text only, with its JSON filter;
//   save_document the issues list's Save As (draft triage), Markdown or a Word document, as bytes. The page names the kind; the
//                 filter comes from a fixed table here (document_filter), any other kind is refused with no dialog, and the page
//                 never names a path.
//   key_pending_set, key_pending_clear, key_commit, key_present, key_delete   the provider key. Setup holds the typed key natively
//                 in memory (pending) for its calls; only key_commit, after a check that passed, puts it in the Keychain
//                 (keychain.rs). There is no key_get and no other way to write the Keychain: nothing gives the key back to the page;
//   native_fetch, native_cancel   every provider call (native_fetch.rs), to the provider hosts only (provider_hosts.rs, a list
//                 apart from allow.rs), with the key added here. A page that reloads or closes ends the calls it left running.
// A test build (desktop/scripts/selftest-build.sh, cargo feature `selftest`) adds four self-test commands and the self-test's deadline
// (src/selftest.rs); a release build has the ten only.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod allow;
mod keychain;
mod native_fetch;
mod provider_hosts;
// Test builds only (desktop/scripts/selftest-build.sh): four commands for the self-test drive, and its deadline. A release build compiles none of it.
#[cfg(feature = "selftest")]
mod selftest;

use std::sync::Arc;

use native_fetch::{NativeHead, NativeRequest, Natives};
use tauri::ipc::Channel;
use tauri::webview::PageLoadEvent;
use tauri::{Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

/// Setup: hold the typed key natively, in memory, for setup's calls. The Keychain is not touched.
#[tauri::command]
fn key_pending_set(natives: State<'_, Natives>, provider: String, key: String) -> Result<(), String> {
    natives.pending_set(&provider, &key)
}

/// Setup: drop the pending key (leaving setup, another provider chosen, a failed check). The saved key stays.
#[tauri::command]
fn key_pending_clear(natives: State<'_, Natives>, provider: String) {
    natives.pending_clear(&provider);
}

/// Setup, after a check that passed: the pending key becomes the saved one, in the Keychain.
#[tauri::command]
async fn key_commit(natives: State<'_, Natives>, provider: String) -> Result<(), String> {
    natives.commit(&provider)
}

#[tauri::command]
async fn key_present(natives: State<'_, Natives>, provider: String) -> Result<bool, String> {
    keychain::present(natives.store(), &provider)
}

#[tauri::command]
async fn key_delete(natives: State<'_, Natives>, provider: String) -> Result<(), String> {
    keychain::delete(natives.store(), &provider)
}

#[tauri::command]
async fn native_fetch(natives: State<'_, Natives>, req: NativeRequest, on_chunk: Channel<Vec<u8>>) -> Result<NativeHead, String> {
    let sink: native_fetch::Sink = Arc::new(move |frame| on_chunk.send(frame).is_ok());
    natives.fetch(req, sink, &provider_hosts::provider_for).await
}

#[tauri::command]
fn native_cancel(natives: State<'_, Natives>, id: u32) {
    natives.cancel(id);
}

#[tauri::command]
fn open_outside(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !allow::outside_url_allowed(&url) {
        return Err("refused: not an address the app opens".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// Ok(false) when the learner dismissed the Save As; Ok(true) once the file is written.
#[tauri::command]
async fn save_file(app: tauri::AppHandle, name: String, text: String) -> Result<bool, String> {
    let chosen = app
        .dialog()
        .file()
        .set_file_name(&name)
        .add_filter("JSON", &["json"])
        .blocking_save_file();
    let Some(chosen) = chosen else { return Ok(false) };
    let path = chosen.into_path().map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| e.to_string())?;
    Ok(true)
}

/// The Save As filter of each kind of document the page may save: a fixed table here, so the page names a kind and never a
/// filter. Any other kind is None.
fn document_filter(kind: &str) -> Option<(&'static str, &'static [&'static str])> {
    match kind {
        "md" => Some(("Markdown", &["md"])),
        "docx" => Some(("Word document", &["docx"])),
        _ => None,
    }
}

/// save_document's work, with the Save As passed in (`choose`: the offered name, the filter's label and extensions; the chosen
/// path, or None when dismissed). A kind not in the table is an Err before `choose` is called, so no dialog opens.
fn save_document_with(
    name: &str,
    kind: &str,
    bytes: &[u8],
    choose: impl FnOnce(&str, &str, &[&str]) -> Result<Option<std::path::PathBuf>, String>,
) -> Result<bool, String> {
    let Some((label, extensions)) = document_filter(kind) else {
        return Err("refused: not a kind of document the app saves".into());
    };
    let Some(path) = choose(name, label, extensions)? else { return Ok(false) };
    std::fs::write(path, bytes).map_err(|e| e.to_string())?;
    Ok(true)
}

/// The issues list's Save As (draft triage): Markdown or a Word document, as bytes. Ok(false) when the learner dismissed it; Ok(true)
/// once the file is written; Err for a kind not in document_filter's table, with no dialog opened.
#[tauri::command]
async fn save_document(app: tauri::AppHandle, name: String, kind: String, bytes: Vec<u8>) -> Result<bool, String> {
    save_document_with(&name, &kind, &bytes, |name, label, extensions| {
        let chosen = app.dialog().file().set_file_name(name).add_filter(label, extensions).blocking_save_file();
        chosen.map(|c| c.into_path().map_err(|e| e.to_string())).transpose()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// save_file takes the app, the file's name and its text, and nothing else: the page never names a path. The dialog chooses
    /// where the file goes. A parameter added (a path, say) changes the command's type and this no longer compiles; the
    /// parameters' names are held by app/src/platform/desktop.test.ts, which reads this file.
    #[test]
    fn save_file_takes_only_a_name_and_the_text() {
        let _: fn(tauri::AppHandle, String, String) -> _ = save_file;
    }

    /// save_document takes the app, the file's name, its kind and its bytes, and nothing else: the page never names a path or a
    /// filter. A parameter added changes the command's type and this no longer compiles; the names are held by
    /// app/src/platform/desktop.test.ts.
    #[test]
    fn save_document_takes_no_path() {
        let _: fn(tauri::AppHandle, String, String, Vec<u8>) -> _ = save_document;
    }

    /// Any kind but the table's two is refused, and the Save As is never asked for; the table's two give their fixed filters.
    #[test]
    fn save_document_refuses_an_unknown_kind() {
        for kind in ["", "json", "MD", "Docx", "docx ", " md", "md\0", "pdf", "txt", "../md", "markdown", "*"] {
            let result = save_document_with("issues.md", kind, b"x", |_, _, _| panic!("the dialog was asked for a kind {kind:?}"));
            assert!(result.is_err(), "kind {kind:?} was not refused");
        }
        for (kind, label, extension) in [("md", "Markdown", "md"), ("docx", "Word document", "docx")] {
            let mut asked = Vec::new();
            let result = save_document_with("issues-list-2026-12-07", kind, b"x", |name, l, e| {
                asked.push((name.to_string(), l.to_string(), e.iter().map(|x| x.to_string()).collect::<Vec<_>>()));
                Ok(None)
            });
            assert_eq!(result, Ok(false), "a dismissed Save As is Ok(false)");
            assert_eq!(asked, vec![("issues-list-2026-12-07".to_string(), label.to_string(), vec![extension.to_string()])]);
        }
    }

    /// The bytes are written as given, to the one path the Save As chose.
    #[test]
    fn save_document_writes_the_bytes_to_the_chosen_path() {
        let path = std::env::temp_dir().join(format!("ttt-save-document-test-{}.docx", std::process::id()));
        let bytes = [0x50u8, 0x4b, 3, 4, 0, 255];
        let result = save_document_with("issues.docx", "docx", &bytes, |_, _, _| Ok(Some(path.clone())));
        let written = std::fs::read(&path);
        let _ = std::fs::remove_file(&path);
        assert_eq!(result, Ok(true));
        assert_eq!(written.expect("the file was not written"), bytes);
    }
}

/// The app's own commands, the ten and no more.
fn app_commands() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        open_outside,
        save_file,
        save_document,
        key_pending_set,
        key_pending_clear,
        key_commit,
        key_present,
        key_delete,
        native_fetch,
        native_cancel
    ]
}

fn main() {
    let commands = app_commands();
    #[cfg(feature = "selftest")]
    let commands = selftest::with_selftest(commands);
    let builder = tauri::Builder::default();
    // Test builds only: the self-test's own deadline, on a native thread (src/selftest.rs).
    #[cfg(feature = "selftest")]
    let builder = builder.setup(selftest::start);
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Natives::new(Arc::new(keychain::Keychain::new(keychain::SERVICE))))
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Started {
                let natives = webview.state::<Natives>();
                natives.cancel_all();
                natives.pending_clear_all();
            }
        })
        .invoke_handler(commands)
        .run(tauri::generate_context!())
        .expect("error while running Technology Transactions Trainer");
}
