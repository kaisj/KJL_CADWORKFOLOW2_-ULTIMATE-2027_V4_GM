/**
 * Suite de tests automatisés « Renumérotation & Étiquetage des Axes » (Grid Tagging & Renumbering) :
 * - Séquences V/H (numérique, zéro-paddée, alphabétique), préfixe/suffixe/départ, dépassement > Z (4 modes)
 * - Exclusions de lettres ambiguës I/O/Q à tous les niveaux, prévisualisation dynamique 3 premiers / 3 derniers
 * - Filtrage strict par calque, confirmation « tous les calques », types LINE/POLYLINE, orientation/tolérance
 * - Tri bâtiment V/H, extrémités, offset, rotation alignée/horizontale
 * - Détection des blocs existants (update / ignore / replace), doublons et quasi-superposition, overrides
 * - Tableau récapitulatif, rapport JSON, export CSV, persistance localStorage assainie
 * - Exécution démo Dry-Run et écriture transactionnelle simulée (moteur)
 * - Vérifications statiques UI, template, bridge TypeScript et plugin C#
 * Exécution : node tests/test_grid_axes.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjl-grid-axes-'));
await esbuild.build({
  entryPoints: [
    'src/utils/gridAxes.ts',
    'src/engine.ts',
    'src/catalog.ts',
  ],
  outdir,
  bundle: true,
  format: 'esm',
  platform: 'node',
});

const imp = (f) => import(pathToFileURL(path.join(outdir, f)).href);
const grid = await imp('utils/gridAxes.js');
const engine = await imp('engine.js');
const cat = await imp('catalog.js');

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

const line = (handle, layer, x1, y1, x2, y2) => ({
  handle, type: 'LINE', layer, x: x1, y: y1, z: 0,
  length: Math.hypot(x2 - x1, y2 - y1), area: 0, color: '#fff', lt: 'Continuous', rot: 0,
  start: { x: x1, y: y1, z: 0 }, end: { x: x2, y: y2, z: 0 },
});

const scheme = (over) => ({ ...grid.DEFAULT_HORIZONTAL_SCHEME, ...over });

try {
  console.log('=== Grid Tagging & Renumbering · Axes, séquences, Dry-Run & transaction ===');

  await test('Configuration par défaut et assainissement des bornes', () => {
    const cfg = grid.sanitizeGridAxesConfig({
      blockName: '   ',
      attributeTag: ' axe_label ',
      toleranceDeg: 999,
      offset: -50,
      blockScale: 0,
      types: 'inconnu',
      horizontalSort: 'zzz',
      vertical: { mode: 'alpha', start: -10, padding: 99, excludedLetters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' },
    });
    assert.equal(cfg.blockName, 'KJL_TAG_AXE');
    assert.equal(cfg.attributeTag, 'AXE_LABEL');
    assert.equal(cfg.toleranceDeg, 45);
    assert.equal(cfg.offset, 0);
    assert.equal(cfg.blockScale, 0.001);
    assert.equal(cfg.types, 'line+poly');
    assert.equal(cfg.horizontalSort, 'bottom-up');
    assert.equal(cfg.vertical.start, 0);
    assert.equal(cfg.vertical.padding, 8);
    assert.equal(cfg.vertical.excludedLetters, '');
  });

  await test('Séquences numériques, zéro-paddées et alphabétiques avec préfixe/suffixe/départ', () => {
    assert.deepEqual(grid.generateGridLabels(scheme({ mode: 'numeric', start: 4 }), 4), ['4', '5', '6', '7']);
    assert.deepEqual(grid.generateGridLabels(scheme({ mode: 'numeric', prefix: 'V-', suffix: '-B', start: 8 }), 2), ['V-8-B', 'V-9-B']);
    assert.deepEqual(grid.generateGridLabels(scheme({ mode: 'numeric-pad', padding: 3, start: 9 }), 3), ['009', '010', '011']);
    assert.deepEqual(grid.generateGridLabels(scheme({ mode: 'alpha', excludedLetters: '' }), 4), ['A', 'B', 'C', 'D']);
    assert.deepEqual(grid.generateGridLabels(scheme({ mode: 'alpha', start: 3, prefix: 'H' }), 2), ['HC', 'HD']);
  });

  await test('Dépassement > Z : tableur, répétition, alphanumérique suffixe et préfixe', () => {
    const alpha = (over) => scheme({ mode: 'alpha', excludedLetters: '', ...over });
    assert.deepEqual(grid.generateGridLabels(alpha({ alphaOverflow: 'spreadsheet' }), 30).slice(24, 30), ['Y', 'Z', 'AA', 'AB', 'AC', 'AD']);
    assert.deepEqual(grid.generateGridLabels(alpha({ alphaOverflow: 'repeat' }), 30).slice(24, 30), ['Y', 'Z', 'AA', 'BB', 'CC', 'DD']);
    assert.deepEqual(grid.generateGridLabels(alpha({ alphaOverflow: 'indexed-suffix' }), 30).slice(24, 30), ['Y', 'Z', '1A', '1B', '1C', '1D']);
    assert.deepEqual(grid.generateGridLabels(alpha({ alphaOverflow: 'indexed-prefix' }), 30).slice(24, 30), ['Y', 'Z', 'A1', 'B1', 'C1', 'D1']);

    // Multi-niveaux tableur
    const sheet = grid.generateGridLabels(alpha({ alphaOverflow: 'spreadsheet' }), 703);
    assert.equal(sheet[25], 'Z');
    assert.equal(sheet[26], 'AA');
    assert.equal(sheet[26 + 25], 'AZ');
    assert.equal(sheet[26 + 26], 'BA');
    assert.equal(sheet[701], 'ZZ');
    assert.equal(sheet[702], 'AAA');
    assert.equal(grid.formatGridAxisLabel(alpha({ alphaOverflow: 'repeat' }), 26 * 2 + 2), 'CCC');
    assert.equal(grid.formatGridAxisLabel(alpha({ alphaOverflow: 'indexed-suffix' }), 52), '2A');
    assert.equal(grid.formatGridAxisLabel(alpha({ alphaOverflow: 'indexed-prefix' }), 52 + 2), 'C2');
  });

  await test('Lettres exclues I/O/Q respectées à tous les niveaux et tous les modes > Z', () => {
    const modes = ['spreadsheet', 'repeat', 'indexed-suffix', 'indexed-prefix'];
    for (const alphaOverflow of modes) {
      const labels = grid.generateGridLabels(scheme({ mode: 'alpha', alphaOverflow, excludedLetters: 'I, O, Q' }), 140);
      for (const label of labels) {
        assert.ok(!/[IOQ]/.test(label), `lettre exclue trouvée dans « ${label} » (${alphaOverflow})`);
      }
      assert.equal(labels[0], 'A');
      assert.equal(labels[7], 'H');
      assert.equal(labels[8], 'J', 'I doit être sauté');
      assert.equal(labels[13], 'P', 'O doit être sauté');
      assert.equal(labels[21], 'Y');
      assert.equal(labels[22], 'Z');
    }
    assert.deepEqual(
      grid.generateGridLabels(scheme({ mode: 'alpha', alphaOverflow: 'spreadsheet', excludedLetters: 'I, O, Q' }), 26).slice(21, 26),
      ['Y', 'Z', 'AA', 'AB', 'AC'],
    );
    assert.equal(grid.formatGridAxisLabel(scheme({ mode: 'alpha', alphaOverflow: 'repeat', excludedLetters: 'I, O, Q' }), 23), 'AA');
    assert.equal(grid.formatGridAxisLabel(scheme({ mode: 'alpha', alphaOverflow: 'indexed-suffix', excludedLetters: 'I, O, Q' }), 23), '1A');
    assert.equal(grid.formatGridAxisLabel(scheme({ mode: 'alpha', alphaOverflow: 'indexed-prefix', excludedLetters: 'I, O, Q' }), 23), 'A1');
    assert.deepEqual(grid.normalizeExcludedLetters('q, i o i 1'), ['I', 'O', 'Q']);
  });

  await test('Prévisualisation dynamique : 3 premiers et 3 derniers libellés', () => {
    const sheet = grid.previewGridLabels(scheme({ mode: 'alpha', excludedLetters: '', alphaOverflow: 'spreadsheet' }), 29);
    assert.deepEqual(sheet.first, ['A', 'B', 'C']);
    assert.deepEqual(sheet.last, ['AA', 'AB', 'AC']);
    assert.equal(sheet.overflowed, true);

    const idx = grid.previewGridLabels(scheme({ mode: 'alpha', excludedLetters: '', alphaOverflow: 'indexed-suffix' }), 29);
    assert.deepEqual(idx.first, ['A', 'B', 'C']);
    assert.deepEqual(idx.last, ['1A', '1B', '1C']);

    const pref = grid.previewGridLabels(scheme({ mode: 'alpha', excludedLetters: '', alphaOverflow: 'indexed-prefix' }), 29);
    assert.deepEqual(pref.last, ['A1', 'B1', 'C1']);

    const excluded = grid.previewGridLabels(scheme({ mode: 'alpha', excludedLetters: 'I, O, Q' }), 29);
    assert.deepEqual(excluded.first, ['A', 'B', 'C']);
    assert.equal(excluded.overflowed, true);
    for (const l of [...excluded.first, ...excluded.last]) assert.ok(!/[IOQ]/.test(l));

    const num = grid.previewGridLabels(scheme({ mode: 'numeric', prefix: 'V', start: 5 }), 4);
    assert.deepEqual(num.first, ['V5', 'V6', 'V7']);
    assert.deepEqual(num.last, ['V6', 'V7', 'V8']);
    assert.equal(num.overflowed, false);
    assert.equal(grid.previewGridLabels(scheme({ mode: 'alpha', excludedLetters: 'I, O, Q' }), 10).overflowed, false);
  });

  await test('Détection des calques et filtrage strict (types, texte ignoré, tous calques confirmé)', () => {
    const ents = [
      line('V1', 'AXES', 0, 0, 0, 100),
      { ...line('V2', 'GRID', 10, 0, 10, 100), type: 'LWPOLYLINE', points: [{ x: 10, y: 0 }, { x: 10, y: 100 }] },
      line('V3', 'AXE POTEAU', 20, 0, 20, 100),
      line('V4', 'MUR', 30, 0, 30, 100),
      { handle: 'T1', type: 'TEXT', layer: 'AXES', text: 'AXE', x: 0, y: 0, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
      { handle: 'B1', type: 'INSERT', layer: 'AXES', block: 'KJL_TAG_AXE', x: 0, y: 0, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
      { handle: 'H1', type: 'HATCH', layer: 'AXES', x: 0, y: 0, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
    ];
    assert.deepEqual(grid.detectAxisLayers(ents), ['AXE POTEAU', 'AXES', 'GRID', 'MUR']);
    assert.deepEqual(grid.detectAxisLayers(ents, 'poly'), ['GRID']);
    assert.equal(grid.matchesLayerFilter('AXES-POTEAUX', 'AXES-POTEAUX'), true);
    assert.equal(grid.matchesLayerFilter('AXES-POTEAUX', 'AXES'), false, 'filtrage strict exact par défaut');
    assert.equal(grid.matchesLayerFilter('AXE POTEAU', 'AXE POTEAU'), true);

    const strict = grid.buildGridAxesPlan(ents, [], {
      layerFilter: 'AXES, GRID', blockName: 'KJL_TAG_AXE', attributeTag: 'AXE_LABEL',
      endpoints: { left: false, right: false, top: false, bottom: true, start: false, end: false },
    });
    assert.deepEqual(strict.axes.map(a => a.handle).sort(), ['V1', 'V2']);
    assert.equal(strict.summary.ignoredEntities, 5);
    assert.equal(strict.usedAllLayers, false);

    const unconfirmed = grid.buildGridAxesPlan(ents, [], {
      layerFilter: 'AXES', includeAllLayers: true, confirmAllLayers: false,
      endpoints: { left: false, right: false, top: false, bottom: true, start: false, end: false },
    });
    assert.deepEqual(unconfirmed.axes.map(a => a.handle), ['V1']);
    assert.ok(unconfirmed.warnings.some(w => w.startsWith('CONFIRMATION_TOUS_CALQUES_REQUISE')));

    const confirmed = grid.buildGridAxesPlan(ents, [], {
      includeAllLayers: true, confirmAllLayers: true, autoCreateLayer: false,
      endpoints: { left: false, right: false, top: false, bottom: true, start: false, end: false },
    });
    assert.equal(confirmed.usedAllLayers, true);
    assert.deepEqual(confirmed.axes.map(a => a.handle).sort(), ['V1', 'V2', 'V3', 'V4']);
    assert.ok(confirmed.warnings.some(w => w.startsWith('TOUS_CALQUES')));
  });

  await test('Orientation Verticale/Horizontale/Inclinée et tolérance angulaire', () => {
    assert.equal(grid.classifyOrientation(90, 2, false), 'V');
    assert.equal(grid.classifyOrientation(-90, 2, false), 'V');
    assert.equal(grid.classifyOrientation(0, 2, false), 'H');
    assert.equal(grid.classifyOrientation(180, 2, false), 'H');
    assert.equal(grid.classifyOrientation(88, 2, false), 'V');
    assert.equal(grid.classifyOrientation(2, 3, false), 'H');
    assert.equal(grid.classifyOrientation(10, 3, false), null);
    assert.equal(grid.classifyOrientation(10, 3, true), 'I');

    const ents = [
      line('V1', 'AXES', 20, 0, 20, 100),
      line('V2', 'AXES', 0, 0, 0, 100),
      line('V3', 'AXES', 10, 0, 10, 100),
      line('H1', 'AXES', 0, 30, 100, 30),
      line('H2', 'AXES', 0, 10, 100, 10),
      line('OB1', 'AXES', 0, 0, 100, 20),
    ];
    const base = {
      layerFilter: 'AXES', toleranceDeg: 2, includeInclined: false,
      endpoints: { left: true, right: false, top: false, bottom: true, start: true, end: false },
    };
    const plan = grid.buildGridAxesPlan(ents, [], { ...base, horizontalSort: 'bottom-up' });
    assert.deepEqual(plan.axes.map(a => `${a.handle}:${a.orientation}:${a.label}`), [
      'V2:V:1', 'V3:V:2', 'V1:V:3',
      'H2:H:A', 'H1:H:B',
    ], 'V triés X croissant, H triés bas→haut, oblique ignoré');
    const topDown = grid.buildGridAxesPlan(ents, [], { ...base, horizontalSort: 'top-down' });
    assert.deepEqual(topDown.axes.filter(a => a.orientation === 'H').map(a => `${a.handle}:${a.label}`), ['H1:A', 'H2:B']);

    const inclined = grid.buildGridAxesPlan(ents, [], { ...base, includeInclined: true });
    const ob = inclined.axes.find(a => a.handle === 'OB1');
    assert.equal(ob.orientation, 'I');
    assert.equal(ob.orientationLabel, 'Inclinée');
    assert.equal(ob.label, 'A', 'les inclinés suivent le schéma horizontal');
  });

  await test('Extrémités, offset, rotation alignée/horizontale et plan de blocs', () => {
    const ents = [
      line('V', 'AXES', 10, 0, 10, 100),
      line('H', 'AXES', 0, 20, 100, 20),
    ];
    const plan = grid.buildGridAxesPlan(ents, [], {
      layerFilter: 'AXES', offset: 5, blockScale: 2, blockOrientation: 'aligned',
      endpoints: { left: true, right: true, top: true, bottom: true, start: false, end: false },
    });
    const v = plan.axes.find(a => a.handle === 'V');
    assert.deepEqual(v.endpoints.map(e => [e.kind, e.x, e.y, e.rotation, e.action]), [
      ['bottom', 10, -5, 90, 'INSERT'],
      ['top', 10, 105, 90, 'INSERT'],
    ]);
    const h = plan.axes.find(a => a.handle === 'H');
    assert.deepEqual(h.endpoints.map(e => [e.kind, e.x, e.y, e.rotation]), [
      ['left', -5, 20, 0],
      ['right', 105, 20, 0],
    ]);
    const fixed = grid.buildGridAxesPlan([ents[0]], [], {
      layerFilter: 'AXES', offset: 0, blockOrientation: 'horizontal',
      endpoints: { left: false, right: false, top: true, bottom: false, start: false, end: false },
    });
    assert.equal(fixed.axes[0].endpoints[0].rotation, 0);
    assert.equal(plan.items.length, 4);
    assert.ok(plan.items.every(it => it.scale === 2 && it.axisLabel && it.layer === 'AXES'));

    const diag = line('D', 'AXES', 0, 0, 10, 10);
    const diagPlan = grid.buildGridAxesPlan([diag], [], {
      layerFilter: 'AXES', offset: 5, includeInclined: true,
      endpoints: { left: false, right: false, top: false, bottom: false, start: true, end: true },
    });
    assert.equal(diagPlan.axes[0].angleDeg, 45);
    assert.deepEqual(diagPlan.axes[0].endpoints.map(e => [e.kind, e.x, e.y, e.rotation]), [
      ['start', -3.536, -3.536, 45],
      ['end', 13.536, 13.536, 45],
    ]);
  });

  await test('Blocs existants aux extrémités : mise à jour, ignorer, remplacer, alerte multi-blocs', () => {
    const axis = line('V1', 'AXES', 0, 0, 0, 100);
    const existing = [
      { handle: 'EX1', type: 'INSERT', layer: 'AXES', block: 'KJL_TAG_AXE', x: 0.5, y: 0.5, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0, attrs: { AXE_LABEL: '11' } },
      { handle: 'OTHER', type: 'INSERT', layer: 'AXES', block: 'AUTRE_BLOC', x: 0, y: 0, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0, attrs: { AXE_LABEL: 'X' } },
    ];
    const base = {
      layerFilter: 'AXES', offset: 0, detectRadius: 5,
      endpoints: { left: false, right: false, top: false, bottom: true, start: false, end: false },
    };
    const upd = grid.buildGridAxesPlan([axis], existing, { ...base, existingAction: 'update' });
    const epUpd = upd.axes[0].endpoints[0];
    assert.equal(epUpd.action, 'UPDATE');
    assert.equal(epUpd.existingHandle, 'EX1');
    assert.equal(epUpd.oldTag, '11');
    assert.equal(upd.summary.tagsToUpdate, 1);
    assert.equal(upd.items.length, 1);
    assert.equal(upd.items[0].handle, 'EX1');
    assert.equal(upd.table.rows[0]['Ancien Tag'], '11');
    assert.equal(upd.table.rows[0]['Nouveau Tag'], '1');

    const ign = grid.buildGridAxesPlan([axis], existing, { ...base, existingAction: 'ignore' });
    assert.equal(ign.axes[0].endpoints[0].action, 'IGNORE');
    assert.equal(ign.axes[0].endpoints[0].reason, 'EXISTANT_IGNORE');
    assert.equal(ign.items.length, 0);
    assert.equal(ign.summary.tagsIgnored, 1);

    const rep = grid.buildGridAxesPlan([axis], existing, { ...base, existingAction: 'replace' });
    assert.equal(rep.axes[0].endpoints[0].action, 'REPLACE');
    assert.equal(rep.summary.tagsToReplace, 1);

    const multi = grid.buildGridAxesPlan([axis], [
      existing[0],
      { ...existing[0], handle: 'EX2', x: 0, y: 2, attrs: { AXE_LABEL: '22' } },
    ], { ...base, existingAction: 'update' });
    assert.ok(multi.axes[0].alerts.includes('BLOCS_MULTIPLES'));
    assert.equal(multi.axes[0].endpoints[0].existingHandle, 'EX1', 'le plus proche est retenu');
  });

  await test('Overrides (réordonner, exclure, libellé manuel), doublons et quasi-superposition', () => {
    const ents = [
      line('H1', 'AXES', 0, 10, 100, 10),
      line('H2', 'AXES', 0, 20, 100, 20),
      line('H3', 'AXES', 0, 30, 100, 30),
    ];
    const ep = { left: true, right: false, top: false, bottom: false, start: false, end: false };
    const reordered = grid.buildGridAxesPlan(ents, [], {
      layerFilter: 'AXES', endpoints: ep,
      overridesJson: grid.serializeGridOverrides({ exclude: ['H2'], order: ['H3', 'H1'], labels: { H1: '11' } }),
    });
    const rows = Object.fromEntries(reordered.axes.map(a => [a.handle, a]));
    assert.equal(rows.H2.excluded, true);
    assert.equal(rows.H2.label, '');
    assert.equal(rows.H2.newTag, '—');
    assert.equal(rows.H2.action, 'EXCLU');
    assert.ok(rows.H2.alerts.includes('AXE_EXCLU'));
    assert.equal(rows.H3.label, 'A', 'H3 réordonné en premier');
    assert.equal(rows.H1.label, '11', 'libellé manuel conservé');
    assert.equal(rows.H1.alerts.includes('DOUBLON_LABEL'), false);
    assert.ok(!reordered.items.some(it => it.axisHandle === 'H2'));
    assert.equal(reordered.summary.excludedAxes, 1);

    const dup = grid.buildGridAxesPlan([ents[0], ents[1]], [], {
      layerFilter: 'AXES', endpoints: ep,
      overridesJson: grid.serializeGridOverrides({ exclude: [], order: [], labels: { H1: 'X1', H2: 'X1' } }),
    });
    assert.ok(dup.axes.every(r => r.alerts.includes('DOUBLON_LABEL')));
    assert.ok(dup.summary.alerts >= 2);

    const near = grid.buildGridAxesPlan([
      line('V1', 'AXES', 0, 0, 0, 100),
      line('V2', 'AXES', 0.5, 0, 0.5, 100),
    ], [], { layerFilter: 'AXES', overlapTolerance: 1, endpoints: ep });
    assert.ok(near.axes.every(r => r.alerts.includes('QUASI_SUPERPOSE')));
    const far = grid.buildGridAxesPlan([
      line('V1', 'AXES', 0, 0, 0, 100),
      line('V2', 'AXES', 0.5, 0, 0.5, 100),
    ], [], { layerFilter: 'AXES', overlapTolerance: 0, endpoints: ep });
    assert.ok(far.axes.every(r => !r.alerts.includes('QUASI_SUPERPOSE')));
  });

  await test('Tableau récapitulatif, rapport JSON et export CSV échappé', () => {
    const plan = grid.buildGridAxesPlan([line('V1', 'AXES', 0, 0, 0, 100)], [], {
      layerFilter: 'AXES',
      endpoints: { left: false, right: false, top: false, bottom: true, start: false, end: false },
    }, { documentName: 'PLAN-RDC.dwg', generatedAt: '2026-12-22T10:00:00.000Z' });
    assert.equal(plan.table.__type, 'DataTable');
    assert.equal(plan.table.rows.length, 1);
    const row = plan.table.rows[0];
    for (const key of ['Handle', 'Calque', 'Orientation', 'Coordonnée de tri', 'Ancien Tag', 'Nouveau Tag', 'Action', 'Statut / Alerte']) {
      assert.ok(key in row, `colonne manquante ${key}`);
    }
    assert.equal(row.Handle, 'V1');
    assert.equal(row.Orientation, 'Verticale');
    const parsed = JSON.parse(grid.serializeGridAxesReportJson(plan));
    assert.equal(parsed.document, 'PLAN-RDC.dwg');
    assert.equal(parsed.blockName, 'KJL_TAG_AXE');
    assert.equal(parsed.attributeTag, 'AXE_LABEL');
    assert.equal(parsed.axes.length, 1);
    assert.equal(parsed.axes[0].label, '1');
    assert.equal(parsed.generatedAt, '2026-12-22T10:00:00.000Z');

    const csv = grid.serializeGridAxesCsv([
      { Handle: 'H1', 'Calque': 'AXES;"ZONE"', 'Orientation': 'Verticale', 'Coordonnée de tri': 12.5, 'Ancien Tag': '—', 'Nouveau Tag': '1', Action: 'À insérer', 'Statut / Alerte': 'ok\nligne2', alerts: ['DOUBLON_LABEL', 'QUASI_SUPERPOSE'] },
    ]);
    assert.ok(csv.startsWith('Handle;Calque;Orientation;CoordonneeTri;AncienTag;NouveauTag;Action;Statut;Alertes'));
    assert.ok(csv.includes('"AXES;""ZONE"""'));
    assert.ok(csv.includes('"ok\nligne2"'));
    assert.ok(csv.includes('DOUBLON_LABEL, QUASI_SUPERPOSE'));
  });

  await test('Persistance profil localStorage : assainissement clés dangereuses et rejet proto', () => {
    const storage = createMemStorage();
    assert.deepEqual(grid.loadGridAxesProfile(storage).blockName, 'KJL_TAG_AXE');
    storage.setItem(grid.GRID_AXES_PROFILE_KEY, '{invalide');
    assert.equal(grid.loadGridAxesProfile(storage).attributeTag, 'AXE_LABEL');

    grid.saveGridAxesProfile({
      blockName: 'KJL_TAG_AXE', attributeTag: 'axe_label', offset: 25,
      blocked: 123,
      overridesJson: '{"exclude":["__proto__","H1","constructor"],"order":["prototype","H2"],"labels":{"__proto__":"X","constructor":"Y","H1":"11"}}',
    }, storage);
    assert.equal(({}).polluted, undefined);
    const raw = storage.getItem(grid.GRID_AXES_PROFILE_KEY);
    assert.ok(!raw.includes('__proto__') && !raw.includes('constructor') && !raw.includes('prototype'));
    const loaded = grid.loadGridAxesProfile(storage);
    assert.equal(loaded.offset, 25);
    assert.equal(loaded.attributeTag, 'AXE_LABEL');
    const ov = grid.parseGridOverrides(loaded.overridesJson);
    assert.deepEqual(ov.exclude, ['H1']);
    assert.deepEqual(ov.order, ['H2']);
    assert.deepEqual(ov.labels, { H1: '11' });

    const polluted = createMemStorage();
    polluted.setItem(grid.GRID_AXES_PROFILE_KEY, '{"layerFilter":"AXES","vertical":{"mode":"numeric","excludedLetters":"I, O, Q"},"overridesJson":"{\\"exclude\\":[\\"__proto__\\",\\"H1\\"],\\"order\\":[\\"constructor\\"],\\"labels\\":{\\"prototype\\":\\"X\\",\\"H1\\":\\"11\\"}}"}');
    const p = grid.loadGridAxesProfile(polluted);
    const pov = grid.parseGridOverrides(p.overridesJson);
    assert.deepEqual(pov.exclude, ['H1']);
    assert.deepEqual(pov.order, []);
    assert.deepEqual(pov.labels, { H1: '11' });
    assert.equal(Object.prototype.hasOwnProperty.call(pov.labels, '__proto__'), false);
  });

  await test('Aller-retour config typée ↔ paramètres catalogue (libellés français)', () => {
    const cfg = grid.sanitizeGridAxesConfig({
      layerFilter: 'AXES', blockName: 'KJL_TAG_AXE', attributeTag: 'AXE_LABEL',
      types: 'poly', horizontalSort: 'top-down', blockOrientation: 'horizontal',
      existingAction: 'replace', toleranceDeg: 3, includeInclined: true, offset: 12,
      endpoints: { left: false, right: true, top: true, bottom: false, start: true, end: false },
      vertical: { mode: 'alpha', prefix: 'V-', suffix: '-A', start: 2, alphaOverflow: 'indexed-suffix', excludedLetters: 'O, I' },
      horizontal: { mode: 'numeric-pad', prefix: 'H', suffix: '', start: 5, padding: 3, alphaOverflow: 'repeat', excludedLetters: 'Q' },
      labelLayer: 'AXES-TAGS', autoCreateLayer: false,
    });
    const params = grid.gridParamsFromConfig(cfg);
    assert.equal(params.verticalOverflow, 'Alphanumérique indexé (…, Z, 1A, 1B…)');
    assert.equal(params.horizontalMode, 'Numérique zéro-paddé (01, 02…)');
    assert.equal(params.existingAction, 'Remplacer');
    assert.equal(params.blockOrientation, 'Horizontale fixe (0°)');
    const round = grid.gridConfigFromParams(params);
    assert.deepEqual({
      types: round.types, horizontalSort: round.horizontalSort, blockOrientation: round.blockOrientation,
      existingAction: round.existingAction, endpoints: round.endpoints, labelLayer: round.labelLayer,
      autoCreateLayer: round.autoCreateLayer, vertical: round.vertical, horizontal: round.horizontal,
    }, {
      types: cfg.types, horizontalSort: cfg.horizontalSort, blockOrientation: cfg.blockOrientation,
      existingAction: cfg.existingAction, endpoints: cfg.endpoints, labelLayer: cfg.labelLayer,
      autoCreateLayer: cfg.autoCreateLayer, vertical: cfg.vertical, horizontal: cfg.horizontal,
    });
  });

  await test('Application du résultat transactionnel : statuts et échecs partiels', () => {
    const plan = grid.buildGridAxesPlan([
      line('V1', 'AXES', 0, 0, 0, 100),
      line('V2', 'AXES', 20, 0, 20, 100),
    ], [], {
      layerFilter: 'AXES',
      endpoints: { left: false, right: false, top: true, bottom: true, start: false, end: false },
    });
    const details = plan.items.map((it, i) => ({
      action: it.action, axisHandle: it.axisHandle, endpoint: it.endpoint,
      handle: `TAG-${i + 1}`, label: it.axisLabel,
      status: i === 0 ? 'SKIP' : 'OK', reason: i === 0 ? 'CALQUE_VERROUILLE' : undefined,
    }));
    const applied = grid.applyGridTaggingResult(plan, details, { simulation: false, live: false });
    assert.equal(applied.hasWarning, true);
    assert.equal(applied.count, plan.items.length - 1);
    assert.ok(applied.status.includes('DÉMO'));
    assert.ok(applied.entities.some(e => e.attrs && e.attrs.AXE_LABEL === '1'));
    const failedRow = applied.report.axes.find(a => a.alerts.includes('CALQUE_VERROUILLE'));
    assert.ok(failedRow, 'échec remonté dans le rapport');
    assert.ok(failedRow.status.startsWith('Partiel'));

    const dry = grid.applyGridTaggingResult(plan, [], { simulation: true, live: false });
    assert.equal(dry.count, plan.items.length);
    assert.ok(dry.status.includes('DRY-RUN'));
    assert.ok(dry.entities.every(e => e.type === 'INSERT' && e.block === 'KJL_TAG_AXE' && e.attrs.AXE_LABEL));
  });

  await test('Moteur démo : Dry-Run sans écriture puis écriture des attributs AXE_LABEL', () => {
    const node = {
      id: 'gt1', defId: 'block.gridTagging', x: 0, y: 0,
      params: {
        ...grid.gridParamsFromConfig(grid.DEFAULT_GRID_AXES_CONFIG),
        'in:entities': { __type: 'CadEntityCollection', entities: cat.INITIAL_ENTITIES },
      },
      bricks: [], state: 'idle', outputs: {}, inputs: {},
    };
    const map = new Map([[node.id, node]]);
    const dry = engine.executeNode(node, [], map, { entities: cat.INITIAL_ENTITIES, simulation: true });
    assert.equal(dry.count, 5, '3 verticaux bas + 2 horizontaux gauche');
    assert.ok(String(dry.status).includes('DRY-RUN'));
    assert.equal(dry.table.rows.length, 5);
    assert.ok(dry.detectedLayers.includes('AXES-POTEAUX'), 'calque cible détecté parmi les suggestions');
    const labels = dry.entities.entities.map(e => e.attrs?.AXE_LABEL);
    assert.deepEqual(labels, ['1', '2', '3', 'A', 'B']);
    const v1 = dry.entities.entities.find(e => e.attrs?.AXE_LABEL === '1');
    assert.equal(v1.x, 150);
    assert.equal(v1.y, 40 - 18, 'offset de 18 vers le bas');
    assert.equal(v1.rot, 90);

    const write = engine.executeNode(node, [], map, { entities: cat.INITIAL_ENTITIES, simulation: false });
    assert.equal(write.count, 5);
    assert.ok(String(write.status).includes('DÉMO'));
    assert.ok(!String(write.status).includes('DRY-RUN'));
    assert.deepEqual(write.entities.entities.map(e => e.attrs?.AXE_LABEL), ['1', '2', '3', 'A', 'B']);
  });

  await test('Intégration statique : UI, template, bridge TypeScript et plugin C# transactionnel', () => {
    const read = (p) => fs.readFileSync(p, 'utf8');
    const panel = read('src/components/GridAxesPanel.tsx');
    assert.ok(panel.includes('export function GridAxesPanel'));
    for (const token of ['CadTargetCombobox', 'previewGridLabels', 'Dry-Run', 'serializeGridAxesReportJson', 'serializeGridAxesCsv', 'gridConfigFromParams', 'saveGridAxesProfile', '--kjl-bg-elevated', 'toggleCsvToken']) {
      assert.ok(panel.includes(token), `GridAxesPanel devrait contenir ${token}`);
    }

    const app = read('src/App.tsx');
    assert.ok(app.includes("import { GridAxesPanel } from './components/GridAxesPanel'"));
    assert.ok(app.includes("id: 'grid-axes-tagging'"));
    assert.ok(app.includes('Renumérotation & Étiquetage des Axes'));
    assert.ok(app.includes('function tplGridAxesTagging'));
    assert.ok(app.includes("sel.interactive"));
    assert.ok(app.includes('block.gridTagging'));
    assert.ok(app.includes('<GridAxesPanel'));

    const bridgeClient = read('src/bridge/bridgeClient.ts');
    assert.ok(bridgeClient.includes('/api/v1/blocks/grid-tagging'));
    assert.ok(bridgeClient.includes('blockGridTagging'));

    const engineSrc = read('src/engine.ts');
    assert.ok(engineSrc.includes("'/api/v1/blocks/grid-tagging'"));
    assert.ok(engineSrc.includes('applyGridTaggingResult'));

    const csharp = read('autocad_plugin/KJLAutomationStudioBridge/Services/CadBridgeService.cs');
    for (const token of [
      'public Dictionary<string, object> GridTagging(',
      'InsertTaggedBlock(', 'CreateTagAttribute(', 'FindAttributeDefinition(', 'FindAttributeReference(',
      'HasTruthyFlag(', 'CALQUE_VERROUILLE', 'HANDLE_INTROUVABLE', 'ACTION_IGNOREE',
      'tr.Abort();', 'SafeCommit(tr)', 'doc.LockDocument()',
      'Definition de bloc introuvable dans le DWG', "ne possede pas d'attribut",
      'Attribut «', 'attributeTag', 'AXE_LABEL',
    ]) {
      assert.ok(csharp.includes(token), `CadBridgeService.cs devrait contenir ${token}`);
    }
    assert.ok(csharp.includes('dto["attributes"] = attributes'));

    const contracts = read('autocad_plugin/KJLAutomationStudioBridge/Core/BridgeContracts.cs');
    assert.ok(contracts.includes('Dictionary<string, object> GridTagging(Dictionary<string, object> req)'));
    const server = read('autocad_plugin/KJLAutomationStudioBridge/Core/LoopbackHttpServer.cs');
    assert.ok(server.includes('POST /api/v1/blocks/grid-tagging'));
    assert.ok(server.includes('path == "/api/v1/blocks/grid-tagging"'));
  });

  await test('Non-régression : catalogue et templates existants intacts', () => {
    const node = cat.NODE_CATALOG.find(n => n.id === 'block.gridTagging');
    assert.ok(node, 'nœud block.gridTagging présent dans NODE_CATALOG');
    assert.equal(node.cat, 'block');
    assert.ok(node.variants.length >= 2, 'variantes prêtes à l’emploi');
    assert.ok(node.outs.some(o => o.name === 'table'));
    assert.ok(node.outs.some(o => o.name === 'report'));
    assert.ok(cat.NODE_CATALOG.some(n => n.id === 'block.renameSelected'));
    assert.ok(cat.NODE_CATALOG.some(n => n.id === 'geo.lineIntersections'));
    assert.ok(cat.NODE_CATALOG.some(n => n.id === 'block.replace'));
    assert.ok(cat.NODE_CATALOG.some(n => n.id === 'create.table'));
    assert.ok(cat.INITIAL_ENTITIES.some(e => e.layer === 'AXES-POTEAUX' && e.type === 'LINE'));
  });

  console.log(`\n✅ ${passed} tests Grid Axes réussis.`);
  fs.rmSync(outdir, { recursive: true, force: true });
} catch (err) {
  console.error('\n❌ Échec des tests Grid Axes :', err);
  fs.rmSync(outdir, { recursive: true, force: true });
  process.exit(1);
}
