import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Check, ChevronDown, Cpu, ExternalLink, FileText, Lock, Monitor, Play, PlugZap, RefreshCw, Search, X,
} from 'lucide-react';
import type {
  InstalledCadVersion, LiveCadSession, LiveOpenDoc, UnbridgedCadProcess,
} from '../bridge/bridgeClient';
import { BRIDGE_PORT_SPAN } from '../bridge/bridgeClient';

interface CadSessionSwitcherProps {
  isLiveMode: boolean;
  connected: boolean;
  activePort: number;
  basePort: number;
  activeYear: number;
  demoDocName: string;
  demoDocPath: string;
  sessions: LiveCadSession[];
  unbridgedProcesses: UnbridgedCadProcess[];
  installedVersions: InstalledCadVersion[];
  scanning: boolean;
  switchingKey: string | null;
  launchingKey?: string | null;
  onSelectSessionOrDoc: (session: LiveCadSession, doc?: LiveOpenDoc) => void;
  onFocusUnbridged: (proc: UnbridgedCadProcess) => void;
  onLaunchVersion?: (version: InstalledCadVersion) => void;
  onOpenCadManager?: () => void;
  onRefresh: () => void;
  onOpenConnector: () => void;
  onOpenBridge: () => void;
  onEnableLive: () => void;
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

export function CadSessionSwitcher({
  isLiveMode,
  connected,
  activePort,
  basePort,
  activeYear,
  demoDocName,
  demoDocPath,
  sessions,
  unbridgedProcesses,
  installedVersions,
  scanning,
  switchingKey,
  launchingKey = null,
  onSelectSessionOrDoc,
  onFocusUnbridged,
  onLaunchVersion,
  onOpenCadManager,
  onRefresh,
  onOpenConnector,
  onOpenBridge,
  onEnableLive,
}: CadSessionSwitcherProps) {
  const [openPopover, setOpenPopover] = useState(false);
  const [query, setQuery] = useState('');
  const [showInstalled, setShowInstalled] = useState(false);
  const [anchorRect, setAnchorRect] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openPopover) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpenPopover(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPopover(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openPopover]);

  const togglePopover = () => {
    if (openPopover) {
      setOpenPopover(false);
      return;
    }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      setAnchorRect({
        top: Math.round(r.bottom + 6),
        right: Math.max(12, Math.round(window.innerWidth - r.right)),
      });
    }
    setOpenPopover(true);
    if (isLiveMode) onRefresh();
  };

  const totalOpenDocs = useMemo(
    () => sessions.reduce((sum, s) => sum + s.documents.length, 0),
    [sessions],
  );
  const activeSession = sessions.find(s => s.port === activePort) || sessions[0] || null;
  const totalRunningCount = sessions.length + unbridgedProcesses.length;

  const q = query.trim().toLowerCase();
  const filteredSessions = useMemo(() => {
    if (!q) return sessions;
    return sessions
      .map(s => {
        const sessMatch = `${formatSessionTitle(s)} ${s.port} ${s.pid} ${s.target} ${s.windowTitle || ''}`.toLowerCase().includes(q);
        if (sessMatch) return s;
        const matchingDocs = s.documents.filter(d => `${d.name} ${d.path}`.toLowerCase().includes(q));
        return matchingDocs.length ? { ...s, documents: matchingDocs } : null;
      })
      .filter((s): s is LiveCadSession => s !== null);
  }, [sessions, q]);

  const filteredUnbridged = useMemo(() => {
    if (!q) return unbridgedProcesses;
    return unbridgedProcesses.filter(p =>
      `${formatUnbridgedTitle(p)} ${p.pid} ${p.title} ${p.inferredDocument || ''} ${p.exePath}`.toLowerCase().includes(q),
    );
  }, [unbridgedProcesses, q]);

  return (
    <div className="shrink-0 min-h-9 px-3 py-1 bg-[#080e1b] border-b border-slate-800/90 flex items-center gap-2 z-25 overflow-x-auto">
      <div className="flex items-center gap-1.5 shrink-0 pr-2 border-r border-slate-800">
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            !isLiveMode
              ? 'bg-amber-400'
              : connected && sessions.length > 0
                ? 'bg-emerald-400 pulse-dot'
                : unbridgedProcesses.length > 0
                  ? 'bg-amber-400'
                  : 'bg-rose-400'
          }`}
        />
        <Monitor size={12} className="text-cyan-300 shrink-0" />
        <span className="text-[10.5px] font-bold tracking-tight text-slate-300">
          Sessions &amp; DWG
        </span>
        {isLiveMode && totalRunningCount > 0 && (
          <span className="text-[10px] font-mono tabular-nums text-cyan-300/90 pl-0.5">
            {sessions.length} bridge
            {unbridgedProcesses.length > 0 ? ` · ${unbridgedProcesses.length} sans bridge` : ''}
            {` · ${totalOpenDocs} DWG`}
          </span>
        )}
      </div>

      {!isLiveMode ? (
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-[#0c1424] border border-amber-500/30 text-[10.5px] shrink-0">
            <span className="font-bold text-amber-200">AutoCAD {activeYear} · Démo</span>
            <span className="text-slate-600">›</span>
            <span
              title={demoDocPath}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-100 font-mono text-[10px]"
            >
              <FileText size={10} />
              {demoDocName}
            </span>
          </div>
          <span className="text-[10px] text-slate-500 truncate hidden md:inline">
            Mode démo locale — activez Live pour lister et basculer en temps réel entre vos sessions AutoCAD ouvertes.
          </span>
          <div className="flex-1" />
          {onOpenCadManager && (
            <button
              onClick={onOpenCadManager}
              className="kjl-btn kjl-btn-ghost !py-1 !px-2.5 !text-[10px] shrink-0"
              title="Lister les versions AutoCAD installées, ouvrir AutoCAD et basculer entre sessions/DWG"
            >
              <Monitor size={11} className="text-cyan-300" /> Versions &amp; Lancer
            </button>
          )}
          <button
            onClick={onEnableLive}
            className="kjl-btn !py-1 !px-2.5 !text-[10px] bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25 shrink-0"
            title="Activer la détection temps réel des sessions AutoCAD ouvertes"
          >
            <PlugZap size={11} /> Passer en Live Réel
          </button>
        </div>
      ) : totalRunningCount === 0 ? (
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <span className="text-[10.5px] text-rose-300/90 inline-flex items-center gap-1.5 truncate">
            <AlertTriangle size={12} className="shrink-0" />
            Aucune session AutoCAD ouverte détectée (ports {basePort}–{Math.min(65535, basePort + BRIDGE_PORT_SPAN - 1)}).
          </span>
          <div className="flex-1" />
          {onOpenCadManager && (
            <button
              onClick={onOpenCadManager}
              className="kjl-btn kjl-btn-primary !py-1 !px-2.5 !text-[10px] shrink-0"
              title="Lister les versions AutoCAD installées et ouvrir AutoCAD directement"
            >
              <Play size={10} /> Versions &amp; Lancer
            </button>
          )}
          {installedVersions.length > 0 && (
            <button
              ref={btnRef}
              onClick={togglePopover}
              className="kjl-btn kjl-btn-ghost !py-1 !px-2 !text-[10px] shrink-0"
            >
              Versions ({installedVersions.length}) <ChevronDown size={11} />
            </button>
          )}
          <button
            onClick={onRefresh}
            className="kjl-btn kjl-btn-ghost !py-1 !px-2 !text-[10px] shrink-0"
            title="Rechercher les sessions AutoCAD ouvertes"
          >
            <RefreshCw size={11} className={scanning ? 'animate-spin' : ''} /> Scanner
          </button>
          <button
            onClick={onOpenConnector}
            className="kjl-btn kjl-btn-ghost !py-1 !px-2 !text-[10px] shrink-0"
          >
            <PlugZap size={11} /> Connecteur
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 flex-1 min-w-0 overflow-x-auto">
            {sessions.map(sess => {
              const isSelectedSess = sess.port === activePort;
              const sessKey = `${sess.port}:session`;
              return (
                <div
                  key={`${sess.port}-${sess.pid}`}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg border shrink-0 transition-all ${
                    isSelectedSess
                      ? 'bg-cyan-500/10 border-cyan-500/45 shadow-[0_0_0_1px_rgba(34,211,238,0.12)]'
                      : 'bg-[#0b1220] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <button
                    onClick={() => onSelectSessionOrDoc(sess)}
                    disabled={switchingKey !== null}
                    title={`${sess.target || 'AutoCAD'} · PID ${sess.pid} · Port ${sess.port}${sess.isForeground ? ' · En premier plan dans Windows' : ' · Cliquer pour activer cette session AutoCAD'}`}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
                      isSelectedSess
                        ? 'text-cyan-200 bg-cyan-500/15 hover:bg-cyan-500/25'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        sess.authFailed
                          ? 'bg-rose-400'
                          : sess.isForeground
                            ? 'bg-emerald-400'
                            : isSelectedSess
                              ? 'bg-cyan-400'
                              : 'bg-slate-500'
                      }`}
                    />
                    <span>{formatSessionTitle(sess)}</span>
                    <span className="font-mono text-[9px] tabular-nums text-slate-400">
                      :{sess.port}
                    </span>
                    {sess.authFailed && (
                      <span className="text-[8.5px] font-mono text-rose-300 pl-0.5">401</span>
                    )}
                    {switchingKey === sessKey && <RefreshCw size={10} className="animate-spin text-cyan-300" />}
                  </button>

                  {sess.documents.length > 0 ? (
                    <div className="flex items-center gap-1 pl-1 border-l border-slate-800/90">
                      {sess.documents.map(doc => {
                        const docKey = `${sess.port}:${doc.identity || doc.name}`;
                        const isLiveActive = isSelectedSess && doc.isActive;
                        const isTabActiveInOther = !isSelectedSess && doc.isActive;
                        return (
                          <button
                            key={docKey}
                            onClick={() => onSelectSessionOrDoc(sess, doc)}
                            disabled={switchingKey !== null}
                            title={`${doc.path || doc.name}${doc.isReadOnly ? ' (Lecture seule)' : ''} — Cliquer pour basculer AutoCAD & le Studio sur ce DWG`}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono transition-all max-w-[170px] ${
                              isLiveActive
                                ? 'bg-emerald-500/20 border border-emerald-400/55 text-emerald-100 font-semibold'
                                : isTabActiveInOther
                                  ? 'bg-slate-800/90 border border-slate-600/70 text-slate-200 hover:border-cyan-400/50 hover:text-cyan-100'
                                  : 'bg-transparent border border-transparent text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                            }`}
                          >
                            <FileText size={10} className={isLiveActive ? 'text-emerald-300 shrink-0' : 'text-slate-500 shrink-0'} />
                            <span className="truncate">{doc.name || 'SansNom.dwg'}</span>
                            {doc.isReadOnly && <Lock size={9} className="text-amber-400 shrink-0" />}
                            {switchingKey === docKey && <RefreshCw size={9} className="animate-spin text-emerald-300 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <span className="text-[9.5px] text-slate-500 italic px-1 border-l border-slate-800/90">
                      aucun DWG
                    </span>
                  )}
                </div>
              );
            })}

            {unbridgedProcesses.map(proc => {
              const procKey = `pid:${proc.pid}`;
              return (
                <div
                  key={procKey}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border border-amber-500/35 bg-amber-500/8 shrink-0"
                >
                  <button
                    onClick={() => onFocusUnbridged(proc)}
                    disabled={switchingKey !== null}
                    title={`${proc.title || proc.exePath || formatUnbridgedTitle(proc)} · PID ${proc.pid} — Cliquer pour activer la fenêtre Windows (${proc.isLt ? 'AutoCAD LT : API .NET indisponible' : proc.pluginForThisVersion ? 'tapez KJLASTUDIO_START dans AutoCAD' : 'déployez le plugin Bridge C#'})`}
                    className="inline-flex items-center gap-1.5 text-[10px] text-amber-200 hover:text-amber-100 transition-colors"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                    <span className="font-bold">{formatUnbridgedTitle(proc)}</span>
                    <span className="text-[9px] text-amber-300/80">sans bridge</span>
                    {proc.inferredDocument && (
                      <span className="font-mono text-[9.5px] text-slate-300 max-w-[140px] truncate border-l border-amber-500/25 pl-1.5">
                        {proc.inferredDocument}
                      </span>
                    )}
                    {switchingKey === procKey && <RefreshCw size={9} className="animate-spin text-amber-300" />}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onOpenCadManager && (
              <button
                onClick={onOpenCadManager}
                title="Ouvrir le Centre AutoCAD (versions installées, lancement, sessions et fichiers DWG)"
                className="kjl-btn kjl-btn-ghost !py-0.5 !px-2 !text-[10px] shrink-0"
              >
                <Play size={10} className="text-cyan-300" />
                <span className="hidden xl:inline">Lancer</span>
              </button>
            )}
            <button
              onClick={onRefresh}
              title="Actualiser la liste des sessions AutoCAD et DWG ouverts"
              className="kjl-btn-icon !w-6 !h-6 shrink-0"
            >
              <RefreshCw size={11} className={scanning ? 'animate-spin text-cyan-300' : ''} />
            </button>
            <button
              ref={btnRef}
              onClick={togglePopover}
              title="Vue détaillée de toutes les sessions, fenêtres AutoCAD et fichiers DWG ouverts"
              className={`kjl-btn kjl-btn-ghost !py-0.5 !px-2 !text-[10px] shrink-0 ${openPopover ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200' : ''}`}
            >
              <span className="tabular-nums">
                {activeSession
                  ? `${formatSessionTitle(activeSession)} · ${activeSession.documents.length} DWG`
                  : `${totalRunningCount} ouvert(s)`}
              </span>
              <ChevronDown size={11} className={`transition-transform ${openPopover ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </>
      )}

      {openPopover && anchorRect && (
        <div
          ref={popRef}
          style={{ top: anchorRect.top, right: anchorRect.right }}
          className="fixed w-[430px] max-w-[calc(100vw-24px)] max-h-[75vh] flex flex-col bg-[#0b1220] border border-slate-700/85 rounded-xl shadow-2xl z-50 overflow-hidden"
        >
          <div className="p-3 border-b border-slate-800 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-100">
                  Sessions AutoCAD &amp; DWG ouverts ({totalRunningCount})
                </div>
                <div className="text-[10px] text-slate-400">
                  Bascule temps réel AutoCAD ⇄ Studio · multi-versions
                </div>
              </div>
              <button onClick={onRefresh} className="kjl-btn kjl-btn-ghost !py-1 !px-2 !text-[10px]">
                <RefreshCw size={11} className={scanning ? 'animate-spin' : ''} /> Actualiser
              </button>
            </div>

            <div className="relative">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Filtrer une session, version ou un .dwg…"
                className="w-full bg-[#070d19] border border-slate-800 focus:border-cyan-500/60 rounded-lg pl-7 pr-7 py-1.5 text-[11px] text-slate-200 placeholder:text-slate-500 outline-none"
              />
              {query && (
                <button
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                  aria-label="Effacer le filtre"
                >
                  <X size={11} />
                </button>
              )}
            </div>
          </div>

          <div className="p-3 overflow-y-auto space-y-3 flex-1 min-h-0">
            {filteredSessions.length > 0 && (
              <div className="space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Sessions Bridge actives ({filteredSessions.length})
                </div>
                {filteredSessions.map(sess => {
                  const isSelectedSess = sess.port === activePort;
                  return (
                    <div
                      key={`pop-${sess.port}-${sess.pid}`}
                      className={`rounded-lg border p-2 space-y-1.5 ${
                        isSelectedSess ? 'bg-cyan-500/8 border-cyan-500/45' : 'bg-[#070d19] border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          onClick={() => { onSelectSessionOrDoc(sess); setOpenPopover(false); }}
                          className="flex items-center gap-1.5 text-left min-w-0 flex-1 group"
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              sess.authFailed ? 'bg-rose-400' : sess.isForeground ? 'bg-emerald-400' : 'bg-cyan-400'
                            }`}
                          />
                          <span className="text-[11px] font-bold text-slate-100 group-hover:text-cyan-200 truncate">
                            {formatSessionTitle(sess)}
                          </span>
                          <span className="text-[9.5px] font-mono tabular-nums text-slate-400 shrink-0">
                            PID {sess.pid} · :{sess.port}
                          </span>
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {sess.isForeground && (
                            <span className="text-[9px] text-emerald-300 font-semibold">Premier plan</span>
                          )}
                          {isSelectedSess ? (
                            <span className="text-[9px] text-cyan-200 font-semibold inline-flex items-center gap-0.5">
                              <Check size={10} /> Studio
                            </span>
                          ) : (
                            <button
                              onClick={() => { onSelectSessionOrDoc(sess); setOpenPopover(false); }}
                              className="text-[9.5px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-cyan-500/20 text-slate-200 hover:text-cyan-200 transition-colors"
                            >
                              Activer
                            </button>
                          )}
                        </div>
                      </div>

                      {(sess.target || sess.windowTitle) && (
                        <div className="text-[9.5px] text-slate-500 font-mono truncate">
                          {sess.target}{sess.windowTitle ? ` · ${sess.windowTitle}` : ''}
                        </div>
                      )}

                      {sess.authFailed ? (
                        <div className="text-[10px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded px-2 py-1">
                          Jeton refusé (401) sur :{sess.port} — relancez npm run dev ou tapez KJLASTUDIO_RESTART.
                        </div>
                      ) : sess.documents.length === 0 ? (
                        <div className="text-[10px] text-slate-500 italic px-1">Aucun DWG ouvert dans cette session</div>
                      ) : (
                        <div className="space-y-1 pt-0.5">
                          {sess.documents.map(doc => {
                            const isLiveActive = isSelectedSess && doc.isActive;
                            return (
                              <button
                                key={`pop-doc-${sess.port}-${doc.identity || doc.name}`}
                                onClick={() => { onSelectSessionOrDoc(sess, doc); setOpenPopover(false); }}
                                className={`w-full text-left px-2 py-1.5 rounded-md border flex items-center justify-between gap-2 transition-colors ${
                                  isLiveActive
                                    ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-100'
                                    : 'bg-slate-900/60 border-slate-800/80 text-slate-300 hover:border-cyan-500/40 hover:bg-slate-800/60'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <FileText size={11} className={isLiveActive ? 'text-emerald-300 shrink-0' : 'text-slate-400 shrink-0'} />
                                    <span className="text-[10.5px] font-mono font-semibold truncate">{doc.name}</span>
                                    {doc.isReadOnly && <Lock size={10} className="text-amber-400 shrink-0" />}
                                  </div>
                                  {doc.path && (
                                    <div className="text-[9px] text-slate-500 font-mono truncate pl-4">{doc.path}</div>
                                  )}
                                </div>
                                {doc.isActive && (
                                  <span className="text-[9px] font-semibold text-emerald-300 shrink-0">
                                    Actif CAD
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {filteredUnbridged.length > 0 && (
              <div className="space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90">
                  AutoCAD ouvert sans Bridge ({filteredUnbridged.length})
                </div>
                {filteredUnbridged.map(proc => (
                  <div
                    key={`pop-unb-${proc.pid}`}
                    className="rounded-lg border border-amber-500/35 bg-[#12110b] p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                        <span className="text-[11px] font-bold text-amber-100 truncate">
                          {formatUnbridgedTitle(proc)}
                        </span>
                        <span className="text-[9.5px] font-mono tabular-nums text-slate-400 shrink-0">
                          PID {proc.pid}
                        </span>
                      </div>
                      <button
                        onClick={() => { onFocusUnbridged(proc); setOpenPopover(false); }}
                        className="text-[9.5px] px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 inline-flex items-center gap-1 shrink-0"
                      >
                        <ExternalLink size={9} /> Premier plan
                      </button>
                    </div>
                    {proc.title && (
                      <div className="text-[9.5px] text-slate-400 font-mono truncate">{proc.title}</div>
                    )}
                    <div className="flex items-center justify-between gap-2 text-[9.5px]">
                      <span className="text-amber-300/90">
                        {proc.isLt
                          ? 'AutoCAD LT non supporté (.NET indisponible).'
                          : proc.pluginForThisVersion
                            ? 'Plugin présent — tapez KJLASTUDIO_START dans AutoCAD.'
                            : 'Plugin Bridge C# non déployé pour cette version.'}
                      </span>
                      {!proc.isLt && !proc.pluginForThisVersion && (
                        <button
                          onClick={() => { setOpenPopover(false); onOpenBridge(); }}
                          className="text-cyan-300 hover:text-cyan-200 font-semibold shrink-0"
                        >
                          Déployer →
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {filteredSessions.length === 0 && filteredUnbridged.length === 0 && (
              <div className="text-center py-4 text-[11px] text-slate-400">
                Aucune session ou DWG correspondant à « {query} ».
              </div>
            )}

            {installedVersions.length > 0 && (
              <div className="pt-1 border-t border-slate-800/80">
                <button
                  onClick={() => setShowInstalled(v => !v)}
                  className="w-full flex items-center justify-between text-[10px] font-semibold text-slate-400 hover:text-slate-200 py-1"
                >
                  <span>Versions AutoCAD installées sur ce PC ({installedVersions.length})</span>
                  <ChevronDown size={11} className={`transition-transform ${showInstalled ? 'rotate-180' : ''}`} />
                </button>
                {showInstalled && (
                  <div className="mt-1.5 space-y-1">
                    {installedVersions.map((v, idx) => {
                      const vKey = v.exePath || `year:${v.year ?? idx}`;
                      const isLaunching = launchingKey === vKey;
                      return (
                        <div
                          key={`${v.year ?? 'x'}-${idx}`}
                          className="flex items-center justify-between gap-2 text-[10px] px-2 py-1 rounded bg-[#070d19] border border-slate-800/80"
                        >
                          <div className="min-w-0 truncate flex-1">
                            <span className="font-semibold text-slate-200">{v.name || `AutoCAD ${v.year ?? ''}`}</span>
                            {v.series && <span className="text-slate-500 font-mono ml-1.5">({v.series})</span>}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 font-mono text-[9px]">
                            {v.runningInstances > 0 && (
                              <span className="text-emerald-300 tabular-nums">{v.runningInstances} ouvert</span>
                            )}
                            <span className={v.isLt ? 'text-slate-500' : v.pluginForThisVersion ? 'text-cyan-300' : 'text-amber-300'}>
                              {v.isLt ? 'LT' : v.pluginForThisVersion ? 'Bridge OK' : 'Sans bridge'}
                            </span>
                            {onLaunchVersion && (
                              <button
                                type="button"
                                onClick={() => onLaunchVersion(v)}
                                disabled={!v.exeExists || !v.exePath || launchingKey !== null}
                                title={v.exeExists ? `Lancer ${v.name || `AutoCAD ${v.year ?? ''}`}` : 'Exécutable introuvable'}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 border border-cyan-500/35 font-sans font-bold text-[9px] disabled:opacity-35"
                              >
                                {isLaunching ? <RefreshCw size={8} className="animate-spin" /> : <Play size={8} />}
                                Ouvrir
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="px-3 py-2 border-t border-slate-800 bg-[#080e1b] flex items-center justify-between gap-2 shrink-0">
            <button onClick={() => { setOpenPopover(false); onOpenBridge(); }} className="kjl-btn kjl-btn-ghost !py-1 !px-2 !text-[10px]">
              <Cpu size={11} className="text-cyan-300" /> Bridge C#
            </button>
            <button onClick={() => { setOpenPopover(false); onOpenConnector(); }} className="kjl-btn kjl-btn-ghost !py-1 !px-2 !text-[10px]">
              <PlugZap size={11} className="text-emerald-300" /> Connecteur
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
