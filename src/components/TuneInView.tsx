import {
  Compass,
  Globe,
  Heart,
  Languages,
  Link as LinkIcon,
  Loader2,
  MapPin,
  MessageSquare,
  Mic,
  Music,
  Newspaper,
  Play,
  Plus,
  Radio,
  Search,
  Trophy,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { TUNEIN_CATEGORIES, type TuneInCategoryId, type TuneInStation } from '../data/tuneinCategories';
import {
  POPULAR_COUNTRIES,
  POPULAR_LANGUAGES,
  RADIO_FG_STATIONS,
  RADIO_RECORD_STATIONS,
  VRADIO_QUICK_TAGS,
  searchRadioBrowserStations,
  type RadioStationItem,
} from '../services/radioDirectory';
import type { FavoriteStream } from '../types/daphile';

interface TuneInViewProps {
  favorites: FavoriteStream[];
  onPlayStream: (url: string, title: string) => void;
  onSaveStream: (stream: Omit<FavoriteStream, 'id'>) => void;
  onDeleteStream?: (id: string) => void;
}

const RADIO_RECORD_GENRES = [
  'ALL',
  'HOUSE',
  'TECHNO',
  'TRANCE',
  'DRUM',
  'CHILL',
  'BASS',
  'POP',
  'ROCK',
  'OLDSCHOOL',
  'RAP/URBAN',
  'HARD',
];

function StationArtwork({ iconUrl, name }: { iconUrl?: string; name: string }) {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [iconUrl]);

  return (
    <div className="w-12 h-12 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#0D0F13] flex items-center justify-center shrink-0 overflow-hidden">
      {iconUrl && !broken ? (
        <img
          src={iconUrl}
          alt={name}
          loading="lazy"
          onError={() => setBroken(true)}
          className="w-full h-full object-cover bg-white/95"
        />
      ) : (
        <Radio className="w-5 h-5 text-amber-500" />
      )}
    </div>
  );
}

export function TuneInView({
  favorites,
  onPlayStream,
  onSaveStream,
  onDeleteStream,
}: TuneInViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<TuneInCategoryId>('vradio');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedCountry, setSelectedCountry] = useState('RO');
  const [selectedLanguage, setSelectedLanguage] = useState('romanian');
  const [selectedTag, setSelectedTag] = useState('');
  const [rrGenreFilter, setRrGenreFilter] = useState('ALL');
  const [customUrl, setCustomUrl] = useState('');
  const [customName, setCustomName] = useState('');
  const [liveStations, setLiveStations] = useState<RadioStationItem[]>([]);
  const [loadingLive, setLoadingLive] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 320);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const getCategoryIcon = (iconName: string) => {
    switch (iconName) {
      case 'Heart':
        return <Heart className="w-4 h-4 text-rose-500" />;
      case 'Radio':
        return <Radio className="w-4 h-4 text-amber-500" />;
      case 'Music':
        return <Music className="w-4 h-4 text-purple-500" />;
      case 'Globe':
        return <Globe className="w-4 h-4 text-blue-500" />;
      case 'MapPin':
        return <MapPin className="w-4 h-4 text-emerald-500" />;
      case 'Trophy':
        return <Trophy className="w-4 h-4 text-yellow-500" />;
      case 'Newspaper':
        return <Newspaper className="w-4 h-4 text-indigo-500" />;
      case 'MessageSquare':
        return <MessageSquare className="w-4 h-4 text-teal-500" />;
      case 'Compass':
        return <Compass className="w-4 h-4 text-orange-500" />;
      case 'Languages':
        return <Languages className="w-4 h-4 text-violet-500" />;
      case 'Mic':
        return <Mic className="w-4 h-4 text-pink-500" />;
      case 'Search':
        return <Search className="w-4 h-4 text-sky-500" />;
      case 'Link':
        return <LinkIcon className="w-4 h-4 text-amber-400" />;
      default:
        return <Radio className="w-4 h-4 text-amber-500" />;
    }
  };

  const favoriteByUrl = useMemo(() => {
    const map = new Map<string, FavoriteStream>();
    for (const f of favorites) {
      map.set(f.url.trim(), f);
    }
    return map;
  }, [favorites]);

  const favoriteStations: TuneInStation[] = useMemo(() => {
    return favorites.map((f) => ({
      id: f.id,
      name: f.name,
      url: f.url,
      category: 'my_presets',
      genre: f.genre || 'Saved Preset',
      formatLabel: f.formatLabel || 'Stream',
      description: f.description || f.url,
      iconUrl: f.iconUrl,
    }));
  }, [favorites]);

  const isLiveDirectoryCategory =
    selectedCategory === 'vradio' ||
    selectedCategory === 'search_tunein' ||
    selectedCategory === 'local' ||
    selectedCategory === 'music' ||
    selectedCategory === 'sports' ||
    selectedCategory === 'news' ||
    selectedCategory === 'talk' ||
    selectedCategory === 'location' ||
    selectedCategory === 'language' ||
    selectedCategory === 'podcasts';

  // Fetch live stations from Radio-Browser (35,000+ stations) for VRadio & TuneIn directory modes
  useEffect(() => {
    if (!isLiveDirectoryCategory) {
      setLoadingLive(false);
      return;
    }

    let active = true;
    const fetchDirectory = async () => {
      setLoadingLive(true);
      const opts: Parameters<typeof searchRadioBrowserStations>[0] = {
        query: debouncedQuery || undefined,
        limit: 80,
      };

      if (selectedCategory === 'vradio') {
        if (selectedTag) opts.tag = selectedTag;
        if (selectedCountry && selectedCountry !== 'ALL') opts.countryCode = selectedCountry;
      } else if (selectedCategory === 'local') {
        opts.countryCode = selectedCountry && selectedCountry !== 'ALL' ? selectedCountry : 'RO';
      } else if (selectedCategory === 'music') {
        opts.tag = selectedTag || 'music';
      } else if (selectedCategory === 'sports') {
        opts.tag = 'sports';
      } else if (selectedCategory === 'news') {
        opts.tag = 'news';
      } else if (selectedCategory === 'talk') {
        opts.tag = 'talk';
      } else if (selectedCategory === 'podcasts') {
        opts.tag = 'podcast';
      } else if (selectedCategory === 'location') {
        opts.countryCode = selectedCountry && selectedCountry !== 'ALL' ? selectedCountry : 'RO';
      } else if (selectedCategory === 'language') {
        opts.language = selectedLanguage || 'romanian';
      }

      const results = await searchRadioBrowserStations(opts);
      if (active) {
        setLiveStations(results);
        setLoadingLive(false);
      }
    };

    void fetchDirectory();
    return () => {
      active = false;
    };
  }, [
    debouncedQuery,
    isLiveDirectoryCategory,
    selectedCategory,
    selectedCountry,
    selectedLanguage,
    selectedTag,
  ]);

  const displayedStations: TuneInStation[] = useMemo(() => {
    const q = searchInput.trim().toLowerCase();

    if (selectedCategory === 'my_presets') {
      if (!q) return favoriteStations;
      return favoriteStations.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.genre.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q)
      );
    }

    if (selectedCategory === 'radiorecord') {
      return RADIO_RECORD_STATIONS.filter((s) => {
        if (rrGenreFilter !== 'ALL' && !s.genre.toUpperCase().includes(rrGenreFilter)) {
          return false;
        }
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.genre.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q)
        );
      }).map((s) => ({ ...s, category: 'radiorecord' as const }));
    }

    if (selectedCategory === 'radiofg') {
      return RADIO_FG_STATIONS.filter((s) => {
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.genre.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q)
        );
      }).map((s) => ({ ...s, category: 'radiofg' as const }));
    }

    if (selectedCategory === 'tunein_url') {
      return favoriteStations.slice(0, 12);
    }

    // For Search TuneIn, also prepend matching Radio FG & Radio Record stations when searching
    const localMatches: TuneInStation[] = [];
    if (selectedCategory === 'search_tunein' && q) {
      for (const s of RADIO_FG_STATIONS) {
        if (s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)) {
          localMatches.push({ ...s, category: 'radiofg' });
        }
      }
      for (const s of RADIO_RECORD_STATIONS) {
        if (s.name.toLowerCase().includes(q) || s.genre.toLowerCase().includes(q)) {
          localMatches.push({ ...s, category: 'radiorecord' });
        }
      }
    }

    const mappedLive: TuneInStation[] = liveStations.map((s) => ({
      id: s.id,
      name: s.name,
      url: s.url,
      category: selectedCategory,
      genre: s.genre,
      formatLabel: s.formatLabel,
      description: s.description,
      iconUrl: s.iconUrl,
      location: s.location,
      language: s.language,
    }));

    return [...localMatches, ...mappedLive];
  }, [favoriteStations, liveStations, rrGenreFilter, searchInput, selectedCategory]);

  const handleSelectCategory = (catId: TuneInCategoryId) => {
    setSelectedCategory(catId);
    if (catId === 'search_tunein') {
      window.setTimeout(() => searchInputRef.current?.focus(), 40);
    } else if (catId === 'tunein_url') {
      window.setTimeout(() => urlInputRef.current?.focus(), 40);
    }
  };

  const handlePlayCustomUrl = (e: FormEvent) => {
    e.preventDefault();
    const url = customUrl.trim();
    if (!url) return;
    onPlayStream(url, customName.trim() || 'TuneIn Custom Stream');
  };

  const handleSaveCustomUrl = () => {
    const url = customUrl.trim();
    if (!url) return;
    onSaveStream({
      name: customName.trim() || 'TuneIn Custom Stream',
      url,
      formatLabel: url.toLowerCase().includes('flac') ? 'FLAC' : 'Stream URL',
      genre: 'TuneIn URL',
      description: url,
    });
    setCustomUrl('');
    setCustomName('');
  };

  const toggleFavorite = (station: TuneInStation) => {
    const existing = favoriteByUrl.get(station.url.trim());
    if (existing) {
      if (onDeleteStream) {
        onDeleteStream(existing.id);
      }
      return;
    }
    onSaveStream({
      name: station.name,
      url: station.url,
      formatLabel: station.formatLabel,
      genre: station.genre,
      description: station.description,
      iconUrl: station.iconUrl,
    });
  };

  const providerCats = TUNEIN_CATEGORIES.filter((c) => c.group === 'provider');
  const tuneinCats = TUNEIN_CATEGORIES.filter((c) => c.group === 'tunein');
  const activeCatMeta = TUNEIN_CATEGORIES.find((c) => c.id === selectedCategory);

  return (
    <div className="p-3 sm:p-4 lg:p-6 max-w-[1440px] mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2.5">
            <Globe className="w-6 h-6 text-amber-500" />
            TuneIn, VRadio, Radio FG & Radio Record
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Direct Daphile playback from VRadio (30,000+ global stations), Radio FG (64 channels), Radio Record (117 channels), and TuneIn categories.
          </p>
        </div>

        {/* Search bar */}
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={
              selectedCategory === 'radiofg'
                ? 'Filter 64 Radio FG channels...'
                : selectedCategory === 'radiorecord'
                ? 'Filter 117 Radio Record channels...'
                : 'Search 30,000+ stations by name...'
            }
            className="w-full pl-9 pr-4 py-2 text-xs sm:text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
          />
        </div>
      </div>

      {/* Group 1: Android Radio Providers */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          Integrated Radio Providers
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {providerCats.map((cat) => {
            const active = selectedCategory === cat.id;
            const badge =
              cat.id === 'radiofg'
                ? `${RADIO_FG_STATIONS.length} ch`
                : cat.id === 'radiorecord'
                ? `${RADIO_RECORD_STATIONS.length} ch`
                : '30,000+';
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleSelectCategory(cat.id)}
                className={`p-3.5 rounded-xl border text-left transition-all flex items-center gap-3 ${
                  active
                    ? 'border-amber-500 bg-amber-500/12 ring-1 ring-amber-500/30'
                    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] hover:border-zinc-300 dark:hover:border-zinc-700'
                }`}
              >
                <div className="p-2.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/80 shrink-0">
                  {getCategoryIcon(cat.iconName)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {cat.title}
                    </span>
                    <span className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 shrink-0">
                      {badge}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                    {cat.description}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Group 2: Daphile TuneIn Menu */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          TuneIn Menu (Daphile)
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-11 gap-2">
          {tuneinCats.map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleSelectCategory(cat.id)}
                title={cat.description}
                className={`px-2.5 py-2.5 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-1.5 ${
                  active
                    ? 'border-amber-500 bg-amber-500/12 ring-1 ring-amber-500/30 text-zinc-900 dark:text-amber-300'
                    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
                }`}
              >
                <div className="p-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/80">
                  {getCategoryIcon(cat.iconName)}
                </div>
                <span className="text-[11px] font-semibold leading-tight line-clamp-1">
                  {cat.title}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Contextual Provider / TuneIn Filters */}
      {(selectedCategory === 'vradio' ||
        selectedCategory === 'location' ||
        selectedCategory === 'local' ||
        selectedCategory === 'music') && (
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 space-y-3">
          {(selectedCategory === 'vradio' ||
            selectedCategory === 'location' ||
            selectedCategory === 'local') && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mr-1">
                Country:
              </span>
              <button
                type="button"
                onClick={() => setSelectedCountry('ALL')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                  selectedCountry === 'ALL'
                    ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300'
                }`}
              >
                Global
              </button>
              {POPULAR_COUNTRIES.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => setSelectedCountry(c.code)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                    selectedCountry === c.code
                      ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}

          {(selectedCategory === 'vradio' || selectedCategory === 'music') && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mr-1">
                Genre / Format:
              </span>
              <button
                type="button"
                onClick={() => setSelectedTag('')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                  selectedTag === ''
                    ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300'
                }`}
              >
                Top Voted
              </button>
              {VRADIO_QUICK_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(tag)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border uppercase transition-colors ${
                    selectedTag === tag
                      ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300'
                  }`}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {selectedCategory === 'language' && (
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mr-1">
            Language:
          </span>
          {POPULAR_LANGUAGES.map((lang) => (
            <button
              key={lang}
              type="button"
              onClick={() => setSelectedLanguage(lang)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border capitalize transition-colors ${
                selectedLanguage === lang
                  ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                  : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300'
              }`}
            >
              {lang}
            </button>
          ))}
        </section>
      )}

      {selectedCategory === 'radiorecord' && (
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mr-1">
            Radio Record Genres:
          </span>
          {RADIO_RECORD_GENRES.map((genre) => (
            <button
              key={genre}
              type="button"
              onClick={() => setRrGenreFilter(genre)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                rrGenreFilter === genre
                  ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                  : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300'
              }`}
            >
              {genre}
            </button>
          ))}
        </section>
      )}

      {/* Tune In URL Custom Stream Form */}
      {selectedCategory === 'tunein_url' && (
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <LinkIcon className="w-4 h-4 text-amber-500" />
            Tune In URL — Play or Save Direct Stream
          </h3>
          <form onSubmit={handlePlayCustomUrl} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              ref={urlInputRef}
              type="url"
              required
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="http://... or https://... (.mp3, .aac, .aacp, .flac, .m3u, .pls)"
              className="sm:col-span-6 px-3 py-2 text-xs sm:text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
            />
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Station Name (optional)"
              className="sm:col-span-3 px-3 py-2 text-xs sm:text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
            />
            <div className="sm:col-span-3 flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 px-3 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 hover:opacity-90 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={handleSaveCustomUrl}
                disabled={!customUrl.trim()}
                className="px-3 py-2 text-xs font-semibold rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Save
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Stations List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-2">
            <span>
              {activeCatMeta?.title || 'Stations'} ({displayedStations.length})
            </span>
            {loadingLive && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500" />}
          </h3>
        </div>

        {loadingLive && displayedStations.length === 0 ? (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-12 text-center text-zinc-500 dark:text-zinc-400 flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-6 h-6 animate-spin text-amber-500" />
            <p className="text-sm">Loading live stations from VRadio / TuneIn global directory...</p>
          </div>
        ) : displayedStations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 p-8 text-center text-zinc-500 dark:text-zinc-400">
            No radio stations found matching your filter. Try clearing the search box or choosing another country/genre.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {displayedStations.map((station) => {
              const isSaved = favoriteByUrl.has(station.url.trim());
              return (
                <div
                  key={station.id}
                  className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 flex flex-col justify-between gap-3 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <StationArtwork iconUrl={station.iconUrl} name={station.name} />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {station.name}
                        </h4>
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0">
                          {station.formatLabel}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-1">
                        {station.description}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400 pt-0.5">
                        <span className="font-medium text-zinc-600 dark:text-zinc-300 truncate max-w-[180px]">
                          {station.genre}
                        </span>
                        {station.location && <span className="truncate">· {station.location}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800/80">
                    <button
                      type="button"
                      onClick={() => onPlayStream(station.url, station.name)}
                      className="flex-1 py-2 px-3 rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 font-semibold text-xs hover:opacity-90 transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Play Station
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFavorite(station)}
                      title={isSaved ? 'Remove from Favorites' : 'Save to My Presets / Favorites'}
                      className={`px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors flex items-center gap-1 ${
                        isSaved
                          ? 'border-rose-500/40 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20'
                          : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isSaved ? 'fill-rose-500 text-rose-500' : 'text-rose-500'}`} />
                      <span>{isSaved ? 'Saved' : 'Save'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
