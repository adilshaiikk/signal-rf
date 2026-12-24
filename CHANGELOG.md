# Changelog

All notable changes to this project will be documented in this file.

## [1.4.0] - 2026-12-24

### Added
- Extracted pure DSP engine (`dsp-engine.js`) implementing Cooley-Tukey Radix-2 FFT (power-of-2 `N`, default `N=256`, `Fs=128 Hz`, `Δf=0.500 Hz`).
- Added DFT Comparison Mode (`#ctrl-dft-compare`) showing live `Max |FFT−DFT|` numerical error readout.
- Added configurable `Fs` (`64–512 Hz`) and power-of-2 `N` (`64–1024`) selectors with live `Δf = Fs/N` readout.
- Added `Rectangular`, `Hann`, `Hamming`, and `Blackman` windows with coherent gain compensation and Linear / `dBFS rel.` Y-axis scale toggle.
- Added `PAUSE`/`RESUME` toggle (`#btn-pause` and terminal `pause` command) and pre-allocated `Float64Array` buffer reuse inside `requestAnimationFrame`.
- Added unit tests for FFT vs DFT agreement, known-tone frequency bin & amplitude recovery, window coherent gain, and buffer-based SNR computation.

### Fixed
- Replaced fake `Math.sin` SNR calculation with real `10*log10(P_signal / P_noise)` computed from separated signal and noise buffers.
- Relabeled spectrum Y-axis honestly to `Normalized Magnitude (Linear / dBFS rel.)` instead of `(dBm)` and added Y-axis / IF frequency axis labels.
- Replaced hardcoded `PLL LOCKED` / `CH-A: LIVE` telemetry badges with `SIMULATED RF` / `NO SDR HARDWARE` and clarified IF baseband scaling in the UI.
- Updated WebAudio synthesizer so `AM`, `FM`, and `PULSE` modes each drive accurate modulation topologies (AM gain LFO, FM pitch LFO, and `WaveShaperNode` duty-cycle pulse gating).

## [1.3.0] - 2026-12-24

### Added
- Responsive mobile breakpoints (`@media (max-width: 768px)`) for smaller viewports
- `@media (prefers-reduced-motion: reduce)` support for accessibility

## [1.2.0] - 2026-12-24

### Fixed
- Fixed undefined `--phosphor` CSS variable on `#btn-audio.active` (replaced with `--emerald`)
- Fixed auto-scan stalling on narrow-span bands (e.g., NOAA) by preserving sub-0.01 MHz frequency precision
- Clamped animation frame `dt` to 0.1s to prevent phase and scan jumps when returning from background tabs

## [1.1.0] - 2026-12-24

### Added
- RF band presets: NOAA (162.55 MHz), LoRa (915 MHz), and Deep Space (8.4 GHz) with dynamic band scaling and GHz/MHz display
- Optional WebAudio API carrier tone synthesizer toggle (muted by default) with live modulation and noise floor audio
- Terminal `audio` command to toggle the carrier tone synthesizer

## [1.0.0] - 2026-12-24

### Added
- Live 60fps Canvas waveform oscilloscope and frequency-domain spectrum analyzer
- Real-time scrolling spectrogram waterfall display
- Interactive frequency tuner dial and signal gain controls
- Modulation mode switching (`AM`, `FM`, `PULSE`)
- Interactive telemetry terminal for RF diagnostics
