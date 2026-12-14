// ==UserScript==
// @name         GitHub — Repository insights
// @namespace    https://github.com/g-ongenae/userscripts
// @forked-from  https://greasyfork.org/scripts/584774-github-repo-insights
// @version      1.1.0
// @description  Adds an Insights section to the sidebar of GitHub repositories: lines of code, age, commit activity, bus factor and dependency files. No GitHub token: it reads the data GitHub's own pages use.
// @description:fr  Ajoute une section Insights à la barre latérale des dépôts GitHub : lignes de code, âge, activité des commits, bus factor et fichiers de dépendances. Sans jeton GitHub : il lit les données qu’utilisent les pages de GitHub.
// @author       Devanathan Sabapathy, g-ongenae
// @license      Apache-2.0
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/github/repo-insights.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @updateURL    https://update.greasyfork.org/scripts/610041.meta.js
// @downloadURL  https://update.greasyfork.org/scripts/610041.user.js
// @match        https://github.com/*
// @grant        none
// @run-at       document-idle
// @noframes
// ==/UserScript==

// Modified from "GitHub Repo Insights" by Devanathan Sabapathy (Apache-2.0,
// https://greasyfork.org/scripts/584774): reads github.com's own data instead of
// the REST API, so it needs no token, and targets GitHub's current sidebar.

(() => {
  'use strict';

  const PANEL_ID = 'repo-insights';
  const CACHE_PREFIX = 'repo-insights:';
  const CACHE_VERSION = 2;
  const FRESH_MS = 30 * 60 * 1000; // refetch after 30 minutes
  const STALE_MS = 24 * 60 * 60 * 1000; // show older data (marked "cached") for up to a day while refetching
  const PENDING_RETRIES = 5; // GitHub answers 202 while it computes a repository's statistics
  const PENDING_DELAY_MS = 2000;
  const ACTIVITY_WEEKS = 26;
  const BUS_FACTOR_SHARE = 0.8; // fewest contributors who made 80% of the commits

  const MANIFEST_NAMES = new Set([
    'package.json',
    'requirements.txt',
    'pipfile',
    'pyproject.toml',
    'setup.py',
    'cargo.toml',
    'go.mod',
    'pom.xml',
    'build.gradle',
    'build.gradle.kts',
    'gemfile',
    'composer.json',
    'packages.config',
    'mix.exs',
    'pubspec.yaml',
    'package.swift',
    'deno.json',
  ]);
  const MANIFEST_SUFFIXES = ['.csproj', '.fsproj', '.gemspec', '.cabal'];

  const compact = new Intl.NumberFormat('en', {
    notation: 'compact',
    maximumFractionDigits: 1,
  });

  // ── Data ────────────────────────────────────────────────

  // Each statistic is its value, or one of these states while it is missing.
  const LOADING = 'loading';
  const PENDING = 'pending'; // GitHub was still computing it
  const TOO_LARGE = 'tooLarge'; // GitHub does not compute it for this repository
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const LOG_PREFIX = '[Repository insights]';

  // Pages and JSON endpoints of github.com, sent with the session cookie: no
  // token, no api.github.com rate limit, and private repositories work too.
  // The URL is absolute and the cookie asked for explicitly: in Firefox, GitHub's
  // CSP makes userscript managers run the script as a content script, whose
  // fetch() is not the page's.
  const request = async (path, json = false) => {
    const url = new URL(path, location.origin).href;
    const headers = json ? { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } : {};
    return fetch(url, { headers, credentials: 'include' });
  };

  const getJson = async (path) => {
    for (let attempt = 0; ; attempt++) {
      const response = await request(path, true);
      if (response.status === 202) {
        if (attempt >= PENDING_RETRIES) return PENDING;
        await sleep(PENDING_DELAY_MS);
        continue;
      }
      if (!response.ok) throw new Error(`${response.status} ${path}`);
      return response.json();
    }
  };

  // Depth-first search for the first value stored under `key`.
  const findKey = (value, key) => {
    if (!value || typeof value !== 'object') return undefined;
    if (Object.hasOwn(value, key)) return value[key];
    for (const child of Object.values(value)) {
      const found = findKey(child, key);
      if (found !== undefined) return found;
    }
    return undefined;
  };

  const readPayloads = (doc) =>
    [...doc.querySelectorAll('script[data-target="react-app.embeddedData"]')].map((script) => {
      try {
        return JSON.parse(script.textContent);
      } catch {
        return null;
      }
    });

  // The repository page embeds the repository's details (creation date, fork,
  // archived) and the commit of its default branch as JSON. When it cannot be
  // fetched, the current page has them too, if it is still that repository's.
  const getRepoInfo = async (repo) => {
    let payloads;
    try {
      const response = await request(`/${repo}`);
      if (!response.ok) throw new Error(`${response.status} /${repo}`);
      payloads = readPayloads(new DOMParser().parseFromString(await response.text(), 'text/html'));
    } catch (error) {
      console.warn(LOG_PREFIX, 'repository page', error);
      payloads = readPayloads(document);
      const shown = findKey(payloads, 'codeViewLayoutRoute')?.repo;
      if (`${shown?.ownerLogin}/${shown?.name}`.toLowerCase() !== repo.toLowerCase()) throw error;
    }
    const details = findKey(payloads, 'codeViewLayoutRoute')?.repo;
    return {
      repo: details
        ? {
            createdAt: details.createdAt ?? null,
            isFork: Boolean(details.isFork),
            isArchived: Boolean(details.isArchived),
          }
        : null,
      oid: findKey(payloads, 'refInfo')?.currentOid ?? null,
    };
  };

  // Lines added minus lines deleted, week after week, over the whole history.
  const parseLines = (frequency) => {
    if (frequency?.tooLarge) return TOO_LARGE;
    if (!Array.isArray(frequency)) return null;
    return frequency.reduce((sum, [, added, deleted]) => sum + added + deleted, 0);
  };

  // Match account names exactly so a provider name inside a person's login doesn't count.
  const BOT_ACCOUNTS = new Set(['dependabot', 'renovate', 'github-actions', 'greenkeeper']);
  const AI_ACCOUNTS = new Set([
    'claude',
    'claude-code',
    'copilot',
    'copilot-swe-agent',
    'github-copilot',
    'codex',
    'openai-codex',
    'chatgpt-codex-connector',
    'cursoragent',
    'cursor',
    'devin-ai-integration',
    'gemini-code-assist',
    'google-labs-jules',
  ]);

  const parseContributors = (contributors) => {
    if (!Array.isArray(contributors) || !contributors.length) return null;
    let hasAI = false;
    const sorted = contributors.filter(({ author, total }) => {
      if (!(total > 0)) return false;
      const login = author?.login?.toLowerCase() ?? '';
      if (AI_ACCOUNTS.has(login.replace(/\[bot\]$/, ''))) {
        hasAI = true;
        return false;
      }
      return author?.type?.toLowerCase() !== 'bot' && !/(?:\[bot\]|-bot)$/.test(login) && !BOT_ACCOUNTS.has(login);
    });
    sorted.sort((a, b) => b.total - a.total);
    const total = sorted.reduce((sum, c) => sum + c.total, 0);
    let busFactor = 0;
    let cumulated = 0;
    while (busFactor < sorted.length && cumulated < total * BUS_FACTOR_SHARE) cumulated += sorted[busFactor++].total;
    return {
      hasAI,
      busFactor,
      top: sorted[0]?.author?.login ?? null,
      count: sorted.length,
    };
  };

  const parseWeeks = (activity) => {
    if (!Array.isArray(activity) || !activity.length) return null;
    return activity.slice(-ACTIVITY_WEEKS).map(({ week, total }) => ({ week, total }));
  };

  const parseManifests = (tree) => {
    const paths = Array.isArray(tree?.paths) ? tree.paths : [];
    const names = paths
      .map((path) => path.split('/').pop().toLowerCase())
      .filter((name) => MANIFEST_NAMES.has(name) || MANIFEST_SUFFIXES.some((suffix) => name.endsWith(suffix)));
    return [...new Set(names)].sort();
  };

  const statistic = (path, parse) => getJson(path).then((result) => (result === PENDING ? PENDING : parse(result)));

  // Fetch every statistic at once and report each one as it arrives, starting
  // from `previous` (cached data) so the panel does not blank while refetching.
  const gather = async (repo, previous, onProgress) => {
    const data = {
      repo: LOADING,
      lines: LOADING,
      contributors: LOADING,
      weeks: LOADING,
      manifests: LOADING,
    };
    for (const key of Object.keys(data)) if (previous?.[key] !== undefined) data[key] = previous[key];

    const errors = [];
    const track = (key, promise) =>
      promise
        .catch((error) => {
          console.warn(LOG_PREFIX, key, error);
          errors.push(`${key}: ${error?.message ?? error}`);
          return null;
        })
        .then((value) => {
          // A failed request keeps the cached value.
          data[key] = value === null && data[key] !== LOADING ? data[key] : value;
          onProgress({ ...data });
        });

    const info = getRepoInfo(repo);
    await Promise.all([
      track(
        'repo',
        info.then((i) => i.repo),
      ),
      track(
        'manifests',
        info.then((i) => (i.oid ? getJson(`/${repo}/tree-list/${i.oid}`).then(parseManifests) : null)),
      ),
      track('lines', statistic(`/${repo}/graphs/code-frequency-data`, parseLines)),
      track('contributors', statistic(`/${repo}/graphs/contributors-data`, parseContributors)),
      track('weeks', statistic(`/${repo}/graphs/commit-activity-data`, parseWeeks)),
    ]);
    if (Object.values(data).every((value) => value === null)) {
      throw new Error(errors.join('\n') || `Nothing to show for ${repo}`);
    }
    return data;
  };

  // Refetch on the next visit when a statistic was still being computed.
  const isPartial = (data) => Object.values(data).includes(PENDING);

  // ── Cache (localStorage of github.com) ──────────────────

  const readCache = (repo) => {
    try {
      const entry = JSON.parse(localStorage.getItem(CACHE_PREFIX + repo));
      return entry?.version === CACHE_VERSION && entry.data && Date.now() - entry.ts < STALE_MS ? entry : null;
    } catch {
      return null;
    }
  };

  const writeCache = (repo, data) => {
    try {
      const now = Date.now();
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(CACHE_PREFIX)) continue;
        const entry = JSON.parse(localStorage.getItem(key));
        if (!entry || now - entry.ts > STALE_MS) localStorage.removeItem(key);
      }
      localStorage.setItem(CACHE_PREFIX + repo, JSON.stringify({ version: CACHE_VERSION, ts: now, data }));
    } catch {
      // Storage full or blocked: the panel still shows the fresh data.
    }
  };

  // repo → its request, so a panel React re-created does not fetch again
  const loading = new Map();

  const load = (repo, previous, onProgress) => {
    if (!loading.has(repo)) {
      const request = gather(repo, previous, onProgress)
        .then((data) => {
          writeCache(repo, data);
          return data;
        })
        .finally(() => loading.delete(repo));
      loading.set(repo, request);
    }
    return loading.get(repo);
  };

  // ── Render ──────────────────────────────────────────────

  const STYLE = `
    #${PANEL_ID} .ri-row { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 4px 0; font-size: 12px; }
    #${PANEL_ID} .ri-block { display: block; }
    #${PANEL_ID} .ri-label { color: var(--fgColor-muted); flex-shrink: 0; }
    #${PANEL_ID} .ri-value { color: var(--fgColor-default); font-weight: 500; text-align: right; }
    #${PANEL_ID} .ri-value a { color: inherit; }
    #${PANEL_ID} .ri-muted { color: var(--fgColor-muted); font-weight: 400; }
    #${PANEL_ID} .ri-success { color: var(--fgColor-success); }
    #${PANEL_ID} .ri-attention { color: var(--fgColor-attention); }
    #${PANEL_ID} .ri-danger { color: var(--fgColor-danger); }
    #${PANEL_ID} .ri-cached { float: right; font-size: 11px; font-weight: 400; color: var(--fgColor-muted); }
    #${PANEL_ID} .ri-spark { display: block; width: 100%; height: 20px; margin-top: 4px; }
    #${PANEL_ID} .ri-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
    #${PANEL_ID} .ri-tag {
      font: 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      padding: 0 6px; border: 1px solid var(--borderColor-default); border-radius: 6px; background: var(--bgColor-muted);
    }
    #${PANEL_ID} .ri-chip { font-size: 11px; padding: 0 8px; border: 1px solid currentColor; border-radius: 999px; }
  `;

  const el = (tag, className, ...children) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  };

  const row = (label, value, valueClass = '', title = '') => {
    const valueNode = el('span', `ri-value ${valueClass}`, value);
    if (title) valueNode.title = title;
    return el('div', 'ri-row', el('span', 'ri-label', label), valueNode);
  };

  const ageLabel = (createdAt) => {
    const days = (Date.now() - new Date(createdAt)) / 86_400_000;
    if (days < 30) return `${Math.max(0, Math.floor(days))} d`;
    if (days < 365) return `${Math.floor(days / 30)} mo`;
    return `${(days / 365).toFixed(1)} y`;
  };

  const sparkline = (weeks, colorClass) => {
    const svgNs = 'http://www.w3.org/2000/svg';
    const max = Math.max(1, ...weeks.map((w) => w.total));
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('class', `ri-spark ${colorClass}`);
    svg.setAttribute('viewBox', `0 0 ${weeks.length * 4} 20`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Commits per week over the last ${weeks.length} weeks`);
    weeks.forEach(({ week, total }, i) => {
      const height = total ? Math.max(1.5, (total / max) * 20) : 0.75;
      const bar = document.createElementNS(svgNs, 'rect');
      bar.setAttribute('x', i * 4);
      bar.setAttribute('y', 20 - height);
      bar.setAttribute('width', 3);
      bar.setAttribute('height', height);
      bar.setAttribute('fill', 'currentColor');
      if (!total) bar.setAttribute('opacity', '0.35');
      const title = document.createElementNS(svgNs, 'title');
      const day = new Date(week * 1000).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
      title.textContent = `Week of ${day}: ${total} commit${total === 1 ? '' : 's'}`;
      bar.append(title);
      svg.append(bar);
    });
    return svg;
  };

  // Counts GitHub already shows on the page, read when rendering.
  const openIssues = () => {
    const text = document
      .querySelector('a[data-tab-item="issues"] [data-component="CounterLabel"]')
      ?.textContent.trim();
    return text && text !== '0' ? text : null;
  };

  // A row for a statistic still loading, being computed, or out of reach.
  const missingRow = (label, value) => {
    if (value === LOADING) return row(label, '…', 'ri-muted');
    if (value === PENDING) return row(label, 'computing…', 'ri-muted', 'GitHub is computing it: reload in a moment');
    if (value === TOO_LARGE) {
      return row(label, '—', 'ri-muted', 'GitHub does not compute it for repositories this large');
    }
    return null;
  };

  const renderRows = (data) => {
    const rows = [];
    const repo = typeof data.repo === 'object' ? data.repo : null;

    if (typeof data.lines === 'number') {
      rows.push(
        row(
          'Lines of code',
          compact.format(data.lines),
          '',
          `${data.lines.toLocaleString()} lines: lines added minus lines deleted over the history of the default branch, in every file`,
        ),
      );
    } else {
      rows.push(missingRow('Lines of code', data.lines));
    }

    if (repo?.createdAt) {
      rows.push(
        row('Age', ageLabel(repo.createdAt), '', `Created on ${new Date(repo.createdAt).toLocaleDateString()}`),
      );
    } else {
      rows.push(missingRow('Age', data.repo));
    }

    const weeks = Array.isArray(data.weeks) ? data.weeks : null;
    const recent = weeks ? weeks.slice(-4).reduce((sum, w) => sum + w.total, 0) : null;
    if (weeks) {
      const color = recent === 0 ? 'ri-danger' : recent < 5 ? 'ri-attention' : 'ri-success';
      const header = row('Commits', recent === 0 ? 'none in 4 weeks' : `${recent} in 4 weeks`, color);
      header.style.padding = '0';
      rows.push(el('div', 'ri-row ri-block', header, sparkline(weeks, color)));
    } else {
      rows.push(missingRow('Commits', data.weeks));
    }

    const contributors = typeof data.contributors === 'object' ? data.contributors : null;
    if (contributors?.busFactor) {
      const { busFactor, top } = contributors;
      const color = busFactor === 1 ? 'ri-danger' : busFactor === 2 ? 'ri-attention' : 'ri-success';
      let value = `${busFactor} of ${contributors.count} contributors`;
      if (busFactor === 1 && top) {
        const link = el('a', '', top);
        link.href = `/${top}`;
        value = el('span', '', '1 person (', link, ')');
      }
      const title = `Fewest contributors accounting for ${BUS_FACTOR_SHARE * 100}% of default branch commits among GitHub’s top contributors, excluding recognized bots and AI accounts`;
      rows.push(row('Bus factor', value, color, title));
    } else if (contributors) {
      rows.push(row('Bus factor', '—', 'ri-muted', 'No human commits found in GitHub’s contributor statistics'));
    } else {
      rows.push(missingRow('Bus factor', data.contributors));
    }

    if (Array.isArray(data.manifests) && data.manifests.length) {
      rows.push(
        el(
          'div',
          'ri-row ri-block',
          el('span', 'ri-label', 'Dependency files'),
          el('div', 'ri-tags', ...data.manifests.map((name) => el('span', 'ri-tag', name))),
        ),
      );
    }

    const chips = [];
    if (repo?.isArchived) chips.push(el('span', 'ri-chip ri-attention', 'archived'));
    if (repo?.isFork) chips.push(el('span', 'ri-chip ri-muted', 'fork'));
    if (contributors?.busFactor === 1) chips.push(el('span', 'ri-chip ri-danger', 'solo maintainer'));
    if (contributors?.hasAI) chips.push(el('span', 'ri-chip ri-muted', 'AI contributions'));
    const issues = openIssues();
    if (recent === 0 && issues) {
      chips.push(el('span', 'ri-chip ri-danger', `inactive, ${issues} open issue${issues === '1' ? '' : 's'}`));
    }
    if (chips.length) rows.push(el('div', 'ri-tags', ...chips));

    return rows.filter(Boolean);
  };

  const render = (panel, content, cached = false) => {
    const heading = panel.querySelector('h2');
    heading.querySelector('.ri-cached')?.remove();
    if (cached) heading.append(el('span', 'ri-cached', 'cached'));
    panel.replaceChildren(heading, ...content);
  };

  // ── Page ────────────────────────────────────────────────

  // The sidebar's sections, on the code page of a repository. The About
  // section comes first; another copy of it, shown on narrow windows only,
  // sits outside the sidebar.
  const findSidebar = () => {
    const sections = document.querySelectorAll('[class*="PageLayout-Pane"] [class*="sidebarSection"]');
    const about = [...sections].find((section) => section.id !== PANEL_ID);
    return about ? { about, sections } : null;
  };

  const getRepo = () => {
    const [owner, name] = location.pathname.split('/').filter(Boolean);
    return owner && name ? `${owner}/${name}` : null;
  };

  const createPanel = ({ about, sections }, repo) => {
    // Copy the classes of GitHub's own sections, without hard-coding their generated names.
    const reference = [...sections].find((s) => s !== about && s.id !== PANEL_ID) ?? about;
    const panel = el('div', reference.className.replace(/\S*HideWhenNarrow\S*/, '').trim());
    panel.id = PANEL_ID;
    panel.dataset.repo = repo;
    const heading = el('h2', about.querySelector('h2')?.className ?? 'h4 mb-3', el('span', '', 'Insights'));
    heading.dataset.variant = 'small';
    panel.append(heading);
    return panel;
  };

  const currentPanel = (repo) => {
    const panel = document.getElementById(PANEL_ID);
    return panel?.dataset.repo === repo ? panel : null;
  };

  const show = async (repo) => {
    const entry = readCache(repo);
    const stale = !entry || Date.now() - entry.ts > FRESH_MS || isPartial(entry.data);
    render(currentPanel(repo), entry ? renderRows(entry.data) : [el('span', 'ri-label', 'Loading…')], stale && !!entry);
    if (!stale) return;

    // Render into whichever panel shows the repository by then: React may have replaced it.
    const renderLatest = (data, cached) => {
      const target = currentPanel(repo);
      if (target) render(target, renderRows(data), cached);
    };
    try {
      renderLatest(await load(repo, entry?.data, (data) => renderLatest(data, Boolean(entry))), false);
    } catch (error) {
      console.warn(LOG_PREFIX, repo, error);
      const target = currentPanel(repo);
      if (!target || entry) return;
      const message = el('span', 'ri-label', 'Unavailable: see the browser console');
      message.title = String(error?.message ?? error);
      render(target, [message]);
    }
  };

  const inject = () => {
    const sidebar = findSidebar();
    const repo = getRepo();
    if (!sidebar || !repo) return;

    const existing = document.getElementById(PANEL_ID);
    if (existing?.dataset.repo === repo && existing.parentElement === sidebar.about.parentElement) return;
    existing?.remove();

    if (!document.getElementById(`${PANEL_ID}-style`)) {
      const style = el('style', '', STYLE);
      style.id = `${PANEL_ID}-style`;
      document.head.append(style);
    }
    sidebar.about.after(createPanel(sidebar, repo));
    show(repo);
  };

  // GitHub navigates without full page loads and React re-renders the
  // sidebar, so watch the DOM and re-inject whenever the panel disappears.
  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      inject();
    });
  }).observe(document.body, { childList: true, subtree: true });

  inject();
})();
