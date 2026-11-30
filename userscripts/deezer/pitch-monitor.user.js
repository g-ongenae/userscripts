// ==UserScript==
// @name         Deezer — Pitch monitor
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.1.0
// @description  Shows the song’s estimated pitch and your microphone pitch on a live chart, with a sharp or flat comparison in cents.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/deezer/pitch-monitor.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @updateURL    https://update.greasyfork.org/scripts/608349.meta.js
// @downloadURL  https://update.greasyfork.org/scripts/608349.user.js
// @match        https://www.deezer.com/*
// @match        https://deezer.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(async () => {
  'use strict';

  const capturePlayerAudio = typeof HTMLMediaElement.prototype.mozCaptureStream === 'function';
  const playerAudio = capturePlayerAudio ? watchPlayerAudio() : null;
  if (document.readyState === 'loading') {
    await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  }

  const HISTORY_MS = 8000;
  const SAMPLE_MS = 40;
  const IN_TUNE_CENTS = 20;
  const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  const LIGHT_SCHEME = '(prefers-color-scheme: light)';
  const darkChart = {
    sharpRow: '#19151f',
    naturalRow: '#231e2a',
    label: '#d3c7db',
    grid: '#514559',
    song: '#ffbc71',
    mic: '#87e7db',
  };
  const lightChart = {
    sharpRow: '#f8f4fa',
    naturalRow: '#eee7f2',
    label: '#5c4d69',
    grid: '#b2a5bb',
    song: '#874600',
    mic: '#00635b',
  };

  function watchPlayerAudio() {
    // Deezer sets src on detached audio elements, so their playing events
    // never reach the document. Observe them before the player starts.
    const page = window.wrappedJSObject ?? window;
    const source = Object.getOwnPropertyDescriptor(page.HTMLMediaElement.prototype, 'src');
    const watched = new WeakSet();
    const previewCors = new WeakSet();
    let active;
    function setSource(value) {
      if (!watched.has(this)) {
        watched.add(this);
        EventTarget.prototype.addEventListener.call(this, 'playing', (event) => {
          active = event.currentTarget;
        });
      }

      // Firefox silences analysis of cross-origin media loaded without CORS.
      // Deezer's public preview CDN supports anonymous CORS.
      if (typeof value === 'string' && value.startsWith('https://cdnt-preview.dzcdn.net/')) {
        if (this.crossOrigin === null) {
          this.crossOrigin = 'anonymous';
          previewCors.add(this);
        }
      } else if (previewCors.delete(this) && this.crossOrigin === 'anonymous') {
        this.crossOrigin = null;
      }
      source.set.call(this, value);
    }
    Object.defineProperty(page.HTMLAudioElement.prototype, 'src', {
      ...source,
      set: page !== window && typeof exportFunction === 'function' ? exportFunction(setSource, page) : setSource,
    });
    return () => active;
  }

  function noteName(note) {
    return NOTE_NAMES[note % 12] + (Math.floor(note / 12) - 1);
  }

  function makePitchDetector(sampleRate, minHz, clarity) {
    // Both inputs are low-pass filtered before downsampling. Use about 85 ms of
    // audio so even the lowest notes have several cycles in each measurement.
    const stride = Math.max(1, Math.floor(sampleRate / 12000));
    const analysisRate = sampleRate / stride;
    const size = 2 ** Math.round(Math.log2(sampleRate * 0.085));
    const frame = new Float32Array(size);
    const samples = new Float32Array(Math.floor(size / stride));
    const minLag = Math.max(2, Math.floor(analysisRate / 2400));
    const maxLag = Math.ceil(analysisRate / minHz);
    const correlation = new Float32Array(maxLag + 2);

    return (analyser) => {
      analyser.getFloatTimeDomainData(frame);
      let power = 0;
      for (let i = 0; i < samples.length; i++) {
        const value = frame[i * stride];
        samples[i] = value;
        power += value * value;
      }
      if (power / samples.length < 0.000004) return { pitch: null, quiet: true };

      // Normalized square difference (McLeod pitch method). Take the first peak
      // close to the strongest one to avoid reporting a multiple of the period.
      correlation[0] = 1;
      for (let lag = 1; lag <= maxLag + 1; lag++) {
        let products = 0;
        let squares = 0;
        for (let i = 0; i < samples.length - lag; i++) {
          const a = samples[i];
          const b = samples[i + lag];
          products += a * b;
          squares += a * a + b * b;
        }
        correlation[lag] = squares ? (2 * products) / squares : 0;
      }

      let firstLag = 1;
      while (firstLag <= maxLag && correlation[firstLag] > 0) firstLag++;
      const peaks = [];
      let strongest = 0;
      for (let lag = Math.max(minLag, firstLag); lag <= maxLag; lag++) {
        const left = correlation[lag - 1];
        const center = correlation[lag];
        const right = correlation[lag + 1];
        if (center > left && center >= right) {
          // Interpolate the height as well as the lag. At short periods the
          // true peak can fall between samples and look weaker than an octave below.
          const offset = (left - right) / (2 * (left - 2 * center + right));
          const strength = center + ((right - left) * offset) / 4;
          if (strength < clarity) continue;
          peaks.push({ period: lag + offset, strength });
          strongest = Math.max(strongest, strength);
        }
      }
      const peak = peaks.find(({ strength }) => strength >= strongest * 0.92);
      if (!peak) return { pitch: null, quiet: false };

      const hz = analysisRate / peak.period;
      const pitch = hz >= minHz && hz <= 1200 ? 69 + 12 * Math.log2(hz / 440) : null;
      return { pitch, quiet: false };
    };
  }

  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host {
        all: initial; position: fixed; z-index: 2147483647;
        inset-inline-end: max(14px, env(safe-area-inset-right));
        bottom: max(94px, calc(82px + env(safe-area-inset-bottom)));
        font: 14px/1.35 system-ui, sans-serif; color: #f7f1f8;
        color-scheme: dark;
        --panel: #1d1823;
        --source: #27212e;
        --button: #302939;
        --button-hover: #44364f;
        --border: #55495e;
        --focus: #f4caff;
        --launcher-shadow: #0007;
        --panel-shadow: #0008;
        --chart: #17141c;
        --muted: ${darkChart.label};
        --comparison: #e2d6e8;
        --song: ${darkChart.song};
        --mic: ${darkChart.mic};
      }
      @media ${LIGHT_SCHEME} {
        :host {
          color: #211829;
          color-scheme: light;
          --panel: #fff;
          --source: #f5effa;
          --button: #ede4f3;
          --button-hover: #e2d4eb;
          --border: #8c7898;
          --focus: #7041a0;
          --launcher-shadow: #21182926;
          --panel-shadow: #21182933;
          --chart: ${lightChart.sharpRow};
          --muted: ${lightChart.label};
          --comparison: #473752;
          --song: ${lightChart.song};
          --mic: ${lightChart.mic};
        }
      }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      button {
        color: inherit; font: inherit; background: var(--button); border: 1px solid var(--border);
        border-radius: 9px; padding: 6px 10px; cursor: pointer; min-height: 32px;
      }
      button:hover { background: var(--button-hover); }
      button:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
      #launcher { border-radius: 20px; box-shadow: 0 4px 18px var(--launcher-shadow); font-weight: 650; }
      section {
        width: min(460px, calc(100vw - 28px)); max-height: calc(100dvh - 106px);
        overflow: auto; padding: 14px; border: 1px solid var(--border); border-radius: 16px;
        background: var(--panel); box-shadow: 0 12px 40px var(--panel-shadow);
      }
      header, .time { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      h2 { font-size: 17px; margin: 0; font-weight: 700; }
      #close { padding-inline: 9px; }
      .sources { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 10px 0; }
      .source { background: var(--source); min-width: 0; padding: 9px; border-radius: 10px; }
      .source h3 { margin: 0; font-size: 13px; font-weight: 650; }
      #song-note, #song-label { color: var(--song); }
      #mic-note, #mic-label { color: var(--mic); }
      .note {
        display: block; font-size: 28px; font-weight: 700; font-variant-numeric: tabular-nums;
        line-height: 1.25; margin: 2px 0 5px;
      }
      .status { color: var(--muted); font-size: 12px; margin: 6px 0 0; min-height: 2.7em; }
      canvas {
        display: block; width: 100%; height: clamp(105px, 30dvh, 194px);
        background: var(--chart); border-radius: 8px;
      }
      .time { color: var(--muted); font-size: 11px; margin: 3px 2px 0; }
      #comparison { font-variant-numeric: tabular-nums; margin: 7px 0 0; color: var(--comparison); }
      #comparison[data-in-tune] { color: var(--mic); }
    </style>
    <button id="launcher" type="button" aria-expanded="false" aria-controls="panel">Pitch monitor</button>
    <section id="panel" aria-labelledby="title" hidden>
      <header>
        <h2 id="title">Pitch monitor</h2>
        <button id="close" type="button">Close</button>
      </header>
      <div class="sources">
        <div class="source">
          <h3 id="song-label">Song estimate</h3>
          <output class="note" id="song-note" aria-labelledby="song-label" aria-live="off">—</output>
          <button id="song-toggle" type="button" aria-describedby="song-status"></button>
          <p class="status" id="song-status"></p>
        </div>
        <div class="source">
          <h3 id="mic-label">Your voice</h3>
          <output class="note" id="mic-note" aria-labelledby="mic-label" aria-live="off">—</output>
          <button id="mic-toggle" type="button" aria-describedby="mic-status">Enable mic</button>
          <p class="status" id="mic-status"></p>
        </div>
      </div>
      <canvas role="img" aria-label="Pitch history over eight seconds. Amber bands show the estimated song notes. The teal line shows your voice."></canvas>
      <div class="time" aria-hidden="true"><span>8 s ago</span><span>Now</span></div>
      <p id="comparison">Enable both inputs to compare pitch.</p>
    </section>
  `;
  document.body.append(host);

  const byId = (id) => root.getElementById(id);
  const launcher = byId('launcher');
  const panel = byId('panel');
  const close = byId('close');
  const comparison = byId('comparison');
  const canvas = root.querySelector('canvas');
  const chart = canvas.getContext('2d');
  const prefersLight = window.matchMedia(LIGHT_SCHEME);
  const history = [];
  let audioContext;
  let timer;

  const song = {
    toggle: byId('song-toggle'),
    output: byId('song-note'),
    status: byId('song-status'),
    startLabel: capturePlayerAudio ? 'Analyze song' : 'Share tab',
    stopLabel: capturePlayerAudio ? 'Stop song' : 'Stop tab audio',
    hint: capturePlayerAudio ? 'Play a song on Deezer.' : 'Select this Deezer tab and turn on tab audio.',
    request: () =>
      navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'browser' },
        audio: { suppressLocalAudioPlayback: false },
        preferCurrentTab: true,
        systemAudio: 'exclude',
        windowAudio: 'exclude',
        surfaceSwitching: 'exclude',
      }),
    highPass: 140,
    minHz: 82,
    clarity: 0.65,
    quietStatus: capturePlayerAudio ? 'Waiting for song audio.' : 'Play a song in the shared tab.',
    noPitchStatus: 'No clear pitch in the mix.',
    pitchStatus: 'Dominant pitch in the mix',
  };
  const mic = {
    toggle: byId('mic-toggle'),
    output: byId('mic-note'),
    status: byId('mic-status'),
    startLabel: 'Enable mic',
    stopLabel: 'Stop mic',
    hint: 'Use headphones to keep the song out of the mic.',
    request: () =>
      navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      }),
    highPass: 60,
    minHz: 65,
    clarity: 0.82,
    quietStatus: 'Sing a note.',
    noPitchStatus: 'No clear pitch. Try a steady note.',
    pitchStatus: 'Microphone pitch',
  };

  function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  function disconnectAudio(session) {
    session.disconnect?.();
    session.stream?.getTracks().forEach((track) => track.stop());
    session.disconnect = session.stream = session.track = session.read = null;
  }

  function releaseInput(input, message = '') {
    const session = input.session;
    input.session = null;
    input.message = message;
    if (session) disconnectAudio(session);
    if (audioContext && !song.session && !mic.session) {
      audioContext.close().catch(() => {});
      audioContext = null;
    }
    updateReadout(input, null);
  }

  function prepareAudio(input, session, context, track) {
    // Only the audio track enters the analysis graph. Nothing is routed to the speakers.
    const source = context.createMediaStreamSource(new MediaStream([track]));
    const highPass = context.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = input.highPass;
    const lowPass = context.createBiquadFilter();
    lowPass.type = 'lowpass';
    lowPass.frequency.value = 2200;
    highPass.Q.value = lowPass.Q.value = Math.SQRT1_2;
    const analyser = context.createAnalyser();
    analyser.fftSize = 2 ** Math.round(Math.log2(context.sampleRate * 0.085));
    session.disconnect = () => {
      source.disconnect();
      highPass.disconnect();
      lowPass.disconnect();
    };
    source.connect(highPass).connect(lowPass).connect(analyser);
    const detect = makePitchDetector(context.sampleRate, input.minHz, input.clarity);
    session.read = () => detect(analyser);
  }

  function readPlayerAudio(session) {
    const element = playerAudio();
    const src = element?.currentSrc;
    if (session.element !== element || session.src !== src) {
      disconnectAudio(session);
      session.element = element;
      session.src = src;
      song.message = '';
    }
    if (!element || element.paused || element.ended || element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return null;
    }
    if (song.message) return null;
    try {
      session.stream ??= (element.captureStream ?? element.mozCaptureStream).call(element);
      const track = session.stream.getAudioTracks().find((candidate) => candidate.readyState === 'live');
      if (session.track !== track) {
        session.disconnect?.();
        session.read = session.disconnect = null;
        session.track = track;
        if (track) prepareAudio(song, session, audioContext, track);
      }
      return session.read?.();
    } catch {
      disconnectAudio(session);
      song.message = 'Firefox could not read this song’s audio.';
      return null;
    }
  }

  async function toggleInput(input) {
    if (input.session) {
      releaseInput(input);
      return;
    }
    const session = {};
    input.session = session;
    input.message = '';
    updateReadout(input, null);
    const direct = input === song && capturePlayerAudio;
    const method = input === song ? 'getDisplayMedia' : 'getUserMedia';
    if (!direct && !navigator.mediaDevices?.[method]) {
      releaseInput(input, input === song ? 'Use desktop Chrome or Edge for tab audio.' : 'Microphone unavailable.');
      return;
    }
    try {
      const context = (audioContext ??= new AudioContext());
      context.resume().catch(() => {});
      if (direct) return;
      const stream = await input.request();
      if (input.session !== session) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      session.stream = stream;
      const [track] = stream.getAudioTracks();
      if (input === song) {
        const [video] = stream.getVideoTracks();
        const isTab = video?.getSettings().displaySurface === 'browser';
        // The browser requires a video track for the picker. Release it without reading it.
        video?.stop();
        if (!isTab || !track) {
          releaseInput(input, 'Select this browser tab with tab audio on. Use desktop Chrome or Edge if needed.');
          return;
        }
      }
      if (!track || track.readyState !== 'live') {
        releaseInput(input, 'Audio input ended. Try again.');
        return;
      }
      track.addEventListener('ended', () => {
        if (input.session === session) releaseInput(input, 'Audio input ended. Start it again to continue.');
      });
      prepareAudio(input, session, context, track);
    } catch (error) {
      if (input.session !== session) return;
      let message = 'Could not start song analysis.';
      if (!direct) {
        const blocked = error.name === 'NotAllowedError';
        message =
          input === song
            ? blocked
              ? 'Tab sharing was canceled or blocked.'
              : 'Could not start tab audio. Try desktop Chrome or Edge.'
            : blocked
              ? 'Microphone access was canceled or blocked.'
              : 'Could not open the microphone.';
      }
      releaseInput(input, message);
    }
  }

  function updateReadout(input, reading) {
    const { session } = input;
    const pitch = reading?.pitch ?? null;
    setText(input.output, pitch === null ? '—' : noteName(Math.round(pitch)));
    const direct = input === song && capturePlayerAudio;
    setText(input.toggle, session ? (session.read || direct ? input.stopLabel : 'Cancel') : input.startLabel);
    let status = input.message || input.hint;
    if (reading) {
      status = reading.quiet ? input.quietStatus : input.noPitchStatus;
      if (pitch !== null) {
        const hz = (440 * 2 ** ((pitch - 69) / 12)).toFixed(1);
        status = `${hz} Hz · ${input.pitchStatus}`;
      }
    } else if (session && (direct ? audioContext?.state === 'suspended' : session.read)) {
      status = 'Click the panel to resume audio.';
    } else if (session) {
      if (input === mic) status = 'Allow microphone access in the browser.';
    }
    setText(input.status, status);
    return pitch;
  }

  function drawChart(now) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!chart || !width || !height) return;
    const colors = prefersLight.matches ? lightChart : darkChart;
    const scale = window.devicePixelRatio || 1;
    const pixelsWide = Math.round(width * scale);
    const pixelsHigh = Math.round(height * scale);
    if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
      canvas.width = pixelsWide;
      canvas.height = pixelsHigh;
    }
    chart.setTransform(scale, 0, 0, scale, 0, 0);
    chart.clearRect(0, 0, width, height);

    let low = Infinity;
    let high = -Infinity;
    for (const point of history) {
      for (const pitch of [point.song, point.mic]) {
        if (pitch === null) continue;
        low = Math.min(low, pitch);
        high = Math.max(high, pitch);
      }
    }
    const middle = Number.isFinite(low) ? Math.round((low + high) / 2) : 60;
    low = Math.min(middle - 6, Math.floor(low) - 1);
    high = Math.max(middle + 6, Math.ceil(high) + 1);
    const row = height / (high - low + 1);
    const labelWidth = 31;
    const y = (pitch) => (high + 0.5 - pitch) * row;
    const x = (time) => width - ((now - time) / HISTORY_MS) * (width - labelWidth);
    chart.font = '10px system-ui, sans-serif';
    chart.textBaseline = 'middle';
    for (let note = low; note <= high; note++) {
      const sharp = NOTE_NAMES[note % 12].includes('♯');
      chart.fillStyle = sharp ? colors.sharpRow : colors.naturalRow;
      chart.fillRect(0, y(note + 0.5), width, row);
      if (row >= 13 || note % (row >= 6 ? 3 : 6) === 0) {
        chart.fillStyle = colors.label;
        chart.fillText(noteName(note), 4, y(note));
      }
    }
    chart.fillStyle = colors.grid;
    for (let ms = 0; ms <= HISTORY_MS; ms += 2000) {
      chart.fillRect(Math.min(width - 1, x(now - ms)), 0, 1, height);
    }

    chart.save();
    chart.beginPath();
    chart.rect(labelWidth + 1, 0, width - labelWidth - 1, height);
    chart.clip();
    chart.fillStyle = colors.song;
    chart.globalAlpha = 0.76;
    for (let i = 0; i < history.length; i++) {
      const point = history[i];
      if (point.song === null) continue;
      const end = Math.min(history[i + 1]?.time ?? now, point.time + SAMPLE_MS * 1.5);
      chart.fillRect(
        x(point.time),
        y(Math.round(point.song)) - row * 0.39,
        Math.max(1, x(end) - x(point.time)),
        row * 0.78,
      );
    }

    chart.globalAlpha = 1;
    chart.strokeStyle = colors.mic;
    chart.fillStyle = colors.mic;
    chart.lineWidth = 1.8;
    chart.lineJoin = 'round';
    chart.beginPath();
    let previous;
    for (const point of history) {
      if (point.mic === null) {
        previous = null;
        continue;
      }
      const px = x(point.time);
      const py = y(point.mic);
      if (previous && point.time - previous.time < SAMPLE_MS * 2.5) {
        chart.lineTo(px, py);
      } else {
        chart.fillRect(px - 1, py - 1, 2, 2);
        chart.moveTo(px, py);
      }
      previous = point;
    }
    chart.stroke();
    chart.restore();
  }

  function tick() {
    const now = performance.now();
    const running = audioContext?.state === 'running';
    const songReading =
      running && song.session ? (capturePlayerAudio ? readPlayerAudio(song.session) : song.session.read?.()) : null;
    const songPitch = updateReadout(song, songReading);
    const micPitch = updateReadout(mic, running ? mic.session?.read?.() : null);
    if (song.session?.read || mic.session?.read) history.push({ time: now, song: songPitch, mic: micPitch });
    while (history.length && history[0].time < now - HISTORY_MS) history.shift();

    const both = songPitch !== null && micPitch !== null;
    const cents = both ? Math.round((micPitch - songPitch) * 100) : null;
    const inTune = both && Math.abs(cents) <= IN_TUNE_CENTS;
    let detail = 'Enable both inputs to compare pitch.';
    if (song.session?.read && mic.session?.read) detail = 'Waiting for a clear pitch from both inputs.';
    if (both) {
      const offset = cents === 0 ? '0¢' : `${Math.abs(cents)}¢ ${cents > 0 ? 'sharp' : 'flat'}`;
      detail = inTune ? `In tune · ${offset}` : `${offset} against the song`;
    }
    setText(comparison, detail);
    comparison.toggleAttribute('data-in-tune', inTune);
    drawChart(now);
  }

  function closePanel() {
    clearInterval(timer);
    releaseInput(song);
    releaseInput(mic);
    history.length = 0;
    panel.hidden = true;
    launcher.hidden = false;
    launcher.setAttribute('aria-expanded', 'false');
  }

  launcher.addEventListener('click', () => {
    panel.hidden = false;
    launcher.hidden = true;
    launcher.setAttribute('aria-expanded', 'true');
    tick();
    timer = setInterval(tick, SAMPLE_MS);
    song.toggle.focus();
  });
  close.addEventListener('click', () => {
    closePanel();
    launcher.focus();
  });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close.click();
    }
  });
  panel.addEventListener('click', () => {
    if (audioContext?.state === 'suspended') audioContext.resume().catch(() => {});
  });
  song.toggle.addEventListener('click', () => toggleInput(song));
  mic.toggle.addEventListener('click', () => toggleInput(mic));
  window.addEventListener('pagehide', closePanel);
})();
