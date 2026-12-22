# Deckdrop

Build a DJ queue from Spotify, Apple Music, YouTube or a song title. Deckdrop runs in a Windows desktop window built with Rust, Tao, Wry and WebView2.

[Download Deckdrop for Windows x64](https://github.com/SpaceSpider05/Deckdrop/releases/latest/download/Deckdrop-Windows-x64.zip)

![Deckdrop desktop showing a YouTube match in the queue](docs/deckdrop.png)

## Open the app

1. Extract the release ZIP to a writable folder, for example Documents\\Deckdrop.
2. On a new PC, install [Node.js 24 LTS](https://nodejs.org/) with npm and the [Microsoft WebView2 runtime](https://developer.microsoft.com/microsoft-edge/webview2/) if missing. Windows 10 or 11 with curl is required.
3. Run **Setup.cmd** once. It fetches [yt-dlp](https://github.com/yt-dlp/yt-dlp) and the Windows [FFmpeg package](https://www.npmjs.com/package/@ffmpeg-installer/win32-x64) into the app folder. Keep the files together.
4. Double-click **Deckdrop.exe** or right-click it and choose **Open**. You can pin it to Start for quick access. The executable is unsigned.

The desktop app embeds the interface and calls the media tools from Rust. Node.js supplies a JavaScript runtime for yt-dlp. The desktop app does not start an HTTP server.

## Prepare a set

- Paste a public Spotify track, album or playlist, an Apple Music track or album, or a YouTube video or playlist. You can also type an artist and title. Choose **Find tracks**.
- Spotify and Apple Music supply metadata. Deckdrop searches YouTube for audio and ranks candidates by duration. Open the YouTube link and check the version, especially for remixes and clean edits.
- Choose MP3 or M4A. Set a folder name next to **Open folder**. Files go in that folder beside the executable.
- Use **Download** for one track or **Download all** for the full queue. Up to three matches and three downloads run concurrently. Filtering only changes the view. Keep the app open until the queue finishes.
- Only download music you have permission to save. Conversion cannot improve the source quality.

## Local data and limits

Desktop queue and history live in `%LOCALAPPDATA%\Deckdrop\state.json`. The optional browser version uses separate browser storage. Clearing the queue leaves saved files intact. The queue filter searches track names and artists.

Public Spotify embeds can return a partial playlist. Apple lookups request up to 200 songs and YouTube lists up to 100 entries. Availability depends on region and service access. If YouTube extraction stops working, update yt-dlp from its official releases. Try **Ctrl+V** if clipboard access fails.

## Build from source

Install stable Rust for Windows x64 MSVC and Visual Studio Build Tools with Desktop development with C++ and the Windows SDK. Run these commands in PowerShell from the repository root.

```powershell
.\Setup.cmd
cargo test --release --locked
cargo build --release --locked
Copy-Item .\target\release\Deckdrop.exe .\Deckdrop.exe
.\Deckdrop.exe
```

The optional **Start Deckdrop.cmd** launches the legacy browser version. The Rust desktop build uses `src/main.rs` for window events and state, `src/music.rs` for lookups and downloads, and embeds `index.html` and `desktop.css` at compile time.
