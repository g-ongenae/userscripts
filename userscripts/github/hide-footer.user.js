// ==UserScript==
// @name         GitHub — Hide footer
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.0
// @description  Hides the copyright and links bar at the bottom of GitHub pages.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/github/hide-footer.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @match        https://github.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const style = document.createElement('style');
  style.textContent = 'footer.footer[role="contentinfo"] { display: none !important; }';
  (document.head || document.documentElement).appendChild(style);
})();
