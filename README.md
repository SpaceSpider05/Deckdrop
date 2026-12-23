# Deckdrop 3.1.2

Prepare a set from the music on your PC. Deckdrop analyzes local audio, suggests compatible tracks and lets you build playlists by dragging tracks into order. The Downloader tab still supports Spotify, Apple Music, YouTube and title searches.

## [Download Deckdrop.exe for Windows x64](https://github.com/SpaceSpider05/Deckdrop/releases/latest/download/Deckdrop.exe)

[Visit the Deckdrop website](https://spacespider05.github.io/Deckdrop/) · **One portable file · Windows 10 or 11 · About 81 MiB**

Click the link above to download the latest executable directly from GitHub Releases. Double-click **Deckdrop.exe** to start. You can skip the source archives and setup scripts.

See the [v3.1.2 release notes and SHA-256 checksum](https://github.com/SpaceSpider05/Deckdrop/releases/tag/v3.1.2) or [browse all releases](https://github.com/SpaceSpider05/Deckdrop/releases).

## Update from inside Deckdrop

**Coming from v2.0 or earlier?** Close Deckdrop and replace your old EXE with this release once. Keep it in the same folder so your music stays in the same location.

Starting with v2.1, Deckdrop checks GitHub for a new stable release on startup and every six hours. Click the version badge beside **Downloader** to check again. When a release is available, pause playback, finish active jobs and choose **Update and restart**. You can close the prompt and come back after your set.

Deckdrop fetches the full EXE over HTTPS, compares its size and SHA-256 with GitHub's release metadata and checks the bundled tools before replacing the running copy. This verifies the download against GitHub. The EXE is unsigned. The old copy stays available for rollback until the replacement window starts. Keep the app in a writable folder and allow room for the new EXE and tools. Music, playlists and library corrections stay in place. The browser fallback opens a new tab and does not carry over its temporary download queue.

![Smart Library with a waveform, track analysis, playlist and Mix Next suggestions](docs/library.png)

Deckdrop 3.1 shows **Review update** and **Later** when a new version is available. Later hides the banner for this session. The version button stays available. In the desktop app, Windows also gets one silent alert per new release. Windows notification settings can suppress these alerts.

## Open the app

The Deckdrop logo is embedded in the EXE for File Explorer, Windows shortcuts and the taskbar. If a pinned shortcut still shows the previous icon after updating, unpin it and pin the updated EXE again.

Keep **Deckdrop.exe** in a writable folder. To move it to another PC, copy just the EXE. It includes Node.js, FFmpeg and yt-dlp and runs without administrator access.

The unsigned build targets 64-bit Windows 10 (1809 or later) and Windows 11 with the standard Windows utilities, including curl. It uses WebView2 when available. If creating the desktop view fails, it opens a local page in your default browser. You can also run `Deckdrop.exe --browser` to request this mode. The fallback uses a temporary loopback port and exits after three minutes without requests. Its queue is session-specific.

On first launch the app extracts about 173 MiB of bundled tools to `%LOCALAPPDATA%\Deckdrop\runtime\3.1.2`. It checks the files on launch and restores damaged or missing copies. Allow extra space for the browser profile and music. Internet access is needed for updates, online searches and downloads.

## Appearance and startup

Open **Settings** in the header from Library or Downloader. Choose Midnight, Ocean, Ember or Plum, pick an accent color, change the font and adjust track spacing. Text scales with your window size and Windows display settings. Choose an Auto size to adjust how large the text feels. Changes save immediately. **Restore defaults** resets appearance preferences only.

The four bars draw on a spinning record while Deckdrop prepares the studio. Click or press Escape to skip the animation. Turn off **Startup animation** in Settings or use Windows reduced motion for a static loading screen.

## Smart Set Builder

Select a playlist or filter your collection and choose **Build set**. Give the set a name, genre or folder, mood, energy curve and target duration. The local nearest-neighbor classifier uses tempo and loudness with starter examples and labels you add in Track details. The automatic ordering considers tempo, Camelot compatibility and energy. It plays whole tracks in sequence without beat syncing or crossfading. Times are approximate.

- **Player** shows a beat grid and estimated intro, drop, break and outro markers. Check them by ear. Use keys 1–4 to jump, Space to play or pause, arrows for previous and next, Ctrl+F to search and M for the mini player.
- **Tools** shows play counts, listening time and duplicate review. Review likely matches by source ID or artist, title and duration. Quality ranking estimates from format and bitrate can be wrong. Hidden copies stay on disk and in existing playlists.
- **Track details** reads tags during analysis. You can set genre and mood or explicitly send the artist and title to Apple Music to find metadata and cover art. Corrections and chosen covers stay in Deckdrop’s local library. Originals are unchanged.
- **Export** saves the visible tracks in order under Exports beside Music. Choose sorted audio copies by artist, genre or BPM range, or create [Rekordbox XML](https://cdn.rekordbox.com/files/20200410160904/xml_format_list.pdf) with memory cues, M3U8 and [Serato crates](https://github.com/mixxxdj/mixxx/wiki/Serato-Database-Format) per local drive. Network shares are omitted from crates. Check a small export first and back up your DJ library before importing. Crates reference drive-relative paths and do not contain cue data.

## Smart DJ Library

[Try the interactive browser studio](https://spacespider05.github.io/Deckdrop/#library) or [see the logo animation](https://spacespider05.github.io/Deckdrop/#mark).

Paste a YouTube Mix link to queue up to 100 tracks. If the link has no starting video, open the Mix in YouTube and copy the address while a track is playing. YouTube may show a different selection each time.

The track list scrolls independently. Hover over the rows and use the wheel or trackpad, or focus the list and press Page Up or Page Down. Selecting a track preserves your position. Search, sorting and switching collections start at the top.

1. Choose **Add folder** to include local tracks and subfolders. The library also checks Music beside the EXE and your active download folder. Use **Rescan** after external changes. MP3, M4A, FLAC, WAV, AAC, OGG and Opus files are indexed in place. A filename like `Artist - Title.mp3` supplies artist and title.
2. Browse automatic tempo and high-energy groups, or sort by BPM, Camelot key, energy, length, artist or title. Analysis runs offline. It estimates tempos from 70 to 190 BPM and compares pitch classes against major and minor profiles. The 1–10 energy score measures loudness. Use **•••** on a track to correct BPM and key or restore estimates.
3. Select a title and click or drag on its waveform to seek. Press play to audition the track. Previews load into memory, require a supported browser codec and are limited to 512 MiB per file.
4. **Mix Next** recommends tracks within 6% of the selected tempo that share its key, use the relative major or minor, or sit one step away on the same Camelot ring. Listen to check the transition.
5. Create a playlist with **＋**. Drag tracks onto its name or use the track's **＋** button. Open the playlist, clear the search filter and choose **Play order** to rearrange tracks by dragging rows. Removing a playlist leaves audio files intact.

Library folders, cached results, corrections and playlists stay in `%LOCALAPPDATA%\Deckdrop\library`. Playlists reference files by location. Moving or renaming tracks can break those references. Copying the EXE alone to another PC starts a separate library.

## Downloader

![Deckdrop Downloader showing a YouTube match](docs/deckdrop.png)

- Paste multiple links separated by spaces or line breaks. Failed links remain in the input for retry. **Pause queue** stops new jobs and retries while active transfers finish. Failed saves retry twice. Download all skips source IDs found in the scanned folders. Use an individual download to request another format.
- Paste a public Spotify track, album or playlist, an Apple Music track or album, or a YouTube video or playlist. You can also type an artist and title. Choose **Find tracks**.
- Spotify and Apple Music supply metadata. Deckdrop searches YouTube for audio and ranks candidates by duration. Open the YouTube link and check the version, especially for remixes and clean edits.
- Choose MP3 or M4A. Click **Save to → Browse or create folder** to select an existing Windows folder or choose **New folder** in the picker. A folder can already contain music. The desktop app remembers the selected folder and scans it for your library. Keep enough free disk space for new files.
- For a folder beside the EXE, enter a name and choose **Use or create local folder**. When the EXE location is read-only, local folders go under `%USERPROFILE%\Music\Deckdrop`. **Open folder** opens the active location.
- Newly saved tracks trigger a silent Windows notification and an in-app confirmation. Tracks finishing together share a notification. Already saved files and failed downloads do not trigger success alerts. The browser fallback shows in-app messages only.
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

## Publishing future updates

Match the version in Cargo.toml to a new stable tag such as `v3.1.3`. Keep the startup check and ready signal in `src/update.rs` and `library.js`. Test the release build, attach it as **Deckdrop.exe** to a draft release in SpaceSpider05/Deckdrop, verify GitHub's SHA-256 digest and publish as the latest stable release. The updater skips drafts, prereleases and versions older than or equal to the installed version.
