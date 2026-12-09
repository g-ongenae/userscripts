// ==UserScript==
// @name         GitHub — Useful Forks
// @namespace    https://github.com/g-ongenae/userscripts
// @forked-from  https://gist.github.com/bethropolis/31185edb520f0a64769881653ec0b757
// @version      1.1.0
// @description  Adds a Useful button to GitHub repository headers, opening useful-forks for the repository.
// @description:fr  Ajoute un bouton Useful aux en-têtes des dépôts GitHub, qui ouvre useful-forks pour le dépôt.
// @author       bethro, g-ongenae
// @icon         https://useful-forks.github.io/assets/useful-forks-logo.png
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/github/useful-forks.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @updateURL    https://update.greasyfork.org/scripts/609956.meta.js
// @downloadURL  https://update.greasyfork.org/scripts/609956.user.js
// @match        https://github.com/*/*
// @grant        none
// @run-at       document-idle
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  const BUTTON_ID = 'useful-forks-button';
  const SEARCH_ICON =
    '<svg aria-hidden="true" focusable="false" class="octicon octicon-search" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" style="vertical-align:text-bottom">' +
    '<path d="M10.68 11.74a6 6 0 0 1-7.922-8.982 6 6 0 0 1 8.982 7.922l3.04 3.04a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215ZM11.5 7a4.499 4.499 0 1 0-8.997 0A4.499 4.499 0 0 0 11.5 7Z"/>' +
    '</svg>';

  const getRepo = () => {
    const [owner, repo] = location.pathname.split('/').filter(Boolean);
    return owner && repo ? `${owner}/${repo}` : null;
  };

  // Current React header first, legacy header (e.g. GitHub Enterprise) as a fallback.
  const findForkButton = () =>
    document.querySelector('ul[data-testid="repo-header-actions"] [data-testid="fork-button"]') ??
    document.getElementById('repo-network-counter');

  // "0", "24", "1.2k": only an exact zero means there is nothing to search.
  const hasForks = (forkButton) => {
    const counter = forkButton.querySelector('[data-component="CounterLabel"]') ?? forkButton;
    return counter.textContent.trim() !== '0';
  };

  // Copy the classes of GitHub's own Fork button so ours looks native,
  // without hard-coding Primer's generated class names.
  const classOf = (root, selector) => root?.querySelector(selector)?.className ?? '';

  const buildButton = (forkButton, href) => {
    const link = document.createElement('a');
    link.id = BUTTON_ID;
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.title = 'Search for useful forks in a new tab';

    if (forkButton.dataset.component === 'Button') {
      link.className = forkButton.className;
      link.dataset.component = 'Button';
      link.dataset.size = forkButton.dataset.size ?? 'small';
      link.dataset.variant = forkButton.dataset.variant ?? 'default';
      link.innerHTML =
        `<span data-component="buttonContent" class="${classOf(forkButton, '[data-component="buttonContent"]')}">` +
        `<span data-component="leadingVisual" class="${classOf(forkButton, '[data-component="leadingVisual"]')}">${SEARCH_ICON}</span>` +
        `<span data-component="text" class="${classOf(forkButton, '[data-component="text"]')}">Useful</span>` +
        '</span>';
    } else {
      // Legacy header
      link.className = 'btn btn-sm';
      link.innerHTML = `${SEARCH_ICON} Useful`;
    }

    const li = document.createElement('li');
    li.append(link);
    return li;
  };

  const inject = () => {
    const existing = document.getElementById(BUTTON_ID);
    const forkButton = findForkButton();
    const repo = getRepo();
    if (!forkButton || !repo || !hasForks(forkButton)) {
      existing?.closest('li')?.remove();
      return;
    }

    const href = `https://useful-forks.github.io/?repo=${repo}`;
    const forkItem = forkButton.closest('li');
    if (!forkItem) return;

    if (existing && existing.closest('li') === forkItem.previousElementSibling) {
      if (existing.getAttribute('href') !== href) existing.href = href;
      return;
    }
    existing?.closest('li')?.remove();

    forkItem.before(buildButton(forkButton, href));
  };

  // GitHub navigates without full page loads and React re-renders the header,
  // so watch the DOM and re-inject whenever our button disappears.
  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      inject();
    });
  }).observe(document.body, { childList: true, subtree: true });

  document.addEventListener('turbo:load', inject);
  inject();
})();
