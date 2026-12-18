// ==UserScript==
// @name         GitHub — Hide footer
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.1.0
// @description  Hides GitHub's footer and the GitHub Mobile tip in Notifications. Removes extra scroll space on short repository pages.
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

  const MOBILE_TIP = /^(?:ProTip!\s*)?Triage notifications on the go with GitHub Mobile for\s*iOS\s*or\s*Android\.?$/i;

  const style = document.createElement('style');
  style.textContent = `
    footer.footer { display: none !important; }
    :is(footer, [role="contentinfo"]):has(nav[aria-label="Footer"]) { display: none !important; }
    [data-hide-github-mobile-tip] { display: none !important; }

    /* The repository header is taller than the 64px GitHub reserves in this inline minimum. */
    #repo-content-pjax-container react-app[style*="min-height: calc(100vh - 64px)"] {
      min-height: 0 !important;
    }
  `;

  function hideMobileTip() {
    if (!/^\/notifications\/?$/.test(location.pathname)) return;

    for (const link of document.links) {
      if (link.textContent.trim() !== 'iOS') continue;

      // Include any wrapper around the tip so its margin and padding disappear with it.
      let tip;
      for (let row = link.parentElement; row && !row.matches('main, [role="main"], body'); row = row.parentElement) {
        const text = row.textContent.replace(/\s+/g, ' ').trim();
        if (MOBILE_TIP.test(text)) tip = row;
        else if (tip) break;
      }
      tip?.setAttribute('data-hide-github-mobile-tip', '');
    }
  }

  function updatePage() {
    const target = document.head || document.documentElement;
    if (target && !style.isConnected) target.append(style);
    hideMobileTip();
  }

  updatePage();
  document.addEventListener('DOMContentLoaded', updatePage, { once: true });
  document.addEventListener('turbo:render', updatePage);
  document.addEventListener('turbo:frame-render', updatePage);
  document.addEventListener('pjax:end', updatePage);
})();
