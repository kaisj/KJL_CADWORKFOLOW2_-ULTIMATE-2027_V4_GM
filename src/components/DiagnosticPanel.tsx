import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, HelpCircle, Info, Lightbulb,
  RotateCcw, Search, ShieldCheck, Wrench,
} from 'lucide-react';
import type { DiagnosticAction, ExecutionDiagnostic } from '../utils/executionDiagnostics';
import {
  answerInquiryQuestion, createInquiryState, inquiryAnswerLabel,
  type InquiryAnswer, type InquiryHypothesis, type InquiryState,
} from '../utils/diagnosticInquiry';

interface DiagnosticPanelProps {
  diagnostics: ExecutionDiagnostic[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onAction: (action: DiagnosticAction, diagnostic: ExecutionDiagnostic) => void;
  onClear?: () => void;
}

function ConfidenceBar({ confidence, rank }: { confidence: number; rank: number }) {
  const tone = confidence >= 75
    ? 'bg-cyan-400'
    : confidence >= 45
      ? 'bg-amber-400'
      : 'bg-slate-500';
  return (
    <div className="mt-1.5">
      <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-500 mb-0.5">
        <span>{rank === 0 ? 'Hypothèse principale' : `Hypothèse ${rank + 1}`}</span>
        <span className="font-bold text-slate-300 tabular-nums">{confidence}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
        <div className={`h-full rounded-full ${tone} transition-all`} style={{ width: `${confidence}%` }} />
      </div>
    </div>
  );
}

function formatFactValue(value: string | number | boolean): string {
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '—';
  return value || '—';
}

export function DiagnosticPanel({ diagnostics, activeId, onSelect, onAction, onClear }: DiagnosticPanelProps) {
  const active = useMemo(
    () => diagnostics.find(d => d.id === activeId) || diagnostics[0] || null,
    [diagnostics, activeId],
  );
  const [showEvidence, setShowEvidence] = useState(true);
  const [inquiry, setInquiry] = useState<InquiryState | null>(null);

  useEffect(() => {
    setShowEvidence(true);
    setInquiry(active ? createInquiryState(active) : null);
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
          apparaîtront ici automatiquement avec leurs preuves, l’enquête guidée et les actions recommandées.
        </div>
      </div>
    );
  }

  const currentInquiry = inquiry && inquiry.diagnosticId === active.id
    ? inquiry
    : createInquiryState(active);
  const appActions = active.actions.filter(a => a.kind === 'app');
  const adviceActions = active.actions.filter(a => a.kind === 'advice');
  const isError = active.severity === 'error';
  const remaining: InquiryHypothesis[] = currentInquiry.remaining;
  const eliminated = currentInquiry.eliminated;
  const inquiryInProgress = currentInquiry.status === 'in_progress';
  const resolved = currentInquiry.status === 'resolved';

  const submitAnswer = (answer: InquiryAnswer) => {
    if (!currentInquiry.currentQuestion) return;
    setInquiry(answerInquiryQuestion(currentInquiry, active, currentInquiry.currentQuestion.id, answer));
  };

  const restartInquiry = () => setInquiry(createInquiryState(active));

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

        <section className="rounded-lg border border-cyan-500/25 bg-cyan-500/[0.04] p-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide font-bold text-cyan-200">
              <HelpCircle size={11} /> Enquête guidée
            </div>
            <div className="flex items-center gap-2">
              {currentInquiry.status === 'in_progress' && (
                <span className="text-[9.5px] font-mono text-cyan-200/80">
                  Question {currentInquiry.questionNumber} sur {currentInquiry.maxQuestions}
                </span>
              )}
              {resolved && (
                <span className="text-[9.5px] font-mono text-emerald-300">Résolue</span>
              )}
              {currentInquiry.status === 'undetermined' && (
                <span className="text-[9.5px] font-mono text-amber-200">Non déterminée</span>
              )}
              {currentInquiry.asked.length > 0 && (
                <button
                  type="button"
                  onClick={restartInquiry}
                  className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-slate-400 hover:text-slate-100"
                >
                  <RotateCcw size={10} /> Recommencer
                </button>
              )}
            </div>
          </div>

          {inquiryInProgress && currentInquiry.currentQuestion && (
            <div className="mt-2 space-y-2">
              <div className="h-1 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-cyan-400 transition-all"
                  style={{ width: `${Math.min(100, (currentInquiry.questionNumber / currentInquiry.maxQuestions) * 100)}%` }}
                />
              </div>
              <div className="rounded-md border border-cyan-500/20 bg-[#0b1424] px-2.5 py-2">
                <div className="text-[11.5px] font-bold text-slate-100 leading-snug">
                  {currentInquiry.currentQuestion.text}
                </div>
                {currentInquiry.currentQuestion.hint && (
                  <div className="mt-1 text-[10px] text-slate-400 leading-snug">{currentInquiry.currentQuestion.hint}</div>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => submitAnswer('yes')}
                    className="px-3 py-1.5 rounded-lg text-[10.5px] font-bold bg-emerald-500/15 text-emerald-200 border border-emerald-500/35 hover:bg-emerald-500/25"
                  >
                    Oui
                  </button>
                  <button
                    type="button"
                    onClick={() => submitAnswer('no')}
                    className="px-3 py-1.5 rounded-lg text-[10.5px] font-bold bg-rose-500/15 text-rose-200 border border-rose-500/35 hover:bg-rose-500/25"
                  >
                    Non
                  </button>
                  <button
                    type="button"
                    onClick={() => submitAnswer('unknown')}
                    className="px-3 py-1.5 rounded-lg text-[10.5px] font-bold bg-slate-800/70 text-slate-300 border border-slate-700 hover:bg-slate-800 hover:text-slate-100"
                  >
                    Je ne sais pas
                  </button>
                  <span className="text-[9.5px] text-slate-500">
                    « Je ne sais pas » ne pénalise aucune hypothèse et tente une vérification automatique.
                  </span>
                </div>
              </div>
              {currentInquiry.asked.length > 0 && (
                <div className="space-y-1">
                  {currentInquiry.asked.map((entry, idx) => (
                    <div key={`${entry.questionId}-${idx}`} className="text-[9.5px] text-slate-400 leading-snug">
                      <span className="font-mono text-slate-500">Q{idx + 1}</span> · {entry.questionText}{' '}
                      <span className="font-bold text-slate-200">{inquiryAnswerLabel(entry.answer)}</span>
                      {entry.autoCheckOutcome && (
                        <div className="ml-5 text-[9px] font-mono text-cyan-200/75">{entry.autoCheckOutcome}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {resolved && currentInquiry.resolution && (
            <div className="mt-2 rounded-md border border-emerald-500/30 bg-emerald-500/[0.07] px-2.5 py-2">
              <div className="flex items-start gap-2">
                <ShieldCheck size={14} className="text-emerald-300 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[11.5px] font-bold text-emerald-100 leading-snug">
                    Cause identifiée : {currentInquiry.resolution.title}
                    <span className="ml-1.5 font-mono text-[10px] text-emerald-300">{currentInquiry.resolution.confidence}%</span>
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-emerald-100/80 leading-snug">{currentInquiry.resolution.summary}</div>
                  <div className="mt-1 text-[9.5px] font-mono text-emerald-200/70">{currentInquiry.resolution.reason}</div>
                </div>
              </div>
            </div>
          )}

          {currentInquiry.status === 'undetermined' && (
            <div className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/[0.07] px-2.5 py-2">
              <div className="flex items-start gap-2">
                <AlertTriangle size={14} className="text-amber-300 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[11.5px] font-bold text-amber-100 leading-snug">Cause non déterminée</div>
                  <div className="mt-0.5 text-[10.5px] text-amber-100/80 leading-snug">
                    {currentInquiry.asked.length >= currentInquiry.maxQuestions
                      ? `Après ${currentInquiry.asked.length} questions, aucune hypothèse ne dépasse 50 %.`
                      : 'Aucune hypothèse ne dépasse 50 % et aucune question plus discriminante n’est disponible.'}
                    {' '}Consultez les faits techniques et les preuves ci-dessous.
                  </div>
                </div>
              </div>
            </div>
          )}

          {currentInquiry.autoVerifications.length > 0 && !inquiryInProgress && (
            <div className="mt-2 space-y-1">
              {currentInquiry.autoVerifications.map((entry, idx) => (
                <div key={`${entry.questionId}-${idx}`} className="text-[9.5px] font-mono text-cyan-200/75 leading-snug">
                  • {entry.outcome}
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="grid lg:grid-cols-2 gap-2.5">
          <section className="rounded-lg border border-slate-800 bg-[#0b1220] p-2.5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide font-bold text-slate-400">
                <Wrench size={11} className="text-cyan-300" /> Hypothèses restantes ({remaining.length})
              </div>
              {eliminated.length > 0 && (
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                  {eliminated.length} éliminée{eliminated.length > 1 ? 's' : ''}
                </span>
              )}
            </div>
            {remaining.length > 0 ? (
              <div className="space-y-2">
                {remaining.map((hypothesis, rank) => (
                  <div key={hypothesis.causeId} className="rounded-md border border-slate-800/80 bg-[#0d1526] px-2.5 py-2">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 text-[9px] font-mono font-bold text-slate-500 shrink-0">#{rank + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-bold text-slate-100 leading-snug">{hypothesis.title}</div>
                        <div className="text-[10.5px] text-slate-400 leading-snug mt-0.5">{hypothesis.summary}</div>
                        <ConfidenceBar confidence={hypothesis.confidence} rank={rank} />
                        {hypothesis.boostedBy.length > 0 && (
                          <div className="mt-1 text-[9px] font-mono text-cyan-300/70">
                            Renforcée par l’enquête ({hypothesis.boostedBy.length})
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[10.5px] text-slate-400 leading-snug">
                Toutes les hypothèses ont été éliminées par les réponses. Consultez les faits techniques.
              </div>
            )}
            {eliminated.length > 0 && (
              <div className="mt-2 pt-2 border-t border-slate-800/70 space-y-1">
                {eliminated.map(item => (
                  <div key={item.causeId} className="text-[9.5px] text-slate-500 leading-snug">
                    <span className="line-through">{item.title}</span>
                    {item.eliminationReason && <span className="ml-1 font-mono text-slate-600">— {item.eliminationReason}</span>}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-lg border border-slate-800 bg-[#0b1220] p-2.5">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide font-bold text-slate-400">
                <Info size={11} className="text-cyan-300" /> Faits techniques
              </div>
              <button
                type="button"
                onClick={() => setShowEvidence(v => !v)}
                className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-slate-500 hover:text-slate-200"
              >
                {showEvidence ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                {showEvidence ? 'Masquer' : 'Afficher'}
              </button>
            </div>
            {showEvidence && (
              <div className="space-y-2 select-text">
                {Object.keys(currentInquiry.facts).length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[9px] uppercase tracking-wide font-bold text-slate-500">Contexte</div>
                    {Object.entries(currentInquiry.facts).map(([key, value]) => (
                      <div key={key} className="grid grid-cols-[120px_1fr] gap-2 text-[10px] leading-snug">
                        <span className="text-slate-500 font-mono">{key}</span>
                        <span className="font-mono text-slate-300 break-words">{formatFactValue(value)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {currentInquiry.inputs.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[9px] uppercase tracking-wide font-bold text-slate-500">Entrées reçues</div>
                    {currentInquiry.inputs.map((input, idx) => (
                      <div key={`${input.port}-${idx}`} className="grid grid-cols-[120px_1fr] gap-2 text-[10px] leading-snug">
                        <span className="text-slate-500 font-mono">{input.port}</span>
                        <span className="font-mono text-slate-300 break-words">{input.summary}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="space-y-1">
                  <div className="text-[9px] uppercase tracking-wide font-bold text-slate-500">Preuves observées</div>
                  {currentInquiry.evidence.map((item, idx) => (
                    <div key={`${item.label}-${idx}`} className="grid grid-cols-[120px_1fr] gap-2 text-[10px] leading-snug">
                      <span className="text-slate-500">{item.label}</span>
                      <span className="font-mono text-slate-300 break-words">{item.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        {!inquiryInProgress && adviceActions.length > 0 && (
          <section className={`rounded-lg border p-2.5 ${
            resolved ? 'border-amber-500/25 bg-amber-500/5' : 'border-slate-800 bg-[#0b1220]'
          }`}>
            <div className={`flex items-center gap-1.5 text-[10px] uppercase tracking-wide font-bold mb-1.5 ${
              resolved ? 'text-amber-200' : 'text-slate-400'
            }`}>
              <Lightbulb size={11} /> {resolved ? 'Actions correctives recommandées' : 'Pistes à vérifier'}
            </div>
            <div className="space-y-1.5">
              {adviceActions.map(action => (
                <div key={action.id} className="text-[10.5px] leading-snug">
                  <div className={`font-bold ${resolved ? 'text-amber-100' : 'text-slate-200'}`}>{action.label}</div>
                  {action.hint && (
                    <div className={`mt-0.5 ${resolved ? 'text-amber-100/65' : 'text-slate-400'}`}>{action.hint}</div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {inquiryInProgress && (
          <div className="rounded-lg border border-slate-800 bg-[#0b1220] px-2.5 py-2 text-[10px] text-slate-500">
            Répondez aux questions pour affiner les hypothèses ; les actions correctives s’afficheront dès que la cause sera identifiée.
          </div>
        )}

        {!inquiryInProgress && appActions.length > 0 && (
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
          </div>
        )}

        <div className="text-right text-[9.5px] text-slate-600 font-mono">
          Diagnostic local déterministe · aucune donnée envoyée
        </div>
      </div>
    </div>
  );
}
