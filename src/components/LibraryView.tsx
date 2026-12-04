import {
  ChevronRight,
  Disc3,
  Folder,
  LayoutGrid,
  List,
  ListPlus,
  Loader2,
  Music,
  Play,
  Plus,
  Search,
  User,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEMO_TRACKS } from '../data/referenceRig';
import type {
  AlbumItem,
  ArtistItem,
  ArtworkTarget,
  AudioTrack,
  FolderItem,
  GenreItem,
  PlaylistItem,
} from '../types/daphile';
import { formatSampleRate, formatTime } from '../utils/formatters';
import { AlbumCover } from './AlbumCover';

type LibraryTab = 'albums' | 'artists' | 'tracks' | 'folders' | 'genres' | 'playlists';

interface LibraryViewProps {
  isDemo: boolean;
  albums: AlbumItem[];
  tracks: AudioTrack[];
  totalTracksCount: number;
  artists: ArtistItem[];
  genres: GenreItem[];
  playlists: PlaylistItem[];
  folderItems: FolderItem[];
  folderStack: { id: string; name: string }[];
  loading: boolean;
  searching: boolean;
  getArtworkFor: (item?: ArtworkTarget) => string | undefined;
  onLoadAlbumTracks: (albumId: string) => Promise<AudioTrack[]>;
  onPlayAlbum: (album: AlbumItem, mode: 'load' | 'add' | 'insert') => void;
  onPlayTrack: (track: AudioTrack, mode: 'load' | 'add' | 'insert') => void;
  onPlayFolderItem: (item: FolderItem, mode: 'load' | 'add' | 'insert') => void;
  onPlayPlaylist: (playlist: PlaylistItem) => void;
  onOpenFolder: (folder: { id: string; name: string }) => void;
  onSearchLibrary: (query: string, opts?: { artistId?: string; genreId?: string }) => void;
  onLoadMoreTracks: () => void;
}

export function LibraryView({
  isDemo,
  albums,
  tracks,
  totalTracksCount,
  artists,
  genres,
  playlists,
  folderItems,
  folderStack,
  loading,
  searching,
  getArtworkFor,
  onLoadAlbumTracks,
  onPlayAlbum,
  onPlayTrack,
  onPlayFolderItem,
  onPlayPlaylist,
  onOpenFolder,
  onSearchLibrary,
  onLoadMoreTracks,
}: LibraryViewProps) {
  const [tab, setTab] = useState<LibraryTab>('albums');
  const [search, setSearch] = useState('');
  const [hiResOnly, setHiResOnly] = useState(false);
  const [density, setDensity] = useState<'grid' | 'table'>('grid');
  const [selectedArtist, setSelectedArtist] = useState<{ id: string; name: string } | null>(null);
  const [selectedGenre, setSelectedGenre] = useState<{ id: string; name: string } | null>(null);

  const [inspectedAlbum, setInspectedAlbum] = useState<AlbumItem | null>(null);
  const [inspectedTracks, setInspectedTracks] = useState<AudioTrack[]>([]);
  const [loadingTracks, setLoadingTracks] = useState(false);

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
    setInspectedAlbum(album);
    setLoadingTracks(true);
    try {
      const tracks = await onLoadAlbumTracks(album.id);
      setInspectedTracks(tracks);
    } finally {
      setLoadingTracks(false);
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

  const filteredPlaylists = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter((p) => p.name.toLowerCase().includes(q));
  }, [playlists, search]);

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
              { id: 'playlists', label: 'Playlists' },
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

      {/* Main Content + Optional Album Inspector Split */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 lg:gap-6 items-start">
        <div className={inspectedAlbum ? 'md:col-span-7' : 'md:col-span-12'}>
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
                  inspectedAlbum
                    ? 'grid-cols-2 sm:grid-cols-3'
                    : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
                }`}
              >
                {filteredAlbums.map((album) => {
                  const selected = inspectedAlbum?.id === album.id;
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
                          </div>
                        </div>
                      </button>

                      <div className="mt-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onPlayAlbum(album, 'load')}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Play
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayAlbum(album, 'add')}
                          className="inline-flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap"
                        >
                          <Plus className="w-3 h-3" />
                          Queue
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] overflow-x-auto">
                <table className="w-full min-w-[540px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                      <th className="py-2.5 px-4 font-medium">Album</th>
                      <th className="py-2.5 px-4 font-medium">Artist</th>
                      <th className="py-2.5 px-4 font-medium">Format</th>
                      <th className="py-2.5 px-4 font-medium text-right">Year</th>
                      <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70 text-xs">
                    {filteredAlbums.map((album) => (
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
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-right text-zinc-500 dark:text-zinc-400">
                          {album.year}
                        </td>
                        <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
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
                            Add
                          </button>
                        </td>
                      </tr>
                    ))}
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
                  <table className="w-full min-w-[600px] text-left border-collapse">
                    <thead>
                      <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                        <th className="py-2.5 px-4 font-medium">Title</th>
                        <th className="py-2.5 px-4 font-medium">Artist / Album</th>
                        <th className="py-2.5 px-4 font-medium">Audio Spec</th>
                        <th className="py-2.5 px-4 font-medium text-right">Length</th>
                        <th className="py-2.5 px-4 font-medium text-right">Queue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70 text-xs">
                      {filteredTracks.map((t) => (
                        <tr key={t.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                          <td className="py-2.5 px-4 font-semibold text-zinc-900 dark:text-zinc-100">
                            {t.title}
                          </td>
                          <td className="py-2.5 px-4 text-zinc-500 dark:text-zinc-400">
                            {t.artist} · {t.album}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-zinc-500 dark:text-zinc-400">
                            {t.format} · {t.samplesize === 1 ? '1-bit' : `${t.samplesize}-bit`} /{' '}
                            {formatSampleRate(t.samplerate)}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-right text-zinc-500 dark:text-zinc-400">
                            {formatTime(t.duration)}
                          </td>
                          <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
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
                              Add
                            </button>
                          </td>
                        </tr>
                      ))}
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
                <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                  {filteredFolders.length.toLocaleString()} item(s)
                </span>
              </div>
              {filteredFolders.length === 0 ? (
                <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  {search.trim() ? `No folder items match "${search}".` : 'This folder is empty.'}
                </div>
              ) : (
                filteredFolders.map((item) => (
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
                    </button>
                    <div className="flex items-center gap-3 shrink-0">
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
                    </div>
                  </div>
                ))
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
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredPlaylists.map((pl) => (
                <div
                  key={pl.id}
                  className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {pl.name}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      Saved Server Playlist
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPlayPlaylist(pl)}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 whitespace-nowrap"
                  >
                    Load
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Inline Album Tracklist Inspector */}
        {inspectedAlbum && (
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
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedAlbum(null)}
                aria-label="Close album panel"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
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
                Play Next
              </button>
              <button
                type="button"
                onClick={() => onPlayAlbum(inspectedAlbum, 'add')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Append
              </button>
            </div>

            <div className="border-t border-zinc-200 dark:border-zinc-800 pt-3 space-y-1 max-h-96 overflow-y-auto">
              {loadingTracks ? (
                <p className="text-xs text-zinc-500 py-4 text-center">Loading tracks...</p>
              ) : inspectedTracks.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4 text-center">No tracks found.</p>
              ) : (
                inspectedTracks.map((t, i) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-3 py-2 px-2 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800/50 text-xs"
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
                        <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                          {t.format} · {formatSampleRate(t.samplerate)}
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
