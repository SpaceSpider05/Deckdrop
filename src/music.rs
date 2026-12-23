use serde_json::{Value, json};
use std::{fs, os::windows::process::CommandExt, path::PathBuf, process::Command, sync::Mutex};
use url::Url;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

fn run(mut cmd: Command) -> Result<String> {
    if cmd.get_program().to_string_lossy().ends_with("yt-dlp.exe")
        && !std::path::Path::new(cmd.get_program()).is_file()
    {
        return Err("The bundled downloader is missing. Reopen Deckdrop.".into());
    }
    let out = cmd.creation_flags(0x08000000).output()?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(err
            .lines()
            .last()
            .unwrap_or("Connection failed. Try again.")
            .chars()
            .take(350)
            .collect::<String>()
            .into());
    }
    Ok(String::from_utf8(out.stdout)?)
}
fn get(url: String) -> Result<String> {
    let mut cmd = Command::new("curl.exe");
    cmd.args(["-q", "-fsSL", "--proto", "=https", "--max-time", "25", &url]);
    run(cmd)
}
fn youtube() -> Command {
    let mut cmd = Command::new(super::portable::tools().join("yt-dlp.exe"));
    cmd.args([
        "--ignore-config",
        "--encoding",
        "utf-8",
        "--js-runtimes",
        &format!(
            "node:{}",
            super::portable::tools().join("node.exe").display()
        ),
        "--socket-timeout",
        "15",
        "--retries",
        "2",
    ]);
    cmd
}
fn valid(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}
fn search(q: &str) -> Result<Value> {
    let mut cmd = youtube();
    cmd.args(["--flat-playlist", "--playlist-end", "100", "-j", "--", q]);
    let mut rows = vec![];
    for line in run(cmd)?.lines() {
        let t: Value = serde_json::from_str(line)?;
        if t["id"].as_str().is_some_and(|s| s.len() == 11 && valid(s)) {
            rows.push(json!({"id":t["id"],"title":t["title"],"artist":t["channel"].as_str().or(t["uploader"].as_str()).unwrap_or("YouTube"),"duration":t["duration"]}))
        }
    }
    if rows.is_empty() {
        return Err("No matches found. Try the artist and title.".into());
    }
    Ok(Value::Array(rows))
}
fn spotify(html: &str, kind: &str) -> Result<Value> {
    let raw = html
        .split_once("id=\"__NEXT_DATA__\"")
        .and_then(|(_, s)| s.split_once('>'))
        .and_then(|(_, s)| s.split_once("</script>"))
        .ok_or("Spotify metadata unavailable. Check the link is public.")?
        .0;
    let data: Value = serde_json::from_str(raw)?;
    let e = &data["props"]["pageProps"]["state"]["data"]["entity"];
    let list = if kind == "track" {
        std::slice::from_ref(e)
    } else {
        e["trackList"]
            .as_array()
            .ok_or("Spotify did not share this track list.")?
            .as_slice()
    };
    let rows:Vec<_>=list.iter().filter_map(|t|{
 let title=t["title"].as_str().or(t["name"].as_str())?;
 let artists=t["artists"].as_array().into_iter().flatten().filter_map(|a|a["name"].as_str()).collect::<Vec<_>>().join(", ");
 let artist=t["subtitle"].as_str().or(if artists.is_empty(){e["subtitle"].as_str()}else{Some(artists.as_str())}).unwrap_or("");
 Some(json!({"artist":artist,"title":title,"duration":t["duration"].as_f64().unwrap_or_default()/1000.}))
 }).collect();
    if rows.is_empty() {
        return Err("No public tracks found.".into());
    }
    Ok(json!({"tracks":rows}))
}
fn youtube_target(id: &str, list: &str) -> Result<String> {
    let video = |s: &str| s.len() == 11 && valid(s);
    // YouTube serves radio mixes through the watch page of a starting video.
    if list.starts_with("RD") && valid(list) {
        let seed = if video(id) {
            id
        } else {
            ["RD", "RDMM", "RDAMVM"]
                .iter()
                .filter_map(|prefix| list.strip_prefix(prefix))
                .find(|s| video(s))
                .ok_or("Open this Mix in YouTube and copy the address while a track is playing.")?
        };
        Ok(format!(
            "https://www.youtube.com/watch?v={seed}&list={list}"
        ))
    } else if video(id) {
        Ok(format!("https://www.youtube.com/watch?v={id}"))
    } else if valid(list) {
        Ok(format!("https://www.youtube.com/playlist?list={list}"))
    } else {
        Err("Invalid YouTube link".into())
    }
}
fn resolve(q: &str) -> Result<Value> {
    if !q.starts_with("https://") && !q.starts_with("http://") {
        return Ok(json!({"choices":search(&format!("ytsearch5:{q}"))?}));
    }
    let u = Url::parse(q)?;
    let parts: Vec<_> = u
        .path_segments()
        .ok_or("Invalid link")?
        .filter(|p| !p.is_empty())
        .collect();
    let param = |key: &str| {
        u.query_pairs()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.into_owned())
            .unwrap_or_default()
    };
    let host = u.host_str().unwrap_or_default();
    match host {
        "open.spotify.com" => {
            let p = parts
                .windows(2)
                .find(|p| matches!(p[0], "album" | "track" | "playlist") && valid(p[1]))
                .ok_or("Paste a full Spotify track, album or playlist link.")?;
            spotify(
                &get(format!("https://open.spotify.com/embed/{}/{}", p[0], p[1]))?,
                p[0],
            )
        }
        "music.apple.com" => {
            let mut id = param("i");
            if id.is_empty() {
                id = parts.last().ok_or("Invalid album")?.to_string()
            }
            let country = parts.first().ok_or("Missing country")?;
            if country.len() != 2 || !valid(country) || id.parse::<u64>().is_err() {
                return Err("Invalid Apple Music link".into());
            }
            let data: Value = serde_json::from_str(&get(format!(
                "https://itunes.apple.com/lookup?id={id}&country={country}&entity=song&limit=200"
            ))?)?;
            let tracks:Vec<_>=data["results"].as_array().ok_or("Album unavailable")?.iter().filter(|t|t["kind"]=="song").map(|t|json!({"title":t["trackName"],"artist":t["artistName"],"duration":t["trackTimeMillis"].as_f64().unwrap_or_default()/1000.})).collect();
            if tracks.is_empty() {
                return Err("No songs found.".into());
            }
            Ok(json!({"tracks":tracks}))
        }
        "youtube.com" | "youtu.be" | "www.youtube.com" | "music.youtube.com" | "m.youtube.com" => {
            let id = if host == "youtu.be" || matches!(parts.first(), Some(&"shorts" | &"live")) {
                parts.last().unwrap_or(&"").to_string()
            } else {
                param("v")
            };
            let list = param("list");
            let target = youtube_target(&id, &list)?;
            Ok(json!({"tracks":search(&target)?}))
        }
        _ => Err("Use a Spotify, Apple Music or YouTube link.".into()),
    }
}
pub fn folder(s: &str) -> Result<PathBuf> {
    let s = s.trim();
    if std::path::Path::new(s).is_absolute() {
        return super::library::destination(s);
    }
    if s.is_empty()
        || s.len() > 240
        || s.ends_with('.')
        || s.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        || s.chars().any(char::is_control)
    {
        return Err("Invalid music folder name".into());
    }
    let path = super::portable::music_base().join(s);
    fs::create_dir_all(&path)?;
    Ok(path)
}
static LOCKS: [Mutex<()>; 31] = [const { Mutex::new(()) }; 31];
fn save(b: &Value) -> Result<Value> {
    let id = b["id"].as_str().unwrap_or("");
    let fmt = b["format"].as_str().unwrap_or("");
    if id.len() != 11 || !valid(id) || !matches!(fmt, "mp3" | "m4a") {
        return Err("Invalid track".into());
    }
    let _guard = LOCKS[id.bytes().map(usize::from).sum::<usize>() % 31]
        .lock()
        .unwrap();
    let dir = folder(b["folder"].as_str().unwrap_or("Music"))?;
    let suffix = format!("[{id}].{fmt}");
    let exists = || {
        fs::read_dir(&dir).is_ok_and(|it| {
            it.flatten().any(|f| {
                f.file_name().to_string_lossy().ends_with(&suffix)
                    && f.metadata().is_ok_and(|m| m.is_file() && m.len() > 0)
            })
        })
    };
    if exists() {
        return Ok(json!({"existing":true}));
    }
    {
        let name = b["name"]
            .as_str()
            .unwrap_or("Track")
            .chars()
            .take(75)
            .map(|c| {
                if c.is_control() || "\\/:*?\"<>|%".contains(c) {
                    '_'
                } else {
                    c
                }
            })
            .collect::<String>();
        let ff = super::portable::tools();
        let mut cmd = youtube();
        cmd.args([
            "--no-playlist",
            "--no-progress",
            "--concurrent-fragments",
            "3",
            "--windows-filenames",
            "--no-overwrites",
            "--ffmpeg-location",
        ])
        .arg(ff)
        .arg("-P")
        .arg(&dir)
        .args([
            "-o",
            &format!("{name} [{id}].%(ext)s"),
            "-f",
            if fmt == "m4a" {
                "bestaudio[ext=m4a]/bestaudio/best"
            } else {
                "bestaudio/best"
            },
            "-x",
            "--audio-format",
            fmt,
            "--audio-quality",
            "0",
            "--embed-metadata",
            "--embed-thumbnail",
            "--",
            &format!("https://www.youtube.com/watch?v={id}"),
        ]);
        run(cmd)?;
        if !exists() {
            return Err("Audio conversion failed. Try a different match.".into());
        }
    }
    Ok(json!(true))
}
pub fn request(route: &str, b: &Value) -> Result<Value> {
    let q = b["q"].as_str().unwrap_or("").trim();
    match route {
        "pickDestination" | "libcover" | "libexport" | "libscan" | "libstore" | "libaudio"
        | "libanalyze" => super::library::request(route, b),
        "libtags" if !q.is_empty() => {
            let mut url = Url::parse("https://itunes.apple.com/search?entity=song&limit=5")?;
            url.query_pairs_mut().append_pair("term", q);
            let data: Value = serde_json::from_str(&get(url.to_string())?)?;
            Ok(data["results"].clone())
        }
        "paste" => {
            let mut cmd = Command::new("powershell.exe");
            cmd.args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Get-Clipboard -Raw",
            ]);
            Ok(json!(
                run(cmd)?.trim().chars().take(7600).collect::<String>()
            ))
        }
        "resolve" if !q.is_empty() => resolve(q),
        "match" => search(&format!("ytsearch4:{q} audio")),
        "createDestination" => {
            let name = b["name"].as_str().ok_or("Missing folder name")?;
            if std::path::Path::new(name).is_absolute() {
                return Err("Use Browse for existing folders".into());
            }
            folder(name)?;
            Ok(json!(true))
        }
        "folder" => {
            Command::new("explorer.exe")
                .arg(folder(b["name"].as_str().unwrap_or("Music"))?)
                .spawn()?;
            Ok(json!(true))
        }
        "save" => save(b),
        _ => Err("Enter a link or song title.".into()),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn youtube_mix_links() {
        let id = "4GkWZsTMq2s";
        for prefix in ["RD", "RDMM", "RDAMVM"] {
            let list = format!("{prefix}{id}");
            assert_eq!(
                super::youtube_target("", &list).unwrap(),
                format!("https://www.youtube.com/watch?v={id}&list={list}")
            );
        }
        assert_eq!(
            super::youtube_target(id, "RDMM").unwrap(),
            format!("https://www.youtube.com/watch?v={id}&list=RDMM")
        );
        assert!(super::youtube_target("", "RDMM").is_err());
        assert!(super::youtube_target("", "RD4GkWZsTMq2s&x").is_err());
        assert_eq!(
            super::youtube_target(id, "PL123").unwrap(),
            format!("https://www.youtube.com/watch?v={id}")
        );
        assert_eq!(
            super::youtube_target("", "PL123").unwrap(),
            "https://www.youtube.com/playlist?list=PL123"
        );
    }
    use super::*;
    #[test]
    fn playlist_metadata() {
        let html = r#"<script id="__NEXT_DATA__">{"props":{"pageProps":{"state":{"data":{"entity":{"trackList":[{"title":"Test","subtitle":"Demo","duration":123000}]}}}}}}</script>"#;
        let tracks = spotify(html, "playlist").unwrap();
        assert_eq!(tracks["tracks"][0]["duration"], 123.0);
        assert_eq!(tracks["tracks"][0]["artist"], "Demo");
    }
    #[test]
    fn rejects_bad_requests() {
        assert!(folder("../other").is_err());
        assert!(resolve("https://example.org/album/1").is_err());
        assert!(save(&json!({"id":"xyz","format":"mp3"})).is_err());
        assert!(spotify("missing", "track").is_err());
    }
}
