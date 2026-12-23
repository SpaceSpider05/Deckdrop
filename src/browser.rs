use serde_json::{Value, json};
use std::{
    io::{self, Read},
    time::Duration,
};
use tiny_http::{Header, Method, Request, Response, Server};

// On machines without WebView2, only the local page can make JSON requests.
pub fn start() -> Result<(), Box<dyn std::error::Error>> {
    let server = Server::http("127.0.0.1:0").map_err(io::Error::other)?;
    let host = server.server_addr().to_string();
    let url = format!("http://{host}/");
    if std::env::args().any(|s| s == "--browser-test") {
        std::fs::write(super::state_path()?.with_extension("url"), url)?;
    } else {
        super::open_external(&url)?;
    }
    while let Some(req) = server.recv_timeout(Duration::from_secs(180))? {
        let host = host.clone();
        std::thread::spawn(move || serve(req, &host));
    }
    Ok(())
}
fn serve(mut req: Request, host: &str) {
    let header = |name: &'static str| {
        req.headers()
            .iter()
            .find(|h| h.field.equiv(name))
            .map(|h| h.value.as_str())
            .unwrap_or("")
    };
    if header("Host") != host {
        let _ = req.respond(Response::empty(403));
        return;
    }
    if req.method() == &Method::Get && req.url() == "/" {
        let html = super::html().replace(
            "<script>",
            r#"<script>setInterval(()=>fetch('/alive'),30000);</script><script>"#,
        );
        let _ = req.respond(
            Response::from_string(html)
                .with_header(
                    Header::from_bytes("Content-Type", "text/html; charset=utf-8").unwrap(),
                )
                .with_header(Header::from_bytes("X-Frame-Options", "DENY").unwrap())
                .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap()),
        );
        return;
    }
    if req.url() == "/alive" {
        let _ = req.respond(Response::empty(204));
        return;
    }
    if req.method() != &Method::Post
        || header("Origin") != format!("http://{host}")
        || header("Content-Type") != "application/json"
        || !matches!(
            req.url(),
            "/resolve"
                | "/updateCheck"
                | "/updateInstall"
                | "/updateReady"
                | "/match"
                | "/folder"
                | "/createDestination"
                | "/pickDestination"
                | "/save"
                | "/libscan"
                | "/libstore"
                | "/libcover"
                | "/libexport"
                | "/libtags"
                | "/libaudio"
                | "/libanalyze"
        )
    {
        let _ = req.respond(Response::empty(403));
        return;
    }
    let mut buf = Vec::new();
    let limit = if matches!(req.url(), "/libstore" | "/libcover" | "/libexport") {
        8_000_000
    } else {
        8192
    };
    if req
        .as_reader()
        .take(limit + 1)
        .read_to_end(&mut buf)
        .is_err()
        || buf.len() as u64 > limit
    {
        let _ = req.respond(Response::empty(400));
        return;
    }
    let result = serde_json::from_slice::<Value>(&buf)
        .map_err(|e| e.to_string())
        .and_then(|v| {
            let route = &req.url()[1..];
            if route.starts_with("update") {
                super::update::request(route, &v)
            } else {
                super::music::request(route, &v)
            }
            .map_err(|e| e.to_string())
        });
    let (code, body) = match result {
        Ok(v) => (200, v),
        Err(e) => (400, json!({"error":e})),
    };
    let _ = req.respond(
        Response::from_string(body.to_string())
            .with_status_code(code)
            .with_header(Header::from_bytes("Content-Type", "application/json").unwrap()),
    );
}
