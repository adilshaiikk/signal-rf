# SIGNAL — Radio-Frequency Control Interface

![SIGNAL](https://img.shields.io/badge/SIGNAL-RF%20Control%20System-00f0ff?style=flat-square)
![Zero Dependencies](https://img.shields.io/badge/dependencies-zero-8b5cf6?style=flat-square)
![License: MIT](https://img.shields.io/badge/License-MIT-green.svg?style=flat-square)

**SIGNAL** is an industrial, retro-futuristic Radio-Frequency (RF) control interface featuring real-time Canvas waveform rendering, spectrum analysis, and a live spectrogram waterfall.

## Features
- **Live Waveform & Spectrum Analyzer**: 60fps Canvas oscilloscope and frequency-domain FFT-style spectrum display.
- **Spectrogram Waterfall**: Real-time scrolling thermal/cyan waterfall of signal intensity over time.
- **Interactive Frequency Tuner Dial**: Fine-tune carrier frequency and signal gain.
- **Modulation Controls**: Switch between `AM`, `FM`, and `PULSE` modulation modes.
- **Interactive Telemetry Terminal**: Log feed and command interface for RF diagnostics.

## Quick Start
Open `index.html` directly in any modern browser, or serve locally:
```bash
python -m http.server 8092
```
Then visit `http://127.0.0.1:8092`.
