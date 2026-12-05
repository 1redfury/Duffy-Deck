import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Headphones,
  ListMusic,
  Lock,
  Maximize2,
  Moon,
  Play,
  Sliders,
  Trash2,
  Unlock,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import type {
  AppView,
  ArtworkTarget,
  AudioOptionsConfig,
  AudioTrack,
  DaphilePlayer,
} from '../types/daphile';
import { formatSampleRate, formatTime } from '../utils/formatters';
import { getPlaybackSourceLabel } from '../services/daphileClient';
import { AlbumCover } from './AlbumCover';
import { StereoAnalyzerPanel } from './StereoAnalyzerPanel';
import { TransportBar } from './TransportBar';

interface StudioDeckViewProps {
  player: DaphilePlayer | undefined;
  track: AudioTrack | null;
  queue: AudioTrack[];
  audioOptions: AudioOptionsConfig;
  getArtworkFor: (item?: ArtworkTarget) => string | undefined;
  onJumpToIndex: (index: number) => void;
  onMoveQueueItem: (from: number, to: number) => void;
  onRemoveQueueItem: (index: number) => void;
  onClearQueue: () => void;
  onSaveQueueAsPlaylist: (name: string) => Promise<unknown> | void;
  onUpdateAudioOptions: (patch: Partial<AudioOptionsConfig>) => void;
  onNavigate: (view: AppView) => void;
  onOpenKiosk: () => void;
  onTogglePlayPause: () => void;
  onStop: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onCycleRepeat: () => void;
  onCycleShuffle: () => void;
}

export function StudioDeckView({
  player,
  track,
  queue,
  audioOptions,
  getArtworkFor,
  onJumpToIndex,
  onMoveQueueItem,
  onRemoveQueueItem,
  onClearQueue,
  onSaveQueueAsPlaylist,
  onUpdateAudioOptions,
  onNavigate,
  onOpenKiosk,
  onTogglePlayPause,
  onStop,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onCycleRepeat,
  onCycleShuffle,
}: StudioDeckViewProps) {
  const [queueFilter, setQueueFilter] = useState('');
  const [saveOpen, setSaveOpen] = useState(false);
  const [playlistName, setPlaylistName] = useState('');
  const [savingPlaylist, setSavingPlaylist] = useState(false);

  const handleSavePlaylistSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = playlistName.trim();
    if (!clean) return;
    setSavingPlaylist(true);
    try {
      await onSaveQueueAsPlaylist(clean);
      setPlaylistName('');
      setSaveOpen(false);
    } finally {
      setSavingPlaylist(false);
    }
  };

  const totalQueueSeconds = useMemo(
    () => queue.reduce((acc, t) => acc + (t.duration || 0), 0),
    [queue]
  );

  const filteredQueue = useMemo(() => {
    const q = queueFilter.trim().toLowerCase();
    return queue
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.artist.toLowerCase().includes(q) ||
          item.album.toLowerCase().includes(q)
        );
      });
  }, [queue, queueFilter]);

  const curIdx = player?.playlistCurIndex ?? 0;
  const sourceLabel = getPlaybackSourceLabel(track);

  return (
    <div className="p-2.5 sm:p-3 lg:p-3.5 max-w-[1440px] mx-auto flex flex-col gap-2 lg:gap-2.5 md:[@media(min-height:480px)]:h-full md:[@media(min-height:480px)]:overflow-hidden">
      {/* Main Split: Left Studio Stage + Right Live Queue */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 lg:gap-3.5 items-stretch md:[@media(min-height:480px)]:flex-1 md:[@media(min-height:480px)]:min-h-0">
        {/* Left 6 cols: Now Playing Focal Stage */}
        <div className="md:col-span-6 flex min-h-0">
          <section className="w-full h-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-2.5 lg:p-3.5 flex items-center overflow-y-auto">
            <div className="w-full flex flex-col gap-2 lg:gap-2.5">
              <div className="flex flex-row gap-3 sm:gap-4 items-center">
                <div className="w-24 sm:w-28 md:w-[clamp(112px,18dvh,176px)] [@media(min-height:680px)]:md:w-[clamp(132px,20dvh,198px)] [@media(min-height:820px)]:lg:w-[clamp(152px,21dvh,220px)] shrink-0">
                  <AlbumCover
                    src={track ? getArtworkFor(track) : undefined}
                    alt={track ? `${track.album} cover artwork` : 'No album playing'}
                    sizeClass="w-full aspect-square"
                    roundedClass="rounded-xl"
                  />
                </div>

                <div className="flex-1 min-w-0 space-y-1 [@media(min-height:680px)]:space-y-1.5">
                  <div className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">
                    {sourceLabel}
                    {' · '}
                    {player?.mode === 'play'
                      ? 'Playing'
                      : player?.mode === 'pause'
                      ? 'Paused'
                      : 'Standby'}
                  </div>

                  <h1 className="font-display text-base sm:text-lg lg:text-xl xl:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100 [text-wrap:balance] line-clamp-2">
                    {track ? track.title : 'Queue Empty'}
                  </h1>

                  <div className="text-xs sm:text-sm lg:text-base text-zinc-700 dark:text-zinc-300 font-medium truncate">
                    {track ? track.artist : 'Select an album or stream from the Library'}
                  </div>

                  {track && (
                    <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {track.album}
                      {track.year ? ` · ${track.year}` : ''}
                      {track.genre ? ` · ${track.genre}` : ''}
                    </div>
                  )}
                </div>
              </div>

                {/* Unboxed Technical Audio Spec & Output Line */}
                {track && (
                  <div className="pt-2 border-t border-zinc-200/80 dark:border-zinc-800 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono text-zinc-700 dark:text-zinc-200 tabular-nums">
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">{track.format}</span>
                      <span className="text-zinc-400" aria-hidden="true">/</span>
                      <span>{track.samplesize === 1 ? '1-bit DSD' : `${track.samplesize}-bit PCM`}</span>
                      <span className="text-zinc-400" aria-hidden="true">/</span>
                      <span>{formatSampleRate(track.samplerate)}</span>
                      {track.bitrate && (
                        <>
                          <span className="text-zinc-400" aria-hidden="true">·</span>
                          <span>{track.bitrate}</span>
                        </>
                      )}
                      <span className="text-zinc-400" aria-hidden="true">·</span>
                      <span>{track.channels || 2}ch</span>
                      {track.dynamicRange && (
                        <>
                          <span className="text-zinc-400" aria-hidden="true">·</span>
                          <span>DR{track.dynamicRange}</span>
                        </>
                      )}
                      {track.replayGainDb !== undefined && (
                        <>
                          <span className="text-zinc-400" aria-hidden="true">·</span>
                          <span>RG {track.replayGainDb > 0 ? `+${track.replayGainDb}` : track.replayGainDb} dB</span>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span className="font-mono truncate">
                        {player?.dacLabel || 'ALSA Direct'} · {queue.length > 0 ? `Track ${curIdx + 1} of ${queue.length}` : 'No Queue'}
                      </span>
                      {queue.length > curIdx + 1 && (
                        <span className="truncate">
                          Next: <strong className="font-medium text-zinc-700 dark:text-zinc-300">{queue[curIdx + 1].title}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                )}

              {/* Quick Studio Controls (Unavailable in stock Daphile main view) */}
              <div className="pt-0.5 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateAudioOptions({ bitPerfectMode: !audioOptions.bitPerfectMode })
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
                    audioOptions.bitPerfectMode
                      ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                      : 'bg-zinc-100 dark:bg-zinc-800/70 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
                  }`}
                >
                  {audioOptions.bitPerfectMode ? (
                    <Lock className="w-3 h-3" />
                  ) : (
                    <Unlock className="w-3 h-3" />
                  )}
                  {audioOptions.bitPerfectMode ? 'Bit-Perfect Locked' : 'Bit-Perfect Off'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateAudioOptions({
                      bitPerfectMode: false,
                      headphoneCrossfeed:
                        audioOptions.headphoneCrossfeed === 'off' ? 'meier' : 'off',
                    })
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
                    !audioOptions.bitPerfectMode && audioOptions.headphoneCrossfeed !== 'off'
                      ? 'bg-amber-500/10 border-amber-500/40 text-amber-600 dark:text-amber-400'
                      : 'bg-zinc-100 dark:bg-zinc-800/70 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Headphones className="w-3 h-3" />
                  {!audioOptions.bitPerfectMode && audioOptions.headphoneCrossfeed !== 'off'
                    ? `Crossfeed: ${audioOptions.headphoneCrossfeed}`
                    : 'Crossfeed: Off'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateAudioOptions({
                      sleepTimerMinutes: audioOptions.sleepTimerMinutes ? null : 30,
                    })
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
                    audioOptions.sleepTimerMinutes
                      ? 'bg-amber-500/10 border-amber-500/40 text-amber-600 dark:text-amber-400'
                      : 'bg-zinc-100 dark:bg-zinc-800/70 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Moon className="w-3 h-3" />
                  {audioOptions.sleepTimerMinutes
                    ? `Sleep ${audioOptions.sleepTimerMinutes}m`
                    : 'Sleep Off'}
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('audio')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                >
                  <Sliders className="w-3 h-3" />
                  All DSP & ALSA Options
                </button>

                <button
                  type="button"
                  onClick={onOpenKiosk}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
                >
                  <Maximize2 className="w-3 h-3" />
                  Display / Kiosk
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Right 6 cols: Live Play Queue */}
        <div className="md:col-span-6 flex min-h-0">
          <section className="w-full h-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] flex flex-col max-h-[300px] md:[@media(min-height:480px)]:max-h-none md:[@media(min-height:480px)]:min-h-0">
          <div className="p-2.5 lg:p-3 border-b border-zinc-200 dark:border-zinc-800 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ListMusic className="w-4 h-4 text-amber-500" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Play Queue
                </h2>
                <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  {queue.length} tracks · {formatTime(totalQueueSeconds)}
                </span>
              </div>

              {queue.length > 0 && (
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSaveOpen((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    Save Playlist
                  </button>
                  <button
                    type="button"
                    onClick={onClearQueue}
                    className="text-xs text-zinc-500 hover:text-red-500 transition-colors whitespace-nowrap"
                  >
                    Clear Queue
                  </button>
                </div>
              )}
            </div>

            {saveOpen && queue.length > 0 && (
              <form onSubmit={handleSavePlaylistSubmit} className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  required
                  value={playlistName}
                  onChange={(e) => setPlaylistName(e.target.value)}
                  placeholder="Playlist name (e.g. Evening Jazz Mix)"
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-amber-500/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
                <button
                  type="submit"
                  disabled={!playlistName.trim() || savingPlaylist}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 disabled:opacity-40 whitespace-nowrap"
                >
                  {savingPlaylist ? 'Saving...' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => setSaveOpen(false)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"
                >
                  Cancel
                </button>
              </form>
            )}

            <input
              type="search"
              value={queueFilter}
              onChange={(e) => setQueueFilter(e.target.value)}
              placeholder="Filter queue tracks..."
              className="w-full px-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
            />
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/70">
            {filteredQueue.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-zinc-500 dark:text-zinc-400">
                  {queue.length === 0
                    ? 'The playback queue is empty.'
                    : 'No queued tracks match your filter.'}
                </p>
                {queue.length === 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('library')}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950"
                  >
                    Browse Music Library
                  </button>
                )}
              </div>
            ) : (
              filteredQueue.map(({ item, idx }) => {
                const isCurrent = idx === curIdx;
                return (
                  <div
                    key={`${item.id}-${idx}`}
                    className={`flex items-center gap-2.5 px-3 py-1.5 transition-colors ${
                      isCurrent
                        ? 'bg-amber-500/8 dark:bg-amber-500/10'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onJumpToIndex(idx)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-amber-500 rounded"
                    >
                      <span className="w-5 text-xs font-mono tabular-nums text-zinc-400 shrink-0">
                        {isCurrent ? (
                          <Play className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                        ) : (
                          idx + 1
                        )}
                      </span>
                      <AlbumCover
                        src={getArtworkFor(item)}
                        alt={item.album}
                        sizeClass="w-9 h-9"
                        roundedClass="rounded"
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-xs font-semibold truncate ${
                            isCurrent
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-zinc-900 dark:text-zinc-100'
                          }`}
                        >
                          {item.title}
                        </div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {item.artist} · {item.format} {formatSampleRate(item.samplerate)}
                        </div>
                      </div>
                    </button>

                    <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                      {item.duration > 0 ? formatTime(item.duration) : 'LIVE'}
                    </span>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onMoveQueueItem(idx, idx - 1)}
                        disabled={idx === 0}
                        aria-label="Move track up"
                        className="p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 disabled:opacity-25"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onMoveQueueItem(idx, idx + 1)}
                        disabled={idx === queue.length - 1}
                        aria-label="Move track down"
                        className="p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 disabled:opacity-25"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveQueueItem(idx)}
                        aria-label="Remove track from queue"
                        className="p-1 text-zinc-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          </section>
        </div>
      </div>

      {/* Stereo 15-Band Spectrum Analyzer & VU Meter */}
      <StereoAnalyzerPanel
        player={player}
        track={track}
        audioOptions={audioOptions}
        fitViewport
      />

      {/* Inline Player Transport directly beneath Spectrum / VU Meter */}
      <TransportBar
        variant="inline"
        player={player}
        track={track}
        artworkSrc={track ? getArtworkFor(track) : undefined}
        audioOptions={audioOptions}
        onTogglePlayPause={onTogglePlayPause}
        onStop={onStop}
        onPrev={onPrev}
        onNext={onNext}
        onSeek={onSeek}
        onVolumeChange={onVolumeChange}
        onToggleMute={onToggleMute}
        onCycleRepeat={onCycleRepeat}
        onCycleShuffle={onCycleShuffle}
        onOpenDeck={() => onNavigate('deck')}
      />
    </div>
  );
}
