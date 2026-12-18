import { Bug, Eye, FastForward, Pause, Play, Square, StepForward, X } from 'lucide-react';
import type { DebugState, DebugStepItem } from '../utils/workflowDebug';

interface Props {
  debugState: DebugState;
  pausedNodeId: string | null;
  pausedReason: 'step' | 'breakpoint' | null;
  queue: DebugStepItem[];
  onStepNext: () => void;
  onContinue: () => void;
  onStop: () => void;
  onInspectNode: (nodeId: string) => void;
  onToggleBreakpoint: (nodeId: string) => void;
  onClearAllBreakpoints: () => void;
  breakpointCount: number;
}

export function StepDebuggerBar({
  debugState,
  pausedNodeId,
  pausedReason,
  queue,
  onStepNext,
  onContinue,
  onStop,
  onInspectNode,
  onToggleBreakpoint,
  onClearAllBreakpoints,
  breakpointCount,
}: Props) {
  const pausedItem = pausedNodeId ? queue.find(q => q.id === pausedNodeId) : undefined;
  const doneCount = queue.filter(q => q.state === 'success' || q.state === 'warning' || q.state === 'error').length;

  if (debugState === 'idle' && breakpointCount === 0) return null;

  if (debugState === 'idle') {
    return (
      <div
        data-overlay="1"
        onPointerDown={e => e.stopPropagation()}
        className="kjl-glass-strong absolute top-3 right-3 z-20 flex items-center gap-2 px-3 py-1.5 rounded-xl border border-rose-500/35 text-[11px]"
      >
        <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
        <span className="font-mono font-semibold text-slate-200 tabular-nums">
          {breakpointCount} point{breakpointCount > 1 ? 's' : ''} d’arrêt actif{breakpointCount > 1 ? 's' : ''}
        </span>
        <button
          onClick={onClearAllBreakpoints}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 text-[10px]"
          title="Supprimer tous les points d'arrêt"
        >
          <X size={11} /> Tout effacer
        </button>
      </div>
    );
  }

  return (
    <div
      data-overlay="1"
      onPointerDown={e => e.stopPropagation()}
      className="kjl-glass-strong absolute top-3 left-1/2 -translate-x-1/2 z-30 flex flex-col gap-1.5 px-3 py-2 rounded-2xl border border-amber-400/45 shadow-xl max-w-[92vw]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5">
          {debugState === 'paused' ? (
            <Pause size={13} className="text-amber-300 shrink-0" />
          ) : (
            <Bug size={13} className="text-cyan-300 shrink-0" />
          )}
          <span className="text-[11px] font-bold text-slate-100 whitespace-nowrap">
            {debugState === 'paused'
              ? (pausedReason === 'breakpoint' ? 'Pause — Point d’arrêt' : 'Pause — Pas à pas')
              : 'Débogage en cours'}
          </span>
          {pausedItem && (
            <span className="text-[10.5px] font-mono text-amber-200 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 truncate max-w-[180px]">
              {pausedItem.code} · {pausedItem.name}
            </span>
          )}
          <span className="text-[10px] font-mono text-slate-400 tabular-nums">
            {doneCount}/{queue.length}
          </span>
        </div>

        <span className="w-px h-4 bg-slate-700/80 hidden sm:inline-block" />

        <div className="flex items-center gap-1">
          <button
            onClick={onStepNext}
            disabled={debugState !== 'paused'}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-100 text-[11px] font-bold border border-cyan-500/40 disabled:opacity-40 whitespace-nowrap"
            title="Exécuter le nœud suivant puis mettre en pause (F10)"
          >
            <StepForward size={12} /> Pas suivant <kbd className="kjl-kbd ml-0.5">F10</kbd>
          </button>
          <button
            onClick={onContinue}
            disabled={debugState !== 'paused'}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100 text-[11px] font-bold border border-emerald-500/40 disabled:opacity-40 whitespace-nowrap"
            title="Continuer jusqu’au prochain point d’arrêt ou la fin (F5)"
          >
            <FastForward size={12} /> Continuer <kbd className="kjl-kbd ml-0.5">F5</kbd>
          </button>
          {pausedItem && (
            <button
              onClick={() => onInspectNode(pausedItem.id)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold border border-slate-700 whitespace-nowrap"
              title="Inspecter les données I/O de ce nœud"
            >
              <Eye size={11} /> I/O
            </button>
          )}
          <button
            onClick={onStop}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-[11px] font-bold border border-rose-500/40 whitespace-nowrap"
            title="Arrêter l'exécution (Maj+F5)"
          >
            <Square size={11} /> Arrêter
          </button>
        </div>
      </div>

      {queue.length > 0 && (
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 max-w-[780px]">
          {queue.map((q, idx) => {
            const stCls = q.isPaused
              ? 'border-amber-400 bg-amber-500/20 text-amber-100'
              : q.state === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : q.state === 'warning'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : q.state === 'error'
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                    : q.state === 'running'
                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                      : 'border-slate-700/80 bg-slate-900/80 text-slate-400';
            return (
              <div key={q.id} className="inline-flex items-center shrink-0">
                {idx > 0 && <span className="text-slate-600 text-[10px] mx-0.5">→</span>}
                <button
                  onClick={() => onInspectNode(q.id)}
                  onContextMenu={e => { e.preventDefault(); onToggleBreakpoint(q.id); }}
                  title={`${q.code} (${q.state}) — clic: inspecter · clic droit: point d'arrêt`}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[9.5px] whitespace-nowrap ${stCls}`}
                >
                  {q.hasBreakpoint && <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />}
                  {q.isPaused && <Play size={9} className="text-amber-300 shrink-0" />}
                  <span>{q.code}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
