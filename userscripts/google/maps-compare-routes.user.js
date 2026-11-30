// ==UserScript==
// @name         Google Maps — Compare routes
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.1
// @description  Open two Google Maps routes with the same starting point and travel mode, without an API key.
// @description:fr Ouvre deux itinéraires Google Maps avec le même point de départ et le même mode de transport, sans clé API.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/google/maps-compare-routes.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @updateURL    https://update.greasyfork.org/scripts/608318.meta.js
// @downloadURL  https://update.greasyfork.org/scripts/608318.user.js
// @match        https://www.google.com/maps
// @match        https://www.google.com/maps/*
// @match        https://www.google.fr/maps
// @match        https://www.google.fr/maps/*
// @run-at       document-idle
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }

  function directionsUrl(origin, destination, travelmode) {
    const url = new URL('https://www.google.com/maps/dir/');
    url.search = new URLSearchParams({ api: '1', origin, destination, travelmode });
    return url.href;
  }

  const style = element(
    'style',
    `
    #maps-compare-button, #maps-compare-dialog {
      font: 14px/1.4 system-ui, sans-serif;
      color-scheme: light dark;
      color: CanvasText;
      background: Canvas;
      border: 1px solid color-mix(in srgb, CanvasText 25%, Canvas);
      box-shadow: 0 2px 10px #0003;
    }
    #maps-compare-button {
      position: fixed;
      z-index: 1000;
      bottom: calc(32px + env(safe-area-inset-bottom));
      left: 50%;
      transform: translateX(-50%);
      border-radius: 20px;
      padding: 8px 16px;
      cursor: pointer;
    }
    #maps-compare-dialog {
      box-sizing: border-box;
      width: min(24rem, calc(100% - 24px));
      max-height: calc(100% - 24px);
      margin: auto;
      padding: 20px;
      border-radius: 16px;
    }
    #maps-compare-dialog::backdrop { background: #0005; }
    #maps-compare-dialog h2 { margin: 0 0 12px; font-size: 18px; }
    #maps-compare-dialog form, #maps-compare-dialog label { display: grid; gap: 4px; }
    #maps-compare-dialog form { gap: 12px; }
    #maps-compare-dialog input, #maps-compare-dialog select, #maps-compare-dialog button {
      font: inherit;
      padding: 6px 8px;
    }
    #maps-compare-dialog input, #maps-compare-dialog select { min-width: 0; }
    #maps-compare-dialog button { cursor: pointer; }
    #maps-compare-dialog footer { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
    #maps-compare-dialog p { margin: 0; }
    #maps-compare-dialog a + a { margin-inline-start: 12px; }
    `,
  );

  const opener = element('button', 'Compare routes');
  opener.id = 'maps-compare-button';
  opener.type = 'button';
  opener.setAttribute('aria-haspopup', 'dialog');

  const dialog = element('dialog');
  dialog.id = 'maps-compare-dialog';
  const title = element('h2', 'Compare routes');
  title.id = 'maps-compare-title';
  dialog.setAttribute('aria-labelledby', title.id);

  const form = element('form');

  function field(labelText, control) {
    const label = element('label');
    label.append(labelText, control);
    form.append(label);
  }

  function placeField(labelText) {
    const input = element('input');
    input.type = 'text';
    input.required = true;
    input.placeholder = 'Place, address, or coordinates';
    field(labelText, input);
    return input;
  }

  const origin = placeField('Starting point (A)');
  const destinationB = placeField('Destination B');
  const destinationC = placeField('Destination C');
  const mode = element('select');
  for (const [value, label] of [
    ['driving', 'Driving'],
    ['transit', 'Public transit'],
    ['walking', 'Walking'],
    ['bicycling', 'Cycling'],
  ]) {
    const option = element('option', label);
    option.value = value;
    mode.append(option);
  }
  field('Travel mode', mode);

  const fallback = element('div');
  fallback.hidden = true;
  const status = element('p', 'Your browser blocked the second tab. Open each route below.');
  status.setAttribute('role', 'status');
  const linkB = element('a', 'Open A → B');
  const linkC = element('a', 'Open A → C');
  for (const link of [linkB, linkC]) {
    link.target = '_blank';
    link.rel = 'noopener';
  }
  fallback.append(status, linkB, linkC);

  const close = element('button', 'Close');
  close.type = 'button';
  close.addEventListener('click', () => dialog.close());
  const submit = element('button', 'Open both routes');
  submit.type = 'submit';
  const footer = element('footer');
  footer.append(close, submit);
  form.append(fallback, footer);
  dialog.append(title, form);

  opener.addEventListener('click', () => dialog.showModal());
  form.addEventListener('input', () => {
    fallback.hidden = true;
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    for (const input of [origin, destinationB, destinationC]) input.value = input.value.trim();
    if (!form.reportValidity()) return;

    const routeB = directionsUrl(origin.value, destinationB.value, mode.value);
    const routeC = directionsUrl(origin.value, destinationC.value, mode.value);
    // TODO: Offer to open both routes side by side once userscript managers can create browser split views.
    // https://github.com/w3c/webextensions/issues/967
    // Open only one new tab per click. The current tab displays the first route.
    const secondTab = window.open('about:blank', '_blank');
    if (!secondTab) {
      linkB.href = routeB;
      linkC.href = routeC;
      fallback.hidden = false;
      linkB.focus();
      return;
    }
    secondTab.opener = null;
    secondTab.location.replace(routeC);
    window.location.assign(routeB);
  });

  document.head.append(style);
  document.body.append(opener, dialog);
})();
