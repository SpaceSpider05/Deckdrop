use rustfft::{FftPlanner, num_complex::Complex};
use serde_json::{Value, json};
use std::{
    io::{self, Read},
    os::windows::process::CommandExt,
    path::Path,
    process::{Command, Stdio},
};

const RATE: usize = 12000;
const N: usize = 8192;

fn tempo(env: &[f32]) -> Option<f64> {
    if env.len() < 400 {
        return None;
    }
    let mut flux = Vec::with_capacity(env.len());
    let mut prev = 0.;
    for &x in env {
        let onset = (x - prev).max(0.);
        flux.push(onset.sqrt());
        prev = x;
    }
    let mean = flux.iter().sum::<f32>() / flux.len() as f32;
    for x in &mut flux {
        *x = (*x - mean * 1.5).max(0.)
    }
    let norm = flux.iter().map(|x| x * x).sum::<f32>();
    if norm < 0.01 {
        return None;
    }
    let mut ac = [0f32; 360];
    for lag in 28..ac.len() {
        ac[lag] = flux
            .iter()
            .zip(&flux[lag..])
            .map(|(x, y)| x * y)
            .sum::<f32>()
            / norm;
    }
    let score = |p: f32| {
        let i = p.floor() as usize;
        let f = p - i as f32;
        ac[i] * (1. - f) + ac[i + 1] * f
    };
    let (mut best, mut bpm) = (0., 0.);
    for b in 700..=1900 {
        let period = 60000. / b as f32;
        let s = (score(period)
            + 0.65 * score(period * 2.)
            + 0.4 * score(period * 3.)
            + 0.2 * score(period * 4.))
            * (1. - 0.14 * ((b as f32 / 1200.).log2()).abs());
        if s > best {
            best = s;
            bpm = b as f32 / 10.
        }
    }
    if best <= 0.22 {
        return None;
    }
    // A longer interval reduces rounding error from the 10 ms onset grid.
    let beats = if env.len() > 1800 { 12. } else { 3. };
    let center = (6000. * beats / bpm).round() as usize;
    let mut best_lag = center;
    let mut strength = 0.;
    for lag in center - 6..=center + 6 {
        let value = flux
            .iter()
            .zip(&flux[lag..])
            .map(|(a, b)| a * b)
            .sum::<f32>()
            / norm;
        if value > strength {
            strength = value;
            best_lag = lag
        }
    }
    if strength > 0.14 {
        bpm = 6000. * beats / best_lag as f32
    }
    Some((bpm as f64 * 10.).round() / 10.)
}

fn key(chroma: [f32; 12]) -> Option<String> {
    let major = [
        6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
    ];
    let minor = [
        6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
    ];
    let avg = chroma.iter().sum::<f32>() / 12.;
    let norm = chroma.iter().map(|x| (x - avg).powi(2)).sum::<f32>().sqrt();
    if norm < 0.001 {
        return None;
    }
    let mut best = 0.38;
    let mut result = None;
    for (profile, number, letter) in [
        (major, [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1], "B"),
        (minor, [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10], "A"),
    ] {
        let m = profile.iter().sum::<f32>() / 12.;
        let length = profile.iter().map(|x| (x - m).powi(2)).sum::<f32>().sqrt();
        for root in 0..12 {
            let corr = (0..12)
                .map(|j| (profile[j] - m) * (chroma[(root + j) % 12] - avg))
                .sum::<f32>()
                / (norm * length);
            if corr > best {
                best = corr;
                result = Some(format!("{}{letter}", number[root]))
            }
        }
    }
    result
}

fn measure(mut input: impl Read) -> io::Result<Value> {
    let fft = FftPlanner::<f32>::new().plan_fft_forward(N);
    let window: Vec<_> = (0..N)
        .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos())
        .collect();
    let mut buf = vec![0u8; N * 2];
    let mut spec = vec![Complex::default(); N];
    let mut env = vec![];
    let mut chroma = [0f32; 12];
    let (mut samples, mut energy, mut block) = (0usize, 0f64, 0f32);
    loop {
        let mut len = 0;
        while len < buf.len() {
            let n = input.read(&mut buf[len..])?;
            if n == 0 {
                break;
            }
            len += n;
        }
        if len == 0 {
            break;
        }
        spec.fill(Complex::default());
        for (i, x) in buf[..len].chunks_exact(2).enumerate() {
            let y = i16::from_le_bytes([x[0], x[1]]) as f32 / 32768.;
            spec[i].re = y * window[i];
            block += y * y;
            energy += (y * y) as f64;
            samples += 1;
            if samples % 120 == 0 {
                env.push((block / 120.).sqrt());
                block = 0.
            }
        }
        fft.process(&mut spec);
        // Interpolate spectral peaks and fold nearby pitches into twelve classes.
        let mut frame = [0f32; 12];
        for i in 45..1100 {
            let mid = spec[i].norm_sqr();
            let (lo, hi) = (spec[i - 1].norm_sqr(), spec[i + 1].norm_sqr());
            if mid <= lo || mid <= hi || mid < 0.01 {
                continue;
            }
            let freq = (i as f32 + 0.5 * (hi - lo) / (2. * mid - lo - hi)) * RATE as f32 / N as f32;
            let note = 69. + 12. * (freq / 440.).log2();
            let weight = (1. - (note - note.round()).abs()).powi(2);
            frame[note.round() as usize % 12] += mid.sqrt() * weight;
        }
        let scale = frame.iter().sum::<f32>();
        if scale > 1. {
            for i in 0..12 {
                chroma[i] += frame[i] / scale
            }
        }
    }
    if samples < 120 {
        return Err(io::Error::other("No audio detected"));
    }
    let peak = env.iter().copied().fold(0.001, f32::max);
    let wave: Vec<u8> = env
        .chunks(env.len().div_ceil(720))
        .map(|c| (255. * (c.iter().copied().fold(0., f32::max) / peak).sqrt()) as u8)
        .collect();
    // Estimate the beat grid phase from positive RMS changes at 100 Hz.
    let bpm = tempo(&env);
    let mut offset = 0.;
    if let Some(rate) = bpm {
        let period = 6000.0 / rate as f64;
        let mut bins = [0f64; 48];
        for (i, w) in env.windows(2).enumerate() {
            let phase = (((i + 1) as f64 / period).fract() * 48.).floor() as usize;
            bins[phase] += (w[1] - w[0]).max(0.) as f64;
        }
        let best = (0..48)
            .max_by(|a, b| bins[*a].total_cmp(&bins[*b]))
            .unwrap();
        offset = period * best as f64 / 4800.;
    }
    let db = 10. * (energy / samples as f64).max(1e-10).log10();
    let level = ((db + 36.) / 3.).round().clamp(1., 10.) as u8;
    Ok(
        json!({"offset":offset,"bpm":bpm,"key":key(chroma),"energy":level,"wave":wave,"duration":samples as f64/RATE as f64}),
    )
}
pub fn analyze(path: &Path) -> Result<Value, Box<dyn std::error::Error>> {
    let mut child = Command::new(super::portable::tools().join("ffmpeg.exe"))
        .creation_flags(0x08000000)
        .args([
            "-nostdin",
            "-v",
            "error",
            "-protocol_whitelist",
            "file,pipe",
            "-i",
        ])
        .arg(path)
        .args(["-vn", "-ac", "1", "-ar", "12000", "-f", "s16le", "pipe:1"])
        .stdout(Stdio::piped())
        .args(["-f", "ffmetadata", "pipe:2"])
        .stderr(Stdio::piped())
        .spawn()?;
    let tags = child.stderr.take().unwrap();
    let meta = std::thread::spawn(move || {
        let mut bytes = vec![];
        let mut reader = tags.take(256 * 1024);
        let _ = reader.read_to_end(&mut bytes);
        let _ = io::copy(&mut reader.into_inner(), &mut io::sink());
        bytes
    });
    let result = measure(child.stdout.take().unwrap());
    if !child.wait()?.success() {
        return Err("Could not decode this file".into());
    }
    let mut data = result?;
    let bytes = meta.join().unwrap_or_default();
    for line in String::from_utf8_lossy(&bytes).lines() {
        if line.starts_with('[') {
            break;
        }
        if let Some((field, value)) = line.split_once('=') {
            let key = field.to_ascii_lowercase();
            if matches!(key.as_str(), "genre" | "album" | "artist" | "title")
                && !value.trim().is_empty()
            {
                data[key] = json!(value.chars().take(250).collect::<String>());
            }
        }
    }
    Ok(data)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn silence_is_unknown() {
        let v = measure(&vec![0u8; RATE * 12][..]).unwrap();
        assert!(v["bpm"].is_null() && v["key"].is_null());
    }
    #[test]
    fn c_major() {
        let mut pcm = vec![];
        for i in 0..RATE * 18 {
            let t = i as f32 / RATE as f32;
            let y = [261.63, 329.63, 392.]
                .iter()
                .map(|f| (t * f * std::f32::consts::TAU).sin())
                .sum::<f32>()
                * (1. - (t * 2.).fract()).powi(5);
            pcm.extend_from_slice(&((9000. * y) as i16).to_le_bytes());
        }
        let v = measure(&pcm[..]).unwrap();
        assert_eq!(v["key"], "8B");
        assert!(
            v["offset"]
                .as_f64()
                .is_some_and(|s| (0.0..0.51).contains(&s))
        );
        assert!((v["bpm"].as_f64().unwrap() - 120.).abs() < 1.);
    }
}
