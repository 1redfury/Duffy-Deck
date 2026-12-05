const CACHE_STORAGE_KEY = 'philedeck_online_metadata_cache_v2';
const LEGACY_CACHE_STORAGE_KEY = 'philedeck_online_artwork_cache_v1';
const MAX_CACHE_ENTRIES = 250;
const HIT_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
const MISS_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

export interface OnlineTrackMetadata {
  artworkUrl: string | null;
  album?: string;
  year?: string;
  genre?: string;
}

interface CachedMetadataEntry extends OnlineTrackMetadata {
  ts: number;
}

const memoryCache = new Map<string, CachedMetadataEntry>();
const inflightRequests = new Map<string, Promise<OnlineTrackMetadata>>();
let storageLoaded = false;

function loadStorageCache() {
  if (storageLoaded) return;
  storageLoaded = true;
  if (typeof window === 'undefined') return;
  const now = Date.now();
  try {
    const rawV2 = localStorage.getItem(CACHE_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Record<string, CachedMetadataEntry>;
      for (const [key, entry] of Object.entries(parsed)) {
        if (!entry || typeof entry.ts !== 'number') continue;
        const hasHit = Boolean(entry.artworkUrl || entry.album || entry.year || entry.genre);
        const ttl = hasHit ? HIT_TTL_MS : MISS_TTL_MS;
        if (now - entry.ts < ttl) {
          memoryCache.set(key, {
            artworkUrl: entry.artworkUrl ?? null,
            album: entry.album,
            year: entry.year,
            genre: entry.genre,
            ts: entry.ts,
          });
        }
      }
      return;
    }

    const rawLegacy = localStorage.getItem(LEGACY_CACHE_STORAGE_KEY);
    if (rawLegacy) {
      const parsed = JSON.parse(rawLegacy) as Record<string, { url?: string | null; ts?: number }>;
      for (const [key, entry] of Object.entries(parsed)) {
        if (!entry || typeof entry.ts !== 'number') continue;
        if (entry.url && now - entry.ts < HIT_TTL_MS) {
          memoryCache.set(key, {
            artworkUrl: entry.url,
            ts: entry.ts,
          });
        }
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
    const obj: Record<string, CachedMetadataEntry> = {};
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
  'direct network stream',
  '-',
  '—',
]);

const GENERIC_ARTIST_NAMES = new Set([
  'unknown artist',
  'various artists',
  'various',
  'va',
  'unknown',
  'live internet stream',
  '-',
  '—',
]);

const GENERIC_TITLE_NAMES = new Set([
  'untitled track',
  'untitled',
  'flac + metadata',
  'queue empty',
  'direct network stream',
  'lossless network stream',
]);

export function cleanMetadataTrackTitle(rawTitle?: string): string {
  if (!rawTitle) return '';
  let t = rawTitle.trim();
  t = t.replace(
    /\.(dsf|dff|flac|wav|aif|aiff|alac|m4a|mp3|ogg|opus|ape|wv|aac|wma|iso)$/i,
    ''
  );
  t = t.replace(/^(?:\d{1,2}-)?\d{1,3}\s*[-._)]\s*/, '');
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
  if (/flac\s*\+\s*metadata/i.test(al)) return '';
  if (/^https?:\/\//i.test(al)) return '';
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

export function getCachedOnlineMetadata(
  input?: ArtworkQueryInput | null
): OnlineTrackMetadata | undefined {
  loadStorageCache();
  const key = buildOnlineArtworkKey(input);
  if (!key) return undefined;
  const cached = memoryCache.get(key);
  if (!cached) return undefined;
  const hasHit = Boolean(cached.artworkUrl || cached.album || cached.year || cached.genre);
  const ttl = hasHit ? HIT_TTL_MS : MISS_TTL_MS;
  if (Date.now() - cached.ts >= ttl) {
    memoryCache.delete(key);
    return undefined;
  }
  return {
    artworkUrl: cached.artworkUrl,
    album: cached.album,
    year: cached.year,
    genre: cached.genre,
  };
}

export function getCachedOnlineArtwork(input?: ArtworkQueryInput | null): string | undefined {
  return getCachedOnlineMetadata(input)?.artworkUrl || undefined;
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

function extractYearFromDateStr(raw?: string): string | undefined {
  if (!raw) return undefined;
  const m = /\b(19\d\d|20\d\d)\b/.exec(raw);
  return m ? m[1] : undefined;
}

interface ItunesResult {
  artistName?: string;
  collectionName?: string;
  trackName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  releaseDate?: string;
  primaryGenreName?: string;
}

async function searchItunes(
  term: string,
  entity: 'album' | 'song',
  artist: string,
  album: string,
  title: string
): Promise<OnlineTrackMetadata | null> {
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
      term
    )}&entity=${entity}&media=music&limit=8`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: ItunesResult[] };
    const results = Array.isArray(data.results) ? data.results : [];
    if (results.length === 0) return null;

    let bestItem: ItunesResult | null = null;
    let bestScore = -1;

    for (const item of results) {
      const candArtist = item.artistName || '';
      const candAlbum = item.collectionName || '';
      const candTrack = item.trackName || '';

      const artistScore = artist ? tokenOverlapScore(artist, candArtist) : 0.4;
      const albumScore = album ? tokenOverlapScore(album, candAlbum) : 0;
      const trackScore = title ? tokenOverlapScore(title, candTrack) : 0;

      if (artist && artistScore < 0.35) continue;
      if (entity === 'album' && album && albumScore < 0.35) continue;
      if (entity === 'song' && title && trackScore < 0.35 && albumScore < 0.35) continue;

      const total =
        artistScore * 2.0 +
        (entity === 'album' ? albumScore * 2.5 : trackScore * 2.0 + albumScore * 1.0);

      if (total > bestScore) {
        bestScore = total;
        bestItem = item;
      }
    }

    if (!bestItem) return null;
    const art = bestItem.artworkUrl100 || bestItem.artworkUrl60;
    return {
      artworkUrl: art ? upgradeItunesArtUrl(art) : null,
      album: bestItem.collectionName?.trim() || undefined,
      year: extractYearFromDateStr(bestItem.releaseDate),
      genre: bestItem.primaryGenreName?.trim() || undefined,
    };
  } catch {
    return null;
  }
}

interface MbReleaseGroup {
  id?: string;
  title?: string;
  'first-release-date'?: string;
  tags?: Array<{ name?: string; count?: number }>;
}

function formatGenreLabel(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim();
  if (!cleaned) return undefined;
  return cleaned
    .split(/[\s-]+/)
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

async function searchMusicBrainzMetadata(
  artist: string,
  album: string,
  title: string
): Promise<OnlineTrackMetadata | null> {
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
      'release-groups'?: MbReleaseGroup[];
    };
    const groups = Array.isArray(data['release-groups']) ? data['release-groups'] : [];
    if (groups.length === 0) return null;

    const firstGroup = groups[0];
    const sortedTags = Array.isArray(firstGroup.tags)
      ? [...firstGroup.tags].sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
      : [];

    let artworkUrl: string | null = null;
    for (const rg of groups.slice(0, 3)) {
      if (!rg.id) continue;
      const caaUrl = `https://coverartarchive.org/release-group/${rg.id}/front-500`;
      try {
        const imgCheck = await fetch(caaUrl, {
          method: 'HEAD',
          signal: AbortSignal.timeout(4000),
        });
        if (imgCheck.ok) {
          artworkUrl = imgCheck.url || caaUrl;
          break;
        }
      } catch {
        // try next candidate
      }
    }

    return {
      artworkUrl,
      album: firstGroup.title?.trim() || undefined,
      year: extractYearFromDateStr(firstGroup['first-release-date']),
      genre: formatGenreLabel(sortedTags[0]?.name),
    };
  } catch {
    return null;
  }
}

export async function lookupOnlineMetadata(
  input?: ArtworkQueryInput | null
): Promise<OnlineTrackMetadata> {
  loadStorageCache();
  const key = buildOnlineArtworkKey(input);
  if (!key || !input) return { artworkUrl: null };

  const cached = memoryCache.get(key);
  if (cached) {
    const hasHit = Boolean(cached.artworkUrl || cached.album || cached.year || cached.genre);
    const ttl = hasHit ? HIT_TTL_MS : MISS_TTL_MS;
    if (Date.now() - cached.ts < ttl) {
      return {
        artworkUrl: cached.artworkUrl,
        album: cached.album,
        year: cached.year,
        genre: cached.genre,
      };
    }
    memoryCache.delete(key);
  }

  const inflight = inflightRequests.get(key);
  if (inflight) return inflight;

  const rawTitle = cleanMetadataTrackTitle(input.title);
  const title = GENERIC_TITLE_NAMES.has(rawTitle.toLowerCase()) ? '' : rawTitle;
  const artist = cleanMetadataArtist(input.artist);
  const album = cleanMetadataAlbum(input.album);

  const task = (async (): Promise<OnlineTrackMetadata> => {
    const merged: OnlineTrackMetadata = { artworkUrl: null };

    const mergeResult = (res: OnlineTrackMetadata | null) => {
      if (!res) return;
      if (!merged.artworkUrl && res.artworkUrl) merged.artworkUrl = res.artworkUrl;
      if (!merged.album && res.album) merged.album = res.album;
      if (!merged.year && res.year) merged.year = res.year;
      if (!merged.genre && res.genre) merged.genre = res.genre;
    };

    // 1. Best precision: Artist + Album on iTunes
    if (artist && album) {
      mergeResult(await searchItunes(`${artist} ${album}`, 'album', artist, album, title));
    }

    // 2. Fallback: Artist + Track Title on iTunes
    if ((!merged.artworkUrl || !merged.year || !merged.genre || !merged.album) && (artist || title)) {
      const term = [artist, title || album].filter(Boolean).join(' ');
      if (term) {
        mergeResult(await searchItunes(term, 'song', artist, album, title));
      }
    }

    // 3. Fallback: Album-only search if artist missing/various
    if ((!merged.artworkUrl || !merged.year || !merged.genre) && album && !artist) {
      mergeResult(await searchItunes(album, 'album', '', album, title));
    }

    // 4. Fallback: MusicBrainz + Cover Art Archive
    if ((!merged.artworkUrl || !merged.year || !merged.genre) && (artist || album || title)) {
      mergeResult(await searchMusicBrainzMetadata(artist, album, title));
    }

    memoryCache.set(key, { ...merged, ts: Date.now() });
    persistStorageCache();
    inflightRequests.delete(key);
    return merged;
  })();

  inflightRequests.set(key, task);
  return task;
}

export async function lookupOnlineArtwork(
  input?: ArtworkQueryInput | null
): Promise<string | null> {
  const res = await lookupOnlineMetadata(input);
  return res.artworkUrl;
}
