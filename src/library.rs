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
        rows.push(json!({"id":id,"title":title,"artist":artist,"folder":dir.file_name().unwrap_or_default().to_string_lossy(),"ext":ext,"size":meta.len(),"stamp":stamp.to_string()}));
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
            roots.insert(super::music::folder(active)?);
            roots.extend(extra.iter().map(PathBuf::from));
            let mut files = HashMap::new();
            let mut rows = vec![];
            for p in roots {
                scan(&p, 0, &mut files, &mut rows)
            }
            *FILES.lock().unwrap() = files;
            Ok(json!({"tracks":rows,"folders":extra,"sets":read("sets.json")}))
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
                hash(&format!("2-{id}-{}-{:?}", meta.len(), meta.modified()?))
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
