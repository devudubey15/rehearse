// Hash routes: "#/reports/abc" → {path: "/reports/abc", parts: ["reports", "abc"], query: {}}.

/** Splits a location hash into its path parts and query. */
function parseHash(hash) {
  let h = String(hash || '').replace(/^#/, '');
  if (!h.startsWith('/')) h = '/' + h;
  const q = h.indexOf('?');
  const query = {};
  if (q >= 0) {
    for (const pair of h.slice(q + 1).split('&')) {
      if (!pair) continue;
      const i = pair.indexOf('=');
      const k = decodeURIComponent(i < 0 ? pair : pair.slice(0, i));
      query[k] = i < 0 ? '' : decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' '));
    }
    h = h.slice(0, q);
  }
  const parts = h.split('/').filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch (e) { return p; } });
  return {path: '/' + parts.join('/'), parts, query};
}

/**
 * Matches a pattern such as "/reports/:id" against path parts. Returns the params, or null.
 * A trailing "?" makes the last param optional: "/settings/:part?".
 */
function matchRoute(pattern, parts) {
  const pp = pattern.split('/').filter(Boolean);
  const params = {};
  if (parts.length > pp.length) return null;
  for (let i = 0; i < pp.length; i++) {
    const p = pp[i];
    const optional = p.endsWith('?');
    const name = optional ? p.slice(1, -1) : p.slice(1);
    if (i >= parts.length) {
      if (p.startsWith(':') && optional) continue;
      return null;
    }
    if (p.startsWith(':')) params[name] = parts[i];
    else if (p !== parts[i]) return null;
  }
  return params;
}

/** Builds a hash from path parts, encoding each part: href('reports', id) → "#/reports/<id>". */
function href(...parts) {
  return '#/' + parts.filter(p => p != null && p !== '').map(p => encodeURIComponent(String(p))).join('/');
}

RC.parseHash = parseHash;
RC.matchRoute = matchRoute;
RC.href = href;
