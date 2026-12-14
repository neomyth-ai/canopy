# Music & Sound Effects Licence Notes — Canopy 60s Everyday Commercial (`v2.7.0`)

## 1. Musical Score (`105.0 BPM` Custom `60.000s` Multi-Act Commercial Cut)
- **Source Track:** User-supplied NeoMyth studio reference track (`M01_Uploaded_FutureBass_105bpm.mp3`, `105.0 BPM`, stereo) edited in `promo_ad/build_audio.py` into a harmonically phase-locked **`60.000s`** (`1:00`) 7-act commercial arc using `22 ms` pre-downbeat equal-power crossfades (*4-Bar Atmospheric Intro → 8-Bar Drop 1 Groove & Pre-Chorus Breath Gap → 4-Bar Anthemic Supersaw Chorus → Post-Chorus Melt, Whisper Breakdown & 2-Bar Sweeping Riser → 4-Bar Final Supersaw Climax & `54.857s` Hard-Stop Boom-Clap Button Hit + Reverb Ring-Out*).
- **Repository Hygiene:** Raw music & SFX stem binaries in `promo_ad/sfx_used/` and `promo_ad/*.wav` are gitignored so third-party raw audio stems are never exposed separately in the public MIT repository.

## 2. Tactile Everyday & Motion Foley (Curated via NeoMyth.ai **Search FX** LAION-CLAP Engine)
Pulled from NeoMyth's licensed studio sound library (`13,705` audio-indexed files) via **Search FX** (`--sfx-run sfx layers`):
- **Audio Arcade · 49. Mechanical:** `41 MECHANICAL` (`SFX21_USB_Unplug_Click.mp3` — physical USB backup drive unplug click)
- **344 Audio · Organic User Interface (Sonniss GDC 2021–2023):** `UIMisc_User Interface Vocalisation, Robotic, Futuristic_16` (`SFX20_Pulse_Organic_Chime.wav`)
- **Rogue Waves · Kawaii UI (Sonniss GDC 2024):** `UIClick_Operating System UI Cursor`, `UIClick_Hand Pop UI Diminished 1`
- **Tone Manufacture · Glitch UI (Sonniss GDC 2018):** `TM_GLITCH UI_Pops dry_25`, `TM_GLITCH UI_Glitches dry_53`
- **Doex Studio · Qantum UI (Sonniss GDC 2024):** `UI_Select_Plastic_05`
- **Soundrangers & SmartSoundFX (Sonniss GDC 2018 / 2020):** `texture_whoosh_02_fast_02`, `WHOOSH AIR Steady Smooth_02`, `CAMERA Minolta 505 Shutter`
- **SoundBits · Electric Typewriters (Sonniss GDC 2017):** `R300_Keyboard_Space-Bar_07` + mechanical keystroke burst
- **Chris Logsdon / Sound Ex Machina / SoundMorph (Sonniss GDC 2015–2019):** `Success 2a`, `Notification_Bridge Operation 01`, `confirm_beepy_02`
- **Audio Arcade & Cinematic Packs:** `21 Paper` sticky-note slap, `9 Risers`, `Cinematic Sub Drop - 02`, `T10` stutter cut, `6 - whoosh swoosh - short`

## 3. Broadcast Loudness Mastering Spec (`neomyth-house-rules` §2 & §16)
- **Sample Rate / Bit Depth:** `48,000 Hz`, `24-bit Stereo` (`pcm_s24le` master WAV; `256 kbps` AAC-LC in final MP4)
- **Target Loudness:** **`-16.0 LUFS` integrated** / **`≤ -1.0 dBTP` true peak** (`alimiter=limit=-1.2dB:level=false:attack=3:release=50`)
