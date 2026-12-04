// Technology Transactions Trainer, the Mac app. The app's desktop build (../../app/dist-desktop) is the whole app; the page has no
// network (the policy in tauri.conf.json) and calls only the nine commands below (capabilities/default.json). The first two use a
// plugin on the page's behalf, so the page itself holds no plugin permission:
//   open_outside  hands the releases page or the Mapper to the browser (the opener plugin), and refuses any other address (allow.rs);
//   save_file     the export's Save As (the dialog plugin), then the one file the learner chose is written. The window ignores a
//                 download link, so this is how an export leaves the Mac app.
//   key_pending_set, key_pending_clear, key_commit, key_present, key_delete   the provider key. Setup holds the typed key natively
//                 in memory (pending) for its calls; only key_commit, after a check that passed, puts it in the Keychain
//                 (keychain.rs). There is no key_get and no other way to write the Keychain: nothing gives the key back to the page;
//   native_fetch, native_cancel   every provider call (native_fetch.rs), to the provider hosts only (provider_hosts.rs, a list
//                 apart from allow.rs), with the key added here. A page that reloads or closes ends the calls it left running.
// A test build (desktop/scripts/selftest-build.sh, cargo feature `selftest`) adds four self-test commands and the self-test's deadline
// (src/selftest.rs); a release build has the nine only.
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
}

/// The app's own commands, the nine and no more.
fn app_commands() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        open_outside,
        save_file,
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
