import { useState } from 'react';
import { Check, Copy, Pencil, Plus, Trash2, X } from 'lucide-react';
import { TYPE_COLORS } from '../catalog';
import {
  countVariableUsages,
  validateVariableName,
  type WorkflowVarType,
  type WorkflowVariable,
} from '../utils/workflowVariables';
import type { WNode } from '../engine';

interface WorkflowVariablesPanelProps {
  variables: WorkflowVariable[];
  nodes: WNode[];
  onChange: (next: WorkflowVariable[]) => void;
  onNotify?: (msg: string, kind?: 'info' | 'success' | 'warn' | 'error') => void;
}

const VAR_TYPES: WorkflowVarType[] = ['String', 'Float', 'Boolean', 'FilePath'];

export function WorkflowVariablesPanel({
  variables,
  nodes,
  onChange,
  onNotify,
}: WorkflowVariablesPanelProps) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<WorkflowVarType>('String');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const usages = countVariableUsages(nodes, variables);

  const resetForm = () => {
    setAdding(false);
    setEditingId(null);
    setName('');
    setType('String');
    setValue('');
    setError(null);
  };

  const startEdit = (v: WorkflowVariable) => {
    setAdding(false);
    setEditingId(v.id);
    setName(v.name);
    setType(v.type);
    setValue(v.value);
    setError(null);
  };

  const submitForm = () => {
    const err = validateVariableName(name, variables, editingId || undefined);
    if (err) {
      setError(err);
      return;
    }
    const cleanName = name.trim();
    if (editingId) {
      const next = variables.map(v =>
        v.id === editingId ? { ...v, name: cleanName, type, value } : v,
      );
      onChange(next);
      onNotify?.(`Variable \${${cleanName}} mise à jour.`, 'success');
    } else {
      const created: WorkflowVariable = {
        id: `var_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        name: cleanName,
        type,
        value,
      };
      onChange([...variables, created]);
      onNotify?.(`Variable \${${cleanName}} ajoutée — utilisable dans tout paramètre texte.`, 'success');
    }
    resetForm();
  };

  const handleDelete = (v: WorkflowVariable) => {
    onChange(variables.filter(x => x.id !== v.id));
    onNotify?.(`Variable \${${v.name}} supprimée.`, 'info');
  };

  const handleCopy = (v: WorkflowVariable) => {
    const token = `\${${v.name}}`;
    void navigator.clipboard?.writeText(token).catch(() => {});
    setCopiedId(v.id);
    onNotify?.(`Copié : ${token}`, 'info');
    window.setTimeout(() => setCopiedId(c => (c === v.id ? null : c)), 1400);
  };

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
          Variables du workflow ({variables.length})
        </span>
        <button
          type="button"
          onClick={() => {
            resetForm();
            setAdding(true);
          }}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold text-cyan-300 hover:bg-cyan-500/15 transition-colors"
          title="Ajouter une variable globale"
        >
          <Plus size={11} />
          Ajouter
        </button>
      </div>

      <p className="text-[10px] text-slate-500 leading-snug">
        Utilisez <code className="font-mono text-cyan-300">{'${nom}'}</code> ou <code className="font-mono text-cyan-300">{'{{nom}}'}</code> dans n’importe quel paramètre de nœud.
      </p>

      {(adding || editingId) && (
        <div className="rounded-lg border border-cyan-500/35 bg-[#070d19] p-2.5 space-y-2">
          <div className="flex items-center gap-1.5">
            <input
              value={name}
              onChange={e => { setName(e.target.value); setError(null); }}
              placeholder="nom_variable"
              className="flex-1 min-w-0 bg-[#0b1220] border border-slate-700/70 rounded px-2 py-1 text-[11px] font-mono text-slate-100 outline-none focus:border-cyan-400"
            />
            <select
              value={type}
              onChange={e => setType(e.target.value as WorkflowVarType)}
              className="bg-[#0b1220] border border-slate-700/70 rounded px-1.5 py-1 text-[10.5px] font-mono text-slate-200 outline-none"
            >
              {VAR_TYPES.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          {type === 'Boolean' ? (
            <select
              value={value === 'false' ? 'false' : 'true'}
              onChange={e => setValue(e.target.value)}
              className="w-full bg-[#0b1220] border border-slate-700/70 rounded px-2 py-1 text-[11px] font-mono text-slate-100 outline-none"
            >
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          ) : (
            <input
              value={value}
              onChange={e => setValue(e.target.value)}
              placeholder={type === 'Float' ? 'Ex. 12.5' : type === 'FilePath' ? 'C:\\Plans\\R+2' : 'Valeur…'}
              className="w-full bg-[#0b1220] border border-slate-700/70 rounded px-2 py-1 text-[11px] font-mono text-slate-100 outline-none focus:border-cyan-400"
              onKeyDown={e => {
                if (e.key === 'Enter') submitForm();
                if (e.key === 'Escape') resetForm();
              }}
            />
          )}
          {error && <div className="text-[10px] text-rose-400">{error}</div>}
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] text-slate-400 hover:bg-slate-800"
            >
              <X size={11} /> Annuler
            </button>
            <button
              type="button"
              onClick={submitForm}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[10px] font-bold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
            >
              <Check size={11} /> {editingId ? 'Enregistrer' : 'Créer'}
            </button>
          </div>
        </div>
      )}

      <div className="space-y-1">
        {variables.length === 0 && !adding && (
          <div className="text-[10.5px] text-slate-500 py-1.5">Aucune variable définie.</div>
        )}
        {variables.map(v => {
          const usedCount = usages[v.name.toLowerCase()] || 0;
          return (
            <div
              key={v.id}
              className="group flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-transparent hover:border-slate-800 hover:bg-slate-800/40 transition-colors text-[11px]"
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: TYPE_COLORS[v.type] || '#38bdf8' }}
                title={v.type}
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-slate-100 truncate">{v.name}</span>
                  {usedCount > 0 && (
                    <span className="text-[9px] font-mono text-cyan-300/80 tabular-nums shrink-0" title={`Utilisée dans ${usedCount} nœud(s)`}>
                      {usedCount}×
                    </span>
                  )}
                </div>
                <div className="font-mono text-[10px] text-slate-400 truncate">
                  {v.value || '—'}
                </div>
              </div>
              <div className="flex items-center gap-0.5 shrink-0 opacity-75 group-hover:opacity-100 transition-opacity">
                <button
                  type="button"
                  onClick={() => handleCopy(v)}
                  title={`Copier \${${v.name}}`}
                  className="p-1 rounded hover:bg-slate-700/70 text-slate-400 hover:text-cyan-300"
                >
                  {copiedId === v.id ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(v)}
                  title="Modifier"
                  className="p-1 rounded hover:bg-slate-700/70 text-slate-400 hover:text-slate-100"
                >
                  <Pencil size={11} />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(v)}
                  title="Supprimer"
                  className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
