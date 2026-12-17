import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Check, ChevronDown, FileText, Lock, Monitor, PlugZap, RefreshCw,
} from 'lucide-react';
import type { LiveCadSession, LiveOpenDoc } from '../bridge/bridgeClient';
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
  scanning: boolean;
  switchingKey: string | null;
  onSelectSessionOrDoc: (session: LiveCadSession, doc?: LiveOpenDoc) => void;
  onRefresh: () => void;
  onOpenConnector: () => void;
  onEnableLive: () => void;
}

function formatSessionTitle(s: LiveCadSession): string {
  if (s.year) return `AutoCAD ${s.year}`;
  if (s.target) return s.target.split('/')[0].trim();
  return 'AutoCAD';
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
  scanning,
  switchingKey,
  onSelectSessionOrDoc,
  onRefresh,
  onOpenConnector,
  onEnableLive,
}: CadSessionSwitcherProps) {
  const [openPopover, setOpenPopover] = useState(false);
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

  const totalOpenDocs = sessions.reduce((sum, s) => sum + s.documents.length, 0);
  const activeSession = sessions.find(s => s.port === activePort) || sessions[0] || null;

  return (
    <div className="shrink-0 min-h-9 px-3 py-1 bg-[#080e1b] border-b border-slate-800/90 flex items-center gap-2 z-25 overflow-x-auto">
      <div className="flex items-center gap-1.5 shrink-0 pr-2 border-r border-slate-800">
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            !isLiveMode
              ? 'bg-amber-400'
              : connected && sessions.length > 0
                ? 'bg-emerald-400 pulse-dot'
                : 'bg-rose-400'
          }`}
        />
        <Monitor size={12} className="text-cyan-300 shrink-0" />
        <span className="text-[10.5px] font-bold tracking-tight text-slate-300">
          Sessions &amp; DWG
        </span>
        {isLiveMode && sessions.length > 0 && (
          <span className="text-[9.5px] font-mono tabular-nums px-1.5 py-0.2 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-200">
            {sessions.length} sess. · {totalOpenDocs} DWG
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
          <button
            onClick={onEnableLive}
            className="kjl-btn !py-1 !px-2.5 !text-[10px] bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25 shrink-0"
            title="Activer la détection temps réel des sessions AutoCAD ouvertes"
          >
            <PlugZap size={11} /> Passer en Live Réel
          </button>
        </div>
      ) : sessions.length === 0 ? (
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <span className="text-[10.5px] text-rose-300/90 inline-flex items-center gap-1.5 truncate">
            <AlertTriangle size={12} className="shrink-0" />
            Aucune session AutoCAD Live détectée sur les ports {basePort}–{Math.min(65535, basePort + BRIDGE_PORT_SPAN - 1)}.
          </span>
          <div className="flex-1" />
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
                    <span className="font-mono text-[9px] text-slate-400">
                      :{sess.port}
                    </span>
                    {sess.authFailed && (
                      <span className="text-[8.5px] px-1 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                        401
                      </span>
                    )}
                    {switchingKey === sessKey && <RefreshCw size={10} className="animate-spin text-cyan-300" />}
                  </button>

                  {sess.documents.length > 0 ? (
                    <div className="flex items-center gap-1 pl-0.5 border-l border-slate-800/90">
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
          </div>

          <div className="flex items-center gap-1 shrink-0">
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
              title="Vue détaillée de toutes les sessions et fichiers ouverts"
              className={`kjl-btn kjl-btn-ghost !py-0.5 !px-2 !text-[10px] shrink-0 ${openPopover ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200' : ''}`}
            >
              <span>
                {activeSession ? `${formatSessionTitle(activeSession)} · ${activeSession.documents.length} doc` : 'Liste'}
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
          className="fixed w-[380px] max-w-[calc(100vw-24px)] max-h-[70vh] overflow-y-auto bg-[#0b1220] border border-slate-700/80 rounded-xl shadow-2xl p-3 z-50 space-y-2.5"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div>
              <div className="text-xs font-bold text-slate-100">
                Sessions AutoCAD actives ({sessions.length})
              </div>
              <div className="text-[10px] text-slate-400">
                Synchronisation temps réel AutoCAD ↔ Studio
              </div>
            </div>
            <button onClick={onRefresh} className="kjl-btn kjl-btn-ghost !py-1 !px-2 !text-[10px]">
              <RefreshCw size={11} className={scanning ? 'animate-spin' : ''} /> Actualiser
            </button>
          </div>

          {sessions.map(sess => {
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
                    <span className="text-[9.5px] font-mono text-slate-400 shrink-0">
                      PID {sess.pid} · :{sess.port}
                    </span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {sess.isForeground && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                        Premier plan
                      </span>
                    )}
                    {isSelectedSess && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 inline-flex items-center gap-0.5">
                        <Check size={9} /> Studio
                      </span>
                    )}
                  </div>
                </div>

                {sess.target && (
                  <div className="text-[9.5px] text-slate-500 font-mono truncate">{sess.target}</div>
                )}

                {sess.authFailed ? (
                  <div className="text-[10px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded px-2 py-1">
                    Jeton refusé (401) sur :{sess.port} — vérifiez le jeton ou exécutez KJLASTUDIO_RESTART.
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
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 shrink-0">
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
    </div>
  );
}
