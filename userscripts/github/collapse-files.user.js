// ==UserScript==
// @name         GitHub — Collapse Files
// @namespace    https://github.com/g-ongenae/userscripts
// @forked-from  https://github.com/roxi3906/magic-monkey-scripts/tree/main/scripts/github-collapse-test-files
// @version      0.6.0
// @description  Collapse deleted files, lockfiles, test files and config files in GitHub PR, commit and compare diffs, and tag each one after its name.
// @description:fr  Réduit les fichiers supprimés, lockfiles, fichiers de test et de configuration dans les diffs de PR, de commit et de comparaison GitHub, et les étiquette après leur nom.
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

  // Test files: `<name>.<pattern>.<ext>`, Go/Python/Ruby conventions, or any file under one of TEST_DIRECTORIES.
  const TEST_FILE_PATTERNS = ['test', 'spec', 'e2e', 'e2e-spec', 'cy'];
  const TEST_DIRECTORIES = ['__tests__', '__mocks__', '__snapshots__', 'test', 'tests', 'spec', 'e2e', 'cypress'];
  const LOCKFILE_NAMES = [
    'bun.lock',
    'bun.lockb',
    'Cargo.lock',
    'composer.lock',
    'deno.lock',
    'flake.lock',
    'Gemfile.lock',
    'go.sum',
    'mix.lock',
    'npm-shrinkwrap.json',
    'package-lock.json',
    'packages.lock.json',
    'Pipfile.lock',
    'pnpm-lock.yaml',
    'poetry.lock',
    'Podfile.lock',
    'pubspec.lock',
    'uv.lock',
    'yarn.lock',
  ];
  // Config files: every dotfile (`.prettierrc.json`, `.oxlintrc.json`, `.editorconfig`, `.npmrc`…), `<tool>.config.<ext>`
  // and `<tool>.conf.<ext>` files, files under CONFIG_DIRECTORIES and the names below.
  const CONFIG_DIRECTORIES = ['.husky', '.idea', '.vscode', '.devcontainer'];
  const CONFIG_FILE_NAMES = [
    /^(?:ts|js)config(?:\..+)?\.json$/,
    /^sonar(?:-project)?\.properties$/,
    /^renovate\.json5?$/,
    /^dependabot\.ya?ml$/,
    /^(?:biome|knip|cspell|lerna|nx|turbo)\.jsonc?$/,
    /^codecov\.ya?ml$/,
    /^lefthook\.ya?ml$/,
    /^pnpm-workspace\.yaml$/,
    /^(?:rustfmt|clippy|ruff|rust-toolchain)(?:\.toml)?$/,
    /^(?:setup\.cfg|tox\.ini|pytest\.ini|mypy\.ini)$/,
    /^phpunit\.xml(?:\.dist)?$/,
  ];

  // Badge of each kind, most important first: a deleted config file is tagged `deleted`.
  const KINDS = [
    { kind: 'deleted', color: 'var(--fgColor-danger, var(--color-danger-fg, #d1242f))' },
    { kind: 'lock', color: 'var(--fgColor-muted, var(--color-fg-muted, #59636e))' },
    { kind: 'test', color: 'var(--fgColor-success, var(--color-success-fg, #1a7f37))' },
    { kind: 'config', color: 'var(--fgColor-severe, var(--color-severe-fg, #bc4c00))' },
  ];

  // The commit view's React header has no data attribute, only a hashed `diffHeaderWrapper__…` class.
  const HEADER = '[data-diff-header-wrapper], [class*="diffHeaderWrapper"], .file-header';
  const BADGE = 'gh-collapse-files-badge';
  let route = '';
  const manuallyToggled = new Set();
  let scheduled = false;

  // Pull request diffs (classic /files and /commits/<sha>, React /changes), commit views (/commit/<sha>, React) and
  // compare views (/compare/<base>...<head>, classic markup).
  const diffRoute = () =>
    location.pathname.match(
      /^\/[^/]+\/[^/]+\/(?:pull\/\d+\/(?:changes(?:\/.*)?|files(?:\/.*)?|commits\/[0-9a-f]+)|commit\/[0-9a-f]+|compare\/.+)$/,
    )?.[0] || '';

  // The React view's heading is right-to-left (to cut long paths on the left): the badge goes after it, not in it.
  const pathLink = (header) =>
    header.querySelector('h3 a[href^="#diff-"]')?.closest('h3') || header.querySelector('.file-info a[title]');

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

  const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const TEST_NAME = new RegExp(
    `(?:\\.(?:${TEST_FILE_PATTERNS.map(escapeRegExp).join('|')})\\.[^./]+|_test\\.go|_spec\\.rb|^test_[^/]*\\.py|_test\\.py)$`,
  );

  // The React views (/changes, /commit/<sha>) show no deletion in their headers: the status of each file is in the
  // page's embedded data, keyed by the path digest that ends the `diff-…` id of its container (or its heading's link
  // on the commit view). A soft navigation keeps the data of the first page, so another route's data is fetched from
  // its page, once. The commit view embeds only its first files: those it loads later are not tagged `deleted`.
  const removedByRoute = new Map();

  const removedDigests = (embedded) => {
    try {
      const payload = JSON.parse(embedded.textContent).payload;
      const summaries = payload?.pullRequestsChangesRoute?.diffSummaries || payload?.commitRoute?.diffEntryData || [];
      return new Set(
        summaries
          .filter((entry) => ['REMOVED', 'DELETED'].includes(entry.changeType || entry.status))
          .map((entry) => entry.pathDigest),
      );
    } catch {
      return new Set();
    }
  };

  const loadRemoved = (diff) => {
    if (removedByRoute.has(diff)) return removedByRoute.get(diff);
    const app = document.querySelector('react-app[initial-path]');
    const embedded = app?.querySelector('script[data-target="react-app.embeddedData"]');
    if (embedded && app.getAttribute('initial-path') === diff) {
      removedByRoute.set(diff, removedDigests(embedded));
      return removedByRoute.get(diff);
    }
    removedByRoute.set(diff, new Set());
    fetch(diff, { credentials: 'same-origin' })
      .then((response) => (response.ok ? response.text() : ''))
      .then((html) => {
        const page = new DOMParser().parseFromString(html, 'text/html');
        const script = page.querySelector('script[data-target="react-app.embeddedData"]');
        if (script) removedByRoute.set(diff, removedDigests(script));
        schedule();
      })
      .catch(() => {});
    return removedByRoute.get(diff);
  };

  // The commit view's file containers have no `diff-…` id (only an ancestor `diff-content-parent`): its heading links to it.
  const DIGEST = /^#?diff-([0-9a-f]+)$/;
  const digestOf = (header) =>
    (
      header.closest('[id^="diff-"]')?.id.match(DIGEST) ||
      header.querySelector('a[href^="#diff-"]')?.getAttribute('href').match(DIGEST)
    )?.[1] || '';
  const inDiff = (header) => Boolean(header.closest('[id^="diff-"]') || header.querySelector('a[href^="#diff-"]'));

  const isDeleted = (header) => {
    if (header.hasAttribute('data-file-deleted')) return header.getAttribute('data-file-deleted') === 'true';
    const digest = digestOf(header);
    return Boolean(digest) && loadRemoved(route).has(digest);
  };
  const isLockfile = (name) => LOCKFILE_NAMES.includes(name);
  const isTest = (dirs, name) => TEST_NAME.test(name) || dirs.some((dir) => TEST_DIRECTORIES.includes(dir));
  const isConfig = (dirs, name) =>
    name.startsWith('.') ||
    /\.(?:config|conf)\.[cm]?[jt]s$|\.config\.(?:json|ya?ml|toml)$/.test(name) ||
    dirs.some((dir) => CONFIG_DIRECTORIES.includes(dir)) ||
    CONFIG_FILE_NAMES.some((pattern) => pattern.test(name));

  const kindOf = (header, path) => {
    if (isDeleted(header)) return 'deleted';
    const dirs = path.split('/');
    const name = dirs.pop();
    if (isLockfile(name)) return 'lock';
    if (isTest(dirs, name)) return 'test';
    if (isConfig(dirs, name)) return 'config';
    return '';
  };

  const syncRoute = () => {
    const next = diffRoute();
    if (next !== route) {
      route = next;
      manuallyToggled.clear();
    }
    return Boolean(route);
  };

  // The React view has "Collapse file" / "Expand file" buttons, the classic view one "Toggle diff contents" button.
  const toggleButton = (header) =>
    [...header.querySelectorAll('button')].find(
      (candidate) =>
        /^(Collapse|Expand) file$/.test(buttonName(candidate)) ||
        (candidate.matches('.js-details-target') && candidate.hasAttribute('aria-expanded')),
    );
  const isExpanded = (button) =>
    button.hasAttribute('aria-expanded')
      ? button.getAttribute('aria-expanded') === 'true'
      : buttonName(button) === 'Collapse file';

  const tag = (header, kind) => {
    const link = pathLink(header);
    const current = header.querySelector(`.${BADGE}`);
    if (current && (current.dataset.kind !== kind || current.previousElementSibling !== link)) current.remove();
    else if (current) return;
    if (!kind || !link) return;
    const badge = document.createElement('span');
    badge.className = BADGE;
    badge.dataset.kind = kind;
    badge.textContent = kind;
    badge.style.color = KINDS.find((entry) => entry.kind === kind).color;
    link.after(badge);
  };

  const collapseFiles = () => {
    scheduled = false;
    if (!syncRoute()) return;
    const files = [];
    for (const header of document.querySelectorAll(HEADER)) {
      if (!inDiff(header)) continue;
      const path = filePath(header);
      if (!path) continue;
      const kind = kindOf(header, path);
      tag(header, kind);
      files.push({ header, path, kind });
    }

    // Recheck the whole diff as files load or deletion statuses arrive.
    const showAll = files.length === 1 || files.every((file) => file.kind);
    for (const { header, path, kind } of files) {
      if ((!showAll && !kind) || manuallyToggled.has(path)) continue;
      const button = toggleButton(header);
      if (button && !button.disabled && isExpanded(button) !== showAll) button.click();
    }
  };

  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(collapseFiles, 80);
  };

  const style = document.createElement('style');
  style.textContent = `
    .${BADGE} {
      display: inline-block;
      flex-shrink: 0;
      align-self: center;
      margin: 0 4px 0 8px;
      padding: 0 7px;
      border: 1px solid currentColor;
      border-radius: 2em;
      font: 500 12px/18px var(--fontStack-sansSerif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
      white-space: nowrap;
      vertical-align: middle;
    }
  `;
  document.head.append(style);

  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted || !syncRoute()) return;
      const button = event.target instanceof Element ? event.target.closest('button') : null;
      const header = button?.closest(HEADER);
      if (!header || !inDiff(header) || button !== toggleButton(header)) return;
      manuallyToggled.add(filePath(header));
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
