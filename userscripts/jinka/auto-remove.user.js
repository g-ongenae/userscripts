// ==UserScript==
// @name         Jinka — Automatic listing removal
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.0
// @description  Automatically remove listings from Jinka alert results when their description mentions LMNP or viager, or their DPE is G. Each rule can be toggled.
// @description:fr Supprimez automatiquement des résultats d’alerte les annonces dont la description mentionne LMNP ou viager, ou dont le DPE est G. Chaque règle peut être désactivée.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/jinka/auto-remove.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @match        https://www.jinka.fr/*
// @match        https://jinka.fr/*
// @run-at       document-idle
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const RULES = [
    ['lmnp', 'LMNP dans la description'],
    ['viager', 'Viager dans la description'],
    ['dpeG', 'DPE G'],
  ];
  const STORAGE_KEY = 'jinka-auto-remove-rules';
  const CARD = 'main a[href*="/ad/"]';
  // The keyboard userscript uses the same fallback for Jinka's unlabeled options button.
  const OPTIONS = [
    'button[aria-label="Options de l\'annonce"]',
    'button:has(svg path[d="M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4m-9 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4m18 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4"])',
  ].join(', ');
  const MENU = 'body > div.fixed.inset-0.z-99 + ul.fixed.z-100';
  const DIALOG = 'dialog[open], [role="dialog"], [role="alertdialog"]';
  const DPE_BADGE = '.bg-dpe-a, .bg-dpe-b, .bg-dpe-c, .bg-dpe-d, .bg-dpe-e, .bg-dpe-f, .bg-dpe-g';

  let savedRules;
  try {
    savedRules = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    // Use defaults when storage is unavailable or invalid.
  }
  const preferences = Object.fromEntries(RULES.map(([key]) => [key, savedRules?.[key] !== false]));

  const panel = document.createElement('details');
  panel.lang = 'fr';
  panel.style.cssText = `
    position: fixed; right: 1rem; bottom: 1rem; z-index: 98; padding: .65rem .85rem;
    background: white; color: #242137; border: 1px solid #d8d6e4; border-radius: .5rem;
    box-shadow: 0 2px 8px #0002; font: 14px/1.5 system-ui, sans-serif;
  `;
  panel.innerHTML = `
    <summary style="cursor: pointer">Suppression automatique</summary>
    ${RULES.map(([key, label]) => `<label style="display: block"><input type="checkbox" name="${key}"> ${label}</label>`).join('')}
  `;
  const summary = panel.querySelector('summary');
  for (const input of panel.querySelectorAll('input')) input.checked = preferences[input.name];

  let page;
  let running = false;
  let paused = false;
  let scheduled;
  let interaction = 0;
  const details = new Map();

  panel.addEventListener('change', ({ target }) => {
    preferences[target.name] = target.checked;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // The controls still work for this session.
    }
    paused = false;
    summary.textContent = 'Suppression automatique';
    summary.removeAttribute('title');
    schedule();
  });
  panel.addEventListener('toggle', schedule);

  function isVisible(element) {
    return element?.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
  }

  function openDialog() {
    return [...document.querySelectorAll(DIALOG)].find(isVisible);
  }

  function badgeGrade(container) {
    return [...container.querySelectorAll(DPE_BADGE)]
      .map((badge) => badge.textContent.trim())
      .find((grade) => /^[A-G]$/.test(grade));
  }

  function loadedListing(card, id) {
    // React passes the original result to the card, including data absent from the markup.
    const node = card.wrappedJSObject ?? card;
    const key = Object.keys(node).find((name) => name.startsWith('__reactFiber$'));
    const host = node[key];
    let root = host;
    while (root?.return) root = root.return;
    const current = root?.alternate && root.stateNode?.current === root.alternate ? (host.alternate ?? host) : host;
    for (let fiber = current, depth = 0; fiber && depth < 12; fiber = fiber.return, depth++) {
      const { alert_result, ad } = fiber.memoizedProps ?? {};
      const listing = alert_result ?? ad;
      if (listing?.uuid === id) return listing;
    }
  }

  function matches(description, grade) {
    return (
      (preferences.lmnp && /(?<![\p{L}\p{M}\p{N}_])LMNP(?![\p{L}\p{M}\p{N}_])/iu.test(description)) ||
      (preferences.viager && /(?<![\p{L}\p{M}\p{N}_])viagers?(?![\p{L}\p{M}\p{N}_])/iu.test(description)) ||
      (preferences.dpeG && grade === 'G')
    );
  }

  async function loadDetails(url) {
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (!response.ok) return {};
      const template = document.createElement('template');
      template.innerHTML = await response.text();
      const headings = [...template.content.querySelectorAll('h2')];
      const description = headings.find((heading) => heading.textContent.trim() === 'Description')?.nextElementSibling;
      const dpe = headings.find(
        (heading) => heading.textContent.trim() === 'Diagnostic de performance énergétique (DPE)',
      );
      return {
        description: description?.matches('p') ? description.textContent : '',
        grade: dpe ? badgeGrade(dpe.parentElement) : undefined,
      };
    } catch {
      return {};
    }
  }

  async function waitFor(read, timeout = 8000) {
    const deadline = performance.now() + timeout;
    while (true) {
      const value = read();
      if (value || performance.now() >= deadline) return value;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  async function removeListing(card, options, url, currentPage) {
    const started = interaction;
    const active = () => location.href === currentPage && !document.hidden && !panel.open && interaction === started;
    const listed = () => [...document.querySelectorAll(CARD)].some((link) => link.href === url && isVisible(link));
    if (!active() || !card.isConnected || card.href !== url || options.matches(':disabled, [aria-disabled="true"]')) {
      return true;
    }

    options.click();
    const menu = await waitFor(() => document.querySelector(MENU), 1200);
    if (!menu) return false;
    // The portal is mounted before Jinka positions and reveals the menu.
    const item = await waitFor(
      () =>
        isVisible(menu) &&
        [...menu.children].find((item) => item.matches('li') && item.textContent.trim() === 'Supprimer'),
      1200,
    );
    if (!item || !active() || !card.isConnected || card.href !== url || openDialog()) return false;
    item.click();

    // Jinka can skip its confirmation based on the user's existing preference.
    const result = await waitFor(() => location.href !== currentPage || openDialog() || !listed());
    if (!result || location.href !== currentPage) return Boolean(result);
    if (result === true) return true;

    const prompt = [...result.querySelectorAll('p')].some(
      (line) => line.textContent.trim() === 'Supprimer cette annonce ?',
    );
    const confirm = [...result.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Supprimer');
    if (!prompt || !active() || !isVisible(confirm) || confirm.disabled) return false;

    confirm.click();
    return Boolean(await waitFor(() => location.href !== currentPage || (!openDialog() && !listed())));
  }

  function schedule() {
    if (!running && scheduled === undefined) scheduled = setTimeout(scan, 200);
  }

  async function scan() {
    scheduled = undefined;
    const currentPage = location.href;
    if (!/^\/alerts(?:\/[^/]+)?\/?$/.test(location.pathname)) {
      panel.remove();
      page = undefined;
      return;
    }
    if (page !== currentPage) {
      page = currentPage;
      details.clear();
      paused = false;
      summary.textContent = 'Suppression automatique';
      summary.removeAttribute('title');
    }
    if (!panel.isConnected) document.body.append(panel);
    if (paused || panel.open || document.hidden || !RULES.some(([key]) => preferences[key])) return;
    if (openDialog() || document.querySelector(MENU)) return;

    let lookup;
    for (const card of document.querySelectorAll(CARD)) {
      const url = new URL(card.href);
      const id = url.pathname.match(/^\/ad\/([\w-]+)\/?$/)?.[1];
      const options = card.querySelector(OPTIONS);
      if (
        url.origin !== location.origin ||
        !id ||
        !isVisible(options) ||
        options.matches(':disabled, [aria-disabled="true"]')
      ) {
        continue;
      }

      const listing = loadedListing(card, id);
      const extra = details.get(url.pathname);
      const description =
        (typeof listing?.description === 'string' && listing.description.trim()) || extra?.description || '';
      const grade =
        badgeGrade(card) ||
        String(listing?.energy_class ?? '')
          .match(/^[A-G]$/i)?.[0]
          .toUpperCase() ||
        extra?.grade;
      if (matches(description, grade)) {
        running = true;
        try {
          if (!(await removeListing(card, options, url.href, currentPage)) && location.href === currentPage) {
            paused = true;
            summary.textContent = 'Suppression automatique en pause';
            summary.title = 'Vérifiez la dernière suppression. Rechargez la page pour reprendre.';
          }
        } finally {
          running = false;
          schedule();
        }
        return;
      }
      if (!extra && ((!description && (preferences.lmnp || preferences.viager)) || (!grade && preferences.dpeG))) {
        lookup ??= url.pathname;
      }
    }

    if (lookup) {
      running = true;
      const data = await loadDetails(lookup);
      if (location.href === currentPage) details.set(lookup, data);
      running = false;
      schedule();
    }
  }

  // Yield to manual menu or dialog actions while an automatic removal is in progress.
  for (const event of ['pointerdown', 'keydown', 'click']) {
    document.addEventListener(
      event,
      (event) => {
        if (event.isTrusted) interaction++;
      },
      true,
    );
  }
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('popstate', schedule);
  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['open', 'href'],
  });
  schedule();
})();
