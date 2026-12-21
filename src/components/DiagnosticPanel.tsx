import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Lightbulb, Search, Wrench } from 'lucide-react';
import type { DiagnosticAction, DiagnosticCause, ExecutionDiagnostic } from '../utils/executionDiagnostics';

interface DiagnosticPanelProps {
  diagnostics: ExecutionDiagnostic[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onAction: (action: DiagnosticAction, diagnostic: ExecutionDiagnostic) => void;
  onClear?: () => void;
}

function ConfidenceBar({ cause, rank }: { cause: DiagnosticCause; rank: number }) {
  const tone = cause.confidence >= 75
    ? 'bg-cyan-400'
    : cause.confidence >= 45
      ? 'bg-amber-400'
      : 'bg-slate-500';
  return (
    <div className="mt-1.5">
      <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-500 mb-0.5">
        <span>{rank === 0 ? 'Hypothèse principale' : `Hypothèse ${rank + 1}`}</span>
        <span className="font-bold text-slate-300 tabular-nums">{cause.confidence}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
        <div className={`h-full rounded-full ${tone} transition-all`} style={{ width: `${cause.confidence}%` }} />
      </div>
    </div>
  );
}

export function DiagnosticPanel({ diagnostics, activeId, onSelect, onAction, onClear }: DiagnosticPanelProps) {
  const active = useMemo(
    () => diagnostics.find(d => d.id === activeId) || diagnostics[0] || null,
    [diagnostics, activeId],
  );
  const [showEvidence, setShowEvidence] = useState(true);

  useEffect(() => {
    setShowEvidence(true);
  }, [active?.id]);

  if (!diagnostics.length || !active) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-2 px-4 text-center">
        <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-300">
          <CheckCircle2 size={16} />
        </div>
        <div className="text-xs font-bold text-slate-200">Aucun incident détecté</div>
        <div className="text-[11px] text-slate-500 max-w-md">
          Les échecs techniques et les faux succès (export vide, fichier absent du dossier demandé, résultat simulé en mode réel)
          apparaîtront ici automatiquement avec leurs preuves et actions recommandées.
        </div>
      </div>
    );
  }

  const appActions = active.actions.filter(a => a.kind === 'app');
  const adviceActions = active.actions.filter(a => a.kind === 'advice');
  const isError = active.severity === 'error';

  return (
    <div className="h-full min-h-0 grid md:grid-cols-[minmax(210px,280px)_1fr]">
      <div className="min-h-0 border-r border-slate-800/80 flex flex-col">
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-800/70 shrink-0">
          <span className="text-[10px] uppercase tracking-wide font-bold text-slate-500">
            Diagnostics ({diagnostics.length})
          </span>
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              className="text-[10px] font-semibold text-slate-500 hover:text-slate-200"
            >
              Effacer
            </button>
          )}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-1">
          {diagnostics.map(diag => {
            const selected = diag.id === active.id;
            const diagIsError = diag.severity === 'error';
            return (
              <button
                key={diag.id}
                type="button"
                onClick={() => onSelect(diag.id)}
                className={`w-full text-left rounded-lg border px-2.5 py-2 transition-colors ${
                  selected
                    ? 'bg-cyan-500/10 border-cyan-500/35'
                    : 'bg-[#0c1424] border-slate-800/80 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  {diagIsError
                    ? <AlertTriangle size={11} className="text-rose-400 shrink-0" />
                    : <Info size={11} className="text-amber-300 shrink-0" />}
                  <span className="font-mono text-[10px] font-bold text-slate-200 truncate">{diag.nodeCode}</span>
                  <span className={`ml-auto text-[8.5px] font-black uppercase tracking-wide px-1.5 py-0.5 rounded-full shrink-0 ${
                    diagIsError ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-200'
                  }`}>
                    {diagIsError ? 'Échec' : 'Incomplet'}
                  </span>
                </div>
                <div className="mt-1 text-[10.5px] leading-snug text-slate-300 line-clamp-2">{diag.title}</div>
                <div className="mt-1 flex items-center gap-1.5 text-[9px] font-mono text-slate-500">
                  <span>{new Date(diag.createdAt).toLocaleTimeString('fr-FR', { hour12: false })}</span>
                  <span>·</span>
                  <span>{diag.causes[0]?.confidence ?? 0}%</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-h-0 overflow-y-auto px-3 py-2.5 space-y-2.5">
        <div className="flex items-start gap-2">
          <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
            isError ? 'bg-rose-500/15 text-rose-300' : 'bg-amber-500/15 text-amber-200'
          }`}>
            {isError ? <AlertTriangle size={15} /> : <Search size={15} />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded ${
                isError ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-200'
              }`}>
                {isError ? 'Échec d’exécution' : 'Succès incomplet'}
              </span>
              <span className="font-mono text-[10px] text-slate-500">{active.nodeCode} · {active.nodeName}</span>
              {active.live && (
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">LIVE</span>
              )}
              {active.simulation && (
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-200 border border-amber-500/25">DRY-RUN</span>
              )}
            </div>
            <div className="mt-0.5 text-[13px] font-bold text-slate-100 leading-snug">{active.title}</div>
            <div className="mt-0.5 text-[11px] text-slate-300 leading-relaxed">{active.summary}</div>
          </div>
        </div>

        <div className="grid lg:grid-cols-2 gap-2.5">
          <section className="rounded-lg border border-slate-800 bg-[#0b1220] p-2.5">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide font-bold text-slate-400 mb-2">
              <Wrench size={11} className="text-cyan-300" /> Causes probables
            </div>
            <div className="space-y-2">
              {active.causes.map((cause, rank) => (
                <div key={cause.id} className="rounded-md border border-slate-800/80 bg-[#0d1526] px-2.5 py-2">
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 text-[9px] font-mono font-bold text-slate-500 shrink-0">#{rank + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-bold text-slate-100 leading-snug">{cause.title}</div>
                      <div className="text-[10.5px] text-slate-400 leading-snug mt-0.5">{cause.summary}</div>
                      <ConfidenceBar cause={cause} rank={rank} />
                      {cause.evidence.length > 0 && (
                        <ul className="mt-1.5 space-y-0.5">
                          {cause.evidence.slice(0, 3).map((item, idx) => (
                            <li key={idx} className="text-[9.5px] font-mono text-slate-500 leading-snug break-words">• {item}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <div className="space-y-2.5">
            <section className="rounded-lg border border-slate-800 bg-[#0b1220] p-2.5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide font-bold text-slate-400">
                  <Info size={11} className="text-cyan-300" /> Preuves observées
                </div>
                <button
                  type="button"
                  onClick={() => setShowEvidence(v => !v)}
                  className="text-[9.5px] font-semibold text-slate-500 hover:text-slate-200"
                >
                  {showEvidence ? 'Masquer' : 'Afficher'}
                </button>
              </div>
              {showEvidence && (
                <div className="space-y-1 select-text">
                  {active.evidence.map((item, idx) => (
                    <div key={`${item.label}-${idx}`} className="grid grid-cols-[105px_1fr] gap-2 text-[10px] leading-snug">
                      <span className="text-slate-500">{item.label}</span>
                      <span className="font-mono text-slate-300 break-words">{item.value}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {adviceActions.length > 0 && (
              <section className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-2.5">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide font-bold text-amber-200 mb-1.5">
                  <Lightbulb size={11} /> À faire pour corriger
                </div>
                <div className="space-y-1.5">
                  {adviceActions.map(action => (
                    <div key={action.id} className="text-[10.5px] leading-snug">
                      <div className="font-bold text-amber-100">{action.label}</div>
                      {action.hint && <div className="text-amber-100/65 mt-0.5">{action.hint}</div>}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>

        {appActions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {appActions.map(action => (
              <button
                key={action.id}
                type="button"
                onClick={() => onAction(action, active)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10.5px] font-bold border transition-colors ${
                  action.id === 'rerun-node'
                    ? 'bg-cyan-500/15 text-cyan-200 border-cyan-500/35 hover:bg-cyan-500/25'
                    : 'bg-slate-800/70 text-slate-300 border-slate-700 hover:bg-slate-800 hover:text-slate-100'
                }`}
              >
                {action.label}
              </button>
            ))}
            <span className="ml-auto text-[9.5px] text-slate-600 font-mono">
              Diagnostic local déterministe · aucune donnée envoyée
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
