import { Activity, Mic, MicOff, Radio } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AudioOptionsConfig, AudioTrack, DaphilePlayer } from '../types/daphile';

interface StereoAnalyzerPanelProps {
  player: DaphilePlayer | undefined;
  track: AudioTrack | null;
  audioOptions: AudioOptionsConfig;
  compact?: boolean;
  fitViewport?: boolean;
}

type MeterMode = 'split' | 'rta' | 'vu';
type SignalSource = 'lms' | 'live_input';

const BAND_FREQS = [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000];
const BAND_LABELS = ['25', '40', '63', '100', '160', '250', '400', '630', '1k', '1.6k', '2.5k', '4k', '6.3k', '10k', '16k'];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function getGenreContour(genre?: string): number[] {
  const g = (genre || '').toLowerCase();
  if (g.includes('electronic') || g.includes('synth') || g.includes('techno')) {
    return [0.84, 0.92, 0.96, 0.88, 0.78, 0.7, 0.65, 0.68, 0.72, 0.75, 0.74, 0.7, 0.64, 0.54, 0.4];
  }
  if (g.includes('classical') || g.includes('chamber') || g.includes('piano')) {
    return [0.42, 0.54, 0.64, 0.72, 0.78, 0.82, 0.8, 0.76, 0.72, 0.66, 0.58, 0.5, 0.42, 0.34, 0.25];
  }
  if (g.includes('jazz') || g.includes('fusion')) {
    return [0.58, 0.7, 0.78, 0.82, 0.79, 0.76, 0.74, 0.75, 0.73, 0.68, 0.64, 0.58, 0.5, 0.41, 0.3];
  }
  return [0.64, 0.76, 0.84, 0.86, 0.8, 0.75, 0.72, 0.72, 0.7, 0.66, 0.62, 0.56, 0.48, 0.38, 0.28];
}

function computeEqGainForBand(freq: number, options: AudioOptionsConfig): number {
  if (options.bitPerfectMode || !options.eqEnabled) return 1;
  const bandFreqs = [31, 125, 500, 2000, 8000, 16000];
  const logF = Math.log10(freq);
  let totalDb = 0;
  options.eqBands.forEach((b, idx) => {
    const center = bandFreqs[idx] ?? 1000;
    const dist = Math.abs(logF - Math.log10(center));
    const weight = Math.max(0, 1 - dist / 0.55);
    totalDb += b.gain * weight;
  });
  return Math.pow(10, Math.max(-12, Math.min(12, totalDb)) / 32);
}

function linearToDbfs(level: number): number {
  if (level <= 0.001) return -60;
  const db = 20 * Math.log10(Math.min(1, level));
  return Math.max(-60, Math.min(0, db));
}

function drawAnalogVuMeter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  channelLabel: 'LEFT' | 'RIGHT',
  level: number,
  peak: number,
  isDark: boolean
) {
  ctx.clearRect(0, 0, width, height);

  const bg = isDark ? '#0B0D11' : '#F6F4EC';
  const border = isDark ? '#27272A' : '#D4D4D8';
  const textPrimary = isDark ? '#E4E4E7' : '#18181B';
  const textMuted = isDark ? '#71717A' : '#71717A';

  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(0.5, 0.5, width - 1, height - 1, 8);
  ctx.fill();
  ctx.stroke();

  const cx = width * 0.5;
  const cy = height * 0.94;
  const radius = Math.min(width * 0.42, height * 0.72);
  const startAngle = -Math.PI * 0.78;
  const endAngle = -Math.PI * 0.22;

  // Warm dial backlight arc
  const grad = ctx.createRadialGradient(cx, cy - radius * 0.3, radius * 0.1, cx, cy, radius * 1.05);
  if (isDark) {
    grad.addColorStop(0, 'rgba(245, 158, 11, 0.09)');
    grad.addColorStop(1, 'rgba(245, 158, 11, 0.01)');
  } else {
    grad.addColorStop(0, 'rgba(245, 158, 11, 0.14)');
    grad.addColorStop(1, 'rgba(245, 158, 11, 0.02)');
  }
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, radius * 1.02, startAngle - 0.06, endAngle + 0.06);
  ctx.closePath();
  ctx.fill();

  // Scale track: green/neutral up to 0 VU (72%), amber/red above 0 VU
  const zeroSplit = startAngle + (endAngle - startAngle) * 0.72;
  ctx.lineWidth = 3;
  ctx.strokeStyle = isDark ? '#52525B' : '#A1A1AA';
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.84, startAngle, zeroSplit);
  ctx.stroke();

  ctx.strokeStyle = '#EF4444';
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.84, zeroSplit, endAngle);
  ctx.stroke();

  // Scale ticks
  const ticks = [
    { pos: 0.0, label: '-20' },
    { pos: 0.22, label: '-10' },
    { pos: 0.42, label: '-5' },
    { pos: 0.58, label: '-3' },
    { pos: 0.72, label: '0' },
    { pos: 0.86, label: '+2' },
    { pos: 1.0, label: '+3' },
  ];

  ctx.font = '500 10px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const t of ticks) {
    const a = startAngle + (endAngle - startAngle) * t.pos;
    const inner = radius * 0.77;
    const outer = radius * 0.89;
    ctx.strokeStyle = t.pos >= 0.72 ? '#EF4444' : textMuted;
    ctx.lineWidth = t.pos === 0.72 ? 1.8 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    ctx.stroke();

    const labelR = radius * 0.65;
    ctx.fillStyle = t.pos >= 0.72 ? '#EF4444' : textMuted;
    ctx.fillText(t.label, cx + Math.cos(a) * labelR, cy + Math.sin(a) * labelR);
  }

  // Channel label + live dBFS
  ctx.fillStyle = textPrimary;
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(channelLabel, 12, 18);

  const dbfs = linearToDbfs(peak);
  ctx.fillStyle = dbfs > -3 ? '#EF4444' : textMuted;
  ctx.textAlign = 'right';
  ctx.fillText(dbfs <= -59 ? '-∞ dBFS' : `${dbfs.toFixed(1)} dBFS`, width - 12, 18);

  // Peak hold marker
  const peakAngle = startAngle + (endAngle - startAngle) * Math.min(1, Math.max(0, peak));
  ctx.fillStyle = peak > 0.78 ? '#EF4444' : '#F59E0B';
  ctx.beginPath();
  ctx.arc(cx + Math.cos(peakAngle) * (radius * 0.91), cy + Math.sin(peakAngle) * (radius * 0.91), 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Needle shadow + needle
  const clamped = Math.min(1, Math.max(0, level));
  const needleAngle = startAngle + (endAngle - startAngle) * clamped;
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx + 1, cy + 1);
  ctx.lineTo(cx + 1 + Math.cos(needleAngle) * (radius * 0.92), cy + 1 + Math.sin(needleAngle) * (radius * 0.92));
  ctx.stroke();

  ctx.strokeStyle = isDark ? '#F59E0B' : '#D97706';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(needleAngle) * (radius * 0.92), cy + Math.sin(needleAngle) * (radius * 0.92));
  ctx.stroke();

  // Pivot cap
  ctx.fillStyle = isDark ? '#3F3F46' : '#71717A';
  ctx.beginPath();
  ctx.arc(cx, cy, 7, Math.PI, 0);
  ctx.fill();
}

function draw15BandSpectrum(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  channelTag: 'L' | 'R',
  levels: number[],
  peaks: number[],
  vuLevel: number,
  isDark: boolean
) {
  ctx.clearRect(0, 0, width, height);

  const bg = isDark ? '#0B0D11' : '#F8FAFC';
  const border = isDark ? '#27272A' : '#E4E4E7';
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
  const textColor = isDark ? '#A1A1AA' : '#52525B';
  const titleColor = isDark ? '#F4F4F5' : '#18181B';

  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(0.5, 0.5, width - 1, height - 1, 8);
  ctx.fill();
  ctx.stroke();

  const padLeft = 28;
  const padRight = 8;
  const padTop = height < 90 ? 19 : 24;
  const padBottom = height < 90 ? 17 : 21;
  const plotW = Math.max(60, width - padLeft - padRight);
  const plotH = Math.max(24, height - padTop - padBottom);

  // Header inside canvas
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = titleColor;
  ctx.fillText(`${channelTag === 'L' ? 'LEFT (L)' : 'RIGHT (R)'} · 15-BAND RTA`, 10, 14);

  const dbfs = linearToDbfs(vuLevel);
  ctx.textAlign = 'right';
  ctx.fillStyle = dbfs > -3 ? '#EF4444' : textColor;
  ctx.fillText(dbfs <= -59 ? '-∞ dBFS' : `${dbfs.toFixed(1)} dBFS`, width - 10, 14);

  // dB grid lines
  const dbSteps = [
    { frac: 0.0, label: '0' },
    { frac: 0.25, label: '-12' },
    { frac: 0.5, label: '-24' },
    { frac: 0.75, label: '-36' },
    { frac: 1.0, label: '-48' },
  ];

  ctx.font = '500 9px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  for (const step of dbSteps) {
    const y = Math.round(padTop + plotH * step.frac) + 0.5;
    ctx.strokeStyle = gridColor;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotW, y);
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.fillText(step.label, padLeft - 4, y);
  }

  // 15 frequency bands
  const count = 15;
  const slotW = plotW / count;
  const barW = Math.max(4, Math.floor(slotW * 0.66));
  const segH = 3;
  const segGap = 1.5;

  for (let i = 0; i < count; i++) {
    const val = Math.min(1, Math.max(0, levels[i] || 0));
    const peak = Math.min(1, Math.max(0, peaks[i] || 0));
    const x = padLeft + i * slotW + (slotW - barW) * 0.5;
    const barHeight = val * plotH;
    const activeTop = padTop + plotH - barHeight;

    // Segmented precision LED bars
    for (let y = padTop + plotH - segH; y >= padTop; y -= segH + segGap) {
      const relFromBottom = (padTop + plotH - y) / plotH;
      const isLit = y + segH >= activeTop && val > 0.005;

      if (relFromBottom > 0.84) {
        ctx.fillStyle = isLit ? '#EF4444' : isDark ? 'rgba(239,68,68,0.08)' : 'rgba(239,68,68,0.1)';
      } else if (relFromBottom > 0.62) {
        ctx.fillStyle = isLit ? '#F59E0B' : isDark ? 'rgba(245,158,11,0.08)' : 'rgba(245,158,11,0.1)';
      } else {
        ctx.fillStyle = isLit ? '#10B981' : isDark ? 'rgba(16,185,129,0.08)' : 'rgba(16,185,129,0.09)';
      }
      ctx.fillRect(x, y, barW, segH);
    }

    // Peak hold cap
    if (peak > 0.015) {
      const peakY = Math.max(padTop, padTop + plotH - peak * plotH - 2);
      ctx.fillStyle = peak > 0.84 ? '#EF4444' : peak > 0.62 ? '#FBBF24' : '#34D399';
      ctx.fillRect(x, peakY, barW, 2);
    }

    // Frequency label
    ctx.fillStyle = textColor;
    ctx.font = '500 9px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    const label = BAND_LABELS[i];
    // On compact screens hide every odd label to avoid crowding
    if (slotW >= 24 || i % 2 === 0) {
      ctx.fillText(label, x + barW * 0.5, padTop + plotH + 12);
    }
  }
}

export function StereoAnalyzerPanel({
  player,
  track,
  audioOptions,
  compact = false,
  fitViewport = false,
}: StereoAnalyzerPanelProps) {
  const [meterMode, setMeterMode] = useState<MeterMode>('split');
  const [sourceMode, setSourceMode] = useState<SignalSource>('lms');
  const [liveInputError, setLiveInputError] = useState<string | null>(null);
  const [readoutDb, setReadoutDb] = useState<{ left: number; right: number }>({
    left: -60,
    right: -60,
  });

  const leftRtaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rightRtaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const leftVuCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rightVuCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // AudioContext resources for optional Live Audio Input mode
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const analyserLRef = useRef<AnalyserNode | null>(null);
  const analyserRRef = useRef<AnalyserNode | null>(null);
  const freqBufLRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const freqBufRRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  // Mutable animation state (no React re-render per frame)
  const stateRef = useRef({
    leftBands: new Array(15).fill(0),
    rightBands: new Array(15).fill(0),
    leftPeaks: new Array(15).fill(0),
    rightPeaks: new Array(15).fill(0),
    leftHoldTimers: new Array(15).fill(0),
    rightHoldTimers: new Array(15).fill(0),
    vuL: 0,
    vuR: 0,
    vuPeakL: 0,
    vuPeakR: 0,
    vuHoldL: 0,
    vuHoldR: 0,
  });

  // Start / tear down Web Audio live input when requested
  useEffect(() => {
    if (sourceMode !== 'live_input') {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      analyserLRef.current = null;
      analyserRRef.current = null;
      setLiveInputError(null);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Browser audio input API is unavailable in this context.');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 2,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') await ctx.resume();

        const src = ctx.createMediaStreamSource(stream);
        const splitter = ctx.createChannelSplitter(2);
        const analyserL = ctx.createAnalyser();
        const analyserR = ctx.createAnalyser();
        analyserL.fftSize = 4096;
        analyserR.fftSize = 4096;
        analyserL.smoothingTimeConstant = 0.65;
        analyserR.smoothingTimeConstant = 0.65;

        src.connect(splitter);
        splitter.connect(analyserL, 0);
        splitter.connect(analyserR, Math.min(1, src.channelCount - 1));

        mediaStreamRef.current = stream;
        audioCtxRef.current = ctx;
        analyserLRef.current = analyserL;
        analyserRRef.current = analyserR;
        freqBufLRef.current = new Uint8Array(new ArrayBuffer(analyserL.frequencyBinCount));
        freqBufRRef.current = new Uint8Array(new ArrayBuffer(analyserR.frequencyBinCount));
        setLiveInputError(null);
      } catch (err) {
        if (!cancelled) {
          setLiveInputError(
            err instanceof Error ? err.message : 'Audio input permission denied or unavailable.'
          );
          setSourceMode('lms');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sourceMode]);

  useEffect(() => {
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  // Main 60fps canvas animation loop
  useEffect(() => {
    let rafId = 0;
    let lastReadoutAt = 0;

    const syncCanvasSize = (canvas: HTMLCanvasElement | null) => {
      if (!canvas) return null;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(120, Math.floor(rect.width));
      const cssH = Math.max(56, Math.floor(rect.height));
      const targetW = Math.floor(cssW * dpr);
      const targetH = Math.floor(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { ctx, width: cssW, height: cssH };
    };

    const tick = (nowMs: number) => {
      const s = stateRef.current;
      const isDark = document.documentElement.classList.contains('dark');
      const targetL = new Array(15).fill(0);
      const targetR = new Array(15).fill(0);

      if (
        sourceMode === 'live_input' &&
        analyserLRef.current &&
        analyserRRef.current &&
        freqBufLRef.current &&
        freqBufRRef.current &&
        audioCtxRef.current
      ) {
        const analyserL = analyserLRef.current;
        const analyserR = analyserRRef.current;
        const bufL = freqBufLRef.current;
        const bufR = freqBufRRef.current;
        analyserL.getByteFrequencyData(bufL);
        analyserR.getByteFrequencyData(bufR);

        const nyquist = audioCtxRef.current.sampleRate / 2;
        const binCount = bufL.length;

        for (let i = 0; i < 15; i++) {
          const center = BAND_FREQS[i];
          const lo = center / 1.26;
          const hi = center * 1.26;
          const binStart = Math.max(0, Math.floor((lo / nyquist) * binCount));
          const binEnd = Math.min(binCount - 1, Math.ceil((hi / nyquist) * binCount));

          let maxL = 0;
          let maxR = 0;
          let sumL = 0;
          let sumR = 0;
          const span = Math.max(1, binEnd - binStart + 1);
          for (let b = binStart; b <= binEnd; b++) {
            const vl = bufL[b] / 255;
            const vr = bufR[b] / 255;
            if (vl > maxL) maxL = vl;
            if (vr > maxR) maxR = vr;
            sumL += vl;
            sumR += vr;
          }
          targetL[i] = maxL * 0.65 + (sumL / span) * 0.35;
          targetR[i] = maxR * 0.65 + (sumR / span) * 0.35;
        }
      } else {
        const isPlaying = Boolean(player?.power && player?.mode === 'play' && track);
        if (isPlaying && track) {
          const seed = hashString(track.id + track.title);
          const contour = getGenreContour(track.genre);
          const t = nowMs * 0.001 + seed * 120;

          const volScale =
            player?.muted
              ? 0
              : audioOptions.bitPerfectMode || audioOptions.volumeControlMode === 'fixed_bitperfect'
              ? 1
              : Math.max(0.05, Math.pow((player?.volume ?? 100) / 100, 0.7));

          const bal = audioOptions.bitPerfectMode ? 0 : audioOptions.channelBalance;
          const leftGain = bal > 0 ? 1 - bal / 120 : 1;
          const rightGain = bal < 0 ? 1 + bal / 120 : 1;

          const highBandLimit = track.samplerate <= 44100 ? 0.85 : 1.0;

          // Musical rhythmic pulse envelope
          const groove =
            0.66 +
            0.2 * Math.sin(t * (2.1 + seed * 1.4)) +
            0.14 * Math.sin(t * 4.7 + seed * 6.2);

          for (let i = 0; i < 15; i++) {
            const freq = BAND_FREQS[i];
            const eqMult = computeEqGainForBand(freq, audioOptions);
            const hfRoll = i >= 13 ? highBandLimit : 1;

            const modBase =
              0.55 +
              0.26 * Math.sin(t * (2.2 + i * 0.41) + i * 1.3 + seed * 9) +
              0.19 * Math.cos(t * (5.3 + i * 0.27) + i * 0.7);

            const stereoDiff =
              audioOptions.monoDownmix && !audioOptions.bitPerfectMode
                ? 0
                : (i < 3 ? 0.03 : 0.14) * Math.sin(t * (3.1 + i * 0.55) + i * 2.1);

            const rawL = contour[i] * groove * modBase * eqMult * hfRoll * volScale * leftGain;
            const rawR =
              contour[i] * groove * (modBase + stereoDiff) * eqMult * hfRoll * volScale * rightGain;

            targetL[i] = Math.min(0.97, Math.max(0, rawL));
            targetR[i] = Math.min(0.97, Math.max(0, rawR));
          }
        }
      }

      // Smooth attack / release & peak hold caps
      let rmsAccL = 0;
      let rmsAccR = 0;
      for (let i = 0; i < 15; i++) {
        const curL = s.leftBands[i];
        const curR = s.rightBands[i];
        s.leftBands[i] = targetL[i] > curL ? curL + (targetL[i] - curL) * 0.44 : curL + (targetL[i] - curL) * 0.16;
        s.rightBands[i] = targetR[i] > curR ? curR + (targetR[i] - curR) * 0.44 : curR + (targetR[i] - curR) * 0.16;

        if (s.leftBands[i] >= s.leftPeaks[i]) {
          s.leftPeaks[i] = s.leftBands[i];
          s.leftHoldTimers[i] = nowMs + 650;
        } else if (nowMs > s.leftHoldTimers[i]) {
          s.leftPeaks[i] = Math.max(s.leftBands[i], s.leftPeaks[i] - 0.012);
        }

        if (s.rightBands[i] >= s.rightPeaks[i]) {
          s.rightPeaks[i] = s.rightBands[i];
          s.rightHoldTimers[i] = nowMs + 650;
        } else if (nowMs > s.rightHoldTimers[i]) {
          s.rightPeaks[i] = Math.max(s.rightBands[i], s.rightPeaks[i] - 0.012);
        }

        rmsAccL += s.leftBands[i] * s.leftBands[i];
        rmsAccR += s.rightBands[i] * s.rightBands[i];
      }

      const targetVuL = Math.min(0.98, Math.sqrt(rmsAccL / 15) * 1.18);
      const targetVuR = Math.min(0.98, Math.sqrt(rmsAccR / 15) * 1.18);

      // Authentic VU integration ballistics (~300ms rise/fall feel)
      s.vuL += (targetVuL - s.vuL) * 0.18;
      s.vuR += (targetVuR - s.vuR) * 0.18;

      if (targetVuL >= s.vuPeakL) {
        s.vuPeakL = targetVuL;
        s.vuHoldL = nowMs + 900;
      } else if (nowMs > s.vuHoldL) {
        s.vuPeakL = Math.max(s.vuL, s.vuPeakL - 0.009);
      }

      if (targetVuR >= s.vuPeakR) {
        s.vuPeakR = targetVuR;
        s.vuHoldR = nowMs + 900;
      } else if (nowMs > s.vuHoldR) {
        s.vuPeakR = Math.max(s.vuR, s.vuPeakR - 0.009);
      }

      // Draw canvases that are mounted
      if (meterMode === 'split' || meterMode === 'rta') {
        const lSurface = syncCanvasSize(leftRtaCanvasRef.current);
        if (lSurface) {
          draw15BandSpectrum(
            lSurface.ctx,
            lSurface.width,
            lSurface.height,
            'L',
            s.leftBands,
            s.leftPeaks,
            s.vuPeakL,
            isDark
          );
        }
        const rSurface = syncCanvasSize(rightRtaCanvasRef.current);
        if (rSurface) {
          draw15BandSpectrum(
            rSurface.ctx,
            rSurface.width,
            rSurface.height,
            'R',
            s.rightBands,
            s.rightPeaks,
            s.vuPeakR,
            isDark
          );
        }
      }

      if (meterMode === 'vu') {
        const vuLSurface = syncCanvasSize(leftVuCanvasRef.current);
        if (vuLSurface) {
          drawAnalogVuMeter(
            vuLSurface.ctx,
            vuLSurface.width,
            vuLSurface.height,
            'LEFT',
            s.vuL,
            s.vuPeakL,
            isDark
          );
        }
        const vuRSurface = syncCanvasSize(rightVuCanvasRef.current);
        if (vuRSurface) {
          drawAnalogVuMeter(
            vuRSurface.ctx,
            vuRSurface.width,
            vuRSurface.height,
            'RIGHT',
            s.vuR,
            s.vuPeakR,
            isDark
          );
        }
      }

      if (nowMs - lastReadoutAt > 120) {
        lastReadoutAt = nowMs;
        setReadoutDb({
          left: linearToDbfs(s.vuPeakL),
          right: linearToDbfs(s.vuPeakR),
        });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [audioOptions, meterMode, player?.mode, player?.muted, player?.power, player?.volume, sourceMode, track]);

  const vuBarPercent = (db: number) => Math.max(0, Math.min(100, ((db + 60) / 60) * 100));

  return (
    <section
      className={`rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] shrink-0 ${
        fitViewport || compact ? 'p-2.5 sm:p-3 space-y-2' : 'p-4 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-amber-500 shrink-0" />
          <h3 className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Stereo 15-Band Spectrum & VU Meter
          </h3>
          <span className="hidden sm:inline text-xs font-mono text-zinc-500 dark:text-zinc-400">
            · 25 Hz–16 kHz · {sourceMode === 'live_input' ? 'Live Web Audio FFT' : 'LMS Telemetry Envelope'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] p-0.5 text-[11px]">
            {(
              [
                { id: 'split', label: '15-Band + VU' },
                { id: 'rta', label: '15-Band RTA' },
                { id: 'vu', label: 'Analog VU' },
              ] as { id: MeterMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMeterMode(opt.id)}
                className={`px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                  meterMode === opt.id
                    ? 'bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setSourceMode((prev) => (prev === 'lms' ? 'live_input' : 'lms'))}
            title="Switch between LMS Playback Envelope and live Web Audio FFT input"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
              sourceMode === 'live_input'
                ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            {sourceMode === 'live_input' ? (
              <>
                <Mic className="w-3.5 h-3.5" />
                Live Audio In
              </>
            ) : (
              <>
                <Radio className="w-3.5 h-3.5 text-amber-500" />
                LMS Sync
              </>
            )}
          </button>
        </div>
      </div>

      {liveInputError && (
        <div className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
          <MicOff className="w-3.5 h-3.5 shrink-0" />
          <span>{liveInputError}</span>
        </div>
      )}

      {/* Dual-Channel 15-Band Spectrum Canvases */}
      {(meterMode === 'split' || meterMode === 'rta') && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="min-w-0">
            <canvas
              ref={leftRtaCanvasRef}
              className={`w-full block rounded-lg ${
                compact
                  ? 'h-[74px] sm:h-[82px] md:h-[clamp(62px,12dvh,104px)]'
                  : fitViewport
                  ? 'h-[92px] sm:h-[clamp(66px,13.5dvh,132px)]'
                  : 'h-[clamp(112px,17dvh,164px)]'
              }`}
            />
          </div>
          <div className="min-w-0">
            <canvas
              ref={rightRtaCanvasRef}
              className={`w-full block rounded-lg ${
                compact
                  ? 'h-[74px] sm:h-[82px] md:h-[clamp(62px,12dvh,104px)]'
                  : fitViewport
                  ? 'h-[92px] sm:h-[clamp(66px,13.5dvh,132px)]'
                  : 'h-[clamp(112px,17dvh,164px)]'
              }`}
            />
          </div>
        </div>
      )}

      {/* Compact Stereo Bargraph VU strip in Split Mode */}
      {meterMode === 'split' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {[
            { label: 'VU L', db: readoutDb.left },
            { label: 'VU R', db: readoutDb.right },
          ].map((ch) => {
            const pct = vuBarPercent(ch.db);
            return (
              <div
                key={ch.label}
                className={`flex items-center gap-2.5 px-3 rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#0B0D11] overflow-hidden ${
                  fitViewport || compact ? 'h-7' : 'h-8'
                }`}
              >
                <span className="text-[11px] leading-none font-mono font-semibold text-zinc-600 dark:text-zinc-300 w-9 shrink-0">
                  {ch.label}
                </span>
                <div className="flex-1 h-2 rounded-sm bg-zinc-200 dark:bg-zinc-900 overflow-hidden relative">
                  <div
                    className="h-full transition-[width] duration-75"
                    style={{
                      width: `${pct}%`,
                      background:
                        'linear-gradient(90deg, #10b981 0%, #10b981 68%, #f59e0b 84%, #ef4444 100%)',
                    }}
                  />
                </div>
                <span
                  className={`text-[11px] leading-none font-mono font-medium tabular-nums w-16 text-right shrink-0 ${
                    ch.db > -3 ? 'text-red-500' : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {ch.db <= -59 ? '--.- dB' : `${ch.db.toFixed(1)} dB`}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Dual Analog Ballistic VU Needle Meters */}
      {meterMode === 'vu' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="min-w-0">
            <canvas
              ref={leftVuCanvasRef}
              className={`w-full block rounded-lg ${
                compact
                  ? 'h-[74px] sm:h-[82px] md:h-[clamp(62px,12dvh,104px)]'
                  : fitViewport
                  ? 'h-[92px] sm:h-[clamp(66px,13.5dvh,132px)]'
                  : 'h-[clamp(112px,17dvh,164px)]'
              }`}
            />
          </div>
          <div className="min-w-0">
            <canvas
              ref={rightVuCanvasRef}
              className={`w-full block rounded-lg ${
                compact
                  ? 'h-[74px] sm:h-[82px] md:h-[clamp(62px,12dvh,104px)]'
                  : fitViewport
                  ? 'h-[92px] sm:h-[clamp(66px,13.5dvh,132px)]'
                  : 'h-[clamp(112px,17dvh,164px)]'
              }`}
            />
          </div>
        </div>
      )}
    </section>
  );
}
