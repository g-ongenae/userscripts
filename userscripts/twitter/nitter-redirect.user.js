// ==UserScript==
// @name         X / Twitter — Redirect to Nitter
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.0
// @description  Open public X and Twitter posts and profiles on a Nitter-compatible mirror.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/twitter/nitter-redirect.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @match        *://x.com/*
// @match        *://www.x.com/*
// @match        *://mobile.x.com/*
// @match        *://twitter.com/*
// @match        *://www.twitter.com/*
// @match        *://mobile.twitter.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const MIRROR = 'https://xitter.cf';
  const appRoutes = new Set([
    'account',
    'bookmarks',
    'compose',
    'explore',
    'home',
    'i',
    'intent',
    'login',
    'logout',
    'messages',
    'notifications',
    'oauth',
    'search',
    'settings',
    'signup',
  ]);

  const { pathname, search, hash } = location;
  const post = /^\/(?:[a-z0-9_]{1,15}|i\/web)\/status\/\d+(?:\/(?:photo|video)\/\d+)?\/?$/i;
  const profile = /^\/([a-z0-9_]{1,15})(\/media|\/with_replies)?\/?$/i.exec(pathname);
  if (!post.test(pathname) && (!profile || appRoutes.has(profile[1].toLowerCase()))) return;

  location.replace(MIRROR + pathname + search + hash);
})();
