// Hash router. Every screen has a URL so the back button and shared links work.
//
//   #/overview/2025                 Stages of an edition (map + fingerprints)
//   #/teams/2025                    Teams of an edition (map + ranking)
//   #/stage/2025/14                 Stage page (map stays, pane changes)
//   any of the above + ?rider=tadej-pogacar              opens the rider panel
//   any of the above + ?team=uae-team-emirates-xrg-2025  opens the team panel
//   with both, the rider is shown with a link back to the team
//
// Pages (overview, teams, stage) are path segments. The side panel is a query parameter,
// so opening or closing it never remounts the page underneath.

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
export const hrefOverview = (year, query) => toHash(['overview', year], query);
export const hrefTeams = (year, query) => toHash(['teams', year], query);
export const hrefStage = (year, code, query) => toHash(['stage', year, code], query);
// Opens a side panel on the page that is showing now: { rider }, { team } or both.
export const hrefPanel = query => toHash(parseHash().segments, query);

// Add, change or remove (value null) query parameters on the current page.
export function setQuery(patch) {
  const { segments, query } = parseHash();
  location.hash = toHash(segments, { ...query, ...patch });
}

export function startRouter(handler) {
  window.addEventListener('hashchange', () => handler(parseHash()));
  return handler(parseHash());
}
