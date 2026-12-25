(() => {
  const Dsp = window.DspEngine;
  if (!Dsp) {
    throw new Error('DspEngine must be loaded before app.js');
  }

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
    fs: 128,
    fftN: 256,
    windowType: 'hann',
    yScale: 'linear',
    firFilter: 'none',
    dftCompare: false,
    muted: false,
    paused: false,
    dspDirty: true,
    wfDirty: true,
    audioEnabled: false,
    scanning: false,
    phase: 0,
    lastTime: performance.now(),
    lastSnrUpdate: 0,
    lastSnrText: '— dB',
    frameCount: 0,
    fpsTime: performance.now(),
  };

  // Pre-allocated typed-array DSP buffers (reused every rAF to avoid GC churn)
  let signalBuf = new Float64Array(state.fftN);
  let noiseBuf = new Float64Array(state.fftN);
  let windowedBuf = new Float64Array(state.fftN);
  let windowCoeffs = new Float64Array(state.fftN);
  let fftRe = new Float64Array(state.fftN);
  let fftIm = new Float64Array(state.fftN);
  let fftMags = new Float64Array((state.fftN >> 1) + 1);
  let dftMags = new Float64Array((state.fftN >> 1) + 1);
  let wfBuf = new Float64Array(600);
  let coherentGain = 1.0;

  function markSignalDirty() {
    state.dspDirty = true;
    state.wfDirty = true;
  }

  function rebuildDspBuffers() {
    const N = state.fftN;
    if (signalBuf.length !== N) {
      signalBuf = new Float64Array(N);
      noiseBuf = new Float64Array(N);
      windowedBuf = new Float64Array(N);
      windowCoeffs = new Float64Array(N);
      fftRe = new Float64Array(N);
      fftIm = new Float64Array(N);
      fftMags = new Float64Array((N >> 1) + 1);
      dftMags = new Float64Array((N >> 1) + 1);
      state.dspDirty = true;
    }
    const winRes = Dsp.fillWindow(state.windowType, N, windowCoeffs);
    coherentGain = winRes.coherentGain;
    updateDspReadouts();
  }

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
  const hdrIf = document.getElementById('hdr-if');
  const hdrMod = document.getElementById('hdr-mod');
  const hdrSnr = document.getElementById('hdr-snr');
  const modBadge = document.getElementById('mod-badge');
  const dialKnob = document.getElementById('dial-knob');
  const tunerDial = document.getElementById('tuner-dial');
  const powerLed = document.getElementById('power-led');
  const fpsBadge = document.getElementById('fps-badge');
  const dspParamsBadge = document.getElementById('dsp-params-badge');
  const ifScaleBadge = document.getElementById('if-scale-badge');
  const ifSubnote = document.getElementById('if-subnote');
  const dftDiffReadout = document.getElementById('dft-diff-readout');

  const ctrlFs = document.getElementById('ctrl-fs');
  const ctrlFftN = document.getElementById('ctrl-fft-n');
  const ctrlWindow = document.getElementById('ctrl-window');
  const ctrlScale = document.getElementById('ctrl-scale');
  const ctrlDftCompare = document.getElementById('ctrl-dft-compare');
  const valFs = document.getElementById('val-fs');
  const valN = document.getElementById('val-n');
  const valWindow = document.getElementById('val-window');
  const valScale = document.getElementById('val-scale');
  const valDf = document.getElementById('val-df');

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
    if (wfBuf.length !== wfCanvas.width) {
      wfBuf = new Float64Array(wfCanvas.width);
    }
    state.wfDirty = true;
  }

  function getIfRange() {
    if (state.fs < 128) {
      const minIf = state.fs * 0.15;
      const maxIf = state.fs * 0.4;
      return { minIf, maxIf };
    }
    return { minIf: 12.0, maxIf: 34.0 };
  }

  function getIfCarrierHz() {
    const span = Math.max(0.01, state.maxFreq - state.minFreq);
    const norm = Math.max(0, Math.min(1, (state.freq - state.minFreq) / span));
    const { minIf, maxIf } = getIfRange();
    return minIf + norm * (maxIf - minIf);
  }

  function updateDspReadouts() {
    const df = state.fs / state.fftN;
    const { minIf, maxIf } = getIfRange();
    const ifHz = getIfCarrierHz();
    if (dspParamsBadge) {
      dspParamsBadge.textContent = `Fs: ${state.fs} Hz | N: ${state.fftN} | Δf: ${df.toFixed(3)} Hz`;
    }
    if (ifScaleBadge) {
      ifScaleBadge.textContent = `IF: ${minIf.toFixed(0)}–${maxIf.toFixed(0)} Hz`;
    }
    if (hdrIf) {
      hdrIf.textContent = `${ifHz.toFixed(2)} Hz`;
    }
    if (ifSubnote) {
      ifSubnote.textContent = `Mapped to ${ifHz.toFixed(2)} Hz IF baseband tone (Nyquist: ${(state.fs / 2).toFixed(1)} Hz)`;
    }
    if (valFs) valFs.textContent = `${state.fs} Hz`;
    if (valN) valN.textContent = `${state.fftN}`;
    if (valWindow) {
      valWindow.textContent = `${state.windowType.toUpperCase()} (${coherentGain.toFixed(2)})`;
    }
    if (valScale) {
      valScale.textContent = state.yScale === 'dbfs' ? 'dBFS' : 'LINEAR';
    }
    if (valDf) {
      valDf.textContent = `Δf = ${df.toFixed(3)} Hz`;
    }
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
    markSignalDirty();
    updateDspReadouts();
    updateAudioParams();
  }

  function setModulation(mode) {
    state.mod = mode;
    hdrMod.textContent = mode;
    modBadge.textContent = mode;
    document.querySelectorAll('.mode-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mod === mode);
    });
    markSignalDirty();
    updateAudioParams();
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
    const span = Math.max(0.01, state.maxFreq - state.minFreq);
    setFrequency(state.freq + dy * (span * 0.002));
  });

  tunerDial.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      setFrequency(state.freq + (e.deltaY < 0 ? 0.05 : -0.05));
    },
    { passive: false }
  );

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

  // Sliders & DSP Controls
  document.getElementById('ctrl-depth').addEventListener('input', (e) => {
    state.depth = e.target.value / 100;
    document.getElementById('val-depth').textContent = `${e.target.value}%`;
    markSignalDirty();
    updateAudioParams();
  });

  document.getElementById('ctrl-rate').addEventListener('input', (e) => {
    state.rate = parseFloat(e.target.value);
    document.getElementById('val-rate').textContent = `${state.rate.toFixed(1)} Hz`;
    markSignalDirty();
    updateAudioParams();
  });

  document.getElementById('ctrl-noise').addEventListener('input', (e) => {
    state.noise = e.target.value / 100;
    document.getElementById('val-noise').textContent = `${e.target.value}%`;
    markSignalDirty();
    updateAudioParams();
  });

  if (ctrlFs) {
    ctrlFs.addEventListener('change', (e) => {
      state.fs = parseInt(e.target.value, 10) || 128;
      markSignalDirty();
      updateDspReadouts();
      log(`Sample rate set to Fs=${state.fs} Hz (Δf=${(state.fs / state.fftN).toFixed(3)} Hz)`, 'sys');
    });
  }

  if (ctrlFftN) {
    ctrlFftN.addEventListener('change', (e) => {
      const n = parseInt(e.target.value, 10);
      if (Dsp.isPowerOfTwo(n)) {
        state.fftN = n;
        rebuildDspBuffers();
        log(`FFT size set to N=${state.fftN} (Δf=${(state.fs / state.fftN).toFixed(3)} Hz)`, 'sys');
      }
    });
  }

  if (ctrlWindow) {
    ctrlWindow.addEventListener('change', (e) => {
      state.windowType = e.target.value;
      rebuildDspBuffers();
      log(`Window set to ${state.windowType.toUpperCase()} (CG=${coherentGain.toFixed(4)})`, 'sys');
    });
  }

  if (ctrlScale) {
    ctrlScale.addEventListener('change', (e) => {
      state.yScale = e.target.value;
      updateDspReadouts();
    });
  }

  const ctrlFirFilter = document.getElementById('ctrl-fir-filter');
  const valFirFilter = document.getElementById('val-fir-filter');
  if (ctrlFirFilter) {
    ctrlFirFilter.addEventListener('change', (e) => {
      state.firFilter = e.target.value;
      if (valFirFilter) {
        valFirFilter.textContent = state.firFilter === 'none' ? 'BYPASS' : state.firFilter.toUpperCase();
      }
      markSignalDirty();
      log(`FIR filter set to ${state.firFilter.toUpperCase()}`, 'sys');
    });
  }

  if (ctrlDftCompare) {
    ctrlDftCompare.addEventListener('change', (e) => {
      state.dftCompare = e.target.checked;
      if (dftDiffReadout) {
        dftDiffReadout.classList.toggle('hidden', !state.dftCompare);
      }
      log(`DFT Comparison Mode ${state.dftCompare ? 'ENABLED' : 'DISABLED'}`, 'sys');
    });
  }

  // WebAudio Carrier Tone Synth (supports AM, FM, and PULSE accurately)
  let audioCtx = null;
  let carrierOsc = null;
  let modGainNode = null;
  let lfoOsc = null;
  let fmLfoGain = null;
  let amLfoGain = null;
  let pulseSawOsc = null;
  let pulseShaper = null;
  let pulseGain = null;
  let noiseGain = null;
  let masterGain = null;

  function buildPulseCurve(duty) {
    const len = 256;
    const curve = new Float32Array(len);
    const threshold = -1 + 2 * duty;
    for (let i = 0; i < len; i++) {
      const x = (i / (len - 1)) * 2 - 1;
      curve[i] = x < threshold ? 1.0 : 0.05;
    }
    return curve;
  }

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

    modGainNode = audioCtx.createGain();
    modGainNode.gain.value = 0.22;
    carrierOsc.connect(modGainNode);
    modGainNode.connect(masterGain);

    // Sine LFO for AM and FM
    lfoOsc = audioCtx.createOscillator();
    lfoOsc.type = 'sine';
    lfoOsc.frequency.value = state.rate;

    fmLfoGain = audioCtx.createGain();
    fmLfoGain.gain.value = 0;
    lfoOsc.connect(fmLfoGain);
    fmLfoGain.connect(carrierOsc.frequency);

    amLfoGain = audioCtx.createGain();
    amLfoGain.gain.value = 0;
    lfoOsc.connect(amLfoGain);
    amLfoGain.connect(modGainNode.gain);

    // Sawtooth + WaveShaper for variable-duty PULSE gating
    pulseSawOsc = audioCtx.createOscillator();
    pulseSawOsc.type = 'sawtooth';
    pulseSawOsc.frequency.value = state.rate;

    pulseShaper = audioCtx.createWaveShaper();
    pulseShaper.curve = buildPulseCurve(0.25 + state.depth * 0.5);

    pulseGain = audioCtx.createGain();
    pulseGain.gain.value = 0;

    pulseSawOsc.connect(pulseShaper);
    pulseShaper.connect(pulseGain);
    pulseGain.connect(modGainNode.gain);

    // White noise buffer for noise floor
    const bufSize = audioCtx.sampleRate * 2;
    const noiseBufAudio = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
    const data = noiseBufAudio.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
    const noiseSrc = audioCtx.createBufferSource();
    noiseSrc.buffer = noiseBufAudio;
    noiseSrc.loop = true;

    noiseGain = audioCtx.createGain();
    noiseGain.gain.value = state.noise * 0.12;
    noiseSrc.connect(noiseGain);
    noiseGain.connect(masterGain);

    carrierOsc.start();
    lfoOsc.start();
    pulseSawOsc.start();
    noiseSrc.start();
  }

  function updateAudioParams() {
    if (!audioCtx || !masterGain) return;
    const now = audioCtx.currentTime;
    const active = state.audioEnabled && !state.muted && !state.paused;
    masterGain.gain.setTargetAtTime(active ? 0.5 : 0, now, 0.03);

    const span = Math.max(0.01, state.maxFreq - state.minFreq);
    const norm = Math.max(0, Math.min(1, (state.freq - state.minFreq) / span));
    const pitch = 220 + norm * 660;
    carrierOsc.frequency.setTargetAtTime(pitch, now, 0.03);
    lfoOsc.frequency.setTargetAtTime(state.rate, now, 0.03);
    pulseSawOsc.frequency.setTargetAtTime(state.rate, now, 0.03);

    if (state.mod === 'AM') {
      fmLfoGain.gain.setTargetAtTime(0, now, 0.02);
      pulseGain.gain.setTargetAtTime(0, now, 0.02);
      modGainNode.gain.setTargetAtTime(0.16, now, 0.02);
      amLfoGain.gain.setTargetAtTime(0.16 * state.depth, now, 0.02);
    } else if (state.mod === 'PULSE') {
      fmLfoGain.gain.setTargetAtTime(0, now, 0.02);
      amLfoGain.gain.setTargetAtTime(0, now, 0.02);
      modGainNode.gain.setTargetAtTime(0, now, 0.02);
      pulseShaper.curve = buildPulseCurve(0.25 + state.depth * 0.5);
      pulseGain.gain.setTargetAtTime(0.24, now, 0.02);
    } else {
      // FM
      amLfoGain.gain.setTargetAtTime(0, now, 0.02);
      pulseGain.gain.setTargetAtTime(0, now, 0.02);
      modGainNode.gain.setTargetAtTime(0.22, now, 0.02);
      fmLfoGain.gain.setTargetAtTime(state.depth * 80, now, 0.02);
    }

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

  const btnPause = document.getElementById('btn-pause');
  if (btnPause) {
    btnPause.addEventListener('click', () => {
      state.paused = !state.paused;
      btnPause.classList.toggle('active', state.paused);
      btnPause.textContent = state.paused ? 'RESUME' : 'PAUSE';
      updateAudioParams();
      log(state.paused ? 'DSP stream PAUSED' : 'DSP stream RESUMED', 'warn');
    });
  }

  // Mute & Scan
  const btnMute = document.getElementById('btn-mute');
  btnMute.addEventListener('click', () => {
    state.muted = !state.muted;
    btnMute.classList.toggle('active', state.muted);
    powerLed.classList.toggle('muted', state.muted);
    powerLed.classList.toggle('active', !state.muted);
    markSignalDirty();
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
      log('Commands: tune <MHz>, mod <am|fm|pulse>, pause, scan, mute, audio, clear', 'sys');
    } else if (cmd === 'tune' && parts[1]) {
      const f = parseFloat(parts[1]);
      if (isNaN(f)) return log('Invalid frequency', 'err');
      setFrequency(f);
      log(`Carrier set to ${state.freq.toFixed(2)} MHz`, 'sys');
    } else if (cmd === 'mod' && parts[1]) {
      const m = parts[1].toUpperCase();
      if (!['AM', 'FM', 'PULSE'].includes(m)) return log('Modes: AM, FM, PULSE', 'err');
      setModulation(m);
    } else if (cmd === 'pause') {
      btnPause?.click();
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

  function computeSignalSample(t, carrierFreq) {
    if (state.muted) return 0;
    const modArg = 2 * Math.PI * state.rate * t;
    if (state.mod === 'AM') {
      const env = 1 + state.depth * Math.sin(modArg);
      return env * Math.sin(2 * Math.PI * carrierFreq * t) * 0.5;
    }
    if (state.mod === 'FM') {
      const dev = state.depth * 6 * Math.sin(modArg);
      return Math.sin(2 * Math.PI * carrierFreq * t + dev) * 0.75;
    }
    const duty = 0.25 + state.depth * 0.5;
    const cycle = (t * state.rate) % 1;
    const gate = cycle < duty ? 1 : 0.05;
    return gate * Math.sin(2 * Math.PI * carrierFreq * t) * 0.8;
  }

  function computeNoiseSample() {
    const scale = state.muted ? 0.04 : state.noise;
    return (Math.random() - 0.5) * scale;
  }

  function formatSnrText(snrDb) {
    if (state.muted || snrDb === -Infinity) return 'MUTED';
    if (snrDb === Infinity) return '∞ dB';
    if (!Number.isFinite(snrDb)) return '— dB';
    return `${snrDb.toFixed(1)} dB`;
  }

  function render(now) {
    if (state.paused && !state.dspDirty && !state.wfDirty) {
      state.lastTime = now;
      requestAnimationFrame(render);
      return;
    }

    const dt = Math.min(0.1, (now - state.lastTime) / 1000);
    state.lastTime = now;

    if (!state.paused) {
      state.phase += dt;
      if (state.scanning) {
        const span = Math.max(0.01, state.maxFreq - state.minFreq);
        let next = state.freq + dt * (span * 0.09);
        if (next > state.maxFreq) next = state.minFreq;
        setFrequency(next);
      }
    }

    state.frameCount++;
    if (now - state.fpsTime >= 1000) {
      fpsBadge.textContent = `${state.frameCount} FPS`;
      state.frameCount = 0;
      state.fpsTime = now;
    }

    const carrierFreq = getIfCarrierHz();

    // 1. Waveform (cached in wfBuf when paused so paused scope truly freezes)
    const w1 = wfCanvas.width;
    const h1 = wfCanvas.height;
    if (wfBuf.length !== w1) {
      wfBuf = new Float64Array(w1);
      state.wfDirty = true;
    }
    if (!state.paused || state.wfDirty) {
      for (let x = 0; x < w1; x++) {
        const t = state.phase + (x / w1) * 0.5;
        wfBuf[x] = computeSignalSample(t, carrierFreq) + computeNoiseSample();
      }
      state.wfDirty = false;
    }

    wfCtx.fillStyle = '#070a0d';
    wfCtx.fillRect(0, 0, w1, h1);
    drawGrid(wfCtx, w1, h1);

    wfCtx.strokeStyle = state.muted ? '#ff3b5c' : '#00ff9d';
    wfCtx.lineWidth = 1.8;
    wfCtx.beginPath();
    for (let x = 0; x < w1; x++) {
      const y = h1 / 2 - wfBuf[x] * (h1 * 0.38);
      if (x === 0) wfCtx.moveTo(x, y);
      else wfCtx.lineTo(x, y);
    }
    wfCtx.stroke();

    // 2. Spectrum Analyzer (Cooley-Tukey Radix-2 FFT with Coherent Gain Compensation)
    const w2 = spCanvas.width;
    const h2 = spCanvas.height;
    spCtx.fillStyle = '#070a0d';
    spCtx.fillRect(0, 0, w2, h2);
    drawGrid(spCtx, w2, h2);

    const Fs = state.fs;
    const N = state.fftN;
    const bins = N >> 1;

    // Fill separated signal and noise typed arrays (or refill on parameter/N change while paused)
    if (!state.paused || state.dspDirty) {
      for (let n = 0; n < N; n++) {
        const t = state.phase + n / Fs;
        const sig = computeSignalSample(t, carrierFreq);
        const noi = computeNoiseSample();
        signalBuf[n] = sig;
        noiseBuf[n] = noi;
      }

      if (state.firFilter !== 'none') {
        const taps = 31;
        let coeffs;
        if (state.firFilter === 'lpf') {
          const cutoff = Math.min(Fs * 0.45, carrierFreq + Math.max(4, state.rate * 2));
          coeffs = DSP.designFirLowPass(cutoff, Fs, taps);
        } else {
          const bw = Math.max(6, state.rate * 2.5);
          const low = Math.max(1, carrierFreq - bw / 2);
          const high = Math.min(Fs * 0.48, carrierFreq + bw / 2);
          coeffs = DSP.designFirBandPass(low, high, Fs, taps);
        }
        const filtered = DSP.applyFirFilter(signalBuf, coeffs);
        signalBuf.set(filtered);
      }

      for (let n = 0; n < N; n++) {
        windowedBuf[n] = (signalBuf[n] + noiseBuf[n]) * windowCoeffs[n];
      }

      const demodEl = document.getElementById('demod-readout');
      if (demodEl) {
        let demod;
        if (state.mod === 'AM') {
          demod = DSP.demodulateAM(signalBuf, Fs, carrierFreq);
        } else if (state.mod === 'FM') {
          demod = DSP.demodulateFM(signalBuf, Fs, carrierFreq, Math.min(Fs * 0.2, 8));
        } else {
          demod = DSP.demodulatePulse(signalBuf, Fs, carrierFreq);
        }
        let sumSq = 0;
        for (let n = 0; n < demod.length; n++) sumSq += demod[n] * demod[n];
        const rms = Math.sqrt(sumSq / demod.length);
        demodEl.textContent = `DEMOD (SIM ${state.mod}): RMS ${rms.toFixed(3)}`;
      }
      state.dspDirty = false;
    } else {
      // Re-apply current window if user switched window while paused
      for (let n = 0; n < N; n++) {
        windowedBuf[n] = (signalBuf[n] + noiseBuf[n]) * windowCoeffs[n];
      }
    }

    Dsp.computeFftMagnitude(windowedBuf, N, coherentGain, fftMags, fftRe, fftIm);

    const snrDb = Dsp.computeSnrDb(signalBuf, noiseBuf, N);
    if (now - state.lastSnrUpdate >= 150 || state.paused) {
      state.lastSnrText = formatSnrText(snrDb);
      hdrSnr.textContent = state.lastSnrText;
      state.lastSnrUpdate = now;
    }

    if (state.dftCompare && (N < 512 || state.dspDirty || state.frameCount % 15 === 0)) {
      Dsp.computeDftMagnitude(windowedBuf, N, coherentGain, dftMags);
      const maxDiff = Dsp.computeMaxDiff(fftMags, dftMags, bins);
      if (dftDiffReadout) {
        dftDiffReadout.classList.remove('hidden');
        dftDiffReadout.textContent = `Max |FFT−DFT|: ${maxDiff.toExponential(2)}`;
      }
    }

    const plotTop = 22;
    const plotBottom = h2 - 16;
    const plotHeight = Math.max(20, plotBottom - plotTop);
    const barW = w2 / bins;

    for (let k = 0; k < bins; k++) {
      const mag = fftMags[k];
      const norm =
        state.yScale === 'dbfs'
          ? Dsp.magnitudeToDbfsRel(mag, -60).norm
          : Math.max(0, Math.min(1, mag));
      const barH = norm * plotHeight;
      spCtx.fillStyle = norm > 0.7 ? '#ffb000' : '#00e5ff';
      spCtx.fillRect(k * barW + 0.5, plotBottom - barH, Math.max(1, barW - 1), barH);
    }

    // Honest Y-axis & X-axis IF labels on spectrum
    spCtx.fillStyle = 'rgba(180, 200, 220, 0.75)';
    spCtx.font = '10px Consolas, monospace';
    if (state.yScale === 'dbfs') {
      spCtx.fillText('0 dBFS', 6, plotTop + 8);
      spCtx.fillText('-30 dBFS', 6, plotTop + plotHeight / 2);
      spCtx.fillText('-60 dBFS', 6, plotBottom - 3);
    } else {
      spCtx.fillText('1.00', 6, plotTop + 8);
      spCtx.fillText('0.50', 6, plotTop + plotHeight / 2);
      spCtx.fillText('0.00', 6, plotBottom - 3);
    }

    const nyquist = Fs / 2;
    spCtx.fillText('0 Hz', 42, h2 - 4);
    spCtx.fillText(`${(nyquist / 2).toFixed(0)} Hz`, w2 / 2 - 16, h2 - 4);
    spCtx.fillText(`${nyquist.toFixed(0)} Hz (IF)`, w2 - 68, h2 - 4);

    // 3. Spectrogram Waterfall (freeze scroll when paused, ImageData row blit)
    if (!state.paused) {
      const w3 = wtCanvas.width;
      const h3 = wtCanvas.height;
      wtCtx.drawImage(wtCanvas, 0, 0, w3, h3 - 2, 0, 2, w3, h3 - 2);
      const rowImg = wtCtx.createImageData(w3, 2);
      const data = rowImg.data;
      for (let x = 0; x < w3; x++) {
        const binIdx = Math.min(bins - 1, Math.floor((x / w3) * bins));
        const v =
          state.yScale === 'dbfs'
            ? Dsp.magnitudeToDbfsRel(fftMags[binIdx], -60).norm
            : Math.max(0, Math.min(1, fftMags[binIdx]));
        const r = Math.floor(Math.min(255, v * 320));
        const g = Math.floor(Math.min(255, v * 200));
        const b = Math.floor(Math.min(255, (1 - v) * 90 + v * 40));
        const idx0 = x * 4;
        const idx1 = (w3 + x) * 4;
        data[idx0] = r;
        data[idx0 + 1] = g;
        data[idx0 + 2] = b;
        data[idx0 + 3] = 255;
        data[idx1] = r;
        data[idx1 + 1] = g;
        data[idx1 + 2] = b;
        data[idx1 + 3] = 255;
      }
      wtCtx.putImageData(rowImg, 0, 0);
    }

    requestAnimationFrame(render);
  }

  window.addEventListener('resize', resizeCanvases);
  resizeCanvases();
  rebuildDspBuffers();
  setFrequency(state.freq);
  log('SIGNAL RF-9000X initialized. Simulated RF mode (no SDR hardware).', 'sys');
  log('Type "help" in console for commands.', 'sys');
  requestAnimationFrame(render);
})();
