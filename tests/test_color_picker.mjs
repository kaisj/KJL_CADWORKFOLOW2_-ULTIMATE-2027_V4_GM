/**
 * Suite de tests automatisés — Sélecteur de couleur AutoCAD centralisé (ACI + RGB).
 * Couvre : conversions couleur, service promesses centralisé, catalogue/briques,
 * payloads bridge live, lecture trueColor C# et câblage UI.
 * Exécution : node tests/test_color_picker.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjl-color-picker-'));
await esbuild.build({
  entryPoints: [
    'src/utils/colorValue.ts',
    'src/design/ColorPickerService.ts',
    'src/catalog.ts',
    'src/bricks.ts',
    'src/engine.ts',
    'src/bridge/bridgeClient.ts',
    'src/bridge/acadMatrix.ts',
  ],
  outdir,
  bundle: true,
  format: 'esm',
  platform: 'node',
});

const imp = (f) => import(pathToFileURL(path.join(outdir, f)).href);
const cv = await imp('utils/colorValue.js');
const { ColorPickerService } = await imp('design/ColorPickerService.js');
const { NODE_CATALOG, INITIAL_LAYERS } = await imp('catalog.js');
const { BRICK_CATALOG, makeBrick, compileBricksToBridgeOptions, compileBricksToPipelinePayload } = await imp('bricks.js');
const { executeNodeAsync } = await imp('engine.js');
const { syncDocumentFromLiveBridge } = await imp('bridge/bridgeClient.js');
const { DEFAULT_BRIDGE_SETTINGS, DEFAULT_AUTH_HEADER } = await imp('bridge/acadMatrix.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

function startColorServer() {
  const received = [];
  const layers = [
    { handle: '10', name: '0', colorIndex: 7, on: true, locked: false, frozen: false },
    { handle: '2A', name: 'STRUCTURE_KJL', colorIndex: 3, trueColor: '#12AB34', on: true, locked: false, frozen: false },
  ];
  const entities = [
    { handle: '5B1', type: 'LINE', layer: 'STRUCTURE_KJL', x: 10, y: 20, z: 0, length: 50, area: 0, colorIndex: 256, trueColor: '#AABBCC' },
  ];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname.replace(/\/+$/, '') || '/';
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      const send = (code, obj) => {
        const b = JSON.stringify(obj);
        res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(b), Connection: 'close' });
        res.end(b);
      };
      let body = {};
      if (raw.trim()) {
        try { body = JSON.parse(raw); } catch { return send(400, { ok: false, error: { message: 'malformed' } }); }
      }
      received.push({ method: req.method, path: p, body, token: req.headers[DEFAULT_AUTH_HEADER.toLowerCase()] || '' });
      if (req.method === 'GET' && p === '/api/v1/document/active') {
        return send(200, { ok: true, simulated: false, document: { name: 'COLOR_TEST.dwg', path: 'C:\\CAD\\COLOR_TEST.dwg', identity: '{COLOR-1}', units: 'Millimeters', layout: 'Model', modelSpaceCount: 1 } });
      }
      if (req.method === 'GET' && p === '/api/v1/layers') return send(200, { ok: true, simulated: false, count: layers.length, layers });
      if (req.method === 'GET' && p === '/api/v1/blocks') return send(200, { ok: true, simulated: false, count: 0, blocks: [] });
      if (req.method === 'POST' && p === '/api/v1/selection/query') return send(200, { ok: true, simulated: false, totalMatched: entities.length, entities });
      if (req.method === 'POST' && p === '/api/v1/layers') return send(200, { ok: true, simulated: Boolean(body.simulation), created: !body.simulation, name: body.name, handle: '3A' });
      if (req.method === 'POST' && p === '/api/v1/layers/state') return send(200, { ok: true, simulated: Boolean(body.simulation), name: body.name, handle: '2A' });
      if (req.method === 'POST' && p === '/api/v1/entities/create') return send(200, { ok: true, simulated: Boolean(body.simulation), created: !body.simulation, handle: '9F01', layer: body.layer });
      return send(404, { ok: false, error: { message: p } });
    });
  });
  return new Promise(resolve => {
    srv.listen(0, '127.0.0.1', () => resolve({
      port: srv.address().port,
      received,
      close: () => new Promise(r => srv.close(r)),
    }));
  });
}

try {
  console.log('=== Sélecteur de couleur AutoCAD centralisé (ACI + RGB) ===');

  await test('colorValue : conversions RGB/HEX/HSV, ACI le plus proche et héritage', () => {
    assert.equal(cv.rgbToHex(255, 0, 0), '#FF0000');
    assert.equal(cv.rgbToHex(18, 171, 52), '#12AB34');
    assert.deepEqual(cv.hexToRgb('#12ab34'), { r: 18, g: 171, b: 52 });
    assert.deepEqual(cv.hexToRgb('#abc'), { r: 170, g: 187, b: 204 });
    assert.equal(cv.hexToRgb('pas-une-couleur'), null);

    const hsv = cv.rgbToHsv(255, 0, 0);
    assert.equal(Math.round(hsv.h), 0);
    assert.equal(hsv.s, 1);
    assert.equal(hsv.v, 1);
    assert.deepEqual(cv.hsvToRgb(120, 1, 1), { r: 0, g: 255, b: 0 });

    assert.equal(cv.nearestAci(255, 0, 0), 1);
    assert.equal(cv.nearestAci(255, 255, 255), 7);

    const red = cv.colorFromAci(1);
    assert.equal(red.hex, '#FF0000');
    assert.equal(red.trueColor, false);
    assert.equal(cv.colorFromAci(256).hex, '#94A3B8');
    assert.equal(cv.colorDisplayLabel(red), '1 · Rouge');

    const rgb = cv.colorFromRgb(18, 171, 52);
    assert.equal(rgb.hex, '#12AB34');
    assert.equal(rgb.trueColor, true);
    assert.equal(cv.colorDisplayLabel(rgb), 'RGB 18, 171, 52');
  });

  await test('colorValue : encodage/décodage ACI+RGB et payloads calque', () => {
    assert.equal(cv.encodeColorValue(cv.colorFromAci(4)), 'aci:4');
    const rgb = cv.colorFromRgb(17, 34, 51, 5);
    assert.equal(cv.encodeColorValue(rgb), 'rgb:#112233:5');

    assert.equal(cv.decodeColorValue('aci:4').aci, 4);
    assert.equal(cv.decodeColorValue('aci:4').trueColor, false);
    const dec = cv.decodeColorValue('rgb:#112233:5');
    assert.equal(dec.r, 17);
    assert.equal(dec.g, 34);
    assert.equal(dec.b, 51);
    assert.equal(dec.aci, 5);
    assert.equal(dec.trueColor, true);
    assert.equal(cv.decodeColorValue(2).aci, 2);
    assert.equal(cv.decodeColorValue('#0A0B0C').hex, '#0A0B0C');
    assert.equal(cv.decodeColorValue(undefined).aci, 7);
    const objAci = cv.decodeColorValue(cv.colorFromAci(4));
    assert.equal(objAci.trueColor, false);
    assert.equal(objAci.hex, '#00FFFF');
    const objRgb = cv.decodeColorValue(cv.colorFromRgb(17, 34, 51, 5));
    assert.equal(objRgb.trueColor, true);
    assert.equal(objRgb.hex, '#112233');
    assert.equal(objRgb.aci, 5);

    assert.deepEqual(cv.layerColorPayload('aci:4'), { colorIndex: 4 });
    assert.deepEqual(cv.layerColorPayload('rgb:#12AB34:3'), { colorIndex: 3, trueColor: '#12AB34' });
    assert.deepEqual(cv.layerAutoCreateColorPayload('aci:7'), { layerColorIndex: 7 });
    assert.deepEqual(cv.layerAutoCreateColorPayload('rgb:#112233:5'), { layerColorIndex: 5, layerTrueColor: '#112233' });
    assert.equal(cv.parseBridgeTrueColor('#0a0b0c'), '#0A0B0C');
    assert.equal(cv.parseBridgeTrueColor('nope'), null);
  });

  await test('ColorPickerService : file d’attente, résolution, annulation et abonnés', async () => {
    const svc = new ColorPickerService();
    let notifications = 0;
    const unsub = svc.subscribe(() => { notifications++; });
    assert.equal(svc.getCurrent(), null);

    const p1 = svc.pick({ title: 'Titre 1', initial: 'aci:1', allowInherited: true });
    assert.equal(svc.getCurrent().title, 'Titre 1');
    assert.equal(svc.getCurrent().initial.aci, 1);
    assert.equal(svc.getCurrent().allowInherited, true);
    assert.equal(svc.getCurrent().confirmLabel, 'Appliquer la couleur');
    assert.equal(notifications, 1);

    const p2 = svc.pick({ title: 'Titre 2', initial: 'rgb:#112233:5' });
    assert.equal(svc.getCurrent().title, 'Titre 1');
    assert.equal(svc.getCurrent().allowInherited, true);

    svc.settle(cv.colorFromRgb(1, 2, 3, 5));
    const r1 = await p1;
    assert.equal(r1.hex, '#010203');
    assert.equal(svc.getCurrent().title, 'Titre 2');
    assert.equal(svc.getCurrent().allowInherited, false);
    assert.equal(svc.getCurrent().initial.trueColor, true);

    svc.cancel();
    assert.equal(await p2, null);
    assert.equal(svc.getCurrent(), null);

    unsub();
    const before = notifications;
    svc.pick();
    assert.equal(notifications, before);
    svc.cancel();
  });

  await test('Catalogue & briques : type color, layer.create et calque auto-créé', () => {
    const layerDef = NODE_CATALOG.find(n => n.id === 'layer.create');
    const colorParam = layerDef.params.find(p => p.key === 'color');
    assert.equal(colorParam.type, 'color');
    assert.equal(colorParam.def, 'aci:4');

    for (const id of ['prop.layer', 'mod.changeLayerStep']) {
      const b = BRICK_CATALOG.find(x => x.id === id);
      const p = b.params.find(x => x.key === 'layerColor');
      assert.equal(p.type, 'color');
    }

    const opts = compileBricksToBridgeOptions([
      makeBrick('prop.style', { colorIndex: 1 }),
      makeBrick('prop.layer', { layer: 'STRUCTURE_KJL', autoCreateLayer: true, layerColor: 'rgb:#12AB34:3' }),
    ]);
    assert.equal(opts.layer, 'STRUCTURE_KJL');
    assert.equal(opts.autoCreateLayer, true);
    assert.equal(opts.layerColorIndex, 3);
    assert.equal(opts.layerTrueColor, '#12AB34');
    assert.equal(opts.colorIndex, 1, 'la couleur d’entité ne doit pas être écrasée');

    const pipe = compileBricksToPipelinePayload('Test RGB', [
      makeBrick('prop.layer', { layer: 'C1', autoCreateLayer: true, layerColor: 'rgb:#010203:5' }),
      makeBrick('mod.changeLayerStep', { layer: 'C2', autoCreateLayer: true, layerColor: 'aci:4' }),
    ], { simulation: false });
    assert.deepEqual(
      { layerColorIndex: pipe.steps[0].params.layerColorIndex, layerTrueColor: pipe.steps[0].params.layerTrueColor },
      { layerColorIndex: 5, layerTrueColor: '#010203' },
    );
    assert.equal(pipe.steps[1].params.layerColorIndex, 4);
    assert.equal(pipe.steps[1].params.layerTrueColor, undefined);
  });

  await test('Pont live : payloads RGB calque, entité auto-créée et lecture trueColor DWG', async () => {
    const srv = await startColorServer();
    try {
      const cfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', port: srv.port, requireToken: true, authToken: 'kjl_color_test_secret_0123456789abcdef' };
      const ctx = { entities: [], layers: INITIAL_LAYERS, simulation: false, bridgeSettings: cfg };

      const layerNode = { id: 'lc', defId: 'layer.create', x: 0, y: 0, params: { 'in:name': 'STRUCTURE_KJL', color: 'rgb:#12AB34:3' }, state: 'idle', outputs: {}, inputs: {} };
      const lcRes = await executeNodeAsync(layerNode, [], new Map(), ctx);
      assert.equal(lcRes.execSource, 'live-direct');
      const layerReq = srv.received.filter(r => r.path === '/api/v1/layers').pop();
      assert.equal(layerReq.token, cfg.authToken);
      assert.equal(layerReq.body.name, 'STRUCTURE_KJL');
      assert.equal(layerReq.body.colorIndex, 3);
      assert.equal(layerReq.body.trueColor, '#12AB34');
      assert.equal(layerReq.body.simulation, false);

      const lineNode = {
        id: 'cl', defId: 'create.line', x: 0, y: 0,
        params: {
          'in:start': { x: 10, y: 20, z: 0 },
          'in:end': { x: 30, y: 40, z: 0 },
          'in:layer': 'STRUCTURE_KJL',
          layerColor: 'rgb:#112233:5',
        },
        state: 'idle', outputs: {}, inputs: {},
      };
      await executeNodeAsync(lineNode, [], new Map(), ctx);
      const entReq = srv.received.filter(r => r.path === '/api/v1/entities/create').pop();
      assert.equal(entReq.body.kind, 'LINE');
      assert.equal(entReq.body.layer, 'STRUCTURE_KJL');
      assert.equal(entReq.body.autoCreateLayer, true);
      assert.equal(entReq.body.layerColorIndex, 5);
      assert.equal(entReq.body.layerTrueColor, '#112233');

      const sync = await syncDocumentFromLiveBridge(cfg, false);
      assert.equal(sync.ok, true);
      assert.equal(sync.snapshot.layers.find(l => l.name === 'STRUCTURE_KJL').color, '#12AB34');
      assert.equal(sync.snapshot.entities[0].color, '#AABBCC');
    } finally {
      await srv.close();
    }
  });

  await test('Plugin C# : couleurs vraies RGB lues/créées/appliquées aux calques auto-créés', () => {
    const cs = fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Services/CadBridgeService.cs', 'utf8');
    assert.ok(cs.includes('Color.FromRgb(r, g, b)'), 'C# doit créer les couleurs vraies via FromRgb');
    assert.ok(cs.includes('ColorToTrueColorHex(ltr.Color)'), 'GetLayers doit exposer trueColor');
    assert.ok(cs.includes('BuildCadColor(colorIndex, trueColor)'), 'CreateLayer doit accepter trueColor');
    assert.ok(cs.includes('BuildAutoLayerColor(req)'), 'CreateEntity/ModifyEntities doivent colorer les calques auto-créés');
    assert.ok(cs.includes('"layerColorIndex"') && cs.includes('"layerTrueColor"'), 'C# doit lire layerColorIndex/layerTrueColor');
  });

  await test('UI : sélecteur monté globalement et champs centralisés', () => {
    const app = fs.readFileSync('src/App.tsx', 'utf8');
    const modal = fs.readFileSync('src/design/components/ColorPickerModal.tsx', 'utf8');
    const field = fs.readFileSync('src/components/ColorPickerField.tsx', 'utf8');
    const studios = fs.readFileSync('src/components/Studios.tsx', 'utf8');
    const aciField = fs.readFileSync('src/components/AciColorField.tsx', 'utf8');
    assert.ok(app.includes('<ColorPickerModal />'), 'modale montée à la racine');
    assert.ok(app.includes("selected.params.layerColor ?? 'aci:7'"), 'pastille calque destination dans l’inspecteur');
    assert.ok(modal.includes('PALETTE ACI') && modal.includes('COULEUR RGB'), 'onglets ACI et RGB');
    assert.ok(modal.includes('Pipette'), 'pipette disponible');
    assert.ok(field.includes('colorPickerService.pick'), 'champ réutilisable branché sur le service');
    assert.ok(studios.includes('colorPickerService.pick') && studios.includes('editLayerColor'), 'Layer Studio utilise le sélecteur central');
    assert.ok(aciField.includes('colorPickerService.pick'), 'AciColorField historique centralisé');
  });

  console.log(`\n${passed} test(s) réussi(s).`);
} finally {
  fs.rmSync(outdir, { recursive: true, force: true });
}
