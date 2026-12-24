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

  const outMags = new Float64Array(N >> 1);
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
