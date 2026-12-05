export type AppView = 'deck' | 'library' | 'folders' | 'audio' | 'radio' | 'tunein' | 'plugins' | 'system';

export type ServerPowerAction = 'shutdown' | 'restart' | 'suspend' | 'restart_lms';

export interface ServerPowerResult {
  ok: boolean;
  method?: 'demo' | 'srvrpowerctrl' | 'lms';
  needsDaphileUi?: boolean;
  daphileWebUrl?: string;
  error?: string;
}

export type ConnectionMode = 'demo' | 'proxy' | 'bridge' | 'direct';

export type RepeatMode = 0 | 1 | 2; // 0 = off, 1 = track, 2 = all
export type ShuffleMode = 0 | 1 | 2; // 0 = off, 1 = tracks, 2 = albums

export interface DaphileHostProfile {
  id: string;
  name: string;
  hostUrl: string;
  mode: ConnectionMode;
  bridgeUrl?: string;
  username?: string;
  password?: string;
  pollIntervalMs: number;
}

export interface DaphilePlayer {
  playerid: string;
  name: string;
  model: string;
  ip: string;
  power: boolean;
  connected: boolean;
  isplaying: boolean;
  mode: 'play' | 'pause' | 'stop';
  volume: number;
  muted: boolean;
  repeat: RepeatMode;
  shuffle: ShuffleMode;
  time: number;
  duration: number;
  playlistCurIndex: number;
  playlistTracks: number;
  syncMaster?: string;
  syncSlaves: string[];
  dacLabel: string;
}

export interface AudioTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumId?: string;
  artistId?: string;
  genre?: string;
  year?: string;
  tracknum?: number;
  duration: number;
  bitrate: string;
  samplerate: number; // Hz e.g. 192000 or 5644800
  samplesize: number; // bits e.g. 24 or 1 for DSD
  format: string; // e.g. 'FLAC', 'DSF', 'WAV', 'ALAC'
  channels?: number;
  dynamicRange?: number; // DR value e.g. 13
  replayGainDb?: number;
  coverId?: string;
  artworkUrl?: string;
  hasCoverArt?: boolean;
  url?: string;
  sourceLabel?: string;
  isHiRes?: boolean;
}

export interface AlbumItem {
  id: string;
  title: string;
  artist: string;
  year: string;
  genre: string;
  trackCount: number;
  formatSummary: string;
  bitrateSummary?: string;
  samplerate: number;
  samplesize: number;
  artworkUrl?: string;
  coverId?: string;
  hasCoverArt?: boolean;
  sourceLabel?: string;
  isHiRes: boolean;
}

export interface ArtworkTarget {
  id?: string;
  coverId?: string;
  artworkUrl?: string;
  hasCoverArt?: boolean;
  title?: string;
  artist?: string;
  album?: string;
}

export interface ArtistItem {
  id: string;
  name: string;
  albumCount?: number;
}

export interface GenreItem {
  id: string;
  name: string;
}

export interface PlaylistItem {
  id: string;
  name: string;
  url?: string;
  trackCount?: number;
  source?: 'lms' | 'queue' | 'manual' | 'cue' | 'm3u';
}

export interface FolderItem {
  id: string;
  name: string;
  type: 'folder' | 'track' | 'playlist' | 'unknown';
  url?: string;
  formatBadge?: string;
  shareName?: string;
}

declare const __APP_VERSION__: string | undefined;

export const APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.4.2';

export interface FavoriteStream {
  id: string;
  name: string;
  url: string;
  formatLabel: string;
  genre: string;
  description: string;
  iconUrl?: string;
  isBuiltIn?: boolean;
  isFavorite?: boolean;
}

export type MediaFavoriteKind = 'album' | 'track' | 'folder' | 'playlist';

export interface FavoriteMediaItem {
  id: string;
  kind: MediaFavoriteKind;
  targetId: string;
  title: string;
  subtitle: string;
  spec?: string;
  year?: string;
  genre?: string;
  url?: string;
  artworkUrl?: string;
  coverId?: string;
  hasCoverArt?: boolean;
  album?: AlbumItem;
  track?: AudioTrack;
  folder?: FolderItem;
  playlist?: PlaylistItem;
  addedAt: number;
}

export interface CustomPlaylistTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  format?: string;
  samplerate?: number;
  samplesize?: number;
  bitrate?: string;
  year?: string;
  genre?: string;
  url?: string;
  trackId?: string;
  artworkUrl?: string;
  coverId?: string;
  hasCoverArt?: boolean;
  cueFile?: string;
  cueStartSec?: number;
  cueEndSec?: number;
  cueIndex?: number;
}

export interface CustomPlaylist {
  id: string;
  name: string;
  source: 'queue' | 'manual' | 'cue' | 'm3u';
  createdAt: number;
  updatedAt: number;
  cueAlbum?: string;
  cuePerformer?: string;
  cueGenre?: string;
  cueYear?: string;
  cueRawFileName?: string;
  tracks: CustomPlaylistTrack[];
}

export interface EqBand {
  freq: string;
  gain: number; // -12 to +12 dB
}

export type DsdMode = 'native' | 'dop' | 'pcm';
export type VolumeControlMode = 'fixed_bitperfect' | 'hardware_alsa' | 'software_lms';
export type ResamplingMode = 'off' | 'sync_max' | '2x' | 'custom_192' | 'custom_384' | 'dsd256';
export type ResamplerFilter = 'linear' | 'intermediate' | 'minimum';
export type CrossfeedMode = 'off' | 'meier' | 'cmoy' | 'natural';

export interface AudioOptionsConfig {
  bitPerfectMode: boolean;
  dacOutputDevice: string;
  alsaBufferMs: number;
  alsaPeriodCount: number;
  dsdMode: DsdMode;
  volumeControlMode: VolumeControlMode;
  resamplingMode: ResamplingMode;
  resamplerFilter: ResamplerFilter;
  resamplerSteepness: number;
  replayGainMode: 0 | 1 | 2 | 3; // 0=Off, 1=Track, 2=Album, 3=Smart
  transitionType: 0 | 1 | 2 | 3 | 4; // 0=None, 1=Crossfade, 2=FadeIn, 3=FadeOut, 4=InOut
  transitionDuration: number;
  gaplessPlayback: boolean;
  phaseInvert: boolean;
  monoDownmix: boolean;
  channelBalance: number; // -100..100
  headphoneCrossfeed: CrossfeedMode;
  eqEnabled: boolean;
  eqBands: EqBand[];
  sleepTimerMinutes: number | null;
}

export interface ServerSummary {
  version: string;
  totalAlbums: number;
  totalArtists: number;
  totalSongs: number;
  totalGenres: number;
  lastScanLabel: string;
  rescanning: boolean;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs?: number;
  resolvedUrl?: string;
  resolvedBridgeUrl?: string;
  version?: string;
  playerCount?: number;
  error?: string;
}

export interface LmsPluginApp {
  id: string;
  cmd: string;
  name: string;
  iconUrl?: string;
  description?: string;
  baseParams?: string[];
}

export interface LmsPluginItem {
  id: string;
  name: string;
  type: 'folder' | 'audio' | 'search' | 'playlist' | 'text';
  hasItems: boolean;
  isAudio: boolean;
  url?: string;
  iconUrl?: string;
  subtitle?: string;
  cmd?: string[];
  params?: Record<string, string | number>;
  playCmd?: string[];
  playParams?: Record<string, string | number>;
}

