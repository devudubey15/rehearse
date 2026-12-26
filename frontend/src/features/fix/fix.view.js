// The templates of fix.screen.js: functions that turn data into html`` and touch nothing else
// (no DOM, no network, no timers). The screen draws them and handles the clicks.
import {html, raw, href} from '../../shared/util.js';

export const BACK_ICON = raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"></path></svg>');

export const topHtml = S => html`<div class="fx-top"><a class="fx-back" href="${href('reports', S.id)}">${BACK_ICON}Scorecard</a>
    <span class="fx-note">Your place is saved: it continues from there.</span></div>`;

export const headHtml = (S, title) => html`<div class="fx-head"><h1>${title}</h1><div class="fx-sub">${S.sub}</div></div>`;
