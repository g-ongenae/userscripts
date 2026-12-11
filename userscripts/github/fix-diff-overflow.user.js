// ==UserScript==
// @name         GitHub — Fix Firefox diff overflow
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.0
// @description  Removes the extra horizontal scrolling at the right edge of GitHub's new pull request diff view in Firefox.
// @description:fr Supprime le défilement horizontal superflu à droite du nouvel affichage des modifications des pull requests GitHub dans Firefox.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/github/fix-diff-overflow.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @match        https://github.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  if (!CSS.supports('-moz-appearance', 'none')) return;

  // Match the rendered Files changed view so the rule follows GitHub's client-side navigation.
  // Clip at the viewport so each diff can still scroll horizontally for long lines.
  const style = document.createElement('style');
  style.textContent = `
    html:has(react-app [data-testid="diff-comparison-viewer-sticky-header-bar"]):has(react-app [data-diff-header-wrapper]) {
      overflow-x: clip;
    }
  `;
  (document.head || document.documentElement).appendChild(style);
})();
