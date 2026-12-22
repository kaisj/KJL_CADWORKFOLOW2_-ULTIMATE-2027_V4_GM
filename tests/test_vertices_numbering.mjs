/**
 * Suite de tests « Bloc aux sommets / intersections (lignes & polylignes) » :
 * - Extraction lignes + polylignes, arcs bulge, extrémités (tous / début+fin / début / fin)
 * - Modes sommets, intersections et mixte, filtre calque, tolérance, déduplication
 * - Tri configurable (haut↔bas, gauche↔droite) et numérotation automatique des attributs
 * - Aperçu Dry-run live, démo locale, attributs MARK + attributs vides du bloc
 * - Vérifications catalogue/template et implémentation C# des AttributeReference
 * Exécution : node tests/test_vertices_numbering.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjl-vertices-numbering-'));
await esbuild.build({
  entryPoints: ['src/engine.ts', 'src/catalog.ts', 'src/bridge/acadMatrix.ts', 'src/utils/blockOptions.ts'],
  outdir,
  bundle: true,
  format: 'esm',
  platform: 'node',
});

const imp = (f) => import(pathToFileURL(path.join(outdir, f)).href);
const engine = await imp('engine.js');
const cat = await imp('catalog.js');
const { DEFAULT_BRIDGE_SETTINGS } = await imp('bridge/acadMatrix.js');
const blockOpts = await imp('utils/blockOptions.js');
const { executeNode, executeNodeAsync } = engine;

const read = (p) => fs.readFileSync(p, 'utf8');
let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const mkNode = (id, defId, params = {}, bricks = []) => ({
  id, defId, x: 0, y: 0, params, bricks, state: 'idle', outputs: {}, inputs: {},
});
const line = (handle, layer, x1, y1, x2, y2) => ({
  handle, type: 'LINE', layer, x: x1, y: y1, z: 0,
  length: Math.hypot(x2 - x1, y2 - y1), area: 0, color: '#fff', lt: 'Continuous', rot: 0,
  start: { x: x1, y: y1, z: 0 }, end: { x: x2, y: y2, z: 0 },
});
const poly = (handle, layer, points, extra = {}) => ({
  handle, type: 'LWPOLYLINE', layer, x: points[0]?.x || 0, y: points[0]?.y || 0, z: 0,
  length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0,
  points: points.map(p => ({ x: p.x, y: p.y, z: p.z ?? 0, ...(p.bulge ? { bulge: p.bulge } : {}) })),
  ...extra,
});

const baseCtx = { entities: cat.INITIAL_ENTITIES, layers: cat.INITIAL_LAYERS, simulation: true };

function runVerts(entities, params = {}) {
  const src = mkNode('src', 'sel.interactive');
  src.outputs = { selection: { __type: 'SelectionSet', entities } };
  const verts = mkNode('verts', 'geo.polylineVertices', params);
  const res = executeNode(
    verts,
    [{ id: 'e1', from: 'src', fromPort: 'selection', to: 'verts', toPort: 'entities' }],
    new Map([['src', src], ['verts', verts]]),
    baseCtx,
  );
  return { ok: true, outputs: res };
}

function runBlocks(points, params = {}, details = null) {
  const src = mkNode('src', 'geo.lineIntersections');
  src.outputs = details ? { points, details } : { points };
  const blocks = mkNode('blocks', 'create.blocksAtPoints', {
    'in:block': 'PT-A1', 'in:layer': 'STRUCTURE', scale: 1, rotation: 0, ...params,
  });
  const edges = [{ id: 'e1', from: 'src', fromPort: 'points', to: 'blocks', toPort: 'points' }];
  if (details) edges.push({ id: 'e2', from: 'src', fromPort: 'details', to: 'blocks', toPort: 'details' });
  const res = executeNode(
    blocks,
    edges,
    new Map([['src', src], ['blocks', blocks]]),
    baseCtx,
  );
  return { ok: true, outputs: res };
}

try {
  console.log('=== Bloc aux sommets / intersections · lignes, arcs, tri & attributs ===');

  await test('Catalogue : paramètres et variantes de configuration présents', () => {
    const verts = cat.nodeDef('geo.polylineVertices');
    assert.deepEqual(verts.params.map(p => p.key), ['sourceTypes', 'pointMode', 'sideMode', 'layerFilter', 'tolerance']);
    assert.ok(verts.outs.some(o => o.name === 'lines'));
    assert.ok(verts.outs.some(o => o.name === 'intersections'));
    assert.ok(verts.variants.length >= 3);

    assert.ok(verts.outs.some(o => o.name === 'details'));
    const blocks = cat.nodeDef('create.blocksAtPoints');
    for (const key of ['sortOrder', 'attributeTag', 'numberPrefix', 'numberSuffix', 'numberStart', 'numberPadding', 'fillMissingAttrs', 'verticalLabelType', 'horizontalLabelType', 'orientationRotation']) {
      assert.ok(blocks.params.some(p => p.key === key), `paramètre ${key} présent`);
    }
    assert.ok(blocks.ins.some(p => p.name === 'details'));
    const sort = blocks.params.find(p => p.key === 'sortOrder');
    assert.ok(sort.options.includes('Haut → bas, gauche → droite'));
    assert.ok(sort.options.includes('Bas → haut, droite → gauche'));
    assert.ok(blocks.variants.some(v => v.id === 'numbered-mark'));
    assert.ok(blocks.variants.some(v => v.id === 'axes-labels'));
  });

  await test('Extraction lignes + polyligne en arc : sommets/extrémités et déduplication', () => {
    const arc = poly('ARC1', 'AXES', [{ x: 0, y: 0, bulge: 1 }, { x: 100, y: 0 }]);
    const axis = line('L1', 'AXES', 50, -100, 50, 100);
    const res = runVerts([arc, axis], {
      sourceTypes: 'Lignes + polylignes', pointMode: 'Sommets / extrémités', sideMode: 'Tous les sommets',
    });
    assert.equal(res.ok, true);
    assert.equal(res.outputs.lines, 1);
    assert.equal(res.outputs.polylines, 1);
    assert.equal(res.outputs.skipped, 0);
    assert.equal(res.outputs.count, 4);
    assert.deepEqual(res.outputs.points.map(p => [p.x, p.y]), [
      [0, 0], [100, 0], [50, -100], [50, 100],
    ]);
  });

  await test('Choix d’extrémités : début+fin, début uniquement, fin uniquement, tous les sommets', () => {
    const multi = poly('P4', 'AXES', [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 10 }, { x: 30, y: 20 }]);
    const axis = line('L1', 'AXES', 0, 100, 100, 100);

    const all = runVerts([multi, axis], { sideMode: 'Tous les sommets' });
    assert.equal(all.outputs.count, 6);

    const both = runVerts([multi, axis], { sideMode: 'Début et fin uniquement' });
    assert.deepEqual(both.outputs.points.map(p => [p.x, p.y]), [
      [0, 0], [30, 20], [0, 100], [100, 100],
    ]);

    const start = runVerts([multi, axis], { sideMode: 'Début uniquement' });
    assert.deepEqual(start.outputs.points.map(p => [p.x, p.y]), [[0, 0], [0, 100]]);

    const end = runVerts([multi, axis], { sideMode: 'Fin uniquement' });
    assert.deepEqual(end.outputs.points.map(p => [p.x, p.y]), [[30, 20], [100, 100]]);
  });

  await test('Types sources et filtre calque appliqués aux lignes et polylignes', () => {
    const p = poly('P1', 'MUR', [{ x: 0, y: 0 }, { x: 10, y: 0 }]);
    const l = line('L1', 'AXES', 0, 10, 20, 10);
    const txt = { handle: 'T1', type: 'TEXT', layer: 'AXES', x: 0, y: 0, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0, text: 'X' };

    const onlyLines = runVerts([p, l, txt], { sourceTypes: 'Lignes uniquement' });
    assert.equal(onlyLines.outputs.lines, 1);
    assert.equal(onlyLines.outputs.polylines, 0);
    assert.equal(onlyLines.outputs.count, 2);
    assert.equal(onlyLines.outputs.skipped, 2);

    const onlyPolys = runVerts([p, l, txt], { sourceTypes: 'Polylignes uniquement' });
    assert.equal(onlyPolys.outputs.polylines, 1);
    assert.equal(onlyPolys.outputs.lines, 0);
    assert.equal(onlyPolys.outputs.count, 2);

    const filtered = runVerts([p, l], { layerFilter: 'AXES' });
    assert.equal(filtered.outputs.lines, 1);
    assert.equal(filtered.outputs.polylines, 0);
    assert.equal(filtered.outputs.skipped, 1);
  });

  await test('Intersections avec arc bulge : ligne/arc détectée, mode mixte et exclusion des extrémités', () => {
    const arc = poly('ARC1', 'AXES', [{ x: 0, y: 0, bulge: 1 }, { x: 100, y: 0 }]);
    const axis = line('L1', 'AXES', 50, -100, 50, 100);

    const inter = runVerts([arc, axis], { pointMode: 'Intersections', tolerance: 0.001 });
    assert.equal(inter.ok, true);
    assert.equal(inter.outputs.count, 1);
    assert.equal(inter.outputs.intersections.length, 1);
    assert.ok(Math.abs(inter.outputs.points[0].x - 50) < 1e-6);
    assert.ok(Math.abs(inter.outputs.points[0].y - (-50)) < 1e-6);

    const mixed = runVerts([arc, axis], { pointMode: 'Sommets / extrémités + intersections' });
    assert.equal(mixed.outputs.count, 5);
    assert.equal(mixed.outputs.intersections.length, 1);
    const deduped = mixed.outputs.points.filter(p => Math.abs(p.x - 50) < 1e-6 && Math.abs(p.y + 50) < 1e-6);
    assert.equal(deduped.length, 1, 'point mixte présent une seule fois');
  });

  await test('Tri configurable et numérotation automatique des attributs (démo)', () => {
    const pts = [
      { x: 300, y: 100, z: 0 }, { x: 100, y: 100, z: 0 },
      { x: 100, y: 300, z: 0 }, { x: 300, y: 300, z: 0 },
    ];
    const topLeft = runBlocks(pts, {
      sortOrder: 'Haut → bas, gauche → droite',
      attributeTag: 'MARK', numberPrefix: 'PT-', numberStart: 1, numberPadding: 3, fillMissingAttrs: true,
    });
    assert.equal(topLeft.ok, true);
    assert.equal(topLeft.outputs.count, 4);
    assert.deepEqual(topLeft.outputs.entities.entities.map(e => [e.x, e.y]), [
      [100, 300], [300, 300], [100, 100], [300, 100],
    ]);
    assert.deepEqual(topLeft.outputs.entities.entities.map(e => e.attrs.MARK), ['PT-001', 'PT-002', 'PT-003', 'PT-004']);
    assert.ok(topLeft.outputs.entities.entities.every(e => e.attrs.TYPE === '' && e.attrs.NIVEAU === ''));
    assert.deepEqual(topLeft.outputs.entities.entities.map(e => e.mark), ['PT-001', 'PT-002', 'PT-003', 'PT-004']);

    const bottomLeft = runBlocks(pts, {
      sortOrder: 'Bas → haut, gauche → droite',
      attributeTag: 'MARK', numberPrefix: 'A-', numberSuffix: '-X', numberStart: 5, numberPadding: 2,
    });
    assert.deepEqual(bottomLeft.outputs.entities.entities.map(e => [e.x, e.y]), [
      [100, 100], [300, 100], [100, 300], [300, 300],
    ]);
    assert.deepEqual(bottomLeft.outputs.entities.entities.map(e => e.attrs.MARK), ['A-05-X', 'A-06-X', 'A-07-X', 'A-08-X']);

    const topRight = runBlocks(pts, { sortOrder: 'Haut → bas, droite → gauche', attributeTag: 'MARK' });
    assert.deepEqual(topRight.outputs.entities.entities.map(e => [e.x, e.y]), [
      [300, 300], [100, 300], [300, 100], [100, 100],
    ]);
    assert.deepEqual(topRight.outputs.entities.entities.map(e => e.attrs.MARK), ['PT-001', 'PT-002', 'PT-003', 'PT-004']);

    const bottomRight = runBlocks(pts, { sortOrder: 'Bas → haut, droite → gauche', attributeTag: 'MARK' });
    assert.deepEqual(bottomRight.outputs.entities.entities.map(e => [e.x, e.y]), [
      [300, 100], [100, 100], [300, 300], [100, 300],
    ]);

    const extractionOrder = runBlocks(pts, { sortOrder: 'Ordre d’extraction', attributeTag: 'MARK' });
    assert.deepEqual(extractionOrder.outputs.entities.entities.map(e => [e.x, e.y]), [
      [300, 100], [100, 100], [100, 300], [300, 300],
    ]);
    assert.deepEqual(extractionOrder.outputs.entities.entities.map(e => e.attrs.MARK), ['PT-001', 'PT-002', 'PT-003', 'PT-004']);
  });

  await test('Attribut sans numérotation et protection proto', () => {
    const pts = [{ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }];
    const noTag = runBlocks(pts, { sortOrder: 'Haut → bas, gauche → droite', attributeTag: '' });
    assert.ok(noTag.outputs.entities.entities.every(e => e.attrs === undefined));

    const proto = runBlocks(pts, { attributeTag: '__proto__', fillMissingAttrs: true });
    assert.ok(proto.ok);
    assert.ok(proto.outputs.entities.entities.every(e => !e.attrs || !Object.prototype.hasOwnProperty.call(e.attrs, '__proto__')));
  });

  await test('Aperçu Dry-run live : ordre trié et attributs renseignés', async () => {
    const points = [{ x: 300, y: 100, z: 0 }, { x: 100, y: 300, z: 0 }, { x: 100, y: 100, z: 0 }];
    const src = mkNode('src', 'geo.lineIntersections');
    src.outputs = { points };
    const live = mkNode('liveBlocks', 'create.blocksAtPoints', {
      'in:block': 'PT-A1', 'in:layer': 'STRUCTURE', scale: 1, rotation: 0,
      sortOrder: 'Haut → bas, gauche → droite',
      attributeTag: 'MARK', numberPrefix: 'PT-', numberStart: 1, numberPadding: 3, fillMissingAttrs: true,
    });
    const res = await executeNodeAsync(
      live,
      [{ id: 'e1', from: 'src', fromPort: 'points', to: 'liveBlocks', toPort: 'points' }],
      new Map([['src', src], ['liveBlocks', live]]),
      { ...baseCtx, bridgeSettings: { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live' } },
    );
    assert.equal(res.outputs.simulation, true);
    assert.equal(res.outputs.count, 3);
    const ents = res.outputs.entities.entities;
    assert.deepEqual(ents.map(e => [e.x, e.y]), [[100, 300], [100, 100], [300, 100]]);
    assert.deepEqual(ents.map(e => e.attrs.MARK), ['PT-001', 'PT-002', 'PT-003']);
    assert.ok(ents.every(e => e.attrs.TYPE === '' && e.attrs.NIVEAU === ''));
    assert.deepEqual(ents.map(e => e.mark), ['PT-001', 'PT-002', 'PT-003']);
  });

  await test('Détails d’orientation V/H et d’extrémité émis avec les points', () => {
    const vLine = line('LV', 'AXES', 100, 0, 100, 200);
    const hLine = line('LH', 'AXES', 0, 50, 200, 50);
    const res = runVerts([vLine, hLine], {
      sourceTypes: 'Lignes + polylignes', pointMode: 'Sommets / extrémités', sideMode: 'Début et fin uniquement',
    });
    assert.equal(res.outputs.count, 4);
    assert.equal(res.outputs.details.length, 4);
    assert.deepEqual(res.outputs.details.map(d => [d.orientation, d.side]), [
      ['V', 'start'], ['V', 'end'], ['H', 'start'], ['H', 'end'],
    ]);
    assert.ok(res.outputs.details.every(d => d.handle));
  });

  await test('Libellés par orientation : vertical chiffres, horizontal lettres, rotation auto', () => {
    const points = [
      { x: 100, y: 300, z: 0 }, { x: 100, y: 100, z: 0 },
      { x: 0, y: 300, z: 0 }, { x: 200, y: 300, z: 0 },
    ];
    const details = [
      { ...points[0], orientation: 'V', side: 'end' },
      { ...points[1], orientation: 'V', side: 'start' },
      { ...points[2], orientation: 'H', side: 'start' },
      { ...points[3], orientation: 'H', side: 'end' },
    ];
    const res = runBlocks(points, {
      sortOrder: 'Haut → bas, gauche → droite',
      attributeTag: 'AXE_LABEL', numberPrefix: '', numberSuffix: '', numberStart: 1, numberPadding: 0,
      verticalLabelType: 'Numérique (chiffres)', horizontalLabelType: 'Alphabétique (lettres)',
      orientationRotation: 'Auto : vertical 0° / horizontal 90°', fillMissingAttrs: true,
    }, details);
    assert.equal(res.ok, true);
    const ents = res.outputs.entities.entities;
    assert.deepEqual(ents.map(e => [e.x, e.y]), [[0, 300], [100, 300], [200, 300], [100, 100]]);
    assert.deepEqual(ents.map(e => e.attrs.AXE_LABEL), ['A', '1', 'A', '1']);
    assert.deepEqual(ents.map(e => e.rot), [90, 0, 90, 0]);
    assert.ok(ents.every(e => e.attrs.MARK === '' && e.attrs.TYPE === '' && e.attrs.NIVEAU === ''));
    assert.deepEqual(ents.map(e => e.mark), ['A', '1', 'A', '1']);

    const reverse = runBlocks(points, {
      sortOrder: 'Haut → bas, gauche → droite',
      attributeTag: 'AXE_LABEL', numberPrefix: '', numberPadding: 0,
      orientationRotation: 'Auto : vertical 90° / horizontal 0°',
    }, details);
    assert.deepEqual(reverse.outputs.entities.entities.map(e => e.rot), [0, 90, 0, 90]);

    const rotated = runBlocks(points, {
      sortOrder: 'Haut → bas, gauche → droite',
      attributeTag: 'MARK', rotation: 15,
      orientationRotation: 'Auto : vertical 0° / horizontal 90°',
    }, details);
    assert.deepEqual(rotated.outputs.entities.entities.map(e => e.rot), [105, 15, 105, 15]);
  });

  await test('Alphabet des axes : A→Z standard (I, O, Q inclus)', () => {
    const points = Array.from({ length: 10 }, (_, i) => ({ x: 0, y: i * 10, z: 0 }));
    const details = points.map((p, i) => ({ ...p, orientation: 'H', side: 'vertex', axisCoord: i * 10 }));
    const res = runBlocks(points, {
      sortOrder: 'Haut → bas, gauche → droite',
      attributeTag: 'MARK', numberPrefix: '', numberPadding: 0,
      horizontalLabelType: 'Alphabétique (lettres)', orientationRotation: 'Auto : vertical 0° / horizontal 90°',
    }, details);
    assert.deepEqual(res.outputs.entities.entities.map(e => e.attrs.MARK), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']);
  });

  await test('Numérotation par axe : exemple grille (vertical A→K gauche→droite, horizontal 1→3 haut→bas)', () => {
    const entities = [];
    for (let i = 0; i < 11; i++) {
      const x = i * 100;
      entities.push(line(`V${i}`, 'AXES', x, 0, x, 300));
    }
    for (let i = 0; i < 3; i++) {
      const y = (i + 1) * 100;
      entities.push(line(`H${i}`, 'AXES', -50, y, 1050, y));
    }
    const verts = runVerts(entities, {
      sourceTypes: 'Lignes + polylignes',
      pointMode: 'Sommets / extrémités',
      sideMode: 'Tous les sommets',
    }).outputs;
    assert.equal(verts.count, 28);
    assert.ok(verts.details.every(d => d.axisId && (d.orientation === 'V' || d.orientation === 'H')));

    const params = {
      sortOrder: 'Haut → bas, gauche → droite',
      attributeTag: 'AXE_LABEL', numberPrefix: '', numberSuffix: '', numberStart: 1, numberPadding: 0,
      verticalLabelType: 'Alphabétique (lettres)', horizontalLabelType: 'Numérique (chiffres)',
      orientationRotation: 'Auto : vertical 0° / horizontal 90°', fillMissingAttrs: true,
    };
    const res = runBlocks(verts.points, params, verts.details);
    assert.equal(res.outputs.count, 28);
    const ents = res.outputs.entities.entities;
    for (const e of ents) {
      const isVertical = e.attrs.AXE_LABEL.length === 1 && /[A-Z]/.test(e.attrs.AXE_LABEL);
      assert.equal(e.rot, isVertical ? 0 : 90, `rotation ${e.attrs.AXE_LABEL} en (${e.x},${e.y})`);
    }
    const verticalLabels = new Map(ents.filter(e => /[A-Z]/.test(e.attrs.AXE_LABEL)).map(e => [e.x, e.attrs.AXE_LABEL]));
    assert.deepEqual([...Array(11)].map((_, i) => verticalLabels.get(i * 100)), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K']);
    const horizontalLabels = new Map(ents.filter(e => /^\d+$/.test(e.attrs.AXE_LABEL)).map(e => [e.y, e.attrs.AXE_LABEL]));
    assert.deepEqual([...Array(3)].map((_, i) => horizontalLabels.get((i + 1) * 100)), ['3', '2', '1']);

    const reverse = runBlocks(verts.points, {
      ...params,
      sortOrder: 'Bas → haut, droite → gauche',
    }, verts.details);
    const revEnts = reverse.outputs.entities.entities;
    const revVertical = new Map(revEnts.filter(e => /[A-Z]/.test(e.attrs.AXE_LABEL)).map(e => [e.x, e.attrs.AXE_LABEL]));
    assert.equal(revVertical.get(1000), 'A');
    assert.equal(revVertical.get(0), 'K');
    const revHorizontal = new Map(revEnts.filter(e => /^\d+$/.test(e.attrs.AXE_LABEL)).map(e => [e.y, e.attrs.AXE_LABEL]));
    assert.equal(revHorizontal.get(100), '1');
    assert.equal(revHorizontal.get(300), '3');
  });

  await test('Ancien workflow sans port details : métadonnées d’axe conservées dans les points', () => {
    const entities = [
      line('V2', 'AXES', 200, 0, 200, 200),
      line('V1', 'AXES', 100, 0, 100, 200),
      line('H1', 'AXES', 0, 100, 300, 100),
      line('H2', 'AXES', 0, 200, 300, 200),
    ];
    const verts = runVerts(entities, { sideMode: 'Tous les sommets' }).outputs;
    assert.deepEqual(verts.points.map(p => Object.keys(p).sort()), [
      ['x', 'y', 'z'], ['x', 'y', 'z'], ['x', 'y', 'z'], ['x', 'y', 'z'],
      ['x', 'y', 'z'], ['x', 'y', 'z'], ['x', 'y', 'z'], ['x', 'y', 'z'],
    ]);
    const res = runBlocks(verts.points, {
      sortOrder: 'Haut → bas, gauche → droite',
      attributeTag: 'MARK', numberPrefix: '', numberPadding: 0,
      verticalLabelType: 'Alphabétique (lettres)', horizontalLabelType: 'Numérique (chiffres)',
      orientationRotation: 'Auto : vertical 0° / horizontal 90°',
    });
    const ents = res.outputs.entities.entities;
    assert.deepEqual(ents.filter(e => /[A-Z]/.test(e.attrs.MARK)).map(e => [e.x, e.attrs.MARK]).sort((a, b) => a[0] - b[0]), [
      [100, 'A'], [100, 'A'], [200, 'B'], [200, 'B'],
    ]);
    assert.deepEqual(ents.filter(e => /^\d+$/.test(e.attrs.MARK)).map(e => [e.y, e.attrs.MARK]).sort((a, b) => b[0] - a[0]), [
      [200, '1'], [200, '1'], [100, '2'], [100, '2'],
    ]);
  });

  await test('Détection V/H par coordonnées : axes légèrement inclinés et polylignes', () => {
    const skewedV = line('SV', 'AXES', 100, 0, 115, 300);
    const skewedH = line('SH', 'AXES', 0, 50, 300, 60);
    const polyV = poly('PV', 'AXES', [{ x: 200, y: 0 }, { x: 200, y: 150 }, { x: 200, y: 300 }]);
    const diag = line('DG', 'AXES', 0, 0, 200, 200);
    const verts = runVerts([skewedV, skewedH, polyV, diag], { sideMode: 'Début et fin uniquement' }).outputs;
    assert.deepEqual(verts.details.map(d => d.orientation), ['V', 'V', 'H', 'H', 'V', 'V', 'D', 'D']);
    assert.deepEqual(verts.details.filter(d => d.orientation === 'V' && d.handle === 'PV').map(d => d.axisId), ['PV', 'PV']);
  });

  await test('Détection des attributs de bloc : démo BLOCK_ROWS et définitions AutoCAD', () => {
    const demoOpts = blockOpts.buildAvailableBlockOptions({ blocks: [], entities: [], isLive: false });
    const pt = demoOpts.find(o => o.name === 'PT-A1');
    assert.ok(pt, 'bloc démo PT-A1 présent');
    assert.deepEqual(pt.attrs, ['MARK', 'TYPE', 'NIVEAU']);

    const liveOpts = blockOpts.buildAvailableBlockOptions({
      blocks: [{
        handle: 'B1', name: 'AXE_BULLE', count: 3, attrs: 'AXE', dyn: false, unused: false,
        attributeDefs: [
          { tag: 'AXE', prompt: 'Numéro axe', defaultValue: '' },
          { tag: 'FIXE', constant: true },
        ],
      }],
      entities: [],
      isLive: true,
    });
    const axe = liveOpts.find(o => o.name === 'AXE_BULLE');
    assert.ok(axe, 'bloc live AXE_BULLE présent');
    assert.deepEqual(axe.attrs, ['AXE']);
  });

  await test('Aperçu Dry-run live : libellés et rotations distincts V/H', async () => {
    const points = [{ x: 0, y: 300, z: 0 }, { x: 100, y: 300, z: 0 }, { x: 100, y: 100, z: 0 }];
    const details = [
      { ...points[0], orientation: 'H', side: 'start' },
      { ...points[1], orientation: 'V', side: 'end' },
      { ...points[2], orientation: 'V', side: 'start' },
    ];
    const src = mkNode('src', 'geo.polylineVertices');
    src.outputs = { points, details };
    const live = mkNode('liveBlocks', 'create.blocksAtPoints', {
      'in:block': 'PT-A1', 'in:layer': 'STRUCTURE', scale: 1, rotation: 0,
      orientationRotation: 'Auto : vertical 0° / horizontal 90°',
      sortOrder: 'Haut → bas, gauche → droite',
      attributeTag: 'MARK', numberPrefix: '', numberStart: 1, numberPadding: 0,
      verticalLabelType: 'Numérique (chiffres)', horizontalLabelType: 'Alphabétique (lettres)',
      fillMissingAttrs: true,
    });
    const res = await executeNodeAsync(
      live,
      [
        { id: 'e1', from: 'src', fromPort: 'points', to: 'liveBlocks', toPort: 'points' },
        { id: 'e2', from: 'src', fromPort: 'details', to: 'liveBlocks', toPort: 'details' },
      ],
      new Map([['src', src], ['liveBlocks', live]]),
      { ...baseCtx, bridgeSettings: { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live' } },
    );
    assert.equal(res.outputs.simulation, true);
    const ents = res.outputs.entities.entities;
    assert.deepEqual(ents.map(e => [e.x, e.y]), [[0, 300], [100, 300], [100, 100]]);
    assert.deepEqual(ents.map(e => e.attrs.MARK), ['A', '1', '1']);
    assert.deepEqual(ents.map(e => e.rot), [90, 0, 0]);
  });

  await test('Template et bridge C# : configuration de tri et insertion des attributs', () => {
    const app = read('src/App.tsx');
    assert.ok(app.includes("sourceTypes: 'Lignes + polylignes'"));
    assert.ok(app.includes("pointMode: 'Sommets / extrémités'"));
    assert.ok(app.includes("sideMode: 'Tous les sommets'"));
    assert.ok(app.includes("sortOrder: 'Haut → bas, gauche → droite'"));
    assert.ok(app.includes("attributeTag: 'MARK'"));
    assert.ok(app.includes('fillMissingAttrs: true'));
    assert.ok(app.includes("orientationRotation: 'Auto : vertical 0° / horizontal 90°'"));
    assert.ok(app.includes("verticalLabelType: 'Alphabétique (lettres)'"));
    assert.ok(app.includes("horizontalLabelType: 'Numérique (chiffres)'"));
    assert.ok(app.includes("E(c.id, 'details', d.id, 'details')"));

    const cs = read('autocad_plugin/KJLAutomationStudioBridge/Services/CadBridgeService.cs');
    for (const token of [
      'ApplyInsertAttributes(', 'fillMissingAttrs', 'insertRef', 'insertDef',
      'CreateTagAttribute(tr, br, ad, ad.Tag ?? tag, value, 0)',
      'createdResp["attributes"] = attachedAttrs',
      'AttributeDefinition',
      '"attributes", attrDefs',
      'attrDefs.Add',
    ]) {
      assert.ok(cs.includes(token), `CadBridgeService.cs devrait contenir ${token}`);
    }
    const phase3 = read('tests/test_phase3_improvements.mjs');
    assert.ok(phase3.includes("'sortOrder', 'attributeTag'"));
  });

  console.log(`\n✅ ${passed} tests sommets / intersections / numérotation réussis.`);
  fs.rmSync(outdir, { recursive: true, force: true });
} catch (err) {
  console.error('\n❌ Échec des tests sommets / intersections / numérotation :', err);
  fs.rmSync(outdir, { recursive: true, force: true });
  process.exit(1);
}
