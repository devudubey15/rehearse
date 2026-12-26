// The templates of sql.js: functions that turn data into html`` and touch nothing else
// (no DOM, no network, no timers). The part draws them and handles the clicks.
import {html, cls} from '../../shared/util.js';

export const sqCell = v => v === null || v === undefined ? html`<td class="nul">NULL</td>` : html`<td>${v}</td>`;

/** One table of the problem: columns with types and keys, a few sample rows (SQL-02). */
export function sqSchemaHtml(t) {
  return html`<div class="sq-wrap"><table class="sq-t"><caption>${t.name}</caption><thead><tr>${(t.columns || []).map(c =>
    html`<th scope="col">${c.name}<span class="sq-kt">${[c.type, c.key === 'primary' ? 'PK' : c.key === 'foreign' ? 'FK' + (c.ref ? ' → ' + c.ref : '') : c.key ? String(c.key).toUpperCase() : ''].filter(Boolean).join(' · ')}</span></th>`)}</tr></thead>
    <tbody>${(t.rows || []).slice(0, 8).map(r => html`<tr>${r.map(sqCell)}</tr>`)}</tbody></table></div>`;
}

export function sqOffHtml(st) {
  return html`<div class="banner cd-off"><strong>Run and Submit are off.</strong>
    <span>${String(st.reason || 'Queries cannot run on this computer').replace(/\.?$/, '.')} The interviewer reads your query and asks about it.${st.install ? html` To run queries, install it with: <code>${st.install}</code>` : ''}</span></div>`;
}

/** A result table; cells that differ from the expected result are marked (SQL-04). */
export function sqResultTable(caption, t, bad) {
  if (!t) return html``;
  if (!t.columns.length) return html`<div class="sq-wrap"><table class="sq-t"><caption>${caption}</caption><tbody><tr><td>${t.updated != null ? t.updated + ' row' + (t.updated === 1 ? '' : 's') + ' changed' : 'No rows'}</td></tr></tbody></table></div>`;
  return html`<div class="sq-wrap"><table class="sq-t"><caption>${caption}</caption><thead><tr>${t.columns.map(c => html`<th scope="col">${c}</th>`)}</tr></thead>
    <tbody>${t.rows.length ? t.rows.map((r, i) => html`<tr>${r.map((v, j) => v === null ? html`<td class="${cls('nul', {bad: bad && bad[i] && bad[i].includes(j)})}">NULL</td>` : html`<td class="${cls('', {bad: bad && bad[i] && bad[i].includes(j)})}">${v}</td>`)}</tr>`)
      : html`<tr><td colspan="${t.columns.length}" class="nul">no rows</td></tr>`}</tbody></table>${t.truncated ? html`<div class="sq-note">Only the first ${t.rows.length} rows are shown.</div>` : ''}</div>`;
}
