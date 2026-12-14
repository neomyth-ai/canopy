#!/usr/bin/env python3
"""
Canopy Launch Film (v2.7) — 44.500s (<= 45s) 105.0 BPM Multi-Act Score & Search FX Foley Mixer
----------------------------------------------------------------------------------------------
1. Cuts a harmonically seamless 44.500-second (105.000 BPM, 2.285714s/bar) multi-act commercial edit
   from `sfx_used/M01_Uploaded_FutureBass_105bpm.mp3` preserving every 4-bar chord cycle (I-V-vi-IV)
   with 22ms pre-downbeat equal-power crossfades so downbeat drum transients never double or click:
     - Chunk 1A ( 0.000s -  9.143s | 4 Bars | SrcBar 03-06:  4.6064s -> 13.7493s):
         Atmospheric Hook Intro -> "CLAP-HEY!" (4.000s) -> Drop 1 Groove (Chords 1-2)
     - Chunk 1B ( 9.143s - 22.857s | 6 Bars | SrcBar 11-16: 22.8921s -> 36.6064s):
         Drop 1 Groove (Chords 3-4) -> Pre-Chorus Breath-Silence Coil (13.143s-13.714s)
         -> Full 4-Bar Anthemic Supersaw Chorus (13.714s-22.857s: Studio Themes -> Canopy Pulse!)
     - Chunk 2  (22.857s - 32.000s | 4 Bars | SrcBar 21-24: 45.7493s -> 54.8921s):
         Lush Post-Chorus Melt (Pulse Menu Bar HUD) -> Whisper Breakdown (Native Swift 0.0% CPU)
         -> Huge 2-Bar Sweeping White-Noise Riser (Omni ⌥Space Summon & Rapid Typing!)
     - Chunk 3  (32.000s - 44.500s | 4 Bars + 3.357s tail | SrcBar 37-41+: 82.3207s -> 94.8207s):
         Full 4-Bar Final Supersaw Climax (Omni 0.8 ms FTS5 + App Launcher + 24fps Calc -> End Slate)
         -> Hard-Stop Boom-Clap Button Hit at 41.143s (Source 91.4636s) -> Natural Reverb Tail to 44.500s!
2. Layers 20 tactile studio sound effects curated via NeoMyth.ai's Search FX (LAION-CLAP) engine
   from the licensed NeoMyth Studio Sound Library, locked to exact 105.0 BPM drum & UI hits,
   with subtle -2.3 dB pocket ducking on the music bed only during dense keyboard typing & purify chimes.
3. Masters strictly to `neomyth-house-rules` §2 & §16 (`-16.0 LUFS` integrated / `<= -1.0 dBTP` true peak,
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
DURATION = 44.5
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
    Cut 4 harmonically phase-locked 105.000 BPM sections into an exact 44.500s score
    using 22ms pre-downbeat equal-power crossfades so kicks never double or click.
    """
    src = decode_stereo_48k(USED_DIR / "M01_Uploaded_FutureBass_105bpm.mp3")
    bed = np.zeros((N_SAMPLES, 2), dtype=np.float64)

    xf = int(round(0.022 * SR))  # 22ms pre-transient equal-power crossfade
    theta = np.linspace(0.0, math.pi / 2.0, xf)
    fade_out_eq = np.cos(theta)[:, None]
    fade_in_eq = np.sin(theta)[:, None]

    # Exact bar-grid anchor in source: T0 = 0.0350s
    # Chunk 1A: SrcBar 03..06 (4.6064286s -> 13.7492857s | 4 Bars = 9.142857s)
    s1a = int(round(4.6064286 * SR))
    len1a = int(round(4.0 * BAR * SR))

    # Chunk 1B: SrcBar 11..16 (22.8921429s -> 36.6064286s | 6 Bars = 13.714286s)
    s1b = int(round(22.8921429 * SR))
    len1b = int(round(6.0 * BAR * SR))

    # Chunk 2:  SrcBar 21..24 (45.7492857s -> 54.8921429s | 4 Bars = 9.142857s)
    s2 = int(round(45.7492857 * SR))
    len2 = int(round(4.0 * BAR * SR))

    # Chunk 3:  SrcBar 37..41+ (82.3207143s -> 94.8207143s | 4 Bars + 3.3571s tail = 12.5000s)
    s3 = int(round(82.3207143 * SR))

    p1 = len1a
    p2 = p1 + len1b
    p3 = p2 + len2
    rem3 = N_SAMPLES - p3

    # Place Chunk 1A (0.000s -> 9.143s)
    bed[:p1] = src[s1a : s1a + len1a]

    # Pre-downbeat crossfade 1 right BEFORE 9.143s (Chord 2 -> Chord 3)
    bed[p1 - xf : p1] = (
        bed[p1 - xf : p1] * fade_out_eq
        + src[s1b - xf : s1b] * fade_in_eq
    )
    # Place Chunk 1B (9.143s -> 22.857s)
    bed[p1:p2] = src[s1b : s1b + len1b]

    # Pre-downbeat crossfade 2 right BEFORE 22.857s (Chorus -> Post-Chorus Melt)
    bed[p2 - xf : p2] = (
        bed[p2 - xf : p2] * fade_out_eq
        + src[s2 - xf : s2] * fade_in_eq
    )
    # Place Chunk 2 (22.857s -> 32.000s)
    bed[p2:p3] = src[s2 : s2 + len2]

    # Pre-downbeat crossfade 3 right BEFORE 32.000s (Riser Peak -> Final Supersaw Climax Drop!)
    bed[p3 - xf : p3] = (
        bed[p3 - xf : p3] * fade_out_eq
        + src[s3 - xf : s3] * fade_in_eq
    )
    # Place Chunk 3 (32.000s -> 44.500s, Hard-Stop Button Hit lands at 41.1429s!)
    avail3 = min(rem3, len(src) - s3)
    bed[p3 : p3 + avail3] = src[s3 : s3 + avail3]

    # Smooth 45ms opening breath & clean reverb fade to silence (43.65s -> 44.50s)
    fi = int(0.045 * SR)
    bed[:fi] *= np.linspace(0.0, 1.0, fi)[:, None]
    fo = int(0.85 * SR)
    bed[-fo:] *= (np.linspace(1.0, 0.0, fo) ** 1.5)[:, None]

    return bed


def build_sfx_and_mix() -> np.ndarray:
    music = build_music_bed()
    sfx = np.zeros((N_SAMPLES, 2), dtype=np.float64)

    # Load 20 curated Search FX assets (staged from licensed NeoMyth Studio Sound Library)
    os_click = load_sfx("SFX01_OS_Cursor_Click.wav", max_dur=0.18)
    hand_pop = load_sfx("SFX02_Hand_Pop.wav", max_dur=0.25)
    micro_pop = load_sfx("SFX03_Micro_Pop.wav", max_dur=0.18)
    glitch_tick = load_sfx("SFX04_Glitch_Tick.wav", max_dur=0.22)
    plastic_tick = load_sfx("SFX05_Plastic_Tick.wav", max_dur=0.25)
    fast_whoosh = load_sfx("SFX06_Fast_Texture_Whoosh.wav", max_dur=0.65)
    air_whoosh = load_sfx("SFX07_Smooth_Air_Whoosh.wav", max_dur=0.85)
    sub_drop = load_sfx("SFX08_Sub_Drop_Impact.wav", max_dur=1.60)
    riser = load_sfx("SFX09_PreDrop_Riser.mp3", max_dur=1.50, trim_silence=False)
    typing = load_sfx("SFX10_Mechanical_Typing.mp3", max_dur=1.35)
    spacebar = load_sfx("SFX11_Spacebar_Hit.wav", max_dur=0.35)
    paper_slap = load_sfx("SFX12_Paper_Sticky_Slap.mp3", max_dur=0.45)
    shutter = load_sfx("SFX13_Camera_Shutter.wav", max_dur=0.45)
    crystal_win = load_sfx("SFX14_Crystal_Success.wav", max_dur=1.80)
    apple_chime = load_sfx("SFX15_Clean_Chime_Success.mp3", max_dur=1.10)
    ui_notify = load_sfx("SFX16_Musical_UI_Notify.wav", max_dur=0.55)
    glass_conf = load_sfx("SFX17_Glass_Confirm.wav", max_dur=0.80)
    stutter_cut = load_sfx("SFX18_Stutter_Glitch_Cut.wav", max_dur=0.52)
    wire_swish = load_sfx("SFX19_Short_Wire_Swish.wav", max_dur=0.48)
    pulse_chime = load_sfx("SFX20_Pulse_Organic_Chime.wav", max_dur=0.86)

    # -----------------------------------------------------------------------
    # SCENE 1: HOOK & DROP 1 -> "MEET CANOPY" + 3 PILLARS (0.000s - 6.857s)
    # -----------------------------------------------------------------------
    for b_i, pan_i in [(1, -0.25), (2, 0.20), (3, -0.15), (4, 0.25), (5, -0.10)]:
        add_stereo(sfx, plastic_tick, b_i * BEAT, gain_db=-14.5, pan=pan_i)
    add_stereo(sfx, riser, 3.08, gain_db=-13.0)
    add_stereo(sfx, os_click, 4.000, gain_db=-5.2)  # Cursor clicks right on "CLAP-HEY!"

    # 4.571s Drop 1 Slam: Cramped Finder boxes shatter -> Meet Canopy!
    add_stereo(sfx, air_whoosh, 4.520, gain_db=-7.0)
    add_stereo(sfx, sub_drop, 4.571, gain_db=-11.5)
    add_stereo(sfx, glass_conf, 4.600, gain_db=-9.5)
    # 3 Pillar Badges pop on exact syncopated bass stabs & Beat 4 clap: Studio / Pulse / Search!
    add_stereo(sfx, hand_pop, 5.429, gain_db=-6.0, pan=-0.32)
    add_stereo(sfx, hand_pop, 6.000, gain_db=-6.0, pan=0.00)
    add_stereo(sfx, hand_pop, 6.286, gain_db=-5.5, pan=0.32)

    # -----------------------------------------------------------------------
    # SCENE 2 (SECTION 1A): SPATIAL CANVAS & 90° METRO WIRES (6.857s - 13.714s)
    # -----------------------------------------------------------------------
    add_stereo(sfx, fast_whoosh, 6.800, gain_db=-7.5)
    add_stereo(sfx, glitch_tick, 6.857, gain_db=-8.5, pan=-0.25)

    # Click 1 (7.429s Beat 2) -> Emerald Metro Wire -> Node 2 pops on 8.000s Beat 3!
    add_stereo(sfx, os_click, 7.429, gain_db=-5.0, pan=-0.22)
    add_stereo(sfx, wire_swish, 7.460, gain_db=-9.5, pan=-0.05)
    add_stereo(sfx, hand_pop, 8.000, gain_db=-6.0, pan=0.05)

    # Click 2 (9.143s Bar 5.1 Kick) -> Cyan Metro Wire -> Archive-as-Folder Node 3 pops on 9.714s Clap!
    add_stereo(sfx, os_click, 9.143, gain_db=-5.0, pan=-0.22)
    add_stereo(sfx, wire_swish, 9.175, gain_db=-9.5, pan=-0.05)
    add_stereo(sfx, hand_pop, 9.714, gain_db=-6.0, pan=0.05)

    # Click 3 (10.857s Beat 4 Clap) -> Violet Metro Wire -> Node 4 pops on 11.429s Bar 6.1 Kick!
    add_stereo(sfx, os_click, 10.857, gain_db=-5.0, pan=0.08)
    add_stereo(sfx, wire_swish, 10.890, gain_db=-9.5, pan=0.20)
    add_stereo(sfx, hand_pop, 11.429, gain_db=-5.8, pan=0.28)

    # Spatial Sticky Note slaps onto canvas on 12.286s syncopated stab!
    add_stereo(sfx, paper_slap, 12.286, gain_db=-6.5, pan=0.26)
    add_stereo(sfx, ui_notify, 12.310, gain_db=-9.0, pan=0.26)

    # Pre-Chorus Breath-Silence Gap at 13.143s - 13.714s right before Supersaw Chorus Drop!
    add_stereo(sfx, stutter_cut, 13.185, gain_db=-9.8)

    # -----------------------------------------------------------------------
    # SCENE 3 (SECTION 1B): STUDIO SHOWCASE — 5 DESIGN LANGUAGES & FONTS (13.714s - 18.286s)
    # Half-bar (1.143s) Supersaw Slams: Frosted Glass Light -> Aurora Dark -> Neo-Brutal -> Bento
    # -----------------------------------------------------------------------
    add_stereo(sfx, sub_drop, 13.714, gain_db=-11.5)
    add_stereo(sfx, shutter, 13.714, gain_db=-8.5)

    add_stereo(sfx, fast_whoosh, 14.810, gain_db=-8.5)
    add_stereo(sfx, shutter, 14.857, gain_db=-8.5, pan=-0.16)

    add_stereo(sfx, fast_whoosh, 15.950, gain_db=-8.5)
    add_stereo(sfx, paper_slap, 16.000, gain_db=-8.2, pan=0.16)
    add_stereo(sfx, hand_pop, 16.015, gain_db=-7.8, pan=0.16)

    add_stereo(sfx, air_whoosh, 17.090, gain_db=-8.5)
    add_stereo(sfx, shutter, 17.143, gain_db=-8.5)

    # -----------------------------------------------------------------------
    # SCENE 4 (SECTION 2): CANOPY PULSE — COMMAND CENTER & LIVE MENU BAR (18.286s - 29.714s)
    # Part 4A (18.286s - 22.857s): Studio -> Pulse Mode Switch + 1-Click 18.6 GB Purify!
    # -----------------------------------------------------------------------
    add_stereo(sfx, air_whoosh, 18.230, gain_db=-7.5)
    add_stereo(sfx, pulse_chime, 18.286, gain_db=-7.8)             # Bespoke Search FX Organic Pulse Chime!
    add_stereo(sfx, micro_pop, 18.857, gain_db=-8.2, pan=-0.25)    # Drive health matrix pop
    add_stereo(sfx, micro_pop, 19.429, gain_db=-8.2, pan=0.22)     # App Uninstaller & Space Map pop

    # Cursor clicks "⚡ Purify 18.6 GB" at 20.571s (Bar 10.1 Kick) -> Reclaimed Chime at 21.714s!
    add_stereo(sfx, os_click, 20.571, gain_db=-4.6, pan=0.24)
    add_stereo(sfx, hand_pop, 20.590, gain_db=-5.8, pan=0.24)
    add_stereo(sfx, apple_chime, 21.714, gain_db=-6.8, pan=0.20)

    # Part 4B (22.857s - 29.714s): Post-Chorus Melt -> Live Dual-Pane Menu Bar HUD & Native Swift 0.0% CPU!
    add_stereo(sfx, air_whoosh, 22.805, gain_db=-7.8)
    add_stereo(sfx, glass_conf, 22.857, gain_db=-8.8, pan=-0.18)   # Menu Bar popover unfurls
    add_stereo(sfx, ui_notify, 23.714, gain_db=-10.0, pan=-0.22)   # Dual-pane live telemetry lens
    # 3 Native Swift cards tick in on the whisper-quiet clockwork breakdown (25.143s, 25.714s, 26.286s)
    add_stereo(sfx, plastic_tick, 25.143, gain_db=-7.4, pan=0.24)
    add_stereo(sfx, plastic_tick, 25.714, gain_db=-7.4, pan=0.24)
    add_stereo(sfx, plastic_tick, 26.286, gain_db=-7.4, pan=0.24)
    add_stereo(sfx, hand_pop, 27.429, gain_db=-7.2, pan=0.20)      # 2.5 GB/s Drive Benchmark & 16 Tools badge

    # -----------------------------------------------------------------------
    # SCENE 5 (SECTION 3): OMNI SEARCH — ⌘K / ⌥SPACE, OFFLINE VAULT & 24FPS CALC (29.714s - 38.857s)
    # Part 5A (29.714s - 32.000s): Roaring Riser -> ⌥Space Summon & Rapid Typing "anamorphic"
    # -----------------------------------------------------------------------
    add_stereo(sfx, fast_whoosh, 29.660, gain_db=-7.5)
    add_stereo(sfx, glitch_tick, 29.714, gain_db=-7.8, pan=-0.28)  # ⌥Space summon + Unplugged LaCie pulse
    add_stereo(sfx, typing, 30.180, gain_db=-4.6, pan=0.08)        # Rapid mechanical typing up the riser!
    add_stereo(sfx, spacebar, 31.880, gain_db=-5.8, pan=0.12)

    # Part 5B (32.000s - 38.857s): FINAL SUPERSAW CLIMAX DROP -> 0.8 ms FTS5 + Apps + 24fps Timecode!
    add_stereo(sfx, sub_drop, 32.000, gain_db=-10.8)
    add_stereo(sfx, glass_conf, 32.000, gain_db=-7.2, pan=0.15)
    for r_i, t_r in enumerate([32.000, 32.286, 32.571, 32.857]):
        add_stereo(sfx, micro_pop, t_r, gain_db=-8.0 - r_i * 0.4, pan=0.14)
    # Right-pane Live 24fps Timecode & App Launcher spotlight hits (34.286s & 36.000s)
    add_stereo(sfx, hand_pop, 34.286, gain_db=-6.2, pan=0.28)
    add_stereo(sfx, ui_notify, 36.000, gain_db=-8.2, pan=0.26)

    # -----------------------------------------------------------------------
    # SCENE 6: GRAND FINALE END SLATE (38.857s) & 41.143s HARD-STOP BUTTON HIT!
    # -----------------------------------------------------------------------
    add_stereo(sfx, air_whoosh, 38.800, gain_db=-7.2)
    add_stereo(sfx, hand_pop, 38.857, gain_db=-6.5)                # Canopy Emblem & Wordmark slam
    add_stereo(sfx, micro_pop, 39.714, gain_db=-7.5)               # GitHub Open-Source CTA pill
    add_stereo(sfx, micro_pop, 40.286, gain_db=-8.2)               # Created by NeoMyth.ai lockup
    # 41.143s = Source 91.464s Hard-Stop Boom-Clap Button Hit + Reverb Ring-Out to 44.500s!
    add_stereo(sfx, sub_drop, 41.143, gain_db=-12.0)
    add_stereo(sfx, crystal_win, 41.143, gain_db=-10.2)

    # -----------------------------------------------------------------------
    # SUBTLE FOLEY POCKET DUCKING ON MUSIC BED (-2.2 dB ONLY ON DENSE UI MOMENTS)
    # -----------------------------------------------------------------------
    duck = np.ones(N_SAMPLES, dtype=np.float64)
    for d_start, d_end, depth in [
        (20.52, 22.05, 0.20),  # Pulse 18.6 GB Purify click + chime
        (30.14, 31.95, 0.23),  # Omni mechanical keyboard typing burst
    ]:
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
    print(f"Cutting 44.500s (<=45s) 105.0 BPM multi-act music edit + mixing 20 Search FX studio foley layers...")
    mix = build_sfx_and_mix()
    write_wav_24bit(RAW_WAV, mix)
    print(f"Wrote raw 24-bit WAV: {RAW_WAV.name} ({RAW_WAV.stat().st_size / 1e6:.2f} MB)")
    master_to_house_lufs(RAW_WAV, MASTER_WAV)
    print(f"Wrote mastered 24-bit WAV: {MASTER_WAV.name} ({MASTER_WAV.stat().st_size / 1e6:.2f} MB)")
