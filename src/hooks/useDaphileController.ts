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
  fetchAlbumTracks,
  fetchFavorites,
  fetchInstalledPlugins,
  fetchLibraryAlbums,
  fetchLibraryArtists,
  fetchLibraryGenres,
  fetchLibraryPlaylists,
  fetchLibraryTracks,
  fetchMusicFolders,
  fetchPlayerStatus,
  fetchPluginItems,
  fetchServerOverview,
  playLmsAlbum,
  playLmsFolderItem,
  playLmsPlaylist,
  playLmsPluginItem,
  playLmsTrack,
  resolveArtworkUrl,
  rpcCall,
  triggerDaphileServerPower,
} from '../services/daphileClient';
import {
  buildOnlineArtworkKey,
  getCachedOnlineArtwork,
  lookupOnlineArtwork,
} from '../services/artworkLookup';
import type {
  AlbumItem,
  ArtistItem,
  ArtworkTarget,
  AudioOptionsConfig,
  AudioTrack,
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

import { isLmsSkinHosted } from '../utils/lanBridge';

const STORAGE_PROFILES_KEY = 'philedeck_saved_profiles_v1';
const STORAGE_ACTIVE_PROFILE_KEY = 'philedeck_active_profile_id_v1';
const STORAGE_OPTIONS_KEY = 'philedeck_audio_options_v1';
const LMS_SAME_ORIGIN_ID = 'lms-same-origin';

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
  const [favorites, setFavorites] = useState<FavoriteStream[]>(DEMO_FAVORITE_STREAMS);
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

  const activePlayer = useMemo(
    () => players.find((p) => p.playerid === activePlayerId) || players[0],
    [players, activePlayerId]
  );

  const queue = useMemo(() => {
    if (activeProfile.mode === 'demo') {
      return demoQueues[activePlayer?.playerid || ''] || [];
    }
    return liveQueue;
  }, [activeProfile.mode, demoQueues, activePlayer?.playerid, liveQueue]);

  const [onlineArtworkMap, setOnlineArtworkMap] = useState<Record<string, string>>({});
  const attemptedArtworkKeysRef = useRef<Set<string>>(new Set());

  const currentTrack = useMemo(() => {
    if (!activePlayer || queue.length === 0) return null;
    const idx = Math.min(Math.max(activePlayer.playlistCurIndex, 0), queue.length - 1);
    return queue[idx] || null;
  }, [activePlayer, queue]);

  useEffect(() => {
    if (activeProfile.mode === 'demo' || queue.length === 0) return;
    const curIdx = activePlayer
      ? Math.min(Math.max(activePlayer.playlistCurIndex, 0), queue.length - 1)
      : 0;
    const candidates = [queue[curIdx], queue[curIdx + 1], queue[curIdx + 2]].filter(
      (t): t is AudioTrack => Boolean(t)
    );

    let cancelled = false;
    for (const track of candidates) {
      if (resolveArtworkUrl(activeProfile, track)) continue;
      const key = buildOnlineArtworkKey(track);
      if (!key || onlineArtworkMap[key]) continue;

      const cached = getCachedOnlineArtwork(track);
      if (cached) {
        setOnlineArtworkMap((prev) => (prev[key] ? prev : { ...prev, [key]: cached }));
        continue;
      }

      if (attemptedArtworkKeysRef.current.has(key)) continue;
      attemptedArtworkKeysRef.current.add(key);

      lookupOnlineArtwork(track).then((foundUrl) => {
        if (!cancelled && foundUrl) {
          setOnlineArtworkMap((prev) => (prev[key] ? prev : { ...prev, [key]: foundUrl }));
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [activeProfile, activePlayer, onlineArtworkMap, queue]);

  const getArtworkFor = useCallback(
    (item?: ArtworkTarget) => {
      const lmsArt = resolveArtworkUrl(activeProfile, item);
      if (lmsArt) return lmsArt;
      const key = buildOnlineArtworkKey(item);
      if (!key) return undefined;
      return onlineArtworkMap[key] || getCachedOnlineArtwork(item);
    },
    [activeProfile, onlineArtworkMap]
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
      setFavorites(DEMO_FAVORITE_STREAMS);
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

      const favs = await fetchFavorites(profile).catch(() => [] as FavoriteStream[]);
      setFavorites(favs.length > 0 ? favs : DEMO_FAVORITE_STREAMS);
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
      const [alb, trkRes] = await Promise.all([
        fetchLibraryAlbums(activeProfile, { maxItems: 250 }),
        fetchLibraryTracks(activeProfile, { start: 0, limit: 200 }),
      ]);
      if (libraryLoadingProfileRef.current !== targetId) return;
      setAlbums(alb);
      setTracks(trkRes.items);
      setTotalTracksCount(trkRes.totalCount);

      const [art, gen] = await Promise.all([
        fetchLibraryArtists(activeProfile, { maxItems: 250 }),
        fetchLibraryGenres(activeProfile, 250),
      ]);
      if (libraryLoadingProfileRef.current !== targetId) return;
      setArtists(art);
      setGenres(gen);

      const [pls, flds] = await Promise.all([
        fetchLibraryPlaylists(activeProfile, 250),
        fetchMusicFolders(activeProfile),
      ]);
      if (libraryLoadingProfileRef.current !== targetId) return;
      setPlaylists(pls);
      setFolderItems(flds);
      setFolderStack([{ id: 'root', name: 'Music Library' }]);
      libraryLoadedProfileRef.current = targetId;
      foldersLoadedProfileRef.current = targetId;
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
      foldersLoadingProfileRef.current === targetId ||
      libraryLoadedProfileRef.current === targetId ||
      libraryLoadingProfileRef.current === targetId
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
    async (playlist: PlaylistItem) => {
      const player = requireActivePlayer();
      if (!player) return;
      if (activeProfile.mode === 'demo') {
        const subset =
          playlist.id === 'pl-1'
            ? [DEMO_TRACKS[0], DEMO_TRACKS[4], DEMO_TRACKS[12]]
            : playlist.id === 'pl-2'
            ? DEMO_TRACKS.slice(4, 8)
            : DEMO_TRACKS.filter((t) => (t.dynamicRange ?? 0) >= 14);
        setDemoQueues((prev) => ({ ...prev, [player.playerid]: subset }));
        if (subset[0]) {
          patchDemoPlayer({
            playlistCurIndex: 0,
            time: 0,
            duration: subset[0].duration,
            mode: 'play',
            isplaying: true,
            power: true,
          });
        }
        notify(`Loaded playlist "${playlist.name}"`);
        return;
      }
      try {
        await playLmsPlaylist(activeProfile, player.playerid, playlist, player.power);
        notify(`Loaded playlist "${playlist.name}"`);
        await refreshActivePlayerStatus(player.playerid);
      } catch (err) {
        notify(err instanceof Error ? err.message : `Could not load playlist "${playlist.name}"`, 'error');
      }
    },
    [activeProfile, notify, patchDemoPlayer, refreshActivePlayerStatus, requireActivePlayer]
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
        const [alb, trkRes, art] = await Promise.all([
          fetchLibraryAlbums(activeProfile, {
            search: trimmed || undefined,
            artistId: opts?.artistId,
            genreId: opts?.genreId,
            maxItems: 300,
          }),
          fetchLibraryTracks(activeProfile, { search: trimmed || undefined, start: 0, limit: 250 }),
          opts?.artistId || opts?.genreId
            ? Promise.resolve<ArtistItem[] | null>(null)
            : fetchLibraryArtists(activeProfile, { search: trimmed, maxItems: 300 }),
        ]);
        if (seq !== searchSeqRef.current) return;
        setAlbums(alb);
        setTracks(trkRes.items);
        setTotalTracksCount(trkRes.totalCount);
        if (art) setArtists(art);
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
      const next: FavoriteStream = { ...stream, id: `fav-${Date.now()}` };
      setFavorites((prev) => [next, ...prev]);
      notify(`Saved "${stream.name}" to Streams`);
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
    playStreamUrl,
    openFolder,
    searchLibrary,
    loadMoreTracks,
    updateAudioOptions,
    applyAudioPreset,
    triggerRescan,
    triggerServerPower,
    addCustomFavorite,
    ensureLibraryLoaded,
    ensureFoldersLoaded,
    refreshFolders,
    ensurePluginsLoaded,
    refreshPlugins,
    browsePluginItems,
    playPluginMedia,
  };
}
