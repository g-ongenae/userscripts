// ==UserScript==
// @name         Demonic Scans — Declutter
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.0
// @description  Hides subscription prompts, the Discord widget, and other clutter on the home page and in the chapter reader.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/demonicscans/declutter.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @match        https://demonicscans.org/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const novelUpdates = '.main-width:has(> .see-more > a[href="/lastnvupdates.php"])';
  const imageFallback = 'p:has(> button[onclick="changeImageDomain()"])';
  const announcement = 'a:has(> img[src="/img/free_ads.jpg"])';
  const discord = 'div:has(> iframe[src^="https://discord.com/widget?"])';
  const readerClutter = `${imageFallback}, ${announcement}, ${discord}, .payment-widget`;

  const style = document.createElement('style');
  style.textContent = `
    div#subpanel,
    #wrapperFst > .main-width:has(> .ds-ad-space),
    #game-launch-banner.veyra-hero,
    #wrapperFst > ${novelUpdates},
    #wrapperFst > ${novelUpdates} + br,
    #info-about-chapter,
    body:has(.chapter-info) .main-width > :is(
      ${readerClutter},
      br:has(+ :is(${readerClutter})),
      :is(${readerClutter}) + br,
      :is(${imageFallback}, ${discord}) + br + br,
      ${discord} + br + br + br
    ) {
      display: none !important;
    }
  `;

  function declutter() {
    if (!style.isConnected) (document.head || document.documentElement)?.append(style);

    for (const heading of document.querySelectorAll('body > h4')) {
      const notice = heading.textContent.replace(/\s+/g, ' ').trim();
      if (notice.startsWith("If your no-ads sub doesn't get activated in 24 hours")) heading.remove();
    }

    // The reader opens this with showModal(), which would block interaction even with CSS hiding it.
    // Removing it during parsing lets the deferred site script skip the modal on its normal code path.
    const promo = document.querySelector('dialog#subpanel.reader-membership-promo');
    if (promo?.open) promo.close();
    promo?.remove();
  }

  declutter();
  if (document.readyState === 'loading') {
    const observer = new MutationObserver(declutter);
    observer.observe(document, { childList: true, subtree: true });
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        observer.disconnect();
        declutter();
      },
      { once: true },
    );
  }
})();
