import { ListMusic, Plus, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { CustomPlaylist } from '../types/daphile';

interface AddToPlaylistModalProps {
  open: boolean;
  targetLabel: string;
  playlists: CustomPlaylist[];
  onClose: () => void;
  onSelectPlaylist: (playlistId: string) => Promise<void> | void;
  onCreateAndAdd: (playlistName: string) => Promise<void> | void;
}

export function AddToPlaylistModal({
  open,
  targetLabel,
  playlists,
  onClose,
  onSelectPlaylist,
  onCreateAndAdd,
}: AddToPlaylistModalProps) {
  const [newName, setNewName] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!open) return null;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    setBusyId('__new__');
    try {
      await onCreateAndAdd(clean);
      setNewName('');
      onClose();
    } finally {
      setBusyId(null);
    }
  };

  const handleSelect = async (playlistId: string) => {
    setBusyId(playlistId);
    try {
      await onSelectPlaylist(playlistId);
      onClose();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add to Playlist"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-5 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <ListMusic className="w-4 h-4 text-amber-500 shrink-0" />
              Add to Playlist
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              {targetLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="flex items-center gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New playlist name..."
            className="flex-1 px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          />
          <button
            type="submit"
            disabled={!newName.trim() || busyId !== null}
            className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 disabled:opacity-40 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Create & Add
          </button>
        </form>

        <div className="space-y-1.5 max-h-64 overflow-y-auto pt-1">
          <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            Existing Custom Playlists ({playlists.length})
          </div>
          {playlists.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 py-4 text-center border border-dashed border-zinc-200 dark:border-zinc-800 rounded-lg">
              No custom playlists yet. Create your first one above.
            </p>
          ) : (
            playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                disabled={busyId !== null}
                onClick={() => handleSelect(pl.id)}
                className="w-full px-3 py-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] hover:border-amber-500/60 text-left flex items-center justify-between gap-3 transition-colors disabled:opacity-50"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {pl.name}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                    {pl.tracks.length} tracks · {pl.source.toUpperCase()}
                  </div>
                </div>
                <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                  {busyId === pl.id ? 'Adding...' : 'Add'}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
