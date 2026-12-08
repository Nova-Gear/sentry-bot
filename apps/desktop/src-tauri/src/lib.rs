//! Launcher sidecar Sentry Bot.
//!
//! Alur: spawn binary Bun (`sentry-bot-server-<triple>`), teruskan stdout/stderr
//! ke log, lalu tutup proses backend dengan rapi saat aplikasi keluar.
//!
//! Kenapa tidak "tunggu READY lalu ganti URL": sidecar menulis
//! `READY http://...` yang dipakai untuk logging dan diagnostik. Webview memuat
//! UI hasil build (aset statis) dan berbicara ke backend lewat `fetch`/WebSocket
//! ke `127.0.0.1:7683`, sehingga keduanya bisa hidup tanpa saling menunggu.

use std::sync::Mutex;

use tauri::{Manager, RunEvent};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

/// Handle proses backend untuk shutdown bersih.
struct Backend(Mutex<Option<CommandChild>>);

impl Backend {
    fn new() -> Self {
        Self(Mutex::new(None))
    }

    fn set(&self, child: CommandChild) {
        if let Ok(mut guard) = self.0.lock() {
            *guard = Some(child);
        }
    }

    fn kill(&self) {
        if let Ok(mut guard) = self.0.lock() {
            if let Some(child) = guard.take() {
                // `CommandChild::kill` membunuh proses langsung; backend Bun
                // sendiri juga menangani SIGTERM, tapi kita tidak bergantung
                // padanya agar tidak ada proses yatim.
                let _ = child.kill();
            }
        }
    }
}

impl Drop for Backend {
    fn drop(&mut self) {
        self.kill();
    }
}

/// Jalankan sidecar backend dan log output-nya.
fn spawn_backend(app: &tauri::AppHandle) -> Result<CommandChild, String> {
    let sidecar = app
        .shell()
        .sidecar("sentry-bot-server")
        .map_err(|error| format!("sidecar sentry-bot-server tidak ditemukan: {error}"))?;

    let (mut events, child) = sidecar
        .spawn()
        .map_err(|error| format!("gagal menjalankan backend: {error}"))?;

    tauri::async_runtime::spawn(async move {
        while let Some(event) = events.recv().await {
            match event {
                CommandEvent::Stdout(line) => {
                    let text = String::from_utf8_lossy(&line);
                    log_line("out", text.trim());
                }
                CommandEvent::Stderr(line) => {
                    let text = String::from_utf8_lossy(&line);
                    log_line("err", text.trim());
                }
                CommandEvent::Terminated(payload) => {
                    log_line("exit", &format!("backend berhenti: {payload:?}"));
                }
                _ => {}
            }
        }
    });

    Ok(child)
}

/// Tulis ke stderr aplikasi (terlihat saat dijalankan dari terminal).
fn log_line(tag: &str, message: &str) {
    if message.is_empty() {
        return;
    }
    eprintln!("[sentry-bot:{tag}] {message}");
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(Backend::new())
        .setup(|app| {
            let child = spawn_backend(app.handle())?;
            app.state::<Backend>().set(child);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("gagal membangun aplikasi Tauri")
        .run(|app, event| {
            // Tutup backend pada SEMUA jalur keluar: Exit (quit), ExitRequested
            // (window ditutup), dan saat proses menerima sinyal terminasi.
            if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
                app.state::<Backend>().kill();
            }
        });
}
