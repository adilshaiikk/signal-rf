(function (global) {
  'use strict';

  function isPowerOfTwo(n) {
    return Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0;
  }

  function fillWindow(type, N, outBuf) {
    const win = outBuf && outBuf.length >= N ? outBuf : new Float64Array(N);
    if (N === 1) {
      win[0] = 1;
      return { window: win, coherentGain: 1 };
    }
    const denom = N - 1;
    let sum = 0;

    if (type === 'rectangular') {
      for (let n = 0; n < N; n++) {
        win[n] = 1;
        sum += 1;
      }
    } else if (type === 'hamming') {
      for (let n = 0; n < N; n++) {
        const w = 0.54 - 0.46 * Math.cos((2 * Math.PI * n) / denom);
        win[n] = w;
        sum += w;
      }
    } else if (type === 'blackman') {
      for (let n = 0; n < N; n++) {
        const a = (2 * Math.PI * n) / denom;
        const w = 0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a);
        win[n] = w;
        sum += w;
      }
    } else {
      // default: hann
      for (let n = 0; n < N; n++) {
        const w = 0.5 * (1 - Math.cos((2 * Math.PI * n) / denom));
        win[n] = w;
        sum += w;
      }
    }

    return {
      window: win,
      coherentGain: sum / N,
    };
  }

  function computeCoherentGain(win, N = win.length) {
    if (!N) return 1;
    let sum = 0;
    for (let i = 0; i < N; i++) sum += win[i];
    return sum / N;
  }

  const twiddleCache = new Map();

  function getTwiddles(N) {
    let entry = twiddleCache.get(N);
    if (entry) return entry;
    const half = N >> 1;
    const cos = new Float64Array(half);
    const sin = new Float64Array(half);
    const angleStep = (-2 * Math.PI) / N;
    for (let k = 0; k < half; k++) {
      const angle = k * angleStep;
      cos[k] = Math.cos(angle);
      sin[k] = Math.sin(angle);
    }
    entry = { cos, sin };
    twiddleCache.set(N, entry);
    return entry;
  }

  function fftRadix2(re, im, N = re.length) {
    if (!isPowerOfTwo(N)) {
      throw new RangeError(`FFT length N must be a power of 2 >= 2 (got ${N})`);
    }
    if (!re || !im || re.length < N || im.length < N) {
      throw new RangeError(`FFT real/imag buffers must have length >= N (${N})`);
    }

    // Bit-reversal permutation
    let j = 0;
    for (let i = 1; i < N; i++) {
      let bit = N >> 1;
      while (j & bit) {
        j ^= bit;
        bit >>= 1;
      }
      j ^= bit;
      if (i < j) {
        const tmpRe = re[i];
        re[i] = re[j];
        re[j] = tmpRe;

        const tmpIm = im[i];
        im[i] = im[j];
        im[j] = tmpIm;
      }
    }

    const { cos: twCos, sin: twSin } = getTwiddles(N);

    // Cooley-Tukey decimation-in-time butterfly stages
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1;
      const stride = N / size;
      for (let start = 0; start < N; start += size) {
        for (let k = 0; k < half; k++) {
          const twIdx = k * stride;
          const wr = twCos[twIdx];
          const wi = twSin[twIdx];

          const evenIdx = start + k;
          const oddIdx = evenIdx + half;

          const tr = wr * re[oddIdx] - wi * im[oddIdx];
          const ti = wr * im[oddIdx] + wi * re[oddIdx];

          re[oddIdx] = re[evenIdx] - tr;
          im[oddIdx] = im[evenIdx] - ti;
          re[evenIdx] += tr;
          im[evenIdx] += ti;
        }
      }
    }
  }

  function computeFftMagnitude(
    samples,
    N = samples.length,
    coherentGain = 1.0,
    outMags,
    scratchRe,
    scratchIm
  ) {
    if (!isPowerOfTwo(N)) {
      throw new RangeError(`FFT length N must be a power of 2 >= 2 (got ${N})`);
    }
    if (!samples || samples.length < N) {
      throw new RangeError(`Input sample buffer length must be >= N (${N})`);
    }
    const half = N >> 1;
    const bins = half + 1;
    const mags = outMags && outMags.length >= bins ? outMags : new Float64Array(bins);
    const re = scratchRe && scratchRe.length >= N ? scratchRe : new Float64Array(N);
    const im = scratchIm && scratchIm.length >= N ? scratchIm : new Float64Array(N);

    for (let i = 0; i < N; i++) {
      re[i] = samples[i];
      im[i] = 0;
    }

    fftRadix2(re, im, N);

    const cg = coherentGain > 0 ? coherentGain : 1;
    const dcDenom = N * cg;
    mags[0] = Math.hypot(re[0], im[0]) / dcDenom;
    for (let k = 1; k < half; k++) {
      mags[k] = (2 * Math.hypot(re[k], im[k])) / dcDenom;
    }
    mags[half] = Math.hypot(re[half], im[half]) / dcDenom;
    return mags;
  }

  function computeDftMagnitude(samples, N = samples.length, coherentGain = 1.0, outMags) {
    if (!isPowerOfTwo(N)) {
      throw new RangeError(`DFT length N must be a power of 2 >= 2 (got ${N})`);
    }
    if (!samples || samples.length < N) {
      throw new RangeError(`Input sample buffer length must be >= N (${N})`);
    }
    const half = N >> 1;
    const bins = half + 1;
    const mags = outMags && outMags.length >= bins ? outMags : new Float64Array(bins);
    const cg = coherentGain > 0 ? coherentGain : 1;
    const denom = N * cg;

    for (let k = 0; k < bins; k++) {
      let re = 0;
      let im = 0;
      for (let n = 0; n < N; n++) {
        const angle = (2 * Math.PI * k * n) / N;
        re += samples[n] * Math.cos(angle);
        im -= samples[n] * Math.sin(angle);
      }
      const scale = k === 0 || k === half ? 1 / denom : 2 / denom;
      mags[k] = Math.hypot(re, im) * scale;
    }
    return mags;
  }

  function computeMaxDiff(a, b, len = Math.min(a.length, b.length)) {
    let maxDiff = 0;
    for (let i = 0; i < len; i++) {
      const d = Math.abs(a[i] - b[i]);
      if (d > maxDiff) maxDiff = d;
    }
    return maxDiff;
  }

  function computeSnrDb(signalBuf, noiseBuf, len = Math.min(signalBuf.length, noiseBuf.length)) {
    if (!len) return -Infinity;
    let pSignal = 0;
    let pNoise = 0;
    for (let i = 0; i < len; i++) {
      const s = signalBuf[i];
      const n = noiseBuf[i];
      pSignal += s * s;
      pNoise += n * n;
    }
    pSignal /= len;
    pNoise /= len;
    if (pSignal <= 0) return -Infinity;
    if (pNoise <= 0) return Infinity;
    return 10 * Math.log10(pSignal / pNoise);
  }

  function magnitudeToDbfsRel(mag, floorDb = -60) {
    if (!Number.isFinite(floorDb) || floorDb >= 0) {
      throw new RangeError(`floorDb must be a finite negative number (got ${floorDb})`);
    }
    const db = 20 * Math.log10(Math.max(mag, 1e-6));
    const clamped = Math.max(floorDb, Math.min(0, db));
    return {
      db: clamped,
      norm: (clamped - floorDb) / Math.abs(floorDb),
    };
  }

  function clampToNyquist(freqHz, fs, margin = 0.95) {
    if (!Number.isFinite(freqHz) || !Number.isFinite(fs) || fs <= 0) return 0;
    const maxFreq = fs * 0.5 * margin;
    return Math.max(0, Math.min(maxFreq, freqHz));
  }

  function constrainFmDeviation(carrierHz, devHz, fs, margin = 0.96) {
    if (
      !Number.isFinite(carrierHz) || carrierHz < 0 ||
      !Number.isFinite(devHz) || devHz < 0 ||
      !Number.isFinite(fs) || fs <= 0 ||
      !Number.isFinite(margin) || margin <= 0 || margin > 1
    ) return 0;
    const nyquistLimit = fs * 0.5 * margin;
    const maxUp = Math.max(0, nyquistLimit - carrierHz);
    const maxDown = Math.max(0, carrierHz);
    return Math.max(0, Math.min(devHz, maxUp, maxDown));
  }

  function generateBandLimitedPulse(t, modHz, fs, duty = 0.5) {
    if (!Number.isFinite(modHz) || modHz <= 0 || !Number.isFinite(fs) || fs <= 0) return 0;
    const maxHarmonic = Math.max(1, Math.floor((fs * 0.45) / modHz));
    let val = duty;
    for (let k = 1; k <= maxHarmonic; k++) {
      const coeff = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
      val += coeff * Math.cos(2 * Math.PI * k * modHz * t);
    }
    return Math.max(0, Math.min(1, val));
  }

  function designFirLowPass(cutoffHz, fs, numTaps = 31) {
    if (!Number.isFinite(fs) || fs <= 0) {
      throw new RangeError(`Sample rate fs must be > 0 (got ${fs})`);
    }
    if (!Number.isFinite(cutoffHz) || cutoffHz <= 0 || cutoffHz >= fs * 0.5) {
      throw new RangeError(`cutoffHz must be in (0, fs/2) (got ${cutoffHz} for fs=${fs})`);
    }
    const taps = numTaps % 2 === 0 ? numTaps + 1 : numTaps;
    if (taps < 3) throw new RangeError(`numTaps must be >= 3 (got ${numTaps})`);
    const kernel = new Float64Array(taps);
    const M = taps - 1;
    const half = M / 2;
    const fc = cutoffHz / fs;
    let sum = 0;

    for (let n = 0; n < taps; n++) {
      const m = n - half;
      const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
      const win = 0.54 - 0.46 * Math.cos((2 * Math.PI * n) / M);
      kernel[n] = sinc * win;
      sum += kernel[n];
    }
    for (let n = 0; n < taps; n++) {
      kernel[n] /= sum;
    }
    return kernel;
  }

  function designFirBandPass(lowHz, highHz, fs, numTaps = 31) {
    if (!Number.isFinite(fs) || fs <= 0) {
      throw new RangeError(`Sample rate fs must be > 0 (got ${fs})`);
    }
    if (!Number.isFinite(lowHz) || !Number.isFinite(highHz) || lowHz <= 0 || lowHz >= highHz || highHz >= fs * 0.5) {
      throw new RangeError(`Bandpass bounds must satisfy 0 < lowHz < highHz < fs/2 (got ${lowHz}, ${highHz})`);
    }
    const taps = numTaps % 2 === 0 ? numTaps + 1 : numTaps;
    const lpHigh = designFirLowPass(highHz, fs, taps);
    const lpLow = designFirLowPass(lowHz, fs, taps);
    const kernel = new Float64Array(taps);
    for (let n = 0; n < taps; n++) {
      kernel[n] = lpHigh[n] - lpLow[n];
    }
    const centerHz = (lowHz + highHz) * 0.5;
    const gain = computeFirFrequencyResponse(kernel, centerHz, fs);
    if (gain > 1e-9) {
      for (let n = 0; n < taps; n++) kernel[n] /= gain;
    }
    return kernel;
  }

  function applyFirFilter(samples, kernel, outBuf) {
    const N = samples.length;
    const M = kernel.length;
    const out = outBuf && outBuf.length >= N ? outBuf : new Float64Array(N);
    for (let n = 0; n < N; n++) {
      let acc = 0;
      const kMax = Math.min(M, n + 1);
      for (let k = 0; k < kMax; k++) {
        acc += kernel[k] * samples[n - k];
      }
      out[n] = acc;
    }
    return out;
  }

  function computeFirFrequencyResponse(kernel, freqHz, fs) {
    const omega = (2 * Math.PI * freqHz) / fs;
    let re = 0;
    let im = 0;
    for (let k = 0; k < kernel.length; k++) {
      re += kernel[k] * Math.cos(omega * k);
      im -= kernel[k] * Math.sin(omega * k);
    }
    return Math.hypot(re, im);
  }

  function demodulateAM(samples, fs, carrierHz, lpfCutoffHz = Math.min(carrierHz * 0.5, fs * 0.15)) {
    const N = samples.length;
    const iMix = new Float64Array(N);
    const qMix = new Float64Array(N);
    for (let n = 0; n < N; n++) {
      const phase = (2 * Math.PI * carrierHz * n) / fs;
      iMix[n] = samples[n] * Math.cos(phase);
      qMix[n] = -samples[n] * Math.sin(phase);
    }
    const cutoff = Math.max(1, Math.min(lpfCutoffHz, fs * 0.45));
    const lpf = designFirLowPass(cutoff, fs, 21);
    const iFilt = applyFirFilter(iMix, lpf);
    const qFilt = applyFirFilter(qMix, lpf);
    const env = new Float64Array(N);
    for (let n = 0; n < N; n++) {
      env[n] = 2 * Math.hypot(iFilt[n], qFilt[n]);
    }
    return env;
  }

  function demodulateFM(samples, fs, carrierHz, maxDevHz = 5) {
    const N = samples.length;
    const iMix = new Float64Array(N);
    const qMix = new Float64Array(N);
    for (let n = 0; n < N; n++) {
      const phase = (2 * Math.PI * carrierHz * n) / fs;
      iMix[n] = samples[n] * Math.cos(phase);
      qMix[n] = -samples[n] * Math.sin(phase);
    }
    const cutoff = Math.max(1, Math.min(Math.max(maxDevHz * 2.5, carrierHz * 0.5), fs * 0.45));
    const lpf = designFirLowPass(cutoff, fs, 21);
    const iFilt = applyFirFilter(iMix, lpf);
    const qFilt = applyFirFilter(qMix, lpf);
    const out = new Float64Array(N);
    const dev = Math.max(1e-6, maxDevHz);
    for (let n = 1; n < N; n++) {
      const num = iFilt[n - 1] * qFilt[n] - qFilt[n - 1] * iFilt[n];
      const instFreq = (Math.atan2(num, iFilt[n - 1] * iFilt[n] + qFilt[n - 1] * qFilt[n] + 1e-12) * fs) / (2 * Math.PI);
      out[n] = Math.max(-1.5, Math.min(1.5, instFreq / dev));
    }
    out[0] = out[1] || 0;
    return out;
  }

  function demodulatePulse(samples, fs, carrierHz, threshold = 0.35) {
    const env = demodulateAM(samples, fs, carrierHz);
    const out = new Float64Array(env.length);
    for (let n = 0; n < env.length; n++) {
      out[n] = env[n] >= threshold ? 1 : 0;
    }
    return out;
  }

  const DspEngine = {
    isPowerOfTwo,
    fillWindow,
    computeCoherentGain,
    fftRadix2,
    computeFftMagnitude,
    computeDftMagnitude,
    computeMaxDiff,
    computeSnrDb,
    magnitudeToDbfsRel,
    clampToNyquist,
    constrainFmDeviation,
    generateBandLimitedPulse,
    designFirLowPass,
    designFirBandPass,
    applyFirFilter,
    computeFirFrequencyResponse,
    demodulateAM,
    demodulateFM,
    demodulatePulse,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DspEngine;
  } else {
    global.DspEngine = DspEngine;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
