use std::{env, fs, path::PathBuf, process::Command};

fn compiler() -> PathBuf {
    if let Some(rc) = env::var_os("RC") {
        return rc.into();
    }
    let sdk = env::var_os("WindowsSdkDir")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            PathBuf::from(env::var_os("ProgramFiles(x86)").expect("Windows SDK required"))
                .join(r"Windows Kits\10")
        });
    fs::read_dir(sdk.join("bin"))
        .into_iter()
        .flatten()
        .flatten()
        .map(|d| d.path().join("x64/rc.exe"))
        .filter(|p| p.is_file())
        .max()
        .unwrap_or_else(|| PathBuf::from("rc.exe"))
}

fn main() {
    println!("cargo:rerun-if-changed=Deckdrop.ico");
    println!("cargo:rerun-if-env-changed=RC");
    println!("cargo:rerun-if-env-changed=WindowsSdkDir");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let script = out.join("deckdrop.rc");
    let resource = out.join("deckdrop.res");
    fs::write(&script, "101 ICON \"Deckdrop.ico\"\r\n").unwrap();
    let status = Command::new(compiler())
        .args(["/nologo", "/fo"])
        .arg(&resource)
        .arg(script)
        .status()
        .expect("Install Windows SDK or set RC to the path of rc.exe");
    assert!(status.success(), "Could not compile Deckdrop.ico");
    println!("cargo:rustc-link-arg={}", resource.display());
}
