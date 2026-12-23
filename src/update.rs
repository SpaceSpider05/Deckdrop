use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    env, fs, io,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        Mutex, Once,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const VERSION: &str = env!("CARGO_PKG_VERSION");
const API: &str = "https://api.github.com/repos/SpaceSpider05/Deckdrop/releases/latest";
const RELEASES: &str = "https://github.com/SpaceSpider05/Deckdrop/releases/download";
const LIMIT: u64 = 400_000_000;
static INSTALL: Mutex<()> = Mutex::new(());
static SWAPPING: AtomicBool = AtomicBool::new(false);
static READY: Once = Once::new();

pub fn swapping() -> bool {
    SWAPPING.load(Ordering::SeqCst)
}

#[derive(Debug, PartialEq)]
struct Release {
    tag: String,
    size: u64,
    sha: String,
}

fn version(s: &str) -> Option<[u32; 3]> {
    let mut parts = s.strip_prefix('v').unwrap_or(s).split('.');
    let mut triple = [0; 3];
    for n in &mut triple {
        let x = parts.next()?;
        *n = x.parse().ok()?;
        if x != n.to_string() {
            return None;
        }
    }
    parts.next().is_none().then_some(triple)
}

fn parse(r: &Value, current: &str) -> Result<Option<Release>> {
    if r["prerelease"] != false || r["draft"] != false {
        return Err("No stable release available.".into());
    }
    let tag = r["tag_name"].as_str().ok_or("Missing version.")?;
    if version(tag).ok_or("Unrecognized release version.")? <= version(current).unwrap() {
        return Ok(None);
    }
    let asset = r["assets"]
        .as_array()
        .and_then(|a| {
            a.iter()
                .find(|v| v["name"] == "Deckdrop.exe" && v["state"] == "uploaded")
        })
        .ok_or("The Windows build is not ready yet.")?;
    let size = asset["size"]
        .as_u64()
        .filter(|n| *n > 0 && *n <= LIMIT)
        .ok_or("Unexpected release size.")?;
    let sha = asset["digest"]
        .as_str()
        .and_then(|s| s.strip_prefix("sha256:"))
        .filter(|s| s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit()))
        .ok_or("GitHub has no valid SHA-256 for this version.")?;
    Ok(Some(Release {
        tag: tag.to_owned(),
        size,
        sha: sha.to_ascii_lowercase(),
    }))
}

fn curl() -> Command {
    let mut c = Command::new(
        PathBuf::from(env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()))
            .join("System32/curl.exe"),
    );
    c.creation_flags(0x08000000).args([
        "-q",
        "--fail",
        "--silent",
        "--location",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--connect-timeout",
        "10",
        "--user-agent",
        concat!("Deckdrop/", env!("CARGO_PKG_VERSION")),
    ]);
    c
}
fn latest() -> Result<Option<Release>> {
    let out = curl()
        .args([
            "--max-time",
            "20",
            "--max-filesize",
            "4000000",
            "--header",
            "Accept: application/vnd.github+json",
            API,
        ])
        .output()?;
    if !out.status.success() {
        return Err("Could not reach GitHub. Check your connection and try again later.".into());
    }
    parse(&serde_json::from_slice(&out.stdout)?, VERSION)
}
fn digest(p: &Path) -> io::Result<String> {
    let mut hash = Sha256::new();
    io::copy(&mut fs::File::open(p)?, &mut hash)?;
    Ok(format!("{:x}", hash.finalize()))
}
fn verify(p: &Path, release: &Release) -> Result<()> {
    if fs::metadata(p)?.len() != release.size || digest(p)? != release.sha {
        return Err("Update verification failed. The installed app has not changed.".into());
    }
    Ok(())
}

struct Stage(PathBuf);
impl Drop for Stage {
    fn drop(&mut self) {
        // Never erase the backup if restoration failed.
        let _ = fs::remove_file(self.0.join("new.exe"));
        let _ = fs::remove_dir(&self.0);
    }
}

fn stage_path(exe: &Path, pid: u32) -> PathBuf {
    exe.parent()
        .unwrap()
        .join(format!(".deckdrop-update-{pid}"))
}

// Called only once the new UI has initialized. The old process waits for this
// acknowledgement before exiting, so an early startup failure can roll back.
fn ready() {
    READY.call_once(|| {
        let Some(pid) = env::var("DECKDROP_RESTART_PID")
            .ok()
            .and_then(|s| s.parse::<u32>().ok())
        else {
            return;
        };
        let Ok(sha) = env::var("DECKDROP_PREVIOUS_SHA256") else {
            return;
        };
        let Ok(exe) = env::current_exe() else { return };
        let dir = stage_path(&exe, pid);
        let backup = dir.join("previous.exe");
        if digest(&backup).ok().as_ref() != Some(&sha) {
            return;
        }
        let marker = dir.join("ready");
        if fs::File::create_new(&marker).is_err() {
            return;
        }
        thread::spawn(move || {
            // Only clean up after the previous process explicitly accepts the handoff.
            for _ in 0..120 {
                thread::sleep(Duration::from_millis(250));
                if !marker.exists()
                    && digest(&backup).ok().as_ref() == Some(&sha)
                    && fs::remove_file(&backup).is_ok()
                {
                    let _ = fs::remove_dir(&dir);
                    break;
                }
            }
        });
    });
}

fn swap(exe: &Path, dir: &Path, launch: impl FnOnce() -> Result<()>) -> Result<()> {
    let old = dir.join("previous.exe");
    let new = dir.join("new.exe");
    fs::rename(exe, &old).map_err(
        |_| "Windows could not move this EXE. Close other copies and use a writable folder.",
    )?;
    let moved = fs::rename(&new, exe);
    let installed = moved.is_ok();
    let result = moved.map_err(Into::into).and_then(|_| launch());
    if let Err(e) = result {
        if installed {
            fs::rename(exe, &new)
                .map_err(|_| format!("Restore the previous EXE from {}", old.display()))?
        }
        fs::rename(&old, exe)
            .map_err(|_| format!("Restore the previous EXE from {}", old.display()))?;
        return Err(format!("The previous version was restored. {e}").into());
    }
    Ok(())
}

fn install(tag: &str) -> Result<()> {
    let _guard = INSTALL.try_lock().map_err(|_| "Update already running.")?;
    // Resolve the URL and checksum from GitHub again. The UI can only select a tag.
    let release = latest()?
        .filter(|r| r.tag == tag)
        .ok_or("Release changed. Check for updates again.")?;
    let exe = env::current_exe()?;
    let pid = std::process::id();
    let dir = stage_path(&exe, pid);
    fs::create_dir(&dir).map_err(
        |_| "Cannot prepare the update. Put Deckdrop.exe in a writable folder and try again.",
    )?;
    let stage = Stage(dir);
    let file = stage.0.join("new.exe");
    let target = format!("{RELEASES}/{}/Deckdrop.exe", release.tag);
    let output = fs::File::create_new(&file)?;
    let status = curl()
        .args([
            "--max-time",
            "480",
            "--max-filesize",
            &release.size.to_string(),
            &target,
        ])
        .stdout(Stdio::from(output))
        .status()?;
    if !status.success() {
        return Err("Download failed. Check your internet connection and free disk space.".into());
    }
    verify(&file, &release)?;
    if !Command::new(&file)
        .arg("--deckdrop-preflight")
        .status()?
        .success()
    {
        return Err(
            "The new version could not prepare its tools. The installed app has not changed."
                .into(),
        );
    }
    let prev = digest(&exe)?;
    verify(&file, &release)?;
    SWAPPING.store(true, Ordering::SeqCst);
    let result = swap(&exe, &stage.0, || {
        let mut cmd = Command::new(&exe);
        cmd.env("DECKDROP_RESTART_PID", pid.to_string())
            .env("DECKDROP_PREVIOUS_SHA256", prev);
        if env::args().any(|a| a == "--browser") {
            cmd.arg("--browser");
        }
        let mut child = cmd.spawn()?;
        let start = Instant::now();
        let marker = stage.0.join("ready");
        loop {
            if let Ok(Some(_)) = child.try_wait() {
                return Err("The update exited during startup.".into());
            }
            if marker.is_file() && fs::remove_file(&marker).is_ok() {
                return Ok(());
            }
            if start.elapsed() > Duration::from_secs(60) {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The new app did not finish starting.".into());
            }
            thread::sleep(Duration::from_millis(150))
        }
    });
    if result.is_ok() {
        std::process::exit(0)
    }
    SWAPPING.store(false, Ordering::SeqCst);
    result
}

pub fn request(route: &str, b: &Value) -> Result<Value> {
    match route {
        "updateReady" => {
            ready();
            Ok(json!(true))
        }
        "updateCheck" => Ok(match latest()? {
            Some(r) => json!({"tag":r.tag,"size":r.size}),
            None => Value::Null,
        }),
        "updateInstall" => {
            install(b["tag"].as_str().ok_or("Missing version.")?)?;
            Ok(json!(true))
        }
        _ => Err("Unsupported update action.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_stable_newer_versions() {
        let mut v = json!({"tag_name":"v2.10.0","draft":false,"prerelease":false,"assets":[{"name":"Deckdrop.exe","state":"uploaded","size":12,"digest":format!("sha256:{}","a".repeat(64))}]});
        assert!(parse(&v, "2.9.0").unwrap().is_some());
        assert!(parse(&v, "2.10.0").unwrap().is_none());
        assert!(parse(&v, "3.0.0").unwrap().is_none());
        for s in ["../2.1.0", "v3.0.0-rc1", "v4", "v03.0.0"] {
            assert!(version(s).is_none())
        }
        v["tag_name"] = json!("v3.0.0");
        assert!(parse(&v, "2.1.2").unwrap().is_some());
        assert!(parse(&v, "3.0.0").unwrap().is_none());
        v["tag_name"] = json!("v3.1.0");
        assert!(parse(&v, "3.0.0").unwrap().is_some());
        v["tag_name"] = json!("v3.1.1");
        assert!(parse(&v, "3.1.0").unwrap().is_some());
        v["tag_name"] = json!("v3.1.2");
        assert!(parse(&v, "3.1.1").unwrap().is_some());
        v["prerelease"] = json!(true);
        assert!(parse(&v, "1.0.0").is_err());
        v["prerelease"] = json!(false);
        v["assets"][0]["digest"] = Value::Null;
        assert!(parse(&v, "1.0.0").is_err());
    }
    #[test]
    fn integrity_and_rollback() {
        let dir = env::temp_dir().join(format!("deckdrop-test-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let exe = dir.join("test.exe");
        let new = dir.join("new.exe");
        fs::write(&exe, b"old").unwrap();
        fs::write(&new, b"new").unwrap();
        let r = Release {
            tag: "v3.0.0".into(),
            size: 3,
            sha: digest(&new).unwrap(),
        };
        verify(&new, &r).unwrap();
        assert!(verify(&exe, &r).is_err());
        assert!(swap(&exe, &dir, || Err("failed start".into())).is_err());
        assert_eq!(fs::read(&exe).unwrap(), b"old");
        swap(&exe, &dir, || Ok(())).unwrap();
        assert_eq!(fs::read(&exe).unwrap(), b"new");
        fs::remove_file(exe).unwrap();
        fs::remove_file(dir.join("previous.exe")).unwrap();
        fs::remove_dir(dir).unwrap()
    }
}
