// The templates of interview.screen.js: functions that turn data into html`` and touch nothing else
// (no DOM, no network, no timers). The screen draws them and handles the clicks.
import * as C from '../../logic.js';
import {html, cls, raw} from '../../shared/util.js';
import {interviewerArt} from './interview-art.js';
import {cdEditorHtml} from '../coding/coding.view.js';

export const ivName = L => (L.iv.plan && L.iv.plan.interviewer && L.iv.plan.interviewer.name) || 'The interviewer';

export function ivStageHtml(L) {
  if (!L.iv.plan) return html`<span>Getting ready</span>`;
  const st = C.stageOf(L.iv.plan, L.iv.state);
  return html`<span>${st.label}</span>${st.dots.length ? html`<span class="dots" aria-hidden="true">${st.dots.map(d => html`<i class="${d}"></i>`)}</span>` : ''}${st.topic ? html`<span class="iv-topic">· ${st.topic}</span>` : ''}`;
}

/** The question area: the line being said, or the planning, waiting and failure states. */
export function ivQuestionHtml(L) {
  if (L.phase === 'planning') {
    return html`<div class="iv-wait"><span class="ring" aria-hidden="true"></span><span>${C.isNotes(L.iv.settings) ? 'Getting your notes ready…' : 'Planning the questions for this round…'} The timer starts with the first question.</span></div>`;
  }
  if (L.phase === 'failed' && L.fail) {
    const f = L.fail, w = C.waitLines(f.kind, f.err, f.name, Date.now());
    const left = f.kind === 'wait' ? Math.max(0, f.err.waitUntil - Date.now()) : 0;
    return html`<div class="iv-fail" role="alert">
      <div class="${cls('banner', {bad: w.bad})}"><strong>${w.title}</strong><span>${w.text}</span></div>
      ${f.kind === 'offline' ? html`<div class="row-c small soft"><span class="ring" aria-hidden="true"></span><span>Waiting for the internet…</span></div>` : ''}
      ${f.kind === 'wait' ? html`<div class="row-c small soft"><span class="ring" aria-hidden="true"></span><span data-r="next-try">Next try in ${C.mmss(left)}</span></div>` : ''}
      <div class="row-c">
        ${f.kind === 'wait' ? '' : f.kind === 'offline' ? html`<button type="button" class="btn ghost" data-act="retry">Try now</button>` : f.kind === 'setup' ? html`<a class="btn" href="#/settings/ai">Open AI settings</a><button type="button" class="btn ghost" data-act="retry">Try again</button>` : html`<button type="button" class="btn" data-act="retry">Try again</button>`}
        ${L.iv.plan ? html`<button type="button" class="btn ghost" data-act="end">${f.kind === 'wait' ? 'End interview, scorecard later' : 'End interview'}</button>` : html`<a class="btn ghost" href="#/prepare">Back to Prepare</a>`}
      </div>
      ${f.kind === 'long' ? html`<span class="small soft">After "End interview", the scorecard is built as soon as an AI is free.</span>` : ''}
    </div>`;
  }
  const text = L.phase === 'wait' ? '' : L.shown;
  return html`<div class="qtext" aria-live="polite">${text}${L.phase === 'stream' ? html`<span class="caret" aria-hidden="true"></span>` : ''}</div>`;
}

export function ivActsHtml(L) {
  if (L.phase === 'stream') return html`<button type="button" class="btn ghost" data-act="stop">Stop</button>`;
  if (L.phase === 'answer' || L.phase === 'break') {
    const ok = L.phase === 'answer', voiceOff = L.iv.settings.voiceOn === false;
    return html`<button type="button" class="btn ghost" data-act="repeat" ${ok && !voiceOff ? '' : 'disabled'} title="${voiceOff ? 'The voice is off: the question is on the screen' : 'Hear the last line again'}">Repeat</button>
      <button type="button" class="btn ghost" data-act="simpler" ${ok && !L.simpler ? '' : 'disabled'} title="Ask the same question in easier English">Say it simpler</button>`;
  }
  if (L.phase === 'done') return html`<button type="button" class="btn" data-act="finish">See your scorecard</button><button type="button" class="btn ghost" data-act="end-nocard">End without a scorecard</button>`;
  return html``;
}

/** One transcript line per turn, practice feedback after judged answers (INT-15, INT-17). */
export function ivLinesHtml(L) {
  const name = ivName(L), practice = L.iv.settings.practice, out = [];
  L.turns.forEach((t, i) => {
    const anim = i >= L.newSince ? 'ln-new' : '';
    if (t.fixed === 'break') out.push(html`<div class="${cls('ln-sys', anim)}">${t.text}</div>`);
    else if (t.who === 'ai') out.push(html`<div class="${cls('ln-ai', anim)}"><div class="who">${name}</div><div>${t.text}</div></div>`);
    else {
      out.push(html`<div class="${cls('ln-you', {code: t.isCode, skip: t.via === 'skip'}, anim)}"><div class="who">You · ${C.viaLabel(t)}</div><div>${t.via === 'skip' ? 'Skipped this question' : t.text}</div></div>`);
      const fb = practice ? C.practiceFeedback(t.judgement) : null;
      if (fb) out.push(html`<div class="${cls('ln-fb', anim)}"><b>${fb.title}</b><div>${fb.missed}</div><div><span class="k">English:</span> ${fb.english}</div>${fb.explain ? html`<div><span class="k">Explaining:</span> ${fb.explain}</div>` : ''}</div>`);
    }
  });
  if (L.phase === 'stream' || L.phase === 'wait') out.push(html`<div class="ln-ai ln-live"><div class="who">${name}</div><div data-r="live-line">${L.phase === 'wait' ? '…' : L.shown}</div></div>`);
  if (!out.length) out.push(html`<div class="ln-sys">The transcript starts with the first question.</div>`);
  return out;
}

export function ivStepHtml(x) {
  const mark = x.state === 'done' ? html`<span class="ivr-mk ok" aria-hidden="true">✓</span>` : x.state === 'doing' ? html`<span class="ring" aria-hidden="true"></span>`
    : x.state === 'failed' ? html`<span class="ivr-mk bad" aria-hidden="true">!</span>` : html`<span class="ivr-mk" aria-hidden="true">○</span>`;
  const label = x.state === 'doing' || x.state === 'failed' ? html`<strong>${x.text}</strong>` : html`<span>${x.text}${x.note ? html`<span class="soft"> · ${x.note}</span>` : ''}</span>`;
  return html`<li class="${cls('ivr-' + x.state)}">${mark}${label}${x.score != null ? html`<span class="ivr-score">${x.score}/10</span>` : ''}<span class="sr-only">${x.state === 'done' ? ' (done)' : x.state === 'doing' ? ' (in progress)' : x.state === 'failed' ? ' (not done)' : ' (waiting)'}</span></li>`;
}

/** The part that changes while it builds: the steps, a failure, the buttons. */
export function ivBuildHtml(L) {
  const r = L.rep;
  if (r && r.empty) {
    return html`<div class="banner"><strong>There is nothing to score.</strong><span>The interview ended before you answered a question, so it has no scorecard. Discard it, then start a new one from Prepare.</span></div>
      <div class="row-c"><button type="button" class="btn" data-act="discard">Discard the interview</button><a class="btn ghost" href="#/prepare">Go to Prepare</a></div>`;
  }
  if (!r) return html`<div class="row-c small soft"><span class="ring" aria-hidden="true"></span><span>Getting ready…</span></div>`;
  const steps = C.reportSteps(r.pieces, L.parts, r.doing, !!r.fail);
  if (r.doing === 'save' && !r.fail) steps.push({state: 'doing', text: 'Saving your scorecard'});
  const f = r.fail, w = f ? C.waitLines(f.kind, f.err, f.name, Date.now()) : null;
  const left = f && f.kind === 'wait' ? Math.max(0, f.err.waitUntil - Date.now()) : 0;
  return html`<ul class="ivr-steps" aria-live="polite">${steps.map(ivStepHtml)}</ul>
    ${f ? html`<div class="ivr-fail" role="alert">
      <div class="${cls('banner', {bad: w.bad})}"><strong>${f.kind === 'error' ? 'The scorecard is not finished.' : w.title}</strong><span>${f.kind === 'error' ? w.text.replace(/Your answers are saved\.$/, '') + 'Your answers and the parts already scored are saved, so Try again goes on from here.' : w.text.replace('The timer is stopped.', 'The parts already scored are kept.')}</span></div>
      ${f.kind === 'offline' ? html`<div class="row-c small soft"><span class="ring" aria-hidden="true"></span><span>Waiting for the internet…</span></div>` : ''}
      ${f.kind === 'wait' ? html`<div class="row-c small soft"><span class="ring" aria-hidden="true"></span><span data-r="next-try">Next try in ${C.mmss(left)}</span></div>` : ''}
      <div class="row-c">
        ${f.kind === 'setup' ? html`<a class="btn" href="#/settings/ai">Open AI settings</a>` : ''}
        ${f.kind === 'wait' ? '' : html`<button type="button" class="${cls('btn', {ghost: f.kind === 'setup' || f.kind === 'offline'})}" data-act="retry">${f.kind === 'offline' ? 'Try now' : 'Try again'}</button>`}
        <a class="btn ghost" href="#/home">Later: go to Home</a>
        <button type="button" class="btn text" data-act="discard">Discard the interview</button>
      </div>
      <span class="small soft">The interview waits here. Open Interview any time to finish its scorecard.</span>
    </div>` : ''}`;
}

export const SPK = raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4z"></path>');

export function ivVoiceHtml(L, rateOpen, voice) {
  const isOn = L.iv.settings.voiceOn !== false, rate = C.clampRate(L.iv.settings.rate), v = voice.current;
  const warn = isOn && voice.serviceWarn;   // VOICE-07: 75% of the month's free voice is used
  const tip = !voice.canSpeak ? 'This browser has no voice' : (isOn ? 'Interviewer voice is on' + (v && !voice.service ? ': ' + C.voiceLabel(v) : '') : 'Interviewer voice is off') + (warn ? '. ' + C.TTS_WARN_TEXT : '');
  return html`<button type="button" data-act="voice" aria-pressed="${isOn}" title="${tip}">${SPK}${isOn ? raw('<path d="M15.5 8.5a5 5 0 0 1 0 7"></path></svg>') : raw('<path d="M16 9l6 6M22 9l-6 6"></path></svg>')}${isOn ? 'Voice on' : 'Voice off'}${warn ? html`<span class="vw" aria-label="75% of the free voice used">75%</span>` : ''}</button>
    <span class="vr">${rateOpen
      ? html`<label for="rate" class="vl">Speed</label><input type="range" id="rate" aria-label="Voice speed" min="0.8" max="1.3" step="0.1" value="${rate}" ${isOn ? '' : 'disabled'}><span class="vv">${C.rateText(rate)}</span>`
      : html`<button type="button" data-act="rate-open" aria-expanded="false" aria-label="${'Voice speed ' + C.rateText(rate) + ', change it'}" ${isOn ? '' : 'disabled'}><span class="vl">Speed</span><span class="vv">${C.rateText(rate)}</span></button>`}</span>`;
}

export function ivOverlayHtml(L, activeMs) {
  if (L.phase !== 'break') return html``;
  return html`<div class="brk" role="dialog" aria-label="On a break"><div><strong>On a break</strong><span class="big" data-r="break-clock">${C.mmss(L.brk ? Date.now() - L.brk.at : 0)}</span>
    <span class="soft">The interview timer is stopped at ${C.mmss(activeMs)} and the mic is off. Take the time you need.</span>
    <button type="button" class="btn" data-act="back">Continue the interview</button></div></div>`;
}

export function ivReportHtml(L, activeMs) {
  const r = L.rep, figs = C.reportFigures(r && r.stats);
  const mins = C.reportMinutes(activeMs), name = ivName(L);
  return html`<div class="wrap ivr">
  <div class="stack ivr-head">
    <span class="kicker">Interview over · ${mins} min with ${name}</span>
    <h1>${r && r.empty ? 'No scorecard for this interview' : 'Building your scorecard'}</h1>
    ${r && r.empty ? '' : html`<p class="lead">Each part shows as soon as it is ready. Your answers are saved: if you leave or close the app, it goes on from here next time.</p>`}
  </div>
  <div class="ivr-grid">
    <section class="card ivr-card" aria-labelledby="ivr-h">
      <h2 id="ivr-h" class="sr-only">Scorecard progress</h2>
      ${r && r.empty ? '' : html`<div class="ivr-top" aria-hidden="true"><span class="sk ivr-sk-score"></span><div class="ivr-sk-lines"><span class="sk" style="width:60%"></span><span class="sk" style="width:40%"></span></div></div>
      <span class="tiny soft">Score, verdict, Top 3 and "Since last time" come last.</span>`}
      <div class="stack" data-r="build">${ivBuildHtml(L)}</div>
    </section>
    ${figs.length ? html`<section class="card ivr-figs" aria-labelledby="ivr-f"><h2 id="ivr-f">Your figures</h2><span class="small soft">Counted by the app, without AI.</span>
      <dl class="ivr-dl">${figs.map(x => html`<div><dt>${x.label}</dt><dd><b>${x.value}</b><span>${x.note}</span></dd></div>`)}</dl></section>` : ''}
  </div>
</div>`;
}

export function ivLayoutHtml(L) {
  const sd = C.isDesignRound(L.iv.settings);   // the design round: the problem at left, the design notes box at right (SD-03)
  const cd = C.isCodingRound(L.iv.settings) || sd;   // the coding round: the problem at left, the editor at right (CODE-01, CODE-04)
  // The coding panes are always in the page; CSS hides them outside a coding round or an SQL query problem (SQL-03),
  // and the screen switches the classes by itself when the interviewer gives the query problem.
  return html`<div class="${cls('iv', {'iv-cd': cd, 'iv-sd': sd})}">
  <div class="cd-bar" data-r="cd-bar"></div>
  <div class="${cd ? 'cd-main' : 'iv-main'}" data-r="main">
  <section class="iv-left" aria-label="Interview">
    <div class="cd-probwrap" data-r="cd-problem"></div>
    <div class="iv-plane">
      <div class="iv-art" data-r="art">${interviewerArt(L.iv.plan ? ivName(L) : '', L.iv.plan ? '' : 'noname')}
        <div class="iv-tl"><span class="pill" role="status"><span class="iv-dot" data-r="dot"></span><span data-r="status"></span></span></div>
        <div class="iv-tr"><span class="pill" data-r="clock"></span></div>
      </div>
      <div class="iv-q">
        <div class="iv-stage" data-r="stage"></div>
        <div data-r="q"></div>
        <div class="row-c" data-r="acts"></div>
        <div class="iv-focus" data-r="focus"></div>
      </div>
    </div>
    <div class="iv-ans">
      <div class="iv-signs" data-r="signs" aria-live="polite"></div>
      <div class="iv-ans-row">
        <button type="button" class="mic" data-act="mic" aria-pressed="false" aria-label="Answer with the mic" title="Mic · Ctrl+M">${raw('<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path></svg>')}</button>
        <label class="iv-ans-box"><span class="sr-only">Your answer</span><span class="ans-wrap"><textarea id="ans" class="ans" rows="2"></textarea><span class="ans-mirror" data-r="mirror" aria-hidden="true"></span></span></label>
        <button type="button" class="btn" data-act="send">Send</button>
      </div>
      <div class="iv-tools">
        <label class="iv-code" title="Enter gives a new line, Ctrl+Enter sends"><input type="checkbox" data-act="code">Code</label>
        <button type="button" class="btn text" data-act="skip">Skip</button>
        <button type="button" class="btn text" data-act="break">Take a break</button>
        <span class="vc" data-r="vc"></span>
        <span class="iv-gap"></span>
        <button type="button" class="btn iv-end" data-act="end">End interview</button>
      </div>
    </div>
    <div data-r="overlay"></div>
  </section>
  <section class="cd-ed" aria-label="Code editor">${cdEditorHtml()}</section>
  <aside class="iv-tr-side" aria-labelledby="tr-h">
    <div class="iv-tr-head"><h2 id="tr-h">Transcript</h2><span class="pill soft-pill" data-r="using" hidden></span></div>
    <div class="lines" id="lines" data-r="lines"></div>
  </aside>
  </div>
</div>`;
}
