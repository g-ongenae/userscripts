// ==UserScript==
// @name         Deezer — Mini lyrics
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.4.0
// @description  Shows synced lyrics and playback controls in a compact panel you can select for Firefox Mini Window.
// @description:fr Affiche les paroles synchronisées et les commandes de lecture dans un panneau à sélectionner pour la mini-fenêtre de Firefox.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/deezer/mini-lyrics.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @updateURL    https://update.greasyfork.org/scripts/608323.meta.js
// @downloadURL  https://update.greasyfork.org/scripts/608323.user.js
// @match        https://www.deezer.com/*
// @match        https://deezer.com/*
// @run-at       document-end
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const PANEL_ID = 'deezer-mini-lyrics';
  const PLAYER = '[data-testid="miniplayer_container"]';
  const PITCH_TOGGLE = '#deezer-pitch-monitor-toggle';
  const UPDATE_MS = 200;
  const LOAD_TIMEOUT_MS = 10000;
  const page = window.wrappedJSObject ?? window;
  const labels = /^fr\b/i.test(document.documentElement.lang)
    ? {
        panel: 'Mini-paroles',
        lyrics: 'Paroles',
        close: 'Fermer les mini-paroles',
        previous: 'Titre précédent',
        play: 'Lire',
        pause: 'Pause',
        next: 'Titre suivant',
        favorite: 'Coup de cœur',
        like: 'Ajouter aux Coups de cœur',
        unlike: 'Retirer des Coups de cœur',
        volume: 'Volume',
        waiting: 'Lancez un titre sur Deezer.',
        loading: 'Chargement des paroles…',
        missing: 'Les paroles de ce titre sont indisponibles.',
        failed: 'Impossible de charger les paroles. Fermez et rouvrez le panneau pour réessayer.',
      }
    : {
        panel: 'Mini lyrics',
        lyrics: 'Lyrics',
        close: 'Close mini lyrics',
        previous: 'Previous track',
        play: 'Play',
        pause: 'Pause',
        next: 'Next track',
        favorite: 'Favorite',
        like: 'Add to favorites',
        unlike: 'Remove from favorites',
        volume: 'Volume',
        waiting: 'Play a song on Deezer.',
        loading: 'Loading lyrics…',
        missing: 'Lyrics are unavailable for this track.',
        failed: 'Could not load lyrics. Close and reopen the panel to try again.',
      };

  const icon = (path) =>
    `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;

  const style = document.createElement('style');
  style.textContent = `
    #${PANEL_ID}, #${PANEL_ID}-toggle {
      --mini-lyrics-highlight: var(--tempo-colors-background-neutral-secondary-selected, light-dark(#eadcf7, #38284a));
      --mini-lyrics-hover: var(--tempo-colors-background-neutral-secondary-hovered, light-dark(#eee9f2, #302d33));
      --mini-lyrics-accent: var(--tempo-colors-text-neutral-primary-selected, light-dark(#7012ab, #c689ff));
      --mini-lyrics-focus: var(--tempo-colors-border-neutral-primary-focused, var(--mini-lyrics-accent));
      color-scheme: light dark;
    }
    :root[data-theme="light"] :is(#${PANEL_ID}, #${PANEL_ID}-toggle) { color-scheme: light; }
    :root[data-theme="dark"] :is(#${PANEL_ID}, #${PANEL_ID}-toggle) { color-scheme: dark; }
    #${PANEL_ID} {
      all: initial;
      --mini-lyrics-border: var(--divider-secondary, light-dark(#e4dfe8, #38343c));
      --mini-lyrics-surface: var(--tempo-colors-background-neutral-primary-default, light-dark(#fff, #161417));
      --mini-lyrics-secondary: var(--tempo-colors-text-neutral-secondary-default, light-dark(#59515f, #a9a4af));
      box-sizing: border-box;
      /* Firefox preserves the layout viewport when it frames a selection. */
      position: fixed;
      inset-block-start: min(100px, 15vh);
      inset-inline: 0;
      margin-inline: auto;
      inline-size: min(370px, calc(100% - 32px));
      block-size: min(430px, 63vh);
      z-index: 900;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border: 1px solid var(--mini-lyrics-border);
      border-radius: 12px;
      background: var(--mini-lyrics-surface);
      color: var(--tempo-colors-text-neutral-primary-default, light-dark(#17121d, #f8f6fa));
      font: 16px/1.4 var(--tempo-fonts-body-default-regular, system-ui, sans-serif);
      color-scheme: light dark;
      box-shadow: 0 8px 24px light-dark(#21182929, #0005);
    }
    #${PANEL_ID}[hidden], #${PANEL_ID} [hidden] { display: none; }
    #${PANEL_ID} header {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px 4px;
    }
    #${PANEL_ID} img {
      flex: none;
      inline-size: 40px;
      block-size: 40px;
      object-fit: cover;
      border-radius: 6px;
    }
    #${PANEL_ID} .song { min-inline-size: 0; flex: 1; }
    #${PANEL_ID} h2, #${PANEL_ID} .details {
      margin: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${PANEL_ID} h2 { font-size: 16px; font-weight: 700; line-height: 1.25; }
    #${PANEL_ID} .details { color: var(--mini-lyrics-secondary); font-size: 12px; }
    #${PANEL_ID} .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      padding: 2px 12px 6px;
      border-bottom: 1px solid var(--mini-lyrics-border);
    }
    #${PANEL_ID} .track-controls { display: flex; gap: 4px; }
    #${PANEL_ID}-toggle, #${PANEL_ID} :is(.controls button, .close) {
      box-sizing: border-box;
      display: inline-grid; place-items: center;
      inline-size: 32px; block-size: 32px; flex: none;
      padding: 0; border: 0; border-radius: 50%;
      color: inherit; background: transparent; cursor: pointer;
    }
    #${PANEL_ID}-toggle:hover, #${PANEL_ID} button:hover:not(:disabled) { background: var(--mini-lyrics-hover); }
    #${PANEL_ID}-toggle[aria-expanded="true"] { color: var(--mini-lyrics-accent); }
    #${PANEL_ID}-toggle:focus-visible, #${PANEL_ID} :focus-visible {
      outline: 2px solid var(--mini-lyrics-focus); outline-offset: 2px;
    }
    #${PANEL_ID} .controls button[aria-pressed="true"] { color: light-dark(#a52553, #ff9ab9); }
    #${PANEL_ID} .controls button:disabled { opacity: 0.45; cursor: default; }
    #${PANEL_ID} .controls .volume-toggle { margin-inline-start: auto; }
    #${PANEL_ID} .volume {
      flex: 1 1 100%;
      align-items: center;
      gap: 8px;
      color: var(--mini-lyrics-secondary);
      font-size: 12px;
    }
    #${PANEL_ID} .volume:not([hidden]) { display: flex; }
    #${PANEL_ID} .volume input {
      flex: 1;
      min-inline-size: 0;
      margin: 0;
      accent-color: var(--mini-lyrics-accent);
    }
    #${PANEL_ID} .lyrics {
      position: relative;
      flex: 1;
      min-block-size: 0;
      padding: 12px 16px 16px;
      overflow-y: auto;
      overflow-anchor: none;
      overscroll-behavior: contain;
      mask-image: linear-gradient(#000 calc(100% - 12px), transparent);
    }
    #${PANEL_ID} .lyrics:focus-visible { outline: 2px solid var(--mini-lyrics-accent); outline-offset: -3px; }
    #${PANEL_ID} .lyrics p { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
    #${PANEL_ID} .lyrics .line { padding: 5px 8px; font-weight: 600; }
    #${PANEL_ID} .lyrics [aria-current="true"] {
      border-radius: 6px;
      background: var(--mini-lyrics-highlight);
      color: var(--mini-lyrics-accent);
    }
    #${PANEL_ID} .lyrics :is(.message, .credits) { color: var(--mini-lyrics-secondary); font-size: 13px; }
    #${PANEL_ID} .lyrics .credits { padding: 12px 8px 0; }
  `;
  document.head.append(style);

  const panel = document.createElement('section');
  panel.id = PANEL_ID;
  panel.setAttribute('aria-label', labels.panel);
  panel.setAttribute('data-deezer-pitch-slot', '');
  panel.hidden = true;

  const header = document.createElement('header');
  const cover = document.createElement('img');
  cover.alt = '';
  cover.hidden = true;
  const songInfo = document.createElement('div');
  songInfo.className = 'song';
  const title = document.createElement('h2');
  const details = document.createElement('p');
  details.className = 'details';
  songInfo.append(title, details);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'close';
  close.title = labels.close;
  close.setAttribute('aria-label', labels.close);
  close.innerHTML = icon('<path d="m6 6 12 12M18 6 6 18"/>');
  header.append(cover, songInfo, close);

  const controls = document.createElement('div');
  controls.className = 'controls';
  const trackControls = document.createElement('div');
  trackControls.className = 'track-controls';
  const playIcon = '<path fill="currentColor" stroke="none" d="M9 5v14l11-7z"/>';
  const pauseIcon = '<path d="M9 6v12m6-12v12" stroke-width="3"/>';
  const heart = '<path d="M12 20s-8-4.7-8-10a4.2 4.2 0 0 1 8-1.6A4.2 4.2 0 0 1 20 10c0 5.3-8 10-8 10z"/>';
  const previous = addPlayerButton(
    '<path d="M6 6v12m11 0-9-6 9-6z"/>',
    labels.previous,
    'button[data-testid="previous_track_button"]',
  );
  const play = addPlayerButton(
    playIcon,
    labels.play,
    'button[data-testid^="play_button_"], button[data-testid="play_button"]',
  );
  const next = addPlayerButton(
    '<path d="M18 6v12M7 6l9 6-9 6z"/>',
    labels.next,
    'button[data-testid="next_track_button"]',
  );
  const favorite = addPlayerButton(heart, labels.favorite, 'button[data-testid^="add_to_favorite_button_"]');
  const playerButtons = [previous, play, next, favorite];
  favorite.button.setAttribute('aria-pressed', 'false');
  favorite.button.title = labels.like;

  const volumeToggle = document.createElement('button');
  volumeToggle.type = 'button';
  volumeToggle.className = 'volume-toggle';
  volumeToggle.innerHTML = icon('<path d="M4 9h4l4-4v14l-4-4H4zM16 9a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12"/>');
  volumeToggle.title = labels.volume;
  volumeToggle.setAttribute('aria-label', labels.volume);
  volumeToggle.setAttribute('aria-controls', `${PANEL_ID}-volume`);

  const volumeLabel = document.createElement('label');
  volumeLabel.id = `${PANEL_ID}-volume`;
  volumeLabel.className = 'volume';
  volumeLabel.textContent = labels.volume;
  const volume = document.createElement('input');
  volume.type = 'range';
  volume.min = '0';
  volume.max = '100';
  volume.value = '0';
  volume.disabled = true;
  volume.addEventListener('input', () => {
    // Deezer uses a 0–1 scale. The second argument saves the setting.
    page.dzPlayer?.control?.setVolume?.(volume.valueAsNumber / 100, true);
  });
  volumeLabel.append(volume);
  setVolumeExpanded(false);
  volumeToggle.addEventListener('click', () => setVolumeExpanded(volumeLabel.hidden));
  controls.append(trackControls, volumeToggle, volumeLabel);

  const lyrics = document.createElement('div');
  lyrics.className = 'lyrics';
  lyrics.tabIndex = 0;
  lyrics.setAttribute('role', 'region');
  lyrics.setAttribute('aria-label', labels.lyrics);
  panel.append(header, controls, lyrics);
  document.body.append(panel);

  const toggle = document.createElement('button');
  toggle.id = `${PANEL_ID}-toggle`;
  toggle.type = 'button';
  toggle.innerHTML = icon('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 10h10m-10 4h7"/>');
  toggle.title = labels.panel;
  toggle.setAttribute('aria-label', labels.panel);
  toggle.setAttribute('aria-controls', PANEL_ID);
  toggle.setAttribute('aria-expanded', 'false');

  function setVolumeExpanded(expanded) {
    volumeLabel.hidden = !expanded;
    volumeToggle.setAttribute('aria-expanded', String(expanded));
  }

  function canClick(button) {
    return button && !button.disabled && button.getAttribute('aria-disabled') !== 'true';
  }

  function addPlayerButton(path, label, selector) {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = icon(path);
    button.title = label;
    button.setAttribute('aria-label', label);
    button.disabled = true;
    button.addEventListener('click', () => {
      const nativeButton = document.querySelector(PLAYER)?.querySelector(selector);
      if (canClick(nativeButton)) nativeButton.click();
    });
    trackControls.append(button);
    return { button, selector };
  }

  function syncControls(player, hasSong) {
    const nativePlayer = document.querySelector(PLAYER);
    for (const control of playerButtons) {
      const nativeButton = nativePlayer?.querySelector(control.selector);
      control.button.disabled = !hasSong || !canClick(nativeButton);
      if (control === play) {
        const playing = hasSong && nativeButton?.dataset.testid === 'play_button_pause';
        const label = playing ? labels.pause : labels.play;
        if (control.button.title !== label) {
          control.button.innerHTML = icon(playing ? pauseIcon : playIcon);
          control.button.title = label;
          control.button.setAttribute('aria-label', label);
        }
      } else if (control === favorite) {
        const liked = hasSong && nativeButton?.dataset.testid === 'add_to_favorite_button_on';
        if (control.button.getAttribute('aria-pressed') !== String(liked)) {
          control.button.querySelector('path').setAttribute('fill', liked ? 'currentColor' : 'none');
          control.button.title = liked ? labels.unlike : labels.like;
          control.button.setAttribute('aria-pressed', String(liked));
        }
      }
    }
    const level = player?.getVolume?.();
    volume.disabled = !Number.isFinite(level) || typeof player?.control?.setVolume !== 'function';
    const percent = !volume.disabled && !player.isMuted?.() ? Math.round(level * 100) : 0;
    if (volume.valueAsNumber !== percent) volume.valueAsNumber = percent;
  }

  function mountToggle() {
    if (toggle.isConnected) return;
    const player = document.querySelector(PLAYER);
    const anchor =
      player?.querySelector(PITCH_TOGGLE) ??
      player?.querySelector('[data-testid="queue_list_button"]') ??
      player?.querySelector('[data-testid="lyrics_button"], [data-testid^="volume_button_"]');
    anchor?.before(toggle);
  }

  let timer;
  let trackKey;
  let request;
  let lyricsQuery;
  let timedLines = [];
  let activeLine;

  function showMessage(text) {
    if (lyrics.firstElementChild?.className === 'message' && lyrics.firstElementChild.textContent === text) return;
    const message = document.createElement('p');
    message.className = 'message';
    message.setAttribute('role', 'status');
    message.textContent = text;
    lyrics.replaceChildren(message);
    lyrics.scrollTop = 0;
  }

  function showTrack(song, duration) {
    title.textContent = song?.SNG_TITLE || labels.panel;
    title.title = title.textContent;
    const seconds = Math.floor(duration);
    const time =
      Number.isFinite(seconds) && seconds > 0
        ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
        : '';
    const pieces = [song?.ART_NAME, song?.ALB_TITLE, time].filter(Boolean);
    details.textContent = pieces.join(' · ');
    details.title = details.textContent;
    details.hidden = !pieces.length;
    const hash = song?.ALB_PICTURE;
    cover.hidden = !/^[a-f0-9]{32}$/i.test(hash ?? '');
    if (cover.hidden) cover.removeAttribute('src');
    else cover.src = `https://images.deezer.com/images/cover/${hash}/96x96-000000-80-0-0.jpg`;
  }

  function lineTime(line) {
    if (line.milliseconds != null && line.milliseconds !== '' && Number.isFinite(Number(line.milliseconds))) {
      return Number(line.milliseconds);
    }
    const stamp = /^\[(\d+):(\d+(?:\.\d+)?)\]$/.exec(line.lrcTimestamp);
    return stamp ? Math.round((Number(stamp[1]) * 60 + Number(stamp[2])) * 1000) : null;
  }

  function renderLyrics(raw, credits) {
    const rows = typeof raw === 'string' ? raw.split(/\r\n?|\n/) : Array.isArray(raw) ? raw : [];
    const fragment = document.createDocumentFragment();
    let hasText = false;
    for (const row of rows) {
      const text = typeof row === 'string' ? row : row?.line;
      if (typeof text !== 'string') continue;
      const line = document.createElement('p');
      line.className = 'line';
      line.textContent = text.trim() ? text : '\u00a0';
      hasText ||= Boolean(text.trim());
      const time = typeof row === 'string' ? null : lineTime(row);
      if (time !== null) timedLines.push({ time, line });
      fragment.append(line);
    }
    if (!hasText) {
      timedLines = [];
      showMessage(labels.missing);
      return;
    }
    timedLines.sort((a, b) => a.time - b.time);
    if (credits) {
      const note = document.createElement('p');
      note.className = 'credits';
      note.textContent = credits;
      fragment.append(note);
    }
    lyrics.replaceChildren(fragment);
    lyrics.scrollTop = 0;
  }

  function followPlayback(seconds) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return;
    const current = timedLines.findLast(({ time }) => time <= seconds * 1000)?.line;
    if (current === activeLine) return;
    activeLine?.removeAttribute('aria-current');
    activeLine = current;
    if (current?.textContent.trim()) current.setAttribute('aria-current', 'true');
    lyrics.scrollTop = current ? current.offsetTop - (lyrics.clientHeight - current.offsetHeight) / 2 : 0;
  }

  function findLyricsClient() {
    // The player toolbar is rendered under Deezer's Apollo provider. Reuse
    // that client so Deezer handles authentication, locale and its own cache.
    const nativePlayer = document.querySelector(PLAYER);
    const node = nativePlayer?.wrappedJSObject ?? nativePlayer;
    const key = node && Object.keys(node).find((name) => name.startsWith('__reactFiber$'));
    for (let fiber = key && node[key]; fiber; fiber = fiber.return) {
      const client = fiber.memoizedProps?.value?.client;
      if (typeof client?.query === 'function' && client.cache) return client;
    }
    return page.__APOLLO_CLIENT__;
  }

  function getLyricsQuery() {
    if (lyricsQuery) return lyricsQuery;
    let runtime;
    const captureRuntime = (require) => {
      runtime = require;
    };
    const callback =
      page !== window && typeof exportFunction === 'function' ? exportFunction(captureRuntime, page) : captureRuntime;
    page.webpackJsonpDeezer.push(page.Array.of(page.Array.of(PANEL_ID), new page.Object(), callback));
    // Find the bundled GraphQL parser by its diagnostic text. Webpack module
    // IDs and minified export names can change between Deezer builds.
    const parserModule = Object.keys(runtime.m).find((id) => String(runtime.m[id]).includes('graphql-tag enforces'));
    const gql = Object.values(runtime(parserModule)).find(
      (value) => typeof value === 'function' && value.gql === value,
    );
    lyricsQuery = gql(`
      query GetLyrics($trackId: String!) {
        track(trackId: $trackId) {
          id
          lyrics {
            id
            text
            synchronizedLines { line milliseconds lrcTimestamp }
            synchronizedWordByWordLines { start words { word } }
            copyright
          }
        }
      }
    `);
    return lyricsQuery;
  }

  async function loadLyrics(trackId, pending) {
    try {
      const client = findLyricsClient();
      const options = new page.Object();
      options.query = getLyricsQuery();
      options.variables = new page.Object();
      options.variables.trackId = trackId;
      const result = await client.query(options);
      if (pending !== request || panel.hidden) return;
      if (!result.data || result.errors?.length) throw new Error('Deezer lyrics request failed');

      const data = result.data.track?.lyrics;
      let rows = data?.synchronizedLines;
      if (!rows?.some((line) => line?.line?.trim()) && data?.synchronizedWordByWordLines?.length) {
        rows = Array.from(data.synchronizedWordByWordLines, (line) => ({
          line: Array.from(line.words, (word) => word.word.trim()).join(' '),
          milliseconds: line.start,
        }));
      }
      renderLyrics(rows?.some((line) => line?.line?.trim()) ? rows : data?.text, data?.copyright);
    } catch {
      if (pending === request && !panel.hidden) showMessage(labels.failed);
    } finally {
      pending.finished = true;
    }
  }

  function update() {
    const player = page.dzPlayer;
    const song = player?.getCurrentSong?.();
    const key = song?.SNG_ID ? String(song.SNG_ID) : null;
    syncControls(player, Boolean(key));
    if (key !== trackKey) {
      trackKey = key;
      request = null;
      timedLines = [];
      activeLine = undefined;
      showTrack(key ? song : null, key ? song.DURATION || player.getDuration?.() : 0);
      if (!key) return showMessage(labels.waiting);
      showMessage(labels.loading);
      request = { started: Date.now(), finished: false };
      void loadLyrics(key, request);
    } else if (request && !request.finished && Date.now() - request.started >= LOAD_TIMEOUT_MS) {
      showMessage(labels.failed);
    }
    if (timedLines.length) followPlayback(player.getPosition?.());
  }

  function setOpen(open) {
    if (open === !panel.hidden) return;
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    document.dispatchEvent(new Event('deezer-mini-lyrics:visibility'));
    if (open) {
      trackKey = undefined;
      update();
      timer = setInterval(update, UPDATE_MS);
    } else {
      setVolumeExpanded(false);
      clearInterval(timer);
    }
  }

  toggle.addEventListener('click', () => setOpen(panel.hidden));
  close.addEventListener('click', () => {
    setOpen(false);
    toggle.focus();
  });
  panel.addEventListener('keyup', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close.click();
    }
  });
  document.addEventListener('deezer-pitch:open', () => setOpen(false));

  mountToggle();
  new MutationObserver(mountToggle).observe(document.body, { childList: true, subtree: true });
})();
