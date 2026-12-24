import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

test('index.html has Simulated RF Signal badge', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /Simulated RF Signal/);
});

test('app.js computes real DFT magnitude for spectrum', () => {
  const js = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(js, /Real DFT Magnitude/);
  assert.match(js, /Math\.hypot\(re,\s*im\)/);
  assert.match(js, /const Fs = 96;/);
  assert.match(js, /const N = 192;/);
});

test('index.html exposes sample rate Fs and FFT length N', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /Fs:\s*96\s*Hz/);
  assert.match(html, /N:\s*192/);
});

test('computeDftMagnitude peaks at expected bin for known-tone sine wave', () => {
  const js = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const match = js.match(/function computeDftMagnitude\(samples,\s*N\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(match, 'computeDftMagnitude function should exist in app.js');
  const computeDftMagnitude = new Function(`${match[0]}; return computeDftMagnitude;`)();

  const Fs = 96;
  const N = 192;
  const toneHz = 12;
  const expectedBin = (toneHz * N) / Fs; // 24
  const samples = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    samples[n] = Math.sin((2 * Math.PI * toneHz * n) / Fs);
  }

  const mags = computeDftMagnitude(samples, N);
  let peakBin = 0;
  for (let k = 1; k < mags.length; k++) {
    if (mags[k] > mags[peakBin]) peakBin = k;
  }
  assert.equal(peakBin, expectedBin);
});
