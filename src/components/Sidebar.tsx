import { Link2, Moon, Power, RefreshCw, Speaker, Sun, Unlink } from 'lucide-react';
import type {
  AudioOptionsConfig,
  DaphileHostProfile,
  DaphilePlayer,
  ServerSummary,
} from '../types/daphile';

interface SidebarProps {
  profiles: DaphileHostProfile[];
  activeProfile: DaphileHostProfile;
  onSelectProfile: (id: string) => void;
  players: DaphilePlayer[];
  activePlayerId: string;
  onSelectPlayer: (id: string) => void;
  onTogglePower: (id: string) => void;
  onSyncPlayer: (slaveId: string, masterId: string | null) => void;
  audioOptions: AudioOptionsConfig;
  serverSummary: ServerSummary;
  onRescan: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenPowerMenu: () => void;
}

export function Sidebar({
  profiles,
  activeProfile,
  onSelectProfile,
  players,
  activePlayerId,
  onSelectPlayer,
  onTogglePower,
  onSyncPlayer,
  audioOptions,
  serverSummary,
  onRescan,
  isDark,
  onToggleTheme,
  onOpenPowerMenu,
}: SidebarProps) {
  return (
    <aside className="w-48 lg:w-56 xl:w-64 shrink-0 border-r border-zinc-200 dark:border-zinc-800/90 bg-zinc-50/70 dark:bg-[#0F1216] flex flex-col justify-between overflow-y-auto">
      <div className="p-3 lg:p-4 space-y-4 lg:space-y-5">
        {/* Host Target Selector */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              Target Server
            </h2>
            <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
              {activeProfile.mode === 'demo'
                ? 'Preview'
                : activeProfile.mode === 'proxy'
                ? 'Proxy'
                : activeProfile.mode === 'bridge'
                ? 'Bridge'
                : 'Direct'}
            </span>
          </div>
          <select
            aria-label="Active Daphile Host Profile"
            value={activeProfile.id}
            onChange={(e) => onSelectProfile(e.target.value)}
            className="w-full px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#171B21] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500/50"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate font-mono">
            {activeProfile.mode === 'demo' ? 'Built-in Reference Rig' : activeProfile.hostUrl}
          </p>
        </section>

        <div className="border-t border-zinc-200 dark:border-zinc-800/80" />

        {/* Audio Zones / Players */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              Audio Zones
            </h2>
            <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              {players.length}
            </span>
          </div>

          {players.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 py-2">
              No Squeezelite or Daphile endpoints reported.
            </p>
          ) : (
            <div className="space-y-1.5">
              {players.map((player) => {
                const isSelected = player.playerid === activePlayerId;
                const isSynced = Boolean(player.syncMaster);

                return (
                  <div
                    key={player.playerid}
                    className={`rounded-lg border transition-colors ${
                      isSelected
                        ? 'bg-white dark:bg-[#181C23] border-zinc-300 dark:border-zinc-700'
                        : 'bg-transparent border-transparent hover:bg-zinc-200/50 dark:hover:bg-zinc-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between px-2.5 py-2 gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectPlayer(player.playerid)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-amber-500 rounded"
                      >
                        <Speaker
                          className={`w-4 h-4 shrink-0 ${
                            isSelected
                              ? 'text-amber-500'
                              : 'text-zinc-400 dark:text-zinc-500'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {player.name}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate font-mono">
                            {player.power
                              ? player.mode === 'play'
                                ? 'Playing'
                                : player.mode === 'pause'
                                ? 'Paused'
                                : 'Standby'
                              : 'Powered Off'}
                            {' · '}
                            {player.volume}%
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        {players.length > 1 && player.playerid !== activePlayerId && (
                          <button
                            type="button"
                            onClick={() =>
                              onSyncPlayer(player.playerid, isSynced ? null : activePlayerId)
                            }
                            title={isSynced ? 'Unsync zone' : 'Sync with active zone'}
                            aria-label={isSynced ? 'Unsync zone' : 'Sync with active zone'}
                            className={`p-1.5 rounded-md transition-colors ${
                              isSynced
                                ? 'text-amber-500 bg-amber-500/10'
                                : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                            }`}
                          >
                            {isSynced ? (
                              <Unlink className="w-3.5 h-3.5" />
                            ) : (
                              <Link2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onTogglePower(player.playerid)}
                          title={player.power ? 'Power off zone' : 'Power on zone'}
                          aria-label={player.power ? 'Power off zone' : 'Power on zone'}
                          className={`p-1.5 rounded-md transition-colors ${
                            player.power
                              ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10'
                              : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div className="border-t border-zinc-200 dark:border-zinc-800/80" />

        {/* Output Hardware Summary */}
        <section className="space-y-1.5">
          <h2 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
            Output Stage
          </h2>
          <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
            {audioOptions.dacOutputDevice.split('—').pop()?.trim() || audioOptions.dacOutputDevice}
          </p>
          <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
            {audioOptions.bitPerfectMode ? 'Bit-Perfect Locked' : 'DSP Engine Active'}
            {' · '}
            {audioOptions.alsaBufferMs} ms
          </p>
        </section>
      </div>

      {/* Bottom Utility Actions */}
      <div className="p-3 lg:p-4 border-t border-zinc-200 dark:border-zinc-800/80 space-y-2">
        <div className="flex items-baseline justify-between gap-3 text-xs text-zinc-500 dark:text-zinc-400 pb-0.5">
          <span className="shrink-0">Library</span>
          <span className="font-mono tabular-nums text-[11px] leading-snug text-right">
            <span className="whitespace-nowrap">{serverSummary.totalAlbums.toLocaleString()} albums</span>
            <span className="mx-1 opacity-60">·</span>
            <span className="whitespace-nowrap">{serverSummary.totalSongs.toLocaleString()} tracks</span>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRescan}
            disabled={serverSummary.rescanning}
            className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#171B21] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${serverSummary.rescanning ? 'animate-spin' : ''}`} />
            {serverSummary.rescanning ? 'Scanning' : 'Rescan'}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#171B21] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenPowerMenu}
          title="Shutdown, Restart, or Suspend Daphile"
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg border border-red-500/30 bg-red-500/5 text-red-600 dark:text-red-400 hover:bg-red-500/15 hover:border-red-500/50 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-red-500"
        >
          <Power className="w-3.5 h-3.5 shrink-0" />
          <span>Power / Shutdown</span>
        </button>
      </div>
    </aside>
  );
}
