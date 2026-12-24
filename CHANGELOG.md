# Changelog

All notable changes to this project will be documented in this file.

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
