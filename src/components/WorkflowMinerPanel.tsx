import {
  ArrowRight, Box, CheckCircle2, GitBranch, Layers, Lightbulb, Plus, Sparkles, Trash2,
} from 'lucide-react';
import type { WNode } from '../engine';
import type {
  MinerEngineResult, MinerSuggestion, MinerSuggestionKind,
} from '../utils/workflowMiner';

interface WorkflowMinerPanelProps {
  result: MinerEngineResult;
  selectedNode: WNode | null;
  onApply: (suggestion: MinerSuggestion) => void;
  onClear: () => void;
  onJumpToNode: (nodeId: string) => void;
}

const KIND_META: Record<MinerSuggestionKind, { label: string; cls: string; Icon: typeof GitBranch }> = {
  'next-node': { label: 'Nœud suivant', cls: 'text-cyan-300 border-cyan-500/35 bg-cyan-500/10', Icon: GitBranch },
  brick: { label: 'Brique', cls: 'text-amber-300 border-amber-500/35 bg-amber-500/10', Icon: Box },
  chain: { label: 'Chaîne apprise', cls: 'text-violet-300 border-violet-500/35 bg-violet-500/10', Icon: Layers },
  heuristic: { label: 'Modèle intégré', cls: 'text-emerald-300 border-emerald-500/35 bg-emerald-500/10', Icon: Lightbulb },
};

function actionLabel(s: MinerSuggestion): string {
  if (s.action.type === 'add-node') return `+ ${s.action.defId}`;
  if (s.action.type === 'add-brick') return `+ brique ${s.action.brickId}`;
  return `+ ${s.action.steps.length} nœuds`;
}

export function WorkflowMinerPanel({
  result, selectedNode, onApply, onClear, onJumpToNode,
}: WorkflowMinerPanelProps) {
  const { suggestions, totalRuns, successfulRuns, patterns } = result;

  return (
    <div className="h-full overflow-y-auto px-3 pb-3">
      <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles size={15} className="text-violet-300" />
          <span className="text-[13px] font-bold text-slate-100">Workflow Miner · Suggestions contextuelles</span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
            {totalRuns === 0 ? 'aucun historique' : `${totalRuns} exécution(s) apprise(s) · ${successfulRuns} réussie(s)`}
          </span>
          <span className="hidden md:inline-flex items-center gap-2 text-[10px] text-slate-500 font-mono">
            <span>{patterns.transitions} liaison(s)</span>
            <span>·</span>
            <span>{patterns.bricks} brique(s)</span>
            <span>·</span>
            <span>{patterns.sequences} séquence(s)</span>
          </span>
          <button
            type="button"
            onClick={onClear}
            disabled={totalRuns === 0}
            className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-rose-500/10 text-rose-300 border border-rose-500/30 hover:bg-rose-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            title="Effacer l’historique d’apprentissage local"
          >
            <Trash2 size={11} /> Effacer l’apprentissage
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-slate-400">
          {selectedNode ? (
            <>
              <span className="text-slate-500">Contexte :</span>
              <span className="px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-cyan-200 font-mono">
                nœud sélectionné · {selectedNode.defId}
              </span>
              <button
                type="button"
                onClick={() => onJumpToNode(selectedNode.id)}
                className="text-cyan-300 hover:text-cyan-200 underline underline-offset-2"
              >
                Aller au nœud
              </button>
            </>
          ) : (
            <span className="text-slate-500">
              Aucun nœud sélectionné : suggestions proposées à partir des nœuds terminaux du graphe, ou comme workflow de départ si le canvas est vide.
            </span>
          )}
        </div>

        {suggestions.length === 0 ? (
          <div className="rounded-lg border border-slate-800 bg-[#0d1526] px-3 py-4 text-[11.5px] text-slate-400 leading-relaxed">
            Aucune suggestion pour ce contexte. Exécutez vos workflows (simulation ou AutoCAD réel) : chaque exécution est apprise localement pour proposer
            les enchaînements de nœuds, les briques récurrentes et les chaînes complètes les plus fiables.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {suggestions.map(s => {
              const meta = KIND_META[s.kind];
              const Icon = meta.Icon;
              return (
                <div key={s.id} className="rounded-lg border border-slate-800 bg-[#0d1526] p-2.5 space-y-1.5">
                  <div className="flex items-start gap-2">
                    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[9.5px] font-bold uppercase tracking-wide shrink-0 ${meta.cls}`}>
                      <Icon size={10} /> {meta.label}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11.5px] font-bold text-slate-100 leading-snug">{s.title}</div>
                      <div className="text-[10.5px] text-slate-400 font-mono leading-snug break-words">{s.description}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onApply(s)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-bold bg-violet-500/15 text-violet-200 border border-violet-500/35 hover:bg-violet-500/25 shrink-0 transition-colors"
                      title={`Appliquer : ${actionLabel(s)}`}
                    >
                      <Plus size={11} /> Appliquer
                    </button>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-slate-500">
                    <CheckCircle2 size={11} className="text-slate-600 shrink-0" />
                    <span className="truncate">{s.reason}</span>
                    <span className="ml-auto inline-flex items-center gap-1 shrink-0 font-mono">
                      <span className="w-12 h-1.5 rounded-full bg-slate-800 overflow-hidden inline-block">
                        <span className="block h-full bg-violet-400" style={{ width: `${Math.max(4, s.confidence)}%` }} />
                      </span>
                      {s.confidence}%
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-mono">
                    <ArrowRight size={10} />
                    <span className="truncate">{actionLabel(s)}</span>
                    {s.action.type === 'add-chain' && (
                      <span className="truncate text-slate-600">
                        {s.action.steps.map(st => st.defId).join(' → ')}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="text-[10px] text-slate-600 leading-relaxed">
          L’apprentissage reste 100 % local dans ce navigateur (clé <span className="font-mono">kjl_workflow_miner_v1</span>, 80 dernières exécutions).
          Aucune donnée n’est envoyée ; chaque suggestion appliquée est annulable avec Annuler.
        </div>
      </div>
    </div>
  );
}
