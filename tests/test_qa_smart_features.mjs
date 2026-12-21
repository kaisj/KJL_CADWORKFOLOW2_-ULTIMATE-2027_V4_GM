/**
 * Suite de tests automatisés — Fonctionnalités smart QA/QC :
 * - Règles métier locales en langage naturel (parsing FR, persistance, assainissement, évaluation)
 * - Réparation QA guidée pas-à-pas avec preuves avant/après (journal, manuel, ignoré, échec)
 * - Rapport narratif automatique + classeur Excel enrichi 6 feuilles (QA et Batch)
 * - Intégration Bundle projet (.kjlproject.json) et Batch Multi-DWG
 * Exécution : node tests/test_qa_smart_features.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjl-qa-smart-'));
await esbuild.build({
  entryPoints: [
    'src/catalog.ts',
    'src/bridge/acadMatrix.ts',
    'src/utils/qaEngine.ts',
    'src/utils/businessRules.ts',
    'src/utils/qaRepair.ts',
    'src/utils/qaNarrative.ts',
    'src/utils/batchWorkflow.ts',
    'src/utils/projectBundle.ts',
  ],
  outdir,
  bundle: true,
  format: 'esm',
  platform: 'node',
});

const imp = (f) => import(pathToFileURL(path.join(outdir, f)).href);
const cat = await imp('catalog.js');
const { DEFAULT_BRIDGE_SETTINGS } = await imp('bridge/acadMatrix.js');
const qa = await imp('utils/qaEngine.js');
const br = await imp('utils/businessRules.js');
const rep = await imp('utils/qaRepair.js');
const nar = await imp('utils/qaNarrative.js');
const batch = await imp('utils/batchWorkflow.js');
const proj = await imp('utils/projectBundle.js');

function createMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

const mkEnt = (handle, type, layer, extra = {}) => ({
  handle,
  type,
  layer,
  block: '',
  text: '',
  mark: '',
  x: 0,
  y: 0,
  z: 0,
  length: 0,
  area: 0,
  color: '#e2e8f0',
  lt: 'Continuous',
  rot: 0,
  ...extra,
});

function makeBusinessRules() {
  const existing = [];
  const add = (sentence, opts = {}) => {
    const res = br.createBusinessRule(sentence, existing, opts);
    assert.equal(res.ok, true, `Création règle impossible : ${res.error}`);
    existing.push(res.rule);
    return res.rule;
  };
  const height = add('Les textes doivent mesurer au moins 20 mm');
  const forbidden = add('Aucune entité sur le calque DEFPOINTS', { fallbackLayer: 'STRUCTURE' });
  const mark = add('Les blocs PT- doivent avoir un attribut MARK');
  const required = add('Les textes doivent être sur le calque ANNOTATIONS');
  const zero = add('Aucune ligne de longueur nulle');
  const duplicates = add('Aucun doublon géométrique sur le calque ARCHI');
  const empty = add('Aucun texte vide');
  return { rules: existing, height, forbidden, mark, required, zero, duplicates, empty };
}

function makeEntities() {
  return [
    mkEnt('T1', 'TEXT', 'ANNOTATIONS', { text: 'Titre', hText: 10, x: 10, y: 10 }),
    mkEnt('T2', 'TEXT', 'ARCHI', { text: 'Note', hText: 30, x: 20, y: 10 }),
    mkEnt('T3', 'TEXT', 'ARCHI', { text: '', hText: 30, x: 25, y: 10 }),
    mkEnt('I1', 'INSERT', 'STRUCTURE', { block: 'PT-01', mark: '', x: 30, y: 10 }),
    mkEnt('I2', 'INSERT', 'STRUCTURE', { block: 'PT-02', mark: 'M-2', x: 40, y: 10 }),
    mkEnt('L1', 'LINE', 'DEFPOINTS', { length: 100, x: 50, y: 10 }),
    mkEnt('L2', 'LINE', 'ARCHI', { length: 0, x: 60, y: 10 }),
    mkEnt('L3', 'LINE', 'ARCHI', { length: 0, x: 60, y: 10 }),
  ];
}

function makeCleanProfile(overrides = {}) {
  const profile = qa.cloneQaProfile(qa.BUILTIN_QA_PROFILES[0]);
  for (const key of Object.keys(profile.rules)) profile.rules[key] = false;
  return Object.assign(profile, { fallbackLayer: 'STRUCTURE' }, overrides);
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  console.log('=== Fonctionnalités smart QA/QC : Règles métier NL, Réparation guidée avec preuves, Rapport narratif ===');

  await test('Règles métier NL : interprétation française déterministe des 8 familles de règles', () => {
    const h = br.parseBusinessRuleSentence('Les textes doivent mesurer au moins 20 mm');
    assert.equal(h.ok, true);
    assert.equal(h.draft.kind, 'text-min-height');
    assert.equal(h.draft.params.minHeight, 20);
    assert.equal(h.draft.params.entityType, 'TEXT');
    assert.equal(h.draft.severity, 'Mineure');
    assert.ok(h.draft.interpretation.includes('20'));

    const f = br.parseBusinessRuleSentence('Aucune entité sur le calque DEFPOINTS', { fallbackLayer: 'STRUCTURE' });
    assert.equal(f.ok, true);
    assert.equal(f.draft.kind, 'forbidden-layer');
    assert.equal(f.draft.params.layer, 'DEFPOINTS');
    assert.equal(f.draft.params.targetLayer, 'STRUCTURE');
    assert.equal(f.draft.severity, 'Majeure');

    const m = br.parseBusinessRuleSentence('Les blocs PT- doivent avoir un attribut MARK');
    assert.equal(m.ok, true);
    assert.equal(m.draft.kind, 'mark-required');
    assert.equal(m.draft.params.blockPrefix, 'PT-');
    assert.equal(m.draft.params.markName, 'MARK');

    const req = br.parseBusinessRuleSentence('Les textes doivent être sur le calque ANNOTATIONS');
    assert.equal(req.ok, true);
    assert.equal(req.draft.kind, 'required-layer');
    assert.equal(req.draft.params.targetLayer, 'ANNOTATIONS');
    assert.equal(req.draft.params.entityType, 'TEXT');

    const b = br.parseBusinessRuleSentence('Les entités ne doivent pas dépasser les limites 500 x 400');
    assert.equal(b.ok, true);
    assert.equal(b.draft.kind, 'out-of-bounds');
    assert.equal(b.draft.params.maxX, 500);
    assert.equal(b.draft.params.maxY, 400);
    assert.equal(b.draft.severity, 'Critique');

    const z = br.parseBusinessRuleSentence('Aucune ligne de longueur nulle critique');
    assert.equal(z.ok, true);
    assert.equal(z.draft.kind, 'no-zero-length');
    assert.equal(z.draft.severity, 'Critique');

    const dup = br.parseBusinessRuleSentence('Aucun doublon géométrique sur le calque ARCHI');
    assert.equal(dup.ok, true);
    assert.equal(dup.draft.kind, 'no-duplicates');
    assert.equal(dup.draft.params.layer, 'ARCHI');

    const empty = br.parseBusinessRuleSentence('Aucun texte vide');
    assert.equal(empty.ok, true);
    assert.equal(empty.draft.kind, 'no-empty-text');

    const bad = br.parseBusinessRuleSentence('Bonjour le monde');
    assert.equal(bad.ok, false);
    assert.ok(bad.error && bad.error.length > 10);

    const noValue = br.parseBusinessRuleSentence('Les textes doivent mesurer au moins');
    assert.equal(noValue.ok, false);
    assert.ok(noValue.error.includes('hauteur'));

    const preview = br.parseBusinessRulePreview('Aucune entité sur le calque DEFPOINTS');
    assert.equal(preview.ok, true);
    assert.equal(preview.draft.kind, 'forbidden-layer');
  });

  await test('Règles métier : création, anti-doublon, limite 40, persistance locale et assainissement', () => {
    const { rules } = makeBusinessRules();
    assert.deepEqual(rules.map(r => r.code), ['BR-01', 'BR-02', 'BR-03', 'BR-04', 'BR-05', 'BR-06', 'BR-07']);
    const dup = br.createBusinessRule('  LES TEXTES DOIVENT MESURER AU MOINS 20 MM  ', rules);
    assert.equal(dup.ok, false);
    assert.ok(dup.error.includes('existe déjà'));

    const full = Array.from({ length: br.MAX_BUSINESS_RULES }, (_, i) => ({
      ...rules[0],
      id: `x${i}`,
      code: `BR-${String(i + 1).padStart(2, '0')}`,
      sentence: `Règle factice ${i}`,
    }));
    const overflow = br.createBusinessRule('Les textes doivent mesurer au moins 99 mm', full);
    assert.equal(overflow.ok, false);
    assert.ok(overflow.error.includes('Limite'));

    const storage = createMemStorage();
    br.saveBusinessRules(rules, storage);
    const loaded = br.loadBusinessRules(storage);
    assert.equal(loaded.length, rules.length);
    assert.equal(loaded[1].kind, 'forbidden-layer');
    assert.equal(loaded[1].params.targetLayer, 'STRUCTURE');
    assert.equal(loaded[0].severity, 'Mineure');

    const cleaned = br.sanitizeBusinessRules([
      rules[0],
      { ...rules[1], code: 'BR-01' }, // code en doublon -> réattribué
      rules[2],
      { ...rules[2], sentence: rules[2].sentence.toUpperCase() }, // doublon sémantique ignoré
      { sentence: 'Aucune entité sur le calque DEFPOINTS', kind: '__proto__' },
      { sentence: 'Aucun texte vide', extra: 'ignored' },
    ]);
    assert.equal(cleaned.length, 4);
    assert.notEqual(cleaned[1].code, cleaned[0].code);
    assert.ok(cleaned.every(r => typeof r.code === 'string' && r.code.startsWith('BR-')));

    // Préserve le calque cible personnalisé malgré un parsing sans options explicites
    const customTarget = br.sanitizeBusinessRule({ ...rules[1], params: { layer: 'DEFPOINTS', targetLayer: 'MEP-GAIN' } });
    assert.equal(customTarget.params.targetLayer, 'MEP-GAIN');
    assert.equal({}.polluted, undefined);
  });

  await test('Évaluation des règles métier et intégration au moteur QA/QC (score, pénalités, clés corrigées)', () => {
    const { rules, height, forbidden, mark, required, zero, duplicates, empty } = makeBusinessRules();
    const ents = makeEntities();
    const issues = br.evaluateBusinessRules(ents, rules, { tolerance: 0.01, fallbackLayer: 'STRUCTURE' });
    const countBy = (code) => issues.filter(i => i.rule === code).length;
    assert.equal(countBy(height.code), 1);
    assert.equal(countBy(forbidden.code), 1);
    assert.equal(countBy(mark.code), 1);
    assert.equal(countBy(required.code), 2);
    assert.equal(countBy(zero.code), 2);
    assert.equal(countBy(duplicates.code), 1);
    assert.equal(countBy(empty.code), 1);
    assert.equal(issues.length, 9);

    const forbiddenIssue = issues.find(i => i.rule === forbidden.code);
    assert.equal(forbiddenIssue.handle, 'L1');
    assert.equal(forbiddenIssue.source, 'business');
    assert.equal(forbiddenIssue.repairLayer, 'STRUCTURE');
    assert.equal(forbiddenIssue.severity, 'Majeure');
    assert.equal(forbiddenIssue.ruleName, forbidden.name);

    const markIssue = issues.find(i => i.rule === mark.code);
    assert.equal(markIssue.handle, 'I1');
    assert.ok(markIssue.msg.includes('MARK'));

    const requiredHandles = issues.filter(i => i.rule === required.code).map(i => i.handle).sort();
    assert.deepEqual(requiredHandles, ['T2', 'T3']);

    // Désactivation d'une règle => plus d'anomalie correspondante
    const withoutMark = br.evaluateBusinessRules(ents, rules.map(r => (r.id === mark.id ? { ...r, enabled: false } : r)));
    assert.equal(withoutMark.filter(i => i.rule === mark.code).length, 0);
    assert.equal(withoutMark.length, 8);

    // Intégration moteur QA : profil neutre + règles métier
    const profile = makeCleanProfile();
    const summary = qa.evaluateLocalQaWithProfile(ents, profile, new Set(), rules);
    assert.equal(summary.totalIssues, 9);
    assert.equal(summary.score, 100 - qa.qaPenalty(summary.issues));
    assert.equal(summary.score, 29);
    assert.ok(summary.issues.some(i => i.source === 'business' && i.rule === forbidden.code));

    // Clé corrigée (handle + règle) retirée du décompte et du score
    const fixedKeys = new Set(['L1' + forbidden.code]);
    const afterFix = qa.evaluateLocalQaWithProfile(ents, profile, fixedKeys, rules);
    assert.equal(afterFix.totalIssues, 8);
    assert.equal(afterFix.score, 38);
  });

  await test('Réparation QA guidée : preuve avant/après, journal, manuel, ignoré, échec et absence d’entité', () => {
    const { rules, forbidden, height } = makeBusinessRules();
    const ents = makeEntities();
    const profile = makeCleanProfile();
    const issues = qa.evaluateLocalQaWithProfile(ents, profile, new Set(), rules).issues;
    const forbiddenIssue = issues.find(i => i.rule === forbidden.code && i.handle === 'L1');
    const heightIssue = issues.find(i => i.rule === height.code && i.handle === 'T1');

    const proof = rep.captureEntityProof(ents.find(e => e.handle === 'L1'));
    assert.equal(proof.handle, 'L1');
    assert.equal(proof.layer, 'DEFPOINTS');
    assert.ok(rep.formatEntityProof(proof).includes('#L1') && rep.formatEntityProof(proof).includes('DEFPOINTS'));

    const meta = { source: 'demo', documentName: 'Plan_Test.dwg' };
    const applied = rep.applyGuidedRepair(ents, forbiddenIssue, profile, meta);
    assert.equal(applied.changed, true);
    assert.equal(applied.record.status, 'fixed');
    assert.equal(applied.record.rule, forbidden.code);
    assert.equal(applied.record.handle, 'L1');
    assert.equal(applied.record.before.layer, 'DEFPOINTS');
    assert.equal(applied.record.after.layer, 'STRUCTURE');
    assert.equal(applied.record.action, 'CHANGE_LAYER → STRUCTURE');
    assert.ok(applied.record.id.startsWith('rep_'));
    assert.ok(!Number.isNaN(Date.parse(applied.record.timestamp)));
    assert.equal(applied.record.documentName, 'Plan_Test.dwg');
    assert.equal(applied.entities.find(e => e.handle === 'L1').layer, 'STRUCTURE');
    // L'entité d'origine n'est pas mutée
    assert.equal(ents.find(e => e.handle === 'L1').layer, 'DEFPOINTS');
    assert.ok(rep.formatRepairRecordLine(applied.record).includes('CORRIGÉ'));

    // Rejouer sur les entités déjà corrigées => ignorée (aucune modification)
    const replay = rep.applyGuidedRepair(applied.entities, forbiddenIssue, profile, meta);
    assert.equal(replay.changed, false);
    assert.equal(replay.record.status, 'skipped');
    assert.equal(replay.record.before.layer, 'STRUCTURE');

    // Anomalie sans cible automatique => correction manuelle consignée
    const manual = rep.applyGuidedRepair(ents, heightIssue, profile, meta);
    assert.equal(manual.changed, false);
    assert.equal(manual.record.status, 'manual');
    assert.equal(manual.record.before.handle, 'T1');
    assert.ok(manual.record.note && manual.record.note.includes('20'));

    // Handle introuvable => échec tracé
    const failed = rep.applyGuidedRepair([], forbiddenIssue, profile, meta);
    assert.equal(failed.changed, false);
    assert.equal(failed.record.status, 'failed');
    assert.equal(failed.record.before, null);
    assert.equal(failed.record.after, null);

    const manualRecord = rep.buildManualRepairRecord(heightIssue, ents, meta);
    const skippedRecord = rep.buildSkippedRepairRecord(forbiddenIssue, ents, meta);
    assert.equal(manualRecord.status, 'manual');
    assert.equal(skippedRecord.status, 'skipped');
    assert.equal(manualRecord.before.handle, 'T1');

    const committed = rep.buildCommittedRepairRecord(forbiddenIssue, profile, ents, {
      source: 'live',
      documentName: 'DWG actif',
      note: 'Correction AutoCAD appliquée sur le calque STRUCTURE',
    });
    assert.equal(committed.status, 'fixed');
    assert.equal(committed.source, 'live');
    assert.equal(committed.before.layer, 'DEFPOINTS');
    assert.equal(committed.after.layer, 'STRUCTURE');
    const committedMissing = rep.buildCommittedRepairRecord(forbiddenIssue, profile, [], { source: 'live' });
    assert.equal(committedMissing.status, 'fixed');
    assert.equal(committedMissing.before, null);

    const summary = rep.summarizeRepairRecords([applied.record, manualRecord, skippedRecord, failed.record]);
    assert.deepEqual(summary, { total: 4, fixed: 1, skipped: 1, manual: 1, failed: 1 });
  });

  await test('Rapport narratif QA automatique + classeur Excel enrichi 6 feuilles', () => {
    const { rules, forbidden, height } = makeBusinessRules();
    const ents = makeEntities();
    const profile = makeCleanProfile();
    const summary = qa.evaluateLocalQaWithProfile(ents, profile, new Set(), rules);
    const forbiddenIssue = summary.issues.find(i => i.rule === forbidden.code && i.handle === 'L1');
    const heightIssue = summary.issues.find(i => i.rule === height.code && i.handle === 'T1');
    const meta = { source: 'demo', documentName: 'Plan_Test.dwg' };
    const applied = rep.applyGuidedRepair(ents, forbiddenIssue, profile, meta);
    const manualRecord = rep.buildManualRepairRecord(heightIssue, ents, meta);
    const repairRecords = [applied.record, manualRecord];

    const input = {
      documentName: 'Plan_Test.dwg',
      source: 'demo',
      profileName: profile.name,
      score: summary.score,
      issues: summary.issues,
      repairRecords,
      businessRules: rules,
      entities: ents,
    };
    const report = nar.buildQaNarrative(input);
    assert.ok(report.title.includes('Plan_Test.dwg'));
    assert.equal(report.score, summary.score);
    assert.ok(['conforme', 'faible', 'modéré', 'élevé', 'critique'].includes(report.riskLevel));
    assert.equal(report.riskLabel, nar.NARRATIVE_RISK_LABELS[report.riskLevel]);
    assert.equal(report.totalDetected, 9);
    assert.equal(report.fixedCount, 1);
    assert.equal(report.counts.total, 8, 'L’anomalie corrigée avec preuve ne doit plus être comptée comme restante');
    assert.ok(report.counts.businessIssues >= 8);
    assert.ok(report.executiveSummary.includes('Plan_Test.dwg'));
    assert.ok(report.keyFindings.length > 0);
    assert.ok(report.recommendations.length > 0);
    assert.ok(report.recommendations[0].priority === 'P1' || report.recommendations[0].priority === 'P2');
    assert.ok(report.conclusion.length > 20);
    assert.ok(report.markdown.includes('# Rapport narratif QA/QC — Plan_Test.dwg'));
    assert.ok(report.markdown.includes('## Résumé exécutif'));
    assert.ok(report.markdown.includes('## Réparations guidées et preuves'));
    assert.ok(report.markdown.includes('## Règles métier évaluées'));
    assert.ok(report.markdown.includes('## Détail des anomalies'));
    assert.ok(report.markdown.includes('CHANGE_LAYER → STRUCTURE'));

    const sheets = nar.buildQaEnrichedSheets(input, report);
    assert.deepEqual(sheets.map(s => s.name), [
      'Synthèse narrative',
      'Rapport narratif',
      'Anomalies détaillées',
      'Réparations & preuves',
      'Recommandations',
      'Règles métier',
    ]);
    assert.ok(sheets[0].rows.some(r => r.Paramètre === 'Niveau de risque' && r.Valeur === report.riskLabel));
    assert.equal(sheets[2].rows.length, 9);
    assert.ok(sheets[2].rows.some(r => r['Nom règle'] === forbidden.name && r.Statut === 'Corrigée'));
    assert.ok(sheets[2].rows.every(r => 'Preuve avant' in r && 'Preuve après' in r));
    assert.equal(sheets[3].rows.length, 2);
    assert.ok(sheets[3].rows[0]['Preuve avant'].includes('layer=DEFPOINTS'));
    assert.ok(sheets[3].rows[0]['Preuve après'].includes('layer=STRUCTURE'));
    assert.ok(sheets[5].rows.some(r => r.Code === forbidden.code && r.Règle === forbidden.sentence));

    const reevaluatedIssues = summary.issues.filter(i => !(i.rule === forbidden.code && i.handle === 'L1'));
    const reevaluatedInput = { ...input, issues: reevaluatedIssues };
    const reevaluated = nar.buildQaNarrative(reevaluatedInput);
    assert.equal(reevaluated.totalDetected, 9);
    assert.equal(reevaluated.counts.total, 8);
    assert.equal(reevaluated.fixedCount, 1);
    assert.ok(reevaluated.executiveSummary.includes('1 ont été réparée(s)'));
    assert.ok(reevaluated.markdown.includes('CHANGE_LAYER → STRUCTURE'));
    const reevaluatedSheets = nar.buildQaEnrichedSheets(reevaluatedInput, reevaluated);
    assert.equal(reevaluatedSheets[2].rows.length, 9);
    assert.ok(reevaluatedSheets[2].rows.some(r => r.Règle === forbidden.code && r.Handle === 'L1' && r.Statut === 'Corrigée'));
  });

  await test('Batch Multi-DWG : règles métier dans les résultats, le récit automatique et les 6 feuilles Excel', () => {
    const { rules, height } = makeBusinessRules();
    const compiled = batch.compileWorkflowToBatchSpec([], [], 'Chaîne QA');
    const profile = qa.cloneQaProfile(qa.BUILTIN_QA_PROFILES[0]);
    const job = {
      ...batch.DEFAULT_BATCH_JOB_CONFIG,
      folder: 'C:\\Projets\\Tour\\Plans',
      outputFolder: '',
      mode: 'qa_only',
      autoFix: false,
      limit: 25,
    };
    const file = batch.DEMO_BATCH_FILES[0];
    const row = batch.evaluateDemoBatchFile(file, job, profile, compiled, true, rules);
    assert.equal(row.Anomalies, row.Issues.length);
    const bizIssue = row.Issues.find(i => i.rule === height.code);
    assert.ok(bizIssue, 'La règle métier hauteur de texte doit remonter dans le résultat batch');
    assert.equal(bizIssue.source, 'business');
    assert.equal(bizIssue.ruleName, height.name);
    assert.ok(bizIssue.expected && bizIssue.actual && bizIssue.fix);
    assert.ok(row.Score < 100);

    const rows = batch.DEMO_BATCH_FILES.map(f =>
      batch.evaluateDemoBatchFile(f, job, profile, compiled, true, rules),
    );
    const meta = {
      folder: job.folder,
      profileName: profile.name,
      workflowName: compiled.workflowName,
      businessRules: rules,
    };
    const sheets = batch.buildBatchExportSheets(rows, meta);
    assert.equal(sheets.length, 6);
    assert.deepEqual(sheets.map(s => s.name), [
      'Synthèse Batch',
      'Détail par DWG',
      'Anomalies QA Multi-DWG',
      'Rapport narratif batch',
      "Plan d'action batch",
      'Règles métier',
    ]);
    assert.ok(sheets[0].rows.some(r => r.Paramètre === 'Résumé narratif' && String(r.Valeur).length > 20));
    assert.ok(sheets[0].rows.some(r => r.Paramètre === 'Niveau de risque'));
    assert.ok(sheets[2].rows.some(r => r.Règle === height.code && r.Source === 'Règle métier' && r['Nom règle'] === height.name));
    assert.ok(sheets[5].rows.some(r => r.Code === height.code && r.Règle === height.sentence));

    const narrative = nar.buildBatchNarrative(rows, {
      folder: job.folder,
      profileName: profile.name,
      workflowName: compiled.workflowName,
    });
    assert.ok(narrative.title.includes(job.folder));
    assert.ok(narrative.narrative.includes(job.folder));
    assert.ok(narrative.findings.length > 0);
    assert.ok(narrative.recommendations.length > 0);
    assert.ok(narrative.markdown.includes('# Rapport narratif Batch'));
    assert.ok(narrative.markdown.includes('## Plan d’action'));
    assert.ok(narrative.markdown.includes('## Détail des anomalies'));
  });

  await test('Bundle projet (.kjlproject.json) : règles métier sérialisées, assainies et restaurées', () => {
    const { rules } = makeBusinessRules();
    const bundle = proj.buildProjectBundle({
      workflowName: 'Projet Règles Métier',
      nodes: [{ id: 'n1', defId: 'doc.active', x: 10, y: 20, params: {}, bricks: [], state: 'idle', outputs: {}, inputs: {} }],
      edges: [],
      qaProfiles: [qa.BUILTIN_QA_PROFILES[0]],
      businessRules: rules,
      activeQaProfileId: qa.BUILTIN_QA_PROFILES[0].id,
      batchRenamePresets: [],
      nlpRules: [],
      batchConfig: batch.DEFAULT_BATCH_JOB_CONFIG,
      bridgeSettings: DEFAULT_BRIDGE_SETTINGS,
    });
    assert.equal(bundle.businessRules.length, rules.length);

    const parsed = proj.parseProjectOrWorkflowJson(JSON.stringify(bundle));
    assert.equal(parsed.ok, true);
    assert.equal(parsed.kind, 'project');
    assert.equal(parsed.businessRules.length, rules.length);
    assert.equal(parsed.businessRules[1].kind, 'forbidden-layer');
    assert.equal(parsed.businessRules[1].params.targetLayer, 'STRUCTURE');
    assert.equal(parsed.businessRules[0].sentence, 'Les textes doivent mesurer au moins 20 mm');

    const poisoned = proj.parseProjectOrWorkflowJson(JSON.stringify({
      ...bundle,
      businessRules: [{ sentence: 'Aucune entité sur le calque DEFPOINTS', kind: '__proto__' }],
    }));
    assert.equal(poisoned.ok, true);
    assert.equal(poisoned.businessRules.length, 0);
  });

  console.log(`\n✓ Tous les tests smart QA/QC ont réussi (${passed}/${passed}).\n`);
} finally {
  fs.rmSync(outdir, { recursive: true, force: true });
}
