import type { AudioOptionsConfig, AudioTrack } from '../types/daphile';

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatSampleRate(hz: number): string {
  if (!hz || hz <= 0) return '44.1 kHz';
  if (hz >= 2822400) {
    const mult = Math.round(hz / 44100);
    const mhz = (hz / 1_000_000).toFixed(1);
    return `DSD${mult} (${mhz} MHz)`;
  }
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

export function formatTrackSpec(track: AudioTrack | null | undefined): string {
  if (!track) return 'No active stream';
  const bitStr = track.samplesize === 1 ? '1-bit' : `${track.samplesize}-bit`;
  return `${track.format} · ${bitStr} / ${formatSampleRate(track.samplerate)}`;
}

export function volumeToDb(volume: number, fixedBitPerfect: boolean): string {
  if (fixedBitPerfect || volume >= 100) return '0.0 dB';
  if (volume <= 0) return '-∞ dB';
  const db = 20 * Math.log10(volume / 100);
  return `${db.toFixed(1)} dB`;
}

export interface SignalNode {
  id: string;
  stage: string;
  title: string;
  detail: string;
  status: 'bitperfect' | 'processing' | 'bypassed';
  targetView: 'deck' | 'audio' | 'system';
}

export function computeSignalPath(
  track: AudioTrack | null | undefined,
  options: AudioOptionsConfig,
  dacLabel: string
): {
  isBitPerfect: boolean;
  nodes: SignalNode[];
} {
  const sourceFormat = track ? formatTrackSpec(track) : 'Idle · Standby';
  const isDsd = Boolean(track && (track.samplesize === 1 || track.format === 'DSF' || track.format === 'DFF'));

  const activeDsp =
    !options.bitPerfectMode &&
    (options.resamplingMode !== 'off' ||
      options.replayGainMode !== 0 ||
      options.transitionType !== 0 ||
      options.volumeControlMode === 'software_lms' ||
      options.phaseInvert ||
      options.monoDownmix ||
      options.channelBalance !== 0 ||
      options.headphoneCrossfeed !== 'off' ||
      options.eqEnabled ||
      (isDsd && options.dsdMode === 'pcm'));

  const isBitPerfect = !activeDsp;

  // Stage 1: Source
  const sourceNode: SignalNode = {
    id: 'source',
    stage: 'Source Media',
    title: track ? `${track.format} Stream` : 'No Media',
    detail: sourceFormat,
    status: 'bitperfect',
    targetView: 'deck',
  };

  // Stage 2: Volume & ReplayGain
  const volFixed = options.bitPerfectMode || options.volumeControlMode === 'fixed_bitperfect';
  const rgActive = !options.bitPerfectMode && options.replayGainMode > 0;
  const gainNode: SignalNode = {
    id: 'gain',
    stage: 'Gain & Volume',
    title: volFixed && !rgActive ? '100% Fixed Bypass' : rgActive ? 'ReplayGain + Mixer' : 'Digital Attenuator',
    detail: volFixed && !rgActive
      ? '0.0 dB · Zero bit truncation'
      : `${rgActive ? 'RG Active' : 'No RG'} · ${options.volumeControlMode === 'hardware_alsa' ? 'ALSA Mixer' : 'LMS Software'}`,
    status: volFixed && !rgActive ? 'bitperfect' : 'processing',
    targetView: 'audio',
  };

  // Stage 3: DSP & Resampler
  let dspTitle = 'Direct Bit-Stream';
  let dspDetail = 'SoX & EQ bypassed';
  let dspStatus: SignalNode['status'] = 'bypassed';

  if (!options.bitPerfectMode) {
    const activeFeatures: string[] = [];
    if (options.resamplingMode !== 'off') {
      const targetMap: Record<string, string> = {
        sync_max: 'Max Sync PCM',
        '2x': '2x Synchronous',
        custom_192: '192 kHz SoX',
        custom_384: '384 kHz SoX',
        dsd256: 'DSD256 Modulator',
      };
      activeFeatures.push(targetMap[options.resamplingMode] || 'SoX');
    }
    if (options.eqEnabled) activeFeatures.push('6-Band EQ');
    if (options.headphoneCrossfeed !== 'off') activeFeatures.push(`Crossfeed (${options.headphoneCrossfeed})`);
    if (options.phaseInvert) activeFeatures.push('180° Phase');
    if (options.monoDownmix) activeFeatures.push('Mono');
    if (isDsd && options.dsdMode === 'pcm') activeFeatures.push('DSD→PCM');

    if (activeFeatures.length > 0) {
      dspTitle = activeFeatures.slice(0, 2).join(' + ');
      dspDetail = `${options.resamplerFilter} phase · ${options.resamplerSteepness}%`;
      dspStatus = 'processing';
    }
  }

  const dspNode: SignalNode = {
    id: 'dsp',
    stage: 'DSP & Resampler',
    title: dspTitle,
    detail: dspDetail,
    status: dspStatus,
    targetView: 'audio',
  };

  // Stage 4: ALSA Output
  const alsaNode: SignalNode = {
    id: 'alsa',
    stage: 'ALSA Kernel Buffer',
    title: `${options.alsaBufferMs} ms · ${options.alsaPeriodCount} periods`,
    detail: isDsd
      ? options.dsdMode === 'native'
        ? 'Native DSD Direct'
        : options.dsdMode === 'dop'
        ? 'DoP v1.1 Encapsulated'
        : '32-bit PCM Framed'
      : 'Exclusive Direct Hardware',
    status: isBitPerfect ? 'bitperfect' : 'processing',
    targetView: 'audio',
  };

  // Stage 5: DAC Hardware
  let outRate = track ? formatSampleRate(track.samplerate) : 'Standby';
  if (!options.bitPerfectMode && options.resamplingMode !== 'off') {
    if (options.resamplingMode === 'custom_192') outRate = '192 kHz PCM';
    else if (options.resamplingMode === 'custom_384') outRate = '384 kHz PCM';
    else if (options.resamplingMode === 'dsd256') outRate = 'DSD256 (11.2 MHz)';
    else if (options.resamplingMode === '2x' && track) outRate = formatSampleRate(Math.min(track.samplerate * 2, 384000));
  }

  const dacNode: SignalNode = {
    id: 'dac',
    stage: 'DAC Endpoint',
    title: dacLabel || options.dacOutputDevice.split('—').pop()?.trim() || 'Audio DAC',
    detail: `${outRate} · ${isBitPerfect ? 'Bit-Perfect Lock' : 'Processed Output'}`,
    status: isBitPerfect ? 'bitperfect' : 'processing',
    targetView: 'system',
  };

  return {
    isBitPerfect,
    nodes: [sourceNode, gainNode, dspNode, alsaNode, dacNode],
  };
}
