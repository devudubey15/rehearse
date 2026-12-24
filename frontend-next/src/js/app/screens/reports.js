// Reports (board Scorecard, HIST-01..05, SCORE-07, SCORE-14, SCORE-15, SCORE-17, SCORE-18, SCORE-25): the list of past
// interviews at the left and one scorecard at the right. Top first: Since last time, score and verdict, Top 3, the
// Mistakes strip and the revision picks (today only); everything else is a closed section that opens on click.
// #/reports shows the newest scorecard; #/reports/<id> shows that one.
{
  const plural = C.plural;
  const aiName = id => { const n = AI.nameOf(id); return n || (id ? id.charAt(0).toUpperCase() + id.slice(1) : 'AI'); };

  const fixSteps = C.fixSteps;

  function scoreBox(score, cls) { return html`<span class="${cls}" title="Your score for this answer, out of 5">${score} / 5</span>`; }
  const pillCls = s => s <= 2 ? 'pill weak' : 'pill';
  const chips = (names, flags, prefix, okWord, noWord) => names.map((n, i) => html`<li class="${flags[i] ? '' : 'no'}"><span aria-hidden="true">${flags[i] ? '✓' : '✕'}</span><span class="vh">${flags[i] ? okWord : noWord}</span>${n}</li>`);

  /** SCORE-27: ① the user's own words, ② the right answer, ③ where they went wrong. */
  function qThree(S, q) {
    const said = C.answerText(S.sc, q).trim();
    const wrong = Array.isArray(q.wrong) ? q.wrong : [];
    const missed = Array.isArray(q.missed) ? q.missed : [];
    const old = !Array.isArray(q.wrong); // scorecards before 2026-12-23 kept wrong and missed points together
    return html`<div class="qa3">
    <div class="qa"><div class="sub"><span class="qa-n">1</span>Your answer</div>
      ${said ? html`<blockquote class="qa-you">${said}</blockquote>` : html`<div class="scr-p soft">You skipped this question.</div>`}</div>
    <div class="qa"><div class="sub"><span class="qa-n">2</span>The right answer</div>
      <div class="scr-p">${q.better || 'Not given for this question.'}</div></div>
    <div class="qa"><div class="sub"><span class="qa-n">3</span>Where you went wrong · ${q.score} / 5</div>
      ${wrong.length || missed.length ? html`<ul class="qa-w">
        ${wrong.map(w => html`<li class="bad"><span class="mk" aria-hidden="true">✕</span><span><span class="said">You said: “${w.said}”</span><span class="right">Right: ${w.right}</span></span></li>`)}
        ${missed.map(m => html`<li><span class="mk" aria-hidden="true">–</span><span>${old ? 'Missed or wrong: ' : 'You did not say: '}${m}</span></li>`)}
      </ul>` : html`<div class="scr-p">Nothing wrong. ${q.score >= 4 ? '' : 'The score is about how complete the answer was.'}</div>`}</div>
  </div>`;
  }
  /** The folded line under the three parts: what opens on a click. */
  function moreLabel(q, eng) {
    const bits = [];
    if (q.explain) bits.push('How you explained it · ' + q.explain.score + ' / 5');
    if (q.star) bits.push('Your story');
    if (eng) bits.push('Your English' + (eng.length ? ' (' + eng.length + ')' : ''));
    return bits.length ? bits.join(' · ') : 'More';
  }

  function questionRow(S, q) {
    const open = !!S.qOpen[q.n], ex = q.explain, hr = S.hr;
    const rc = q.rechecked, busy = S.rc[q.n] === 'checking';
    const checks = ex && ex.checks ? ex.checks : null;
    const star = q.star;
    const inRev = S.revIds.has(S.sc.id + '-q' + q.n);
    const eng = C.answerEnglish(q);
    const more = !!S.qMore[q.n];
    return html`<div class="${open ? 'qrow open' : 'qrow'}">
  <button type="button" class="qbtn" aria-expanded="${open ? 'true' : 'false'}" data-act="q" data-n="${q.n}">
    <span class="qn">${q.n + 1}</span><span>${q.q}${hr && q.kind && q.kind !== 'question' ? html`<small class="qk">${q.kind}</small>` : ''}</span>
    <span class="qs">${ex && ex.score != null ? html`<small>explained ${ex.score} / 5</small>` : ''}${scoreBox(q.score, pillCls(q.score))}</span>
  </button>
  ${open ? html`<div class="qd">
    ${qThree(S, q)}
    <button type="button" class="qmore" aria-expanded="${more ? 'true' : 'false'}" data-act="qmore" data-n="${q.n}"><span>${moreLabel(q, eng)}</span><span class="chv" aria-hidden="true">›</span></button>
    ${more ? html`<div class="qmore-b">
    ${ex ? html`<div class="scr-sec2">
      <div class="scr-row"><div class="sub nomar">How you explained it${ex.seconds ? ' · ' + ex.seconds + ' s' : ''}</div><span class="scr-b">${ex.score} / 5</span></div>
      ${ex.note ? html`<div class="scr-p">${ex.note}</div>` : ''}
      ${checks ? html`<ul class="checks" aria-label="Explanation checks">${chips(Object.values(C.CHECK_LABEL), Object.keys(C.CHECK_LABEL).map(k => checks[k] !== false), '', 'Done:', 'Missing:')}</ul>` : ''}
      ${ex.fix ? html`<div class="scr-p"><strong>Fix:</strong> ${ex.fix}</div>` : ''}</div>` : ''}
    ${star ? html`<div class="scr-sec2"><div class="sub">STAR: the parts of your story</div>
      <ul class="checks" aria-label="Story parts">${chips(Object.values(C.STAR_LABEL), Object.keys(C.STAR_LABEL).map(k => !!star[k]), '', 'Told:', 'Missing:')}</ul>
      <ul class="checks" aria-label="How the story was told">${chips(Object.values(C.TOLD_LABEL), Object.keys(C.TOLD_LABEL).map(k => !!star[k]), '', 'Done:', 'Missing:')}
        ${star.ownPart ? html`<li class="${star.ownPart === 'clear' ? '' : 'no'}"><span aria-hidden="true">${star.ownPart === 'clear' ? '✓' : '✕'}</span><span class="vh">${star.ownPart === 'clear' ? 'Done:' : 'Missing:'}</span>Your own part</li>` : ''}</ul></div>` : ''}
    ${eng ? html`<div class="scr-sec2"><div class="sub nomar">Your English in this answer</div>
      ${eng.length ? html`<ol class="elist2">${eng.map(c => html`<li><span class="said">You said: “${c.said}”</span><span class="bet">${c.better}</span>${c.why ? html`<span class="why">${c.why}</span>` : ''}</li>`)}</ol>`
        : html`<div class="scr-p soft">No English mistakes found in this answer.</div>`}</div>` : ''}
    </div>` : ''}
    ${rc ? html`<div class="rc" role="status">Rechecked with the best AI: ${rc.reason} ${rc.score === rc.from ? 'Still ' + rc.score + ' / 5.' : 'Score ' + rc.from + ' → ' + rc.score + ' / 5.'}</div>` : ''}
    ${busy ? html`<div class="rc" role="status">Rechecking with the best AI…</div>` : ''}
    <div class="scr-row left">
      <button type="button" class="btn ghost" data-act="recheck" data-n="${q.n}" ${rc || busy ? 'disabled' : ''}>${busy ? 'Rechecking…' : rc ? 'Rechecked' : 'Recheck'}</button>
      ${q.revise ? html`<span class="scr-s">${q.revise}</span>` : ''}
      ${inRev ? html`<span class="tagx">In your revision list</span>` : ''}
    </div>
  </div>` : ''}
</div>`;
  }

  /** One closed section. o.intro: the first line (what it shows); o.next: the last line (what to do next). */
  function sectionHtml(S, key, title, summary, body, o = {}) {
    const open = !!S.open[key];
    return html`<section class="sec"><h2 id="sec-${key}"><button type="button" class="sech" aria-expanded="${open ? 'true' : 'false'}" data-act="sec" data-k="${key}">${title}<span class="${o.bad ? 'sm bad' : 'sm'}">${summary}<span class="chv" aria-hidden="true">›</span></span></button></h2>
  ${open ? html`<div class="secb">${o.intro ? html`<p class="scr-intro">${o.intro}</p>` : ''}${body}${o.next ? html`<p class="scr-next"><strong>What to do next:</strong> ${o.next}</p>` : ''}</div>` : ''}</section>`;
  }

  function questionsBody(S) {
    const qs = C.questionsOfScorecard(S.sc), weak = qs.filter(q => q.score <= 2);
    const shown = S.weakOnly ? weak : qs;
    return html`<div class="qf" role="group" aria-label="Show">
      <button type="button" aria-pressed="${S.weakOnly ? 'false' : 'true'}" data-act="qf" data-v="all">All · ${qs.length}</button>
      <button type="button" aria-pressed="${S.weakOnly ? 'true' : 'false'}" data-act="qf" data-v="weak">Weak · ${weak.length}</button></div>
    <div class="scr-list">${shown.length ? shown.map(q => questionRow(S, q)) : html`<div class="scr-p soft">No weak answers in this interview.</div>`}</div>
    <div class="scr-s">Recheck asks the best AI to judge one answer again, if you think the score is wrong.</div>`;
  }

  const sampleQ = x => x.qs.length ? x.qs.map(q => 'Q' + (q.n + 1) + ' ' + C.str(q.q, 400)).join(' · ') : 'Question not recorded';
  function sampleHtml(x) {
    return html`<li><span class="said">You said: “${x.said}”${x.count > 1 ? html` <b>· ${x.count} times</b>` : ''}</span><span class="bet">${x.better}</span>${x.why ? html`<span class="why">${x.why}</span>` : ''}
      <span class="${x.qs.length ? 'eq' : 'eq none'}">${sampleQ(x)}</span></li>`;
  }
  function patternBox(S, g, isNew) {
    const all = S.allCorr ? g.samples : g.samples.slice(0, 3);
    return html`<div class="epat"><div class="scr-row start"><span class="grow1"><strong class="scr-big">${g.label}</strong><small class="prule">${g.rule}</small></span>
      <span class="${isNew ? 'tagx soft' : 'tagx'}">${isNew ? C.samplesText(g) : plural(g.count, 'time') + ' in this interview'}</span></div>
      ${g.text ? html`<div class="scr-s2">${g.text}</div>` : ''}
      <ol class="elist2">${all.map(sampleHtml)}</ol>
      ${g.samples.length > all.length ? html`<button type="button" class="lnk2" data-act="allcorr" aria-expanded="false">Show all ${g.samples.length}</button>` : ''}</div>`;
  }
  function englishBody(S) {
    const v = S.engView, others = S.allCorr ? v.others : v.others.slice(0, 5);
    return html`
    ${v.yours.length ? html`<div class="box"><div class="scr-row"><span class="sub nomar">Your patterns</span><span class="scr-s">Mistakes with 5 or more samples</span></div>
      ${v.yours.map(g => patternBox(S, g, false))}</div>` : ''}
    ${v.fresh.length ? html`<div class="box"><div class="scr-row"><span class="sub nomar">New this time</span><span class="scr-s">Not patterns yet: a mistake becomes a pattern at 5 samples</span></div>
      ${v.fresh.map(g => patternBox(S, g, true))}</div>` : ''}
    ${v.others.length ? html`<div class="box"><div class="scr-row"><span class="sub nomar">Other corrections</span><span class="scr-s">Not one of the usual patterns</span></div>
      <ol class="elist2">${others.map(sampleHtml)}</ol>
      ${v.others.length > 5 ? html`<button type="button" class="lnk2" data-act="allcorr" aria-expanded="${S.allCorr ? 'true' : 'false'}">${S.allCorr ? 'Show fewer' : 'Show all ' + v.others.length}</button>` : ''}</div>` : ''}
    ${!v.count && !v.yours.length && !v.fresh.length ? html`<div class="scr-p soft">No English mistakes found in this interview.</div>` : ''}
    ${v.old && v.count ? html`<div class="scr-s">This scorecard is from before mistakes were kept per question, so their questions are not recorded.</div>` : ''}
    ${v.hindi.length ? html`<div class="box"><span class="sub nomar">Said in Hindi · in English</span>${v.hindi.map(h => html`<div class="scr-hi"><span class="scr-s">You said: “${h.said}”</span><span class="scr-big">${h.english}</span></div>`)}<div class="scr-s">This is not a mistake: it shows how to say it in English.</div></div>` : ''}`;
  }

  function explainBody(S) {
    const e = S.sc.evaluation, comm = e.communication || {}, groups = C.explainGroups(S.sc);
    const told = C.questionsOfScorecard(S.sc).filter(q => q.explain && q.explain.better && q.explain.better.parts && q.explain.better.parts.length);
    const t = told.length ? told[S.told % told.length] : null;
    return html`
    ${comm.notes ? html`<div class="scr-p soft">${comm.notes}</div>` : ''}
    ${groups.length ? html`<ol class="habits">${groups.slice(0, 5).map(g => html`<li>
      <div class="scr-row start"><strong class="scr-big grow1">${g.text}</strong><span class="scr-s">${g.qs.length} of ${C.questionsOfScorecard(S.sc).filter(q => q.explain).length} answers</span></div>
      ${g.tip ? html`<div>${g.tip}</div>` : ''}${g.phrase ? html`<span class="phrase">Try: “${g.phrase}”</span>` : ''}</li>`)}</ol>`
      : html`<div class="scr-p soft">Every answer was explained well: no problem came up.</div>`}
    ${t ? html`<div class="scr-row start"><div class="sub nomar">Explain it better · ${S.told % told.length + 1} of ${told.length}</div><span class="scr-s">Your own facts, told in a better order. Nothing new added.</span></div>
      <div class="told-box"><div class="scr-row start"><div class="scr-big grow1">Q${t.n + 1} ${t.q}</div><span class="scr-s">explained ${t.explain.score} / 5</span></div>
        <ol class="told" aria-label="Your answer, told better">${t.explain.better.parts.map(p => html`<li><span class="lab">${p.label}</span><span>${p.text}</span></li>`)}</ol>
        ${t.explain.better.changes && t.explain.better.changes.length ? html`<div class="scr-p small"><div class="sub">What changed</div>${t.explain.better.changes.join(' · ')}</div>` : ''}
        <div class="scr-row left">${told.length > 1 ? html`<button type="button" class="btn ghost" data-act="told">Next: question ${(S.told + 1) % told.length + 1} of ${told.length}</button>` : ''}
          <a class="scr-a" href="${href('fix', S.sc.id, 'explain')}">Explain them again</a></div></div>` : ''}`;
  }

  function handsBody(S) {
    const list = S.sc.evaluation.handsOn || [];
    if (!list.length) return html`<div class="scr-p soft">No hands-on task in this interview.</div>`;
    return list.map((h, i) => html`<div class="box"><div class="scr-row"><strong class="scr-big">${h.task || h.topic || 'Task'}</strong>
      <span class="scr-s">${[h.score != null ? h.score + ' / 10' : '', h.minutes && h.minutes.taken != null ? h.minutes.taken + ' of ' + h.minutes.given + ' min' : ''].filter(Boolean).join(' · ')}</span></div>
      ${h.tests ? html`<div class="scr-p"><div class="sub">Tests</div>${h.tests.sample[0]} of ${h.tests.sample[1]} sample tests passed${h.tests.hidden ? '; ' + h.tests.hidden[0] + ' of ' + h.tests.hidden[1] + ' hidden tests passed' : '; Submit was not pressed, so the hidden tests did not run'}.</div>` : html`<div class="scr-p soft">This task could not be run, so the interviewer read it.</div>`}
      ${h.correct != null ? html`<div class="scr-p"><div class="sub">Is it right</div>${h.correct ? 'Yes, it does what the task asks.' : 'No, not yet.'}</div>` : ''}
      ${h.clean ? html`<div class="scr-p"><div class="sub">How clean it is</div>${h.clean}</div>` : ''}
      ${h.missed && h.missed.length ? html`<div class="scr-p"><div class="sub">To fix</div>${[].concat(h.missed).join('; ')}</div>` : ''}
      ${h.answers ? html`<div class="scr-p"><div class="sub">Your answers to the interviewer</div>${h.answers}</div>` : ''}
      ${h.code ? html`<div class="scr-p"><div class="sub">What you wrote</div><pre class="code">${h.code}</pre></div>` : ''}
      ${h.reference && h.reference.code ? html`<button type="button" class="lnk2" data-act="code" data-i="${i}" aria-expanded="${S.code[i] ? 'true' : 'false'}">${S.code[i] ? 'Hide the reference solution' : 'Show the reference solution'}</button>
        ${S.code[i] ? html`<pre class="code">${h.reference.code}</pre>${h.reference.explanation ? html`<p>${h.reference.explanation}</p>` : ''}` : ''}` : ''}</div>`);
  }

  /** The System design account, part by part, with an outline of a good design (SCORE-12). */
  function designBody(S) {
    const d = S.sc.evaluation.design;
    if (!d) return html`<div class="scr-p soft">No design problem in this interview.</div>`;
    return html`<div class="box">${(d.parts || []).map(p => html`<div class="scr-p"><div class="scr-row"><strong>${p.name}</strong>${p.score != null ? html`<span class="scr-s">${p.score} / 5</span>` : ''}</div>${p.note || ''}</div>`)}
      ${d.outline ? html`<div class="scr-p"><div class="sub">An outline of a good design</div><pre class="code">${d.outline}</pre></div>` : ''}</div>`;
  }

  function sqlBody(S) {
    const list = S.sc.evaluation.sql || [];
    return list.map((q, i) => {
      const r = q.results || {}, h = r.hidden, ok = h ? h[0] === h[1] && r.sample[0] === r.sample[1] : r.sample[0] === r.sample[1];
      return html`<div class="box"><div class="scr-row"><strong class="scr-big">${q.title || q.problem}</strong>
        <span class="scr-s">${[q.difficulty, q.minutes && q.minutes.taken != null ? q.minutes.taken + (q.minutes.expected ? ' of about ' + q.minutes.expected : '') + ' min' : ''].filter(Boolean).join(' · ')}</span></div>
        <div class="scr-p"><div class="sub">Result</div>${r.sample[0] === r.sample[1] ? 'Right on the sample data' : 'Wrong on the sample data'}${h ? '; ' + h[0] + ' of ' + h[1] + ' hidden data sets passed' : '; Submit was not pressed, so the hidden data was not checked'}.
          ${(q.failedOn || []).length ? html` <strong>Failed on:</strong> ${q.failedOn.map(C.coverLabel).join(', ')}.` : ok && h ? ' No case failed.' : ''}</div>
        ${q.approach ? html`<div class="scr-p"><div class="sub">Approach</div>${q.approach}</div>` : ''}
        ${q.clean ? html`<div class="scr-p"><div class="sub">How clean the query is</div>${q.clean}</div>` : ''}
        ${q.answers ? html`<div class="scr-p"><div class="sub">Your answers to the interviewer</div>${q.answers}</div>` : ''}
        ${q.query ? html`<div class="scr-p"><div class="sub">Your query</div><pre class="code">${q.query}</pre></div>` : ''}
        ${q.reference && q.reference.query ? html`<button type="button" class="lnk2" data-act="code" data-i="${100 + i}" aria-expanded="${S.code[100 + i] ? 'true' : 'false'}">${S.code[100 + i] ? 'Hide the right query' : 'Show the right query'}</button>
          ${S.code[100 + i] ? html`<div class="scr-p"><div class="sub">The right query</div><pre class="code">${q.reference.query}</pre>${q.reference.explanation ? html`<p>${q.reference.explanation}</p>` : ''}
            ${q.reference.other ? html`<div class="sub">One other way</div><pre class="code">${q.reference.other}</pre>` : ''}</div>` : ''}` : ''}
        ${q.practiceLink ? html`<div class="scr-s">Practise more: ${q.practiceLink}</div>` : ''}</div>`;
    });
  }

  function notesBody(S) {
    const qs = C.questionsOfScorecard(S.sc).filter(q => q.notesIssue);
    if (!qs.length) return html`<div class="scr-p soft">No mistakes found in your notes in this interview.</div>`;
    return html`${qs.map(q => {
      const n = q.notesIssue, issue = S.issues.find(i => i.correct === n.correct) || null, st = issue ? issue.status : 'open';
      return html`<div class="box"><div class="scr-row"><strong class="scr-big">${n.section || q.revise || 'Your notes'}</strong>
        <span class="scr-s">${st === 'fixed' ? 'Fixed' : st === 'notes_right' ? 'Not a mistake' : n.sure ? 'Possible mistake' : 'Your notes may be outdated here'}${n.since ? ' · since ' + n.since : ''}</span></div>
        <div class="g2"><div><div class="sub">Your notes say</div>${n.notesSay}</div><div><div class="sub">The correct point</div>${n.correct}</div></div>
        ${issue && st === 'open' ? html`<div class="scr-row left"><button type="button" class="btn ghost" data-act="issue" data-id="${issue.noteId}:${issue.id}" data-v="fixed">I fixed my notes</button>
          <button type="button" class="btn ghost" data-act="issue" data-id="${issue.noteId}:${issue.id}" data-v="notes_right">Not a mistake</button></div>` : ''}
        ${issue && st !== 'open' ? html`<div class="scr-row left"><span class="scr-s">${st === 'fixed' ? 'Marked as fixed in your notes.' : 'Marked as not a mistake. It will not be shown again.'}</span>
          <button type="button" class="btn ghost sm" data-act="issue" data-id="${issue.noteId}:${issue.id}" data-v="open">Undo</button></div>` : ''}
        <div class="scr-s">Answers are judged by what is correct, not by your notes. The notes are the base, not the truth.</div></div>`;
    })}`;
  }

  function flagsBody(S) {
    const f = S.sc.evaluation.redFlags || [];
    return html`<div class="scr-p soft">What a real panel would hold against you, and what to say instead.</div>
    ${f.length ? f.map(r => html`<div class="flag"><div class="scr-row"><strong>${C.RED_FLAG_LABEL[r.kind] || r.kind}</strong>${r.question != null ? html`<span class="tagx">Question ${r.question + 1}</span>` : ''}</div>
      <div><span class="scr-s">You said:</span> “${r.said}”</div>${r.instead ? html`<div><span class="scr-s">Say instead:</span> ${r.instead}</div>` : ''}</div>`)
      : html`<div class="scr-p">No red flags in this interview.</div>`}`;
  }

  function compBody(S) {
    const e = S.sc.evaluation, list = e.competencies || [], man = e.managerial;
    const word = {shown: 'Shown', weak: 'Weak', not_asked: 'Not asked'};
    return html`<div class="scr-p soft">What the panel was really checking. A competency without a good story links to My stories.</div>
    <ul class="comp">${list.map(c => html`<li class="${c.state === 'shown' ? 'shown' : c.state === 'weak' ? 'weak' : 'off'}"><span>${C.COMPETENCY_LABEL[c.id] || c.id}${c.state === 'weak' ? html` <a href="#/stories" class="scr-a sm">Practise your story</a>` : ''}</span>
      <span class="state" ${c.state === 'weak' ? raw('style="color:var(--bad)"') : ''}>${word[c.state] || c.state}</span></li>`)}</ul>
    ${man && (man.reasons || man.numbers) ? html`<div class="box soft-box"><div><strong>Managerial:</strong> ${[man.reasons, man.numbers].filter(Boolean).join(' ')}</div></div>` : ''}
    <div><a class="btn ghost" href="#/stories">Open My stories</a></div>`;
  }

  function yourQuestionsBody(S) {
    const t = S.sc.evaluation.yourQuestions;
    return html`<div class="box"><div class="scr-p">${typeof t === 'string' ? t : (t && t.note) || ''}</div></div>`;
  }

  function aiBody(S) {
    const list = S.sc.ai || [], total = list.reduce((x, a) => x + (a.calls || 0), 0);
    return html`<div>${list.length ? list.map(a => html`<div class="use-row"><strong>${aiName(a.provider)}</strong><span class="soft">${plural(a.calls || 0, 'call')}</span>${a.model ? html`<small>${a.model}</small>` : ''}</div>`) : html`<div class="scr-p soft">No AI call was recorded.</div>`}</div>
    <div class="scr-s">${plural(total, 'AI call')} for this interview and its scorecard.</div>`;
  }

  function picksHtml(S) {
    const picks = S.picks, todo = picks.filter(p => !p.inList), done = picks.filter(p => p.inList);
    const chosen = todo.filter(p => S.pick[p.n]);
    return html`<section aria-labelledby="pw" class="box scr-pk"><div class="scr-row start"><h2 id="pw">New topics for revision list</h2>
      <span class="scr-s2">Weak answers from this interview. Score 2 or less is added for you; score 3 is your choice.</span></div>
    ${todo.length ? html`<ul class="pk">${todo.map(p => html`<li><label class="pkrow"><input type="checkbox" data-act="pick" data-n="${p.n}" ${S.pick[p.n] ? 'checked' : ''}>
      <span><strong>${p.text}</strong><small>${p.topic}</small></span>
      <span class="pks">${p.recommended ? html`<span class="tagx">Recommended</span>` : html`<span class="tagx">Your choice</span>`}<span class="${pillCls(p.score)}" title="Your score for this answer, out of 5">${p.score} / 5</span></span></label></li>`)}</ul>` : ''}
    ${done.length ? html`<div class="pkd"><button type="button" class="pkd-b" data-act="done" aria-expanded="${S.doneOpen ? 'true' : 'false'}"><span class="pkm" aria-hidden="true">✓</span>
      <span>${todo.length ? done.length + ' already in your revision list' : done.length === 1 ? 'This weak topic is already in your revision list' : 'All ' + done.length + ' weak topics are already in your revision list'}</span><span class="chv" aria-hidden="true">›</span></button>
      ${S.doneOpen ? html`<ul class="pk">${done.map(p => html`<li><div class="pkrow done"><span class="pkm" aria-hidden="true">✓</span><span><strong>${p.text}</strong><small>${p.topic}</small></span>
        <span class="pks"><span class="tagx">In your list</span><span class="${pillCls(p.score)}">${p.score} / 5</span></span></div></li>`)}</ul>` : ''}</div>` : ''}
    ${!picks.length ? html`<div class="scr-p soft">No weak topics in this interview.</div>` : ''}
    ${todo.length || S.pkMsg ? html`<div class="scr-row left">${todo.length ? html`<button type="button" class="btn pkact" data-act="addpicks" ${chosen.length && !S.pkBusy ? '' : 'disabled'}>${chosen.length ? 'Add ' + plural(chosen.length, 'topic') + ' to revision list' : 'Pick a topic to add'}</button>` : ''}
      ${S.pkMsg ? html`<span class="scr-s2" role="status">${S.pkMsg}</span>` : ''}</div>` : ''}
  </section>`;
  }

  function mainHtml(S) {
    const sc = S.sc, e = sc.evaluation, hr = S.hr, today = C.isToday(sc, Date.now());
    const qs = C.questionsOfScorecard(sc), weak = qs.filter(q => q.score <= 2).length;
    const chips2 = C.sinceChips(sc), areas = C.areasOf(sc);
    const [d1, d2] = fixSteps(S.fix);
    const flags = (e.redFlags || []).length, comp = e.competencies || [];
    const cShown = comp.filter(c => c.state === 'shown').length, cWeak = comp.filter(c => c.state === 'weak').length, cNo = comp.length - cShown - cWeak;
    const handsList = e.handsOn || [], showHands = !hr && ((sc.settings || {}).handsOn || handsList.length);
    const notesList = qs.filter(q => q.notesIssue), notesRound = (sc.settings || {}).type === 'notes';
    const sections = [];
    sections.push(sectionHtml(S, 'qs', 'Questions', C.questionsLine(sc), questionsBody(S), {
      intro: 'Every question you were asked: what you said, how correct it was, how you explained it, your English in that answer, and a better way to say it.',
      next: weak ? 'open the weak answers first and say the better answer aloud once. Weak answers come back in your revision list.' : 'nothing urgent here. Keep your answers this clear.'}));
    if (hr) {
      sections.push(sectionHtml(S, 'flags', 'Red flags', flags ? flags + ' found' : 'None found', flagsBody(S), {bad: flags > 0,
        next: flags ? 'use the “Say instead” lines in your next HR answers, and in My stories.' : ''}));
      if (comp.length) sections.push(sectionHtml(S, 'comp', 'Competencies', cShown + ' shown · ' + cWeak + ' weak · ' + cNo + ' not asked', compBody(S)));
    }
    const groups = C.explainGroups(sc);
    sections.push(sectionHtml(S, 'ex', 'How you explain', C.explainLine(sc), explainBody(S), {
      intro: 'How clearly you told your answers, summed up by question: the answer first, in order, an example, the right length, a close, and on the question.',
      next: groups.length ? (today ? 'in “Mistakes from this interview”, explain the weakest answers again. ' : 'in Explain better on Home, practise explaining with the fix. ') + 'Start your next answers with: “' + (groups[0].phrase || 'The short answer is…') + '”' : ''}));
    sections.push(sectionHtml(S, 'eng', 'English mistakes', C.englishLine(sc, S.engView), englishBody(S), {
      intro: 'The English mistakes in your answers, grouped by the kind of mistake. Each one names the question it came from.',
      next: S.engView.count || S.engView.yours.length || S.engView.fresh.length
        ? html`read each better sentence aloud once. Your patterns come back in today's focus and explain practice. <button type="button" class="lnk2 inl" data-act="patterns">All your patterns</button>`
        : html`keep explaining in full sentences. <button type="button" class="lnk2 inl" data-act="patterns">All your patterns</button>`}));
    const sqlList = e.sql || [];
    if (sqlList.length) sections.push(sectionHtml(S, 'sql', 'SQL query', sqlList.length === 1 ? str1(sqlList[0].title || sqlList[0].problem) + ((sqlList[0].results || {}).hidden ? ' · ' + sqlList[0].results.hidden.join(' of ') + ' hidden passed' : '') : plural(sqlList.length, 'query problem'), sqlBody(S)));
    if (e.design) sections.push(sectionHtml(S, 'design', 'System design', (e.design.kind === 'lld' ? 'Low-level design' : 'High-level design') + ' · ' + plural((e.design.parts || []).length, 'part'), designBody(S)));
    if (showHands) sections.push(sectionHtml(S, 'hands', 'Hands-on task', handsList.length ? str1(handsList[0].task || handsList[0].topic) : 'None', handsBody(S)));
    if (notesRound) sections.push(sectionHtml(S, 'notes', 'Mistakes in your notes', notesList.length ? notesList.length + ' found' : 'None found', notesBody(S), {bad: notesList.length > 0 && S.issues.some(i => i.status === 'open'),
      intro: 'Points where your notes may be wrong or out of date.', next: notesList.length ? 'fix the point in your notes, then mark it here.' : ''}));
    sections.push(sectionHtml(S, 'yq', 'Your questions', typeof e.yourQuestions === 'string' && e.yourQuestions ? 'one line' : 'none', yourQuestionsBody(S), {
      intro: 'What the interviewer thought of the questions you asked at the end.'}));
    sections.push(sectionHtml(S, 'ai', 'AI used', [...new Set((sc.ai || []).map(a => aiName(a.provider).replace('Google ', '')))].join(', then ') || 'none', aiBody(S), {
      intro: 'Which AI and model ran this interview and built its scorecard, each model on its own line.'}));
    return html`<div class="scr-main">
  <div class="scr-row"><div class="scr-meta">${C.metaLine(sc)}</div>
    <div class="scr-row left tools">${S.msg ? html`<span class="scr-s2" role="status">${S.msg}</span>` : ''}
      ${S.weakTopics.length ? html`<button type="button" class="btn ghost sm" data-act="practise">Practise weak topics</button>` : ''}
      <button type="button" class="btn ghost sm" data-act="copy">Copy report</button>
      <button type="button" class="btn ghost sm" data-act="delete">Delete</button></div></div>
  ${chips2.length ? html`<section aria-label="${C.sinceTitle(sc)}" class="since"><h2>${C.sinceTitle(sc)}</h2><ul>${chips2.map(c => html`<li class="${'sc ' + c.dir}">${c.mark ? html`<span aria-hidden="true" class="mk">${c.mark}</span><span class="vh">${c.sr}</span>` : ''}<span>${c.text}</span></li>`)}</ul></section>` : ''}
  <div class="scr-vs"><h1>${e.verdict}</h1><div class="scr-score">${C.fmt1(e.overall)}<span> / 10</span></div></div>
  ${e.summary ? html`<p class="scr-sum">${e.summary}</p>` : ''}
  ${(e.top3 || []).length ? html`<section aria-labelledby="t3x" class="scr-top3"><h2 id="t3x">Top 3 things to work on</h2><ol>${e.top3.slice(0, 3).map(t => html`<li>${t}</li>`)}</ol></section>` : ''}
  ${areas.length ? html`<section aria-labelledby="t3" class="scr-areas"><div class="scr-row"><h2 id="t3">Score by area</h2><span class="scr-s2">Pick an area to open its details below</span></div>
    <div class="areas">${areas.map(a => html`<button type="button" class="area" data-act="goto" data-k="${a.key}"><span class="an">${a.name}${a.weak ? html`<span class="tagx">Weakest</span>` : ''}</span>
      <span class="av">${C.fmt1(a.score)}<small> / 10</small></span><span class="bar"><span style="${'width:' + Math.max(2, Math.round(a.score * 10)) + '%'}"></span></span><span class="ad">${a.note}</span></button>`)}</div></section>` : ''}
  ${today ? html`<section aria-labelledby="fx" class="scr-fix"><h2 id="fx">Mistakes from this interview</h2><ol class="fsteps">
    <li><a href="${href('fix', sc.id, 'learn')}"><span class="${d1 ? 'n ok' : 'n'}">${d1 ? '✓' : '1'}</span><span><strong>Learn</strong><span class="d">What went wrong, and a better answer${d1 ? ' · done' : ''}</span></span></a></li>
    <li><a href="${href('fix', sc.id, 'explain')}"><span class="${d2 ? 'n ok' : 'n'}">${d2 ? '✓' : '2'}</span><span><strong>Explain it again</strong><span class="d">Explain it again, with an English check${d2 ? ' · done' : ''}</span></span></a></li></ol></section>
  ${picksHtml(S)}` : ''}
  <div class="secs">${sections}</div>
</div>`;
  }
  const str1 = s => C.str(s, 60);

  /** Reads everything one scorecard screen needs. id: a scorecard id or null for the newest. */
  async function load(id) {
    const list = ((await api.get('/api/scorecards')) || {}).scorecards || [];
    const pick = id || (list[0] && list[0].id);
    return {list, id: pick};
  }

  const listHtml = (rows, cur) => html`<aside class="pastlist" aria-labelledby="pi"><h2 id="pi">Past interviews</h2><div class="pastrow">
    ${rows.map(r => html`<a class="${r.id === cur ? 'pi on' : 'pi'}" href="${href('reports', r.id)}" ${r.id === cur ? raw('aria-current="page"') : ''}><b>${r.score}</b><span><strong>${r.title}</strong><small>${r.small}</small>${r.fix ? html`<em>${r.fix}</em>` : ''}</span></a>`)}</div></aside>`;

  async function render(ctx) {
    const {list, id} = await load(ctx.params.id);
    if (!list.length) {
      return html`<div class="wrap"><h1>Reports</h1><div class="empty"><strong>No interviews yet</strong><span>Your scorecards will be listed here, newest first.</span>
        <a class="btn" href="#/prepare">Go to Prepare</a></div></div>`;
    }
    await AI.load().catch(() => null);
    const now = Date.now();
    const rows = list.map(sm => C.listRow(sm, now));
    let sc = null;
    try { sc = await api.get('/api/scorecards/' + encodeURIComponent(id)); } catch (e) { if (!e.gone) throw e; }
    if (!sc) {
      return html`<div class="wrap scr"><div class="scr-cols">${listHtml(rows, '')}<main class="scr-body"><div class="empty"><strong>This scorecard is not here any more</strong>
        <span>It may have been deleted.</span><a class="btn" href="#/reports">Show the newest</a></div></main></div></div>`;
    }
    const hr = C.hasHrPart(sc.settings || {});
    const today = C.isToday(sc, now);
    const [items, issues, patterns] = await Promise.all([
      api.get('/api/revision').then(r => (r && r.items) || []).catch(() => []),
      loadIssues(sc),
      loadPatterns(),
    ]);
    ctx.S = {rows, sc, hr, fix: sc.fix || null, items, issues, revIds: new Set(items.filter(i => i.status !== 'removed').map(i => i.id)),
      patterns, engView: null,
      open: {}, qOpen: {}, qMore: {}, weakOnly: false, allCorr: false, told: 0, code: {}, rc: {}, pick: {}, doneOpen: false, pkMsg: '', pkBusy: false, msg: '', picks: [], weakTopics: []};
    refreshDerived(ctx.S);
    for (const p of ctx.S.picks) if (!p.inList && p.recommended) ctx.S.pick[p.n] = true;
    return html`<div class="wrap scr"><div class="scr-cols">${listHtml(rows, sc.id)}<main class="scr-body" data-main></main></div></div>`;
  }

  /** The possible mistakes saved for this scorecard's notes (SCORE-14): [{noteId, id, correct, status}]. */
  async function loadIssues(sc) {
    if (!C.questionsOfScorecard(sc).some(q => q.notesIssue)) return [];
    try {
      const list = await api.get('/api/notes');
      const notes = Array.isArray(list) ? list : (list && list.notes) || [];
      const out = [];
      for (const n of notes) {
        const d = await api.find('/api/notes/' + encodeURIComponent(n.id));
        for (const i of (d && d.issues) || []) if (i.scorecard === sc.id) out.push({noteId: n.id, id: i.id, correct: i.correct, status: i.status});
      }
      return out;
    } catch (e) { return []; }
  }

  /** The user's patterns with their level today (GET /api/english/patterns), or null when they cannot be read. */
  const loadPatterns = () => api.get('/api/english/patterns', {query: {status: 'all'}}).then(r => (r && r.patterns) || []).catch(() => null);

  function refreshDerived(S) {
    S.engView = C.englishView(S.sc, S.patterns);
    S.picks = C.revisionPicks(S.sc, S.items);
    S.weakTopics = C.weakTopicsOf(S.sc, C.WEAK_MAX);
  }

  screen({
    path: '/reports', tab: 'reports', title: 'Reports', render,
    mount: mountReports, unmount: unmountReports,
  });
  screen({
    path: '/reports/:id', tab: 'reports', title: 'Scorecard', render,
    mount: mountReports, unmount: unmountReports,
  });

  function mountReports(el, ctx) {
    const S = ctx.S;
    if (!S) return;
    const main = $('[data-main]', el);
    const paint = () => { setHtml(main, mainHtml(S)); };
    paint();
    const offs = [];
    const say = (key, text, ms = 5000) => { S[key] = text; paint(); if (text) setTimeout(() => { if (S[key] === text) { S[key] = ''; if (ctx.S === S && main.isConnected) paint(); } }, ms); };
    const reloadItems = async () => {
      const r = await api.get('/api/revision').catch(() => null);
      if (r) { S.items = r.items || []; S.revIds = new Set(S.items.filter(i => i.status !== 'removed').map(i => i.id)); refreshDerived(S); for (const p of S.picks) if (!p.inList && p.recommended && S.pick[p.n] === undefined) S.pick[p.n] = true; }
    };

    offs.push(on(el, 'click', '[data-act]', async (e, b) => {
      const act = b.dataset.act, n = +b.dataset.n;
      if (act === 'sec') { S.open[b.dataset.k] = !S.open[b.dataset.k]; paint(); }
      else if (act === 'goto') {
        const k = b.dataset.k; S.open[k] = true; paint();
        const t = $('#sec-' + k, el);
        if (t) t.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
      }
      else if (act === 'q') { S.qOpen[n] = !S.qOpen[n]; paint(); }
      else if (act === 'qmore') { S.qMore[n] = !S.qMore[n]; paint(); }
      else if (act === 'qf') { S.weakOnly = b.dataset.v === 'weak'; paint(); }
      else if (act === 'allcorr') { S.allCorr = !S.allCorr; paint(); }
      else if (act === 'told') { S.told++; paint(); }
      else if (act === 'patterns') {
        HomeWindows.patterns({onChange: async () => { S.patterns = await loadPatterns(); refreshDerived(S); if (ctx.S === S && main.isConnected) paint(); }});
      }
      else if (act === 'code') { S.code[b.dataset.i] = !S.code[b.dataset.i]; paint(); }
      else if (act === 'done') { S.doneOpen = !S.doneOpen; paint(); }
      else if (act === 'copy') {
        let ok = false;
        try { await navigator.clipboard.writeText(C.scorecardMarkdown(S.sc)); ok = true; } catch (err) { ok = false; }
        say('msg', ok ? 'Copied: the report is ready to paste.' : 'Could not copy here. Select the page text instead.', 4000);
      }
      else if (act === 'delete') {
        const yes = await confirmWindow({title: 'Delete this scorecard?', text: 'It leaves your list and your progress. The questions it added to your revision list stay.', ok: 'Delete', danger: true});
        if (!yes) return;
        try {
          await deleteWithUndo('/api/scorecards/' + encodeURIComponent(S.sc.id), {text: 'Scorecard deleted.', onUndone: () => navigate(href('reports', S.sc.id))});
          navigate('#/reports');
        } catch (err) { toast(err.message || 'Could not delete it.'); }
      }
      else if (act === 'practise') {
        try {
          const saved = C.normalizeSettings(await api.find('/api/settings'));
          const s = Object.assign({}, saved, {type: 'notes', ask: 'weak', weak: {from: 'scorecard', ref: S.sc.id, topics: S.weakTopics}});
          await api.put('/api/settings', s);
          navigate('#/prepare');
        } catch (err) { toast(err.message || 'Could not open Prepare.'); }
      }
      else if (act === 'addpicks') {
        const q = C.questionsOfScorecard(S.sc), chosen = S.picks.filter(p => !p.inList && S.pick[p.n]);
        if (!chosen.length || S.pkBusy) return;
        S.pkBusy = true; paint();
        try {
          const r = await api.post('/api/revision', {scorecard: S.sc.id, items: chosen.map(p => C.revisionBody(S.sc, q.find(x => x.n === p.n)))});
          const k = (r.added || []).length;
          await reloadItems();
          S.pkBusy = false;
          say('pkMsg', k ? 'Added ' + plural(k, 'topic') + ' to your revision list.' : 'Those topics were already in your list.');
        } catch (err) {
          S.pkBusy = false;
          say('pkMsg', err.code === 'not_today' ? 'This list can only be changed on the day of the interview.' : (err.message || 'Could not add them.'), 7000);
        }
      }
      else if (act === 'issue') {
        const [noteId, id] = b.dataset.id.split(':');
        try {
          const r = await api.patch('/api/notes/' + encodeURIComponent(noteId) + '/issues/' + encodeURIComponent(id), {status: b.dataset.v});
          const i = S.issues.find(x => x.id === id); if (i) i.status = (r && r.status) || b.dataset.v;
          paint();
        } catch (err) { toast(err.message || 'Could not save that.'); }
      }
      else if (act === 'recheck') {
        const q = C.questionsOfScorecard(S.sc).find(x => x.n === n);
        if (!q || q.rechecked || S.rc[n]) return;
        S.rc[n] = 'checking'; paint();
        try {
          let out = null;
          let excerpt = '';
          if ((S.sc.settings || {}).type === 'notes' && q.sections && q.sections.length) {
            const r = await api.get('/api/sections', {query: {ids: q.sections.slice(0, 3).join(',')}}).catch(() => null);
            excerpt = r && r.sections ? r.sections.map(x => x.title + '\n' + x.text).join('\n\n') : '';
          }
          const prompt = C.buildRecheckPrompt({s: S.sc.settings || {}, q, answer: C.answerText(S.sc, q), excerpt});
          const res = await AI.run({job: 'report', speed: 'best', prompt, accept: t => !!(out = C.normalizeRecheck(C.parseJSONLoose(t)))});
          const saved = await api.post('/api/scorecards/' + encodeURIComponent(S.sc.id) + '/questions/' + n + '/recheck',
            {score: out.score, reason: out.reason, provider: res.provider, model: res.model || ''});
          const list = S.sc.evaluation.questions, at = list.findIndex(x => x.n === n);
          if (at >= 0 && saved) list[at] = Object.assign({}, list[at], saved);
          delete S.rc[n];
          await reloadItems();
          paint();
        } catch (err) {
          delete S.rc[n]; paint();
          if (err && err.code === 'conflict') { toast('This question was already rechecked.'); return; }
          if (err && err.code === 'all_failed') { const w = C.waitLines(C.failureKind(err, Date.now()), err, '', Date.now()); toast('Recheck did not work. ' + w.title); }
          else toast((err && err.message) || 'Recheck did not work.');
        }
      }
    }));
    offs.push(on(el, 'change', 'input[data-act="pick"]', (e, b) => { S.pick[+b.dataset.n] = b.checked; paint(); }));
    ctx.offs = offs;
  }
  function unmountReports(el, ctx) { (ctx.offs || []).forEach(f => f()); }
}
