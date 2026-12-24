(() => {
  const FM_MIN = 88.0;
  const FM_MAX = 108.0;

  const state = {
    freq: 98.4,
    minFreq: FM_MIN,
    maxFreq: FM_MAX,
    band: 'FM',
    mod: 'FM',
    depth: 0.65,
    rate: 4.0,
    noise: 0.12,
    muted: false,
    audioEnabled: false,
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
  const freqUnit = document.getElementById('freq-unit');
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
    state.freq = Math.min(state.maxFreq, Math.max(state.minFreq, f));
    if (state.freq >= 1000) {
      const ghz = (state.freq / 1000).toFixed(3);
      freqDisplay.textContent = ghz;
      freqUnit.textContent = 'GHz';
      hdrFreq.textContent = `${ghz} GHz`;
    } else {
      const formatted = state.freq.toFixed(2).padStart(6, '0');
      freqDisplay.textContent = formatted;
      freqUnit.textContent = 'MHz';
      hdrFreq.textContent = `${state.freq.toFixed(2)} MHz`;
    }
    const span = Math.max(0.01, state.maxFreq - state.minFreq);
    const deg = ((state.freq - state.minFreq) / span) * 270 - 135;
    dialKnob.style.transform = `rotate(${deg}deg)`;
    const snr = Math.max(4, (42 - state.noise * 45 + Math.sin(state.freq * 1.7) * 3)).toFixed(1);
    hdrSnr.textContent = `${snr} dB`;
    updateAudioParams();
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
      if (btn.dataset.band) {
        state.band = btn.dataset.band;
        state.minFreq = parseFloat(btn.dataset.min);
        state.maxFreq = parseFloat(btn.dataset.max);
      } else {
        state.band = 'FM';
        state.minFreq = FM_MIN;
        state.maxFreq = FM_MAX;
      }
      document.querySelectorAll('.band-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      setFrequency(f);
      const label = f >= 1000 ? `${(f / 1000).toFixed(2)} GHz` : `${f.toFixed(2)} MHz`;
      log(`Tuned to ${state.band} preset ${label}`, 'sys');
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
    updateAudioParams();
  });

  document.getElementById('ctrl-rate').addEventListener('input', (e) => {
    state.rate = parseFloat(e.target.value);
    document.getElementById('val-rate').textContent = `${state.rate.toFixed(1)} Hz`;
    updateAudioParams();
  });

  document.getElementById('ctrl-noise').addEventListener('input', (e) => {
    state.noise = e.target.value / 100;
    document.getElementById('val-noise').textContent = `${e.target.value}%`;
    setFrequency(state.freq);
  });

  // WebAudio Carrier Tone Synth (muted by default)
  let audioCtx = null;
  let carrierOsc = null;
  let lfoOsc = null;
  let lfoGain = null;
  let noiseGain = null;
  let masterGain = null;

  function initAudio() {
    if (audioCtx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    audioCtx = new AudioCtx();

    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(audioCtx.destination);

    carrierOsc = audioCtx.createOscillator();
    carrierOsc.type = 'sine';
    carrierOsc.frequency.value = 440;

    const carrierGain = audioCtx.createGain();
    carrierGain.gain.value = 0.12;
    carrierOsc.connect(carrierGain);
    carrierGain.connect(masterGain);

    lfoOsc = audioCtx.createOscillator();
    lfoOsc.type = 'sine';
    lfoOsc.frequency.value = state.rate;

    lfoGain = audioCtx.createGain();
    lfoGain.gain.value = 40;
    lfoOsc.connect(lfoGain);
    lfoGain.connect(carrierOsc.frequency);

    // White noise buffer for noise floor
    const bufSize = audioCtx.sampleRate * 2;
    const noiseBuf = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
    const noiseSrc = audioCtx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    noiseGain = audioCtx.createGain();
    noiseGain.gain.value = state.noise * 0.12;
    noiseSrc.connect(noiseGain);
    noiseGain.connect(masterGain);

    carrierOsc.start();
    lfoOsc.start();
    noiseSrc.start();
  }

  function updateAudioParams() {
    if (!audioCtx || !masterGain) return;
    const now = audioCtx.currentTime;
    const active = state.audioEnabled && !state.muted;
    masterGain.gain.setTargetAtTime(active ? 0.5 : 0, now, 0.03);
    const span = Math.max(0.01, state.maxFreq - state.minFreq);
    const norm = (state.freq - state.minFreq) / span;
    const pitch = 220 + norm * 660;
    carrierOsc.frequency.setTargetAtTime(pitch, now, 0.03);
    lfoOsc.frequency.setTargetAtTime(state.rate, now, 0.03);
    lfoGain.gain.setTargetAtTime(state.depth * 80, now, 0.03);
    noiseGain.gain.setTargetAtTime(state.noise * 0.15, now, 0.03);
  }

  const btnAudio = document.getElementById('btn-audio');
  btnAudio.addEventListener('click', () => {
    initAudio();
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    state.audioEnabled = !state.audioEnabled;
    btnAudio.classList.toggle('active', state.audioEnabled);
    btnAudio.textContent = state.audioEnabled ? 'AUDIO: ON' : 'AUDIO: OFF';
    updateAudioParams();
    log(state.audioEnabled ? 'Audio carrier synth ENABLED' : 'Audio carrier synth MUTED', 'sys');
  });

  // Mute & Scan
  const btnMute = document.getElementById('btn-mute');
  btnMute.addEventListener('click', () => {
    state.muted = !state.muted;
    btnMute.classList.toggle('active', state.muted);
    powerLed.classList.toggle('muted', state.muted);
    powerLed.classList.toggle('active', !state.muted);
    updateAudioParams();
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
      log('Commands: tune <MHz>, mod <am|fm|pulse>, scan, mute, audio, clear', 'sys');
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
    } else if (cmd === 'audio') {
      btnAudio.click();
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
    const span = Math.max(0.01, state.maxFreq - state.minFreq);
    const carrierFreq = 12 + ((state.freq - state.minFreq) / span) * 22;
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

  function computeDftMagnitude(samples, N) {
    const bins = N / 2;
    const mags = new Array(bins);
    for (let k = 0; k < bins; k++) {
      let re = 0;
      let im = 0;
      for (let n = 0; n < N; n++) {
        const angle = (2 * Math.PI * k * n) / N;
        re += samples[n] * Math.cos(angle);
        im -= samples[n] * Math.sin(angle);
      }
      mags[k] = Math.min(1, (2 / N) * Math.hypot(re, im) * 2.5);
    }
    return mags;
  }

  function render(now) {
    const dt = Math.min(0.1, (now - state.lastTime) / 1000);
    state.lastTime = now;
    state.phase += dt;

    if (state.scanning) {
      const span = Math.max(0.01, state.maxFreq - state.minFreq);
      let next = state.freq + dt * (span * 0.09);
      if (next > state.maxFreq) next = state.minFreq;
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

    // 2. Spectrum Analyzer (Real DFT Magnitude)
    const w2 = spCanvas.width;
    const h2 = spCanvas.height;
    spCtx.fillStyle = '#070a0d';
    spCtx.fillRect(0, 0, w2, h2);
    drawGrid(spCtx, w2, h2);

    const Fs = 96; // Sample rate (Hz)
    const N = 192; // FFT length
    const bins = N / 2;
    const windowSelect = document.getElementById('ctrl-window');
    const windowType = windowSelect ? windowSelect.value : 'hann';
    const valWindow = document.getElementById('val-window');
    if (valWindow) valWindow.textContent = windowType === 'rectangular' ? 'RECT' : 'HANN';
    const samples = new Float64Array(N);
    for (let n = 0; n < N; n++) {
      const win =
        windowType === 'rectangular'
          ? 1
          : 0.5 * (1 - Math.cos((2 * Math.PI * n) / (N - 1)));
      samples[n] = sampleSignal(state.phase + n / Fs) * win;
    }

    const barW = w2 / bins;
    const spectrumRow = computeDftMagnitude(samples, N);

    for (let k = 0; k < bins; k++) {
      const mag = spectrumRow[k];
      const barH = mag * (h2 - 16);
      spCtx.fillStyle = mag > 0.7 ? '#ffb000' : '#00e5ff';
      spCtx.fillRect(k * barW + 1, h2 - barH, Math.max(1, barW - 2), barH);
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
