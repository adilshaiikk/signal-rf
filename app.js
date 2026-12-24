(() => {
  const MIN_FREQ = 88.0;
  const MAX_FREQ = 108.0;

  const state = {
    freq: 98.4,
    mod: 'FM',
    depth: 0.65,
    rate: 4.0,
    noise: 0.12,
    muted: false,
    scanning: false,
    phase: 0,
    lastTime: performance.now(),
    frameCount: 0,
    fpsTime: performance.now()
  };

  // DOM Elements
  const wfCanvas = document.getElementById('waveform-canvas');
  const spCanvas = document.getElementById('spectrum-canvas');
  const wtCanvas = document.getElementById('waterfall-canvas');
  const wfCtx = wfCanvas.getContext('2d');
  const spCtx = spCanvas.getContext('2d');
  const wtCtx = wtCanvas.getContext('2d');

  const freqDisplay = document.getElementById('freq-display');
  const hdrFreq = document.getElementById('hdr-freq');
  const hdrMod = document.getElementById('hdr-mod');
  const hdrSnr = document.getElementById('hdr-snr');
  const modBadge = document.getElementById('mod-badge');
  const dialKnob = document.getElementById('dial-knob');
  const tunerDial = document.getElementById('tuner-dial');
  const powerLed = document.getElementById('power-led');
  const fpsBadge = document.getElementById('fps-badge');

  const termOut = document.getElementById('terminal-output');
  const termForm = document.getElementById('terminal-form');
  const termInput = document.getElementById('terminal-input');

  function log(msg, type = '') {
    const line = document.createElement('div');
    line.className = `log-line ${type}`;
    const ts = new Date().toTimeString().slice(0, 8);
    line.textContent = `[${ts}] ${msg}`;
    termOut.appendChild(line);
    termOut.scrollTop = termOut.scrollHeight;
  }

  function resizeCanvases() {
    [wfCanvas, spCanvas, wtCanvas].forEach((c) => {
      const rect = c.parentElement.getBoundingClientRect();
      c.width = Math.max(300, Math.floor(rect.width));
      c.height = Math.max(120, Math.floor(rect.height));
    });
  }

  function setFrequency(f) {
    state.freq = Math.min(MAX_FREQ, Math.max(MIN_FREQ, Math.round(f * 100) / 100));
    const formatted = state.freq.toFixed(2).padStart(6, '0');
    freqDisplay.textContent = formatted;
    hdrFreq.textContent = `${state.freq.toFixed(2)} MHz`;
    const deg = ((state.freq - MIN_FREQ) / (MAX_FREQ - MIN_FREQ)) * 270 - 135;
    dialKnob.style.transform = `rotate(${deg}deg)`;
    const snr = Math.max(4, (42 - state.noise * 45 + Math.sin(state.freq * 1.7) * 3)).toFixed(1);
    hdrSnr.textContent = `${snr} dB`;
  }

  function setModulation(mode) {
    state.mod = mode;
    hdrMod.textContent = mode;
    modBadge.textContent = mode;
    document.querySelectorAll('.mode-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mod === mode);
    });
    log(`Modulation switched to ${mode}`, 'sys');
  }

  // Interactive Dial (Drag + Wheel)
  let dragging = false;
  let lastY = 0;

  tunerDial.addEventListener('mousedown', (e) => {
    dragging = true;
    lastY = e.clientY;
  });

  window.addEventListener('mouseup', () => {
    dragging = false;
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const dy = lastY - e.clientY;
    lastY = e.clientY;
    setFrequency(state.freq + dy * 0.04);
  });

  tunerDial.addEventListener('wheel', (e) => {
    e.preventDefault();
    setFrequency(state.freq + (e.deltaY < 0 ? 0.05 : -0.05));
  }, { passive: false });

  // Step & Preset buttons
  document.querySelectorAll('[data-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setFrequency(state.freq + parseFloat(btn.dataset.step));
    });
  });

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const f = parseFloat(btn.dataset.freq);
      setFrequency(f);
      log(`Tuned to preset ${f.toFixed(2)} MHz`, 'sys');
    });
  });

  // Modulation mode buttons
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => setModulation(btn.dataset.mod));
  });

  // Sliders
  document.getElementById('ctrl-depth').addEventListener('input', (e) => {
    state.depth = e.target.value / 100;
    document.getElementById('val-depth').textContent = `${e.target.value}%`;
  });

  document.getElementById('ctrl-rate').addEventListener('input', (e) => {
    state.rate = parseFloat(e.target.value);
    document.getElementById('val-rate').textContent = `${state.rate.toFixed(1)} Hz`;
  });

  document.getElementById('ctrl-noise').addEventListener('input', (e) => {
    state.noise = e.target.value / 100;
    document.getElementById('val-noise').textContent = `${e.target.value}%`;
    setFrequency(state.freq);
  });

  // Mute & Scan
  const btnMute = document.getElementById('btn-mute');
  btnMute.addEventListener('click', () => {
    state.muted = !state.muted;
    btnMute.classList.toggle('active', state.muted);
    powerLed.classList.toggle('muted', state.muted);
    powerLed.classList.toggle('active', !state.muted);
    log(state.muted ? 'RF output MUTED' : 'RF output ACTIVE', state.muted ? 'warn' : 'sys');
  });

  const btnScan = document.getElementById('btn-scan');
  btnScan.addEventListener('click', () => {
    state.scanning = !state.scanning;
    btnScan.classList.toggle('active', state.scanning);
    log(state.scanning ? 'Auto-scan engaged...' : 'Auto-scan halted', 'warn');
  });

  document.getElementById('btn-clear-log').addEventListener('click', () => {
    termOut.innerHTML = '';
  });

  // Terminal Commands
  termForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = termInput.value.trim();
    if (!raw) return;
    termInput.value = '';
    log(`> ${raw}`);
    const parts = raw.toLowerCase().split(/\s+/);
    const cmd = parts[0];

    if (cmd === 'help') {
      log('Commands: tune <MHz>, mod <am|fm|pulse>, scan, mute, clear', 'sys');
    } else if (cmd === 'tune' && parts[1]) {
      const f = parseFloat(parts[1]);
      if (isNaN(f)) return log('Invalid frequency', 'err');
      setFrequency(f);
      log(`Carrier set to ${state.freq.toFixed(2)} MHz`, 'sys');
    } else if (cmd === 'mod' && parts[1]) {
      const m = parts[1].toUpperCase();
      if (!['AM', 'FM', 'PULSE'].includes(m)) return log('Modes: AM, FM, PULSE', 'err');
      setModulation(m);
    } else if (cmd === 'scan') {
      btnScan.click();
    } else if (cmd === 'mute') {
      btnMute.click();
    } else if (cmd === 'clear') {
      termOut.innerHTML = '';
    } else {
      log(`Unknown command: ${cmd}`, 'err');
    }
  });

  function drawGrid(ctx, w, h) {
    ctx.strokeStyle = 'rgba(52, 66, 84, 0.35)';
    ctx.lineWidth = 1;
    const cols = 10;
    const rows = 4;
    for (let i = 1; i < cols; i++) {
      const x = (w / cols) * i;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let j = 1; j < rows; j++) {
      const y = (h / rows) * j;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }

  function sampleSignal(t) {
    if (state.muted) return (Math.random() - 0.5) * 0.04;
    const carrierFreq = 12 + (state.freq - MIN_FREQ) * 1.1;
    const modArg = 2 * Math.PI * state.rate * t;
    let val = 0;

    if (state.mod === 'AM') {
      const env = 1 + state.depth * Math.sin(modArg);
      val = env * Math.sin(2 * Math.PI * carrierFreq * t) * 0.5;
    } else if (state.mod === 'FM') {
      const dev = state.depth * 6 * Math.sin(modArg);
      val = Math.sin(2 * Math.PI * carrierFreq * t + dev) * 0.75;
    } else {
      const duty = 0.25 + state.depth * 0.5;
      const cycle = (t * state.rate) % 1;
      const gate = cycle < duty ? 1 : 0.05;
      val = gate * Math.sin(2 * Math.PI * carrierFreq * t) * 0.8;
    }
    return val + (Math.random() - 0.5) * state.noise;
  }

  function render(now) {
    const dt = (now - state.lastTime) / 1000;
    state.lastTime = now;
    state.phase += dt;

    if (state.scanning) {
      let next = state.freq + dt * 1.8;
      if (next > MAX_FREQ) next = MIN_FREQ;
      setFrequency(next);
    }

    state.frameCount++;
    if (now - state.fpsTime >= 1000) {
      fpsBadge.textContent = `${state.frameCount} FPS`;
      state.frameCount = 0;
      state.fpsTime = now;
    }

    // 1. Waveform
    const w1 = wfCanvas.width;
    const h1 = wfCanvas.height;
    wfCtx.fillStyle = '#070a0d';
    wfCtx.fillRect(0, 0, w1, h1);
    drawGrid(wfCtx, w1, h1);

    wfCtx.strokeStyle = state.muted ? '#ff3b5c' : '#00ff9d';
    wfCtx.lineWidth = 1.8;
    wfCtx.beginPath();
    for (let x = 0; x < w1; x++) {
      const t = state.phase + (x / w1) * 0.5;
      const y = h1 / 2 - sampleSignal(t) * (h1 * 0.38);
      if (x === 0) wfCtx.moveTo(x, y);
      else wfCtx.lineTo(x, y);
    }
    wfCtx.stroke();

    // 2. Spectrum Analyzer
    const w2 = spCanvas.width;
    const h2 = spCanvas.height;
    spCtx.fillStyle = '#070a0d';
    spCtx.fillRect(0, 0, w2, h2);
    drawGrid(spCtx, w2, h2);

    const bins = 96;
    const barW = w2 / bins;
    const centerNorm = (state.freq - MIN_FREQ) / (MAX_FREQ - MIN_FREQ);
    const spectrumRow = new Array(bins);

    for (let i = 0; i < bins; i++) {
      const norm = i / bins;
      const dist = Math.abs(norm - centerNorm);
      let mag = state.muted
        ? Math.random() * 0.08
        : Math.exp(-dist * dist * 220) * (0.75 + 0.25 * Math.sin(state.phase * state.rate * 4));

      if (state.mod === 'AM' && !state.muted) {
        mag += Math.exp(-Math.pow(dist - 0.06 * state.depth, 2) * 500) * 0.45;
      } else if (state.mod === 'FM' && !state.muted) {
        mag += Math.exp(-Math.pow(dist - 0.1 * state.depth, 2) * 320) * 0.5;
      }

      mag = Math.min(1, mag + Math.random() * state.noise * 0.45);
      spectrumRow[i] = mag;

      const barH = mag * (h2 - 16);
      spCtx.fillStyle = mag > 0.7 ? '#ffb000' : '#00e5ff';
      spCtx.fillRect(i * barW + 1, h2 - barH, Math.max(1, barW - 2), barH);
    }

    // 3. Spectrogram Waterfall
    const w3 = wtCanvas.width;
    const h3 = wtCanvas.height;
    wtCtx.drawImage(wtCanvas, 0, 0, w3, h3 - 2, 0, 2, w3, h3 - 2);
    const sliceW = w3 / bins;
    for (let i = 0; i < bins; i++) {
      const v = spectrumRow[i];
      const r = Math.floor(Math.min(255, v * 320));
      const g = Math.floor(Math.min(255, v * 200));
      const b = Math.floor(Math.min(255, (1 - v) * 90 + v * 40));
      wtCtx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      wtCtx.fillRect(i * sliceW, 0, Math.ceil(sliceW), 2);
    }

    requestAnimationFrame(render);
  }

  window.addEventListener('resize', resizeCanvases);
  resizeCanvases();
  setFrequency(state.freq);
  log('SIGNAL RF-9000X initialized. PLL locked.', 'sys');
  log('Type "help" in console for commands.', 'sys');
  requestAnimationFrame(render);
})();
