#!/usr/bin/env python3
"""
Canopy Launch Film — 48 kHz 24-bit Stereo Score & Studio Foley Builder
----------------------------------------------------------------------
Generates an original, 100% copyright-clean 120.0 BPM upbeat Google-Apps-Ad style
electronic marimba + warm Rhodes + tight pop groove soundtrack (40.000s, 48 kHz stereo),
layers frame-accurate licensed studio WAV foley (via $NEOMYTH_SFX_ROOT),
and masters strictly to NeoMyth.ai House Rules:
  - Integrated Loudness: -16.0 LUFS
  - True Peak Ceiling:   <= -1.0 dBTP (brickwall alimiter at -1.2 dBTP)
  - Format:              48 kHz, 24-bit Stereo WAV (pcm_s24le)
"""

import json
import math
import os
import re
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np

SR = 48000
DURATION = 40.0
N_SAMPLES = int(SR * DURATION)
BPM = 120.0
BEAT = 60.0 / BPM        # 0.500s
STEP16 = BEAT / 4.0      # 0.125s
BAR = BEAT * 4.0         # 2.000s

PROMO_DIR = Path(__file__).resolve().parent
RAW_WAV = PROMO_DIR / "audio_raw.wav"
MASTER_WAV = PROMO_DIR / "audio_master.wav"

SFX_ROOT = Path(os.environ.get("NEOMYTH_SFX_ROOT", str(PROMO_DIR / "sfx_library")))
SFX_BASE_1 = SFX_ROOT / "1000+UR.FASTEDITOR SFX/1000+UR.FASTEDITOR SFX/450 cinematic sound effects"
SFX_BASE_2 = SFX_ROOT / "AVA - Free Whoosh SFX pack"


def fft_filter(sig: np.ndarray, low_hz: float | None = None, high_hz: float | None = None, order: int = 4) -> np.ndarray:
    """Zero-dependency smooth Butterworth-magnitude frequency-domain filter using pure NumPy FFT."""
    n = len(sig)
    if n == 0:
        return sig
    freqs = np.fft.rfftfreq(n, d=1.0 / SR)
    mask = np.ones_like(freqs)
    if low_hz is not None and low_hz > 0:
        # Smooth high-pass roll-off below low_hz
        safe_f = np.maximum(freqs, 1e-6)
        mask *= 1.0 / np.sqrt(1.0 + (low_hz / safe_f) ** (2 * order))
        mask[0] = 0.0
    if high_hz is not None and high_hz > 0:
        # Smooth low-pass roll-off above high_hz
        mask *= 1.0 / np.sqrt(1.0 + (freqs / high_hz) ** (2 * order))
    spec = np.fft.rfft(sig)
    return np.fft.irfft(spec * mask, n=n)


def fft_convolve_1d(x: np.ndarray, h: np.ndarray) -> np.ndarray:
    """Fast 1D linear convolution via pure NumPy rfft."""
    n_out = len(x) + len(h) - 1
    n_fft = 1 << (n_out - 1).bit_length()
    y = np.fft.irfft(np.fft.rfft(x, n_fft) * np.fft.rfft(h, n_fft), n_fft)
    return y[: len(x)]


def midi_to_hz(m: float) -> float:
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


def add_stereo(mix: np.ndarray, clip: np.ndarray, t_sec: float, gain_db: float = 0.0, pan: float = 0.0):
    """Mix a stereo (N,2) or mono (N,) clip into `mix` at timestamp `t_sec`."""
    idx = int(round(t_sec * SR))
    if idx >= N_SAMPLES:
        return
    if clip.ndim == 1:
        clip = np.column_stack([clip, clip])
    gain = 10.0 ** (gain_db / 20.0)
    # Equal-power pan (-1.0 left .. +1.0 right)
    angle = (np.clip(pan, -1.0, 1.0) + 1.0) * (math.pi / 4.0)
    l_gain = gain * math.cos(angle) * math.sqrt(2.0)
    r_gain = gain * math.sin(angle) * math.sqrt(2.0)

    start_clip = 0
    if idx < 0:
        start_clip = -idx
        idx = 0
    avail = min(len(clip) - start_clip, N_SAMPLES - idx)
    if avail <= 0:
        return
    seg = clip[start_clip : start_clip + avail]
    mix[idx : idx + avail, 0] += seg[:, 0] * l_gain
    mix[idx : idx + avail, 1] += seg[:, 1] * r_gain


# ---------------------------------------------------------------------------
# 1. STUDIO INSTRUMENT SYNTHESIS (48 kHz Warm Organic-Electronic Pop)
# ---------------------------------------------------------------------------

def synth_marimba_note(midi_note: float, dur: float = 0.42, vel: float = 1.0) -> np.ndarray:
    """Warm wooden/glass Google-commercial marimba/kalimba pluck with stereo Haas richness."""
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    f0 = midi_to_hz(midi_note)

    # Mallet strike transient (bandpassed soft wood click)
    rng = np.random.default_rng(int(midi_note * 131))
    strike = rng.standard_normal(n) * np.exp(-t * 140.0)
    strike = fft_filter(strike, low_hz=600.0, high_hz=4200.0, order=2) * 0.22

    # Marimba bar modes: fundamental + octave (2x) + classic marimba 4x harmonic
    attack = 1.0 - np.exp(-t * 420.0)
    body = (
        0.78 * np.sin(2 * np.pi * f0 * t) * np.exp(-t * 7.2)
        + 0.24 * np.sin(2 * np.pi * (2.0 * f0) * t) * np.exp(-t * 14.0)
        + 0.14 * np.sin(2 * np.pi * (3.98 * f0) * t) * np.exp(-t * 32.0)
    ) * attack

    mono = (body + strike) * vel
    # Gentle tail fade
    fade_n = min(512, n // 4)
    mono[-fade_n:] *= np.linspace(1.0, 0.0, fade_n)

    # Subtle 5ms Haas micro-widening on harmonic layer
    delay = int(0.0045 * SR)
    right = np.zeros_like(mono)
    right[delay:] = mono[:-delay] * 0.96
    left = mono
    return np.column_stack([left, right])


def synth_crystal_bell(midi_note: float, dur: float = 1.6, vel: float = 1.0) -> np.ndarray:
    """Sparkling crystal mnemonic chime for hero reveals and end-slate."""
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    f0 = midi_to_hz(midi_note)
    attack = 1.0 - np.exp(-t * 360.0)
    sig = (
        0.68 * np.sin(2 * np.pi * f0 * t) * np.exp(-t * 2.8)
        + 0.25 * np.sin(2 * np.pi * (2.0 * f0 + 0.8) * t) * np.exp(-t * 4.8)
        + 0.12 * np.sin(2 * np.pi * (3.0 * f0 - 1.1) * t) * np.exp(-t * 8.5)
        + 0.07 * np.sin(2 * np.pi * (5.4 * f0) * t) * np.exp(-t * 18.0)
    ) * attack * vel
    fade_n = min(1200, n // 4)
    sig[-fade_n:] *= np.linspace(1.0, 0.0, fade_n)
    return np.column_stack([sig, np.roll(sig, 140) * 0.98])


def synth_rhodes_chord(midi_notes: list[int], dur: float = 2.0, vel: float = 1.0) -> np.ndarray:
    """Warm stereo Neo-Soul / Fender Rhodes electric piano chord with chorus detune."""
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)

    env = (1.0 - np.exp(-t * 95.0)) * np.exp(-t * 1.15)
    tine_env = (1.0 - np.exp(-t * 350.0)) * np.exp(-t * 11.0)

    for idx, m in enumerate(midi_notes):
        f_l = midi_to_hz(m - 0.025)
        f_r = midi_to_hz(m + 0.025)
        voice_gain = 1.0 / math.sqrt(len(midi_notes))
        left += voice_gain * (
            0.75 * np.sin(2 * np.pi * f_l * t) * env
            + 0.18 * np.sin(2 * np.pi * 2.0 * f_l * t) * env * 0.7
            + 0.08 * np.sin(2 * np.pi * 4.0 * f_l * t) * tine_env
        )
        right += voice_gain * (
            0.75 * np.sin(2 * np.pi * f_r * t) * env
            + 0.18 * np.sin(2 * np.pi * 2.0 * f_r * t) * env * 0.7
            + 0.08 * np.sin(2 * np.pi * 4.0 * f_r * t) * tine_env
        )

    # Warm lowpass filter at 2.8 kHz
    left = fft_filter(left, high_hz=2800.0, order=2) * vel
    right = fft_filter(right, high_hz=2800.0, order=2) * vel

    fade_n = min(1800, n // 4)
    fade = np.linspace(1.0, 0.0, fade_n)
    left[-fade_n:] *= fade
    right[-fade_n:] *= fade
    return np.column_stack([left, right])


def synth_bass_note(midi_note: int, dur: float = 0.45, vel: float = 1.0) -> np.ndarray:
    """Warm punchy sub/synth pop bass note."""
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    f0 = midi_to_hz(midi_note)
    # Saw + sub sine filtered with fast filter envelope
    sub = np.sin(2 * np.pi * f0 * t) * 0.78
    harm = (
        0.32 * np.sin(2 * np.pi * 2.0 * f0 * t) * np.exp(-t * 5.0)
        + 0.14 * np.sin(2 * np.pi * 3.0 * f0 * t) * np.exp(-t * 9.0)
    )
    env = (1.0 - np.exp(-t * 180.0)) * np.exp(-t * 3.2)
    sig = np.tanh((sub + harm) * 1.35) * env * vel
    fade_n = min(600, n // 4)
    sig[-fade_n:] *= np.linspace(1.0, 0.0, fade_n)
    return sig


def synth_kick(vel: float = 1.0) -> np.ndarray:
    """Tight, warm commercial pop kick drum."""
    dur = 0.28
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    # Pitch sweeps 150 Hz -> 49 Hz rapidly
    f_inst = 49.0 + 115.0 * np.exp(-t * 48.0)
    phase = 2.0 * np.pi * np.cumsum(f_inst) / SR
    body = np.sin(phase) * np.exp(-t * 11.5)
    click = np.sin(2 * np.pi * 1650.0 * t) * np.exp(-t * 210.0) * 0.16
    kick = np.tanh((body + click) * 1.45) * vel
    return kick


def synth_clap_snap(vel: float = 1.0) -> np.ndarray:
    """Crisp organic finger-snap + soft studio handclap for beats 2 & 4."""
    dur = 0.18
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(2026)

    # Multi-burst handclap (3 micro-transients over 18ms)
    env = (
        0.55 * np.exp(-np.maximum(0, t - 0.000) * 140.0) * (t >= 0.000)
        + 0.65 * np.exp(-np.maximum(0, t - 0.008) * 130.0) * (t >= 0.008)
        + 0.90 * np.exp(-np.maximum(0, t - 0.016) * 52.0) * (t >= 0.016)
    )
    noise_l = rng.standard_normal(n) * env
    noise_r = rng.standard_normal(n) * env
    clap_l = fft_filter(noise_l, low_hz=950.0, high_hz=5400.0, order=2)
    clap_r = fft_filter(noise_r, low_hz=950.0, high_hz=5400.0, order=2)

    # Woody resonant snap pop (~2.1 kHz -> 1.3 kHz)
    f_snap = 1250.0 + 950.0 * np.exp(-t * 180.0)
    snap = np.sin(2 * np.pi * np.cumsum(f_snap) / SR) * np.exp(-t * 115.0) * 0.42

    return np.column_stack([(clap_l * 0.55 + snap) * vel, (clap_r * 0.55 + snap) * vel])


def synth_shaker(vel: float = 1.0, open_hat: bool = False) -> np.ndarray:
    """Silky 16th-note studio shaker / brushed hi-hat."""
    dur = 0.14 if open_hat else 0.065
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(99 if open_hat else 42)
    decay = 28.0 if open_hat else 82.0
    env = (1.0 - np.exp(-t * 480.0)) * np.exp(-t * decay)
    raw_l = rng.standard_normal(n) * env
    raw_r = rng.standard_normal(n) * env
    return np.column_stack([
        fft_filter(raw_l, low_hz=5200.0, high_hz=13500.0, order=2) * vel * 0.28,
        fft_filter(raw_r, low_hz=5200.0, high_hz=13500.0, order=2) * vel * 0.28,
    ])


def apply_velvet_reverb(stereo: np.ndarray, wet: float = 0.20, rt60: float = 1.15) -> np.ndarray:
    """Fast FFT stereo plate reverb for lush studio polish."""
    ir_len = int(SR * rt60)
    t = np.arange(ir_len, dtype=np.float64) / SR
    rng = np.random.default_rng(777)
    decay = np.exp(-t * (6.9 / rt60))
    # Pre-delay 18ms so transients stay razor sharp
    predelay = int(0.018 * SR)
    ir_l = rng.standard_normal(ir_len) * decay
    ir_r = rng.standard_normal(ir_len) * decay
    ir_l[:predelay] = 0.0
    ir_r[:predelay] = 0.0
    ir_l = fft_filter(ir_l, low_hz=280.0, high_hz=6500.0, order=2)
    ir_r = fft_filter(ir_r, low_hz=280.0, high_hz=6500.0, order=2)
    norm = max(np.sqrt(np.sum(ir_l ** 2)), 1e-6)
    ir_l /= norm
    ir_r /= norm

    wet_l = fft_convolve_1d(stereo[:, 0], ir_l)
    wet_r = fft_convolve_1d(stereo[:, 1], ir_r)
    return stereo * (1.0 - wet * 0.35) + np.column_stack([wet_l, wet_r]) * wet


# ---------------------------------------------------------------------------
# 2. LOAD & TRIM LICENSED STUDIO WAV FOLEY
# ---------------------------------------------------------------------------

_WAV_CACHE: dict[str, np.ndarray] = {}


def load_sfx(path: Path, max_dur: float | None = None, trim_silence: bool = True) -> np.ndarray:
    """Decode any WAV/audio file via ffmpeg to 48 kHz float64 stereo and trim leading dead air."""
    key = f"{path}|{max_dur}|{trim_silence}"
    if key in _WAV_CACHE:
        return _WAV_CACHE[key]

    if not path.exists():
        raise FileNotFoundError(f"Missing studio SFX file (set NEOMYTH_SFX_ROOT): {path}")

    cmd = [
        "ffmpeg", "-v", "error", "-i", str(path),
        "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "2", "-ar", str(SR), "pipe:1",
    ]
    raw = subprocess.check_output(cmd)
    data = np.frombuffer(raw, dtype=np.float32).astype(np.float64).reshape(-1, 2)

    if trim_silence and len(data) > 0:
        env = np.max(np.abs(data), axis=1)
        peak = float(np.max(env))
        if peak > 1e-5:
            thresh = peak * 0.035
            nz = np.flatnonzero(env >= thresh)
            if len(nz) > 0:
                # Keep 3ms pre-roll before transient
                start = max(0, int(nz[0]) - int(0.003 * SR))
                data = data[start:]

    if max_dur is not None:
        max_n = int(max_dur * SR)
        if len(data) > max_n:
            data = data[:max_n].copy()
            fade_n = min(int(0.04 * SR), max_n // 3)
            fade = np.linspace(1.0, 0.0, fade_n)[:, None]
            data[-fade_n:] *= fade

    # Peak-normalize cached clip to 0 dBFS so per-cue `gain_db` is 100% predictable
    pk = float(np.max(np.abs(data))) if len(data) else 1.0
    if pk > 1e-6:
        data = data / pk

    _WAV_CACHE[key] = data
    return data


# ---------------------------------------------------------------------------
# 3. COMPOSE THE 40.0s SCORE + FOLEY MIX
# ---------------------------------------------------------------------------

def build_full_mix() -> np.ndarray:
    melodic_bus = np.zeros((N_SAMPLES, 2), dtype=np.float64)
    drum_bus = np.zeros((N_SAMPLES, 2), dtype=np.float64)
    bass_bus = np.zeros((N_SAMPLES, 2), dtype=np.float64)
    sfx_bus = np.zeros((N_SAMPLES, 2), dtype=np.float64)

    # 4-Bar Uplifting Google-Commercial Chord Progression (2.0s per bar = 8.0s cycle)
    # Bar 0: Cmaj9 (C3 G3 B3 D4 E4) | Bar 1: Am11 (A2 E3 G3 B3 C4 D4)
    # Bar 2: Fmaj9 (F2 C3 E3 G3 A3) | Bar 3: G13  (G2 D3 F3 A3 B3 E4)
    prog_chords = [
        [48, 55, 59, 62, 64],
        [45, 52, 55, 59, 60, 62],
        [41, 48, 52, 55, 57, 60],
        [43, 50, 53, 57, 59, 64],
    ]
    prog_bass = [36, 33, 29, 31]  # C2, A1, F1, G1

    # Sparkling 16th-note melodic marimba hook patterns per chord (8 eighth/16th syncopated slots per bar)
    # Slot offsets in beats within a 4-beat bar: [0.0, 0.5, 0.75, 1.5, 2.0, 2.5, 3.0, 3.5]
    arp_offsets = [0.0, 0.5, 0.75, 1.5, 2.0, 2.5, 3.0, 3.5]
    arp_notes = [
        [72, 76, 79, 83, 79, 76, 84, 79],  # Cmaj9 sparkle
        [69, 72, 76, 79, 81, 76, 79, 74],  # Am11 bounce
        [69, 72, 76, 79, 81, 84, 79, 76],  # Fmaj9 lift
        [71, 74, 79, 81, 83, 86, 83, 79],  # G13 turnaround
    ]

    kick_clip = synth_kick(1.0)
    clap_clip = synth_clap_snap(1.0)
    shaker_acc = synth_shaker(1.0, open_hat=False)
    shaker_soft = synth_shaker(0.52, open_hat=False)
    shaker_open = synth_shaker(0.75, open_hat=True)

    kick_times: list[float] = []

    # Bars 0..19 (t = 0.00s .. 40.00s)
    for bar_idx in range(20):
        t_bar = bar_idx * BAR
        c_idx = bar_idx % 4

        # Stop regular loop at 35.50s (Bar 17.75) for clean Finale resolution!
        if t_bar >= 36.0:
            break

        # Section energy sculpting
        is_intro = (bar_idx == 0)                   # 0.0 - 2.0s: light intro hook
        is_typing_pocket = (12.0 <= t_bar < 14.0)   # 12.0 - 14.0s: pocket under typing SFX
        is_chorus = (11 <= bar_idx <= 15)           # 22.0 - 32.0s: 5 Design Themes chorus
        is_pre_finale = (bar_idx == 17)             # 34.0 - 35.5s: trim at 35.5s

        chord_dur = 1.50 if is_pre_finale else 2.02
        chord_vel = 0.58 if is_intro else (0.68 if is_typing_pocket else 0.85)
        chord_clip = synth_rhodes_chord(prog_chords[c_idx], dur=chord_dur, vel=chord_vel)
        add_stereo(melodic_bus, chord_clip, t_bar, gain_db=-4.5)

        # Marimba hook
        for n_i, beat_off in enumerate(arp_offsets):
            t_note = t_bar + beat_off * BEAT
            if t_note >= 35.45:
                continue
            if is_intro and n_i % 2 == 1:
                continue  # sparser plucked kalimba feel in 0..2s
            note_midi = arp_notes[c_idx][n_i]
            vel = 0.62 if is_intro else (0.64 if is_typing_pocket else (0.95 if n_i in (0, 3, 6) else 0.76))
            pan = -0.24 if (n_i % 2 == 0) else 0.24
            m_clip = synth_marimba_note(note_midi, dur=0.40, vel=vel)
            add_stereo(melodic_bus, m_clip, t_note, gain_db=-3.0, pan=pan)

            # High crystal octave double during Scene 5 Design Showcase chorus!
            if is_chorus and n_i in (0, 3, 6):
                bell_layer = synth_marimba_note(note_midi + 12, dur=0.32, vel=0.42)
                add_stereo(melodic_bus, bell_layer, t_note, gain_db=-7.5, pan=-pan)

        # Bass + Drums (enter on Bar 1 = 2.00s when "Meet Canopy." drops!)
        if bar_idx >= 1:
            # Syncopated pop bass pattern in beats: 0.0, 1.5, 2.0, 3.25
            bass_pattern = [(0.0, 0.65, 0), (1.5, 0.24, 0), (2.0, 0.55, 0), (3.5, 0.24, 12)]
            for b_off, b_dur, oct_shift in bass_pattern:
                t_b = t_bar + b_off * BEAT
                if t_b >= 35.40:
                    continue
                b_clip = synth_bass_note(prog_bass[c_idx] + oct_shift, dur=b_dur, vel=0.88)
                add_stereo(bass_bus, b_clip, t_b, gain_db=-3.2)

            # Kick drum on beats 0.0, 1.75 (light ghost), 2.0, 2.75 (bounce)
            k_pattern = [(0.0, 1.0), (2.0, 0.96), (2.75, 0.72)]
            if bar_idx >= 2 and not is_typing_pocket:
                k_pattern.append((1.5, 0.55))
            for k_off, k_vel in k_pattern:
                t_k = t_bar + k_off * BEAT
                if t_k >= 35.45:
                    continue
                add_stereo(drum_bus, kick_clip * k_vel, t_k, gain_db=-1.8)
                kick_times.append(t_k)

            # Crisp finger-snap / handclap on Beats 2 & 4 (offsets 1.0 & 3.0)
            for c_off in (1.0, 3.0):
                t_c = t_bar + c_off * BEAT
                if t_c >= 35.45:
                    continue
                c_gain = -4.2 if is_typing_pocket else -2.2
                add_stereo(drum_bus, clap_clip, t_c, gain_db=c_gain)

            # Silky 16th-note shaker groove (entering fully at Scene 2 = 5.00s)
            if t_bar >= 4.0:
                for s16 in range(16):
                    t_s = t_bar + s16 * STEP16
                    if t_s < 5.00 or t_s >= 35.45:
                        continue
                    if s16 in (6, 14) and is_chorus:
                        add_stereo(drum_bus, shaker_open, t_s, gain_db=-5.0, pan=0.15)
                    elif s16 % 4 == 0:
                        add_stereo(drum_bus, shaker_acc, t_s, gain_db=-5.5, pan=-0.12)
                    elif s16 % 2 == 0:
                        add_stereo(drum_bus, shaker_soft, t_s, gain_db=-6.0, pan=0.12)
                    else:
                        add_stereo(drum_bus, shaker_soft * 0.72, t_s, gain_db=-7.5, pan=-0.08)

    # -----------------------------------------------------------------------
    # FINALE RESOLUTION & 4-NOTE GOOGLE-STYLE CRYSTAL MNEMONIC (35.50s - 40.00s)
    # -----------------------------------------------------------------------
    # Warm sustained Cmaj9 finale chord + gentle sub root at 35.50s
    finale_chord = synth_rhodes_chord([48, 55, 59, 62, 64, 67], dur=4.2, vel=0.95)
    add_stereo(melodic_bus, finale_chord, 35.50, gain_db=-3.2)
    add_stereo(bass_bus, synth_bass_note(36, dur=2.6, vel=0.82), 35.50, gain_db=-4.0)
    add_stereo(drum_bus, kick_clip * 0.9, 35.50, gain_db=-2.5)
    kick_times.append(35.50)

    # Signature 4-Note Uplifting Crystal Mnemonic: G5 -> A5 -> C6 -> E6
    mnemonic = [
        (35.55, 79, 0.95, -0.20),
        (35.80, 81, 0.95,  0.20),
        (36.05, 84, 1.00, -0.15),
        (36.35, 88, 1.12,  0.10),
    ]
    for t_m, note_m, vel_m, pan_m in mnemonic:
        add_stereo(melodic_bus, synth_crystal_bell(note_m, dur=2.2, vel=vel_m), t_m, gain_db=-4.0, pan=pan_m)
        add_stereo(melodic_bus, synth_marimba_note(note_m, dur=0.5, vel=vel_m * 0.8), t_m, gain_db=-4.5, pan=-pan_m)

    # Apply lush studio plate reverb to melodic bus
    melodic_bus = apply_velvet_reverb(melodic_bus, wet=0.24, rt60=1.25)

    # Sidechain pump on bass + melodic bus under every kick hit (-3.5 dB fast duck)
    sc_env = np.ones(N_SAMPLES, dtype=np.float64)
    duck_len = int(0.16 * SR)
    t_duck = np.arange(duck_len, dtype=np.float64) / SR
    duck_curve = 1.0 - 0.36 * np.exp(-t_duck * 24.0) * (1.0 - np.exp(-t_duck * 280.0))
    for tk in kick_times:
        i0 = int(round(tk * SR))
        if 0 <= i0 < N_SAMPLES:
            n_av = min(duck_len, N_SAMPLES - i0)
            sc_env[i0 : i0 + n_av] = np.minimum(sc_env[i0 : i0 + n_av], duck_curve[:n_av])

    bass_bus *= sc_env[:, None]
    melodic_bus *= (0.35 + 0.65 * sc_env)[:, None]

    # -----------------------------------------------------------------------
    # 4. LAYER LICENSED STUDIO WAV FOLEY AT EXACT GSAP TIMESTAMPS
    # -----------------------------------------------------------------------
    click1 = load_sfx(SFX_BASE_1 / "Clicks/Click_01.wav", max_dur=0.25)
    click2 = load_sfx(SFX_BASE_1 / "Clicks/Click_02.wav", max_dur=0.25)
    click3 = load_sfx(SFX_BASE_1 / "Clicks/Click_03.wav", max_dur=0.25)
    click4 = load_sfx(SFX_BASE_1 / "Clicks/Click_04.wav", max_dur=0.25)
    click5 = load_sfx(SFX_BASE_1 / "Clicks/Click_05.wav", max_dur=0.25)

    btn1 = load_sfx(SFX_BASE_1 / "Buttons/Button_01.wav", max_dur=0.30)
    btn2 = load_sfx(SFX_BASE_1 / "Buttons/Button_02.wav", max_dur=0.30)
    btn3 = load_sfx(SFX_BASE_1 / "Buttons/Button_03.wav", max_dur=0.30)

    hud1 = load_sfx(SFX_BASE_1 / "Digital HUD Interface Sounds/HUD Screen - 01.wav", max_dur=0.55)
    hud2 = load_sfx(SFX_BASE_1 / "Digital HUD Interface Sounds/HUD Screen - 02.wav", max_dur=0.55)
    typing = load_sfx(SFX_BASE_1 / "Digital HUD Interface Sounds/Digital Type Text.wav", max_dur=1.18)
    notif = load_sfx(SFX_BASE_1 / "Digital HUD Interface Sounds/Notification.wav", max_dur=0.90)
    right_bell = load_sfx(SFX_BASE_1 / "Digital HUD Interface Sounds/Right (bells).wav", max_dur=1.10)
    sel1 = load_sfx(SFX_BASE_1 / "Digital HUD Interface Sounds/Select - 01.wav", max_dur=0.35)
    sel2 = load_sfx(SFX_BASE_1 / "Digital HUD Interface Sounds/Select - 02.wav", max_dur=0.35)
    sel3 = load_sfx(SFX_BASE_1 / "Digital HUD Interface Sounds/Select - 03.wav", max_dur=0.35)

    bell2 = load_sfx(SFX_BASE_1 / "Bells/Bells 02.wav", max_dur=1.80)
    riser = load_sfx(SFX_BASE_1 / "Swishes/Reverse riser 01.wav", max_dur=0.95, trim_silence=False)
    fast_swish = load_sfx(SFX_BASE_1 / "Swishes/Fast swish.wav", max_dur=0.55)
    high_swish = load_sfx(SFX_BASE_1 / "Swishes/High fast swoosh.wav", max_dur=0.45)
    future_swish = load_sfx(SFX_BASE_1 / "Swishes/Future swoosh.wav", max_dur=0.60)
    gold_swish = load_sfx(SFX_BASE_1 / "Swishes/Golden swoosh.wav", max_dur=0.80)
    sub_low = load_sfx(SFX_BASE_1 / "Subdrop Low/SD_Low_01.wav", max_dur=0.95)

    whoosh1 = load_sfx(SFX_BASE_2 / "ESE - FIGHT PACK - WHOOSH - Clean 01.wav", max_dur=0.60)
    whoosh2 = load_sfx(SFX_BASE_2 / "ESE - FIGHT PACK - WHOOSH - Clean 02.wav", max_dur=0.55)
    whoosh3 = load_sfx(SFX_BASE_2 / "ESE - FIGHT PACK - WHOOSH - Clean 03.wav", max_dur=0.60)

    # Scene 1 cues (0.00s - 5.00s)
    add_stereo(sfx_bus, riser, 0.80, gain_db=-12.5)
    add_stereo(sfx_bus, click1, 1.65, gain_db=-5.5)
    add_stereo(sfx_bus, whoosh1, 1.70, gain_db=-7.5)
    add_stereo(sfx_bus, sub_low, 1.70, gain_db=-13.5)
    add_stereo(sfx_bus, bell2, 2.00, gain_db=-9.5)
    add_stereo(sfx_bus, gold_swish, 1.98, gain_db=-10.0)
    add_stereo(sfx_bus, btn3, 2.75, gain_db=-7.5, pan=-0.28)
    add_stereo(sfx_bus, btn3, 3.00, gain_db=-7.5, pan=0.00)
    add_stereo(sfx_bus, btn3, 3.25, gain_db=-7.5, pan=0.28)

    # Scene 2 cues: Spatial Canvas & 90° Metro Wires (5.00s - 11.50s)
    add_stereo(sfx_bus, fast_swish, 4.88, gain_db=-9.0)
    add_stereo(sfx_bus, hud1, 5.12, gain_db=-10.0, pan=-0.25)

    add_stereo(sfx_bus, click2, 6.00, gain_db=-5.5, pan=-0.22)
    add_stereo(sfx_bus, high_swish, 6.05, gain_db=-10.5, pan=-0.05)
    add_stereo(sfx_bus, sel1, 6.20, gain_db=-8.0, pan=0.05)

    add_stereo(sfx_bus, click4, 7.25, gain_db=-5.5, pan=-0.22)
    add_stereo(sfx_bus, high_swish, 7.30, gain_db=-10.5, pan=-0.05)
    add_stereo(sfx_bus, sel2, 7.46, gain_db=-8.0, pan=0.05)

    add_stereo(sfx_bus, click1, 8.50, gain_db=-5.5, pan=0.08)
    add_stereo(sfx_bus, future_swish, 8.55, gain_db=-10.5, pan=0.22)
    add_stereo(sfx_bus, sel3, 8.70, gain_db=-8.0, pan=0.30)

    add_stereo(sfx_bus, btn1, 9.25, gain_db=-6.5, pan=0.28)
    add_stereo(sfx_bus, notif, 9.27, gain_db=-10.5, pan=0.28)

    # Scene 3 cues: Offline Vault & Cmd+K Typing (11.50s - 17.50s)
    add_stereo(sfx_bus, whoosh3, 11.38, gain_db=-8.5)
    add_stereo(sfx_bus, hud2, 12.15, gain_db=-10.5, pan=-0.28)
    add_stereo(sfx_bus, typing, 12.52, gain_db=-6.5, pan=0.10)
    add_stereo(sfx_bus, right_bell, 13.70, gain_db=-7.5, pan=0.18)
    for r_i, t_r in enumerate([13.75, 13.90, 14.05, 14.20]):
        add_stereo(sfx_bus, click3, t_r, gain_db=-9.0 - r_i * 0.6, pan=0.12)

    # Scene 4 cues: 3 Bento Superpower Cards (17.50s - 22.50s)
    add_stereo(sfx_bus, fast_swish, 17.38, gain_db=-9.0)
    add_stereo(sfx_bus, btn2, 17.75, gain_db=-6.5, pan=-0.32)
    add_stereo(sfx_bus, sel1, 17.77, gain_db=-9.5, pan=-0.32)
    add_stereo(sfx_bus, btn2, 18.25, gain_db=-6.5, pan=0.00)
    add_stereo(sfx_bus, sel2, 18.27, gain_db=-9.5, pan=0.00)
    add_stereo(sfx_bus, btn2, 18.75, gain_db=-6.5, pan=0.32)
    add_stereo(sfx_bus, sel3, 18.77, gain_db=-9.5, pan=0.32)

    # Scene 5 cues: 5 Design Languages x Dark & Light (22.50s - 30.50s)
    add_stereo(sfx_bus, gold_swish, 22.40, gain_db=-9.0)
    for t_theme in (24.50, 26.50, 28.50):
        add_stereo(sfx_bus, whoosh2, t_theme - 0.04, gain_db=-9.5)
        add_stereo(sfx_bus, click5, t_theme, gain_db=-7.5)

    # Scene 6 cues: Native Swift & 1-Click OTA Update (30.50s - 35.50s)
    add_stereo(sfx_bus, future_swish, 30.38, gain_db=-9.0)
    add_stereo(sfx_bus, sel1, 30.65, gain_db=-9.0, pan=-0.25)
    add_stereo(sfx_bus, sel2, 30.85, gain_db=-9.0, pan=-0.25)
    add_stereo(sfx_bus, sel3, 31.05, gain_db=-9.0, pan=-0.25)
    add_stereo(sfx_bus, notif, 31.25, gain_db=-8.5, pan=0.25)
    add_stereo(sfx_bus, click1, 32.75, gain_db=-5.0, pan=0.25)
    add_stereo(sfx_bus, btn1, 32.76, gain_db=-6.0, pan=0.25)
    add_stereo(sfx_bus, riser, 33.05, gain_db=-13.5, pan=0.20)
    add_stereo(sfx_bus, right_bell, 34.00, gain_db=-6.8, pan=0.20)

    # Scene 7 cues: Finale & NeoMyth.ai End Slate (35.50s - 40.00s)
    add_stereo(sfx_bus, gold_swish, 35.40, gain_db=-9.0)
    add_stereo(sfx_bus, bell2, 35.55, gain_db=-9.0)
    add_stereo(sfx_bus, btn3, 36.12, gain_db=-8.5)
    add_stereo(sfx_bus, sel1, 36.50, gain_db=-9.5)

    # Combine 3 buses with subtle SFX ducking of music (-1.5 dB) on big transitions
    music_mix = melodic_bus + drum_bus + bass_bus
    full = music_mix + sfx_bus

    # Clean 15ms fade-in and smooth 1.1s fade-out to exact silence at 40.000s
    fi = int(0.015 * SR)
    fo = int(1.10 * SR)
    full[:fi] *= np.linspace(0.0, 1.0, fi)[:, None]
    full[-fo:] *= (np.linspace(1.0, 0.0, fo) ** 1.6)[:, None]

    # Normalize pre-master headroom to -3.0 dBFS before two-pass EBU R128 mastering
    peak = float(np.max(np.abs(full)))
    if peak > 1e-6:
        full = full * (0.7079 / peak)
    return full


def write_wav_24bit(path: Path, stereo: np.ndarray):
    clipped = np.clip(stereo, -0.999999, 0.999999)
    ints = np.round(clipped * 8388607.0).astype(np.int32)
    # Pack little-endian 24-bit signed PCM
    b0 = (ints & 0xFF).astype(np.uint8)
    b1 = ((ints >> 8) & 0xFF).astype(np.uint8)
    b2 = ((ints >> 16) & 0xFF).astype(np.uint8)
    packed = np.stack([b0, b1, b2], axis=-1).tobytes()
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(3)
        wf.setframerate(SR)
        wf.writeframes(packed)


def master_to_house_lufs(raw_wav: Path, master_wav: Path):
    """
    Two-pass EBU R128 loudness normalization + brickwall -1.2 dBTP limiter
    targeting NeoMyth House Default: -16.0 LUFS integrated / <= -1.0 dBTP true peak.
    """
    pass1_cmd = [
        "ffmpeg", "-hide_banner", "-i", str(raw_wav),
        "-af", "loudnorm=I=-16.0:TP=-1.2:LRA=9.0:print_format=json",
        "-f", "null", "-",
    ]
    res1 = subprocess.run(pass1_cmd, capture_output=True, text=True, check=True)
    m = re.search(r"\{\s*\"input_i\".*?\}", res1.stderr, flags=re.S)
    if not m:
        raise RuntimeError(f"Could not parse loudnorm JSON:\n{res1.stderr}")
    stats = json.loads(m.group(0))

    ln_filter = (
        f"loudnorm=I=-16.0:TP=-1.2:LRA=9.0:"
        f"measured_I={stats['input_i']}:"
        f"measured_TP={stats['input_tp']}:"
        f"measured_LRA={stats['input_lra']}:"
        f"measured_thresh={stats['input_thresh']}:"
        f"offset={stats['target_offset']}:"
        f"linear=true:print_format=summary,"
        f"alimiter=limit=-1.2dB:level=false:asc=true"
    )
    pass2_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-i", str(raw_wav),
        "-af", ln_filter,
        "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s24le",
        str(master_wav),
    ]
    subprocess.run(pass2_cmd, check=True, capture_output=True, text=True)

    # Verify with independent ebur128=peak=true measurement
    verify_cmd = [
        "ffmpeg", "-hide_banner", "-i", str(master_wav),
        "-af", "ebur128=peak=true", "-f", "null", "-",
    ]
    vres = subprocess.run(verify_cmd, capture_output=True, text=True, check=True)
    tail = "\n".join(vres.stderr.splitlines()[-14:])
    print("=== MASTERED AUDIO VERIFICATION (48 kHz 24-bit Stereo) ===")
    print(tail)


if __name__ == "__main__":
    print("Synthesizing 120 BPM upbeat score + mixing studio WAV foley...")
    stereo_mix = build_full_mix()
    write_wav_24bit(RAW_WAV, stereo_mix)
    print(f"Wrote raw 24-bit WAV: {RAW_WAV} ({RAW_WAV.stat().st_size / 1e6:.2f} MB)")
    master_to_house_lufs(RAW_WAV, MASTER_WAV)
    print(f"Wrote mastered 24-bit WAV: {MASTER_WAV} ({MASTER_WAV.stat().st_size / 1e6:.2f} MB)")
