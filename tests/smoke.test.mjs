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
});
