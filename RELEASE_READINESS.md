# SIGNAL — Release Readiness

**Status:** Draft PR preparation; no release or deployment performed.

## Version
- Current package metadata: **1.4.0**.
- Zero-dependency browser application.
- Product is an RF/DSP simulation and does not interface with SDR hardware.

## Build and test
```bash
npm test
python -m http.server 8092
```

## Release verification
- Verify Radix-2 FFT against DFT references over multiple supported lengths.
- Test DC, Nyquist, single-bin tones, off-bin tones and zero input.
- Verify window coherent-gain compensation.
- Verify FIR low-pass and band-pass response characteristics.
- Test SNR calculations with known signal/noise buffers and edge cases.
- Test AM, FM and pulse demodulation with synthetic signals.
- Validate sample-rate and Nyquist guards at all UI-supported boundaries.
- Profile maximum FFT sizes and sustained animation-frame behavior.
- Ensure the UI consistently labels generated signals as simulated and does not imply physical RF reception.
- Verify keyboard accessibility, contrast and reduced-motion behavior.

## Known release gates
- Numerical results require independent reference checks.
- Performance claims must state FFT size, sample rate and runtime.
- Re-run CI against the latest PR head before promotion.

No merge, draft-to-ready transition, tag, release or deployment is authorized.
