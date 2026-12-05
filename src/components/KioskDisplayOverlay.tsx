import {
  Minimize2,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AudioOptionsConfig, AudioTrack, DaphilePlayer } from '../types/daphile';
import { getPlaybackSourceLabel } from '../services/daphileClient';
import { formatSampleRate, formatTime } from '../utils/formatters';
import { AlbumCover } from './AlbumCover';
import { StereoAnalyzerPanel } from './StereoAnalyzerPanel';

interface KioskDisplayOverlayProps {
  open: boolean;
  onClose: () => void;
  player: DaphilePlayer | undefined;
  track: AudioTrack | null;
  queue: AudioTrack[];
  audioOptions: AudioOptionsConfig;
  artworkSrc?: string;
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

export function KioskDisplayOverlay({
  open,
  onClose,
  player,
  track,
  queue,
  audioOptions,
  artworkSrc,
  onTogglePlayPause,
  onStop,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onCycleRepeat,
  onCycleShuffle,
}: KioskDisplayOverlayProps) {
  const [clockLabel, setClockLabel] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );
  const [dragSeek, setDragSeek] = useState<number | null>(null);
  const [dragVol, setDragVol] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const update = () =>
      setClockLabel(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    update();
    const t = window.setInterval(update, 15000);
    return () => window.clearInterval(t);
  }, [open]);

  if (!open) return null;

  const isPlaying = player?.mode === 'play';
  const duration = track?.duration || player?.duration || 0;
  const currentTime = dragSeek !== null ? dragSeek : player?.time ?? 0;
  const volumeLocked =
    audioOptions.bitPerfectMode || audioOptions.volumeControlMode === 'fixed_bitperfect';
  const displayedVol = volumeLocked ? 100 : dragVol !== null ? dragVol : player?.volume ?? 100;
  const curIdx = player?.playlistCurIndex ?? 0;
  const nextUp = queue.length > curIdx + 1 ? queue[curIdx + 1] : null;
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Duffy Deck Hi-Fi Streamer Display"
      className="fixed inset-0 z-50 bg-[#0A0C0F] text-zinc-100 flex flex-col justify-between overflow-y-auto md:[@media(min-height:460px)]:overflow-hidden p-3 sm:p-4 lg:p-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]"
    >
      {/* Top Telemetry Strip */}
      <header className="max-w-[1440px] w-full mx-auto flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-800/80 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display text-sm sm:text-base lg:text-lg font-bold tracking-tight text-white">
            Duffy Deck
          </span>
          <span className="text-xs font-mono text-zinc-400 truncate">
            {player?.name || 'Active Zone'} · {player?.dacLabel || 'ALSA DAC'}
          </span>
          <span
            className={`hidden sm:inline text-xs font-mono ${
              audioOptions.bitPerfectMode ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            · {audioOptions.bitPerfectMode ? 'BIT-PERFECT' : 'DSP ACTIVE'}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono text-xs sm:text-sm tabular-nums text-zinc-300">{clockLabel}</span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 focus-visible:outline-2 focus-visible:outline-amber-500"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            Exit Display
          </button>
        </div>
      </header>

      {/* Main Focal Stage */}
      <div className="max-w-[1440px] w-full mx-auto flex-1 min-h-0 py-2 md:py-3 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center overflow-y-auto md:[@media(min-height:460px)]:overflow-hidden">
        {/* Artwork */}
        <div className="md:col-span-4 lg:col-span-5 flex justify-center items-center min-h-0">
          <div className="w-36 sm:w-44 md:w-[min(100%,clamp(140px,36dvh,320px))] shrink-0 shadow-2xl">
            <AlbumCover
              src={artworkSrc}
              alt={track ? `${track.album} cover` : 'No album playing'}
              sizeClass="w-full aspect-square"
              roundedClass="rounded-xl"
            />
          </div>
        </div>

        {/* Metadata + Live Analyzer */}
        <div className="md:col-span-8 lg:col-span-7 space-y-2 sm:space-y-2.5 min-w-0">
          <div className="space-y-1">
            <div className="text-[11px] sm:text-xs font-mono text-amber-400 truncate">
              {track ? `${getPlaybackSourceLabel(track).toUpperCase()} · ` : ''}
              {queue.length > 0 ? `TRACK ${curIdx + 1} OF ${queue.length}` : 'STANDBY'}
            </div>

            <h1 className="font-display text-xl sm:text-2xl lg:text-3xl font-bold tracking-tight text-white [text-wrap:balance] line-clamp-2">
              {track ? track.title : 'Queue Empty'}
            </h1>

            <div className="text-sm sm:text-base lg:text-lg font-medium text-zinc-300 truncate">
              {track ? track.artist : 'Select an album or stream to start playback'}
            </div>

            {track && (
              <div className="text-xs sm:text-sm text-zinc-400 truncate">
                {track.album}
                {track.year ? ` · ${track.year}` : ''}
                {track.genre ? ` · ${track.genre}` : ''}
              </div>
            )}
          </div>

          {track && (
            <div className="py-1.5 border-y border-zinc-800/80 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-zinc-300 tabular-nums">
              <span className="text-amber-400 font-semibold">{track.format}</span>
              <span>{track.samplesize === 1 ? '1-bit DSD' : `${track.samplesize}-bit PCM`}</span>
              <span>{formatSampleRate(track.samplerate)}</span>
              {track.bitrate && <span>{track.bitrate}</span>}
              <span>{track.channels || 2}ch</span>
              {track.dynamicRange && <span>DR{track.dynamicRange}</span>}
              {track.replayGainDb !== undefined && (
                <span>RG {track.replayGainDb > 0 ? `+${track.replayGainDb}` : track.replayGainDb} dB</span>
              )}
            </div>
          )}

          {nextUp && (
            <div className="text-xs text-zinc-400 truncate">
              <span className="font-mono text-zinc-500 uppercase mr-2">Next Up</span>
              <span className="text-zinc-200 font-medium">{nextUp.title}</span>
              {' — '}
              <span>{nextUp.artist}</span>
            </div>
          )}

          <StereoAnalyzerPanel
            player={player}
            track={track}
            audioOptions={audioOptions}
            compact
          />
        </div>
      </div>

      {/* Bottom Transport & Seek Deck */}
      <footer className="max-w-[1440px] w-full mx-auto pt-2 border-t border-zinc-800/80 space-y-2 shrink-0">
        <div className="flex items-center gap-3">
          <span className="w-12 text-right text-xs font-mono tabular-nums text-zinc-400">
            {formatTime(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(duration, 1)}
            value={Math.min(currentTime, Math.max(duration, 1))}
            disabled={!track || duration <= 0}
            aria-label="Seek playback position"
            onChange={(e) => setDragSeek(Number(e.target.value))}
            onMouseUp={() => {
              if (dragSeek !== null) {
                onSeek(dragSeek);
                setDragSeek(null);
              }
            }}
            onTouchEnd={() => {
              if (dragSeek !== null) {
                onSeek(dragSeek);
                setDragSeek(null);
              }
            }}
            onKeyUp={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                onSeek(Number((e.target as HTMLInputElement).value));
                setDragSeek(null);
              }
            }}
            style={{
              background: `linear-gradient(to right, #f59e0b ${progressPct}%, #27272a ${progressPct}%)`,
            }}
            className="studio-slider flex-1 h-1.5 rounded-full"
          />
          <span className="w-12 text-xs font-mono tabular-nums text-zinc-400">
            {duration > 0 ? formatTime(duration) : 'LIVE'}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={onCycleShuffle}
              aria-label="Toggle shuffle"
              className={`p-2 rounded-lg border transition-colors ${
                (player?.shuffle ?? 0) > 0
                  ? 'border-amber-500/50 text-amber-400 bg-amber-500/10'
                  : 'border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Shuffle className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous track"
              className="p-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-200"
            >
              <SkipBack className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={onTogglePlayPause}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-amber-500 text-zinc-950 hover:bg-amber-400 flex items-center justify-center transition-colors"
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onStop}
              aria-label="Stop"
              className="p-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-200"
            >
              <Square className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="Next track"
              className="p-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-200"
            >
              <SkipForward className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label="Cycle repeat"
              className={`p-2 rounded-lg border transition-colors ${
                (player?.repeat ?? 0) > 0
                  ? 'border-amber-500/50 text-amber-400 bg-amber-500/10'
                  : 'border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Repeat className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2.5 min-w-[200px] sm:w-64">
            <button
              type="button"
              onClick={onToggleMute}
              disabled={volumeLocked}
              aria-label={player?.muted ? 'Unmute' : 'Mute'}
              className="p-2 rounded-lg border border-zinc-800 text-zinc-300 hover:text-white disabled:opacity-40"
            >
              {player?.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={displayedVol}
              disabled={volumeLocked}
              aria-label="Master volume"
              onChange={(e) => {
                const v = Number(e.target.value);
                setDragVol(v);
                onVolumeChange(v);
              }}
              onMouseUp={() => setDragVol(null)}
              onTouchEnd={() => setDragVol(null)}
              style={{
                background: `linear-gradient(to right, #f59e0b ${displayedVol}%, #27272a ${displayedVol}%)`,
              }}
              className="studio-slider flex-1 h-1.5 rounded-full"
            />
            <span className="w-11 text-right text-xs font-mono tabular-nums text-zinc-300">
              {volumeLocked ? 'FIXED' : `${displayedVol}%`}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
