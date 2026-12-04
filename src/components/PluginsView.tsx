import {
  ArrowLeft,
  ChevronRight,
  Disc3,
  FolderOpen,
  ListPlus,
  Loader2,
  Music2,
  Play,
  Plug,
  Radio,
  RefreshCw,
  Search,
  SkipForward,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { LmsPluginApp, LmsPluginItem } from '../types/daphile';

interface PluginsViewProps {
  isDemo: boolean;
  plugins: LmsPluginApp[];
  pluginsLoading: boolean;
  onRefreshPlugins: () => Promise<LmsPluginApp[]>;
  onBrowsePlugin: (
    plugin: LmsPluginApp,
    opts?: {
      itemId?: string;
      search?: string;
      cmd?: string[];
      params?: Record<string, string | number>;
    }
  ) => Promise<{ items: LmsPluginItem[]; title?: string }>;
  onPlayPluginItem: (
    plugin: LmsPluginApp,
    item: LmsPluginItem,
    mode: 'load' | 'add' | 'insert'
  ) => void;
}

interface CrumbEntry {
  label: string;
  itemId?: string;
  cmd?: string[];
  params?: Record<string, string | number>;
  search?: string;
}

function PluginGlyph({ pluginId, className = 'w-4 h-4' }: { pluginId: string; className?: string }) {
  const id = pluginId.toLowerCase();
  if (id === 'youtube') return <Play className={className} />;
  if (id === 'spotty' || id === 'spotify') return <Music2 className={className} />;
  if (id === 'soundcloud') return <Radio className={className} />;
  if (id === 'tidal' || id === 'qobuz') return <Disc3 className={className} />;
  return <Plug className={className} />;
}

export function PluginsView({
  isDemo,
  plugins,
  pluginsLoading,
  onRefreshPlugins,
  onBrowsePlugin,
  onPlayPluginItem,
}: PluginsViewProps) {
  const [selectedId, setSelectedId] = useState<string>(() => plugins[0]?.id ?? '');
  const [stack, setStack] = useState<CrumbEntry[]>([]);
  const [items, setItems] = useState<LmsPluginItem[]>([]);
  const [rootSearchItem, setRootSearchItem] = useState<LmsPluginItem | null>(null);
  const [activeSearchTarget, setActiveSearchTarget] = useState<LmsPluginItem | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingItems, setLoadingItems] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const requestSeqRef = useRef(0);

  const selectedPlugin =
    plugins.find((p) => p.id === selectedId) || plugins[0] || null;

  useEffect(() => {
    if (plugins.length === 0) {
      setSelectedId('');
      setStack([]);
      setItems([]);
      return;
    }
    if (!plugins.some((p) => p.id === selectedId)) {
      setSelectedId(plugins[0].id);
    }
  }, [plugins, selectedId]);

  const loadLevel = useCallback(
    async (plugin: LmsPluginApp, nextStack: CrumbEntry[], isRootLoad = false) => {
      const seq = ++requestSeqRef.current;
      const top = nextStack[nextStack.length - 1];
      setLoadingItems(true);
      setBrowseError(null);
      try {
        const res = await onBrowsePlugin(plugin, {
          itemId: top?.itemId,
          cmd: top?.cmd,
          params: top?.params,
          search: top?.search,
        });
        if (seq !== requestSeqRef.current) return;
        setItems(res.items);
        if (isRootLoad) {
          const searchNode = res.items.find((it) => it.type === 'search') || null;
          setRootSearchItem(searchNode);
          setActiveSearchTarget(searchNode);
        }
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setBrowseError(
          err instanceof Error ? err.message : `Failed to load items from ${plugin.name}`
        );
        setItems([]);
      } finally {
        if (seq === requestSeqRef.current) {
          setLoadingItems(false);
        }
      }
    },
    [onBrowsePlugin]
  );

  // Load root level whenever selected plugin changes
  useEffect(() => {
    if (!selectedPlugin) return;
    const initialStack: CrumbEntry[] = [{ label: selectedPlugin.name }];
    setStack(initialStack);
    setSearchQuery('');
    setRootSearchItem(null);
    setActiveSearchTarget(null);
    loadLevel(selectedPlugin, initialStack, true);
  }, [selectedPlugin, loadLevel]);

  const handleOpenItem = (item: LmsPluginItem) => {
    if (!selectedPlugin) return;
    if (item.type === 'search') {
      setActiveSearchTarget(item);
      searchInputRef.current?.focus();
      return;
    }
    if (!item.hasItems) return;

    const nextEntry: CrumbEntry = {
      label: item.name,
      itemId: item.params?.item_id !== undefined ? String(item.params.item_id) : item.id,
      cmd: item.cmd,
      params: item.params,
    };
    const nextStack = [...stack, nextEntry];
    setStack(nextStack);
    loadLevel(selectedPlugin, nextStack, false);
  };

  const handleJumpCrumb = (index: number) => {
    if (!selectedPlugin || index < 0 || index >= stack.length) return;
    const nextStack = stack.slice(0, index + 1);
    setStack(nextStack);
    if (index === 0) {
      setSearchQuery('');
      setActiveSearchTarget(rootSearchItem);
    }
    loadLevel(selectedPlugin, nextStack, index === 0);
  };

  const handleGoBack = () => {
    if (stack.length <= 1) return;
    handleJumpCrumb(stack.length - 2);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPlugin) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      handleJumpCrumb(0);
      return;
    }

    const target =
      activeSearchTarget ||
      items.find((it) => it.type === 'search') ||
      rootSearchItem;

    const searchEntry: CrumbEntry = target
      ? {
          label: `Search: "${trimmed}"`,
          itemId: target.params?.item_id !== undefined ? String(target.params.item_id) : target.id,
          cmd: target.cmd,
          params: target.params,
          search: trimmed,
        }
      : {
          label: `Search: "${trimmed}"`,
          search: trimmed,
        };

    const nextStack = [{ label: selectedPlugin.name }, searchEntry];
    setStack(nextStack);
    loadLevel(selectedPlugin, nextStack, false);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    handleJumpCrumb(0);
  };

  return (
    <div className="p-3 sm:p-4 lg:p-6 max-w-[1440px] mx-auto space-y-4 lg:space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100">
            Installed LMS Plugins
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Browse, search, and queue streams from YouTube, Spotify, SoundCloud, TIDAL, Qobuz, and other apps enabled on Daphile.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onRefreshPlugins()}
          disabled={pluginsLoading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-amber-500"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${pluginsLoading ? 'animate-spin' : ''}`} />
          Refresh Plugins
        </button>
      </div>

      {/* Installed Plugins Selector */}
      {plugins.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
          {plugins.map((plugin) => {
            const active = selectedPlugin?.id === plugin.id;
            return (
              <button
                key={plugin.id}
                type="button"
                onClick={() => setSelectedId(plugin.id)}
                className={`text-left rounded-xl border p-3.5 transition-colors flex items-center gap-3 focus-visible:outline-2 focus-visible:outline-amber-500 ${
                  active
                    ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-500/10'
                    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] hover:border-zinc-300 dark:hover:border-zinc-700'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 overflow-hidden border ${
                    active
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {plugin.iconUrl ? (
                    <img
                      src={plugin.iconUrl}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <PluginGlyph pluginId={plugin.id} className="w-4 h-4" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {plugin.name}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                    {plugin.cmd}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-6 text-center space-y-3">
          <Plug className="w-7 h-7 mx-auto text-zinc-400" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {pluginsLoading ? 'Scanning Daphile for installed plugins...' : 'No Streaming Plugins Detected'}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-lg mx-auto">
              Enable YouTube, Spotty (Spotify), SoundCloud, TIDAL, or Qobuz inside Daphile / LMS Settings → Plugins, then click Scan Again.
            </p>
          </div>
          {!pluginsLoading && (
            <button
              type="button"
              onClick={() => onRefreshPlugins()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Scan Again
            </button>
          )}
        </div>
      )}

      {/* Plugin Content Browser */}
      {selectedPlugin && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] overflow-hidden">
          {/* Toolbar: Breadcrumbs + Search */}
          <div className="p-3.5 sm:p-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              {stack.length > 1 && (
                <button
                  type="button"
                  onClick={handleGoBack}
                  aria-label="Go back"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 shrink-0 focus-visible:outline-2 focus-visible:outline-amber-500"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
              )}

              <nav className="flex items-center gap-1 text-xs overflow-x-auto no-scrollbar min-w-0" aria-label="Plugin path">
                {stack.map((crumb, idx) => {
                  const isLast = idx === stack.length - 1;
                  return (
                    <div key={`${crumb.label}-${idx}`} className="flex items-center gap-1 shrink-0">
                      {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />}
                      <button
                        type="button"
                        onClick={() => handleJumpCrumb(idx)}
                        className={`px-1.5 py-0.5 rounded transition-colors focus-visible:outline-2 focus-visible:outline-amber-500 ${
                          isLast
                            ? 'font-semibold text-zinc-900 dark:text-zinc-100'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                        }`}
                      >
                        {crumb.label}
                      </button>
                    </div>
                  );
                })}
              </nav>

              {isDemo && (
                <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400 shrink-0">
                  · Preview Catalog
                </span>
              )}
            </div>

            <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 w-full lg:w-auto lg:min-w-[320px]">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search inside ${selectedPlugin.name}...`}
                  className="w-full pl-8 pr-8 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-[#0D0F13] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 hover:opacity-90 shrink-0 focus-visible:outline-2 focus-visible:outline-amber-500"
              >
                Search
              </button>
            </form>
          </div>

          {/* Items List */}
          {loadingItems ? (
            <div className="py-12 flex items-center justify-center gap-2.5 text-xs text-zinc-500 dark:text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
              <span>Loading {selectedPlugin.name} items...</span>
            </div>
          ) : browseError ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-xs text-red-600 dark:text-red-400">{browseError}</p>
              <button
                type="button"
                onClick={() => loadLevel(selectedPlugin, stack, stack.length === 1)}
                className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                Retry
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No items returned at this level. Try navigating back or searching inside {selectedPlugin.name}.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {items.map((item) => {
                const canOpen = item.hasItems || item.type === 'search';
                const canPlay = item.isAudio || item.type === 'audio' || item.type === 'playlist';

                return (
                  <div
                    key={item.id}
                    className="px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => (canOpen ? handleOpenItem(item) : canPlay ? onPlayPluginItem(selectedPlugin, item, 'load') : undefined)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-amber-500 rounded"
                    >
                      <div className="w-10 h-10 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] flex items-center justify-center shrink-0 overflow-hidden text-zinc-500 dark:text-zinc-400">
                        {item.iconUrl ? (
                          <img src={item.iconUrl} alt="" className="w-full h-full object-cover" />
                        ) : item.type === 'search' ? (
                          <Search className="w-4 h-4 text-amber-500" />
                        ) : item.hasItems && !canPlay ? (
                          <FolderOpen className="w-4 h-4 text-amber-500" />
                        ) : (
                          <Music2 className="w-4 h-4" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {item.name}
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                          {item.subtitle ||
                            (item.type === 'search'
                              ? 'Search prompt'
                              : item.hasItems && !canPlay
                              ? 'Folder / Category'
                              : `${selectedPlugin.name} Stream`)}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      {item.type === 'search' && (
                        <button
                          type="button"
                          onClick={() => handleOpenItem(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-amber-500"
                        >
                          <Search className="w-3.5 h-3.5" />
                          Search
                        </button>
                      )}

                      {item.type !== 'search' && item.hasItems && (
                        <button
                          type="button"
                          onClick={() => handleOpenItem(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-amber-500"
                        >
                          Open
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {canPlay && (
                        <>
                          <button
                            type="button"
                            onClick={() => onPlayPluginItem(selectedPlugin, item, 'load')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-amber-500"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            Play
                          </button>
                          <button
                            type="button"
                            onClick={() => onPlayPluginItem(selectedPlugin, item, 'insert')}
                            title="Play next"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-amber-500"
                          >
                            <SkipForward className="w-3.5 h-3.5" />
                            Next
                          </button>
                          <button
                            type="button"
                            onClick={() => onPlayPluginItem(selectedPlugin, item, 'add')}
                            title="Append to queue"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-amber-500"
                          >
                            <ListPlus className="w-3.5 h-3.5" />
                            Queue
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
