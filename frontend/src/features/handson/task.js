// The hands-on task and the System design round on screen (F23): they use the coding panes (features/coding/coding.js), the same
// layout and the same editor. A hands-on task has a timer of its own (HANDS-03); a design round shows the problem,
// the steps of low-level design (SD-05) and the design notes box (SD-03) in place of the editor.
import * as C from '../../logic.js';
import {html, raw, cls} from '../../shared/util.js';
import {Live} from '../interview/live.js';
import {cdParas} from '../coding/coding.js';


/** The task on screen (HANDS-02): what to do, an example, and how long it may take. */
export function hoProblemHtml(L, now) {
  const t = now.problem;
  return html`<div class="cd-prob" tabindex="0" aria-label="The hands-on task">
    <div class="cd-meta">Hands-on task · from your notes</div>
    <h1 class="cd-title">${t.title}</h1>
    <div class="cd-stmt">${cdParas(t.statement).map(x => html`<p>${x}</p>`)}</div>
    ${(t.examples || []).slice(0, 1).map(e => html`<div class="cd-ex"><div class="cd-exh">Example</div>
      <div class="mono cd-pre">Input:\n${String(e.input || '').trimEnd()}\nOutput:\n${String(e.output || '').trimEnd()}</div></div>`)}
    <p class="small soft">About ${t.minutes} minutes. When the time is up, the interviewer stops you politely and ${t.runnable ? 'your code is checked as it is. You can Submit earlier.' : 'reads what you wrote as it is.'}</p>
    ${t.runnable ? '' : html`<p class="small soft">${t.language === 'text' ? 'This task cannot be run, such as a Linux command or a config file. It is only written in the editor. The interviewer reads it and asks about it.' : 'Run and Submit are off for this task. The interviewer reads your code and asks about it.'}</p>`}
  </div>`;
}

/** The line above the editor in a hands-on task: the topic, the task's own timer, the sandbox. */
export function hoBarHtml(L, now) {
  const st = L.runStatus, open = !!document.querySelector('.iv.show-tr'), c = Live.handsClock();
  const off = !now.problem.runnable || (st && !st.sandbox);
  return html`<div class="cd-barl"><strong>From my notes</strong><span class="soft"> · Topic ${now.index + 1} of ${L.iv.plan.topics.length}: ${now.topic.title} · Hands-on task</span></div>
    <div class="cd-barr"><span class="tchip task" data-r="task-clock" role="timer" aria-label="Time for this task">Task ${c ? c.text : ''}</span>
    <span class="${cls('pill soft-pill', {off})}" data-r="cd-sandbox">${!now.problem.runnable ? 'Written only' : !st ? 'Checking the sandbox…' : st.sandbox ? 'Sandbox on' : 'Sandbox off'}</span>
    <button type="button" class="btn ghost sm" data-act="tr-toggle" aria-pressed="${open}">${open ? 'Hide transcript' : 'Show transcript'}</button></div>`;
}

/** The design problem on screen with the steps of the round (SD-01, SD-05). */
export function sdProblemHtml(L) {
  const now = Live.designNow(), s = L.iv.settings, lld = C.isLld(s);
  if (!now) return html`<div class="cd-prob"><p class="soft">${L.iv.plan ? 'The design problem shows here when the interviewer gives it.' : 'The problem shows here when the interview starts.'}</p></div>`;
  const step = L.iv.state.designStep || 1, d = now.design;
  return html`<div class="cd-prob" tabindex="0" aria-label="The design problem">
    <div class="cd-meta">${lld ? 'Low-level design' : 'High-level design'}${L.iv.plan.topics.length > 1 ? ' · Problem ' + (L.iv.plan.topics.indexOf(now.topic) + 1) + ' of ' + L.iv.plan.topics.length : ''}</div>
    <h1 class="cd-title">${now.topic.title}</h1>
    <div class="cd-stmt">${cdParas(d.statement).map(x => html`<p>${x}</p>`)}</div>
    <p class="sd-kind">${lld ? 'Low-level design, because you have under 3 years of experience. High-level design (servers, scale) is usually asked of people with 3+ years.' : 'High-level design. The problem is a little incomplete on purpose: ask about the requirements and the scale.'}</p>
    ${lld ? html`<div class="sd-steps"><div class="cd-exh">How this round goes</div>
      <ol class="round" aria-label="Steps of the round">${C.LLD_STEPS.map((x, i) => html`<li class="${i + 1 < step ? 'done' : i + 1 === step ? 'now' : 'later'}" ${i + 1 === step ? raw('aria-current="step"') : ''}><span class="n">${i + 1 < step ? '✓' : String(i + 1)}</span><span class="lb">${x}</span></li>`)}</ol></div>` : ''}
  </div>`;
}

/** The line above the notes box in a design round. */
export function sdBarHtml(L) {
  const open = !!document.querySelector('.iv.show-tr');
  return html`<div class="cd-barl"><strong>System design round</strong><span class="soft"> · ${C.isLld(L.iv.settings) ? 'Low-level design' : 'High-level design'} · with ${(L.iv.plan && L.iv.plan.interviewer && L.iv.plan.interviewer.name) || 'the interviewer'}</span></div>
    <div class="cd-barr"><button type="button" class="btn ghost sm" data-act="tr-toggle" aria-pressed="${open}">${open ? 'Hide transcript' : 'Show transcript'}</button></div>`;
}
