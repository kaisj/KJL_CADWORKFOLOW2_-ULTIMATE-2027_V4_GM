import { useEffect } from 'react';
import { Eye, Gauge, Sparkles, X } from 'lucide-react';
import { workspacePrefs } from '../design/WorkspacePrefs';
import { useWorkspacePrefs } from '../design/useDesignSystem';
import { SIM_SPEED_PRESETS, formatSpeedBadge, getWireFlowDurationSec } from '../utils/simFlow';

interface SimSpeedPopoverProps {
  onClose: () => void;
  simulation: boolean;
  isLiveMode: boolean;
}

export function SimSpeedPopover({ onClose, simulation, isLiveMode }: SimSpeedPopoverProps) {
  const prefs = useWorkspacePrefs();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const flowSec = getWireFlowDurationSec(prefs.simStepMs);

  return (
    <div className="fixed inset-0 z-50" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Vitesse de simulation"
        onClick={e => e.stopPropagation()}
        className="kjl-modal-panel kjl-glass-strong fixed top-[62px] right-3 sm:right-20 w-[336px] max-w-[calc(100vw-24px)] rounded-2xl border border-slate-700/70 overflow-hidden select-none"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-800">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 flex items-center justify-center shrink-0">
            <Gauge size={15} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-bold text-slate-50 leading-tight">
              Vitesse de simulation
            </div>
            <div className="text-[10.5px] text-slate-400 font-mono tabular-nums">
              {formatSpeedBadge(prefs.simStepMs)} · {prefs.simStepMs} ms/nœud · flux {flowSec}s
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="kjl-btn-icon"
            aria-label="Fermer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-3.5 space-y-3.5">
          {/* Presets */}
          <div className="grid grid-cols-5 gap-1 p-1 rounded-lg bg-[#070d19] border border-slate-800">
            {SIM_SPEED_PRESETS.map(p => {
              const active = Math.abs(prefs.simStepMs - p.ms) <= 25;
              return (
                <button
                  key={p.id}
                  type="button"
                  title={`${p.label} — ${p.desc} (${p.ms} ms)`}
                  onClick={() => workspacePrefs.update({ simStepMs: p.ms })}
                  className={`py-1.5 px-1 rounded-md text-[10.5px] font-bold transition-all ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/45 shadow-sm'
                      : 'text-slate-400 hover:text-slate-100 border border-transparent hover:bg-slate-800/60'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {/* Fine slider */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Délai entre nœuds</span>
              <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                {prefs.simStepMs} ms
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={2000}
              step={20}
              value={prefs.simStepMs}
              onChange={e => workspacePrefs.update({ simStepMs: Number(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
              aria-label="Délai par nœud en millisecondes"
            />
            <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-500 tabular-nums">
              <span>0 ms</span>
              <span>520 ms</span>
              <span>1000 ms</span>
              <span>2000 ms</span>
            </div>
          </div>

          {/* Behavior toggles */}
          <div className="rounded-xl border border-slate-800 bg-[#0b1220] divide-y divide-slate-800/80">
            <button
              type="button"
              onClick={() => workspacePrefs.update({ smartAnimations: !prefs.smartAnimations })}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-800/40 transition-colors"
            >
              <Sparkles size={14} className={prefs.smartAnimations ? 'text-cyan-300 shrink-0' : 'text-slate-500 shrink-0'} />
              <div className="flex-1 min-w-0">
                <div className="text-[11.5px] font-semibold text-slate-200">
                  Smart animations selon l’état
                </div>
                <div className="text-[9.5px] text-slate-500">
                  Flux sur liens, pré-activation, succès &amp; alerte erreur
                </div>
              </div>
              <span
                className={`kjl-switch ${prefs.smartAnimations ? 'is-on' : ''}`}
                aria-checked={prefs.smartAnimations}
                role="switch"
              />
            </button>

            <button
              type="button"
              onClick={() => workspacePrefs.update({ followActiveNode: !prefs.followActiveNode })}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-800/40 transition-colors"
            >
              <Eye size={14} className={prefs.followActiveNode ? 'text-cyan-300 shrink-0' : 'text-slate-500 shrink-0'} />
              <div className="flex-1 min-w-0">
                <div className="text-[11.5px] font-semibold text-slate-200">
                  Suivre le nœud actif
                </div>
                <div className="text-[9.5px] text-slate-500">
                  Recentre doucement le canvas pendant l’exécution
                </div>
              </div>
              <span
                className={`kjl-switch ${prefs.followActiveNode ? 'is-on' : ''}`}
                aria-checked={prefs.followActiveNode}
                role="switch"
              />
            </button>
          </div>

          {isLiveMode && !simulation && (
            <p className="text-[10.5px] leading-relaxed text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-2">
              Mode Bridge Réel en écriture : la cadence est automatiquement plafonnée à 180 ms/nœud pour rester réactive.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
