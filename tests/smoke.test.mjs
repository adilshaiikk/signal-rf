import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const DspEngine = require('../dsp-engine.js');

const root = path.resolve(import.meta.dirname, '..');

test('index.html has honest simulated RF telemetry and default Fs=128 Hz, N=256, Δf=0.500 Hz', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /Simulated RF Signal/);
  assert.match(html, /SIMULATED RF/);
  assert.match(html, /NO SDR HARDWARE/);
  assert.doesNotMatch(html, /PLL LOCKED/);
  assert.doesNotMatch(html, /CH-A: LIVE/);
  assert.match(html, /Normalized Magnitude \(Linear \/ dBFS rel\.\)/);
  assert.doesNotMatch(html, /FFT MAGNITUDE \(dBm\)/);
  assert.match(html, /Fs:\s*128\s*Hz/);
  assert.match(html, /N:\s*256/);
  assert.match(html, /Δf:\s*0\.500\s*Hz/);
  assert.match(html, /IF BASEBAND/);
  assert.match(html, /id="ctrl-fs"/);
  assert.match(html, /id="ctrl-fft-n"/);
  assert.match(html, /id="ctrl-dft-compare"/);
  assert.match(html, /id="btn-pause"/);
  assert.match(html, /value="rectangular"/);
  assert.match(html, /value="hann"/);
  assert.match(html, /value="hamming"/);
  assert.match(html, /value="blackman"/);
});

test('Cooley-Tukey Radix-2 FFT matches O(N^2) DFT across power-of-2 sizes', () => {
  for (const N of [64, 128, 256, 512]) {
    const Fs = 128;
    const samples = new Float64Array(N);
    for (let n = 0; n < N; n++) {
      samples[n] =
        0.7 * Math.sin((2 * Math.PI * 14.5 * n) / Fs) +
        0.3 * Math.cos((2 * Math.PI * 37.0 * n) / Fs) +
        0.1;
    }
    const { window, coherentGain } = DspEngine.fillWindow('hann', N);
    const windowed = new Float64Array(N);
    for (let n = 0; n < N; n++) windowed[n] = samples[n] * window[n];

    const fftMags = DspEngine.computeFftMagnitude(windowed, N, coherentGain);
    const dftMags = DspEngine.computeDftMagnitude(windowed, N, coherentGain);
    const maxDiff = DspEngine.computeMaxDiff(fftMags, dftMags);
    assert.ok(maxDiff < 1e-11, `FFT vs DFT max diff too large for N=${N}: ${maxDiff}`);
  }
});

test('FFT peaks at expected bin and recovers unit tone amplitude with coherent gain compensation', () => {
  const Fs = 128;
  const N = 256;
  const toneHz = 16; // bin = (16 * 256) / 128 = 32
  const expectedBin = (toneHz * N) / Fs;
  const raw = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    raw[n] = Math.sin((2 * Math.PI * toneHz * n) / Fs);
  }

  for (const winType of ['rectangular', 'hann', 'hamming', 'blackman']) {
    const { window, coherentGain } = DspEngine.fillWindow(winType, N);
    const windowed = new Float64Array(N);
    for (let n = 0; n < N; n++) windowed[n] = raw[n] * window[n];

    const mags = DspEngine.computeFftMagnitude(windowed, N, coherentGain);
    let peakBin = 0;
    for (let k = 1; k < mags.length; k++) {
      if (mags[k] > mags[peakBin]) peakBin = k;
    }
    assert.equal(peakBin, expectedBin, `Expected peak at bin ${expectedBin} for ${winType}`);
    assert.ok(
      Math.abs(mags[peakBin] - 1.0) < 0.02,
      `Expected coherent-gain compensated amplitude ~1.0 for ${winType}, got ${mags[peakBin]}`
    );
  }
});

test('Window coherent gains match analytical values and reuse pre-allocated buffers', () => {
  const N = 256;
  const preAlloc = new Float64Array(N);

  const rect = DspEngine.fillWindow('rectangular', N, preAlloc);
  assert.equal(rect.window, preAlloc);
  assert.equal(rect.coherentGain, 1.0);

  const hann = DspEngine.fillWindow('hann', N, preAlloc);
  assert.ok(Math.abs(hann.coherentGain - 0.5) < 0.005);

  const hamming = DspEngine.fillWindow('hamming', N, preAlloc);
  assert.ok(Math.abs(hamming.coherentGain - 0.54) < 0.005);

  const blackman = DspEngine.fillWindow('blackman', N, preAlloc);
  assert.ok(Math.abs(blackman.coherentGain - 0.42) < 0.005);

  const outMags = new Float64Array((N >> 1) + 1);
  const scratchRe = new Float64Array(N);
  const scratchIm = new Float64Array(N);
  const res = DspEngine.computeFftMagnitude(preAlloc, N, blackman.coherentGain, outMags, scratchRe, scratchIm);
  assert.equal(res, outMags);
});

test('computeSnrDb calculates exact 10*log10(P_signal / P_noise) and handles edge cases', () => {
  const N = 256;
  const sig = new Float64Array(N);
  const noi = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    sig[n] = Math.sin((2 * Math.PI * 8 * n) / N); // P_signal = 0.5
    noi[n] = 0.1; // P_noise = 0.01
  }
  const expectedSnr = 10 * Math.log10(0.5 / 0.01); // ~16.9897 dB
  const snr = DspEngine.computeSnrDb(sig, noi, N);
  assert.ok(Math.abs(snr - expectedSnr) < 1e-12);

  const zeroBuf = new Float64Array(N);
  assert.equal(DspEngine.computeSnrDb(sig, zeroBuf, N), Infinity);
  assert.equal(DspEngine.computeSnrDb(zeroBuf, noi, N), -Infinity);
  assert.throws(() => DspEngine.computeFftMagnitude(new Float64Array(192), 192), RangeError);
  assert.throws(() => DspEngine.computeFftMagnitude(new Float64Array(100), 128), RangeError);
  assert.throws(() => DspEngine.computeDftMagnitude(new Float64Array(100), 128), RangeError);
});

test('app.js removes fake Math.sin SNR and implements AM/FM/PULSE WebAudio modes', () => {
  const js = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.doesNotMatch(js, /Math\.sin\(state\.freq/);
  assert.match(js, /Dsp\.computeSnrDb/);
  assert.match(js, /Dsp\.computeFftMagnitude/);
  assert.match(js, /state\.mod === 'AM'/);
  assert.match(js, /state\.mod === 'PULSE'/);
  assert.match(js, /pulseShaper/);
});

test('Sprint 5: FFT/DFT parity at N=1024 and accurate Nyquist bin k=N/2', () => {
  const N = 1024;
  const sig = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    // Mix DC, bin 64, and Nyquist bin N/2
    sig[n] = 0.25 + 1.0 * Math.cos((2 * Math.PI * 64 * n) / N) + 0.5 * Math.cos(Math.PI * n);
  }
  const fftMags = DspEngine.computeFftMagnitude(sig, N, 1.0);
  const dftMags = DspEngine.computeDftMagnitude(sig, N, 1.0);
  assert.equal(fftMags.length, N / 2 + 1);
  assert.equal(dftMags.length, N / 2 + 1);
  assert.ok(DspEngine.computeMaxDiff(fftMags, dftMags) < 1e-10);
  assert.ok(Math.abs(fftMags[0] - 0.25) < 1e-10);
  assert.ok(Math.abs(fftMags[64] - 1.0) < 1e-10);
  assert.ok(Math.abs(fftMags[N / 2] - 0.5) < 1e-10);
});

test('Sprint 5: FIR Low-Pass and Band-Pass filters match analytical frequency response', () => {
  const fs = 256;
  const lpf = DspEngine.designFirLowPass(32, fs, 41);
  const dcGain = DspEngine.computeFirFrequencyResponse(lpf, 0, fs);
  const stopGain = DspEngine.computeFirFrequencyResponse(lpf, 96, fs);
  assert.ok(Math.abs(dcGain - 1.0) < 1e-6, `LPF DC gain ${dcGain}`);
  assert.ok(stopGain < 0.05, `LPF stopband gain ${stopGain} too high`);

  const bpf = DspEngine.designFirBandPass(32, 64, fs, 51);
  const passGain = DspEngine.computeFirFrequencyResponse(bpf, 48, fs);
  const lowStop = DspEngine.computeFirFrequencyResponse(bpf, 4, fs);
  assert.ok(Math.abs(passGain - 1.0) < 1e-6, `BPF passband gain ${passGain}`);
  assert.ok(lowStop < 0.1, `BPF low stopband gain ${lowStop} too high`);
});

test('Sprint 5: AM, FM, and PULSE demodulation reconstruct baseband signals', () => {
  const fs = 256;
  const N = 256;
  const fc = 48;
  const fm = 4;

  // AM: (0.6 + 0.4 * cos(2*pi*fm*t)) * cos(2*pi*fc*t)
  const amSig = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    const t = n / fs;
    amSig[n] = (0.6 + 0.4 * Math.cos(2 * Math.PI * fm * t)) * Math.cos(2 * Math.PI * fc * t);
  }
  const amEnv = DspEngine.demodulateAM(amSig, fs, fc);
  // Check steady-state region (skipping FIR transient)
  let minEnv = Infinity;
  let maxEnv = -Infinity;
  for (let n = 30; n < N - 10; n++) {
    if (amEnv[n] < minEnv) minEnv = amEnv[n];
    if (amEnv[n] > maxEnv) maxEnv = amEnv[n];
  }
  assert.ok(maxEnv > 0.85 && minEnv < 0.35, `AM envelope range [${minEnv}, ${maxEnv}]`);

  // FM: cos(2*pi*fc*t + (dev/fm)*sin(2*pi*fm*t))
  const dev = 8;
  const fmSig = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    const t = n / fs;
    fmSig[n] = Math.cos(2 * Math.PI * fc * t + (dev / fm) * Math.sin(2 * Math.PI * fm * t));
  }
  const fmOut = DspEngine.demodulateFM(fmSig, fs, fc, dev);
  let maxFm = -Infinity;
  let minFm = Infinity;
  for (let n = 30; n < N - 10; n++) {
    if (fmOut[n] > maxFm) maxFm = fmOut[n];
    if (fmOut[n] < minFm) minFm = fmOut[n];
  }
  assert.ok(maxFm > 0.6 && minFm < -0.6, `FM demod range [${minFm}, ${maxFm}]`);

  // PULSE: gated carrier
  const pulseSig = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    const gate = n >= 64 && n < 192 ? 1 : 0;
    pulseSig[n] = gate * Math.cos((2 * Math.PI * fc * n) / fs);
  }
  const pulseOut = DspEngine.demodulatePulse(pulseSig, fs, fc, 0.35);
  assert.equal(pulseOut[128], 1);
  assert.equal(pulseOut[32], 0);
});

test('Sprint 5: Nyquist aliasing bounds and RangeError input guards', () => {
  assert.equal(DspEngine.clampToNyquist(100, 128, 0.95), 128 * 0.5 * 0.95);
  assert.ok(DspEngine.constrainFmDeviation(50, 40, 128) <= 128 * 0.5 * 0.96 - 50);
  const pulseVal = DspEngine.generateBandLimitedPulse(0.1, 4, 128, 0.5);
  assert.ok(pulseVal >= 0 && pulseVal <= 1);

  assert.throws(() => DspEngine.computeFftMagnitude(new Float64Array(4), 1), RangeError);
  assert.throws(() => DspEngine.computeFftMagnitude(new Float64Array(6), 6), RangeError);
  assert.throws(() => DspEngine.computeDftMagnitude(new Float64Array(6), 6), RangeError);
  assert.throws(() => DspEngine.magnitudeToDbfsRel(0.5, 0), RangeError);
  assert.throws(() => DspEngine.magnitudeToDbfsRel(0.5, 10), RangeError);
});

test('Sprint 5: app.js short-circuits paused idle render and uses ImageData for waterfall', () => {
  const js = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(js, /if\s*\(state\.paused\s*&&\s*!state\.dspDirty\s*&&\s*!state\.wfDirty\)/);
  assert.match(js, /createImageData/);
  assert.match(js, /putImageData/);
});


test('FM demodulator preserves the sign of instantaneous frequency deviation', () => {
  const fs = 256;
  const N = 512;
  const carrierHz = 48;
  const modHz = 4;
  const deviationHz = 8;
  const input = new Float64Array(N);

  for (let n = 0; n < N; n++) {
    const t = n / fs;
    input[n] = Math.cos(
      2 * Math.PI * carrierHz * t +
      (deviationHz / modHz) * Math.sin(2 * Math.PI * modHz * t)
    );
  }

  const output = DspEngine.demodulateFM(input, fs, carrierHz, deviationHz);
  // The 21-tap symmetric FIR introduces a 10-sample group delay.
  let dot = 0;
  let energy = 0;
  for (let n = 40; n < N - 20; n++) {
    const expected = Math.cos(2 * Math.PI * modHz * (n - 10) / fs);
    dot += output[n] * expected;
    energy += expected * expected;
  }
  const correlation = dot / energy;
  assert.ok(correlation > 0.55, `Expected positive FM deviation correlation, got ${correlation}`);
});


test('FM deviation constraint rejects non-finite and out-of-range inputs safely', () => {
  assert.equal(DspEngine.constrainFmDeviation(NaN, 5, 128), 0);
  assert.equal(DspEngine.constrainFmDeviation(20, Infinity, 128), 0);
  assert.equal(DspEngine.constrainFmDeviation(20, 5, 0), 0);
  assert.equal(DspEngine.constrainFmDeviation(20, 5, 128, 0), 0);
  assert.equal(DspEngine.constrainFmDeviation(20, 5, 128, 1.1), 0);
  assert.equal(DspEngine.constrainFmDeviation(20, 5, 128, 0.9), 5);
});
