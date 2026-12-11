// ==UserScript==
// @name         Site blocker
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.2
// @description  Blocks interaction with configured websites and displays a custom message over the dimmed page.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/all/site-blocker.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @match        *://*/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  // Use bare hostnames. Each entry covers all paths and subdomains of that host.
  // Put more specific subdomains first if you want them to have their own message.
  const BLOCKED_SITES = [
    { website: 'chatgpt.com', message: 'think for yourself mate' },
    { website: 'reddit.com', message: 'nothing interesting said here' },
    { website: 'facebook.com', message: 'No one has posted here today either' },
    { website: 'linkedin.com', message: "Being here isn't working, colleague" },
  ];

  const hostname = location.hostname.replace(/\.$/, '');
  const rule = BLOCKED_SITES.find(({ website }) => {
    const domain = website.trim().toLowerCase().replace(/\.$/, '');
    return domain && (hostname === domain || hostname.endsWith(`.${domain}`));
  });
  if (!rule) return;

  function blockPage() {
    const host = document.createElement('div');
    host.style.setProperty('display', 'contents', 'important');
    const shadow = host.attachShadow({ mode: 'closed' });
    const styles = new CSSStyleSheet();
    styles.replaceSync(`
      dialog {
        position: fixed;
        inset: 0;
        box-sizing: border-box;
        width: 100%;
        height: 100%;
        max-width: none;
        max-height: none;
        margin: 0;
        padding: 1.5em;
        border: 0;
        outline: none;
        background: transparent;
        color: white;
        font-size: medium;
        overscroll-behavior: contain;
      }
      dialog[open] {
        display: grid;
        place-items: center;
      }
      dialog::backdrop {
        background: rgb(60 64 72 / 72%);
        backdrop-filter: blur(24px);
      }
      h1 {
        max-width: 22ch;
        min-width: 0;
        margin: auto;
        outline: none;
        font: 600 clamp(1.5em, 1.1em + 2.2vw, 2.75em)/1.25
          Inter, Cantarell, -apple-system, "Segoe UI Variable Display", "Segoe UI", Roboto, "Helvetica Neue",
          "Noto Sans", "Liberation Sans", Arial, sans-serif;
        letter-spacing: -0.015em;
        text-align: center;
        text-wrap: balance;
        overflow-wrap: anywhere;
        text-shadow: 0 1px 2px rgb(0 0 0 / 35%), 0 2px 16px rgb(0 0 0 / 40%);
        white-space: pre-line;
      }
    `);
    shadow.adoptedStyleSheets = [styles];

    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-labelledby', 'block-message');
    dialog.setAttribute('closedby', 'none');
    dialog.addEventListener('cancel', (event) => event.preventDefault());

    const message = document.createElement('h1');
    message.id = 'block-message';
    message.tabIndex = -1;
    message.setAttribute('autofocus', '');
    message.textContent = rule.message;
    dialog.append(message);
    shadow.append(dialog);

    // The modal keeps the underlying document inert. Lock viewport scrolling too.
    document.documentElement.style.setProperty('overflow', 'hidden', 'important');
    document.documentElement.style.setProperty('scrollbar-gutter', 'auto', 'important');
    document.documentElement.append(host);
    dialog.showModal();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => message.focus({ preventScroll: true }), { once: true });
    }

    // Keep site-wide shortcuts from receiving key events aimed at the blocker.
    for (const type of ['keydown', 'keyup']) {
      window.addEventListener(
        type,
        (event) => {
          if (event.key === 'Escape') event.preventDefault();
          event.stopImmediatePropagation();
        },
        true,
      );
    }
  }

  if (document.documentElement) {
    blockPage();
  } else {
    const observer = new MutationObserver(() => {
      if (!document.documentElement) return;
      observer.disconnect();
      blockPage();
    });
    observer.observe(document, { childList: true });
  }
})();
