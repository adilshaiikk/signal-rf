# SIGNAL — Radio-Frequency Control Interface

![SIGNAL](https://img.shields.io/badge/SIGNAL-RF%20Control%20System-00f0ff?style=flat-square)
![Zero Dependencies](https://img.shields.io/badge/dependencies-zero-8b5cf6?style=flat-square)
![License: MIT](https://img.shields.io/badge/License-MIT-green.svg?style=flat-square)

**SIGNAL** is an industrial, retro-futuristic simulated Radio-Frequency (RF) control interface featuring a Cooley-Tukey Radix-2 FFT DSP engine, real-time Canvas waveform oscilloscope, spectrum analyzer, and scrolling spectrogram waterfall.

> **Simulation Notice**: SIGNAL runs purely in-browser with synthesized IF baseband signals (`NO SDR HARDWARE` / `SIMULATED RF`). RF dial frequencies (`88–108 MHz`, `162.55 MHz`, `915 MHz`, `8.4 GHz`) are mapped to an IF baseband simulation range (`12–34 Hz` at `Fs = 128 Hz`).

## Features
- **Cooley-Tukey Radix-2 FFT & DFT Comparison Mode (`dsp-engine.js`)**: Power-of-2 FFT (`N = 256`, `Fs = 128 Hz`, `Δf = 0.500 Hz` by default) with configurable `Fs` (`64–512 Hz`), power-of-2 `N` (`64–1024`), and live `Max |FFT − DFT|` numerical diff readout.
- **Windowing & Coherent Gain Compensation**: `Rectangular`, `Hann`, `Hamming`, and `Blackman` windows with coherent gain compensation and Linear / `dBFS rel.` spectrum scaling.
- **Buffer-Computed SNR**: Real `10 * log10(P_signal / P_noise)` computed from separated signal and noise `Float64Array` buffers.
- **Zero-GC `rAF` Loop & Pause Toggle**: Pre-allocated typed-array reuse across frames and a `PAUSE`/`RESUME` toggle for inspecting frozen spectra.
- **AM / FM / PULSE WebAudio Carrier Synth**: Mode-accurate WebAudio modulation (amplitude modulation, frequency modulation, and duty-cycle pulse gating via `WaveShaperNode`).
- **Interactive Telemetry Terminal**: Log feed and command console (`tune`, `mod`, `pause`, `scan`, `mute`, `audio`, `clear`).

## Quick Start
Open `index.html` directly in any modern browser, or serve locally:
```bash
python -m http.server 8092
```
Then visit `http://127.0.0.1:8092`.

## Tests
```bash
node --check dsp-engine.js
node --check app.js
node --test tests/smoke.test.mjs
```
