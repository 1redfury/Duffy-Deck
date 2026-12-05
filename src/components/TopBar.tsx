import { SlidersHorizontal } from 'lucide-react';
import { useMemo } from 'react';
import type { AppView } from '../types/daphile';

interface TopBarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onOpenConnect: () => void;
  onOpenZonesDrawer?: () => void;
  isLiveConnected: boolean;
}

const NAV_ITEMS: { id: AppView; label: string }[] = [
  { id: 'deck', label: 'Studio Deck' },
  { id: 'library', label: 'Library' },
  { id: 'folders', label: 'Music Folders' },
  { id: 'audio', label: 'Audio & DSP' },
  { id: 'radio', label: 'Radio' },
  { id: 'tunein', label: 'TuneIn' },
  { id: 'plugins', label: 'Plugins' },
  { id: 'system', label: 'System' },
];

export function TopBar({
  activeView,
  onSelectView,
  onOpenConnect,
  onOpenZonesDrawer,
  isLiveConnected,
}: TopBarProps) {
  const isMacElectron = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return /Macintosh/i.test(navigator.userAgent) && /Electron/i.test(navigator.userAgent);
  }, []);

  return (
    <header
      className={`${
        isMacElectron
          ? 'h-12 [@media(min-height:760px)]:lg:h-14 pl-24 pr-4 lg:pr-6 electron-drag'
          : 'h-11 sm:h-12 [@media(min-height:760px)]:lg:h-14 px-3 sm:px-4 lg:px-6'
      } flex items-center justify-between gap-2 sm:gap-3 lg:gap-5 border-b border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#111418] shrink-0`}
    >
      {/* Zone 1: Compact Zones button (below md) + Wordmark (offset past macOS traffic lights in Electron) */}
      <div className="flex items-center gap-2 shrink-0 electron-no-drag">
        {onOpenZonesDrawer && (
          <button
            type="button"
            onClick={onOpenZonesDrawer}
            aria-label="Open Audio Zones & Server menu"
            className="md:hidden p-1.5 sm:p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => onSelectView('deck')}
          className="font-display text-base sm:text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-500 rounded"
        >
          Duffy Deck
        </button>
      </div>

      {/* Zone 2: concise single-line navigation links */}
      <nav
        className="flex items-center gap-2 sm:gap-2.5 lg:gap-4 overflow-x-auto no-scrollbar min-w-0 electron-no-drag"
        aria-label="Primary sections"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              className={`py-1.5 text-xs lg:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors focus-visible:outline-2 focus-visible:outline-amber-500 ${
                active
                  ? 'border-amber-500 text-zinc-900 dark:text-zinc-100'
                  : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: 1 primary action */}
      <div className="flex items-center shrink-0 electron-no-drag">
        <button
          type="button"
          onClick={onOpenConnect}
          className="px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-amber-500 dark:text-zinc-950 dark:hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-500"
        >
          {isLiveConnected ? 'Server Settings' : 'Connect Daphile'}
        </button>
      </div>
    </header>
  );
}
