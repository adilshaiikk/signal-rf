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

    // Cooley-Tukey decimation-in-time butterfly stages
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1;
      const angleStep = (-2 * Math.PI) / size;
      for (let start = 0; start < N; start += size) {
        for (let k = 0; k < half; k++) {
          const angle = k * angleStep;
          const wr = Math.cos(angle);
          const wi = Math.sin(angle);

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
    const bins = N >> 1;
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
    for (let k = 1; k < bins; k++) {
      mags[k] = (2 * Math.hypot(re[k], im[k])) / dcDenom;
    }
    return mags;
  }

  function computeDftMagnitude(samples, N = samples.length, coherentGain = 1.0, outMags) {
    if (!samples || samples.length < N) {
      throw new RangeError(`Input sample buffer length must be >= N (${N})`);
    }
    const bins = Math.floor(N / 2);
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
      const scale = k === 0 ? 1 / denom : 2 / denom;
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
    const db = 20 * Math.log10(Math.max(mag, 1e-6));
    const clamped = Math.max(floorDb, Math.min(0, db));
    return {
      db: clamped,
      norm: (clamped - floorDb) / Math.abs(floorDb),
    };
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
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DspEngine;
  } else {
    global.DspEngine = DspEngine;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
