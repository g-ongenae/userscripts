// ==UserScript==
// @name         GitHub — Mermaid Viewer
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.2
// @description  Preview Mermaid diagrams in JSDoc and Markdown on GitHub and compare changes side by side. Clicking a badge sends the diagram to mermaid.ink.
// @description:fr  Prévisualise les diagrammes Mermaid dans la JSDoc et le Markdown sur GitHub et compare les modifications côte à côte. Un clic sur le bouton envoie le diagramme à mermaid.ink.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/github/mermaid-viewer.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @match        https://github.com/*
// @grant        GM_xmlhttpRequest
// @connect      mermaid.ink
// @run-at       document-idle
// @noframes
// ==/UserScript==

// Port of https://github.com/g-ongenae/mermaid-jsdoc-viewer-for-github
(() => {
  'use strict';

  const style = document.createElement('style');
  style.textContent = `
    #gmjv-badge-layer {
      position: fixed;
      inset: 0;
      width: 0;
      height: 0;
      z-index: 999998;
      pointer-events: none;
    }

    .gmjv-badge {
      position: fixed;
      transform: translateY(-50%);
      width: 20px;
      height: 20px;
      line-height: 20px;
      padding: 0;
      border: 1px solid #d0d7de;
      border-radius: 5px;
      background: #f6f8fa;
      font-size: 12px;
      text-align: center;
      cursor: pointer;
      pointer-events: auto;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.15);
    }
    .gmjv-badge:hover {
      background: #eaeef2;
      border-color: #0969da;
    }
    @media (prefers-color-scheme: dark) {
      .gmjv-badge {
        background: #21262d;
        border-color: #30363d;
      }
      .gmjv-badge:hover {
        background: #30363d;
        border-color: #58a6ff;
      }
    }

    /* Preview modal */
    #gmjv-overlay {
      display: none;
      position: fixed;
      inset: 0;
      z-index: 999999;
      background: rgba(27, 31, 36, 0.7);
      align-items: center;
      justify-content: center;
    }
    #gmjv-overlay.gmjv-open {
      display: flex;
    }

    #gmjv-modal {
      width: min(90vw, 1100px);
      height: min(85vh, 800px);
      background: #fff;
      border-radius: 12px;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.35);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    @media (prefers-color-scheme: dark) {
      #gmjv-modal {
        background: #0d1117;
      }
    }

    #gmjv-modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px;
      border-bottom: 1px solid #d0d7de;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      flex-shrink: 0;
    }
    @media (prefers-color-scheme: dark) {
      #gmjv-modal-header {
        border-color: #30363d;
      }
    }

    #gmjv-modal-live-link {
      font-size: 13px;
      color: #0969da;
      text-decoration: none;
    }
    #gmjv-modal-live-link:hover {
      text-decoration: underline;
    }
    @media (prefers-color-scheme: dark) {
      #gmjv-modal-live-link {
        color: #58a6ff;
      }
    }

    #gmjv-compare-heading {
      display: none;
      font-size: 13px;
      font-weight: 600;
      color: #24292f;
    }
    @media (prefers-color-scheme: dark) {
      #gmjv-compare-heading {
        color: #c9d1d9;
      }
    }

    /* Compare (before/after) mode: hide the single-diagram controls, show the
       two-pane comparison instead. */
    #gmjv-modal.gmjv-compare-mode #gmjv-modal-live-link,
    #gmjv-modal.gmjv-compare-mode #gmjv-zoom-out,
    #gmjv-modal.gmjv-compare-mode #gmjv-zoom-reset,
    #gmjv-modal.gmjv-compare-mode #gmjv-zoom-in {
      display: none;
    }
    #gmjv-modal.gmjv-compare-mode #gmjv-compare-heading {
      display: inline;
    }
    #gmjv-modal.gmjv-compare-mode #gmjv-viewport {
      display: none;
    }

    #gmjv-toolbar {
      display: flex;
      gap: 4px;
    }
    #gmjv-toolbar button {
      width: 28px;
      height: 28px;
      border: 1px solid #d0d7de;
      background: #f6f8fa;
      color: #24292f;
      border-radius: 6px;
      font-size: 15px;
      cursor: pointer;
    }
    #gmjv-toolbar button:hover {
      background: #eaeef2;
    }
    @media (prefers-color-scheme: dark) {
      #gmjv-toolbar button {
        background: #21262d;
        border-color: #30363d;
        color: #c9d1d9;
      }
      #gmjv-toolbar button:hover {
        background: #30363d;
      }
    }

    #gmjv-viewport {
      position: relative;
      flex: 1;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: grab;
    }
    #gmjv-viewport.gmjv-dragging {
      cursor: grabbing;
    }

    #gmjv-diagram {
      max-width: 90%;
      max-height: 90%;
      user-select: none;
      -webkit-user-drag: none;
    }
    #gmjv-diagram.gmjv-zooming {
      position: absolute;
      top: 0;
      left: 0;
      max-width: none;
      max-height: none;
      transform-origin: 0 0;
    }

    /* Before/after comparison view */
    #gmjv-compare {
      display: none;
      flex: 1;
      min-height: 0;
      gap: 12px;
      padding: 12px;
      overflow: auto;
    }
    #gmjv-modal.gmjv-compare-mode #gmjv-compare {
      display: flex;
    }

    .gmjv-compare-pane {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      border-radius: 8px;
      padding: 10px;
      border: 2px solid;
    }
    .gmjv-compare-before {
      background: rgba(248, 81, 73, 0.08);
      border-color: rgba(248, 81, 73, 0.4);
    }
    .gmjv-compare-after {
      background: rgba(63, 185, 80, 0.08);
      border-color: rgba(63, 185, 80, 0.4);
    }

    .gmjv-compare-label {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      margin-bottom: 8px;
      padding: 2px 10px;
      border-radius: 10px;
    }
    .gmjv-compare-before .gmjv-compare-label {
      color: #cf222e;
      background: rgba(248, 81, 73, 0.18);
    }
    .gmjv-compare-after .gmjv-compare-label {
      color: #1a7f37;
      background: rgba(63, 185, 80, 0.18);
    }
    @media (prefers-color-scheme: dark) {
      .gmjv-compare-before .gmjv-compare-label {
        color: #ff7b72;
      }
      .gmjv-compare-after .gmjv-compare-label {
        color: #7ee787;
      }
    }

    .gmjv-compare-img {
      max-width: 100%;
      flex: 1;
      min-height: 0;
      object-fit: contain;
    }

    .gmjv-compare-live-link {
      margin-top: 8px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 12px;
      color: #0969da;
      text-decoration: none;
    }
    .gmjv-compare-live-link:hover {
      text-decoration: underline;
    }
    @media (prefers-color-scheme: dark) {
      .gmjv-compare-live-link {
        color: #58a6ff;
      }
    }
  `;
  document.head.append(style);

  // Two kinds of file are scanned: JS/TS sources, where a mermaid fence must
  // sit inside a `/** ... */` JSDoc comment, and Markdown files, where the
  // fence is a plain top-level code block.
  const JSDOC_EXT = /\.(m?jsx?|tsx?)$/i;
  const MARKDOWN_EXT = /\.(md|markdown|mdx)$/i;

  // Returns 'jsdoc' | 'markdown' | null for a file path (or URL pathname).
  function getFileKind(path) {
    if (JSDOC_EXT.test(path)) return 'jsdoc';
    if (MARKDOWN_EXT.test(path)) return 'markdown';
    return null;
  }

  // Pages the script does anything on: a blob page for a supported file,
  // or a PR / commit / compare page. Everything else on github.com is left
  // untouched (the script is injected site-wide because of Turbo navigation).
  function isSupportedPage(pathname = location.pathname) {
    if (/^\/[^/]+\/[^/]+\/(pull|commit|compare)\//.test(pathname)) return true;
    return /^\/[^/]+\/[^/]+\/blob\//.test(pathname) && getFileKind(pathname) !== null;
  }

  // ── JSDoc / mermaid block parsing ──────────────────────────────────────
  // Same JSDoc-region + fence-tracking state machine as mermaid-jsdoc-viewer
  // (the VS Code extension), generalized to work over a sparse list of
  // `{ lineNumber, text }` entries instead of a dense line array — this lets
  // the same function serve both the full-text blob view and a diff's
  // hunk-numbered lines (which have real gaps at hunk/file boundaries).

  function stripJsDocPrefix(line) {
    return line.replace(/^\s*\*\s?/, '');
  }

  // Turns a raw source line into a diagram line: JSDoc body lines lose their
  // leading ` * `, Markdown lines are kept as-is. Trailing whitespace goes
  // either way.
  function normalizeDiagramLine(text, kind) {
    const content = kind === 'jsdoc' ? stripJsDocPrefix(text) : text;
    return content.replace(/\s+$/, '');
  }

  // A JSDoc *body* line (` * foo`, ` *`) — not the `/**` opener nor the
  // ` */` closer. Used to recognise a diff hunk that starts in the middle of
  // a comment: GitHub's default 3 lines of context often begin at the
  // ` * \`\`\`mermaid` fence itself, with the `/**` opener out of view.
  function isJsDocBodyLine(trimmed) {
    return /^\*(?![/*])/.test(trimmed);
  }

  // `startIndex`/`endIndex` on each returned block are indices into
  // `numberedLines` for the fence-open/fence-close entries — blob-page
  // callers ignore them, diff-page scanning uses them to look up the row
  // elements backing a block, to reconstruct the pre-change diagram (see
  // `extractDiffOldCode`).
  //
  // `kind` is 'jsdoc' (fences must be inside a `/** ... */` comment, and each
  // line's leading ` * ` is stripped) or 'markdown' (plain fenced blocks).
  function findMermaidBlocksFromNumberedLines(numberedLines, kind = 'jsdoc') {
    const blocks = [];

    // Markdown has no enclosing comment — treat the whole file as "inside".
    let inJsDoc = kind !== 'jsdoc';
    let inMermaid = false;
    let mermaidStartLine = -1;
    let mermaidStartIndex = -1;
    let mermaidLines = [];
    let prevLineNumber = null;

    numberedLines.forEach(({ lineNumber, text }, index) => {
      // A gap means lines are missing (not yet mounted, or a hunk/file
      // boundary) — anything we were mid-parsing can't be trusted.
      const atSegmentStart = prevLineNumber === null || lineNumber !== prevLineNumber + 1;
      if (atSegmentStart) {
        inJsDoc = kind !== 'jsdoc';
        inMermaid = false;
      }
      prevLineNumber = lineNumber;

      const trimmed = text.trim();

      if (!inJsDoc) {
        if (trimmed.startsWith('/**')) {
          inJsDoc = true;
          return;
        }
        // A hunk (or partially mounted view) that begins on a ` * ...` line
        // is already inside a comment whose `/**` opener we can't see.
        // Assume so and keep going — a fence is still required before
        // anything is reported, so a wrong guess costs nothing.
        if (atSegmentStart && isJsDocBodyLine(trimmed)) {
          inJsDoc = true;
        } else {
          return;
        }
      }

      if (kind === 'jsdoc' && trimmed.endsWith('*/') && !inMermaid) {
        inJsDoc = false;
        return;
      }

      const content = normalizeDiagramLine(text, kind);

      if (!inMermaid) {
        if (content.trim().startsWith('```mermaid')) {
          inMermaid = true;
          mermaidStartLine = lineNumber;
          mermaidStartIndex = index;
          mermaidLines = [];
        }
      } else if (content.trim() === '```') {
        blocks.push({
          startLine: mermaidStartLine,
          code: mermaidLines.join('\n'),
          startIndex: mermaidStartIndex,
          endIndex: index,
        });
        inMermaid = false;
      } else {
        mermaidLines.push(content);
      }
    });

    return blocks;
  }

  // Mermaid Live and mermaid.ink both accept URL-safe base64 JSON.
  function base64Url(binary) {
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function compressState(json) {
    const stream = new Response(json).body.pipeThrough(new CompressionStream('deflate'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return `pako:${base64Url(binary)}`;
  }

  // GitHub blocks direct images from mermaid.ink. Request the SVG through
  // the userscript manager and display it as an image, never inline markup.
  let previewId = 0;
  async function preview(code, image, link) {
    const id = previewId;
    image.removeAttribute('src');
    image.alt = 'Loading diagram…';
    // Mermaid Live parses the config field as JSON after decoding the outer state.
    const mermaid = JSON.stringify({ theme: 'default' });
    const json = JSON.stringify({ code, mermaid, autoSync: true, updateDiagram: true });
    // Convert UTF-8 percent escapes to bytes for btoa, even in sandboxes
    // without TextEncoder, Response or CompressionStream.
    const binary = encodeURIComponent(json).replace(/%([\da-f]{2})/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
    let state = base64Url(binary);
    link.href = `https://mermaid.live/edit#base64:${state}`;

    // Shorten long URLs when possible. A missing or restricted stream API
    // must never prevent either the editor link or the preview request.
    if (state.length > 1800) {
      try {
        state = await compressState(json);
      } catch {
        // Keep the uncompressed state.
      }
      if (id !== previewId) return;
    }

    const failed = () => {
      if (id === previewId) image.alt = 'Preview unavailable. Try opening the diagram in Mermaid Live.';
    };
    try {
      GM_xmlhttpRequest({
        method: 'GET',
        url: `https://mermaid.ink/svg/${state}`,
        anonymous: true,
        responseType: 'text',
        timeout: 30000,
        onerror: failed,
        ontimeout: failed,
        onload({ status, responseText }) {
          if (id !== previewId) return;
          if (status !== 200 || !responseText) return failed();
          image.alt = 'Mermaid diagram';
          image.onerror = failed;
          image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(responseText)}`;
        },
      });
    } catch {
      failed();
    }
  }

  // ── Blob page: reading source lines ─────────────────────────────────────
  // GitHub's DOM/embedded payload shape is not a public API — these are the
  // functions to patch if GitHub changes its markup.

  // Fast path: the react code view sometimes embeds the raw file content as
  // JSON to hydrate itself (small/medium files). Large files leave this
  // null and fetch content client-side instead — the DOM fallback below
  // covers that case once it's rendered.
  function getBlobLinesFromEmbeddedPayload() {
    const scripts = document.querySelectorAll('script[type="application/json"][data-target="react-app.embeddedData"]');
    for (const script of scripts) {
      // Soft navigation can leave the initial file's payload in the app.
      const initialPath = script.closest('react-app')?.getAttribute('initial-path');
      if (initialPath && initialPath.split('?')[0] !== location.pathname) continue;
      try {
        const json = JSON.parse(script.textContent);
        const rawLines = json?.payload?.['codeViewBlobLayoutRoute.StyledBlob']?.rawLines;
        if (Array.isArray(rawLines)) return rawLines.map((text, i) => ({ lineNumber: i + 1, text }));
      } catch {
        // Not the payload we're looking for — try the next script tag.
      }
    }
    return null;
  }

  // DOM fallback: each rendered line's content lives in a
  // `[data-testid="code-cell"][data-line-number]` element (current react
  // code view) or, on older/classic rendering, a `#LC<n>` element. Reading
  // by attribute rather than assuming a dense 1..N id sequence means partial
  // (not-yet-mounted) content degrades gracefully instead of stopping short.
  function getBlobLinesFromDom() {
    const map = new Map();
    document.querySelectorAll('[data-testid="code-cell"][data-line-number]').forEach((el) => {
      const n = parseInt(el.getAttribute('data-line-number'), 10);
      if (!Number.isNaN(n)) map.set(n, el.textContent ?? '');
    });
    if (!map.size) {
      for (let n = 1; ; n++) {
        const el = document.getElementById(`LC${n}`);
        if (!el) break;
        map.set(n, el.textContent ?? '');
      }
    }
    if (!map.size) return null;
    return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([lineNumber, text]) => ({ lineNumber, text }));
  }

  function getBlobNumberedLines() {
    return getBlobLinesFromEmbeddedPayload() || getBlobLinesFromDom();
  }

  // Anchor to overlay the badge against: prefer the line-number gutter
  // element (puts the badge "next to the line number" as intended), falling
  // back to whatever we can find.
  function getBlobLineAnchor(lineNumber) {
    return (
      document.querySelector(`.react-line-number[data-line-number="${lineNumber}"]`) ||
      document.querySelector(`.blob-num[data-line-number="${lineNumber}"]`) ||
      document.getElementById(`L${lineNumber}`) ||
      document.getElementById(`LC${lineNumber}`)
    );
  }

  function scanBlobPage(seenKeys) {
    const kind = getFileKind(location.pathname);
    if (!kind) return;

    const numberedLines = getBlobNumberedLines();
    if (!numberedLines) return;

    const blocks = findMermaidBlocksFromNumberedLines(numberedLines, kind);
    blocks.forEach((block) => {
      const anchor = getBlobLineAnchor(block.startLine);
      if (!anchor) return;
      const key = `blob:${location.pathname}:${block.startLine}`;
      seenKeys.add(key);
      placeBadge(key, anchor, { newCode: block.code, oldCode: null });
    });
  }

  // ── Diff pages (PR "Files changed", commit and compare diffs) ───────────
  // React /changes and commit diffs expose the path on the heading or
  // table. Classic /files and compare pages store it on the file wrapper.
  function getDiffFileContainers() {
    const containers = [];
    for (const root of document.querySelectorAll(
      'table[data-diff-anchor], table.diff-table, table:has(> tbody > tr.diff-line-row)',
    )) {
      const region = root.closest('[aria-labelledby][role="region"]');
      const heading = document.getElementById(region?.getAttribute('aria-labelledby') || '');
      const path =
        root.closest('[data-tagsearch-path]')?.dataset.tagsearchPath ||
        root.closest('[id^="diff-"]')?.querySelector('[data-diff-header-wrapper] h3 code')?.textContent ||
        heading?.querySelector('code')?.textContent ||
        root.getAttribute('aria-label')?.replace(/^Diff for:\s*/i, '');
      const filePath = path?.replace(/[\u200e\u200f]/g, '').trim();
      const kind = getFileKind(filePath);
      if (kind) containers.push({ root, filePath, kind });
    }
    return containers;
  }

  // Resolves a row's line-number cell for one side (`'left'` = old file,
  // `'right'` = new file) as `{ cell, lineNumber }`, or null when the row
  // has no number on that side (a pure addition/deletion, or a hunk header).
  function getRowLineNumber(row, side) {
    // Current PRs also put side and line number on the source cell.
    const attrCell = row.querySelector(
      `td:is([data-diff-cell="line-number"], .new-diff-line-number)[data-diff-side="${side}"][data-line-number]`,
    );
    if (attrCell) {
      const n = parseInt(attrCell.getAttribute('data-line-number'), 10);
      return Number.isNaN(n) ? null : { cell: attrCell, lineNumber: n };
    }
    // Split rows have two number/text pairs, with placeholders for an
    // absent side. Unified rows have two numbers and one shared text cell.
    const cell = row.cells[side === 'left' ? 0 : row.cells.length === 4 ? 2 : 1];
    if (!cell?.matches('td.diff-line-number, td.blob-num')) return null;
    const raw = cell.hasAttribute('data-line-number') ? cell.getAttribute('data-line-number') : cell.textContent;
    const n = parseInt(raw.trim(), 10);
    return Number.isNaN(n) ? null : { cell, lineNumber: n };
  }

  function getRowText(row, side) {
    const cell = row.cells.length === 4 && side === 'left' ? row.cells[1] : row.cells[row.cells.length - 1];
    const inner = cell.querySelector('[data-diff-text-inner], .diff-text-inner, .blob-code-inner');
    return inner?.textContent ?? (cell.matches('td.blob-code') ? cell.textContent : '');
  }

  // Entries carry the row (for `extractDiffOldCode`) and the side's
  // line-number cell (`numCell`, the badge anchor for that line).
  function collectDiffEntries(root, side) {
    const entries = [];
    Array.from(root.rows).forEach((row) => {
      const num = getRowLineNumber(row, side);
      if (!num) return;
      entries.push({ lineNumber: num.lineNumber, text: getRowText(row, side), row, numCell: num.cell });
    });
    return entries;
  }

  // Given a block found on the "new" side, checks whether its fence lines
  // existed before the change (i.e. are context rows with a left-side line
  // number) and, if so, reconstructs what the diagram looked like there.
  // Returns null when the block was newly added (fences have no old-side
  // counterpart) or when either boundary row can't be resolved.
  function extractDiffOldCode(newEntries, oldEntries, block, kind) {
    const openRow = newEntries[block.startIndex]?.row;
    const closeRow = newEntries[block.endIndex]?.row;
    if (!openRow || !closeRow) return null;

    const start = oldEntries.findIndex((entry) => entry.row === openRow);
    const end = oldEntries.findIndex((entry) => entry.row === closeRow);
    if (start < 0 || end <= start) return null;
    const lines = oldEntries.slice(start, end + 1);
    if (lines.some((entry, i) => entry.lineNumber !== lines[0].lineNumber + i)) return null;
    const contents = lines.map((entry) => normalizeDiagramLine(entry.text, kind));
    if (contents[0].trim() !== '```mermaid' || contents.at(-1).trim() !== '```') return null;
    return contents.slice(1, -1).join('\n');
  }

  function scanDiffPage(seenKeys) {
    getDiffFileContainers().forEach(({ filePath, kind, root }) => {
      const newEntries = collectDiffEntries(root, 'right');
      if (!newEntries.length) return;

      const blocks = findMermaidBlocksFromNumberedLines(newEntries, kind);
      if (!blocks.length) return;

      const oldEntries = collectDiffEntries(root, 'left');
      blocks.forEach((block) => {
        const anchor = newEntries[block.startIndex]?.numCell;
        if (!anchor) return;
        const key = `diff:${filePath}:${block.startLine}`;
        seenKeys.add(key);
        const oldCode = extractDiffOldCode(newEntries, oldEntries, block, kind);
        placeBadge(key, anchor, { newCode: block.code, oldCode });
      });
    });
  }

  // ── Badge overlay ────────────────────────────────────────────────────────
  // Positioned with `position: fixed` and recomputed on scroll/resize/rescan
  // (rather than inserted as a DOM sibling of GitHub's own content), so it
  // can't be misplaced by GitHub's layout/virtualization and isn't inside
  // any container that might intercept its clicks.

  const badges = new Map(); // key -> { el, anchor }

  function ensureBadgeLayer() {
    let layer = document.getElementById('gmjv-badge-layer');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'gmjv-badge-layer';
      document.body.appendChild(layer);
    }
    return layer;
  }

  function placeBadge(key, anchor, { newCode, oldCode }) {
    const changed = oldCode != null && oldCode.trim() !== newCode.trim();

    let entry = badges.get(key);
    if (!entry?.el.isConnected) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'gmjv-badge';
      ensureBadgeLayer().appendChild(el);
      entry = { el, anchor: null };
      badges.set(key, entry);
    }
    entry.anchor = anchor;
    entry.el.title = changed
      ? 'Compare Mermaid diagrams (send both versions to mermaid.ink)'
      : 'Preview Mermaid diagram (send to mermaid.ink)';
    entry.el.setAttribute('aria-label', entry.el.title);
    const glyph = changed ? '🔀' : '📊';
    if (entry.el.textContent !== glyph) entry.el.textContent = glyph;
    entry.el.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (changed) {
        openCompareModal(oldCode, newCode);
      } else {
        openModal(newCode);
      }
    };
    repositionBadge(entry);
  }

  function repositionBadge({ el, anchor }) {
    if (!anchor || !anchor.isConnected) {
      el.style.display = 'none';
      return;
    }
    const rect = anchor.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      el.style.display = 'none';
      return;
    }
    el.style.display = '';
    el.style.top = `${rect.top + rect.height / 2}px`;
    el.style.left = `${rect.right + 4}px`;
  }

  function repositionAllBadges() {
    badges.forEach(repositionBadge);
  }

  function removeStaleBadges(seenKeys) {
    badges.forEach((entry, key) => {
      if (!seenKeys.has(key)) {
        entry.el.remove();
        badges.delete(key);
      }
    });
  }

  let repositionQueued = false;
  function scheduleReposition() {
    if (repositionQueued) return;
    repositionQueued = true;
    requestAnimationFrame(() => {
      repositionQueued = false;
      repositionAllBadges();
    });
  }

  // ── Preview modal (zoom/pan viewport) ───────────────────────────────────

  let modalEls = null;

  function ensureModal() {
    previewId++;
    if (modalEls) {
      if (!modalEls.overlay.isConnected) document.body.append(modalEls.overlay);
      return modalEls;
    }

    const overlay = document.createElement('div');
    overlay.id = 'gmjv-overlay';
    overlay.innerHTML = `
      <div id="gmjv-modal">
        <div id="gmjv-modal-header">
          <a id="gmjv-modal-live-link" target="_blank" rel="noopener noreferrer">Open in Mermaid Live ↗</a>
          <span id="gmjv-compare-heading">Diagram changed</span>
          <div id="gmjv-toolbar">
            <button id="gmjv-zoom-out" type="button" title="Zoom out">−</button>
            <button id="gmjv-zoom-reset" type="button" title="Reset zoom">⟳</button>
            <button id="gmjv-zoom-in" type="button" title="Zoom in">+</button>
            <button id="gmjv-close" type="button" title="Close">✕</button>
          </div>
        </div>
        <div id="gmjv-viewport">
          <img id="gmjv-diagram" alt="Mermaid diagram" />
        </div>
        <div id="gmjv-compare">
          <div class="gmjv-compare-pane gmjv-compare-before">
            <div class="gmjv-compare-label">Before</div>
            <img class="gmjv-compare-img" id="gmjv-diagram-before" alt="Diagram before change" />
            <a class="gmjv-compare-live-link" id="gmjv-compare-live-before" target="_blank" rel="noopener noreferrer"
              >Open in Mermaid Live ↗</a
            >
          </div>
          <div class="gmjv-compare-pane gmjv-compare-after">
            <div class="gmjv-compare-label">After</div>
            <img class="gmjv-compare-img" id="gmjv-diagram-after" alt="Diagram after change" />
            <a class="gmjv-compare-live-link" id="gmjv-compare-live-after" target="_blank" rel="noopener noreferrer"
              >Open in Mermaid Live ↗</a
            >
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const viewport = overlay.querySelector('#gmjv-viewport');
    const diagram = overlay.querySelector('#gmjv-diagram');

    let scale = 1;
    let x = 0;
    let y = 0;
    let zoomActive = false;
    let dragging = false;
    let startX = 0;
    let startY = 0;

    function apply() {
      diagram.style.transform = `translate(${x}px,${y}px) scale(${scale})`;
    }

    function ensureZoomMode() {
      if (zoomActive) return;
      const vRect = viewport.getBoundingClientRect();
      const iRect = diagram.getBoundingClientRect();
      diagram.classList.add('gmjv-zooming');
      diagram.style.width = `${iRect.width}px`;
      diagram.style.height = `${iRect.height}px`;
      x = iRect.left - vRect.left;
      y = iRect.top - vRect.top;
      scale = 1;
      zoomActive = true;
      apply();
    }

    function resetZoom() {
      zoomActive = false;
      diagram.classList.remove('gmjv-zooming');
      diagram.style.transform = '';
      diagram.style.width = '';
      diagram.style.height = '';
    }

    function zoomAt(factor, clientX, clientY) {
      if (!diagram.naturalWidth) return;
      ensureZoomMode();
      const rect = viewport.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const newScale = Math.min(10, Math.max(0.05, scale * factor));
      x = px - ((px - x) / scale) * newScale;
      y = py - ((py - y) / scale) * newScale;
      scale = newScale;
      apply();
    }

    viewport.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY);
      },
      { passive: false },
    );

    viewport.addEventListener('mousedown', (e) => {
      if (!diagram.naturalWidth) return;
      ensureZoomMode();
      dragging = true;
      startX = e.clientX - x;
      startY = e.clientY - y;
      viewport.classList.add('gmjv-dragging');
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      x = e.clientX - startX;
      y = e.clientY - startY;
      apply();
    });
    window.addEventListener('mouseup', () => {
      dragging = false;
      viewport.classList.remove('gmjv-dragging');
    });
    viewport.addEventListener('dblclick', resetZoom);

    overlay.querySelector('#gmjv-zoom-in').addEventListener('click', () => {
      const rect = viewport.getBoundingClientRect();
      zoomAt(1.2, rect.left + rect.width / 2, rect.top + rect.height / 2);
    });
    overlay.querySelector('#gmjv-zoom-out').addEventListener('click', () => {
      const rect = viewport.getBoundingClientRect();
      zoomAt(1 / 1.2, rect.left + rect.width / 2, rect.top + rect.height / 2);
    });
    overlay.querySelector('#gmjv-zoom-reset').addEventListener('click', resetZoom);

    function close() {
      previewId++;
      overlay.classList.remove('gmjv-open');
      resetZoom();
    }
    overlay.querySelector('#gmjv-close').addEventListener('click', close);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && overlay.classList.contains('gmjv-open')) close();
    });

    modalEls = {
      overlay,
      diagram,
      liveLink: overlay.querySelector('#gmjv-modal-live-link'),
      beforeDiagram: overlay.querySelector('#gmjv-diagram-before'),
      afterDiagram: overlay.querySelector('#gmjv-diagram-after'),
      beforeLiveLink: overlay.querySelector('#gmjv-compare-live-before'),
      afterLiveLink: overlay.querySelector('#gmjv-compare-live-after'),
      resetZoom,
      close,
    };
    return modalEls;
  }

  function openModal(newCode) {
    const { overlay, diagram, liveLink, resetZoom } = ensureModal();
    resetZoom();
    overlay.querySelector('#gmjv-modal').classList.remove('gmjv-compare-mode');
    preview(newCode, diagram, liveLink);
    overlay.classList.add('gmjv-open');
  }

  function openCompareModal(oldCode, newCode) {
    const { overlay, beforeDiagram, afterDiagram, beforeLiveLink, afterLiveLink, resetZoom } = ensureModal();
    resetZoom();
    overlay.querySelector('#gmjv-modal').classList.add('gmjv-compare-mode');
    preview(oldCode, beforeDiagram, beforeLiveLink);
    preview(newCode, afterDiagram, afterLiveLink);
    overlay.classList.add('gmjv-open');
  }

  // ── Scan / orchestration ─────────────────────────────────────────────────

  let lastPathname = location.pathname;

  function scan() {
    const seenKeys = new Set();
    if (isSupportedPage()) {
      if (!style.isConnected) document.head.append(style);
      if (/^\/[^/]+\/[^/]+\/blob\//.test(location.pathname)) scanBlobPage(seenKeys);
      else scanDiffPage(seenKeys);
    }
    removeStaleBadges(seenKeys);
    repositionAllBadges();
  }

  function resetForNavigation() {
    badges.forEach((entry) => entry.el.remove());
    badges.clear();
    if (modalEls) modalEls.close();
  }

  let scanTimer = null;
  function scheduleScan() {
    clearTimeout(scanTimer);
    if (!isSupportedPage()) return;
    scanTimer = setTimeout(scan, 250);
  }

  function checkNavigation() {
    if (location.pathname !== lastPathname) {
      lastPathname = location.pathname;
      resetForNavigation();
    }
  }

  // Initial run.
  scheduleScan();

  // GitHub is Turbo (Hotwire) driven — full DOM swaps happen without a real
  // page load, so the initially-injected content script has to watch for
  // in-app navigation itself.
  ['turbo:load', 'turbo:frame-load', 'pjax:end'].forEach((evt) => {
    document.addEventListener(evt, () => {
      checkNavigation();
      scheduleScan();
    });
  });

  // The react code view / diff hydration can also finish after the initial
  // script run, and diffs lazy-load per file as you scroll.
  //
  // Mutations inside our own badge layer / modal are ignored — otherwise
  // every badge update made by a scan would schedule the next scan, and the
  // page would be rescanned every 250 ms for as long as a badge exists.
  function isOwnMutation(mutation) {
    const el = mutation.target.nodeType === Node.ELEMENT_NODE ? mutation.target : mutation.target.parentElement;
    return Boolean(el?.closest('#gmjv-badge-layer, #gmjv-overlay'));
  }
  const observer = new MutationObserver((mutations) => {
    if (mutations.every(isOwnMutation)) return;
    checkNavigation();
    scheduleScan();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  window.addEventListener('resize', scheduleReposition);
  // `capture: true` also catches scrolling inside a nested scrollable panel,
  // not just the window/document itself.
  document.addEventListener('scroll', scheduleReposition, { capture: true, passive: true });
})();
