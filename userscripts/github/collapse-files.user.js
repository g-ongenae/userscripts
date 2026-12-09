// ==UserScript==
// @name         GitHub — Collapse Files
// @namespace    https://github.com/g-ongenae/userscripts
// @forked-from  https://github.com/roxi3906/magic-monkey-scripts/tree/main/scripts/github-collapse-test-files
// @version      0.2.1
// @description  Automatically collapse files in GitHub PR diffs, with dynamic loading and manual expansion support.
// @description:fr  Réduit automatiquement les fichiers dans les diffs de PR GitHub, avec prise en charge du chargement dynamique et de l'expansion manuelle.
// @author       Roxi3906, g-ongenae
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/github/collapse-files.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @updateURL    https://update.greasyfork.org/scripts/609947.meta.js
// @downloadURL  https://update.greasyfork.org/scripts/609947.user.js
// @match        https://github.com/*
// @grant        none
// @run-at       document-idle
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  const TEST_FILE_PATTERNS = ['test', 'spec', 'e2e', 'e2e-spec'];
  const LOCKFILE_NAMES = ['Cargo.lock', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'];

  const HEADER = '[data-diff-header-wrapper], .file-header';
  let route = '';
  let handled = new WeakMap();
  const manuallyExpanded = new Set();
  let scheduled = false;

  const diffRoute = () => location.pathname.match(/^\/[^/]+\/[^/]+\/pull\/\d+\/(?:changes|files)(?:\/.*)?$/)?.[0] || '';

  const filePath = (header) =>
    (
      header.getAttribute('data-path') ||
      header.querySelector('h3 a[href^="#diff-"] code')?.textContent ||
      header.querySelector('.file-info a[title]')?.getAttribute('title') ||
      ''
    )
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
      .trim();

  const buttonName = (button) => {
    const labelledBy = button.getAttribute('aria-labelledby');
    return (
      labelledBy
        ? labelledBy
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent || '')
            .join(' ')
        : button.getAttribute('aria-label') || button.getAttribute('title') || ''
    ).trim();
  };

  const isTest = (path) => new RegExp(`\\.(${TEST_FILE_PATTERNS.join('|')})\\.[^./]+$`).test(path);
  const isLockfile = (path) => LOCKFILE_NAMES.some((ext) => path.endsWith(ext));
  const shouldCollapse = (path) => (isTest(path) || isLockfile(path)) && !manuallyExpanded.has(path);

  const syncRoute = () => {
    const next = diffRoute();
    if (next !== route) {
      route = next;
      handled = new WeakMap();
      manuallyExpanded.clear();
    }
    return Boolean(route);
  };

  const collapseFiles = () => {
    scheduled = false;
    if (!syncRoute()) return;
    for (const header of document.querySelectorAll(HEADER)) {
      if (!header.closest('[id^="diff-"]')) continue;
      const path = filePath(header);
      if (!shouldCollapse(path)) continue;
      const button = [...header.querySelectorAll('button')].find((candidate) =>
        /^(Collapse|Expand) file$/.test(buttonName(candidate)),
      );
      if (!button || button.disabled) continue;
      handled.set(header, path);
      if (buttonName(button) === 'Collapse file') button.click();
    }
  };

  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(collapseFiles, 80);
  };

  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted || !syncRoute()) return;
      const button = event.target instanceof Element ? event.target.closest('button') : null;
      const header = button?.closest(HEADER);
      if (!header || !header.closest('[id^="diff-"]') || buttonName(button) !== 'Expand file') return;
      const path = filePath(header);
      if (isTest(path) || isLockfile(path)) manuallyExpanded.add(path);
    },
    true,
  );

  new MutationObserver(schedule).observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-label', 'aria-labelledby', 'data-path', 'disabled', 'id'],
  });
  document.addEventListener('turbo:load', schedule);
  document.addEventListener('pjax:end', schedule);
  window.addEventListener('popstate', schedule);
  schedule();
})();
