#![windows_subsystem = "windows"]
mod analysis;
mod browser;
mod desktop;
use tao::platform::windows::{IconExtWindows, WindowBuilderExtWindows, WindowExtWindows};
mod library;
mod music;
mod portable;
mod update;
use serde_json::{Value, json};
use std::{
    error::Error,
    fs,
    path::PathBuf,
    process::{Command, Stdio},
    thread,
};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::WindowBuilder,
};
use wry::{NewWindowResponse, WebView, WebViewBuilder, http::Request};

enum UserEvent {
    Mini(bool),
    IpcResponse(IpcResponse),
}

struct IpcResponse {
    key: u64,
    result: Result<Value, String>,
}

fn main() {
    if let Err(err) = start() {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn MessageBoxW(hwnd: usize, msg: *const u16, title: *const u16, flags: u32) -> i32;
        }
        let text: Vec<u16> = format!("Could not start Deckdrop. {err}")
            .encode_utf16()
            .chain([0])
            .collect();
        let title: Vec<u16> = "Deckdrop".encode_utf16().chain([0]).collect();
        unsafe {
            MessageBoxW(0, text.as_ptr(), title.as_ptr(), 16);
        }
    }
}
fn start() -> Result<(), Box<dyn Error>> {
    if std::env::args().any(|a| a == "--deckdrop-preflight") {
        if portable::prepare().is_err() {
            std::process::exit(1)
        }
        return Ok(());
    }
    if std::env::args().any(|a| a == "--browser" || a == "--browser-test") {
        portable::prepare()?;
        return browser::start();
    }

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let window = WindowBuilder::new()
        .with_title("Deckdrop  •  DJ music library")
        .with_window_icon(icon(32))
        .with_taskbar_icon(icon(64))
        .with_inner_size(LogicalSize::new(1180.0, 780.0))
        .with_min_inner_size(LogicalSize::new(760.0, 600.0))
        .build(&event_loop)?;

    desktop::attach(window.hwnd());
    let state = load_state();
    let initial_state = serde_json::to_string(&state)?;
    let ipc_proxy = proxy.clone();
    let handler = move |request: Request<String>| {
        let body = request.body().to_owned();
        if matches!(body.as_str(), "mini:on" | "mini:off") {
            let _ = ipc_proxy.send_event(UserEvent::Mini(body == "mini:on"));
            return;
        }
        if body.starts_with("{\"route\":\"state\"") {
            handle_ipc(&body);
            return;
        }
        let proxy = ipc_proxy.clone();
        thread::spawn(move || {
            if let Some(response) = handle_ipc(&body) {
                let _ = proxy.send_event(UserEvent::IpcResponse(response));
            }
        });
    };

    let mut context = wry::WebContext::new(Some(state_path()?.with_file_name("webview")));
    let webview = match WebViewBuilder::new_with_web_context(&mut context)
        .with_background_color((14, 14, 18, 255))
        .with_html(html())
        .with_initialization_script(format!("window.initialState = {initial_state};"))
        .with_ipc_handler(handler)
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_navigation_handler(|u| {
            u.starts_with("about:blank") || u.starts_with("data:text/html")
        })
        .with_devtools(cfg!(debug_assertions))
        .build(&window)
    {
        Ok(v) => v,
        Err(_) => {
            desktop::detach();
            drop(window);
            portable::prepare()?;
            return browser::start();
        }
    };

    let mut original = None;
    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if update::swapping() {
                    return;
                }
                desktop::detach();
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(UserEvent::Mini(enabled)) => {
                if enabled && original.is_none() {
                    original = Some((window.inner_size(), window.is_maximized()));
                    window.set_maximized(false);
                    window.set_min_inner_size(Some(LogicalSize::new(660., 240.)));
                    window.set_inner_size(LogicalSize::new(860., 255.));
                    window.set_always_on_top(true);
                } else if !enabled {
                    if let Some((size, maximized)) = original.take() {
                        window.set_always_on_top(false);
                        window.set_min_inner_size(Some(LogicalSize::new(760., 600.)));
                        window.set_inner_size(size);
                        window.set_maximized(maximized);
                    }
                }
            }
            Event::UserEvent(UserEvent::IpcResponse(response)) => {
                respond_to_webview(&webview, response);
            }
            _ => {}
        }
    });
}

fn html() -> String {
    include_str!("../index.html")
        .replacen(
            "<header>",
            concat!(include_str!("launch.html"), "<header>"),
            1,
        )
        .replace(
            "<title>Deckdrop",
            concat!(
                r#"<meta name="deckdrop-version" content=""#,
                env!("CARGO_PKG_VERSION"),
                r#""><title>Deckdrop"#
            ),
        )
        .replace(
            r#"<link rel="stylesheet" href="desktop.css">"#,
            concat!("<style>", include_str!("../desktop.css"), "</style>"),
        )
        + concat!(
            "<style>",
            include_str!("../library.css"),
            "</style><script>",
            include_str!("../library.js"),
            "</script>"
        )
}
fn handle_ipc(body: &str) -> Option<IpcResponse> {
    let message: Value = match serde_json::from_str(body) {
        Ok(message) => message,
        Err(error) => {
            eprintln!("Invalid Deckdrop IPC message: {error}");
            return None;
        }
    };

    let route = message.get("route").and_then(Value::as_str);
    let key = message.get("key").and_then(Value::as_u64);
    let data = message.get("data").cloned().unwrap_or_else(|| json!({}));

    match route {
        Some("prepare") => Some(IpcResponse {
            key: key?,
            result: portable::prepare()
                .map(|_| json!(true))
                .map_err(|e| e.to_string()),
        }),
        Some(r @ ("updateCheck" | "updateInstall" | "updateReady")) => Some(IpcResponse {
            key: key?,
            result: update::request(r, &data).map_err(|e| e.to_string()),
        }),
        Some("state") => {
            if let Err(error) = save_state(&data) {
                eprintln!("Could not save Deckdrop state: {error}");
            }
            None
        }
        Some("desktopNotice") => Some(IpcResponse {
            key: key?,
            result: Ok(json!(desktop::notify(&data))),
        }),
        Some("watch") => {
            let key = key?;
            let result = open_youtube(&data).map(|_| json!(true));
            Some(IpcResponse {
                key,
                result: result.map_err(|error| error.to_string()),
            })
        }
        Some(
            route @ ("resolve" | "match" | "folder" | "save" | "paste" | "libscan" | "libstore"
            | "createDestination" | "pickDestination" | "libcover" | "libexport"
            | "libtags" | "libaudio" | "libanalyze"),
        ) => {
            let key = key?;
            Some(IpcResponse {
                key,
                result: music::request(route, &data).map_err(|e| e.to_string()),
            })
        }
        Some(route) => {
            eprintln!("Unknown Deckdrop IPC route: {route}");
            None
        }
        None => {
            eprintln!("Deckdrop IPC message had no route");
            None
        }
    }
}

fn respond_to_webview(webview: &WebView, response: IpcResponse) {
    let result = match response.result {
        Ok(value) => serde_json::to_string(&value).unwrap_or_else(|_| "null".to_owned()),
        Err(error) => {
            let error =
                serde_json::to_string(&error).unwrap_or_else(|_| "\"Unknown error\"".to_owned());
            let script = format!("window.receive({}, null, {error});", response.key);
            if let Err(error) = webview.evaluate_script(&script) {
                eprintln!("Could not deliver Deckdrop IPC error: {error}");
            }
            return;
        }
    };
    let script = format!("window.receive({}, {result}, null);", response.key);
    if let Err(error) = webview.evaluate_script(&script) {
        eprintln!("Could not deliver Deckdrop IPC response: {error}");
    }
}

fn open_youtube(data: &Value) -> Result<(), Box<dyn Error>> {
    let id = data
        .get("id")
        .and_then(Value::as_str)
        .ok_or("Missing YouTube video id.")?;
    if id.len() != 11
        || !id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_'))
    {
        return Err("Invalid YouTube video id.".into());
    }
    open_external(&format!("https://www.youtube.com/watch?v={id}"))
}

fn open_external(url: &str) -> Result<(), Box<dyn Error>> {
    Command::new("explorer.exe")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    Ok(())
}

fn state_path() -> Result<PathBuf, Box<dyn Error>> {
    let app_data = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .unwrap_or_else(std::env::temp_dir);
    Ok(app_data.join("Deckdrop").join("state.json"))
}

fn load_state() -> Value {
    let default = json!({"crate": "[]", "past": "[]"});
    let Ok(path) = state_path() else {
        return default;
    };
    let Ok(contents) = fs::read_to_string(&path) else {
        return default;
    };
    match serde_json::from_str::<Value>(&contents) {
        Ok(state)
            if state.get("crate").and_then(Value::as_str).is_some()
                && state.get("past").and_then(Value::as_str).is_some() =>
        {
            state
        }
        Ok(_) => {
            eprintln!(
                "Deckdrop state from {} has an invalid shape.",
                path.display()
            );
            default
        }
        Err(error) => {
            eprintln!(
                "Could not read Deckdrop state from {}: {error}",
                path.display()
            );
            default
        }
    }
}

fn save_state(state: &Value) -> Result<(), Box<dyn Error>> {
    let path = state_path()?;
    if let Some(directory) = path.parent() {
        fs::create_dir_all(directory)?;
    }
    let state = serde_json::to_vec_pretty(state)?;
    let temp = path.with_extension("tmp");
    fs::write(&temp, state)?;
    fs::rename(temp, path)?;
    Ok(())
}

fn icon(size: u32) -> Option<tao::window::Icon> {
    tao::window::Icon::from_resource(101, Some(tao::dpi::PhysicalSize::new(size, size))).ok()
}

#[cfg(test)]
#[test]
fn windows_icons_load_from_executable() {
    for size in [16, 20, 24, 32, 40, 48, 64, 96, 128, 256] {
        assert!(icon(size).is_some(), "Unavailable {size}px icon");
    }
}
