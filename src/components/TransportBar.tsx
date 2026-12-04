import {
  Lock,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AudioOptionsConfig, AudioTrack, DaphilePlayer } from '../types/daphile';
import { formatTime, formatTrackSpec, volumeToDb } from '../utils/formatters';
import { AlbumCover } from './AlbumCover';

interface TransportBarProps {
  variant?: 'footer' | 'inline';
  player: DaphilePlayer | undefined;
  track: AudioTrack | null;
  artworkSrc?: string;
  audioOptions: AudioOptionsConfig;
  onTogglePlayPause: () => void;
  onStop: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onCycleRepeat: () => void;
  onCycleShuffle: () => void;
  onOpenDeck: () => void;
}

export function TransportBar({
  variant = 'footer',
  player,
  track,
  artworkSrc,
  audioOptions,
  onTogglePlayPause,
  onStop,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onCycleRepeat,
  onCycleShuffle,
  onOpenDeck,
}: TransportBarProps) {
  const isPlaying = player?.mode === 'play';
  const duration = track?.duration || player?.duration || 0;
  const elapsed = Math.min(player?.time || 0, duration || player?.time || 0);
  const progressPct = duration > 0 ? Math.min(100, (elapsed / duration) * 100) : 0;
  const isFixedVol =
    audioOptions.bitPerfectMode || audioOptions.volumeControlMode === 'fixed_bitperfect';

  const isInline = variant === 'inline';

  const transportControls = (
    <div className={`flex-1 min-w-0 flex flex-col items-center gap-1.5 ${isInline ? 'w-full' : 'max-w-xl'}`}>
      <div className="flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onCycleShuffle}
          title={`Shuffle: ${player?.shuffle === 1 ? 'Tracks' : player?.shuffle === 2 ? 'Albums' : 'Off'}`}
          aria-label="Toggle shuffle"
          className={`p-2 rounded-lg transition-colors ${
            (player?.shuffle ?? 0) > 0
              ? 'text-amber-500 bg-amber-500/10'
              : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
          }`}
        >
          <Shuffle className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onPrev}
          aria-label="Previous track"
          className="p-2 rounded-lg text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <SkipBack className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onTogglePlayPause}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="w-10 h-10 rounded-full flex items-center justify-center bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-amber-500 dark:text-zinc-950 dark:hover:bg-amber-400 transition-colors focus-visible:outline-2 focus-visible:outline-amber-500"
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>

        <button
          type="button"
          onClick={onStop}
          aria-label="Stop"
          className="p-2 rounded-lg text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <Square className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onNext}
          aria-label="Next track"
          className="p-2 rounded-lg text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <SkipForward className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onCycleRepeat}
          title={`Repeat: ${player?.repeat === 1 ? 'Single Track' : player?.repeat === 2 ? 'Queue' : 'Off'}`}
          aria-label="Toggle repeat"
          className={`p-2 rounded-lg transition-colors ${
            (player?.repeat ?? 0) > 0
              ? 'text-amber-500 bg-amber-500/10'
              : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
          }`}
        >
          {player?.repeat === 1 ? (
            <Repeat1 className="w-4 h-4" />
          ) : (
            <Repeat className="w-4 h-4" />
          )}
        </button>
      </div>

      <div className="w-full flex items-center gap-2.5">
        <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 w-10 text-right shrink-0">
          {formatTime(elapsed)}
        </span>
        <div className="relative flex-1 flex items-center">
          <input
            type="range"
            aria-label="Seek playback position"
            min={0}
            max={duration || 100}
            value={elapsed}
            disabled={!duration}
            onChange={(e) => onSeek(Number(e.target.value))}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const playBtn = e.currentTarget
                  .closest('footer, section')
                  ?.querySelector<HTMLElement>(
                    'button[aria-label="Play"], button[aria-label="Pause"]'
                  );
                playBtn?.focus();
              }
            }}
            style={{
              background: `linear-gradient(to right, #f59e0b ${progressPct}%, rgba(161,161,170,0.25) ${progressPct}%)`,
            }}
            className="studio-slider w-full h-1 rounded-full"
          />
        </div>
        <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 w-10 shrink-0">
          {duration > 0 ? formatTime(duration) : 'LIVE'}
        </span>
      </div>
    </div>
  );

  const volumeControl = (
    <div
      className={
        isInline
          ? 'flex items-center justify-center sm:justify-end gap-3 w-full sm:w-48 lg:w-60 xl:w-64 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-zinc-100 dark:border-zinc-800/80'
          : 'hidden md:flex items-center justify-end gap-3 w-44 lg:w-64 xl:w-72 shrink-0'
      }
    >
      {isFixedVol ? (
        <div
          className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-medium"
          title="Volume is bypassed at 100% (0.0 dB) for bit-perfect output"
        >
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span className="whitespace-nowrap">Fixed 0.0 dB</span>
        </div>
      ) : (
        <div className="flex items-center gap-2.5 w-full max-w-[220px]">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={player?.muted ? 'Unmute' : 'Mute'}
            className="p-1.5 rounded text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white shrink-0"
          >
            {player?.muted || (player?.volume ?? 0) === 0 ? (
              <VolumeX className="w-4 h-4 text-red-500" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            aria-label="Master volume"
            min={0}
            max={100}
            value={player?.muted ? 0 : player?.volume ?? 100}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const target =
                  e.key === 'ArrowUp'
                    ? document.querySelector<HTMLElement>('main button, header button')
                    : e.currentTarget.closest('footer, section')?.querySelector<HTMLElement>('button');
                target?.focus();
              }
            }}
            style={{
              background: `linear-gradient(to right, #f59e0b ${player?.muted ? 0 : player?.volume ?? 100}%, rgba(161,161,170,0.25) ${player?.muted ? 0 : player?.volume ?? 100}%)`,
            }}
            className="studio-slider flex-1 h-1 rounded-full"
          />
          <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 w-14 text-right shrink-0">
            {volumeToDb(player?.muted ? 0 : player?.volume ?? 100, false)}
          </span>
        </div>
      )}
    </div>
  );

  if (isInline) {
    return (
      <section
        aria-label="Player Transport Controls"
        className="shrink-0 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] px-3 py-2 sm:px-4 sm:py-2.5 flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-4"
      >
        <div className="hidden lg:flex items-center gap-2 w-44 xl:w-52 shrink-0 min-w-0">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {player?.name || 'Active Zone'}
            </div>
            <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
              {isPlaying ? 'Playing' : player?.mode === 'pause' ? 'Paused' : 'Standby'}
            </div>
          </div>
        </div>
        {transportControls}
        {volumeControl}
      </section>
    );
  }

  return (
    <footer className="h-16 sm:h-20 px-3 sm:px-4 lg:px-6 border-t border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#111418] shrink-0 flex items-center justify-between gap-2 sm:gap-4">
      {/* Left: Track Info */}
      <button
        type="button"
        onClick={onOpenDeck}
        className="hidden sm:flex items-center gap-3 min-w-0 w-44 lg:w-64 xl:w-72 text-left focus-visible:outline-2 focus-visible:outline-amber-500 rounded-lg"
      >
        <AlbumCover
          src={artworkSrc}
          alt={track ? `${track.album} cover` : 'No active album'}
          sizeClass="w-11 h-11 sm:w-12 sm:h-12"
          roundedClass="rounded-md"
        />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
            {track ? track.title : 'Standby'}
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
            {track ? track.artist : player?.name || 'No active zone'}
          </div>
          <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
            {track ? formatTrackSpec(track) : 'Ready for bit-perfect stream'}
          </div>
        </div>
      </button>

      {/* Center: Transport & Seek */}
      {transportControls}

      {/* Right: Volume & Bit-Perfect Lock */}
      {volumeControl}
    </footer>
  );
}
