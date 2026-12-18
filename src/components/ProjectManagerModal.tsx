import { useState } from 'react';
import {
  Archive, CheckCircle2, Clock, Download, FileJson, FolderArchive, History,
  Plus, RotateCcw, Shield, Trash2, Upload, X,
} from 'lucide-react';
import type { ProjectSnapshotRecord } from '../utils/projectBundle';

interface Props {
  workflowName: string;
  nodeCount: number;
  edgeCount: number;
  breakpointCount: number;
  customQaCount: number;
  customPresetCount: number;
  nlpRuleCount: number;
  snapshots: ProjectSnapshotRecord[];
  onSaveSnapshot: (label: string) => void;
  onRestoreSnapshot: (snap: ProjectSnapshotRecord) => void;
  onDeleteSnapshot: (id: string) => void;
  onExportProject: () => void;
  onExportWorkflowOnly: () => void;
  onImportClick: () => void;
  onClose: () => void;
}

export function ProjectManagerModal({
  workflowName,
  nodeCount,
  edgeCount,
  breakpointCount,
  customQaCount,
  customPresetCount,
  nlpRuleCount,
  snapshots,
  onSaveSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onExportProject,
  onExportWorkflowOnly,
  onImportClick,
  onClose,
}: Props) {
  const [snapLabel, setSnapLabel] = useState(() => `${workflowName} · ${new Date().toLocaleTimeString('fr-FR', { hour12: false, hour: '2-digit', minute: '2-digit' })}`);

  const handleCreateSnapshot = () => {
    const label = snapLabel.trim() || workflowName || 'Instantané KJL';
    onSaveSnapshot(label);
    setSnapLabel(`${workflowName} · ${new Date().toLocaleTimeString('fr-FR', { hour12: false, hour: '2-digit', minute: '2-digit' })}`);
  };

  return (
    <div className="kjl-backdrop fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="kjl-modal-panel kjl-glass-strong w-full max-w-[680px] rounded-2xl border border-slate-700/75 overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-3.5 border-b border-slate-800">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center shrink-0">
            <FolderArchive size={18} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-sm text-slate-50">Projet complet, Instantanés &amp; Partage JSON</div>
            <div className="text-[11px] text-slate-400">
              Sauvegarde locale + export/import portable (.kjlproject.json &amp; .kjlflow.json)
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-100">
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Inventaire inclus dans le bundle */}
          <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-200">Contenu du projet actif : {workflowName}</span>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-mono text-emerald-300">
                <Shield size={11} /> Aucun jeton secret exporté
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="rounded-lg border border-slate-800 bg-[#08101e] px-2.5 py-2">
                <div className="text-[10px] text-slate-500 uppercase">Workflow</div>
                <div className="font-mono font-bold text-slate-100 tabular-nums mt-0.5">{nodeCount} nœuds · {edgeCount} liens</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#08101e] px-2.5 py-2">
                <div className="text-[10px] text-slate-500 uppercase">Points d’arrêt</div>
                <div className="font-mono font-bold text-rose-300 tabular-nums mt-0.5">{breakpointCount} actif(s)</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#08101e] px-2.5 py-2">
                <div className="text-[10px] text-slate-500 uppercase">Profils QA</div>
                <div className="font-mono font-bold text-cyan-300 tabular-nums mt-0.5">{customQaCount} perso + 3 std</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#08101e] px-2.5 py-2">
                <div className="text-[10px] text-slate-500 uppercase">Presets &amp; NLP</div>
                <div className="font-mono font-bold text-amber-300 tabular-nums mt-0.5">{customPresetCount} ren. · {nlpRuleCount} NLP</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button onClick={onExportProject} className="kjl-btn kjl-btn-primary">
                <Download size={13} /> Exporter Projet complet (.kjlproject.json)
              </button>
              <button onClick={onExportWorkflowOnly} className="kjl-btn kjl-btn-ghost">
                <FileJson size={13} /> Workflow seul (.kjlflow.json)
              </button>
              <button onClick={onImportClick} className="kjl-btn kjl-btn-accent-soft ml-auto">
                <Upload size={13} /> Importer JSON (.kjlproject / .kjlflow)
              </button>
            </div>
          </div>

          {/* Instantanés locaux (LocalStorage) */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <History size={14} className="text-cyan-300" />
              <span className="text-xs font-bold text-slate-200">Instantanés locaux (navigateur · {snapshots.length}/15)</span>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <input
                className="kjl-input font-mono text-xs flex-1"
                value={snapLabel}
                onChange={e => setSnapLabel(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleCreateSnapshot(); }}
                placeholder="Nom de l’instantané (ex: Avant audit R+2)…"
              />
              <button onClick={handleCreateSnapshot} className="kjl-btn kjl-btn-ghost shrink-0">
                <Plus size={13} className="text-emerald-300" /> Sauvegarder un instantané
              </button>
            </div>

            {snapshots.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 bg-[#08101e]/60 px-4 py-6 text-center text-xs text-slate-500">
                Aucun instantané enregistré pour le moment. Créez un instantané avant une modification majeure ou un test batch.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                {snapshots.map(s => (
                  <div
                    key={s.id}
                    className="flex items-center gap-3 rounded-xl border border-slate-800 bg-[#0b1220] px-3 py-2.5 hover:border-slate-700 transition-colors"
                  >
                    <Archive size={14} className="text-cyan-300 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-slate-100 truncate">{s.name}</div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-slate-400 tabular-nums mt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={10} /> {new Date(s.savedAt).toLocaleString('fr-FR')}
                        </span>
                        <span>· {s.nodeCount} nœuds · {s.edgeCount} liens</span>
                        {s.breakpointCount > 0 && <span className="text-rose-300">· {s.breakpointCount} BP</span>}
                      </div>
                    </div>
                    <button
                      onClick={() => { onRestoreSnapshot(s); onClose(); }}
                      className="kjl-btn kjl-btn-ghost !py-1 !px-2.5 text-[11px]"
                      title="Restaurer cet instantané (annulable avec Ctrl+Z pour le graphe)"
                    >
                      <RotateCcw size={11} className="text-emerald-300" /> Restaurer
                    </button>
                    <button
                      onClick={() => onDeleteSnapshot(s.id)}
                      className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                      title="Supprimer cet instantané"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 text-[10.5px] text-slate-500 pt-1 border-t border-slate-800">
            <CheckCircle2 size={12} className="text-emerald-400 shrink-0" />
            <span>Astuce : la sauvegarde automatique du graphe reste active en continu dans le navigateur.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
