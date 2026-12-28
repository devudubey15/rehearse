// Settings › Voice, Data folder and System check (F13): pure parts. Texts follow the boards SettingsVoice,
// SettingsData and SettingsSystem; the page side is src/features/settings/settings-parts.js.

/** The mic test verdict (Settings › Voice): `peak` is the loudest level seen (0–1), `ms` how long it listened. */
const MIC_PHRASE = 'I worked on a Java project.';
/**
 * The mic test (VOICE-09): what to show now. o: {peak (loudest sound, 0–1), ms (since the test started),
 * sinceSound (ms since the voice was first heard, or -1), words (what the mic wrote), quietMs (ms since the last words),
 * canWrite (this browser turns speech into text), onDevice (the Settings switch), here (the mic on local system writes:
 * it loads for a few seconds the first time and writes at a pause, so it gets longer)}.
 * Returns listening | writing | heard | ok | quiet | nowords | nowords-local | nowords-here; the last six end the test.
 */
function micTest(o) {
  const sound = (Number(o.peak) || 0) >= 0.06, ms = Number(o.ms) || 0;
  if (String(o.words || '').trim()) return (Number(o.quietMs) || 0) >= 2500 || ms >= 15000 ? 'heard' : 'writing';
  if (!sound) return ms >= 6000 ? 'quiet' : 'listening';
  if (!o.canWrite) return 'ok';
  const since = Number(o.sinceSound);
  if (o.here) return since >= 15000 ? 'nowords-here' : 'listening';
  return since >= (o.onDevice ? 5000 : 8000) ? (o.onDevice ? 'nowords-local' : 'nowords') : 'listening';
}
const MIC_TEXTS = {
  asking: 'Allow the mic in the browser to go on.',
  listening: 'Say: "' + MIC_PHRASE + '" The bar moves while you speak.',
  writing: 'Writing what you say…',
  heard: 'The mic works and writes your words. Check they are what you said.',
  ok: 'The mic works. This browser cannot turn speech into text, so answers are typed.',
  quiet: 'No sound was heard. Check the mic is on, speak a little louder, and test again.',
  nowords: 'Your voice is heard, but nothing was written. Google\'s online service needs the internet: check it and test again.',
  'nowords-here': 'Your voice is heard, but Rehearse mic wrote nothing. Pause for a moment after the sentence, and test again.',
  'nowords-local': 'Your voice is heard, but nothing was written. Recognition on this computer may be missing its Indian English language pack.',
  blocked: 'The mic cannot be used here. Allow the mic for this page in the browser, or open the app on its own and test again.',
  none: 'This browser has no mic access here. Answers can be typed.',
};

/**
 * The kind of a status, so the four look different (decided on 2026-12-24: Ready, Needs a key and Not working must not
 * look alike): ok (green tick), todo (something to do: an outline), bad (red: it does not work), wait (yellow: for now).
 */
function statusTone(status) {
  const t = String(status || '');
  if (/^(✓ )?Ready/.test(t)) return 'ok';
  if (/^(Checking|Limit reached|Free amount used|Free credit used|Credit used up)/.test(t)) return 'wait';
  if (/does not work|Not working|No model works|No voice found/.test(t)) return 'bad';
  return 'todo';
}

/** The status of a voice service row (VOICE-08, decided on 2026-12-24: "Ready" only after a check passed). */
function ttsStatus(c) {
  if (c && c.needsKey === false) return c.check === 'ok' ? '✓ Ready' : 'Not set up';   // VOICE-15: on local system
  if (!c || !c.hasKey) return 'Needs a key';
  if (c.needsRegion && !c.region) return 'Needs a region';
  const u = c.usage;
  if (u && u.creditGone) return 'Credit used up';
  if (c.limitedUntil && c.limitedUntil > Date.now()) return 'Limit reached';   // VOICE-08: the service said so (429)
  if (u && u.free != null && u.stopAt != null && Number(u.chars) >= u.stopAt) return u.period === 'once' ? 'Free credit used' : 'Free amount used';
  return {ok: '✓ Ready', not_checked: 'Not checked yet', bad_key: 'Key does not work', failed: 'Not working'}[c.check] || 'Not checked yet';
}
/** The status of the browser voice row: it is ready when the browser has an English voice. */
const browserVoiceStatus = n => (n > 0 ? '✓ Ready' : 'No voice found');

/** VOICE-07: true from 75% of the month's free amount (at 90% the service stops by itself). u: a service's usage. */
const ttsWarn = u => !!(u && u.free > 0 && Number(u.chars) >= 0.75 * u.free);
const TTS_WARN_TEXT = '75% of the free voice is used. At 90% the app switches to the browser voice by itself, so it never costs money.';

/** About how many characters of a one-time credit are left, and how many 20-minute interviews that is before the 90% stop. */
const CHARS_PER_INTERVIEW = 3000;
function creditLeft(u) {
  const chars = Number(u && u.chars) || 0;
  const left = Math.max(0, (Number(u && u.free) || 0) - chars);
  const toStop = Math.max(0, (Number(u && u.stopAt) || 0) - chars);
  return {left, interviews: u && u.creditGone ? 0 : Math.floor(toStop / CHARS_PER_INTERVIEW)};
}

/**
 * AI-42: when an AI's or a voice's free amount comes back, as a tag. every: the backend's limitEvery.
 * Returns {word, short} ("Daily limit", "daily"), or null for no tag.
 */
const LIMIT_WORDS = {day: ['Daily limit', 'daily'], month: ['Monthly limit', 'monthly'], once: ['One-time credit', 'one-time'],
  minute: ['Per-minute limit', 'per minute'], paid: ['Paid', 'paid'], subscription: ['Subscription', 'subscription'], none: ['No limit', 'no limit']};
function limitTag(every) {
  const w = LIMIT_WORDS[every];
  return w ? {word: w[0], short: w[1]} : null;
}

/**
 * "All your voices together" (VOICE-08, 2026-12-26): each service in Your voices that has a key, about how many
 * 20-minute interviews its free amount, credit or balance still gives (left: null when not known), and the total.
 * services: GET /api/tts/config services; used: the ids above the browser voice, in order.
 */
function voicesTogether(services, used) {
  const rows = [];
  let total = 0;
  for (const id of used || []) {
    const c = (services || []).find(x => x.id === id);
    if (!c || (!c.hasKey && c.needsKey !== false)) continue;
    const u = c.usage || {};
    let left = null, from, unlimited = false;
    if (c.needsKey === false) { unlimited = c.check === 'ok'; from = unlimited ? 'on local system' : 'not set up yet'; }
    else if (c.check === 'bad_key') from = 'the key does not work';
    else if (c.limitedUntil && c.limitedUntil > Date.now()) { left = 0; from = 'limit reached until ' + new Date(c.limitedUntil).toLocaleTimeString('en-IN', {hour: 'numeric', minute: '2-digit'}); }
    else if (u.period === 'day' && u.perDay) { left = 0; from = `${u.perDay} lines a day: not enough for an interview`; }
    else if (u.creditGone) { left = 0; from = 'used up'; }
    else if (u.period === 'once') { left = creditLeft(u).interviews; from = 'one-time credit'; }
    else if (u.period === 'month' && u.stopAt != null) { left = Math.floor(Math.max(0, u.stopAt - (Number(u.chars) || 0)) / CHARS_PER_INTERVIEW); from = 'this month'; }
    else if (u.period === 'prepaid') {
      if (u.balanceChars != null) { left = Math.floor(Math.max(0, u.balanceChars) / CHARS_PER_INTERVIEW); from = 'prepaid balance'; } else from = 'balance not read yet: press Check';
    } else if (u.period === 'paid') from = 'paid for each line, no stop';
    else if (c.limitEvery === 'day') from = 'daily limit not published';
    else from = 'not known: the app only counts';
    if (left != null) total += left;
    rows.push({id, name: c.name, left, from, every: c.limitEvery, unlimited});
  }
  return {total, rows, known: rows.some(r => r.left != null), unlimited: rows.some(r => r.unlimited)};
}

/** Your voices as the list shows them: the services above "browser", then "browser". order: the saved order. */
function voiceRows(order) {
  const o = (order || []).slice(), b = o.indexOf('browser');
  return b < 0 ? o.concat('browser') : o.slice(0, b + 1);
}

/**
 * VOICE-08 (2026-12-26): the saved order after `id` (a row, a chip or "browser") is put at row `at` of Your voices
 * (0 = the top). As in moveInChain, it lands where that row was. Services that end up below the browser voice never
 * speak, so they leave the list and wait among the chips. Returns {order, out: the ids that left}.
 */
function placeVoice(order, id, at) {
  const rows = voiceRows(order).filter(x => x !== id);
  const rest = (order || []).filter(x => !rows.includes(x) && x !== id && x !== 'browser');
  rows.splice(Math.max(0, Math.min(at, rows.length)), 0, id);
  const b = rows.indexOf('browser');
  const out = rows.slice(b + 1);
  return {order: rows.slice(0, b + 1).concat(out, rest), out};
}

/** Words for one voice option in Settings › Voice: "Heera · en-IN · this computer" or "… · (online)" (PRIV-05). */
function voiceOption(v) {
  return v.name + ' · ' + (v.lang || '') + (/^hi([-_]|$)/i.test(v.lang || '') ? ' · Hindi voice, Indian accent' : '') + (v.localService ? ' · this computer' : ' · (online)');
}

/** The five tiles of the Data folder card. Counts come from the list replies; a number that is unknown is left out. */
function dataTiles({notes, scorecards, revision, answers}) {
  const t = [['notes', notes], ['scorecards', scorecards], ['revision items', revision], ['My answers and stories', answers]];
  return t.filter(([, n]) => Number.isFinite(n)).map(([label, n]) => ({label, n}));
}

/** The folder shown with the user's home as ~ (the server sends the full path). */
function shortPath(p, home) {
  p = String(p || '');
  return home && p.startsWith(home + '/') ? '~' + p.slice(home.length) : p;
}

/** The user's home folder, read from the data folder's path ("/home/a/.local/…" → "/home/a"), or "". */
const homeOf = p => (String(p || '').match(/^(\/home\/[^/]+|\/root)(?=\/)/) || ['', ''])[1];

/**
 * The "kept apart" rows: derived from the data folder, because only that path comes from the server.
 * path is shown with ~, full is what Copy path copies, which is the folder "Open folder" asks for (APP-12).
 */
function apartRows(dataDir) {
  const base = String(dataDir || '').replace(/\/data\/?$/, ''), home = homeOf(dataDir);
  const row = (name, note, full, which) => ({name, note, full, path: shortPath(full, home), which});
  return [
    row('API keys', 'Your AI keys stay apart, so a copy of the data folder never carries them. Enter them again after a restore.',
      (home || '~') + '/.config/rehearse/config.json', 'config'),
    base ? row('Error log', 'Only error types, times and request paths. Never your notes, answers or keys.', base + '/server.log', 'logs') : null,
    base ? row('Chrome profile', 'The settings of the app window itself.', base + '/profile', 'profile') : null,
  ].filter(Boolean);
}

/** The System check rows and the banner (APP-14). Items come from GET /api/system. */
function systemView(items) {
  const rows = (items || []).map(i => {
    // bubblewrap is not needed to start the app, but without it Run and Submit are off, so it is never "Optional"
    const feature = i.id === 'bwrap';
    const bad = !i.ok && (i.required || feature);
    const notInstalled = /^not (installed|found)$/i.test(i.detail || '') || /was not found/.test(i.detail || '');
    const broken = bad && !notInstalled;
    const state = i.ok ? 'ok' : (bad ? 'bad' : 'opt');
    const label = i.ok ? 'Ready' : broken ? 'Not working' : bad ? 'Missing' : /^not running/.test(i.detail || '') ? 'Not running' : 'Not found';
    const install = i.ok ? '' : (i.install || '');
    const isCmd = !i.ok && /^(sudo |apt |dnf |pacman |zypper |npm |pip |curl |brew |printf )/.test(install);
    const appArmor = /apparmor/.test(install);
    // a long technical error line goes into a folded "Error details"; short facts (a version, an address) stay in view
    const long = (i.detail || '').length > 60 || /: /.test(i.detail || '');
    return {
      id: i.id, name: i.name, state, label, optional: !i.required && !feature,
      tone: i.ok ? 'ok' : bad ? 'bad' : 'todo',
      desc: i.neededFor || '',
      detail: (!i.ok && (notInstalled || long)) || /^(found|works)$/.test(i.detail || '') ? '' : (i.detail || ''),
      techDetail: !i.ok && long ? i.detail : '',
      install, isCmd, sudo: /\bsudo\b/.test(install),
      // what the fix does, in plain words
      hint: appArmor ? 'Ubuntu\'s AppArmor stops bubblewrap from making its sandbox. This command gives bubblewrap the same small AppArmor rule Ubuntu already has for Chrome and VS Code. You run it once.'
        : isCmd ? 'Install it with one command.' : '',
      sr: label + ': ' + i.name,
    };
  });
  const missing = rows.filter(r => r.state === 'bad' && r.id !== 'bwrap');
  const box = rows.find(r => r.state !== 'ok' && r.id === 'bwrap');
  return {
    rows, missing, allReady: rows.length > 0 && rows.every(r => r.state === 'ok'),
    banner: missing.length ? {a: missing.length === 1 ? missing[0].name + ' is missing.' : missing.length + ' things are missing.', b: 'The app needs it. The steps to fix it are below.'}
      : box ? {a: 'Run and Submit are off.', b: box.label === 'Not working'
        ? 'Code and SQL cannot run until bubblewrap works. Everything else works, and the fix is below.'
        : 'Code and SQL cannot run until bubblewrap is installed. Everything else works, and the fix is below.'} : null,
  };
}

export {
  creditLeft, limitTag, voicesTogether, voiceRows, placeVoice, statusTone, ttsStatus, browserVoiceStatus, ttsWarn, TTS_WARN_TEXT, micTest, MIC_PHRASE,
  MIC_TEXTS, voiceOption, dataTiles, shortPath, apartRows, homeOf, systemView,
};
