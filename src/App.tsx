import { AlertTriangle, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AddToPlaylistModal } from './components/AddToPlaylistModal';
import { AudioOptionsView } from './components/AudioOptionsView';
import { ConnectionModal } from './components/ConnectionModal';
import { KioskDisplayOverlay } from './components/KioskDisplayOverlay';
import { LibraryView } from './components/LibraryView';
import { MusicFoldersView } from './components/MusicFoldersView';
import { PluginsView } from './components/PluginsView';
import { RadioStreamsView } from './components/RadioStreamsView';
import { ServerPowerModal } from './components/ServerPowerModal';
import { Sidebar } from './components/Sidebar';
import { StudioDeckView } from './components/StudioDeckView';
import { SystemDiagnosticsView } from './components/SystemDiagnosticsView';
import { TopBar } from './components/TopBar';
import { TransportBar } from './components/TransportBar';
import { TuneInView } from './components/TuneInView';
import { useDaphileController } from './hooks/useDaphileController';
import type {
  AlbumItem,
  AppView,
  AudioTrack,
  FolderItem,
  PlaylistItem,
} from './types/daphile';
import { focusInitialControl, initTvDpadNavigation } from './utils/tvDpadNavigation';

type PlaylistAddTarget =
  | { kind: 'album'; label: string; album: AlbumItem }
  | { kind: 'track'; label: string; track: AudioTrack }
  | { kind: 'folder'; label: string; folder: FolderItem };

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('deck');
  const [connectOpen, setConnectOpen] = useState(false);
  const [powerModalOpen, setPowerModalOpen] = useState(false);
  const [zonesDrawerOpen, setZonesDrawerOpen] = useState(false);
  const [kioskOpen, setKioskOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    const sp = new URLSearchParams(window.location.search);
    return sp.get('kiosk') === '1' || sp.get('display') === '1';
  });
  const [isDark, setIsDark] = useState(true);
  const [playlistTarget, setPlaylistTarget] = useState<PlaylistAddTarget | null>(null);

  const ctrl = useDaphileController();

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

  // Initialize Google TV / Android TV 2D spatial D-pad navigation & remote Back handling
  useEffect(() => {
    return initTvDpadNavigation({
      onBack: () => {
        if (playlistTarget) {
          setPlaylistTarget(null);
          return true;
        }
        if (kioskOpen) {
          setKioskOpen(false);
          return true;
        }
        if (powerModalOpen) {
          setPowerModalOpen(false);
          return true;
        }
        if (connectOpen) {
          setConnectOpen(false);
          return true;
        }
        if (zonesDrawerOpen) {
          setZonesDrawerOpen(false);
          return true;
        }
        return false;
      },
    });
  }, [connectOpen, kioskOpen, playlistTarget, powerModalOpen, zonesDrawerOpen]);

  // Auto-focus first control when opening a dialog/kiosk in TV D-pad mode
  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.tvDpad !== 'true' && root.dataset.tvDevice !== 'true') return;
    if (!connectOpen && !powerModalOpen && !kioskOpen && !zonesDrawerOpen) return;
    const t = window.setTimeout(() => {
      focusInitialControl();
    }, 60);
    return () => window.clearTimeout(t);
  }, [connectOpen, kioskOpen, powerModalOpen, zonesDrawerOpen]);

  // Lazy-load heavy Library / Folders / Plugins data only when the user visits those views
  useEffect(() => {
    if (activeView === 'library') {
      void ctrl.ensureLibraryLoaded();
    } else if (activeView === 'folders') {
      void ctrl.ensureFoldersLoaded();
    } else if (activeView === 'plugins') {
      void ctrl.ensurePluginsLoaded();
    }
  }, [
    activeView,
    ctrl.activeProfile.id,
    ctrl.ensureFoldersLoaded,
    ctrl.ensureLibraryLoaded,
    ctrl.ensurePluginsLoaded,
  ]);

  // Keyboard & Google TV remote media keys
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (playlistTarget) {
          e.preventDefault();
          setPlaylistTarget(null);
          return;
        }
        if (kioskOpen) {
          e.preventDefault();
          setKioskOpen(false);
          return;
        }
        if (powerModalOpen) {
          e.preventDefault();
          setPowerModalOpen(false);
          return;
        }
        if (connectOpen) {
          e.preventDefault();
          setConnectOpen(false);
          return;
        }
        if (zonesDrawerOpen) {
          e.preventDefault();
          setZonesDrawerOpen(false);
          return;
        }
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        return;
      }

      // Google TV / media remote hardware keys
      if (
        e.code === 'Space' ||
        e.key === 'MediaPlayPause' ||
        e.key === 'MediaPlay' ||
        e.key === 'MediaPause' ||
        e.code === 'KeyP'
      ) {
        e.preventDefault();
        ctrl.togglePlayPause();
        return;
      }
      if (e.key === 'MediaStop') {
        e.preventDefault();
        ctrl.stopPlayback();
        return;
      }
      if (e.key === 'MediaTrackNext') {
        e.preventDefault();
        ctrl.nextTrack();
        return;
      }
      if (e.key === 'MediaTrackPrevious') {
        e.preventDefault();
        ctrl.prevTrack();
        return;
      }
      if (e.key === 'MediaFastForward') {
        e.preventDefault();
        const dur = ctrl.currentTrack?.duration || ctrl.activePlayer?.duration || 0;
        const nextSec = Math.min(dur || 99999, (ctrl.activePlayer?.time ?? 0) + 15);
        ctrl.seekTo(nextSec);
        return;
      }
      if (e.key === 'MediaRewind') {
        e.preventDefault();
        const prevSec = Math.max(0, (ctrl.activePlayer?.time ?? 0) - 15);
        ctrl.seekTo(prevSec);
        return;
      }
      if (e.key === 'AudioVolumeUp') {
        e.preventDefault();
        ctrl.setVolume((ctrl.activePlayer?.volume ?? 50) + 5);
        return;
      }
      if (e.key === 'AudioVolumeDown') {
        e.preventDefault();
        ctrl.setVolume((ctrl.activePlayer?.volume ?? 50) - 5);
        return;
      }
      if (e.key === 'AudioVolumeMute') {
        e.preventDefault();
        ctrl.toggleMute();
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [connectOpen, ctrl, kioskOpen, playlistTarget, powerModalOpen, zonesDrawerOpen]);

  const activeArt = ctrl.currentTrack ? ctrl.getArtworkFor(ctrl.currentTrack) : undefined;

  const toggleAlbumFavorite = (album: AlbumItem) => {
    ctrl.toggleMediaFavorite({
      kind: 'album',
      targetId: album.id,
      title: album.title,
      subtitle: `${album.artist}${album.year ? ` · ${album.year}` : ''}`,
      artworkUrl: album.artworkUrl,
      coverId: album.coverId,
      hasCoverArt: album.hasCoverArt,
      year: album.year,
      genre: album.genre,
      spec: album.formatSummary || (album.isHiRes ? 'Hi-Res Lossless' : undefined),
      album,
    });
  };

  const toggleTrackFavorite = (track: AudioTrack) => {
    ctrl.toggleMediaFavorite({
      kind: 'track',
      targetId: track.id,
      title: track.title,
      subtitle: `${track.artist}${track.album ? ` · ${track.album}` : ''}`,
      artworkUrl: track.artworkUrl,
      coverId: track.coverId,
      hasCoverArt: track.hasCoverArt,
      year: track.year,
      genre: track.genre,
      spec: track.format,
      url: track.url,
      track,
    });
  };

  const toggleFolderFavorite = (item: FolderItem) => {
    ctrl.toggleMediaFavorite({
      kind: 'folder',
      targetId: item.id,
      title: item.name,
      subtitle: item.type === 'folder' ? 'Music Folder' : 'Folder Track',
      spec: item.formatBadge,
      url: item.url,
      folder: item,
    });
  };

  const togglePlaylistFavorite = (playlist: PlaylistItem) => {
    ctrl.toggleMediaFavorite({
      kind: 'playlist',
      targetId: playlist.id,
      title: playlist.name,
      subtitle: 'Daphile Playlist',
      url: playlist.url,
      playlist,
    });
  };

  const handleAddTargetToPlaylist = async (playlistId: string) => {
    if (!playlistTarget) return;
    if (playlistTarget.kind === 'album') {
      await ctrl.addAlbumToCustomPlaylist(playlistId, playlistTarget.album);
    } else if (playlistTarget.kind === 'track') {
      ctrl.addTracksToCustomPlaylist(playlistId, [ctrl.audioTrackToCustomTrack(playlistTarget.track)]);
    } else {
      await ctrl.addFolderItemToCustomPlaylist(playlistId, playlistTarget.folder);
    }
  };

  const handleCreatePlaylistAndAdd = async (playlistName: string) => {
    const created = ctrl.createCustomPlaylist(playlistName);
    if (created) {
      await handleAddTargetToPlaylist(created.id);
    }
  };

  return (
    <div className="h-dvh w-screen overflow-hidden flex flex-col bg-zinc-50 dark:bg-[#0D0F12] text-zinc-900 dark:text-zinc-100 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        onOpenConnect={() => setConnectOpen(true)}
        onOpenZonesDrawer={() => setZonesDrawerOpen(true)}
        isLiveConnected={ctrl.activeProfile.mode !== 'demo'}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        <div className="hidden md:flex">
          <Sidebar
            profiles={ctrl.profiles}
            activeProfile={ctrl.activeProfile}
            onSelectProfile={ctrl.setActiveProfileId}
            players={ctrl.players}
            activePlayerId={ctrl.activePlayerId}
            onSelectPlayer={ctrl.setActivePlayerId}
            onTogglePower={ctrl.togglePlayerPower}
            onSyncPlayer={ctrl.syncPlayerTo}
            audioOptions={ctrl.audioOptions}
            serverSummary={ctrl.serverSummary}
            onRescan={() => ctrl.triggerRescan('new')}
            isDark={isDark}
            onToggleTheme={() => setIsDark((d) => !d)}
            onOpenPowerMenu={() => setPowerModalOpen(true)}
          />
        </div>

        {/* Slide-over Sidebar Drawer for narrow TV / mobile viewports (< md) */}
        {zonesDrawerOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Audio Zones and Server"
            className="fixed inset-0 z-50 md:hidden flex"
          >
            <div
              className="fixed inset-0 bg-black/60"
              onClick={() => setZonesDrawerOpen(false)}
              aria-hidden="true"
            />
            <div className="relative z-10 flex h-full">
              <Sidebar
                profiles={ctrl.profiles}
                activeProfile={ctrl.activeProfile}
                onSelectProfile={(id) => {
                  ctrl.setActiveProfileId(id);
                  setZonesDrawerOpen(false);
                }}
                players={ctrl.players}
                activePlayerId={ctrl.activePlayerId}
                onSelectPlayer={(id) => {
                  ctrl.setActivePlayerId(id);
                  setZonesDrawerOpen(false);
                }}
                onTogglePower={ctrl.togglePlayerPower}
                onSyncPlayer={ctrl.syncPlayerTo}
                audioOptions={ctrl.audioOptions}
                serverSummary={ctrl.serverSummary}
                onRescan={() => ctrl.triggerRescan('new')}
                isDark={isDark}
                onToggleTheme={() => setIsDark((d) => !d)}
                onOpenPowerMenu={() => {
                  setZonesDrawerOpen(false);
                  setPowerModalOpen(true);
                }}
              />
              <button
                type="button"
                onClick={() => setZonesDrawerOpen(false)}
                aria-label="Close zones menu"
                className="m-3 self-start p-2 rounded-lg bg-zinc-900/90 text-white border border-zinc-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 overflow-y-auto relative">
          {ctrl.connectionError && (
            <div className="mx-6 mt-4 p-3.5 rounded-xl border border-red-500/40 bg-red-500/10 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Unable to reach Daphile host ({ctrl.activeProfile.hostUrl}): {ctrl.connectionError}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={ctrl.refreshServer}
                  className="px-3 py-1 rounded-md bg-red-600 text-white font-semibold"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => ctrl.setActiveProfileId('reference-studio')}
                  className="px-3 py-1 rounded-md border border-red-500/40 font-medium"
                >
                  Return to Preview
                </button>
              </div>
            </div>
          )}

          {activeView === 'deck' && (
            <StudioDeckView
              player={ctrl.activePlayer}
              track={ctrl.currentTrack}
              queue={ctrl.queue}
              audioOptions={ctrl.audioOptions}
              getArtworkFor={ctrl.getArtworkFor}
              onJumpToIndex={ctrl.jumpToQueueIndex}
              onMoveQueueItem={ctrl.moveQueueItem}
              onRemoveQueueItem={ctrl.removeQueueItem}
              onClearQueue={ctrl.clearQueue}
              onSaveQueueAsPlaylist={ctrl.saveQueueAsPlaylist}
              onUpdateAudioOptions={ctrl.updateAudioOptions}
              onNavigate={setActiveView}
              onOpenKiosk={() => setKioskOpen(true)}
              onTogglePlayPause={ctrl.togglePlayPause}
              onStop={ctrl.stopPlayback}
              onPrev={ctrl.prevTrack}
              onNext={ctrl.nextTrack}
              onSeek={ctrl.seekTo}
              onVolumeChange={ctrl.setVolume}
              onToggleMute={ctrl.toggleMute}
              onCycleRepeat={ctrl.cycleRepeat}
              onCycleShuffle={ctrl.cycleShuffle}
            />
          )}

          {activeView === 'library' && (
            <LibraryView
              isDemo={ctrl.activeProfile.mode === 'demo'}
              albums={ctrl.albums}
              tracks={ctrl.tracks}
              totalTracksCount={ctrl.totalTracksCount}
              artists={ctrl.artists}
              genres={ctrl.genres}
              playlists={ctrl.playlists}
              customPlaylists={ctrl.customPlaylists}
              mediaFavorites={ctrl.mediaFavorites}
              queueLength={ctrl.queue.length}
              folderItems={ctrl.folderItems}
              folderStack={ctrl.folderStack}
              loading={ctrl.libraryLoading}
              searching={ctrl.librarySearching}
              getArtworkFor={ctrl.getArtworkFor}
              isMediaFavorited={ctrl.isMediaFavorited}
              onToggleAlbumFavorite={toggleAlbumFavorite}
              onToggleTrackFavorite={toggleTrackFavorite}
              onToggleFolderFavorite={toggleFolderFavorite}
              onTogglePlaylistFavorite={togglePlaylistFavorite}
              onRemoveMediaFavorite={ctrl.removeMediaFavorite}
              onPlayMediaFavorite={ctrl.playMediaFavorite}
              onRequestAddAlbumToPlaylist={(album) =>
                setPlaylistTarget({ kind: 'album', label: `${album.title} · ${album.artist}`, album })
              }
              onRequestAddTrackToPlaylist={(track) =>
                setPlaylistTarget({ kind: 'track', label: `${track.title} · ${track.artist}`, track })
              }
              onRequestAddFolderToPlaylist={(folder) =>
                setPlaylistTarget({ kind: 'folder', label: folder.name, folder })
              }
              onLoadAlbumTracks={ctrl.loadAlbumTracks}
              onLoadLmsPlaylistTracks={ctrl.loadLmsPlaylistTracks}
              onPlayAlbum={ctrl.playAlbum}
              onPlayTrack={ctrl.playTrackItem}
              onPlayFolderItem={ctrl.playFolderItem}
              onPlayPlaylist={ctrl.playPlaylist}
              onPlayCustomPlaylist={ctrl.playCustomPlaylist}
              onSaveQueueAsPlaylist={ctrl.saveQueueAsPlaylist}
              onCreateCustomPlaylist={(name) => ctrl.createCustomPlaylist(name)}
              onImportPlaylistContent={ctrl.importPlaylistContent}
              onRenameCustomPlaylist={ctrl.renameCustomPlaylist}
              onDeleteCustomPlaylist={ctrl.deleteCustomPlaylist}
              onMoveTrackInCustomPlaylist={ctrl.moveTrackInCustomPlaylist}
              onRemoveTrackFromCustomPlaylist={ctrl.removeTrackFromCustomPlaylist}
              onAppendQueueToCustomPlaylist={ctrl.appendCurrentQueueToCustomPlaylist}
              onCloneLmsPlaylist={ctrl.importLmsPlaylistToCustom}
              onDeleteLmsPlaylist={ctrl.deleteLmsServerPlaylist}
              onRenameLmsPlaylist={ctrl.renameLmsServerPlaylist}
              onOpenFolder={ctrl.openFolder}
              onEnsureFoldersLoaded={ctrl.ensureFoldersLoaded}
              onSearchLibrary={ctrl.searchLibrary}
              onLoadMoreTracks={ctrl.loadMoreTracks}
            />
          )}

          {activeView === 'folders' && (
            <MusicFoldersView
              folderItems={ctrl.folderItems}
              folderStack={ctrl.folderStack}
              loading={ctrl.libraryLoading}
              isFolderFavorited={(folderId) => ctrl.isMediaFavorited('folder', folderId)}
              onToggleFavoriteFolderItem={toggleFolderFavorite}
              onAddFolderItemToPlaylist={(folder) =>
                setPlaylistTarget({ kind: 'folder', label: folder.name, folder })
              }
              onOpenFolder={ctrl.openFolder}
              onPlayFolderItem={ctrl.playFolderItem}
              onRefresh={ctrl.refreshFolders}
            />
          )}

          {activeView === 'audio' && (
            <AudioOptionsView
              options={ctrl.audioOptions}
              track={ctrl.currentTrack}
              dacLabel={ctrl.activePlayer?.dacLabel || 'DAC Endpoint'}
              onUpdate={ctrl.updateAudioOptions}
              onApplyPreset={ctrl.applyAudioPreset}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'radio' && (
            <RadioStreamsView
              favorites={ctrl.favorites}
              onPlayStream={ctrl.playStreamUrl}
              onSaveStream={ctrl.addCustomFavorite}
              onDeleteStream={ctrl.deleteCustomFavorite}
              onUpdateStream={ctrl.updateCustomFavorite}
              onToggleFavorite={ctrl.toggleRadioFavorite}
            />
          )}

          {activeView === 'tunein' && (
            <TuneInView
              favorites={ctrl.favorites}
              onPlayStream={ctrl.playStreamUrl}
              onSaveStream={ctrl.addCustomFavorite}
              onDeleteStream={ctrl.deleteCustomFavorite}
            />
          )}

          {activeView === 'plugins' && (
            <PluginsView
              isDemo={ctrl.activeProfile.mode === 'demo'}
              plugins={ctrl.plugins}
              pluginsLoading={ctrl.pluginsLoading}
              onRefreshPlugins={ctrl.refreshPlugins}
              onBrowsePlugin={ctrl.browsePluginItems}
              onPlayPluginItem={ctrl.playPluginMedia}
            />
          )}

          {activeView === 'system' && (
            <SystemDiagnosticsView
              profiles={ctrl.profiles}
              activeProfile={ctrl.activeProfile}
              serverSummary={ctrl.serverSummary}
              players={ctrl.players}
              activePlayerId={ctrl.activePlayerId}
              onSelectProfile={ctrl.setActiveProfileId}
              onDeleteProfile={ctrl.deleteProfile}
              onOpenConnectModal={() => setConnectOpen(true)}
              onTriggerRescan={ctrl.triggerRescan}
              onSyncPlayer={ctrl.syncPlayerTo}
            />
          )}

          {ctrl.toastMessage && (
            <div
              role="status"
              aria-live="polite"
              className={`fixed bottom-24 right-6 z-40 px-4 py-2.5 rounded-lg border shadow-lg text-xs font-medium flex items-center gap-2 max-w-md ${
                ctrl.toastType === 'error'
                  ? 'border-red-500/50 bg-red-950/90 text-red-100'
                  : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#181C23] text-zinc-900 dark:text-zinc-100'
              }`}
            >
              {ctrl.toastType === 'error' && (
                <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
              )}
              <span>{ctrl.toastMessage}</span>
            </div>
          )}
        </main>
      </div>

      {activeView !== 'deck' && (
        <TransportBar
          variant="footer"
          player={ctrl.activePlayer}
          track={ctrl.currentTrack}
          artworkSrc={activeArt}
          audioOptions={ctrl.audioOptions}
          onTogglePlayPause={ctrl.togglePlayPause}
          onStop={ctrl.stopPlayback}
          onPrev={ctrl.prevTrack}
          onNext={ctrl.nextTrack}
          onSeek={ctrl.seekTo}
          onVolumeChange={ctrl.setVolume}
          onToggleMute={ctrl.toggleMute}
          onCycleRepeat={ctrl.cycleRepeat}
          onCycleShuffle={ctrl.cycleShuffle}
          onOpenDeck={() => setActiveView('deck')}
        />
      )}

      <ConnectionModal
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        activeProfile={ctrl.activeProfile}
        onSaveProfile={ctrl.saveAndActivateProfile}
      />

      <ServerPowerModal
        open={powerModalOpen}
        onClose={() => setPowerModalOpen(false)}
        activeProfile={ctrl.activeProfile}
        onTriggerPower={ctrl.triggerServerPower}
      />

      <AddToPlaylistModal
        open={playlistTarget !== null}
        targetLabel={playlistTarget?.label || ''}
        playlists={ctrl.customPlaylists}
        onClose={() => setPlaylistTarget(null)}
        onSelectPlaylist={handleAddTargetToPlaylist}
        onCreateAndAdd={handleCreatePlaylistAndAdd}
      />

      <KioskDisplayOverlay
        open={kioskOpen}
        onClose={() => setKioskOpen(false)}
        player={ctrl.activePlayer}
        track={ctrl.currentTrack}
        queue={ctrl.queue}
        audioOptions={ctrl.audioOptions}
        artworkSrc={activeArt}
        onTogglePlayPause={ctrl.togglePlayPause}
        onStop={ctrl.stopPlayback}
        onPrev={ctrl.prevTrack}
        onNext={ctrl.nextTrack}
        onSeek={ctrl.seekTo}
        onVolumeChange={ctrl.setVolume}
        onToggleMute={ctrl.toggleMute}
        onCycleRepeat={ctrl.cycleRepeat}
        onCycleShuffle={ctrl.cycleShuffle}
      />
    </div>
  );
}
