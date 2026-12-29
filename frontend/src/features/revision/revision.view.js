// The templates of revision.screen.js: functions that turn data into html`` and touch nothing else
// (no DOM, no network, no timers). The screen draws them and handles the clicks.
import {html, raw} from '../../shared/util.js';

export const BACK = raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"></path></svg>');

export const ticks = (n, total = 3) => html`<span class="st" role="img" aria-label="${n} of ${total} steps done">${[0, 1, 2].map(k => html`<i class="${k < n ? 'ok' : ''}">${k < n ? '✓' : ''}</i>`)}</span>`;

export const backLink = (to, text) => text === 'Home' ? html`<a class="fx-back" href="${to}">${BACK}${text}</a>` : html`<a class="rv-back" href="${to}">${text}</a>`;
