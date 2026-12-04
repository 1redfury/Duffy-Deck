import type {
  AlbumItem,
  ArtistItem,
  AudioTrack,
  ConnectionTestResult,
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

export async function rpcCall<T = Record<string, unknown>>(
  profile: DaphileHostProfile,
  playerId: string,
  command: (string | number)[],
  opts?: { timeoutMs?: number; disablePortFallback?: boolean }
): Promise<T> {
  const normalizedHost = normalizeDaphileUrl(profile.hostUrl);
  const timeoutMs = opts?.timeoutMs ?? 10000;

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
      }),
    },
    timeoutMs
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

export function mapLmsTrack(raw: Record<string, unknown>): AudioTrack {
  const samplerate = parseNum(raw.samplerate, 44100);
  const samplesize = parseNum(raw.samplesize, 16);
  const urlStr = raw.url ? String(raw.url) : '';
  const urlLower = urlStr.toLowerCase();
  const rawTypeUpper = String(raw.type ?? 'FLAC').trim().toUpperCase();

  const bitrateRaw = String(raw.bitrate ?? '');
  const bitrate = bitrateRaw.includes('bps') ? bitrateRaw : bitrateRaw ? `${bitrateRaw} kbps` : 'Lossless';

  const parsedYear = parseNum(raw.year, 0);
  const yearStr = parsedYear > 0 ? String(parsedYear) : undefined;

  const remoteTitle =
    typeof raw.remote_title === 'string' && raw.remote_title.trim()
      ? raw.remote_title.trim()
      : '';
  const rawAlbum = typeof raw.album === 'string' && raw.album.trim() ? raw.album.trim() : '';
  const albumLabel =
    rawAlbum ||
    remoteTitle ||
    (urlLower.includes('radioparadise.com') ? 'Radio Paradise' : 'Single / Stream');

  let formatLabel = rawTypeUpper || 'FLAC';
  const isOggFlacCode =
    rawTypeUpper === 'OGF' ||
    rawTypeUpper.startsWith('OGF ') ||
    rawTypeUpper.includes('OGF/') ||
    rawTypeUpper.includes('OGF-');
  const isOggFlacStream =
    isOggFlacCode ||
    (rawTypeUpper.includes('OGG') &&
      (urlLower.includes('flacm') ||
        urlLower.includes('/flac') ||
        urlLower.includes('-flac') ||
        urlLower.endsWith('.flac') ||
        remoteTitle.toLowerCase().includes('flac') ||
        rawAlbum.toLowerCase().includes('flac') ||
        (urlLower.includes('radioparadise.com') && bitrate.toLowerCase().includes('lossless'))));

  if (isOggFlacStream) {
    formatLabel =
      rawTypeUpper.includes('RADIO') || urlLower.startsWith('http') ? 'FLAC RADIO' : 'FLAC';
  }

  const rawArtworkUrl = typeof raw.artwork_url === 'string' ? raw.artwork_url.trim() : '';
  const realArtworkUrl =
    rawArtworkUrl && !isPlaceholderLmsArtwork(rawArtworkUrl) ? rawArtworkUrl : undefined;
  const rawCoverId = raw.coverid ? String(raw.coverid).trim() : '';
  const coverId =
    rawCoverId && rawCoverId !== '0' && !rawCoverId.startsWith('-') ? rawCoverId : undefined;
  const coverArtFlag = raw.coverart !== undefined ? parseNum(raw.coverart, 0) === 1 : undefined;
  const hasCoverArt = Boolean(realArtworkUrl || coverId || coverArtFlag === true);

  return {
    id: String(raw.id ?? raw.track_id ?? `${raw.title}-${raw['playlist index'] ?? Math.random()}`),
    title: String(raw.title ?? 'Untitled Track'),
    artist: String(raw.artist ?? raw.albumartist ?? 'Unknown Artist'),
    album: albumLabel,
    albumId: raw.album_id ? String(raw.album_id) : undefined,
    artistId: raw.artist_id ? String(raw.artist_id) : undefined,
    genre: raw.genre ? String(raw.genre) : undefined,
    year: yearStr,
    tracknum: raw.tracknum ? parseNum(raw.tracknum) : undefined,
    duration: parseNum(raw.duration, 0),
    bitrate,
    samplerate,
    samplesize,
    format: formatLabel,
    channels: 2,
    replayGainDb: raw.replay_gain !== undefined ? parseNum(raw.replay_gain) : undefined,
    coverId,
    artworkUrl: realArtworkUrl,
    hasCoverArt,
    url: urlStr || undefined,
    isHiRes:
      samplerate > 48000 || samplesize > 16 || formatLabel === 'DSF' || formatLabel === 'DFF',
  };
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

export async function fetchPlayerStatus(
  profile: DaphileHostProfile,
  playerId: string
): Promise<{
  playerPatch: Partial<DaphilePlayer>;
  queue: AudioTrack[];
}> {
  // tags: a=artist, d=duration, c=coverid, l=album, K=artwork_url, j=coverart, y=year, t=tracknum, e=album_id, u=url, r=bitrate, T=samplerate, I=samplesize, o=type, g=genre, N=remote_title
  const res = await rpcCall<Record<string, unknown>>(profile, playerId, [
    'status',
    0,
    500,
    'tags:adclKjyteuRoTIgN',
  ]);

  const rawQueue = Array.isArray(res.playlist_loop)
    ? (res.playlist_loop as Record<string, unknown>[])
    : [];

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
      duration: parseNum(res.duration, queue[parseNum(res.playlist_cur_index, 0)]?.duration ?? 0),
      playlistCurIndex: parseNum(res.playlist_cur_index, 0),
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
  { pageSize = 500, maxItems = 10000 }: { pageSize?: number; maxItems?: number } = {}
): Promise<{ items: Record<string, unknown>[]; totalCount: number }> {
  const collected: Record<string, unknown>[] = [];
  let start = 0;
  let totalCount = 0;

  while (collected.length < maxItems) {
    const batchSize = Math.min(pageSize, maxItems - collected.length);
    const res = await rpcCall<Record<string, unknown>>(profile, '', [
      verb,
      start,
      batchSize,
      ...extraArgs,
    ]);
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
  const extra: (string | number)[] = ['tags:aljyesS'];
  if (options.search?.trim()) extra.push(`search:${options.search.trim()}`);
  if (options.artistId) extra.push(`artist_id:${options.artistId}`);
  if (options.genreId) extra.push(`genre_id:${options.genreId}`);

  const { items } = await fetchPaginatedLoop(profile, 'albums', 'albums_loop', extra, {
    pageSize: 500,
    maxItems: options.maxItems ?? 5000,
  });

  return items.map((a) => {
    const rawArtwork = a.artwork_url ? String(a.artwork_url).trim() : '';
    const realArtwork = rawArtwork && !isPlaceholderLmsArtwork(rawArtwork) ? rawArtwork : undefined;
    const rawCid = a.artwork_track_id ? String(a.artwork_track_id).trim() : '';
    const validCid = rawCid && rawCid !== '0' && !rawCid.startsWith('-') ? rawCid : undefined;
    return {
      id: String(a.id ?? ''),
      title: String(a.album ?? 'Unknown Album'),
      artist: String(a.artist ?? 'Various Artists'),
      year: a.year ? String(a.year) : '—',
      genre: String(a.genre ?? 'Library'),
      trackCount: parseNum(a.count, 0),
      formatSummary: 'Lossless Library',
      samplerate: 44100,
      samplesize: 16,
      coverId: validCid,
      artworkUrl: realArtwork,
      hasCoverArt: Boolean(realArtwork || validCid),
      isHiRes: false,
    };
  });
}

export async function fetchAlbumTracks(profile: DaphileHostProfile, albumId: string): Promise<AudioTrack[]> {
  const { items } = await fetchPaginatedLoop(
    profile,
    'titles',
    'titles_loop',
    [`album_id:${albumId}`, 'tags:adclKjyteuRoTIg', 'sort:tracknum'],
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
  const limit = options.limit ?? 500;
  const cmd: (string | number)[] = ['titles', start, limit, 'tags:adclKjyteuRoTIg', 'sort:albumtrack'];
  if (options.search?.trim()) {
    cmd.push(`search:${options.search.trim()}`);
  }
  const res = await rpcCall<Record<string, unknown>>(profile, '', cmd);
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

export async function fetchMusicFolders(profile: DaphileHostProfile, folderId?: string): Promise<FolderItem[]> {
  const extra: (string | number)[] = ['tags:u'];
  if (folderId && folderId !== 'root') {
    extra.push(`folder_id:${folderId}`);
  }
  const { items } = await fetchPaginatedLoop(profile, 'musicfolder', 'folder_loop', extra, {
    pageSize: 500,
    maxItems: 10000,
  });
  return items.map((f) => ({
    id: String(f.id ?? ''),
    name: String(f.filename ?? 'Item'),
    type: f.type === 'folder' ? 'folder' : f.type === 'track' ? 'track' : f.type === 'playlist' ? 'playlist' : 'unknown',
    url: f.url ? String(f.url) : undefined,
  }));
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
  isPowered: boolean
): Promise<void> {
  if (!isPowered) {
    await rpcCall(profile, playerId, ['power', 1]);
  }

  if (playlist.url) {
    await rpcCall(profile, playerId, ['playlist', 'play', playlist.url, playlist.name]);
    await ensurePlayerPoweredAndPlaying(profile, playerId, true);
    return;
  }

  const res = await rpcCall<Record<string, unknown>>(profile, playerId, [
    'playlistcontrol',
    'cmd:load',
    `playlist_id:${playlist.id}`,
  ]);
  const count = res.count !== undefined ? parseNum(res.count, 0) : 1;
  if (count === 0) {
    throw new Error(`Playlist "${playlist.name}" returned 0 tracks.`);
  }

  await ensurePlayerPoweredAndPlaying(profile, playerId, true);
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
