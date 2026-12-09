// Hash router. Every screen has a URL so the back button and shared links work.
//
//   #/overview/2025                 Overview (map + fingerprints)
//   #/stage/2025/14                 Stage page (map stays, pane changes)
//   #/team/uae-team-emirates-xrg-2025   Team page (full width, no map)
//   any of the above + ?rider=tadej-pogacar   opens the rider drawer
//
// Pages (overview, stage, team) are path segments. The rider drawer is a query
// parameter, so opening or closing it never remounts the page underneath.

export function parseHash(hash = location.hash) {
  const [pathPart, queryPart = ''] = hash.replace(/^#\/?/, '').split('?');
  return {
    segments: pathPart.split('/').filter(Boolean).map(decodeURIComponent),
    query: Object.fromEntries(new URLSearchParams(queryPart))
  };
}

export function toHash(segments, query = {}) {
  const path = segments.map(encodeURIComponent).join('/');
  const search = new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== '')).toString();
  return `#/${path}${search ? `?${search}` : ''}`;
}

// Link builders: use these instead of writing hashes by hand.
export const hrefOverview = year => toHash(['overview', year]);
export const hrefStage = (year, code, query) => toHash(['stage', year, code], query);
export const hrefTeam = (id, query) => toHash(['team', id], query);

// Add, change or remove (value null) query parameters on the current page.
export function setQuery(patch) {
  const { segments, query } = parseHash();
  location.hash = toHash(segments, { ...query, ...patch });
}

export function startRouter(handler) {
  window.addEventListener('hashchange', () => handler(parseHash()));
  return handler(parseHash());
}
