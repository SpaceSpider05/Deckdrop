use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{Read, Seek, SeekFrom},
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    sync::{LazyLock, Mutex},
    time::UNIX_EPOCH,
};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
static FILES: LazyLock<Mutex<HashMap<String, PathBuf>>> = LazyLock::new(Default::default);
static STATE: Mutex<()> = Mutex::new(());
fn home() -> Result<PathBuf> {
    let dir = super::state_path()?.with_file_name("library");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}
fn store(name: &str, v: &Value) -> Result<()> {
    let path = home()?.join(name);
    let tmp = path.with_extension("new");
    fs::write(&tmp, serde_json::to_vec(v)?)?;
    fs::rename(tmp, path)?;
    Ok(())
}
fn read(name: &str) -> Option<Value> {
    serde_json::from_slice(&fs::read(home().ok()?.join(name)).ok()?).ok()
}
fn hash(s: &str) -> String {
    format!("{:x}", Sha256::digest(s.as_bytes()))
}
fn scan(dir: &Path, depth: usize, files: &mut HashMap<String, PathBuf>, rows: &mut Vec<Value>) {
    if depth > 24 {
        return;
    }
    let Ok(list) = fs::read_dir(dir) else { return };
    for entry in list.flatten() {
        let p = entry.path();
        let Ok(ty) = entry.file_type() else { continue };
        if ty.is_dir() {
            scan(&p, depth + 1, files, rows);
            continue;
        }
        if !ty.is_file() {
            continue;
        }
        let ext = p
            .extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_ascii_lowercase();
        if !matches!(
            ext.as_str(),
            "mp3" | "wav" | "m4a" | "flac" | "ogg" | "aac" | "opus"
        ) {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let id = hash(&p.to_string_lossy().to_lowercase());
        if files.contains_key(&id) {
            continue;
        }
        let stamp = meta
            .modified()
            .unwrap_or(UNIX_EPOCH)
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let name = p.file_stem().unwrap_or_default().to_string_lossy();
        let clean = if name.ends_with(']')
            && name
                .rsplit_once(" [")
                .is_some_and(|(_, tail)| tail.len() == 12)
        {
            name.rsplit_once(" [").unwrap().0
        } else {
            &name
        };
        let (artist, title) = clean.split_once(" - ").unwrap_or(("", clean));
        rows.push(json!({"video":name.strip_suffix(']').and_then(|s|s.rsplit_once(" [")).map(|(_,v)|v).filter(|s|s.len()==11),"id":id,"title":title,"artist":artist,"folder":dir.file_name().unwrap_or_default().to_string_lossy(),"ext":ext,"size":meta.len(),"stamp":stamp.to_string()}));
        files.insert(id, p);
    }
}
fn pick() -> Result<Option<String>> {
    let output=Command::new("powershell.exe").creation_flags(0x08000000)
 .args(["-NoProfile","-STA","-Command",r#"[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; $d=New-Object Windows.Forms.FolderBrowserDialog; $d.Description='Choose a music folder to include in Deckdrop'; $d.ShowNewFolderButton=$false; if($d.ShowDialog() -eq 'OK'){$d.SelectedPath}"#]).output()?;
    if !output.status.success() {
        return Err("Cannot open folder chooser. Use the Music folder beside Deckdrop.".into());
    }
    let path = String::from_utf8(output.stdout)?.trim().to_owned();
    Ok((!path.is_empty()).then_some(path))
}
pub fn request(route: &str, b: &Value) -> Result<Value> {
    match route {
        "pickDestination" => {
            let Some(path) = super::desktop::choose()? else {
                return Ok(Value::Null);
            };
            let _guard = STATE.lock().unwrap();
            remember(&path)?;
            Ok(json!(path))
        }
        "libexport" => export(b),
        "libcover" => {
            let id = b["id"].as_str().ok_or("Missing track")?;
            if !FILES.lock().unwrap().contains_key(id) {
                return Err("Missing track".into());
            }
            let path = home()?.join(format!("{id}.jpg"));
            if let Some(raw) = b["url"].as_str() {
                let url = url::Url::parse(raw)?;
                if url.scheme() != "https"
                    || !url.host_str().is_some_and(|h| h.ends_with(".mzstatic.com"))
                {
                    return Err("Invalid cover URL".into());
                }
                let out = Command::new("curl.exe")
                    .creation_flags(0x08000000)
                    .args([
                        "-q",
                        "-fsS",
                        "--max-time",
                        "12",
                        "--max-filesize",
                        "500000",
                        "--",
                        url.as_str(),
                    ])
                    .output()?;
                if !out.status.success() || !out.stdout.starts_with(&[0xff, 0xd8]) {
                    return Err("Cover unavailable".into());
                }
                fs::write(&path, out.stdout)?;
            }
            Ok(json!(format!(
                "data:image/jpeg;base64,{}",
                STANDARD.encode(fs::read(path)?)
            )))
        }
        "libscan" => {
            let picked = if b["pick"] == true { pick()? } else { None };
            let _lock = STATE.lock().unwrap();
            let mut extra: Vec<String> =
                serde_json::from_value(read("folders.json").unwrap_or(json!([])))?;
            if let Some(s) = picked {
                if !extra.contains(&s) {
                    extra.push(s)
                }
            }
            if let Some(i) = b["forget"].as_u64() {
                if (i as usize) < extra.len() {
                    extra.remove(i as usize);
                }
            }
            store("folders.json", &json!(extra))?;
            let mut roots = HashSet::from([super::portable::music_base().join("Music")]);
            let active = b["folder"].as_str().unwrap_or("Music");
            let mut unavailable = false;
            match super::music::folder(active) {
                Ok(p) => {
                    roots.insert(p);
                }
                Err(_) => unavailable = true,
            }
            roots.extend(extra.iter().map(PathBuf::from));
            let mut files = HashMap::new();
            let mut rows = vec![];
            for p in roots {
                scan(&p, 0, &mut files, &mut rows)
            }
            *FILES.lock().unwrap() = files;
            Ok(
                json!({"unavailable":unavailable,"tracks":rows,"folders":extra,"sets":read("sets.json")}),
            )
        }
        "libstore" => {
            let _lock = STATE.lock().unwrap();
            if !b["lists"].is_array() || !b["edits"].is_object() {
                return Err("Invalid playlist".into());
            }
            store("sets.json", b)?;
            Ok(json!(true))
        }
        "libaudio" | "libanalyze" => {
            let id = b["id"].as_str().ok_or("Missing track")?;
            let path = FILES
                .lock()
                .unwrap()
                .get(id)
                .cloned()
                .ok_or("Rescan the folder to find this file.")?;
            if !fs::symlink_metadata(&path)?.file_type().is_file() {
                return Err("Unavailable file".into());
            }
            if route == "libaudio" {
                let mut f = fs::File::open(&path)?;
                f.seek(SeekFrom::Start(b["offset"].as_u64().unwrap_or(0)))?;
                let mut buf = vec![];
                f.take(512 * 1024).read_to_end(&mut buf)?;
                return Ok(json!(STANDARD.encode(buf)));
            }
            let meta = fs::metadata(&path)?;
            let cache = format!(
                "{}.json",
                hash(&format!("3b-{id}-{}-{:?}", meta.len(), meta.modified()?))
            );
            if let Some(v) = read(&cache) {
                return Ok(v);
            }
            let v = super::analysis::analyze(&path)?;
            let _lock = STATE.lock().unwrap();
            store(&cache, &v)?;
            Ok(v)
        }
        _ => Err("Unknown library action".into()),
    }
}

fn xml(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
fn label(s: &str) -> String {
    let safe: String = s
        .chars()
        .filter(|c| c.is_alphanumeric() || " -_".contains(*c))
        .take(42)
        .collect();
    if safe.trim().is_empty() {
        "Unknown".into()
    } else {
        safe.trim().into()
    }
}
fn block(key: &[u8; 4], data: &[u8]) -> Vec<u8> {
    [key.as_slice(), &(data.len() as u32).to_be_bytes(), data].concat()
}
fn wide(s: &str) -> Vec<u8> {
    s.encode_utf16().flat_map(u16::to_be_bytes).collect()
}
fn export(b: &Value) -> Result<Value> {
    let rows = b["tracks"]
        .as_array()
        .filter(|a| !a.is_empty())
        .ok_or("Select tracks first")?;
    let paths = {
        let files = FILES.lock().unwrap();
        rows.iter()
            .map(|t| {
                files
                    .get(t["id"].as_str().unwrap_or(""))
                    .cloned()
                    .ok_or("Rescan missing tracks")
            })
            .collect::<std::result::Result<Vec<_>, _>>()?
    };
    let root = super::portable::music_base().join("Exports");
    fs::create_dir_all(&root)?;
    let dir = root.join(format!(
        "Set-{}",
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)?
            .as_millis()
    ));
    fs::create_dir(&dir)?;
    let name = label(b["name"].as_str().unwrap_or("Set"));
    let n = rows.len();
    let mut doc = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<DJ_PLAYLISTS Version="1.0.0"><PRODUCT Name="Deckdrop" Version="{}" Company="Deckdrop"/><COLLECTION Entries="{n}">"#,
        env!("CARGO_PKG_VERSION")
    );
    let mut refs = String::new();
    let mut m3u = String::from("#EXTM3U\n");
    let mut crates: HashMap<String, Vec<u8>> = HashMap::new();
    for (index, (t, p)) in rows.iter().zip(paths).enumerate() {
        if !fs::symlink_metadata(&p)?.is_file() {
            return Err("Rescan unavailable file".into());
        }
        let i = index + 1;
        let field = |k: &str| xml(t[k].as_str().unwrap_or(""));
        let path = p.to_string_lossy();
        if let Some(by @ ("artist" | "genre" | "range")) = b["by"].as_str() {
            let sub = dir.join(format!("By {} - {}", by, label(&field(by))));
            fs::create_dir_all(&sub)?;
            let mut dest = fs::File::create_new(sub.join(format!(
                "{i:04} - {}",
                p.file_name().unwrap().to_string_lossy()
            )))?;
            std::io::copy(&mut fs::File::open(&p)?, &mut dest)?;
            continue;
        }
        m3u.push_str(&format!("{path}\n"));
        let normalized = path.replace('\\', "/");
        if let Some((drive, rest)) = normalized
            .split_once(":/")
            .filter(|(d, _)| d.len() == 1 && d.as_bytes()[0].is_ascii_alphabetic())
        {
            let buf = crates
                .entry(drive.to_owned())
                .or_insert_with(|| block(b"vrsn", &wide("1.0/Serato ScratchLive Crate")));
            buf.extend(block(b"otrk", &block(b"ptrk", &wide(rest))));
        }
        let uri = url::Url::from_file_path(&p)
            .map_err(|_| "Invalid path")?
            .to_string()
            .replacen("file:///", "file://localhost/", 1);
        doc.push_str(&format!(r#"<TRACK TrackID="{i}" Name="{}" Artist="{}" Genre="{}" Tonality="{}" TotalTime="{}" AverageBpm="{:.2}" Location="{}">"#,field("title"),field("artist"),field("genre"),field("key"),t["duration"].as_f64().unwrap_or_default().round(),t["bpm"].as_f64().unwrap_or_default(),xml(&uri)));
        for cue in t["cues"].as_array().into_iter().flatten() {
            if let Some(sec) = cue["seconds"].as_f64() {
                doc.push_str(&format!(
                    r#"<POSITION_MARK Name="{}" Type="0" Start="{sec:.3}" Num="-1"/>"#,
                    xml(cue["name"].as_str().unwrap_or(""))
                ))
            }
        }
        doc.push_str("</TRACK>");
        refs.push_str(&format!(r#"<TRACK Key="{i}"/>"#));
    }
    if b["by"].is_null() {
        doc.push_str(&format!(r#"</COLLECTION><PLAYLISTS><NODE Type="0" Name="ROOT" Count="1"><NODE Name="{name}" Type="1" KeyType="0" Entries="{n}">{refs}</NODE></NODE></PLAYLISTS></DJ_PLAYLISTS>"#));
        fs::write(dir.join(format!("DJ {name}.xml")), doc)?;
        fs::write(dir.join(format!("DJ {name}.m3u8")), m3u)?;
        for (drive, buf) in crates {
            fs::write(dir.join(format!("DJ {name} - {drive}.crate")), buf)?
        }
    }
    Ok(json!(dir))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crate_fields_use_big_endian_lengths_and_unicode() {
        let path = wide("Aé");
        assert_eq!(path, [0, 65, 0, 233]);
        let entry = block(b"otrk", &block(b"ptrk", &path));
        assert_eq!(&entry[..8], b"otrk\0\0\0\x0c");
        assert_eq!(&entry[8..16], b"ptrk\0\0\0\x04");
        assert_eq!(&entry[16..], path);
    }

    #[test]
    fn export_escapes_names_and_keeps_folder_labels_local() {
        assert_eq!(xml("A & \"B\" <C>"), "A &amp; &quot;B&quot; &lt;C&gt;");
        assert_eq!(label("../../DJ:*"), "DJ");
        assert_eq!(label("..."), "Unknown");
    }
}

fn remember(path: &str) -> Result<()> {
    let mut paths: Vec<String> =
        serde_json::from_value(read("destinations.json").unwrap_or(json!([])))?;
    if !paths.iter().any(|s| s == path) {
        paths.push(path.to_owned());
        store("destinations.json", &json!(paths))?;
    }
    Ok(())
}

// Only the native picker can authorize a destination outside the portable folder.
pub fn destination(path: &str) -> Result<PathBuf> {
    let paths: Vec<String> =
        serde_json::from_value(read("destinations.json").unwrap_or(json!([])))?;
    if !paths.iter().any(|s| s == path) {
        return Err("Choose this folder using Browse first.".into());
    }
    let p = PathBuf::from(path);
    if !p.is_dir() {
        return Err(
            "Download folder unavailable. Reconnect the drive or choose another folder.".into(),
        );
    }
    Ok(p)
}
