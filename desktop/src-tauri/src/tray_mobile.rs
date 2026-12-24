#[tauri::command]
pub fn set_close_to_tray() {}

#[tauri::command]
pub fn set_tray_tooltip() {}

#[tauri::command]
pub fn hide_to_tray() {}

#[tauri::command]
pub fn show_from_tray() {}

#[tauri::command]
pub fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}
