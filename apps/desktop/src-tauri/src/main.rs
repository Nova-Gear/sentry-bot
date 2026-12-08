#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    sentry_bot_lib::run()
}
