import { ArrowRight, CheckCircle2, Cpu, SlidersHorizontal } from 'lucide-react';
import type { AppView, AudioOptionsConfig, AudioTrack } from '../types/daphile';
import { computeSignalPath } from '../utils/formatters';

interface SignalPathChainProps {
  track: AudioTrack | null;
  options: AudioOptionsConfig;
  dacLabel: string;
  onNavigate: (view: AppView) => void;
}

export function SignalPathChain({
  track,
  options,
  dacLabel,
  onNavigate,
}: SignalPathChainProps) {
  const { isBitPerfect, nodes } = computeSignalPath(track, options, dacLabel);

  return (
    <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13161B] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isBitPerfect ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <SlidersHorizontal className="w-4 h-4 text-amber-500 shrink-0" />
          )}
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Live Audio Signal Path
          </h3>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span
            className={`font-medium ${
              isBitPerfect
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {isBitPerfect ? 'Bit-Perfect Verified' : 'Active DSP / Attenuation'}
          </span>
          <span className="text-zinc-400" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={() => onNavigate('audio')}
            className="text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white underline underline-offset-4 whitespace-nowrap"
          >
            Configure Audio Chain
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 min-[900px]:grid-cols-5 gap-2 xl:gap-2.5">
        {nodes.map((node, index) => (
          <div key={node.id} className="flex items-stretch gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate(node.targetView)}
              className="flex-1 min-w-0 text-left p-3 rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#0E1014] hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                <span className="truncate">{node.stage}</span>
                <span
                  className={`font-mono shrink-0 ${
                    node.status === 'bitperfect'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : node.status === 'processing'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-zinc-400 dark:text-zinc-500'
                  }`}
                >
                  {node.status === 'bitperfect'
                    ? 'Direct'
                    : node.status === 'processing'
                    ? 'DSP'
                    : 'Bypass'}
                </span>
              </div>
              <div className="mt-1 text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                {node.title}
              </div>
              <div className="mt-0.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                {node.detail}
              </div>
            </button>

            {index < nodes.length - 1 && (
              <div className="hidden min-[900px]:flex items-center justify-center text-zinc-400 dark:text-zinc-600 shrink-0">
                <ArrowRight className="w-3.5 h-3.5" />
              </div>
            )}
          </div>
        ))}
      </div>

      {!isBitPerfect && (
        <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 pt-0.5">
          <Cpu className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <span>
            Signal is modified before the DAC. Enable Bit-Perfect Lock in Audio & DSP to bypass mixer and resampler stages.
          </span>
        </div>
      )}
    </section>
  );
}
