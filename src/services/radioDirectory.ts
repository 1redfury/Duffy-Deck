export {
  RADIO_FG_STATIONS,
  RADIO_RECORD_STATIONS,
  type ProviderStation,
} from '../data/radioProvidersCatalog';

export interface RadioStationItem {
  id: string;
  name: string;
  url: string;
  genre: string;
  formatLabel: string;
  description: string;
  location?: string;
  language?: string;
  votes?: number;
  iconUrl?: string;
  isHls?: boolean;
}

export interface RadioBrowserSearchOptions {
  query?: string;
  tag?: string;
  country?: string;
  countryCode?: string;
  language?: string;
  limit?: number;
}

const RADIO_BROWSER_MIRRORS = [
  'https://de1.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
  'https://all.api.radio-browser.info',
];

export const POPULAR_COUNTRIES = [
  { code: 'RO', name: 'Romania' },
  { code: 'FR', name: 'France' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'US', name: 'United States' },
  { code: 'DE', name: 'Germany' },
  { code: 'IT', name: 'Italy' },
  { code: 'ES', name: 'Spain' },
  { code: 'CH', name: 'Switzerland' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'BE', name: 'Belgium' },
  { code: 'AT', name: 'Austria' },
  { code: 'JP', name: 'Japan' },
  { code: 'CA', name: 'Canada' },
  { code: 'GR', name: 'Greece' },
];

export const POPULAR_LANGUAGES = [
  'romanian',
  'english',
  'french',
  'german',
  'italian',
  'spanish',
  'russian',
  'greek',
  'portuguese',
  'dutch',
  'japanese',
];

export const VRADIO_QUICK_TAGS = [
  'flac',
  'jazz',
  'electronic',
  'chillout',
  'classical',
  'rock',
  'ambient',
  'house',
  'news',
  'pop',
];

function mapRadioBrowserStation(s: Record<string, unknown>, idx: number): RadioStationItem | null {
  const resolved = typeof s.url_resolved === 'string' ? s.url_resolved.trim() : '';
  const fallbackUrl = typeof s.url === 'string' ? s.url.trim() : '';
  const streamUrl = resolved || fallbackUrl;
  if (!streamUrl || (!streamUrl.startsWith('http://') && !streamUrl.startsWith('https://'))) {
    return null;
  }

  const isHls = s.hls === 1 || streamUrl.toLowerCase().includes('.m3u8');
  const codec = typeof s.codec === 'string' && s.codec.trim() ? s.codec.trim().toUpperCase() : 'STREAM';
  const bitrate = typeof s.bitrate === 'number' && s.bitrate > 0 ? `${s.bitrate}k` : '';
  const formatLabel = bitrate ? `${codec} ${bitrate}` : codec;

  const rawTags = typeof s.tags === 'string' ? s.tags : '';
  const genre =
    rawTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 3)
      .join(' · ') || 'Internet Radio';

  const country = typeof s.country === 'string' ? s.country.trim() : '';
  const state = typeof s.state === 'string' ? s.state.trim() : '';
  const location = [state, country].filter(Boolean).join(', ') || 'Global';
  const language = typeof s.language === 'string' && s.language.trim() ? s.language.trim() : undefined;
  const favicon =
    typeof s.favicon === 'string' && (s.favicon.startsWith('http://') || s.favicon.startsWith('https://'))
      ? s.favicon.trim()
      : undefined;

  return {
    id: `rb-${typeof s.stationuuid === 'string' ? s.stationuuid : idx}`,
    name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : 'Unknown Station',
    url: streamUrl,
    genre,
    formatLabel,
    description:
      typeof s.homepage === 'string' && s.homepage.trim()
        ? s.homepage.trim().replace(/^https?:\/\//i, '')
        : `${location}${bitrate ? ` · ${bitrate} ${codec}` : ''}`,
    location,
    language,
    votes: typeof s.votes === 'number' ? s.votes : 0,
    iconUrl: favicon,
    isHls,
  };
}

/**
 * Query Radio-Browser open directory (35,000+ live stations, backing VRadio & TuneIn search).
 * Tries multiple mirrors and prefers direct Icecast/Shoutcast streams (non-HLS) for Daphile LMS compatibility.
 */
export async function searchRadioBrowserStations(
  opts: RadioBrowserSearchOptions = {}
): Promise<RadioStationItem[]> {
  const params = new URLSearchParams();
  params.set('limit', String(opts.limit ?? 80));
  params.set('order', 'clickcount');
  params.set('reverse', 'true');
  params.set('hidebroken', 'true');

  const q = opts.query?.trim();
  if (q) {
    params.set('name', q);
  }
  if (opts.tag?.trim()) {
    params.set('tag', opts.tag.trim().toLowerCase());
  }
  if (opts.countryCode?.trim()) {
    params.set('countrycode', opts.countryCode.trim().toUpperCase());
  } else if (opts.country?.trim()) {
    params.set('country', opts.country.trim());
  }
  if (opts.language?.trim()) {
    params.set('language', opts.language.trim().toLowerCase());
  }

  for (const mirror of RADIO_BROWSER_MIRRORS) {
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 6500);
      const res = await fetch(`${mirror}/json/stations/search?${params.toString()}`, {
        signal: controller.signal,
      });
      window.clearTimeout(timeout);
      if (!res.ok) continue;

      const data = await res.json();
      if (!Array.isArray(data)) continue;

      const mapped = data
        .map((item, idx) => mapRadioBrowserStation(item as Record<string, unknown>, idx))
        .filter((item): item is RadioStationItem => item !== null);

      // Prefer direct non-HLS streams so Daphile/LMS plays them out-of-the-box without needing HLS transcoding
      const direct = mapped.filter((s) => !s.isHls);
      const hls = mapped.filter((s) => s.isHls);
      const ordered = direct.length > 0 ? [...direct, ...hls.slice(0, 6)] : mapped;

      // Deduplicate by resolved URL
      const deduped: RadioStationItem[] = [];
      const seenUrls = new Set<string>();
      for (const st of ordered) {
        if (seenUrls.has(st.url)) continue;
        seenUrls.add(st.url);
        deduped.push(st);
      }
      return deduped;
    } catch {
      // Try next Radio-Browser mirror
    }
  }

  return [];
}
