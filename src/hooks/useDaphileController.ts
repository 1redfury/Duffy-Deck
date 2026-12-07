import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_DEMO_PROFILE,
  DEMO_ALBUMS,
  DEMO_ARTISTS,
  DEMO_FAVORITE_STREAMS,
  DEMO_FOLDERS,
  DEMO_GENRES,
  DEMO_PLAYERS,
  DEMO_PLAYLISTS,
  DEMO_PLUGINS,
  DEMO_PLUGIN_ITEMS,
  DEMO_SERVER_SUMMARY,
  DEMO_TRACKS,
  INITIAL_AUDIO_OPTIONS,
} from '../data/referenceRig';
import {
  deleteLmsPlaylist,
  enrichAlbumsWithTrackSpecs,
  fetchAlbumTracks,
  fetchFavorites,
  fetchInstalledPlugins,
  fetchLibraryAlbums,
  fetchLibraryArtists,
  fetchLibraryGenres,
  fetchLibraryPlaylists,
  fetchLibraryTracks,
  fetchLmsPlaylistTracks,
  fetchMusicFolders,
  fetchPlayerStatus,
  fetchPluginItems,
  fetchServerOverview,
  playLmsAlbum,
  playLmsCustomPlaylistTracks,
  playLmsFolderItem,
  playLmsPlaylist,
  playLmsPluginItem,
  playLmsTrack,
  renameLmsPlaylist,
  resolveArtworkUrl,
  rpcCall,
  saveLmsPlaylistFromQueue,
  syncLmsFavoriteAdd,
  triggerDaphileServerPower,
} from '../services/daphileClient';
import {
  buildOnlineArtworkKey,
  cleanMetadataAlbum,
  getCachedOnlineArtwork,
  getCachedOnlineMetadata,
  lookupOnlineMetadata,
  type OnlineTrackMetadata,
} from '../services/artworkLookup';
import { parseCueSheet, parseM3uPlaylist } from '../utils/cueParser';
import type {
  AlbumItem,
  ArtistItem,
  ArtworkTarget,
  AudioOptionsConfig,
  AudioTrack,
  CustomPlaylist,
  CustomPlaylistTrack,
  DaphileHostProfile,
  DaphilePlayer,
  FavoriteMediaItem,
  FavoriteStream,
  FolderItem,
  GenreItem,
  LmsPluginApp,
  LmsPluginItem,
  MediaFavoriteKind,
  PlaylistItem,
  RepeatMode,
  ServerPowerAction,
  ServerPowerResult,
  ServerSummary,
  ShuffleMode,
} from '../types/daphile';

import { isLmsSkinHosted } from '../utils/lanBridge';

const STORAGE_PROFILES_KEY = 'philedeck_saved_profiles_v1';
const STORAGE_ACTIVE_PROFILE_KEY = 'philedeck_active_profile_id_v1';
const STORAGE_OPTIONS_KEY = 'philedeck_audio_options_v1';
const STORAGE_FAVORITES_KEY = 'philedeck_custom_favorites_v1';
const STORAGE_DELETED_FAVORITES_KEY = 'philedeck_deleted_favorites_v1';
const STORAGE_MEDIA_FAVORITES_KEY = 'philedeck_media_favorites_v1';
const STORAGE_CUSTOM_PLAYLISTS_KEY = 'philedeck_custom_playlists_v1';
const LMS_SAME_ORIGIN_ID = 'lms-same-origin';

function loadDeletedFavoriteKeys(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_DELETED_FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadSavedFavorites(): FavoriteStream[] {
  if (typeof window === 'undefined') return DEMO_FAVORITE_STREAMS;
  try {
    const deleted = new Set(loadDeletedFavoriteKeys());
    const raw = localStorage.getItem(STORAGE_FAVORITES_KEY);
    const base = raw ? (JSON.parse(raw) as FavoriteStream[]) : DEMO_FAVORITE_STREAMS;
    if (!Array.isArray(base)) return DEMO_FAVORITE_STREAMS;
    return base.filter((f) => f && !deleted.has(f.id) && !deleted.has((f.url || '').trim()));
  } catch {
    return DEMO_FAVORITE_STREAMS;
  }
}

function loadMediaFavorites(): FavoriteMediaItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_MEDIA_FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as FavoriteMediaItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadCustomPlaylists(): CustomPlaylist[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_PLAYLISTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CustomPlaylist[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function createSameOriginLmsProfile(): DaphileHostProfile {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:9000';
  return {
    id: LMS_SAME_ORIGIN_ID,
    name: 'Daphile (This Server)',
    hostUrl: origin,
    mode: 'direct',
    pollIntervalMs: 1200,
  };
}

function loadSavedProfiles(): DaphileHostProfile[] {
  const lmsHosted = isLmsSkinHosted();
  const sameOrigin = lmsHosted ? createSameOriginLmsProfile() : null;

  try {
    const raw = localStorage.getItem(STORAGE_PROFILES_KEY);
    if (!raw) {
      return sameOrigin ? [sameOrigin, DEFAULT_DEMO_PROFILE] : [DEFAULT_DEMO_PROFILE];
    }
    const parsed = JSON.parse(raw) as DaphileHostProfile[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return sameOrigin ? [sameOrigin, DEFAULT_DEMO_PROFILE] : [DEFAULT_DEMO_PROFILE];
    }
    let list = parsed.some((p) => p.id === DEFAULT_DEMO_PROFILE.id)
      ? parsed
      : [DEFAULT_DEMO_PROFILE, ...parsed];

    if (sameOrigin) {
      const hasSameOrigin = list.some((p) => p.id === LMS_SAME_ORIGIN_ID);
      list = hasSameOrigin
        ? list.map((p) => (p.id === LMS_SAME_ORIGIN_ID ? { ...p, hostUrl: sameOrigin.hostUrl } : p))
        : [sameOrigin, ...list];
    }
    return list;
  } catch {
    return sameOrigin ? [sameOrigin, DEFAULT_DEMO_PROFILE] : [DEFAULT_DEMO_PROFILE];
  }
}

function loadSavedOptions(): AudioOptionsConfig {
  try {
    const raw = localStorage.getItem(STORAGE_OPTIONS_KEY);
    if (!raw) return INITIAL_AUDIO_OPTIONS;
    return { ...INITIAL_AUDIO_OPTIONS, ...JSON.parse(raw) };
  } catch {
    return INITIAL_AUDIO_OPTIONS;
  }
}

export function useDaphileController() {
  const [profiles, setProfiles] = useState<DaphileHostProfile[]>(loadSavedProfiles);
  const [activeProfileId, setActiveProfileId] = useState<string>(() => {
    const lmsHosted = isLmsSkinHosted();
    try {
      const saved = localStorage.getItem(STORAGE_ACTIVE_PROFILE_KEY);
      if (lmsHosted && (!saved || saved === DEFAULT_DEMO_PROFILE.id)) {
        return LMS_SAME_ORIGIN_ID;
      }
      return saved || (lmsHosted ? LMS_SAME_ORIGIN_ID : DEFAULT_DEMO_PROFILE.id);
    } catch {
      return lmsHosted ? LMS_SAME_ORIGIN_ID : DEFAULT_DEMO_PROFILE.id;
    }
  });

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || DEFAULT_DEMO_PROFILE,
    [profiles, activeProfileId]
  );

  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);

  // Server & players state
  const [serverSummary, setServerSummary] = useState<ServerSummary>(DEMO_SERVER_SUMMARY);
  const [players, setPlayers] = useState<DaphilePlayer[]>(DEMO_PLAYERS);
  const [activePlayerId, setActivePlayerId] = useState<string>(DEMO_PLAYERS[0].playerid);

  // Queue per player in demo mode; active queue in live mode
  const [demoQueues, setDemoQueues] = useState<Record<string, AudioTrack[]>>({
    '00:11:22:33:44:01': DEMO_TRACKS.slice(0, 5),
    '00:11:22:33:44:02': DEMO_TRACKS.slice(4, 7),
    '00:11:22:33:44:03': DEMO_TRACKS.slice(12, 14),
  });
  const [liveQueue, setLiveQueue] = useState<AudioTrack[]>([]);

  // Library state
  const [albums, setAlbums] = useState<AlbumItem[]>(DEMO_ALBUMS);
  const [tracks, setTracks] = useState<AudioTrack[]>(DEMO_TRACKS);
  const [totalTracksCount, setTotalTracksCount] = useState<number>(DEMO_TRACKS.length);
  const [artists, setArtists] = useState<ArtistItem[]>(DEMO_ARTISTS);
  const [genres, setGenres] = useState<GenreItem[]>(DEMO_GENRES);
  const [playlists, setPlaylists] = useState<PlaylistItem[]>(DEMO_PLAYLISTS);
  const [customPlaylists, setCustomPlaylists] = useState<CustomPlaylist[]>(loadCustomPlaylists);
  const [mediaFavorites, setMediaFavorites] = useState<FavoriteMediaItem[]>(loadMediaFavorites);
  const [favorites, setFavorites] = useState<FavoriteStream[]>(loadSavedFavorites);
  const [deletedFavoriteKeys, setDeletedFavoriteKeys] = useState<string[]>(loadDeletedFavoriteKeys);
  const [folderItems, setFolderItems] = useState<FolderItem[]>(DEMO_FOLDERS.root);
  const [folderStack, setFolderStack] = useState<{ id: string; name: string }[]>([{ id: 'root', name: 'Music Library' }]);
  const [plugins, setPlugins] = useState<LmsPluginApp[]>(DEMO_PLUGINS);
  const [pluginsLoading, setPluginsLoading] = useState(false);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [librarySearching, setLibrarySearching] = useState(false);
  const searchSeqRef = useRef(0);
  const lastSearchQueryRef = useRef('');
  const libraryLoadedProfileRef = useRef<string | null>(null);
  const libraryLoadingProfileRef = useRef<string | null>(null);
  const foldersLoadedProfileRef = useRef<string | null>(null);
  const foldersLoadingProfileRef = useRef<string | null>(null);
  const pluginsLoadedProfileRef = useRef<string | null>(null);

  // Audio Options & DSP state
  const [audioOptions, setAudioOptions] = useState<AudioOptionsConfig>(loadSavedOptions);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<'info' | 'error'>('info');

  const toastTimerRef = useRef<number | null>(null);
  const notify = useCallback((msg: string, type: 'info' | 'error' = 'info') => {
    setToastType(type);
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), type === 'error' ? 5500 : 3200);
  }, []);

  // Persist profiles & options
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(profiles));
    } catch {
      // ignore storage quota errors
    }
  }, [profiles]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ACTIVE_PROFILE_KEY, activeProfileId);
    } catch {
      // ignore
    }
  }, [activeProfileId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_OPTIONS_KEY, JSON.stringify(audioOptions));
    } catch {
      // ignore
    }
  }, [audioOptions]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_FAVORITES_KEY, JSON.stringify(favorites));
    } catch {
      // ignore
    }
  }, [favorites]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_DELETED_FAVORITES_KEY, JSON.stringify(deletedFavoriteKeys));
    } catch {
      // ignore
    }
  }, [deletedFavoriteKeys]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MEDIA_FAVORITES_KEY, JSON.stringify(mediaFavorites));
    } catch {
      // ignore
    }
  }, [mediaFavorites]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOM_PLAYLISTS_KEY, JSON.stringify(customPlaylists));
    } catch {
      // ignore
    }
  }, [customPlaylists]);

  const activePlayer = useMemo(
    () => players.find((p) => p.playerid === activePlayerId) || players[0],
    [players, activePlayerId]
  );

  const rawQueue = useMemo(() => {
    if (activeProfile.mode === 'demo') {
      return demoQueues[activePlayer?.playerid || ''] || [];
    }
    return liveQueue;
  }, [activeProfile.mode, demoQueues, activePlayer?.playerid, liveQueue]);

  const [onlineMetadataMap, setOnlineMetadataMap] = useState<Record<string, OnlineTrackMetadata>>({});
  const attemptedMetadataKeysRef = useRef<Set<string>>(new Set());

  const queue = useMemo(() => {
    return rawQueue.map((t) => {
      const key = buildOnlineArtworkKey(t);
      const meta = (key ? onlineMetadataMap[key] : undefined) || getCachedOnlineMetadata(t);
      if (!meta) return t;
      const hasValidAlbum = Boolean(cleanMetadataAlbum(t.album));
      const album = hasValidAlbum ? t.album : meta.album || t.album;
      const year = t.year || meta.year;
      const genre = t.genre || meta.genre;
      if (album === t.album && year === t.year && genre === t.genre) {
        return t;
      }
      return { ...t, album, year, genre };
    });
  }, [rawQueue, onlineMetadataMap]);

  const currentTrack = useMemo(() => {
    if (!activePlayer || queue.length === 0) return null;
    const idx = Math.min(Math.max(activePlayer.playlistCurIndex, 0), queue.length - 1);
    return queue[idx] || null;
  }, [activePlayer, queue]);

  useEffect(() => {
    if (activeProfile.mode === 'demo' || rawQueue.length === 0) return;
    const curIdx = activePlayer
      ? Math.min(Math.max(activePlayer.playlistCurIndex, 0), rawQueue.length - 1)
      : 0;
    const candidates = [rawQueue[curIdx], rawQueue[curIdx + 1], rawQueue[curIdx + 2]].filter(
      (t): t is AudioTrack => Boolean(t)
    );

    let cancelled = false;
    for (const track of candidates) {
      const needsArt = !resolveArtworkUrl(activeProfile, track);
      const needsMeta = !cleanMetadataAlbum(track.album) || !track.year || !track.genre;
      if (!needsArt && !needsMeta) continue;

      const key = buildOnlineArtworkKey(track);
      if (!key || onlineMetadataMap[key]) continue;

      const cached = getCachedOnlineMetadata(track);
      if (cached) {
        setOnlineMetadataMap((prev) => (prev[key] ? prev : { ...prev, [key]: cached }));
        continue;
      }

      if (attemptedMetadataKeysRef.current.has(key)) continue;
      attemptedMetadataKeysRef.current.add(key);

      lookupOnlineMetadata(track).then((found) => {
        if (!cancelled && (found.artworkUrl || found.album || found.year || found.genre)) {
          setOnlineMetadataMap((prev) => (prev[key] ? prev : { ...prev, [key]: found }));
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [activeProfile, activePlayer, onlineMetadataMap, rawQueue]);

  const getArtworkFor = useCallback(
    (item?: ArtworkTarget) => {
      const lmsArt = resolveArtworkUrl(activeProfile, item);
      if (lmsArt) return lmsArt;
      const key = buildOnlineArtworkKey(item);
      if (!key) return undefined;
      return onlineMetadataMap[key]?.artworkUrl || getCachedOnlineArtwork(item);
    },
    [activeProfile, onlineMetadataMap]
  );

  // Load only lightweight server overview & favorites on connect; Library & Plugins load lazily when opened
  const syncLiveOverviewAndLibrary = useCallback(async (profile: DaphileHostProfile) => {
    if (profile.mode === 'demo') {
      libraryLoadedProfileRef.current = null;
      libraryLoadingProfileRef.current = null;
      foldersLoadedProfileRef.current = null;
      foldersLoadingProfileRef.current = null;
      pluginsLoadedProfileRef.current = null;
      setServerSummary(DEMO_SERVER_SUMMARY);
      setPlayers(DEMO_PLAYERS);
      setActivePlayerId(DEMO_PLAYERS[0].playerid);
      setAlbums(DEMO_ALBUMS);
      setTracks(DEMO_TRACKS);
      setTotalTracksCount(DEMO_TRACKS.length);
      setArtists(DEMO_ARTISTS);
      setGenres(DEMO_GENRES);
      setPlaylists(DEMO_PLAYLISTS);
      setFavorites(loadSavedFavorites());
      setFolderItems(DEMO_FOLDERS.root);
      setFolderStack([{ id: 'root', name: 'Music Library' }]);
      setPlugins(DEMO_PLUGINS);
      setConnectionError(null);
      return;
    }

    libraryLoadedProfileRef.current = null;
    libraryLoadingProfileRef.current = null;
    foldersLoadedProfileRef.current = null;
    foldersLoadingProfileRef.current = null;
    pluginsLoadedProfileRef.current = null;
    setAlbums([]);
    setTracks([]);
    setTotalTracksCount(0);
    setArtists([]);
    setGenres([]);
    setPlaylists([]);
    setFolderItems([]);
    setFolderStack([{ id: 'root', name: 'Music Library' }]);
    setPlugins([]);

    setIsConnecting(true);
    setConnectionError(null);
    try {
      const overview = await fetchServerOverview(profile);
      setServerSummary(overview.summary);
      if (overview.players.length > 0) {
        setPlayers(overview.players);
        const preferred =
          overview.players.find((p) => p.connected && p.isplaying) ||
          overview.players.find((p) => p.connected) ||
          overview.players[0];
        setActivePlayerId((prev) =>
          overview.players.some((p) => p.playerid === prev) ? prev : preferred.playerid
        );
      } else {
        setPlayers([]);
        setActivePlayerId('');
      }

      const lmsFavs = await fetchFavorites(profile).catch(() => [] as FavoriteStream[]);
      const deletedSet = new Set(loadDeletedFavoriteKeys());
      const localFavs = loadSavedFavorites();
      const seenUrls = new Set(localFavs.map((f) => f.url.trim()));
      const mergedFavs = [...localFavs];
      for (const fav of lmsFavs) {
        const cleanUrl = fav.url.trim();
        if (deletedSet.has(fav.id) || deletedSet.has(cleanUrl)) continue;
        if (!seenUrls.has(cleanUrl)) {
          seenUrls.add(cleanUrl);
          mergedFavs.push(fav);
        }
      }
      setFavorites(mergedFavs);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect to Daphile host.';
      setConnectionError(msg);
    } finally {
      setIsConnecting(false);
      setLibraryLoading(false);
      setPluginsLoading(false);
    }
  }, []);

  const ensureLibraryLoaded = useCallback(async () => {
    if (activeProfile.mode === 'demo') return;
    const targetId = activeProfile.id;
    if (
      libraryLoadedProfileRef.current === targetId ||
      libraryLoadingProfileRef.current === targetId
    ) {
      return;
    }

    libraryLoadingProfileRef.current = targetId;
    setLibraryLoading(true);
    try {
      // Load sequentially against LMS's single-threaded JSON-RPC loop to prevent query contention on 60k+ track libraries
      const alb = await fetchLibraryAlbums(activeProfile, { maxItems: 250 });
      if (libraryLoadingProfileRef.current !== targetId) return;
      setAlbums(alb);

      const trkRes = await fetchLibraryTracks(activeProfile, { start: 0, limit: 150 }).catch(() => ({
        items: [] as AudioTrack[],
        totalCount: 0,
      }));
      if (libraryLoadingProfileRef.current !== targetId) return;
      if (trkRes.items.length > 0 || trkRes.totalCount > 0) {
        setTracks(trkRes.items);
        setTotalTracksCount(trkRes.totalCount);
      }

      const art = await fetchLibraryArtists(activeProfile, { maxItems: 250 }).catch(
        () => [] as ArtistItem[]
      );
      if (libraryLoadingProfileRef.current !== targetId) return;
      setArtists(art);

      const gen = await fetchLibraryGenres(activeProfile, 250).catch(() => [] as GenreItem[]);
      if (libraryLoadingProfileRef.current !== targetId) return;
      setGenres(gen);

      const pls = await fetchLibraryPlaylists(activeProfile, 250).catch(
        () => [] as PlaylistItem[]
      );
      if (libraryLoadingProfileRef.current !== targetId) return;
      setPlaylists(pls);

      libraryLoadedProfileRef.current = targetId;

      // Defer background album spec enrichment until primary tabs finish loading
      void enrichAlbumsWithTrackSpecs(activeProfile, alb, trkRes.items).then((enrichedAlbums) => {
        if (libraryLoadedProfileRef.current === targetId) {
          setAlbums(enrichedAlbums);
        }
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load music library.', 'error');
    } finally {
      if (libraryLoadingProfileRef.current === targetId) {
        libraryLoadingProfileRef.current = null;
        setLibraryLoading(false);
      }
    }
  }, [activeProfile, notify]);

  const ensureFoldersLoaded = useCallback(async () => {
    if (activeProfile.mode === 'demo') return;
    const targetId = activeProfile.id;
    if (
      foldersLoadedProfileRef.current === targetId ||
      foldersLoadingProfileRef.current === targetId
    ) {
      return;
    }

    foldersLoadingProfileRef.current = targetId;
    setLibraryLoading(true);
    try {
      const flds = await fetchMusicFolders(activeProfile);
      if (foldersLoadingProfileRef.current !== targetId) return;
      setFolderItems(flds);
      setFolderStack([{ id: 'root', name: 'Music Library' }]);
      foldersLoadedProfileRef.current = targetId;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load music folders.', 'error');
    } finally {
      if (foldersLoadingProfileRef.current === targetId) {
        foldersLoadingProfileRef.current = null;
        setLibraryLoading(false);
      }
    }
  }, [activeProfile, notify]);

  useEffect(() => {
    syncLiveOverviewAndLibrary(activeProfile);
  }, [activeProfile, syncLiveOverviewAndLibrary]);

  const refreshActivePlayerStatus = useCallback(
    async (playerIdOverride?: string) => {
      const pid = playerIdOverride ?? activePlayerId;
      if (activeProfile.mode === 'demo' || !pid) return;
      try {
        const { playerPatch, queue: q } = await fetchPlayerStatus(activeProfile, pid);
        setConnectionError(null);
        setPlayers((prev) =>
          prev.map((p) => (p.playerid === pid ? { ...p, ...playerPatch } : p))
        );
        setLiveQueue(q);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to refresh player status', 'error');
      }
    },
    [activeProfile, activePlayerId, notify]
  );

  // Live polling for active player status (with overlap protection)
  useEffect(() => {
    if (activeProfile.mode === 'demo' || !activePlayerId) return;

    let cancelled = false;
    let inFlight = false;
    const poll = async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      try {
        const { playerPatch, queue: q } = await fetchPlayerStatus(activeProfile, activePlayerId);
        if (cancelled) return;
        setConnectionError(null);
        setPlayers((prev) =>
          prev.map((p) => (p.playerid === activePlayerId ? { ...p, ...playerPatch } : p))
        );
        setLiveQueue(q);
      } catch (err) {
        if (!cancelled) {
          setConnectionError(err instanceof Error ? err.message : 'Lost connection to Daphile');
        }
      } finally {
        inFlight = false;
      }
    };

    poll();
    const timer = window.setInterval(poll, activeProfile.pollIntervalMs || 1200);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeProfile, activePlayerId]);

  // Demo mode smooth playback ticker (1s) + sleep timer countdown
  useEffect(() => {
    if (activeProfile.mode !== 'demo') return;

    const timer = window.setInterval(() => {
      setPlayers((prevPlayers) =>
        prevPlayers.map((p) => {
          if (p.mode !== 'play' || !p.power) return p;
          const q = demoQueues[p.playerid] || [];
          const track = q[p.playlistCurIndex];
          const dur = track?.duration || p.duration || 240;

          if (p.time + 1 >= dur) {
            // Advance track respecting repeat/shuffle
            if (p.repeat === 1) {
              return { ...p, time: 0, duration: dur };
            }
            const nextIdx = p.playlistCurIndex + 1;
            if (nextIdx < q.length) {
              const nextTrack = q[nextIdx];
              return {
                ...p,
                playlistCurIndex: nextIdx,
                time: 0,
                duration: nextTrack?.duration || 240,
              };
            }
            if (p.repeat === 2 && q.length > 0) {
              return {
                ...p,
                playlistCurIndex: 0,
                time: 0,
                duration: q[0]?.duration || 240,
              };
            }
            return { ...p, mode: 'stop', isplaying: false, time: 0 };
          }

          return { ...p, time: p.time + 1, duration: dur };
        })
      );
    }, 1000);

    return () => window.clearInterval(timer);
  }, [activeProfile.mode, demoQueues]);

  // Helper to update active player in demo mode or dispatch RPC in live mode
  const patchDemoPlayer = useCallback(
    (patch: Partial<DaphilePlayer>, playerId = activePlayerId) => {
      setPlayers((prev) => prev.map((p) => (p.playerid === playerId ? { ...p, ...patch } : p)));
    },
    [activePlayerId]
  );

  const requireActivePlayer = useCallback((): DaphilePlayer | null => {
    if (activePlayer) return activePlayer;
    notify('No active Daphile player zone found. Check Audio Zones in the sidebar.', 'error');
    return null;
  }, [activePlayer, notify]);

  // Transport controls
  const togglePlayPause = useCallback(async () => {
    const player = requireActivePlayer();
    if (!player) return;
    if (activeProfile.mode === 'demo') {
      const nextMode = player.mode === 'play' ? 'pause' : 'play';
      patchDemoPlayer({ mode: nextMode, isplaying: nextMode === 'play', power: true });
      return;
    }
    try {
      if (player.mode === 'play') {
        await rpcCall(activeProfile, player.playerid, ['pause', 1]);
      } else {
        if (!player.power) {
          await rpcCall(activeProfile, player.playerid, ['power', 1]);
        }
        await rpcCall(activeProfile, player.playerid, ['play']);
      }
      patchDemoPlayer({
        mode: player.mode === 'play' ? 'pause' : 'play',
        isplaying: player.mode !== 'play',
        power: true,
      });
      await refreshActivePlayerStatus(player.playerid);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Transport toggle failed', 'error');
    }
  }, [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]);

  const stopPlayback = useCallback(async () => {
    const player = requireActivePlayer();
    if (!player) return;
    if (activeProfile.mode === 'demo') {
      patchDemoPlayer({ mode: 'stop', isplaying: false, time: 0 });
      return;
    }
    try {
      await rpcCall(activeProfile, player.playerid, ['stop']);
      patchDemoPlayer({ mode: 'stop', isplaying: false, time: 0 });
      await refreshActivePlayerStatus(player.playerid);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Stop failed', 'error');
    }
  }, [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]);

  const nextTrack = useCallback(async () => {
    const player = requireActivePlayer();
    if (!player) return;
    if (activeProfile.mode === 'demo') {
      const q = demoQueues[player.playerid] || [];
      if (q.length === 0) return;
      const nextIdx =
        player.shuffle > 0
          ? Math.floor(Math.random() * q.length)
          : (player.playlistCurIndex + 1) % q.length;
      patchDemoPlayer({
        playlistCurIndex: nextIdx,
        time: 0,
        duration: q[nextIdx]?.duration || 240,
        mode: 'play',
        isplaying: true,
      });
      return;
    }
    try {
      await rpcCall(activeProfile, player.playerid, ['playlist', 'index', '+1']);
      await refreshActivePlayerStatus(player.playerid);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Next track failed', 'error');
    }
  }, [activeProfile, demoQueues, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]);

  const prevTrack = useCallback(async () => {
    const player = requireActivePlayer();
    if (!player) return;
    if (activeProfile.mode === 'demo') {
      const q = demoQueues[player.playerid] || [];
      if (q.length === 0) return;
      if (player.time > 4) {
        patchDemoPlayer({ time: 0 });
        return;
      }
      const prevIdx = (player.playlistCurIndex - 1 + q.length) % q.length;
      patchDemoPlayer({
        playlistCurIndex: prevIdx,
        time: 0,
        duration: q[prevIdx]?.duration || 240,
        mode: 'play',
        isplaying: true,
      });
      return;
    }
    try {
      await rpcCall(activeProfile, player.playerid, ['playlist', 'index', '-1']);
      await refreshActivePlayerStatus(player.playerid);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Previous track failed', 'error');
    }
  }, [activeProfile, demoQueues, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]);

  const seekTo = useCallback(
    async (seconds: number) => {
      const player = requireActivePlayer();
      if (!player) return;
      const clamped = Math.max(0, Math.floor(seconds));
      if (activeProfile.mode === 'demo') {
        patchDemoPlayer({ time: clamped });
        return;
      }
      try {
        patchDemoPlayer({ time: clamped });
        await rpcCall(activeProfile, player.playerid, ['time', clamped]);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Seek failed', 'error');
      }
    },
    [activeProfile, notify, patchDemoPlayer, requireActivePlayer]
  );

  const jumpToQueueIndex = useCallback(
    async (index: number) => {
      const player = requireActivePlayer();
      if (!player) return;
      if (activeProfile.mode === 'demo') {
        const q = demoQueues[player.playerid] || [];
        const t = q[index];
        patchDemoPlayer({
          playlistCurIndex: index,
          time: 0,
          duration: t?.duration || 240,
          mode: 'play',
          isplaying: true,
          power: true,
        });
        return;
      }
      try {
        if (!player.power) {
          await rpcCall(activeProfile, player.playerid, ['power', 1]);
        }
        await rpcCall(activeProfile, player.playerid, ['playlist', 'index', index]);
        await rpcCall(activeProfile, player.playerid, ['play']);
        await refreshActivePlayerStatus(player.playerid);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to switch track in queue', 'error');
      }
    },
    [activeProfile, demoQueues, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]
  );

  const setVolume = useCallback(
    async (vol: number) => {
      const player = requireActivePlayer();
      if (!player) return;
      if (audioOptions.bitPerfectMode || audioOptions.volumeControlMode === 'fixed_bitperfect') {
        notify('Digital volume is locked at 100% for Bit-Perfect output.');
        return;
      }
      const clamped = Math.max(0, Math.min(100, Math.round(vol)));
      patchDemoPlayer({ volume: clamped, muted: false });
      if (activeProfile.mode !== 'demo') {
        try {
          await rpcCall(activeProfile, player.playerid, ['mixer', 'volume', clamped]);
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Volume adjustment failed', 'error');
        }
      }
    },
    [activeProfile, audioOptions.bitPerfectMode, audioOptions.volumeControlMode, notify, patchDemoPlayer, requireActivePlayer]
  );

  const toggleMute = useCallback(async () => {
    const player = requireActivePlayer();
    if (!player) return;
    const nextMuted = !player.muted;
    patchDemoPlayer({ muted: nextMuted });
    if (activeProfile.mode !== 'demo') {
      try {
        await rpcCall(activeProfile, player.playerid, ['mixer', 'muting', nextMuted ? 1 : 0]);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Mute toggle failed', 'error');
      }
    }
  }, [activeProfile, notify, patchDemoPlayer, requireActivePlayer]);

  const cycleRepeat = useCallback(async () => {
    const player = requireActivePlayer();
    if (!player) return;
    const next = ((player.repeat + 1) % 3) as RepeatMode;
    patchDemoPlayer({ repeat: next });
    if (activeProfile.mode !== 'demo') {
      try {
        await rpcCall(activeProfile, player.playerid, ['playlist', 'repeat', next]);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Repeat mode update failed', 'error');
      }
    }
  }, [activeProfile, notify, patchDemoPlayer, requireActivePlayer]);

  const cycleShuffle = useCallback(async () => {
    const player = requireActivePlayer();
    if (!player) return;
    const next = ((player.shuffle + 1) % 3) as ShuffleMode;
    patchDemoPlayer({ shuffle: next });
    if (activeProfile.mode !== 'demo') {
      try {
        await rpcCall(activeProfile, player.playerid, ['playlist', 'shuffle', next]);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Shuffle mode update failed', 'error');
      }
    }
  }, [activeProfile, notify, patchDemoPlayer, requireActivePlayer]);

  const togglePlayerPower = useCallback(
    async (playerId: string) => {
      const target = players.find((p) => p.playerid === playerId);
      if (!target) return;
      const nextPower = !target.power;
      setPlayers((prev) =>
        prev.map((p) =>
          p.playerid === playerId
            ? { ...p, power: nextPower, mode: nextPower ? p.mode : 'stop', isplaying: nextPower ? p.isplaying : false }
            : p
        )
      );
      if (activeProfile.mode !== 'demo') {
        try {
          await rpcCall(activeProfile, playerId, ['power', nextPower ? 1 : 0]);
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Power command failed', 'error');
        }
      }
    },
    [activeProfile, notify, players]
  );

  const syncPlayerTo = useCallback(
    async (slaveId: string, masterId: string | null) => {
      if (activeProfile.mode === 'demo') {
        setPlayers((prev) =>
          prev.map((p) => {
            if (p.playerid === slaveId) {
              return { ...p, syncMaster: masterId || undefined };
            }
            if (masterId && p.playerid === masterId) {
              const set = new Set([...p.syncSlaves, slaveId]);
              return { ...p, syncSlaves: Array.from(set) };
            }
            return { ...p, syncSlaves: p.syncSlaves.filter((id) => id !== slaveId) };
          })
        );
        notify(masterId ? 'Zone synced to master clock' : 'Zone unsynced');
        return;
      }

      try {
        if (masterId) {
          await rpcCall(activeProfile, masterId, ['sync', slaveId]);
          notify('Multi-room sync command sent');
        } else {
          await rpcCall(activeProfile, slaveId, ['sync', '-']);
          notify('Player unsynced');
        }
        await refreshActivePlayerStatus();
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Zone sync failed', 'error');
      }
    },
    [activeProfile, notify, refreshActivePlayerStatus]
  );

  // Queue operations
  const removeQueueItem = useCallback(
    async (index: number) => {
      const player = requireActivePlayer();
      if (!player) return;
      if (activeProfile.mode === 'demo') {
        setDemoQueues((prev) => {
          const list = [...(prev[player.playerid] || [])];
          list.splice(index, 1);
          return { ...prev, [player.playerid]: list };
        });
        if (player.playlistCurIndex >= index && player.playlistCurIndex > 0) {
          patchDemoPlayer({ playlistCurIndex: player.playlistCurIndex - 1 });
        }
        return;
      }
      try {
        await rpcCall(activeProfile, player.playerid, ['playlist', 'delete', index]);
        await refreshActivePlayerStatus(player.playerid);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Remove queue item failed', 'error');
      }
    },
    [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]
  );

  const moveQueueItem = useCallback(
    async (fromIndex: number, toIndex: number) => {
      const player = requireActivePlayer();
      if (!player || fromIndex === toIndex) return;
      if (activeProfile.mode === 'demo') {
        setDemoQueues((prev) => {
          const list = [...(prev[player.playerid] || [])];
          if (toIndex < 0 || toIndex >= list.length) return prev;
          const [item] = list.splice(fromIndex, 1);
          list.splice(toIndex, 0, item);
          return { ...prev, [player.playerid]: list };
        });
        if (player.playlistCurIndex === fromIndex) {
          patchDemoPlayer({ playlistCurIndex: toIndex });
        }
        return;
      }
      try {
        await rpcCall(activeProfile, player.playerid, ['playlist', 'move', fromIndex, toIndex]);
        await refreshActivePlayerStatus(player.playerid);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Reorder queue item failed', 'error');
      }
    },
    [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]
  );

  const clearQueue = useCallback(async () => {
    const player = requireActivePlayer();
    if (!player) return;
    if (activeProfile.mode === 'demo') {
      setDemoQueues((prev) => ({ ...prev, [player.playerid]: [] }));
      patchDemoPlayer({ mode: 'stop', isplaying: false, time: 0, playlistCurIndex: 0, playlistTracks: 0 });
      notify('Queue cleared');
      return;
    }
    try {
      await rpcCall(activeProfile, player.playerid, ['playlist', 'clear']);
      notify('Queue cleared');
      await refreshActivePlayerStatus(player.playerid);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Clear queue failed', 'error');
    }
  }, [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]);

  // Library actions
  const loadAlbumTracks = useCallback(
    async (albumId: string): Promise<AudioTrack[]> => {
      if (activeProfile.mode === 'demo') {
        return DEMO_TRACKS.filter((t) => t.albumId === albumId);
      }
      try {
        return await fetchAlbumTracks(activeProfile, albumId);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to load album tracks', 'error');
        return [];
      }
    },
    [activeProfile, notify]
  );

  const playAlbum = useCallback(
    async (album: AlbumItem, mode: 'load' | 'add' | 'insert') => {
      const player = requireActivePlayer();
      if (!player) return;
      if (activeProfile.mode === 'demo') {
        const albumTracks = DEMO_TRACKS.filter((t) => t.albumId === album.id);
        setDemoQueues((prev) => {
          const cur = prev[player.playerid] || [];
          if (mode === 'load') {
            return { ...prev, [player.playerid]: albumTracks };
          }
          if (mode === 'insert') {
            const copy = [...cur];
            copy.splice(player.playlistCurIndex + 1, 0, ...albumTracks);
            return { ...prev, [player.playerid]: copy };
          }
          return { ...prev, [player.playerid]: [...cur, ...albumTracks] };
        });
        if (mode === 'load' && albumTracks.length > 0) {
          patchDemoPlayer({
            playlistCurIndex: 0,
            time: 0,
            duration: albumTracks[0].duration,
            mode: 'play',
            isplaying: true,
            power: true,
          });
        }
        notify(
          mode === 'load'
            ? `Playing "${album.title}"`
            : mode === 'insert'
            ? `Queued "${album.title}" next`
            : `Appended "${album.title}"`
        );
        return;
      }

      try {
        await playLmsAlbum(activeProfile, player.playerid, album.id, mode, player.power);
        notify(mode === 'load' ? `Playing "${album.title}"` : `Updated queue with "${album.title}"`);
        await refreshActivePlayerStatus(player.playerid);
      } catch (err) {
        notify(err instanceof Error ? err.message : `Could not play "${album.title}"`, 'error');
      }
    },
    [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]
  );

  const playTrackItem = useCallback(
    async (track: AudioTrack, mode: 'load' | 'add' | 'insert') => {
      const player = requireActivePlayer();
      if (!player) return;
      if (activeProfile.mode === 'demo') {
        setDemoQueues((prev) => {
          const cur = prev[player.playerid] || [];
          if (mode === 'load') return { ...prev, [player.playerid]: [track] };
          if (mode === 'insert') {
            const copy = [...cur];
            copy.splice(player.playlistCurIndex + 1, 0, track);
            return { ...prev, [player.playerid]: copy };
          }
          return { ...prev, [player.playerid]: [...cur, track] };
        });
        if (mode === 'load') {
          patchDemoPlayer({
            playlistCurIndex: 0,
            time: 0,
            duration: track.duration,
            mode: 'play',
            isplaying: true,
            power: true,
          });
        }
        notify(mode === 'load' ? `Playing "${track.title}"` : `Added "${track.title}" to queue`);
        return;
      }

      try {
        await playLmsTrack(activeProfile, player.playerid, track, mode, player.power);
        notify(mode === 'load' ? `Playing "${track.title}"` : `Added "${track.title}" to queue`);
        await refreshActivePlayerStatus(player.playerid);
      } catch (err) {
        notify(err instanceof Error ? err.message : `Could not play "${track.title}"`, 'error');
      }
    },
    [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]
  );

  const playFolderItem = useCallback(
    async (item: FolderItem, mode: 'load' | 'add' | 'insert') => {
      const player = requireActivePlayer();
      if (!player) return;
      if (activeProfile.mode === 'demo') {
        const demoTrack = DEMO_TRACKS.find((t) => t.id === item.id) || DEMO_TRACKS[0];
        if (demoTrack) {
          setDemoQueues((prev) => {
            const cur = prev[player.playerid] || [];
            if (mode === 'load') return { ...prev, [player.playerid]: [demoTrack] };
            if (mode === 'insert') {
              const copy = [...cur];
              copy.splice(player.playlistCurIndex + 1, 0, demoTrack);
              return { ...prev, [player.playerid]: copy };
            }
            return { ...prev, [player.playerid]: [...cur, demoTrack] };
          });
          if (mode === 'load') {
            patchDemoPlayer({
              playlistCurIndex: 0,
              time: 0,
              duration: demoTrack.duration,
              mode: 'play',
              isplaying: true,
              power: true,
            });
          }
          notify(
            mode === 'load'
              ? `Playing "${item.name}"`
              : mode === 'insert'
              ? `Queued "${item.name}" next`
              : `Added "${item.name}" to queue`
          );
        }
        return;
      }

      try {
        await playLmsFolderItem(activeProfile, player.playerid, item, mode, player.power);
        notify(
          mode === 'load'
            ? `Playing "${item.name}"`
            : mode === 'insert'
            ? `Queued "${item.name}" next`
            : `Added "${item.name}" to queue`
        );
        await refreshActivePlayerStatus(player.playerid);
      } catch (err) {
        notify(err instanceof Error ? err.message : `Could not play "${item.name}"`, 'error');
      }
    },
    [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]
  );

  const playPlaylist = useCallback(
    async (playlist: PlaylistItem, mode: 'load' | 'add' | 'insert' = 'load') => {
      const player = requireActivePlayer();
      if (!player) return;
      if (activeProfile.mode === 'demo') {
        const subset =
          playlist.id === 'pl-1'
            ? [DEMO_TRACKS[0], DEMO_TRACKS[4], DEMO_TRACKS[12]]
            : playlist.id === 'pl-2'
            ? DEMO_TRACKS.slice(4, 8)
            : DEMO_TRACKS.filter((t) => (t.dynamicRange ?? 0) >= 14);
        setDemoQueues((prev) => {
          const cur = prev[player.playerid] || [];
          if (mode === 'load') return { ...prev, [player.playerid]: subset };
          if (mode === 'insert') {
            const copy = [...cur];
            copy.splice(player.playlistCurIndex + 1, 0, ...subset);
            return { ...prev, [player.playerid]: copy };
          }
          return { ...prev, [player.playerid]: [...cur, ...subset] };
        });
        if (mode === 'load' && subset[0]) {
          patchDemoPlayer({
            playlistCurIndex: 0,
            time: 0,
            duration: subset[0].duration,
            mode: 'play',
            isplaying: true,
            power: true,
          });
        }
        notify(
          mode === 'load'
            ? `Loaded playlist "${playlist.name}"`
            : mode === 'insert'
            ? `Queued "${playlist.name}" next`
            : `Appended "${playlist.name}" to queue`
        );
        return;
      }
      try {
        await playLmsPlaylist(activeProfile, player.playerid, playlist, player.power, mode);
        notify(
          mode === 'load'
            ? `Loaded playlist "${playlist.name}"`
            : `Updated queue with "${playlist.name}"`
        );
        await refreshActivePlayerStatus(player.playerid);
      } catch (err) {
        notify(err instanceof Error ? err.message : `Could not load playlist "${playlist.name}"`, 'error');
      }
    },
    [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]
  );

  const loadLmsPlaylistTracks = useCallback(
    async (playlistId: string): Promise<AudioTrack[]> => {
      if (activeProfile.mode === 'demo') {
        if (playlistId === 'pl-1') return [DEMO_TRACKS[0], DEMO_TRACKS[4], DEMO_TRACKS[12]];
        if (playlistId === 'pl-2') return DEMO_TRACKS.slice(4, 8);
        return DEMO_TRACKS.filter((t) => (t.dynamicRange ?? 0) >= 14);
      }
      try {
        return await fetchLmsPlaylistTracks(activeProfile, playlistId);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to read playlist tracks', 'error');
        return [];
      }
    },
    [activeProfile, notify]
  );

  const audioTrackToCustomTrack = useCallback((t: AudioTrack): CustomPlaylistTrack => ({
    id: `pt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: t.title,
    artist: t.artist,
    album: t.album,
    duration: t.duration,
    format: t.format,
    samplerate: t.samplerate,
    samplesize: t.samplesize,
    bitrate: t.bitrate,
    year: t.year,
    genre: t.genre,
    url: t.url,
    trackId: /^\d+$/.test(t.id) ? t.id : undefined,
    artworkUrl: t.artworkUrl,
    coverId: t.coverId,
    hasCoverArt: t.hasCoverArt,
  }), []);

  const saveQueueAsPlaylist = useCallback(
    async (rawName: string): Promise<CustomPlaylist | null> => {
      const cleanName = rawName.trim();
      if (!cleanName) {
        notify('Enter a playlist name first.', 'error');
        return null;
      }
      if (queue.length === 0) {
        notify('Play Queue is empty — add tracks before saving a playlist.', 'error');
        return null;
      }

      const now = Date.now();
      const playlistTracks = queue.map(audioTrackToCustomTrack);
      const created: CustomPlaylist = {
        id: `pl-local-${now}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        source: 'queue',
        createdAt: now,
        updatedAt: now,
        tracks: playlistTracks,
      };

      setCustomPlaylists((prev) => [created, ...prev]);

      let savedOnLms = false;
      if (activeProfile.mode !== 'demo' && activePlayer) {
        savedOnLms = await saveLmsPlaylistFromQueue(activeProfile, activePlayer.playerid, cleanName);
        if (savedOnLms) {
          fetchLibraryPlaylists(activeProfile, 250)
            .then((pls) => setPlaylists(pls))
            .catch(() => {});
        }
      }

      notify(
        savedOnLms
          ? `Saved "${cleanName}" (${playlistTracks.length} tracks) to Playlists & Daphile Server`
          : `Saved "${cleanName}" (${playlistTracks.length} tracks) to My Playlists`
      );
      return created;
    },
    [activePlayer, activeProfile, audioTrackToCustomTrack, notify, queue]
  );

  const createCustomPlaylist = useCallback(
    (rawName: string, initialTracks: CustomPlaylistTrack[] = []): CustomPlaylist | null => {
      const cleanName = rawName.trim();
      if (!cleanName) return null;
      const now = Date.now();
      const created: CustomPlaylist = {
        id: `pl-local-${now}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        source: 'manual',
        createdAt: now,
        updatedAt: now,
        tracks: initialTracks,
      };
      setCustomPlaylists((prev) => [created, ...prev]);
      notify(`Created playlist "${cleanName}"`);
      return created;
    },
    [notify]
  );

  const importPlaylistContent = useCallback(
    (fileName: string, content: string): CustomPlaylist | null => {
      const lower = fileName.toLowerCase();
      const parsed =
        lower.endsWith('.m3u') || lower.endsWith('.m3u8')
          ? parseM3uPlaylist(content, fileName)
          : parseCueSheet(content, fileName);

      if (parsed.tracks.length === 0) {
        notify(`Could not find any tracks in "${fileName}".`, 'error');
        return null;
      }

      setCustomPlaylists((prev) => [parsed, ...prev]);
      notify(`Imported "${parsed.name}" (${parsed.tracks.length} tracks) from ${parsed.source.toUpperCase()}`);
      return parsed;
    },
    [notify]
  );

  const renameCustomPlaylist = useCallback(
    (playlistId: string, newName: string) => {
      const clean = newName.trim();
      if (!clean) return;
      setCustomPlaylists((prev) =>
        prev.map((pl) => (pl.id === playlistId ? { ...pl, name: clean, updatedAt: Date.now() } : pl))
      );
      notify(`Renamed playlist to "${clean}"`);
    },
    [notify]
  );

  const deleteCustomPlaylist = useCallback(
    (playlistId: string) => {
      const target = customPlaylists.find((p) => p.id === playlistId);
      setCustomPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
      notify(target ? `Deleted playlist "${target.name}"` : 'Deleted playlist');
    },
    [customPlaylists, notify]
  );

  const addTracksToCustomPlaylist = useCallback(
    (playlistId: string, newTracks: CustomPlaylistTrack[]) => {
      if (newTracks.length === 0) return;
      const target = customPlaylists.find((p) => p.id === playlistId);
      setCustomPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === playlistId
            ? { ...pl, tracks: [...pl.tracks, ...newTracks], updatedAt: Date.now() }
            : pl
        )
      );
      notify(
        target
          ? `Added ${newTracks.length} track(s) to "${target.name}"`
          : `Added ${newTracks.length} track(s) to playlist`
      );
    },
    [customPlaylists, notify]
  );

  const addAlbumToCustomPlaylist = useCallback(
    async (playlistId: string, album: AlbumItem) => {
      const albumTracks = await loadAlbumTracks(album.id);
      if (albumTracks.length === 0) {
        notify(`No tracks loaded for "${album.title}".`, 'error');
        return;
      }
      addTracksToCustomPlaylist(playlistId, albumTracks.map(audioTrackToCustomTrack));
    },
    [addTracksToCustomPlaylist, audioTrackToCustomTrack, loadAlbumTracks, notify]
  );

  const addFolderItemToCustomPlaylist = useCallback(
    async (playlistId: string, item: FolderItem) => {
      if (activeProfile.mode === 'demo') {
        const children = item.type === 'folder' ? DEMO_FOLDERS[item.id] || [] : [item];
        const mapped: CustomPlaylistTrack[] = children
          .filter((c) => c.type !== 'folder')
          .map((c) => {
            const matched = DEMO_TRACKS.find((t) => t.id === c.id);
            if (matched) return audioTrackToCustomTrack(matched);
            return {
              id: `fld-trk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              title: c.name,
              artist: 'Music Folders',
              album: folderStack[folderStack.length - 1]?.name || 'Music Folders',
              duration: 0,
              url: c.url,
              cueFile: c.name,
            };
          });
        if (mapped.length > 0) addTracksToCustomPlaylist(playlistId, mapped);
        return;
      }

      try {
        const items =
          item.type === 'folder'
            ? (await fetchMusicFolders(activeProfile, item.id)).filter((c) => c.type !== 'folder')
            : [item];

        const mapped: CustomPlaylistTrack[] = items.map((c) => ({
          id: `fld-trk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: c.name,
          artist: folderStack[folderStack.length - 1]?.name || 'Music Folders',
          album: item.type === 'folder' ? item.name : folderStack[folderStack.length - 1]?.name || 'Music Folders',
          duration: 0,
          format: c.formatBadge?.split('·')[0]?.trim(),
          url: c.url,
          trackId: /^\d+$/.test(c.id) ? c.id : undefined,
          cueFile: c.name,
        }));

        if (mapped.length === 0) {
          notify(`Folder "${item.name}" has no direct audio files.`, 'error');
          return;
        }
        addTracksToCustomPlaylist(playlistId, mapped);
      } catch (err) {
        notify(err instanceof Error ? err.message : `Failed adding "${item.name}" to playlist`, 'error');
      }
    },
    [activeProfile, addTracksToCustomPlaylist, audioTrackToCustomTrack, folderStack, notify]
  );

  const moveTrackInCustomPlaylist = useCallback(
    (playlistId: string, fromIdx: number, toIdx: number) => {
      setCustomPlaylists((prev) =>
        prev.map((pl) => {
          if (pl.id !== playlistId) return pl;
          if (toIdx < 0 || toIdx >= pl.tracks.length) return pl;
          const next = [...pl.tracks];
          const [moved] = next.splice(fromIdx, 1);
          next.splice(toIdx, 0, moved);
          return { ...pl, tracks: next, updatedAt: Date.now() };
        })
      );
    },
    []
  );

  const removeTrackFromCustomPlaylist = useCallback(
    (playlistId: string, trackIdx: number) => {
      setCustomPlaylists((prev) =>
        prev.map((pl) => {
          if (pl.id !== playlistId) return pl;
          const next = pl.tracks.filter((_, idx) => idx !== trackIdx);
          return { ...pl, tracks: next, updatedAt: Date.now() };
        })
      );
    },
    []
  );

  const appendCurrentQueueToCustomPlaylist = useCallback(
    (playlistId: string) => {
      if (queue.length === 0) {
        notify('Play Queue is empty.', 'error');
        return;
      }
      addTracksToCustomPlaylist(playlistId, queue.map(audioTrackToCustomTrack));
    },
    [addTracksToCustomPlaylist, audioTrackToCustomTrack, notify, queue]
  );

  const playCustomPlaylist = useCallback(
    async (playlist: CustomPlaylist, mode: 'load' | 'add' | 'insert') => {
      const player = requireActivePlayer();
      if (!player) return;
      if (playlist.tracks.length === 0) {
        notify(`Playlist "${playlist.name}" is empty.`, 'error');
        return;
      }

      if (activeProfile.mode === 'demo') {
        const mapped: AudioTrack[] = playlist.tracks.map((pt, i) => ({
          id: pt.trackId || pt.id || `pl-trk-${i}`,
          title: pt.title,
          artist: pt.artist,
          album: pt.album || playlist.cueAlbum || playlist.name,
          duration: pt.duration || 240,
          bitrate: pt.bitrate || '1,411 kbps',
          samplerate: pt.samplerate || 44100,
          samplesize: pt.samplesize || 16,
          format: pt.format || 'FLAC',
          channels: 2,
          year: pt.year || playlist.cueYear,
          genre: pt.genre || playlist.cueGenre,
          artworkUrl: pt.artworkUrl || DEMO_ALBUMS[i % DEMO_ALBUMS.length]?.artworkUrl,
          url: pt.url,
          isHiRes: (pt.samplerate || 44100) > 48000 || (pt.samplesize || 16) > 16,
        }));
        setDemoQueues((prev) => {
          const cur = prev[player.playerid] || [];
          if (mode === 'load') return { ...prev, [player.playerid]: mapped };
          if (mode === 'insert') {
            const copy = [...cur];
            copy.splice(player.playlistCurIndex + 1, 0, ...mapped);
            return { ...prev, [player.playerid]: copy };
          }
          return { ...prev, [player.playerid]: [...cur, ...mapped] };
        });
        if (mode === 'load' && mapped[0]) {
          patchDemoPlayer({
            playlistCurIndex: 0,
            time: 0,
            duration: mapped[0].duration,
            mode: 'play',
            isplaying: true,
            power: true,
          });
        }
        notify(
          mode === 'load'
            ? `Playing "${playlist.name}" (${mapped.length} tracks)`
            : mode === 'insert'
            ? `Queued "${playlist.name}" next`
            : `Appended "${playlist.name}" to queue`
        );
        return;
      }

      try {
        const res = await playLmsCustomPlaylistTracks(
          activeProfile,
          player.playerid,
          playlist.tracks,
          mode,
          player.power
        );
        notify(
          res.unresolvedCount > 0
            ? `Queued ${res.queuedCount} tracks from "${playlist.name}" (${res.unresolvedCount} unindexed in Daphile)`
            : mode === 'load'
            ? `Playing "${playlist.name}" (${res.queuedCount} tracks)`
            : `Added "${playlist.name}" (${res.queuedCount} tracks) to queue`
        );
        await refreshActivePlayerStatus(player.playerid);
      } catch (err) {
        notify(err instanceof Error ? err.message : `Could not play "${playlist.name}"`, 'error');
      }
    },
    [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]
  );

  const importLmsPlaylistToCustom = useCallback(
    async (playlist: PlaylistItem): Promise<CustomPlaylist | null> => {
      const loadedTracks = await loadLmsPlaylistTracks(playlist.id);
      if (loadedTracks.length === 0) {
        notify(`No tracks returned for "${playlist.name}".`, 'error');
        return null;
      }
      const now = Date.now();
      const custom: CustomPlaylist = {
        id: `pl-local-${now}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${playlist.name} (Copy)`,
        source: 'manual',
        createdAt: now,
        updatedAt: now,
        tracks: loadedTracks.map(audioTrackToCustomTrack),
      };
      setCustomPlaylists((prev) => [custom, ...prev]);
      notify(`Cloned "${playlist.name}" (${loadedTracks.length} tracks) to My Playlists for editing`);
      return custom;
    },
    [audioTrackToCustomTrack, loadLmsPlaylistTracks, notify]
  );

  const deleteLmsServerPlaylist = useCallback(
    async (playlist: PlaylistItem) => {
      if (activeProfile.mode === 'demo') {
        setPlaylists((prev) => prev.filter((p) => p.id !== playlist.id));
        notify(`Deleted playlist "${playlist.name}"`);
        return;
      }
      const ok = await deleteLmsPlaylist(activeProfile, playlist.id);
      if (ok) {
        setPlaylists((prev) => prev.filter((p) => p.id !== playlist.id));
        notify(`Deleted Daphile playlist "${playlist.name}"`);
      } else {
        notify(`Could not delete server playlist "${playlist.name}" on Daphile`, 'error');
      }
    },
    [activeProfile, notify]
  );

  const renameLmsServerPlaylist = useCallback(
    async (playlist: PlaylistItem, newName: string) => {
      const clean = newName.trim();
      if (!clean) return;
      if (activeProfile.mode === 'demo') {
        setPlaylists((prev) => prev.map((p) => (p.id === playlist.id ? { ...p, name: clean } : p)));
        notify(`Renamed playlist to "${clean}"`);
        return;
      }
      const ok = await renameLmsPlaylist(activeProfile, playlist.id, clean);
      if (ok) {
        setPlaylists((prev) => prev.map((p) => (p.id === playlist.id ? { ...p, name: clean } : p)));
        notify(`Renamed server playlist to "${clean}"`);
      } else {
        notify(`Could not rename server playlist "${playlist.name}" on Daphile`, 'error');
      }
    },
    [activeProfile, notify]
  );

  const playStreamUrl = useCallback(
    async (streamUrl: string, title = 'Lossless Network Stream') => {
      const player = requireActivePlayer();
      if (!player || !streamUrl.trim()) return;
      if (activeProfile.mode === 'demo') {
        const streamTrack: AudioTrack = {
          id: `stream-${Date.now()}`,
          title,
          artist: 'Live Internet Stream',
          album: streamUrl,
          duration: 0,
          bitrate: '1,411 kbps',
          samplerate: 44100,
          samplesize: 16,
          format: streamUrl.includes('flac') ? 'FLAC' : 'STREAM',
          channels: 2,
          artworkUrl: DEMO_ALBUMS[0].artworkUrl,
          url: streamUrl,
        };
        setDemoQueues((prev) => ({ ...prev, [player.playerid]: [streamTrack] }));
        patchDemoPlayer({
          playlistCurIndex: 0,
          time: 0,
          duration: 0,
          mode: 'play',
          isplaying: true,
          power: true,
        });
        notify(`Streaming "${title}"`);
        return;
      }
      try {
        if (!player.power) {
          await rpcCall(activeProfile, player.playerid, ['power', 1]);
        }
        await rpcCall(activeProfile, player.playerid, ['playlist', 'play', streamUrl.trim(), title]);
        const st = await rpcCall<Record<string, unknown>>(activeProfile, player.playerid, ['status', 0, 1]);
        if (String(st.mode ?? '') !== 'play') {
          await rpcCall(activeProfile, player.playerid, ['play']);
        }
        notify(`Streaming "${title}"`);
        await refreshActivePlayerStatus(player.playerid);
      } catch (err) {
        notify(err instanceof Error ? err.message : `Could not stream "${title}"`, 'error');
      }
    },
    [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]
  );

  const openFolder = useCallback(
    async (folder: { id: string; name: string }) => {
      if (activeProfile.mode === 'demo') {
        setFolderItems(DEMO_FOLDERS[folder.id] || []);
        setFolderStack((prev) => {
          const existingIdx = prev.findIndex((f) => f.id === folder.id);
          if (existingIdx >= 0) return prev.slice(0, existingIdx + 1);
          return [...prev, folder];
        });
        return;
      }
      setLibraryLoading(true);
      try {
        const items = await fetchMusicFolders(activeProfile, folder.id);
        setFolderItems(items);
        setFolderStack((prev) => {
          const existingIdx = prev.findIndex((f) => f.id === folder.id);
          if (existingIdx >= 0) return prev.slice(0, existingIdx + 1);
          return [...prev, folder];
        });
      } catch (err) {
        notify(err instanceof Error ? err.message : `Failed to open folder "${folder.name}"`, 'error');
      } finally {
        setLibraryLoading(false);
      }
    },
    [activeProfile, notify]
  );

  const refreshFolders = useCallback(async () => {
    const current = folderStack[folderStack.length - 1] || { id: 'root', name: 'Music Library' };
    if (activeProfile.mode === 'demo') {
      setFolderItems(DEMO_FOLDERS[current.id] || []);
      return;
    }
    setLibraryLoading(true);
    try {
      const items = await fetchMusicFolders(
        activeProfile,
        current.id === 'root' ? undefined : current.id
      );
      setFolderItems(items);
      foldersLoadedProfileRef.current = activeProfile.id;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to refresh folders', 'error');
    } finally {
      setLibraryLoading(false);
    }
  }, [activeProfile, folderStack, notify]);

  const triggerServerPower = useCallback(
    async (action: ServerPowerAction): Promise<ServerPowerResult> => {
      const result = await triggerDaphileServerPower(activeProfile, action);
      if (result.ok) {
        const label =
          action === 'shutdown'
            ? 'Shutdown command sent to Daphile'
            : action === 'restart'
            ? 'Restart command sent to Daphile'
            : action === 'suspend'
            ? 'Suspend command sent to Daphile'
            : 'Daphile Media Server restart triggered';
        notify(result.method === 'demo' ? `Preview: ${label}` : label);
      }
      return result;
    },
    [activeProfile, notify]
  );

  // Audio Options & LMS playerprefs synchronization
  const updateAudioOptions = useCallback(
    async (patch: Partial<AudioOptionsConfig>) => {
      setAudioOptions((prev) => {
        const next = { ...prev, ...patch };
        if (patch.bitPerfectMode === true) {
          next.volumeControlMode = 'fixed_bitperfect';
          next.resamplingMode = 'off';
          next.replayGainMode = 0;
          next.transitionType = 0;
          next.transitionDuration = 0;
          next.phaseInvert = false;
          next.monoDownmix = false;
          next.channelBalance = 0;
          next.headphoneCrossfeed = 'off';
          next.eqEnabled = false;
        }
        return next;
      });

      if (patch.bitPerfectMode === true && activePlayer) {
        patchDemoPlayer({ volume: 100, muted: false });
      }

      if (activeProfile.mode !== 'demo' && activePlayer) {
        try {
          if (patch.replayGainMode !== undefined) {
            await rpcCall(activeProfile, activePlayer.playerid, [
              'playerpref',
              'replayGainMode',
              patch.replayGainMode,
            ]);
          }
          if (patch.transitionType !== undefined) {
            await rpcCall(activeProfile, activePlayer.playerid, [
              'playerpref',
              'transitionType',
              patch.transitionType,
            ]);
          }
          if (patch.transitionDuration !== undefined) {
            await rpcCall(activeProfile, activePlayer.playerid, [
              'playerpref',
              'transitionDuration',
              patch.transitionDuration,
            ]);
          }
          if (patch.bitPerfectMode === true) {
            await rpcCall(activeProfile, activePlayer.playerid, ['mixer', 'volume', 100]);
            await rpcCall(activeProfile, activePlayer.playerid, ['playerpref', 'replayGainMode', 0]);
            await rpcCall(activeProfile, activePlayer.playerid, ['playerpref', 'transitionType', 0]);
          }
          if (patch.sleepTimerMinutes !== undefined) {
            const secs = patch.sleepTimerMinutes ? patch.sleepTimerMinutes * 60 : 0;
            await rpcCall(activeProfile, activePlayer.playerid, ['sleep', secs]);
          }
        } catch {
          // LMS playerpref errors are non-fatal for local option state
        }
      }
    },
    [activePlayer, activeProfile, patchDemoPlayer]
  );

  const applyAudioPreset = useCallback(
    (preset: 'bitperfect' | 'dsd256' | 'studio192' | 'night') => {
      if (preset === 'bitperfect') {
        updateAudioOptions({
          bitPerfectMode: true,
          dsdMode: 'native',
          alsaBufferMs: 80,
          alsaPeriodCount: 4,
          gaplessPlayback: true,
        });
        notify('Applied Pure Bit-Perfect preset');
      } else if (preset === 'dsd256') {
        updateAudioOptions({
          bitPerfectMode: false,
          volumeControlMode: 'fixed_bitperfect',
          resamplingMode: 'dsd256',
          resamplerFilter: 'linear',
          resamplerSteepness: 98,
          dsdMode: 'native',
          eqEnabled: false,
          headphoneCrossfeed: 'off',
        });
        notify('Applied DSD256 Modulator Upsampling preset');
      } else if (preset === 'studio192') {
        updateAudioOptions({
          bitPerfectMode: false,
          volumeControlMode: 'fixed_bitperfect',
          resamplingMode: 'custom_192',
          resamplerFilter: 'linear',
          resamplerSteepness: 95,
          replayGainMode: 2,
          eqEnabled: false,
          headphoneCrossfeed: 'off',
        });
        notify('Applied Linear 192 kHz Studio preset');
      } else if (preset === 'night') {
        updateAudioOptions({
          bitPerfectMode: false,
          volumeControlMode: 'hardware_alsa',
          resamplingMode: 'off',
          replayGainMode: 3,
          transitionType: 1,
          transitionDuration: 4,
          headphoneCrossfeed: 'meier',
          sleepTimerMinutes: 45,
        });
        notify('Applied Late Night Headphone preset (Meier Crossfeed + 45m Sleep)');
      }
    },
    [notify, updateAudioOptions]
  );

  const triggerRescan = useCallback(
    async (scanType: 'new' | 'full' | 'playlists') => {
      setServerSummary((prev) => ({ ...prev, rescanning: true }));
      if (activeProfile.mode === 'demo') {
        notify(`Started ${scanType === 'full' ? 'full wipe & rescan' : scanType === 'playlists' ? 'playlist scan' : 'incremental rescan'}`);
        window.setTimeout(() => {
          setServerSummary((prev) => ({
            ...prev,
            rescanning: false,
            lastScanLabel: `Completed at ${new Date().toLocaleTimeString()}`,
          }));
          notify('Library rescan complete');
        }, 1800);
        return;
      }

      const cmd =
        scanType === 'full'
          ? ['wipecache']
          : scanType === 'playlists'
          ? ['rescan', 'playlists']
          : ['rescan'];
      try {
        await rpcCall(activeProfile, '', cmd);
        notify('Daphile library rescan triggered');
        window.setTimeout(() => {
          syncLiveOverviewAndLibrary(activeProfile);
        }, 2000);
      } catch (err) {
        setServerSummary((prev) => ({ ...prev, rescanning: false }));
        notify(err instanceof Error ? err.message : 'Rescan trigger failed', 'error');
      }
    },
    [activeProfile, notify, syncLiveOverviewAndLibrary]
  );

  const saveAndActivateProfile = useCallback(
    (profile: DaphileHostProfile) => {
      setProfiles((prev) => {
        const exists = prev.some((p) => p.id === profile.id);
        return exists ? prev.map((p) => (p.id === profile.id ? profile : p)) : [...prev, profile];
      });
      setActiveProfileId(profile.id);
      notify(`Switched target to ${profile.name}`);
    },
    [notify]
  );

  const deleteProfile = useCallback(
    (profileId: string) => {
      if (profileId === DEFAULT_DEMO_PROFILE.id) return;
      setProfiles((prev) => prev.filter((p) => p.id !== profileId));
      if (activeProfileId === profileId) {
        setActiveProfileId(DEFAULT_DEMO_PROFILE.id);
      }
      notify('Host profile removed');
    },
    [activeProfileId, notify]
  );

  const searchLibrary = useCallback(
    async (query: string, opts?: { artistId?: string; genreId?: string }) => {
      lastSearchQueryRef.current = query;
      if (activeProfile.mode === 'demo') return;

      const seq = ++searchSeqRef.current;
      setLibrarySearching(true);
      try {
        const trimmed = query.trim();
        const alb = await fetchLibraryAlbums(activeProfile, {
          search: trimmed || undefined,
          artistId: opts?.artistId,
          genreId: opts?.genreId,
          maxItems: 250,
        });
        if (seq !== searchSeqRef.current) return;
        setAlbums(alb);

        const trkRes = await fetchLibraryTracks(activeProfile, {
          search: trimmed || undefined,
          start: 0,
          limit: 150,
        });
        if (seq !== searchSeqRef.current) return;
        setTracks(trkRes.items);
        setTotalTracksCount(trkRes.totalCount);

        if (!opts?.artistId && !opts?.genreId) {
          const art = await fetchLibraryArtists(activeProfile, {
            search: trimmed,
            maxItems: 250,
          }).catch(() => null);
          if (seq !== searchSeqRef.current) return;
          if (art) setArtists(art);
        }

        void enrichAlbumsWithTrackSpecs(activeProfile, alb, trkRes.items).then((enrichedAlbums) => {
          if (seq === searchSeqRef.current) {
            setAlbums(enrichedAlbums);
          }
        });
      } catch (err) {
        if (seq === searchSeqRef.current) {
          notify(err instanceof Error ? err.message : 'Library search failed', 'error');
        }
      } finally {
        if (seq === searchSeqRef.current) {
          setLibrarySearching(false);
        }
      }
    },
    [activeProfile, notify]
  );

  const loadMoreTracks = useCallback(async () => {
    if (activeProfile.mode === 'demo' || librarySearching) return;
    setLibrarySearching(true);
    try {
      const res = await fetchLibraryTracks(activeProfile, {
        search: lastSearchQueryRef.current.trim() || undefined,
        start: tracks.length,
        limit: 250,
      });
      setTracks((prev) => [...prev, ...res.items]);
      setTotalTracksCount(res.totalCount);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load additional tracks', 'error');
    } finally {
      setLibrarySearching(false);
    }
  }, [activeProfile, librarySearching, notify, tracks.length]);

  const addCustomFavorite = useCallback(
    (stream: Omit<FavoriteStream, 'id'>) => {
      const cleanUrl = stream.url.trim();
      setDeletedFavoriteKeys((prev) => prev.filter((k) => k !== cleanUrl));
      setFavorites((prev) => {
        const existing = prev.find((f) => f.url.trim() === cleanUrl);
        if (existing) {
          return prev.map((f) => (f.id === existing.id ? { ...f, isFavorite: true } : f));
        }
        const next: FavoriteStream = {
          ...stream,
          url: cleanUrl,
          id: `fav-${Date.now()}`,
          isFavorite: stream.isFavorite ?? true,
        };
        return [next, ...prev];
      });
      void syncLmsFavoriteAdd(activeProfile, stream.name, cleanUrl);
      notify(`Saved "${stream.name}" to Radio Favorites`);
    },
    [activeProfile, notify]
  );

  const toggleRadioFavorite = useCallback(
    (id: string) => {
      const target = favorites.find((f) => f.id === id);
      if (!target) return;
      const currentFav = target.isFavorite ?? !target.isBuiltIn;
      const nextFav = !currentFav;
      setFavorites((prev) =>
        prev.map((f) => (f.id === id ? { ...f, isFavorite: nextFav } : f))
      );
      if (nextFav) {
        void syncLmsFavoriteAdd(activeProfile, target.name, target.url);
      }
      notify(
        nextFav
          ? `Added "${target.name}" to Radio Favorites`
          : `Removed "${target.name}" from Radio Favorites`
      );
    },
    [activeProfile, favorites, notify]
  );

  const mediaFavoriteIds = useMemo(
    () => new Set(mediaFavorites.map((m) => m.id)),
    [mediaFavorites]
  );

  const isMediaFavorited = useCallback(
    (kind: MediaFavoriteKind, targetId: string) => mediaFavoriteIds.has(`${kind}:${targetId}`),
    [mediaFavoriteIds]
  );

  const toggleMediaFavorite = useCallback(
    (item: Omit<FavoriteMediaItem, 'id' | 'addedAt'>) => {
      const compositeId = `${item.kind}:${item.targetId}`;
      const exists = mediaFavoriteIds.has(compositeId);
      if (exists) {
        setMediaFavorites((prev) => prev.filter((m) => m.id !== compositeId));
        notify(`Removed "${item.title}" from Favorites`);
      } else {
        const created: FavoriteMediaItem = {
          ...item,
          id: compositeId,
          addedAt: Date.now(),
        };
        setMediaFavorites((prev) => [created, ...prev]);
        if (item.url) {
          void syncLmsFavoriteAdd(activeProfile, item.title, item.url);
        }
        notify(`Added "${item.title}" to Favorites`);
      }
    },
    [activeProfile, mediaFavoriteIds, notify]
  );

  const removeMediaFavorite = useCallback(
    (id: string) => {
      const target = mediaFavorites.find((m) => m.id === id);
      setMediaFavorites((prev) => prev.filter((m) => m.id !== id));
      notify(target ? `Removed "${target.title}" from Favorites` : 'Removed from Favorites');
    },
    [mediaFavorites, notify]
  );

  const playMediaFavorite = useCallback(
    async (item: FavoriteMediaItem, mode: 'load' | 'add' | 'insert') => {
      if (item.kind === 'album' && item.album) {
        await playAlbum(item.album, mode);
      } else if (item.kind === 'track' && item.track) {
        await playTrackItem(item.track, mode);
      } else if (item.kind === 'folder' && item.folder) {
        await playFolderItem(item.folder, mode);
      } else if (item.kind === 'playlist' && item.playlist) {
        await playPlaylist(item.playlist, mode);
      } else if (item.url) {
        await playStreamUrl(item.url, item.title);
      }
    },
    [playAlbum, playFolderItem, playPlaylist, playStreamUrl, playTrackItem]
  );

  const deleteCustomFavorite = useCallback(
    (id: string) => {
      const target = favorites.find((f) => f.id === id);
      setDeletedFavoriteKeys((prev) => {
        const next = new Set(prev);
        next.add(id);
        if (target?.url) next.add(target.url.trim());
        return Array.from(next);
      });
      setFavorites((prev) => prev.filter((f) => f.id !== id));
      notify(target ? `Removed "${target.name}" from favorites` : 'Removed stream from favorites');
    },
    [favorites, notify]
  );

  const updateCustomFavorite = useCallback(
    (arg1: string | FavoriteStream, arg2?: Partial<FavoriteStream>) => {
      if (typeof arg1 === 'object' && arg1 !== null && 'id' in arg1) {
        const stream: FavoriteStream = { ...arg1, url: arg1.url.trim() };
        setDeletedFavoriteKeys((prev) => prev.filter((k) => k !== stream.id && k !== stream.url));
        setFavorites((prev) =>
          prev.map((f) => (f.id === stream.id ? stream : f))
        );
        notify(`Updated "${stream.name}"`);
      } else if (typeof arg1 === 'string' && arg2) {
        const id = arg1;
        const patch = arg2;
        setFavorites((prev) =>
          prev.map((f) => (f.id === id ? { ...f, ...patch } : f))
        );
        notify('Updated radio stream');
      }
    },
    [notify]
  );

  const refreshPlugins = useCallback(async () => {
    if (activeProfile.mode === 'demo') {
      setPlugins(DEMO_PLUGINS);
      return DEMO_PLUGINS;
    }
    setPluginsLoading(true);
    try {
      const list = await fetchInstalledPlugins(activeProfile, activePlayerId || '');
      setPlugins(list);
      pluginsLoadedProfileRef.current = activeProfile.id;
      return list;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load installed plugins', 'error');
      return [];
    } finally {
      setPluginsLoading(false);
    }
  }, [activePlayerId, activeProfile, notify]);

  const ensurePluginsLoaded = useCallback(async () => {
    if (activeProfile.mode === 'demo') return;
    if (pluginsLoadedProfileRef.current === activeProfile.id) return;
    await refreshPlugins();
  }, [activeProfile.id, activeProfile.mode, refreshPlugins]);

  const browsePluginItems = useCallback(
    async (
      plugin: LmsPluginApp,
      opts?: {
        itemId?: string;
        search?: string;
        cmd?: string[];
        params?: Record<string, string | number>;
      }
    ): Promise<{ items: LmsPluginItem[]; title?: string }> => {
      if (activeProfile.mode === 'demo') {
        const base = DEMO_PLUGIN_ITEMS[plugin.id] || [];
        if (opts?.search?.trim()) {
          const q = opts.search.trim().toLowerCase();
          const matched = base.filter(
            (it) =>
              it.type !== 'search' &&
              (it.name.toLowerCase().includes(q) ||
                (it.subtitle && it.subtitle.toLowerCase().includes(q)))
          );
          if (matched.length > 0) {
            return { items: matched, title: `Search: ${opts.search.trim()}` };
          }
          return {
            items: [
              {
                id: `demo-search-${plugin.id}-1`,
                name: `${opts.search.trim()} — Live Session (${plugin.name})`,
                type: 'audio',
                hasItems: false,
                isAudio: true,
                subtitle: `${plugin.name} · Preview Result`,
                url: `${plugin.cmd}://search-1`,
              },
              {
                id: `demo-search-${plugin.id}-2`,
                name: `${opts.search.trim()} — Studio Mix`,
                type: 'audio',
                hasItems: false,
                isAudio: true,
                subtitle: `${plugin.name} · Preview Result`,
                url: `${plugin.cmd}://search-2`,
              },
            ],
            title: `Search: ${opts.search.trim()}`,
          };
        }
        if (opts?.itemId) {
          return {
            items: [
              {
                id: `${opts.itemId}-trk-1`,
                name: `01 · Featured Track (${plugin.name})`,
                type: 'audio',
                hasItems: false,
                isAudio: true,
                subtitle: `${plugin.name} · Preview Stream`,
                url: `${plugin.cmd}://${opts.itemId}-1`,
              },
              {
                id: `${opts.itemId}-trk-2`,
                name: `02 · Reference Master (${plugin.name})`,
                type: 'audio',
                hasItems: false,
                isAudio: true,
                subtitle: `${plugin.name} · Lossless / High Bitrate`,
                url: `${plugin.cmd}://${opts.itemId}-2`,
              },
            ],
          };
        }
        return { items: base, title: plugin.name };
      }

      return fetchPluginItems(activeProfile, activePlayerId || '', plugin, opts);
    },
    [activePlayerId, activeProfile]
  );

  const playPluginMedia = useCallback(
    async (plugin: LmsPluginApp, item: LmsPluginItem, mode: 'load' | 'add' | 'insert') => {
      const player = requireActivePlayer();
      if (!player) return;

      if (activeProfile.mode === 'demo') {
        const pluginTrack: AudioTrack = {
          id: `plugin-${plugin.id}-${item.id}`,
          title: item.name,
          artist: plugin.name,
          album: item.subtitle || `${plugin.name} Plugin Stream`,
          duration: 240,
          bitrate: plugin.id === 'tidal' || plugin.id === 'qobuz' ? '2,116 kbps' : '320 kbps',
          samplerate: plugin.id === 'tidal' || plugin.id === 'qobuz' ? 96000 : 44100,
          samplesize: plugin.id === 'tidal' || plugin.id === 'qobuz' ? 24 : 16,
          format: plugin.id === 'tidal' || plugin.id === 'qobuz' ? 'FLAC' : plugin.name.toUpperCase(),
          channels: 2,
          artworkUrl: item.iconUrl || DEMO_ALBUMS[0].artworkUrl,
          url: item.url,
          isHiRes: plugin.id === 'tidal' || plugin.id === 'qobuz',
        };
        setDemoQueues((prev) => {
          const cur = prev[player.playerid] || [];
          if (mode === 'load') return { ...prev, [player.playerid]: [pluginTrack] };
          if (mode === 'insert') {
            const copy = [...cur];
            copy.splice(player.playlistCurIndex + 1, 0, pluginTrack);
            return { ...prev, [player.playerid]: copy };
          }
          return { ...prev, [player.playerid]: [...cur, pluginTrack] };
        });
        if (mode === 'load') {
          patchDemoPlayer({
            playlistCurIndex: 0,
            time: 0,
            duration: pluginTrack.duration,
            mode: 'play',
            isplaying: true,
            power: true,
          });
        }
        notify(
          mode === 'load'
            ? `Playing "${item.name}" via ${plugin.name}`
            : mode === 'insert'
            ? `Queued "${item.name}" next`
            : `Appended "${item.name}" to queue`
        );
        return;
      }

      try {
        await playLmsPluginItem(activeProfile, player.playerid, plugin.cmd, item, mode, player.power);
        notify(
          mode === 'load'
            ? `Playing "${item.name}" via ${plugin.name}`
            : mode === 'insert'
            ? `Queued "${item.name}" next`
            : `Appended "${item.name}" to queue`
        );
        await refreshActivePlayerStatus(player.playerid);
      } catch (err) {
        notify(err instanceof Error ? err.message : `Could not play "${item.name}"`, 'error');
      }
    },
    [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]
  );

  return {
    profiles,
    activeProfile,
    setActiveProfileId,
    saveAndActivateProfile,
    deleteProfile,
    connectionError,
    isConnecting,
    refreshServer: () => syncLiveOverviewAndLibrary(activeProfile),
    serverSummary,
    players,
    activePlayer,
    activePlayerId,
    setActivePlayerId,
    queue,
    currentTrack,
    albums,
    tracks,
    totalTracksCount,
    artists,
    genres,
    playlists,
    customPlaylists,
    mediaFavorites,
    favorites,
    folderItems,
    folderStack,
    plugins,
    pluginsLoading,
    libraryLoading,
    librarySearching,
    audioOptions,
    toastMessage,
    toastType,
    notify,
    getArtworkFor,
    togglePlayPause,
    stopPlayback,
    nextTrack,
    prevTrack,
    seekTo,
    jumpToQueueIndex,
    setVolume,
    toggleMute,
    cycleRepeat,
    cycleShuffle,
    togglePlayerPower,
    syncPlayerTo,
    removeQueueItem,
    moveQueueItem,
    clearQueue,
    loadAlbumTracks,
    playAlbum,
    playTrackItem,
    playFolderItem,
    playPlaylist,
    loadLmsPlaylistTracks,
    audioTrackToCustomTrack,
    saveQueueAsPlaylist,
    createCustomPlaylist,
    importPlaylistContent,
    renameCustomPlaylist,
    deleteCustomPlaylist,
    addTracksToCustomPlaylist,
    addAlbumToCustomPlaylist,
    addFolderItemToCustomPlaylist,
    moveTrackInCustomPlaylist,
    removeTrackFromCustomPlaylist,
    appendCurrentQueueToCustomPlaylist,
    playCustomPlaylist,
    importLmsPlaylistToCustom,
    deleteLmsServerPlaylist,
    renameLmsServerPlaylist,
    playStreamUrl,
    openFolder,
    searchLibrary,
    loadMoreTracks,
    updateAudioOptions,
    applyAudioPreset,
    triggerRescan,
    triggerServerPower,
    addCustomFavorite,
    toggleRadioFavorite,
    deleteCustomFavorite,
    updateCustomFavorite,
    isMediaFavorited,
    toggleMediaFavorite,
    removeMediaFavorite,
    playMediaFavorite,
    ensureLibraryLoaded,
    ensureFoldersLoaded,
    refreshFolders,
    ensurePluginsLoaded,
    refreshPlugins,
    browsePluginItems,
    playPluginMedia,
  };
}
