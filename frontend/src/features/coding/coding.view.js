// The templates of coding.js: functions that turn data into html`` and touch nothing else
// (no DOM, no network, no timers). The part draws them and handles the clicks.
import {html} from '../../shared/util.js';

export function cdSandboxOffHtml(st) {
  return html`<div class="banner cd-off"><strong>Run and Submit are off.</strong>
    <span>${String(st.reason || 'Code cannot run on local system').replace(/\.?$/, '.')} The interviewer reads your code and asks about it.${st.install ? html` To run code, install it with: <code>${st.install}</code>` : ''}</span></div>`;
}

export function cdTestHtml(t, i) {
  const ok = t.status === 'pass';
  return html`<div class="cd-grid mono">
    <div><div class="cd-k">Input</div><pre>${t.input || '(empty)'}</pre></div>
    <div><div class="cd-k">Expected</div><pre>${t.expected}</pre></div>
    <div><div class="cd-k">Your output</div><pre class="${ok ? '' : 'bad'}">${t.error ? t.error + (t.line ? ' (line ' + t.line + ')' : '') : t.output || '(nothing printed)'}</pre></div>
    <div><div class="cd-k">Time</div><pre>${t.ms} ms</pre></div></div>`;
}

/** The measured complexity, always called an estimate (CODE-13). */
export function cdComplexityHtml(k) {
  if (!k) return html`<p class="small soft">The complexity was not measured for this submit.</p>`;
  if (k.error && !k.estimate) return html`<p class="small soft">Complexity: not measured (${k.error}).</p>`;
  return html`<div class="cd-cx"><span><strong>Measured: ${k.estimate || 'unknown'}</strong> <span class="soft">(an estimate: Java's warm-up and the local system's speed change the times)</span></span>
    ${(k.points || []).length ? html`<span class="small soft mono">${k.points.map(p => 'n = ' + p.n + ': ' + p.ms + ' ms').join(' · ')}</span>` : ''}</div>`;
}

/** The editor pane's skeleton (CODE-04): toolbar, line numbers, the text, the results. Painted once; the parts are repainted. */
export function cdEditorHtml() {
  return html`<div class="cd-tool"><span class="mono soft" data-r="cd-file">Main.java · Java 17</span><span class="sd-hint">Java-like outline · not run, no tests · saved with the interview</span>
      <span class="cd-toolr"><button type="button" class="btn ghost" data-act="cd-run" title="Run on the sample tests · Ctrl+Enter">Run</button><button type="button" class="btn" data-act="cd-submit" title="Run all the tests and measure the speed">Submit</button></span></div>
    <div class="cd-code"><pre class="cd-gut mono" aria-hidden="true">1</pre>
      <textarea class="cd-ta mono" id="cd-ta" spellcheck="false" autocomplete="off" autocapitalize="off" wrap="off" aria-label="Java code" aria-describedby="cd-keys"></textarea></div>
    <div class="sr-only" id="cd-keys">Tab indents. Press Escape, then Tab, to move out of the editor. Ctrl+Enter runs the code.</div>
    <div class="cd-res" data-r="cd-res" aria-live="polite"></div>
    <div class="sd-foot">The interviewer reads these notes on every turn and asks why: why this class, why inheritance and not composition, which pattern and why.</div>`;
}
