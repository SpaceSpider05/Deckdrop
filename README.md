# Deckdrop

Build a DJ queue from Spotify, Apple Music, YouTube or a song title. Deckdrop runs in a Windows desktop window built with Rust, Tao, Wry and WebView2.

## [Download Deckdrop.exe for Windows x64](https://github.com/SpaceSpider05/Deckdrop/releases/latest/download/Deckdrop.exe)

[Visit the Deckdrop website](https://spacespider05.github.io/Deckdrop/) · **One portable file · Windows 10 or 11 · About 80 MiB**

Click the link above to download the latest executable directly from GitHub Releases. Double-click **Deckdrop.exe** to start. You can skip the source archives and setup scripts.

See the [v1.1.0 release notes and SHA-256 checksum](https://github.com/SpaceSpider05/Deckdrop/releases/tag/v1.1.0) or [browse all releases](https://github.com/SpaceSpider05/Deckdrop/releases).

![Deckdrop desktop showing a YouTube match in the queue](docs/deckdrop.png)

## Open the app

Keep **Deckdrop.exe** in a writable folder. To move it to another PC, copy just the EXE. It includes Node.js, FFmpeg and yt-dlp and runs without administrator access.

The unsigned build targets 64-bit Windows 10 (1809 or later) and Windows 11 with the standard Windows utilities, including curl. It uses WebView2 when available. If creating the desktop view fails, it opens a local page in your default browser. You can also run `Deckdrop.exe --browser` to request this mode. The fallback uses a temporary loopback port and exits after three minutes without requests. Its queue is session-specific.

On first launch the app extracts about 173 MiB of bundled tools to `%LOCALAPPDATA%\Deckdrop\runtime\1.1.0`. It checks the files on launch and restores damaged or missing copies. Allow extra space for the browser profile and music. Internet access is needed for searches and downloads.

## Prepare a set

- Paste a public Spotify track, album or playlist, an Apple Music track or album, or a YouTube video or playlist. You can also type an artist and title. Choose **Find tracks**.
- Spotify and Apple Music supply metadata. Deckdrop searches YouTube for audio and ranks candidates by duration. Open the YouTube link and check the version, especially for remixes and clean edits.
- Choose MP3 or M4A. Set a folder name next to **Open folder**. Files go in that folder beside the executable. If the folder is read-only, look under `%USERPROFILE%\Music\Deckdrop` or click **Open folder**.
- Use **Download** for one track or **Download all** for the full queue. Up to three matches and three downloads run concurrently. Filtering only changes the view. Keep the app open until the queue finishes.
- Only download music you have permission to save. Conversion cannot improve the source quality.

## Local data and limits

Desktop queue and history live in `%LOCALAPPDATA%\Deckdrop\state.json`. The optional browser version uses separate browser storage. Clearing the queue leaves saved files intact. The queue filter searches track names and artists.

Public Spotify embeds can return a partial playlist. Apple lookups request up to 200 songs and YouTube lists up to 100 entries. Availability depends on region and service access. If YouTube extraction stops working, use a newer portable build with an updated yt-dlp. Try **Ctrl+V** if clipboard access fails.

## Build from source

For development only, install Node.js 24 x64 with npm, stable Rust for Windows x64 MSVC and Visual Studio Build Tools with Desktop development with C++ and the Windows SDK. Run these commands in PowerShell from the repository root.

```powershell
.\Setup.cmd
node pack.cjs
$env:RUSTFLAGS = "-C target-feature=+crt-static"
cargo test --release --locked --target x86_64-pc-windows-msvc
cargo build --release --locked --target x86_64-pc-windows-msvc
Copy-Item .\target\x86_64-pc-windows-msvc\release\Deckdrop.exe .\Deckdrop.exe
.\Deckdrop.exe
```

The optional **Start Deckdrop.cmd** launches the legacy browser version. The Rust desktop build uses `src/main.rs` for window events and state, `src/music.rs` for lookups and downloads, and embeds `index.html` and `desktop.css` at compile time.
