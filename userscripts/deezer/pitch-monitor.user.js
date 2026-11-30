// ==UserScript==
// @name         Deezer — Pitch monitor
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.2.0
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
  const PANEL_ID = 'deezer-pitch-monitor';
  const PLAYER = '[data-testid="miniplayer_container"]';
  const pageRoot = document.documentElement;
  const prefersDark = matchMedia('(prefers-color-scheme: dark)');
  const compact = matchMedia('(max-width: 760px), (max-width: 1200px) and (max-height: 1000px), (max-height: 530px)');
  const french = /^fr\b/i.test(pageRoot.lang);
  const localize = (en, fr) => (french ? fr : en);
  const title = french ? 'Moniteur de justesse' : 'Pitch monitor';
  const labels = {
    song: french ? 'Titre' : 'Song',
    mic: french ? 'Voix' : 'Voice',
    close: french ? 'Fermer le moniteur de justesse' : 'Close pitch monitor',
    details: french ? 'Détails des entrées audio' : 'Audio input details',
    earlier: french ? 'Il y a 8 s' : '8 s ago',
    now: french ? 'Maintenant' : 'Now',
    waiting: french ? 'En attente du titre' : 'Waiting for song',
    idle: french ? 'Sélectionnez une source pour afficher les notes.' : 'Select an input to see pitch history.',
    headphones: french
      ? 'Utilisez un casque pour isoler votre voix.'
      : 'Use headphones to keep the song out of the mic.',
    chart: french
      ? 'Historique des huit dernières secondes. Le titre est en ambre et votre voix en turquoise.'
      : 'Pitch history over eight seconds. Amber bands show the estimated song notes. The teal line shows your voice.',
  };
  const icon = (path) =>
    `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const pitchColors = {
    light: { song: '#874600', mic: '#00635b' },
    dark: { song: '#ffbc71', mic: '#87e7db' },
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

  const palette = `
    --surface: var(--tempo-colors-background-neutral-primary-default, light-dark(#fff, #161417));
    --raised: var(--tempo-colors-background-neutral-secondary-default, light-dark(#f6f3f7, #242326));
    --hover: var(--tempo-colors-background-neutral-secondary-hovered, light-dark(#eee9f2, #302d33));
    --border: var(--divider-secondary, light-dark(#e4dfe8, #38343c));
    --text: var(--tempo-colors-text-neutral-primary-default, light-dark(#17121d, #f8f6fa));
    --muted: var(--tempo-colors-text-neutral-secondary-default, light-dark(#59515f, #a9a4af));
    --accent: var(--tempo-colors-text-neutral-primary-selected, light-dark(#7012ab, #c689ff));
    --focus: var(--tempo-colors-border-neutral-primary-focused, var(--accent));
    --song: light-dark(${pitchColors.light.song}, ${pitchColors.dark.song});
    --mic: light-dark(${pitchColors.light.mic}, ${pitchColors.dark.mic});
    color: var(--text);
    font: 14px/1.35 var(--tempo-fonts-body-default-regular, system-ui, sans-serif);
  `;
  const buttonStyle = `
    box-sizing: border-box;
    display: inline-grid; place-items: center;
    inline-size: 32px; block-size: 32px; flex: none;
    padding: 0; border: 0; border-radius: 50%;
    color: inherit; background: transparent; cursor: pointer;
  `;
  const inputs = `
    <div class="sources">
      <button class="source" data-input="song" type="button" aria-label="${labels.song}" aria-pressed="false" aria-describedby="song-note">
        <span class="dot"></span><span>${labels.song}</span><span class="note" id="song-note">—</span>
      </button>
      <button class="source" data-input="mic" type="button" aria-label="${labels.mic}" aria-pressed="false" aria-describedby="mic-note">
        <span class="dot"></span><span>${labels.mic}</span><span class="note" id="mic-note">—</span>
      </button>
    </div>
  `;
  const inputStyle = `
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .sources { display: flex; flex-wrap: wrap; gap: 6px; }
    .source {
      display: inline-flex; align-items: center; gap: 6px; min-block-size: 30px;
      border: 1px solid var(--border); border-radius: 999px;
      padding: 3px 9px; color: var(--text); background: transparent;
      font: 600 12px/1.25 var(--tempo-fonts-body-default-regular, system-ui, sans-serif);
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
  `;
  const host = document.createElement('div');
  host.id = PANEL_ID;
  host.hidden = true;
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host {
        all: initial; position: fixed; z-index: 900;
        inset-inline-end: max(16px, env(safe-area-inset-right));
        inset-block-end: 96px;
        color-scheme: light dark;
        ${palette}
      }
      :host([hidden]) { display: none; }
      :host([data-theme="light"]) { color-scheme: light; }
      :host([data-theme="dark"]) { color-scheme: dark; }
      :host([data-full-player]) {
        inset-inline-start: max(16px, env(safe-area-inset-left)); inset-inline-end: auto;
      }
      ${inputStyle}
      section {
        inline-size: min(390px, calc(100vw - 32px));
        max-block-size: calc(100dvh - 96px - 16px);
        overflow: auto; padding: 10px 12px 12px;
        border: 1px solid var(--border); border-radius: 12px;
        background: var(--surface); box-shadow: 0 8px 24px light-dark(#21182929, #0008);
      }
      @media (min-width: 768px) {
        :host([data-full-player]) section { inline-size: min(390px, calc(40vw - 32px)); }
      }
      header, .time { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      header { margin-block-end: 6px; }
      h2 { font-size: 16px; margin: 0; font-weight: 700; }
      header button, summary { ${buttonStyle} }
      header button:hover, summary:hover { background: var(--hover); }
      summary { list-style: none; font-weight: 700; color: var(--muted); }
      summary::-webkit-details-marker { display: none; }
      .input-row { position: relative; min-block-size: 32px; }
      .input-row .sources { padding-inline-end: 40px; }
      details > summary { position: absolute; inset-block-start: 0; inset-inline-end: 0; }
      .details {
        margin-block-start: 8px; padding: 8px;
        border-radius: 6px; background: var(--raised); color: var(--muted); font-size: 12px;
      }
      .details p { margin: 0 0 4px; }
      .details p:last-child { margin: 0; }
      .chart { margin-block-start: 8px; }
      canvas {
        display: block; inline-size: 100%; block-size: clamp(90px, 22dvh, 154px);
        background: color-mix(in srgb, var(--raised), var(--surface) 30%); border-radius: 6px;
      }
      :host([data-full-player]) canvas { block-size: clamp(74px, 12dvh, 118px); }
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
        ${inputs}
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
  `;
  document.body.append(host);

  const launcher = document.createElement('button');
  launcher.id = `${PANEL_ID}-toggle`;
  launcher.type = 'button';
  launcher.title = title;
  launcher.setAttribute('aria-label', title);
  launcher.setAttribute('aria-expanded', 'false');
  launcher.setAttribute('aria-controls', PANEL_ID);
  launcher.innerHTML = icon('<path d="M3 12h3l2-5 3 10 3-13 3 12 2-4h2"/>');
  const launcherStyle = document.createElement('style');
  launcherStyle.textContent = `
    #${launcher.id} { ${buttonStyle} }
    #${launcher.id}:hover {
      background: var(--tempo-colors-background-neutral-secondary-hovered, light-dark(#eee9f2, #302d33));
    }
    #${launcher.id}[aria-expanded="true"] {
      color: var(--tempo-colors-text-neutral-primary-selected, light-dark(#7012ab, #c689ff));
    }
    #${launcher.id}:focus-visible {
      outline: 2px solid var(--tempo-colors-border-neutral-primary-focused, #a342f3);
      outline-offset: 2px;
    }
  `;
  document.head.append(launcherStyle);

  const panel = root.querySelector('section');
  const close = root.getElementById('close');
  const comparison = root.getElementById('comparison');
  const canvas = root.querySelector('canvas');
  const chart = canvas.getContext('2d');
  const chartRegion = root.querySelector('.chart');
  const empty = root.querySelector('.empty');
  const details = root.querySelector('details');
  const dockNotice = root.querySelector('.notice');

  const mini = document.createElement('div');
  const miniRoot = mini.attachShadow({ mode: 'open' });
  miniRoot.innerHTML = `
    <style>
      :host { display: block; padding: 6px 12px; border-block-start: 1px solid var(--border); ${palette} }
      ${inputStyle}
      .sources { justify-content: space-between; }
    </style>
    ${inputs}
    <p class="notice" role="status"></p>
  `;
  const miniNotice = miniRoot.querySelector('.notice');
  const history = [];
  let audioContext;
  let timer;
  let chartColors;
  let noticeSurface = dockNotice;

  const song = {
    controls: [root, miniRoot].map((surface) => surface.querySelector('[data-input="song"]')),
    status: root.getElementById('song-status'),
    startLabel: capturePlayerAudio
      ? localize('Analyze song', 'Analyser le titre')
      : localize('Share tab audio', 'Partager le son de l’onglet'),
    stopLabel: localize('Stop analyzing the song', 'Arrêter l’analyse du titre'),
    hint: capturePlayerAudio
      ? localize('Play a song on Deezer.', 'Lancez un titre sur Deezer.')
      : localize(
          'Select this Deezer tab and turn on tab audio.',
          'Sélectionnez cet onglet Deezer et activez le partage audio.',
        ),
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
    quietStatus: capturePlayerAudio
      ? labels.waiting
      : localize('Play a song in the shared tab.', 'Lancez un titre dans l’onglet partagé.'),
    noPitchStatus: localize('No clear pitch in the mix.', 'Aucune note nette dans le titre.'),
    pitchStatus: localize('Dominant pitch in the mix', 'Note dominante du titre'),
  };
  const mic = {
    controls: [root, miniRoot].map((surface) => surface.querySelector('[data-input="mic"]')),
    status: root.getElementById('mic-status'),
    startLabel: localize('Enable microphone', 'Activer le micro'),
    stopLabel: localize('Turn off microphone', 'Désactiver le micro'),
    hint: labels.headphones,
    request: () =>
      navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      }),
    highPass: 60,
    minHz: 65,
    clarity: 0.82,
    quietStatus: localize('Sing a note.', 'Chantez une note.'),
    noPitchStatus: localize('No clear pitch. Try a steady note.', 'Aucune note nette. Essayez de tenir une note.'),
    pitchStatus: localize('Microphone pitch', 'Note du micro'),
  };

  for (const input of [song, mic]) {
    input.notes = input.controls.map((control) => control.querySelector('.note'));
  }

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
      song.message = localize(
        'Firefox could not read this song’s audio.',
        'Firefox ne peut pas lire le son de ce titre.',
      );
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
          releaseInput(input, song.hint);
          return;
        }
      }
      if (!track || track.readyState !== 'live') {
        releaseInput(input, localize('Audio input ended. Try again.', 'L’entrée audio a été coupée. Réessayez.'));
        return;
      }
      track.addEventListener('ended', () => {
        if (input.session === session)
          releaseInput(input, localize('Audio input ended. Try again.', 'L’entrée audio a été coupée. Réessayez.'));
      });
      prepareAudio(input, session, context, track);
    } catch (error) {
      if (input.session !== session) return;
      let message = localize('Could not start song analysis.', 'Impossible d’analyser le titre.');
      if (!direct) {
        const blocked = error.name === 'NotAllowedError';
        message =
          input === song
            ? blocked
              ? localize('Tab sharing was canceled or blocked.', 'Le partage de l’onglet a été annulé ou bloqué.')
              : song.hint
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
    const direct = input === song && capturePlayerAudio;
    const pending = session && !direct && !session.read;
    const action = pending ? localize('Cancel', 'Annuler') : session ? input.stopLabel : input.startLabel;
    const note = pitch === null ? '—' : noteName(Math.round(pitch));
    const pressed = String(Boolean(session));
    for (const output of input.notes) setText(output, note);
    for (const control of input.controls) {
      if (control.getAttribute('aria-pressed') !== pressed) control.setAttribute('aria-pressed', pressed);
      if (control.title !== action) control.title = action;
    }
    let status = input.message || input.hint;
    if (reading) {
      status = reading.quiet ? input.quietStatus : input.noPitchStatus;
      if (pitch !== null) {
        const hz = (440 * 2 ** ((pitch - 69) / 12)).toFixed(1);
        status = `${hz} Hz · ${input.pitchStatus}`;
      }
    } else if (session && audioContext?.state === 'suspended' && !pending) {
      status = localize('Click the panel to resume audio.', 'Cliquez sur le panneau pour reprendre l’analyse.');
    } else if (session && direct) {
      status = labels.waiting;
    }
    setText(input.status, status);
    return pitch;
  }

  function inputNotice(input) {
    if (input.message) return input === mic ? `${input.message} ${mic.hint}` : input.message;
    const { session } = input;
    if (!session) return '';
    const direct = input === song && capturePlayerAudio;
    if (!session.read && !direct) return input.hint;
    if (audioContext?.state === 'suspended') {
      return localize('Click the panel to resume audio.', 'Cliquez sur le panneau pour reprendre l’analyse.');
    }
    return direct && !session.read ? labels.waiting : '';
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
    chart.font = '11px system-ui, sans-serif';
    chart.textBaseline = 'middle';
    for (let note = low; note <= high; note++) {
      const sharp = NOTE_NAMES[note % 12].includes('♯');
      chart.fillStyle = sharp ? colors.sharpRow : colors.naturalRow;
      chart.fillRect(0, y(note + 0.5), width, row);
      const labelY = y(note);
      if (labelY >= 8 && labelY <= height - 8 && (row >= 13 || note % (row >= 6 ? 3 : 6) === 0)) {
        chart.fillStyle = colors.label;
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
      running && song.session ? (capturePlayerAudio ? readPlayerAudio(song.session) : song.session.read?.()) : null;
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
    const notice = [inputNotice(song), inputNotice(mic)].filter(Boolean).join(' ');
    const showMiniNotice = host.hidden || (noticeSurface === miniNotice && miniIsOpen());
    setText(dockNotice, showMiniNotice ? '' : notice);
    setText(miniNotice, showMiniNotice ? notice : '');
    if (!host.hidden) {
      const showChart = Boolean(song.session || mic.session);
      empty.hidden = showChart || Boolean(notice);
      chartRegion.hidden = !showChart;
      if (showChart && !document.hidden) drawChart(now);
    }
    if (!song.session && !mic.session) {
      clearInterval(timer);
      timer = undefined;
    }
  }

  function setDockOpen(open) {
    host.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    if (!open) details.open = false;
  }

  function syncTheme() {
    const theme = pageRoot.dataset.theme;
    host.dataset.theme = theme === 'light' || theme === 'dark' ? theme : prefersDark.matches ? 'dark' : 'light';
    const panelStyle = getComputedStyle(panel);
    chartColors = {
      ...pitchColors[host.dataset.theme],
      sharpRow: panelStyle.backgroundColor,
      naturalRow: getComputedStyle(canvas).backgroundColor,
      grid: panelStyle.borderTopColor,
      label: getComputedStyle(empty).color,
    };
    if (!host.hidden) drawChart(performance.now());
  }

  const miniIsOpen = () => mini.isConnected && !mini.parentElement.hidden;

  function syncPanels() {
    if (host.hidden && !miniIsOpen()) {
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

  function mountControls() {
    const player = document.querySelector(PLAYER);
    host.toggleAttribute('data-full-player', Boolean(player?.querySelector('.player-lyrics-full')));
    if (!launcher.isConnected) {
      const queue = player?.querySelector('[data-testid="queue_list_button"]');
      const anchor = queue ?? player?.querySelector('[data-testid="lyrics_button"], [data-testid^="volume_button_"]');
      anchor?.before(launcher);
    }
    const miniPanel = document.querySelector('[data-deezer-pitch-slot]');
    if (miniPanel && mini.parentElement !== miniPanel) {
      miniPanel.append(mini);
      syncPanels();
    }
  }

  function closePanel() {
    setDockOpen(false);
    syncPanels();
    launcher.focus();
  }

  launcher.addEventListener('click', () => {
    if (!host.hidden) {
      closePanel();
      return;
    }
    setDockOpen(true);
    if (compact.matches) document.dispatchEvent(new Event('deezer-pitch:open'));
    syncPanels();
    song.controls[0].focus();
  });
  document.addEventListener('deezer-mini-lyrics:visibility', () => {
    mountControls();
    if (compact.matches && miniIsOpen()) setDockOpen(false);
    syncPanels();
  });
  compact.addEventListener('change', () => {
    if (compact.matches && miniIsOpen() && !host.hidden) {
      setDockOpen(false);
      syncPanels();
    }
  });
  close.addEventListener('click', closePanel);
  panel.addEventListener('keyup', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closePanel();
    }
  });
  for (const input of [song, mic]) {
    for (const control of input.controls) {
      control.addEventListener('click', () => {
        noticeSurface = control.getRootNode() === root ? dockNotice : miniNotice;
        void toggleInput(input).finally(syncPanels);
        syncPanels();
      });
    }
  }
  for (const surface of [panel, mini]) {
    surface.addEventListener('click', () => {
      if (audioContext?.state === 'suspended') audioContext.resume().catch(() => {});
    });
  }
  window.addEventListener('pagehide', () => {
    releaseInput(song);
    releaseInput(mic);
    history.length = 0;
    syncPanels();
  });
  syncTheme();
  prefersDark.addEventListener('change', syncTheme);
  new MutationObserver(syncTheme).observe(pageRoot, {
    attributes: true,
    attributeFilter: ['data-theme', 'style', 'class'],
  });
  mountControls();
  new MutationObserver(mountControls).observe(document.body, { childList: true, subtree: true });
})();
