import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Check, Cpu, ExternalLink, FileText, FolderOpen, Lock, Monitor,
  Play, PlugZap, RefreshCw, Search, X,
} from 'lucide-react';
import type {
  InstalledCadVersion, LiveCadSession, LiveOpenDoc, UnbridgedCadProcess,
} from '../bridge/bridgeClient';

interface AutoCadManagerModalProps {
  isLiveMode: boolean;
  connected: boolean;
  activePort: number;
  flaskReachable: boolean | null;
  hostWindows: boolean | null;
  installedVersions: InstalledCadVersion[];
  sessions: LiveCadSession[];
  unbridgedProcesses: UnbridgedCadProcess[];
  scanning: boolean;
  switchingKey: string | null;
  launchingKey: string | null;
  commandPrefix: string;
  onRefresh: () => void;
  onLaunchVersion: (version: InstalledCadVersion, dwgPath?: string) => void;
  onSelectSessionOrDoc: (session: LiveCadSession, doc?: LiveOpenDoc) => void;
  onFocusUnbridged: (proc: UnbridgedCadProcess) => void;
  onEnableLive: () => void;
  onOpenBridge: () => void;
  onOpenConnector: () => void;
  onClose: () => void;
}

function formatSessionTitle(s: LiveCadSession): string {
  if (s.year) return `AutoCAD ${s.year}`;
  if (s.target) return s.target.split('/')[0].trim();
  return 'AutoCAD';
}

function formatUnbridgedTitle(p: UnbridgedCadProcess): string {
  if (p.isLt) return p.year ? `AutoCAD LT ${p.year}` : 'AutoCAD LT';
  if (p.year) return `AutoCAD ${p.year}`;
  return p.name || 'AutoCAD';
}

export function AutoCadManagerModal({
  isLiveMode,
  connected,
  activePort,
  flaskReachable,
  hostWindows,
  installedVersions,
  sessions,
  unbridgedProcesses,
  scanning,
  switchingKey,
  launchingKey,
  commandPrefix,
  onRefresh,
  onLaunchVersion,
  onSelectSessionOrDoc,
  onFocusUnbridged,
  onEnableLive,
  onOpenBridge,
  onOpenConnector,
  onClose,
}: AutoCadManagerModalProps) {
  const [query, setQuery] = useState('');
  const [dwgPath, setDwgPath] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const totalOpenDocs = useMemo(
    () => sessions.reduce((sum, s) => sum + s.documents.length, 0),
    [sessions],
  );
  const totalRunning = sessions.length + unbridgedProcesses.length;
  const q = query.trim().toLowerCase();

  const filteredSessions = useMemo(() => {
    if (!q) return sessions;
    return sessions
      .map(s => {
        const hit = `${formatSessionTitle(s)} ${s.pid} ${s.port} ${s.target} ${s.windowTitle || ''}`.toLowerCase().includes(q);
        if (hit) return s;
        const docs = s.documents.filter(d => `${d.name} ${d.path}`.toLowerCase().includes(q));
        return docs.length ? { ...s, documents: docs } : null;
      })
      .filter((s): s is LiveCadSession => s !== null);
  }, [sessions, q]);

  const filteredUnbridged = useMemo(() => {
    if (!q) return unbridgedProcesses;
    return unbridgedProcesses.filter(p =>
      `${formatUnbridgedTitle(p)} ${p.pid} ${p.title} ${p.inferredDocument || ''} ${p.exePath}`.toLowerCase().includes(q),
    );
  }, [unbridgedProcesses, q]);

  const filteredVersions = useMemo(() => {
    if (!q) return installedVersions;
    return installedVersions.filter(v =>
      `${v.name || ''} ${v.year ?? ''} ${v.series || ''} ${v.exePath || ''}`.toLowerCase().includes(q),
    );
  }, [installedVersions, q]);

  const cmdPrefix = commandPrefix || 'KJLASTUDIO_';
  const showNonWindowsBanner = flaskReachable === true && hostWindows === false;
  const showOfflineBanner = flaskReachable === false;

  return (
    <div
      className="kjl-backdrop fixed inset-0 z-[72] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm select-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="kjl-acad-mgr-title"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="kjl-modal-panel kjl-glass-strong w-full max-w-[780px] max-h-[85vh] rounded-2xl border border-slate-700/85 overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-[#08101e]/75">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 flex items-center justify-center shrink-0">
              <Monitor size={19} />
            </div>
            <div className="min-w-0">
              <h2 id="kjl-acad-mgr-title" className="text-[14.5px] font-extrabold text-slate-50 leading-tight truncate">
                Centre AutoCAD — Versions, Sessions &amp; Fichiers DWG
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-slate-400">
                <span className="tabular-nums font-mono text-cyan-300">{installedVersions.length} version(s) installée(s)</span>
                {showOfflineBanner && installedVersions.length > 0 && (
                  <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold">
                    dernier inventaire connu
                  </span>
                )}
                <span>·</span>
                <span className="tabular-nums font-mono text-emerald-300">{totalRunning} session(s) ouverte(s)</span>
                <span>·</span>
                <span className="tabular-nums font-mono text-slate-300">{totalOpenDocs} DWG</span>
                {isLiveMode && (
                  <>
                    <span>·</span>
                    <span className={connected ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                      {connected ? 'Live connecté' : 'Live hors-ligne'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={scanning}
              className="kjl-btn kjl-btn-ghost !py-1.5 !px-2.5 !text-[11px]"
              title="Rescanner les versions installées, sessions actives et fichiers DWG ouverts"
            >
              <RefreshCw size={12} className={scanning ? 'animate-spin text-cyan-300' : ''} />
              {scanning ? 'Scan…' : 'Actualiser'}
            </button>
            <button type="button" onClick={onClose} className="kjl-btn-icon" aria-label="Fermer">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Search & optional status banner */}
        <div className="px-5 py-3 border-b border-slate-800/80 space-y-2.5 shrink-0">
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Rechercher une version (2024, 2026…), un PID, un port ou un fichier .dwg…"
              className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-[#070d19] border border-slate-800 focus:border-cyan-400/70 outline-none text-[11.5px] text-slate-100 placeholder:text-slate-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                aria-label="Effacer le filtre"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {showNonWindowsBanner && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-300" />
              <div className="leading-relaxed">
                Le backend local détecté ne tourne pas sous <strong>Windows</strong>. La détection des versions installées, le lancement d’<code className="font-mono">acad.exe</code> et la bascule de fenêtres AutoCAD nécessitent de lancer le serveur local sur le PC Windows équipé d’AutoCAD.
              </div>
            </div>
          )}

          {showOfflineBanner && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-rose-300" />
                <span className="leading-relaxed">
                  Backend local Flask injoignable — lancez le serveur sur votre PC Windows pour lister les versions AutoCAD installées et les ouvrir directement depuis l’interface.
                </span>
              </div>
              <button type="button" onClick={() => { onClose(); onOpenConnector(); }} className="kjl-btn kjl-btn-ghost !py-1 !px-2 !text-[10px] shrink-0">
                <PlugZap size={11} /> Connecteur
              </button>
            </div>
          )}

          {!isLiveMode && !showOfflineBanner && !showNonWindowsBanner && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/8 px-3 py-2 text-[11px] text-cyan-100">
              <span>Mode démo actif — activez <strong>Live Réel</strong> pour suivre en continu les sessions et DWG ouverts dans AutoCAD.</span>
              <button type="button" onClick={onEnableLive} className="kjl-btn !py-1 !px-2.5 !text-[10px] bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25 shrink-0">
                <PlugZap size={11} /> Activer Live
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 min-h-0">
          {/* SECTION 1: SESSIONS OUVERTES & FICHIERS DWG */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-300">
                Sessions ouvertes &amp; fichiers DWG ({filteredSessions.length + filteredUnbridged.length})
              </h3>
              <span className="text-[10px] font-mono text-slate-500">
                Cliquez un fichier pour basculer dans AutoCAD
              </span>
            </div>

            {filteredSessions.length === 0 && filteredUnbridged.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 bg-[#070d19]/70 px-4 py-5 text-center text-[11.5px] text-slate-400">
                {q
                  ? `Aucune session ou fichier DWG ne correspond à « ${query} ».`
                  : 'Aucune session AutoCAD ouverte détectée pour le moment. Ouvrez une version installée ci-dessous pour démarrer.'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredSessions.map(sess => {
                  const isSelectedSess = sess.port === activePort;
                  const sessKey = `${sess.port}:session`;
                  return (
                    <div
                      key={`mgr-sess-${sess.port}-${sess.pid}`}
                      className={`rounded-xl border p-3 space-y-2 ${
                        isSelectedSess
                          ? 'bg-cyan-500/8 border-cyan-500/45'
                          : 'bg-[#08101e] border-slate-800/90'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${sess.authFailed ? 'bg-rose-400' : sess.isForeground ? 'bg-emerald-400 pulse-dot' : isSelectedSess ? 'bg-cyan-400' : 'bg-slate-500'}`} />
                          <span className="text-[12.5px] font-bold text-slate-100 truncate">
                            {formatSessionTitle(sess)}
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-slate-400 px-1.5 py-0.5 rounded bg-slate-800/80 border border-slate-700/70">
                            PID {sess.pid} · :{sess.port}
                          </span>
                          {sess.isForeground && (
                            <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                              Premier plan
                            </span>
                          )}
                          {isSelectedSess && (
                            <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-200 inline-flex items-center gap-1">
                              <Check size={10} /> Studio
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectSessionOrDoc(sess)}
                          disabled={switchingKey !== null}
                          className="kjl-btn kjl-btn-ghost !py-1 !px-2.5 !text-[10.5px] shrink-0"
                          title="Mettre cette session AutoCAD au premier plan et connecter le Studio"
                        >
                          {switchingKey === sessKey ? (
                            <RefreshCw size={11} className="animate-spin text-cyan-300" />
                          ) : (
                            <ExternalLink size={11} className="text-cyan-300" />
                          )}
                          Activer dans AutoCAD
                        </button>
                      </div>

                      {(sess.windowTitle || sess.exePath) && (
                        <div className="text-[9.5px] font-mono text-slate-500 truncate">
                          {sess.windowTitle || sess.exePath}
                        </div>
                      )}

                      {sess.authFailed ? (
                        <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[10.5px] text-rose-200">
                          Jeton refusé (401) sur :{sess.port} — relancez <code className="font-mono">npm run dev</code> ou tapez <code className="font-mono">{cmdPrefix}RESTART</code> dans AutoCAD.
                        </div>
                      ) : sess.documents.length === 0 ? (
                        <div className="text-[10.5px] text-slate-500 italic px-2 py-1">
                          Aucun fichier DWG ouvert dans cette session.
                        </div>
                      ) : (
                        <div className="space-y-1 pl-2 border-l-2 border-slate-800/90">
                          {sess.documents.map(doc => {
                            const docKey = `${sess.port}:${doc.identity || doc.name}`;
                            const isLiveActive = isSelectedSess && doc.isActive;
                            return (
                              <div
                                key={`mgr-doc-${docKey}`}
                                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border transition-colors ${
                                  isLiveActive
                                    ? 'bg-emerald-500/15 border-emerald-500/45'
                                    : 'bg-[#0b1220] border-slate-800/80 hover:border-cyan-500/40'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                  <FileText size={13} className={isLiveActive ? 'text-emerald-300 shrink-0' : 'text-slate-400 shrink-0'} />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[11px] font-mono font-semibold text-slate-100 truncate">{doc.name || 'SansNom.dwg'}</span>
                                      {doc.isReadOnly && (
                                        <span className="inline-flex items-center gap-0.5 text-[9px] text-amber-300 font-semibold shrink-0" title="Lecture seule">
                                          <Lock size={9} /> RO
                                        </span>
                                      )}
                                      {doc.isActive && (
                                        <span className="text-[9px] font-bold text-emerald-300 shrink-0">Actif CAD</span>
                                      )}
                                    </div>
                                    {doc.path && (
                                      <div className="text-[9.5px] font-mono text-slate-500 truncate">{doc.path}</div>
                                    )}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => onSelectSessionOrDoc(sess, doc)}
                                  disabled={switchingKey !== null}
                                  className={`kjl-btn !py-1 !px-2 !text-[10px] shrink-0 ${
                                    isLiveActive
                                      ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-100'
                                      : 'kjl-btn-ghost'
                                  }`}
                                  title="Basculer directement AutoCAD et le Studio sur ce fichier DWG"
                                >
                                  {switchingKey === docKey ? (
                                    <RefreshCw size={10} className="animate-spin" />
                                  ) : isLiveActive ? (
                                    <Check size={10} />
                                  ) : (
                                    <ExternalLink size={10} />
                                  )}
                                  {isLiveActive ? 'Actif' : 'Basculer'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}

                {filteredUnbridged.map(proc => {
                  const procKey = `pid:${proc.pid}`;
                  return (
                    <div
                      key={`mgr-unb-${proc.pid}`}
                      className="rounded-xl border border-amber-500/35 bg-amber-500/8 p-3 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                          <span className="text-[12px] font-bold text-amber-100 truncate">
                            {formatUnbridgedTitle(proc)}
                          </span>
                          <span className="text-[9.5px] font-mono tabular-nums text-amber-300/80 px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/25">
                            PID {proc.pid} · sans bridge
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onFocusUnbridged(proc)}
                          disabled={switchingKey !== null}
                          className="kjl-btn !py-1 !px-2.5 !text-[10.5px] bg-amber-500/20 border-amber-500/40 text-amber-100 hover:bg-amber-500/30 shrink-0"
                        >
                          {switchingKey === procKey ? (
                            <RefreshCw size={11} className="animate-spin" />
                          ) : (
                            <ExternalLink size={11} />
                          )}
                          Premier plan
                        </button>
                      </div>
                      {proc.inferredDocument && (
                        <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-slate-200 pl-2 border-l-2 border-amber-500/35">
                          <FileText size={11} className="text-amber-300 shrink-0" />
                          <span className="truncate">{proc.inferredDocument}</span>
                          <span className="text-[9px] text-slate-500 font-sans">(détecté depuis la fenêtre)</span>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-amber-300/90">
                        <span>
                          {proc.isLt
                            ? 'AutoCAD LT ne prend pas en charge les plugins .NET.'
                            : proc.pluginForThisVersion
                              ? `Plugin présent — tapez ${cmdPrefix}START dans AutoCAD pour lister tous les DWG ouverts.`
                              : 'Plugin Bridge C# non déployé pour cette version.'}
                        </span>
                        {!proc.isLt && !proc.pluginForThisVersion && (
                          <button
                            type="button"
                            onClick={() => { onClose(); onOpenBridge(); }}
                            className="text-cyan-300 hover:text-cyan-200 font-bold shrink-0"
                          >
                            Déployer →
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* SECTION 2: VERSIONS AUTOCAD INSTALLÉES */}
          <section className="space-y-2.5 pt-2 border-t border-slate-800/80">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-300">
                Versions AutoCAD installées sur ce PC ({filteredVersions.length})
              </h3>
              <span className="text-[10px] font-mono text-slate-500">
                Ouvrir directement depuis l’interface
              </span>
            </div>

            <label className="flex items-center gap-2 rounded-lg bg-[#070d19] border border-slate-800 px-2.5 py-1.5 focus-within:border-cyan-500/60">
              <FolderOpen size={13} className="text-slate-500 shrink-0" />
              <input
                type="text"
                value={dwgPath}
                onChange={e => setDwgPath(e.target.value)}
                placeholder="Chemin complet d’un fichier .dwg à ouvrir au lancement (optionnel, ex. C:\Projets\Plan.dwg)"
                className="flex-1 min-w-0 bg-transparent text-[11px] font-mono text-slate-200 placeholder:text-slate-600 outline-none"
              />
              {dwgPath && (
                <button
                  type="button"
                  onClick={() => setDwgPath('')}
                  className="text-slate-500 hover:text-slate-200 shrink-0"
                  aria-label="Vider le chemin DWG"
                >
                  <X size={11} />
                </button>
              )}
            </label>

            {filteredVersions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 bg-[#070d19]/70 px-4 py-5 text-center text-[11.5px] text-slate-400">
                {q
                  ? `Aucune version installée ne correspond à « ${query} ».`
                  : showNonWindowsBanner || showOfflineBanner
                    ? 'Aucune installation locale lue dans cet environnement.'
                    : 'Aucune installation AutoCAD détectée — cliquez « Actualiser » pour relancer le scan du registre Windows.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2">
                {filteredVersions.map((v, idx) => {
                  const key = v.exePath || `year:${v.year ?? idx}`;
                  const isLaunching = launchingKey === key;
                  const canLaunch = Boolean(v.exeExists && v.exePath);
                  return (
                    <div
                      key={`mgr-ver-${key}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#08101e] hover:border-cyan-500/35 px-3 py-2.5 transition-colors"
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border text-[11px] font-bold font-mono ${
                          v.isLt
                            ? 'bg-slate-800/60 border-slate-700 text-slate-400'
                            : v.pluginForThisVersion
                              ? 'bg-cyan-500/12 border-cyan-500/35 text-cyan-200'
                              : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                        }`}>
                          {v.year ? String(v.year).slice(-2) : 'CAD'}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[12px] font-bold text-slate-100 truncate">
                              {v.name || `AutoCAD ${v.year ?? ''}`}
                            </span>
                            {v.series && (
                              <span className="text-[9.5px] font-mono text-slate-400">({v.series})</span>
                            )}
                            {v.runningInstances > 0 && (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 tabular-nums">
                                {v.runningInstances} ouvert{v.runningInstances > 1 ? 's' : ''}
                              </span>
                            )}
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                              v.isLt
                                ? 'bg-slate-800 border-slate-700 text-slate-400'
                                : v.pluginForThisVersion
                                  ? 'bg-cyan-500/12 border-cyan-500/35 text-cyan-200'
                                  : 'bg-amber-500/12 border-amber-500/35 text-amber-200'
                            }`}>
                              {v.isLt ? 'LT' : v.pluginForThisVersion ? 'Bridge OK' : 'Sans bridge'}
                            </span>
                          </div>
                          <div className="text-[9.5px] font-mono text-slate-500 truncate mt-0.5">
                            {v.exePath || 'Chemin exécutable non détecté'}
                          </div>
                          {!v.exeExists && (
                            <div className="text-[9.5px] text-rose-300 mt-0.5">Exécutable introuvable sur le disque.</div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!v.isLt && !v.pluginForThisVersion && v.supported && (
                          <button
                            type="button"
                            onClick={() => { onClose(); onOpenBridge(); }}
                            className="kjl-btn kjl-btn-ghost !py-1.5 !px-2 !text-[10px]"
                            title="Ouvrir Bridge C# pour déployer le plugin"
                          >
                            <Cpu size={11} className="text-cyan-300" /> Déployer
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onLaunchVersion(v, dwgPath.trim() || undefined)}
                          disabled={!canLaunch || launchingKey !== null}
                          className="kjl-btn kjl-btn-primary !py-1.5 !px-3 !text-[10.5px] disabled:opacity-40 disabled:pointer-events-none"
                          title={canLaunch
                            ? `Lancer ${v.name || `AutoCAD ${v.year ?? ''}`}${dwgPath.trim() ? ` avec ${dwgPath.trim()}` : ''}`
                            : 'Exécutable introuvable'}
                        >
                          {isLaunching ? (
                            <RefreshCw size={11} className="animate-spin" />
                          ) : (
                            <Play size={11} />
                          )}
                          {isLaunching ? 'Lancement…' : dwgPath.trim() ? 'Ouvrir DWG' : 'Ouvrir'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 bg-[#080e1b] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => { onClose(); onOpenBridge(); }} className="kjl-btn kjl-btn-ghost !py-1.5 !px-2.5 !text-[10.5px]">
              <Cpu size={12} className="text-cyan-300" /> Bridge C#
            </button>
            <button type="button" onClick={() => { onClose(); onOpenConnector(); }} className="kjl-btn kjl-btn-ghost !py-1.5 !px-2.5 !text-[10.5px]">
              <PlugZap size={12} className="text-emerald-300" /> Connecteur Live
            </button>
          </div>
          <button type="button" onClick={onClose} className="kjl-btn kjl-btn-ghost !py-1.5 !px-3 !text-[10.5px]">
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
