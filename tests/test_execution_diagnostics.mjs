/**
 * Phase 1 — Diagnostic intelligent : classification des erreurs, détection des faux succès XLSX
 * (0 ligne, chemin C:\Rapports ignoré par le téléchargement navigateur) et garde-fou moteur.
 * Exécution : node tests/test_execution_diagnostics.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjl-diagnostics-'));
await esbuild.build({
  entryPoints: [
    'src/utils/executionDiagnostics.ts',
    'src/utils/diagnosticInquiry.ts',
    'src/engine.ts',
    'src/bridge/acadMatrix.ts',
  ],
  outdir,
  bundle: true,
  format: 'esm',
  platform: 'node',
});

const imp = (f) => import(pathToFileURL(path.join(outdir, f)).href);
const diagnostics = await imp('utils/executionDiagnostics.js');
const inquiry = await imp('utils/diagnosticInquiry.js');
const { executeNodeAsync } = await imp('engine.js');
const { DEFAULT_BRIDGE_SETTINGS } = await imp('bridge/acadMatrix.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const XL_NODE = { id: 'xl1', defId: 'xl.export', params: { 'in:path': 'C:\\Rapports\\coordonnees_PT.xlsx' } };

function buildXlDiagnostic({ rows = 28, outputs = {}, inputs = {}, connectedInputs = ['entities', 'path'], live = true, simulation = false } = {}) {
  return diagnostics.buildExecutionDiagnostic({
    node: XL_NODE,
    nodeCode: 'Excel.ExportEntities',
    nodeName: 'Exporter vers Excel',
    inputs: { entities: { __type: 'SelectionSet', entities: new Array(rows).fill({ handle: 'A1' }) }, path: 'C:\\Rapports\\coordonnees_PT.xlsx', ...inputs },
    outputs: { table: { __type: 'DataTable', rows: new Array(rows).fill({ Handle: 'A1' }) }, rows, requestedPath: 'C:\\Rapports\\coordonnees_PT.xlsx', ...outputs },
    connectedInputs,
    live,
    simulation,
    source: 'live-flask',
    elapsedMs: 12.4,
    runtimeLabel: live ? 'Bridge réel :5280 · Écriture' : 'Démo locale · Écriture',
  });
}

try {
  console.log('=== Phase 1 · Diagnostic des échecs et faux succès ===');

  await test('XLSX 0 ligne sans sélection reliée → cause principale câblage manquant', async () => {
    const diag = diagnosticSample();
    function diagnosticSample() {
      return diagnostics.buildExecutionDiagnostic({
        node: XL_NODE,
        nodeCode: 'Excel.ExportEntities',
        nodeName: 'Exporter vers Excel',
        inputs: { path: 'C:\\Rapports\\coordonnees_PT.xlsx' },
        outputs: { table: { __type: 'DataTable', rows: [] }, rows: 0, workbook: 'coordonnees_PT.xlsx (0 ligne — export ignoré)', downloaded: false, requestedPath: 'C:\\Rapports\\coordonnees_PT.xlsx', outputMode: 'empty-skipped' },
        connectedInputs: ['path'],
        live: true,
        simulation: false,
        source: 'live-flask',
        runtimeLabel: 'Bridge réel :5280 · Écriture',
      });
    }
    assert.ok(diag);
    assert.equal(diag.kind, 'result-anomaly');
    assert.equal(diag.severity, 'warning');
    assert.match(diag.title, /Export Excel vide/);
    assert.match(diag.summary, /0 ligne/);
    assert.match(diag.summary, /aucune sélection n’est reliée/);
    assert.equal(diag.causes[0].id, 'export-input-unconnected');
    assert.ok(diag.causes[0].confidence >= 80);
    assert.ok(diag.actions.some(a => a.id === 'connect-selection' && a.kind === 'advice'));
    assert.equal(diag.facts.rows, 0);
    assert.equal(diag.facts.inputConnected, false);
    assert.equal(diag.facts.requestedPath, 'C:\\Rapports\\coordonnees_PT.xlsx');
  });

  await test('XLSX 0 ligne avec sélection reliée → cause amont vide', async () => {
    const diag = buildXlDiagnostic({ rows: 0, connectedInputs: ['entities', 'path'], outputs: { downloaded: false, outputMode: 'empty-skipped' } });
    assert.ok(diag);
    assert.equal(diag.causes[0].id, 'upstream-empty');
    assert.match(diag.summary, /sélection reçue est vide/);
    assert.ok(diag.causes.some(c => c.id === 'filter-too-strict'));
    assert.equal(diag.facts.inputConnected, true);
  });

  await test('XLSX live 28 lignes vers C:\\Rapports → faux succès téléchargement navigateur détecté', async () => {
    const diag = buildXlDiagnostic({
      rows: 28,
      outputs: {
        workbook: 'coordonnees_PT.xlsx',
        downloaded: true,
        simulated: false,
        requestedPath: 'C:\\Rapports\\coordonnees_PT.xlsx',
        outputMode: 'browser-download',
      },
    });
    assert.ok(diag);
    assert.equal(diag.kind, 'result-anomaly');
    assert.equal(diag.severity, 'warning');
    assert.match(diag.title, /Fichier absent de C:\\Rapports/);
    assert.match(diag.summary, /28 ligne\(s\)/);
    assert.match(diag.summary, /téléchargement navigateur/);
    assert.equal(diag.causes[0].id, 'browser-download-mode');
    assert.ok(diag.causes[0].confidence >= 90);
    assert.ok(diag.causes.some(c => c.id === 'requested-folder-ignored'));
    assert.ok(diag.evidence.some(e => e.label === 'Lignes exportées' && e.value === '28'));
    assert.ok(diag.evidence.some(e => e.label === 'Chemin demandé' && e.value === 'C:\\Rapports\\coordonnees_PT.xlsx'));
    assert.equal(diag.facts.rows, 28);
    assert.equal(diag.facts.outputMode, 'browser-download');
  });

  await test('XLSX live sans dossier demandé et dry-run sans dossier → aucun faux positif', async () => {
    const plain = diagnostics.buildExecutionDiagnostic({
      node: { id: 'xl1', defId: 'xl.export', params: {} },
      nodeCode: 'Excel.ExportEntities',
      nodeName: 'Exporter vers Excel',
      inputs: { path: 'inventaire.xlsx', entities: [{ handle: 'A1' }] },
      outputs: { table: { rows: [{ Handle: 'A1' }] }, rows: 1, workbook: 'inventaire.xlsx', downloaded: true, requestedPath: 'inventaire.xlsx', outputMode: 'browser-download' },
      connectedInputs: ['entities', 'path'],
      live: true,
      simulation: false,
      runtimeLabel: 'Bridge réel :5280 · Écriture',
    });
    assert.equal(plain, null);

    const dry = diagnostics.buildExecutionDiagnostic({
      node: XL_NODE,
      nodeCode: 'Excel.ExportEntities',
      nodeName: 'Exporter vers Excel',
      inputs: { path: 'C:\\Rapports\\coordonnees_PT.xlsx', entities: [{ handle: 'A1' }] },
      outputs: { table: { rows: [{ Handle: 'A1' }] }, rows: 1, workbook: 'coordonnees_PT.xlsx (aperçu — aucun fichier téléchargé)', simulation: true, requestedPath: 'C:\\Rapports\\coordonnees_PT.xlsx', outputMode: 'dry-run' },
      connectedInputs: ['entities', 'path'],
      live: true,
      simulation: true,
      runtimeLabel: 'Bridge réel :5280 · Dry-run',
    });
    assert.equal(dry, null);
  });

  await test('Résultat simulé en mode réel → faux succès signalé', async () => {
    const diag = diagnostics.buildExecutionDiagnostic({
      node: { id: 'n1', defId: 'cs.bridgeHealth', params: {} },
      nodeCode: 'CS.BridgeHealth',
      nodeName: 'Santé bridge',
      inputs: {},
      outputs: { status: { ok: false, simulated: true }, simulated: true },
      connectedInputs: [],
      live: true,
      simulation: false,
      source: 'demo',
      runtimeLabel: 'Bridge réel :5280 · Écriture',
    });
    assert.ok(diag);
    assert.equal(diag.kind, 'result-anomaly');
    assert.match(diag.title, /simulé alors que le mode réel est actif/);
    assert.equal(diag.causes[0].id, 'live-simulated-fallback');
  });

  await test('Classification des erreurs techniques (bridge, XLSX, Python, inconnue)', async () => {
    const bridge = diagnostics.buildExecutionDiagnostic({
      node: { id: 'n1', defId: 'cs.bridgeHealth', params: {} },
      nodeCode: 'CS.BridgeHealth',
      nodeName: 'Santé bridge',
      inputs: {},
      outputs: {},
      connectedInputs: [],
      error: '[BRIDGE RÉEL http://127.0.0.1:5280/health] UNREACHABLE',
      live: true,
      simulation: false,
      runtimeLabel: 'Bridge réel :5280 · Écriture',
    });
    assert.ok(bridge);
    assert.equal(bridge.kind, 'execution-error');
    assert.equal(bridge.severity, 'error');
    assert.equal(bridge.causes[0].id, 'bridge-offline');
    assert.ok(bridge.actions.some(a => a.id === 'open-connector'));
    assert.ok(bridge.causes[0].confidence >= 85);

    const xlsx = diagnostics.buildExecutionDiagnostic({
      node: { id: 'xl1', defId: 'xl.export', params: {} },
      nodeCode: 'Excel.ExportEntities',
      nodeName: 'Exporter vers Excel',
      inputs: {},
      outputs: {},
      error: 'Excel.ExportEntities : [XLSX RÉEL] Le classeur généré est vide.',
      live: true,
      simulation: false,
      runtimeLabel: 'Bridge réel :5280 · Écriture',
    });
    assert.equal(xlsx.causes[0].id, 'xlsx-empty');

    const py = diagnostics.buildExecutionDiagnostic({
      node: { id: 'py1', defId: 'py.script', params: {} },
      nodeCode: 'Python.Script',
      nodeName: 'Script Python',
      inputs: {},
      outputs: {},
      error: 'Python.Script : [PYTHON RÉEL] SECURITY_VIOLATION: import os',
      live: true,
      simulation: false,
    });
    assert.equal(py.causes[0].id, 'python-blocked');
    assert.ok(py.causes[0].confidence >= 90);

    const unknown = diagnostics.buildExecutionDiagnostic({
      node: { id: 'u1', defId: 'core.watch', params: {} },
      nodeCode: 'Core.Watch',
      nodeName: 'Observation',
      inputs: {},
      outputs: {},
      error: 'Erreur totalement inattendue',
      live: false,
      simulation: true,
    });
    assert.equal(unknown.causes[0].id, 'unknown-runtime');
    assert.ok(unknown.causes[0].confidence < 50);
  });

  await test('Moteur live : XLSX 0 ligne ignoré sans appel réseau et signalé en avertissement', async () => {
    let requests = 0;
    const srv = http.createServer((_req, res) => { requests++; res.writeHead(500); res.end(); });
    await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
    const port = srv.address().port;
    try {
      const cfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', flaskPort: port, authToken: 'kjl_test_token' };
      const node = { id: 'xl1', defId: 'xl.export', x: 0, y: 0, params: { 'in:path': 'C:\\Rapports\\coordonnees_PT.xlsx' }, state: 'idle', outputs: {}, inputs: {} };
      const res = await executeNodeAsync(node, [], new Map(), { entities: [], simulation: false, bridgeSettings: cfg });
      assert.equal(requests, 0, 'aucun appel HTTP ne doit être fait pour 0 ligne');
      assert.equal(res.hasWarning, true);
      assert.equal(res.outputs.rows, 0);
      assert.equal(res.outputs.empty, true);
      assert.equal(res.outputs.downloaded, false);
      assert.equal(res.outputs.outputMode, 'empty-skipped');
      assert.equal(res.outputs.requestedPath, 'C:\\Rapports\\coordonnees_PT.xlsx');

      const diag = diagnostics.buildExecutionDiagnostic({
        node,
        nodeCode: 'Excel.ExportEntities',
        nodeName: 'Exporter vers Excel',
        inputs: res.inputs,
        outputs: res.outputs,
        connectedInputs: [],
        simulation: false,
        live: true,
        source: res.execSource,
      });
      assert.ok(diag);
      assert.equal(diag.causes[0].id, 'export-input-unconnected');
    } finally {
      await new Promise(resolve => srv.close(resolve));
    }
  });

  await test('Moteur live : XLSX réel conserve le chemin demandé et marque le mode téléchargement navigateur', async () => {
    const payload = new Uint8Array([0x50, 0x4B, 0x03, 0x04, 9, 8, 7]);
    let received = null;
    const srv = http.createServer((req, res) => {
      let raw = '';
      req.on('data', chunk => { raw += chunk; });
      req.on('end', () => {
        received = { url: req.url, body: raw };
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Length': payload.length,
          'X-KJL-Rows-Exported': '28',
        });
        res.end(Buffer.from(payload));
      });
    });
    await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
    const port = srv.address().port;

    const prevDocument = globalThis.document;
    const prevCreate = URL.createObjectURL;
    const prevRevoke = URL.revokeObjectURL;
    const prevSetTimeout = globalThis.setTimeout;
    let clicked = null;
    globalThis.document = {
      createElement: () => ({ href: '', download: '', click() { clicked = { download: this.download, href: this.href }; }, remove() {} }),
      body: { appendChild() {} },
    };
    URL.createObjectURL = () => 'blob:kjl-test';
    URL.revokeObjectURL = () => {};
    globalThis.setTimeout = (fn, ms, ...args) => (ms === 1000 ? 0 : prevSetTimeout(fn, ms, ...args));

    try {
      const cfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', flaskPort: port, authToken: 'kjl_test_token' };
      const entities = Array.from({ length: 28 }, (_, i) => ({
        handle: `H${i + 1}`, type: 'INSERT', layer: 'PT-STRUCT', block: 'PT', mark: `PT-${i + 1}`,
        x: i * 10, y: 20, z: 0, length: 1, area: 0, color: '#fff',
      }));
      const source = { id: 'sel1', defId: 'sel.byBlockName', x: 0, y: 0, params: {}, state: 'success', outputs: { entities: { __type: 'SelectionSet', entities } }, inputs: {} };
      const node = { id: 'xl1', defId: 'xl.export', x: 0, y: 0, params: { 'in:path': 'C:\\Rapports\\coordonnees_PT.xlsx' }, state: 'idle', outputs: {}, inputs: {} };
      const edges = [{ id: 'e1', from: 'sel1', fromPort: 'entities', to: 'xl1', toPort: 'entities' }];
      const byId = new Map([['sel1', source], ['xl1', node]]);
      const res = await executeNodeAsync(node, edges, byId, { entities, simulation: false, bridgeSettings: cfg });
      assert.equal(res.hasWarning, false);
      assert.equal(res.outputs.rows, 28);
      assert.equal(res.outputs.downloaded, true);
      assert.equal(res.outputs.outputMode, 'browser-download');
      assert.equal(res.outputs.requestedPath, 'C:\\Rapports\\coordonnees_PT.xlsx');
      assert.equal(res.outputs.workbook, 'coordonnees_PT.xlsx');
      assert.ok(received);
      assert.equal(received.url, '/api/bridge/export/xlsx');
      assert.equal(JSON.parse(received.body).filename, 'coordonnees_PT.xlsx');
      assert.equal(clicked.download, 'coordonnees_PT.xlsx');

      const diag = diagnostics.buildExecutionDiagnostic({
        node,
        nodeCode: 'Excel.ExportEntities',
        nodeName: 'Exporter vers Excel',
        inputs: res.inputs,
        outputs: res.outputs,
        connectedInputs: ['entities'],
        simulation: false,
        live: true,
        source: res.execSource,
      });
      assert.ok(diag);
      assert.equal(diag.causes[0].id, 'browser-download-mode');
      assert.match(diag.summary, /C:\\Rapports/);
      assert.match(diag.summary, /28 ligne\(s\)/);
    } finally {
      globalThis.document = prevDocument;
      URL.createObjectURL = prevCreate;
      URL.revokeObjectURL = prevRevoke;
      globalThis.setTimeout = prevSetTimeout;
      await new Promise(resolve => srv.close(resolve));
    }
  });

  console.log('\n=== Phase 2 · Enquête interactive ===');

  function syntheticDiagnostic(causes, extra = {}) {
    return {
      id: 'diag-synthetic',
      createdAt: new Date().toISOString(),
      kind: 'execution-error',
      severity: 'error',
      nodeId: 'n1',
      nodeDefId: 'test.node',
      nodeCode: 'Test.Node',
      nodeName: 'Test',
      title: 'Test',
      summary: 'Test',
      causes: causes.map(([id, confidence]) => ({ id, title: id, summary: `Cause ${id}`, confidence, evidence: [] })),
      evidence: [],
      inputs: [],
      actions: [],
      facts: { hasEmptyInput: false, inputConnected: true },
      simulation: false,
      live: true,
      ...extra,
    };
  }

  await test('Enquête : cause ≥ 85 % résolue immédiatement sans question', async () => {
    const diag = diagnostics.buildExecutionDiagnostic({
      node: XL_NODE,
      nodeCode: 'Excel.ExportEntities',
      nodeName: 'Exporter vers Excel',
      inputs: { path: 'C:\\Rapports\\coordonnees_PT.xlsx' },
      outputs: { table: { __type: 'DataTable', rows: [] }, rows: 0, downloaded: false, requestedPath: 'C:\\Rapports\\coordonnees_PT.xlsx', outputMode: 'empty-skipped' },
      connectedInputs: ['path'],
      live: true,
      simulation: false,
      source: 'live-flask',
      runtimeLabel: 'Bridge réel :5280 · Écriture',
    });
    assert.equal(diag.causes[0].confidence, 86);
    const state = inquiry.createInquiryState(diag);
    assert.equal(state.status, 'resolved');
    assert.equal(state.currentQuestion, null);
    assert.equal(state.asked.length, 0);
    assert.equal(state.resolution.causeId, 'export-input-unconnected');
    assert.equal(state.resolution.confidence, 86);
    assert.match(state.resolution.reason, /85 %/);
  });

  await test('Enquête : toutes les autres hypothèses < 15 % résolue', async () => {
    const diag = syntheticDiagnostic([['alpha', 60], ['beta', 10]]);
    const state = inquiry.createInquiryState(diag);
    assert.equal(state.status, 'resolved');
    assert.equal(state.resolution.causeId, 'alpha');
    assert.match(state.resolution.reason, /sous 15 %/);
  });

  await test('Enquête : parcours Oui/Non jusqu’à résolution et élimination des causes', async () => {
    const diag = buildXlDiagnostic({ rows: 0, connectedInputs: ['entities', 'path'], outputs: { downloaded: false, outputMode: 'empty-skipped' } });
    let state = inquiry.createInquiryState(diag);
    assert.equal(state.status, 'in_progress');
    assert.equal(state.maxQuestions, 5);
    assert.equal(state.questionNumber, 1);
    assert.equal(state.currentQuestion.id, 'q-export-upstream-executed');

    state = inquiry.answerInquiryQuestion(state, diag, state.currentQuestion.id, 'yes');
    assert.equal(state.questionNumber, 2);
    assert.equal(state.currentQuestion.id, 'q-export-selection-alone');
    assert.equal(state.eliminated.some(h => h.causeId === 'upstream-not-run'), true);
    assert.equal(state.remaining.some(h => h.causeId === 'upstream-not-run'), false);

    state = inquiry.answerInquiryQuestion(state, diag, state.currentQuestion.id, 'no');
    assert.equal(state.questionNumber, 3);
    assert.equal(state.currentQuestion.id, 'q-export-filter-matches');
    assert.equal(state.eliminated.some(h => h.causeId === 'stale-export-input'), true);
    assert.equal(state.remaining.find(h => h.causeId === 'upstream-empty').confidence, 84);

    state = inquiry.answerInquiryQuestion(state, diag, state.currentQuestion.id, 'yes');
    assert.equal(state.status, 'resolved');
    assert.equal(state.currentQuestion, null);
    assert.equal(state.resolution.causeId, 'upstream-empty');
    assert.equal(state.resolution.confidence, 88);
    assert.match(state.resolution.reason, /88 %/);
    assert.equal(state.eliminated.some(h => h.causeId === 'filter-too-strict'), true);
  });

  await test('Enquête : « Je ne sais pas » ne pénalise aucune hypothèse', async () => {
    const diag = buildXlDiagnostic({ rows: 0, connectedInputs: ['entities', 'path'], outputs: { downloaded: false, outputMode: 'empty-skipped' } });
    let state = inquiry.createInquiryState(diag);
    const before = new Map(state.remaining.map(h => [h.causeId, h.confidence]));
    state = inquiry.answerInquiryQuestion(state, diag, state.currentQuestion.id, 'unknown');
    assert.equal(state.status, 'in_progress');
    assert.equal(state.eliminated.length, 0);
    assert.equal(state.asked.length, 1);
    assert.equal(state.asked[0].answer, 'unknown');
    assert.equal(state.asked[0].effectiveAnswer, undefined);
    for (const h of state.remaining) {
      assert.equal(h.confidence, before.get(h.causeId), 'aucune confiance ne doit baisser');
      assert.equal(h.eliminated, false);
    }
    assert.equal(state.questionNumber, 2);
  });

  await test('Enquête : « Je ne sais pas » déclenche une vérification automatique concluante', async () => {
    const diag = diagnostics.buildExecutionDiagnostic({
      node: { id: 'xl1', defId: 'xl.export', params: {} },
      nodeCode: 'Excel.ExportEntities',
      nodeName: 'Exporter vers Excel',
      inputs: { entities: [] },
      outputs: {},
      error: 'Excel.ExportEntities : [XLSX RÉEL] Le classeur généré est vide.',
      connectedInputs: [],
      live: true,
      simulation: false,
      runtimeLabel: 'Bridge réel :5280 · Écriture',
    });
    assert.equal(diag.causes[0].id, 'xlsx-empty');
    let state = inquiry.createInquiryState(diag);
    assert.equal(state.currentQuestion.id, 'q-xlsx-selection-non-empty');
    state = inquiry.answerInquiryQuestion(state, diag, state.currentQuestion.id, 'unknown');
    assert.equal(state.asked[0].answer, 'unknown');
    assert.equal(state.asked[0].effectiveAnswer, 'no');
    assert.match(state.asked[0].autoCheckOutcome, /0 entité/);
    assert.equal(state.autoVerifications.length, 1);
    assert.equal(state.status, 'resolved');
    assert.equal(state.resolution.causeId, 'xlsx-empty');
    assert.equal(state.resolution.confidence, 84);
    assert.equal(state.hypotheses.find(h => h.causeId === 'xlsx-empty').confidence, 84);
    assert.equal(state.hypotheses.find(h => h.causeId === 'xlsx-data-invalid').eliminated, true);
  });

  await test('Enquête : vérification automatique des mots-clés serveur XLSX', async () => {
    const diag = diagnostics.buildExecutionDiagnostic({
      node: { id: 'xl1', defId: 'xl.export', params: {} },
      nodeCode: 'Excel.ExportEntities',
      nodeName: 'Exporter vers Excel',
      inputs: {},
      outputs: {},
      error: 'Excel.ExportEntities : [XLSX RÉEL] HTTP 500 OpenPyXL',
      connectedInputs: [],
      live: true,
      simulation: false,
      runtimeLabel: 'Bridge réel :5280 · Écriture',
    });
    let state = inquiry.createInquiryState(diag);
    assert.equal(state.currentQuestion.id, 'q-xlsx-server-keywords');
    state = inquiry.answerInquiryQuestion(state, diag, state.currentQuestion.id, 'unknown');
    assert.equal(state.asked[0].effectiveAnswer, 'yes');
    assert.match(state.asked[0].autoCheckOutcome, /marqueurs d’erreur serveur/);
    assert.equal(state.status, 'resolved');
    assert.equal(state.resolution.causeId, 'xlsx-server-error');
    assert.equal(state.resolution.confidence, 82);
    assert.equal(state.eliminated.some(h => h.causeId === 'xlsx-download-blocked'), true);
    assert.equal(state.eliminated.some(h => h.causeId === 'xlsx-popup-blocked'), true);
  });

  await test('Enquête : 5 questions maximum puis « Cause non déterminée » si ≤ 50 %', async () => {
    const diag = syntheticDiagnostic([
      ['upstream-empty', 45],
      ['filter-too-strict', 40],
      ['stale-export-input', 35],
      ['upstream-not-run', 30],
      ['unknown-input', 28],
      ['unknown-runtime', 26],
      ['unknown-network', 24],
    ], {
      inputs: [{ port: 'path', summary: 'C:\\Rapports\\inventaire.xlsx' }],
      facts: { hasEmptyInput: false, inputConnected: true },
    });
    let state = inquiry.createInquiryState(diag);
    assert.equal(state.status, 'in_progress');
    assert.equal(state.questionNumber, 1);
    for (let i = 0; i < 4; i++) {
      state = inquiry.answerInquiryQuestion(state, diag, state.currentQuestion.id, 'unknown');
      assert.equal(state.asked.length, i + 1);
      assert.equal(state.questionNumber, i + 2);
      assert.equal(state.currentQuestion !== null, true);
    }
    assert.equal(state.questionNumber, 5);
    state = inquiry.answerInquiryQuestion(state, diag, state.currentQuestion.id, 'unknown');
    assert.equal(state.asked.length, 5);
    assert.equal(state.status, 'undetermined');
    assert.equal(state.currentQuestion, null);
    assert.equal(state.resolution, null);
    assert.equal(state.eliminated.length, 0);
    assert.equal(state.remaining[0].confidence, 45);
  });

  await test('Enquête : une question n’est posée que si elle couvre ≥ 2 causes candidates', async () => {
    const diag = syntheticDiagnostic([['isole-a', 60], ['isole-b', 50]]);
    const state = inquiry.createInquiryState(diag);
    assert.equal(state.status, 'resolved');
    assert.equal(state.currentQuestion, null);
    assert.equal(state.asked.length, 0);
    assert.match(state.resolution.reason, /aucune question plus discriminante/i);

    const realDiag = buildXlDiagnostic({ rows: 0, connectedInputs: ['entities', 'path'], outputs: { downloaded: false, outputMode: 'empty-skipped' } });
    const activeIds = new Set(realDiag.causes.map(c => c.id));
    const realState = inquiry.createInquiryState(realDiag);
    assert.ok(realState.currentQuestion);
    assert.equal(inquiry.isInquiryQuestionEligible(realState.currentQuestion, activeIds), true);
    const wiring = inquiry.INQUIRY_QUESTIONS.find(q => q.id === 'q-export-wiring');
    assert.equal(inquiry.isInquiryQuestionEligible(wiring, activeIds), false, 'un seul port relié ne suffit pas pour cette question');
    const singleQuestions = inquiry.getInquiryQuestionsForDiagnostic(syntheticDiagnostic([['upstream-empty', 60]]));
    assert.ok(singleQuestions.length > 0);
    for (const q of singleQuestions) {
      assert.equal(inquiry.isInquiryQuestionEligible(q, new Set(['upstream-empty'])), false, `question ${q.id} ne couvre qu’une cause`);
    }
  });

  console.log(`\n✅ ${passed} tests diagnostic + enquête réussis.`);
} catch (err) {
  console.error('\n❌ Échec des tests diagnostic :', err);
  process.exitCode = 1;
}
