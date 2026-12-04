import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  Moon,
  Power,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  DaphileHostProfile,
  ServerPowerAction,
  ServerPowerResult,
} from '../types/daphile';

interface ServerPowerModalProps {
  open: boolean;
  onClose: () => void;
  activeProfile: DaphileHostProfile;
  onTriggerPower: (action: ServerPowerAction) => Promise<ServerPowerResult>;
}

export function ServerPowerModal({
  open,
  onClose,
  activeProfile,
  onTriggerPower,
}: ServerPowerModalProps) {
  const [pendingAction, setPendingAction] = useState<ServerPowerAction | null>(null);
  const [result, setResult] = useState<ServerPowerResult | null>(null);

  useEffect(() => {
    if (!open) {
      setPendingAction(null);
      setResult(null);
    }
  }, [open]);

  if (!open) return null;

  const handleAction = async (action: ServerPowerAction) => {
    if (pendingAction) return;
    setPendingAction(action);
    setResult(null);
    try {
      const res = await onTriggerPower(action);
      if (res.ok) {
        onClose();
        return;
      }
      setResult(res);
    } finally {
      setPendingAction(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="power-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pendingAction) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#14171D] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
              <Power className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="power-modal-title"
                className="text-sm font-semibold text-zinc-900 dark:text-zinc-100"
              >
                Daphile System Power
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate font-mono">
                {activeProfile.mode === 'demo'
                  ? 'Preview Mode · Reference Rig'
                  : `${activeProfile.name} · ${activeProfile.hostUrl}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(pendingAction)}
            aria-label="Close power dialog"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: 4 Multifunction Power Controls */}
        <div className="p-5 space-y-4">
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Choose a power action for your Daphile server or cancel to return safely.
          </p>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={Boolean(pendingAction)}
              onClick={() => void handleAction('shutdown')}
              className="flex flex-col items-start gap-1.5 p-3.5 rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-left transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-red-500"
            >
              <div className="flex items-center justify-between w-full">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-300">
                  {pendingAction === 'shutdown' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Power className="w-4 h-4" />
                  )}
                  Shutdown
                </span>
              </div>
              <span className="text-[11px] text-red-600/80 dark:text-red-300/75">
                Power off Daphile host
              </span>
            </button>

            <button
              type="button"
              disabled={Boolean(pendingAction)}
              onClick={() => void handleAction('restart')}
              className="flex flex-col items-start gap-1.5 p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-left transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              <div className="flex items-center justify-between w-full">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                  {pendingAction === 'restart' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RotateCcw className="w-4 h-4" />
                  )}
                  Restart
                </span>
              </div>
              <span className="text-[11px] text-amber-700/80 dark:text-amber-300/75">
                Reboot Daphile system
              </span>
            </button>

            <button
              type="button"
              disabled={Boolean(pendingAction)}
              onClick={() => void handleAction('suspend')}
              className="flex flex-col items-start gap-1.5 p-3.5 rounded-xl border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-left transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-sky-500"
            >
              <div className="flex items-center justify-between w-full">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300">
                  {pendingAction === 'suspend' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Moon className="w-4 h-4" />
                  )}
                  Suspend
                </span>
              </div>
              <span className="text-[11px] text-sky-700/80 dark:text-sky-300/75">
                Low-power sleep / standby
              </span>
            </button>

            <button
              type="button"
              disabled={Boolean(pendingAction)}
              onClick={onClose}
              className="flex flex-col items-start gap-1.5 p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-[#1A1E26] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              <div className="flex items-center justify-between w-full">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                  <X className="w-4 h-4" />
                  Cancel
                </span>
              </div>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Keep Daphile running
              </span>
            </button>
          </div>

          {/* Feedback & Fallback Actions if SrvrPowerCtrl is not installed */}
          {result && !result.ok && (
            <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs space-y-2.5">
              <div className="flex items-start gap-2 text-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                <div className="space-y-1">
                  <p className="font-semibold">OS Power Plugin Not Detected</p>
                  <p className="text-[11px] leading-relaxed opacity-90">
                    {result.error}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={Boolean(pendingAction)}
                  onClick={() => void handleAction('restart_lms')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors disabled:opacity-50"
                >
                  {pendingAction === 'restart_lms' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  Restart Media Server (LMS)
                </button>

                {result.daphileWebUrl && (
                  <a
                    href={result.daphileWebUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#171B21] text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open Daphile Web Console
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
