// ==UserScript==
// @name         GitHub — Upload shortcut
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.0
// @description  Cmd+U (Ctrl+U off macOS) opens the file picker of the GitHub comment box being typed in, like its "Paste, drop, or click to add files" button: comments, reviews, and pull request and issue descriptions. It works even when that button is hidden, and leaves the shortcut alone outside comment boxes.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/github/upload-shortcut.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @match        https://github.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  // ---------- Settings ----------
  // Modifier held with U: 'auto' (Cmd on macOS, Ctrl elsewhere), 'meta' (Cmd/Windows key) or 'ctrl'
  const MODIFIER = 'auto';

  // The classic comment form wraps its text area in a <file-attachment> holding a file input
  const CLASSIC_INPUT = 'input[type="file"]';
  // The React comment box has no file input until its "Paste, drop, or click to add files"
  // button is clicked; the button is matched by its paperclip icon, its label being translated
  const ATTACH_ICON = 'svg.octicon-paperclip';

  // The attach control of the comment box holding this text area: the nearest paperclip button
  // around it, searched outward until an ancestor holds another text area (another comment box)
  function attachControl(textarea) {
    const classic = textarea.closest('file-attachment')?.querySelector(CLASSIC_INPUT);
    if (classic) return classic;
    for (let el = textarea.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.querySelectorAll('textarea').length > 1) return null;
      const button = el.querySelector(ATTACH_ICON)?.closest('button');
      if (button) return button.disabled ? null : button;
    }
    return null;
  }

  const isMac = /mac/i.test(navigator.userAgentData?.platform || navigator.platform || '');
  const useMeta = MODIFIER === 'auto' ? isMac : MODIFIER === 'meta';

  // Capture phase, so GitHub's own handlers (and the browser's) never see the shortcut. The click
  // happens within the key press, so the browser lets it open the file picker, even when the
  // button is hidden (by the "Hide comment formatting buttons" script, for instance)
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing) return;
      const modifier = useMeta ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (!modifier || e.altKey || e.shiftKey || e.code !== 'KeyU' || e.repeat) return;
      const active = document.activeElement;
      if (!(active instanceof HTMLTextAreaElement)) return;
      const control = attachControl(active);
      if (!control) return;
      e.preventDefault();
      e.stopPropagation();
      control.click();
    },
    true,
  );
})();
