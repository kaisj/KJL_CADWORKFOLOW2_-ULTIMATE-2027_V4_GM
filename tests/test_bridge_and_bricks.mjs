/**
 * Suite de tests automatisés Node 20 — Bridge réel (TCP/HTTP 127.0.0.1), PE32+ Inspector,
 * Analyseur statique C#, Gates QA, 40 Briques AutoCAD & Pipelines, et moteur async Live.
 * Exécution : node tests/test_bridge_and_bricks.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjl-tests-'));

await esbuild.build({
  entryPoints: [
    'src/catalog.ts',
    'src/bricks.ts',
    'src/engine.ts',
    'src/bridge/acadMatrix.ts',
    'src/bridge/bridgeClient.ts',
    'src/bridge/peInspector.ts',
    'src/bridge/realBridgeVerifier.ts',
    'src/bridge/verifier.ts',
    'src/bridge/zipBuilder.ts',
    'src/utils/digitalTwin.ts',
    'src/utils/workflowMiner.ts',
  ],
  outdir,
  bundle: true,
  format: 'esm',
  platform: 'node',
});

const imp = (f) => import(pathToFileURL(path.join(outdir, f)).href);
const { NODE_CATALOG, INITIAL_ENTITIES, INITIAL_LAYERS } = await imp('catalog.js');
const { BRICK_CATALOG, makeBrick, applyBricksToEntities, compileBricksToBridgeOptions, compileBricksToPipelinePayload, formatAcadPrompt, getRecommendedBricks } = await imp('bricks.js');
const { executeNodeAsync, topoSort } = await imp('engine.js');
const { captureDigitalTwin, simulateWorkflowOnTwin, fingerprintTwinData } = await imp('utils/digitalTwin.js');
const {
  MINER_STORAGE_KEY, MAX_MINER_OBSERVATIONS,
  buildMinerObservation, mineObservations, buildMinerSuggestions,
  appendMinerObservation, loadMinerObservations, saveMinerObservations, clearStoredMinerObservations,
} = await imp('utils/workflowMiner.js');
const { ACAD_RELEASES, DEFAULT_BRIDGE_SETTINGS, DEFAULT_APP_ID, DEFAULT_BUNDLE_NAME, DEFAULT_AUTH_HEADER, migrateLegacyBridgeSettings, sanitizeAllowedOrigins, resolveBuildUnits, generatePackageContentsXml, generateBridgeConfigJson, generatePowerShellCommand, DEFAULT_COMMANDS } = await imp('bridge/acadMatrix.js');
const { discoverLiveSessions, switchLiveSessionDocument, syncDocumentFromLiveBridge, callStudioBridge, downloadXlsxFromBackend, sanitizeXlsxFilename } = await imp('bridge/bridgeClient.js');
const { inspectPeBinary } = await imp('bridge/peInspector.js');
const { runRealBridgeTestSuite } = await imp('bridge/realBridgeVerifier.js');
const { analyzeSources, runVerificationGates, EMPTY_FAULTS, sha256Hex } = await imp('bridge/verifier.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

function makePe({ machine = 0x8664, pe32Plus = true, clrRva = 0x2008, clrSize = 72, tfm = '.NETCoreApp,Version=v10.0' } = {}) {
  const buf = new Uint8Array(1024);
  const dv = new DataView(buf.buffer);
  buf[0] = 0x4D; buf[1] = 0x5A;
  const pe = 0x80;
  dv.setUint32(0x3C, pe, true);
  buf.set([0x50, 0x45, 0, 0], pe);
  dv.setUint16(pe + 4, machine, true);
  dv.setUint16(pe + 20, pe32Plus ? 240 : 224, true);
  dv.setUint16(pe + 24, pe32Plus ? 0x020B : 0x010B, true);
  const clrOff = pe + 24 + (pe32Plus ? 224 : 208);
  dv.setUint32(clrOff, clrRva, true);
  dv.setUint32(clrOff + 4, clrSize, true);
  const meta = new TextEncoder().encode(`${tfm}\0IExtensionApplication\0ExtensionApplicationAttribute\0CommandClassAttribute\0KJLASTUDIO_SELFTEST\0ExecutePipeline\0`);
  buf.set(meta, 512);
  return buf;
}

function startServer({ simulated = false, requireToken = true, token = 'kjl_test_secret_123', service = DEFAULT_BUNDLE_NAME, appId = DEFAULT_APP_ID, authHeader = DEFAULT_AUTH_HEADER } = {}) {
  let count = 0;
  const received = [];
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
      count++;
      received.push({ method: req.method, path: p, body: raw });
      if (requireToken && p !== '/health' && p !== '/api/v1/ping' && req.headers[authHeader.toLowerCase()] !== token) {
        return send(401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'bad token' } });
      }
      if (req.method === 'GET' && p === '/health') {
        return send(200, { ok: true, simulated, realAutoCadHost: true, appId, service, version: '3.0.0', contractVersion: '1.3', target: 'R25.1 (2026 / net8.0-windows)', host: '127.0.0.1', port: srv.address().port, pid: process.pid, totalRequests: count, requireToken });
      }
      if (req.method === 'GET' && p === '/api/v1/ping') {
        return send(200, { ok: true, pong: true, simulated, nonce: u.searchParams.get('nonce') || '', requestSeq: count });
      }
      if (req.method === 'GET' && p === '/api/v1/capabilities') {
        return send(200, { ok: true, simulated, contractVersion: '1.2', supportsBricks: true, supportsAtomicPipeline: true, endpoints: ['GET /health', 'POST /api/v1/pipeline/execute'] });
      }
      if (req.method === 'GET' && p === '/api/v1/document/active') {
        return send(200, { ok: true, simulated, document: { name: 'REAL_SITE.dwg', path: 'C:\\CAD\\REAL_SITE.dwg', identity: '{AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE}', units: 'Millimeters', layout: 'Model', modelSpaceCount: 2 } });
      }
      if (req.method === 'GET' && p === '/api/v1/layers') {
        return send(200, { ok: true, simulated, count: 2, layers: [{ handle: '10', name: '0', colorIndex: 7, on: true, locked: false, frozen: false }, { handle: '1A', name: 'STRUCTURE', colorIndex: 30, on: true, locked: false, frozen: false }] });
      }
      if (req.method === 'GET' && p === '/api/v1/blocks') {
        return send(200, { ok: true, simulated, count: 1, blocks: [{ handle: '3C', name: 'PT-A1', count: 2, isDynamic: true, unused: false }] });
      }
      if (req.method === 'GET' && p === '/api/v1/documents') {
        return send(200, { ok: true, simulated, count: 2, names: ['REAL_SITE.dwg', 'XREF_SITE.dwg'], documents: [{ name: 'REAL_SITE.dwg', path: 'C:\\CAD\\REAL_SITE.dwg', identity: '{AAAAAAAA}', isActive: true }, { name: 'XREF_SITE.dwg', path: 'C:\\CAD\\XREF_SITE.dwg', identity: '{BBBBBBBB}', isActive: false }] });
      }
      if (req.method === 'POST') {
        let body = {};
        try { body = raw.trim() ? JSON.parse(raw) : {}; }
        catch { return send(400, { ok: false, error: { code: 'INVALID_JSON', message: 'malformed' } }); }
        if (p === '/api/v1/selftest') return send(200, { ok: true, simulated, passed: true, checks: [{ id: 'main_thread', ok: true, detail: 'ok' }, { id: 'tx_rollback_integrity', ok: true, detail: '0 residuel' }] });
        if (p === '/api/v1/selection/query') return send(200, { ok: true, simulated, documentIdentity: '{AAAAAAAA}', totalMatched: 2, entities: [{ handle: '5B1', type: 'INSERT', layer: 'STRUCTURE', block: 'PT-A1', mark: 'PT-01', x: 150, y: 120, z: 0, length: 0, area: 0 }, { handle: '5B2', type: 'LINE', layer: 'STRUCTURE', x: 200, y: 120, z: 0, length: 2500, area: 0 }] });
        if (p === '/api/v1/selection/interactive') return send(200, { ok: true, simulated, cancelled: false, status: 'Selection interactive : 1 entite(s)', totalMatched: 1, entities: [{ handle: '5B1', type: 'INSERT', layer: 'STRUCTURE', block: 'PT-A1', x: 150, y: 120, z: 0 }] });
        if (p === '/api/v1/selection/point') return send(200, { ok: true, simulated, cancelled: false, status: 'Point selectionne', x: 123.5, y: 456.25, z: 0 });
        if (p === '/api/v1/selection/previous') return send(200, { ok: true, simulated, totalMatched: 1, entities: [{ handle: '5B2', type: 'LINE', layer: 'STRUCTURE', x: 200, y: 120, z: 0, length: 2500 }] });
        if (p === '/api/v1/document/switch') return send(200, { ok: true, simulated, simulation: Boolean(body.simulation), switched: !body.simulation, document: { name: body.name || 'XREF_SITE.dwg', path: 'C:\\CAD\\XREF_SITE.dwg', identity: '{BBBBBBBB}' } });
        if (p === '/api/v1/document/open') return send(200, { ok: true, simulated, simulation: Boolean(body.simulation), opened: !body.simulation, document: { name: 'PLAN_R+2.dwg', path: body.path, identity: '{CCCCCCCC}' } });
        if (p === '/api/v1/document/export-pdf') return send(200, { ok: true, simulated, simulation: Boolean(body.simulation), exported: !body.simulation, path: body.outputPath || 'C:\\CAD\\REAL_SITE.pdf', layout: 'Model' });
        if (p === '/api/v1/document/export-dxf') return send(200, { ok: true, simulated, simulation: Boolean(body.simulation), exported: !body.simulation, path: body.outputPath || 'C:\\CAD\\REAL_SITE.dxf' });
        if (p === '/api/v1/layers/audit') return send(200, { ok: true, simulated, count: 1, issues: [{ rule: 'LAY-01', handle: '5B9', severity: 'Majeure', msg: 'Entite sur DEFPOINTS' }] });
        if (p === '/api/v1/blocks/replace') return send(200, { ok: true, simulated, simulation: Boolean(body.simulation), count: (body.handles || []).length || 1, newBlock: body.newBlock });
        if (p === '/api/v1/blocks/rename-selected') {
          const items = Array.isArray(body.items) ? body.items : [];
          return send(200, {
            ok: true, simulated, simulation: Boolean(body.simulation), committed: !body.simulation,
            count: items.length, updatedAttributes: items.length, createdAttributes: 0, transformed: items.length, skipped: 0,
            modifiedHandles: items.map(it => it.handle),
            items: items.map(it => ({ handle: it.handle, name: it.name, status: body.simulation ? 'DRY-RUN' : 'OK' })),
          });
        }
        if (p === '/api/v1/annotations/find-replace') return send(200, { ok: true, simulated, simulation: Boolean(body.simulation), count: 2, modifiedHandles: ['5B1'] });
        if (p === '/api/v1/annotations/audit') return send(200, { ok: true, simulated, count: 1, issues: [{ rule: 'ANN-02', handle: '5B3', severity: 'Mineure', msg: 'Hauteur < 15 mm' }] });
        if (p === '/api/v1/transaction/execute') return send(200, { ok: true, simulated, simulation: Boolean(body.simulation), committed: !body.simulation, count: (body.handles || []).length, status: 'Transaction C# OK' });
        if (p === '/api/v1/batch/process') return send(200, { ok: true, simulated, simulation: Boolean(body.simulation), folder: body.folder, count: 1, rows: [{ Fichier: 'A.dwg', Statut: 'OK', Entités: 42 }] });
        if (p === '/api/v1/entities/create') return send(200, { ok: true, simulated, simulation: Boolean(body.simulation), created: !body.simulation, handle: body.simulation ? undefined : '9F01', layer: body.layer });
        if (p === '/api/v1/entities/modify') return send(200, { ok: true, simulated, simulation: Boolean(body.simulation), op: body.op, modified: (body.handles || []).length, createdHandles: [] });
        if (p === '/api/v1/pipeline/execute') {
          const steps = body.steps || [];
          return send(200, { ok: true, simulated, simulation: Boolean(body.simulation), atomic: Boolean(body.atomic), committed: !body.simulation, rolledBack: false, entities: [{ handle: '5B1', type: 'INSERT', layer: 'STRUCTURE', block: 'PT-A1', x: 150, y: 120, z: 0 }], steps: steps.map(s => ({ id: s.id, op: s.op, label: s.label, status: 'ok', inCount: 2, outCount: 1, elapsedMs: 1.2, summary: 'OK' })) });
        }
        if (p === '/api/v1/command/execute') return send(200, { ok: true, simulated, queued: body.command });
      }
      return send(404, { ok: false, error: { code: 'NOT_FOUND', message: p } });
    });
  });
  return new Promise(resolve => {
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port, received, close: () => new Promise(r => srv.close(r)) }));
  });
}

try {
  console.log('=== Tests KJL Bridge Réel & Briques/Pipelines ===');

  await test('Analyse statique C# (7 fichiers + csproj, 2015 net45 → 2027 net10)', () => {
    const sources = {
      csproj: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/KJLAutomationStudioBridge.csproj', 'utf8'),
      plugin: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/BridgePlugin.cs', 'utf8'),
      contracts: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Core/BridgeContracts.cs', 'utf8'),
      commands: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Commands/BridgeCommands.cs', 'utf8'),
      dispatcher: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Core/MainThreadDispatcher.cs', 'utf8'),
      server: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Core/LoopbackHttpServer.cs', 'utf8'),
      service: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Services/CadBridgeService.cs', 'utf8'),
      json: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Core/BridgeJson.cs', 'utf8'),
    };
    const diags = analyzeSources(sources, ACAD_RELEASES.map(r => r.year));
    assert.deepEqual(diags, [], `Diagnostics inattendus: ${JSON.stringify(diags)}`);
    assert.ok(!sources.server.includes('origin.StartsWith("http://localhost"'), 'CORS ne doit plus valider localhost par préfixe');
    assert.ok(!sources.server.includes('origin.StartsWith("http://127.0.0.1"'), 'CORS ne doit plus valider 127.0.0.1 par préfixe');
    assert.ok(sources.server.includes('_config.AllowedOrigins'), 'CORS doit utiliser une liste exacte configurée');
    assert.ok(sources.contracts.includes('RequireToken { get; set; } = true'), 'Le jeton doit être actif par défaut');
    assert.ok(sources.plugin.includes('System.Threading.SynchronizationContext.Current'), 'SynchronizationContext doit être qualifié pour éviter CS0104');
    assert.ok(sources.csproj.includes('<DefaultItemExcludes>$(DefaultItemExcludes);obj/**</DefaultItemExcludes>'), 'Les artefacts obj doivent être exclus de la compilation');
    assert.ok(sources.server.includes('remaining <= 65536'), 'HTTP 413 doit drainer le surplus borné avant de fermer');
    const psDeploy = fs.readFileSync('scripts/Build-Verify-Deploy-Bridge.ps1', 'utf8');
    assert.ok(!psDeploy.includes('AppendLine("'), 'XML PowerShell : utiliser des chaînes single-quoted compatibles PS5.1');
    assert.ok(psDeploy.includes("$unitXml = @'"), 'La génération XML doit utiliser un here-string littéral');
    assert.ok(psDeploy.includes("'__COMMANDS__'"), 'Les valeurs variables doivent être injectées par remplacement de jetons');
    assert.ok(psDeploy.includes('ConvertTo-NativeQuotedArg'), 'Les chemins avec espaces doivent être protégés pour MSBuild');
    assert.ok(psDeploy.includes('BaseIntermediateOutputPath=$quotedObjDir'), 'Le dossier obj doit être protégé par guillemets');
    assert.ok(psDeploy.includes("+ '/'"), 'BaseIntermediateOutputPath doit conserver sa barre oblique finale');
    assert.ok(psDeploy.includes("Where-Object { $_ -match '\\[FAIL\\]' }"), 'La gate G09 doit remonter les tests C# en échec');
    assert.ok(psDeploy.includes('CustomOutDir=$quotedOutDir'), 'Le dossier de sortie doit être protégé par guillemets');
    assert.ok(psDeploy.includes('run --project $quotedTestProj'), 'Le projet de tests doit être protégé par guillemets');
    assert.ok(!/[^\x00-\x7F]/.test(psDeploy), 'Build-Verify-Deploy-Bridge.ps1 doit rester 100% ASCII (compatibilite PowerShell 5.1)');
    const psVerify = fs.readFileSync('scripts/Verify-Bridge-Live.ps1', 'utf8');
    assert.ok(!/[^\x00-\x7F]/.test(psVerify), 'Verify-Bridge-Live.ps1 doit rester 100% ASCII (compatibilite PowerShell 5.1)');
    const viteConfig = fs.readFileSync('vite.config.ts', 'utf8');
    assert.ok(viteConfig.includes('"**/obj/**"'), 'Vite doit ignorer les artefacts .NET obj');
    assert.ok(viteConfig.includes('"**/*.assets.cache"'), 'Vite doit ignorer les caches MSBuild verrouillés');
    assert.ok(viteConfig.includes('allowedHosts: ["localhost", "127.0.0.1"]'), 'Vite doit restreindre les hosts autorisés au loopback');
    assert.ok(!viteConfig.includes('allowedHosts: true'), 'Vite ne doit pas accepter tous les Host headers');
    const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    assert.equal(packageJson.devDependencies.vite, '7.3.8', 'Vite doit rester sur la version corrigée');
    assert.ok(!String(packageJson.scripts['dev:frontend'] || '').includes('0.0.0.0'), 'dev:frontend ne doit pas écouter sur 0.0.0.0');
  });

  await test('Commande PowerShell : jeton jamais exposé + échappement des paramètres', () => {
    const secret = 'kjl_super_secret_0123456789abcdef0123456789abcdef';
    const settings = {
      ...DEFAULT_BRIDGE_SETTINGS,
      authToken: secret,
      scope: 'Custom',
      customPluginsDir: 'C:\\evil$(x)"y',
      bundleName: 'Bridge"; Remove-Item -Recurse C:\\ #',
    };
    const cmd = generatePowerShellCommand(settings, [2026, 2025], true);
    assert.ok(!cmd.includes(secret), 'le jeton littéral ne doit jamais apparaître dans la commande');
    assert.ok(cmd.includes('-RequireToken -AuthToken $(if ($env:KJL_BRIDGE_AUTH_TOKEN)'), 'le jeton doit être lu à l’exécution (env ou stockage local)');
    assert.ok(cmd.includes('-Targets "2025,2026"'), 'années triées attendues');
    assert.ok(cmd.includes('"Bridge`"; Remove-Item -Recurse C:\\ #"'), 'les guillemets doivent être échappés dans BundleName');
    assert.ok(cmd.includes('-CustomPluginsDir "C:\\evil`$(x)`"y"'), 'les caractères $ et " doivent être échappés');
    assert.ok(cmd.endsWith('-VerifyOnly'), 'flag verifyOnly attendu');
    const noToken = generatePowerShellCommand({ ...DEFAULT_BRIDGE_SETTINGS, authToken: '' }, [2026], false);
    assert.ok(!noToken.includes('-RequireToken'), 'sans jeton configuré, pas de -RequireToken');
  });

  await test('Inspecteur binaire PE32+ / CLR / SHA-256 réel', async () => {
    const ok = await inspectPeBinary(makePe(), 'KJLAutomationStudioBridge.dll');
    assert.equal(ok.ok, true);
    assert.equal(ok.machine, '0x8664');
    assert.equal(ok.matchedAcadFamily, 'AutoCAD 2027 (R26 / net10.0-windows)');
    assert.equal(ok.warnings.length, 0);
    assert.equal(ok.sha256.length, 64);

    const x86 = await inspectPeBinary(makePe({ machine: 0x014C, pe32Plus: false }), 'KJLAutomationStudioBridge.dll');
    assert.equal(x86.ok, false);
    const leak = await inspectPeBinary(makePe(), 'acdbmgd.dll');
    assert.equal(leak.ok, false);
    assert.equal(leak.isForbiddenAutodeskDll, true);
    const bad = await inspectPeBinary(new Uint8Array([1, 2, 3, 4]), 'fake.dll');
    assert.equal(bad.ok, false);
  });

  await test('Suite 12 tests HTTP réels : PASS sur vrai serveur TCP, REJET mock, ÉCHEC port fermé', async () => {
    const real = await startServer({ simulated: false, requireToken: true, token: 'kjl_test_secret_123' });
    let closedPort;
    try {
      closedPort = real.port;
      const cfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', port: real.port, requireToken: true, authToken: 'kjl_test_secret_123' };
      const rep = await runRealBridgeTestSuite(cfg, { checkFlask: false });
      assert.equal(rep.ok, true, JSON.stringify(rep.tests.filter(t => t.status === 'fail')));
      assert.equal(rep.passed, 11); // T01 skipped (checkFlask: false), T02..T12 = 11 PASS
      assert.equal(rep.failed, 0);
      assert.equal(rep.serverInfo.pid, process.pid);

      // Sync DWG réel (entités, calques et définitions de blocs)
      const sync = await syncDocumentFromLiveBridge(cfg, false);
      assert.equal(sync.ok, true);
      assert.equal(sync.snapshot.document.name, 'REAL_SITE.dwg');
      assert.equal(sync.snapshot.entities.length, 2);
      assert.equal(sync.snapshot.blocks.length, 1);
      assert.equal(sync.snapshot.blocks[0].name, 'PT-A1');
      assert.equal(sync.snapshot.blocks[0].count, 2);

      // callStudioBridge appelle le vrai serveur TCP avec validation d'identité
      const studioLayerRes = await callStudioBridge(cfg, 'POST', '/api/v1/layers/audit', {});
      assert.equal(studioLayerRes.ok, true);
      assert.equal(studioLayerRes.data.count, 1);
      assert.equal(studioLayerRes.data.issues[0].rule, 'LAY-01');

      // executeNodeAsync en mode LIVE envoie les briques d'options et le pipeline au vrai serveur TCP
      const selNode = {
        id: 's1', defId: 'sel.advanced', x: 0, y: 0,
        params: { layer: 'STRUCTURE', logic: 'AND' },
        bricks: [makeBrick('sel.skipLocked'), makeBrick('aux.overkill', { tolerance: 0.05 }), makeBrick('aux.units', { from: 'mm', to: 'm' })],
        state: 'idle', outputs: {}, inputs: {},
      };
      const selRes = await executeNodeAsync(selNode, [], new Map(), { entities: [], layers: INITIAL_LAYERS, simulation: true, bridgeSettings: cfg });
      assert.equal(selRes.execSource, 'live-direct');
      const lineEnt = selRes.outputs.selection.entities.find(e => e.handle === '5B2');
      assert.equal(lineEnt.length, 2.5); // 2500 mm -> 2.5 m via brique post [Un] !
      const lastSelReq = JSON.parse(real.received.filter(r => r.path === '/api/v1/selection/query').pop().body);
      assert.equal(lastSelReq.skipLocked, true);
      assert.equal(lastSelReq.deduplicate, true);
      assert.equal(lastSelReq.tolerance, 0.05);

      // Pipeline.Chain en mode LIVE -> POST /api/v1/pipeline/execute
      const pipeNode = {
        id: 'p1', defId: 'pipe.chain', x: 0, y: 0,
        params: { name: 'LivePipe', atomic: true, stopOnError: true, rollbackOnError: true },
        bricks: [makeBrick('sel.skipLocked'), makeBrick('aux.overkill'), makeBrick('mod.flatten')],
        state: 'idle', outputs: {}, inputs: {},
      };
      const pRes = await executeNodeAsync(pipeNode, [], new Map(), { entities: [], layers: INITIAL_LAYERS, simulation: true, bridgeSettings: cfg });
      assert.equal(pRes.execSource, 'live-direct');
      assert.equal(pRes.brickTraces.length, 3);
      assert.equal(pRes.outputs.ok, true);

      // Tous les 13 nœuds AutoCAD précédemment démo-only passent en mode LIVE sur le serveur TCP réel
      const entList = [{ handle: '5B1', type: 'INSERT', layer: 'STRUCTURE', block: 'PT-A1', mark: 'PT-01', x: 150, y: 120, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0 }];
      const liveChecks = [
        ['doc.list', {}, r => Array.isArray(r.outputs.documents) && r.outputs.documents.includes('REAL_SITE.dwg')],
        ['doc.switch', { 'in:document': 'XREF_SITE.dwg' }, r => r.outputs.document.name === 'XREF_SITE.dwg'],
        ['doc.open', { 'in:path': 'C:\\Plans\\PLAN_R+2.dwg' }, r => r.outputs.document.path === 'C:\\Plans\\PLAN_R+2.dwg'],
        ['sel.interactive', { message: 'Cliquez une polyligne :' }, r => r.outputs.selection.entities[0].handle === '5B1'],
        ['sel.previous', {}, r => r.outputs.selection.entities[0].handle === '5B2'],
        ['layer.audit', {}, r => r.outputs.issues[0].rule === 'LAY-01'],
        ['block.replace', {}, r => r.outputs.count === 1],
        ['anno.findReplace', {}, r => r.outputs.count === 2],
        ['anno.audit', {}, r => r.outputs.issues[0].rule === 'ANN-02'],
        ['cs.transaction', {}, r => String(r.outputs.status).includes('Transaction C#')],
        ['file.batch', { 'in:folder': 'C:\\Plans\\R+2' }, r => r.outputs.report.rows[0].Fichier === 'A.dwg'],
        ['file.exportPdf', {}, r => String(r.outputs.path).endsWith('.pdf')],
        ['file.exportDxf', {}, r => String(r.outputs.path).endsWith('.dxf')],
      ];
      for (const [defId, params, check] of liveChecks) {
        const node = { id: `n_${defId}`, defId, x: 0, y: 0, params, state: 'idle', outputs: {}, inputs: {} };
        const res = await executeNodeAsync(node, [], new Map(), { entities: entList, layers: INITIAL_LAYERS, simulation: true, bridgeSettings: cfg });
        assert.equal(res.execSource, 'live-direct', `${defId} doit exécuter en live-direct`);
        assert.ok(check(res), `${defId} sortie inattendue : ${JSON.stringify(res.outputs)}`);
      }
      const interactiveReqs = real.received.filter(r => r.path === '/api/v1/selection/interactive');
      const lastInteractiveBody = JSON.parse(interactiveReqs[interactiveReqs.length - 1].body);
      assert.equal(lastInteractiveBody.message, 'Cliquez une polyligne :');

      // block.renameSelected en Live réel : tri haut→bas/gauche→droite, payload items et sortie tableau/entités
      const renameSrcEnts = [
        { handle: 'B4', type: 'INSERT', layer: 'STRUCTURE', block: 'PT-A1', mark: 'OLD-4', x: 200, y: 300, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0, scale: 1 },
        { handle: 'B2', type: 'INSERT', layer: 'STRUCTURE', block: 'PT-A1', mark: 'OLD-2', x: 50, y: 300, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0, scale: 1 },
        { handle: 'B1', type: 'INSERT', layer: 'STRUCTURE', block: 'PT-B2', mark: '', x: 300, y: 100, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0, scale: 1 },
        { handle: 'B3', type: 'INSERT', layer: 'STRUCTURE', block: 'PT-B2', mark: 'OLD-3', x: 20, y: 100, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0, scale: 1 },
        { handle: 'L5', type: 'LINE', layer: 'STRUCTURE', block: '', mark: '', x: 0, y: 0, z: 0, length: 100, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
      ];
      const renameSrcNode = { id: 'srcRename', defId: 'core.watch', x: 0, y: 0, params: {}, bricks: [], state: 'idle', outputs: { value: { __type: 'SelectionSet', entities: renameSrcEnts, count: renameSrcEnts.length } }, inputs: {} };
      const renameLiveNode = {
        id: 'rnLive', defId: 'block.renameSelected', x: 200, y: 0,
        params: { prefix: 'BLK-', suffix: '', start: 1, padding: 2, scale: 2, rotation: 90, offsetX: 10, offsetY: -5 },
        bricks: [], state: 'idle', outputs: {}, inputs: {},
      };
      const renameLiveRes = await executeNodeAsync(
        renameLiveNode,
        [{ id: 'er1', from: 'srcRename', fromPort: 'value', to: 'rnLive', toPort: 'entities' }],
        new Map([['srcRename', renameSrcNode], ['rnLive', renameLiveNode]]),
        { entities: [], layers: INITIAL_LAYERS, simulation: true, bridgeSettings: cfg },
      );
      assert.equal(renameLiveRes.execSource, 'live-direct');
      assert.equal(renameLiveRes.outputs.count, 4);
      assert.equal(renameLiveRes.outputs.table.rows.length, 4);
      assert.deepEqual(renameLiveRes.outputs.table.rows.map(r => r.Handle), ['B2', 'B4', 'B3', 'B1']);
      assert.deepEqual(renameLiveRes.outputs.table.rows.map(r => r['Nouveau nom']), ['BLK-01', 'BLK-02', 'BLK-03', 'BLK-04']);
      assert.ok(renameLiveRes.outputs.table.rows.every(r => r.Statut === 'DRY-RUN'));
      assert.ok(String(renameLiveRes.outputs.status).includes('DRY-RUN LIVE'));
      assert.deepEqual(renameLiveRes.outputs.entities.entities.map(e => e.handle), ['B2', 'B4', 'B3', 'B1']);
      assert.deepEqual(renameLiveRes.outputs.entities.entities.map(e => e.mark), ['BLK-01', 'BLK-02', 'BLK-03', 'BLK-04']);
      const renameReq = JSON.parse(real.received.filter(r => r.path === '/api/v1/blocks/rename-selected').pop().body);
      assert.equal(renameReq.attributeTag, 'MARK');
      assert.equal(renameReq.createMissingAttribute, true);
      assert.equal(renameReq.simulation, true);
      assert.deepEqual(renameReq.items.map(it => ({ handle: it.handle, name: it.name, dx: it.dx, dy: it.dy, scale: it.scale, rotation: it.rotation })), [
        { handle: 'B2', name: 'BLK-01', dx: 10, dy: -5, scale: 2, rotation: 90 },
        { handle: 'B4', name: 'BLK-02', dx: 10, dy: -5, scale: 2, rotation: 90 },
        { handle: 'B3', name: 'BLK-03', dx: 10, dy: -5, scale: 2, rotation: 90 },
        { handle: 'B1', name: 'BLK-04', dx: 10, dy: -5, scale: 2, rotation: 90 },
      ]);

      // create.table en Live réel : point d'insertion demandé par /selection/point puis TABLE avec titre
      const srcTableNode = { id: 'srcT', defId: 'core.watch', x: 0, y: 0, params: {}, bricks: [], state: 'idle', outputs: { value: { __type: 'DataTable', rows: [{ X: 12.5, Y: 34.5 }] } }, inputs: {} };
      const liveTableNode = {
        id: 'tbLive', defId: 'create.table', x: 0, y: 0,
        params: { pointMode: 'Point cliqué dans AutoCAD', title: 'Coordonnées poteaux', layer: 'AXES-POTEAUX', textHeight: 2.5, rowHeight: 8, columnWidth: 0, includeHeader: true },
        bricks: [], state: 'idle', outputs: {}, inputs: {},
      };
      const liveTableRes = await executeNodeAsync(
        liveTableNode,
        [{ id: 'et1', from: 'srcT', fromPort: 'value', to: 'tbLive', toPort: 'table' }],
        new Map([['srcT', srcTableNode], ['tbLive', liveTableNode]]),
        { entities: [], layers: INITIAL_LAYERS, simulation: false, bridgeSettings: cfg },
      );
      assert.equal(liveTableRes.execSource, 'live-direct');
      assert.equal(liveTableRes.outputs.rows, 1);
      assert.ok(String(liveTableRes.outputs.status).includes('123.5') && String(liveTableRes.outputs.status).includes('456.25'), 'le tableau doit être inséré au point cliqué');
      const pointReqs = real.received.filter(r => r.path === '/api/v1/selection/point');
      assert.equal(pointReqs.length, 1, 'le point d’insertion doit être demandé une fois dans AutoCAD');
      const tableCreateReq = JSON.parse(real.received.filter(r => r.path === '/api/v1/entities/create').pop().body);
      assert.equal(tableCreateReq.kind, 'TABLE');
      assert.equal(tableCreateReq.title, 'Coordonnées poteaux');
      assert.equal(tableCreateReq.x, 123.5);
      assert.equal(tableCreateReq.y, 456.25);
      assert.equal(tableCreateReq.header, true);
      assert.deepEqual(tableCreateReq.columns, ['X', 'Y']);
      assert.deepEqual(tableCreateReq.rows, [['12.5', '34.5']]);

      // Gate G09 en mode Live : PASS avec liveReport réel, FAIL sans liveReport
      const years = [2026];
      const units = resolveBuildUnits(years, 'Family', DEFAULT_BUNDLE_NAME);
      const arts = { [units[0].id]: { unitId: units[0].id, status: 'success', sdkUsed: 'NuGet', dllSizeKb: 52, sha256: await sha256Hex('x'), durationMs: 100, warnings: 0 } };
      const sources = {
        csproj: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/KJLAutomationStudioBridge.csproj', 'utf8'),
        plugin: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/BridgePlugin.cs', 'utf8'),
        contracts: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Core/BridgeContracts.cs', 'utf8'),
        commands: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Commands/BridgeCommands.cs', 'utf8'),
        dispatcher: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Core/MainThreadDispatcher.cs', 'utf8'),
        server: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Core/LoopbackHttpServer.cs', 'utf8'),
        service: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Services/CadBridgeService.cs', 'utf8'),
        json: fs.readFileSync('autocad_plugin/KJLAutomationStudioBridge/Core/BridgeJson.cs', 'utf8'),
      };
      const gNoProof = await runVerificationGates({ settings: cfg, selectedYears: years, units, artifacts: arts, sources, packageXml: generatePackageContentsXml(cfg, units, DEFAULT_COMMANDS), bridgeConfigJson: generateBridgeConfigJson(cfg), commands: DEFAULT_COMMANDS, faults: EMPTY_FAULTS, liveReport: null });
      assert.equal(gNoProof.passed, false, 'G09 doit bloquer en Live sans preuve HTTP réelle');
      const gWithProof = await runVerificationGates({ settings: cfg, selectedYears: years, units, artifacts: arts, sources, packageXml: generatePackageContentsXml(cfg, units, DEFAULT_COMMANDS), bridgeConfigJson: generateBridgeConfigJson(cfg), commands: DEFAULT_COMMANDS, faults: EMPTY_FAULTS, liveReport: rep });
      assert.equal(gWithProof.passed, true, 'G09 doit passer avec preuve HTTP réelle');

      // Vérifie la migration automatique d'une ancienne identité générique
      const migrated = migrateLegacyBridgeSettings({ bundleName: 'KJLCadBridge', port: 5180, commandPrefix: 'KJLBRIDGE_', authHeader: 'X-KJL-Token', productCode: '{7E4A9B12-6C3D-4F81-9A20-5B1D8E3C2026}', upgradeCode: '{3C8F1A04-2D9E-4B70-8E11-9F4C6A2B2015}' });
      assert.equal(migrated.bundleName, DEFAULT_BUNDLE_NAME);
      assert.equal(migrated.port, 5280);
      assert.equal(migrated.commandPrefix, 'KJLASTUDIO_');
      assert.equal(migrated.authHeader, 'X-KJL-Studio-Token');
      assert.equal(migrated.requireToken, true);
      assert.ok(migrated.authToken.length >= 32);
      assert.notEqual(migrated.authToken, 'kjl_autostudio_4d7a9c2e8f1b');
      const secureConfig = JSON.parse(generateBridgeConfigJson(migrated));
      assert.equal(secureConfig.requireToken, true);
      assert.equal(secureConfig.authToken, migrated.authToken);
      assert.deepEqual(secureConfig.allowedOrigins, ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:5173', 'http://127.0.0.1:5173']);
      const upgradedLegacyOrigins = migrateLegacyBridgeSettings({ allowedOrigins: ['http://localhost:5173', 'http://127.0.0.1:5173'] });
      assert.ok(upgradedLegacyOrigins.allowedOrigins.includes('http://localhost:3000'));
      assert.notEqual(migrated.productCode, '{7E4A9B12-6C3D-4F81-9A20-5B1D8E3C2026}');
    } finally {
      await real.close();
    }

    // Serveur arrêté -> ZÉRO fallback mock !
    const downCfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', port: closedPort };
    const downRep = await runRealBridgeTestSuite(downCfg, { checkFlask: false, timeoutMs: 800 });
    assert.equal(downRep.ok, false);
    assert.equal(downRep.reachable, false);
    await assert.rejects(
      () => executeNodeAsync({ id: 'd1', defId: 'doc.active', x: 0, y: 0, params: {}, state: 'idle', outputs: {}, inputs: {} }, [], new Map(), { entities: INITIAL_ENTITIES, simulation: true, bridgeSettings: downCfg }),
      /BRIDGE RÉEL/,
    );

    // Serveur mock (simulated: true) -> REJETÉ !
    const fake = await startServer({ simulated: true, requireToken: false });
    try {
      const fakeCfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', port: fake.port };
      const fakeRep = await runRealBridgeTestSuite(fakeCfg, { checkFlask: false });
      assert.equal(fakeRep.ok, false);
      assert.equal(fakeRep.tests.find(t => t.id === 'T02').status, 'fail');
      await assert.rejects(
        () => executeNodeAsync({ id: 'h1', defId: 'cs.bridgeHealth', x: 0, y: 0, params: {}, state: 'idle', outputs: {}, inputs: {} }, [], new Map(), { entities: [], simulation: true, bridgeSettings: fakeCfg }),
        /mock rejetée/i,
      );
      const fakeStudioRes = await callStudioBridge(fakeCfg, 'POST', '/api/v1/layers/audit', {});
      assert.equal(fakeStudioRes.ok, false);
      assert.match(fakeStudioRes.error, /mock rejetée/i);
    } finally {
      await fake.close();
    }

    // Autre plugin KJL (KJLProToolsBridge) sur le même port -> REJETÉ (anti-confusion) !
    const foreign = await startServer({ simulated: false, requireToken: false, service: 'KJLProToolsBridge', appId: 'kjl-pro-tools' });
    try {
      const fCfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', port: foreign.port };
      const fRep = await runRealBridgeTestSuite(fCfg, { checkFlask: false });
      assert.equal(fRep.ok, false);
      assert.match(fRep.tests.find(t => t.id === 'T02').detail, /CONFLIT DE PLUGIN/);
      await assert.rejects(
        () => executeNodeAsync({ id: 'h2', defId: 'cs.bridgeHealth', x: 0, y: 0, params: {}, state: 'idle', outputs: {}, inputs: {} }, [], new Map(), { entities: [], simulation: true, bridgeSettings: fCfg }),
        /CONFLIT PLUGIN/,
      );
      const foreignStudioRes = await callStudioBridge(fCfg, 'GET', '/health');
      assert.equal(foreignStudioRes.ok, false);
      assert.match(foreignStudioRes.error, /Conflit de plugin/i);
    } finally {
      await foreign.close();
    }
  });

  await test('Python réel via Flask authentifié & aperçu XLSX sans faux téléchargement', async () => {
    const received = [];
    const srv = http.createServer((req, res) => {
      let raw = '';
      req.on('data', chunk => { raw += chunk; });
      req.on('end', () => {
        received.push({ url: req.url, token: req.headers['x-kjl-studio-token'], body: raw });
        const body = JSON.stringify({ ok: true, result: 42, stdout: '', simulated: false });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Connection: 'close' });
        res.end(body);
      });
    });
    await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
    const port = srv.address().port;
    try {
      const cfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', flaskPort: port, authToken: 'kjl_test_secret_123' };
      const received_py = [];
      const pyNode = { id: 'py1', defId: 'py.script', x: 0, y: 0, params: { code: 'result = 42' }, state: 'idle', outputs: {}, inputs: {} };
      const pyRes = await executeNodeAsync(pyNode, [], new Map(), { entities: [], simulation: true, bridgeSettings: cfg });
      assert.equal(pyRes.execSource, 'live-flask');
      assert.equal(pyRes.outputs.result, 42);
      assert.equal(received[0].url, '/api/bridge/python/execute');
      assert.equal(received[0].token, 'kjl_test_secret_123');
      void received_py;

      const xlNode = { id: 'xl1', defId: 'xl.export', x: 0, y: 0, params: {}, state: 'idle', outputs: {}, inputs: {} };
      const xlRes = await executeNodeAsync(xlNode, [], new Map(), { entities: INITIAL_ENTITIES, simulation: true, bridgeSettings: cfg });
      assert.equal(xlRes.execSource, 'live-flask');
      assert.equal(xlRes.outputs.simulation, true);
      assert.match(String(xlRes.outputs.workbook), /aucun fichier téléchargé/);
      assert.equal(received.length, 1, 'Le dry-run XLSX ne doit pas appeler le backend de téléchargement');

      const xlReadNode = { id: 'xlr1', defId: 'xl.readCell', x: 0, y: 0, params: { 'in:cell': 'B4' }, state: 'idle', outputs: {}, inputs: {} };
      const xlReadRes = await executeNodeAsync(xlReadNode, [], new Map(), { entities: INITIAL_ENTITIES, simulation: true, bridgeSettings: cfg });
      assert.equal(xlReadRes.execSource, 'live-flask');
      assert.equal(received[1].url, '/api/bridge/excel/read-cell');
      assert.equal(received[1].token, 'kjl_test_secret_123');
    } finally {
      await new Promise(resolve => srv.close(resolve));
    }
  });

  await test('Nom XLSX assaini et téléchargement réel via downloadXlsxFromBackend', async () => {
    assert.equal(sanitizeXlsxFilename('Rapport final.xlsx'), 'Rapport_final.xlsx');
    assert.equal(sanitizeXlsxFilename('Plan R+2.xlsx'), 'Plan_R_2.xlsx');
    assert.equal(sanitizeXlsxFilename('Été_R+2.xlsx'), 'Ete_R_2.xlsx');
    assert.equal(sanitizeXlsxFilename('C:\\Rapports\\Rapport final.xlsx'), 'Rapport_final.xlsx');
    assert.equal(sanitizeXlsxFilename(''), 'kjl_export.xlsx');
    assert.ok(sanitizeXlsxFilename('a'.repeat(120) + '.xlsx').length <= 80);

    const received = [];
    const payloadBytes = new Uint8Array([0x50, 0x4B, 0x03, 0x04, 1, 2, 3]);
    const srv = http.createServer((req, res) => {
      let raw = '';
      req.on('data', chunk => { raw += chunk; });
      req.on('end', () => {
        received.push({ url: req.url, token: req.headers[DEFAULT_AUTH_HEADER.toLowerCase()], body: raw });
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Length': payloadBytes.length,
          'X-KJL-Rows-Exported': '2',
        });
        res.end(Buffer.from(payloadBytes));
      });
    });
    await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
    const port = srv.address().port;
    const prevDocument = globalThis.document;
    const prevCreate = URL.createObjectURL;
    const prevRevoke = URL.revokeObjectURL;
    const prevSetTimeout = globalThis.setTimeout;
    let clicked = null;
    let capturedBlob = null;
    globalThis.document = {
      createElement: () => ({ href: '', download: '', click() { clicked = { download: this.download, href: this.href }; }, remove() {} }),
      body: { appendChild() {} },
    };
    URL.createObjectURL = (blob) => { capturedBlob = blob; return 'blob:kjl-test'; };
    URL.revokeObjectURL = () => {};
    globalThis.setTimeout = (fn, ms, ...args) => (ms === 1000 ? 0 : prevSetTimeout(fn, ms, ...args));
    try {
      const cfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', flaskPort: port, authToken: 'kjl_test_secret_123' };
      const res = await downloadXlsxFromBackend(cfg, [{ name: 'Inventaire', rows: [{ Handle: 'A1' }] }], 'Plan R+2.xlsx');
      assert.equal(res.ok, true);
      assert.equal(res.rows, 2);
      assert.equal(res.filename, 'Plan_R_2.xlsx');
      assert.equal(JSON.parse(received[0].body).filename, 'Plan_R_2.xlsx');
      assert.equal(received[0].url, '/api/bridge/export/xlsx');
      assert.equal(received[0].token, 'kjl_test_secret_123');
      assert.equal(clicked.download, 'Plan_R_2.xlsx');
      assert.deepEqual([...new Uint8Array(await capturedBlob.arrayBuffer())], [...payloadBytes]);
    } finally {
      await new Promise(resolve => srv.close(resolve));
      globalThis.document = prevDocument;
      URL.createObjectURL = prevCreate;
      URL.revokeObjectURL = prevRevoke;
      globalThis.setTimeout = prevSetTimeout;
    }
  });

  await test(`Catalogue : ${NODE_CATALOG.length} nœuds & ${BRICK_CATALOG.length} briques AutoCAD + invite commande`, () => {
    assert.ok(NODE_CATALOG.length >= 100);
    assert.equal(BRICK_CATALOG.length, 40);
    const copyDef = NODE_CATALOG.find(n => n.id === 'mod.copy');
    const rec = getRecommendedBricks(copyDef);
    assert.ok(rec.some(b => b.id === 'mod.array'));
    const prompt = formatAcadPrompt(copyDef, [makeBrick('mod.basePoint', { baseX: 10, baseY: 20, baseZ: 0 }), makeBrick('mod.array', { copies: 4, stepX: 100, stepY: 0 })]);
    assert.ok(prompt.startsWith('Commande: _COPY [Pb=(10,20) / Ré=×4 (100,0)]'), prompt);
  });

  await test('Exécution des briques (skipLocked, exclude, overkill, flatten, osnap, ucs, renumber, guard, onError)', () => {
    const dup = { ...INITIAL_ENTITIES[0], handle: 'DUP1' };
    const sample = [...INITIAL_ENTITIES, dup];
    const r = applyBricksToEntities(sample, [
      makeBrick('sel.skipLocked', { skipLocked: true, skipFrozen: true }),
      makeBrick('sel.exclude', { excludeLayers: '0', excludeTypes: '' }),
      makeBrick('aux.overkill', { tolerance: 0.01 }),
      makeBrick('mod.flatten', { targetZ: 0 }),
      makeBrick('aux.osnap', { grid: 10 }),
      makeBrick('aux.sort', { by: 'X', dir: 'ASC' }),
      makeBrick('aux.renumber', { prefix: 'K-', start: 1, step: 1 }),
      makeBrick('pipe.guard', { min: 10, max: 100 }),
    ], { layers: INITIAL_LAYERS });
    assert.ok(r.entities.every(e => e.layer !== 'ELECTRICITE' && e.layer !== 'DEFPOINTS' && e.layer !== '0'));
    assert.ok(r.entities.every(e => e.z === 0 && e.x % 10 === 0));
    assert.ok(!r.entities.some(e => e.handle === 'DUP1'));
    assert.equal(r.entities[0].mark, 'K-1');
    assert.equal(r.traces.length, 8);

    // Guard stop vs warn
    assert.throws(() => applyBricksToEntities([], [makeBrick('pipe.guard', { min: 1 }, 'stop')], { layers: INITIAL_LAYERS, rollbackOnError: true }));
    const warned = applyBricksToEntities([], [makeBrick('pipe.guard', { min: 1 }, 'warn')], { layers: INITIAL_LAYERS });
    assert.equal(warned.hasWarning, true);
    assert.equal(warned.traces[0].status, 'warn');

    // Compilation DTO
    const opts = compileBricksToBridgeOptions([makeBrick('mod.array', { copies: 3, stepX: 50, stepY: 0 }), makeBrick('prop.layer', { layer: 'AXES', autoCreateLayer: true })]);
    assert.equal(opts.copies, 3); assert.equal(opts.layer, 'AXES'); assert.equal(opts.autoCreateLayer, true);
    const payload = compileBricksToPipelinePayload('P1', [makeBrick('sel.skipLocked'), makeBrick('mod.flatten')], { simulation: true });
    assert.equal(payload.steps.length, 2);
    assert.equal(payload.steps[1].op, 'modify');
  });

  await test('Nœuds Pipeline & Modification avec briques (copy array, mirror erase, branch, merge, foreach, topoSort)', async () => {
    const base = [{ handle: 'A1', type: 'INSERT', layer: 'STRUCTURE', block: 'PT-A1', x: 100, y: 50, z: 3, length: 0, area: 0, color: '#fff', lt: 'Continuous', rot: 0 }];
    const srcNode = { id: 'src', defId: 'sel.all', x: 0, y: 0, params: {}, state: 'success', outputs: { selection: { __type: 'SelectionSet', entities: base, count: 1 } }, inputs: {} };
    const byId = new Map([['src', srcNode]]);

    const cpNode = { id: 'cp', defId: 'mod.copy', x: 0, y: 0, params: {}, bricks: [makeBrick('mod.array', { copies: 3, stepX: 40, stepY: 0 })], state: 'idle', outputs: {}, inputs: {} };
    const cpRes = await executeNodeAsync(cpNode, [{ id: 'e1', from: 'src', fromPort: 'selection', to: 'cp', toPort: 'entities' }], byId, { entities: base, simulation: true });
    assert.equal(cpRes.outputs.entities.count, 4); // original + 3 copies

    const mirNode = { id: 'mr', defId: 'mod.mirror', x: 0, y: 0, params: { axis: 'Vertical (X)' }, bricks: [makeBrick('mod.basePoint', { baseX: 200, baseY: 0, baseZ: 0 }), makeBrick('mod.eraseSource', { eraseSource: true })], state: 'idle', outputs: {}, inputs: {} };
    const mirRes = await executeNodeAsync(mirNode, [{ id: 'e2', from: 'src', fromPort: 'selection', to: 'mr', toPort: 'entities' }], byId, { entities: base, simulation: true });
    assert.equal(mirRes.outputs.entities.count, 1);
    assert.equal(mirRes.outputs.entities.entities[0].x, 300);

    const brNode = { id: 'br', defId: 'pipe.branch', x: 0, y: 0, params: { field: 'layer', op: 'equals', value: 'STRUCTURE' }, state: 'idle', outputs: {}, inputs: {} };
    const allSrc = { ...srcNode, outputs: { selection: { __type: 'SelectionSet', entities: INITIAL_ENTITIES, count: INITIAL_ENTITIES.length } } };
    const brRes = await executeNodeAsync(brNode, [{ id: 'e3', from: 'src', fromPort: 'selection', to: 'br', toPort: 'entities' }], new Map([['src', allSrc]]), { entities: INITIAL_ENTITIES, simulation: true });
    assert.equal(brRes.outputs.matched.count + brRes.outputs.rejected.count, INITIAL_ENTITIES.length);

    assert.equal(topoSort([srcNode, cpNode], [{ id: 'c1', from: 'src', fromPort: 'a', to: 'cp', toPort: 'b' }, { id: 'c2', from: 'cp', fromPort: 'a', to: 'src', toPort: 'b' }]), null);
  });

  await test('local-auth adopte automatiquement le jeton de bridge.config.json déployé', async () => {
    const { loadOrCreateLocalApiToken } = await import(pathToFileURL(path.resolve('scripts/local-auth.mjs')).href);
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kjl-auth-'));
    const tmpAppData = path.join(tmpRoot, 'appdata');
    const tmpLocal = path.join(tmpRoot, 'localappdata');
    const deployedDir = path.join(tmpAppData, 'Autodesk', 'ApplicationPlugins', 'KJLAutomationStudioBridge.bundle', 'Contents');
    fs.mkdirSync(deployedDir, { recursive: true });
    const expected = 'kjl_deployed_bridge_token_0123456789abcdef';
    fs.writeFileSync(path.join(deployedDir, 'bridge.config.json'), JSON.stringify({ authToken: expected }), 'utf8');
    const oldEnv = {
      KJL_API_TOKEN: process.env.KJL_API_TOKEN,
      KJL_API_TOKEN_FILE: process.env.KJL_API_TOKEN_FILE,
      APPDATA: process.env.APPDATA,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
    };
    try {
      delete process.env.KJL_API_TOKEN;
      delete process.env.KJL_API_TOKEN_FILE;
      process.env.APPDATA = tmpAppData;
      process.env.LOCALAPPDATA = tmpLocal;
      process.env.XDG_CONFIG_HOME = tmpLocal;
      const got = loadOrCreateLocalApiToken(path.join(tmpRoot, 'repo-copy'));
      assert.equal(got, expected);
    } finally {
      for (const [k, v] of Object.entries(oldEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  await test('Découverte multi-sessions AutoCAD et bascule session + DWG sur ports consécutifs', async () => {
    const startMultiSession = (targetStr, initialDocs, isFg) => new Promise((resolve, reject) => {
      let docs = initialDocs.map(d => ({ ...d }));
      let focused = isFg;
      let lastActivity = isFg ? 2000 : 1000;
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
          if (p !== '/health' && req.headers[DEFAULT_AUTH_HEADER.toLowerCase()] !== 'kjl_multi_secret_123') {
            return send(401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'bad token' } });
          }
          if (req.method === 'GET' && p === '/health') {
            return send(200, {
              ok: true, simulated: false, appId: DEFAULT_APP_ID, service: DEFAULT_BUNDLE_NAME,
              version: '3.0.0', target: targetStr, host: '127.0.0.1', port: srv.address().port,
              pid: srv.address().port, isForeground: focused, lastActivityUtcMs: lastActivity,
            });
          }
          if (req.method === 'GET' && p === '/api/v1/documents') {
            const active = docs.find(d => d.isActive) || docs[0];
            return send(200, {
              ok: true, simulated: false, pid: srv.address().port, target: targetStr,
              isForeground: focused, lastActivityUtcMs: lastActivity,
              activeDocument: active ? active.name : '', activeIdentity: active ? active.identity : '',
              count: docs.length, names: docs.map(d => d.name), documents: docs,
            });
          }
          if (req.method === 'POST' && p === '/api/v1/document/switch') {
            const body = raw.trim() ? JSON.parse(raw) : {};
            const target = docs.find(d => (body.identity && d.identity === body.identity) || (body.name && d.name === body.name));
            if (!target) return send(400, { ok: false, error: { code: 'NOT_FOUND', message: 'doc absent' } });
            docs = docs.map(d => ({ ...d, isActive: d.name === target.name }));
            if (body.focusWindow) focused = true;
            lastActivity = Date.now();
            return send(200, { ok: true, simulated: false, switched: true, focused, document: target });
          }
          if (req.method === 'POST' && p === '/api/v1/session/focus') {
            focused = true;
            lastActivity = Date.now();
            const active = docs.find(d => d.isActive);
            return send(200, { ok: true, simulated: false, focused: true, activeDocument: active ? active.name : '' });
          }
          return send(404, { ok: false, error: { code: 'NOT_FOUND', message: p } });
        });
      });
      srv.on('error', reject);
      srv.listen(0, '127.0.0.1', () => resolve({
        port: srv.address().port,
        getActive: () => docs.find(d => d.isActive)?.name,
        close: () => new Promise(r => srv.close(r)),
      }));
    });

    const s2025 = await startMultiSession('R25.0 (2025 / net8.0-windows)', [
      { name: 'PLAN_2025_A.dwg', path: 'C:\\CAD\\PLAN_2025_A.dwg', identity: '{2025-A}', isReadOnly: false, isActive: true },
      { name: 'COUPES_2025.dwg', path: 'C:\\CAD\\COUPES_2025.dwg', identity: '{2025-B}', isReadOnly: true, isActive: false },
    ], false);
    const s2027 = await startMultiSession('R26.0 (2027 / net10.0-windows)', [
      { name: 'PROJET_2027.dwg', path: 'C:\\CAD\\PROJET_2027.dwg', identity: '{2027-A}', isReadOnly: false, isActive: true },
    ], true);

    try {
      const cfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', port: s2025.port, authToken: 'kjl_multi_secret_123' };
      const disc = await discoverLiveSessions(cfg, false, { ports: [s2025.port, s2027.port], timeoutMs: 1200 });
      assert.equal(disc.sessions.length, 2);
      assert.equal(disc.sessions[0].year, 2027);
      assert.equal(disc.sessions[1].year, 2025);
      assert.equal(disc.sessions[1].documents.length, 2);
      assert.equal(disc.inventoryAvailable, false);
      assert.equal(disc.installedVersions.length, 0);
      assert.equal(disc.flaskReachable, undefined, 'Flask non interrogé : ne pas prétendre hors-ligne');

      const swDoc = await switchLiveSessionDocument(cfg, s2025.port, { name: 'COUPES_2025.dwg', identity: '{2025-B}' }, false);
      assert.equal(swDoc.ok, true);
      assert.equal(swDoc.switchedDoc, 'COUPES_2025.dwg');
      assert.equal(s2025.getActive(), 'COUPES_2025.dwg');

      const focusOnly = await switchLiveSessionDocument(cfg, s2027.port, undefined, false);
      assert.equal(focusOnly.ok, true);
      assert.equal(focusOnly.focused, true);
    } finally {
      await Promise.all([s2025.close(), s2027.close()]);
    }
  });

  await test('discoverLiveSessions agrège sessions Bridge + AutoCAD sans bridge via Flask', async () => {
    const flaskMock = await new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/api/bridge/sessions') {
          assert.equal(req.headers[DEFAULT_AUTH_HEADER.toLowerCase()], 'kjl_flask_secret_456');
          const body = JSON.stringify({
            ok: true,
            simulated: false,
            sessions: [{
              port: 5280, pid: 1001, appId: DEFAULT_APP_ID, service: DEFAULT_BUNDLE_NAME,
              version: '3.0.0', target: 'R25.1 (2026 / net8.0-windows)', year: 2026,
              isForeground: true, lastActivityUtcMs: 2000, authFailed: false,
              activeDocument: 'ARCHI.dwg', activeIdentity: 'ID1',
              documents: [{ name: 'ARCHI.dwg', path: 'C:\\ARCHI.dwg', identity: 'ID1', isReadOnly: false, isActive: true }],
            }],
            conflicts: [],
            unbridgedProcesses: [{
              pid: 2002, name: 'acad', exePath: 'C:\\Program Files\\Autodesk\\AutoCAD 2024\\acad.exe',
              title: 'Autodesk AutoCAD 2024 - [MEP.dwg]', year: 2024, isLt: false,
              supported: true, pluginForThisVersion: false, inferredDocument: 'MEP.dwg',
            }],
            installedVersions: [{
              year: 2024, series: 'R24.3', name: 'AutoCAD 2024',
              exePath: 'C:\\Program Files\\Autodesk\\AutoCAD 2024\\acad.exe',
              exeExists: true, supported: true, isLt: false, pluginForThisVersion: false, runningInstances: 1,
            }],
          });
          res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
          res.end(body);
          return;
        }
        res.writeHead(404);
        res.end();
      });
      srv.on('error', reject);
      srv.listen(0, '127.0.0.1', () => resolve({
        port: srv.address().port,
        close: () => new Promise(r => srv.close(r)),
      }));
    });

    try {
      const cfg = {
        ...DEFAULT_BRIDGE_SETTINGS,
        runMode: 'live',
        viaFlask: false,
        flaskPort: flaskMock.port,
        authToken: 'kjl_flask_secret_456',
      };
      const res = await discoverLiveSessions(cfg, false, { timeoutMs: 1200, force: true });
      assert.equal(res.sessions.length, 1);
      assert.equal(res.sessions[0].activeDocument, 'ARCHI.dwg');
      assert.equal(res.unbridgedProcesses.length, 1);
      assert.equal(res.unbridgedProcesses[0].inferredDocument, 'MEP.dwg');
      assert.equal(res.installedVersions.length, 1);
      assert.equal(res.inventoryAvailable, true);
    } finally {
      await flaskMock.close();
    }
  });

  await test('discoverLiveSessions signale un inventaire indisponible quand Flask répond sans installedVersions', async () => {
    const flaskMock = await new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/api/bridge/sessions') {
          const body = JSON.stringify({ ok: true, simulated: false, sessions: [], conflicts: [], unbridgedProcesses: [] });
          res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
          res.end(body);
          return;
        }
        res.writeHead(404);
        res.end();
      });
      srv.on('error', reject);
      srv.listen(0, '127.0.0.1', () => resolve({
        port: srv.address().port,
        close: () => new Promise(r => srv.close(r)),
      }));
    });
    try {
      const cfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', viaFlask: false, flaskPort: flaskMock.port, authToken: 'kjl_flask_secret_456' };
      const res = await discoverLiveSessions(cfg, false, { timeoutMs: 1200, force: false });
      assert.equal(res.flaskReachable, true);
      assert.equal(res.inventoryAvailable, false);
      assert.equal(res.installedVersions.length, 0);
    } finally {
      await flaskMock.close();
    }
  });

  await test('discoverLiveSessions en repli direct ne prétend pas un inventaire vide disponible', async () => {
    const res = await discoverLiveSessions(
      { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', viaFlask: true, flaskPort: 1, authToken: 'kjl_flask_secret_456' },
      true,
      { timeoutMs: 300, skipDirectRangeScan: true },
    );
    assert.equal(res.flaskReachable, false);
    assert.equal(res.inventoryAvailable, false);
    assert.deepEqual(res.installedVersions, []);
    assert.deepEqual(res.sessions, []);
  });

  await test('Sécurité frontend : origines locales strictes, regex utilisateur bornées, validation sync DTO', async () => {
    assert.deepEqual(
      sanitizeAllowedOrigins([
        'http://localhost:3000',
        'http://127.0.0.1:5173',
        'https://localhost:3000',
        'http://localhost:9999',
        'http://user:pass@localhost:3000',
        'http://localhost:3000/path',
      ]),
      ['http://localhost:3000', 'http://127.0.0.1:5173'],
    );
    assert.deepEqual(migrateLegacyBridgeSettings({ allowedOrigins: ['https://localhost:3000', 'http://localhost:9999'] }).allowedOrigins,
      ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:5173', 'http://127.0.0.1:5173']);

    const invalid = applyBricksToEntities(INITIAL_ENTITIES, [makeBrick('sel.filterSub', { field: 'layer', op: 'regex', value: '(' }, 'warn')], { layers: INITIAL_LAYERS });
    assert.equal(invalid.hasWarning, true);
    assert.equal(invalid.traces[0].status, 'warn');
    assert.equal(invalid.entities.length, INITIAL_ENTITIES.length);
    const redos = applyBricksToEntities(INITIAL_ENTITIES, [makeBrick('sel.filterSub', { field: 'layer', op: 'regex', value: '(a+)+$' }, 'warn')], { layers: INITIAL_LAYERS });
    assert.equal(redos.hasWarning, true);
    assert.ok(redos.traces[0].summary.includes('ReDoS'));

    const optNode = {
      id: 'rx1', defId: 'sel.all', x: 0, y: 0, params: {},
      bricks: [makeBrick('sel.caseRegex', { regex: '(' })],
      state: 'idle', outputs: {}, inputs: {},
    };
    const optRes = await executeNodeAsync(optNode, [], new Map(), { entities: INITIAL_ENTITIES, layers: INITIAL_LAYERS, simulation: true });
    assert.equal(optRes.hasWarning, true);
    assert.ok(optRes.brickTraces.some(t => t.status === 'warn' && t.brickId === 'sel.filterSub'));
    assert.equal(optRes.outputs.selection.count, INITIAL_ENTITIES.length);

    let malformed = true;
    const badServer = await new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        const p = new URL(req.url, 'http://127.0.0.1').pathname;
        const send = (obj) => {
          const b = JSON.stringify(obj);
          res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(b), Connection: 'close' });
          res.end(b);
        };
        if (p === '/api/v1/document/active') return send({ ok: true, simulated: false, document: { name: 'BAD.dwg' } });
        if (p === '/api/v1/layers') return send({ ok: true, simulated: false, layers: [{ name: '0', colorIndex: 7, on: true }] });
        if (p === '/api/v1/blocks') return send({ ok: true, simulated: false, blocks: [] });
        if (p === '/api/v1/selection/query') {
          return send(malformed
            ? { ok: true, simulated: false, entities: 'not-an-array' }
            : { ok: true, simulated: false, entities: [
              { handle: 42, layer: '0', x: 1 },
              { handle: 'AB12', type: 'LINE', layer: '0', x: 'NaN', y: '12.5', length: null },
            ] });
        }
        res.writeHead(404, { Connection: 'close' });
        res.end();
      });
      srv.on('error', reject);
      srv.listen(0, '127.0.0.1', () => resolve({ port: srv.address().port, close: () => new Promise(r => srv.close(r)) }));
    });
    try {
      const cfg = { ...DEFAULT_BRIDGE_SETTINGS, runMode: 'live', port: badServer.port, requireToken: false, authToken: '' };
      const bad = await syncDocumentFromLiveBridge(cfg, false);
      assert.equal(bad.ok, false);
      assert.ok(bad.error.includes('entities'));
      malformed = false;
      const ok = await syncDocumentFromLiveBridge(cfg, false);
      assert.equal(ok.ok, true);
      assert.equal(ok.snapshot.entities.length, 1);
      assert.equal(ok.snapshot.entities[0].handle, 'AB12');
      assert.equal(ok.snapshot.entities[0].x, 0);
      assert.equal(ok.snapshot.entities[0].y, 12.5);
      assert.equal(ok.snapshot.entities[0].length, 0);
    } finally {
      await badServer.close();
    }
  });

  await test('local-auth durci : rejette jeton hérité/trop court via env et fichier explicite', async () => {
    const { loadOrCreateLocalApiToken } = await import(pathToFileURL(path.resolve('scripts/local-auth.mjs')).href);
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kjl-auth-hard-'));
    const oldEnv = {
      KJL_API_TOKEN: process.env.KJL_API_TOKEN,
      KJL_API_TOKEN_FILE: process.env.KJL_API_TOKEN_FILE,
      APPDATA: process.env.APPDATA,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
    };
    try {
      process.env.APPDATA = path.join(tmpRoot, 'appdata');
      process.env.LOCALAPPDATA = path.join(tmpRoot, 'localappdata');
      process.env.XDG_CONFIG_HOME = path.join(tmpRoot, 'localappdata');
      delete process.env.KJL_API_TOKEN_FILE;
      process.env.KJL_API_TOKEN = 'kjl_autostudio_4d7a9c2e8f1b';
      assert.throws(() => loadOrCreateLocalApiToken(path.join(tmpRoot, 'repo')), /KJL_API_TOKEN invalide/);
      process.env.KJL_API_TOKEN = 'kjl_trop_court';
      assert.throws(() => loadOrCreateLocalApiToken(path.join(tmpRoot, 'repo')), /KJL_API_TOKEN invalide/);
      delete process.env.KJL_API_TOKEN;
      const explicit = path.join(tmpRoot, 'explicit-token');
      fs.writeFileSync(explicit, 'kjl_autostudio_4d7a9c2e8f1b\n', 'utf8');
      process.env.KJL_API_TOKEN_FILE = explicit;
      assert.throws(() => loadOrCreateLocalApiToken(path.join(tmpRoot, 'repo')), /Jeton local invalide/);
      fs.rmSync(explicit);
      const fresh = loadOrCreateLocalApiToken(path.join(tmpRoot, 'repo'));
      assert.ok(fresh.length >= 32 && fresh !== 'kjl_autostudio_4d7a9c2e8f1b');
      assert.equal(loadOrCreateLocalApiToken(path.join(tmpRoot, 'repo')), fresh);
    } finally {
      for (const [k, v] of Object.entries(oldEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  // ---------- Jumeau numérique + dry-run prédictif ----------
  const twinBaseEntities = () => [
    { handle: 'A1', type: 'LINE', layer: 'STRUCTURE', x: 0, y: 0, z: 0, length: 10, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
    { handle: 'B2', type: 'INSERT', layer: 'ARCHI', block: 'PT-A1', x: 50, y: 50, z: 0, length: 0, area: 0, color: '#fff', lt: 'Continuous', mark: 'PT-1', rot: 0 },
    { handle: 'C3', type: 'LINE', layer: 'ELECTRICITE', x: 20, y: 20, z: 0, length: 5, area: 0, color: '#fff', lt: 'Continuous', rot: 0 },
  ];
  const twinBaseLayers = () => [
    { name: 'STRUCTURE', color: '#f00', on: true, locked: false, frozen: false, count: 1 },
    { name: 'ARCHI', color: '#0f0', on: true, locked: false, frozen: false, count: 1 },
    { name: 'ELECTRICITE', color: '#00f', on: true, locked: true, frozen: false, count: 1 },
  ];
  const twinDoc = () => ({
    name: 'TEST_JUMEAU.dwg', path: 'C:\\Plans\\TEST_JUMEAU.dwg', identity: 'ID-TWIN-1',
    units: 'Millimètres', layout: 'Model', isLive: false,
    extentsMin: { x: 0, y: 0, z: 0 }, extentsMax: { x: 200, y: 200, z: 0 },
  });
  const twinNode = (id, defId, params = {}) => ({ id, defId, x: 0, y: 0, params, state: 'idle', outputs: {}, inputs: {} });
  const twinEdge = (from, fromPort, to, toPort) => ({ id: `e_${from}_${to}`, from, fromPort, to, toPort });

  await test('jumeau numérique : capture immuable, clonage et empreinte stable', async () => {
    const source = twinBaseEntities();
    const snap = captureDigitalTwin({ entities: source, layers: twinBaseLayers(), blocks: [], document: twinDoc(), source: 'live' });
    const fp = snap.fingerprint;
    source[0].x = 999;
    assert.equal(snap.entities[0].x, 0, 'le snapshot ne doit pas partager les références');
    assert.equal(snap.fingerprint, fp);
    assert.equal(snap.source, 'live');
    const changed = twinBaseEntities();
    changed[0].x = 42;
    assert.notEqual(
      fingerprintTwinData({ entities: changed, layers: twinBaseLayers(), blocks: [], document: twinDoc() }),
      fingerprintTwinData({ entities: twinBaseEntities(), layers: twinBaseLayers(), blocks: [], document: twinDoc() }),
    );
    const demo = captureDigitalTwin({ entities: twinBaseEntities(), layers: twinBaseLayers(), blocks: [], document: twinDoc() });
    assert.equal(demo.source, 'demo');
  });

  await test('jumeau numérique : simulation locale prédit déplacement + changement de calque sans muter le snapshot', async () => {
    const snap = captureDigitalTwin({ entities: twinBaseEntities(), layers: twinBaseLayers(), blocks: [], document: twinDoc(), source: 'live' });
    const nodes = [
      twinNode('s', 'sel.byLayer', { layer: 'STRUCTURE' }),
      twinNode('m', 'mod.move', { 'in:dx': 100, 'in:dy': 0 }),
      twinNode('c', 'mod.changeLayer', { layer: 'ARCHI' }),
    ];
    const edges = [twinEdge('s', 'selection', 'm', 'entities'), twinEdge('m', 'entities', 'c', 'entities')];
    const rep = await simulateWorkflowOnTwin({ nodes, edges, snapshot: snap, workflowVars: [], subWorkflows: [] });
    assert.equal(rep.ok, true, JSON.stringify(rep.conflicts));
    assert.equal(rep.source, 'live');
    assert.equal(rep.changes.added.length, 0);
    assert.equal(rep.changes.removed.length, 0);
    assert.equal(rep.changes.modified.length, 1);
    const mod = rep.changes.modified[0];
    assert.equal(mod.handle, 'A1');
    assert.ok(mod.fields.includes('x') && mod.fields.includes('layer'));
    assert.equal(mod.before.x, 0);
    assert.equal(mod.after.x, 100);
    assert.equal(mod.after.layer, 'ARCHI');
    assert.equal(rep.finalEntities.find(e => e.handle === 'A1').x, 100);
    assert.equal(snap.entities.find(e => e.handle === 'A1').x, 0, 'snapshot immuable');
    assert.equal(rep.steps.length, 3);
    assert.ok(rep.steps.every(s => s.status === 'ok'));
    assert.equal(rep.riskScore, 0);
    assert.equal(rep.riskLevel, 'faible');
  });

  await test('jumeau numérique : suppression destructive prédite et retirée du résultat final', async () => {
    const snap = captureDigitalTwin({ entities: twinBaseEntities(), layers: twinBaseLayers(), blocks: [], document: twinDoc(), source: 'live' });
    const nodes = [twinNode('s', 'sel.byLayer', { layer: 'STRUCTURE' }), twinNode('e', 'mod.erase')];
    const edges = [twinEdge('s', 'selection', 'e', 'entities')];
    const rep = await simulateWorkflowOnTwin({ nodes, edges, snapshot: snap });
    assert.equal(rep.ok, true);
    assert.equal(rep.changes.removed.length, 1);
    assert.equal(rep.changes.removed[0].handle, 'A1');
    assert.equal(rep.finalEntities.some(e => e.handle === 'A1'), false);
    const c = rep.conflicts.find(x => x.code === 'TWIN-DESTRUCTIVE');
    assert.ok(c, 'conflit destructif attendu');
    assert.equal(c.severity, 'warning');
    assert.deepEqual(c.handles, ['A1']);
  });

  await test('jumeau numérique : calque verrouillé et hors limites signalés', async () => {
    const snap = captureDigitalTwin({ entities: twinBaseEntities(), layers: twinBaseLayers(), blocks: [], document: twinDoc(), source: 'live' });
    const lockedRep = await simulateWorkflowOnTwin({
      nodes: [twinNode('s', 'sel.byLayer', { layer: 'ELECTRICITE' }), twinNode('m', 'mod.move', { 'in:dx': 10, 'in:dy': 0 })],
      edges: [twinEdge('s', 'selection', 'm', 'entities')],
      snapshot: snap,
    });
    const locked = lockedRep.conflicts.find(c => c.code === 'TWIN-LAYER-LOCKED');
    assert.ok(locked);
    assert.deepEqual(locked.handles, ['C3']);

    const boundsRep = await simulateWorkflowOnTwin({
      nodes: [twinNode('s', 'sel.byLayer', { layer: 'STRUCTURE' }), twinNode('m', 'mod.move', { 'in:dx': 500, 'in:dy': 0 })],
      edges: [twinEdge('s', 'selection', 'm', 'entities')],
      snapshot: snap,
    });
    const oob = boundsRep.conflicts.find(c => c.code === 'TWIN-OUT-OF-BOUNDS');
    assert.ok(oob);
    assert.deepEqual(oob.handles, ['A1']);
  });

  await test('jumeau numérique : calque cible inexistant = erreur bloquante', async () => {
    const snap = captureDigitalTwin({ entities: twinBaseEntities(), layers: twinBaseLayers(), blocks: [], document: twinDoc(), source: 'live' });
    const rep = await simulateWorkflowOnTwin({
      nodes: [twinNode('s', 'sel.byLayer', { layer: 'STRUCTURE' }), twinNode('c', 'mod.changeLayer', { layer: 'GHOST' })],
      edges: [twinEdge('s', 'selection', 'c', 'entities')],
      snapshot: snap,
    });
    assert.equal(rep.ok, false);
    assert.ok(rep.counts.errors >= 1);
    assert.ok(rep.conflicts.some(c => c.code === 'TWIN-LAYER-MISSING' && c.severity === 'error'));
    assert.ok(rep.riskScore >= 25);
  });

  await test('jumeau numérique : cycle, variable manquante, sélection vide et source démo', async () => {
    const snap = captureDigitalTwin({ entities: twinBaseEntities(), layers: twinBaseLayers(), blocks: [], document: twinDoc(), source: 'live' });
    const cycleRep = await simulateWorkflowOnTwin({
      nodes: [twinNode('a', 'sel.all'), twinNode('b', 'mod.move')],
      edges: [twinEdge('a', 'selection', 'b', 'entities'), twinEdge('b', 'entities', 'a', 'document')],
      snapshot: snap,
    });
    assert.equal(cycleRep.ok, false);
    assert.ok(cycleRep.conflicts.some(c => c.code === 'TWIN-CYCLE' && c.severity === 'error'));
    assert.equal(cycleRep.riskScore, 70);

    const warnRep = await simulateWorkflowOnTwin({
      nodes: [twinNode('s', 'sel.byLayer', { layer: 'INCONNU' }), twinNode('m', 'mod.move', { 'in:dx': '${MISSING_VAR}' })],
      edges: [twinEdge('s', 'selection', 'm', 'entities')],
      snapshot: snap,
      workflowVars: [{ id: 'v1', name: 'AUTRE', type: 'String', value: 'x' }],
    });
    assert.ok(warnRep.conflicts.some(c => c.code === 'TWIN-EMPTY-SELECTION'));
    assert.ok(warnRep.conflicts.some(c => c.code === 'TWIN-EMPTY-INPUT'));
    assert.ok(warnRep.conflicts.some(c => c.code === 'TWIN-VAR'));

    const demoSnap = captureDigitalTwin({ entities: twinBaseEntities(), layers: twinBaseLayers(), blocks: [], document: twinDoc() });
    const demoRep = await simulateWorkflowOnTwin({ nodes: [], edges: [], snapshot: demoSnap });
    assert.equal(demoRep.ok, true);
    assert.ok(demoRep.conflicts.some(c => c.code === 'TWIN-DEMO' && c.severity === 'warning'));
    assert.equal(demoRep.riskLevel, 'faible');
  });

  // ==================== WORKFLOW MINER ====================
  const minerNode = (id, defId, params = {}, bricks = []) => ({ id, defId, x: 0, y: 0, params, bricks, state: 'idle', outputs: {}, inputs: {} });
  const minerEdge = (from, fromPort, to, toPort) => ({ id: `e_${from}_${to}`, from, fromPort, to, toPort });
  const minerChainNodes = () => [
    minerNode('d', 'doc.active'),
    minerNode('s', 'sel.byLayer', { layer: 'STRUCTURE' }, [{ id: 'b1', brickId: 'sel.space', enabled: true, params: { space: 'Model' } }]),
    minerNode('c', 'mod.changeLayer', { layer: 'ARCHI' }),
    minerNode('q', 'qa.audit'),
  ];
  const minerChainEdges = () => [
    minerEdge('d', 'document', 's', 'document'),
    minerEdge('s', 'selection', 'c', 'entities'),
    minerEdge('c', 'entities', 'q', 'entities'),
  ];
  const minerObs = (nodes, edges, extra = {}) => buildMinerObservation({
    nodes, edges, ok: nodes.length, fail: 0, simulated: true, live: false, trigger: 'all', ...extra,
  });

  await test('workflow miner : observation topologique, transitions, briques et assainissement des paramètres', () => {
    const nodes = minerChainNodes();
    nodes[1].params.note = 'x'.repeat(200);
    const obs = minerObs(nodes, minerChainEdges(), { executedIds: ['d', 's', 'c', 'q'] });
    assert.ok(obs);
    assert.equal(obs.status, 'ok');
    assert.equal(obs.okCount, 4);
    assert.equal(obs.trigger, 'all');
    assert.equal(obs.simulated, true);
    assert.equal(obs.live, false);
    assert.deepEqual(obs.sequence, ['doc.active', 'sel.byLayer', 'mod.changeLayer', 'qa.audit']);
    assert.equal(obs.transitions.length, 3);
    assert.deepEqual(obs.transitions[1], { fromDefId: 'sel.byLayer', fromPort: 'selection', toDefId: 'mod.changeLayer', toPort: 'entities' });
    assert.equal(obs.nodes[1].params.note, undefined, 'les chaînes > 160 caractères doivent être ignorées');
    assert.equal(obs.nodes[1].params.layer, 'STRUCTURE');
    assert.equal(obs.nodes[1].bricks[0].brickId, 'sel.space');
    assert.equal(obs.nodes[1].bricks[0].params.space, 'Model');

    const subset = minerObs(minerChainNodes(), minerChainEdges(), { executedIds: ['s', 'c'], ok: 1, fail: 1 });
    assert.equal(subset.status, 'partial');
    assert.deepEqual(subset.sequence, ['sel.byLayer', 'mod.changeLayer']);
    assert.equal(subset.transitions.length, 1);

    const failed = minerObs(minerChainNodes(), minerChainEdges(), { ok: 0, fail: 4 });
    assert.equal(failed.status, 'failed');
    assert.equal(minerObs([], [], {}), null, 'aucun nœud exécuté = aucune observation');
  });

  await test('workflow miner : persistance locale tolérante (quota, JSON invalide, borne, effacement)', () => {
    const prevStorage = globalThis.localStorage;
    const store = new Map();
    const mock = {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => { store.delete(k); },
    };
    globalThis.localStorage = mock;
    try {
      const base = minerObs(minerChainNodes(), minerChainEdges());
      let list = [];
      for (let i = 0; i < MAX_MINER_OBSERVATIONS + 5; i++) list = appendMinerObservation(list, base);
      assert.equal(list.length, MAX_MINER_OBSERVATIONS);
      saveMinerObservations(list);
      const loaded = loadMinerObservations();
      assert.equal(loaded.length, MAX_MINER_OBSERVATIONS);
      assert.ok(store.has(MINER_STORAGE_KEY));
      clearStoredMinerObservations();
      assert.equal(store.has(MINER_STORAGE_KEY), false);
      assert.deepEqual(loadMinerObservations(), []);
      store.set(MINER_STORAGE_KEY, '{not-json');
      assert.deepEqual(loadMinerObservations(), []);
      store.set(MINER_STORAGE_KEY, JSON.stringify([{ bad: true }, base]));
      assert.equal(loadMinerObservations().length, 1, 'les entrées corrompues sont filtrées');
    } finally {
      if (prevStorage === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = prevStorage;
    }
  });

  await test('workflow miner : extraction des motifs, confiance et paramètres appris', () => {
    const okObs = minerObs(minerChainNodes(), minerChainEdges());
    const partialObs = minerObs(minerChainNodes(), minerChainEdges(), { ok: 3, fail: 1 });
    const stats = mineObservations([okObs, okObs, partialObs]);
    assert.equal(stats.totalRuns, 3);
    assert.equal(stats.successfulRuns, 2);
    const tr = stats.transitions.find(t => t.fromDefId === 'sel.byLayer' && t.toDefId === 'mod.changeLayer');
    assert.ok(tr);
    assert.equal(tr.count, 3);
    assert.equal(tr.success, 2);
    assert.ok(Math.abs(tr.successRate - 2 / 3) < 1e-9);
    assert.ok(tr.score > 0.5 && tr.score <= 1);
    assert.equal(stats.paramsByDef.get('mod.changeLayer').layer, 'ARCHI');
    const brick = stats.bricks.find(b => b.defId === 'sel.byLayer' && b.brickId === 'sel.space');
    assert.ok(brick);
    assert.equal(brick.count, 3);
    assert.equal(brick.params.space, 'Model');
    const seq = stats.sequences.find(s => s.key === 'doc.active>sel.byLayer>mod.changeLayer>qa.audit');
    assert.ok(seq);
    assert.equal(seq.count, 3);
    assert.ok(stats.sequences.some(s => s.sequence.length === 2));
  });

  await test('workflow miner : suggestions contextuelles (nœud suivant, brique, chaîne) et déduplication', () => {
    const observations = [
      minerObs(minerChainNodes(), minerChainEdges()),
      minerObs(minerChainNodes(), minerChainEdges()),
      minerObs(minerChainNodes(), minerChainEdges(), { ok: 4, fail: 0 }),
    ];
    const nodes = [minerNode('d', 'doc.active'), minerNode('s', 'sel.byLayer', { layer: 'STRUCTURE' })];
    const edges = [minerEdge('d', 'document', 's', 'document')];
    const result = buildMinerSuggestions({ observations, nodes, edges, selectedId: 's' });
    assert.equal(result.totalRuns, 3);
    assert.equal(result.successfulRuns, 3);
    assert.ok(result.patterns.transitions >= 3);
    assert.ok(result.patterns.bricks >= 1);
    assert.ok(result.patterns.sequences >= 1);

    const next = result.suggestions.find(s => s.kind === 'next-node' && s.action.type === 'add-node' && s.action.defId === 'mod.changeLayer');
    assert.ok(next, 'le nœud suivant appris doit être proposé');
    assert.equal(next.action.anchorNodeId, 's');
    assert.equal(next.action.fromPort, 'selection');
    assert.equal(next.action.toPort, 'entities');
    assert.equal(next.action.params.layer, 'ARCHI');
    assert.ok(next.confidence >= 90, `confiance élevée attendue, reçu ${next.confidence}`);

    const brick = result.suggestions.find(s => s.kind === 'brick');
    assert.ok(brick);
    assert.equal(brick.action.type, 'add-brick');
    assert.equal(brick.action.brickId, 'sel.space');
    assert.equal(brick.action.params.space, 'Model');

    const chain = result.suggestions.find(s => s.kind === 'chain');
    assert.ok(chain, 'la chaîne apprise depuis le nœud sélectionné doit être proposée');
    assert.equal(chain.action.type, 'add-chain');
    assert.equal(chain.action.anchorNodeId, 's');
    assert.deepEqual(chain.action.steps.map(st => st.defId), ['mod.changeLayer', 'qa.audit']);
    assert.equal(chain.action.links.length, 1);
    assert.equal(chain.action.anchorLink.fromPort, 'selection');
    assert.equal(chain.action.anchorLink.toPort, 'entities');

    const results = [...result.suggestions].sort((a, b) => b.score - a.score);
    assert.ok(results.every((s, i) => i === 0 || results[i - 1].score >= s.score), 'tri par score décroissant');

    const withEdge = [...edges, minerEdge('s', 'selection', 'c', 'entities')];
    const withTarget = [...nodes, minerNode('c', 'mod.changeLayer', { layer: 'ARCHI' })];
    const deduped = buildMinerSuggestions({ observations, nodes: withTarget, edges: withEdge, selectedId: 's' });
    assert.equal(deduped.suggestions.some(s => s.kind === 'next-node' && s.action.type === 'add-node' && s.action.defId === 'mod.changeLayer'), false);
    assert.equal(deduped.suggestions.some(s => s.kind === 'chain' && s.action.type === 'add-chain' && s.action.steps[0].defId === 'mod.changeLayer'), false);
  });

  await test('workflow miner : heuristiques de départ sans historique ni nœud sélectionné', () => {
    const empty = buildMinerSuggestions({ observations: [], nodes: [], edges: [], selectedId: null });
    assert.equal(empty.totalRuns, 0);
    const starter = empty.suggestions.find(s => s.kind === 'heuristic' && s.action.type === 'add-chain');
    assert.ok(starter, 'un workflow de départ est proposé sur canvas vide');
    assert.deepEqual(starter.action.steps.map(st => st.defId), ['doc.active', 'sel.byLayer', 'mod.changeLayer', 'qa.audit']);
    assert.equal(starter.action.links.length, 3);
    assert.equal(starter.action.anchorNodeId, undefined);
    assert.ok(starter.confidence < 50);

    const nodes = [minerNode('s', 'selection', {})];
    nodes[0].defId = 'sel.byLayer';
    const contextual = buildMinerSuggestions({ observations: [], nodes, edges: [], selectedId: 's' });
    const next = contextual.suggestions.find(s => s.kind === 'heuristic' && s.action.type === 'add-node');
    assert.ok(next);
    assert.equal(next.action.anchorNodeId, 's');
    assert.equal(next.action.defId, 'mod.changeLayer');
    assert.equal(next.action.fromPort, 'selection');
    assert.equal(next.action.toPort, 'entities');
  });

  console.log(`\nTOUS LES TESTS PASSENT : ${passed}/${passed}`);
} finally {
  fs.rmSync(outdir, { recursive: true, force: true });
}
