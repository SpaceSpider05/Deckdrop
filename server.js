const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path"),
  { execFile, spawn } = require("node:child_process"),
  { promisify } = require("node:util");
const run = promisify(execFile),
  ff = path.join(__dirname, "node_modules/@ffmpeg-installer/win32-x64"),
  host = "127.0.0.1:47381";
const defaultFolder = path.join(__dirname, "Music");
fs.mkdirSync(defaultFolder, { recursive: true });
function destinationFolder(name) {
  check(typeof name === "string");
  name = name.trim();
  check(
    name.length > 0 &&
      name.length <= 80 &&
      name !== "." &&
      name !== ".." &&
      !/[<>:"/\\|?*\x00-\x1f]/.test(name) &&
      !/[. ]$/.test(name),
    "Use a folder name without / \\ : * ? \" < > | or a trailing dot or space.",
  );
  const folder = path.join(__dirname, name);
  fs.mkdirSync(folder, { recursive: true });
  return folder;
}
const valid = (id) => /^[\w-]{11}$/.test(id);
function check(ok, msg = "Invalid track or link.") {
  if (!ok) throw Error(msg);
}
async function youtube(...args) {
  try {
    return (
      await run(
        path.join(__dirname, "yt-dlp.exe"),
        [
          "--ignore-config",
          "--encoding",
          "utf-8",
          "--js-runtimes",
          "node",
          "--socket-timeout",
          "15",
          "--retries",
          "2",
          ...args,
        ],
        { windowsHide: true, maxBuffer: 32000000, timeout: 600000 },
      )
    ).stdout;
  } catch (e) {
    console.error(e.message);
    throw Error(
      e.stderr?.match(/ERROR: (.*)/)?.[1]?.slice(0, 240) ||
        "YouTube request failed. Check your connection and try again.",
    );
  }
}
async function search(q) {
  const raw = await youtube(
    "--flat-playlist",
    "--playlist-end",
    "100",
    "-j",
    "--",
    q,
  );
  const results = raw
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((s) => JSON.parse(s))
    .filter((v) => valid(v.id))
    .map((v) => ({
      id: v.id,
      title: v.title,
      artist: v.channel || v.uploader || "YouTube",
      duration: v.duration,
    }));
  check(results.length, "No playable matches. Try the artist and song title.");
  return results;
}
async function read(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  check(r.ok, "Could not read this release. Check that the link is public.");
  return r.text();
}
async function resolve(q) {
  check(typeof q === "string" && q.trim() && q.length < 1500);
  q = q.trim();
  if (!/^https?:\/\//i.test(q))
    return { choices: await search("ytsearch5:" + q) };
  const u = new URL(q),
    h = u.hostname.replace(/^(www|music|m)\./, "");
  let tracks = [];
  if (h === "open.spotify.com") {
    const m = u.pathname.match(/\/(album|track|playlist)\/([a-zA-Z0-9]+)/);
    check(m, "Use a full Spotify track, album or playlist link.");
    const html = await read(
      "https://open.spotify.com/embed/" + m[1] + "/" + m[2],
    );
    const data = html.match(
      /<script[^>]+id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s,
    );
    check(data, "Spotify metadata unavailable. Search by song title.");
    const e = JSON.parse(data[1]).props.pageProps.state.data.entity;
    if (m[1] === "playlist")
      check(
        e?.trackList?.length,
        "Spotify did not share any tracks. Check that the playlist is public.",
      );
    tracks = (m[1] === "track" ? [e] : e.trackList)
      .filter((t) => t?.title || t?.name)
      .map((t) => ({
        title: t.title || t.name,
        artist:
          t.subtitle || t.artists?.map((a) => a.name).join(", ") || e.subtitle,
        duration: t.duration / 1000,
      }));
  } else if (u.hostname === "music.apple.com") {
    const id =
        u.searchParams.get("i") || u.pathname.split("/").filter(Boolean).pop(),
      country = u.pathname.split("/")[1];
    check(/^\d+$/.test(id) && /^[a-z]{2}$/.test(country));
    tracks = JSON.parse(
      await read(
        "https://itunes.apple.com/lookup?id=" +
          id +
          "&country=" +
          country +
          "&entity=song&limit=200",
      ),
    )
      .results.filter((t) => t.kind === "song")
      .map((t) => ({
        artist: t.artistName,
        title: t.trackName,
        duration: t.trackTimeMillis / 1000,
      }));
  } else if (["youtu.be", "youtube.com"].includes(h)) {
    const id =
        h === "youtu.be"
          ? u.pathname.slice(1)
          : u.searchParams.get("v") ||
            u.pathname.match(/^\/(?:shorts|live)\/([\w-]+)/)?.[1],
      list = u.searchParams.get("list");
    if (list && /^RD[\w-]*$/.test(list)) {
      const seed = valid(id) ? id : list.match(/^RD(?:MM|AMVM)?([\w-]{11})$/)?.[1];
      check(seed, "Open this Mix in YouTube and copy the address while a track is playing.");
      tracks = await search(`https://www.youtube.com/watch?v=${seed}&list=${list}`);
    } else if (valid(id))
      tracks = await search("https://www.youtube.com/watch?v=" + id);
    else {
      check(list && /^[\w-]+$/.test(list));
      tracks = await search("https://www.youtube.com/playlist?list=" + list);
    }
  } else
    throw Error(
      "Paste a Spotify, Apple Music or YouTube link, or type a song title.",
    );
  check(tracks.length, "No tracks found. Try a different link.");
  return { tracks };
}
function pool(limit) {
  let capacity = limit;
  const waiting = [];
  return async (task) => {
    if (capacity > 0) capacity--;
    else await new Promise((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      if (waiting.length) waiting.shift()();
      else capacity++;
    }
  };
}
const downloads = pool(3),
  lookups = pool(3),
  active = new Map(),
  matches = new Map();
function lookup(q) {
  const cached = matches.get(q);
  if (cached && cached.until > Date.now()) return cached.result;
  const result = lookups(() => search("ytsearch4:" + q + " audio")).catch(
    (e) => {
      matches.delete(q);
      throw e;
    },
  );
  if (matches.size >= 500) matches.delete(matches.keys().next().value);
  matches.set(q, { until: Date.now() + 3600000, result });
  return result;
}
async function api(route, b) {
  if (route === "/resolve") return resolve(b.q);
  if (route === "/match") {
    check(typeof b.q === "string" && b.q.length < 1500);
    return lookup(b.q);
  }
  if (route === "/folder") {
    const folder = destinationFolder(b.name);
    spawn("explorer.exe", [folder], {
      detached: true,
      stdio: "ignore",
    }).unref();
    return true;
  }
  if (route === "/save") {
    check(valid(b.id) && ["mp3", "m4a"].includes(b.format));
    const folder = destinationFolder(b.folder);
    const key = folder + ":" + b.id + "." + b.format;
    if (active.has(key)) return active.get(key);
    const job = downloads(async () => {
      const exists = () =>
        fs
          .readdirSync(folder)
          .some(
            (f) =>
              f.endsWith("[" + b.id + "]." + b.format) &&
              fs.statSync(path.join(folder, f)).size > 0,
          );
      if (exists()) return true;
      const name =
        String(b.name)
          .replace(/[\\/:*?"<>|%\x00-\x1f]/g, "_")
          .slice(0, 85) +
        " [" +
        b.id +
        "]";
      await youtube(
        "--no-playlist",
        "--no-progress",
        "--concurrent-fragments",
        "3",
        "--windows-filenames",
        "--no-overwrites",
        "--ffmpeg-location",
        ff,
        "-P",
        folder,
        "-o",
        name + ".%(ext)s",
        "-f",
        b.format === "m4a"
          ? "bestaudio[ext=m4a]/bestaudio/best"
          : "bestaudio/best",
        "-x",
        "--audio-format",
        b.format,
        "--audio-quality",
        "0",
        "--embed-metadata",
        "--",
        "https://www.youtube.com/watch?v=" + b.id,
      );
      check(exists(), "Conversion failed. Try another version.");
      return true;
    }).finally(() => active.delete(key));
    active.set(key, job);
    return job;
  }
  throw Error("Unknown command");
}
http
  .createServer(async (req, res) => {
    try {
      check(req.headers.host === host);
      res.setHeader("X-Frame-Options", "DENY");
      if (req.method === "GET" && req.url === "/desktop.css") {
        res.setHeader("Content-Type", "text/css;charset=utf-8");
        return res.end(fs.readFileSync(path.join(__dirname, "desktop.css")));
      }
      if (req.method === "GET" && req.url === "/") {
        res.setHeader("Content-Type", "text/html;charset=utf-8");
        return res.end(fs.readFileSync(path.join(__dirname, "index.html")));
      }
      check(
        req.method === "POST" &&
          req.headers.origin === "http://" + host &&
          req.headers["content-type"] === "application/json",
      );
      let s = "";
      req.setEncoding("utf8");
      for await (const c of req) {
        s += c;
        check(s.length < 6000);
      }
      res.end(JSON.stringify(await api(req.url, JSON.parse(s))));
    } catch (e) {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: e.message }));
    }
  })
  .on("error", (e) => {
    if (e.code !== "EADDRINUSE") throw e;
  })
  .listen(47381, "127.0.0.1", () =>
    console.log(
      "Deckdrop running at http://" + host + "  Keep this window open.",
    ),
  );
