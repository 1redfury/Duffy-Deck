import { CheckCircle2, Lock, RotateCcw, Sliders, Unlock } from 'lucide-react';
import { DEMO_DAC_DEVICES } from '../data/referenceRig';
import type {
  AppView,
  AudioOptionsConfig,
  AudioTrack,
  CrossfeedMode,
  DsdMode,
  ResamplerFilter,
  ResamplingMode,
  VolumeControlMode,
} from '../types/daphile';
import { SignalPathChain } from './SignalPathChain';

interface AudioOptionsViewProps {
  options: AudioOptionsConfig;
  track: AudioTrack | null;
  dacLabel: string;
  onUpdate: (patch: Partial<AudioOptionsConfig>) => void;
  onApplyPreset: (preset: 'bitperfect' | 'dsd256' | 'studio192' | 'night') => void;
  onNavigate: (view: AppView) => void;
}

export function AudioOptionsView({
  options,
  track,
  dacLabel,
  onUpdate,
  onApplyPreset,
  onNavigate,
}: AudioOptionsViewProps) {
  const dspDisabled = options.bitPerfectMode;

  const updateEqBand = (index: number, gain: number) => {
    const next = options.eqBands.map((b, i) => (i === index ? { ...b, gain } : b));
    onUpdate({ bitPerfectMode: false, eqEnabled: true, eqBands: next });
  };

  const resetEq = () => {
    onUpdate({
      eqEnabled: false,
      eqBands: options.eqBands.map((b) => ({ ...b, gain: 0 })),
    });
  };

  return (
    <div className="p-3 sm:p-4 lg:p-6 max-w-[1440px] mx-auto space-y-5 lg:space-y-6">
      {/* Header & Instant Audiophile Profiles */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-zinc-200 dark:border-zinc-800">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100">
            Bit-Perfect & DSP Control Center
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Unified ALSA hardware buffer, DSD routing, SoX upsampling, headphone crossfeed, and LMS player preferences.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onApplyPreset('bitperfect')}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
          >
            Pure Bit-Perfect
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset('dsd256')}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#14171D] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            DSD256 Upsample
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset('studio192')}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#14171D] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            Linear 192 kHz
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset('night')}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#14171D] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            Night Headphone
          </button>
        </div>
      </div>

      {/* Master Bit-Perfect Lock Banner */}
      <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          {options.bitPerfectMode ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
          ) : (
            <Sliders className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          )}
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {options.bitPerfectMode
                ? 'Bit-Perfect Direct Pass-Through Active'
                : 'Custom Signal Processing Enabled'}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {options.bitPerfectMode
                ? 'Digital volume is locked at 100% (0.0 dB). SoX resampling, ReplayGain, crossfade, and EQ are cleanly bypassed.'
                : 'Resampling, ReplayGain, volume attenuation, or headphone DSP can be tuned below. Lock Bit-Perfect anytime to restore direct path.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onUpdate({ bitPerfectMode: !options.bitPerfectMode })}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            options.bitPerfectMode
              ? 'bg-emerald-600 text-white hover:bg-emerald-500'
              : 'bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950'
          }`}
        >
          {options.bitPerfectMode ? (
            <>
              <Lock className="w-3.5 h-3.5" />
              Unlock for DSP
            </>
          ) : (
            <>
              <Unlock className="w-3.5 h-3.5" />
              Lock Bit-Perfect
            </>
          )}
        </button>
      </section>

      {/* Live Audio Signal Path Chain */}
      <SignalPathChain
        track={track}
        options={options}
        dacLabel={dacLabel}
        onNavigate={onNavigate}
      />

      {/* Two-Column Studio Parameter Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6">
        {/* 1. ALSA Output & Hardware Buffer */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-5 space-y-5">
          <div className="border-b border-zinc-100 dark:border-zinc-800 pb-3">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              ALSA Kernel Output & Buffers
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Low-latency Linux audio device routing and DSD encapsulation.
            </p>
          </div>

          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Active ALSA Hardware Endpoint
              </span>
              <select
                value={options.dacOutputDevice}
                onChange={(e) => onUpdate({ dacOutputDevice: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
              >
                {DEMO_DAC_DEVICES.map((dev) => (
                  <option key={dev} value={dev}>
                    {dev}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    ALSA Buffer Time
                  </span>
                  <span className="font-mono tabular-nums text-amber-500">
                    {options.alsaBufferMs} ms
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={500}
                  step={10}
                  value={options.alsaBufferMs}
                  onChange={(e) => onUpdate({ alsaBufferMs: Number(e.target.value) })}
                  className="studio-slider w-full bg-zinc-200 dark:bg-zinc-800 rounded-full"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    Period Count
                  </span>
                  <span className="font-mono tabular-nums text-amber-500">
                    {options.alsaPeriodCount} periods
                  </span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={8}
                  step={1}
                  value={options.alsaPeriodCount}
                  onChange={(e) => onUpdate({ alsaPeriodCount: Number(e.target.value) })}
                  className="studio-slider w-full bg-zinc-200 dark:bg-zinc-800 rounded-full"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                DSD Transport Format
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'native', label: 'Native DSD' },
                    { id: 'dop', label: 'DoP v1.1' },
                    { id: 'pcm', label: 'Convert PCM' },
                  ] as { id: DsdMode; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onUpdate({
                        dsdMode: item.id,
                        bitPerfectMode: item.id === 'pcm' ? false : options.bitPerfectMode,
                      })
                    }
                    className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                      options.dsdMode === item.id
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                        : 'bg-zinc-50 dark:bg-[#0D0F13] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Volume Control Architecture
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'fixed_bitperfect', label: 'Fixed 100%' },
                    { id: 'hardware_alsa', label: 'ALSA HW' },
                    { id: 'software_lms', label: 'LMS Digital' },
                  ] as { id: VolumeControlMode; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onUpdate({
                        volumeControlMode: item.id,
                        bitPerfectMode:
                          item.id === 'fixed_bitperfect' ? options.bitPerfectMode : false,
                      })
                    }
                    className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                      options.volumeControlMode === item.id
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                        : 'bg-zinc-50 dark:bg-[#0D0F13] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 2. SoX Resampler & Upsampling */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-5 space-y-5">
          <div className="border-b border-zinc-100 dark:border-zinc-800 pb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                SoX High-Precision Resampler
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Optional synchronous upsampling & phase response shaping.
              </p>
            </div>
            {dspDisabled && (
              <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                Bypassed
              </span>
            )}
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Target Sample Rate Policy
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(
                  [
                    { id: 'off', label: 'Native (Off)' },
                    { id: '2x', label: '2x Synchronous' },
                    { id: 'sync_max', label: 'Max Sync DAC' },
                    { id: 'custom_192', label: '192 kHz PCM' },
                    { id: 'custom_384', label: '384 kHz PCM' },
                    { id: 'dsd256', label: 'DSD256' },
                  ] as { id: ResamplingMode; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onUpdate({
                        resamplingMode: item.id,
                        bitPerfectMode: item.id === 'off' ? options.bitPerfectMode : false,
                      })
                    }
                    className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                      options.resamplingMode === item.id && !dspDisabled
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                        : item.id === 'off' && dspDisabled
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                        : 'bg-zinc-50 dark:bg-[#0D0F13] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Digital Filter Phase Response
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'linear', label: 'Linear Phase' },
                    { id: 'intermediate', label: 'Intermediate' },
                    { id: 'minimum', label: 'Minimum Phase' },
                  ] as { id: ResamplerFilter; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onUpdate({ resamplerFilter: item.id, bitPerfectMode: false })}
                    className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                      options.resamplerFilter === item.id
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                        : 'bg-zinc-50 dark:bg-[#0D0F13] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Passband Steepness
                </span>
                <span className="font-mono tabular-nums text-amber-500">
                  {options.resamplerSteepness}%
                </span>
              </div>
              <input
                type="range"
                min={80}
                max={99}
                step={1}
                value={options.resamplerSteepness}
                onChange={(e) =>
                  onUpdate({ resamplerSteepness: Number(e.target.value), bitPerfectMode: false })
                }
                className="studio-slider w-full bg-zinc-200 dark:bg-zinc-800 rounded-full"
              />
            </div>
          </div>
        </section>

        {/* 3. Playback Transitions & ReplayGain (Synced to LMS playerpref) */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-5 space-y-5">
          <div className="border-b border-zinc-100 dark:border-zinc-800 pb-3">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              ReplayGain, Gapless & Transitions
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Synced directly with LMS player preferences when connected to Daphile.
            </p>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                ReplayGain Normalization
              </span>
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    { id: 0, label: 'Off' },
                    { id: 1, label: 'Track' },
                    { id: 2, label: 'Album' },
                    { id: 3, label: 'Smart' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onUpdate({
                        replayGainMode: item.id,
                        bitPerfectMode: item.id === 0 ? options.bitPerfectMode : false,
                      })
                    }
                    className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                      options.replayGainMode === item.id && !dspDisabled
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                        : 'bg-zinc-50 dark:bg-[#0D0F13] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Track Transition Mode
                </span>
                <select
                  value={options.transitionType}
                  onChange={(e) =>
                    onUpdate({
                      transitionType: Number(e.target.value) as 0 | 1 | 2 | 3 | 4,
                      bitPerfectMode: Number(e.target.value) === 0 ? options.bitPerfectMode : false,
                    })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                >
                  <option value={0}>None (Bit-Exact Gapless)</option>
                  <option value={1}>Crossfade</option>
                  <option value={2}>Fade In</option>
                  <option value={3}>Fade Out</option>
                  <option value={4}>Fade In & Out</option>
                </select>
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    Transition Duration
                  </span>
                  <span className="font-mono tabular-nums text-amber-500">
                    {options.transitionDuration}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={15}
                  step={1}
                  value={options.transitionDuration}
                  onChange={(e) =>
                    onUpdate({
                      transitionDuration: Number(e.target.value),
                      bitPerfectMode: Number(e.target.value) === 0 ? options.bitPerfectMode : false,
                    })
                  }
                  className="studio-slider w-full bg-zinc-200 dark:bg-zinc-800 rounded-full"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Zone Sleep Timer
              </span>
              <div className="flex flex-wrap gap-2">
                {[null, 15, 30, 45, 60, 90].map((mins) => (
                  <button
                    key={String(mins)}
                    type="button"
                    onClick={() => onUpdate({ sleepTimerMinutes: mins })}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      options.sleepTimerMinutes === mins
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                        : 'bg-zinc-50 dark:bg-[#0D0F13] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    {mins === null ? 'Off' : `${mins} min`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 4. Headphone Crossfeed, Channel Trim & 6-Band EQ */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-5 space-y-5">
          <div className="border-b border-zinc-100 dark:border-zinc-800 pb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Headphone Conditioning & 6-Band Trim EQ
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Binaural crossfeed, channel polarity, balance, and tonal correction.
              </p>
            </div>
            <button
              type="button"
              onClick={resetEq}
              className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Flat
            </button>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Headphone Crossfeed Matrix
              </span>
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    { id: 'off', label: 'Off' },
                    { id: 'meier', label: 'Meier' },
                    { id: 'cmoy', label: 'Chu Moy' },
                    { id: 'natural', label: 'Natural' },
                  ] as { id: CrossfeedMode; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onUpdate({
                        headphoneCrossfeed: item.id,
                        bitPerfectMode: item.id === 'off' ? options.bitPerfectMode : false,
                      })
                    }
                    className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                      options.headphoneCrossfeed === item.id && !dspDisabled
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                        : 'bg-zinc-50 dark:bg-[#0D0F13] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() =>
                  onUpdate({ phaseInvert: !options.phaseInvert, bitPerfectMode: false })
                }
                className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                  options.phaseInvert && !dspDisabled
                    ? 'bg-amber-500/15 border-amber-500/50 text-amber-600 dark:text-amber-400'
                    : 'bg-zinc-50 dark:bg-[#0D0F13] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                }`}
              >
                Phase 180°: {options.phaseInvert && !dspDisabled ? 'Inverted' : 'Normal'}
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdate({ monoDownmix: !options.monoDownmix, bitPerfectMode: false })
                }
                className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                  options.monoDownmix && !dspDisabled
                    ? 'bg-amber-500/15 border-amber-500/50 text-amber-600 dark:text-amber-400'
                    : 'bg-zinc-50 dark:bg-[#0D0F13] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                }`}
              >
                Mode: {options.monoDownmix && !dspDisabled ? 'Mono Sum' : 'Stereo'}
              </button>

              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13]">
                <span className="text-xs text-zinc-500 shrink-0">Bal</span>
                <input
                  type="range"
                  aria-label="Channel balance"
                  min={-20}
                  max={20}
                  value={options.channelBalance}
                  onChange={(e) =>
                    onUpdate({ channelBalance: Number(e.target.value), bitPerfectMode: false })
                  }
                  className="studio-slider flex-1 bg-zinc-300 dark:bg-zinc-700 rounded-full"
                />
                <span className="text-[11px] font-mono tabular-nums w-7 text-right text-zinc-700 dark:text-zinc-300">
                  {options.channelBalance > 0
                    ? `R${options.channelBalance}`
                    : options.channelBalance < 0
                    ? `L${Math.abs(options.channelBalance)}`
                    : '0'}
                </span>
              </div>
            </div>

            {/* 6-Band Parametric Trim Sliders */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2">
              {options.eqBands.map((band, idx) => (
                <div
                  key={band.freq}
                  className="flex flex-col items-center gap-2 p-2.5 rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#0D0F13]"
                >
                  <span className="text-[11px] font-mono tabular-nums text-amber-500">
                    {band.gain > 0 ? `+${band.gain}` : band.gain} dB
                  </span>
                  <input
                    type="range"
                    aria-label={`${band.freq} gain`}
                    min={-12}
                    max={12}
                    step={0.5}
                    value={band.gain}
                    onChange={(e) => updateEqBand(idx, Number(e.target.value))}
                    className="studio-slider w-full bg-zinc-300 dark:bg-zinc-700 rounded-full"
                  />
                  <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                    {band.freq}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
