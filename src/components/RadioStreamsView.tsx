import { Edit3, ExternalLink, Heart, Play, Plus, Radio, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  RADIO_PARADISE_CHANNELS,
  RADIO_PARADISE_FORMATS,
  RADIO_PARADISE_ICON_URL,
  RADIO_PARADISE_STREAM_LINKS_URL,
  resolveRadioParadiseStream,
  type RadioParadiseChannelId,
  type RadioParadiseFormatId,
} from '../data/radioParadiseStreams';
import type { FavoriteStream } from '../types/daphile';

interface RadioStreamsViewProps {
  favorites: FavoriteStream[];
  onPlayStream: (url: string, title: string) => void;
  onSaveStream: (stream: Omit<FavoriteStream, 'id'>) => void;
  onDeleteStream: (id: string) => void;
  onUpdateStream: (stream: FavoriteStream) => void;
  onToggleFavorite: (id: string) => void;
}

function isRadioStationFavorited(station: FavoriteStream): boolean {
  return station.isFavorite ?? !station.isBuiltIn;
}

function StationIcon({ iconUrl, name }: { iconUrl?: string; name: string }) {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [iconUrl]);

  return (
    <div className="w-12 h-12 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#0D0F13] flex items-center justify-center overflow-hidden shrink-0">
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

export function RadioStreamsView({
  favorites,
  onPlayStream,
  onSaveStream,
  onDeleteStream,
  onUpdateStream,
  onToggleFavorite,
}: RadioStreamsViewProps) {
  const [streamUrl, setStreamUrl] = useState('');
  const [streamName, setStreamName] = useState('');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'all' | 'favorites'>('all');
  const [rpChannel, setRpChannel] = useState<RadioParadiseChannelId>('main');
  const [rpFormat, setRpFormat] = useState<RadioParadiseFormatId>('flacm');
  const [editingStation, setEditingStation] = useState<FavoriteStream | null>(null);

  const rpResolved = useMemo(
    () => resolveRadioParadiseStream(rpChannel, rpFormat),
    [rpChannel, rpFormat]
  );

  const radioFavoritesCount = useMemo(
    () => favorites.filter(isRadioStationFavorited).length,
    [favorites]
  );

  const filteredFavorites = useMemo(() => {
    const q = search.trim().toLowerCase();
    return favorites.filter((s) => {
      if (viewMode === 'favorites' && !isRadioStationFavorited(s)) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.genre.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
      );
    });
  }, [favorites, search, viewMode]);

  const handleLaunch = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = streamUrl.trim();
    if (!trimmed) return;
    onPlayStream(trimmed, streamName.trim() || 'Direct Network Stream');
  };

  const handleSave = () => {
    const trimmed = streamUrl.trim();
    if (!trimmed) return;
    onSaveStream({
      name: streamName.trim() || 'Custom Lossless Stream',
      url: trimmed,
      formatLabel: trimmed.toLowerCase().includes('flac') ? 'FLAC Lossless' : 'Network Audio',
      genre: 'Custom Stream',
      description: trimmed,
    });
    setStreamUrl('');
    setStreamName('');
  };

  const handleSaveRadioParadise = () => {
    onSaveStream({
      name: rpResolved.stationTitle,
      url: rpResolved.url,
      formatLabel: rpResolved.format.label,
      genre: 'Radio Paradise · Eclectic',
      description: `${rpResolved.channel.name} · ${rpResolved.format.badge}`,
      iconUrl: RADIO_PARADISE_ICON_URL,
    });
  };

  const handleUpdateSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingStation) return;
    onUpdateStream(editingStation);
    setEditingStation(null);
  };

  return (
    <div className="p-3 sm:p-4 lg:p-6 max-w-[1440px] mx-auto space-y-4 lg:space-y-6">
      <div className="space-y-1 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100">
          Radio, FLAC Streams & Favorites
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Launch lossless FLAC internet broadcasts, Icecast endpoints, or saved Daphile favorites directly to the active audio zone.
        </p>
      </div>

      {/* Radio Paradise — Official Channel & Stream Selector */}
      <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <StationIcon iconUrl={RADIO_PARADISE_ICON_URL} name="Radio Paradise" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Radio Paradise — Stream Selector
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Select mix channel & exact stream format (FLAC + Metadata, FLAC Pure, AAC, MP3)
              </p>
            </div>
          </div>

          <a
            href={RADIO_PARADISE_STREAM_LINKS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
          >
            Official Stream Links
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Channels */}
          <div className="lg:col-span-6 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              1. Channel Mix
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {RADIO_PARADISE_CHANNELS.map((ch) => {
                const active = rpResolved.channel.id === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setRpChannel(ch.id);
                      if (rpFormat === 'aac64' && !ch.hasAac64) {
                        setRpFormat('flacm');
                      }
                    }}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                      active
                        ? 'border-amber-500 bg-amber-500/12 text-zinc-900 dark:text-amber-300'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <div className="text-xs font-semibold truncate">{ch.name}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Formats */}
          <div className="lg:col-span-6 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              2. Stream Quality & Metadata
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {RADIO_PARADISE_FORMATS.map((fmt) => {
                const disabled = fmt.id === 'aac64' && !rpResolved.channel.hasAac64;
                const active = rpResolved.format.id === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => setRpFormat(fmt.id)}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      active
                        ? 'border-amber-500 bg-amber-500/12 text-zinc-900 dark:text-amber-300'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <div className="text-xs font-semibold truncate">{fmt.label}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Resolved Stream Bar */}
        <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {rpResolved.stationTitle}
              </span>
              <span className="font-mono text-amber-600 dark:text-amber-400">
                {rpResolved.format.badge}
              </span>
            </div>
            <div
              title={rpResolved.url}
              className="text-xs font-mono text-zinc-500 dark:text-zinc-400 truncate"
            >
              {rpResolved.url} · {rpResolved.format.note}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onPlayStream(rpResolved.url, rpResolved.stationTitle)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 hover:opacity-90 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Play Stream
            </button>
            <button
              type="button"
              onClick={handleSaveRadioParadise}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Save
            </button>
          </div>
        </div>
      </section>

      {/* Direct Stream Launcher */}
      <form
        onSubmit={handleLaunch}
        className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-amber-500" />
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Direct Stream URL Launcher
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="url"
            required
            value={streamUrl}
            onChange={(e) => setStreamUrl(e.target.value)}
            placeholder="http://stream.radioparadise.com/flacm"
            className="md:col-span-6 px-3.5 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          />
          <input
            type="text"
            value={streamName}
            onChange={(e) => setStreamName(e.target.value)}
            placeholder="Station label (optional)"
            className="md:col-span-3 px-3.5 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          />
          <div className="md:col-span-3 flex items-center gap-2">
            <button
              type="submit"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 hover:opacity-90 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Play Stream
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={!streamUrl.trim()}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Save
            </button>
          </div>
        </div>
      </form>

      {/* Station Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                viewMode === 'all'
                  ? 'bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 font-semibold'
                  : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              All Stations ({favorites.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('favorites')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors ${
                viewMode === 'favorites'
                  ? 'bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 font-semibold'
                  : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <Heart className="w-3.5 h-3.5" />
              Radio Favorites ({radioFavoritesCount})
            </button>
          </div>
          <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
            {filteredFavorites.length} shown
          </span>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter stations or folders..."
            aria-label="Filter radio stations"
            className="w-full pl-8 pr-8 py-1.5 text-xs rounded-lg bg-white dark:bg-[#13161B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear station filter"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Saved & Curated Streams */}
      {filteredFavorites.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
          {viewMode === 'favorites'
            ? 'No Radio Favorites starred yet. Click the heart icon on any station card to add it to Radio Favorites.'
            : 'No radio stations match your current filter.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredFavorites.map((station) => {
            const isFav = isRadioStationFavorited(station);
            return (
              <div
                key={station.id}
                className="min-w-0 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 sm:p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3.5 min-w-0">
                  <div className="flex items-start gap-3 min-w-0">
                    <StationIcon iconUrl={station.iconUrl} name={station.name} />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-[11px] font-mono text-amber-600 dark:text-amber-400 truncate">
                        {station.formatLabel}
                      </div>
                      <h3 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 leading-snug line-clamp-2 break-words">
                        {station.name}
                      </h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 break-words">
                        {station.genre}
                        {station.description && station.description !== station.url
                          ? ` · ${station.description}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(station.id)}
                      aria-label={isFav ? `Remove ${station.name} from favorites` : `Add ${station.name} to favorites`}
                      title={isFav ? 'Remove from Radio Favorites' : 'Add to Radio Favorites'}
                      className={`p-1.5 transition-colors ${
                        isFav
                          ? 'text-rose-500 hover:text-rose-600'
                          : 'text-zinc-400 hover:text-rose-500'
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingStation({ ...station })}
                      aria-label={`Edit ${station.name}`}
                      className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteStream(station.id)}
                      aria-label={`Delete ${station.name}`}
                      className="p-1.5 text-zinc-400 hover:text-red-500 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 min-w-0">
                  <span
                    title={station.url}
                    className="min-w-0 flex-1 text-[11px] font-mono text-zinc-400 truncate"
                  >
                    {station.url}
                  </span>
                  <button
                    type="button"
                    onClick={() => onPlayStream(station.url, station.name)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    Tune In
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Station Modal */}
      {editingStation && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Radio Station"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
        >
          <form
            onSubmit={handleUpdateSubmit}
            className="w-full max-w-lg rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-amber-500" />
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  Edit Radio Station
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingStation(null)}
                aria-label="Close modal"
                className="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-zinc-700 dark:text-zinc-300">Station Name</label>
                <input
                  type="text"
                  required
                  value={editingStation.name}
                  onChange={(e) => setEditingStation({ ...editingStation, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-zinc-700 dark:text-zinc-300">Stream URL</label>
                <input
                  type="url"
                  required
                  value={editingStation.url}
                  onChange={(e) => setEditingStation({ ...editingStation, url: e.target.value })}
                  className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-zinc-700 dark:text-zinc-300">Format Label</label>
                  <input
                    type="text"
                    value={editingStation.formatLabel}
                    onChange={(e) => setEditingStation({ ...editingStation, formatLabel: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-zinc-700 dark:text-zinc-300">Genre / Category</label>
                  <input
                    type="text"
                    value={editingStation.genre}
                    onChange={(e) => setEditingStation({ ...editingStation, genre: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-zinc-700 dark:text-zinc-300">Description</label>
                <input
                  type="text"
                  value={editingStation.description}
                  onChange={(e) => setEditingStation({ ...editingStation, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-zinc-700 dark:text-zinc-300">Station Icon URL (optional)</label>
                <input
                  type="url"
                  value={editingStation.iconUrl || ''}
                  onChange={(e) => setEditingStation({ ...editingStation, iconUrl: e.target.value })}
                  className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditingStation(null)}
                className="px-4 py-2 font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 hover:opacity-95"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
