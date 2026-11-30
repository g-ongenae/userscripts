// ==UserScript==
// @name         Deezer — Mini lyrics
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.1
// @description  Shows the current song and its lyrics in a compact panel you can select for Firefox Mini Window. Timed lyrics follow playback.
// @description:fr Affiche le titre en cours et ses paroles dans un panneau à sélectionner pour la mini-fenêtre de Firefox. Les paroles synchronisées suivent la lecture.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/deezer/mini-lyrics.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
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
  const UPDATE_MS = 200;
  const LOAD_TIMEOUT_MS = 10000;
  const page = window.wrappedJSObject ?? window;
  const labels = /^fr\b/i.test(document.documentElement.lang)
    ? {
        panel: 'Mini-paroles',
        lyrics: 'Paroles',
        waiting: 'Lancez un titre sur Deezer.',
        loading: 'Chargement des paroles…',
        missing: 'Les paroles de ce titre sont indisponibles.',
        failed: 'Impossible de charger les paroles. Fermez et rouvrez le panneau pour réessayer.',
      }
    : {
        panel: 'Mini lyrics',
        lyrics: 'Lyrics',
        waiting: 'Play a song on Deezer.',
        loading: 'Loading lyrics…',
        missing: 'Lyrics are unavailable for this track.',
        failed: 'Could not load lyrics. Close and reopen the panel to try again.',
      };

  const style = document.createElement('style');
  style.textContent = `
    #${PANEL_ID} {
      all: initial;
      box-sizing: border-box;
      /* Anchor to the page so the panel stays inside Firefox's selected rectangle. */
      position: absolute;
      inset-block-start: min(90px, 14vh);
      inset-inline-end: 16px;
      inline-size: min(370px, calc(100% - 32px));
      block-size: min(430px, 63vh);
      z-index: 1000;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border: 1px solid #49424f;
      border-radius: 12px;
      background: #17141c;
      color: #f7f2fa;
      font: 16px/1.4 system-ui, sans-serif;
      color-scheme: dark;
      box-shadow: 0 8px 24px #0005;
    }
    #${PANEL_ID}[hidden], #${PANEL_ID} [hidden] { display: none; }
    #${PANEL_ID} header {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 14px 16px;
      border-bottom: 1px solid #49424f;
      background: #231e2b;
    }
    #${PANEL_ID} img {
      flex: none;
      inline-size: 48px;
      block-size: 48px;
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
    #${PANEL_ID} h2 { font: 700 17px/1.3 system-ui, sans-serif; }
    #${PANEL_ID} .details { color: #ccc2d5; font-size: 12px; }
    #${PANEL_ID} .lyrics {
      position: relative;
      flex: 1;
      min-block-size: 0;
      padding: 12px 16px;
      overflow-y: auto;
      overflow-anchor: none;
      overscroll-behavior: contain;
    }
    #${PANEL_ID} .lyrics:focus-visible { outline: 2px solid #d9baff; outline-offset: -3px; }
    #${PANEL_ID} .lyrics p { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
    #${PANEL_ID} .lyrics .line { padding: 5px 8px; font-weight: 600; }
    #${PANEL_ID} .lyrics [aria-current="true"] {
      border-radius: 6px;
      background: #38284a;
      color: #eddcff;
    }
    #${PANEL_ID} .lyrics :is(.message, .credits) { color: #ccc2d5; font-size: 13px; }
    #${PANEL_ID} .lyrics .credits { padding: 12px 8px 0; }
    #${PANEL_ID}-toggle {
      flex: none;
      padding: 6px 8px;
      border: 1px solid currentColor;
      border-radius: 6px;
      background: transparent;
      color: inherit;
      font: 600 12px/1.2 system-ui, sans-serif;
      white-space: nowrap;
      cursor: pointer;
    }
    #${PANEL_ID}-toggle:is(:hover, [aria-pressed="true"]) {
      color: #f7f2fa;
      background: #38284a;
    }
  `;
  document.head.append(style);

  const panel = document.createElement('section');
  panel.id = PANEL_ID;
  panel.setAttribute('aria-label', labels.panel);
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
  header.append(cover, songInfo);

  const lyrics = document.createElement('div');
  lyrics.className = 'lyrics';
  lyrics.tabIndex = 0;
  lyrics.setAttribute('role', 'region');
  lyrics.setAttribute('aria-label', labels.lyrics);
  panel.append(header, lyrics);
  document.body.append(panel);

  const toggle = document.createElement('button');
  toggle.id = `${PANEL_ID}-toggle`;
  toggle.type = 'button';
  toggle.textContent = labels.panel;
  toggle.setAttribute('aria-controls', PANEL_ID);
  toggle.setAttribute('aria-pressed', 'false');

  function mountToggle() {
    if (toggle.isConnected) return;
    const player = document.querySelector(PLAYER);
    const anchor = player?.querySelector('[data-testid="lyrics_button"], [data-testid="queue_list_button"]');
    anchor?.before(toggle);
  }

  let timer;
  let trackKey;
  let requestedAt;
  let rendered;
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
    const stamp = /^\[(\d+):(\d+(?:\.\d+)?)\]$/.exec(line.lrc_timestamp);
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

  function update() {
    // Deezer exposes its player on the page. Use its session and lyric cache.
    const player = page.dzPlayer;
    const song = player?.getCurrentSong?.();
    const lyricId = song?.SNG_ID ? Number(player.getCurrentSong('LYRICS_ID')) || 0 : 0;
    const key = song?.SNG_ID ? `${song.SNG_ID}:${lyricId}` : null;
    if (key !== trackKey) {
      trackKey = key;
      requestedAt = null;
      rendered = false;
      timedLines = [];
      activeLine = undefined;
      showTrack(key ? song : null, key ? song.DURATION || player.getDuration?.() : 0);
    }
    if (!key) return showMessage(labels.waiting);
    if (!lyricId) return showMessage(labels.missing);

    if (!rendered) {
      const raw = player.getLyrics?.();
      if (raw != null) {
        renderLyrics(raw, player.getLyricsMetadata?.()?.copyrights);
        rendered = true;
      } else if (requestedAt === null) {
        requestedAt = Date.now();
        showMessage(labels.loading);
        try {
          player.loadLyrics();
        } catch {
          showMessage(labels.failed);
        }
      } else if (Date.now() - requestedAt >= LOAD_TIMEOUT_MS) {
        showMessage(labels.failed);
      }
    }
    if (timedLines.length) followPlayback(player.getPosition?.());
  }

  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-pressed', String(!panel.hidden));
    if (panel.hidden) {
      clearInterval(timer);
    } else {
      trackKey = undefined;
      update();
      timer = setInterval(update, UPDATE_MS);
    }
  });

  mountToggle();
  new MutationObserver(mountToggle).observe(document.body, { childList: true, subtree: true });
})();
