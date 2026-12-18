// ==UserScript==
// @name         Google Calendar — Colored weekend days
// @namespace    https://github.com/g-ongenae/userscripts
// @author       swyter, g-ongenae
// @version      2.0.1
// @description  Shades Saturday and Sunday in the day, week, custom and month views of Google Calendar: the day columns, the all-day row and the day headers. Follows the light and dark themes and any first day of the week.
// @description:fr Colore le samedi et le dimanche dans les vues jour, semaine, personnalisée et mois de Google Agenda : colonnes des jours, ligne « toute la journée » et en-têtes. Suit les thèmes clair et sombre et le premier jour de la semaine choisi.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/google/calendar-weekend-colors.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @updateURL    https://update.greasyfork.org/scripts/611624.meta.js
// @downloadURL  https://update.greasyfork.org/scripts/611624.user.js
// @forked-from  https://greasyfork.org/scripts/7322
// @match        https://calendar.google.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  // ---------- Settings ----------
  // Days to shade, as Date#getDay() numbers: 0 is Sunday, 6 is Saturday
  const WEEKEND_DAYS = [0, 6];
  // How strong the shade is, as a share of the text color: it darkens the light theme and lightens the dark one
  const SHADE_PERCENT = 6;

  const WEEKEND = 'data-gcw-weekend';
  // Calendar marks each day column with a date key: (year - 1970) << 9 | month << 5 | day of the month
  const DATE_KEY = 'data-datekey';

  // ---------- Styles ----------
  const shade = `color-mix(in srgb, var(--gm3-sys-color-on-surface, #1f1f1f) ${SHADE_PERCENT}%, transparent)`;
  const style = document.createElement('style');
  style.textContent = `
    /* An image layer on top of the cell's own background, so today's highlight stays */
    [role="gridcell"][${WEEKEND}],
    li[${WEEKEND}],
    [role="columnheader"]:has([${WEEKEND}]) {
      background-image: linear-gradient(${shade}, ${shade}) !important;
    }
  `;
  (document.head || document.documentElement).appendChild(style);

  // ---------- Marking ----------
  const isWeekend = (key) => {
    const year = (key >> 9) + 1970;
    const month = (key >> 5) & 15;
    const day = key & 31;
    return WEEKEND_DAYS.includes(new Date(Date.UTC(year, month - 1, day)).getUTCDay());
  };

  const mark = () => {
    for (const element of document.querySelectorAll(`[${DATE_KEY}]`)) {
      const key = Number(element.getAttribute(DATE_KEY));
      // Calendar reuses elements when it moves to another week, so the mark is set and cleared every time
      element.toggleAttribute(WEEKEND, Number.isInteger(key) && key > 0 && isWeekend(key));
    }
  };

  let pending = 0;
  const schedule = () => {
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      mark();
    });
  };

  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [DATE_KEY],
  });
  schedule();
})();
