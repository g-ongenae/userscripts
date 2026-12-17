// ==UserScript==
// @name         YouTube — Pitch monitor
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.0
// @description  Shows the video’s estimated pitch and your microphone pitch on a live chart over the YouTube player, with a sharp or flat comparison in cents.
// @description:fr Affiche sur le lecteur YouTube la note estimée de la vidéo et celle de votre micro sur un graphique en direct, avec l’écart en cents (trop haut ou trop bas).
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/youtube/pitch-monitor.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @match        https://www.youtube.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(async () => {
  'use strict';

  if (document.readyState === 'loading') {
    await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  }

  const HISTORY_MS = 8000;
  const SAMPLE_MS = 40;
  const IN_TUNE_CENTS = 20;
  const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  const PANEL_ID = 'youtube-pitch-monitor';
  const WATCH_PLAYER = 'ytd-watch-flexy #movie_player';
  const VIDEO = 'video.html5-main-video';
  // Chromium exposes the standard captureStream(); Firefox only the prefixed one.
  // Both read the decoded audio without changing what the element plays.
  const captureMethod = ['captureStream', 'mozCaptureStream'].find(
    (name) => typeof HTMLMediaElement.prototype[name] === 'function',
  );
  const pageRoot = document.documentElement;
  const french = /^fr\b/i.test(pageRoot.lang);
  const localize = (en, fr) => (french ? fr : en);
  const title = french ? 'Moniteur de justesse' : 'Pitch monitor';
  const labels = {
    song: french ? 'Vidéo' : 'Video',
    mic: french ? 'Voix' : 'Voice',
    close: french ? 'Fermer le moniteur de justesse' : 'Close pitch monitor',
    details: french ? 'Détails des entrées audio' : 'Audio input details',
    earlier: french ? 'Il y a 8 s' : '8 s ago',
    now: french ? 'Maintenant' : 'Now',
    waiting: french ? 'En attente de la vidéo' : 'Waiting for video',
    resume: french ? 'Cliquez sur le panneau pour reprendre l’analyse.' : 'Click the panel to resume audio.',
    ended: french ? 'L’entrée audio a été coupée. Réessayez.' : 'Audio input ended. Try again.',
    idle: french ? 'Sélectionnez une source pour afficher les notes.' : 'Select an input to see pitch history.',
    headphones: french
      ? 'Utilisez un casque pour isoler votre voix.'
      : 'Use headphones to keep the video out of the mic.',
    chart: french
      ? 'Historique des huit dernières secondes. La vidéo est en ambre et votre voix en turquoise.'
      : 'Pitch history over eight seconds. Amber bands show the estimated video notes. The teal line shows your voice.',
  };
  const icon = (path, size = 20) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  // The panel sits over the video, so it follows the player's own dark overlay style.
  const pitchColors = { song: '#ffbc71', mic: '#87e7db' };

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

  const buttonStyle = `
    box-sizing: border-box;
    display: inline-grid; place-items: center;
    inline-size: 32px; block-size: 32px; flex: none;
    padding: 0; border: 0; border-radius: 50%;
    color: inherit; background: transparent; cursor: pointer;
  `;
  const host = document.createElement('div');
  host.id = PANEL_ID;
  host.hidden = true;
  const root = host.attachShadow({ mode: 'open' });
  // YouTube enforces Trusted Types. Only pass the script's own static UI markup here.
  const policy = window.trustedTypes?.createPolicy(PANEL_ID, { createHTML: (markup) => markup });
  const uiMarkup = (markup) => (policy ? policy.createHTML(markup) : markup);
  root.innerHTML = uiMarkup(`
    <style>
      :host {
        all: initial; position: absolute; z-index: 61;
        inset-inline-end: 12px; inset-block-end: var(--gap, 64px);
        display: flex; flex-direction: column;
        inline-size: min(380px, calc(100% - 24px));
        max-block-size: calc(100% - var(--gap, 64px) - 12px);
        color-scheme: dark;
        --surface: rgb(28 28 28 / 0.94);
        --raised: #2f2f2f;
        --hover: rgb(255 255 255 / 0.12);
        --border: rgb(255 255 255 / 0.16);
        --text: #f1f1f1;
        --muted: #aaa;
        --focus: #3ea6ff;
        --song: ${pitchColors.song};
        --mic: ${pitchColors.mic};
        color: var(--text);
        font: 14px/1.35 Roboto, Arial, system-ui, sans-serif;
        text-align: start;
      }
      :host([hidden]) { display: none; }
      :host([data-captions]) { inset-block-start: 12px; inset-block-end: auto; }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      section {
        min-block-size: 0; overflow: auto; padding: 10px 12px 12px;
        border: 1px solid var(--border); border-radius: 12px;
        background: var(--surface); box-shadow: 0 8px 24px #0008;
      }
      header, .time { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      header { margin-block-end: 6px; }
      h2 { font-size: 16px; margin: 0; font-weight: 700; }
      header button, summary { ${buttonStyle} }
      header button:hover, summary:hover { background: var(--hover); }
      summary { list-style: none; font-weight: 700; color: var(--muted); }
      summary::-webkit-details-marker { display: none; }
      .input-row { position: relative; min-block-size: 32px; }
      .sources { display: flex; flex-wrap: wrap; gap: 6px; padding-inline-end: 40px; }
      .source {
        display: inline-flex; align-items: center; gap: 6px; min-block-size: 30px;
        border: 1px solid var(--border); border-radius: 999px;
        padding: 3px 9px; color: var(--text); background: transparent;
        font: 600 12px/1.25 Roboto, Arial, system-ui, sans-serif;
        cursor: pointer;
      }
      .source:hover { background: var(--hover); }
      .source[aria-pressed="true"] { background: var(--raised); border-color: var(--ink); }
      [data-input="song"] { --ink: var(--song); }
      [data-input="mic"] { --ink: var(--mic); }
      .dot { inline-size: 6px; block-size: 6px; background: var(--ink); border-radius: 50%; }
      .note { min-inline-size: 3ch; color: var(--ink); font-variant-numeric: tabular-nums; }
      .notice { margin: 6px 0 0; color: var(--muted); font-size: 12px; }
      .notice:empty { margin: 0; }
      button:focus-visible, summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
      details > summary { position: absolute; inset-block-start: 0; inset-inline-end: 0; }
      .details {
        margin-block-start: 8px; padding: 8px;
        border-radius: 6px; background: var(--raised); color: var(--muted); font-size: 12px;
      }
      .details p { margin: 0 0 4px; }
      .details p:last-child { margin: 0; }
      .chart { margin-block-start: 8px; }
      canvas {
        display: block; inline-size: 100%; block-size: var(--chart-height, 120px);
        background: #232323; border-radius: 6px;
      }
      .time { color: var(--muted); font-size: 11px; margin: 2px 2px 0; }
      .empty { margin: 8px 0 0; font-size: 12px; color: var(--muted); }
      #comparison {
        margin-inline-start: auto; font-size: 12px; font-weight: 600;
        font-variant-numeric: tabular-nums; color: var(--muted);
      }
      #comparison[data-in-tune] { color: var(--mic); }
    </style>
    <section aria-labelledby="title">
      <header>
        <h2 id="title">${title}</h2>
        <span id="comparison"></span>
        <button id="close" type="button" aria-label="${labels.close}" title="${labels.close}">
          ${icon('<path d="m6 6 12 12M18 6 6 18"/>')}
        </button>
      </header>
      <div class="input-row">
        <div class="sources">
          <button class="source" data-input="song" type="button" aria-label="${labels.song}" aria-pressed="false" aria-describedby="song-note">
            <span class="dot"></span><span>${labels.song}</span><span class="note" id="song-note">—</span>
          </button>
          <button class="source" data-input="mic" type="button" aria-label="${labels.mic}" aria-pressed="false" aria-describedby="mic-note">
            <span class="dot"></span><span>${labels.mic}</span><span class="note" id="mic-note">—</span>
          </button>
        </div>
        <details>
          <summary aria-label="${labels.details}" title="${labels.details}">
            ${icon('<circle cx="12" cy="12" r="8"/><path d="M12 11v5m0-8v.1"/>')}
          </summary>
          <div class="details">
            <p><strong>${labels.song}</strong> · <span id="song-status"></span></p>
            <p><strong>${labels.mic}</strong> · <span id="mic-status"></span></p>
          </div>
        </details>
      </div>
      <p class="notice" role="status"></p>
      <p class="empty">${labels.idle}</p>
      <div class="chart" hidden>
        <canvas role="img" aria-label="${labels.chart}"></canvas>
        <div class="time" aria-hidden="true"><span>${labels.earlier}</span><span>${labels.now}</span></div>
      </div>
    </section>
  `);

  // The player listens for clicks (play / pause), double clicks (full screen),
  // wheel and keys on the whole player. Keep the panel's interactions to itself.
  for (const type of [
    'click',
    'dblclick',
    'mousedown',
    'mouseup',
    'pointerdown',
    'pointerup',
    'touchstart',
    'touchend',
    'wheel',
    'contextmenu',
    'keydown',
    'keyup',
    'keypress',
  ]) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }

  const launcher = document.createElement('button');
  launcher.id = `${PANEL_ID}-toggle`;
  launcher.className = 'ytp-button';
  launcher.type = 'button';
  launcher.title = title;
  launcher.setAttribute('aria-label', title);
  launcher.setAttribute('aria-expanded', 'false');
  launcher.setAttribute('aria-controls', PANEL_ID);
  launcher.innerHTML = uiMarkup(icon('<path d="M3 12h3l2-5 3 10 3-13 3 12 2-4h2"/>', 24));
  const launcherStyle = document.createElement('style');
  launcherStyle.textContent = `
    #${launcher.id} {
      display: inline-flex; align-items: center; justify-content: center;
      vertical-align: top; color: #fff;
    }
    #${launcher.id} svg { inline-size: 24px; block-size: 24px; flex: none; }
    #${launcher.id}[aria-expanded="true"] { color: ${pitchColors.mic}; }
    #${launcher.id}:focus-visible { outline: 2px solid #3ea6ff; outline-offset: -4px; }
    .ytp-player-minimized #${launcher.id}, .ytp-player-minimized #${PANEL_ID} { display: none; }
  `;
  document.head.append(launcherStyle);
  launcher.addEventListener('keydown', (event) => {
    // Enter and Space press the button; keep YouTube from also reading them as play / pause.
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
  });

  const panel = root.querySelector('section');
  const close = root.getElementById('close');
  const comparison = root.getElementById('comparison');
  const canvas = root.querySelector('canvas');
  const chart = canvas.getContext('2d');
  const chartRegion = root.querySelector('.chart');
  const empty = root.querySelector('.empty');
  const details = root.querySelector('details');
  const notice = root.querySelector('.notice');
  const history = [];
  let audioContext;
  let timer;
  let chartColors;
  let player;
  let videoId = new URL(location.href).searchParams.get('v');

  const song = {
    control: root.querySelector('[data-input="song"]'),
    status: root.getElementById('song-status'),
    // Set when reading the video element failed, so the next try shares the tab instead.
    preferTab: !captureMethod,
    hint: () =>
      songDirect()
        ? localize('Play the video.', 'Lancez la vidéo.')
        : localize(
            'Select this YouTube tab and turn on tab audio.',
            'Sélectionnez cet onglet YouTube et activez le partage audio.',
          ),
    startLabel: () =>
      songDirect()
        ? localize('Analyze the video', 'Analyser la vidéo')
        : localize('Share tab audio', 'Partager le son de l’onglet'),
    stopLabel: localize('Stop analyzing the video', 'Arrêter l’analyse de la vidéo'),
    request: () =>
      navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'browser' },
        audio: { suppressLocalAudioPlayback: false },
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
        systemAudio: 'exclude',
        windowAudio: 'exclude',
        surfaceSwitching: 'exclude',
      }),
    highPass: 140,
    minHz: 82,
    clarity: 0.65,
    quietStatus: (session) =>
      session.direct
        ? labels.waiting
        : localize('Play the video in the shared tab.', 'Lancez la vidéo dans l’onglet partagé.'),
    noPitchStatus: localize('No clear pitch in the mix.', 'Aucune note nette dans la vidéo.'),
    pitchStatus: localize('Dominant pitch in the mix', 'Note dominante de la vidéo'),
  };
  const mic = {
    control: root.querySelector('[data-input="mic"]'),
    status: root.getElementById('mic-status'),
    hint: () => labels.headphones,
    startLabel: () => localize('Enable microphone', 'Activer le micro'),
    stopLabel: localize('Turn off microphone', 'Désactiver le micro'),
    request: () =>
      navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      }),
    highPass: 60,
    minHz: 65,
    clarity: 0.82,
    quietStatus: () => localize('Sing a note.', 'Chantez une note.'),
    noPitchStatus: localize('No clear pitch. Try a steady note.', 'Aucune note nette. Essayez de tenir une note.'),
    pitchStatus: localize('Microphone pitch', 'Note du micro'),
  };
  for (const input of [song, mic]) input.note = input.control.querySelector('.note');

  function songDirect() {
    return Boolean(captureMethod) && !song.preferTab;
  }

  function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  function disconnectAudio(session) {
    session.disconnect?.();
    // Stopping captured tracks ends only this copy of the audio, never the video's playback.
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
    // Only the audio track enters the analysis graph. Nothing is routed to the speakers,
    // and the video element keeps playing through its own output.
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

  function readVideoAudio(session) {
    // YouTube reuses one video element and swaps its source between videos and ads.
    // Capture again whenever the element or its source changes.
    const element = player?.isConnected ? player.querySelector(VIDEO) : null;
    const src = element?.currentSrc;
    if (session.element !== element || session.src !== src) {
      disconnectAudio(session);
      session.element = element;
      session.src = src;
    }
    if (!element || element.paused || element.ended || element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return null;
    }
    try {
      session.stream ??= element[captureMethod]();
      // Only audio is analyzed. Release the video copy at once.
      for (const track of session.stream.getVideoTracks()) {
        session.stream.removeTrack(track);
        track.stop();
      }
      const track = session.stream.getAudioTracks().find((candidate) => candidate.readyState === 'live');
      if (session.track !== track) {
        session.disconnect?.();
        session.read = session.disconnect = null;
        session.track = track;
        if (track) prepareAudio(song, session, audioContext, track);
      }
      return session.read?.();
    } catch {
      // Protected or cross-origin media cannot be captured. Offer tab sharing instead.
      const canShare = Boolean(navigator.mediaDevices?.getDisplayMedia);
      song.preferTab = canShare;
      releaseInput(
        song,
        canShare
          ? localize(
              'The browser could not read this video’s audio. Select Video again to share the tab audio.',
              'Le navigateur ne peut pas lire le son de cette vidéo. Sélectionnez Vidéo pour partager le son de l’onglet.',
            )
          : localize(
              'The browser could not read this video’s audio.',
              'Le navigateur ne peut pas lire le son de cette vidéo.',
            ),
      );
      return null;
    }
  }

  async function toggleInput(input) {
    if (input.session) {
      releaseInput(input);
      return;
    }
    const direct = input === song && songDirect();
    const session = { direct };
    input.session = session;
    input.message = '';
    updateReadout(input, null);
    const method = input === song ? 'getDisplayMedia' : 'getUserMedia';
    if (!direct && !navigator.mediaDevices?.[method]) {
      releaseInput(
        input,
        input === song
          ? localize(
              'Tab audio sharing is unavailable in this browser.',
              'Le partage du son de l’onglet est indisponible dans ce navigateur.',
            )
          : localize('Microphone unavailable.', 'Micro indisponible.'),
      );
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
          releaseInput(input, song.hint());
          return;
        }
      }
      if (!track || track.readyState !== 'live') {
        releaseInput(input, labels.ended);
        return;
      }
      track.addEventListener('ended', () => {
        if (input.session === session) releaseInput(input, labels.ended);
      });
      prepareAudio(input, session, context, track);
    } catch (error) {
      if (input.session !== session) return;
      let message = localize('Could not start video analysis.', 'Impossible d’analyser la vidéo.');
      if (!direct) {
        const blocked = error.name === 'NotAllowedError';
        message =
          input === song
            ? blocked
              ? localize('Tab sharing was canceled or blocked.', 'Le partage de l’onglet a été annulé ou bloqué.')
              : song.hint()
            : blocked
              ? localize('Microphone access was canceled or blocked.', 'L’accès au micro a été annulé ou bloqué.')
              : localize('Could not open the microphone.', 'Impossible d’accéder au micro.');
      }
      releaseInput(input, message);
    }
  }

  function updateReadout(input, reading) {
    const { session } = input;
    const pitch = reading?.pitch ?? null;
    const pending = session && !session.direct && !session.read;
    const action = pending ? localize('Cancel', 'Annuler') : session ? input.stopLabel : input.startLabel();
    const pressed = String(Boolean(session));
    setText(input.note, pitch === null ? '—' : noteName(Math.round(pitch)));
    if (input.control.getAttribute('aria-pressed') !== pressed) input.control.setAttribute('aria-pressed', pressed);
    if (input.control.title !== action) input.control.title = action;
    let status = input.message || input.hint();
    if (reading) {
      status = reading.quiet ? input.quietStatus(session) : input.noPitchStatus;
      if (pitch !== null) {
        const hz = (440 * 2 ** ((pitch - 69) / 12)).toFixed(1);
        status = `${hz} Hz · ${input.pitchStatus}`;
      }
    } else if (session && audioContext?.state === 'suspended' && !pending) {
      status = labels.resume;
    } else if (session?.direct) {
      status = labels.waiting;
    }
    setText(input.status, status);
    return pitch;
  }

  function inputNotice(input) {
    if (input.message) return input === mic ? `${input.message} ${mic.hint()}` : input.message;
    const { session } = input;
    if (!session) return '';
    if (!session.read && !session.direct) return input.hint();
    if (audioContext?.state === 'suspended') return labels.resume;
    return session.direct && !session.read ? labels.waiting : '';
  }

  function drawChart(now) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!chart || !width || !height) return;
    const colors = chartColors;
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
    chart.font = '11px Roboto, Arial, system-ui, sans-serif';
    chart.textBaseline = 'middle';
    for (let note = low; note <= high; note++) {
      const sharp = NOTE_NAMES[note % 12].includes('♯');
      chart.fillStyle = sharp ? colors.sharpRow : colors.naturalRow;
      chart.fillRect(0, y(note + 0.5), width, row);
    }
    // Draw labels last so the next row cannot cover the top of a glyph.
    const labelStep = Math.ceil(14 / row);
    chart.fillStyle = colors.label;
    for (let note = low; note <= high; note++) {
      const labelY = y(note);
      if (labelY >= 8 && labelY <= height - 8 && note % labelStep === 0) {
        chart.fillText(noteName(note), 4, labelY);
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
    let band;
    function drawSongBand() {
      if (!band || band.start === band.end) return;
      const left = x(band.start);
      const right = x(Math.min(band.end + SAMPLE_MS, now));
      chart.fillRect(left, y(band.note) - row * 0.39, right - left, row * 0.78);
    }
    for (const point of history) {
      const note = point.song === null ? null : Math.round(point.song);
      if (band && (band.note !== note || point.time - band.end > SAMPLE_MS * 2.5)) {
        drawSongBand();
        band = null;
      }
      if (note === null) continue;
      band ??= { note, start: point.time, end: point.time };
      band.end = point.time;
    }
    drawSongBand();

    chart.globalAlpha = 1;
    chart.fillStyle = colors.mic;
    chart.lineJoin = 'round';
    chart.lineCap = 'round';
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
    chart.strokeStyle = colors.sharpRow;
    chart.lineWidth = 4;
    chart.stroke();
    chart.strokeStyle = colors.mic;
    chart.lineWidth = 2;
    chart.stroke();
    chart.restore();
  }

  function tick() {
    const now = performance.now();
    const running = audioContext?.state === 'running';
    const songReading =
      running && song.session ? (song.session.direct ? readVideoAudio(song.session) : song.session.read?.()) : null;
    const songPitch = updateReadout(song, songReading);
    const micPitch = updateReadout(mic, running ? mic.session?.read?.() : null);
    if (song.session?.read || mic.session?.read) history.push({ time: now, song: songPitch, mic: micPitch });
    while (history.length && history[0].time < now - HISTORY_MS) history.shift();

    const both = songPitch !== null && micPitch !== null;
    const cents = both ? Math.round((micPitch - songPitch) * 100) : null;
    const inTune = both && Math.abs(cents) <= IN_TUNE_CENTS;
    let detail = '';
    if (both) {
      const offset = cents === 0 ? '0¢' : cents > 0 ? `+${cents}¢` : `−${Math.abs(cents)}¢`;
      const tuning = inTune
        ? localize('In tune', 'Juste')
        : cents > 0
          ? localize('Sharp', 'Trop haut')
          : localize('Flat', 'Trop bas');
      detail = `${tuning} · ${offset}`;
    }
    setText(comparison, detail);
    comparison.toggleAttribute('data-in-tune', inTune);
    const message = [inputNotice(song), inputNotice(mic)].filter(Boolean).join(' ');
    setText(notice, message);
    if (!host.hidden) {
      const showChart = Boolean(song.session || mic.session);
      empty.hidden = showChart || Boolean(message);
      chartRegion.hidden = !showChart;
      if (showChart && !document.hidden) drawChart(now);
    }
    if (!song.session && !mic.session) {
      clearInterval(timer);
      timer = undefined;
    }
  }

  function fitPanel() {
    // Keep the panel above the control bar and inside the player at every size,
    // full screen and theater mode included.
    if (!player?.isConnected) return;
    const box = player.getBoundingClientRect();
    if (!box.height) return;
    const controls = player.querySelector('.ytp-chrome-bottom');
    const controlsTop = controls?.getBoundingClientRect().top;
    const gap = controlsTop > box.top && controlsTop < box.bottom ? Math.round(box.bottom - controlsTop) + 8 : 64;
    host.style.setProperty('--gap', `${gap}px`);
    // About 125 px of the panel is header, inputs and time labels.
    const room = box.height - gap - 12 - 125;
    host.style.setProperty('--chart-height', `${Math.round(Math.max(48, Math.min(154, box.height / 4, room)))}px`);
  }
  const resizeObserver = new ResizeObserver(fitPanel);

  function setDockOpen(open) {
    host.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    if (!open) details.open = false;
    if (open) fitPanel();
  }

  function syncColors() {
    const panelStyle = getComputedStyle(panel);
    chartColors = {
      ...pitchColors,
      sharpRow: panelStyle.backgroundColor,
      naturalRow: getComputedStyle(canvas).backgroundColor,
      grid: panelStyle.borderTopColor,
      label: getComputedStyle(empty).color,
    };
  }

  function syncPanels() {
    if (host.hidden) {
      clearInterval(timer);
      timer = undefined;
      releaseInput(song);
      releaseInput(mic);
      history.length = 0;
      return;
    }
    tick();
    if (song.session || mic.session) timer ??= setInterval(tick, SAMPLE_MS);
  }

  function closePanel({ focus = true } = {}) {
    setDockOpen(false);
    syncPanels();
    if (focus && launcher.isConnected) launcher.focus();
  }

  function mountControls() {
    const current = document.querySelector(WATCH_PLAYER);
    if (current && current !== player) {
      resizeObserver.disconnect();
      player = current;
      resizeObserver.observe(player);
    }
    if (!player?.isConnected) {
      if (!host.hidden) closePanel({ focus: false });
      return;
    }
    if (host.parentElement !== player) player.append(host);
    const controls = player.querySelector('.ytp-right-controls');
    if (controls && !controls.contains(launcher)) {
      const anchor = controls.querySelector('.ytp-subtitles-button, .ytp-settings-button');
      if (anchor) anchor.before(launcher);
      else controls.prepend(launcher);
    }
    syncCaptions();
  }

  function syncCaptions() {
    host.toggleAttribute('data-captions', Boolean(player?.querySelector('.ytp-subtitles-button[aria-pressed="true"]')));
  }

  let mountQueued = false;
  function queueMount() {
    if (mountQueued) return;
    mountQueued = true;
    requestAnimationFrame(() => {
      mountQueued = false;
      if (!launcher.isConnected || !host.isConnected || launcher.closest(WATCH_PLAYER) !== player) mountControls();
      else if (!host.hidden) syncCaptions();
    });
  }

  function onNavigate() {
    mountControls();
    const url = new URL(location.href);
    const nextId = url.pathname === '/watch' ? url.searchParams.get('v') : null;
    if (!nextId) {
      // Leaving the watch page (the miniplayer included) stops the analysis.
      if (!host.hidden) closePanel({ focus: false });
    } else if (nextId !== videoId) {
      history.length = 0;
      // A new video may be readable even if the previous one was not.
      if (!song.session) song.preferTab = !captureMethod;
    }
    videoId = nextId;
  }

  launcher.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!host.hidden) {
      closePanel();
      return;
    }
    mountControls();
    syncColors();
    setDockOpen(true);
    syncPanels();
    song.control.focus();
  });
  close.addEventListener('click', () => closePanel());
  panel.addEventListener('keyup', (event) => {
    if (event.key === 'Escape') closePanel();
  });
  for (const input of [song, mic]) {
    input.control.addEventListener('click', () => {
      void toggleInput(input).finally(syncPanels);
      syncPanels();
    });
  }
  panel.addEventListener('click', () => {
    if (audioContext?.state === 'suspended') audioContext.resume().catch(() => {});
  });
  window.addEventListener('pagehide', () => {
    releaseInput(song);
    releaseInput(mic);
    history.length = 0;
    syncPanels();
  });
  window.addEventListener('yt-navigate-finish', onNavigate);
  document.addEventListener('fullscreenchange', () => requestAnimationFrame(fitPanel));
  mountControls();
  new MutationObserver(queueMount).observe(document.body, {
    childList: true,
    subtree: true,
    attributeFilter: ['aria-pressed'],
  });
})();
