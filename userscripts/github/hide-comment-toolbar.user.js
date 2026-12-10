// ==UserScript==
// @name         GitHub — Hide comment formatting buttons
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.1
// @description  Hides the formatting buttons (heading, bold, italic, quote, code, link, lists, mention, reference, slash commands), the saved replies button and the "Paste, drop, or click to add files" button of GitHub comment boxes. The "Add a suggestion" button of pull request diff comments stays, and keyboard shortcuts, pasting and dropping files still work.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/github/hide-comment-toolbar.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @updateURL    https://update.greasyfork.org/scripts/610210.meta.js
// @downloadURL  https://update.greasyfork.org/scripts/610210.user.js
// @match        https://github.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  // The toolbar of the comment box is labelled whatever GitHub's language, but its buttons aren't
  // (their tooltips name them), so the suggestion button is kept by its icon. The toolbar's
  // overflow is pure CSS, so hidden buttons never end up in its "More items" menu
  const TOOLBAR = '[role="toolbar"][aria-label="Formatting tools"]';
  const FORMATTING = [
    `${TOOLBAR} button[data-component="IconButton"]:not(:has(> svg.octicon-file-diff)):not([aria-haspopup])`,
    `${TOOLBAR} [data-component="ActionBar.VerticalDivider"]`,
  ].join(', ');
  // The saved replies button sits right of the toolbar, outside it
  const SAVED_REPLIES = 'button[data-telemetry-action="shared.markdown_editor.open_saved_replies"]';
  // The row under the text area holding "Paste, drop, or click to add files", matched by its
  // paperclip icon inside the comment box. Pasting and dropping files on the text area still work
  const ATTACH = 'slash-command-expander div:has(> div[data-loading-wrapper] > button svg.octicon-paperclip)';

  // ---------- Styles ----------
  // Injected at document-start so the buttons never flash. One rule per selector, so a browser
  // without :has() still hides the saved replies button
  const style = document.createElement('style');
  style.textContent = `
    ${FORMATTING} { display: none !important; }
    ${SAVED_REPLIES} { display: none !important; }
    ${ATTACH} { display: none !important; }
  `;
  (document.head || document.documentElement).appendChild(style);
})();
