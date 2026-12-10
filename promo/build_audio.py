#!/usr/bin/env python3
"""
Canopy Launch Film — Dynamic 105.0 BPM Music Cut & Search FX Studio Foley Mixer
-------------------------------------------------------------------------------
1. Cuts a seamless 49.000-second (105.000 BPM, 2.2857s/bar) 6-act commercial edit
   from the supplied Future-Bass / Alt-Pop track (`sfx_used/M01_Uploaded_FutureBass_105bpm.mp3`):
     - Chunk 1 (0.000s - 32.000s | 14 Bars | Source  4.6064s -> 36.6064s):
         Atmospheric Intro -> "CLAP-HEY!" -> Drop 1 Stutter Groove ->
         Pre-Chorus Stutter & Breath Gap (22.286s-22.857s) -> 4-Bar Supersaw Chorus!
     - Chunk 2 (32.000s - 41.143s | 4 Bars | Source 45.7493s -> 54.8921s):
         Lush Post-Chorus Downbeat Melt -> Whisper-Quiet Clockwork Breakdown ->
         Huge 2-Bar White-Noise Riser!
     - Chunk 3 (41.143s - 49.000s | ~3.4 Bars | Source 86.8921s -> 94.7493s):
         Final Supersaw Climax Drop (41.143s) -> Hard-Stop Button Hit (45.714s = Source 91.464s)
         -> Natural Reverb Ring-Out to Silence (49.000s)!
2. Layers 19 tactile studio sound effects pulled via NeoMyth's Search FX (LAION CLAP) engine
   at exact 105.0 BPM drum/UI action timestamps, with micro-pocket music ducking on key UI moments.
3. Masters strictly to NeoMyth.ai House Rules (`-16.0 LUFS` integrated / `<= -1.0 dBTP` true peak,
   48 kHz 24-bit Stereo WAV).
"""

import json
import math
import os
import re
import subprocess
import wave
from pathlib import Path

import numpy as np

SR = 48000
DURATION = 49.0
N_SAMPLES = int(round(SR * DURATION))

BPM = 105.0
BEAT = 60.0 / BPM          # 0.5714285714s
BAR = 4.0 * BEAT           # 2.2857142857s

PROMO_DIR = Path(__file__).resolve().parent
USED_DIR = Path(os.environ.get("NEOMYTH_SFX_USED", str(PROMO_DIR / "sfx_used")))
RAW_WAV = PROMO_DIR / "audio_raw.wav"
MASTER_WAV = PROMO_DIR / "audio_master.wav"


def decode_stereo_48k(path: Path) -> np.ndarray:
    if not path.exists():
        raise FileNotFoundError(f"Missing audio asset: {path}")
    cmd = [
        "ffmpeg", "-v", "error", "-i", str(path),
        "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "2", "-ar", str(SR), "pipe:1",
    ]
    raw = subprocess.check_output(cmd)
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64).reshape(-1, 2)


_SFX_CACHE: dict[str, np.ndarray] = {}


def load_sfx(filename: str, max_dur: float | None = None, trim_silence: bool = True) -> np.ndarray:
    key = f"{filename}|{max_dur}|{trim_silence}"
    if key in _SFX_CACHE:
        return _SFX_CACHE[key]

    data = decode_stereo_48k(USED_DIR / filename)

    if trim_silence and len(data) > 0:
        env = np.max(np.abs(data), axis=1)
        pk = float(np.max(env))
        if pk > 1e-5:
            nz = np.flatnonzero(env >= pk * 0.04)
            if len(nz) > 0:
                start = max(0, int(nz[0]) - int(0.0025 * SR))
                data = data[start:]

    if max_dur is not None:
        max_n = int(round(max_dur * SR))
        if len(data) > max_n:
            data = data[:max_n].copy()
            fade_n = min(int(0.035 * SR), max_n // 3)
            data[-fade_n:] *= np.linspace(1.0, 0.0, fade_n)[:, None]

    pk = float(np.max(np.abs(data))) if len(data) else 1.0
    if pk > 1e-6:
        data = data / pk

    _SFX_CACHE[key] = data
    return data


def add_stereo(bus: np.ndarray, clip: np.ndarray, t_sec: float, gain_db: float = 0.0, pan: float = 0.0):
    idx = int(round(t_sec * SR))
    if idx >= N_SAMPLES:
        return
    if clip.ndim == 1:
        clip = np.column_stack([clip, clip])
    gain = 10.0 ** (gain_db / 20.0)
    angle = (np.clip(pan, -1.0, 1.0) + 1.0) * (math.pi / 4.0)
    l_gain = gain * math.cos(angle) * math.sqrt(2.0)
    r_gain = gain * math.sin(angle) * math.sqrt(2.0)

    c0 = 0
    if idx < 0:
        c0 = -idx
        idx = 0
    avail = min(len(clip) - c0, N_SAMPLES - idx)
    if avail <= 0:
        return
    seg = clip[c0 : c0 + avail]
    bus[idx : idx + avail, 0] += seg[:, 0] * l_gain
    bus[idx : idx + avail, 1] += seg[:, 1] * r_gain


def build_music_bed() -> np.ndarray:
    """
    Cut the 3 beat-locked 105.000 BPM sections from M01_Uploaded_FutureBass_105bpm.mp3
    using 22ms pre-downbeat equal-power crossfades so downbeat transients stay 100% intact.
    """
    src = decode_stereo_48k(USED_DIR / "M01_Uploaded_FutureBass_105bpm.mp3")
    bed = np.zeros((N_SAMPLES, 2), dtype=np.float64)

    xf = int(round(0.022 * SR))  # 22ms pre-transient equal-power crossfade
    theta = np.linspace(0.0, math.pi / 2.0, xf)
    fade_out_eq = np.cos(theta)[:, None]
    fade_in_eq = np.sin(theta)[:, None]

    # Exact bar-grid anchor in source: T0 = 0.035s -> Bar 3.1 = 4.6064286s
    s1_start = int(round(4.6064286 * SR))
    len1 = int(round(14.0 * BAR * SR))  # 32.0000s (Bars 1..14 of film)

    s2_start = int(round(45.7492857 * SR))
    len2 = int(round(4.0 * BAR * SR))   #  9.1429s (Bars 15..18 of film: 32.000s -> 41.1429s)

    s3_start = int(round(86.8921429 * SR))
    rem = N_SAMPLES - (len1 + len2)     #  7.8571s (41.1429s -> 49.0000s, includes 91.464s button hit & tail!)

    # Place Chunk 1 (0 .. len1)
    bed[:len1] = src[s1_start : s1_start + len1]

    # Pre-downbeat crossfade 1 right BEFORE Bar 15.1 (len1 - xf .. len1)
    bed[len1 - xf : len1] = (
        bed[len1 - xf : len1] * fade_out_eq
        + src[s2_start - xf : s2_start] * fade_in_eq
    )
    # Place Chunk 2 (len1 .. len1 + len2)
    p2 = len1 + len2
    bed[len1:p2] = src[s2_start : s2_start + len2]

    # Pre-downbeat crossfade 2 right BEFORE Bar 19.1 (p2 - xf .. p2)
    bed[p2 - xf : p2] = (
        bed[p2 - xf : p2] * fade_out_eq
        + src[s3_start - xf : s3_start] * fade_in_eq
    )
    # Place Chunk 3 (p2 .. N_SAMPLES)
    avail3 = min(rem, len(src) - s3_start)
    bed[p2 : p2 + avail3] = src[s3_start : s3_start + avail3]

    # Smooth 45ms opening breath & clean silence tail at 48.2s -> 49.0s
    fi = int(0.045 * SR)
    bed[:fi] *= np.linspace(0.0, 1.0, fi)[:, None]
    fo = int(0.85 * SR)
    bed[-fo:] *= (np.linspace(1.0, 0.0, fo) ** 1.5)[:, None]

    return bed


def build_sfx_and_mix() -> np.ndarray:
    music = build_music_bed()
    sfx = np.zeros((N_SAMPLES, 2), dtype=np.float64)

    # Load curated Search FX assets
    os_click = load_sfx("SFX01_OS_Cursor_Click.wav", max_dur=0.18)
    hand_pop = load_sfx("SFX02_Hand_Pop.wav", max_dur=0.25)
    micro_pop = load_sfx("SFX03_Micro_Pop.wav", max_dur=0.18)
    glitch_tick = load_sfx("SFX04_Glitch_Tick.wav", max_dur=0.22)
    plastic_tick = load_sfx("SFX05_Plastic_Tick.wav", max_dur=0.25)
    fast_whoosh = load_sfx("SFX06_Fast_Texture_Whoosh.wav", max_dur=0.65)
    air_whoosh = load_sfx("SFX07_Smooth_Air_Whoosh.wav", max_dur=0.85)
    sub_drop = load_sfx("SFX08_Sub_Drop_Impact.wav", max_dur=1.60)
    riser = load_sfx("SFX09_PreDrop_Riser.mp3", max_dur=1.50, trim_silence=False)
    typing = load_sfx("SFX10_Mechanical_Typing.mp3", max_dur=1.08)
    spacebar = load_sfx("SFX11_Spacebar_Hit.wav", max_dur=0.35)
    paper_slap = load_sfx("SFX12_Paper_Sticky_Slap.mp3", max_dur=0.45)
    shutter = load_sfx("SFX13_Camera_Shutter.wav", max_dur=0.45)
    crystal_win = load_sfx("SFX14_Crystal_Success.wav", max_dur=1.80)
    apple_chime = load_sfx("SFX15_Clean_Chime_Success.mp3", max_dur=1.10)
    ui_notify = load_sfx("SFX16_Musical_UI_Notify.wav", max_dur=0.55)
    glass_conf = load_sfx("SFX17_Glass_Confirm.wav", max_dur=0.80)
    stutter_cut = load_sfx("SFX18_Stutter_Glitch_Cut.wav", max_dur=0.52)
    wire_swish = load_sfx("SFX19_Short_Wire_Swish.wav", max_dur=0.48)

    # -----------------------------------------------------------------------
    # ACT 1: INTRO HOOK & CLOCKWORK BOX TWITCHES (0.000s - 4.571s)
    # -----------------------------------------------------------------------
    for b_i, pan_i in [(1, -0.25), (2, 0.20), (3, -0.15), (4, 0.25), (5, -0.10)]:
        add_stereo(sfx, plastic_tick, b_i * BEAT, gain_db=-14.5, pan=pan_i)
    add_stereo(sfx, riser, 3.08, gain_db=-13.0)
    add_stereo(sfx, os_click, 4.000, gain_db=-5.5)  # Click right on "CLAP-HEY!"

    # -----------------------------------------------------------------------
    # ACT 2A: DROP 1 (4.571s) — CRAMPED BOXES EXPLODE -> "MEET CANOPY."
    # -----------------------------------------------------------------------
    add_stereo(sfx, air_whoosh, 4.520, gain_db=-7.0)
    add_stereo(sfx, sub_drop, 4.571, gain_db=-11.5)
    add_stereo(sfx, glass_conf, 4.600, gain_db=-9.5)
    # 3 Pills pop on exact syncopated bass stabs & Beat 4 clap!
    add_stereo(sfx, hand_pop, 5.429, gain_db=-6.0, pan=-0.30)
    add_stereo(sfx, hand_pop, 6.000, gain_db=-6.0, pan=0.00)
    add_stereo(sfx, hand_pop, 6.286, gain_db=-5.5, pan=0.30)
    add_stereo(sfx, micro_pop, 6.857, gain_db=-9.5)

    # -----------------------------------------------------------------------
    # ACT 2B: SPATIAL CANVAS & 90° METRO WIRES (9.143s - 16.000s)
    # -----------------------------------------------------------------------
    add_stereo(sfx, fast_whoosh, 9.080, gain_db=-7.5)
    add_stereo(sfx, glitch_tick, 9.143, gain_db=-8.5, pan=-0.25)

    # Click 1 (10.286s Beat 3) -> Green Metro Wire -> Node 2 pops on 10.857s Clap!
    add_stereo(sfx, os_click, 10.286, gain_db=-5.0, pan=-0.22)
    add_stereo(sfx, wire_swish, 10.320, gain_db=-9.5, pan=-0.05)
    add_stereo(sfx, hand_pop, 10.857, gain_db=-6.0, pan=0.05)

    # Click 2 (11.429s Bar 6.1 Kick) -> Cyan Metro Wire -> Node 3 pops on 12.000s Clap!
    add_stereo(sfx, os_click, 11.429, gain_db=-5.0, pan=-0.22)
    add_stereo(sfx, wire_swish, 11.465, gain_db=-9.5, pan=-0.05)
    add_stereo(sfx, hand_pop, 12.000, gain_db=-6.0, pan=0.05)

    # Click 3 (13.143s Beat 4 Clap) -> Violet Metro Wire -> Node 4 pops on 13.714s Kick!
    add_stereo(sfx, os_click, 13.143, gain_db=-5.0, pan=0.08)
    add_stereo(sfx, wire_swish, 13.180, gain_db=-9.5, pan=0.20)
    add_stereo(sfx, hand_pop, 13.714, gain_db=-5.8, pan=0.28)

    # Spatial Sticky Note slaps onto board on 14.571s syncopated stab!
    add_stereo(sfx, paper_slap, 14.571, gain_db=-6.5, pan=0.26)
    add_stereo(sfx, ui_notify, 14.595, gain_db=-9.0, pan=0.26)

    # -----------------------------------------------------------------------
    # ACT 3: CMD+K OFFLINE VAULT + PRE-CHORUS BREATH STOP (16.000s - 22.857s)
    # -----------------------------------------------------------------------
    add_stereo(sfx, fast_whoosh, 15.940, gain_db=-7.5)
    add_stereo(sfx, glitch_tick, 16.571, gain_db=-8.0, pan=-0.28)  # LaCie Offline pulse
    add_stereo(sfx, typing, 17.143, gain_db=-4.8, pan=0.10)        # Typing "anamorphic"
    add_stereo(sfx, spacebar, 18.250, gain_db=-6.0, pan=0.12)
    add_stereo(sfx, glass_conf, 18.286, gain_db=-7.0, pan=0.18)    # 0.8 ms FTS5 pop!
    for r_i, t_r in enumerate([18.286, 18.571, 18.857, 19.143]):
        add_stereo(sfx, micro_pop, t_r, gain_db=-8.0 - r_i * 0.5, pan=0.15)

    # Pre-Chorus Breath Gap at 22.286s - 22.857s right before Supersaw Drop!
    add_stereo(sfx, stutter_cut, 22.340, gain_db=-10.0)

    # -----------------------------------------------------------------------
    # ACT 4: SUPERSAW CHORUS DROP — 5 DESIGN LANGUAGES (22.857s - 32.000s)
    # 1 Bar (2.286s) per theme slamming on every supersaw wave!
    # -----------------------------------------------------------------------
    add_stereo(sfx, sub_drop, 22.857, gain_db=-11.5)
    add_stereo(sfx, shutter, 22.857, gain_db=-8.5)

    add_stereo(sfx, air_whoosh, 25.090, gain_db=-8.0)
    add_stereo(sfx, shutter, 25.143, gain_db=-8.5, pan=-0.15)

    add_stereo(sfx, fast_whoosh, 27.380, gain_db=-8.0)
    add_stereo(sfx, paper_slap, 27.429, gain_db=-8.0, pan=0.15)
    add_stereo(sfx, hand_pop, 27.440, gain_db=-7.5, pan=0.15)

    add_stereo(sfx, air_whoosh, 29.660, gain_db=-8.0)
    add_stereo(sfx, shutter, 29.714, gain_db=-8.5)

    # -----------------------------------------------------------------------
    # ACT 5A: POST-CHORUS MELT — 3 PRO STUDIO BENTO CARDS (32.000s - 36.571s)
    # -----------------------------------------------------------------------
    add_stereo(sfx, air_whoosh, 31.950, gain_db=-8.0)
    add_stereo(sfx, hand_pop, 32.286, gain_db=-6.2, pan=-0.32)
    add_stereo(sfx, ui_notify, 32.300, gain_db=-10.5, pan=-0.32)

    add_stereo(sfx, hand_pop, 32.857, gain_db=-6.2, pan=0.00)
    add_stereo(sfx, micro_pop, 32.875, gain_db=-9.0, pan=0.00)

    add_stereo(sfx, hand_pop, 33.714, gain_db=-6.2, pan=0.32)
    add_stereo(sfx, glass_conf, 33.730, gain_db=-10.0, pan=0.32)

    # -----------------------------------------------------------------------
    # ACT 5B: QUIET BREAKDOWN -> HUGE RISER: NATIVE SWIFT & 1-CLICK OTA (36.571s - 41.143s)
    # -----------------------------------------------------------------------
    add_stereo(sfx, fast_whoosh, 36.520, gain_db=-8.5)
    add_stereo(sfx, plastic_tick, 36.714, gain_db=-7.5, pan=-0.25)
    add_stereo(sfx, plastic_tick, 37.000, gain_db=-7.5, pan=-0.25)
    add_stereo(sfx, plastic_tick, 37.286, gain_db=-7.5, pan=-0.25)
    add_stereo(sfx, ui_notify, 37.571, gain_db=-7.5, pan=0.24)

    # Cursor clicks "Update & Restart" at 38.286s (Beat 4 pickup into Bar 18 riser) -> 100% READY chime at 40.000s!
    add_stereo(sfx, os_click, 38.286, gain_db=-4.2, pan=0.24)
    add_stereo(sfx, hand_pop, 38.305, gain_db=-5.5, pan=0.24)
    add_stereo(sfx, apple_chime, 40.000, gain_db=-6.5, pan=0.20)  # 100% READY chime (1.14s clean hold before 41.143s drop)!

    # -----------------------------------------------------------------------
    # ACT 6: FINAL SUPERSAW CLIMAX (41.143s) -> HARD-STOP BUTTON HIT (45.714s -> 49.0s)
    # -----------------------------------------------------------------------
    add_stereo(sfx, air_whoosh, 41.090, gain_db=-7.0)
    add_stereo(sfx, sub_drop, 41.143, gain_db=-10.5)
    add_stereo(sfx, hand_pop, 42.857, gain_db=-6.5)               # GitHub CTA pill slam
    add_stereo(sfx, micro_pop, 43.429, gain_db=-8.5)              # Created by NeoMyth pill
    # 45.714s = Source 91.464s Hard-Stop Boom-Clap Button Hit!
    add_stereo(sfx, crystal_win, 45.714, gain_db=-10.5)

    # -----------------------------------------------------------------------
    # INTELLIGENT TACTILE FOLEY POCKET DUCKING ON MUSIC BED
    # Gently dips music -2.4 dB only during fast keyboard typing (17.1s-18.5s)
    # and OTA click/chime (38.8s-40.9s) so UI foley sparkles with zero pumping!
    # -----------------------------------------------------------------------
    duck = np.ones(N_SAMPLES, dtype=np.float64)
    for d_start, d_end, depth in [(17.10, 18.60, 0.24), (38.24, 38.65, 0.20), (39.95, 40.45, 0.20)]:
        i0 = int(round(d_start * SR))
        i1 = int(round(d_end * SR))
        win = np.ones(i1 - i0, dtype=np.float64) * (1.0 - depth)
        ramp = min(int(0.045 * SR), (i1 - i0) // 3)
        win[:ramp] = np.linspace(1.0, 1.0 - depth, ramp)
        win[-ramp:] = np.linspace(1.0 - depth, 1.0, ramp)
        duck[i0:i1] = np.minimum(duck[i0:i1], win)

    full = music * (duck[:, None] * 0.86) + sfx * 0.72

    peak = float(np.max(np.abs(full)))
    if peak > 1e-6:
        full = full * (0.7079 / peak)
    return full


def write_wav_24bit(path: Path, stereo: np.ndarray):
    clipped = np.clip(stereo, -0.999999, 0.999999)
    ints = np.round(clipped * 8388607.0).astype(np.int32)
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
    pass1_cmd = [
        "ffmpeg", "-hide_banner", "-i", str(raw_wav),
        "-af", "loudnorm=I=-16.1:TP=-1.2:LRA=11.0:print_format=json",
        "-f", "null", "-",
    ]
    res1 = subprocess.run(pass1_cmd, capture_output=True, text=True, check=True)
    m = re.search(r"\{\s*\"input_i\".*?\}", res1.stderr, flags=re.S)
    if not m:
        raise RuntimeError(f"Could not parse loudnorm JSON:\n{res1.stderr}")
    stats = json.loads(m.group(0))

    ln_filter = (
        f"loudnorm=I=-16.1:TP=-1.2:LRA=11.0:"
        f"measured_I={stats['input_i']}:"
        f"measured_TP={stats['input_tp']}:"
        f"measured_LRA={stats['input_lra']}:"
        f"measured_thresh={stats['input_thresh']}:"
        f"offset={stats['target_offset']}:"
        f"linear=true:print_format=summary,"
        f"alimiter=limit=-1.2dB:level=false:attack=3:release=50"
    )
    pass2_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-i", str(raw_wav),
        "-af", ln_filter,
        "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s24le",
        str(master_wav),
    ]
    subprocess.run(pass2_cmd, check=True, capture_output=True, text=True)

    verify_cmd = [
        "ffmpeg", "-hide_banner", "-i", str(master_wav),
        "-af", "ebur128=peak=true", "-f", "null", "-",
    ]
    vres = subprocess.run(verify_cmd, capture_output=True, text=True, check=True)
    tail = "\n".join(vres.stderr.splitlines()[-14:])
    print("=== MASTERED AUDIO VERIFICATION (48 kHz 24-bit Stereo) ===")
    print(tail)


if __name__ == "__main__":
    print("Cutting 6-act 105.0 BPM music edit + mixing 19 Search FX studio foley layers...")
    mix = build_sfx_and_mix()
    write_wav_24bit(RAW_WAV, mix)
    print(f"Wrote raw 24-bit WAV: {RAW_WAV.name} ({RAW_WAV.stat().st_size / 1e6:.2f} MB)")
    master_to_house_lufs(RAW_WAV, MASTER_WAV)
    print(f"Wrote mastered 24-bit WAV: {MASTER_WAV.name} ({MASTER_WAV.stat().st_size / 1e6:.2f} MB)")
