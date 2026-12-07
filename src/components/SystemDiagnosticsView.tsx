import {
  AudioWaveform,
  Download,
  HardDrive,
  Link2,
  Package,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Unlink,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  APP_VERSION,
  type DaphileHostProfile,
  type DaphilePlayer,
  type ServerSummary,
} from '../types/daphile';
import { isCapacitorNative, isElectronApp, isLmsSkinHosted } from '../utils/lanBridge';

interface SystemDiagnosticsViewProps {
  profiles: DaphileHostProfile[];
  activeProfile: DaphileHostProfile;
  serverSummary: ServerSummary;
  players: DaphilePlayer[];
  activePlayerId: string;
  onSelectProfile: (id: string) => void;
  onDeleteProfile: (id: string) => void;
  onOpenConnectModal: () => void;
  onTriggerRescan: (type: 'new' | 'full' | 'playlists') => void;
  onSyncPlayer: (slaveId: string, masterId: string | null) => void;
}

type TestToneKind = 'off' | 'sine1k' | 'sine440' | 'pink' | 'left' | 'right';

export function SystemDiagnosticsView({
  profiles,
  activeProfile,
  serverSummary,
  players,
  activePlayerId,
  onSelectProfile,
  onDeleteProfile,
  onOpenConnectModal,
  onTriggerRescan,
  onSyncPlayer,
}: SystemDiagnosticsViewProps) {
  const [activeTone, setActiveTone] = useState<TestToneKind>('off');
  const audioCtxRef = useRef<AudioContext | null>(null);
  const stopNodeRef = useRef<(() => void) | null>(null);

  const stopTestTone = () => {
    if (stopNodeRef.current) {
      stopNodeRef.current();
      stopNodeRef.current = null;
    }
    setActiveTone('off');
  };

  useEffect(() => {
    return () => {
      if (stopNodeRef.current) stopNodeRef.current();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const playTestTone = async (kind: TestToneKind) => {
    if (activeTone === kind || kind === 'off') {
      stopTestTone();
      return;
    }
    stopTestTone();

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.08;
    masterGain.connect(ctx.destination);

    if (kind === 'pink') {
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = buffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.04;
        b6 = white * 0.115926;
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(masterGain);
      src.start();
      stopNodeRef.current = () => {
        src.stop();
        src.disconnect();
        masterGain.disconnect();
      };
    } else {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = kind === 'sine440' ? 440 : 1000;

      if (kind === 'left' || kind === 'right') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = kind === 'left' ? -1 : 1;
        osc.connect(panner);
        panner.connect(masterGain);
        osc.start();
        stopNodeRef.current = () => {
          osc.stop();
          osc.disconnect();
          panner.disconnect();
          masterGain.disconnect();
        };
      } else {
        osc.connect(masterGain);
        osc.start();
        stopNodeRef.current = () => {
          osc.stop();
          osc.disconnect();
          masterGain.disconnect();
        };
      }
    }

    setActiveTone(kind);
  };

  return (
    <div className="p-3 sm:p-4 lg:p-6 max-w-[1440px] mx-auto space-y-4 lg:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100">
              System, Storage & Multi-Room Sync
            </h1>
            <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
              Duffy Deck v{APP_VERSION}
            </span>
          </div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Manage Daphile host profiles, trigger LMS library indexing, group multi-room endpoints, and run reference test signals.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenConnectModal}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Daphile Host
        </button>
      </div>

      {/* Server Library Totals Row */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 space-y-1">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Server Firmware</div>
          <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
            {serverSummary.version}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 space-y-1">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Indexed Albums</div>
          <div className="text-xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {serverSummary.totalAlbums.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 space-y-1">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Indexed Tracks</div>
          <div className="text-xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {serverSummary.totalSongs.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 space-y-1">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Last Scan</div>
          <div className="text-sm font-mono text-zinc-900 dark:text-zinc-100 truncate">
            {serverSummary.lastScanLabel}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Saved Daphile Hosts */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-zinc-100 dark:border-zinc-800 pb-3">
            <Server className="w-4 h-4 text-amber-500" />
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Saved Daphile Host Profiles
            </h2>
          </div>

          <div className="space-y-2">
            {profiles.map((prof) => {
              const isActive = prof.id === activeProfile.id;
              return (
                <div
                  key={prof.id}
                  className={`flex items-center justify-between gap-3 p-3 rounded-lg border ${
                    isActive
                      ? 'border-amber-500 bg-amber-500/8'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#0D0F13]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectProfile(prof.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {prof.name}
                    </div>
                    <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400 truncate">
                      {prof.mode === 'demo'
                        ? 'Offline Reference Studio'
                        : `${prof.hostUrl} · ${
                            prof.mode === 'proxy'
                              ? 'Server Relay'
                              : prof.mode === 'bridge'
                              ? 'Local LAN Bridge'
                              : 'Direct Browser'
                          }`}
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    {isActive && (
                      <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                        Active
                      </span>
                    )}
                    {prof.mode !== 'demo' && (
                      <button
                        type="button"
                        onClick={() => onDeleteProfile(prof.id)}
                        aria-label={`Remove ${prof.name}`}
                        className="p-1.5 text-zinc-400 hover:text-red-500"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Library Indexing & Storage Rescan */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-zinc-100 dark:border-zinc-800 pb-3">
            <HardDrive className="w-4 h-4 text-amber-500" />
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Library Indexing & Storage Rescan
            </h2>
          </div>

          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Trigger Lyrion/Daphile media scanner tasks across mounted USB drives, internal NVMe music shares, and SMB/NFS network mounts.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              disabled={serverSummary.rescanning}
              onClick={() => onTriggerRescan('new')}
              className="flex flex-col items-start gap-1 p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] hover:border-amber-500/60 text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                <RefreshCw className={`w-3.5 h-3.5 ${serverSummary.rescanning ? 'animate-spin' : ''}`} />
                New & Changed
              </div>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Fast incremental scan
              </span>
            </button>

            <button
              type="button"
              disabled={serverSummary.rescanning}
              onClick={() => onTriggerRescan('full')}
              className="flex flex-col items-start gap-1 p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] hover:border-amber-500/60 text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                <RefreshCw className="w-3.5 h-3.5" />
                Wipe & Rescan
              </div>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Rebuild full tag cache
              </span>
            </button>

            <button
              type="button"
              disabled={serverSummary.rescanning}
              onClick={() => onTriggerRescan('playlists')}
              className="flex flex-col items-start gap-1 p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0F13] hover:border-amber-500/60 text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                <RefreshCw className="w-3.5 h-3.5" />
                Playlists Only
              </div>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Refresh M3U / PLS files
              </span>
            </button>
          </div>
        </section>

        {/* Multi-Room Clock Sync Matrix */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-zinc-100 dark:border-zinc-800 pb-3">
            <Link2 className="w-4 h-4 text-amber-500" />
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Multi-Room Endpoint Sync
            </h2>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {players.map((p) => {
              const isMaster = p.playerid === activePlayerId;
              const isSynced = Boolean(p.syncMaster);
              return (
                <div key={p.playerid} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {p.name}
                    </div>
                    <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400 truncate">
                      {p.model} · {p.ip || p.playerid}
                    </div>
                  </div>
                  {isMaster ? (
                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      Active Master
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSyncPlayer(p.playerid, isSynced ? null : activePlayerId)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        isSynced
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-400'
                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {isSynced ? (
                        <>
                          <Unlink className="w-3.5 h-3.5" />
                          Unsync
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3.5 h-3.5" />
                          Sync to Active
                        </>
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Browser Reference Calibration Tone Generator */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
            <div className="flex items-center gap-2">
              <AudioWaveform className="w-4 h-4 text-amber-500" />
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Local Reference Calibration Signals
              </h2>
            </div>
            {activeTone !== 'off' && (
              <button
                type="button"
                onClick={stopTestTone}
                className="inline-flex items-center gap-1 text-xs font-semibold text-red-500 hover:underline"
              >
                <VolumeX className="w-3.5 h-3.5" />
                Stop Tone
              </button>
            )}
          </div>

          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Generate low-level Web Audio test tones on this workstation to verify stereo channel mapping, headphone balance, or room sweep levels.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {(
              [
                { id: 'sine1k', label: '1 kHz Sine' },
                { id: 'sine440', label: '440 Hz Tone' },
                { id: 'pink', label: 'Pink Noise' },
                { id: 'left', label: 'Left Channel' },
                { id: 'right', label: 'Right Channel' },
              ] as { id: TestToneKind; label: string }[]
            ).map((tone) => (
              <button
                key={tone.id}
                type="button"
                onClick={() => playTestTone(tone.id)}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  activeTone === tone.id
                    ? 'bg-amber-500 text-zinc-950 border-amber-500'
                    : 'bg-zinc-50 dark:bg-[#0D0F13] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
                {tone.label}
              </button>
            ))}
          </div>
        </section>
      </div>

      {!isCapacitorNative() && !isElectronApp() && !isLmsSkinHosted() && (
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-amber-500" />
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Export Daphile Skin Plugin, macOS App & Android APK Source
              </h2>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Download the installable Daphile/LMS Skin plugin archive (<code className="font-mono">PhileDeck-plugin.zip</code>) or the full project source bundle (<code className="font-mono">philedeck-source.tar.gz</code>) with <code className="font-mono">PACKAGING.md</code> instructions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href="/api/export/PhileDeck-plugin.zip"
              download="PhileDeck-plugin.zip"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Daphile Skin (.zip)
            </a>
            <a
              href="/api/export/RadioParadiseStreams-plugin.zip"
              download="RadioParadiseStreams-plugin.zip"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Radio Paradise Plugin (.zip)
            </a>
            <a
              href="/api/export/SmartLibraryIndexer-plugin.zip"
              download="SmartLibraryIndexer-plugin.zip"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Smart Library Indexer (.zip)
            </a>
            <a
              href="/api/export/source.tar.gz"
              download="philedeck-source.tar.gz"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950 hover:opacity-90 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Project Source (.tar.gz)
            </a>
          </div>
        </section>
      )}
    </div>
  );
}
