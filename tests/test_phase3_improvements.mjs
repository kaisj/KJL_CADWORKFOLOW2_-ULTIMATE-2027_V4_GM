/**
 * Suite de tests automatisés Phase 3 :
 * - Moteur QA/QC configurable (profils standards/personnalisés, seuils, auto-fix, rapport Markdown, persistance sécurisée)
 * - Compilateur Batch Multi-DWG (Workflow -> SideDatabase C#, démo déterministe, export XLSX 6 feuilles enrichies)
 * - Points d'arrêt sur nœuds, file d'exécution DAG et inspecteur détaillé I/O (SelectionSet, DataTable, JSON)
 * - Bundle JSON complet (.kjlproject.json) & rétrocompatibilité (.kjlflow.json), exclusion stricte du jeton authToken, instantanés locaux
 * - Vérification statique .NET 4.5 du plugin C# modifié (CadBridgeService.cs ProcessBatchDwgs)
 * Exécution : node tests/test_phase3_improvements.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjl-phase3-'));
await esbuild.build({
  entryPoints: [
    'src/catalog.ts',
    'src/bricks.ts',
    'src/engine.ts',
    'src/bridge/acadMatrix.ts',
    'src/bridge/verifier.ts',
    'src/utils/qaEngine.ts',
    'src/utils/batchWorkflow.ts',
    'src/utils/workflowDebug.ts',
    'src/utils/projectBundle.ts',
    'src/utils/blockOptions.ts',
    'src/utils/cadPattern.ts',
    'src/utils/sequenceChain.ts',
    'src/utils/catalogService.ts',
    'src/utils/nodeHelp.ts',
    'src/utils/templateContext.ts',
    'src/utils/cadPreview.ts',
  ],
  outdir,
  bundle: true,
  format: 'esm',
  platform: 'node',
});

const imp = (f) => import(pathToFileURL(path.join(outdir, f)).href);
const cat = await imp('catalog.js');
const { makeBrick, applyBricksToEntities } = await imp('bricks.js');
const { executeNode, executeNodeAsync, topoSort } = await imp('engine.js');
const blockOpts = await imp('utils/blockOptions.js');
const cadPat = await imp('utils/cadPattern.js');
const seqChain = await imp('utils/sequenceChain.js');
const catalogSvcMod = await imp('utils/catalogService.js');
const { CatalogService, catalogService, validateParamDef } = catalogSvcMod;
const nodeHelp = await imp('utils/nodeHelp.js');
const templateCtx = await imp('utils/templateContext.js');
const cadPreview = await imp('utils/cadPreview.js');
const { DEFAULT_BRIDGE_SETTINGS } = await imp('bridge/acadMatrix.js');
const { analyzeSources } = await imp('bridge/verifier.js');
const qa = await imp('utils/qaEngine.js');
const batch = await imp('utils/batchWorkflow.js');
const dbg = await imp('utils/workflowDebug.js');
const proj = await imp('utils/projectBundle.js');

function createMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  console.log('=== Phase 3 · Multi-DWG Batch, QA/QC Profils, Breakpoints/Debugger & Projet JSON ===');

  await test('QA/QC configurable : profils standards, désactivation de règles et seuils dynamiques', () => {
    assert.equal(qa.BUILTIN_QA_PROFILES.length, 3);
    const std = qa.cloneQaProfile(qa.BUILTIN_QA_PROFILES[0]);
    const strict = qa.cloneQaProfile(qa.BUILTIN_QA_PROFILES[1]);

    const resStd = qa.evaluateLocalQaWithProfile(cat.INITIAL_ENTITIES, std);
    assert.ok(resStd.totalIssues >= 5, `attendu >= 5 anomalies standard, reçu ${resStd.totalIssues}`);
    assert.ok(resStd.score < 100 && resStd.score >= 0);

    // Augmenter minTextHeight déclenche QA-07 sur plus de textes
    strict.minTextHeight = 500;
    const resStrict = qa.evaluateLocalQaWithProfile(cat.INITIAL_ENTITIES, strict);
    assert.ok(resStrict.issues.some(i => i.rule === 'QA-07'));
    assert.ok(resStrict.totalIssues >= resStd.totalIssues);

    // Désactiver toutes les règles -> score 100
    for (const k of Object.keys(std.rules)) std.rules[k] = false;
    const clean = qa.evaluateLocalQaWithProfile(cat.INITIAL_ENTITIES, std);
    assert.equal(clean.totalIssues, 0);
    assert.equal(clean.score, 100);
  });

  await test('QA/QC persistance custom, payload Bridge et rapport Markdown', () => {
    const storage = createMemStorage();
    const custom = {
      ...qa.cloneQaProfile(qa.BUILTIN_QA_PROFILES[0]),
      id: 'qa-custom-test',
      name: 'Mon Profil MEP',
      builtin: false,
      fallbackLayer: 'MEP-GAIN',
    };
    qa.saveCustomQaProfiles([qa.BUILTIN_QA_PROFILES[0], custom], storage);
    qa.saveActiveQaProfileId(custom.id, storage);

    const loaded = qa.loadAllQaProfiles(storage);
    assert.equal(loaded.length, 4);
    assert.equal(qa.loadActiveQaProfileId(storage), 'qa-custom-test');

    // Sanitization rejette __proto__
    const bad = JSON.parse('{"id":"x","name":"y","__proto__":{"polluted":true}}');
    assert.equal(qa.sanitizeQaProfile(bad), null);

    const summary = qa.evaluateLocalQaWithProfile(cat.INITIAL_ENTITIES, custom);
    const md = qa.formatQaMarkdownReport('Plan_Test.dwg', summary);
    assert.ok(md.includes('Mon Profil MEP') && md.includes('Plan_Test.dwg'));

    const payload = qa.buildQaBridgePayload(custom, { autoFix: true, simulation: false });
    assert.equal(payload.fallbackLayer, 'MEP-GAIN');
    assert.equal(payload.autoFix, true);
    assert.equal(payload.simulation, false);
  });

  await test('Batch Workflow Compiler : compile un DAG réel en étapes SideDatabase C#', () => {
    const n1 = { id: 'n1', defId: 'doc.active', x: 0, y: 0, params: {}, bricks: [], state: 'idle', outputs: {}, inputs: {} };
    const n2 = {
      id: 'n2',
      defId: 'sel.byLayer',
      x: 200,
      y: 0,
      params: { layer: 'DEFPOINTS' },
      bricks: [makeBrick('sel.skipLocked', { skipLocked: true })],
      state: 'idle',
      outputs: {},
      inputs: {},
    };
    const n3 = {
      id: 'n3',
      defId: 'mod.changeLayer',
      x: 400,
      y: 0,
      params: { layer: 'STRUCTURE' },
      bricks: [],
      state: 'idle',
      outputs: {},
      inputs: {},
    };
    const n4 = {
      id: 'n4',
      defId: 'qa.audit',
      x: 600,
      y: 0,
      params: {},
      bricks: [],
      state: 'idle',
      outputs: {},
      inputs: {},
    };
    const edges = [
      { id: 'e1', from: 'n1', fromPort: 'document', to: 'n2', toPort: 'document' },
      { id: 'e2', from: 'n2', fromPort: 'selection', to: 'n3', toPort: 'entities' },
      { id: 'e3', from: 'n3', fromPort: 'entities', to: 'n4', toPort: 'entities' },
    ];

    const compiled = batch.compileWorkflowToBatchSpec([n1, n2, n3, n4], edges, 'Standardisation Multi-DWG');
    assert.equal(compiled.isMutating, true);
    assert.ok(compiled.steps.some(s => s.op === 'select' && s.params.layer === 'DEFPOINTS'));
    assert.ok(compiled.steps.some(s => s.op === 'skip_locked'));
    assert.ok(compiled.steps.some(s => s.op === 'modify' && s.params.op === 'CHANGE_LAYER'));
    assert.ok(compiled.steps.some(s => s.op === 'audit'));

    const job = {
      ...batch.DEFAULT_BATCH_JOB_CONFIG,
      folder: 'C:\\Projet\\Plans',
      outputFolder: 'C:\\Projet\\Corriges',
      mode: 'workflow_and_qa',
      autoFix: true,
    };
    const payload = batch.buildBatchProcessPayload(job, qa.BUILTIN_QA_PROFILES[0], compiled, false);
    assert.equal(payload.folder, 'C:\\Projet\\Plans');
    assert.equal(payload.outputFolder, 'C:\\Projet\\Corriges');
    assert.equal(payload.runQa, true);
    assert.equal(payload.autoFix, true);
    assert.ok(Array.isArray(payload.steps) && payload.steps.length >= 4);

    // Simulation déterministe multi-DWG + export 6 feuilles Excel enrichies
    const demoRows = batch.DEMO_BATCH_FILES.map(f =>
      batch.evaluateDemoBatchFile(f, job, qa.BUILTIN_QA_PROFILES[0], compiled, false),
    );
    assert.equal(demoRows.length, batch.DEMO_BATCH_FILES.length);
    assert.ok(demoRows.every(r => Number(r.Entités) > 0 && typeof r.Score === 'number'));

    const sheets = batch.buildBatchExportSheets(demoRows, {
      folder: job.folder,
      profileName: qa.BUILTIN_QA_PROFILES[0].name,
      workflowName: compiled.workflowName,
    });
    assert.equal(sheets.length, 6);
    assert.equal(sheets[0].name, 'Synthèse Batch');
    assert.equal(sheets[1].name, 'Détail par DWG');
    assert.equal(sheets[2].name, 'Anomalies QA Multi-DWG');
    assert.equal(sheets[3].name, 'Rapport narratif batch');
    assert.equal(sheets[4].name, "Plan d'action batch");
    assert.equal(sheets[5].name, 'Règles métier');
  });

  await test('Workflow Debugger : breakpoints, file DAG & inspecteur I/O (SelectionSet / DataTable / scalar)', () => {
    const nodes = [
      { id: 'a', defId: 'doc.active', x: 0, y: 0, breakpoint: false, params: {}, bricks: [], state: 'success', outputs: { document: { name: 'A.dwg' } }, inputs: {} },
      { id: 'b', defId: 'sel.all', x: 200, y: 0, breakpoint: false, params: {}, bricks: [], state: 'ready', outputs: {}, inputs: {} },
    ];
    const edges = [{ id: 'e1', from: 'a', fromPort: 'document', to: 'b', toPort: 'document' }];
    const withBp = dbg.toggleNodeBreakpoint(nodes, 'b');
    assert.equal(dbg.countBreakpoints(withBp), 1);

    const order = topoSort(withBp, edges);
    const queue = dbg.buildDebugQueue(order, withBp, 'b');
    assert.equal(queue.length, 2);
    assert.equal(queue[1].hasBreakpoint, true);
    assert.equal(queue[1].isPaused, true);

    assert.equal(dbg.countBreakpoints(dbg.clearAllBreakpoints(withBp)), 0);
    assert.deepEqual(dbg.getDownstreamNodeIds('a', edges), ['b']);

    const selInspect = dbg.inspectPortPayload({ entities: cat.INITIAL_ENTITIES.slice(0, 3) });
    assert.equal(selInspect.kind, 'entities');
    assert.equal(selInspect.totalCount, 3);
    assert.ok(selInspect.columns.includes('handle'));

    const tblInspect = dbg.inspectPortPayload({ rows: [{ Mark: 'PT-01', Length: 240 }] });
    assert.equal(tblInspect.kind, 'table');
    assert.deepEqual(tblInspect.columns, ['Mark', 'Length']);

    const scInspect = dbg.inspectPortPayload(42);
    assert.equal(scInspect.kind, 'scalar');
    assert.equal(scInspect.rows[0].Valeur, 42);
  });

  await test('Project Bundle (.kjlproject.json) : round-trip complet sans authToken + compatibilité .kjlflow.json', () => {
    const storage = createMemStorage();
    const secretBridge = {
      ...DEFAULT_BRIDGE_SETTINGS,
      authToken: 'SUPER_SECRET_DO_NOT_EXPORT_12345',
      port: 5282,
      activeAcadYear: 2027,
    };
    const bundle = proj.buildProjectBundle({
      workflowName: 'Projet R+3 Structure',
      nodes: [
        { id: 'n1', defId: 'doc.active', x: 12, y: 24, breakpoint: true, params: {}, bricks: [], state: 'idle', outputs: {}, inputs: {} },
      ],
      edges: [],
      qaProfiles: [
        qa.BUILTIN_QA_PROFILES[0],
        { ...qa.cloneQaProfile(qa.BUILTIN_QA_PROFILES[0]), id: 'qa-p1', name: 'Mon Profil', builtin: false },
      ],
      activeQaProfileId: 'qa-p1',
      batchRenamePresets: [
        { id: 'rp-1', name: 'Preset Test', description: 'desc', builtin: false, config: {} },
      ],
      nlpRules: [
        { id: 'r1', name: 'Règle Test', pattern: 'purge et audit', steps: [{ defId: 'doc.active' }], createdAt: '2026-01-01T00:00:00Z' },
      ],
      batchConfig: batch.DEFAULT_BATCH_JOB_CONFIG,
      bridgeSettings: secretBridge,
    });

    const jsonText = JSON.stringify(bundle);
    assert.ok(!jsonText.includes('SUPER_SECRET_DO_NOT_EXPORT_12345'), 'Le jeton authToken ne doit jamais être exporté !');

    const parsed = proj.parseProjectOrWorkflowJson(jsonText);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.kind, 'project');
    assert.equal(parsed.workflowName, 'Projet R+3 Structure');
    assert.equal(parsed.nodes[0].breakpoint, true);
    assert.equal(parsed.qaProfiles?.length, 1);
    assert.equal(parsed.activeQaProfileId, 'qa-p1');
    assert.equal(parsed.batchRenamePresets?.length, 1);
    assert.equal(parsed.nlpRules?.length, 1);
    assert.equal(parsed.bridgePreferences?.port, 5282);

    // Rétrocompatibilité .kjlflow.json
    const legacy = proj.parseProjectOrWorkflowJson(JSON.stringify({
      name: 'Ancien Graphe',
      nodes: [{ id: 'x1', def: 'doc.active', x: 10, y: 20, params: {}, bricks: [] }],
      connections: [],
    }));
    assert.equal(legacy.ok, true);
    assert.equal(legacy.kind, 'workflow-legacy');
    assert.equal(legacy.nodes.length, 1);

    // Rejet des clés de prototype pollution
    const poison = '{"schema":"kjl-project-v1","__proto__":{"evil":true},"workflow":{"name":"x","nodes":[]}}';
    assert.equal(proj.parseProjectOrWorkflowJson(poison).ok, false);

    // Cycle CRUD des instantanés locaux
    const snaps1 = proj.saveProjectSnapshot(bundle, 'Avant batch', storage);
    assert.equal(snaps1.length, 1);
    assert.equal(snaps1[0].breakpointCount, 1);
    const snapsAfterDel = proj.deleteProjectSnapshot(snaps1[0].id, storage);
    assert.equal(snapsAfterDel.length, 0);
  });

  await test('Analyseur statique .NET 4.5 : CadBridgeService.cs (ProcessBatchDwgs) passe à 100%', () => {
    const cadServiceSrc = fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Services/CadBridgeService.cs', 'utf8');
    const csprojSrc = fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/KJLAutomationStudioBridge.csproj', 'utf8');
    const diags = analyzeSources({ cadService: cadServiceSrc, csproj: csprojSrc }, [2015, 2023, 2025, 2027]);
    assert.deepEqual(diags, [], `Erreurs statiques C# détectées : ${JSON.stringify(diags)}`);
    assert.ok(cadServiceSrc.includes('ProcessBatchDwgs'));
    assert.ok(cadServiceSrc.includes('sideDb.CloseInput(true)'));
    assert.ok(cadServiceSrc.includes('outputFolder') && cadServiceSrc.includes('saveInPlace'));
  });

  await test('Block.CountByName : liste dynamique des blocs AutoCAD, filtrage et comptage insensible à la casse', () => {
    const blockCountDef = cat.nodeDef('block.count');
    assert.equal(blockCountDef.params[0].type, 'block');

    const liveBlocks = [
      { name: '*Model_Space', count: 100, attrs: '—', dyn: false, unused: false },
      { name: 'PORTE-90', count: 12, attrs: 'MARK', dyn: true, unused: false },
      { name: 'BLOC_VIDE', count: 0, attrs: '—', dyn: false, unused: true },
      { name: 'AXE_TRAME', count: 4, attrs: 'AXE', dyn: false, isXref: false, unused: false },
    ];
    const liveEnts = [
      { handle: 'A1', type: 'INSERT', layer: 'ARCHI', block: 'PORTE-90', x: 0, y: 0, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
      { handle: 'A2', type: 'INSERT', layer: 'ARCHI', block: 'CUSTOM_TYPED', x: 10, y: 0, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
    ];

    const opts = blockOpts.buildAvailableBlockOptions({ blocks: liveBlocks, entities: liveEnts, isLive: true });
    assert.ok(!opts.some(o => o.name === '*Model_Space'), 'Les pseudo-blocs *Model_Space doivent être exclus');
    assert.ok(!opts.some(o => o.name === 'PT-A1'), 'Aucun bloc démo ne doit être injecté en mode Live');
    assert.equal(opts[0].name, 'AXE_TRAME');
    assert.equal(opts[opts.length - 1].name, 'BLOC_VIDE');
    assert.ok(opts.some(o => o.name === 'CUSTOM_TYPED' && o.count === 1));

    const filtered = blockOpts.filterBlockOptions(opts, 'por');
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].name, 'PORTE-90');

    // Exécution avec nom saisi librement, espaces et casse différente
    const node = { id: 'bc1', defId: 'block.count', x: 0, y: 0, params: { blockName: '  porte-90 ' }, bricks: [], state: 'idle', outputs: {}, inputs: {} };
    const res1 = executeNode(node, [], new Map([['bc1', node]]), { entities: liveEnts, simulation: true });
    assert.equal(res1.count, 1);

    const nodeCustom = { id: 'bc2', defId: 'block.count', x: 0, y: 0, params: { blockName: 'CUSTOM_TYPED' }, bricks: [], state: 'idle', outputs: {}, inputs: {} };
    const res2 = executeNode(nodeCustom, [], new Map([['bc2', nodeCustom]]), { entities: liveEnts, simulation: true });
    assert.equal(res2.count, 1);

    const nodeEmpty = { id: 'bc3', defId: 'block.count', x: 0, y: 0, params: { blockName: '   ' }, bricks: [], state: 'idle', outputs: {}, inputs: {} };
    const res3 = executeNode(nodeEmpty, [], new Map([['bc3', nodeEmpty]]), { entities: liveEnts, simulation: true });
    assert.equal(res3.count, 0);
  });

  await test('Jokers AutoCAD (*n*, PT-*, *-STRUCT, COL-3??, CSV) : matching, builders, nœuds, briques et C# .NET 4.5', () => {
    // 1. Matching joker & échappement des métacaractères regex
    assert.equal(cadPat.matchesCadPattern('PANNEAU-NORD', '*n*'), true);
    assert.equal(cadPat.matchesCadPattern('PANNEAU-EST', '*n*'), true); // contient N
    assert.equal(cadPat.matchesCadPattern('CADRE-01', '*n*'), false);
    assert.equal(cadPat.matchesCadPattern('PT-STRUCT', 'PT-*'), true);
    assert.equal(cadPat.matchesCadPattern('ARCHI-STRUCT', '*-STRUCT'), true);
    assert.equal(cadPat.matchesCadPattern('COL-301', 'COL-3??'), true);
    assert.equal(cadPat.matchesCadPattern('COL-3001', 'COL-3??'), false);
    assert.equal(cadPat.matchesCadPattern('A.B+1', 'A.B+*'), true); // . et + échappés
    assert.equal(cadPat.matchesAnyCadPattern('ARC-TMP', 'DEFPOINTS, *-TMP, *OLD*'), true);
    assert.equal(cadPat.matchesAnyCadPattern('STRUCTURE', 'DEFPOINTS, *-TMP, *OLD*'), false);

    // 2. Builders temps réel (calques, types DXF, repères)
    const sampleLayers = [
      { name: 'PT-STRUCT', color: '#22d3ee', on: true, locked: false, frozen: false, count: 3 },
      { name: 'ARC-TMP', color: '#f87171', on: false, locked: true, frozen: false, count: 1 },
      { name: 'CALQUE-VIDE', color: '#94a3b8', on: true, locked: false, frozen: true, count: 0 },
    ];
    const sampleEnts = [
      { handle: '1', type: 'INSERT', layer: 'PT-STRUCT', block: 'PT-NORD', mark: 'N-101', x: 0, y: 0, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
      { handle: '2', type: 'INSERT', layer: 'PT-STRUCT', block: 'PT-SUD', mark: 'S-102', x: 10, y: 0, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
      { handle: '3', type: 'INSERT', layer: 'ARC-TMP', block: 'POTEAU-N1', mark: 'N-103', x: 20, y: 0, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
      { handle: '4', type: 'LWPOLYLINE', layer: 'MEP-GAIN', block: '', mark: 'G-01', x: 30, y: 0, z: 0, length: 50, area: 100, color: '#fff', lt: 'Continuous', rot: 0 },
    ];

    const layerOpts = cadPat.buildAvailableLayerOptions({ layers: sampleLayers, entities: sampleEnts, isLive: true });
    assert.ok(layerOpts.some(o => o.name === 'MEP-GAIN' && o.count === 1), 'Calque issu des entités ajouté');
    assert.equal(layerOpts[layerOpts.length - 1].name, 'CALQUE-VIDE');
    assert.ok(!layerOpts.some(o => o.name === 'DEFPOINTS'), 'Aucun calque démo injecté en Live');

    const typeOpts = cadPat.buildAvailableTypeOptions({ entities: sampleEnts, isLive: true });
    assert.equal(typeOpts[0].name, 'INSERT');
    assert.equal(typeOpts[0].count, 3);
    assert.ok(typeOpts.some(o => o.name === 'CIRCLE' && o.source === 'catalog'));

    const markOpts = cadPat.buildAvailableMarkOptions({ entities: sampleEnts, isLive: true });
    assert.equal(markOpts.length, 4);

    // Filtrage joker sur la liste déroulante
    const filteredLayers = cadPat.filterTargetOptions(layerOpts, '*n*', { multi: true });
    assert.deepEqual(filteredLayers.map(o => o.name), ['MEP-GAIN']);

    const hits = cadPat.countMatchingOptions(layerOpts, 'PT-*, *-TMP');
    assert.equal(hits.matchedOptions.length, 2);
    assert.equal(hits.matchedEntities, 4);

    // Helper rapide préfixe / suffixe / contient
    assert.equal(cadPat.applyWildcardHelper('PT-', 'prefix'), 'PT-*');
    assert.equal(cadPat.applyWildcardHelper('STRUCT', 'suffix'), '*STRUCT');
    assert.equal(cadPat.applyWildcardHelper('n', 'contains'), '*n*');
    assert.equal(cadPat.applyWildcardHelper('DEFPOINTS, tmp', 'contains', true), 'DEFPOINTS, *tmp*');

    // 3. Exécution nœuds avec jokers
    const nByLayer = { id: 'sl1', defId: 'sel.byLayer', x: 0, y: 0, params: { layer: 'PT-*, *-GAIN' }, bricks: [], state: 'idle', outputs: {}, inputs: {} };
    assert.equal(executeNode(nByLayer, [], new Map([['sl1', nByLayer]]), { entities: sampleEnts, simulation: true }).selection.count, 3);

    const nByType = { id: 'st1', defId: 'sel.byType', x: 0, y: 0, params: { etype: '*POLY*' }, bricks: [], state: 'idle', outputs: {}, inputs: {} };
    assert.equal(executeNode(nByType, [], new Map([['st1', nByType]]), { entities: sampleEnts, simulation: true }).selection.count, 1);

    const nByBlock = { id: 'sb1', defId: 'sel.byBlock', x: 0, y: 0, params: { prefix: '*n*' }, bricks: [], state: 'idle', outputs: {}, inputs: {} };
    assert.equal(executeNode(nByBlock, [], new Map([['sb1', nByBlock]]), { entities: sampleEnts, simulation: true }).selection.count, 2); // PT-NORD & POTEAU-N1

    const nCountWild = { id: 'bcw', defId: 'block.count', x: 0, y: 0, params: { blockName: 'PT-*' }, bricks: [], state: 'idle', outputs: {}, inputs: {} };
    assert.equal(executeNode(nCountWild, [], new Map([['bcw', nCountWild]]), { entities: sampleEnts, simulation: true }).count, 2);

    const nSrc = { id: 'src1', defId: 'sel.all', x: 0, y: 0, params: {}, bricks: [], state: 'success', outputs: { selection: { __type: 'SelectionSet', entities: sampleEnts, count: sampleEnts.length } }, inputs: {} };
    const nBranch = { id: 'br1', defId: 'pipe.branch', x: 200, y: 0, params: { field: 'block', op: 'wildcard', value: '*n*' }, bricks: [], state: 'idle', outputs: {}, inputs: {} };
    const brEdges = [{ id: 'e_br', from: 'src1', fromPort: 'selection', to: 'br1', toPort: 'entities' }];
    const brRes = executeNode(nBranch, brEdges, new Map([['src1', nSrc], ['br1', nBranch]]), { entities: sampleEnts, simulation: true });
    assert.equal(brRes.matched.count, 2);
    assert.equal(brRes.rejected.count, 2);

    // 4. Exécution briques avec jokers (sel.exclude + sel.filterSub)
    const exBrick = makeBrick('sel.exclude', { excludeLayers: '*-TMP, MEP-*', excludeTypes: '' });
    const exRes = applyBricksToEntities(sampleEnts, [exBrick], { layers: sampleLayers });
    assert.equal(exRes.entities.length, 2);

    const fiBrick = makeBrick('sel.filterSub', { mode: 'Garder', field: 'block', op: 'equals', value: '*n*' });
    const fiRes = applyBricksToEntities(sampleEnts, [fiBrick], { layers: sampleLayers });
    assert.equal(fiRes.entities.length, 2);

    // 5. Compatibilité C# .NET 4.5 des nouveaux helpers jokers
    const cadServiceSrc = fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Services/CadBridgeService.cs', 'utf8');
    assert.ok(cadServiceSrc.includes('MatchesAnyCadPattern') && cadServiceSrc.includes('MatchesAnyPatternSet'));
    const csprojSrc = fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/KJLAutomationStudioBridge.csproj', 'utf8');
    assert.deepEqual(analyzeSources({ cadService: cadServiceSrc, csproj: csprojSrc }, [2015, 2023, 2025, 2027]), []);
  });

  await test('Enchaînement de listes & séquences (list.fromPattern, pipe.forEachList, pipe.sequence) + rollback global atomique', () => {
    const ents = [
      { handle: 'E1', type: 'INSERT', layer: 'DEFPOINTS', block: 'PT-A1', mark: '', x: 0, y: 0, z: 10, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
      { handle: 'E2', type: 'INSERT', layer: 'PT-STRUCT', block: 'PT-B2', mark: '', x: 20, y: 0, z: 5, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
      { handle: 'E3', type: 'LINE', layer: 'ARCHI', block: '', mark: '', x: 50, y: 0, z: 0, length: 100, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
    ];
    const sampleLayers = [
      { name: 'DEFPOINTS', color: '#f87171', on: true, locked: false, frozen: false, count: 1 },
      { name: 'PT-STRUCT', color: '#22d3ee', on: true, locked: false, frozen: false, count: 1 },
      { name: 'ARCHI', color: '#fbbf24', on: true, locked: false, frozen: false, count: 1 },
    ];
    const sampleBlocks = [
      { name: '*Model_Space', count: 10, attrs: '—', dyn: false, unused: false },
      { name: 'PT-A1', count: 1, attrs: 'MARK', dyn: false, unused: false },
      { name: 'PT-B2', count: 1, attrs: 'MARK', dyn: false, unused: false },
      { name: 'PORTE-90', count: 0, attrs: '—', dyn: false, unused: true },
    ];

    // 1. Expansion joker via list.fromPattern
    const nList = { id: 'l1', defId: 'list.fromPattern', x: 0, y: 0, params: { source: 'block', pattern: 'PT-*', excludeEmpty: false }, bricks: [], state: 'idle', outputs: {}, inputs: {} };
    const lRes = executeNode(nList, [], new Map([['l1', nList]]), { entities: ents, layers: sampleLayers, blocks: sampleBlocks, simulation: true });
    assert.deepEqual(lRes.list, ['PT-A1', 'PT-B2']);
    assert.equal(lRes.count, 2);

    // 2. Séquence d'actions nominale : changeLayer + flatten + renumber + guard OK
    const okSteps = [
      seqChain.makeSequenceStep({ id: 's1', label: 'Repli DEFPOINTS', op: 'changeLayer', targetKind: 'layer', targetPattern: 'DEFPOINTS', destLayer: 'PT-STRUCT' }),
      seqChain.makeSequenceStep({ id: 's2', label: 'Aplatir PT-STRUCT', op: 'flatten', targetKind: 'layer', targetPattern: 'PT-STRUCT', targetZ: 0 }),
      seqChain.makeSequenceStep({ id: 's3', label: 'Renuméroter PT-*', op: 'renumber', targetKind: 'block', targetPattern: 'PT-*', prefix: 'PT-', start: 201 }),
      seqChain.makeSequenceStep({ id: 's4', label: 'Garde PT-STRUCT', op: 'guard', targetKind: 'layer', targetPattern: 'PT-STRUCT', minCount: 2, maxCount: 0 }),
    ];
    const nSeqOk = { id: 'sq1', defId: 'pipe.sequence', x: 0, y: 0, params: { name: 'Std', rollbackOnError: true, sequenceJson: seqChain.serializeSequenceSteps(okSteps) }, bricks: [], state: 'idle', outputs: {}, inputs: {} };
    const seqOk = executeNode(nSeqOk, [], new Map([['sq1', nSeqOk]]), { entities: ents, layers: sampleLayers, blocks: sampleBlocks, simulation: true });
    assert.equal(seqOk.ok, true);
    assert.equal(seqOk.rolledBack, false);
    assert.equal(seqOk.entities.entities[0].layer, 'PT-STRUCT');
    assert.equal(seqOk.entities.entities[0].z, 0);
    assert.equal(seqOk.entities.entities[0].mark, 'PT-201');
    assert.equal(seqOk.trace.rows.length >= 4, true);

    // 3. Rollback global atomique : la garde sur étape 2 échoue -> étape 1 ANNULÉE !
    const failSteps = [
      seqChain.makeSequenceStep({ id: 'f1', label: 'Repli DEFPOINTS', op: 'changeLayer', targetKind: 'layer', targetPattern: 'DEFPOINTS', destLayer: 'ARCHI' }),
      seqChain.makeSequenceStep({ id: 'f2', label: 'Garde impossible', op: 'guard', targetKind: 'block', targetPattern: 'INEXISTANT-*', minCount: 1, maxCount: 0 }),
    ];
    const nSeqFail = { id: 'sq2', defId: 'pipe.sequence', x: 0, y: 0, params: { name: 'Fail', rollbackOnError: true, sequenceJson: seqChain.serializeSequenceSteps(failSteps) }, bricks: [], state: 'idle', outputs: {}, inputs: {} };
    const seqFail = executeNode(nSeqFail, [], new Map([['sq2', nSeqFail]]), { entities: ents, layers: sampleLayers, blocks: sampleBlocks, simulation: true });
    assert.equal(seqFail.ok, false);
    assert.equal(seqFail.rolledBack, true);
    assert.equal(seqFail.entities.entities[0].layer, 'DEFPOINTS', 'Le calque initial doit être restauré intégralement après rollback !');
    assert.ok(seqFail.trace.rows.every(r => r.Statut === 'rollback'), 'Toutes les lignes exécutées doivent refléter le rollback atomique');

    // 4. Compilation payload Bridge atomique
    const bridgePayload = seqChain.compileSequenceToBridgePayload('Std', okSteps, { simulation: true, rollbackOnError: true });
    assert.equal(bridgePayload.atomic, true);
    assert.equal(bridgePayload.rollbackOnError, true);
    assert.equal(bridgePayload.stopOnError, true);

    // 5. Boucle ForEachList pilotée par liste amont + rollback atomique
    const nListSrc = { id: 'ls', defId: 'list.fromPattern', x: 0, y: 0, params: { source: 'block', pattern: 'PT-*' }, bricks: [], state: 'success', outputs: { list: ['PT-A1', 'PT-B2'], count: 2 }, inputs: {} };
    const nFe = {
      id: 'fe1', defId: 'pipe.forEachList', x: 200, y: 0,
      params: { targetKind: 'block', targetPattern: '', rollbackOnError: true },
      bricks: [makeBrick('mod.flatten', { targetZ: 0 })],
      state: 'idle', outputs: {}, inputs: {},
    };
    const feRes = executeNode(nFe, [{ id: 'e1', from: 'ls', fromPort: 'list', to: 'fe1', toPort: 'list' }], new Map([['ls', nListSrc], ['fe1', nFe]]), { entities: ents, layers: sampleLayers, blocks: sampleBlocks, simulation: true });
    assert.equal(feRes.ok, true);
    assert.equal(feRes.summary.rows.length, 2);
  });

  await test('Template polyligne : sélection interactive d’une polyligne → bloc choisi à chaque sommet (démo + dry-run live)', async () => {
    assert.equal(cat.nodeDef('geo.polylineVertices').code, 'Geometry.PolylineVertices');
    assert.equal(cat.nodeDef('create.blocksAtPoints').code, 'Entity.InsertBlockAtPoints');
    const mockPolys = cat.INITIAL_ENTITIES.filter(e => e.type === 'LWPOLYLINE');
    assert.equal(mockPolys.length, 5);
    assert.ok(mockPolys.every(e => Array.isArray(e.points) && e.points.length === 4));

    const baseCtx = { entities: cat.INITIAL_ENTITIES, layers: cat.INITIAL_LAYERS, simulation: true };
    const mkNode = (id, defId, params = {}, bricks = []) => ({ id, defId, x: 0, y: 0, params, bricks, state: 'idle', outputs: {}, inputs: {} });
    assert.equal(cat.nodeDef('sel.interactive').params?.[0]?.key, 'message');
    const doc = mkNode('doc', 'doc.active');
    const sel = mkNode('sel', 'sel.interactive', { message: 'Sélectionnez une ou plusieurs polylignes dans AutoCAD :' });
    const guard = mkNode('guard', 'pipe.guard', { min: 1, max: 0, onFail: 'Bloquer' });
    const verts = mkNode('verts', 'geo.polylineVertices');
    assert.deepEqual(cat.nodeDef('create.blocksAtPoints').params.map(p => p.key), [
      'scale', 'rotation', 'orientationRotation', 'sortOrder', 'attributeTag', 'numberPrefix', 'numberSuffix',
      'numberStart', 'numberPadding', 'verticalLabelType', 'horizontalLabelType', 'fillMissingAttrs',
    ]);
    const blocks = mkNode('blocks', 'create.blocksAtPoints', { 'in:block': 'COL-300', 'in:layer': 'STRUCTURE', scale: 1.5, rotation: 45 });
    const edges = [
      { id: 'e1', from: 'doc', fromPort: 'document', to: 'sel', toPort: 'document' },
      { id: 'e2', from: 'sel', fromPort: 'selection', to: 'guard', toPort: 'entities' },
      { id: 'e3', from: 'guard', fromPort: 'entities', to: 'verts', toPort: 'entities' },
      { id: 'e4', from: 'verts', fromPort: 'points', to: 'blocks', toPort: 'points' },
    ];
    const byId = new Map([doc, sel, guard, verts, blocks].map(n => [n.id, n]));
    doc.outputs = executeNode(doc, edges, byId, baseCtx);
    sel.outputs = executeNode(sel, edges, byId, baseCtx);
    const selectedPolys = sel.outputs.selection.entities;
    assert.equal(selectedPolys.length, 1, 'la sélection interactive démo doit simuler une seule polyligne, pas tout le dessin');
    assert.ok(String(sel.outputs.status).includes('Sélection interactive (démo)'));
    guard.outputs = executeNode(guard, edges, byId, baseCtx);
    verts.outputs = executeNode(verts, edges, byId, baseCtx);
    assert.equal(verts.outputs.count, 4);
    assert.equal(verts.outputs.polylines, 1);
    assert.equal(verts.outputs.skipped, 0);
    assert.deepEqual(verts.outputs.points, selectedPolys[0].points);

    blocks.outputs = executeNode(blocks, edges, byId, baseCtx);
    assert.equal(blocks.outputs.count, 4);
    assert.equal(blocks.outputs.entities.entities.length, 4);
    assert.ok(blocks.outputs.entities.entities.every(e => e.type === 'INSERT' && e.block === 'COL-300' && e.layer === 'STRUCTURE'));
    assert.ok(blocks.outputs.entities.entities.every(e => e.rot === 45 && e.scale === 1.5));
    assert.deepEqual(blocks.outputs.entities.entities.map(e => ({ x: e.x, y: e.y, z: e.z })), verts.outputs.points);

    const liveCfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live' };
    const src = { ...mkNode('src', 'geo.point'), outputs: { points: verts.outputs.points } };
    const liveBlocks = mkNode('liveBlocks', 'create.blocksAtPoints', { 'in:block': 'PT-A1', 'in:layer': 'STRUCTURE', scale: 2, rotation: 90 });
    const liveRes = await executeNodeAsync(
      liveBlocks,
      [{ id: 'le1', from: 'src', fromPort: 'points', to: 'liveBlocks', toPort: 'points' }],
      new Map([['src', src], ['liveBlocks', liveBlocks]]),
      { ...baseCtx, bridgeSettings: liveCfg },
    );
    assert.equal(liveRes.outputs.simulation, true, 'dry-run live ne doit rien écrire');
    assert.equal(liveRes.outputs.count, 4);
    assert.equal(liveRes.outputs.entities.entities[0].handle, 'DRY-1');
    assert.ok(liveRes.outputs.entities.entities.every(e => e.rot === 90 && e.scale === 2));
    assert.deepEqual(liveRes.outputs.entities.entities.map(e => ({ x: e.x, y: e.y, z: e.z })), verts.outputs.points);

    const invalidScale = mkNode('invalidScale', 'create.blocksAtPoints', { 'in:block': 'PT-A1', 'in:layer': 'STRUCTURE', scale: 0, rotation: 0 });
    assert.throws(
      () => executeNode(invalidScale, [{ id: 'ie1', from: 'src', fromPort: 'points', to: 'invalidScale', toPort: 'points' }], new Map([['src', src], ['invalidScale', invalidScale]]), baseCtx),
      /Échelle/,
    );
  });

  await test('Template implantation poteaux : axes → intersections → blocs + Excel/tableau AutoCAD (démo + dry-run live)', async () => {
    assert.equal(cat.nodeDef('geo.lineIntersections').code, 'Geometry.LineIntersections');
    assert.equal(cat.nodeDef('create.table').code, 'Entity.CreateTable');
    assert.ok(cat.INITIAL_LAYERS.some(l => l.name === 'AXES-POTEAUX' && !l.locked && !l.frozen));
    const mockAxes = cat.INITIAL_ENTITIES.filter(e => e.layer === 'AXES-POTEAUX' && /^(LINE|.*POLYLINE)$/i.test(e.type));
    assert.equal(mockAxes.length, 5, 'le DWG démo doit exposer une trame AXES-POTEAUX de 3 verticales × 2 horizontales');

    const mkEnt = (o) => ({
      handle: 'H', type: 'LINE', layer: 'AXES-POTEAUX', x: 0, y: 0, z: 0, length: 0, area: 0,
      color: '#fff', lt: 'Continuous', rot: 0, ...o,
    });
    const mkNode = (id, defId, params = {}, bricks = []) => ({ id, defId, x: 0, y: 0, params, bricks, state: 'idle', outputs: {}, inputs: {} });
    const baseCtx = { entities: cat.INITIAL_ENTITIES, layers: cat.INITIAL_LAYERS, simulation: true };

    // 1. Filtrage par calque + fusion + tri + tableau de coordonnées
    const axes = [
      mkEnt({ handle: 'V1', start: { x: 0, y: 0, z: 0 }, end: { x: 0, y: 100, z: 0 } }),
      mkEnt({ handle: 'V2', start: { x: 50, y: 0, z: 0 }, end: { x: 50, y: 100, z: 0 } }),
      mkEnt({ handle: 'H1', start: { x: -10, y: 20, z: 0 }, end: { x: 60, y: 20, z: 0 } }),
      mkEnt({ handle: 'H2', start: { x: -10, y: 80, z: 0 }, end: { x: 60, y: 80, z: 0 } }),
      mkEnt({ handle: 'D', layer: 'OTHER', start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 100, z: 0 } }),
    ];
    const srcAxes = mkNode('srcAxes', 'sel.all', {}, []);
    srcAxes.outputs = { selection: { __type: 'SelectionSet', entities: axes, count: axes.length } };
    const inter = mkNode('inter', 'geo.lineIntersections', {
      layerFilter: 'AXES-POTEAUX', types: 'Lignes + polylignes', tolerance: 1, decimals: 3, prefix: 'POT-', markerLayer: 'AXES-POTEAUX',
    });
    const interRes = await executeNodeAsync(
      inter,
      [{ id: 'e1', from: 'srcAxes', fromPort: 'selection', to: 'inter', toPort: 'entities' }],
      new Map([['srcAxes', srcAxes], ['inter', inter]]),
      baseCtx,
    );
    assert.equal(interRes.outputs.count, 4);
    assert.equal(interRes.outputs.skipped, 1, 'la ligne du calque OTHER doit être ignorée par le filtre');
    assert.equal(interRes.hasWarning, true);
    assert.deepEqual(interRes.outputs.points, [
      { x: 0, y: 80, z: 0 }, { x: 50, y: 80, z: 0 }, { x: 0, y: 20, z: 0 }, { x: 50, y: 20, z: 0 },
    ]);
    assert.equal(interRes.outputs.table.__type, 'DataTable');
    assert.equal(interRes.outputs.table.rows.length, 4);
    assert.deepEqual(Object.keys(interRes.outputs.table.rows[0]), ['N°', 'Repère', 'X', 'Y', 'Z', 'Calque A', 'Calque B']);
    assert.deepEqual(interRes.outputs.table.rows[0], {
      'N°': 1, 'Repère': 'POT-01', X: 0, Y: 80, Z: 0, 'Calque A': 'AXES-POTEAUX', 'Calque B': 'AXES-POTEAUX',
    });
    assert.equal(interRes.outputs.entities.entities.length, 4);
    assert.equal(interRes.outputs.entities.entities[0].type, 'POINT');
    assert.equal(interRes.outputs.entities.entities[0].mark, 'POT-01');

    // 2. Croisement multiple fusionné + polyligne fermée + erreurs claires
    const crossing = [
      mkEnt({ handle: 'V', start: { x: 50, y: 0, z: 0 }, end: { x: 50, y: 100, z: 0 } }),
      mkEnt({ handle: 'H', start: { x: 0, y: 50, z: 0 }, end: { x: 100, y: 50, z: 0 } }),
      mkEnt({ handle: 'D1', start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 100, z: 0 } }),
    ];
    const srcCross = mkNode('srcCross', 'sel.all');
    srcCross.outputs = { selection: { __type: 'SelectionSet', entities: crossing, count: crossing.length } };
    const interCross = mkNode('interCross', 'geo.lineIntersections', { layerFilter: '', tolerance: 1, decimals: 2 });
    const crossRes = executeNode(
      interCross,
      [{ id: 'e2', from: 'srcCross', fromPort: 'selection', to: 'interCross', toPort: 'entities' }],
      new Map([['srcCross', srcCross], ['interCross', interCross]]),
      baseCtx,
    );
    assert.equal(crossRes.count, 1, 'trois axes au même point doivent fusionner en un seul nœud');
    assert.deepEqual(crossRes.points[0], { x: 50, y: 50, z: 0 });

    const closedPoly = mkEnt({
      handle: 'POLY-1', type: 'LWPOLYLINE', points: [
        { x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }, { x: 100, y: 100, z: 0 }, { x: 0, y: 100, z: 0 },
      ], closed: true,
    });
    const crossLine = mkEnt({ handle: 'CX', start: { x: -10, y: 50, z: 0 }, end: { x: 110, y: 50, z: 0 } });
    const srcPoly = mkNode('srcPoly', 'sel.all');
    srcPoly.outputs = { selection: { __type: 'SelectionSet', entities: [closedPoly, crossLine], count: 2 } };
    const interPoly = mkNode('interPoly', 'geo.lineIntersections', { layerFilter: '', types: 'Lignes + polylignes', tolerance: 1 });
    const polyRes = executeNode(
      interPoly,
      [{ id: 'e3', from: 'srcPoly', fromPort: 'selection', to: 'interPoly', toPort: 'entities' }],
      new Map([['srcPoly', srcPoly], ['interPoly', interPoly]]),
      baseCtx,
    );
    assert.equal(polyRes.count, 2, 'le segment de fermeture de la polyligne doit être analysé');
    assert.deepEqual(polyRes.points, [{ x: 0, y: 50, z: 0 }, { x: 100, y: 50, z: 0 }]);

    // 2bis. Polyligne avec arc (bulge DXF) : intersection analytique sur l'arc, pas sur la corde
    const arcLine = mkEnt({ handle: 'AV', start: { x: 50, y: -100, z: 0 }, end: { x: 50, y: 100, z: 0 } });
    const arcPolyDown = mkEnt({
      handle: 'ARC-1', type: 'LWPOLYLINE',
      points: [{ x: 0, y: 0, z: 0, bulge: 1 }, { x: 100, y: 0, z: 0 }], closed: false,
    });
    const srcArc1 = mkNode('srcArc1', 'sel.all');
    srcArc1.outputs = { selection: { __type: 'SelectionSet', entities: [arcPolyDown, arcLine], count: 2 } };
    const interArc1 = mkNode('interArc1', 'geo.lineIntersections', { layerFilter: '', types: 'Lignes + polylignes' });
    const arc1Res = executeNode(
      interArc1,
      [{ id: 'ea1', from: 'srcArc1', fromPort: 'selection', to: 'interArc1', toPort: 'entities' }],
      new Map([['srcArc1', srcArc1], ['interArc1', interArc1]]),
      baseCtx,
    );
    assert.equal(arc1Res.count, 1, 'la corde (y=0) ne doit pas produire d’intersection parasite');
    assert.deepEqual(arc1Res.points[0], { x: 50, y: -50, z: 0 }, 'bulge=1 (CCW) => arc sous la corde, croisement en (50,-50)');

    const arcPolyUp = mkEnt({
      handle: 'ARC-2', type: 'LWPOLYLINE',
      points: [{ x: 0, y: 0, z: 0, bulge: -1 }, { x: 100, y: 0, z: 0 }], closed: false,
    });
    const srcArc2 = mkNode('srcArc2', 'sel.all');
    srcArc2.outputs = { selection: { __type: 'SelectionSet', entities: [arcPolyUp, arcLine], count: 2 } };
    const interArc2 = mkNode('interArc2', 'geo.lineIntersections', { layerFilter: '', types: 'Lignes + polylignes' });
    const arc2Res = executeNode(
      interArc2,
      [{ id: 'ea2', from: 'srcArc2', fromPort: 'selection', to: 'interArc2', toPort: 'entities' }],
      new Map([['srcArc2', srcArc2], ['interArc2', interArc2]]),
      baseCtx,
    );
    assert.equal(arc2Res.count, 1);
    assert.deepEqual(arc2Res.points[0], { x: 50, y: 50, z: 0 }, 'bulge=-1 (CW) => arc au-dessus de la corde, croisement en (50,50)');

    // 2ter. Intersections proches : la tolérance par défaut 0.001 les conserve distinctes
    const nearAxes = [
      mkEnt({ handle: 'NV1', start: { x: 50, y: 0, z: 0 }, end: { x: 50, y: 100, z: 0 } }),
      mkEnt({ handle: 'NV2', start: { x: 50.5, y: 0, z: 0 }, end: { x: 50.5, y: 100, z: 0 } }),
      mkEnt({ handle: 'NH', start: { x: 0, y: 50, z: 0 }, end: { x: 100, y: 50, z: 0 } }),
    ];
    const srcNear = mkNode('srcNear', 'sel.all');
    srcNear.outputs = { selection: { __type: 'SelectionSet', entities: nearAxes, count: 3 } };
    const interNear = mkNode('interNear', 'geo.lineIntersections', { layerFilter: '' });
    const nearRes = executeNode(
      interNear,
      [{ id: 'en1', from: 'srcNear', fromPort: 'selection', to: 'interNear', toPort: 'entities' }],
      new Map([['srcNear', srcNear], ['interNear', interNear]]),
      baseCtx,
    );
    assert.equal(interNear.params.tolerance, undefined, 'le template/paramètres par défaut ne force plus une tolérance de 1');
    assert.equal(nearRes.count, 2, 'deux intersections distantes de 0.5 doivent rester distinctes avec la tolérance par défaut 0.001');
    assert.deepEqual(nearRes.points.map(p => p.x), [50, 50.5]);

    const srcParallel = mkNode('srcParallel', 'sel.all');
    srcParallel.outputs = { selection: { __type: 'SelectionSet', entities: [
      mkEnt({ handle: 'P1', start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 0, z: 0 } }),
      mkEnt({ handle: 'P2', start: { x: 0, y: 20, z: 0 }, end: { x: 100, y: 20, z: 0 } }),
    ], count: 2 } };
    const interParallel = mkNode('interParallel', 'geo.lineIntersections', { layerFilter: '' });
    assert.throws(
      () => executeNode(interParallel, [{ id: 'e4', from: 'srcParallel', fromPort: 'selection', to: 'interParallel', toPort: 'entities' }], new Map([['srcParallel', srcParallel], ['interParallel', interParallel]]), baseCtx),
      /Aucune intersection/,
    );

    // 3. Chaîne complète du template en démo locale
    const doc = mkNode('doc', 'doc.active');
    const sel = mkNode('sel', 'sel.interactive', {
      message: 'Sélectionnez les axes poteaux (lignes/polylignes) — clic, fenêtre, capture, ALL… puis Entrée :',
    });
    const guard = mkNode('guard', 'pipe.guard', { min: 1, max: 0, onFail: 'Bloquer' });
    const interDemo = mkNode('interDemo', 'geo.lineIntersections', {
      layerFilter: '', types: 'Lignes + polylignes', tolerance: 1, decimals: 3, prefix: 'POT-', markerLayer: 'AXES-POTEAUX',
    });
    const blocks = mkNode('blocks', 'create.blocksAtPoints', { 'in:block': 'COL-300', 'in:layer': 'STRUCTURE', scale: 1, rotation: 0 });
    const xl = mkNode('xl', 'xl.export', { 'in:path': 'C:\\Rapports\\implantation_poteaux.xlsx' }, [makeBrick('io.noOverwrite', { suffix: 'horodatage' })]);
    const tb = mkNode('tb', 'create.table', {
      x: 50, y: 40, layer: 'AXES-POTEAUX', textHeight: 2.5, rowHeight: 8, columnWidth: 0, includeHeader: true,
    });
    const edges = [
      { id: 't1', from: 'doc', fromPort: 'document', to: 'sel', toPort: 'document' },
      { id: 't2', from: 'sel', fromPort: 'selection', to: 'guard', toPort: 'entities' },
      { id: 't3', from: 'guard', fromPort: 'entities', to: 'interDemo', toPort: 'entities' },
      { id: 't4', from: 'interDemo', fromPort: 'points', to: 'blocks', toPort: 'points' },
      { id: 't5', from: 'interDemo', fromPort: 'table', to: 'xl', toPort: 'entities' },
      { id: 't6', from: 'interDemo', fromPort: 'table', to: 'tb', toPort: 'table' },
    ];
    const byId = new Map([doc, sel, guard, interDemo, blocks, xl, tb].map(n => [n.id, n]));
    doc.outputs = executeNode(doc, edges, byId, baseCtx);
    sel.outputs = executeNode(sel, edges, byId, baseCtx);
    assert.equal(sel.outputs.selection.entities.length, 5, 'la démo doit sélectionner uniquement les axes AXES-POTEAUX');
    assert.ok(sel.outputs.selection.entities.every(e => e.layer === 'AXES-POTEAUX'));
    guard.outputs = executeNode(guard, edges, byId, baseCtx);
    interDemo.outputs = executeNode(interDemo, edges, byId, baseCtx);
    assert.equal(interDemo.outputs.count, 6);
    assert.deepEqual(interDemo.outputs.points, [
      { x: 150, y: 260, z: 0 }, { x: 300, y: 260, z: 0 }, { x: 450, y: 260, z: 0 },
      { x: 150, y: 120, z: 0 }, { x: 300, y: 120, z: 0 }, { x: 450, y: 120, z: 0 },
    ]);
    blocks.outputs = executeNode(blocks, edges, byId, baseCtx);
    assert.equal(blocks.outputs.count, 6);
    assert.ok(blocks.outputs.entities.entities.every(e => e.type === 'INSERT' && e.block === 'COL-300' && e.layer === 'STRUCTURE'));
    assert.deepEqual(blocks.outputs.entities.entities.map(e => ({ x: e.x, y: e.y, z: e.z })), interDemo.outputs.points);
    xl.outputs = executeNode(xl, edges, byId, baseCtx);
    assert.equal(xl.outputs.rows, 6);
    assert.equal(xl.outputs.table.rows.length, 6);
    assert.equal(xl.outputs.table.rows[0]['Repère'], 'POT-01');
    assert.ok(String(xl.outputs.workbook).includes('implantation_poteaux'));
    tb.outputs = executeNode(tb, edges, byId, baseCtx);
    assert.equal(tb.outputs.rows, 6);
    assert.equal(tb.outputs.table.rows.length, 6);
    assert.ok(String(tb.outputs.status).includes('6 ligne(s) × 7 colonne(s)'));
    assert.ok(String(tb.outputs.status).includes('AXES-POTEAUX'));

    // 4. Dry-run live du tableau + validations
    const liveCfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live' };
    const srcTb = mkNode('srcTb', 'core.watch');
    srcTb.outputs = { value: interDemo.outputs.table };
    const liveTb = mkNode('liveTb', 'create.table', {
      x: 50, y: 40, layer: 'AXES-POTEAUX', textHeight: 2.5, rowHeight: 8, columnWidth: 0, includeHeader: true,
    });
    const liveTbRes = await executeNodeAsync(
      liveTb,
      [{ id: 'l1', from: 'srcTb', fromPort: 'value', to: 'liveTb', toPort: 'table' }],
      new Map([['srcTb', srcTb], ['liveTb', liveTb]]),
      { ...baseCtx, bridgeSettings: liveCfg },
    );
    assert.equal(liveTbRes.outputs.simulation, true, 'dry-run live du tableau ne doit rien écrire');
    assert.equal(liveTbRes.outputs.rows, 6);
    assert.ok(String(liveTbRes.outputs.status).includes('dry-run'));
    assert.ok(String(liveTbRes.outputs.status).includes('7 colonne(s)'));

    const emptyTb = mkNode('emptyTb', 'create.table', { x: 0, y: 0 });
    const srcEmpty = mkNode('srcEmpty', 'core.watch');
    srcEmpty.outputs = { value: { __type: 'DataTable', rows: [] } };
    await assert.rejects(
      () => executeNodeAsync(emptyTb, [{ id: 'l2', from: 'srcEmpty', fromPort: 'value', to: 'emptyTb', toPort: 'table' }], new Map([['srcEmpty', srcEmpty], ['emptyTb', emptyTb]]), { ...baseCtx, bridgeSettings: liveCfg }),
      /Aucune donnée/,
    );
    const wideRow = {};
    for (let i = 0; i < 17; i++) wideRow[`C${i}`] = i;
    const srcWide = mkNode('srcWide', 'core.watch');
    srcWide.outputs = { value: { __type: 'DataTable', rows: [wideRow] } };
    const wideTb = mkNode('wideTb', 'create.table', {});
    assert.throws(
      () => executeNode(wideTb, [{ id: 'l3', from: 'srcWide', fromPort: 'value', to: 'wideTb', toPort: 'table' }], new Map([['srcWide', srcWide], ['wideTb', wideTb]]), baseCtx),
      /Trop de colonnes/,
    );

    // 5. Bridge C# : TABLE natif + extrémités/fermeture des axes
    const csPath = path.resolve('autocad_plugin/KJLAutomationStudioBridge/Services/CadBridgeService.cs');
    const csSrc = fs.readFileSync(csPath, 'utf8');
    assert.ok(csSrc.includes('BuildTableEntity'), 'le bridge doit créer les tableaux via BuildTableEntity');
    assert.ok(csSrc.includes('db.Tablestyle'), 'le style de tableau natif doit être appliqué depuis la base');
    assert.ok(csSrc.includes('GenerateLayout'), 'la mise en page du tableau natif doit être générée');
    assert.ok(csSrc.includes('SetTextString'), 'les cellules du tableau doivent être renseignées');
    assert.ok(csSrc.includes('dto["start"]') && csSrc.includes('dto["end"]') && csSrc.includes('dto["closed"]'), 'les DTO LINE/polyligne doivent exposer start/end/closed');
    assert.ok(csSrc.includes('GetBulgeAt'), 'les DTO polyligne doivent exposer le bulge DXF de chaque sommet');
    assert.ok(csSrc.includes('{ "bulge"'), 'chaque point de polyligne doit transporter son bulge');
    assert.ok(csSrc.includes('rowOffset = includeHeader ? 2 : 1'), 'ligne 0 = titre fusionné, ligne 1 = en-têtes, données à partir de la ligne 2');
    assert.ok(csSrc.includes('SetTextString(0, 0, title)'), 'la ligne de titre fusionnée doit porter le titre du tableau');
    assert.ok(csSrc.includes('SetTextString(1, c, columns[c])'), 'les en-têtes de colonnes doivent être écrits sur la ligne 1');
    assert.ok(csSrc.includes('public Dictionary<string, object> PickPoint'), 'le bridge doit exposer PickPoint (GetPoint)');
    assert.ok(csSrc.includes('PromptPointOptions') && csSrc.includes('GetPoint(opts)'), 'PickPoint doit utiliser une invite AutoCAD native');
    const contractsSrc = fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Core/BridgeContracts.cs', 'utf8');
    assert.ok(contractsSrc.includes('PickPoint(Dictionary<string, object> req)'), 'ICadBridgeService doit déclarer PickPoint');
    const httpSrc = fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Core/LoopbackHttpServer.cs', 'utf8');
    assert.ok(httpSrc.includes('/api/v1/selection/point') && httpSrc.includes('_cad.PickPoint(req)'), 'la route POST /api/v1/selection/point doit être servie');
    const pySrc = fs.readFileSync('backend/bridge_deployer.py', 'utf8');
    assert.ok(pySrc.includes('"/api/v1/selection/point"'), 'le proxy Flask doit autoriser /api/v1/selection/point');
    const catSrc = fs.readFileSync('src/catalog.ts', 'utf8');
    assert.ok(catSrc.includes("'Point cliqué dans AutoCAD'") && catSrc.includes("par('title'") && catSrc.includes("par('pointMode'"), 'le nœud create.table doit proposer pointMode et title');
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    assert.ok(appSrc.includes('tolerance: 0.001') && appSrc.includes("pointMode: 'Point cliqué dans AutoCAD'"), 'le template implantation poteaux doit utiliser la tolérance 0.001 et le point cliqué');
    const bridgeSrc = fs.readFileSync('src/bridge/bridgeClient.ts', 'utf8');
    assert.ok(bridgeSrc.includes("path: '/api/v1/selection/point'"), 'le client bridge doit lister l’endpoint point interactif');
    assert.ok(bridgeSrc.includes('bulge: toFiniteNumber(p.bulge, 0)'), 'le mapper DTO doit préserver le bulge des sommets');
  });

  await test('Template renommage bloc sélectionné : sélection interactive, tri haut→bas/gauche→droite, MARK + transformations (démo)', async () => {
    const def = cat.nodeDef('block.renameSelected');
    assert.equal(def.code, 'Block.RenameSelected');
    assert.deepEqual(def.params.map(p => p.key), ['prefix', 'suffix', 'start', 'padding', 'scale', 'rotation', 'offsetX', 'offsetY']);
    assert.ok(cat.nodeDef('sel.interactive').params.some(p => p.key === 'selectionMode' && (p.options || []).some(o => /Tout le dessin/i.test(o))), 'le nœud sélection interactive doit proposer le mode Tout le dessin');

    const mkNode = (id, defId, params = {}, bricks = []) => ({ id, defId, x: 0, y: 0, params, bricks, state: 'idle', outputs: {}, inputs: {} });
    const mkEnt = (o) => ({
      handle: 'H', type: 'INSERT', layer: 'STRUCTURE', block: 'PT-A1', mark: '', x: 0, y: 0, z: 0,
      length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0, scale: 1, ...o,
    });
    const baseCtx = { entities: cat.INITIAL_ENTITIES, layers: cat.INITIAL_LAYERS, simulation: true };

    // 1. Tri de lecture : haut → bas (Y décroissant) puis gauche → droite (X croissant), non-INSERT filtrés
    const blocks = [
      mkEnt({ handle: 'H4', x: 200, y: 300, mark: 'OLD-4', block: 'PT-A1' }),
      mkEnt({ handle: 'H2', x: 50, y: 300, mark: 'OLD-2', block: 'PT-A1' }),
      mkEnt({ handle: 'H1', x: 300, y: 100, mark: '', block: 'PT-B2' }),
      mkEnt({ handle: 'H3', x: 20, y: 100, mark: 'OLD-3', block: 'PT-B2' }),
      mkEnt({ handle: 'L1', type: 'LINE', block: '', mark: '', x: 0, y: 0 }),
    ];
    const src = mkNode('src', 'sel.all');
    src.outputs = { selection: { __type: 'SelectionSet', entities: blocks, count: blocks.length } };
    const rename = mkNode('rn', 'block.renameSelected', {
      prefix: 'BLK-', suffix: '-A', start: 5, padding: 2, scale: 2, rotation: 90, offsetX: 10, offsetY: -5,
    });
    const r = executeNode(
      rename,
      [{ id: 'e1', from: 'src', fromPort: 'selection', to: 'rn', toPort: 'entities' }],
      new Map([['src', src], ['rn', rename]]),
      baseCtx,
    );
    assert.equal(r.count, 4, 'seules les références INSERT doivent être renommées');
    assert.deepEqual(r.table.rows.map(row => row.Handle), ['H2', 'H4', 'H3', 'H1']);
    assert.deepEqual(r.table.rows.map(row => row['Nouveau nom']), ['BLK-05-A', 'BLK-06-A', 'BLK-07-A', 'BLK-08-A']);
    assert.deepEqual(r.table.rows.map(row => row['Ancien nom']), ['OLD-2', 'OLD-4', 'OLD-3', '']);
    assert.deepEqual(Object.keys(r.table.rows[0]), ['N°', 'Handle', 'Ancien nom', 'Nouveau nom', 'Bloc', 'Calque', 'X', 'Y', 'Échelle', 'Rotation', 'Statut']);
    assert.deepEqual(r.table.rows[0], {
      'N°': 1, Handle: 'H2', 'Ancien nom': 'OLD-2', 'Nouveau nom': 'BLK-05-A', Bloc: 'PT-A1', Calque: 'STRUCTURE',
      X: 60, Y: 295, 'Échelle': 2, Rotation: 90, Statut: 'DÉMO',
    });
    assert.deepEqual(r.entities.entities.map(e => e.handle), ['H2', 'H4', 'H3', 'H1']);
    assert.deepEqual(r.entities.entities.map(e => e.mark), ['BLK-05-A', 'BLK-06-A', 'BLK-07-A', 'BLK-08-A']);
    assert.ok(r.entities.entities.every(e => e.x % 1 === 0 && e.rot === 90 && e.scale === 2));
    assert.equal(r.entities.entities[0].x, 60);
    assert.equal(r.entities.entities[0].y, 295);
    assert.ok(String(r.status).includes('BLK-05-A') && String(r.status).includes('BLK-08-A'));

    // 2. Validations : échelle invalide, aucune entité, aucun bloc
    const badScale = mkNode('bad', 'block.renameSelected', { scale: 0 });
    assert.throws(
      () => executeNode(badScale, [{ id: 'e2', from: 'src', fromPort: 'selection', to: 'bad', toPort: 'entities' }], new Map([['src', src], ['bad', badScale]]), baseCtx),
      /Facteur d’échelle invalide/,
    );
    const lineOnly = mkNode('lineSrc', 'sel.all');
    lineOnly.outputs = { selection: { __type: 'SelectionSet', entities: [blocks[4]], count: 1 } };
    const noBlock = mkNode('noBlock', 'block.renameSelected', {});
    assert.throws(
      () => executeNode(noBlock, [{ id: 'e3', from: 'lineSrc', fromPort: 'selection', to: 'noBlock', toPort: 'entities' }], new Map([['lineSrc', lineOnly], ['noBlock', noBlock]]), baseCtx),
      /Aucun bloc/,
    );
    assert.throws(
      () => executeNode(noBlock, [], new Map([['noBlock', noBlock]]), baseCtx),
      /Aucune entité/,
    );

    // 3. Sélection interactive démo : blocs uniquement + mode Tout le dessin
    const selEnts = cat.INITIAL_ENTITIES;
    const selBlocs = mkNode('selBlocs', 'sel.interactive', {
      message: 'Sélectionnez les blocs dans AutoCAD — clic, fenêtre, capture, ALL (tout sélectionner), puis Entrée :',
      selectionMode: 'Interactif AutoCAD (clic, fenêtre, capture, ALL)',
    });
    const selRes = executeNode(selBlocs, [], new Map([['selBlocs', selBlocs]]), baseCtx);
    const expectedInserts = selEnts.filter(e => e.type === 'INSERT');
    assert.equal(selRes.selection.entities.length, expectedInserts.length);
    assert.ok(selRes.selection.entities.every(e => e.type === 'INSERT'), 'la sélection interactive démo des blocs ne doit retenir que les INSERT');
    const selAllMode = mkNode('selAllMode', 'sel.interactive', {
      message: 'Sélectionnez les blocs dans AutoCAD :',
      selectionMode: 'Tout le dessin (ALL automatique)',
    });
    const selAllRes = executeNode(selAllMode, [], new Map([['selAllMode', selAllMode]]), baseCtx);
    assert.equal(selAllRes.selection.entities.length, selEnts.length);
    assert.ok(String(selAllRes.status).includes('Tout le dessin'));

    // 4. Chaîne complète du template en démo : sélection → garde → renommage → Excel → observation
    const doc = mkNode('doc', 'doc.active');
    const sel = mkNode('sel', 'sel.interactive', {
      message: 'Sélectionnez les blocs dans AutoCAD — clic, fenêtre, capture, ALL (tout sélectionner), puis Entrée :',
      selectionMode: 'Interactif AutoCAD (clic, fenêtre, capture, ALL)',
    });
    const guard = mkNode('guard', 'pipe.guard', { min: 1, max: 0, onFail: 'Bloquer' });
    const rnDemo = mkNode('rnDemo', 'block.renameSelected', {
      prefix: 'BLOC-', suffix: '', start: 1, padding: 2, scale: 1, rotation: 0, offsetX: 0, offsetY: 0,
    });
    const xl = mkNode('xl', 'xl.export', { 'in:path': 'C:\\Rapports\\renommage_blocs.xlsx' }, [makeBrick('io.noOverwrite', { suffix: 'horodatage' })]);
    const watch = mkNode('watch', 'core.watch');
    const edges = [
      { id: 'c1', from: 'doc', fromPort: 'document', to: 'sel', toPort: 'document' },
      { id: 'c2', from: 'sel', fromPort: 'selection', to: 'guard', toPort: 'entities' },
      { id: 'c3', from: 'guard', fromPort: 'entities', to: 'rnDemo', toPort: 'entities' },
      { id: 'c4', from: 'rnDemo', fromPort: 'table', to: 'xl', toPort: 'entities' },
      { id: 'c5', from: 'rnDemo', fromPort: 'count', to: 'watch', toPort: 'value' },
    ];
    const byId = new Map([doc, sel, guard, rnDemo, xl, watch].map(n => [n.id, n]));
    doc.outputs = executeNode(doc, edges, byId, baseCtx);
    sel.outputs = executeNode(sel, edges, byId, baseCtx);
    guard.outputs = executeNode(guard, edges, byId, baseCtx);
    rnDemo.outputs = executeNode(rnDemo, edges, byId, baseCtx);
    assert.equal(rnDemo.outputs.count, expectedInserts.length);
    assert.equal(rnDemo.outputs.table.rows.length, expectedInserts.length);
    assert.equal(rnDemo.outputs.table.rows[0]['Nouveau nom'], 'BLOC-01');
    assert.equal(rnDemo.outputs.table.rows[expectedInserts.length - 1]['Nouveau nom'], `BLOC-${String(expectedInserts.length).padStart(2, '0')}`);
    assert.ok(rnDemo.outputs.entities.entities.every(e => /^BLOC-\d{2}$/.test(e.mark)));
    const sortedYs = rnDemo.outputs.entities.entities.map(e => e.y);
    assert.ok(sortedYs.every((y, i) => i === 0 || sortedYs[i - 1] >= y), 'les blocs doivent être ordonnés de haut en bas');
    xl.outputs = executeNode(xl, edges, byId, baseCtx);
    assert.equal(xl.outputs.rows, expectedInserts.length);
    assert.equal(xl.outputs.table.rows[0]['Nouveau nom'], 'BLOC-01');
    assert.ok(String(xl.outputs.workbook).includes('renommage_blocs'));
    watch.outputs = executeNode(watch, edges, byId, baseCtx);
    assert.equal(watch.outputs.value, expectedInserts.length);

    // 5. Vérifications statiques Bridge C#, contrat, route HTTP, proxy Flask, client TS, template & aide
    const cadServiceSrc = fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Services/CadBridgeService.cs', 'utf8');
    assert.ok(cadServiceSrc.includes('public Dictionary<string, object> RenameSelectedBlocks'), 'CadBridgeService doit exposer RenameSelectedBlocks');
    assert.ok(cadServiceSrc.includes('Matrix3d.Scaling(scale, basePt)') && cadServiceSrc.includes('Matrix3d.Rotation(rotation * Math.PI / 180.0, Vector3d.ZAxis, basePt)'), 'les transformations doivent être appliquées autour du point de base');
    assert.ok(cadServiceSrc.includes('new AttributeReference()') && cadServiceSrc.includes('br.AttributeCollection.AppendAttribute(newAtt)'), 'l’attribut MARK doit être créé s’il est absent');
    const contractsSrc = fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Core/BridgeContracts.cs', 'utf8');
    assert.ok(contractsSrc.includes('RenameSelectedBlocks(Dictionary<string, object> req)'), 'ICadBridgeService doit déclarer RenameSelectedBlocks');
    const httpSrc = fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Core/LoopbackHttpServer.cs', 'utf8');
    assert.ok(httpSrc.includes('/api/v1/blocks/rename-selected') && httpSrc.includes('_cad.RenameSelectedBlocks(req)'), 'la route POST /api/v1/blocks/rename-selected doit être servie');
    const pySrc = fs.readFileSync('backend/bridge_deployer.py', 'utf8');
    assert.ok(pySrc.includes('"/api/v1/blocks/rename-selected"'), 'le proxy Flask doit autoriser /api/v1/blocks/rename-selected');
    const catSrc = fs.readFileSync('src/catalog.ts', 'utf8');
    assert.ok(catSrc.includes("id: 'block.renameSelected'") && catSrc.includes("par('selectionMode'"), 'le catalogue doit exposer le nœud et le mode de sélection');
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    assert.ok(appSrc.includes('function tplRenommageBlocSelectionne') && appSrc.includes("id: 'rename-selected-block'") && appSrc.includes("makeNode('block.renameSelected'"), 'le template renommage bloc sélectionné doit exister et être référencé dans le menu');
    const helpSrc = fs.readFileSync('src/help/helpData.ts', 'utf8');
    assert.ok(helpSrc.includes("id: 'renommage-bloc-selectionne'"), 'un guide d’aide doit documenter le template');
    const bridgeSrc = fs.readFileSync('src/bridge/bridgeClient.ts', 'utf8');
    assert.ok(bridgeSrc.includes("path: '/api/v1/blocks/rename-selected'"), 'le client bridge doit lister l’endpoint rename-selected');
  });

  await test('Phase 1 catalogue : variantes typées, validateurs, CatalogService et non-régression des défauts', async () => {
    const catSrc = fs.readFileSync('src/catalog.ts', 'utf8');
    assert.ok(catSrc.includes('export type ParamValue') && catSrc.includes('export interface ParamValidatorDef') && catSrc.includes('export interface NodeVariantDef'), 'catalog.ts doit exposer les types de variantes et validateurs');
    assert.ok(catSrc.includes('validator?: ParamValidatorDef') && catSrc.includes('variants?: NodeVariantDef[]'), 'ParamDef/NodeDef doivent accepter validateurs et variantes optionnels');

    // 1. Intégrité complète du catalogue : défauts valides, variantes uniques et surcharges existantes
    const integrity = catalogService.validateCatalog();
    assert.equal(integrity.ok, true, `catalogue invalide : ${integrity.issues.map(i => i.message).join(' | ')}`);
    assert.ok(catalogService.all().length >= cat.NODE_CATALOG.length, 'le service doit exposer tout le catalogue');

    // 2. Variantes déclarées et résolution défauts → variante → surcharges
    assert.ok(catalogService.getVariants('sel.interactive').some(v => v.id === 'all' && v.overrides.selectionMode === 'Tout le dessin (ALL automatique)'));
    assert.ok(catalogService.getVariants('block.renameSelected').some(v => v.id === 'poteaux' && v.overrides.prefix === 'POT-' && v.overrides.padding === 3));
    assert.ok(catalogService.getVariants('geo.lineIntersections').length >= 3 && catalogService.getVariants('create.table').length >= 3 && catalogService.getVariants('create.blocksAtPoints').length >= 3 && catalogService.getVariants('pipe.guard').length >= 3);

    const defaults = catalogService.resolveParams('block.renameSelected');
    assert.deepEqual(defaults, { prefix: 'BLOC-', suffix: '', start: 1, padding: 2, scale: 1, rotation: 0, offsetX: 0, offsetY: 0 });
    const poteaux = catalogService.resolveParams('block.renameSelected', { variantId: 'poteaux' });
    assert.equal(poteaux.prefix, 'POT-');
    assert.equal(poteaux.padding, 3);
    assert.equal(poteaux.scale, 1, 'la variante ne doit pas casser les autres défauts');
    const overridden = catalogService.resolveParams('block.renameSelected', { variantId: 'poteaux', overrides: { padding: 4, suffix: '-Z' } });
    assert.equal(overridden.prefix, 'POT-');
    assert.equal(overridden.padding, 4);
    assert.equal(overridden.suffix, '-Z');
    assert.equal(catalogService.findMatchingVariant('block.renameSelected', poteaux)?.id, 'poteaux');
    assert.equal(catalogService.findMatchingVariant('block.renameSelected', overridden), undefined, 'des paramètres personnalisés ne correspondent à aucune variante');
    assert.equal(catalogService.resolveParams('block.renameSelected', { variantId: 'variante-inexistante' }).prefix, 'BLOC-', 'variante inconnue : les défauts restent intacts');

    // 3. Validation par défaut : tous les défauts des nœuds déclarés passent
    for (const node of cat.NODE_CATALOG) {
      if (!(node.params || []).length) continue;
      const res = catalogService.validateNodeParams(node.id, catalogService.getDefaultParams(node.id));
      assert.equal(res.ok, true, `défauts invalides pour ${node.id} : ${res.issues.map(i => i.message).join(' | ')}`);
    }

    // 4. Erreurs typées : bornes, entier, type, option, requis, longueur
    const badScale = catalogService.validateNodeParams('block.renameSelected', { ...defaults, scale: 0, padding: 5.5, start: -1 });
    assert.equal(badScale.ok, false);
    assert.ok(badScale.issues.some(i => i.code === 'exclusive-min' && i.paramKey === 'scale' && /strictement supérieur/.test(i.message)));
    assert.ok(badScale.issues.some(i => i.code === 'integer' && i.paramKey === 'padding'));
    assert.ok(badScale.issues.some(i => i.code === 'min' && i.paramKey === 'start'));
    const badSelect = catalogService.validateParams('sel.interactive', { message: 'OK', selectionMode: 'Mode inconnu' });
    assert.ok(badSelect.issues.some(i => i.code === 'option' && i.paramKey === 'selectionMode'));
    const requiredMsg = catalogService.validateParams('sel.interactive', { message: '   ', selectionMode: 'Tout le dessin (ALL automatique)' });
    assert.ok(requiredMsg.issues.some(i => i.code === 'required' && i.paramKey === 'message'));
    const tooLong = catalogService.validateParams('block.renameSelected', { ...defaults, prefix: 'X'.repeat(40) });
    assert.ok(tooLong.issues.some(i => i.code === 'max-length' && i.paramKey === 'prefix'));
    const badType = catalogService.validateParams('create.blocksAtPoints', { scale: '2', rotation: 0 });
    assert.ok(badType.issues.some(i => i.code === 'type' && i.paramKey === 'scale'));
    const badDecimals = catalogService.validateParams('geo.lineIntersections', { tolerance: 0.001, decimals: 12 });
    assert.ok(badDecimals.issues.some(i => i.code === 'max' && i.paramKey === 'decimals'));
    const unknownVariant = catalogService.validateParams('block.renameSelected', defaults, { variantId: 'nope' });
    assert.ok(unknownVariant.issues.some(i => i.code === 'unknown-variant'));
    const unknownNode = catalogService.validateParams('node.inconnu', {});
    assert.equal(unknownNode.ok, false);
    assert.equal(unknownNode.issues[0].code, 'unknown-node');
    const strictUnknown = catalogService.validateParams('block.renameSelected', { ...defaults, surchargeInconnue: 1 }, { strict: true });
    assert.ok(strictUnknown.issues.some(i => i.code === 'unknown-param' && i.paramKey === 'surchargeInconnue'));

    // 5. Validateur autonome : motif regex personnalisé
    const patternParam = { key: 'code', label: 'Code', type: 'text', def: 'PT-12', validator: { pattern: '^[A-Z]{2}-\\d+$', patternMessage: 'Format attendu : XX-123.' } };
    assert.equal(validateParamDef(patternParam, 'PT-12').length, 0);
    const patternIssue = validateParamDef(patternParam, 'pt-12');
    assert.equal(patternIssue[0].code, 'pattern');
    assert.equal(patternIssue[0].message, 'Format attendu : XX-123.');

    // 6. Contrôle d’intégrité d’un catalogue volontairement défectueux
    const badSvc = new CatalogService([{
      id: 'x', code: 'X', name: 'Test', cat: 'core', desc: '', ins: [], outs: [],
      params: [{ key: 'n', label: 'N', type: 'number', def: 1, validator: { min: 0, integer: true } }],
      variants: [
        { id: 'v', label: 'V1', overrides: { missing: 1, n: -2 } },
        { id: 'v', label: 'V2', overrides: { n: 2 } },
      ],
    }]);
    const badIntegrity = badSvc.validateCatalog();
    assert.equal(badIntegrity.ok, false);
    const badCodes = badIntegrity.issues.map(i => i.code);
    assert.ok(badCodes.includes('variant-override') && badCodes.includes('min') && badCodes.includes('duplicate-variant'));

    // 7. Recherche : accents, catégorie, moteur, limite
    const searchRenommer = catalogService.search('renommer blocs');
    assert.ok(searchRenommer.some(n => n.id === 'block.renameSelected'));
    const searchPoteaux = catalogService.search('poteaux');
    assert.ok(searchPoteaux.some(n => n.id === 'geo.lineIntersections') && searchPoteaux.some(n => n.id === 'block.renameSelected'), 'la recherche doit couvrir les variantes');
    const searchAccent = catalogService.search('selection interactive');
    assert.ok(searchAccent.some(n => n.id === 'sel.interactive'));
    const onlySelection = catalogService.search('', { category: 'selection' });
    assert.ok(onlySelection.length > 0 && onlySelection.every(n => n.cat === 'selection'));
    const onlyCore = catalogService.search('', { engine: 'Core', limit: 3 });
    assert.ok(onlyCore.length > 0 && onlyCore.length <= 3 && onlyCore.every(n => n.engine === 'Core'));

    // 8. Intégration UI : sélecteur de variante et affichage des erreurs dans l’inspecteur
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    assert.ok(appSrc.includes("from './utils/catalogService'") && appSrc.includes('findMatchingVariant') && appSrc.includes('const applyVariant'), 'App.tsx doit utiliser CatalogService pour les variantes');
    assert.ok(appSrc.includes('Variante</span>') && appSrc.includes('applyVariant(selected.id') && appSrc.includes('selIssueByKey'), 'l’inspecteur doit proposer la variante et afficher les erreurs');
    assert.ok(appSrc.includes('pushHistory();') && appSrc.includes('params: { ...n.params, ...variant.overrides }'), 'appliquer une variante doit être annulable et préserver les autres paramètres');

    // 9. Non-régression : template renommage blocs exécuté avec les défauts résolus par le service
    const mkNode = (id, defId, params = {}) => ({ id, defId, x: 0, y: 0, params, bricks: [], state: 'idle', outputs: {}, inputs: {} });
    const src = mkNode('src', 'sel.all');
    src.outputs = { selection: { __type: 'SelectionSet', entities: cat.INITIAL_ENTITIES, count: cat.INITIAL_ENTITIES.length } };
    const rename = mkNode('rn', 'block.renameSelected', catalogService.resolveParams('block.renameSelected'));
    const res = executeNode(rename, [{ id: 'e', from: 'src', fromPort: 'selection', to: 'rn', toPort: 'entities' }], new Map([['src', src], ['rn', rename]]), { entities: cat.INITIAL_ENTITIES, layers: cat.INITIAL_LAYERS, simulation: true });
    assert.equal(res.table.rows[0]['Nouveau nom'], 'BLOC-01');
    assert.ok(res.count > 0);
  });

  await test('Aide au survol des nœuds : descriptions de ports, note multi-sorties et overlay', () => {
    const geo = cat.nodeDef('geo.lineIntersections');
    const points = geo.outs.find(p => p.name === 'points');
    assert.ok(points && points.desc, 'les sorties du nœud d’intersections doivent être documentées');
    assert.match(nodeHelp.describePort(geo, 'out', points), /intersection/i);
    assert.match(nodeHelp.describePort(cat.nodeDef('block.renameSelected'), 'in', cat.nodeDef('block.renameSelected').ins[0]), /blocs/i);

    const fakeDef = {
      id: 'x', code: 'X', name: 'Nœud test', cat: 'core', desc: '', ins: [{ name: 'document', type: 'CadDocument' }],
      outs: [{ name: 'document', type: 'CadDocument' }, { name: 'portInconnu', type: 'String' }],
    };
    assert.equal(nodeHelp.describePort(fakeDef, 'in', fakeDef.ins[0]), 'Document AutoCAD avec lequel travailler.');
    assert.equal(nodeHelp.describePort(fakeDef, 'out', fakeDef.outs[1]), 'Texte produit par « Nœud test ».');
    assert.ok(nodeHelp.multipleOutputsHint(geo)?.includes('Plusieurs sorties'), 'les sorties multiples doivent être expliquées');
    assert.equal(nodeHelp.multipleOutputsHint(fakeDef) !== null, true);
    assert.equal(nodeHelp.multipleOutputsHint(cat.nodeDef('doc.active')), null, 'une sortie unique ne déclenche pas la note multi-sorties');
    assert.equal(nodeHelp.multipleOutputsHint({ ...fakeDef, outs: [fakeDef.outs[0]] }), null);

    const helpSrc = fs.readFileSync('src/components/NodeHoverHelp.tsx', 'utf8');
    assert.ok(helpSrc.includes('describePort') && helpSrc.includes('multipleOutputsHint') && helpSrc.includes('data-multi-outputs'));
    assert.ok(helpSrc.includes('pointer-events-none') && helpSrc.includes('role="tooltip"'));
    assert.ok(helpSrc.includes('createPortal'), 'l’infobulle doit être portée hors du canvas transformé');

    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    assert.ok(appSrc.includes("from './components/NodeHoverHelp'") && appSrc.includes('<NodeHoverHelp'));
    assert.ok(appSrc.includes('scheduleHoverHelp') && appSrc.includes('hideHoverHelp') && appSrc.includes('onMouseEnter={e => scheduleHoverHelp(e, n.id)}'));
    assert.ok(appSrc.includes('onMouseLeave={hideHoverHelp}'), 'l’infobulle doit se fermer quand la souris quitte le nœud');
    assert.ok(appSrc.includes('const hoverHelpTimerRef = useRef<number | null>(null)') && appSrc.includes('hideHoverHelp();'), 'App.tsx doit gérer le timer et masquer l’infobulle');
    assert.ok(/startNodeDrag[\s\S]{0,400}hideHoverHelp\(\)/.test(appSrc), 'le drag doit masquer l’infobulle');
    assert.ok(appSrc.includes('if (hoverHelpTimerRef.current !== null) window.clearTimeout(hoverHelpTimerRef.current)'), 'le timer doit être nettoyé au démontage');
    assert.ok(appSrc.includes('[draggingId, view.x, view.y, view.k]'), 'l’infobulle doit se masquer au drag et au zoom/pan');
  });

  await test('Bandeau de template sur le canvas : détection par nom, par graphe et fonction déduite', () => {
    const nodes = [
      { id: 'a', defId: 'doc.active', x: 40, y: 100 },
      { id: 'b', defId: 'sel.interactive', x: 300, y: 100 },
      { id: 'c', defId: 'geo.lineIntersections', x: 560, y: 100 },
    ];
    const edges = [
      { from: 'a', fromPort: 'document', to: 'b', toPort: 'document' },
      { from: 'b', fromPort: 'selection', to: 'c', toPort: 'entities' },
    ];
    const descriptor = { id: 'poteaux', label: 'Implantation poteaux', group: 'Géométrie & BIM', desc: 'Sélection des axes puis intersections et blocs poteaux.', accent: '#f97316' };
    const candidate = templateCtx.buildTemplateCandidate(descriptor, 'Implantation poteaux', nodes, edges);

    const byName = templateCtx.detectTemplateContext({ name: 'Implantation poteaux', nodes, edges }, [candidate], () => '');
    assert.equal(byName.kind, 'template');
    assert.equal(byName.templateId, 'poteaux');
    assert.equal(byName.badge, 'Template actif');
    assert.equal(byName.desc, descriptor.desc);
    assert.equal(byName.nodeCount, 3);

    // Les positions des nœuds n’influencent pas la signature du graphe
    const moved = nodes.map(n => ({ ...n, x: n.x + 111, y: n.y - 37 }));
    assert.equal(templateCtx.computeGraphSignature(moved, edges), candidate.signature);

    // Template chargé puis modifié sur le canvas
    const modifiedNodes = [...nodes, { id: 'd', defId: 'xl.export', x: 820, y: 100 }];
    const adapted = templateCtx.detectTemplateContext({ name: 'Implantation poteaux', nodes: modifiedNodes, edges }, [candidate], () => '');
    assert.equal(adapted.kind, 'adapted');
    assert.equal(adapted.badge, 'Template adapté');
    assert.match(adapted.note, /modifié/);
    assert.equal(adapted.desc, descriptor.desc);

    // Nom personnalisé mais graphe identique : template reconnu automatiquement
    const deduced = templateCtx.detectTemplateContext({ name: 'Mon flux à moi', nodes, edges }, [candidate], () => '');
    assert.equal(deduced.kind, 'deduced');
    assert.equal(deduced.templateId, 'poteaux');
    assert.equal(deduced.label, 'Implantation poteaux');
    assert.equal(deduced.badge, 'Template reconnu');
    assert.match(deduced.note, /automatiquement/);

    // Graphe inconnu : fonction déduite de l’enchaînement des nœuds (hors document/watch)
    const defNames = { 'doc.active': 'Document actif', 'geo.divide': 'Diviser un segment', 'xl.export': 'Exporter vers Excel', 'core.watch': 'Regarder (Watch)' };
    const customNodes = [
      { id: 'a', defId: 'doc.active', x: 0 },
      { id: 'b', defId: 'geo.divide', x: 200 },
      { id: 'c', defId: 'xl.export', x: 400 },
      { id: 'd', defId: 'core.watch', x: 600 },
    ];
    const custom = templateCtx.detectTemplateContext({ name: '', nodes: customNodes, edges: [] }, [candidate], id => defNames[id] || id);
    assert.equal(custom.kind, 'custom');
    assert.equal(custom.badge, 'Fonction déduite');
    assert.equal(custom.label, 'Workflow personnalisé');
    assert.deepEqual(custom.steps, ['Diviser un segment', 'Exporter vers Excel']);
    assert.match(custom.desc, /Diviser un segment → Exporter vers Excel/);
    assert.ok(!custom.steps.includes('Document actif') && !custom.steps.includes('Regarder (Watch)'));

    const empty = templateCtx.detectTemplateContext({ name: 'Vide', nodes: [], edges: [] }, [candidate], id => defNames[id] || id);
    assert.equal(empty.kind, 'custom');
    assert.match(empty.desc, /Aucune étape/);

    // Intégration UI : bandeau non bloquant rendu dans le canvas, alimenté par le registre de templates
    const bannerSrc = fs.readFileSync('src/components/TemplateContextBanner.tsx', 'utf8');
    assert.ok(bannerSrc.includes('data-template-banner="1"') && bannerSrc.includes('data-template-kind={context.kind}'));
    assert.ok(bannerSrc.includes('pointer-events-none') && bannerSrc.includes('context.desc') && bannerSrc.includes('context.note'));
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    assert.ok(appSrc.includes("from './components/TemplateContextBanner'") && appSrc.includes('<TemplateContextBanner context={activeTemplateContext} />'));
    assert.ok(appSrc.includes('detectTemplateContext({ name: workflowName, nodes, edges }') && appSrc.includes('buildTemplateCandidate(spec, built.name'));
    assert.ok(appSrc.includes('const TEMPLATE_SPECS: TemplateSpec[]') && appSrc.includes("id: 'implantation-poteaux'"), 'le registre unique des templates doit rester intact');
    assert.ok(appSrc.includes('TEMPLATE_SPECS.map(spec =>') && appSrc.includes('onSelect: () => loadTemplate(spec.build())'), 'les tuiles de templates doivent utiliser le registre unique');
  });

  await test('Aperçu DWG réel : projection, extents dynamiques, géométrie exacte, calques et surbrillance', () => {
    const baseLayers = [
      { name: '0', color: '#38bdf8', on: true, locked: false, frozen: false, count: 3 },
      { name: 'HID', color: '#38bdf8', on: false, locked: false, frozen: false, count: 1 },
      { name: 'FROZEN', color: '#38bdf8', on: true, locked: false, frozen: true, count: 1 },
    ];
    const line = {
      handle: 'L1', type: 'LINE', layer: '0', x: 0, y: 0, z: 0, length: 100, area: 0, color: '#ff0000', lt: 'Continuous', rot: 0,
      start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 0, z: 0 },
    };
    const scene = cadPreview.buildCadPreviewScene([line], {
      width: 324, height: 168, padding: 12,
      extentsMin: { x: 0, y: 0 }, extentsMax: { x: 100, y: 100 }, units: 'Millimeters',
    });
    assert.deepEqual(scene.docBounds, { minX: 0, minY: 0, maxX: 100, maxY: 100 });
    assert.deepEqual(scene.geometryBounds, { minX: 0, minY: 0, maxX: 100, maxY: 0 });
    assert.equal(scene.label, 'EXTMIN (0,0) — EXTMAX (100,100) · mm');
    assert.equal(scene.visibleCount, 1);
    assert.equal(scene.hiddenCount, 0);
    assert.equal(scene.primitives.length, 1);
    assert.equal(scene.primitives[0].d, 'M90 156L234 156', 'la ligne doit être projetée selon les extents réels (100×100)');
    assert.equal(scene.primitives[0].color, '#ff0000');

    // Les extents du document et la géométrie sont fusionnés (ici géométrie hors EXTMAX).
    const beyond = cadPreview.buildCadPreviewScene([{ ...line, handle: 'L2', start: { x: 300, y: 0, z: 0 }, end: { x: 300, y: 50, z: 0 } }], {
      extentsMin: { x: 0, y: 0 }, extentsMax: { x: 100, y: 100 }, units: 'Millimètres (mm)',
    });
    assert.equal(beyond.label, 'EXTMIN (0,0) — EXTMAX (300,100) · mm');
    for (const p of beyond.primitives) {
      for (const m of String(p.d).matchAll(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)) {
        const x = Number(m[1]), y = Number(m[2]);
        assert.ok(x >= 0 && x <= 324 && y >= 0 && y <= 168, `coordonnées projetées hors cadre : ${x},${y}`);
      }
    }

    // Calques OFF/gelés masqués (insensible à la casse) + surbrillance prioritaire en dernier.
    const hiddenScene = cadPreview.buildCadPreviewScene([
      { ...line, handle: 'H1', layer: 'hid' },
      { ...line, handle: 'F1', layer: 'FROZEN' },
      { ...line, handle: 'VIS' },
    ], { layers: baseLayers, highlighted: new Set(['VIS']), units: 'Millimeters' });
    assert.equal(hiddenScene.visibleCount, 1);
    assert.equal(hiddenScene.hiddenCount, 2);
    assert.deepEqual(hiddenScene.primitives.map(p => p.handle), ['VIS']);
    assert.equal(hiddenScene.primitives[0].highlighted, true);
    assert.equal(hiddenScene.primitives[0].strokeWidth, 2.4);

    // Polyligne avec bulge (arc), cercle déduit de l'aire et ARC centre/rayon/angles.
    const poly = {
      handle: 'P1', type: 'LWPOLYLINE', layer: '0', x: 0, y: 0, z: 0, length: 0, area: 0, color: '#00ff00', lt: 'Continuous', rot: 0, closed: false,
      points: [
        { x: 0, y: 0, z: 0, bulge: 1 },
        { x: 10, y: 0, z: 0, bulge: 0 },
        { x: 10, y: 10, z: 0, bulge: 0 },
      ],
    };
    const circle = { handle: 'C1', type: 'CIRCLE', layer: '0', x: 20, y: 0, z: 0, length: 0, area: Math.PI * 9, color: '#0000ff', lt: 'Continuous', rot: 0 };
    const arc = { handle: 'A1', type: 'ARC', layer: '0', x: 5, y: 0, z: 0, length: 0, area: 0, color: '#ffff00', lt: 'Continuous', rot: 0, radius: 5, cx: 0, cy: 0, startAngle: 0, endAngle: 90 };
    const curves = cadPreview.buildCadPreviewScene([poly, circle, arc], { width: 324, height: 168, units: 'Millimeters' });
    assert.ok(curves.geometryBounds.minY <= -4.9 && curves.geometryBounds.minY >= -5.1, `borne basse de l'arc bulge incorrecte : ${curves.geometryBounds.minY}`);
    assert.ok(Math.abs(curves.geometryBounds.minX) < 1e-6 && curves.geometryBounds.maxX === 23, `bornes X incorrectes : ${curves.geometryBounds.minX}..${curves.geometryBounds.maxX}`);
    assert.ok(Math.abs(curves.geometryBounds.maxY - 10) < 1e-6);
    const polyPrim = curves.primitives.find(p => p.handle === 'P1');
    const circlePrim = curves.primitives.find(p => p.handle === 'C1');
    const arcPrim = curves.primitives.find(p => p.handle === 'A1');
    assert.match(polyPrim.d, /^M[\d.]+ [\d.]+A[\d.]+ [\d.]+ 0 [01] 0 /, 'le bulge positif doit produire un arc SVG orienté correctement');
    assert.match(circlePrim.d, /^M[\d.]+ [\d.]+A[\d.]+ [\d.]+ 0 1 1 /, 'le cercle doit être rendu avec son rayon réel (déduit de l’aire)');
    assert.match(arcPrim.d, /^M[\d.]+ [\d.]+A[\d.]+ [\d.]+ 0 0 0 /, 'l’ARC doit être rendu depuis centre/rayon/angles');

    // Entités masquées / document vide.
    const empty = cadPreview.buildCadPreviewScene([], { extentsMin: { x: 0, y: 0 }, extentsMax: { x: 0, y: 0 }, units: 'Meters' });
    assert.equal(empty.label, 'Aucune géométrie DWG · m');
    assert.equal(empty.hasGeometry, false);
    assert.equal(empty.primitives.length, 0);
    assert.ok(Number.isFinite(empty.bounds.minX) && Number.isFinite(empty.bounds.maxX));

    const allHidden = cadPreview.buildCadPreviewScene([{ ...line, layer: 'HID' }], { layers: baseLayers });
    assert.equal(allHidden.visibleCount, 0);
    assert.equal(allHidden.hiddenCount, 1);
    assert.equal(allHidden.label, 'Aucune géométrie DWG · unités');
    assert.equal(cadPreview.formatCadCoord(1234.567), '1234.6');
    assert.equal(cadPreview.formatCadCoord(12.345), '12.35');
    assert.equal(cadPreview.formatCadCoord(-0.001), '0');
    assert.equal(cadPreview.shortUnitsLabel('Millimeters'), 'mm');

    // Intégration UI et bridge : pas de retour au rendu schématique fixe.
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    assert.ok(appSrc.includes("from './utils/cadPreview'"));
    assert.ok(appSrc.includes('buildCadPreviewScene(entities,') && appSrc.includes('data-cad-preview={isLive ? \'live\' : \'demo\'}'));
    assert.ok(appSrc.includes('layers={layers}') && appSrc.includes('extentsMin={activeDoc.extentsMin}') && appSrc.includes('isLive={activeDoc.isLive}'));
    assert.ok(appSrc.includes('Aperçu réel du DWG actif') && appSrc.includes('Aperçu démo local') && appSrc.includes('Aperçu réel plafonné'));
    assert.ok(!appSrc.includes('Surbrillance temps réel des sélections DWG.'), 'le pied de l’aperçu ne doit plus promettre un temps réel en mode démo');
    assert.ok(!appSrc.includes('EXTMIN (0,0) — EXTMAX (600,400)'), 'les extents du label ne doivent plus être codés en dur');
    assert.ok(appSrc.includes('liveEntityPage') && appSrc.includes('setLiveEntityPage(snapRes.snapshot.entityPage'));

    const clientSrc = fs.readFileSync('src/bridge/bridgeClient.ts', 'utf8');
    assert.ok(clientSrc.includes('limit: 5000') && clientSrc.includes('entityPage') && clientSrc.includes('extentsMin'));
    assert.ok(clientSrc.includes('layerColorByName') && clientSrc.includes('raw.radius') && clientSrc.includes('raw.bounds'));
    const csSrc = fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Services/CadBridgeService.cs', 'utf8');
    assert.ok(csSrc.includes('circleEnt.Center') && csSrc.includes('arcEnt.StartAngle') && csSrc.includes('GetPointAtParameter'));
    assert.ok(csSrc.includes('dto["bounds"]') && csSrc.includes('IsFinitePoint') && csSrc.includes('dto["radius"]'));
    const catalogSrc = fs.readFileSync('src/catalog.ts', 'utf8');
    assert.ok(catalogSrc.includes('radius?: number') && catalogSrc.includes('startAngle?: number') && catalogSrc.includes('bounds?:'));
  });

  console.log(`\n✓ Tous les tests Phase 3 ont réussi (${passed}/${passed}).\n`);
} finally {
  fs.rmSync(outdir, { recursive: true, force: true });
}
