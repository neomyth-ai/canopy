#!/usr/bin/env python3
"""
Canopy Everyday 60-Second Commercial — 105.0 BPM Multi-Act Score & Search FX Foley Mixer
----------------------------------------------------------------------------------------
1. Cuts a harmonically seamless 60.000-second (1:00.00, 105.000 BPM, 2.285714s/bar) commercial score
   from `sfx_used/M01_Uploaded_FutureBass_105bpm.mp3` with ONLY TWO 22ms pre-downbeat equal-power
   crossfades across the entire minute (100% preserving every 4-bar chord cycle):
     - Chunk 1 ( 0.000s - 36.571s | 16 Bars UNCUT | SrcBar 01-16:  0.0350s -> 36.6064s):
         4-Bar Atmospheric Intro ("CLAP-HEY!" at 8.571s) -> 8-Bar Drop 1 Groove
         -> Pre-Chorus Breath-Silence Coil (26.857s-27.429s) -> 4-Bar Anthemic Supersaw Chorus!
     - Chunk 2 (36.571s - 45.714s |  4 Bars UNCUT | SrcBar 21-24: 45.7493s -> 54.8921s):
         Lush Post-Chorus Melt -> Whisper-Quiet Breakdown -> 2-Bar Sweeping White-Noise Riser!
     - Chunk 3 (45.714s - 60.000s |  4 Bars + 5.143s tail | SrcBar 37-41+: 82.3207s -> 96.026s):
         4-Bar Final Supersaw Climax Drop -> Hard-Stop Boom-Clap Button Hit at 54.857s (Source 91.4636s)
         -> Natural Studio Reverb Ring-Out to exact 60.000s!
2. Layers 21 tactile everyday & UI sound effects curated via NeoMyth.ai's Search FX (LAION-CLAP) engine
   from the licensed NeoMyth Studio Sound Library, with subtle -2.2 dB pocket ducking on dense moments.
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
DURATION = 60.0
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
    src = decode_stereo_48k(USED_DIR / "M01_Uploaded_FutureBass_105bpm.mp3")
    bed = np.zeros((N_SAMPLES, 2), dtype=np.float64)

    xf = int(round(0.022 * SR))  # 22ms pre-transient equal-power crossfade
    theta = np.linspace(0.0, math.pi / 2.0, xf)
    fade_out_eq = np.cos(theta)[:, None]
    fade_in_eq = np.sin(theta)[:, None]

    # Chunk 1: SrcBar 01..16 (0.0350000s -> 36.6064286s | 16 Bars = 36.571429s)
    s1 = int(round(0.0350000 * SR))
    len1 = int(round(16.0 * BAR * SR))

    # Chunk 2: SrcBar 21..24 (45.7492857s -> 54.8921429s | 4 Bars = 9.142857s)
    s2 = int(round(45.7492857 * SR))
    len2 = int(round(4.0 * BAR * SR))

    # Chunk 3: SrcBar 37..41+ (82.3207143s -> end of source ~96.026s)
    s3 = int(round(82.3207143 * SR))

    p1 = len1
    p2 = p1 + len2
    rem3 = N_SAMPLES - p2

    # Place Chunk 1 (0.000s -> 36.571s)
    bed[:p1] = src[s1 : s1 + len1]

    # Crossfade 1 right BEFORE 36.571s (Chorus -> Post-Chorus Melt)
    bed[p1 - xf : p1] = (
        bed[p1 - xf : p1] * fade_out_eq
        + src[s2 - xf : s2] * fade_in_eq
    )
    # Place Chunk 2 (36.571s -> 45.714s)
    bed[p1:p2] = src[s2 : s2 + len2]

    # Crossfade 2 right BEFORE 45.714s (Riser Peak -> Final Supersaw Climax Drop!)
    bed[p2 - xf : p2] = (
        bed[p2 - xf : p2] * fade_out_eq
        + src[s3 - xf : s3] * fade_in_eq
    )
    # Place Chunk 3 (45.714s -> ~59.42s natural source end; Hard-Stop Button Hit lands at 54.857s!)
    avail3 = min(rem3, len(src) - s3)
    bed[p2 : p2 + avail3] = src[s3 : s3 + avail3]
    # Smooth fade on the end of avail3 so zero tail noise remains
    tail_fo = min(int(1.1 * SR), avail3 // 4)
    bed[p2 + avail3 - tail_fo : p2 + avail3] *= (np.linspace(1.0, 0.0, tail_fo) ** 1.5)[:, None]

    fi = int(0.045 * SR)
    bed[:fi] *= np.linspace(0.0, 1.0, fi)[:, None]
    return bed


def build_sfx_and_mix() -> np.ndarray:
    music = build_music_bed()
    sfx = np.zeros((N_SAMPLES, 2), dtype=np.float64)

    os_click = load_sfx("SFX01_OS_Cursor_Click.wav", max_dur=0.18)
    hand_pop = load_sfx("SFX02_Hand_Pop.wav", max_dur=0.25)
    micro_pop = load_sfx("SFX03_Micro_Pop.wav", max_dur=0.18)
    glitch_tick = load_sfx("SFX04_Glitch_Tick.wav", max_dur=0.22)
    plastic_tick = load_sfx("SFX05_Plastic_Tick.wav", max_dur=0.25)
    fast_whoosh = load_sfx("SFX06_Fast_Texture_Whoosh.wav", max_dur=0.65)
    air_whoosh = load_sfx("SFX07_Smooth_Air_Whoosh.wav", max_dur=0.85)
    sub_drop = load_sfx("SFX08_Sub_Drop_Impact.wav", max_dur=1.60)
    riser = load_sfx("SFX09_PreDrop_Riser.mp3", max_dur=1.50, trim_silence=False)
    typing = load_sfx("SFX10_Mechanical_Typing.mp3", max_dur=1.45)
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
    usb_unplug = load_sfx("SFX21_USB_Unplug_Click.mp3", max_dur=0.42)

    # -----------------------------------------------------------------------
    # ACT 1: WHY IT EXISTS — EVERYDAY MAC CHAOS PILES UP (0.000s - 9.143s)
    # -----------------------------------------------------------------------
    add_stereo(sfx, hand_pop, 0.571, gain_db=-7.5, pan=-0.28)       # Messy Desktop & Downloads card
    add_stereo(sfx, plastic_tick, 1.714, gain_db=-8.5, pan=0.22)    # Blind stacked Finder boxes
    add_stereo(sfx, ui_notify, 3.429, gain_db=-7.8, pan=0.26)       # "Disk Almost Full - 6.2 GB Left" alert
    add_stereo(sfx, glitch_tick, 5.143, gain_db=-7.8, pan=-0.24)    # "Where is Passport_Scan.pdf?!" bubble
    add_stereo(sfx, plastic_tick, 6.857, gain_db=-12.0, pan=-0.15)
    add_stereo(sfx, plastic_tick, 7.429, gain_db=-11.5, pan=0.15)
    add_stereo(sfx, riser, 7.640, gain_db=-12.5)
    add_stereo(sfx, os_click, 8.571, gain_db=-5.0)                  # Cursor clicks right on "CLAP-HEY!"

    # -----------------------------------------------------------------------
    # ACT 2: WHAT IS CANOPY? — DROP 1 SLAM (9.143s - 16.000s)
    # -----------------------------------------------------------------------
    add_stereo(sfx, air_whoosh, 9.090, gain_db=-7.0)
    add_stereo(sfx, sub_drop, 9.143, gain_db=-11.2)
    add_stereo(sfx, glass_conf, 9.175, gain_db=-9.2)
    # 3 Plain-English Promise Pills pop on syncopated bass stabs & Beat 4 clap!
    add_stereo(sfx, hand_pop, 10.000, gain_db=-6.0, pan=-0.32)
    add_stereo(sfx, hand_pop, 10.571, gain_db=-6.0, pan=0.00)
    add_stereo(sfx, hand_pop, 10.857, gain_db=-5.5, pan=0.32)
    add_stereo(sfx, micro_pop, 13.714, gain_db=-9.5)

    # -----------------------------------------------------------------------
    # ACT 3: HOW IT SOLVES IT — YOUR VISUAL DESK (16.000s - 27.429s)
    # -----------------------------------------------------------------------
    add_stereo(sfx, fast_whoosh, 15.940, gain_db=-7.5)
    add_stereo(sfx, hand_pop, 16.000, gain_db=-7.2, pan=-0.28)

    # Click 1 (16.571s) -> Wire -> Japan_Summer_Trip & Downloads open side-by-side (17.143s)!
    add_stereo(sfx, os_click, 16.571, gain_db=-5.0, pan=-0.22)
    add_stereo(sfx, wire_swish, 16.605, gain_db=-9.2, pan=-0.05)
    add_stereo(sfx, hand_pop, 17.143, gain_db=-6.0, pan=0.04)

    # Animated File Drag Arc: Grab Flight_Tickets.pdf (18.286s) -> Glide -> Drop into Trip (19.429s)!
    add_stereo(sfx, os_click, 18.286, gain_db=-5.2, pan=-0.20)
    add_stereo(sfx, air_whoosh, 18.560, gain_db=-9.5, pan=0.00)
    add_stereo(sfx, hand_pop, 19.429, gain_db=-5.8, pan=0.06)
    add_stereo(sfx, glass_conf, 19.450, gain_db=-8.5, pan=0.06)

    # Click 2 (21.143s) -> Peek inside Hotel_Bookings.zip without unzipping (21.714s)!
    add_stereo(sfx, os_click, 21.143, gain_db=-5.0, pan=0.06)
    add_stereo(sfx, wire_swish, 21.175, gain_db=-9.2, pan=0.20)
    add_stereo(sfx, hand_pop, 21.714, gain_db=-5.8, pan=0.28)

    # Sticky Note slaps onto desk (23.429s) + Undo Anything pill (24.571s)
    add_stereo(sfx, paper_slap, 23.429, gain_db=-6.4, pan=0.26)
    add_stereo(sfx, ui_notify, 23.455, gain_db=-9.0, pan=0.26)
    add_stereo(sfx, micro_pop, 24.571, gain_db=-8.2, pan=0.00)

    # Pre-Chorus Breath-Silence Gap (26.857s - 27.429s)!
    add_stereo(sfx, stutter_cut, 26.900, gain_db=-9.8)

    # -----------------------------------------------------------------------
    # ACT 4: WHO IS IT FOR & WHERE IT FITS — 4 EVERYDAY PERSONAS (27.429s - 36.571s)
    # 1 Bar (2.286s) per Persona on the Anthemic Supersaw Chorus!
    # -----------------------------------------------------------------------
    add_stereo(sfx, sub_drop, 27.429, gain_db=-11.5)
    add_stereo(sfx, shutter, 27.429, gain_db=-8.5, pan=-0.18)

    add_stereo(sfx, air_whoosh, 29.660, gain_db=-8.2)
    add_stereo(sfx, hand_pop, 29.714, gain_db=-6.8, pan=-0.12)
    add_stereo(sfx, shutter, 29.730, gain_db=-9.0, pan=0.18)

    add_stereo(sfx, fast_whoosh, 31.950, gain_db=-8.2)
    add_stereo(sfx, paper_slap, 32.000, gain_db=-8.0, pan=0.14)
    add_stereo(sfx, hand_pop, 32.015, gain_db=-7.2, pan=-0.14)

    add_stereo(sfx, air_whoosh, 34.230, gain_db=-8.2)
    add_stereo(sfx, hand_pop, 34.286, gain_db=-6.8, pan=0.12)
    add_stereo(sfx, shutter, 34.300, gain_db=-8.8, pan=0.18)

    # -----------------------------------------------------------------------
    # ACT 5: WHEN #1 — MAC FEELS FULL -> 1-CLICK PULSE & MENU BAR (36.571s - 43.429s)
    # -----------------------------------------------------------------------
    add_stereo(sfx, air_whoosh, 36.520, gain_db=-7.5)
    add_stereo(sfx, pulse_chime, 36.571, gain_db=-7.8)
    # Cursor clicks "✨ Clean 18.4 GB Safely" at 38.857s -> Freed chime at 40.000s!
    add_stereo(sfx, os_click, 38.857, gain_db=-4.5, pan=0.24)
    add_stereo(sfx, hand_pop, 38.875, gain_db=-5.6, pan=0.24)
    add_stereo(sfx, apple_chime, 40.000, gain_db=-6.6, pan=0.20)
    # Menu Bar HUD pop ticks during whisper breakdown (41.143s, 41.714s)
    add_stereo(sfx, plastic_tick, 41.143, gain_db=-7.4, pan=0.22)
    add_stereo(sfx, plastic_tick, 41.714, gain_db=-7.4, pan=0.26)

    # -----------------------------------------------------------------------
    # ACT 6: WHEN #2 — UNPLUGGED USB DRIVE -> ⌥SPACE SEARCH (43.429s - 52.571s)
    # -----------------------------------------------------------------------
    add_stereo(sfx, fast_whoosh, 43.375, gain_db=-7.5)
    add_stereo(sfx, usb_unplug, 43.429, gain_db=-6.8, pan=-0.26)    # Tactile USB Unplug Click!
    add_stereo(sfx, typing, 43.820, gain_db=-4.5, pan=0.08)         # Rapid typing "passport" up the riser!
    add_stereo(sfx, spacebar, 45.620, gain_db=-5.8, pan=0.12)

    # 45.714s FINAL SUPERSAW CLIMAX DROP SLAM -> Instant Unplugged USB Hit + Apps + Math!
    add_stereo(sfx, sub_drop, 45.714, gain_db=-10.8)
    add_stereo(sfx, glass_conf, 45.714, gain_db=-7.2, pan=0.14)
    for r_i, t_r in enumerate([45.714, 46.000, 46.286]):
        add_stereo(sfx, micro_pop, t_r, gain_db=-7.8 - r_i * 0.4, pan=0.14)
    add_stereo(sfx, hand_pop, 48.000, gain_db=-6.4, pan=0.26)       # Everyday Math & App Launch card
    add_stereo(sfx, ui_notify, 49.714, gain_db=-8.5, pan=0.22)

    # -----------------------------------------------------------------------
    # ACT 7: IRRESISTIBLE DOWNLOAD CLOSE (52.571s) & 54.857s BUTTON HIT -> 60.000s
    # -----------------------------------------------------------------------
    add_stereo(sfx, air_whoosh, 52.515, gain_db=-7.2)
    add_stereo(sfx, hand_pop, 52.571, gain_db=-6.4)                 # Canopy Emblem & Headline slam
    add_stereo(sfx, micro_pop, 53.429, gain_db=-7.6)                # Free Forever · 30s Setup chips
    add_stereo(sfx, hand_pop, 54.000, gain_db=-6.6)                 # Download Free CTA pill
    # 54.857s = Source 91.464s Hard-Stop Boom-Clap Button Hit + Reverb Ring-Out to 60.000s!
    add_stereo(sfx, sub_drop, 54.857, gain_db=-11.8)
    add_stereo(sfx, crystal_win, 54.857, gain_db=-10.0)

    # Subtle -2.2 dB foley pocket ducking on music bed only during dense UI foley
    duck = np.ones(N_SAMPLES, dtype=np.float64)
    for d_start, d_end, depth in [
        (38.80, 40.45, 0.20),  # 1-Click 18.4 GB Clean click + chime
        (43.78, 45.68, 0.23),  # Rapid typing "passport"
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
    print("Cutting 60.000s (1:00) 105.0 BPM commercial score + mixing 21 Search FX everyday foley layers...")
    mix = build_sfx_and_mix()
    write_wav_24bit(RAW_WAV, mix)
    print(f"Wrote raw 24-bit WAV: {RAW_WAV.name} ({RAW_WAV.stat().st_size / 1e6:.2f} MB)")
    master_to_house_lufs(RAW_WAV, MASTER_WAV)
    print(f"Wrote mastered 24-bit WAV: {MASTER_WAV.name} ({MASTER_WAV.stat().st_size / 1e6:.2f} MB)")
