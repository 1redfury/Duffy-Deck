import { ExternalLink, Play, Plus, Radio, Search, X } from 'lucide-react';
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
}: RadioStreamsViewProps) {
  const [streamUrl, setStreamUrl] = useState('');
  const [streamName, setStreamName] = useState('');
  const [search, setSearch] = useState('');
  const [rpChannel, setRpChannel] = useState<RadioParadiseChannelId>('main');
  const [rpFormat, setRpFormat] = useState<RadioParadiseFormatId>('flacm');

  const rpResolved = useMemo(
    () => resolveRadioParadiseStream(rpChannel, rpFormat),
    [rpChannel, rpFormat]
  );

  const filteredFavorites = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return favorites;
    return favorites.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.genre.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
    );
  }, [favorites, search]);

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
        <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
          {filteredFavorites.length} {filteredFavorites.length === 1 ? 'station' : 'stations'}
        </span>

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
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredFavorites.map((station) => (
          <div
            key={station.id}
            className="min-w-0 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 sm:p-5 flex flex-col justify-between gap-4"
          >
            <div className="flex items-start gap-3.5 min-w-0">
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
        ))}
      </div>
    </div>
  );
}
