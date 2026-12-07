import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  ChevronRight,
  Copy,
  Disc3,
  Download,
  FileText,
  Folder,
  FolderPlus,
  Heart,
  LayoutGrid,
  List,
  ListMusic,
  ListPlus,
  Loader2,
  Music,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { DEMO_TRACKS } from '../data/referenceRig';
import type {
  AlbumItem,
  ArtistItem,
  ArtworkTarget,
  AudioTrack,
  CustomPlaylist,
  FavoriteMediaItem,
  FolderItem,
  GenreItem,
  MediaFavoriteKind,
  PlaylistItem,
} from '../types/daphile';
import { exportPlaylistAsCue, exportPlaylistAsM3U } from '../utils/cueParser';
import { formatSampleRate, formatTime } from '../utils/formatters';
import { AlbumCover } from './AlbumCover';

type LibraryTab =
  | 'albums'
  | 'artists'
  | 'tracks'
  | 'folders'
  | 'genres'
  | 'playlists'
  | 'favorites';

interface LibraryViewProps {
  isDemo: boolean;
  albums: AlbumItem[];
  tracks: AudioTrack[];
  totalTracksCount: number;
  artists: ArtistItem[];
  genres: GenreItem[];
  playlists: PlaylistItem[];
  customPlaylists: CustomPlaylist[];
  mediaFavorites: FavoriteMediaItem[];
  queueLength: number;
  folderItems: FolderItem[];
  folderStack: { id: string; name: string }[];
  loading: boolean;
  searching: boolean;
  getArtworkFor: (item?: ArtworkTarget) => string | undefined;
  isMediaFavorited: (kind: MediaFavoriteKind, targetId: string) => boolean;
  onToggleAlbumFavorite: (album: AlbumItem) => void;
  onToggleTrackFavorite: (track: AudioTrack) => void;
  onToggleFolderFavorite: (item: FolderItem) => void;
  onTogglePlaylistFavorite: (playlist: PlaylistItem) => void;
  onRemoveMediaFavorite: (id: string) => void;
  onPlayMediaFavorite: (item: FavoriteMediaItem, mode: 'load' | 'add' | 'insert') => void;
  onRequestAddAlbumToPlaylist: (album: AlbumItem) => void;
  onRequestAddTrackToPlaylist: (track: AudioTrack) => void;
  onRequestAddFolderToPlaylist: (item: FolderItem) => void;
  onLoadAlbumTracks: (albumId: string) => Promise<AudioTrack[]>;
  onLoadLmsPlaylistTracks: (playlistId: string) => Promise<AudioTrack[]>;
  onPlayAlbum: (album: AlbumItem, mode: 'load' | 'add' | 'insert') => void;
  onPlayTrack: (track: AudioTrack, mode: 'load' | 'add' | 'insert') => void;
  onPlayFolderItem: (item: FolderItem, mode: 'load' | 'add' | 'insert') => void;
  onPlayPlaylist: (playlist: PlaylistItem, mode?: 'load' | 'add' | 'insert') => void;
  onPlayCustomPlaylist: (playlist: CustomPlaylist, mode: 'load' | 'add' | 'insert') => void;
  onSaveQueueAsPlaylist: (name: string) => Promise<CustomPlaylist | null>;
  onCreateCustomPlaylist: (name: string) => CustomPlaylist | null;
  onImportPlaylistContent: (fileName: string, content: string) => CustomPlaylist | null;
  onRenameCustomPlaylist: (playlistId: string, newName: string) => void;
  onDeleteCustomPlaylist: (playlistId: string) => void;
  onMoveTrackInCustomPlaylist: (playlistId: string, fromIdx: number, toIdx: number) => void;
  onRemoveTrackFromCustomPlaylist: (playlistId: string, trackIdx: number) => void;
  onAppendQueueToCustomPlaylist: (playlistId: string) => void;
  onCloneLmsPlaylist: (playlist: PlaylistItem) => Promise<CustomPlaylist | null>;
  onDeleteLmsPlaylist: (playlist: PlaylistItem) => Promise<void>;
  onRenameLmsPlaylist: (playlist: PlaylistItem, newName: string) => Promise<void>;
  onOpenFolder: (folder: { id: string; name: string }) => void;
  onEnsureFoldersLoaded?: () => void;
  onSearchLibrary: (query: string, opts?: { artistId?: string; genreId?: string }) => void;
  onLoadMoreTracks: () => void;
}

function downloadTextFile(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getSourceToneClass(sourceLabel?: string): string {
  const s = (sourceLabel || '').toLowerCase();
  if (s.includes('tidal')) return 'text-sky-600 dark:text-sky-400';
  if (s.includes('qobuz')) return 'text-indigo-600 dark:text-indigo-400';
  if (s.includes('youtube')) return 'text-red-600 dark:text-red-400';
  if (s.includes('spotify')) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-amber-600 dark:text-amber-400';
}

export function LibraryView({
  isDemo,
  albums,
  tracks,
  totalTracksCount,
  artists,
  genres,
  playlists,
  customPlaylists,
  mediaFavorites,
  queueLength,
  folderItems,
  folderStack,
  loading,
  searching,
  getArtworkFor,
  isMediaFavorited,
  onToggleAlbumFavorite,
  onToggleTrackFavorite,
  onToggleFolderFavorite,
  onTogglePlaylistFavorite,
  onRemoveMediaFavorite,
  onPlayMediaFavorite,
  onRequestAddAlbumToPlaylist,
  onRequestAddTrackToPlaylist,
  onRequestAddFolderToPlaylist,
  onLoadAlbumTracks,
  onLoadLmsPlaylistTracks,
  onPlayAlbum,
  onPlayTrack,
  onPlayFolderItem,
  onPlayPlaylist,
  onPlayCustomPlaylist,
  onSaveQueueAsPlaylist,
  onCreateCustomPlaylist,
  onImportPlaylistContent,
  onRenameCustomPlaylist,
  onDeleteCustomPlaylist,
  onMoveTrackInCustomPlaylist,
  onRemoveTrackFromCustomPlaylist,
  onAppendQueueToCustomPlaylist,
  onCloneLmsPlaylist,
  onDeleteLmsPlaylist,
  onRenameLmsPlaylist,
  onOpenFolder,
  onEnsureFoldersLoaded,
  onSearchLibrary,
  onLoadMoreTracks,
}: LibraryViewProps) {
  const [tab, setTab] = useState<LibraryTab>('albums');
  const [search, setSearch] = useState('');
  const [hiResOnly, setHiResOnly] = useState(false);
  const [density, setDensity] = useState<'grid' | 'table'>('grid');
  const [selectedArtist, setSelectedArtist] = useState<{ id: string; name: string } | null>(null);
  const [selectedGenre, setSelectedGenre] = useState<{ id: string; name: string } | null>(null);
  const [favFilter, setFavFilter] = useState<'all' | MediaFavoriteKind>('all');

  const [inspectedAlbum, setInspectedAlbum] = useState<AlbumItem | null>(null);
  const [inspectedTracks, setInspectedTracks] = useState<AudioTrack[]>([]);
  const [loadingTracks, setLoadingTracks] = useState(false);

  // Playlist Inspector & Creation / Import states
  const [inspectedCustomPlaylistId, setInspectedCustomPlaylistId] = useState<string | null>(null);
  const [inspectedLmsPlaylist, setInspectedLmsPlaylist] = useState<PlaylistItem | null>(null);
  const [inspectedLmsTracks, setInspectedLmsTracks] = useState<AudioTrack[]>([]);
  const [loadingLmsTracks, setLoadingLmsTracks] = useState(false);
  const [newPlaylistOpen, setNewPlaylistOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [saveQueueOpen, setSaveQueueOpen] = useState(false);
  const [saveQueueName, setSaveQueueName] = useState('');
  const [pasteCueOpen, setPasteCueOpen] = useState(false);
  const [pasteCueName, setPasteCueName] = useState('Imported.cue');
  const [pasteCueText, setPasteCueText] = useState('');
  const [renameDraft, setRenameDraft] = useState('');
  const cueFileInputRef = useRef<HTMLInputElement>(null);

  const inspectedCustomPlaylist = useMemo(
    () => customPlaylists.find((p) => p.id === inspectedCustomPlaylistId) || null,
    [customPlaylists, inspectedCustomPlaylistId]
  );

  useEffect(() => {
    if (inspectedCustomPlaylist) {
      setRenameDraft(inspectedCustomPlaylist.name);
    } else if (inspectedLmsPlaylist) {
      setRenameDraft(inspectedLmsPlaylist.name);
    }
  }, [inspectedCustomPlaylist, inspectedLmsPlaylist]);

  useEffect(() => {
    if (tab === 'folders' && !isDemo) {
      onEnsureFoldersLoaded?.();
    }
  }, [tab, isDemo, onEnsureFoldersLoaded]);

  const didMountSearchRef = useRef(false);
  useEffect(() => {
    if (isDemo) return;
    if (!didMountSearchRef.current) {
      didMountSearchRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      onSearchLibrary(search, {
        artistId: selectedArtist?.id,
        genreId: selectedGenre?.id,
      });
    }, 260);
    return () => window.clearTimeout(timer);
  }, [isDemo, search, selectedArtist, selectedGenre, onSearchLibrary]);

  const openAlbumDrawer = async (album: AlbumItem) => {
    setInspectedCustomPlaylistId(null);
    setInspectedLmsPlaylist(null);
    setInspectedAlbum(album);
    setLoadingTracks(true);
    try {
      const loaded = await onLoadAlbumTracks(album.id);
      setInspectedTracks(loaded);
    } finally {
      setLoadingTracks(false);
    }
  };

  const openCustomPlaylistInspector = (pl: CustomPlaylist) => {
    setInspectedAlbum(null);
    setInspectedLmsPlaylist(null);
    setInspectedCustomPlaylistId(pl.id);
    setRenameDraft(pl.name);
  };

  const openLmsPlaylistInspector = async (pl: PlaylistItem) => {
    setInspectedAlbum(null);
    setInspectedCustomPlaylistId(null);
    setInspectedLmsPlaylist(pl);
    setRenameDraft(pl.name);
    setLoadingLmsTracks(true);
    try {
      const loaded = await onLoadLmsPlaylistTracks(pl.id);
      setInspectedLmsTracks(loaded);
    } finally {
      setLoadingLmsTracks(false);
    }
  };

  const handleCreatePlaylist = (e: FormEvent) => {
    e.preventDefault();
    const created = onCreateCustomPlaylist(newPlaylistName);
    if (created) {
      setNewPlaylistName('');
      setNewPlaylistOpen(false);
      openCustomPlaylistInspector(created);
    }
  };

  const handleSaveQueueSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const created = await onSaveQueueAsPlaylist(saveQueueName);
    if (created) {
      setSaveQueueName('');
      setSaveQueueOpen(false);
      openCustomPlaylistInspector(created);
    }
  };

  const handleImportFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    let lastCreated: CustomPlaylist | null = null;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const text = await file.text();
      const created = onImportPlaylistContent(file.name, text);
      if (created) lastCreated = created;
    }
    e.target.value = '';
    if (lastCreated) {
      openCustomPlaylistInspector(lastCreated);
    }
  };

  const handlePasteCueSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!pasteCueText.trim()) return;
    const filename = pasteCueName.trim() || 'Imported.cue';
    const created = onImportPlaylistContent(filename, pasteCueText);
    if (created) {
      setPasteCueText('');
      setPasteCueOpen(false);
      openCustomPlaylistInspector(created);
    }
  };

  const filteredAlbums = useMemo(() => {
    const q = search.trim().toLowerCase();
    return albums.filter((a) => {
      if (hiResOnly && !a.isHiRes) return false;
      if (isDemo) {
        if (selectedArtist && a.artist !== selectedArtist.name) return false;
        if (selectedGenre && a.genre !== selectedGenre.name) return false;
        if (
          q &&
          !a.title.toLowerCase().includes(q) &&
          !a.artist.toLowerCase().includes(q) &&
          !a.genre.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [albums, search, hiResOnly, isDemo, selectedArtist, selectedGenre]);

  const filteredTracks = useMemo(() => {
    const base = isDemo
      ? DEMO_TRACKS
      : tracks.length > 0
      ? tracks
      : inspectedTracks;
    const q = search.trim().toLowerCase();
    return base.filter((t) => {
      if (hiResOnly && !t.isHiRes) return false;
      if (
        isDemo &&
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.artist.toLowerCase().includes(q) &&
        !t.album.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [isDemo, tracks, inspectedTracks, search, hiResOnly]);

  const filteredArtists = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!isDemo || !q) return artists;
    return artists.filter((a) => a.name.toLowerCase().includes(q));
  }, [artists, isDemo, search]);

  const filteredFolders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return folderItems;
    return folderItems.filter((item) => item.name.toLowerCase().includes(q));
  }, [folderItems, search]);

  const filteredGenres = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return genres;
    return genres.filter((g) => g.name.toLowerCase().includes(q));
  }, [genres, search]);

  const filteredCustomPlaylists = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customPlaylists;
    return customPlaylists.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.cuePerformer || '').toLowerCase().includes(q) ||
        (p.cueAlbum || '').toLowerCase().includes(q)
    );
  }, [customPlaylists, search]);

  const filteredPlaylists = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter((p) => p.name.toLowerCase().includes(q));
  }, [playlists, search]);

  const filteredFavorites = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mediaFavorites.filter((m) => {
      if (favFilter !== 'all' && m.kind !== favFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.subtitle.toLowerCase().includes(q) ||
        (m.spec || '').toLowerCase().includes(q)
      );
    });
  }, [mediaFavorites, favFilter, search]);

  const hasRightInspector =
    (tab !== 'playlists' && inspectedAlbum !== null) ||
    (tab === 'playlists' && (inspectedCustomPlaylist !== null || inspectedLmsPlaylist !== null));

  return (
    <div className="p-3 sm:p-4 lg:p-6 max-w-[1440px] mx-auto space-y-4 lg:space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        {/* Segmented Library Tabs */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#14171D] border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
          {(
            [
              { id: 'albums', label: 'Albums' },
              { id: 'artists', label: 'Artists' },
              { id: 'tracks', label: 'Tracks' },
              { id: 'folders', label: 'Folders' },
              { id: 'genres', label: 'Genres' },
              { id: 'playlists', label: `Playlists${customPlaylists.length > 0 ? ` (${customPlaylists.length})` : ''}` },
              { id: 'favorites', label: `Favorites${mediaFavorites.length > 0 ? ` (${mediaFavorites.length})` : ''}` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-white dark:bg-[#20252E] text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Search & Filters */}
        <div className="flex flex-wrap items-center gap-2.5">
          {(selectedArtist || selectedGenre) && (
            <button
              type="button"
              onClick={() => {
                setSelectedArtist(null);
                setSelectedGenre(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
            >
              <span>{selectedArtist?.name || selectedGenre?.name}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="relative flex-1 min-w-[220px]">
            {searching ? (
              <Loader2 className="w-3.5 h-3.5 text-amber-500 animate-spin absolute left-3 top-1/2 -translate-y-1/2" />
            ) : (
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            )}
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search entire Daphile library..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#14171D] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
            />
          </div>

          <button
            type="button"
            onClick={() => setHiResOnly((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              hiResOnly
                ? 'bg-amber-500 text-zinc-950 border-amber-500'
                : 'bg-white dark:bg-[#14171D] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            Hi-Res & DSD
          </button>

          {tab === 'albums' && (
            <div className="flex items-center p-0.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#14171D]">
              <button
                type="button"
                onClick={() => setDensity('grid')}
                aria-label="Grid view"
                className={`p-1.5 rounded ${
                  density === 'grid'
                    ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-400'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDensity('table')}
                aria-label="Table view"
                className={`p-1.5 rounded ${
                  density === 'table'
                    ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-400'
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Content + Optional Right Inspector Split */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 lg:gap-6 items-start">
        <div className={hasRightInspector ? 'md:col-span-7' : 'md:col-span-12'}>
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              {Array.from({ length: 10 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 space-y-2 animate-pulse bg-white dark:bg-[#13161B]"
                >
                  <div className="aspect-square rounded-lg bg-zinc-200 dark:bg-zinc-800" />
                  <div className="h-3.5 bg-zinc-200 dark:bg-zinc-800 rounded w-3/4" />
                  <div className="h-3 bg-zinc-200 dark:bg-zinc-800 rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : tab === 'albums' ? (
            filteredAlbums.length === 0 ? (
              <div className="p-12 text-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] space-y-2">
                <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  No albums match the current filters.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setHiResOnly(false);
                    setSelectedArtist(null);
                    setSelectedGenre(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950"
                >
                  Reset Library Filters
                </button>
              </div>
            ) : density === 'grid' ? (
              <div
                className={`grid gap-4 ${
                  hasRightInspector
                    ? 'grid-cols-2 sm:grid-cols-3'
                    : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
                }`}
              >
                {filteredAlbums.map((album) => {
                  const selected = inspectedAlbum?.id === album.id;
                  const faved = isMediaFavorited('album', album.id);
                  return (
                    <div
                      key={album.id}
                      className={`group rounded-xl border p-3 transition-colors bg-white dark:bg-[#13161B] ${
                        selected
                          ? 'border-amber-500'
                          : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openAlbumDrawer(album)}
                        className="w-full text-left space-y-2.5 focus-visible:outline-2 focus-visible:outline-amber-500 rounded-lg"
                      >
                        <AlbumCover
                          src={getArtworkFor(album)}
                          alt={album.title}
                          sizeClass="w-full aspect-square"
                          roundedClass="rounded-lg"
                        />
                        <div className="space-y-0.5">
                          <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {album.title}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                            {album.artist}
                          </div>
                          <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                            {album.year} · {album.formatSummary}
                            {album.bitrateSummary ? ` · ${album.bitrateSummary}` : ''}
                          </div>
                          <div className={`text-[11px] font-mono truncate ${getSourceToneClass(album.sourceLabel)}`}>
                            Source: {album.sourceLabel || 'Local / Music Folders'}
                          </div>
                        </div>
                      </button>

                      <div className="mt-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() => onPlayAlbum(album, 'load')}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Play
                        </button>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onPlayAlbum(album, 'add')}
                            className="inline-flex items-center gap-0.5 text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap"
                          >
                            <Plus className="w-3 h-3" />
                            Queue
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestAddAlbumToPlaylist(album)}
                            title="Add album to custom playlist"
                            aria-label={`Add ${album.title} to playlist`}
                            className="p-1 text-zinc-400 hover:text-amber-500 transition-colors"
                          >
                            <FolderPlus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleAlbumFavorite(album)}
                            title={faved ? 'Remove from Favorites' : 'Add to Favorites'}
                            aria-label={faved ? `Remove ${album.title} from favorites` : `Favorite ${album.title}`}
                            className="p-1 text-zinc-400 hover:text-rose-500 transition-colors"
                          >
                            <Heart className={`w-3.5 h-3.5 ${faved ? 'fill-rose-500 text-rose-500' : ''}`} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] overflow-x-auto">
                <table className="w-full min-w-[580px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                      <th className="py-2.5 px-4 font-medium">Album</th>
                      <th className="py-2.5 px-4 font-medium">Artist</th>
                      <th className="py-2.5 px-4 font-medium">Format &amp; Bitrate</th>
                      <th className="py-2.5 px-4 font-medium">Source</th>
                      <th className="py-2.5 px-4 font-medium text-right">Year</th>
                      <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70 text-xs">
                    {filteredAlbums.map((album) => {
                      const faved = isMediaFavorited('album', album.id);
                      return (
                        <tr
                          key={album.id}
                          className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors"
                        >
                          <td className="py-2.5 px-4">
                            <button
                              type="button"
                              onClick={() => openAlbumDrawer(album)}
                              className="flex items-center gap-3 font-semibold text-zinc-900 dark:text-zinc-100 hover:text-amber-500 text-left"
                            >
                              <AlbumCover
                                src={getArtworkFor(album)}
                                alt={album.title}
                                sizeClass="w-8 h-8"
                                roundedClass="rounded"
                              />
                              <span>{album.title}</span>
                            </button>
                          </td>
                          <td className="py-2.5 px-4 text-zinc-600 dark:text-zinc-300">
                            {album.artist}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-zinc-500 dark:text-zinc-400">
                            {album.formatSummary}
                            {album.bitrateSummary ? ` · ${album.bitrateSummary}` : ''}
                          </td>
                          <td className={`py-2.5 px-4 font-mono ${getSourceToneClass(album.sourceLabel)}`}>
                            {album.sourceLabel || 'Local / Music Folders'}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-right text-zinc-500 dark:text-zinc-400">
                            {album.year}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => onPlayAlbum(album, 'load')}
                                className="text-amber-600 dark:text-amber-400 font-semibold hover:underline"
                              >
                                Play
                              </button>
                              <button
                                type="button"
                                onClick={() => onPlayAlbum(album, 'add')}
                                className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                              >
                                Queue
                              </button>
                              <button
                                type="button"
                                onClick={() => onRequestAddAlbumToPlaylist(album)}
                                title="Add to playlist"
                                className="text-zinc-400 hover:text-amber-500"
                              >
                                <FolderPlus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onToggleAlbumFavorite(album)}
                                title={faved ? 'Remove favorite' : 'Favorite album'}
                                className="text-zinc-400 hover:text-rose-500"
                              >
                                <Heart className={`w-3.5 h-3.5 ${faved ? 'fill-rose-500 text-rose-500' : ''}`} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : tab === 'artists' ? (
            filteredArtists.length === 0 ? (
              <div className="p-10 text-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] text-sm text-zinc-500 dark:text-zinc-400">
                No artists match "{search}".
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredArtists.map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    onClick={() => {
                      setSelectedGenre(null);
                      setSelectedArtist({ id: artist.id, name: artist.name });
                      setTab('albums');
                    }}
                    className="flex items-center justify-between p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] hover:border-amber-500/60 transition-colors text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <User className="w-4 h-4 text-zinc-400 shrink-0" />
                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {artist.name}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
                  </button>
                ))}
              </div>
            )
          ) : tab === 'tracks' ? (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] overflow-x-auto">
              {filteredTracks.length === 0 ? (
                <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  {isDemo
                    ? 'No tracks match your filter.'
                    : 'No matching tracks found in Daphile.'}
                </div>
              ) : (
                <>
                  <table className="w-full min-w-[640px] text-left border-collapse">
                    <thead>
                      <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                        <th className="py-2.5 px-4 font-medium">Title</th>
                        <th className="py-2.5 px-4 font-medium">Artist / Album</th>
                        <th className="py-2.5 px-4 font-medium">Audio Spec</th>
                        <th className="py-2.5 px-4 font-medium text-right">Length</th>
                        <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70 text-xs">
                      {filteredTracks.map((t) => {
                        const faved = isMediaFavorited('track', t.id);
                        return (
                          <tr key={t.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                                {t.title}
                              </div>
                              <div className={`text-[11px] font-mono ${getSourceToneClass(t.sourceLabel)}`}>
                                {t.sourceLabel || 'Local / Music Folders'}
                              </div>
                            </td>
                            <td className="py-2.5 px-4 text-zinc-500 dark:text-zinc-400">
                              {t.artist} · {t.album}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-zinc-500 dark:text-zinc-400">
                              {t.format} · {t.samplesize === 1 ? '1-bit' : `${t.samplesize}-bit`} /{' '}
                              {formatSampleRate(t.samplerate)}
                              {t.bitrate ? ` · ${t.bitrate}` : ''}
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-right text-zinc-500 dark:text-zinc-400">
                              {formatTime(t.duration)}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => onPlayTrack(t, 'load')}
                                  className="text-amber-600 dark:text-amber-400 font-semibold hover:underline"
                                >
                                  Play
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onPlayTrack(t, 'add')}
                                  className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                                >
                                  Queue
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onRequestAddTrackToPlaylist(t)}
                                  title="Add track to playlist"
                                  className="text-zinc-400 hover:text-amber-500"
                                >
                                  <FolderPlus className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onToggleTrackFavorite(t)}
                                  title={faved ? 'Remove favorite' : 'Favorite track'}
                                  className="text-zinc-400 hover:text-rose-500"
                                >
                                  <Heart className={`w-3.5 h-3.5 ${faved ? 'fill-rose-500 text-rose-500' : ''}`} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!isDemo && tracks.length < totalTracksCount && (
                    <div className="px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 text-xs bg-zinc-50/70 dark:bg-[#0F1216]">
                      <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        Showing {tracks.length.toLocaleString()} of {totalTracksCount.toLocaleString()} tracks
                      </span>
                      <button
                        type="button"
                        disabled={searching}
                        onClick={onLoadMoreTracks}
                        className="px-3.5 py-1.5 rounded-lg font-semibold bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 disabled:opacity-50"
                      >
                        {searching ? 'Loading...' : 'Load Next 500'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : tab === 'folders' ? (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] divide-y divide-zinc-100 dark:divide-zinc-800/80">
              <div className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 flex-wrap">
                  {folderStack.map((crumb, i) => (
                    <div key={crumb.id} className="flex items-center gap-1.5">
                      {i > 0 && <ChevronRight className="w-3.5 h-3.5" />}
                      <button
                        type="button"
                        onClick={() => onOpenFolder(crumb)}
                        className="hover:text-zinc-900 dark:hover:text-zinc-100 font-medium"
                      >
                        {crumb.name}
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  {folderStack.length > 1 && (
                    <span className="px-2 py-0.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-[11px] font-mono text-amber-600 dark:text-amber-400">
                      Share: {folderStack[1]?.name}
                    </span>
                  )}
                  <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                    {filteredFolders.length.toLocaleString()} item(s)
                  </span>
                </div>
              </div>
              {filteredFolders.length === 0 ? (
                <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  {search.trim() ? `No folder items match "${search}".` : 'This folder is empty.'}
                </div>
              ) : (
                filteredFolders.map((item) => {
                  const faved = isMediaFavorited('folder', item.id);
                  const rowShare = item.shareName || (folderStack.length > 1 ? folderStack[1]?.name : undefined);
                  return (
                    <div
                      key={`${item.type}-${item.id}-${item.name}`}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/40 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (item.type === 'folder') {
                            onOpenFolder({ id: item.id, name: item.name });
                          } else {
                            onPlayFolderItem(item, 'load');
                          }
                        }}
                        className="flex items-center gap-3 text-left font-medium text-zinc-900 dark:text-zinc-100 min-w-0 flex-1"
                      >
                        {item.type === 'folder' ? (
                          <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                        ) : (
                          <Music className="w-4 h-4 text-zinc-400 shrink-0" />
                        )}
                        <span className="truncate">{item.name}</span>
                        {rowShare && (
                          <span className="hidden sm:inline text-[11px] font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                            Share: {rowShare}
                          </span>
                        )}
                        {item.type !== 'folder' && item.formatBadge && (
                          <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400 shrink-0">
                            {item.formatBadge}
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onPlayFolderItem(item, 'load')}
                          className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Play
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayFolderItem(item, 'add')}
                          className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap"
                        >
                          Queue
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestAddFolderToPlaylist(item)}
                          title="Add to custom playlist"
                          className="text-zinc-400 hover:text-amber-500"
                        >
                          <FolderPlus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleFolderFavorite(item)}
                          title={faved ? 'Remove favorite' : 'Favorite item'}
                          className="text-zinc-400 hover:text-rose-500"
                        >
                          <Heart className={`w-3.5 h-3.5 ${faved ? 'fill-rose-500 text-rose-500' : ''}`} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : tab === 'genres' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {filteredGenres.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    setSelectedArtist(null);
                    setSelectedGenre({ id: g.id, name: g.name });
                    setTab('albums');
                  }}
                  className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] hover:border-amber-500/60 text-left flex items-center justify-between"
                >
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {g.name}
                  </span>
                  <Disc3 className="w-4 h-4 text-zinc-400" />
                </button>
              ))}
            </div>
          ) : tab === 'playlists' ? (
            <div className="space-y-5">
              {/* Playlist Management Toolbar */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Playlist Management & .CUE Sheets
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Save your Play Queue, create compilations across genres, or import audiophile .cue / .m3u playlists.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {queueLength > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSaveQueueOpen((v) => !v);
                          setNewPlaylistOpen(false);
                          setPasteCueOpen(false);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 whitespace-nowrap"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        Save Current Queue ({queueLength})
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setNewPlaylistOpen((v) => !v);
                        setSaveQueueOpen(false);
                        setPasteCueOpen(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      New Playlist
                    </button>

                    <input
                      ref={cueFileInputRef}
                      type="file"
                      multiple
                      accept=".cue,.m3u,.m3u8"
                      onChange={handleImportFiles}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => cueFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5 text-amber-500" />
                      Import .CUE / .M3U
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPasteCueOpen((v) => !v);
                        setNewPlaylistOpen(false);
                        setSaveQueueOpen(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Paste .CUE
                    </button>
                  </div>
                </div>

                {saveQueueOpen && (
                  <form onSubmit={handleSaveQueueSubmit} className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                    <input
                      type="text"
                      required
                      value={saveQueueName}
                      onChange={(e) => setSaveQueueName(e.target.value)}
                      placeholder="Name for Play Queue snapshot..."
                      className="flex-1 min-w-[220px] px-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-amber-500/50 text-zinc-900 dark:text-zinc-100"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-amber-500 text-zinc-950"
                    >
                      Save Queue
                    </button>
                    <button
                      type="button"
                      onClick={() => setSaveQueueOpen(false)}
                      className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"
                    >
                      Cancel
                    </button>
                  </form>
                )}

                {newPlaylistOpen && (
                  <form onSubmit={handleCreatePlaylist} className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                    <input
                      type="text"
                      required
                      value={newPlaylistName}
                      onChange={(e) => setNewPlaylistName(e.target.value)}
                      placeholder="New playlist title (e.g. Late Night DSD Mix)"
                      className="flex-1 min-w-[220px] px-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950"
                    >
                      Create
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewPlaylistOpen(false)}
                      className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"
                    >
                      Cancel
                    </button>
                  </form>
                )}

                {pasteCueOpen && (
                  <form onSubmit={handlePasteCueSubmit} className="space-y-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                    <input
                      type="text"
                      value={pasteCueName}
                      onChange={(e) => setPasteCueName(e.target.value)}
                      placeholder="Filename (e.g. Album.cue)"
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                    />
                    <textarea
                      rows={5}
                      required
                      value={pasteCueText}
                      onChange={(e) => setPasteCueText(e.target.value)}
                      placeholder={'PERFORMER "Artist"\nTITLE "Album"\nFILE "Album.flac" WAVE\n  TRACK 01 AUDIO\n    TITLE "Track One"\n    INDEX 01 00:00:00'}
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setPasteCueOpen(false)}
                        className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950"
                      >
                        Parse & Import .CUE
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Section 1: My Custom & CUE Playlists */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                  My Saved & .CUE Playlists ({filteredCustomPlaylists.length})
                </h3>
                {filteredCustomPlaylists.length === 0 ? (
                  <div className="p-8 text-center rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] text-xs text-zinc-500 dark:text-zinc-400">
                    No custom playlists yet. Click "Save Current Queue", "+ New Playlist", or import a .cue/.m3u file above.
                  </div>
                ) : (
                  <div className={`grid gap-3 ${hasRightInspector ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
                    {filteredCustomPlaylists.map((pl) => {
                      const active = inspectedCustomPlaylistId === pl.id;
                      const totalSec = pl.tracks.reduce((acc, t) => acc + (t.duration || 0), 0);
                      return (
                        <div
                          key={pl.id}
                          className={`p-4 rounded-xl border bg-white dark:bg-[#13161B] flex flex-col justify-between gap-3 transition-colors ${
                            active
                              ? 'border-amber-500'
                              : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => openCustomPlaylistInspector(pl)}
                            className="text-left min-w-0 space-y-1"
                          >
                            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {pl.name}
                            </div>
                            <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                              {pl.source.toUpperCase()} · {pl.tracks.length} tracks
                              {totalSec > 0 ? ` · ${formatTime(totalSec)}` : ''}
                            </div>
                          </button>

                          <div className="pt-2.5 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => onPlayCustomPlaylist(pl, 'load')}
                                className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                Play
                              </button>
                              <button
                                type="button"
                                onClick={() => onPlayCustomPlaylist(pl, 'add')}
                                className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                              >
                                Queue
                              </button>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openCustomPlaylistInspector(pl)}
                                className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteCustomPlaylist(pl.id)}
                                aria-label={`Delete playlist ${pl.name}`}
                                className="p-1 text-zinc-400 hover:text-red-500"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Section 2: Daphile Server Playlists */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                  Daphile Server Playlists ({filteredPlaylists.length})
                </h3>
                <div className={`grid gap-3 ${hasRightInspector ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
                  {filteredPlaylists.map((pl) => {
                    const faved = isMediaFavorited('playlist', pl.id);
                    const active = inspectedLmsPlaylist?.id === pl.id;
                    return (
                      <div
                        key={pl.id}
                        className={`p-4 rounded-xl border bg-white dark:bg-[#13161B] flex flex-col justify-between gap-3 ${
                          active
                            ? 'border-amber-500'
                            : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => openLmsPlaylistInspector(pl)}
                          className="text-left min-w-0 space-y-1"
                        >
                          <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {pl.name}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">
                            Daphile / LMS Server Playlist
                          </div>
                        </button>
                        <div className="pt-2.5 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => onPlayPlaylist(pl, 'load')}
                              className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                            >
                              <Play className="w-3 h-3 fill-current" />
                              Play
                            </button>
                            <button
                              type="button"
                              onClick={() => onPlayPlaylist(pl, 'add')}
                              className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                            >
                              Queue
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openLmsPlaylistInspector(pl)}
                              className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 px-1"
                            >
                              Manage
                            </button>
                            <button
                              type="button"
                              onClick={() => onTogglePlaylistFavorite(pl)}
                              title={faved ? 'Remove favorite' : 'Favorite playlist'}
                              className="p-1 text-zinc-400 hover:text-rose-500"
                            >
                              <Heart className={`w-3.5 h-3.5 ${faved ? 'fill-rose-500 text-rose-500' : ''}`} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            /* Favorites Tab */
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#14171D] border border-zinc-200 dark:border-zinc-800">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'album', label: 'Albums' },
                      { id: 'track', label: 'Tracks' },
                      { id: 'folder', label: 'Folders' },
                      { id: 'playlist', label: 'Playlists' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFavFilter(f.id)}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        favFilter === f.id
                          ? 'bg-white dark:bg-[#20252E] text-zinc-900 dark:text-zinc-100 shadow-sm'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  {filteredFavorites.length} favorite(s)
                </span>
              </div>

              {filteredFavorites.length === 0 ? (
                <div className="p-12 text-center rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] space-y-2">
                  <Heart className="w-6 h-6 text-zinc-400 mx-auto" />
                  <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                    No favorite albums, tracks, or folders saved yet.
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Tap the heart icon on any Album, Track, Folder, or Playlist to pin it here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredFavorites.map((fav) => (
                    <div
                      key={fav.id}
                      className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {fav.kind === 'album' || fav.kind === 'track' ? (
                          <AlbumCover
                            src={getArtworkFor(
                              fav.album ??
                                fav.track ?? {
                                  id: fav.targetId,
                                  coverId: fav.coverId,
                                  artworkUrl: fav.artworkUrl,
                                  hasCoverArt: fav.hasCoverArt,
                                  title: fav.title,
                                }
                            )}
                            alt={fav.title}
                            sizeClass="w-12 h-12"
                            roundedClass="rounded-lg"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-lg bg-zinc-100 dark:bg-zinc-800/80 flex items-center justify-center shrink-0">
                            {fav.kind === 'folder' ? (
                              <Folder className="w-5 h-5 text-amber-500" />
                            ) : (
                              <ListMusic className="w-5 h-5 text-amber-500" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="text-[11px] font-mono text-amber-600 dark:text-amber-400 uppercase">
                            {fav.kind}
                            {fav.spec ? ` · ${fav.spec}` : ''}
                          </div>
                          <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {fav.title}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                            {fav.subtitle}
                            {fav.year && fav.year !== '—' ? ` · ${fav.year}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="pt-2.5 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => onPlayMediaFavorite(fav, 'load')}
                            className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            Play
                          </button>
                          <button
                            type="button"
                            onClick={() => onPlayMediaFavorite(fav, 'add')}
                            className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                          >
                            Queue
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          {fav.album && (
                            <button
                              type="button"
                              onClick={() => onRequestAddAlbumToPlaylist(fav.album!)}
                              title="Add album to playlist"
                              className="p-1 text-zinc-400 hover:text-amber-500"
                            >
                              <FolderPlus className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {fav.track && (
                            <button
                              type="button"
                              onClick={() => onRequestAddTrackToPlaylist(fav.track!)}
                              title="Add track to playlist"
                              className="p-1 text-zinc-400 hover:text-amber-500"
                            >
                              <FolderPlus className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {fav.folder && (
                            <button
                              type="button"
                              onClick={() => onRequestAddFolderToPlaylist(fav.folder!)}
                              title="Add folder to playlist"
                              className="p-1 text-zinc-400 hover:text-amber-500"
                            >
                              <FolderPlus className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onRemoveMediaFavorite(fav.id)}
                            aria-label={`Remove ${fav.title} from favorites`}
                            className="p-1 text-rose-500 hover:text-red-500"
                          >
                            <Heart className="w-3.5 h-3.5 fill-rose-500" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Inline Album Tracklist Inspector */}
        {tab !== 'playlists' && inspectedAlbum && (
          <aside className="md:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 lg:p-5 space-y-4 sticky top-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <AlbumCover
                  src={getArtworkFor(inspectedAlbum)}
                  alt={inspectedAlbum.title}
                  sizeClass="w-20 h-20"
                  roundedClass="rounded-lg"
                />
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                    {inspectedAlbum.title}
                  </h3>
                  <p className="text-sm text-zinc-600 dark:text-zinc-300 truncate">
                    {inspectedAlbum.artist}
                  </p>
                  <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400 mt-1">
                    {inspectedAlbum.year} · {inspectedAlbum.formatSummary}
                    {inspectedAlbum.bitrateSummary ? ` · ${inspectedAlbum.bitrateSummary}` : ''}
                  </p>
                  <p className={`text-[11px] font-mono mt-0.5 ${getSourceToneClass(inspectedAlbum.sourceLabel)}`}>
                    Source: {inspectedAlbum.sourceLabel || 'Local / Music Folders'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleAlbumFavorite(inspectedAlbum)}
                  aria-label="Toggle album favorite"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-500"
                >
                  <Heart
                    className={`w-4 h-4 ${
                      isMediaFavorited('album', inspectedAlbum.id) ? 'fill-rose-500 text-rose-500' : ''
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setInspectedAlbum(null)}
                  aria-label="Close album panel"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onPlayAlbum(inspectedAlbum, 'load')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play Album
              </button>
              <button
                type="button"
                onClick={() => onPlayAlbum(inspectedAlbum, 'insert')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                <ListPlus className="w-3.5 h-3.5" />
                Next
              </button>
              <button
                type="button"
                onClick={() => onPlayAlbum(inspectedAlbum, 'add')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Queue
              </button>
              <button
                type="button"
                onClick={() => onRequestAddAlbumToPlaylist(inspectedAlbum)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5 text-amber-500" />
                + Playlist
              </button>
            </div>

            <div className="border-t border-zinc-200 dark:border-zinc-800 pt-3 space-y-1 max-h-96 overflow-y-auto">
              {loadingTracks ? (
                <p className="text-xs text-zinc-500 py-4 text-center">Loading tracks...</p>
              ) : inspectedTracks.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4 text-center">No tracks found.</p>
              ) : (
                inspectedTracks.map((t, i) => {
                  const trackFaved = isMediaFavorited('track', t.id);
                  return (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 py-2 px-2 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800/50 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => onPlayTrack(t, 'load')}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <span className="w-5 font-mono tabular-nums text-zinc-400">
                          {t.tracknum || i + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {t.title}
                          </div>
                          <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                            {t.format} · {formatSampleRate(t.samplerate)}
                            {t.bitrate ? ` · ${t.bitrate}` : ''}
                            {t.dynamicRange ? ` · DR${t.dynamicRange}` : ''}
                          </div>
                        </div>
                      </button>
                      <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {formatTime(t.duration)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onPlayTrack(t, 'add')}
                        aria-label={`Queue ${t.title}`}
                        className="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestAddTrackToPlaylist(t)}
                        aria-label={`Add ${t.title} to playlist`}
                        className="p-1 text-zinc-400 hover:text-amber-500"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleTrackFavorite(t)}
                        aria-label={`Favorite ${t.title}`}
                        className="p-1 text-zinc-400 hover:text-rose-500"
                      >
                        <Heart className={`w-3.5 h-3.5 ${trackFaved ? 'fill-rose-500 text-rose-500' : ''}`} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Custom / CUE Playlist Inspector & Editor */}
        {tab === 'playlists' && inspectedCustomPlaylist && (
          <aside className="md:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 lg:p-5 space-y-4 sticky top-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="text-[11px] font-mono text-amber-600 dark:text-amber-400 uppercase">
                  {inspectedCustomPlaylist.source} Playlist · {inspectedCustomPlaylist.tracks.length} tracks
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    onRenameCustomPlaylist(inspectedCustomPlaylist.id, renameDraft);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    className="flex-1 px-2.5 py-1 text-sm font-bold rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="submit"
                    disabled={!renameDraft.trim() || renameDraft.trim() === inspectedCustomPlaylist.name}
                    className="px-2.5 py-1 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 disabled:opacity-40"
                  >
                    Rename
                  </button>
                </form>
                {(inspectedCustomPlaylist.cuePerformer || inspectedCustomPlaylist.cueYear || inspectedCustomPlaylist.cueGenre) && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    {[
                      inspectedCustomPlaylist.cuePerformer,
                      inspectedCustomPlaylist.cueAlbum,
                      inspectedCustomPlaylist.cueYear,
                      inspectedCustomPlaylist.cueGenre,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInspectedCustomPlaylistId(null)}
                aria-label="Close playlist editor"
                className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onPlayCustomPlaylist(inspectedCustomPlaylist, 'load')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play Playlist
              </button>
              <button
                type="button"
                onClick={() => onPlayCustomPlaylist(inspectedCustomPlaylist, 'add')}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Queue
              </button>
              {queueLength > 0 && (
                <button
                  type="button"
                  onClick={() => onAppendQueueToCustomPlaylist(inspectedCustomPlaylist.id)}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 whitespace-nowrap"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 text-amber-500" />
                  + Queue
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `${inspectedCustomPlaylist.name.replace(/[^\w.-]+/g, '_')}.m3u8`,
                    exportPlaylistAsM3U(inspectedCustomPlaylist)
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                .M3U
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `${inspectedCustomPlaylist.name.replace(/[^\w.-]+/g, '_')}.cue`,
                    exportPlaylistAsCue(inspectedCustomPlaylist)
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                .CUE
              </button>
            </div>

            <div className="border-t border-zinc-200 dark:border-zinc-800 pt-3 space-y-1 max-h-96 overflow-y-auto">
              {inspectedCustomPlaylist.tracks.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6 text-center">
                  Playlist is empty. Add tracks or albums from Library or Music Folders.
                </p>
              ) : (
                inspectedCustomPlaylist.tracks.map((t, idx) => (
                  <div
                    key={`${t.id}-${idx}`}
                    className="flex items-center justify-between gap-2 py-2 px-2 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800/50 text-xs"
                  >
                    <span className="w-5 font-mono tabular-nums text-zinc-400 shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {t.title}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {t.artist}
                        {t.format ? ` · ${t.format}` : ''}
                        {t.cueFile ? ` · ${t.cueFile}` : ''}
                      </div>
                    </div>
                    <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                      {t.duration > 0 ? formatTime(t.duration) : '—'}
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMoveTrackInCustomPlaylist(inspectedCustomPlaylist.id, idx, idx - 1)}
                        aria-label="Move track up"
                        className="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-25"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === inspectedCustomPlaylist.tracks.length - 1}
                        onClick={() => onMoveTrackInCustomPlaylist(inspectedCustomPlaylist.id, idx, idx + 1)}
                        aria-label="Move track down"
                        className="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-25"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveTrackFromCustomPlaylist(inspectedCustomPlaylist.id, idx)}
                        aria-label="Remove track from playlist"
                        className="p-1 text-zinc-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}

        {/* Daphile Server Playlist Inspector */}
        {tab === 'playlists' && !inspectedCustomPlaylist && inspectedLmsPlaylist && (
          <aside className="md:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 lg:p-5 space-y-4 sticky top-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="text-[11px] font-mono text-amber-600 dark:text-amber-400 uppercase">
                  Daphile Server Playlist · {inspectedLmsTracks.length} tracks
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await onRenameLmsPlaylist(inspectedLmsPlaylist, renameDraft);
                    setInspectedLmsPlaylist((prev) => (prev ? { ...prev, name: renameDraft.trim() } : null));
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    className="flex-1 px-2.5 py-1 text-sm font-bold rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="submit"
                    disabled={!renameDraft.trim() || renameDraft.trim() === inspectedLmsPlaylist.name}
                    className="px-2.5 py-1 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 disabled:opacity-40"
                  >
                    Rename
                  </button>
                </form>
              </div>
              <button
                type="button"
                onClick={() => setInspectedLmsPlaylist(null)}
                aria-label="Close server playlist panel"
                className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onPlayPlaylist(inspectedLmsPlaylist, 'load')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={() => onPlayPlaylist(inspectedLmsPlaylist, 'add')}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Queue
              </button>
              <button
                type="button"
                onClick={async () => {
                  const cloned = await onCloneLmsPlaylist(inspectedLmsPlaylist);
                  if (cloned) openCustomPlaylistInspector(cloned);
                }}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5 text-amber-500" />
                Clone & Edit
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteLmsPlaylist(inspectedLmsPlaylist);
                  setInspectedLmsPlaylist(null);
                }}
                aria-label="Delete Daphile server playlist"
                className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-400 hover:text-red-500"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="border-t border-zinc-200 dark:border-zinc-800 pt-3 space-y-1 max-h-96 overflow-y-auto">
              {loadingLmsTracks ? (
                <p className="text-xs text-zinc-500 py-4 text-center">Loading server playlist tracks...</p>
              ) : inspectedLmsTracks.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4 text-center">No tracks found in playlist.</p>
              ) : (
                inspectedLmsTracks.map((t, i) => (
                  <div
                    key={`${t.id}-${i}`}
                    className="flex items-center justify-between gap-2 py-2 px-2 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800/50 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack(t, 'load')}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <span className="w-5 font-mono tabular-nums text-zinc-400">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {t.title}
                        </div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {t.artist} · {t.format} {formatSampleRate(t.samplerate)}
                        </div>
                      </div>
                    </button>
                    <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                      {formatTime(t.duration)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onPlayTrack(t, 'add')}
                      aria-label={`Queue ${t.title}`}
                      className="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
