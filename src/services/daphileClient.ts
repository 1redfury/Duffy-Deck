import type {
  AlbumItem,
  ArtistItem,
  AudioTrack,
  ConnectionTestResult,
  CustomPlaylistTrack,
  DaphileHostProfile,
  DaphilePlayer,
  FavoriteStream,
  FolderItem,
  GenreItem,
  LmsPluginApp,
  LmsPluginItem,
  PlaylistItem,
  RepeatMode,
  ServerPowerAction,
  ServerPowerResult,
  ServerSummary,
  ShuffleMode,
} from '../types/daphile';

import {
  DEFAULT_BRIDGE_HTTPS_URL,
  DEFAULT_BRIDGE_URL,
  isCapacitorNative,
  isPrivateLanHost,
  isRemoteCloudOrigin,
  normalizeDaphileUrl,
} from '../utils/lanBridge';
import { formatSampleRate } from '../utils/formatters';

function parseNum(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function buildDirectAuthHeader(profile: DaphileHostProfile): Record<string, string> {
  if (profile.username) {
    const encoded = btoa(`${profile.username}:${profile.password ?? ''}`);
    return { Authorization: `Basic ${encoded}` };
  }
  return {};
}

function extractErrorMessage(err: unknown, fallback = 'Request failed'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err;
  if (typeof err === 'object' && err !== null) {
    const obj = err as Record<string, unknown>;
    const candidate = obj.message || obj.errorMessage || obj.error;
    if (typeof candidate === 'string' && candidate.trim()) return candidate;
  }
  return fallback;
}

interface DuffyAndroidNetResult {
  ok: boolean;
  status?: number;
  body?: string;
  error?: string;
  diagnostics?: string;
}

interface DuffyAndroidNetGlobal {
  DuffyAndroidNet?: {
    requestAsync?: (
      callbackId: string,
      url: string,
      method: string,
      headersJson: string,
      body: string,
      timeoutMs: number
    ) => void;
  };
  __duffyNetCallbacks?: Map<string, (payload: string) => void>;
  __duffyNetResolve?: (callbackId: string, payload: string) => void;
}

let duffyNetSeq = 0;

function hasAndroidNativeNet(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as DuffyAndroidNetGlobal;
  return Boolean(w.DuffyAndroidNet?.requestAsync);
}

async function nativeAndroidPostJson(
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs = 10000
): Promise<{ ok: boolean; status: number; json: () => Promise<Record<string, unknown>> }> {
  const w = window as unknown as DuffyAndroidNetGlobal;
  if (!w.__duffyNetCallbacks) {
    w.__duffyNetCallbacks = new Map();
  }
  if (!w.__duffyNetResolve) {
    w.__duffyNetResolve = (callbackId: string, payload: string) => {
      const cb = w.__duffyNetCallbacks?.get(callbackId);
      if (cb) {
        w.__duffyNetCallbacks?.delete(callbackId);
        cb(payload);
      }
    };
  }

  const callbackId = `dn_${++duffyNetSeq}_${Date.now()}`;
  const rawPayload = await new Promise<string>((resolve, reject) => {
    const safetyTimer = setTimeout(() => {
      w.__duffyNetCallbacks?.delete(callbackId);
      reject(new Error(`Native LAN bridge timed out reaching ${url}`));
    }, timeoutMs + 2500);

    w.__duffyNetCallbacks!.set(callbackId, (payload: string) => {
      clearTimeout(safetyTimer);
      resolve(payload);
    });

    try {
      w.DuffyAndroidNet!.requestAsync!(
        callbackId,
        url,
        'POST',
        JSON.stringify(headers),
        body,
        timeoutMs
      );
    } catch (invokeErr) {
      clearTimeout(safetyTimer);
      w.__duffyNetCallbacks?.delete(callbackId);
      reject(invokeErr);
    }
  });

  const parsed = JSON.parse(rawPayload) as DuffyAndroidNetResult;
  if (!parsed.ok) {
    const diagSuffix = parsed.diagnostics ? ` [${parsed.diagnostics}]` : '';
    throw new Error(`${parsed.error || 'Native LAN request failed'}${diagSuffix}`);
  }

  const status = typeof parsed.status === 'number' ? parsed.status : 200;
  const responseText = parsed.body ?? '';
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => JSON.parse(responseText) as Record<string, unknown>,
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 10000
): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try {
        controller?.abort();
      } catch {
        // ignore abort errors
      }
      reject(new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s reaching ${url}`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      fetch(url, controller ? { ...init, signal: controller.signal } : init),
      timeoutPromise,
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const HEAVY_LMS_VERBS = new Set([
  'albums',
  'titles',
  'artists',
  'genres',
  'playlists',
  'musicfolder',
  'rescan',
  'wipecache',
]);

export async function rpcCall<T = Record<string, unknown>>(
  profile: DaphileHostProfile,
  playerId: string,
  command: (string | number)[],
  opts?: { timeoutMs?: number; disablePortFallback?: boolean }
): Promise<T> {
  const normalizedHost = normalizeDaphileUrl(profile.hostUrl);
  const verb = typeof command[0] === 'string' ? command[0].toLowerCase() : '';
  const defaultTimeoutMs = HEAVY_LMS_VERBS.has(verb) ? 45000 : 10000;
  const timeoutMs = opts?.timeoutMs ?? defaultTimeoutMs;

  if (profile.mode === 'bridge') {
    const bridgeBase = normalizeDaphileUrl(profile.bridgeUrl || DEFAULT_BRIDGE_URL);
    const rpcUrl = `${bridgeBase}/jsonrpc.js?target=${encodeURIComponent(normalizedHost)}`;
    const res = await fetchWithTimeout(
      rpcUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildDirectAuthHeader(profile),
        },
        body: JSON.stringify({
          id: 1,
          method: 'slim.request',
          params: [playerId, command],
        }),
      },
      timeoutMs
    );
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errBody = await res.json();
        if (errBody?.error) detail = String(errBody.error);
      } catch {
        // ignore non-json error body
      }
      throw new Error(`LAN Bridge RPC failed (${detail})`);
    }
    const json = await res.json();
    if (json?.error) {
      throw new Error(json.error.message || 'LMS RPC error');
    }
    return (json?.result ?? {}) as T;
  }

  if (profile.mode === 'direct') {
    const executeDirect = async (targetOrigin: string): Promise<T> => {
      const rpcUrl = `${targetOrigin}/jsonrpc.js`;
      const headers = {
        'Content-Type': 'application/json',
        ...buildDirectAuthHeader(profile),
      };
      const body = JSON.stringify({
        id: 1,
        method: 'slim.request',
        params: [playerId, command],
      });

      const res = hasAndroidNativeNet()
        ? await nativeAndroidPostJson(rpcUrl, headers, body, timeoutMs)
        : await fetchWithTimeout(
            rpcUrl,
            {
              method: 'POST',
              headers,
              body,
            },
            timeoutMs
          );
      if (!res.ok) {
        throw new Error(`Direct Daphile RPC failed (${res.status})`);
      }
      const json = await res.json();
      if (json?.error) {
        throw new Error(json.error.message || 'LMS RPC error');
      }
      return (json?.result ?? {}) as T;
    };

    try {
      return await executeDirect(normalizedHost);
    } catch (primaryErr) {
      if (!opts?.disablePortFallback) {
        try {
          const parsed = new URL(normalizedHost);
          if (!parsed.port && parsed.protocol === 'http:') {
            const p9000 = new URL(normalizedHost);
            p9000.port = '9000';
            return await executeDirect(p9000.origin);
          }
        } catch {
          // ignore URL/fallback error and rethrow primary error
        }
      }
      throw primaryErr;
    }
  }

  const res = await fetchWithTimeout(
    '/api/daphile/rpc',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostUrl: normalizedHost,
        username: profile.username,
        password: profile.password,
        playerId,
        command,
        timeoutMs,
      }),
    },
    timeoutMs + 2000
  );
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `Proxy RPC failed (${res.status})`);
  }
  return (json.result ?? {}) as T;
}

export async function testDaphileConnection(profile: DaphileHostProfile): Promise<ConnectionTestResult> {
  const normalizedHost = normalizeDaphileUrl(profile.hostUrl);
  try {
    if (profile.mode === 'bridge') {
      const requestedBridge = normalizeDaphileUrl(profile.bridgeUrl || DEFAULT_BRIDGE_URL);
      const bridgeCandidates = Array.from(
        new Set([requestedBridge, DEFAULT_BRIDGE_URL, DEFAULT_BRIDGE_HTTPS_URL])
      );

      let workingBridge: string | null = null;
      for (const b of bridgeCandidates) {
        try {
          const healthRes = await fetch(`${b}/health`, { method: 'GET' });
          if (healthRes.ok) {
            workingBridge = b;
            break;
          }
        } catch {
          // try next bridge candidate
        }
      }

      if (!workingBridge) {
        const inIframe = typeof window !== 'undefined' && window.self !== window.top;
        return {
          ok: false,
          error: inIframe
            ? `Your browser blocked the preview iframe from reaching ${requestedBridge}. Click "Open App in Standalone Tab" above, then test again (or check that the bridge script is running in Terminal).`
            : `Browser could not reach Local Bridge at ${requestedBridge}. Ensure philedeck-lan-bridge.mjs is running, and if using HTTPS (:3091) click "Trust Local Cert" once.`,
        };
      }

      // Probe LMS port 9000 first, then port 80 via the reachable bridge
      const hostCandidates: string[] = [];
      const parsed = new URL(normalizedHost);
      if (!parsed.port && parsed.protocol === 'http:') {
        const p9000 = new URL(normalizedHost);
        p9000.port = '9000';
        hostCandidates.push(p9000.origin);
      }
      hostCandidates.push(normalizedHost);

      const errors: string[] = [];
      for (const candidate of hostCandidates) {
        try {
          const started = performance.now();
          const result = await rpcCall<Record<string, unknown>>(
            { ...profile, hostUrl: candidate, bridgeUrl: workingBridge },
            '',
            ['serverstatus', 0, 20],
            { timeoutMs: 5500 }
          );
          const latencyMs = Math.round(performance.now() - started);
          return {
            ok: true,
            latencyMs,
            resolvedUrl: candidate,
            resolvedBridgeUrl: workingBridge,
            version: String(result.version ?? 'Daphile / LMS'),
            playerCount: parseNum(result['player count'], 0),
          };
        } catch (err) {
          errors.push(`${candidate}: ${extractErrorMessage(err, 'Bridge request failed')}`);
        }
      }

      return {
        ok: false,
        error: `Connected to bridge (${workingBridge}), but Daphile did not answer (${errors.join(' | ')}). Verify Daphile's IP and port.`,
      };
    }

    if (profile.mode === 'direct') {
      if (
        !isCapacitorNative() &&
        typeof window !== 'undefined' &&
        window.location.protocol === 'https:' &&
        normalizedHost.startsWith('http://') &&
        !normalizedHost.startsWith('http://127.0.0.1') &&
        !normalizedHost.startsWith('http://localhost')
      ) {
        return {
          ok: false,
          error: `Browsers block insecure http:// requests (${normalizedHost}) from an https:// page (Mixed Content). Switch Transport Path to "Local LAN Bridge" or expose Daphile over HTTPS.`,
        };
      }

      const hostCandidates: string[] = [];
      try {
        const parsed = new URL(normalizedHost);
        if (!parsed.port && parsed.protocol === 'http:') {
          const p9000 = new URL(normalizedHost);
          p9000.port = '9000';
          hostCandidates.push(p9000.origin);
        }
      } catch {
        // ignore URL parse error
      }
      hostCandidates.push(normalizedHost);

      const errors: string[] = [];
      for (const candidate of hostCandidates) {
        try {
          const started = performance.now();
          const result = await rpcCall<Record<string, unknown>>(
            { ...profile, hostUrl: candidate },
            '',
            ['serverstatus', 0, 20],
            { timeoutMs: 5500, disablePortFallback: true }
          );
          const latencyMs = Math.round(performance.now() - started);
          return {
            ok: true,
            latencyMs,
            resolvedUrl: candidate,
            version: String(result.version ?? 'Daphile / LMS'),
            playerCount: parseNum(result['player count'], 0),
          };
        } catch (err) {
          errors.push(`${candidate}: ${extractErrorMessage(err, 'Direct request failed')}`);
        }
      }

      return {
        ok: false,
        error: `Direct request failed (${errors.join(' | ')}).${
          isCapacitorNative()
            ? ' Ensure your phone/TV is on the same Wi-Fi LAN as Daphile (not mobile 4G/5G).'
            : ''
        }`,
      };
    }

    const res = await fetch('/api/daphile/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostUrl: normalizedHost,
        username: profile.username,
        password: profile.password,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.error || `HTTP ${res.status}` };
    }
    const result = json.result ?? {};
    return {
      ok: true,
      latencyMs: json.latencyMs,
      resolvedUrl: json.resolvedUrl || normalizedHost,
      version: String(result.version ?? 'Daphile / LMS'),
      playerCount: parseNum(result['player count'], 0),
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Unable to reach Daphile host';
    if (isRemoteCloudOrigin() && isPrivateLanHost(normalizedHost)) {
      return {
        ok: false,
        error: `${normalizedHost} is on your local LAN and cannot be reached directly from the cloud preview (${raw}). Switch to Local LAN Bridge mode.`,
      };
    }
    return {
      ok: false,
      error: raw,
    };
  }
}

function isPlaceholderLmsArtwork(rawUrl?: string): boolean {
  if (!rawUrl) return true;
  const lower = rawUrl.trim().toLowerCase();
  if (!lower) return true;
  if (
    /^\/?html\/images\/(radio|music|cover|albums|playlists|artists|genres|favorites|podcasts|browse|search)/i.test(
      lower
    ) ||
    /^\/?music\/0\//i.test(lower) ||
    /^\/?music\/-\d*\//i.test(lower) ||
    /\/(radio|music|cover|nocover|cover_placeholder)\.(png|jpg|gif|svg)(\?|$)/i.test(lower)
  ) {
    return true;
  }
  return false;
}

export function resolveArtworkUrl(
  profile: DaphileHostProfile,
  trackOrCover?: { coverId?: string; artworkUrl?: string; id?: string; hasCoverArt?: boolean }
): string | undefined {
  if (!trackOrCover) return undefined;
  if (profile.mode === 'demo') {
    return trackOrCover.artworkUrl;
  }
  if (trackOrCover.hasCoverArt === false) {
    return undefined;
  }

  let rawPath: string | undefined;
  if (
    trackOrCover.artworkUrl &&
    trackOrCover.artworkUrl.trim() &&
    !isPlaceholderLmsArtwork(trackOrCover.artworkUrl)
  ) {
    rawPath = trackOrCover.artworkUrl.trim();
    if (!rawPath.startsWith('/') && !rawPath.startsWith('http')) {
      rawPath = `/${rawPath}`;
    }
  } else if (
    trackOrCover.coverId &&
    trackOrCover.coverId !== '0' &&
    !trackOrCover.coverId.startsWith('-')
  ) {
    rawPath = `/music/${trackOrCover.coverId}/cover_500x500_o.jpg`;
  } else if (trackOrCover.hasCoverArt === true && trackOrCover.id) {
    rawPath = `/music/${trackOrCover.id}/cover_500x500_o.jpg`;
  }

  if (!rawPath) return undefined;

  const normalizedHost = normalizeDaphileUrl(profile.hostUrl);

  if (profile.mode === 'bridge') {
    const bridgeBase = normalizeDaphileUrl(profile.bridgeUrl || DEFAULT_BRIDGE_URL);
    let bridgePath = rawPath;
    if (rawPath.startsWith('http')) {
      try {
        const u = new URL(rawPath);
        bridgePath = `${u.pathname}${u.search}`;
      } catch {
        return rawPath;
      }
    }
    const sep = bridgePath.includes('?') ? '&' : '?';
    return `${bridgeBase}${bridgePath}${sep}target=${encodeURIComponent(normalizedHost)}`;
  }

  if (profile.mode === 'direct') {
    return rawPath.startsWith('http') ? rawPath : `${normalizedHost}${rawPath}`;
  }

  const params = new URLSearchParams({
    hostUrl: normalizedHost,
    path: rawPath,
  });
  return `/api/daphile/artwork?${params.toString()}`;
}

const GENERIC_FOLDER_SEGMENTS = new Set([
  'music',
  'audio',
  'lossless',
  'hires',
  'hi-res',
  'flac',
  'dsd',
  'sacd',
  'mp3',
  'alac',
  'wav',
  'albums',
  'library',
  'downloads',
  'mnt',
  'media',
  'storage',
  'usb',
  'nas',
  'share',
  'public',
  'var',
  'home',
]);

function inferFormatFromUrl(urlStr?: string, nameStr?: string): string | undefined {
  const combined = `${urlStr || ''} ${nameStr || ''}`.toLowerCase();
  if (/\.flac(\b|\?|$)/.test(combined)) return 'FLAC';
  if (/\.dsf(\b|\?|$)/.test(combined)) return 'DSF';
  if (/\.dff(\b|\?|$)/.test(combined)) return 'DFF';
  if (/\.alac(\b|\?|$)/.test(combined)) return 'ALAC';
  if (/\.wav(\b|\?|$)/.test(combined)) return 'WAV';
  if (/\.aiff?(\b|\?|$)/.test(combined)) return 'AIFF';
  if (/\.mp3(\b|\?|$)/.test(combined)) return 'MP3';
  if (/\.aacp?(\b|\?|$)/.test(combined)) return 'AAC';
  if (/\.m4a(\b|\?|$)/.test(combined)) return 'M4A';
  if (/\.opus(\b|\?|$)/.test(combined)) return 'OPUS';
  if (/\.ogg(\b|\?|$)/.test(combined)) return 'OGG';
  if (/\.wv(\b|\?|$)/.test(combined)) return 'WV';
  if (/\.ape(\b|\?|$)/.test(combined)) return 'APE';
  return undefined;
}

export function normalizeLmsFormat(
  rawType?: unknown,
  urlLower = '',
  remoteTitle = '',
  rawAlbum = '',
  bitrate = ''
): string {
  const rawUpper = String(rawType ?? '').trim().toUpperCase();
  if (rawUpper === 'FLC' || rawUpper === 'FLAC') return 'FLAC';
  if (rawUpper === 'ALC' || rawUpper === 'ALAC') return 'ALAC';
  if (rawUpper === 'AIF' || rawUpper === 'AIFF') return 'AIFF';

  const isOggFlacCode =
    rawUpper === 'OGF' ||
    rawUpper.startsWith('OGF ') ||
    rawUpper.includes('OGF/') ||
    rawUpper.includes('OGF-');
  const isOggFlacStream =
    isOggFlacCode ||
    (rawUpper.includes('OGG') &&
      (urlLower.includes('flacm') ||
        urlLower.includes('/flac') ||
        urlLower.includes('-flac') ||
        urlLower.endsWith('.flac') ||
        remoteTitle.toLowerCase().includes('flac') ||
        rawAlbum.toLowerCase().includes('flac') ||
        (urlLower.includes('radioparadise.com') && bitrate.toLowerCase().includes('lossless'))));

  if (isOggFlacStream) {
    return rawUpper.includes('RADIO') || urlLower.startsWith('http') ? 'FLAC RADIO' : 'FLAC';
  }

  if (rawUpper && rawUpper !== 'UNKNOWN' && rawUpper !== 'AUDIO' && rawUpper !== 'STREAM') {
    return rawUpper;
  }

  return inferFormatFromUrl(urlLower) || rawUpper || 'FLAC';
}

function parsePositiveBitrate(rawBitrate: unknown): string | undefined {
  const s = String(rawBitrate ?? '').trim();
  if (!s) return undefined;
  if (/^0+(?:[.,]0+)?\s*(?:k?bps)?(?:\s+(?:vbr|cbr|abr))?$/i.test(s)) {
    return undefined;
  }
  const m = /^([\d.,]+)\s*(kbps|bps)?(?:\s+(VBR|CBR|ABR))?$/i.exec(s);
  if (m) {
    const num = Number(m[1].replace(/,/g, ''));
    if (!Number.isFinite(num) || num <= 0) {
      return undefined;
    }
    const unit = (m[2] || 'kbps').toLowerCase();
    const modeSuffix = m[3] ? ` ${m[3].toUpperCase()}` : '';
    return `${Math.round(num).toLocaleString('en-US')} ${unit}${modeSuffix}`;
  }
  return s.includes('bps') ? s : `${s} kbps`;
}

const UNCOMPRESSED_PCM_FORMATS = new Set(['WAV', 'AIFF', 'PCM', 'LPCM']);
const COMPRESSED_LOSSLESS_FORMATS = new Set(['FLAC', 'FLAC RADIO', 'ALAC', 'APE', 'WV']);

function resolveBitrateDisplay(
  rawBitrate: unknown,
  meta: {
    filesize: number;
    duration: number;
    formatLabel: string;
    samplerate: number;
    samplesize: number;
    channels: number;
  }
): string {
  const parsed = parsePositiveBitrate(rawBitrate);
  if (parsed) return parsed;

  if (meta.filesize > 0 && meta.duration > 0) {
    const kbps = Math.round((meta.filesize * 8) / (meta.duration * 1000));
    if (Number.isFinite(kbps) && kbps > 0) {
      return `${kbps.toLocaleString('en-US')} kbps`;
    }
  }

  const fmtUpper = meta.formatLabel.toUpperCase();
  const isDsd =
    fmtUpper === 'DSF' ||
    fmtUpper === 'DFF' ||
    meta.samplesize === 1 ||
    meta.samplerate >= 2822400;

  if ((isDsd || UNCOMPRESSED_PCM_FORMATS.has(fmtUpper)) && meta.samplerate > 0) {
    const bits = isDsd ? 1 : meta.samplesize > 0 ? meta.samplesize : 16;
    const ch = meta.channels > 0 ? meta.channels : 2;
    const kbps = Math.round((meta.samplerate * bits * ch) / 1000);
    if (Number.isFinite(kbps) && kbps > 0) {
      return `${kbps.toLocaleString('en-US')} kbps`;
    }
  }

  if (COMPRESSED_LOSSLESS_FORMATS.has(fmtUpper)) {
    return 'Lossless VBR';
  }

  return '';
}

const SHARE_MOUNT_PREFIX_SEGMENTS = new Set([
  'srv',
  'daphile',
  'mediaserver',
  'mnt',
  'media',
  'storage',
  'share',
  'shares',
  'cifs',
  'smb',
  'nfs',
  'nas',
  'usb',
  'disk',
  'disks',
  'volume',
  'volumes',
  'home',
  'var',
  'library',
  'music',
  'audio',
  'local',
  'data',
]);

export function extractNetworkShareName(urlStr?: string, isDirectory = false): string | undefined {
  if (!urlStr) return undefined;
  const trimmed = urlStr.trim();
  const lower = trimmed.toLowerCase();
  const isFileLike =
    lower.startsWith('file://') ||
    lower.startsWith('/') ||
    lower.includes('/mnt/') ||
    lower.includes('/media/') ||
    lower.includes('/srv/daphile/') ||
    lower.includes('/storage/');
  if (!isFileLike) return undefined;

  let pathPart = lower.startsWith('file://') ? trimmed.replace(/^file:\/\//i, '') : trimmed;
  try {
    pathPart = decodeURIComponent(pathPart);
  } catch {
    // keep raw path if malformed URI
  }

  const allSegments = pathPart.split(/[\\/]+/).filter(Boolean);
  const dirSegments = isDirectory ? allSegments : allSegments.slice(0, -1);
  if (dirSegments.length === 0) return undefined;

  for (const seg of dirSegments) {
    const clean = seg.trim();
    const cleanLower = clean.toLowerCase();
    if (!clean) continue;
    if (SHARE_MOUNT_PREFIX_SEGMENTS.has(cleanLower)) continue;
    if (/^(?:cifs|smb|nfs|usb)[_-].+$/i.test(clean)) continue;
    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(clean)) continue;
    if (/^(?:sd[a-z]\d*|nvme\d+n\d+(?:p\d+)?|uuid-[a-f0-9-]+)$/i.test(clean)) continue;
    return clean.replace(/[_]+/g, ' ');
  }

  return dirSegments[0]?.replace(/[_]+/g, ' ') || undefined;
}

export function resolveMediaSourceLabel(meta: {
  url?: string;
  artworkUrl?: string;
  album?: string;
  title?: string;
}): string {
  const u = (meta.url || '').trim().toLowerCase();
  const art = (meta.artworkUrl || '').trim().toLowerCase();
  const alb = (meta.album || '').trim().toLowerCase();
  const combined = `${u} ${art}`;

  if (combined.includes('tidal.com') || combined.includes('tidal://') || combined.includes('tidalhifi') || u.includes('tidal')) {
    return 'TIDAL';
  }
  if (combined.includes('qobuz.com') || combined.includes('qobuz://') || u.includes('qobuz')) {
    return 'Qobuz';
  }
  if (combined.includes('youtube.com') || combined.includes('youtu.be') || combined.includes('ytimg.com') || combined.includes('youtube://') || u.includes('youtube')) {
    return 'YouTube';
  }
  if (combined.includes('spotify') || combined.includes('spotty') || combined.includes('scdn.co')) {
    return 'Spotify';
  }
  if (combined.includes('soundcloud')) {
    return 'SoundCloud';
  }
  if (combined.includes('deezer')) {
    return 'Deezer';
  }
  if (combined.includes('radioparadise.com')) {
    return 'Radio Paradise';
  }
  if (combined.includes('radiorecord') || combined.includes('hostingradio.ru')) {
    return 'Radio Record';
  }
  if (combined.includes('revma.com') || combined.includes('radiofg') || alb.includes('radio fg')) {
    return 'Radio FG';
  }
  if (combined.includes('tunein') || combined.includes('radiotime.com')) {
    return 'TuneIn Radio';
  }

  if (u.startsWith('http://') || u.startsWith('https://')) {
    try {
      const host = new URL(u).hostname.replace(/^www\./i, '');
      return host ? `Stream · ${host}` : 'Web Stream';
    } catch {
      return 'Web Stream';
    }
  }

  const share = extractNetworkShareName(meta.url, false);
  if (share) {
    return `Local · ${share}`;
  }

  if (u.startsWith('file://') || u.startsWith('/')) {
    return 'Local / Music Folders';
  }

  return 'Local / Music Folders';
}

function parseFolderAlbumAndYear(urlStr: string): { album?: string; year?: string } {
  if (!urlStr) return {};
  const lower = urlStr.toLowerCase();
  const isLocalPath =
    lower.startsWith('file://') ||
    lower.startsWith('/') ||
    lower.includes('/mnt/') ||
    lower.includes('/media/') ||
    lower.includes('/storage/');
  if (!isLocalPath) return {};

  let pathPart = urlStr;
  if (lower.startsWith('file://')) {
    pathPart = urlStr.replace(/^file:\/\//i, '');
  }
  try {
    pathPart = decodeURIComponent(pathPart);
  } catch {
    // keep raw path if malformed URI
  }

  const segments = pathPart.split(/[\\/]+/).filter(Boolean);
  if (segments.length < 2) return {};

  // Drop file name, pick parent directory (step past "CD1" / "Disc 1" subfolders)
  let folderIdx = segments.length - 2;
  if (folderIdx > 0 && /^(cd|disc|disk)\s*\d+$/i.test(segments[folderIdx].trim())) {
    folderIdx -= 1;
  }

  const folder = segments[folderIdx]?.trim();
  if (!folder || GENERIC_FOLDER_SEGMENTS.has(folder.toLowerCase())) {
    return {};
  }

  const yearMatch = /\b(19\d\d|20\d\d)\b/.exec(folder);
  const year = yearMatch ? yearMatch[1] : undefined;

  let album = folder
    .replace(/\s*[\[(](?:19\d\d|20\d\d)[\])]\s*/g, ' ')
    .replace(/^(?:19\d\d|20\d\d)\s*[-–.]\s*/, '')
    .replace(/\s*[-–]\s*(?:19\d\d|20\d\d)\s*$/, '')
    .replace(/\s*[\[(](?:flac|dsd\d*|sacd|24[-/]\d+|16[-/]\d+|hi-res|web|cd|vinyl|lossless)[\])]\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!album || GENERIC_FOLDER_SEGMENTS.has(album.toLowerCase())) {
    album = '';
  }

  return { album: album || undefined, year };
}

export function formatAlbumSpecSummary(
  rawFormat: string,
  samplesize: number,
  samplerate: number
): string {
  const fmt = normalizeLmsFormat(rawFormat);
  const cleanFmt = fmt === 'FLAC RADIO' ? 'FLAC' : fmt;
  const isDsd =
    cleanFmt === 'DSF' ||
    cleanFmt === 'DFF' ||
    samplesize === 1 ||
    samplerate >= 2822400;

  if (isDsd) {
    const mult = samplerate > 0 ? Math.round(samplerate / 44100) : 64;
    const dsdTier = mult >= 256 ? 'DSD256' : mult >= 128 ? 'DSD128' : 'DSD64';
    const ext = cleanFmt === 'DFF' ? 'DFF' : 'DSF';
    return `${dsdTier} · 1-bit ${ext}`;
  }

  if (samplesize > 1 && samplerate > 0) {
    return `${cleanFmt} · ${samplesize}-bit / ${formatSampleRate(samplerate)}`;
  }

  if (samplerate > 0) {
    return `${cleanFmt} · ${formatSampleRate(samplerate)}`;
  }

  return cleanFmt || 'FLAC';
}

export function mapLmsTrack(raw: Record<string, unknown>): AudioTrack {
  const samplerate = parseNum(raw.samplerate, 44100);
  const samplesize = parseNum(raw.samplesize, 16);
  const channels = parseNum(raw.channels, 2) || 2;
  const duration = parseNum(raw.duration, 0);
  const filesize = parseNum(raw.filesize, 0);
  const urlStr = raw.url ? String(raw.url) : '';
  const urlLower = urlStr.toLowerCase();

  const rawBitrateText = String(raw.bitrate ?? '').trim();
  const remoteTitle =
    typeof raw.remote_title === 'string' && raw.remote_title.trim()
      ? raw.remote_title.trim()
      : '';
  const rawAlbum = typeof raw.album === 'string' && raw.album.trim() ? raw.album.trim() : '';
  const folderMeta = !rawAlbum || !raw.year ? parseFolderAlbumAndYear(urlStr) : {};

  const albumLabel =
    rawAlbum ||
    folderMeta.album ||
    remoteTitle ||
    (urlLower.includes('radioparadise.com') ? 'Radio Paradise' : 'Single / Stream');

  const formatLabel = normalizeLmsFormat(raw.type, urlLower, remoteTitle, rawAlbum, rawBitrateText);
  const bitrate = resolveBitrateDisplay(raw.bitrate, {
    filesize,
    duration,
    formatLabel,
    samplerate,
    samplesize,
    channels,
  });

  const rawYear = parseNum(raw.year, 0);
  let resolvedYearStr = rawYear > 0 ? String(rawYear) : folderMeta.year;
  if (!resolvedYearStr && rawAlbum) {
    const yearMatch = /\b(19\d\d|20\d\d)\b/.exec(rawAlbum);
    if (yearMatch) resolvedYearStr = yearMatch[1];
  }
  if (!resolvedYearStr && urlLower) {
    const yearMatch = /\b(19\d\d|20\d\d)\b/.exec(urlLower);
    if (yearMatch) resolvedYearStr = yearMatch[1];
  }

  const dynamicRange =
    raw.dynamic_range !== undefined
      ? parseNum(raw.dynamic_range)
      : raw.dr !== undefined
      ? parseNum(raw.dr)
      : undefined;

  const rawRg =
    raw.replay_gain !== undefined
      ? parseNum(raw.replay_gain, Number.NaN)
      : raw.replay_gain_db !== undefined
      ? parseNum(raw.replay_gain_db, Number.NaN)
      : Number.NaN;
  const replayGainDb = Number.isFinite(rawRg) ? Math.round(rawRg * 100) / 100 : undefined;

  const rawArtworkUrl = typeof raw.artwork_url === 'string' ? raw.artwork_url.trim() : '';
  const realArtworkUrl =
    rawArtworkUrl && !isPlaceholderLmsArtwork(rawArtworkUrl) ? rawArtworkUrl : undefined;
  const rawCoverId = raw.coverid ? String(raw.coverid).trim() : '';
  const coverId =
    rawCoverId && rawCoverId !== '0' && !rawCoverId.startsWith('-') ? rawCoverId : undefined;
  const coverArtFlag = raw.coverart !== undefined ? parseNum(raw.coverart, 0) === 1 : undefined;
  const hasCoverArt = Boolean(realArtworkUrl || coverId || coverArtFlag === true);

  const sourceLabel = resolveMediaSourceLabel({
    url: urlStr,
    artworkUrl: realArtworkUrl,
    album: albumLabel,
    title: String(raw.title ?? ''),
  });

  return {
    id: String(raw.id ?? raw.track_id ?? `${raw.title}-${raw['playlist index'] ?? Math.random()}`),
    title: String(raw.title ?? 'Untitled Track'),
    artist: String(raw.artist ?? raw.albumartist ?? 'Unknown Artist'),
    album: albumLabel,
    albumId: raw.album_id ? String(raw.album_id) : undefined,
    artistId: raw.artist_id ? String(raw.artist_id) : undefined,
    genre: raw.genre ? String(raw.genre) : undefined,
    year: resolvedYearStr,
    tracknum: raw.tracknum ? parseNum(raw.tracknum) : undefined,
    duration,
    bitrate,
    samplerate,
    samplesize,
    format: formatLabel,
    channels,
    replayGainDb,
    dynamicRange,
    coverId,
    artworkUrl: realArtworkUrl,
    hasCoverArt,
    url: urlStr || undefined,
    sourceLabel,
    isHiRes:
      samplerate > 48000 || samplesize > 16 || formatLabel === 'DSF' || formatLabel === 'DFF',
  };
}

export function getPlaybackSourceLabel(track?: AudioTrack | null): string {
  if (!track) return 'Music Folders';
  const u = (track.url || '').toLowerCase();
  const albumLower = (track.album || '').toLowerCase();
  if (!u) {
    return 'Music Folders';
  }
  if (u.includes('tidal.com') || u.includes('tidal')) return 'TIDAL HiFi';
  if (u.includes('qobuz.com') || u.includes('qobuz')) return 'Qobuz Studio';
  if (u.includes('radioparadise.com')) return 'Radio Paradise';
  if (u.includes('radiorecord') || u.includes('hostingradio.ru')) return 'Radio Record';
  if (u.includes('revma.com') || u.includes('radiofg') || albumLower.includes('radio fg')) return 'Radio FG';
  if (u.includes('spotify') || u.includes('spotty')) return 'Spotify Connect';
  if (u.includes('youtube')) return 'YouTube Music';
  if (u.includes('soundcloud')) return 'SoundCloud';
  if (u.includes('tunein')) return 'TuneIn Radio';
  if (u.startsWith('file://') || u.startsWith('/mnt/') || u.startsWith('/media/') || u.includes('/storage/') || u.includes('/music/')) {
    return 'Music Folders';
  }
  if (u.startsWith('http://') || u.startsWith('https://')) {
    return 'Internet Radio';
  }
  return 'Music Folders';
}

export async function fetchServerOverview(profile: DaphileHostProfile): Promise<{
  summary: ServerSummary;
  players: DaphilePlayer[];
}> {
  const res = await rpcCall<Record<string, unknown>>(profile, '', ['serverstatus', 0, 50]);
  let rawPlayers = Array.isArray(res.players_loop) ? (res.players_loop as Record<string, unknown>[]) : [];

  if (rawPlayers.length === 0) {
    try {
      const fallbackPlayers = await rpcCall<Record<string, unknown>>(profile, '', ['players', 0, 50]);
      if (Array.isArray(fallbackPlayers.players_loop)) {
        rawPlayers = fallbackPlayers.players_loop as Record<string, unknown>[];
      }
    } catch {
      // ignore fallback error
    }
  }

  const players: DaphilePlayer[] = rawPlayers.map((p) => ({
    playerid: String(p.playerid ?? ''),
    name: String(p.name ?? 'Daphile Player'),
    model: String(p.modelname ?? p.model ?? 'Squeezelite'),
    ip: String(p.ip ?? ''),
    power: parseNum(p.power, 1) === 1,
    connected: parseNum(p.connected, 1) === 1,
    isplaying: parseNum(p.isplaying, 0) === 1,
    mode: parseNum(p.isplaying, 0) === 1 ? 'play' : 'pause',
    volume: 100,
    muted: false,
    repeat: 0,
    shuffle: 0,
    time: 0,
    duration: 0,
    playlistCurIndex: 0,
    playlistTracks: 0,
    syncSlaves: [],
    dacLabel: String(p.modelname ?? p.model ?? 'ALSA Output'),
  }));

  const summary: ServerSummary = {
    version: `LMS / Daphile ${String(res.version ?? '')}`.trim(),
    totalAlbums: parseNum(res['info total albums'], 0),
    totalArtists: parseNum(res['info total artists'], 0),
    totalSongs: parseNum(res['info total songs'], 0),
    totalGenres: parseNum(res['info total genres'], 0),
    lastScanLabel: res.lastscan ? new Date(parseNum(res.lastscan) * 1000).toLocaleString() : 'Ready',
    rescanning: parseNum(res.rescan, 0) === 1,
  };

  return { summary, players };
}

const songInfoTechCache = new Map<string, Record<string, unknown>>();

function mergeMissingTrackFields(
  base: Record<string, unknown>,
  extra: Record<string, unknown>
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...base };
  const isZeroOrEmpty = (val: unknown): boolean => {
    if (val === undefined || val === null) return true;
    const s = String(val).trim();
    if (!s) return true;
    return /^0+(?:[.,]0+)?(?:\s*k?bps)?$/i.test(s);
  };

  for (const key of [
    'bitrate',
    'filesize',
    'samplerate',
    'samplesize',
    'duration',
    'type',
    'channels',
    'artwork_url',
    'coverid',
    'album',
    'artist',
    'title',
    'remote_title',
    'genre',
    'year',
    'replay_gain',
    'dynamic_range',
    'dr',
  ]) {
    if (isZeroOrEmpty(merged[key]) && !isZeroOrEmpty(extra[key])) {
      merged[key] = extra[key];
    }
  }
  return merged;
}

export async function fetchPlayerStatus(
  profile: DaphileHostProfile,
  playerId: string
): Promise<{
  playerPatch: Partial<DaphilePlayer>;
  queue: AudioTrack[];
}> {
  // tags: a=artist, d=duration, c=coverid, l=album, K=artwork_url, j=coverart, y=year, t=tracknum, e=album_id, u=url, r=bitrate, R=replay_gain, T=samplerate, I=samplesize, o=type, g=genre, N=remote_title, f=filesize
  const res = await rpcCall<Record<string, unknown>>(profile, playerId, [
    'status',
    0,
    500,
    'tags:adclKjyteuRrToIgNf',
  ]);

  const rawQueue = Array.isArray(res.playlist_loop)
    ? (res.playlist_loop as Record<string, unknown>[]).map((item) => ({ ...item }))
    : [];

  const curIndex = parseNum(res.playlist_cur_index, 0);
  if (rawQueue[curIndex]) {
    if (res.remoteMeta && typeof res.remoteMeta === 'object' && !Array.isArray(res.remoteMeta)) {
      rawQueue[curIndex] = mergeMissingTrackFields(
        rawQueue[curIndex],
        res.remoteMeta as Record<string, unknown>
      );
    }

    const activeRaw = rawQueue[curIndex];
    const hasPositiveBr = Boolean(parsePositiveBitrate(activeRaw.bitrate));
    const hasFilesize = parseNum(activeRaw.filesize, 0) > 0;
    const trackUrl = activeRaw.url ? String(activeRaw.url).trim() : '';

    if (!hasPositiveBr && !hasFilesize && trackUrl) {
      const cacheKey = `${profile.hostUrl}|${trackUrl}`;
      let extraMeta = songInfoTechCache.get(cacheKey);
      if (!extraMeta) {
        try {
          const infoRes = await rpcCall<Record<string, unknown>>(
            profile,
            '',
            ['songinfo', 0, 50, `url:${trackUrl}`, 'tags:rfdTIo'],
            { timeoutMs: 2500 }
          );
          const loop = Array.isArray(infoRes.songinfo_loop)
            ? (infoRes.songinfo_loop as Record<string, unknown>[])
            : [];
          const flat: Record<string, unknown> = {};
          for (const entry of loop) {
            if (entry && typeof entry === 'object') {
              Object.assign(flat, entry);
            }
          }
          extraMeta = flat;
        } catch {
          extraMeta = {};
        }
        if (songInfoTechCache.size > 300) {
          songInfoTechCache.clear();
        }
        songInfoTechCache.set(cacheKey, extraMeta);
      }
      if (extraMeta && Object.keys(extraMeta).length > 0) {
        rawQueue[curIndex] = mergeMissingTrackFields(activeRaw, extraMeta);
      }
    }
  }

  const queue = rawQueue.map(mapLmsTrack);
  const rawVol = parseNum(res['mixer volume'], 100);
  const muted = rawVol < 0;

  const syncSlavesRaw = typeof res.sync_slaves === 'string' && res.sync_slaves ? res.sync_slaves.split(',') : [];

  const modeStr = String(res.mode ?? 'stop');
  const mode: 'play' | 'pause' | 'stop' =
    modeStr === 'play' ? 'play' : modeStr === 'pause' ? 'pause' : 'stop';

  return {
    playerPatch: {
      power: parseNum(res.power, 1) === 1,
      mode,
      isplaying: mode === 'play',
      volume: Math.abs(rawVol),
      muted,
      repeat: parseNum(res['playlist repeat'], 0) as RepeatMode,
      shuffle: parseNum(res['playlist shuffle'], 0) as ShuffleMode,
      time: parseNum(res.time, 0),
      duration: parseNum(res.duration, queue[curIndex]?.duration ?? 0),
      playlistCurIndex: curIndex,
      playlistTracks: parseNum(res.playlist_tracks, queue.length),
      syncMaster: res.sync_master ? String(res.sync_master) : undefined,
      syncSlaves: syncSlavesRaw,
    },
    queue,
  };
}

async function fetchPaginatedLoop(
  profile: DaphileHostProfile,
  verb: string,
  loopKey: string,
  extraArgs: (string | number)[],
  {
    pageSize = 250,
    maxItems = 10000,
    timeoutMs = 45000,
  }: { pageSize?: number; maxItems?: number; timeoutMs?: number } = {}
): Promise<{ items: Record<string, unknown>[]; totalCount: number }> {
  const collected: Record<string, unknown>[] = [];
  let start = 0;
  let totalCount = 0;

  while (collected.length < maxItems) {
    const batchSize = Math.min(pageSize, maxItems - collected.length);
    const res = await rpcCall<Record<string, unknown>>(
      profile,
      '',
      [verb, start, batchSize, ...extraArgs],
      { timeoutMs }
    );
    const loop = Array.isArray(res[loopKey]) ? (res[loopKey] as Record<string, unknown>[]) : [];
    if (res.count !== undefined) {
      totalCount = parseNum(res.count, collected.length + loop.length);
    }
    collected.push(...loop);
    if (loop.length < batchSize) break;
    if (totalCount > 0 && collected.length >= totalCount) break;
    start += loop.length;
  }

  return {
    items: collected,
    totalCount: totalCount || collected.length,
  };
}

export async function fetchLibraryAlbums(
  profile: DaphileHostProfile,
  opts: string | { search?: string; artistId?: string; genreId?: string; maxItems?: number } = ''
): Promise<AlbumItem[]> {
  const options = typeof opts === 'string' ? { search: opts } : opts;
  const filterArgs: (string | number)[] = [];
  if (options.search?.trim()) filterArgs.push(`search:${options.search.trim()}`);
  if (options.artistId) filterArgs.push(`artist_id:${options.artistId}`);
  if (options.genreId) filterArgs.push(`genre_id:${options.genreId}`);

  const maxItems = options.maxItems ?? 5000;
  let items: Record<string, unknown>[];
  try {
    ({ items } = await fetchPaginatedLoop(
      profile,
      'albums',
      'albums_loop',
      ['tags:aljyesSTor', ...filterArgs],
      {
        pageSize: 150,
        maxItems,
        timeoutMs: 45000,
      }
    ));
  } catch {
    ({ items } = await fetchPaginatedLoop(
      profile,
      'albums',
      'albums_loop',
      ['tags:aljyg', ...filterArgs],
      {
        pageSize: 150,
        maxItems,
        timeoutMs: 45000,
      }
    ));
  }

  return items.map((a) => {
    const rawArtwork = a.artwork_url ? String(a.artwork_url).trim() : '';
    const realArtwork = rawArtwork && !isPlaceholderLmsArtwork(rawArtwork) ? rawArtwork : undefined;
    const rawCid = a.artwork_track_id ? String(a.artwork_track_id).trim() : '';
    const validCid = rawCid && rawCid !== '0' && !rawCid.startsWith('-') ? rawCid : undefined;
    const rawUrl = a.url ? String(a.url).trim() : '';

    const hasExplicitRate = a.samplerate !== undefined && parseNum(a.samplerate, 0) > 0;
    const hasExplicitType = typeof a.type === 'string' && a.type.trim().length > 0;
    const samplerate = parseNum(a.samplerate, 44100);
    const samplesize = parseNum(a.samplesize, 16);
    const typeStr = hasExplicitType ? normalizeLmsFormat(a.type) : 'FLAC';
    const isDsd = typeStr === 'DSF' || typeStr === 'DFF' || samplesize === 1 || samplerate >= 2822400;
    const isHiRes = samplerate > 48000 || samplesize > 16 || isDsd;
    const formatSummary =
      hasExplicitRate || hasExplicitType
        ? formatAlbumSpecSummary(typeStr, samplesize, samplerate)
        : 'Lossless / Library';

    const sourceLabel =
      rawUrl || (realArtwork && /^https?:\/\//i.test(realArtwork))
        ? resolveMediaSourceLabel({ url: rawUrl, artworkUrl: realArtwork, album: String(a.album ?? '') })
        : undefined;

    return {
      id: String(a.id ?? ''),
      title: String(a.album ?? 'Unknown Album'),
      artist: String(a.artist ?? 'Various Artists'),
      year: a.year && Number(a.year) > 0 ? String(a.year) : '—',
      genre: String(a.genre ?? 'Library'),
      trackCount: parseNum(a.count, 0),
      formatSummary,
      samplerate,
      samplesize,
      coverId: validCid,
      artworkUrl: realArtwork,
      hasCoverArt: Boolean(realArtwork || validCid),
      sourceLabel,
      isHiRes,
    };
  });
}

function trackResolutionRank(t: Pick<AudioTrack, 'samplerate' | 'samplesize' | 'format'>): number {
  const fmt = t.format.toUpperCase();
  const isDsd = fmt === 'DSF' || fmt === 'DFF' || t.samplesize === 1 || t.samplerate >= 2822400;
  if (isDsd) return 10_000_000 + (t.samplerate || 2822400);
  if (fmt === 'MP3' || fmt === 'AAC' || fmt === 'OGG' || fmt === 'OPUS') {
    return t.samplerate || 44100;
  }
  return (t.samplesize || 16) * (t.samplerate || 44100);
}

export async function enrichAlbumsWithTrackSpecs(
  profile: DaphileHostProfile,
  albums: AlbumItem[],
  knownTracks: AudioTrack[]
): Promise<AlbumItem[]> {
  if (albums.length === 0) return albums;

  const bestByAlbum = new Map<string, AudioTrack>();
  for (const t of knownTracks) {
    if (!t.albumId) continue;
    const prev = bestByAlbum.get(t.albumId);
    if (!prev || trackResolutionRank(t) > trackResolutionRank(prev)) {
      bestByAlbum.set(t.albumId, t);
    }
  }

  // Probe visible albums still lacking track-level specs, bitrate, or source URL origin
  const missingIds = albums
    .filter(
      (a) =>
        !bestByAlbum.has(a.id) &&
        (a.formatSummary === 'Lossless / Library' || !a.sourceLabel || !a.bitrateSummary)
    )
    .slice(0, 24)
    .map((a) => a.id);

  if (missingIds.length > 0 && profile.mode !== 'demo') {
    const CONCURRENCY = 2;
    for (let i = 0; i < missingIds.length; i += CONCURRENCY) {
      const batch = missingIds.slice(i, i + CONCURRENCY);
      await Promise.all(
        batch.map(async (albumId) => {
          try {
            const res = await rpcCall<Record<string, unknown>>(
              profile,
              '',
              ['titles', 0, 8, `album_id:${albumId}`, 'tags:dclKyuRrToIgf'],
              { timeoutMs: 10000 }
            );
            const loop = Array.isArray(res.titles_loop)
              ? (res.titles_loop as Record<string, unknown>[])
              : [];
            for (const raw of loop) {
              const mapped = mapLmsTrack({ ...raw, album_id: albumId });
              const prev = bestByAlbum.get(albumId);
              if (!prev || trackResolutionRank(mapped) > trackResolutionRank(prev)) {
                bestByAlbum.set(albumId, mapped);
              }
            }
          } catch {
            // Non-fatal: keep existing summary if single album probe fails
          }
        })
      );
    }
  }

  return albums.map((album) => {
    const best = bestByAlbum.get(album.id);
    if (!best) return album;
    const formatSummary = formatAlbumSpecSummary(best.format, best.samplesize, best.samplerate);
    return {
      ...album,
      formatSummary,
      bitrateSummary: best.bitrate || album.bitrateSummary,
      samplerate: best.samplerate,
      samplesize: best.samplesize,
      year: album.year === '—' && best.year ? best.year : album.year,
      genre: album.genre === 'Library' && best.genre ? best.genre : album.genre,
      sourceLabel: best.sourceLabel || album.sourceLabel,
      isHiRes: Boolean(best.isHiRes),
    };
  });
}

export async function fetchAlbumTracks(profile: DaphileHostProfile, albumId: string): Promise<AudioTrack[]> {
  const { items } = await fetchPaginatedLoop(
    profile,
    'titles',
    'titles_loop',
    [`album_id:${albumId}`, 'tags:adclKjyteuRrToIgf', 'sort:tracknum'],
    { pageSize: 500, maxItems: 2000 }
  );
  return items.map(mapLmsTrack);
}

export async function fetchLibraryTracks(
  profile: DaphileHostProfile,
  opts: string | { search?: string; start?: number; limit?: number } = ''
): Promise<{ items: AudioTrack[]; totalCount: number }> {
  const options = typeof opts === 'string' ? { search: opts } : opts;
  const start = options.start ?? 0;
  const limit = options.limit ?? 150;
  const searchTerm = options.search?.trim();
  const cmd: (string | number)[] = ['titles', start, limit, 'tags:adclKjyteuRrToIgf', 'sort:albumtrack'];
  if (searchTerm) {
    cmd.push(`search:${searchTerm}`);
  }
  let res: Record<string, unknown>;
  try {
    res = await rpcCall<Record<string, unknown>>(profile, '', cmd, { timeoutMs: 45000 });
  } catch {
    // On very large libraries (60k+ tracks), sort:albumtrack + heavy tags can exceed SQLite latency; retry lightweight
    const fallbackCmd: (string | number)[] = ['titles', start, limit, 'tags:adclKjyteuo'];
    if (searchTerm) {
      fallbackCmd.push(`search:${searchTerm}`);
    }
    res = await rpcCall<Record<string, unknown>>(profile, '', fallbackCmd, { timeoutMs: 45000 });
  }
  const loop = Array.isArray(res.titles_loop) ? (res.titles_loop as Record<string, unknown>[]) : [];
  const totalCount = res.count !== undefined ? parseNum(res.count, start + loop.length) : start + loop.length;
  return {
    items: loop.map(mapLmsTrack),
    totalCount,
  };
}

export async function fetchLibraryArtists(
  profile: DaphileHostProfile,
  opts: string | { search?: string; maxItems?: number } = ''
): Promise<ArtistItem[]> {
  const options = typeof opts === 'string' ? { search: opts } : opts;
  const extra: (string | number)[] = [];
  if (options.search?.trim()) extra.push(`search:${options.search.trim()}`);
  const { items } = await fetchPaginatedLoop(profile, 'artists', 'artists_loop', extra, {
    pageSize: 250,
    maxItems: options.maxItems ?? 2000,
  });
  return items.map((a) => ({
    id: String(a.id ?? ''),
    name: String(a.artist ?? 'Unknown Artist'),
  }));
}

export async function fetchLibraryGenres(
  profile: DaphileHostProfile,
  maxItems = 500
): Promise<GenreItem[]> {
  const { items } = await fetchPaginatedLoop(profile, 'genres', 'genres_loop', [], {
    pageSize: 250,
    maxItems,
  });
  return items.map((g) => ({
    id: String(g.id ?? ''),
    name: String(g.genre ?? 'Unknown Genre'),
  }));
}

export async function fetchLibraryPlaylists(
  profile: DaphileHostProfile,
  maxItems = 500
): Promise<PlaylistItem[]> {
  const { items } = await fetchPaginatedLoop(profile, 'playlists', 'playlists_loop', [], {
    pageSize: 250,
    maxItems,
  });
  return items.map((p) => ({
    id: String(p.id ?? ''),
    name: String(p.playlist ?? 'Playlist'),
    url: p.url ? String(p.url) : undefined,
  }));
}

function buildFolderFormatBadge(raw: Record<string, unknown>, name: string, urlStr?: string): string | undefined {
  const sr = parseNum(raw.samplerate, 0);
  const ss = parseNum(raw.samplesize, 0);
  const fmt = raw.type
    ? normalizeLmsFormat(raw.type, (urlStr || '').toLowerCase())
    : inferFormatFromUrl(urlStr, name);

  if (!fmt && !sr && !ss) return undefined;
  if (fmt && (sr > 0 || ss > 0)) {
    return formatAlbumSpecSummary(fmt, ss || 16, sr || 44100);
  }
  return fmt;
}

export async function fetchMusicFolders(profile: DaphileHostProfile, folderId?: string): Promise<FolderItem[]> {
  const isRoot = !folderId || folderId === 'root';
  const folderArgs: (string | number)[] = isRoot ? [] : [`folder_id:${folderId}`];

  let items: Record<string, unknown>[];
  try {
    ({ items } = await fetchPaginatedLoop(
      profile,
      'musicfolder',
      'folder_loop',
      ['tags:uToIrf', ...folderArgs],
      {
        pageSize: 150,
        maxItems: 10000,
        timeoutMs: 45000,
      }
    ));
  } catch {
    // Large unindexed NAS/SMB directories can stall when LMS probes audio tags per file; fall back to fast URL-only listing
    ({ items } = await fetchPaginatedLoop(
      profile,
      'musicfolder',
      'folder_loop',
      ['tags:u', ...folderArgs],
      {
        pageSize: 150,
        maxItems: 10000,
        timeoutMs: 45000,
      }
    ));
  }
  return items.map((f) => {
    const name = String(f.filename ?? 'Item');
    const url = f.url ? String(f.url) : undefined;
    const itemType: FolderItem['type'] =
      f.type === 'folder'
        ? 'folder'
        : f.type === 'track'
        ? 'track'
        : f.type === 'playlist'
        ? 'playlist'
        : 'unknown';
    const extractedShare = extractNetworkShareName(url, itemType === 'folder');
    const shareName =
      extractedShare || (isRoot && itemType === 'folder' ? name : undefined);
    return {
      id: String(f.id ?? ''),
      name,
      type: itemType,
      url,
      formatBadge: itemType === 'track' ? buildFolderFormatBadge(f, name, url) : undefined,
      shareName,
    };
  });
}

function formatStreamSourceLabel(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^www\./i, '') || 'Audio Stream';
  } catch {
    return 'Audio Stream';
  }
}

export async function fetchFavorites(profile: DaphileHostProfile): Promise<FavoriteStream[]> {
  const results: FavoriteStream[] = [];
  const seenUrls = new Set<string>();

  const loadFavoriteLevel = async (
    itemId: string | undefined,
    folderLabel: string,
    depth: number
  ): Promise<void> => {
    const cmd: (string | number)[] = ['favorites', 'items', 0, 200, 'want_url:1'];
    if (itemId) {
      cmd.push(`item_id:${itemId}`);
    }
    const res = await rpcCall<Record<string, unknown>>(profile, '', cmd);
    const loop = Array.isArray(res.loop_loop) ? (res.loop_loop as Record<string, unknown>[]) : [];

    const subfolders: { id: string; name: string }[] = [];

    for (const item of loop) {
      const name = String(item.name ?? 'Saved Favorite').trim() || 'Saved Favorite';
      const url = typeof item.url === 'string' ? item.url.trim() : '';
      const hasItems =
        parseNum(item.hasitems, 0) === 1 || item.hasitems === true;
      const itemIdStr =
        item.id !== undefined && item.id !== null ? String(item.id) : '';
      const iconRaw = item.icon || item.image || item.artwork_url || item['icon-id'];
      const iconUrl = resolvePluginIconUrl(profile, iconRaw);

      if (url && !seenUrls.has(url)) {
        seenUrls.add(url);
        const typeStr = String(item.type ?? 'Audio Stream').trim();
        const formatLabel = typeStr ? typeStr.toUpperCase() : 'AUDIO';
        const subtitleRaw =
          typeof item.subtitle === 'string' && item.subtitle.trim()
            ? item.subtitle.trim()
            : formatStreamSourceLabel(url);

        results.push({
          id: itemIdStr || `fav-${results.length + 1}`,
          name,
          url,
          formatLabel,
          genre: folderLabel,
          description: subtitleRaw,
          iconUrl,
        });
      } else if (!url && hasItems && itemIdStr && depth < 2) {
        subfolders.push({ id: itemIdStr, name });
      }
    }

    if (subfolders.length > 0 && depth < 2) {
      await Promise.all(
        subfolders.slice(0, 12).map((sub) =>
          loadFavoriteLevel(sub.id, sub.name, depth + 1).catch(() => {})
        )
      );
    }
  };

  await loadFavoriteLevel(undefined, 'Daphile Favorite', 0);
  return results;
}

async function ensurePlayerPoweredAndPlaying(
  profile: DaphileHostProfile,
  playerId: string,
  startPlayback: boolean
): Promise<void> {
  if (!startPlayback) return;
  const status = await rpcCall<Record<string, unknown>>(profile, playerId, ['status', 0, 1]);
  if (parseNum(status.power, 1) === 0) {
    await rpcCall(profile, playerId, ['power', 1]);
  }
  const mode = String(status.mode ?? 'stop');
  const tracksCount = parseNum(status.playlist_tracks, 0);
  if (tracksCount > 0 && mode !== 'play') {
    await rpcCall(profile, playerId, ['play']);
  }
}

export async function playLmsAlbum(
  profile: DaphileHostProfile,
  playerId: string,
  albumId: string,
  mode: 'load' | 'add' | 'insert',
  isPowered: boolean
): Promise<void> {
  if (!isPowered) {
    await rpcCall(profile, playerId, ['power', 1]);
  }

  let queuedCount = 0;
  try {
    const res = await rpcCall<Record<string, unknown>>(profile, playerId, [
      'playlistcontrol',
      `cmd:${mode}`,
      `album_id:${albumId}`,
    ]);
    queuedCount = res.count !== undefined ? parseNum(res.count, 0) : 0;
  } catch {
    queuedCount = 0;
  }

  if (queuedCount <= 0) {
    const tracks = await fetchAlbumTracks(profile, albumId);
    if (tracks.length === 0) {
      throw new Error(`Daphile returned 0 playable tracks for album ID "${albumId}".`);
    }
    const tracksWithUrl = tracks.filter((t) => Boolean(t.url));
    if (tracksWithUrl.length > 0) {
      const first = tracksWithUrl[0];
      const playlistVerb = mode === 'load' ? 'play' : mode === 'insert' ? 'insert' : 'add';
      await rpcCall(profile, playerId, ['playlist', playlistVerb, first.url!, first.title]);
      for (const extra of tracksWithUrl.slice(1)) {
        await rpcCall(profile, playerId, ['playlist', 'add', extra.url!, extra.title]);
      }
    } else if (/^\d+$/.test(tracks[0].id)) {
      const first = tracks[0];
      await rpcCall(profile, playerId, ['playlistcontrol', `cmd:${mode}`, `track_id:${first.id}`]);
      for (const extra of tracks.slice(1)) {
        if (/^\d+$/.test(extra.id)) {
          await rpcCall(profile, playerId, ['playlistcontrol', 'cmd:add', `track_id:${extra.id}`]);
        }
      }
    } else {
      throw new Error(`Daphile queued 0 tracks for album ID "${albumId}".`);
    }
  }

  await ensurePlayerPoweredAndPlaying(profile, playerId, mode === 'load');
}

export async function playLmsTrack(
  profile: DaphileHostProfile,
  playerId: string,
  track: AudioTrack,
  mode: 'load' | 'add' | 'insert',
  isPowered: boolean
): Promise<void> {
  if (!isPowered) {
    await rpcCall(profile, playerId, ['power', 1]);
  }

  if (track.url) {
    const playlistVerb = mode === 'load' ? 'play' : mode === 'insert' ? 'insert' : 'add';
    await rpcCall(profile, playerId, ['playlist', playlistVerb, track.url, track.title]);
    await ensurePlayerPoweredAndPlaying(profile, playerId, mode === 'load');
    return;
  }

  if (/^\d+$/.test(track.id)) {
    const res = await rpcCall<Record<string, unknown>>(profile, playerId, [
      'playlistcontrol',
      `cmd:${mode}`,
      `track_id:${track.id}`,
    ]);
    const queuedCount = res.count !== undefined ? parseNum(res.count, 0) : 1;
    if (queuedCount === 0) {
      throw new Error(`Daphile queued 0 tracks for "${track.title}" (ID ${track.id}).`);
    }
    await ensurePlayerPoweredAndPlaying(profile, playerId, mode === 'load');
    return;
  }

  throw new Error(`Track "${track.title}" has no playable URL or valid LMS track ID.`);
}

export async function playLmsFolderItem(
  profile: DaphileHostProfile,
  playerId: string,
  item: FolderItem,
  mode: 'load' | 'add' | 'insert',
  isPowered: boolean
): Promise<void> {
  if (!isPowered) {
    await rpcCall(profile, playerId, ['power', 1]);
  }

  const playlistVerb = mode === 'load' ? 'play' : mode === 'insert' ? 'insert' : 'add';

  if (item.type === 'folder') {
    let count = 0;
    try {
      const res = await rpcCall<Record<string, unknown>>(profile, playerId, [
        'playlistcontrol',
        `cmd:${mode}`,
        `folder_id:${item.id}`,
      ]);
      count = res.count !== undefined ? parseNum(res.count, 0) : 0;
    } catch {
      count = 0;
    }
    if (count <= 0) {
      if (item.url) {
        await rpcCall(profile, playerId, ['playlist', playlistVerb, item.url, item.name]);
      } else {
        const children = await fetchMusicFolders(profile, item.id);
        const playable = children.filter((c) => c.type !== 'folder' && c.url);
        if (playable.length === 0) {
          throw new Error(`No direct audio files found in folder "${item.name}".`);
        }
        await rpcCall(profile, playerId, ['playlist', playlistVerb, playable[0].url!, playable[0].name]);
        for (const extra of playable.slice(1)) {
          await rpcCall(profile, playerId, ['playlist', 'add', extra.url!, extra.name]);
        }
      }
    }
    await ensurePlayerPoweredAndPlaying(profile, playerId, mode === 'load');
    return;
  }

  if (item.url) {
    await rpcCall(profile, playerId, ['playlist', playlistVerb, item.url, item.name]);
  } else if (/^\d+$/.test(item.id)) {
    const paramKey = item.type === 'playlist' ? `playlist_id:${item.id}` : `track_id:${item.id}`;
    const res = await rpcCall<Record<string, unknown>>(profile, playerId, [
      'playlistcontrol',
      `cmd:${mode}`,
      paramKey,
    ]);
    const count = res.count !== undefined ? parseNum(res.count, 0) : 1;
    if (count === 0) {
      throw new Error(`Daphile could not load "${item.name}" (${paramKey} returned 0 items).`);
    }
  } else {
    throw new Error(`Item "${item.name}" has no playable file path or LMS ID.`);
  }

  await ensurePlayerPoweredAndPlaying(profile, playerId, mode === 'load');
}

export async function playLmsPlaylist(
  profile: DaphileHostProfile,
  playerId: string,
  playlist: PlaylistItem,
  isPowered: boolean,
  mode: 'load' | 'add' | 'insert' = 'load'
): Promise<void> {
  if (!isPowered) {
    await rpcCall(profile, playerId, ['power', 1]);
  }

  const playlistVerb = mode === 'load' ? 'play' : mode === 'insert' ? 'insert' : 'add';
  if (playlist.url) {
    await rpcCall(profile, playerId, ['playlist', playlistVerb, playlist.url, playlist.name]);
    await ensurePlayerPoweredAndPlaying(profile, playerId, mode === 'load');
    return;
  }

  const res = await rpcCall<Record<string, unknown>>(profile, playerId, [
    'playlistcontrol',
    `cmd:${mode}`,
    `playlist_id:${playlist.id}`,
  ]);
  const count = res.count !== undefined ? parseNum(res.count, 0) : 1;
  if (count === 0) {
    throw new Error(`Playlist "${playlist.name}" returned 0 tracks.`);
  }

  await ensurePlayerPoweredAndPlaying(profile, playerId, mode === 'load');
}

export async function fetchLmsPlaylistTracks(
  profile: DaphileHostProfile,
  playlistId: string
): Promise<AudioTrack[]> {
  const { items } = await fetchPaginatedLoop(
    profile,
    'playlists',
    'playlisttracks_loop',
    ['tracks', `playlist_id:${playlistId}`, 'tags:adclKjyteuRrToIgf'],
    { pageSize: 500, maxItems: 2000 }
  );
  return items.map(mapLmsTrack);
}

export async function saveLmsPlaylistFromQueue(
  profile: DaphileHostProfile,
  playerId: string,
  name: string
): Promise<boolean> {
  try {
    await rpcCall(profile, playerId, ['playlist', 'save', name], { timeoutMs: 6000 });
    return true;
  } catch {
    return false;
  }
}

export async function renameLmsPlaylist(
  profile: DaphileHostProfile,
  playlistId: string,
  newName: string
): Promise<boolean> {
  try {
    await rpcCall(profile, '', ['playlists', 'rename', `playlist_id:${playlistId}`, `newname:${newName}`]);
    return true;
  } catch {
    return false;
  }
}

export async function deleteLmsPlaylist(
  profile: DaphileHostProfile,
  playlistId: string
): Promise<boolean> {
  try {
    await rpcCall(profile, '', ['playlists', 'delete', `playlist_id:${playlistId}`]);
    return true;
  } catch {
    return false;
  }
}

export async function syncLmsFavoriteAdd(
  profile: DaphileHostProfile,
  title: string,
  url?: string
): Promise<void> {
  if (profile.mode === 'demo' || !url || !url.trim()) return;
  try {
    await rpcCall(profile, '', ['favorites', 'add', `url:${url.trim()}`, `title:${title.trim() || 'Favorite'}`]);
  } catch {
    // Non-fatal: local persistent favorites always remain stored
  }
}

export async function playLmsCustomPlaylistTracks(
  profile: DaphileHostProfile,
  playerId: string,
  tracks: CustomPlaylistTrack[],
  mode: 'load' | 'add' | 'insert',
  isPowered: boolean
): Promise<{ queuedCount: number; unresolvedCount: number }> {
  if (tracks.length === 0) {
    throw new Error('This playlist has no tracks.');
  }
  if (!isPowered) {
    await rpcCall(profile, playerId, ['power', 1]);
  }

  // Resolve each custom/CUE track to an LMS trackId or playable URL
  const resolved: { track: CustomPlaylistTrack; playUrl?: string; lmsId?: string }[] = [];
  let unresolvedCount = 0;

  for (const t of tracks) {
    if (t.url) {
      resolved.push({ track: t, playUrl: t.url, lmsId: t.trackId });
      continue;
    }
    if (t.trackId && /^\d+$/.test(t.trackId)) {
      resolved.push({ track: t, lmsId: t.trackId });
      continue;
    }

    // Attempt LMS library lookup for imported .cue entries
    let matchedUrl: string | undefined;
    let matchedId: string | undefined;
    const queries: string[] = [];
    if (t.title && !/^track\s+\d+$/i.test(t.title)) queries.push(t.title);
    if (t.cueFile) {
      queries.push(t.cueFile.replace(/\.[^.]+$/, ''));
    }

    for (const q of queries) {
      try {
        const res = await fetchLibraryTracks(profile, { search: q, start: 0, limit: 10 });
        if (res.items.length > 0) {
          const cueBase = (t.cueFile || '').toLowerCase().replace(/^.*[\\/]/, '');
          const exactFile = cueBase
            ? res.items.find((item) => (item.url || '').toLowerCase().includes(cueBase))
            : undefined;
          const exactTitle = res.items.find(
            (item) =>
              item.title.toLowerCase() === t.title.toLowerCase() &&
              (!t.artist || item.artist.toLowerCase().includes(t.artist.toLowerCase()))
          );
          const pick = exactFile || exactTitle || res.items[0];
          matchedUrl = pick.url;
          if (/^\d+$/.test(pick.id)) matchedId = pick.id;
          break;
        }
      } catch {
        // continue trying next query
      }
    }

    if (matchedUrl || matchedId) {
      resolved.push({ track: t, playUrl: matchedUrl, lmsId: matchedId });
    } else {
      unresolvedCount += 1;
    }
  }

  if (resolved.length === 0) {
    throw new Error(
      'None of the tracks in this .CUE playlist could be located in Daphile Library yet. Scan Music Folders or add the audio files first.'
    );
  }

  if (mode === 'load') {
    await rpcCall(profile, playerId, ['playlist', 'clear']);
  }

  const ordered = mode === 'insert' ? [...resolved].reverse() : resolved;
  let queuedCount = 0;

  for (let i = 0; i < ordered.length; i++) {
    const entry = ordered[i];
    const verb =
      mode === 'insert'
        ? 'insert'
        : mode === 'load' && i === 0
        ? 'play'
        : 'add';

    if (entry.playUrl) {
      await rpcCall(profile, playerId, ['playlist', verb, entry.playUrl, entry.track.title]);
      queuedCount += 1;
    } else if (entry.lmsId && /^\d+$/.test(entry.lmsId)) {
      const ctrlCmd = mode === 'insert' ? 'insert' : mode === 'load' && i === 0 ? 'load' : 'add';
      await rpcCall(profile, playerId, ['playlistcontrol', `cmd:${ctrlCmd}`, `track_id:${entry.lmsId}`]);
      queuedCount += 1;
    }
  }

  await ensurePlayerPoweredAndPlaying(profile, playerId, mode === 'load');
  return { queuedCount, unresolvedCount };
}

const KNOWN_PLUGIN_META: Record<string, { name: string; description: string }> = {
  youtube: {
    name: 'YouTube',
    description: 'YouTube Music & Live Audio Streams',
  },
  spotty: {
    name: 'Spotify',
    description: 'Spotty Connect & Spotify Library',
  },
  spotify: {
    name: 'Spotify',
    description: 'Spotify Streaming Plugin',
  },
  soundcloud: {
    name: 'SoundCloud',
    description: 'SoundCloud Sets, Likes & Independent Mixes',
  },
  tidal: {
    name: 'TIDAL',
    description: 'TIDAL HiFi & FLAC Max Lossless',
  },
  qobuz: {
    name: 'Qobuz',
    description: 'Qobuz Studio 24-bit Hi-Res Catalog',
  },
  rpstreams: {
    name: 'Radio Paradise',
    description: 'Radio Paradise Channels & FLAC+Metadata / AAC / MP3 Streams',
  },
};

function formatLmsParams(paramsObj?: Record<string, unknown>): string[] {
  if (!paramsObj) return [];
  const args: string[] = [];
  for (const [k, v] of Object.entries(paramsObj)) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'object') continue;
    args.push(`${k}:${String(v)}`);
  }
  return args;
}

function normalizeParamRecord(raw: unknown): Record<string, string | number> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' || typeof v === 'number') {
      out[k] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function resolvePluginIconUrl(profile: DaphileHostProfile, rawIcon: unknown): string | undefined {
  if (typeof rawIcon !== 'string' || !rawIcon.trim()) return undefined;
  const trimmed = rawIcon.trim();
  if (/^[0-9a-f]{4,}$/i.test(trimmed)) {
    return resolveArtworkUrl(profile, { coverId: trimmed });
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const iconHost = new URL(trimmed).hostname.toLowerCase();
      const targetHost = new URL(normalizeDaphileUrl(profile.hostUrl)).hostname.toLowerCase();
      if (iconHost !== targetHost) {
        return trimmed;
      }
    } catch {
      return trimmed;
    }
  }
  return resolveArtworkUrl(profile, { artworkUrl: trimmed });
}

export async function fetchInstalledPlugins(
  profile: DaphileHostProfile,
  playerId = ''
): Promise<LmsPluginApp[]> {
  const byCmd = new Map<string, LmsPluginApp>();

  const registerPlugin = (
    cmdRaw: unknown,
    nameRaw: unknown,
    iconRaw?: unknown,
    baseParams?: string[]
  ) => {
    const cmd = typeof cmdRaw === 'string' ? cmdRaw.trim() : '';
    if (!cmd) return;
    const key = cmd.toLowerCase();
    const meta = KNOWN_PLUGIN_META[key];
    const existing = byCmd.get(key);
    const cleanedName =
      typeof nameRaw === 'string' && nameRaw.trim()
        ? nameRaw.trim().split('\n')[0]
        : meta?.name || cmd;
    const iconUrl = resolvePluginIconUrl(profile, iconRaw) || existing?.iconUrl;

    byCmd.set(key, {
      id: key,
      cmd,
      name: existing?.name && existing.name !== existing.cmd ? existing.name : cleanedName,
      iconUrl,
      description: meta?.description || existing?.description || `LMS Plugin (${cmd})`,
      baseParams: baseParams && baseParams.length > 0 ? baseParams : existing?.baseParams,
    });
  };

  // 1. Query standard LMS installed apps endpoint
  try {
    const appsRes = await rpcCall<Record<string, unknown>>(profile, playerId, ['apps', 0, 100]);
    const loop = Array.isArray(appsRes.appss_loop)
      ? (appsRes.appss_loop as Record<string, unknown>[])
      : Array.isArray(appsRes.apps_loop)
      ? (appsRes.apps_loop as Record<string, unknown>[])
      : [];
    for (const entry of loop) {
      const cmd = typeof entry.cmd === 'string' ? entry.cmd : '';
      if (!cmd) continue;
      registerPlugin(cmd, entry.name, entry.icon || entry['icon-id']);
    }
  } catch {
    // Non-fatal; fallback to menu & probes
  }

  // 2. Query LMS Jive/JSON menu tree for myApps / apps nodes
  try {
    const menuRes = await rpcCall<Record<string, unknown>>(profile, playerId, ['menu', 0, 200]);
    const loop = Array.isArray(menuRes.item_loop)
      ? (menuRes.item_loop as Record<string, unknown>[])
      : [];
    for (const item of loop) {
      const node = String(item.node ?? '').toLowerCase();
      if (node !== 'myapps' && node !== 'apps') continue;
      const actions = item.actions as Record<string, Record<string, unknown>> | undefined;
      const goAction = actions?.go || actions?.do;
      const goCmd = Array.isArray(goAction?.cmd) ? (goAction.cmd as unknown[]) : [];
      const rootCmd = typeof goCmd[0] === 'string' ? goCmd[0] : '';
      if (!rootCmd) continue;
      const paramsList = formatLmsParams(goAction?.params as Record<string, unknown> | undefined);
      registerPlugin(rootCmd, item.text || item.name, item['icon-id'] || item.icon, paramsList);
    }
  } catch {
    // Non-fatal
  }

  // 3. Quietly probe common streaming plugins if not already listed
  const probeTargets = ['youtube', 'spotty', 'spotify', 'soundcloud', 'tidal', 'qobuz', 'rpstreams'];
  await Promise.all(
    probeTargets.map(async (cmd) => {
      if (byCmd.has(cmd)) return;
      if (cmd === 'spotify' && byCmd.has('spotty')) return;
      try {
        const probe = await rpcCall<Record<string, unknown>>(profile, playerId, [cmd, 'items', 0, 1]);
        const loop = Array.isArray(probe.item_loop)
          ? probe.item_loop
          : Array.isArray(probe.loop_loop)
          ? probe.loop_loop
          : null;
        if (loop !== null || probe.title !== undefined || probe.count !== undefined) {
          registerPlugin(cmd, probe.title || KNOWN_PLUGIN_META[cmd]?.name || cmd);
        }
      } catch {
        // Plugin not installed on this Daphile host
      }
    })
  );

  // Deduplicate spotty + spotify if both responded identically
  if (byCmd.has('spotty') && byCmd.has('spotify')) {
    byCmd.delete('spotify');
  }

  const priorityOrder = ['rpstreams', 'youtube', 'spotty', 'spotify', 'soundcloud', 'tidal', 'qobuz'];
  return Array.from(byCmd.values()).sort((a, b) => {
    const ia = priorityOrder.indexOf(a.id);
    const ib = priorityOrder.indexOf(b.id);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.name.localeCompare(b.name);
  });
}

export async function fetchPluginItems(
  profile: DaphileHostProfile,
  playerId: string,
  plugin: LmsPluginApp,
  opts?: {
    itemId?: string;
    search?: string;
    cmd?: string[];
    params?: Record<string, string | number>;
  }
): Promise<{ items: LmsPluginItem[]; title?: string }> {
  const baseCmd = opts?.cmd && opts.cmd.length > 0 ? opts.cmd : [plugin.cmd, 'items'];
  const mergedParams: Record<string, string | number> = { ...(opts?.params ?? {}) };

  if (opts?.itemId && mergedParams.item_id === undefined) {
    mergedParams.item_id = opts.itemId;
  }
  if (opts?.search?.trim()) {
    mergedParams.search = opts.search.trim();
  }

  const paramArgs = formatLmsParams(mergedParams);
  if (!opts?.itemId && !opts?.cmd && plugin.baseParams) {
    for (const bp of plugin.baseParams) {
      if (!paramArgs.includes(bp)) paramArgs.push(bp);
    }
  }
  if (!paramArgs.some((p) => p.startsWith('want_url:'))) {
    paramArgs.push('want_url:1');
  }

  const res = await rpcCall<Record<string, unknown>>(profile, playerId, [
    ...baseCmd,
    0,
    200,
    ...paramArgs,
  ]);

  const rawLoop = Array.isArray(res.item_loop)
    ? (res.item_loop as Record<string, unknown>[])
    : Array.isArray(res.loop_loop)
    ? (res.loop_loop as Record<string, unknown>[])
    : [];

  const items: LmsPluginItem[] = rawLoop.map((raw, idx) => {
    const actions = raw.actions as Record<string, Record<string, unknown>> | undefined;
    const goAction = actions?.go || actions?.do;
    const playAction = actions?.play;

    const rawText = String(raw.name ?? raw.title ?? raw.text ?? 'Untitled');
    const lines = rawText.split('\n').map((s) => s.trim()).filter(Boolean);
    const name = lines[0] || 'Untitled';
    const subtitleParts = [
      lines.length > 1 ? lines.slice(1).join(' · ') : '',
      typeof raw.artist === 'string' ? raw.artist : '',
      typeof raw.album === 'string' ? raw.album : '',
    ].filter(Boolean);
    const subtitle = subtitleParts.length > 0 ? subtitleParts.join(' · ') : undefined;

    const goParams = normalizeParamRecord(goAction?.params) || normalizeParamRecord(raw.params);
    const playParams = normalizeParamRecord(playAction?.params);
    const itemId = String(
      raw.id ?? goParams?.item_id ?? playParams?.item_id ?? `item-${idx}`
    );

    const rawType = String(raw.type ?? '').toLowerCase();
    const hasInput = Boolean(raw.input);
    const hasItems = Boolean(
      parseNum(raw.hasitems, 0) === 1 ||
        raw.hasitems === true ||
        rawType === 'link' ||
        rawType === 'opml' ||
        rawType === 'search' ||
        hasInput ||
        Boolean(goAction)
    );
    const isAudio = Boolean(
      parseNum(raw.isaudio, 0) === 1 ||
        raw.isaudio === true ||
        rawType === 'audio' ||
        Boolean(playAction) ||
        Boolean(raw.url)
    );

    let type: LmsPluginItem['type'] = 'text';
    if (rawType === 'search' || hasInput) {
      type = 'search';
    } else if (rawType === 'playlist') {
      type = 'playlist';
    } else if (isAudio && !hasItems) {
      type = 'audio';
    } else if (hasItems) {
      type = 'folder';
    } else if (isAudio) {
      type = 'audio';
    }

    const goCmdArr = Array.isArray(goAction?.cmd)
      ? (goAction.cmd as unknown[]).map((c) => String(c))
      : undefined;
    const playCmdArr = Array.isArray(playAction?.cmd)
      ? (playAction.cmd as unknown[]).map((c) => String(c))
      : undefined;

    return {
      id: itemId,
      name,
      type,
      hasItems,
      isAudio,
      url: typeof raw.url === 'string' && raw.url.trim() ? raw.url.trim() : undefined,
      iconUrl: resolvePluginIconUrl(
        profile,
        raw.icon || raw['icon-id'] || raw.image || raw.artwork_url
      ),
      subtitle,
      cmd: goCmdArr,
      params: goParams,
      playCmd: playCmdArr,
      playParams,
    };
  });

  return {
    items,
    title: typeof res.title === 'string' ? res.title : undefined,
  };
}

export async function playLmsPluginItem(
  profile: DaphileHostProfile,
  playerId: string,
  pluginCmd: string,
  item: LmsPluginItem,
  mode: 'load' | 'add' | 'insert',
  isPowered: boolean
): Promise<void> {
  if (!isPowered) {
    await rpcCall(profile, playerId, ['power', 1]);
  }

  const playlistVerb = mode === 'load' ? 'play' : mode === 'insert' ? 'insert' : 'add';

  if (mode === 'load' && item.playCmd && item.playCmd.length > 0) {
    await rpcCall(profile, playerId, [
      ...item.playCmd,
      ...formatLmsParams(item.playParams),
    ]);
    await ensurePlayerPoweredAndPlaying(profile, playerId, true);
    return;
  }

  let handled = false;
  if (item.id && !item.id.startsWith('item-')) {
    try {
      const extraArgs = item.playParams
        ? formatLmsParams(item.playParams)
        : [`item_id:${item.id}`];
      await rpcCall(profile, playerId, [pluginCmd, 'playlist', playlistVerb, ...extraArgs]);
      handled = true;
    } catch {
      handled = false;
    }
  }

  if (!handled && item.url) {
    await rpcCall(profile, playerId, ['playlist', playlistVerb, item.url, item.name]);
    handled = true;
  }

  if (!handled) {
    throw new Error(`Plugin item "${item.name}" has no playable LMS action or stream URL.`);
  }

  await ensurePlayerPoweredAndPlaying(profile, playerId, mode === 'load');
}

export function deriveDaphileWebOrigin(rawHostUrl: string): string {
  const normalized = normalizeDaphileUrl(rawHostUrl);
  if (!normalized) return 'http://192.168.0.251';
  try {
    const parsed = new URL(normalized);
    return `${parsed.protocol}//${parsed.hostname}`;
  } catch {
    return normalized.replace(/:\d+$/, '');
  }
}

export async function triggerDaphileServerPower(
  profile: DaphileHostProfile,
  action: ServerPowerAction
): Promise<ServerPowerResult> {
  if (profile.mode === 'demo') {
    return { ok: true, method: 'demo' };
  }

  const daphileWebUrl = deriveDaphileWebOrigin(profile.hostUrl);

  if (action === 'restart_lms') {
    try {
      await rpcCall(profile, '', ['restartserver'], { timeoutMs: 6000 });
      return { ok: true, method: 'lms' };
    } catch (err) {
      return {
        ok: false,
        daphileWebUrl,
        error: extractErrorMessage(err, 'Failed to trigger LMS restart.'),
      };
    }
  }

  // Check if LMS SrvrPowerCtrl plugin is installed & available on Daphile
  try {
    const canRes = await rpcCall<Record<string, unknown>>(
      profile,
      '',
      ['can', 'srvrpowerctrl', '?'],
      { timeoutMs: 4500 }
    );
    const supported = parseNum(canRes?._can, 0) === 1;
    if (supported) {
      await rpcCall(profile, '', ['srvrpowerctrl', action], { timeoutMs: 6000 });
      return { ok: true, method: 'srvrpowerctrl' };
    }
  } catch {
    // Fall through to structured guidance
  }

  return {
    ok: false,
    needsDaphileUi: true,
    daphileWebUrl,
    error:
      'OS-level Shutdown / Restart / Suspend requires the LMS SrvrPowerCtrl plugin or Daphile Web Console (port 80).',
  };
}
