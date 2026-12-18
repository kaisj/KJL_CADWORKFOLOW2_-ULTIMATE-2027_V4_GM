import { useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, ChevronDown, ChevronRight,
  Copy, Plus, RotateCcw, ShieldCheck, Sparkles, Trash2,
} from 'lucide-react';
import { CadSelectorContext, getTargetOptionsByKind } from '../utils/cadPattern';
import {
  SEQUENCE_OP_META, SEQUENCE_PRESETS, SequenceActionOp, SequenceActionStep,
  SequenceRunRow, SequenceTargetKind, makeSequenceStep, parseSequenceSteps,
  serializeSequenceSteps,
} from '../utils/sequenceChain';
import { CadTargetCombobox } from './CadTargetCombobox';

interface SequenceChainEditorProps {
  value: string;
  onChange: (serialized: string) => void;
  rollbackOnError: boolean;
  cadSelector: CadSelectorContext;
  lastRows?: SequenceRunRow[];
  lastRolledBack?: boolean;
}

const TARGET_KIND_LABELS: Record<SequenceTargetKind, string> = {
  layer: 'Calque',
  block: 'Bloc',
  etype: 'Type DXF',
  mark: 'Repère MARK',
};

export function SequenceChainEditor({
  value,
  onChange,
  rollbackOnError,
  cadSelector,
  lastRows,
  lastRolledBack,
}: SequenceChainEditorProps) {
  const steps = useMemo(() => parseSequenceSteps(value), [value]);
  const [expandedId, setExpandedId] = useState<string | null>(steps[0]?.id || null);

  const commit = (next: SequenceActionStep[]) => onChange(serializeSequenceSteps(next));

  const addStep = () => {
    const step = makeSequenceStep({
      label: `Étape ${steps.length + 1}`,
      op: 'count',
      targetKind: 'layer',
      targetPattern: '*',
    });
    commit([...steps, step]);
    setExpandedId(step.id);
  };

  const duplicateStep = (idx: number) => {
    const src = steps[idx];
    if (!src) return;
    const copy = makeSequenceStep({ ...src, id: undefined, label: `${src.label} (copie)` });
    const next = [...steps];
    next.splice(idx + 1, 0, copy);
    commit(next);
    setExpandedId(copy.id);
  };

  const updateStep = (id: string, patch: Partial<SequenceActionStep>) => {
    commit(steps.map(s => (s.id === id ? { ...s, ...patch } : s)));
  };

  const moveStep = (idx: number, dir: -1 | 1) => {
    const to = idx + dir;
    if (to < 0 || to >= steps.length) return;
    const next = [...steps];
    const [item] = next.splice(idx, 1);
    next.splice(to, 0, item);
    commit(next);
  };

  const removeStep = (id: string) => {
    commit(steps.filter(s => s.id !== id));
  };

  const applyPreset = (presetId: string) => {
    const p = SEQUENCE_PRESETS.find(x => x.id === presetId);
    if (!p) return;
    const next = p.steps.map((s, i) => makeSequenceStep({ ...s, id: `seq_${Date.now()}_${i}` }));
    commit(next);
    setExpandedId(next[0]?.id || null);
  };

  return (
    <div className="space-y-2.5">
      {/* Statut rollback atomique */}
      <div
        className={`rounded-lg border px-2.5 py-2 flex items-start gap-2 text-[10.5px] ${
          rollbackOnError
            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
            : 'border-amber-500/35 bg-amber-500/10 text-amber-300'
        }`}
      >
        <ShieldCheck size={14} className="shrink-0 mt-0.5" />
        <div className="leading-snug">
          <div className="font-bold">
            {rollbackOnError ? 'Rollback global atomique actif' : 'Mode non-atomique (partiel)'}
          </div>
          <div className="text-[9.5px] opacity-85">
            {rollbackOnError
              ? 'Si une étape ou un élément échoue, toutes les modifications précédentes sont annulées.'
              : 'Les étapes réussies avant l’erreur sont conservées.'}
          </div>
        </div>
      </div>

      {/* Presets */}
      <div>
        <div className="flex items-center gap-1 text-[10px] font-black uppercase tracking-wider mb-1" style={{ color: 'var(--kjl-text-muted)' }}>
          <Sparkles size={10} className="text-amber-400" />
          Chaînes prêtes (presets)
        </div>
        <select
          defaultValue=""
          onChange={e => {
            if (e.target.value) {
              applyPreset(e.target.value);
              e.target.value = '';
            }
          }}
          className="kjl-input !text-[10.5px] !py-1"
        >
          <option value="">— Charger une séquence d’actions —</option>
          {SEQUENCE_PRESETS.map(p => (
            <option key={p.id} value={p.id}>{p.name} ({p.steps.length} étapes)</option>
          ))}
        </select>
      </div>

      {/* Liste ordonnée des étapes */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--kjl-text-secondary)' }}>
            Séquence ({steps.length} étape{steps.length > 1 ? 's' : ''})
          </span>
          <button
            type="button"
            onClick={addStep}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300"
          >
            <Plus size={11} /> Ajouter
          </button>
        </div>

        {steps.length === 0 ? (
          <div className="rounded-lg border border-dashed p-3 text-center text-[10.5px]" style={{ borderColor: 'var(--kjl-border-strong)', color: 'var(--kjl-text-muted)' }}>
            Aucune étape. Cliquez <strong>Ajouter</strong> ou chargez un preset ci-dessus.
          </div>
        ) : (
          steps.map((s, idx) => {
            const meta = SEQUENCE_OP_META[s.op];
            const open = expandedId === s.id;
            return (
              <div
                key={s.id}
                style={{ background: 'var(--kjl-bg-elevated)', borderColor: 'var(--kjl-border)' }}
                className={`rounded-lg border overflow-hidden transition-opacity ${!s.enabled ? 'opacity-50' : ''}`}
              >
                <div className="flex items-center gap-1 px-2 py-1.5">
                  <input
                    type="checkbox"
                    checked={s.enabled}
                    onChange={e => updateStep(s.id, { enabled: e.target.checked })}
                    className="accent-cyan-400 shrink-0"
                    title="Activer / désactiver l’étape"
                  />
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? null : s.id)}
                    className="flex items-center gap-1 min-w-0 flex-1 text-left"
                  >
                    {open ? <ChevronDown size={11} className="shrink-0 opacity-60" /> : <ChevronRight size={11} className="shrink-0 opacity-60" />}
                    <span
                      className="font-mono text-[8.5px] font-black px-1 rounded shrink-0"
                      style={{ background: meta.color + '26', color: meta.color }}
                    >
                      {idx + 1}·{meta.short}
                    </span>
                    <span className="text-[10.5px] font-bold truncate" style={{ color: 'var(--kjl-text-strong)' }}>
                      {s.label}
                    </span>
                  </button>
                  <button type="button" disabled={idx === 0} onClick={() => moveStep(idx, -1)} className="p-0.5 text-slate-500 hover:text-cyan-300 disabled:opacity-25" title="Monter"><ArrowUp size={10} /></button>
                  <button type="button" disabled={idx === steps.length - 1} onClick={() => moveStep(idx, 1)} className="p-0.5 text-slate-500 hover:text-cyan-300 disabled:opacity-25" title="Descendre"><ArrowDown size={10} /></button>
                  <button type="button" onClick={() => duplicateStep(idx)} className="p-0.5 text-slate-500 hover:text-cyan-300" title="Dupliquer"><Copy size={10} /></button>
                  <button type="button" onClick={() => removeStep(s.id)} className="p-0.5 text-slate-500 hover:text-rose-400" title="Supprimer"><Trash2 size={10} /></button>
                </div>

                {!open && (
                  <div className="px-2 pb-1.5 text-[9.5px] font-mono truncate" style={{ color: 'var(--kjl-text-muted)' }}>
                    {TARGET_KIND_LABELS[s.targetKind]} : <span className="text-amber-400">{s.targetPattern || '*'}</span>
                    {s.op === 'changeLayer' ? ` → ${s.destLayer || 'STRUCTURE'}` : ''}
                    {s.op === 'flatten' ? ` · Z=${s.targetZ ?? 0}` : ''}
                    {s.op === 'move' ? ` · Δ(${s.dx ?? 0},${s.dy ?? 0})` : ''}
                    {s.op === 'guard' ? ` · [${s.minCount ?? 1}, ${(s.maxCount ?? 0) > 0 ? s.maxCount : '∞'}]` : ''}
                  </div>
                )}

                {open && (
                  <div
                    className="px-2.5 py-2 border-t space-y-2"
                    style={{ borderColor: 'var(--kjl-border-subtle)', background: 'var(--kjl-bg-surface)' }}
                  >
                    <div>
                      <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>Nom de l’étape</span>
                      <input
                        className="kjl-input !text-[10.5px] !py-1"
                        value={s.label}
                        onChange={e => updateStep(s.id, { label: e.target.value })}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>Action</span>
                        <select
                          className="kjl-input !text-[10.5px] !py-1"
                          value={s.op}
                          onChange={e => updateStep(s.id, { op: e.target.value as SequenceActionOp })}
                        >
                          {(Object.keys(SEQUENCE_OP_META) as SequenceActionOp[]).map(op => (
                            <option key={op} value={op}>{SEQUENCE_OP_META[op].label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>Cibler par</span>
                        <select
                          className="kjl-input !text-[10.5px] !py-1"
                          value={s.targetKind}
                          onChange={e => updateStep(s.id, { targetKind: e.target.value as SequenceTargetKind })}
                        >
                          {(Object.keys(TARGET_KIND_LABELS) as SequenceTargetKind[]).map(k => (
                            <option key={k} value={k}>{TARGET_KIND_LABELS[k]}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>
                        Cible(s) / motif (* ?) <span className="opacity-70 font-normal">ou $LIST (port amont)</span>
                      </span>
                      <CadTargetCombobox
                        kind={s.targetKind}
                        multi
                        compact
                        defaultMode={s.targetKind === 'block' ? 'prefix' : s.targetKind === 'mark' ? 'contains' : 'exact'}
                        value={s.targetPattern}
                        onChange={val => updateStep(s.id, { targetPattern: val })}
                        options={getTargetOptionsByKind(cadSelector, s.targetKind)}
                        isLive={cadSelector.isLive}
                        connected={cadSelector.connected}
                        onRefresh={cadSelector.onRefreshLive}
                      />
                    </div>

                    {s.op === 'changeLayer' && (
                      <div>
                        <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>Calque de destination</span>
                        <CadTargetCombobox
                          kind="layer"
                          compact
                          allowWildcards={false}
                          value={s.destLayer || 'STRUCTURE'}
                          onChange={val => updateStep(s.id, { destLayer: val })}
                          options={cadSelector.layerOptions}
                          isLive={cadSelector.isLive}
                          connected={cadSelector.connected}
                          onRefresh={cadSelector.onRefreshLive}
                        />
                      </div>
                    )}

                    {s.op === 'move' && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <div>
                          <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>ΔX</span>
                          <input type="number" step="any" className="kjl-input !text-[10.5px] !py-1 font-mono" value={s.dx ?? 0} onChange={e => updateStep(s.id, { dx: e.target.value === '' ? 0 : Number(e.target.value) })} />
                        </div>
                        <div>
                          <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>ΔY</span>
                          <input type="number" step="any" className="kjl-input !text-[10.5px] !py-1 font-mono" value={s.dy ?? 0} onChange={e => updateStep(s.id, { dy: e.target.value === '' ? 0 : Number(e.target.value) })} />
                        </div>
                      </div>
                    )}

                    {s.op === 'flatten' && (
                      <div>
                        <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>Élévation cible Z</span>
                        <input type="number" step="any" className="kjl-input !text-[10.5px] !py-1 font-mono" value={s.targetZ ?? 0} onChange={e => updateStep(s.id, { targetZ: e.target.value === '' ? 0 : Number(e.target.value) })} />
                      </div>
                    )}

                    {s.op === 'overkill' && (
                      <div>
                        <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>Tolérance géométrique</span>
                        <input type="number" step="any" min="0.0001" className="kjl-input !text-[10.5px] !py-1 font-mono" value={s.tolerance ?? 0.01} onChange={e => updateStep(s.id, { tolerance: e.target.value === '' ? 0.01 : Number(e.target.value) })} />
                      </div>
                    )}

                    {s.op === 'renumber' && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <div>
                          <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>Préfixe</span>
                          <input className="kjl-input !text-[10.5px] !py-1 font-mono" value={s.prefix ?? 'PT-'} onChange={e => updateStep(s.id, { prefix: e.target.value })} />
                        </div>
                        <div>
                          <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>Départ</span>
                          <input type="number" className="kjl-input !text-[10.5px] !py-1 font-mono" value={s.start ?? 101} onChange={e => updateStep(s.id, { start: e.target.value === '' ? 1 : Number(e.target.value) })} />
                        </div>
                      </div>
                    )}

                    {s.op === 'guard' && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <div>
                          <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>Min requis</span>
                          <input type="number" min="0" className="kjl-input !text-[10.5px] !py-1 font-mono" value={s.minCount ?? 1} onChange={e => updateStep(s.id, { minCount: e.target.value === '' ? 0 : Number(e.target.value) })} />
                        </div>
                        <div>
                          <span className="block text-[9.5px] font-semibold mb-0.5" style={{ color: 'var(--kjl-text-muted)' }}>Max (0 = ∞)</span>
                          <input type="number" min="0" className="kjl-input !text-[10.5px] !py-1 font-mono" value={s.maxCount ?? 0} onChange={e => updateStep(s.id, { maxCount: e.target.value === '' ? 0 : Number(e.target.value) })} />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Trace consolidée de la dernière exécution */}
      {lastRows && lastRows.length > 0 && (
        <div
          className="rounded-lg border overflow-hidden"
          style={{ borderColor: lastRolledBack ? 'rgba(244,63,94,0.45)' : 'var(--kjl-border)', background: 'var(--kjl-bg-surface)' }}
        >
          <div
            className="px-2 py-1 border-b flex items-center justify-between text-[9.5px] font-bold uppercase tracking-wider"
            style={{
              borderColor: 'var(--kjl-border-subtle)',
              background: lastRolledBack ? 'rgba(244,63,94,0.12)' : 'var(--kjl-bg-elevated)',
              color: lastRolledBack ? '#fb7185' : 'var(--kjl-text-secondary)',
            }}
          >
            <span className="inline-flex items-center gap-1">
              {lastRolledBack ? <RotateCcw size={10} /> : <CheckCircle2 size={10} className="text-emerald-400" />}
              {lastRolledBack ? 'Trace — ROLLBACK effectué' : `Trace consolidée (${lastRows.length})`}
            </span>
          </div>
          <div className="max-h-44 overflow-y-auto divide-y" style={{ borderColor: 'var(--kjl-border-subtle)' }}>
            {lastRows.map(r => (
              <div key={`${r['#']}_${r.Élément}`} className="px-2 py-1 flex items-start justify-between gap-2 text-[9.5px] font-mono">
                <div className="min-w-0">
                  <div className="flex items-center gap-1 truncate">
                    {r.Statut === 'ok' && <CheckCircle2 size={9} className="text-emerald-400 shrink-0" />}
                    {r.Statut === 'warn' && <AlertTriangle size={9} className="text-amber-400 shrink-0" />}
                    {(r.Statut === 'rollback' || r.Statut === 'error') && <RotateCcw size={9} className="text-rose-400 shrink-0" />}
                    <span className="font-bold truncate" style={{ color: 'var(--kjl-text-strong)' }}>{r.Élément}</span>
                    <span className="opacity-60">· {r.Action}</span>
                  </div>
                  <div className="truncate opacity-75" style={{ color: 'var(--kjl-text-secondary)' }}>{r.Détail}</div>
                </div>
                <span className="shrink-0 tabular-nums opacity-80">{r.Entrée}→{r.Sortie}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
