#!/usr/bin/env python3
"""Build all 37 Elf Bowling (1999) audio assets from scratch.

Generates:
  - 3 persistent custom character voices via Gemini 3.8 Flash TTS Voice Design
  - 17 verbatim dialogue WAVs via Gemini 3.8 Flash TTS Interactions API
  - 2 music/fanfare cues via Lyria 3.5 Interactions API (decoded/trimmed if needed)
  - 18 procedural multi-layered 16-bit PCM SFX WAVs via pure Python DSP
  - Silence trimming, peak normalization, audio QA validation, and
    assets/sounds_bundle.js (window.ELF_BOWL_SOUNDS) bundling.

Usage:
  GEMINI_API_KEY=... /usr/local/bin/python3 tools/build_audio.py
"""

from __future__ import annotations

import argparse
import base64
import json
import math
import os
import random
import struct
import subprocess
import time
import wave
from pathlib import Path
from typing import Callable, Dict, List, Tuple

import requests

ROOT = Path(__file__).resolve().parent.parent
SOUNDS_DIR = ROOT / "assets" / "sounds"
RAW_DIR = SOUNDS_DIR / "raw"
BUNDLE_PATH = ROOT / "assets" / "sounds_bundle.js"
VOICES_CACHE_PATH = SOUNDS_DIR / "voices_cache.json"

SAMPLE_RATE = 22050
MAX_INT16 = 32767

VOICE_SPECS: Dict[str, Dict[str, str]] = {
    "voice_santa": {
        "display_name": "Santa Claus ElfBowling",
        "gender": "male",
        "prompt": (
            "Warm, gravelly, booming older male baritone/bass with jovial theatrical "
            "energy and slight Midwestern/classic radio-announcer fullness."
        ),
    },
    "voice_elf_sassy": {
        "display_name": "Elliot Pin Elves ElfBowling",
        "gender": "male",
        "prompt": (
            "High-pitched, nasal, squeaky, fast-talking cartoon mischievous elf voice "
            "(chipmunk-adjacent brightness without becoming unintelligible), brimming "
            "with bratty 90s sarcasm."
        ),
    },
    "voice_critter_gruff": {
        "display_name": "Reindeer Chorus ElfBowling",
        "gender": "male",
        "prompt": (
            "Comedic, slightly raspy/nasal cartoon character voice (capable of deep "
            "agonized groans for the reindeer and punchy rhythmic chant leads for elf crowds)."
        ),
    },
}

DIALOGUE_LINES: List[Tuple[str, str, str, str]] = [
    (
        "vo_santa_hohoho",
        "voice_santa",
        "Ho, ho, ho, ho!",
        "Deep, hearty 4-syllable jolly chuckle, upbeat celebratory cadence",
    ),
    (
        "vo_santa_merry_xmas",
        "voice_santa",
        "Merry Christmas, everyone!",
        "Warm, booming, triumphant finale announcement with slight hall reverb",
    ),
    (
        "vo_elf_click_me",
        "voice_elf_sassy",
        "Click on me!",
        "High-pitched, eager, rapid chipmunk squeak",
    ),
    (
        "vo_elf_hurts",
        "voice_elf_sassy",
        "Hey, that hurts! Let go!",
        "Sped-up, frantic, overlapping whining protest",
    ),
    (
        "vo_elf_scream",
        "voice_elf_sassy",
        "Aaaahhh!",
        "High-pitched, panicked cartoon shriek (~0.6s)",
    ),
    (
        "vo_elf_hey_santa",
        "voice_elf_sassy",
        "Hey, Santa!",
        "Cheeky, taunting callout",
    ),
    (
        "vo_elf_laugh",
        "voice_elf_sassy",
        "Ha-ha-ha-ha-ha!",
        "Rapid, nasal mocking cackle",
    ),
    (
        "vo_elf_whos_your_daddy",
        "voice_elf_sassy",
        "Who's your daddy?",
        "Smug, cocky 90s trash-talk delivery",
    ),
    (
        "vo_elf_strain",
        "voice_elf_sassy",
        "Hnnng!",
        "Short tight straining grunt (~0.35s)",
    ),
    (
        "vo_elf_elliot_farted",
        "voice_elf_sassy",
        "Hey, Elliot farted!",
        "Shocked, tattling accusatory shout",
    ),
    (
        "vo_elf_chant_wages",
        "voice_elf_sassy",
        "Fewer toys! Higher wages! Fewer toys! Higher wages!",
        "Rhythmic, synchronized union-picket protest chant",
    ),
    (
        "vo_elf_gutterball",
        "voice_elf_sassy",
        "Gutter baaaall!",
        "Drawn-out, mocking sing-song jeer",
    ),
    (
        "vo_elf_all_the_balls",
        "voice_elf_sassy",
        "Is that all the balls you've got, Santa?",
        "Sarcastic, deadpan-cheeky taunt",
    ),
    (
        "vo_elf_slow_christmas",
        "voice_elf_sassy",
        "Gee, Santa, you're slow as Christmas!",
        "Impatient, bored whining taunt",
    ),
    (
        "vo_elf_throw_already",
        "voice_elf_sassy",
        "Come on, roll the ball already!",
        "Pushy, exasperated impatient yell",
    ),
    (
        "vo_elf_elf_baby",
        "voice_elf_sassy",
        "Elf, Elf, Baby!",
        "Punchy, rhythmic 90s hip-hop rap cadence",
    ),
    (
        "vo_reindeer_groan",
        "voice_critter_gruff",
        "Oooooh...",
        "Deep, drawn-out, wind-knocked-out comedic groan (~0.8s)",
    ),
]

LYRIA_TRACKS: List[Tuple[str, str, float]] = [
    (
        "bgm_elf_elf_baby",
        (
            "1990s retro PC arcade hip-hop novelty groove, punchy synth-bass riff "
            "inspired by classic 1990 pop-rap, crisp dry snare and kick drum beat, "
            "sparse cheerful sleigh-bell accent on bar 4, 114 BPM, clean dry 1999 "
            "SoundBlaster vibe, instrumental groove with tight rhythmic breaks"
        ),
        12.6316,  # 6 bars at 114 BPM (24 beats * 60 / 114)
    ),
    (
        "sfx_gameover_chime",
        (
            "Bright shimmering holiday sleigh-bell cascade and celesta sparkle "
            "arpeggio resolving cleanly on a major chord, crisp 1999 PC game fanfare sting"
        ),
        2.6,
    ),
]


# ---------------------------------------------------------------------------
# Low-level WAV helpers (16-bit PCM)
# ---------------------------------------------------------------------------

def clamp_sample(x: float) -> int:
    val = int(round(x * MAX_INT16))
    if val > MAX_INT16:
        return MAX_INT16
    if val < -MAX_INT16:
        return -MAX_INT16
    return val


def write_wav_mono(path: Path, samples: List[float], sr: int = SAMPLE_RATE) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = bytearray()
    for s in samples:
        pcm.extend(struct.pack("<h", clamp_sample(s)))
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(bytes(pcm))


def read_wav_float(path: Path) -> Tuple[List[float], int, int]:
    """Read WAV into mono float samples [-1.0, 1.0] (averaging channels if stereo)."""
    with wave.open(str(path), "rb") as wf:
        nch = wf.getnchannels()
        sw = wf.getsampwidth()
        sr = wf.getframerate()
        nframes = wf.getnframes()
        raw = wf.readframes(nframes)

    if sw != 2:
        raise ValueError(f"{path}: expected 16-bit PCM WAV, got sampwidth={sw}")

    total_shorts = len(raw) // 2
    vals = struct.unpack(f"<{total_shorts}h", raw)
    if nch == 1:
        floats = [v / 32768.0 for v in vals]
    else:
        floats = []
        for i in range(0, len(vals), nch):
            floats.append(sum(vals[i : i + nch]) / (nch * 32768.0))
    return floats, sr, nch


def trim_and_normalize(
    samples: List[float],
    sr: int,
    silence_thresh: float = 0.012,
    pad_ms: float = 18.0,
    fade_ms: float = 8.0,
    target_peak: float = 0.88,
    max_duration: float | None = None,
) -> List[float]:
    if not samples:
        return samples
    peak = max(abs(x) for x in samples)
    if peak <= 1e-6:
        return samples

    # Normalize first for consistent silence detection relative to clip peak
    norm_factor = 1.0 / peak
    scaled = [x * norm_factor for x in samples]

    first = 0
    for i, x in enumerate(scaled):
        if abs(x) > silence_thresh:
            first = i
            break
    else:
        first = 0

    last = len(scaled) - 1
    for i in range(len(scaled) - 1, -1, -1):
        if abs(scaled[i]) > silence_thresh:
            last = i
            break

    pad_n = int(sr * pad_ms / 1000.0)
    start = max(0, first - pad_n)
    end = min(len(scaled), last + 1 + pad_n)
    trimmed = scaled[start:end]

    if max_duration is not None:
        max_n = int(sr * max_duration)
        if len(trimmed) > max_n:
            trimmed = trimmed[:max_n]

    fade_n = min(int(sr * fade_ms / 1000.0), len(trimmed) // 4)
    if fade_n > 1:
        for i in range(fade_n):
            trimmed[i] *= i / fade_n
            trimmed[-(i + 1)] *= i / fade_n

    # Final peak normalize to target_peak
    cur_peak = max(abs(x) for x in trimmed) or 1.0
    gain = target_peak / cur_peak
    return [x * gain for x in trimmed]


def wav_stats(path: Path) -> Tuple[int, int, float, float]:
    samples, sr, nch = read_wav_float(path)
    n = len(samples)
    dur = n / float(sr) if sr else 0.0
    rms = math.sqrt(sum(x * x for x in samples) / max(1, n))
    return sr, nch, dur, rms


# ---------------------------------------------------------------------------
# Gemini Voice Design, TTS & Lyria 3.5 REST APIs
# ---------------------------------------------------------------------------

def ensure_voices(api_key: str) -> Dict[str, str]:
    SOUNDS_DIR.mkdir(parents=True, exist_ok=True)
    cache: Dict[str, dict] = {}
    if VOICES_CACHE_PATH.exists():
        cache = json.loads(VOICES_CACHE_PATH.read_text())

    headers = {"x-goog-api-key": api_key, "Content-Type": "application/json"}
    changed = False
    for key, spec in VOICE_SPECS.items():
        if key in cache and cache[key].get("id"):
            continue
        body = {
            "store": True,
            "voice": {
                "model": "gemini-3.8-flash-tts",
                "type": "prompted",
                "display_name": spec["display_name"],
                "gender": spec["gender"],
                "language_code": "en-US",
                "prompted": {"input": spec["prompt"]},
            },
        }
        resp = requests.post(
            "https://generativelanguage.googleapis.com/v1beta/voices",
            headers=headers,
            json=body,
            timeout=60,
        )
        resp.raise_for_status()
        cache[key] = resp.json()
        changed = True
        print(f"Created voice {key} -> {cache[key]['id']}")

    if changed:
        VOICES_CACHE_PATH.write_text(json.dumps(cache, indent=2))
    return {k: cache[k]["id"] for k in VOICE_SPECS}


def extract_audio_from_interaction(data: dict) -> Tuple[str, bytes]:
    for step in data.get("steps", []):
        if step.get("type") == "model_output":
            for block in step.get("content", []):
                if block.get("type") == "audio" and block.get("data"):
                    mime = block.get("mime_type") or "audio/wav"
                    return mime, base64.b64decode(block["data"])
    raise RuntimeError(f"No audio block found in interaction response: {str(data)[:400]}")


def synthesize_tts_lines(api_key: str, voice_ids: Dict[str, str], force: bool = False) -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    headers = {"x-goog-api-key": api_key, "Content-Type": "application/json"}
    url = "https://generativelanguage.googleapis.com/v1beta/interactions"

    for sound_key, voice_key, line_text, style in DIALOGUE_LINES:
        raw_path = RAW_DIR / f"{sound_key}.wav"
        out_path = SOUNDS_DIR / f"{sound_key}.wav"
        if raw_path.exists() and raw_path.stat().st_size > 1000 and not force:
            print(f"[TTS cached] {sound_key}")
        else:
            body = {
                "model": "gemini-3.8-flash-tts",
                "input": [
                    {
                        "type": "user_input",
                        "content": [
                            {
                                "type": "text",
                                "text": line_text,
                                "annotations": [{"type": "speech_metadata", "style": style}],
                            }
                        ],
                    }
                ],
                "response_format": {"type": "audio"},
                "generation_config": {"speech_config": [{"voice": voice_ids[voice_key]}]},
            }
            last_err = None
            for attempt in range(3):
                try:
                    resp = requests.post(url, headers=headers, json=body, timeout=120)
                    resp.raise_for_status()
                    mime, raw_bytes = extract_audio_from_interaction(resp.json())
                    if "wav" not in mime:
                        raise RuntimeError(f"Unexpected TTS mime_type {mime} for {sound_key}")
                    raw_path.write_bytes(raw_bytes)
                    print(f"[TTS generated] {sound_key} ({len(raw_bytes)} bytes)")
                    last_err = None
                    break
                except Exception as exc:
                    last_err = exc
                    print(f"[TTS retry {attempt+1}] {sound_key}: {exc}")
                    time.sleep(2.0)
            if last_err is not None:
                raise last_err

        # Normalize & trim silence cleanly
        samples, sr, _ = read_wav_float(raw_path)
        max_dur = None
        fade_ms = 10.0
        if sound_key == "vo_elf_strain":
            max_dur = 0.38
            fade_ms = 25.0
        elif sound_key == "vo_reindeer_groan":
            max_dur = 1.05
            fade_ms = 25.0
        cleaned = trim_and_normalize(
            samples,
            sr,
            silence_thresh=0.014,
            pad_ms=22.0,
            fade_ms=fade_ms,
            target_peak=0.88,
            max_duration=max_dur,
        )
        write_wav_mono(out_path, cleaned, sr)


def find_onset_index(samples: List[float], sr: int, thresh: float = 0.05) -> int:
    win = max(1, int(sr * 0.015))
    peak = max(abs(x) for x in samples) or 1.0
    cutoff = peak * thresh
    for i in range(0, len(samples) - win, win // 2):
        rms = math.sqrt(sum(s * s for s in samples[i : i + win]) / win)
        if rms > cutoff:
            return max(0, i - int(sr * 0.01))
    return 0


def generate_lyria_tracks(api_key: str, force: bool = False) -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    headers = {
        "x-goog-api-key": api_key,
        "Content-Type": "application/json",
        "Api-Revision": "2026-05-20",
    }
    url = "https://generativelanguage.googleapis.com/v1beta/interactions"

    for sound_key, prompt, target_dur in LYRIA_TRACKS:
        raw_mp3 = RAW_DIR / f"{sound_key}.mp3"
        raw_wav = RAW_DIR / f"{sound_key}.wav"
        out_wav = SOUNDS_DIR / f"{sound_key}.wav"

        if (raw_mp3.exists() and raw_mp3.stat().st_size > 10000) and not force:
            print(f"[Lyria cached] {sound_key}")
        elif (raw_wav.exists() and raw_wav.stat().st_size > 10000) and not force:
            print(f"[Lyria cached wav] {sound_key}")
        else:
            resp = requests.post(
                url,
                headers=headers,
                json={"model": "lyria-3.5", "input": prompt},
                timeout=180,
            )
            resp.raise_for_status()
            mime, raw_bytes = extract_audio_from_interaction(resp.json())
            print(f"[Lyria generated] {sound_key} mime={mime} ({len(raw_bytes)} bytes)")
            if "wav" in mime:
                raw_wav.write_bytes(raw_bytes)
            else:
                raw_mp3.write_bytes(raw_bytes)

        # Decode MP3 -> 22050 Hz 16-bit PCM WAV using macOS afconvert for exact trimming & QA
        if raw_mp3.exists() and not raw_wav.exists():
            subprocess.run(
                [
                    "/usr/bin/afconvert",
                    "-f",
                    "WAVE",
                    "-d",
                    f"LEI16@{SAMPLE_RATE}",
                    "-c",
                    "1",
                    str(raw_mp3),
                    str(raw_wav),
                ],
                check=True,
            )

        samples, sr, _ = read_wav_float(raw_wav)
        if sound_key == "bgm_elf_elf_baby":
            # Start cleanly at first rhythmic downbeat, take ~12.63s (6 bars @ 114 BPM),
            # apply micro loop crossfade at ends for seamless looping.
            onset = find_onset_index(samples, sr, thresh=0.08)
            clip_n = int(sr * target_dur)
            if onset + clip_n <= len(samples):
                segment = samples[onset : onset + clip_n]
            else:
                segment = samples[onset:]
            # Crossfade last 40ms into first 40ms for click-free seamless loop
            xfade = min(int(sr * 0.04), len(segment) // 8)
            if xfade > 1:
                for i in range(xfade):
                    alpha = i / float(xfade)
                    segment[i] = segment[i] * alpha + segment[-(xfade - i)] * (1.0 - alpha)
                segment = segment[:-xfade]
            peak = max(abs(x) for x in segment) or 1.0
            gain = 0.72 / peak  # slightly below VO so "Elf, Elf, Baby!" cuts through clearly
            cleaned = [x * gain for x in segment]
        else:
            # sfx_gameover_chime: start at onset, take clean ~2.6s with smooth tail fade
            onset = find_onset_index(samples, sr, thresh=0.04)
            clip_n = int(sr * target_dur)
            segment = samples[onset : onset + clip_n]
            fade_in = min(int(sr * 0.01), len(segment) // 10)
            fade_out = min(int(sr * 0.45), len(segment) // 3)
            for i in range(fade_in):
                segment[i] *= i / float(fade_in)
            for i in range(fade_out):
                segment[-(i + 1)] *= (i / float(fade_out)) ** 1.5
            peak = max(abs(x) for x in segment) or 1.0
            gain = 0.85 / peak
            cleaned = [x * gain for x in segment]

        write_wav_mono(out_wav, cleaned, sr)


# ---------------------------------------------------------------------------
# Procedural DSP Sound Effects (18 crisp 1999-style SFX)
# ---------------------------------------------------------------------------

def one_pole_lp(samples: List[float], cutoff_hz: float, sr: int = SAMPLE_RATE) -> List[float]:
    rc = 1.0 / (2.0 * math.pi * max(20.0, cutoff_hz))
    dt = 1.0 / sr
    alpha = dt / (rc + dt)
    out = [0.0] * len(samples)
    prev = 0.0
    for i, x in enumerate(samples):
        prev = prev + alpha * (x - prev)
        out[i] = prev
    return out


def one_pole_hp(samples: List[float], cutoff_hz: float, sr: int = SAMPLE_RATE) -> List[float]:
    lp = one_pole_lp(samples, cutoff_hz, sr)
    return [samples[i] - lp[i] for i in range(len(samples))]


def bandpass(samples: List[float], low_hz: float, high_hz: float, sr: int = SAMPLE_RATE) -> List[float]:
    return one_pole_lp(one_pole_hp(samples, low_hz, sr), high_hz, sr)


def sfx_splash_zap() -> List[float]:
    dur = 0.35
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(101)
    noise = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    whoosh = bandpass(noise, 700.0, 3400.0)
    out = [0.0] * n
    ph1 = 0.0
    ph2 = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        env = math.sin(math.pi * min(1.0, u / 0.15)) if u < 0.15 else math.exp(-(u - 0.15) * 4.2)
        f1 = 1650.0 * ((0.18) ** u) + 180.0
        f2 = 240.0 + 180.0 * math.sin(2.0 * math.pi * 24.0 * t)
        ph1 += 2.0 * math.pi * f1 / SAMPLE_RATE
        ph2 += 2.0 * math.pi * f2 / SAMPLE_RATE
        zap = math.sin(ph1 + 1.4 * math.sin(ph2))
        out[i] = (0.65 * zap + 0.45 * whoosh[i]) * env
    return out


def sfx_ui_hover() -> List[float]:
    dur = 0.08
    n = int(SAMPLE_RATE * dur)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        freq = 360.0 + 420.0 * (u ** 0.7)
        ph += 2.0 * math.pi * freq / SAMPLE_RATE
        env = min(1.0, u / 0.08) * math.exp(-u * 6.5)
        out[i] = (0.8 * math.sin(ph) + 0.2 * math.sin(2.0 * ph)) * env
    return out


def sfx_ui_click() -> List[float]:
    dur = 0.15
    n = int(SAMPLE_RATE * dur)
    out = [0.0] * n

    def add_pop(start_s: float, f0: float, f1: float, length_s: float, amp: float) -> None:
        s0 = int(start_s * SAMPLE_RATE)
        ln = int(length_s * SAMPLE_RATE)
        ph = 0.0
        for k in range(ln):
            if s0 + k >= n:
                break
            u = k / float(ln)
            f = f0 + (f1 - f0) * (u ** 0.5)
            ph += 2.0 * math.pi * f / SAMPLE_RATE
            env = min(1.0, u / 0.06) * math.exp(-u * 7.0)
            out[s0 + k] += amp * (math.sin(ph) + 0.25 * math.sin(2.5 * ph)) * env

    add_pop(0.0, 380.0, 760.0, 0.055, 0.75)
    add_pop(0.055, 560.0, 1080.0, 0.07, 0.90)
    return out


def sfx_tooltip_chime() -> List[float]:
    dur = 0.30
    n = int(SAMPLE_RATE * dur)
    out = [0.0] * n
    notes = [(0.0, 523.25, 0.14, 0.65), (0.09, 1046.5, 0.21, 0.85)]
    for t0, freq, ndur, amp in notes:
        s0 = int(t0 * SAMPLE_RATE)
        ln = int(ndur * SAMPLE_RATE)
        for k in range(ln):
            if s0 + k >= n:
                break
            t = k / SAMPLE_RATE
            u = t / ndur
            env = min(1.0, t / 0.006) * math.exp(-u * 5.2)
            tone = (
                0.78 * math.sin(2.0 * math.pi * freq * t)
                + 0.22 * math.sin(2.0 * math.pi * freq * 2.0 * t) * math.exp(-u * 8.0)
            )
            out[s0 + k] += amp * tone * env
    return out


def sfx_ball_roll() -> List[float]:
    dur = 1.10
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(202)
    raw_noise = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    low_rumble = one_pole_lp(raw_noise, 210.0)
    ice_hiss = bandpass(raw_noise, 320.0, 1650.0)
    out = [0.0] * n
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        # Hollow initial release thump
        thump = math.sin(2.0 * math.pi * (95.0 - 40.0 * min(1.0, t / 0.09)) * t) * math.exp(-t * 28.0)
        # Rhythmic rotation wobble + rising pitch approaching pins
        wobble = 0.78 + 0.22 * math.sin(2.0 * math.pi * (7.5 + 3.5 * u) * t)
        glide_env = min(1.0, t / 0.06) * (0.65 + 0.35 * u) * (1.0 - max(0.0, (u - 0.88) / 0.12))
        slide_tone = 0.15 * math.sin(2.0 * math.pi * (120.0 + 95.0 * u) * t)
        out[i] = 0.65 * thump + (0.95 * low_rumble[i] + 0.38 * ice_hiss[i] + slide_tone) * wobble * glide_env
    return out


def sfx_pin_crash() -> List[float]:
    dur = 0.85
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(303)
    noise = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    burst = bandpass(noise, 500.0, 4200.0)
    out = [0.0] * n

    # Heavy initial ball-to-head-pin thud + 12 cascading wooden clacks
    hits = [(0.0, 145.0, 0.18, 0.9), (0.02, 520.0, 0.16, 0.75)]
    for idx in range(14):
        t0 = 0.015 + idx * 0.036 + rng.uniform(-0.01, 0.015)
        f = rng.uniform(620.0, 1850.0)
        amp = 0.55 * (0.92 ** idx)
        hits.append((max(0.0, t0), f, 0.11, amp))

    for t0, freq, hdur, amp in hits:
        s0 = int(t0 * SAMPLE_RATE)
        ln = int(hdur * SAMPLE_RATE)
        for k in range(ln):
            if s0 + k >= n:
                break
            t = k / SAMPLE_RATE
            env = math.exp(-t * 28.0)
            # Inharmonic wooden pin resonances
            clack = (
                0.55 * math.sin(2.0 * math.pi * freq * t)
                + 0.30 * math.sin(2.0 * math.pi * freq * 1.47 * t)
                + 0.20 * math.sin(2.0 * math.pi * freq * 2.13 * t)
            )
            out[s0 + k] += amp * clack * env

    for i in range(n):
        t = i / SAMPLE_RATE
        n_env = math.exp(-t * 7.5)
        out[i] += 0.42 * burst[i] * n_env
    return out


def sfx_gutter_groan() -> List[float]:
    dur = 0.60
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(404)
    slide_n = bandpass([rng.uniform(-1.0, 1.0) for _ in range(n)], 220.0, 850.0)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        # Mild descending comedic slide-groan
        freq = 310.0 * (0.45 ** u) + 18.0 * math.sin(2.0 * math.pi * 6.0 * t)
        ph += 2.0 * math.pi * freq / SAMPLE_RATE
        env = min(1.0, u / 0.1) * math.exp(-max(0.0, u - 0.2) * 2.8)
        groan = 0.6 * math.sin(ph) + 0.25 * math.sin(2.0 * ph) + 0.12 * math.sin(3.0 * ph)
        out[i] = (0.65 * groan + 0.35 * slide_n[i]) * env
    return out


def sfx_pinsetter_whirr() -> List[float]:
    dur = 1.20
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(505)
    pneumatic = bandpass([rng.uniform(-1.0, 1.0) for _ in range(n)], 900.0, 3200.0)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        # Motor speed ramp up then settle
        motor_f = 165.0 + 85.0 * min(1.0, u / 0.22) - 45.0 * max(0.0, (u - 0.72) / 0.28)
        ph += 2.0 * math.pi * motor_f / SAMPLE_RATE
        gear = 0.6 + 0.4 * math.sin(2.0 * math.pi * 24.0 * t)
        whirr = (0.5 * math.sin(ph) + 0.28 * math.sin(2.0 * ph) + 0.16 * math.sin(3.0 * ph)) * gear
        env = min(1.0, u / 0.08) * (1.0 - max(0.0, (u - 0.85) / 0.15))
        # Pneumatic clunk at t=0.92s
        clunk = 0.0
        if 0.90 <= t <= 1.08:
            tc = t - 0.90
            clunk = 0.85 * math.sin(2.0 * math.pi * 125.0 * tc) * math.exp(-tc * 34.0)
        out[i] = (0.52 * whirr + 0.32 * pneumatic[i]) * env + clunk
    return out


def sfx_sweep_bar() -> List[float]:
    dur = 0.90
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(606)
    noise = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    scrape = bandpass(noise, 450.0, 2100.0)
    hiss = one_pole_hp(noise, 2400.0)
    out = [0.0] * n
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        # Bidirectional sweep velocity curve
        vel = abs(math.sin(math.pi * u))
        hum = 0.35 * math.sin(2.0 * math.pi * (110.0 + 35.0 * vel) * t) + 0.18 * math.sin(2.0 * math.pi * 220.0 * t)
        thump = 0.65 * math.sin(2.0 * math.pi * 95.0 * t) * math.exp(-t * 32.0)
        end_bump = 0.0
        if t > 0.78:
            tb = t - 0.78
            end_bump = 0.55 * math.sin(2.0 * math.pi * 105.0 * tb) * math.exp(-tb * 28.0)
        out[i] = (0.55 * scrape[i] + 0.18 * hiss[i] + hum) * (0.3 + 0.7 * vel) + thump + end_bump
    return out


def sfx_claw_tug() -> List[float]:
    dur = 0.35
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(707)
    creak_n = bandpass([rng.uniform(-1.0, 1.0) for _ in range(n)], 500.0, 1800.0)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        # Tight rubbery/metallic strain upward bend
        freq = 175.0 + 185.0 * math.sin(math.pi * min(1.0, u * 1.1))
        ph += 2.0 * math.pi * freq / SAMPLE_RATE
        env = min(1.0, u / 0.1) * math.exp(-max(0.0, u - 0.35) * 3.8)
        strain = 0.55 * math.sin(ph + 0.8 * math.sin(ph * 1.5)) + 0.25 * math.sin(3.0 * ph)
        ratchet = 1.0 if int(t * 42) % 2 == 0 else 0.65
        out[i] = (0.65 * strain * ratchet + 0.35 * creak_n[i]) * env
    return out


def sfx_claw_pop_safe() -> List[float]:
    dur = 0.25
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(808)
    puff = bandpass([rng.uniform(-1.0, 1.0) for _ in range(n)], 600.0, 2600.0)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        # Hollow cork pop: rapid pitch rise in first 45ms then hollow ring
        if t < 0.055:
            f = 220.0 + 780.0 * (t / 0.055)
        else:
            f = 540.0 * math.exp(-(t - 0.055) * 4.5) + 180.0
        ph += 2.0 * math.pi * f / SAMPLE_RATE
        env = math.exp(-t * 16.0)
        out[i] = (0.82 * math.sin(ph) + 0.35 * puff[i] * math.exp(-t * 28.0)) * env
    return out


def sfx_decapitate_rip() -> List[float]:
    dur = 0.70
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(909)
    raw = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    tear = bandpass(raw, 380.0, 2900.0)
    squirt = bandpass(raw, 1800.0, 6200.0)
    out = [0.0] * n
    ph_pop = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        # 0.00 - 0.22s: crunchy wet cartilage tear
        if t < 0.23:
            crunch_mod = 0.4 + 0.6 * abs(math.sin(2.0 * math.pi * 29.0 * t))
            wet_low = 0.35 * math.sin(2.0 * math.pi * (130.0 + 50.0 * math.sin(40.0 * t)) * t)
            out[i] += (0.75 * tear[i] * crunch_mod + wet_low) * min(1.0, t / 0.02)
        # 0.20 - 0.32s: loud visceral POP
        if 0.19 <= t <= 0.34:
            tp = t - 0.19
            fp = 260.0 + 620.0 * min(1.0, tp / 0.03)
            ph_pop += 2.0 * math.pi * fp / SAMPLE_RATE
            out[i] += 0.90 * math.sin(ph_pop) * math.exp(-tp * 24.0)
        # 0.26 - 0.68s: rhythmic arterial squirt hiss (3 spurts)
        if t >= 0.25:
            ts = t - 0.25
            pulse = max(0.0, math.sin(2.0 * math.pi * 6.5 * ts)) ** 0.7
            spurt_env = (0.35 + 0.65 * pulse) * math.exp(-ts * 3.2)
            out[i] += 0.72 * squirt[i] * spurt_env
    return out


def sfx_moon_slap() -> List[float]:
    dur = 0.22
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(1010)
    slap_n = bandpass([rng.uniform(-1.0, 1.0) for _ in range(n)], 800.0, 3800.0)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        slap = slap_n[i] * math.exp(-t * 48.0)
        # Cartoon boing bounce
        f = 190.0 + 230.0 * math.sin(math.pi * min(1.0, u * 1.4))
        ph += 2.0 * math.pi * f / SAMPLE_RATE
        boing = math.sin(ph) * math.exp(-t * 11.0)
        out[i] = 0.72 * slap + 0.68 * boing
    return out


def sfx_fart() -> List[float]:
    dur = 0.65
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(1111)
    sputter_n = bandpass([rng.uniform(-1.0, 1.0) for _ in range(n)], 250.0, 1400.0)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        # Brassy low pulse train with wet irregular flutter
        flutter = 1.0 + 0.28 * math.sin(2.0 * math.pi * 21.0 * t) + 0.14 * math.sin(2.0 * math.pi * 34.0 * t)
        f0 = (64.0 - 24.0 * u) * flutter
        ph = (ph + f0 / SAMPLE_RATE) % 1.0
        # Narrow brassy pulse waveform + formant emphasis
        pulse = 1.0 if ph < 0.28 else -0.4
        formant = (
            0.55 * math.sin(2.0 * math.pi * 230.0 * t) * (1.0 - ph)
            + 0.35 * math.sin(2.0 * math.pi * 510.0 * t) * math.exp(-ph * 3.0)
        )
        env = min(1.0, u / 0.05) * (1.0 - max(0.0, (u - 0.72) / 0.28))
        wet = 0.22 * sputter_n[i] * (0.5 + 0.5 * math.sin(2.0 * math.pi * 27.0 * t))
        out[i] = (0.55 * pulse + 0.55 * formant + wet) * env
    return one_pole_lp(out, 1600.0)


def sfx_frog_croak() -> List[float]:
    dur = 0.45
    n = int(SAMPLE_RATE * dur)
    out = [0.0] * n

    def add_ribbit(t_start: float, length_s: float, f_start: float, f_end: float) -> None:
        s0 = int(t_start * SAMPLE_RATE)
        ln = int(length_s * SAMPLE_RATE)
        ph_pulse = 0.0
        for k in range(ln):
            if s0 + k >= n:
                break
            t = k / SAMPLE_RATE
            u = t / length_s
            pulse_rate = 58.0 + 25.0 * u
            ph_pulse = (ph_pulse + pulse_rate / SAMPLE_RATE) % 1.0
            gate = math.exp(-ph_pulse * 5.0)
            throat_f = f_start + (f_end - f_start) * u
            tone = math.sin(2.0 * math.pi * throat_f * t) + 0.45 * math.sin(2.0 * math.pi * throat_f * 1.8 * t)
            env = math.sin(math.pi * u) ** 0.6
            out[s0 + k] += 0.9 * tone * gate * env

    add_ribbit(0.01, 0.14, 240.0, 480.0)
    add_ribbit(0.20, 0.20, 260.0, 560.0)
    return out


def sfx_frog_splat() -> List[float]:
    dur = 0.40
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(1212)
    raw = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    squish = bandpass(raw, 300.0, 2800.0)
    out = [0.0] * n
    for i in range(n):
        t = i / SAMPLE_RATE
        # Brief cut-off croak 0..70ms
        if t < 0.07:
            croak = math.sin(2.0 * math.pi * (320.0 + 180.0 * (t / 0.07)) * t)
            out[i] += 0.45 * croak
        # Heavy splat at t=0.05s
        if t >= 0.04:
            ts = t - 0.04
            thud = 0.85 * math.sin(2.0 * math.pi * (135.0 * math.exp(-ts * 14.0) + 55.0) * ts) * math.exp(-ts * 16.0)
            bubble_f = 520.0 * math.exp(-ts * 7.0) + 140.0
            bubble = 0.35 * math.sin(2.0 * math.pi * bubble_f * ts) * math.exp(-ts * 11.0)
            out[i] += thud + bubble + 0.72 * squish[i] * math.exp(-ts * 9.5)
    return out


def sfx_hawk_screech() -> List[float]:
    dur = 0.75
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(1313)
    wing_n = bandpass([rng.uniform(-1.0, 1.0) for _ in range(n)], 140.0, 750.0)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        # Piercing red-tailed hawk cry: ~3100 Hz dropping to ~1750 Hz with rasp
        f_cry = 3050.0 - 1350.0 * (u ** 0.8) + 95.0 * math.sin(2.0 * math.pi * 28.0 * t)
        ph += 2.0 * math.pi * f_cry / SAMPLE_RATE
        cry_env = min(1.0, u / 0.08) * math.exp(-max(0.0, u - 0.25) * 3.0)
        cry = (0.68 * math.sin(ph + 0.55 * math.sin(ph * 0.5)) + 0.22 * math.sin(2.0 * ph)) * cry_env
        # 3 wing flap whooshes
        flap = max(0.0, math.sin(2.0 * math.pi * 4.2 * t)) ** 1.6
        out[i] = 0.68 * cry + 0.52 * wing_n[i] * flap
    return out


def sfx_reindeer_bonk() -> List[float]:
    dur = 0.30
    n = int(SAMPLE_RATE * dur)
    rng = random.Random(1414)
    knock_n = bandpass([rng.uniform(-1.0, 1.0) for _ in range(n)], 350.0, 1800.0)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        # Classic hollow cartoon coconut/skull bonk: fast upward bend then resonant decay
        f = 260.0 + 185.0 * (1.0 - math.exp(-t * 48.0))
        ph += 2.0 * math.pi * f / SAMPLE_RATE
        env = math.exp(-t * 14.5)
        hollow = 0.72 * math.sin(ph) + 0.28 * math.sin(2.05 * ph) * math.exp(-t * 22.0)
        out[i] = (hollow + 0.38 * knock_n[i] * math.exp(-t * 40.0)) * env
    return out


SFX_BUILDERS: Dict[str, Callable[[], List[float]]] = {
    "sfx_splash_zap": sfx_splash_zap,
    "sfx_ui_hover": sfx_ui_hover,
    "sfx_ui_click": sfx_ui_click,
    "sfx_tooltip_chime": sfx_tooltip_chime,
    "sfx_ball_roll": sfx_ball_roll,
    "sfx_pin_crash": sfx_pin_crash,
    "sfx_gutter_groan": sfx_gutter_groan,
    "sfx_pinsetter_whirr": sfx_pinsetter_whirr,
    "sfx_sweep_bar": sfx_sweep_bar,
    "sfx_claw_tug": sfx_claw_tug,
    "sfx_claw_pop_safe": sfx_claw_pop_safe,
    "sfx_moon_slap": sfx_moon_slap,
    "sfx_fart": sfx_fart,
    "sfx_frog_croak": sfx_frog_croak,
    "sfx_frog_splat": sfx_frog_splat,
    "sfx_hawk_screech": sfx_hawk_screech,
    "sfx_reindeer_bonk": sfx_reindeer_bonk,
}


def synthesize_all_sfx() -> None:
    for key, fn in SFX_BUILDERS.items():
        samples = fn()
        cleaned = trim_and_normalize(
            samples,
            SAMPLE_RATE,
            silence_thresh=0.002,
            pad_ms=10.0,
            fade_ms=6.0,
            target_peak=0.86,
        )
        write_wav_mono(SOUNDS_DIR / f"{key}.wav", cleaned, SAMPLE_RATE)


# ---------------------------------------------------------------------------
# QA Verification & Bundle Generation
# ---------------------------------------------------------------------------

def expected_keys() -> List[str]:
    keys = [k for k, _, _, _ in DIALOGUE_LINES]
    keys += [k for k, _, _ in LYRIA_TRACKS]
    keys += list(SFX_BUILDERS.keys())
    return keys


def verify_and_bundle() -> None:
    keys = expected_keys()
    assert len(keys) == 36, f"Expected 36 keys, got {len(keys)}"

    bundle: Dict[str, str] = {}
    print("\n=== AUDIO QA MANIFEST (36 CLIPS) ===")
    print(f"{'Key':<24} {'Fmt':<5} {'SR':<6} {'Ch':<3} {'Dur(s)':<8} {'RMS':<7} {'Bytes':<8}")
    print("-" * 68)

    for key in keys:
        wav_path = SOUNDS_DIR / f"{key}.wav"
        if not wav_path.exists():
            raise FileNotFoundError(f"Missing audio file: {wav_path}")
        raw = wav_path.read_bytes()
        if len(raw) < 512 or raw[:4] != b"RIFF":
            raise ValueError(f"Invalid WAV header or empty file: {wav_path}")
        sr, nch, dur, rms = wav_stats(wav_path)
        if rms <= 0.005 or dur <= 0.03:
            raise ValueError(f"QA failed for {key}: dur={dur:.3f}s rms={rms:.4f}")
        print(f"{key:<24} {'WAV':<5} {sr:<6} {nch:<3} {dur:<8.3f} {rms:<7.4f} {len(raw):<8}")
        b64 = base64.b64encode(raw).decode("ascii")
        bundle[key] = f"data:audio/wav;base64,{b64}"

    js_lines = [
        "// Auto-generated by tools/build_audio.py — 36 Elf Bowling audio clips",
        "window.ELF_BOWL_SOUNDS = " + json.dumps(bundle, indent=2) + ";",
        "",
    ]
    BUNDLE_PATH.write_text("\n".join(js_lines))
    mb = BUNDLE_PATH.stat().st_size / (1024 * 1024)
    print(f"\nBundled {len(bundle)} sounds into {BUNDLE_PATH} ({mb:.2f} MB)")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sfx-only", action="store_true", help="Rebuild only procedural SFX + bundle")
    parser.add_argument("--force-tts", action="store_true", help="Regenerate cached TTS WAVs")
    parser.add_argument("--force-lyria", action="store_true", help="Regenerate cached Lyria tracks")
    args = parser.parse_args()

    if not args.sfx_only:
        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if not api_key:
            raise SystemExit("GEMINI_API_KEY environment variable is required unless --sfx-only is set.")
        voice_ids = ensure_voices(api_key)
        synthesize_tts_lines(api_key, voice_ids, force=args.force_tts)
        generate_lyria_tracks(api_key, force=args.force_lyria)

    synthesize_all_sfx()
    verify_and_bundle()


if __name__ == "__main__":
    main()
