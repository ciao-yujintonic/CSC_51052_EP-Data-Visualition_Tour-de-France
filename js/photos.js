// Rider photos from Wikimedia Commons, looked up when a rider is opened. A photo is
// used only if exactly one Wikidata item for that name is a racing cyclist with an
// image; otherwise there is none. Commons licences require the credit we return.

const CYCLIST = 'Q2309784'; // Wikidata: sport cyclist (occupation, P106)
const cache = new Map();    // name -> Promise<photo | null>

async function api(host, params) {
  const response = await fetch(`https://${host}/w/api.php?${new URLSearchParams({ ...params, format: 'json', origin: '*' })}`);
  if (!response.ok) throw new Error(`${host} answered ${response.status}`);
  return response.json();
}

// Commons returns the author as an HTML snippet; keep only its text.
const plainText = html => new DOMParser().parseFromString(html || '', 'text/html').body.textContent.trim();

async function find(name) {
  const search = await api('www.wikidata.org', { action: 'wbsearchentities', search: name, language: 'en', type: 'item', limit: 7 });
  if (!search.search?.length) return null;
  const { entities } = await api('www.wikidata.org', { action: 'wbgetentities', ids: search.search.map(s => s.id).join('|'), props: 'claims' });
  const values = (entity, property) => (entity.claims?.[property] ?? []).map(c => c.mainsnak?.datavalue?.value).filter(Boolean);
  const matches = Object.values(entities).filter(e => values(e, 'P106').some(v => v.id === CYCLIST) && values(e, 'P18').length);
  if (matches.length !== 1) return null;

  const { query } = await api('commons.wikimedia.org', { action: 'query', titles: `File:${values(matches[0], 'P18')[0]}`, prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: 500 });
  const info = Object.values(query.pages)[0].imageinfo?.[0];
  if (!info) return null;
  return {
    src: info.thumburl,
    page: info.descriptionurl,
    author: plainText(info.extmetadata.Artist?.value) || 'Unknown author',
    license: info.extmetadata.LicenseShortName?.value || 'see source'
  };
}

export function riderPhoto(name) {
  if (!cache.has(name)) {
    // A network failure is not cached, so reopening the rider tries again.
    cache.set(name, find(name).catch(error => { cache.delete(name); console.warn('Photo lookup failed', error); return null; }));
  }
  return cache.get(name);
}
