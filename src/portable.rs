use flate2::read::GzDecoder;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
    sync::OnceLock,
};

const FILES: &[(&str, &str, &[u8])] = include!("../bundle/assets.rs");
static TOOLS: OnceLock<PathBuf> = OnceLock::new();

pub fn tools() -> &'static Path {
    TOOLS.get().expect("runtime initialized")
}
fn valid(path: &Path, expected: &str) -> bool {
    let Ok(mut file) = fs::File::open(path) else {
        return false;
    };
    let mut hash = Sha256::new();
    io::copy(&mut file, &mut hash).is_ok() && format!("{:x}", hash.finalize()) == expected
}

pub fn prepare() -> Result<(), Box<dyn std::error::Error>> {
    let base = super::state_path()?
        .parent()
        .unwrap()
        .join("runtime")
        .join(env!("CARGO_PKG_VERSION"));
    fs::create_dir_all(&base)?;
    for &(name, digest, compressed) in FILES {
        let path = base.join(name);
        if valid(&path, digest) {
            continue;
        }
        let part = base.join(format!("{name}.{}.tmp", std::process::id()));
        let mut out = fs::File::create(&part)?;
        io::copy(&mut GzDecoder::new(compressed).take(200_000_000), &mut out)?;
        drop(out);
        if !valid(&part, digest) {
            return Err(format!("Damaged embedded file {name}. Copy Deckdrop.exe again.").into());
        }
        if let Err(e) = fs::rename(&part, &path) {
            if !valid(&path, digest) {
                return Err(e.into());
            }
            let _ = fs::remove_file(&part);
        }
    }
    let _ = TOOLS.set(base);
    Ok(())
}

pub fn music_base() -> PathBuf {
    static ROOT: OnceLock<PathBuf> = OnceLock::new();
    ROOT.get_or_init(|| {
        let dir = std::env::current_exe()
            .unwrap()
            .parent()
            .unwrap()
            .to_path_buf();
        let test = dir.join(format!(".deckdrop-write-{}", std::process::id()));
        if let Ok(f) = fs::File::create_new(&test) {
            drop(f);
            let _ = fs::remove_file(test);
            return dir;
        }
        std::env::var_os("USERPROFILE")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir)
            .join("Music")
            .join("Deckdrop")
    })
    .clone()
}
