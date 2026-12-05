import {
  ChevronRight,
  CornerLeftUp,
  Folder,
  FolderOpen,
  FolderPlus,
  Heart,
  ListEnd,
  ListPlus,
  Loader2,
  Music,
  Play,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { FolderItem } from '../types/daphile';

interface MusicFoldersViewProps {
  folderItems: FolderItem[];
  folderStack: { id: string; name: string }[];
  loading: boolean;
  isFolderFavorited: (folderId: string) => boolean;
  onToggleFavoriteFolderItem: (item: FolderItem) => void;
  onAddFolderItemToPlaylist: (item: FolderItem) => void;
  onOpenFolder: (folder: { id: string; name: string }) => void;
  onPlayFolderItem: (item: FolderItem, mode: 'load' | 'add' | 'insert') => void;
  onRefresh: () => void;
}

export function MusicFoldersView({
  folderItems,
  folderStack,
  loading,
  isFolderFavorited,
  onToggleFavoriteFolderItem,
  onAddFolderItemToPlaylist,
  onOpenFolder,
  onPlayFolderItem,
  onRefresh,
}: MusicFoldersViewProps) {
  const [search, setSearch] = useState('');

  const currentFolder = folderStack[folderStack.length - 1] || {
    id: 'root',
    name: 'Music Library',
  };
  const activeShare = folderStack.length > 1 ? folderStack[1]?.name : undefined;
  const parentFolder =
    folderStack.length > 1 ? folderStack[folderStack.length - 2] : null;

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matches = q
      ? folderItems.filter((item) => item.name.toLowerCase().includes(q))
      : folderItems;

    const dirs: FolderItem[] = [];
    const files: FolderItem[] = [];
    for (const item of matches) {
      if (item.type === 'folder') dirs.push(item);
      else files.push(item);
    }
    return [...dirs, ...files];
  }, [folderItems, search]);

  const folderCount = useMemo(
    () => filteredItems.filter((i) => i.type === 'folder').length,
    [filteredItems]
  );
  const trackCount = filteredItems.length - folderCount;

  const handleOpenFolder = (folder: { id: string; name: string }) => {
    setSearch('');
    onOpenFolder(folder);
  };

  return (
    <div className="p-3 sm:p-4 lg:p-6 max-w-[1440px] mx-auto space-y-4">
      {/* Header & Quick Folder Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <FolderOpen className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              Music Folders
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              Browse Daphile storage directories and play files or entire folders directly.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] sm:w-64">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter current folder..."
              aria-label="Filter items in current folder"
              className="w-full pl-8 pr-8 py-1.5 text-xs rounded-lg bg-white dark:bg-[#14171D] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear filter"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#14171D] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Breadcrumbs & Current Folder Playback Bar */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#101318] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            {parentFolder && (
              <button
                type="button"
                onClick={() => handleOpenFolder(parentFolder)}
                title={`Back to ${parentFolder.name}`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#181C23] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                <CornerLeftUp className="w-3.5 h-3.5" />
                Up
              </button>
            )}

            <nav
              aria-label="Folder breadcrumbs"
              className="flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400 flex-wrap"
            >
              {folderStack.map((crumb, i) => {
                const isLast = i === folderStack.length - 1;
                return (
                  <div key={crumb.id} className="flex items-center gap-1">
                    {i > 0 && <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />}
                    <button
                      type="button"
                      onClick={() => handleOpenFolder(crumb)}
                      className={`px-1.5 py-0.5 rounded transition-colors ${
                        isLast
                          ? 'font-semibold text-zinc-900 dark:text-zinc-100 bg-zinc-200/70 dark:bg-zinc-800'
                          : 'hover:text-zinc-900 dark:hover:text-zinc-100'
                      }`}
                    >
                      {crumb.name}
                    </button>
                  </div>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {activeShare && (
              <span className="px-2 py-0.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-[11px] font-mono text-amber-600 dark:text-amber-400">
                Share: {activeShare}
              </span>
            )}
            <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mr-1">
              {folderCount > 0 ? `${folderCount} folders` : ''}
              {folderCount > 0 && trackCount > 0 ? ' · ' : ''}
              {trackCount > 0 || folderCount === 0 ? `${trackCount} audio items` : ''}
            </span>

            {folderStack.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onPlayFolderItem(
                      {
                        id: currentFolder.id,
                        name: currentFolder.name,
                        type: 'folder',
                      },
                      'load'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Play Folder
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onPlayFolderItem(
                      {
                        id: currentFolder.id,
                        name: currentFolder.name,
                        type: 'folder',
                      },
                      'add'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#181C23] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  Queue Folder
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAddFolderItemToPlaylist({
                      id: currentFolder.id,
                      name: currentFolder.name,
                      type: 'folder',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#181C23] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-amber-500" />
                  + Playlist
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onToggleFavoriteFolderItem({
                      id: currentFolder.id,
                      name: currentFolder.name,
                      type: 'folder',
                    })
                  }
                  aria-label="Favorite current folder"
                  className={`p-1.5 rounded-lg border transition-colors ${
                    isFolderFavorited(currentFolder.id)
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#181C23] text-zinc-500 hover:text-rose-500'
                  }`}
                >
                  <Heart
                    className={`w-3.5 h-3.5 ${
                      isFolderFavorited(currentFolder.id) ? 'fill-rose-500 text-rose-500' : ''
                    }`}
                  />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Directory Listing */}
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3 text-xs text-zinc-500 dark:text-zinc-400">
            <Loader2 className="w-6 h-6 animate-spin text-amber-500" />
            <span>Reading Daphile music directory...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              {search.trim()
                ? `No items match "${search.trim()}" in ${currentFolder.name}.`
                : `No files or subfolders found in ${currentFolder.name}.`}
            </p>
            {search.trim() && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950"
              >
                Clear Filter
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {filteredItems.map((item) => {
              const isDir = item.type === 'folder';
              const rowShare = item.shareName || activeShare;
              return (
                <div
                  key={`${item.type}-${item.id}-${item.name}`}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (isDir) {
                        handleOpenFolder({ id: item.id, name: item.name });
                      } else {
                        onPlayFolderItem(item, 'load');
                      }
                    }}
                    className="flex items-center gap-3 text-left min-w-0 flex-1 py-0.5 rounded focus-visible:outline-2 focus-visible:outline-amber-500"
                  >
                    {isDir ? (
                      <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                    ) : (
                      <Music className="w-4 h-4 text-zinc-400 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="text-xs sm:text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {item.name}
                      </span>
                      {rowShare && (
                        <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                          Share: {rowShare}
                        </span>
                      )}
                      {!isDir && item.formatBadge && (
                        <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400 shrink-0">
                          {item.formatBadge}
                        </span>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-2 sm:gap-3 shrink-0 text-xs">
                    <button
                      type="button"
                      onClick={() => onPlayFolderItem(item, 'load')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      Play
                    </button>

                    {!isDir && (
                      <button
                        type="button"
                        onClick={() => onPlayFolderItem(item, 'insert')}
                        title="Play right after current track"
                        className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                      >
                        <ListEnd className="w-3.5 h-3.5" />
                        Next
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onPlayFolderItem(item, 'add')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                    >
                      <ListPlus className="w-3.5 h-3.5" />
                      Queue
                    </button>

                    <button
                      type="button"
                      onClick={() => onAddFolderItemToPlaylist(item)}
                      title="Add to custom playlist"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-zinc-500 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span className="hidden md:inline">Playlist</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleFavoriteFolderItem(item)}
                      aria-label={isFolderFavorited(item.id) ? `Remove ${item.name} from favorites` : `Favorite ${item.name}`}
                      className="p-1.5 rounded-md text-zinc-400 hover:text-rose-500 transition-colors"
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${
                          isFolderFavorited(item.id) ? 'fill-rose-500 text-rose-500' : ''
                        }`}
                      />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
