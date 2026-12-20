//! 本地访问 P0（2026-12-20）：桌面版的本机启动器通道。
//!
//! - `local_access_pick_folder`：系统对话框让用户自己选文件夹，Rust 侧直接向 Managed Agent
//!   签发文件夹授权（grantId）。网页拿不到“随便给一个路径就授权”的入口。
//! - `local_access_issue_approval`：用户在确认卡点「允许」时，向 Managed Agent 申请一次性批准凭证
//!   （绑定 工具 + 参数哈希 + grantId，60 秒，单次）。
//! - `local_access_stop_all` / 托盘「停止所有本地操作」：杀掉本地子进程，撤销全部授权、凭证与租约。
//!
//! 这三条请求都带持久 token、且不带 Origin 头：Agent 据此认定是本机启动器通道（网页请求必带 Origin）。
//!
//! 加固（2026-12-20）：写入 / 执行 / 委派的批准，Rust 先弹**系统原生确认框**（WebView 碰不到），显示
//! 动作、命令 / 参数摘要和文件夹；用户点「允许」后才带着**启动器密钥**（`x-iris-launcher-secret`，
//! Rust 拉起 Agent 时经 stdin 交给它，见 managed_agent.rs）去申请凭证。命令要联网时再单独弹一次确认。
//! Agent 只给带正确密钥 + `nativeConfirmed: true` 的请求签写 / 执行凭证，所以网页脚本即使能调
//! `local_access_issue_approval`，也绕不过这个原生确认框。

use crate::managed_agent::{ManagedAgentConnection, ManagedAgentHost};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

pub const STOP_ALL_MENU_ID: &str = "local-access-stop-all";
pub const STOPPED_EVENT: &str = "local-access-stopped";
const APPROVAL_TOOLS: [&str; 3] = ["local.exec", "local.delegate", "local.fs.write"];
const GRANT_MODES: [&str; 3] = ["read", "write", "exec"];
const DEFAULT_TTL_MINUTES: u64 = 8 * 60;
const MAX_TTL_MINUTES: u64 = 30 * 24 * 60;
/// 原生确认框里单个字段最多显示的字符数；超出明确标注“已截断”。
const MAX_FIELD_CHARS: usize = 1200;
const LAUNCHER_SECRET_HEADER: &str = "x-iris-launcher-secret";

/// 只保留合法模式；空则默认只读。
pub fn sanitize_modes(modes: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for mode in modes {
        let mode = mode.trim().to_ascii_lowercase();
        if GRANT_MODES.contains(&mode.as_str()) && !out.contains(&mode) {
            out.push(mode);
        }
    }
    if out.is_empty() {
        out.push("read".to_owned());
    }
    out
}

pub fn clamp_ttl_minutes(ttl_minutes: Option<u64>) -> u64 {
    ttl_minutes
        .unwrap_or(DEFAULT_TTL_MINUTES)
        .clamp(1, MAX_TTL_MINUTES)
}

fn launcher_client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|error| format!("build local-access client: {error}"))
}

fn launcher_post(
    connection: &ManagedAgentConnection,
    route: &str,
    body: &Value,
) -> Result<Value, String> {
    launcher_send(connection, route, Some(body), None)
}

/// 启动器通道请求。`secret` 只在申请写入 / 执行批准或高权限授权时附带。
fn launcher_send(
    connection: &ManagedAgentConnection,
    route: &str,
    body: Option<&Value>,
    secret: Option<&str>,
) -> Result<Value, String> {
    let client = launcher_client()?;
    // 不设置 Origin：Agent 把“持久 token + 无 Origin”认定为本机启动器通道。
    let url = format!("{}{}", connection.url, route);
    let mut request = match body {
        Some(body) => client.post(url).json(body),
        None => client.get(url),
    };
    request = request.header("x-iris-agent-token", &connection.token);
    if let Some(secret) = secret {
        request = request.header(LAUNCHER_SECRET_HEADER, secret);
    }
    let response = request
        .send()
        .map_err(|error| format!("local-access request {route}: {error}"))?;
    let status = response.status();
    let payload: Value = response
        .json()
        .map_err(|error| format!("parse local-access response {route}: {error}"))?;
    if !status.is_success() || payload.get("ok") == Some(&Value::Bool(false)) {
        let message = payload
            .pointer("/error/message")
            .and_then(Value::as_str)
            .unwrap_or("本地访问请求被拒绝。");
        return Err(message.to_owned());
    }
    Ok(payload)
}

#[tauri::command]
pub async fn local_access_pick_folder<R: Runtime>(
    app: AppHandle<R>,
    host: tauri::State<'_, Arc<ManagedAgentHost>>,
    modes: Vec<String>,
    ttl_minutes: Option<u64>,
) -> Result<Option<Value>, String> {
    let host = Arc::clone(host.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .set_title("授权 Iris 访问一个文件夹")
            .blocking_pick_folder();
        let Some(folder) = picked else {
            return Ok(None);
        };
        let path = folder
            .into_path()
            .map_err(|error| format!("resolve picked folder: {error}"))?;
        let connection = host.ensure_connection()?;
        let body = json!({
            "path": path.to_string_lossy(),
            "modes": sanitize_modes(&modes),
            "ttlMs": clamp_ttl_minutes(ttl_minutes) * 60_000,
            "issuedBy": "tauri-dialog",
        });
        // 用户刚在系统对话框里亲手选了这个文件夹：带上启动器密钥，write/exec 授权才会被接受。
        let secret = host.launcher_secret_for(&connection);
        let payload = launcher_send(
            &connection,
            "/local-access/grants/issue",
            Some(&body),
            secret.as_deref(),
        )?;
        Ok(payload.get("grant").cloned())
    })
    .await
    .map_err(|error| format!("join folder picker: {error}"))?
}

#[tauri::command]
pub async fn local_access_issue_approval<R: Runtime>(
    app: AppHandle<R>,
    host: tauri::State<'_, Arc<ManagedAgentHost>>,
    tool: String,
    args: Value,
    grant_id: String,
) -> Result<Value, String> {
    if !APPROVAL_TOOLS.contains(&tool.as_str()) {
        return Err(format!("不能为未知本地动作签发批准：{tool}"));
    }
    if grant_id.trim().is_empty() {
        return Err("批准必须绑定一个文件夹授权（grantId）。".to_owned());
    }
    let host = Arc::clone(host.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let connection = host.ensure_connection()?;
        let Some(secret) = host.launcher_secret_for(&connection) else {
            return Err(
                "本机 Agent 不是由这个 Iris 窗口启动的，无法经原生确认签发写入 / 执行批准。请退出其他 Iris / Agent 后重试。"
                    .to_owned(),
            );
        };
        let folder = grant_folder(&connection, &grant_id)?;
        let network = network_requested(&tool, &args);
        // 1) 原生确认框：WebView 里的脚本碰不到，也伪造不了用户的点击。
        let (title, message) = approval_dialog_text(&tool, &args, &folder);
        let allowed = app
            .dialog()
            .message(message)
            .title(title)
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(
                "允许这一次".to_owned(),
                "拒绝".to_owned(),
            ))
            .blocking_show();
        if !allowed {
            return Err("你在系统确认框里拒绝了这次本地操作。".to_owned());
        }
        // 2) 联网单独确认。
        if network {
            let allowed_network = app
                .dialog()
                .message(network_dialog_text(&args))
                .title("Iris：这条命令要联网")
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom(
                    "允许联网".to_owned(),
                    "不允许".to_owned(),
                ))
                .blocking_show();
            if !allowed_network {
                return Err("你在系统确认框里拒绝了联网，这次命令不会执行。".to_owned());
            }
        }
        let body = json!({
            "tool": tool,
            "args": args,
            "grantId": grant_id,
            "nativeConfirmed": true,
            "networkConfirmed": network,
        });
        let mut payload = launcher_send(
            &connection,
            "/local-access/approvals/issue",
            Some(&body),
            Some(&secret),
        )?;
        if let Some(object) = payload.as_object_mut() {
            object.remove("ok");
        }
        Ok(payload)
    })
    .await
    .map_err(|error| format!("join approval request: {error}"))?
}

/// 从 Agent 读出 grantId 对应的真实文件夹路径（原生框里显示的就是 Agent 将使用的目录）。
fn grant_folder(connection: &ManagedAgentConnection, grant_id: &str) -> Result<String, String> {
    let status = launcher_send(connection, "/local-access/status", None, None)?;
    status
        .get("grants")
        .and_then(Value::as_array)
        .and_then(|grants| {
            grants
                .iter()
                .find(|grant| grant.get("id").and_then(Value::as_str) == Some(grant_id))
        })
        .and_then(|grant| grant.get("path").and_then(Value::as_str))
        .map(str::to_owned)
        .ok_or_else(|| "这个文件夹授权不存在或已过期，请重新授权。".to_owned())
}

/// `local.exec` 且 `allowNetwork: true` 时需要单独的联网确认。
pub fn network_requested(tool: &str, args: &Value) -> bool {
    tool == "local.exec" && args.get("allowNetwork") == Some(&Value::Bool(true))
}

/// 把不可信文本变成原生框里安全的一行：控制字符（含换行）显示为可见符号，防止伪造框内其他字段；超长明确标注截断。
pub fn display_field(raw: &str) -> String {
    let total = raw.chars().count();
    let mut out: String = raw
        .chars()
        .take(MAX_FIELD_CHARS)
        .map(|ch| match ch {
            '\n' => '⏎',
            '\r' | '\t' => ' ',
            c if c.is_control() => '\u{FFFD}',
            // 双向文本控制符可以把显示顺序倒过来，一律替换。
            '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}' | '\u{200E}' | '\u{200F}' => {
                '\u{FFFD}'
            }
            c => c,
        })
        .collect();
    if total > MAX_FIELD_CHARS {
        out.push_str(&format!("…（已截断，共 {total} 个字符）"));
    }
    out
}

fn quote_arg(arg: &str) -> String {
    if !arg.is_empty()
        && !arg
            .chars()
            .any(|c| c.is_whitespace() || c == '"' || c == '\'')
    {
        arg.to_owned()
    } else {
        format!("\"{}\"", arg.replace('"', "\\\""))
    }
}

fn str_field<'a>(args: &'a Value, key: &str) -> &'a str {
    args.get(key).and_then(Value::as_str).unwrap_or("")
}

/// 原生确认框的标题与正文（纯函数，便于单测）。
pub fn approval_dialog_text(tool: &str, args: &Value, folder: &str) -> (String, String) {
    let mut lines: Vec<String> = Vec::new();
    let title;
    match tool {
        "local.exec" => {
            title = "Iris：确认运行本地命令".to_owned();
            let runtime = str_field(args, "runtime");
            let argv: Vec<String> = args
                .get("args")
                .and_then(Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .map(|item| match item {
                            Value::String(text) => quote_arg(text),
                            other => quote_arg(&other.to_string()),
                        })
                        .collect()
                })
                .unwrap_or_default();
            lines.push("动作：运行命令".to_owned());
            lines.push(format!(
                "命令：{}",
                display_field(format!("{} {}", runtime, argv.join(" ")).trim())
            ));
            let output = str_field(args, "outputSubdir");
            if !output.is_empty() {
                lines.push(format!("输出到子目录：{}", display_field(output)));
            }
            if let Some(timeout) = args.get("timeoutMs").and_then(Value::as_u64) {
                lines.push(format!("时限：{} 秒", timeout.div_ceil(1000)));
            }
            lines.push(if network_requested(tool, args) {
                "联网：要求联网（稍后会单独确认）".to_owned()
            } else {
                "联网：否（在沙箱里断网运行）".to_owned()
            });
        }
        "local.delegate" => {
            title = "Iris：确认把任务交给本机 Agent".to_owned();
            lines.push(format!(
                "动作：委派给 {}",
                display_field(str_field(args, "agent"))
            ));
            lines.push(format!(
                "任务：{}",
                display_field(str_field(args, "prompt"))
            ));
            lines.push("它可以在这个文件夹里读写文件。".to_owned());
        }
        _ => {
            title = "Iris：确认写入本地文件".to_owned();
            let content = str_field(args, "content");
            let base64 = str_field(args, "encoding") == "base64";
            let bytes = if base64 {
                content.len() / 4 * 3
            } else {
                content.len()
            };
            lines.push("动作：写入文件".to_owned());
            lines.push(format!("文件：{}", display_field(str_field(args, "path"))));
            lines.push(format!(
                "大小：约 {bytes} 字节{}",
                if args.get("overwrite") == Some(&Value::Bool(true)) {
                    "（覆盖已有文件）"
                } else {
                    "（新文件）"
                }
            ));
            if !base64 && !content.is_empty() {
                let preview: String = content.chars().take(300).collect();
                lines.push(format!("内容开头：{}", display_field(&preview)));
            }
        }
    }
    lines.push(format!("文件夹：{}", display_field(folder)));
    lines.push(String::new());
    lines
        .push("只有你点「允许这一次」，这一次操作才会执行（60 秒内有效，只能用一次）。".to_owned());
    (title, lines.join("\n"))
}

pub fn network_dialog_text(args: &Value) -> String {
    format!(
        "这条命令要求联网（例如下载或上传数据）：\n{}\n\n默认所有本地命令都在断网的沙箱里运行。只有你点「允许联网」，这一次才会放开网络。",
        display_field(str_field(args, "runtime"))
    )
}

/// 急停：只连已经在跑的 Agent（绝不为了急停去启动一个）。
pub fn stop_all(host: &ManagedAgentHost, reason: &str) -> Result<Value, String> {
    let connection = host.running_connection()?;
    let mut payload = launcher_post(
        &connection,
        "/local-access/stop-all",
        &json!({ "reason": reason }),
    )?;
    if let Some(object) = payload.as_object_mut() {
        object.remove("ok");
    }
    Ok(payload)
}

#[tauri::command]
pub async fn local_access_stop_all<R: Runtime>(
    app: AppHandle<R>,
    host: tauri::State<'_, Arc<ManagedAgentHost>>,
) -> Result<Value, String> {
    let host = Arc::clone(host.inner());
    let summary = tauri::async_runtime::spawn_blocking(move || stop_all(&host, "webui"))
        .await
        .map_err(|error| format!("join stop-all: {error}"))??;
    let _ = app.emit(STOPPED_EVENT, summary.clone());
    Ok(summary)
}

/// 托盘菜单「停止所有本地操作」。
pub fn stop_all_from_tray<R: Runtime>(app: &AppHandle<R>) {
    let Some(host) = app.try_state::<Arc<ManagedAgentHost>>() else {
        log::warn!("stop-all from tray: Managed Agent host not initialized");
        return;
    };
    let host = Arc::clone(host.inner());
    let app = app.clone();
    std::thread::spawn(move || match stop_all(&host, "tray") {
        Ok(summary) => {
            log::info!("stop-all from tray: {summary}");
            let _ = app.emit(STOPPED_EVENT, summary);
        }
        Err(error) => {
            log::warn!("stop-all from tray failed: {error}");
            let _ = app.emit(STOPPED_EVENT, json!({ "ok": false, "error": error }));
        }
    });
}

/// 系统托盘：「停止所有本地操作」+「显示 Iris」。托盘创建失败只记日志，不影响启动。
#[cfg(desktop)]
pub fn install_tray<R: Runtime>(app: &tauri::App<R>) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::TrayIconBuilder;

    let stop = MenuItem::with_id(
        app,
        STOP_ALL_MENU_ID,
        "停止所有本地操作",
        true,
        None::<&str>,
    )?;
    let show = MenuItem::with_id(app, "show-main", "显示 Iris", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&stop, &show])?;
    let mut builder = TrayIconBuilder::with_id("iris-tray")
        .tooltip("Iris")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            STOP_ALL_MENU_ID => stop_all_from_tray(app),
            "show-main" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn modes_are_sanitized_and_default_to_read() {
        assert_eq!(sanitize_modes(&[]), vec!["read".to_owned()]);
        assert_eq!(
            sanitize_modes(&["WRITE".into(), "root".into(), "write".into(), "exec".into()]),
            vec!["write".to_owned(), "exec".to_owned()]
        );
    }

    #[test]
    fn exec_dialog_shows_command_folder_and_network() {
        let args = json!({ "runtime": "python", "args": ["make.py", "--out", "a b.txt"], "timeoutMs": 30000 });
        let (title, body) = approval_dialog_text("local.exec", &args, "/Users/me/proj");
        assert!(title.contains("本地命令"));
        assert!(body.contains("python make.py --out \"a b.txt\""));
        assert!(body.contains("/Users/me/proj"));
        assert!(body.contains("断网"));
        assert!(!network_requested("local.exec", &args));
        let net = json!({ "runtime": "node", "args": [], "allowNetwork": true });
        assert!(network_requested("local.exec", &net));
        assert!(!network_requested("local.fs.write", &net));
        assert!(approval_dialog_text("local.exec", &net, "/x")
            .1
            .contains("要求联网"));
    }

    #[test]
    fn dialog_fields_neutralize_newlines_and_truncate() {
        let forged = "rm.py\n文件夹：/safe";
        assert!(!display_field(forged).contains('\n'));
        let long = "x".repeat(MAX_FIELD_CHARS + 5);
        let shown = display_field(&long);
        assert!(shown.contains("已截断"));
        assert!(display_field("a\u{202E}b").contains('\u{FFFD}'));
    }

    #[test]
    fn write_and_delegate_dialogs_describe_the_action() {
        let write = json!({ "path": "out/a.txt", "content": "hello", "overwrite": true });
        let body = approval_dialog_text("local.fs.write", &write, "/p").1;
        assert!(body.contains("out/a.txt") && body.contains("覆盖") && body.contains("hello"));
        let delegate = json!({ "agent": "codex", "prompt": "fix tests" });
        let body = approval_dialog_text("local.delegate", &delegate, "/p").1;
        assert!(body.contains("codex") && body.contains("fix tests"));
    }

    #[test]
    fn ttl_is_clamped() {
        assert_eq!(clamp_ttl_minutes(None), DEFAULT_TTL_MINUTES);
        assert_eq!(clamp_ttl_minutes(Some(0)), 1);
        assert_eq!(clamp_ttl_minutes(Some(u64::MAX)), MAX_TTL_MINUTES);
    }
}
