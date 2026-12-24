#[tauri::command]
pub fn set_global_hotkeys() -> Vec<String> {
    Vec::new()
}

#[tauri::command]
pub fn clear_global_hotkeys() {}
