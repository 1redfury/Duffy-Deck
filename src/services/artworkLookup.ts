const CACHE_STORAGE_KEY = 'philedeck_online_artwork_cache_v1';
const MAX_CACHE_ENTRIES = 250;
const HIT_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
const MISS_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

interface CachedArtworkEntry {
  url: string | null;
  ts: number;
}

const memoryCache = new Map<string, CachedArtworkEntry>();
const inflightRequests = new Map<string, Promise<string | null>>();
let storageLoaded = false;

function loadStorageCache() {
  if (storageLoaded) return;
  storageLoaded = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedArtworkEntry>;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry.ts !== 'number') continue;
      const ttl = entry.url ? HIT_TTL_MS : MISS_TTL_MS;
      if (now - entry.ts < ttl) {
        memoryCache.set(key, entry);
      }
    }
  } catch {
    // ignore corrupted cache
  }
}

function persistStorageCache() {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(memoryCache.entries());
    const trimmed =
      entries.length > MAX_CACHE_ENTRIES
        ? entries.slice(entries.length - MAX_CACHE_ENTRIES)
        : entries;
    const obj: Record<string, CachedArtworkEntry> = {};
    for (const [k, v] of trimmed) {
      obj[k] = v;
    }
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore quota errors
  }
}

const GENERIC_ALBUM_NAMES = new Set([
  'single / stream',
  'unknown album',
  'music library',
  'music folders',
  'no album',
  'radio paradise',
  'live radio stream',
  '-',
  '—',
]);

const GENERIC_ARTIST_NAMES = new Set([
  'unknown artist',
  'various artists',
  'various',
  'va',
  'unknown',
  '-',
  '—',
]);

const GENERIC_TITLE_NAMES = new Set([
  'untitled track',
  'untitled',
  'flac + metadata',
  'queue empty',
  'direct network stream',
]);

export function cleanMetadataTrackTitle(rawTitle?: string): string {
  if (!rawTitle) return '';
  let t = rawTitle.trim();
  // Strip audio file extension (e.g. "01 - Take On Me.dsf" -> "01 - Take On Me")
  t = t.replace(
    /\.(dsf|dff|flac|wav|aif|aiff|alac|m4a|mp3|ogg|opus|ape|wv|aac|wma|iso)$/i,
    ''
  );
  // Strip leading track/disc numbers like "01 - ", "01. ", "1-02 ", "(01) "
  t = t.replace(/^(?:\d{1,2}-)?\d{1,3}\s*[-._)]\s*/, '');
  // Strip trailing technical quality tags in brackets/parens
  t = t.replace(
    /\s*[\[(](?:dsd\d+|24[-/]\d+|16[-/]\d+|flac|lossless|hi-res|mqa|sacd)[\])]\s*$/gi,
    ''
  );
  return t.replace(/\s+/g, ' ').trim();
}

export function cleanMetadataArtist(rawArtist?: string): string {
  if (!rawArtist) return '';
  const a = rawArtist.replace(/\s+/g, ' ').trim();
  if (!a || GENERIC_ARTIST_NAMES.has(a.toLowerCase())) return '';
  return a;
}

export function cleanMetadataAlbum(rawAlbum?: string): string {
  if (!rawAlbum) return '';
  const al = rawAlbum.replace(/\s+/g, ' ').trim();
  if (!al || GENERIC_ALBUM_NAMES.has(al.toLowerCase())) return '';
  // Ignore channel labels like "Main Mix - FLAC + Metadata"
  if (/flac\s*\+\s*metadata/i.test(al)) return '';
  return al;
}

export interface ArtworkQueryInput {
  id?: string;
  title?: string;
  artist?: string;
  album?: string;
}

export function buildOnlineArtworkKey(input?: ArtworkQueryInput | null): string {
  if (!input) return '';
  const title = cleanMetadataTrackTitle(input.title);
  const artist = cleanMetadataArtist(input.artist);
  const album = cleanMetadataAlbum(input.album);
  if (!artist && !album && (!title || GENERIC_TITLE_NAMES.has(title.toLowerCase()))) {
    return '';
  }
  return `${artist.toLowerCase()}||${album.toLowerCase()}||${title.toLowerCase()}`;
}

export function getCachedOnlineArtwork(input?: ArtworkQueryInput | null): string | undefined {
  loadStorageCache();
  const key = buildOnlineArtworkKey(input);
  if (!key) return undefined;
  const cached = memoryCache.get(key);
  if (!cached) return undefined;
  const ttl = cached.url ? HIT_TTL_MS : MISS_TTL_MS;
  if (Date.now() - cached.ts >= ttl) {
    memoryCache.delete(key);
    return undefined;
  }
  return cached.url || undefined;
}

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenOverlapScore(query: string, candidate: string): number {
  const q = normalizeForMatch(query);
  const c = normalizeForMatch(candidate);
  if (!q || !c) return 0;
  if (q === c) return 1;
  if (c.includes(q) || q.includes(c)) return 0.85;
  const qTokens = new Set(q.split(' ').filter((w) => w.length > 1));
  const cTokens = new Set(c.split(' ').filter((w) => w.length > 1));
  if (qTokens.size === 0 || cTokens.size === 0) return 0;
  let hits = 0;
  for (const tok of qTokens) {
    if (cTokens.has(tok)) hits++;
  }
  return hits / Math.max(qTokens.size, 1);
}

function upgradeItunesArtUrl(url100: string): string {
  return url100
    .replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, '/600x600bb.$1')
    .replace('http://', 'https://');
}

interface ItunesResult {
  artistName?: string;
  collectionName?: string;
  trackName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
}

async function searchItunes(
  term: string,
  entity: 'album' | 'song',
  artist: string,
  album: string,
  title: string
): Promise<string | null> {
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
      term
    )}&entity=${entity}&media=music&limit=8`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: ItunesResult[] };
    const results = Array.isArray(data.results) ? data.results : [];
    if (results.length === 0) return null;

    let bestUrl: string | null = null;
    let bestScore = -1;

    for (const item of results) {
      const art = item.artworkUrl100 || item.artworkUrl60;
      if (!art) continue;

      const candArtist = item.artistName || '';
      const candAlbum = item.collectionName || '';
      const candTrack = item.trackName || '';

      const artistScore = artist ? tokenOverlapScore(artist, candArtist) : 0.4;
      const albumScore = album ? tokenOverlapScore(album, candAlbum) : 0;
      const trackScore = title ? tokenOverlapScore(title, candTrack) : 0;

      // Require minimum relevance so we don't show completely unrelated covers
      if (artist && artistScore < 0.35) continue;
      if (entity === 'album' && album && albumScore < 0.35) continue;
      if (entity === 'song' && title && trackScore < 0.35 && albumScore < 0.35) continue;

      const total =
        artistScore * 2.0 +
        (entity === 'album' ? albumScore * 2.5 : trackScore * 2.0 + albumScore * 1.0);

      if (total > bestScore) {
        bestScore = total;
        bestUrl = upgradeItunesArtUrl(art);
      }
    }

    return bestUrl;
  } catch {
    return null;
  }
}

async function searchMusicBrainzCover(
  artist: string,
  album: string,
  title: string
): Promise<string | null> {
  try {
    const clauses: string[] = [];
    if (artist) clauses.push(`artist:"${artist.replace(/"/g, '')}"`);
    if (album) {
      clauses.push(`releasegroup:"${album.replace(/"/g, '')}"`);
    } else if (title) {
      clauses.push(`release:"${title.replace(/"/g, '')}"`);
    }
    if (clauses.length === 0) return null;

    const mbUrl = `https://musicbrainz.org/ws/2/release-group/?query=${encodeURIComponent(
      clauses.join(' AND ')
    )}&limit=5&fmt=json`;

    const res = await fetch(mbUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      'release-groups'?: Array<{ id?: string; title?: string }>;
    };
    const groups = Array.isArray(data['release-groups']) ? data['release-groups'] : [];

    for (const rg of groups.slice(0, 3)) {
      if (!rg.id) continue;
      const caaUrl = `https://coverartarchive.org/release-group/${rg.id}/front-500`;
      try {
        const imgCheck = await fetch(caaUrl, {
          method: 'HEAD',
          signal: AbortSignal.timeout(4000),
        });
        if (imgCheck.ok) {
          return imgCheck.url || caaUrl;
        }
      } catch {
        // try next candidate
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function lookupOnlineArtwork(
  input?: ArtworkQueryInput | null
): Promise<string | null> {
  loadStorageCache();
  const key = buildOnlineArtworkKey(input);
  if (!key || !input) return null;

  const cached = memoryCache.get(key);
  if (cached) {
    const ttl = cached.url ? HIT_TTL_MS : MISS_TTL_MS;
    if (Date.now() - cached.ts < ttl) {
      return cached.url;
    }
    memoryCache.delete(key);
  }

  const inflight = inflightRequests.get(key);
  if (inflight) return inflight;

  const rawTitle = cleanMetadataTrackTitle(input.title);
  const title = GENERIC_TITLE_NAMES.has(rawTitle.toLowerCase()) ? '' : rawTitle;
  const artist = cleanMetadataArtist(input.artist);
  const album = cleanMetadataAlbum(input.album);

  const task = (async () => {
    let found: string | null = null;

    // 1. Best precision: Artist + Album on iTunes
    if (artist && album) {
      found = await searchItunes(`${artist} ${album}`, 'album', artist, album, title);
    }

    // 2. Fallback: Artist + Track Title on iTunes (or Album/Title alone)
    if (!found && (artist || title)) {
      const term = [artist, title || album].filter(Boolean).join(' ');
      if (term) {
        found = await searchItunes(term, 'song', artist, album, title);
      }
    }

    // 3. Fallback: Album-only search if artist missing/various
    if (!found && album && !artist) {
      found = await searchItunes(album, 'album', '', album, title);
    }

    // 4. Fallback: MusicBrainz + Cover Art Archive
    if (!found && (artist || album)) {
      found = await searchMusicBrainzCover(artist, album, title);
    }

    memoryCache.set(key, { url: found, ts: Date.now() });
    persistStorageCache();
    inflightRequests.delete(key);
    return found;
  })();

  inflightRequests.set(key, task);
  return task;
}
