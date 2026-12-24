// Safe HTML strings. Every value put into html`` is escaped unless it is already Safe
// (made by html`` or raw()). Untrusted text (notes, answers, AI replies) must never go through raw().

class Safe {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}

const ESC = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;'};

/** Escapes text for HTML content and quoted attribute values. */
function escapeHtml(v) {
  return String(v == null ? '' : v).replace(/[&<>"'`]/g, c => ESC[c]);
}

/** One value in a template: Safe as it is, arrays joined, null/false/undefined as nothing, the rest escaped. */
function part(v) {
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  if (v == null || v === false) return '';
  return escapeHtml(v);
}

/** Tagged template: html`<b>${name}</b>` gives Safe HTML with name escaped. */
function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += part(values[i]) + strings[i + 1];
  return new Safe(out);
}

/** Trusted markup written in our own code (icons, fixed snippets). Never for user or AI text. */
function raw(s) { return new Safe(String(s)); }

/** Class names from an object: cls({on: true, big: false}, 'btn') → "btn on". */
function cls(...args) {
  const out = [];
  for (const a of args) {
    if (!a) continue;
    if (typeof a === 'string') out.push(a);
    else for (const k of Object.keys(a)) if (a[k]) out.push(k);
  }
  return out.join(' ');
}

RC.Safe = Safe;
RC.escapeHtml = escapeHtml;
RC.html = html;
RC.raw = raw;
RC.cls = cls;
