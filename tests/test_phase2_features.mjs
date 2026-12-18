/**
 * Tests unitaires Phase 2 :
 * - Block Manager : validation CAO, extraction ciblée, chaînage de règles, collisions, numérotation, presets & journal
 * - Canvas Box Selection : sélection rectangulaire AutoCAD (Window G->D vs Crossing D->G) et fusion Shift
 * Exécution : node tests/test_phase2_features.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjl-phase2-'));
await esbuild.build({
  entryPoints: ['src/utils/blockRenameEngine.ts', 'src/utils/canvasSelection.ts'],
  outdir,
  bundle: true,
  format: 'esm',
  platform: 'node',
});
const imp = (f) => import(pathToFileURL(path.join(outdir, f)).href);
const ren = await imp('blockRenameEngine.js');
const sel = await imp('canvasSelection.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  console.log('=== Phase 2 · Block Rename Engine & Canvas Window/Crossing Selection ===');

  await test('Validation CAO stricte : caractères interdits, longueur, blocs système/anonymes/XREF', () => {
    for (const ch of ['<', '>', '/', '\\', '"', ':', ';', '?', '*', ',', '=', '`', '|']) {
      const issues = ren.validateNewBlockName(`PT${ch}01`);
      assert.ok(issues.some(i => i.code === 'ILLEGAL_CHARS'), `caractère interdit ${ch} détecté`);
    }
    assert.ok(ren.validateNewBlockName('').some(i => i.code === 'EMPTY'));
    assert.ok(ren.validateNewBlockName('   ').some(i => i.code === 'EMPTY'));
    assert.ok(ren.validateNewBlockName('*BAD').some(i => i.code === 'SYSTEM_BLOCK'));
    assert.ok(ren.validateNewBlockName('A'.repeat(256)).some(i => i.code === 'TOO_LONG'));
    assert.equal(ren.validateNewBlockName('PT_STD_01').length, 0);

    assert.equal(ren.isSystemOrAnonymousBlockName('*Model_Space').blocked, true);
    assert.equal(ren.isSystemOrAnonymousBlockName('*Paper_Space0').blocked, true);
    assert.equal(ren.isSystemOrAnonymousBlockName('*U42').blocked, true);
    assert.equal(ren.isSystemOrAnonymousBlockName('PLAN|PT-01').blocked, true);
    assert.equal(ren.isSystemOrAnonymousBlockName('PT-01', true).blocked, true);
    assert.equal(ren.isSystemOrAnonymousBlockName('PT-01', false).blocked, false);
  });

  await test('Détection de segments récurrents sur un lot de blocs', () => {
    const segs = ren.detectRecurringSegments(['OLD_PT-01', 'OLD_PT-02', 'OLD_V2_PT-03', 'AR_DOOR']);
    assert.ok(segs.some(s => s.segment.includes('OLD') && s.count >= 3));
    assert.ok(segs.some(s => s.segment.includes('PT') && s.count >= 3));
  });

  await test('Extraction + transformation ciblée (pattern, slice, separator) sans altérer le reste du nom', () => {
    const p = ren.applyExtractionTransform('ARC_PT-01_V1', {
      mode: 'pattern',
      pattern: 'PT-01',
      caseSensitive: false,
      sliceStart: 0,
      sliceLength: 3,
      separator: '_',
      segmentIndex: 0,
      prefix: '[',
      suffix: ']',
    });
    assert.equal(p.matched, 'PT-01');
    assert.equal(p.result, 'ARC_[PT-01]_V1');

    const sl = ren.applyExtractionTransform('ABCDEF', {
      mode: 'slice',
      pattern: '',
      caseSensitive: false,
      sliceStart: 2,
      sliceLength: 2,
      separator: '_',
      segmentIndex: 0,
      prefix: 'X_',
      suffix: '_Y',
    });
    assert.equal(sl.matched, 'CD');
    assert.equal(sl.result, 'ABX_CD_YEF');

    const sp = ren.applyExtractionTransform('LOT1-POTEAU-RDC', {
      mode: 'separator',
      pattern: '',
      caseSensitive: false,
      sliceStart: 0,
      sliceLength: 3,
      separator: '-',
      segmentIndex: 1,
      prefix: 'STR_',
      suffix: '_2026',
    });
    assert.equal(sp.matched, 'POTEAU');
    assert.equal(sp.result, 'LOT1-STR_POTEAU_2026-RDC');
  });

  await test('Chaînage déterministe : Extraction -> Global -> Remplacements -> Normalisation', () => {
    const cfg = ren.cloneRenameConfig(ren.DEFAULT_BATCH_RENAME_CONFIG);
    cfg.extract = {
      ...cfg.extract,
      mode: 'separator',
      separator: '-',
      segmentIndex: 0,
      prefix: '',
      suffix: '_NEW',
    };
    cfg.globalPrefix = 'PRJ_';
    cfg.replacements = [
      { id: 'r1', find: 'old', replace: 'std', caseSensitive: false, enabled: true },
      { id: 'r2', find: ' ', replace: '_', caseSensitive: false, enabled: true },
    ];
    cfg.normalize = {
      trim: true,
      collapseSeparators: true,
      replaceSpacesWith: '_',
      caseMode: 'upper',
      stripIllegal: true,
    };
    const out = ren.transformBlockName('old-poteau A', cfg);
    assert.equal(out.extractedMatch, 'old');
    assert.equal(out.candidate, 'PRJ_STD_NEW-POTEAU_A');
  });

  await test('Live Preview : collisions existantes, doublons internes et numérotation incrémentale', () => {
    const blocks = [
      { name: 'PT-01', isXref: false },
      { name: 'PT-02', isXref: false },
      { name: 'STD', isXref: false },
      { name: '*Model_Space', isXref: false },
    ];

    // Doublon interne (les deux deviennent "STD") + collision avec bloc existant "STD"
    const cfgDup = ren.cloneRenameConfig(ren.DEFAULT_BATCH_RENAME_CONFIG);
    const previewDup = ren.buildBatchRenamePreview(blocks, ['PT-01', 'PT-02', '*Model_Space'], cfgDup, {
      'PT-01': 'STD',
      'PT-02': 'STD',
    });
    assert.equal(previewDup.blockedCount, 1);
    assert.equal(previewDup.canApply, false);
    assert.ok(previewDup.collisionCount >= 2);

    // Numérotation automatique sur collision résout proprement sans toucher aux noms libres
    cfgDup.numbering = { mode: 'onCollision', start: 1, step: 1, pad: 2, separator: '_' };
    const previewResolved = ren.buildBatchRenamePreview(blocks, ['PT-01', 'PT-02'], cfgDup, {
      'PT-01': 'STD',
      'PT-02': 'STD',
    });
    assert.equal(previewResolved.canApply, true);
    assert.equal(previewResolved.errorCount, 0);
    assert.deepEqual(previewResolved.items.map(i => i.newName), ['STD_01', 'STD_02']);

    // Numérotation globale 'all'
    cfgDup.numbering = { mode: 'all', start: 10, step: 5, pad: 3, separator: '-' };
    const previewAll = ren.buildBatchRenamePreview(blocks, ['PT-01', 'PT-02'], cfgDup, {
      'PT-01': 'POTEAU',
      'PT-02': 'POTEAU',
    });
    assert.deepEqual(previewAll.items.map(i => i.newName), ['POTEAU-010', 'POTEAU-015']);
  });

  await test('Presets et journal de traçabilité (persistance mémoire)', () => {
    const store = {};
    const fake = {
      getItem: k => store[k] ?? null,
      setItem: (k, v) => { store[k] = v; },
      removeItem: k => { delete store[k]; },
    };
    const presets = ren.loadRenamePresets(fake);
    assert.ok(presets.length >= 3);
    const custom = [
      ...presets,
      { id: 'p_custom', name: 'Mon Preset', description: 'test', config: ren.DEFAULT_BATCH_RENAME_CONFIG, createdAt: '2026-01-01T00:00:00Z' },
    ];
    ren.saveCustomRenamePresets(custom, fake);
    const reloaded = ren.loadRenamePresets(fake);
    assert.ok(reloaded.some(p => p.id === 'p_custom'));

    let hist = ren.loadRenameHistory(fake);
    assert.equal(hist.length, 0);
    hist = ren.appendRenameHistory(hist, { mode: 'demo', total: 2, committed: true, pairs: [{ oldName: 'A', newName: 'B' }], note: 'test' }, fake);
    assert.equal(ren.loadRenameHistory(fake).length, 1);
    hist = ren.clearRenameHistory(fake);
    assert.deepEqual(ren.loadRenameHistory(fake), []);
  });

  await test('Canvas Box Selection : Window (G->D strict) vs Crossing (D->G touché) + Shift merge', () => {
    assert.equal(sel.getMarqueeMode(100, 300), 'window');
    assert.equal(sel.getMarqueeMode(100, 100), 'window');
    assert.equal(sel.getMarqueeMode(300, 100), 'crossing');

    const nodes = [
      { id: 'inside', x: 120, y: 120 },
      { id: 'partial', x: 250, y: 120 },
      { id: 'outside', x: 600, y: 600 },
    ];
    const NODE_W = 236;
    const getH = () => 100;

    // Boîte de (100,100) à (380,260) : x in [100..380], y in [100..260]
    // 'inside' occupe x=[120..356], y=[120..220] -> entièrement inclus
    // 'partial' occupe x=[250..486], y=[120..220] -> dépasse à droite (486 > 380)
    const rectWindow = sel.normalizeBoxRect({ x: 100, y: 100 }, { x: 380, y: 260 });
    assert.deepEqual(sel.computeBoxSelectedNodeIds(nodes, rectWindow, 'window', NODE_W, getH), ['inside']);

    const rectCrossing = sel.normalizeBoxRect({ x: 380, y: 260 }, { x: 100, y: 100 });
    assert.deepEqual(sel.computeBoxSelectedNodeIds(nodes, rectCrossing, 'crossing', NODE_W, getH), ['inside', 'partial']);

    // Fusion additive (Shift) sans doublons
    assert.deepEqual(sel.mergeBoxSelectionIds(['outside'], ['inside', 'outside'], true), ['outside', 'inside']);
    assert.deepEqual(sel.mergeBoxSelectionIds(['outside'], ['inside'], false), ['inside']);
  });

  console.log(`\nTOUS LES TESTS PHASE 2 PASSENT : ${passed}/${passed}`);
} finally {
  fs.rmSync(outdir, { recursive: true, force: true });
}
