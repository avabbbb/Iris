// 自定义命令必须在 AppManifest 里声明：Tauri v2 只有这样才会为它们生成 ACL，
// 让 capabilities/default.json + permissions/*.toml 真正生效（未被任何 capability 允许的命令一律拒绝）。
// 之前只有 `tauri_build::build()`，自定义命令对所有窗口默认放行，permissions/*.toml 形同文档。
// 新增 #[tauri::command] 时：在这里登记 → 在 permissions/*.toml 里给出 permission → 在 capability 里引用。
const APP_COMMANDS: &[&str] = &[
    // keyring
    "keyring_set",
    "keyring_delete",
    "keyring_list",
    "keyring_report_sync",
    // production runtime
    "runtime_status",
    "runtime_execute",
    "runtime_artifact_read",
    "runtime_task_wait",
    // browser import
    "browser_import_pairing_list_pending",
    "browser_import_pairing_approve",
    "browser_import_pairing_reject",
    "browser_import_destination_set",
    "browser_import_list_pending",
    "browser_import_route_to_project",
    "browser_import_mark_consumed",
    "browser_import_artifact_read",
    // managed agent
    "managed_agent_connection",
    // desktop network / files
    "desktop_fetch_remote_media",
    "desktop_open_remote_url",
    "desktop_save_file",
    // local access P0
    "local_access_pick_folder",
    "local_access_issue_approval",
    "local_access_stop_all",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(APP_COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
