using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Colors;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.EditorInput;
using Autodesk.AutoCAD.Geometry;
using Autodesk.AutoCAD.PlottingServices;
using KJL.AutomationStudio.Bridge.Core;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace KJL.AutomationStudio.Bridge.Services
{
    /// <summary>
    /// Implementation native AutoCAD .NET (contrat v1.2 — AutoCAD 2015 R20.0 -> 2027 R26.0).
    /// Supporte les briques d'options AutoCAD (SELECT/OVERKILL/OSNAP/COPY/ARRAY/ROTATE/SCALE/MIRROR/CHPROP/AUDIT)
    /// et l'execution de pipelines atomiques (ExecutePipeline) sous un unique LockDocument + Transaction englobante.
    /// </summary>
    public sealed class CadBridgeService : ICadBridgeService
    {
        private readonly IBridgeDispatcher _dispatcher;
        private readonly BridgeConfig _config;
        private const int MaxQueryScanEntities = 20000;
        private const int MaxQueryMatches = 5000;
        private const int BatchTimeBudgetMs = 45000;
        private const int BatchYieldEveryEntities = 250;

        public CadBridgeService() : this(null, null) { }

        public CadBridgeService(IBridgeDispatcher dispatcher) : this(dispatcher, null) { }

        public CadBridgeService(IBridgeDispatcher dispatcher, BridgeConfig config)
        {
            _dispatcher = dispatcher;
            _config = config;
        }

        private bool IsCancellationRequested()
        {
            var ctx = _dispatcher as IBridgeOperationContext;
            return ctx != null && ctx.IsCancellationRequested;
        }

        private void EnsureOperationActive()
        {
            if (IsCancellationRequested())
                throw new OperationCanceledException("Operation annulee avant validation (delai imparti depasse).");
        }

        private void SafeCommit(Transaction tr)
        {
            if (tr == null) return;
            EnsureOperationActive();
            tr.Commit();
        }

        private void EnsureBatchActive(Stopwatch batchSw)
        {
            if (batchSw != null && batchSw.ElapsedMilliseconds >= BatchTimeBudgetMs)
                throw new OperationCanceledException("Budget de traitement batch depasse (" + BatchTimeBudgetMs + " ms).");
            EnsureOperationActive();
        }

        public Dictionary<string, object> RunSelfTest()
        {
            var checks = new List<Dictionary<string, object>>();
            bool allPassed = true;

            checks.Add(Check("runtime_loaded", true, "Assembly " + BridgeRuntimeInfo.TargetSeries + " v" + BridgeRuntimeInfo.Version));

            bool onMain = _dispatcher == null || _dispatcher.IsOnMainThread;
            if (!onMain) allPassed = false;
            checks.Add(Check("main_thread", onMain,
                "Thread courant=" + Thread.CurrentThread.ManagedThreadId +
                (_dispatcher != null ? " / MainThread=" + _dispatcher.MainThreadId : " (direct)")));

            Document doc = AcadApp.DocumentManager.MdiActiveDocument;
            if (doc == null)
            {
                checks.Add(Check("active_document", true, "Aucun DWG ouvert (session AutoCAD prete, tests DB ignores)."));
            }
            else
            {
                try
                {
                    using (doc.LockDocument())
                    {
                        string msHandle = "";
                        using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
                        {
                            var bt = (BlockTable)tr.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);
                            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);
                            msHandle = ms.Handle.Value.ToString("X", CultureInfo.InvariantCulture);

                            // Roundtrip Handle -> ObjectId (verifie l'adressage persistant sans exposer ObjectId)
                            ObjectId resolved;
                            long hv = long.Parse(msHandle, NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                            bool hOk = doc.Database.TryGetObjectId(new Handle(hv), out resolved) && resolved == ms.ObjectId;
                            if (!hOk) allPassed = false;
                            checks.Add(Check("document_lock_and_tx", true, "LockDocument + Transaction ForRead OK (ModelSpace Handle=" + msHandle + ")"));
                            checks.Add(Check("handle_roundtrip", hOk, hOk ? "Handle " + msHandle + " resolu avec succes" : "Echec TryGetObjectId"));
                            tr.Commit();
                        }

                        // Test reel d'ecriture + rollback (tr.Abort) : prouve que le DWG reste strictement intact.
                        if (doc.IsReadOnly)
                        {
                            checks.Add(Check("tx_rollback_integrity", true, "Document en lecture seule — test d'ecriture/rollback ignore."));
                        }
                        else
                        {
                            Handle tempHandle;
                            using (Transaction trWrite = doc.Database.TransactionManager.StartTransaction())
                            {
                                var bt = (BlockTable)trWrite.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);
                                var ms = (BlockTableRecord)trWrite.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);
                                var probe = new Line(Point3d.Origin, new Point3d(1.0, 1.0, 0.0));
                                ms.AppendEntity(probe);
                                trWrite.AddNewlyCreatedDBObject(probe, true);
                                tempHandle = probe.Handle;
                                trWrite.Abort();
                            }
                            ObjectId afterId;
                            bool stillExists = doc.Database.TryGetObjectId(tempHandle, out afterId) && !afterId.IsNull && !afterId.IsErased;
                            bool rbOk = !stillExists;
                            if (!rbOk) allPassed = false;
                            checks.Add(Check("tx_rollback_integrity", rbOk,
                                rbOk ? "Ecriture + tr.Abort() valide (0 entite residuelle dans le DWG)" : "Entite temporaire encore presente apres Abort()"));
                        }
                    }
                }
                catch (System.Exception ex)
                {
                    allPassed = false;
                    checks.Add(Check("document_lock_and_tx", false, ex.Message));
                }
            }

            // Roundtrip JSON interne (UTF-8, accents, flottants, tableaux)
            string sample = BridgeJson.Serialize(new Dictionary<string, object>
            {
                { "ping", "pong-éàç" }, { "val", 42.5 }, { "arr", new object[] { 1, true, null } }
            });
            var parsed = BridgeJson.ParseObject(sample);
            bool jsonOk = parsed.ContainsKey("ping") && Convert.ToString(parsed["ping"]) == "pong-éàç"
                && Math.Abs(GetDouble(parsed, "val", 0) - 42.5) < 1e-9;
            if (!jsonOk) allPassed = false;
            checks.Add(Check("json_roundtrip", jsonOk, jsonOk ? "BridgeJson RFC 8259 UTF-8 OK" : "Echec parse JSON"));

            return new Dictionary<string, object>
            {
                { "ok", allPassed },
                { "simulated", false },
                { "passed", allPassed },
                { "contractVersion", BridgeRuntimeInfo.ContractVersion },
                { "target", BridgeRuntimeInfo.TargetSeries },
                { "version", BridgeRuntimeInfo.Version },
                { "checks", checks }
            };
        }

        public Dictionary<string, object> GetActiveDocument()
        {
            Document doc = RequireDocument();
            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                Database db = doc.Database;
                var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
                var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);
                int count = 0;
                foreach (ObjectId id in ms)
                {
                    if (!id.IsErased) count++;
                }
                tr.Commit();

                string docPath = ResolveDocPath(doc);
                string docName = ResolveDocName(doc);
                SyncSessionCacheNow();

                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "simulated", false },
                    { "document", new Dictionary<string, object> {
                        { "name", docName },
                        { "path", docPath },
                        { "identity", db.FingerprintGuid },
                        { "versionGuid", db.VersionGuid },
                        { "units", db.Insunits.ToString() },
                        { "layout", LayoutManager.Current.CurrentLayout },
                        { "isReadOnly", doc.IsReadOnly },
                        { "modelSpaceCount", count },
                        { "extentsMin", Pt(db.Extmin) },
                        { "extentsMax", Pt(db.Extmax) }
                    }}
                };
            }
        }

        public Dictionary<string, object> GetLayers()
        {
            Document doc = RequireDocument();
            var layers = new List<Dictionary<string, object>>();
            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var lt = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);
                foreach (ObjectId id in lt)
                {
                    if (id.IsErased) continue;
                    var ltr = (LayerTableRecord)tr.GetObject(id, OpenMode.ForRead);
                    var row = new Dictionary<string, object>
                    {
                        { "handle", ltr.Handle.Value.ToString("X", CultureInfo.InvariantCulture) },
                        { "name", ltr.Name },
                        { "colorIndex", ltr.Color != null ? ltr.Color.ColorIndex : 7 },
                        { "on", !ltr.IsOff },
                        { "locked", ltr.IsLocked },
                        { "frozen", ltr.IsFrozen },
                        { "isPlottable", ltr.IsPlottable },
                        { "isCurrent", id == doc.Database.Clayer }
                    };
                    string trueColorHex = ColorToTrueColorHex(ltr.Color);
                    if (!string.IsNullOrEmpty(trueColorHex)) row["trueColor"] = trueColorHex;
                    layers.Add(row);
                }
                tr.Commit();
            }
            return new Dictionary<string, object> { { "ok", true }, { "simulated", false }, { "count", layers.Count }, { "layers", layers } };
        }

        public Dictionary<string, object> CreateLayer(Dictionary<string, object> req)
        {
            string name = GetString(req, "name", "").Trim();
            if (string.IsNullOrEmpty(name)) throw new ArgumentException("Parametre 'name' requis.");
            bool simulation = GetBool(req, "simulation", true);
            bool setCurrent = GetBool(req, "setCurrent", false);
            short colorIndex = (short)Math.Max(1, Math.Min(255, (int)GetDouble(req, "colorIndex", 4)));
            string trueColor = GetString(req, "trueColor", "").Trim();

            Document doc = RequireDocument();
            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var lt = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);
                if (lt.Has(name))
                {
                    EnsureOperationActive();
                    if (setCurrent && !simulation) doc.Database.Clayer = lt[name];
                    SafeCommit(tr);
                    return new Dictionary<string, object> { { "ok", true }, { "simulation", simulation }, { "created", false }, { "name", name }, { "message", "Calque deja existant." } };
                }
                if (simulation)
                {
                    tr.Abort();
                    return new Dictionary<string, object> { { "ok", true }, { "simulation", true }, { "created", false }, { "name", name } };
                }
                EnsureOperationActive();
                lt.UpgradeOpen();
                var ltr = new LayerTableRecord { Name = name, Color = BuildCadColor(colorIndex, trueColor) };
                ObjectId newId = lt.Add(ltr);
                tr.AddNewlyCreatedDBObject(ltr, true);
                if (setCurrent) doc.Database.Clayer = newId;
                string handle = ltr.Handle.Value.ToString("X", CultureInfo.InvariantCulture);
                SafeCommit(tr);
                return new Dictionary<string, object> { { "ok", true }, { "simulation", false }, { "created", true }, { "name", name }, { "handle", handle } };
            }
        }

        public Dictionary<string, object> SetLayerState(Dictionary<string, object> req)
        {
            string name = GetString(req, "name", "").Trim();
            if (string.IsNullOrEmpty(name)) throw new ArgumentException("Parametre 'name' requis.");
            bool simulation = GetBool(req, "simulation", true);

            Document doc = RequireDocument();
            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var lt = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);
                if (!lt.Has(name)) throw new ArgumentException("Calque introuvable : " + name);
                ObjectId lid = lt[name];
                var ltr = (LayerTableRecord)tr.GetObject(lid, simulation ? OpenMode.ForRead : OpenMode.ForWrite);
                if (!simulation)
                {
                    if (req.ContainsKey("on")) ltr.IsOff = !GetBool(req, "on", true);
                    if (req.ContainsKey("locked")) ltr.IsLocked = GetBool(req, "locked", false);
                    if (req.ContainsKey("frozen") && lid != doc.Database.Clayer) ltr.IsFrozen = GetBool(req, "frozen", false);
                    string trueColor = GetString(req, "trueColor", "").Trim();
                    if (HasNumber(req, "colorIndex") || !string.IsNullOrEmpty(trueColor))
                    {
                        short ci = HasNumber(req, "colorIndex")
                            ? (short)Math.Max(1, Math.Min(255, (int)GetDouble(req, "colorIndex", 7)))
                            : (short)(ltr.Color != null ? Math.Max(1, Math.Min(255, (int)ltr.Color.ColorIndex)) : 7);
                        ltr.Color = BuildCadColor(ci, trueColor);
                    }
                    if (GetBool(req, "setCurrent", false) && !ltr.IsFrozen) doc.Database.Clayer = lid;
                    SafeCommit(tr);
                }
                else tr.Abort();

                return new Dictionary<string, object>
                {
                    { "ok", true }, { "simulation", simulation }, { "name", name },
                    { "handle", ltr.Handle.Value.ToString("X", CultureInfo.InvariantCulture) }
                };
            }
        }

        public Dictionary<string, object> GetBlocks()
        {
            Document doc = RequireDocument();
            var blocks = new List<Dictionary<string, object>>();
            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var bt = (BlockTable)tr.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);
                foreach (ObjectId id in bt)
                {
                    if (id.IsErased) continue;
                    var btr = (BlockTableRecord)tr.GetObject(id, OpenMode.ForRead);
                    if (btr.IsLayout || btr.IsAnonymous) continue;
                    int refs = btr.GetBlockReferenceIds(true, false).Count;
                    if (btr.IsDynamicBlock)
                    {
                        foreach (ObjectId anonId in btr.GetAnonymousBlockIds())
                        {
                            if (anonId.IsErased) continue;
                            var anon = tr.GetObject(anonId, OpenMode.ForRead) as BlockTableRecord;
                            if (anon != null) refs += anon.GetBlockReferenceIds(true, false).Count;
                        }
                    }
                    var attrDefs = new List<Dictionary<string, object>>();
                    try
                    {
                        foreach (ObjectId subId in btr)
                        {
                            if (subId.IsErased) continue;
                            var ad = tr.GetObject(subId, OpenMode.ForRead) as AttributeDefinition;
                            if (ad == null) continue;
                            string tag = (ad.Tag ?? "").Trim();
                            if (tag.Length == 0) continue;
                            attrDefs.Add(new Dictionary<string, object>
                            {
                                { "tag", tag },
                                { "prompt", Convert.ToString(ad.Prompt, CultureInfo.InvariantCulture) ?? "" },
                                { "defaultValue", Convert.ToString(ad.TextString, CultureInfo.InvariantCulture) ?? "" },
                                { "constant", HasTruthyFlag(ad, new[] { "Constant", "IsConstant" }) },
                                { "invisible", HasTruthyFlag(ad, new[] { "Invisible", "IsInvisible" }) }
                            });
                        }
                    }
                    catch { }
                    blocks.Add(new Dictionary<string, object>
                    {
                        { "handle", btr.Handle.Value.ToString("X", CultureInfo.InvariantCulture) },
                        { "name", btr.Name },
                        { "count", refs },
                        { "isDynamic", btr.IsDynamicBlock },
                        { "isXref", btr.IsFromExternalReference },
                        { "unused", refs == 0 },
                        { "attributes", attrDefs }
                    });
                }
                tr.Commit();
            }
            return new Dictionary<string, object> { { "ok", true }, { "simulated", false }, { "count", blocks.Count }, { "blocks", blocks } };
        }

        public Dictionary<string, object> QuerySelection(Dictionary<string, object> req)
        {
            string logic = GetString(req, "logic", "AND").ToUpperInvariant();
            string space = GetString(req, "space", "Model");
            string handleFilter = GetString(req, "handle", "").Trim().ToUpperInvariant();
            string layer = GetString(req, "layer", "");
            string etype = GetString(req, "etype", "").ToUpperInvariant();
            string blockPrefix = GetString(req, "blockPrefix", "");
            string markContains = GetString(req, "markContains", "");
            string regexPattern = GetString(req, "regex", "");
            bool caseSensitive = GetBool(req, "caseSensitive", false);
            bool skipLocked = GetBool(req, "skipLocked", false);
            bool skipFrozen = GetBool(req, "skipFrozen", false);
            bool closedOnly = GetBool(req, "closedOnly", false);
            bool deduplicate = GetBool(req, "deduplicate", false);
            double tol = Math.Max(1e-6, GetDouble(req, "tolerance", 0.01));
            bool highlight = GetBool(req, "highlight", false);
            bool zoomTo = GetBool(req, "zoomTo", false);
            string sortBy = GetString(req, "sortBy", "");
            bool sortDesc = string.Equals(GetString(req, "sortDir", "ASC"), "DESC", StringComparison.OrdinalIgnoreCase);

            HashSet<string> excludeLayers = ParseCsvSet(req, "excludeLayers");
            HashSet<string> excludeTypes = ParseCsvSet(req, "excludeTypes");

            bool hasXMin = HasNumber(req, "xMin"); double xMin = GetDouble(req, "xMin", 0);
            bool hasXMax = HasNumber(req, "xMax"); double xMax = GetDouble(req, "xMax", 0);
            bool hasYMin = HasNumber(req, "yMin"); double yMin = GetDouble(req, "yMin", 0);
            bool hasYMax = HasNumber(req, "yMax"); double yMax = GetDouble(req, "yMax", 0);
            bool hasZMin = HasNumber(req, "zMin"); double zMin = GetDouble(req, "zMin", 0);
            bool hasZMax = HasNumber(req, "zMax"); double zMax = GetDouble(req, "zMax", 0);
            bool hasMinLen = HasNumber(req, "minLength"); double minLen = GetDouble(req, "minLength", 0);
            bool hasMaxLen = HasNumber(req, "maxLength"); double maxLen = GetDouble(req, "maxLength", 0);
            bool hasMinArea = HasNumber(req, "minArea"); double minArea = GetDouble(req, "minArea", 0);
            bool hasColor = HasNumber(req, "colorIndex"); int colorIdx = (int)GetDouble(req, "colorIndex", -1);
            int offset = Math.Max(0, (int)GetDouble(req, "offset", 0));
            int limit = Math.Max(1, Math.Min(5000, (int)GetDouble(req, "limit", 500)));

            StringComparison cmp = caseSensitive ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase;
            Regex rx = !string.IsNullOrEmpty(regexPattern)
                ? new Regex(regexPattern, caseSensitive ? RegexOptions.None : RegexOptions.IgnoreCase, TimeSpan.FromMilliseconds(250))
                : null;

            Document doc = RequireDocument();
            var matched = new List<Dictionary<string, object>>();
            var matchedIds = new List<ObjectId>();
            var seenKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            int skippedLockedCount = 0;
            int dedupRemoved = 0;
            int scanned = 0;
            bool truncated = false;

            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var lt = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);
                var bt = (BlockTable)tr.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);
                var spaces = new List<ObjectId>();
                if (string.Equals(space, "Paper", StringComparison.OrdinalIgnoreCase))
                    spaces.Add(bt[BlockTableRecord.PaperSpace]);
                else if (string.Equals(space, "All", StringComparison.OrdinalIgnoreCase) || string.Equals(space, "Tous", StringComparison.OrdinalIgnoreCase))
                {
                    spaces.Add(bt[BlockTableRecord.ModelSpace]);
                    spaces.Add(bt[BlockTableRecord.PaperSpace]);
                }
                else
                    spaces.Add(bt[BlockTableRecord.ModelSpace]);

                foreach (ObjectId spId in spaces)
                {
                    if (truncated) break;
                    var btr = (BlockTableRecord)tr.GetObject(spId, OpenMode.ForRead);
                    foreach (ObjectId id in btr)
                    {
                        if (scanned >= MaxQueryScanEntities || matched.Count >= MaxQueryMatches)
                        {
                            truncated = true;
                            break;
                        }
                        if ((scanned % BatchYieldEveryEntities) == 0) EnsureOperationActive();
                        scanned++;
                        if (id.IsErased) continue;
                        var ent = tr.GetObject(id, OpenMode.ForRead) as Entity;
                        if (ent == null) continue;

                        if ((skipLocked || skipFrozen) && lt.Has(ent.Layer))
                        {
                            var ltr = (LayerTableRecord)tr.GetObject(lt[ent.Layer], OpenMode.ForRead);
                            if ((skipLocked && ltr.IsLocked) || (skipFrozen && ltr.IsFrozen))
                            {
                                skippedLockedCount++;
                                continue;
                            }
                        }

                        string dxfType = ent.GetRXClass().DxfName.ToUpperInvariant();
                        if (MatchesAnyPatternSet(ent.Layer, excludeLayers, false, "exact") || MatchesAnyPatternSet(dxfType, excludeTypes, false, "exact")) continue;

                        string hHex = ent.Handle.Value.ToString("X", CultureInfo.InvariantCulture);
                        if (!string.IsNullOrEmpty(handleFilter) && !string.Equals(hHex, handleFilter, StringComparison.OrdinalIgnoreCase))
                            continue;

                        bool isClosed;
                        Dictionary<string, object> dto = ReadEntityDto(ent, tr, out isClosed);
                        if (closedOnly && !isClosed) continue;

                        string blockName = Convert.ToString(dto["block"]);
                        string mark = Convert.ToString(dto["mark"]);
                        string text = Convert.ToString(dto["text"]);
                        double px = Convert.ToDouble(dto["x"], CultureInfo.InvariantCulture);
                        double py = Convert.ToDouble(dto["y"], CultureInfo.InvariantCulture);
                        double pz = Convert.ToDouble(dto["z"], CultureInfo.InvariantCulture);
                        double length = Convert.ToDouble(dto["length"], CultureInfo.InvariantCulture);
                        double area = Convert.ToDouble(dto["area"], CultureInfo.InvariantCulture);

                        var checks = new List<bool>();
                        if (!string.IsNullOrEmpty(layer)) checks.Add(MatchesAnyCadPattern(ent.Layer, layer, caseSensitive, "exact"));
                        if (!string.IsNullOrEmpty(etype)) checks.Add(MatchesAnyCadPattern(dxfType, etype, false, "exact"));
                        if (!string.IsNullOrEmpty(blockPrefix)) checks.Add(MatchesAnyCadPattern(blockName, blockPrefix, caseSensitive, "prefix"));
                        if (!string.IsNullOrEmpty(markContains)) checks.Add(MatchesAnyCadPattern(mark, markContains, caseSensitive, "contains"));
                        if (rx != null)
                        {
                            try { checks.Add(rx.IsMatch(blockName) || rx.IsMatch(mark) || rx.IsMatch(text) || rx.IsMatch(ent.Layer)); }
                            catch (RegexMatchTimeoutException)
                            {
                                throw new ArgumentException("Expression reguliere trop complexe ou lente (delai 250 ms depasse).");
                            }
                        }
                        if (hasXMin) checks.Add(px >= xMin);
                        if (hasXMax) checks.Add(px <= xMax);
                        if (hasYMin) checks.Add(py >= yMin);
                        if (hasYMax) checks.Add(py <= yMax);
                        if (hasZMin) checks.Add(pz > zMin);
                        if (hasZMax) checks.Add(pz <= zMax);
                        if (hasMinLen) checks.Add(length >= minLen);
                        if (hasMaxLen) checks.Add(length <= maxLen);
                        if (hasMinArea) checks.Add(area >= minArea);
                        if (hasColor && colorIdx >= 0) checks.Add(ent.ColorIndex == colorIdx);

                        bool match = checks.Count == 0 || (logic == "OR" ? checks.Contains(true) : !checks.Contains(false));
                        if (!match) continue;

                        if (deduplicate)
                        {
                            string key = dxfType + "|" + ent.Layer + "|" + blockName + "|" +
                                Math.Round(px / tol) + "|" + Math.Round(py / tol) + "|" + Math.Round(length / tol);
                            if (!seenKeys.Add(key)) { dedupRemoved++; continue; }
                        }

                        matched.Add(dto);
                        matchedIds.Add(id);
                    }
                }
                SafeCommit(tr);
            }

            if (!string.IsNullOrEmpty(sortBy))
            {
                SortDtos(matched, sortBy, sortDesc);
            }

            int totalMatched = matched.Count;
            var page = new List<Dictionary<string, object>>();
            for (int i = offset; i < matched.Count && page.Count < limit; i++) page.Add(matched[i]);

            if (highlight && matchedIds.Count > 0 && doc.Editor != null)
            {
                try { doc.Editor.SetImpliedSelection(matchedIds.ToArray()); } catch { }
            }
            if (zoomTo && matchedIds.Count > 0)
            {
                try { doc.SendStringToExecute("_.ZOOM _O _P  ", false, false, false); } catch { }
            }

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "simulated", false },
                { "documentIdentity", doc.Database.FingerprintGuid },
                { "totalMatched", totalMatched },
                { "returned", page.Count },
                { "scanned", scanned },
                { "truncated", truncated },
                { "skippedLocked", skippedLockedCount },
                { "dedupRemoved", dedupRemoved },
                { "entities", page }
            };
        }

        public Dictionary<string, object> CreateEntity(Dictionary<string, object> req)
        {
            string kind = GetString(req, "kind", "LINE").ToUpperInvariant();
            string layer = GetString(req, "layer", "0");
            bool autoCreateLayer = GetBool(req, "autoCreateLayer", false);
            bool simulation = GetBool(req, "simulation", true);
            double snap = GetDouble(req, "osnapGrid", 0);
            double elev = GetDouble(req, "elevation", GetDouble(req, "z", 0));
            double rotRad = GetDouble(req, "rotation", 0) * Math.PI / 180.0;
            double scale = GetDouble(req, "scale", 1.0);
            if (Math.Abs(scale) < 1e-6) scale = 1.0;

            if (simulation)
            {
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "simulation", true }, { "created", false },
                    { "kind", kind }, { "layer", layer }, { "elevation", elev },
                    { "message", "Simulation : aucune entite ecrite dans le DWG." }
                };
            }

            Document doc = RequireDocument();
            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var bt = (BlockTable)tr.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);
                var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);
                var lt = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);

                if (autoCreateLayer && !string.IsNullOrEmpty(layer) && !lt.Has(layer))
                {
                    lt.UpgradeOpen();
                    var ltr = new LayerTableRecord { Name = layer, Color = BuildAutoLayerColor(req) };
                    lt.Add(ltr);
                    tr.AddNewlyCreatedDBObject(ltr, true);
                }

                double x = Snap(GetDouble(req, "x", GetDouble(req, "x1", 0)), snap);
                double y = Snap(GetDouble(req, "y", GetDouble(req, "y1", 0)), snap);

                Entity ent;
                BlockReference insertRef = null;
                BlockTableRecord insertDef = null;
                bool isNativeTable = false;
                if (kind == "CIRCLE")
                {
                    ent = new Circle(new Point3d(x, y, elev), Vector3d.ZAxis, Math.Max(0.001, GetDouble(req, "radius", 50)));
                }
                else if (kind == "ARC")
                {
                    double sa = GetDouble(req, "startAngle", 0) * Math.PI / 180.0;
                    double ea = GetDouble(req, "endAngle", 90) * Math.PI / 180.0;
                    ent = new Arc(new Point3d(x, y, elev), Math.Max(0.001, GetDouble(req, "radius", 50)), sa, ea);
                }
                else if (kind == "RECTANGLE" || kind == "LWPOLYLINE")
                {
                    var pl = new Polyline();
                    var pts = req.ContainsKey("points") ? req["points"] as List<object> : null;
                    if (kind == "LWPOLYLINE" && pts != null && pts.Count >= 2)
                    {
                        for (int i = 0; i < pts.Count; i++)
                        {
                            var pd = pts[i] as Dictionary<string, object>;
                            if (pd == null) continue;
                            pl.AddVertexAt(pl.NumberOfVertices, new Point2d(Snap(GetDouble(pd, "x", 0), snap), Snap(GetDouble(pd, "y", 0), snap)), 0, 0, 0);
                        }
                        pl.Closed = GetBool(req, "closed", true);
                    }
                    else
                    {
                        double x2 = Snap(GetDouble(req, "x2", x + 100), snap);
                        double y2 = Snap(GetDouble(req, "y2", y + 60), snap);
                        pl.AddVertexAt(0, new Point2d(x, y), 0, 0, 0);
                        pl.AddVertexAt(1, new Point2d(x2, y), 0, 0, 0);
                        pl.AddVertexAt(2, new Point2d(x2, y2), 0, 0, 0);
                        pl.AddVertexAt(3, new Point2d(x, y2), 0, 0, 0);
                        pl.Closed = true;
                    }
                    pl.Elevation = elev;
                    double width = GetDouble(req, "width", 0);
                    if (width > 0) pl.ConstantWidth = width;
                    ent = pl;
                }
                else if (kind == "MTEXT")
                {
                    ent = new MText
                    {
                        Location = new Point3d(x, y, elev),
                        TextHeight = Math.Max(0.1, GetDouble(req, "height", 25)),
                        Contents = GetString(req, "text", "KJL"),
                        Rotation = rotRad
                    };
                }
                else if (kind == "TEXT")
                {
                    ent = new DBText
                    {
                        Position = new Point3d(x, y, elev),
                        Height = Math.Max(0.1, GetDouble(req, "height", 25)),
                        TextString = GetString(req, "text", "KJL"),
                        Rotation = rotRad
                    };
                }
                else if (kind == "INSERT")
                {
                    string blkName = GetString(req, "block", "");
                    if (string.IsNullOrEmpty(blkName) || !bt.Has(blkName))
                        throw new ArgumentException("Definition de bloc introuvable : " + blkName);
                    insertDef = (BlockTableRecord)tr.GetObject(bt[blkName], OpenMode.ForRead);
                    var br = new BlockReference(new Point3d(x, y, elev), bt[blkName])
                    {
                        Rotation = rotRad,
                        ScaleFactors = new Scale3d(scale)
                    };
                    insertRef = br;
                    ent = br;
                }
                else if (kind == "TABLE")
                {
                    ent = BuildTableEntity(req, doc.Database, x, y, elev);
                    isNativeTable = true;
                }
                else
                {
                    double x2 = Snap(GetDouble(req, "x2", x + 100), snap);
                    double y2 = Snap(GetDouble(req, "y2", y), snap);
                    double z2 = GetDouble(req, "z2", elev);
                    ent = new Line(new Point3d(x, y, elev), new Point3d(x2, y2, z2));
                }

                if (lt.Has(layer)) ent.Layer = layer;
                if (HasNumber(req, "colorIndex"))
                {
                    int ci = (int)GetDouble(req, "colorIndex", 256);
                    if (ci >= 0 && ci <= 256) ent.ColorIndex = ci;
                }
                string linetype = GetString(req, "linetype", "");
                if (!string.IsNullOrEmpty(linetype))
                {
                    var ltt = (LinetypeTable)tr.GetObject(doc.Database.LinetypeTableId, OpenMode.ForRead);
                    if (ltt.Has(linetype)) ent.Linetype = linetype;
                }

                ms.AppendEntity(ent);
                tr.AddNewlyCreatedDBObject(ent, true);
                Dictionary<string, string> attachedAttrs = null;
                if (insertRef != null)
                {
                    attachedAttrs = ApplyInsertAttributes(tr, insertRef, insertDef, req);
                }
                if (isNativeTable)
                {
                    try { ((Table)ent).GenerateLayout(); } catch { }
                }
                string handle = ent.Handle.Value.ToString("X", CultureInfo.InvariantCulture);
                SafeCommit(tr);

                var createdResp = new Dictionary<string, object>
                {
                    { "ok", true }, { "simulated", false }, { "created", true },
                    { "handle", handle }, { "kind", kind }, { "layer", ent.Layer }
                };
                if (attachedAttrs != null && attachedAttrs.Count > 0)
                {
                    createdResp["attributes"] = attachedAttrs;
                }
                return createdResp;
            }
        }

        private static object FindDictValue(Dictionary<string, object> dict, string key)
        {
            if (dict == null) return null;
            object value;
            if (dict.TryGetValue(key, out value)) return value;
            foreach (var kv in dict)
            {
                if (string.Equals(kv.Key, key, StringComparison.OrdinalIgnoreCase)) return kv.Value;
            }
            return null;
        }

        private static string TableCellText(object value)
        {
            if (value == null) return "";
            string text;
            if (value is string) text = (string)value;
            else if (value is bool) text = ((bool)value) ? "Oui" : "Non";
            else if (value is double) text = ((double)value).ToString("0.###", CultureInfo.InvariantCulture);
            else if (value is float) text = ((float)value).ToString("0.###", CultureInfo.InvariantCulture);
            else text = Convert.ToString(value, CultureInfo.InvariantCulture) ?? "";
            if (text.Length > 240) text = text.Substring(0, 240);
            return text;
        }

        private static Table BuildTableEntity(Dictionary<string, object> req, Database db, double x, double y, double elev)
        {
            var rawColumns = req.ContainsKey("columns") ? req["columns"] as List<object> : null;
            var rawRows = req.ContainsKey("rows") ? req["rows"] as List<object> : null;
            if (rawColumns != null && rawColumns.Count > 16)
                throw new ArgumentException("Trop de colonnes pour le tableau AutoCAD (max 16).");
            if (rawRows != null && rawRows.Count > 500)
                throw new ArgumentException("Trop de lignes pour le tableau AutoCAD (max 500).");

            var columns = new List<string>();
            if (rawColumns != null)
            {
                for (int c = 0; c < rawColumns.Count; c++) columns.Add(TableCellText(rawColumns[c]));
            }

            var matrix = new List<List<string>>();
            int maxCols = 0;
            if (rawRows != null)
            {
                for (int r = 0; r < rawRows.Count; r++)
                {
                    var arr = rawRows[r] as List<object>;
                    if (arr != null)
                    {
                        var row = new List<string>();
                        for (int c = 0; c < arr.Count; c++) row.Add(TableCellText(arr[c]));
                        if (row.Count > maxCols) maxCols = row.Count;
                        matrix.Add(row);
                        continue;
                    }
                    var dict = rawRows[r] as Dictionary<string, object>;
                    if (dict != null)
                    {
                        var row = new List<string>();
                        for (int c = 0; c < columns.Count; c++) row.Add(TableCellText(FindDictValue(dict, columns[c])));
                        if (row.Count > maxCols) maxCols = row.Count;
                        matrix.Add(row);
                    }
                }
            }

            if (matrix.Count > 500) throw new ArgumentException("Trop de lignes pour le tableau AutoCAD (max 500).");
            if (columns.Count == 0)
            {
                if (matrix.Count > 1 && matrix[0].Count > 0)
                {
                    columns.AddRange(matrix[0]);
                    matrix.RemoveAt(0);
                }
                else
                {
                    for (int c = 0; c < maxCols; c++) columns.Add("Colonne " + (c + 1).ToString(CultureInfo.InvariantCulture));
                }
            }
            if (columns.Count == 0) throw new ArgumentException("Tableau vide : aucune colonne a inserer.");
            if (columns.Count > 16) throw new ArgumentException("Trop de colonnes pour le tableau AutoCAD (max 16).");
            if (matrix.Count == 0) throw new ArgumentException("Tableau vide : aucune ligne de donnees.");

            while (maxCols > columns.Count)
            {
                columns.Add("Colonne " + (columns.Count + 1).ToString(CultureInfo.InvariantCulture));
            }
            for (int r = 0; r < matrix.Count; r++)
            {
                while (matrix[r].Count < columns.Count) matrix[r].Add("");
                if (matrix[r].Count > columns.Count) matrix[r].RemoveRange(columns.Count, matrix[r].Count - columns.Count);
            }

            bool includeHeader = GetBool(req, "header", true);
            string title = TableCellText(GetString(req, "title", "Coordonnees").Trim());
            double textHeight = GetDouble(req, "textHeight", 2.5);
            if (!(textHeight > 0) || double.IsNaN(textHeight) || double.IsInfinity(textHeight)) textHeight = 2.5;
            if (textHeight < 0.1) textHeight = 0.1;
            double rowHeight = GetDouble(req, "rowHeight", 8);
            if (!(rowHeight > 0) || double.IsNaN(rowHeight) || double.IsInfinity(rowHeight)) rowHeight = 8;
            if (rowHeight < textHeight) rowHeight = textHeight * 1.5;
            double fixedColWidth = GetDouble(req, "columnWidth", 0);

            int colCount = columns.Count;
            // AutoCAD reserve toujours la ligne 0 du style Standard comme ligne de titre fusionnee.
            // Structure : ligne 0 = titre, ligne 1 = en-tetes de colonnes, lignes suivantes = donnees.
            int rowOffset = includeHeader ? 2 : 1;
            int totalRows = matrix.Count + rowOffset;
            var tbl = new Table();
            tbl.TableStyle = db.Tablestyle;
            tbl.SetSize(totalRows, colCount);
            tbl.SetRowHeight(0, Math.Max(rowHeight, textHeight * 2.2));
            for (int r = 1; r < totalRows; r++) tbl.SetRowHeight(r, rowHeight);
            for (int c = 0; c < colCount; c++)
            {
                double width = fixedColWidth;
                if (!(width > 0) || double.IsNaN(width) || double.IsInfinity(width))
                {
                    int maxLen = columns[c].Length;
                    for (int r = 0; r < matrix.Count; r++)
                    {
                        if (c < matrix[r].Count) maxLen = Math.Max(maxLen, matrix[r][c].Length);
                    }
                    width = Math.Max(8.0, maxLen * textHeight * 0.68 + textHeight * 1.4);
                    if (width > 200.0) width = 200.0;
                }
                else if (width < 1.0)
                {
                    width = 1.0;
                }
                tbl.SetColumnWidth(c, width);
            }
            tbl.SetTextString(0, 0, title);
            if (includeHeader)
            {
                for (int c = 0; c < colCount; c++) tbl.SetTextString(1, c, columns[c]);
            }
            for (int r = 0; r < matrix.Count; r++)
            {
                for (int c = 0; c < colCount; c++) tbl.SetTextString(r + rowOffset, c, matrix[r][c]);
            }
            tbl.Position = new Point3d(x, y, elev);
            return tbl;
        }

        public Dictionary<string, object> ModifyEntities(Dictionary<string, object> req)
        {
            string op = GetString(req, "op", "MOVE").ToUpperInvariant();
            bool simulation = GetBool(req, "simulation", true);
            bool skipLocked = GetBool(req, "skipLocked", true);
            bool keepSource = GetBool(req, "keepSource", false) || op == "COPY";
            bool eraseSource = GetBool(req, "eraseSource", false);
            bool confirmDestructive = GetBool(req, "confirmDestructive", false);
            int copies = Math.Max(1, Math.Min(200, (int)GetDouble(req, "copies", 1)));
            string targetLayer = GetString(req, "layer", "");
            bool autoCreateLayer = GetBool(req, "autoCreateLayer", false);
            string linetype = GetString(req, "linetype", "");
            bool hasColor = HasNumber(req, "colorIndex");
            int colorIndex = (int)GetDouble(req, "colorIndex", 256);
            bool hasElev = HasNumber(req, "elevation");
            double elevation = GetDouble(req, "elevation", 0);

            double dx = GetDouble(req, "dx", 0);
            double dy = GetDouble(req, "dy", 0);
            double dz = GetDouble(req, "dz", 0);
            var basePt = new Point3d(GetDouble(req, "baseX", 0), GetDouble(req, "baseY", 0), GetDouble(req, "baseZ", 0));
            double angleDeg = GetDouble(req, "angle", 0) - GetDouble(req, "refAngle", 0);
            double factor = GetDouble(req, "factor", 1.0);
            if (op == "SCALE" && Math.Abs(factor) < 1e-9) throw new ArgumentException("Facteur d'echelle nul interdit.");
            if (op == "ERASE" && !simulation && !confirmDestructive)
                throw new InvalidOperationException("Operation destructive ERASE refusee sans confirmDestructive=true.");

            var rawHandles = req.ContainsKey("handles") ? req["handles"] as List<object> : null;
            if (rawHandles == null || rawHandles.Count == 0) throw new ArgumentException("Liste 'handles' requise.");

            Document doc = RequireDocument();
            int modified = 0;
            int skipped = 0;
            var createdHandles = new List<string>();

            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var lt = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);
                var ltt = (LinetypeTable)tr.GetObject(doc.Database.LinetypeTableId, OpenMode.ForRead);
                var bt = (BlockTable)tr.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);
                var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], simulation ? OpenMode.ForRead : OpenMode.ForWrite);

                if (!simulation && autoCreateLayer && !string.IsNullOrEmpty(targetLayer) && !lt.Has(targetLayer))
                {
                    lt.UpgradeOpen();
                    var nl = new LayerTableRecord { Name = targetLayer, Color = BuildAutoLayerColor(req) };
                    lt.Add(nl);
                    tr.AddNewlyCreatedDBObject(nl, true);
                }
                bool validLayer = !string.IsNullOrEmpty(targetLayer) && lt.Has(targetLayer);
                bool validLt = !string.IsNullOrEmpty(linetype) && ltt.Has(linetype);
                int processedCount = 0;

                foreach (object item in rawHandles)
                {
                    if ((processedCount % BatchYieldEveryEntities) == 0) EnsureOperationActive();
                    processedCount++;
                    long hv;
                    if (!long.TryParse(Convert.ToString(item), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out hv)) continue;
                    ObjectId id;
                    if (!doc.Database.TryGetObjectId(new Handle(hv), out id) || id.IsErased) continue;

                    // Ouvrir ForRead d'abord pour eviter eOnLockedLayer avant le test skipLocked.
                    var ent = tr.GetObject(id, OpenMode.ForRead) as Entity;
                    if (ent == null) continue;

                    if (skipLocked && lt.Has(ent.Layer))
                    {
                        var ltr = (LayerTableRecord)tr.GetObject(lt[ent.Layer], OpenMode.ForRead);
                        if (ltr.IsLocked) { skipped++; continue; }
                    }

                    if (!simulation)
                    {
                        bool shouldClone = (op == "MIRROR")
                            ? !eraseSource
                            : (keepSource && (op == "COPY" || op == "MOVE" || op == "ROTATE" || op == "SCALE"));
                        if (op == "ERASE")
                        {
                            ent.UpgradeOpen();
                            ent.Erase(true);
                        }
                        else if (shouldClone)
                        {
                            for (int c = 1; c <= copies; c++)
                            {
                                var clone = ent.Clone() as Entity;
                                if (clone == null) continue;
                                Matrix3d cloneMatrix = BuildTransform(op, basePt, dx * c, dy * c, dz * c, angleDeg * c, factor, req);
                                clone.TransformBy(cloneMatrix);
                                CopyBlockAttributes(ent, clone, tr, cloneMatrix);
                                if (validLayer) clone.Layer = targetLayer;
                                if (hasColor && colorIndex >= 0 && colorIndex <= 256) clone.ColorIndex = colorIndex;
                                if (validLt) clone.Linetype = linetype;
                                ms.AppendEntity(clone);
                                tr.AddNewlyCreatedDBObject(clone, true);
                                createdHandles.Add(clone.Handle.Value.ToString("X", CultureInfo.InvariantCulture));
                            }
                        }
                        else
                        {
                            ent.UpgradeOpen();
                            ApplyTransform(ent, op, basePt, dx, dy, dz, angleDeg, factor, req);
                            if (op == "CLOSE_POLY")
                            {
                                var pl = ent as Polyline;
                                if (pl != null) pl.Closed = true;
                            }
                            if (hasElev)
                            {
                                var pl = ent as Polyline;
                                if (pl != null) pl.Elevation = elevation;
                                else if (ent.Bounds.HasValue)
                                    ent.TransformBy(Matrix3d.Displacement(new Vector3d(0, 0, elevation - ent.Bounds.Value.MinPoint.Z)));
                            }
                            if (validLayer) ent.Layer = targetLayer;
                            if (hasColor && colorIndex >= 0 && colorIndex <= 256) ent.ColorIndex = colorIndex;
                            if (validLt) ent.Linetype = linetype;
                        }
                    }
                    modified++;
                }

                if (simulation) tr.Abort(); else SafeCommit(tr);
            }

            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "simulation", simulation },
                { "op", op }, { "modified", modified }, { "skippedLocked", skipped },
                { "createdHandles", createdHandles }
            };
        }

        public Dictionary<string, object> AuditDrawing(Dictionary<string, object> req)
        {
            bool checkDefpoints = GetBool(req, "checkDefpoints", true);
            bool checkLayer0 = GetBool(req, "checkLayer0", true);
            bool checkZeroLen = GetBool(req, "checkZeroLength", true);
            bool checkEmptyText = GetBool(req, "checkEmptyText", true);
            bool checkMissingMark = GetBool(req, "checkMissingMark", false);
            bool checkOpenPoly = GetBool(req, "checkOpenPolylines", false);
            bool checkDuplicates = GetBool(req, "checkDuplicates", false);
            double minTextH = GetDouble(req, "minTextHeight", 0);
            double tol = Math.Max(1e-6, GetDouble(req, "tolerance", 0.01));
            bool autoFix = GetBool(req, "autoFix", false);
            bool simulation = GetBool(req, "simulation", true);
            string fallbackLayer = GetString(req, "fallbackLayer", "STRUCTURE");

            Document doc = RequireDocument();
            var issues = new List<Dictionary<string, object>>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            int fixedCount = 0;

            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var lt = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);
                bool canMoveToFallback = autoFix && !simulation && lt.Has(fallbackLayer);
                var bt = (BlockTable)tr.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);
                var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);

                foreach (ObjectId id in ms)
                {
                    if (id.IsErased) continue;
                    var ent = tr.GetObject(id, OpenMode.ForRead) as Entity;
                    if (ent == null) continue;
                    string h = ent.Handle.Value.ToString("X", CultureInfo.InvariantCulture);

                    if (checkDefpoints && string.Equals(ent.Layer, "DEFPOINTS", StringComparison.OrdinalIgnoreCase))
                    {
                        issues.Add(Issue("QA-01", h, "Majeure", "Entite sur DEFPOINTS"));
                        if (canMoveToFallback) { ent.UpgradeOpen(); ent.Layer = fallbackLayer; fixedCount++; }
                    }
                    var pl = ent as Polyline;
                    if (checkLayer0 && pl != null && ent.Layer == "0")
                    {
                        issues.Add(Issue("QA-02", h, "Majeure", "Polyligne sur calque 0"));
                        if (canMoveToFallback) { ent.UpgradeOpen(); ent.Layer = fallbackLayer; fixedCount++; }
                    }
                    if (checkOpenPoly && pl != null && !pl.Closed)
                        issues.Add(Issue("QA-08", h, "Mineure", "Polyligne ouverte"));

                    var line = ent as Line;
                    if (checkZeroLen && line != null && line.Length <= tol)
                        issues.Add(Issue("QA-04", h, "Majeure", "Ligne de longueur nulle (<= " + tol + ")"));

                    var txt = ent as DBText;
                    if (txt != null)
                    {
                        if (checkEmptyText && string.IsNullOrWhiteSpace(txt.TextString))
                            issues.Add(Issue("QA-03", h, "Mineure", "Texte vide"));
                        else if (minTextH > 0 && txt.Height < minTextH)
                            issues.Add(Issue("QA-07", h, "Mineure", "Hauteur texte " + txt.Height + " < " + minTextH));
                    }

                    if (checkMissingMark && ent is BlockReference)
                    {
                        bool hasMark = false;
                        foreach (ObjectId attId in ((BlockReference)ent).AttributeCollection)
                        {
                            if (attId.IsErased) continue;
                            var att = tr.GetObject(attId, OpenMode.ForRead) as AttributeReference;
                            if (att != null && string.Equals(att.Tag, "MARK", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(att.TextString))
                            { hasMark = true; break; }
                        }
                        if (!hasMark) issues.Add(Issue("QA-05", h, "Majeure", "Attribut MARK manquant"));
                    }

                    if (checkDuplicates && ent.Bounds.HasValue)
                    {
                        Point3d mn = ent.Bounds.Value.MinPoint;
                        Point3d mx = ent.Bounds.Value.MaxPoint;
                        string key = ent.GetRXClass().DxfName + "|" + ent.Layer + "|" +
                            Math.Round(mn.X / tol) + "|" + Math.Round(mn.Y / tol) + "|" +
                            Math.Round(mx.X / tol) + "|" + Math.Round(mx.Y / tol);
                        if (!seen.Add(key)) issues.Add(Issue("CL-01", h, "Majeure", "Doublon geometrique (OVERKILL tol=" + tol + ")"));
                    }
                }
                if (simulation && autoFix) tr.Abort(); else SafeCommit(tr);
            }
            int score = Math.Max(0, 100 - issues.Count * 9);
            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "simulation", simulation },
                { "score", score }, { "count", issues.Count }, { "fixedCount", fixedCount }, { "issues", issues }
            };
        }

        public Dictionary<string, object> ExecuteCommand(Dictionary<string, object> req)
        {
            string cmd = GetString(req, "command", "").Trim();
            bool simulation = GetBool(req, "simulation", true);
            bool activate = GetBool(req, "activate", true);
            string prefix = _config != null && !string.IsNullOrEmpty(_config.CommandPrefix) ? _config.CommandPrefix : BridgeRuntimeInfo.CommandPrefix;
            string policyError;
            if (!BridgeCommandPolicy.TryValidate(cmd, prefix, out policyError))
                throw new ArgumentException(policyError);
            if (simulation)
                return new Dictionary<string, object> { { "ok", true }, { "simulated", false }, { "simulation", true }, { "queued", cmd } };

            Document doc = RequireDocument();
            doc.SendStringToExecute(cmd.EndsWith(" ") ? cmd : cmd + " ", activate, false, false);
            return new Dictionary<string, object> { { "ok", true }, { "simulated", false }, { "queued", cmd } };
        }

        /// <summary>
        /// Execute une chaine ordonnee de briques/sous-taches AutoCAD sous un unique LockDocument.
        /// Si atomic=true, une Transaction englobante annule toutes les etapes en cas d'erreur ou de simulation.
        /// </summary>
        public Dictionary<string, object> ExecutePipeline(Dictionary<string, object> req)
        {
            var rawSteps = req.ContainsKey("steps") ? req["steps"] as List<object> : null;
            if (rawSteps == null) throw new ArgumentException("Parametre 'steps' (tableau) requis.");

            bool simulation = GetBool(req, "simulation", true);
            bool atomic = GetBool(req, "atomic", true);
            bool stopOnError = GetBool(req, "stopOnError", true);
            bool rollbackOnError = GetBool(req, "rollbackOnError", true);
            string pipelineName = GetString(req, "name", "Pipeline");

            var workingEntities = new List<Dictionary<string, object>>();
            var workingHandles = new List<object>();
            var initHandles = req.ContainsKey("handles") ? req["handles"] as List<object> : null;
            if (initHandles != null) workingHandles.AddRange(initHandles);

            var traces = new List<Dictionary<string, object>>();
            bool hasError = false;
            bool committed = false;
            bool rolledBack = false;

            Document doc = RequireDocument();
            using (doc.LockDocument())
            {
                Transaction outerTx = atomic ? doc.Database.TransactionManager.StartTransaction() : null;
                try
                {
                    // Hydrate les DTO si le pipeline recoit des handles initiaux depuis un noeud amont.
                    if (workingHandles.Count > 0 && workingEntities.Count == 0)
                    {
                        using (Transaction htr = doc.Database.TransactionManager.StartTransaction())
                        {
                            foreach (object h in workingHandles)
                            {
                                long hv; ObjectId oid;
                                if (!long.TryParse(Convert.ToString(h), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out hv)) continue;
                                if (!doc.Database.TryGetObjectId(new Handle(hv), out oid) || oid.IsErased) continue;
                                var ent = htr.GetObject(oid, OpenMode.ForRead) as Entity;
                                if (ent == null) continue;
                                bool closedFlag;
                                workingEntities.Add(ReadEntityDto(ent, htr, out closedFlag));
                            }
                            SafeCommit(htr);
                        }
                        workingHandles = ExtractHandles(workingEntities);
                    }

                    for (int i = 0; i < rawSteps.Count; i++)
                    {
                        EnsureOperationActive();
                        var step = rawSteps[i] as Dictionary<string, object>;
                        if (step == null) continue;
                        string sid = GetString(step, "id", "step-" + (i + 1));
                        string op = GetString(step, "op", "snapshot").ToLowerInvariant();
                        string label = GetString(step, "label", op);
                        bool enabled = GetBool(step, "enabled", true);
                        string onError = GetString(step, "onError", stopOnError ? "stop" : "warn").ToLowerInvariant();
                        var p = (step.ContainsKey("params") ? step["params"] as Dictionary<string, object> : null)
                            ?? new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);

                        int inCount = workingEntities.Count > 0 ? workingEntities.Count : workingHandles.Count;
                        if (!enabled)
                        {
                            traces.Add(StepTrace(sid, op, label, "skipped", inCount, inCount, 0, "Brique desactivee", null));
                            continue;
                        }

                        var sw = Stopwatch.StartNew();
                        try
                        {
                            string summary = "OK";
                            if (op == "select")
                            {
                                var res = QuerySelection(p);
                                workingEntities = (res["entities"] as List<Dictionary<string, object>>) ?? new List<Dictionary<string, object>>();
                                workingHandles = ExtractHandles(workingEntities);
                                summary = workingEntities.Count + " entite(s) selectionnee(s)";
                            }
                            else if (op == "filter_exclude")
                            {
                                HashSet<string> exL = ParseCsvSet(p, "excludeLayers");
                                HashSet<string> exT = ParseCsvSet(p, "excludeTypes");
                                workingEntities = workingEntities.FindAll(e =>
                                    !MatchesAnyPatternSet(Convert.ToString(e["layer"]), exL, false, "exact") &&
                                    !MatchesAnyPatternSet(Convert.ToString(e["type"]), exT, false, "exact"));
                                workingHandles = ExtractHandles(workingEntities);
                                summary = inCount + " -> " + workingEntities.Count + " apres exclusion";
                            }
                            else if (op == "skip_locked")
                            {
                                var locked = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                                using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
                                {
                                    var lt = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);
                                    foreach (ObjectId lid in lt)
                                    {
                                        var ltr = (LayerTableRecord)tr.GetObject(lid, OpenMode.ForRead);
                                        if (ltr.IsLocked || (GetBool(p, "skipFrozen", true) && ltr.IsFrozen)) locked.Add(ltr.Name);
                                    }
                                    tr.Commit();
                                }
                                workingEntities = workingEntities.FindAll(e => !locked.Contains(Convert.ToString(e["layer"])));
                                workingHandles = ExtractHandles(workingEntities);
                                summary = (inCount - workingEntities.Count) + " verrouillee(s) ignoree(s)";
                            }
                            else if (op == "overkill")
                            {
                                double tol = Math.Max(1e-6, GetDouble(p, "tolerance", 0.01));
                                bool ignoreLayer = GetBool(p, "ignoreLayer", false);
                                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                                var kept = new List<Dictionary<string, object>>();
                                foreach (var e in workingEntities)
                                {
                                    string k = Convert.ToString(e["type"]) + "|" + (ignoreLayer ? "*" : Convert.ToString(e["layer"])) + "|" +
                                        Math.Round(GetDouble(e, "x", 0) / tol) + "|" + Math.Round(GetDouble(e, "y", 0) / tol) + "|" + Math.Round(GetDouble(e, "length", 0) / tol);
                                    if (seen.Add(k)) kept.Add(e);
                                }
                                workingEntities = kept;
                                workingHandles = ExtractHandles(workingEntities);
                                summary = (inCount - kept.Count) + " doublon(s) retire(s) (tol=" + tol + ")";
                            }
                            else if (op == "sort")
                            {
                                SortDtos(workingEntities, GetString(p, "by", "X"), string.Equals(GetString(p, "dir", "ASC"), "DESC", StringComparison.OrdinalIgnoreCase));
                                workingHandles = ExtractHandles(workingEntities);
                                summary = "Trie par " + GetString(p, "by", "X");
                            }
                            else if (op == "limit")
                            {
                                int off = Math.Max(0, (int)GetDouble(p, "offset", 0));
                                int max = Math.Max(1, (int)GetDouble(p, "max", 100));
                                var sliced = new List<Dictionary<string, object>>();
                                for (int k = off; k < workingEntities.Count && sliced.Count < max; k++) sliced.Add(workingEntities[k]);
                                workingEntities = sliced;
                                workingHandles = ExtractHandles(workingEntities);
                                summary = "Limite " + sliced.Count + "/" + inCount;
                            }
                            else if (op == "guard")
                            {
                                int min = (int)GetDouble(p, "min", 0);
                                int max = (int)GetDouble(p, "max", 0);
                                int cur = workingEntities.Count > 0 ? workingEntities.Count : workingHandles.Count;
                                if (cur < min) throw new InvalidOperationException("Garde echouee : " + cur + " < min " + min);
                                if (max > 0 && cur > max) throw new InvalidOperationException("Garde echouee : " + cur + " > max " + max);
                                summary = "Garde OK (" + cur + " element(s))";
                            }
                            else if (op == "modify")
                            {
                                var mp = new Dictionary<string, object>(p, StringComparer.OrdinalIgnoreCase);
                                if (!mp.ContainsKey("handles")) mp["handles"] = workingHandles;
                                mp["simulation"] = simulation;
                                var res = workingHandles.Count > 0 ? ModifyEntities(mp) : new Dictionary<string, object> { { "modified", 0 } };
                                summary = GetString(mp, "op", "MOVE") + " : " + Convert.ToString(res["modified"]) + " entite(s)";
                            }
                            else if (op == "create")
                            {
                                var cp = new Dictionary<string, object>(p, StringComparer.OrdinalIgnoreCase);
                                cp["simulation"] = simulation;
                                var res = CreateEntity(cp);
                                if (res.ContainsKey("handle")) workingHandles.Add(res["handle"]);
                                summary = "Create " + GetString(cp, "kind", "LINE") + (simulation ? " (dry-run)" : " OK");
                            }
                            else if (op == "layer_create")
                            {
                                var lp = new Dictionary<string, object>(p, StringComparer.OrdinalIgnoreCase);
                                lp["simulation"] = simulation;
                                CreateLayer(lp);
                                summary = "Calque " + GetString(lp, "name", "");
                            }
                            else if (op == "layer_state")
                            {
                                var lp = new Dictionary<string, object>(p, StringComparer.OrdinalIgnoreCase);
                                lp["simulation"] = simulation;
                                SetLayerState(lp);
                                summary = "Etat calque " + GetString(lp, "name", "");
                            }
                            else if (op == "audit")
                            {
                                var ap = new Dictionary<string, object>(p, StringComparer.OrdinalIgnoreCase);
                                ap["simulation"] = simulation;
                                var res = AuditDrawing(ap);
                                summary = "Audit score=" + Convert.ToString(res["score"]) + "/100 (" + Convert.ToString(res["count"]) + " anomalie(s))";
                            }
                            else if (op == "highlight")
                            {
                                if (!simulation && workingHandles.Count > 0 && doc.Editor != null)
                                {
                                    var ids = new List<ObjectId>();
                                    foreach (object h in workingHandles)
                                    {
                                        long hv; ObjectId oid;
                                        if (long.TryParse(Convert.ToString(h), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out hv) &&
                                            doc.Database.TryGetObjectId(new Handle(hv), out oid) && !oid.IsErased) ids.Add(oid);
                                    }
                                    if (ids.Count > 0) doc.Editor.SetImpliedSelection(ids.ToArray());
                                }
                                summary = "Selection surlignee (" + workingHandles.Count + ")";
                            }
                            else if (op == "command")
                            {
                                var cp = new Dictionary<string, object>(p, StringComparer.OrdinalIgnoreCase);
                                cp["simulation"] = simulation;
                                ExecuteCommand(cp);
                                summary = "Commande " + GetString(cp, "command", "");
                            }
                            else
                            {
                                summary = "Checkpoint « " + GetString(p, "tag", label) + " » (" + inCount + ")";
                            }

                            int outCount = workingEntities.Count > 0 ? workingEntities.Count : workingHandles.Count;
                            traces.Add(StepTrace(sid, op, label, "ok", inCount, outCount, sw.Elapsed.TotalMilliseconds, summary, null));
                        }
                        catch (System.Exception ex)
                        {
                            if (IsCancellationRequested())
                                throw new OperationCanceledException("Pipeline annule (delai imparti depasse).", ex);
                            if (onError == "skip")
                            {
                                traces.Add(StepTrace(sid, op, label, "skipped", inCount, inCount, sw.Elapsed.TotalMilliseconds, "Ignore: " + ex.Message, ex.Message));
                            }
                            else if (onError == "warn")
                            {
                                traces.Add(StepTrace(sid, op, label, "warn", inCount, inCount, sw.Elapsed.TotalMilliseconds, ex.Message, ex.Message));
                            }
                            else
                            {
                                hasError = true;
                                traces.Add(StepTrace(sid, op, label, "error", inCount, inCount, sw.Elapsed.TotalMilliseconds, ex.Message, ex.Message));
                                if (stopOnError) break;
                            }
                        }
                    }

                    if (outerTx != null)
                    {
                        if (simulation || (hasError && rollbackOnError))
                        {
                            outerTx.Abort();
                            rolledBack = hasError && rollbackOnError;
                        }
                        else
                        {
                            SafeCommit(outerTx);
                            committed = true;
                        }
                    }
                }
                finally
                {
                    if (outerTx != null) outerTx.Dispose();
                }
            }

            return new Dictionary<string, object>
            {
                { "ok", !hasError },
                { "simulated", false },
                { "name", pipelineName },
                { "simulation", simulation },
                { "atomic", atomic },
                { "committed", committed },
                { "rolledBack", rolledBack },
                { "documentIdentity", doc.Database.FingerprintGuid },
                { "count", workingEntities.Count > 0 ? workingEntities.Count : workingHandles.Count },
                { "handles", workingHandles },
                { "entities", workingEntities },
                { "steps", traces }
            };
        }

        private static string ResolveDocPath(Document d)
        {
            if (d == null) return "";
            try
            {
                if (d.Database != null && !string.IsNullOrEmpty(d.Database.Filename))
                    return d.Database.Filename;
            }
            catch { }
            return d.Name ?? "";
        }

        private static string ResolveDocName(Document d)
        {
            if (d == null) return "";
            string raw = ResolveDocPath(d);
            if (string.IsNullOrEmpty(raw)) return d.Name ?? "";
            try
            {
                string fn = Path.GetFileName(raw);
                return !string.IsNullOrEmpty(fn) ? fn : raw;
            }
            catch
            {
                return raw;
            }
        }

        public void SyncSessionCacheNow()
        {
            try
            {
                Document active = AcadApp.DocumentManager.MdiActiveDocument;
                var docs = new List<Dictionary<string, object>>();
                foreach (Document d in AcadApp.DocumentManager)
                {
                    if (d == null) continue;
                    string path = ResolveDocPath(d);
                    string name = ResolveDocName(d);
                    string identity = "";
                    try { identity = d.Database != null ? (d.Database.FingerprintGuid ?? "") : ""; } catch { }
                    bool isActive = active != null && d == active;
                    docs.Add(new Dictionary<string, object>
                    {
                        { "name", name },
                        { "path", path },
                        { "identity", identity },
                        { "isReadOnly", d.IsReadOnly },
                        { "isActive", isActive }
                    });
                }
                string activeName = active != null ? ResolveDocName(active) : "";
                string activeId = "";
                try { activeId = (active != null && active.Database != null) ? (active.Database.FingerprintGuid ?? "") : ""; } catch { }
                BridgeSessionCache.Update(activeName, activeId, docs);
            }
            catch
            {
                // Ignore transient DocumentManager state during startup/shutdown.
            }
        }

        public Dictionary<string, object> ListDocuments()
        {
            Document active = AcadApp.DocumentManager.MdiActiveDocument;
            var docs = new List<Dictionary<string, object>>();
            var names = new List<string>();
            foreach (Document d in AcadApp.DocumentManager)
            {
                if (d == null) continue;
                string path = ResolveDocPath(d);
                string name = ResolveDocName(d);
                string identity = "";
                try { identity = d.Database != null ? (d.Database.FingerprintGuid ?? "") : ""; } catch { }
                names.Add(name);
                docs.Add(new Dictionary<string, object>
                {
                    { "name", name },
                    { "path", path },
                    { "identity", identity },
                    { "isReadOnly", d.IsReadOnly },
                    { "isActive", active != null && d == active }
                });
            }
            string activeName = active != null ? ResolveDocName(active) : "";
            string activeIdentity = "";
            try { activeIdentity = (active != null && active.Database != null) ? (active.Database.FingerprintGuid ?? "") : ""; } catch { }
            BridgeSessionCache.Update(activeName, activeIdentity, docs);

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "simulated", false },
                { "cached", false },
                { "pid", Process.GetCurrentProcess().Id },
                { "target", BridgeRuntimeInfo.TargetSeries },
                { "exePath", BridgeRuntimeInfo.ExePath },
                { "isForeground", BridgeWindowHelper.IsCurrentProcessForeground() },
                { "lastActivityUtcMs", BridgeRuntimeInfo.LastActivityUtcMs },
                { "activeDocument", activeName },
                { "activeIdentity", activeIdentity },
                { "count", docs.Count },
                { "names", names },
                { "documents", docs }
            };
        }

        public Dictionary<string, object> SwitchDocument(Dictionary<string, object> req)
        {
            bool simulation = GetBool(req, "simulation", true);
            bool focusWindow = GetBool(req, "focusWindow", !simulation);
            string targetIdentity = GetString(req, "identity", "").Trim();
            string targetPath = GetString(req, "path", "").Trim();
            string targetName = GetString(req, "name", "").Trim();
            if (req != null && req.ContainsKey("document") && req["document"] is Dictionary<string, object>)
            {
                var docObj = (Dictionary<string, object>)req["document"];
                if (string.IsNullOrEmpty(targetIdentity)) targetIdentity = GetString(docObj, "identity", "").Trim();
                if (string.IsNullOrEmpty(targetPath)) targetPath = GetString(docObj, "path", "").Trim();
                if (string.IsNullOrEmpty(targetName)) targetName = GetString(docObj, "name", "").Trim();
            }
            if (string.IsNullOrEmpty(targetIdentity) && string.IsNullOrEmpty(targetPath) && string.IsNullOrEmpty(targetName))
                throw new ArgumentException("Parametre 'name', 'path' ou 'identity' requis pour basculer le document.");

            Document found = null;
            foreach (Document d in AcadApp.DocumentManager)
            {
                if (d == null) continue;
                string dPath = ResolveDocPath(d);
                string dName = ResolveDocName(d);
                if (!string.IsNullOrEmpty(targetIdentity) && d.Database != null &&
                    string.Equals(d.Database.FingerprintGuid, targetIdentity, StringComparison.OrdinalIgnoreCase))
                {
                    found = d; break;
                }
                if (!string.IsNullOrEmpty(targetPath) &&
                    (string.Equals(dPath, targetPath, StringComparison.OrdinalIgnoreCase) || string.Equals(d.Name, targetPath, StringComparison.OrdinalIgnoreCase)))
                {
                    found = d; break;
                }
                if (!string.IsNullOrEmpty(targetName) && string.Equals(dName, targetName, StringComparison.OrdinalIgnoreCase))
                {
                    found = d; break;
                }
            }
            if (found == null) throw new ArgumentException("Document ouvert introuvable dans la session AutoCAD.");
            bool focused = false;
            if (!simulation)
            {
                if (AcadApp.DocumentManager.MdiActiveDocument != found)
                {
                    AcadApp.DocumentManager.MdiActiveDocument = found;
                }
                BridgeRuntimeInfo.TouchActivity();
                if (focusWindow) focused = FocusAutocadMainWindow();
                SyncSessionCacheNow();
            }

            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "simulation", simulation }, { "switched", !simulation }, { "focused", focused },
                { "document", new Dictionary<string, object> {
                    { "name", ResolveDocName(found) },
                    { "path", ResolveDocPath(found) },
                    { "identity", found.Database != null ? found.Database.FingerprintGuid : "" }
                }}
            };
        }

        public Dictionary<string, object> FocusSession(Dictionary<string, object> req)
        {
            bool focused = FocusAutocadMainWindow();
            BridgeRuntimeInfo.TouchActivity();
            SyncSessionCacheNow();
            Document active = AcadApp.DocumentManager.MdiActiveDocument;
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "simulated", false },
                { "focused", focused },
                { "pid", Process.GetCurrentProcess().Id },
                { "target", BridgeRuntimeInfo.TargetSeries },
                { "exePath", BridgeRuntimeInfo.ExePath },
                { "activeDocument", active != null ? ResolveDocName(active) : "" },
                { "activeIdentity", active != null && active.Database != null ? active.Database.FingerprintGuid : "" },
                { "lastActivityUtcMs", BridgeRuntimeInfo.LastActivityUtcMs }
            };
        }

        private static bool FocusAutocadMainWindow()
        {
            IntPtr handle = IntPtr.Zero;
            try
            {
                if (AcadApp.MainWindow != null) handle = AcadApp.MainWindow.Handle;
            }
            catch { }
            return BridgeWindowHelper.FocusMainWindow(handle);
        }

        public Dictionary<string, object> OpenDocument(Dictionary<string, object> req)
        {
            string rawPath = GetString(req, "path", "").Trim();
            bool readOnly = GetBool(req, "readOnly", false);
            bool simulation = GetBool(req, "simulation", true);
            string fullPath = ValidateSafePath(rawPath, ".dwg", false);

            foreach (Document d in AcadApp.DocumentManager)
            {
                if (d != null && string.Equals(d.Name, fullPath, StringComparison.OrdinalIgnoreCase))
                {
                    if (!simulation) AcadApp.DocumentManager.MdiActiveDocument = d;
                    return new Dictionary<string, object>
                    {
                        { "ok", true }, { "simulated", false }, { "simulation", simulation }, { "opened", false }, { "alreadyOpen", true },
                        { "document", new Dictionary<string, object> {
                            { "name", Path.GetFileName(d.Name) },
                            { "path", d.Name },
                            { "identity", d.Database != null ? d.Database.FingerprintGuid : "" }
                        }}
                    };
                }
            }

            if (!File.Exists(fullPath))
                throw new ArgumentException("Fichier DWG introuvable : " + fullPath);

            if (simulation)
            {
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "simulated", false }, { "simulation", true }, { "opened", false },
                    { "document", new Dictionary<string, object> {
                        { "name", Path.GetFileName(fullPath) },
                        { "path", fullPath },
                        { "identity", "DRY-RUN" }
                    }}
                };
            }

            Document opened = AcadApp.DocumentManager.Open(fullPath, readOnly);
            BridgeRuntimeInfo.TouchActivity();
            SyncSessionCacheNow();
            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "simulation", false }, { "opened", true },
                { "document", new Dictionary<string, object> {
                    { "name", ResolveDocName(opened) },
                    { "path", ResolveDocPath(opened) },
                    { "identity", opened.Database != null ? opened.Database.FingerprintGuid : "" }
                }}
            };
        }

        public Dictionary<string, object> InteractiveSelection(Dictionary<string, object> req)
        {
            string promptMsg = GetString(req, "message", "Selectionnez les entites dans AutoCAD : ");
            Document doc = RequireDocument();
            if (doc.Editor == null) throw new InvalidOperationException("Editeur AutoCAD indisponible.");

            var opts = new PromptSelectionOptions();
            opts.MessageForAdding = "\n" + promptMsg;
            PromptSelectionResult psr = doc.Editor.GetSelection(opts);
            if (psr.Status != PromptStatus.OK || psr.Value == null)
            {
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "simulated", false }, { "cancelled", true },
                    { "status", "Selection annulee par l'utilisateur (" + psr.Status + ")" },
                    { "totalMatched", 0 }, { "entities", new object[0] }
                };
            }

            var entities = ReadSelectionIds(doc, psr.Value.GetObjectIds());
            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "cancelled", false },
                { "status", "Selection interactive : " + entities.Count + " entite(s)" },
                { "totalMatched", entities.Count }, { "entities", entities }
            };
        }

        public Dictionary<string, object> PickPoint(Dictionary<string, object> req)
        {
            string promptMsg = GetString(req, "message", "Cliquez un point dans AutoCAD : ");
            promptMsg = promptMsg.Replace("\r", " ").Replace("\n", " ").Replace("\0", "").Trim();
            if (promptMsg.Length > 200) promptMsg = promptMsg.Substring(0, 200);
            if (string.IsNullOrEmpty(promptMsg)) promptMsg = "Cliquez un point dans AutoCAD : ";
            Document doc = RequireDocument();
            if (doc.Editor == null) throw new InvalidOperationException("Editeur AutoCAD indisponible.");

            var opts = new PromptPointOptions("\n" + promptMsg);
            opts.AllowNone = false;
            PromptPointResult ppr = doc.Editor.GetPoint(opts);
            if (ppr.Status != PromptStatus.OK)
            {
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "simulated", false }, { "cancelled", true },
                    { "status", "Point annule par l'utilisateur (" + ppr.Status + ")" },
                    { "x", 0.0 }, { "y", 0.0 }, { "z", 0.0 }
                };
            }
            Point3d pt = ppr.Value;
            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "cancelled", false },
                { "status", "Point selectionne : " + Math.Round(pt.X, 3).ToString(CultureInfo.InvariantCulture) + ", " + Math.Round(pt.Y, 3).ToString(CultureInfo.InvariantCulture) },
                { "x", Math.Round(pt.X, 3) }, { "y", Math.Round(pt.Y, 3) }, { "z", Math.Round(pt.Z, 3) }
            };
        }

        public Dictionary<string, object> PreviousSelection(Dictionary<string, object> req)
        {
            Document doc = RequireDocument();
            if (doc.Editor == null) throw new InvalidOperationException("Editeur AutoCAD indisponible.");
            PromptSelectionResult psr = doc.Editor.SelectPrevious();
            if (psr.Status != PromptStatus.OK || psr.Value == null)
            {
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "simulated", false },
                    { "totalMatched", 0 }, { "entities", new object[0] }
                };
            }

            var entities = ReadSelectionIds(doc, psr.Value.GetObjectIds());
            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false },
                { "totalMatched", entities.Count }, { "entities", entities }
            };
        }

        public Dictionary<string, object> AuditLayers(Dictionary<string, object> req)
        {
            Document doc = RequireDocument();
            var issues = new List<Dictionary<string, object>>();
            var usedLayers = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var bt = (BlockTable)tr.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);
                var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);
                foreach (ObjectId oid in ms)
                {
                    if (oid.IsErased) continue;
                    var ent = tr.GetObject(oid, OpenMode.ForRead) as Entity;
                    if (ent == null) continue;
                    usedLayers.Add(ent.Layer);
                    string h = ent.Handle.Value.ToString("X", CultureInfo.InvariantCulture);
                    if (string.Equals(ent.Layer, "DEFPOINTS", StringComparison.OrdinalIgnoreCase))
                        issues.Add(Issue("LAY-01", h, "Majeure", "Entite tracee sur DEFPOINTS (non imprimable)"));
                    if (ent is Polyline && string.Equals(ent.Layer, "0", StringComparison.OrdinalIgnoreCase))
                        issues.Add(Issue("LAY-02", h, "Majeure", "Polyligne tracee sur le calque 0"));
                    if (ent.ColorIndex != 256)
                        issues.Add(Issue("LAY-04", h, "Mineure", "Couleur forcee hors DuCalque (ByLayer attendu)"));
                }

                var lt = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);
                foreach (ObjectId lid in lt)
                {
                    if (lid.IsErased) continue;
                    var ltr = (LayerTableRecord)tr.GetObject(lid, OpenMode.ForRead);
                    if (!usedLayers.Contains(ltr.Name) && !string.Equals(ltr.Name, "0", StringComparison.OrdinalIgnoreCase) && !string.Equals(ltr.Name, "DEFPOINTS", StringComparison.OrdinalIgnoreCase))
                    {
                        issues.Add(Issue("LAY-03", ltr.Handle.Value.ToString("X", CultureInfo.InvariantCulture), "Info", "Calque inutilise : " + ltr.Name));
                    }
                }
                tr.Commit();
            }

            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "count", issues.Count }, { "issues", issues }
            };
        }

        public Dictionary<string, object> ReplaceBlocks(Dictionary<string, object> req)
        {
            string newBlock = GetString(req, "newBlock", "").Trim();
            if (string.IsNullOrEmpty(newBlock)) throw new ArgumentException("Parametre 'newBlock' requis.");
            bool simulation = GetBool(req, "simulation", true);
            bool confirmDestructive = GetBool(req, "confirmDestructive", false);
            if (!simulation && !confirmDestructive)
                throw new InvalidOperationException("Remplacement de blocs refuse sans confirmDestructive=true.");

            var rawHandles = req.ContainsKey("handles") ? req["handles"] as List<object> : null;
            Document doc = RequireDocument();
            int count = 0;

            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var bt = (BlockTable)tr.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);
                if (!bt.Has(newBlock)) throw new ArgumentException("Bloc cible introuvable dans le DWG : " + newBlock);
                ObjectId targetBtrId = bt[newBlock];

                if (rawHandles != null && rawHandles.Count > 0)
                {
                    foreach (object item in rawHandles)
                    {
                        long hv; ObjectId oid;
                        if (!long.TryParse(Convert.ToString(item), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out hv)) continue;
                        if (!doc.Database.TryGetObjectId(new Handle(hv), out oid) || oid.IsErased) continue;
                        var br = tr.GetObject(oid, simulation ? OpenMode.ForRead : OpenMode.ForWrite) as BlockReference;
                        if (br == null) continue;
                        if (!simulation) br.BlockTableRecord = targetBtrId;
                        count++;
                    }
                }
                else
                {
                    var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);
                    foreach (ObjectId oid in ms)
                    {
                        if (oid.IsErased) continue;
                        var br = tr.GetObject(oid, simulation ? OpenMode.ForRead : OpenMode.ForWrite) as BlockReference;
                        if (br == null) continue;
                        if (!simulation) br.BlockTableRecord = targetBtrId;
                        count++;
                    }
                }
                if (simulation) tr.Abort(); else SafeCommit(tr);
            }

            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "simulation", simulation }, { "count", count }, { "newBlock", newBlock }
            };
        }

        private static readonly char[] ForbiddenSymbolChars = new[] { '<', '>', '/', '\\', '"', ':', ';', '?', '*', ',', '=', '`', '|' };

        private static bool IsValidAcadBlockName(string name, out string error)
        {
            error = null;
            if (string.IsNullOrWhiteSpace(name))
            {
                error = "Le nom de bloc ne peut pas etre vide.";
                return false;
            }
            if (name != name.Trim())
            {
                error = "Espaces de debut/fin interdits dans le nom du bloc.";
                return false;
            }
            if (name.Length > 255)
            {
                error = "Nom de bloc trop long (> 255 caracteres).";
                return false;
            }
            if (name.StartsWith("*", StringComparison.Ordinal))
            {
                error = "Prefixe '*' reserve aux blocs systeme/anonymes.";
                return false;
            }
            for (int i = 0; i < name.Length; i++)
            {
                char ch = name[i];
                if (ch < 32 || Array.IndexOf(ForbiddenSymbolChars, ch) >= 0)
                {
                    error = "Caractere interdit AutoCAD dans '" + name + "' : '" + ch + "'";
                    return false;
                }
            }
            return true;
        }

        public Dictionary<string, object> RenameBlocks(Dictionary<string, object> req)
        {
            bool simulation = GetBool(req, "simulation", true);
            var pairs = new List<KeyValuePair<string, string>>();
            var rawList = req.ContainsKey("renames") ? req["renames"] as List<object> : null;
            if (rawList != null)
            {
                for (int i = 0; i < rawList.Count; i++)
                {
                    var item = rawList[i] as Dictionary<string, object>;
                    if (item == null) continue;
                    string o = GetString(item, "oldName", "").Trim();
                    string n = GetString(item, "newName", "").Trim();
                    if (!string.IsNullOrEmpty(o)) pairs.Add(new KeyValuePair<string, string>(o, n));
                }
            }
            else
            {
                string oldSingle = GetString(req, "oldName", "").Trim();
                string newSingle = GetString(req, "newName", "").Trim();
                if (!string.IsNullOrEmpty(oldSingle))
                    pairs.Add(new KeyValuePair<string, string>(oldSingle, newSingle));
            }

            if (pairs.Count == 0)
                throw new ArgumentException("Parametre 'renames' (ou 'oldName'/'newName') requis.");
            if (pairs.Count > 500)
                throw new ArgumentException("Lot limite a 500 blocs par transaction.");

            var seenOld = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var targetSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var renameOldSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            for (int i = 0; i < pairs.Count; i++)
            {
                string oldName = pairs[i].Key;
                string newName = pairs[i].Value;
                if (oldName.StartsWith("*", StringComparison.Ordinal) || oldName.IndexOf('|') >= 0)
                    throw new ArgumentException("Bloc systeme, anonyme ou XREF protege : " + oldName);
                string err;
                if (!IsValidAcadBlockName(newName, out err))
                    throw new ArgumentException(err);
                if (!seenOld.Add(oldName))
                    throw new ArgumentException("Bloc source duplique dans le lot : " + oldName);
                if (!targetSet.Add(newName))
                    throw new ArgumentException("Collision : plusieurs blocs ciblent '" + newName + "'.");
                renameOldSet.Add(oldName);
            }

            Document doc = RequireDocument();
            var renamed = new List<Dictionary<string, object>>();

            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var bt = (BlockTable)tr.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);
                var existingByName = new Dictionary<string, ObjectId>(StringComparer.OrdinalIgnoreCase);
                foreach (ObjectId bid in bt)
                {
                    if (bid.IsErased) continue;
                    var existingBtr = tr.GetObject(bid, OpenMode.ForRead) as BlockTableRecord;
                    if (existingBtr != null && !string.IsNullOrEmpty(existingBtr.Name))
                        existingByName[existingBtr.Name] = bid;
                }

                // Verifier existence, protection systeme/XREF et collisions externes avant toute mutation
                var workItems = new List<BlockTableRecord>();
                for (int i = 0; i < pairs.Count; i++)
                {
                    string oldName = pairs[i].Key;
                    string newName = pairs[i].Value;
                    ObjectId btrId;
                    if (!existingByName.TryGetValue(oldName, out btrId))
                        throw new ArgumentException("Bloc source introuvable dans le DWG : " + oldName);
                    var btr = (BlockTableRecord)tr.GetObject(btrId, simulation ? OpenMode.ForRead : OpenMode.ForWrite);
                    if (btr.IsLayout || btr.IsAnonymous || btr.IsFromExternalReference)
                        throw new InvalidOperationException("Bloc protege non renommable : " + btr.Name);

                    if (!string.Equals(btr.Name, newName, StringComparison.OrdinalIgnoreCase)
                        && existingByName.ContainsKey(newName)
                        && !renameOldSet.Contains(newName))
                    {
                        throw new ArgumentException("Collision : le bloc '" + newName + "' existe deja dans le dessin.");
                    }
                    workItems.Add(btr);
                }

                if (!simulation)
                {
                    // Phase 1 : noms temporaires uniques pour autoriser permutations/echanges cycliques sans collision
                    string stamp = Guid.NewGuid().ToString("N").Substring(0, 8);
                    for (int i = 0; i < workItems.Count; i++)
                    {
                        if (!string.Equals(workItems[i].Name, pairs[i].Value, StringComparison.Ordinal))
                            workItems[i].Name = "__KJL_TMP_" + stamp + "_" + i;
                    }
                    // Phase 2 : noms finaux
                    for (int i = 0; i < workItems.Count; i++)
                    {
                        workItems[i].Name = pairs[i].Value;
                    }
                    SafeCommit(tr);
                    BridgeRuntimeInfo.TouchActivity();
                }
                else
                {
                    tr.Abort();
                }

                for (int i = 0; i < pairs.Count; i++)
                {
                    renamed.Add(new Dictionary<string, object>
                    {
                        { "oldName", pairs[i].Key },
                        { "newName", pairs[i].Value },
                        { "handle", workItems[i].Handle.Value.ToString("X", CultureInfo.InvariantCulture) }
                    });
                }
            }

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "simulated", false },
                { "simulation", simulation },
                { "committed", !simulation },
                { "count", renamed.Count },
                { "renamed", renamed }
            };
        }

        public Dictionary<string, object> RenameSelectedBlocks(Dictionary<string, object> req)
        {
            bool simulation = GetBool(req, "simulation", true);
            bool createMissing = GetBool(req, "createMissingAttribute", true);
            bool skipLocked = GetBool(req, "skipLocked", true);
            string tag = GetString(req, "attributeTag", "MARK").Trim();
            if (string.IsNullOrEmpty(tag)) tag = "MARK";

            var rawItems = req.ContainsKey("items") ? req["items"] as List<object> : null;
            if (rawItems == null || rawItems.Count == 0)
                throw new ArgumentException("Parametre 'items' requis (liste des blocs a renommer).");
            if (rawItems.Count > 5000)
                throw new ArgumentException("Lot limite a 5000 blocs par transaction.");

            var work = new List<Dictionary<string, object>>();
            var seenHandles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < rawItems.Count; i++)
            {
                var item = rawItems[i] as Dictionary<string, object>;
                if (item == null) throw new ArgumentException("Item invalide a l'index " + i + ".");
                string handle = GetString(item, "handle", "").Trim();
                string name = GetString(item, "name", "");
                if (string.IsNullOrEmpty(handle))
                    throw new ArgumentException("Handle manquant a l'index " + i + ".");
                long hvCheck;
                if (!long.TryParse(handle, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out hvCheck))
                    throw new ArgumentException("Handle hexadecimal invalide : " + handle);
                if (string.IsNullOrEmpty(name) || name.Length > 255)
                    throw new ArgumentException("Nom d'attribut invalide (1 a 255 caracteres) pour le handle " + handle + ".");
                if (!seenHandles.Add(handle))
                    throw new ArgumentException("Handle duplique dans le lot : " + handle);
                double scale = GetDouble(item, "scale", 1.0);
                if (!(scale > 0)) throw new ArgumentException("Facteur d'echelle invalide pour le handle " + handle + ".");
                work.Add(item);
            }

            Document doc = RequireDocument();
            int updatedAttributes = 0;
            int createdAttributes = 0;
            int transformedCount = 0;
            int skipped = 0;
            int okCount = 0;
            var itemsOut = new List<Dictionary<string, object>>();
            var modifiedHandles = new List<object>();

            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var lt = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);

                for (int i = 0; i < work.Count; i++)
                {
                    if ((i % BatchYieldEveryEntities) == 0) EnsureOperationActive();
                    var item = work[i];
                    string handle = GetString(item, "handle", "").Trim();
                    string name = GetString(item, "name", "");
                    double dx = GetDouble(item, "dx", 0);
                    double dy = GetDouble(item, "dy", 0);
                    double scale = GetDouble(item, "scale", 1.0);
                    double rotation = GetDouble(item, "rotation", 0);
                    bool needsTransform = Math.Abs(scale - 1.0) > 1e-9 || Math.Abs(rotation) > 1e-9 || Math.Abs(dx) > 1e-9 || Math.Abs(dy) > 1e-9;

                    string blockName = "";
                    string previousMark = "";
                    string status = simulation ? "DRY-RUN" : "OK";
                    string reason = "";
                    bool transformed = false;
                    bool created = false;
                    bool updated = false;

                    long hv;
                    ObjectId id = ObjectId.Null;
                    if (!long.TryParse(handle, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out hv)
                        || !doc.Database.TryGetObjectId(new Handle(hv), out id) || id.IsErased)
                    {
                        status = "IGNORE"; reason = "HANDLE_INTROUVABLE"; skipped++;
                    }
                    else
                    {
                        var ent = tr.GetObject(id, OpenMode.ForRead) as Entity;
                        var br = ent as BlockReference;
                        if (ent == null || br == null)
                        {
                            status = "IGNORE"; reason = "PAS_UN_BLOC"; skipped++;
                        }
                        else
                        {
                            string normalizedHandle = ent.Handle.Value.ToString("X", CultureInfo.InvariantCulture);
                            try
                            {
                                var defId = br.IsDynamicBlock ? br.DynamicBlockTableRecord : br.BlockTableRecord;
                                var defBtr = tr.GetObject(defId, OpenMode.ForRead) as BlockTableRecord;
                                if (defBtr != null) blockName = defBtr.Name;
                            }
                            catch { }

                            bool locked = false;
                            if (skipLocked && lt.Has(ent.Layer))
                            {
                                var ltr = tr.GetObject(lt[ent.Layer], OpenMode.ForRead) as LayerTableRecord;
                                if (ltr != null && ltr.IsLocked) locked = true;
                            }

                            if (locked)
                            {
                                status = "IGNORE"; reason = "CALQUE_VERROUILLE"; skipped++;
                            }
                            else
                            {
                                AttributeReference markAtt = null;
                                foreach (ObjectId attId in br.AttributeCollection)
                                {
                                    if (attId.IsErased) continue;
                                    var att = tr.GetObject(attId, OpenMode.ForRead) as AttributeReference;
                                    if (att != null && string.Equals(att.Tag, tag, StringComparison.OrdinalIgnoreCase))
                                    {
                                        markAtt = att;
                                        previousMark = att.TextString ?? "";
                                        break;
                                    }
                                }

                                if (markAtt == null && !createMissing)
                                {
                                    status = "IGNORE"; reason = "SANS MARK"; skipped++;
                                }
                                else
                                {
                                    if (!simulation)
                                    {
                                        if (needsTransform || markAtt == null) br.UpgradeOpen();

                                        if (needsTransform)
                                        {
                                            Point3d basePt = br.Position;
                                            if (Math.Abs(scale - 1.0) > 1e-9)
                                                br.TransformBy(Matrix3d.Scaling(scale, basePt));
                                            if (Math.Abs(rotation) > 1e-9)
                                                br.TransformBy(Matrix3d.Rotation(rotation * Math.PI / 180.0, Vector3d.ZAxis, basePt));
                                            if (Math.Abs(dx) > 1e-9 || Math.Abs(dy) > 1e-9)
                                                br.TransformBy(Matrix3d.Displacement(new Vector3d(dx, dy, 0)));
                                            transformed = true;
                                        }

                                        if (markAtt != null)
                                        {
                                            markAtt.UpgradeOpen();
                                            markAtt.TextString = name;
                                            updated = true;
                                        }
                                        else
                                        {
                                            var newAtt = new AttributeReference();
                                            AttributeDefinition attDef = null;
                                            try
                                            {
                                                var defId2 = br.IsDynamicBlock ? br.DynamicBlockTableRecord : br.BlockTableRecord;
                                                var defBtr2 = tr.GetObject(defId2, OpenMode.ForRead) as BlockTableRecord;
                                                if (defBtr2 != null)
                                                {
                                                    foreach (ObjectId subId in defBtr2)
                                                    {
                                                        if (subId.IsErased) continue;
                                                        var ad = tr.GetObject(subId, OpenMode.ForRead) as AttributeDefinition;
                                                        if (ad != null && string.Equals(ad.Tag, tag, StringComparison.OrdinalIgnoreCase))
                                                        {
                                                            attDef = ad;
                                                            break;
                                                        }
                                                    }
                                                }
                                            }
                                            catch { }

                                            double textHeight = GetDouble(req, "textHeight", 0);
                                            if (attDef != null)
                                            {
                                                try
                                                {
                                                    newAtt.Position = attDef.Position.TransformBy(br.BlockTransform);
                                                    double sy = 1.0;
                                                    try { sy = Math.Abs(br.ScaleFactors.Y); } catch { sy = 1.0; }
                                                    newAtt.Height = Math.Max(0.01, attDef.Height * sy);
                                                    newAtt.Rotation = attDef.Rotation + br.Rotation;
                                                }
                                                catch
                                                {
                                                    newAtt.Position = br.Position;
                                                    newAtt.Height = textHeight > 0 ? textHeight : 2.5;
                                                    newAtt.Rotation = br.Rotation;
                                                }
                                            }
                                            else
                                            {
                                                if (textHeight <= 0)
                                                {
                                                    try
                                                    {
                                                        if (br.Bounds.HasValue)
                                                        {
                                                            double diag = br.Bounds.Value.MaxPoint.DistanceTo(br.Bounds.Value.MinPoint);
                                                            textHeight = Math.Max(1.0, diag * 0.08);
                                                        }
                                                    }
                                                    catch { }
                                                    if (textHeight <= 0) textHeight = 2.5;
                                                }
                                                newAtt.Position = br.Position;
                                                newAtt.Height = textHeight;
                                                newAtt.Rotation = br.Rotation;
                                            }
                                            newAtt.Tag = tag;
                                            newAtt.TextString = name;
                                            newAtt.Layer = br.Layer;
                                            br.AttributeCollection.AppendAttribute(newAtt);
                                            tr.AddNewlyCreatedDBObject(newAtt, true);
                                            created = true;
                                        }
                                    }
                                    else
                                    {
                                        transformed = needsTransform;
                                        if (markAtt != null) updated = true;
                                        else created = true;
                                    }

                                    if (transformed) transformedCount++;
                                    if (updated) updatedAttributes++;
                                    if (created) createdAttributes++;
                                    okCount++;
                                    modifiedHandles.Add(normalizedHandle);
                                }
                            }
                        }
                    }

                    var detail = new Dictionary<string, object>
                    {
                        { "handle", handle },
                        { "name", name },
                        { "previousMark", previousMark },
                        { "block", blockName },
                        { "status", status },
                        { "transformed", transformed },
                        { "created", created },
                        { "updated", updated }
                    };
                    if (!string.IsNullOrEmpty(reason)) detail["reason"] = reason;
                    itemsOut.Add(detail);
                }

                if (simulation) tr.Abort(); else SafeCommit(tr);
            }
            if (!simulation && okCount > 0) BridgeRuntimeInfo.TouchActivity();

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "simulated", false },
                { "simulation", simulation },
                { "committed", !simulation },
                { "count", okCount },
                { "updatedAttributes", updatedAttributes },
                { "createdAttributes", createdAttributes },
                { "transformed", transformedCount },
                { "skipped", skipped },
                { "modifiedHandles", modifiedHandles },
                { "items", itemsOut }
            };
        }

        public Dictionary<string, object> GridTagging(Dictionary<string, object> req)
        {
            bool simulation = GetBool(req, "simulation", true);
            bool autoCreateLayer = GetBool(req, "autoCreateLayer", false);
            bool skipLocked = GetBool(req, "skipLocked", true);
            string blockName = GetString(req, "blockName", "").Trim();
            string tag = GetString(req, "attributeTag", "AXE_LABEL").Trim();
            if (string.IsNullOrEmpty(tag) || tag.Length > 255)
                throw new ArgumentException("Parametre 'attributeTag' invalide (1 a 255 caracteres).");

            var rawItems = req.ContainsKey("items") ? req["items"] as List<object> : null;
            if (rawItems == null || rawItems.Count == 0)
                throw new ArgumentException("Parametre 'items' requis (liste des etiquettes d'axes a inserer ou mettre a jour).");
            if (rawItems.Count > 5000)
                throw new ArgumentException("Lot limite a 5000 etiquettes par transaction.");

            var work = new List<Dictionary<string, object>>(rawItems.Count);
            for (int i = 0; i < rawItems.Count; i++)
            {
                var raw = rawItems[i] as Dictionary<string, object>;
                if (raw == null) throw new ArgumentException("Item invalide a l'index " + i + ".");
                string action = GetString(raw, "action", "IGNORE").Trim().ToUpperInvariant();
                if (action != "INSERT" && action != "UPDATE" && action != "REPLACE" && action != "IGNORE")
                    throw new ArgumentException("Action inconnue a l'index " + i + " : " + action);
                string label = GetString(raw, "axisLabel", "").Trim();
                if (action != "IGNORE" && (string.IsNullOrEmpty(label) || label.Length > 255))
                    throw new ArgumentException("Libelle d'axe invalide (1 a 255 caracteres) a l'index " + i + ".");
                string handle = GetString(raw, "handle", "").Trim();
                if (!string.IsNullOrEmpty(handle))
                {
                    long hvCheck;
                    if (!long.TryParse(handle, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out hvCheck))
                        throw new ArgumentException("Handle hexadecimal invalide a l'index " + i + " : " + handle);
                }
                double scale = GetDouble(raw, "scale", 1.0);
                if (!(scale > 0)) throw new ArgumentException("Facteur d'echelle invalide a l'index " + i + ".");
                var norm = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase)
                {
                    { "action", action },
                    { "axisHandle", GetString(raw, "axisHandle", "").Trim() },
                    { "axisLabel", label },
                    { "endpoint", GetString(raw, "endpoint", "").Trim() },
                    { "handle", handle },
                    { "layer", GetString(raw, "layer", "").Trim() },
                    { "x", GetDouble(raw, "x", 0) },
                    { "y", GetDouble(raw, "y", 0) },
                    { "z", GetDouble(raw, "z", 0) },
                    { "rotation", GetDouble(raw, "rotation", 0) },
                    { "scale", scale }
                };
                work.Add(norm);
            }

            bool needsDefinition = false;
            for (int i = 0; i < work.Count; i++)
            {
                string act = Convert.ToString(work[i]["action"]);
                if (act == "INSERT" || act == "REPLACE") { needsDefinition = true; break; }
            }

            Document doc = RequireDocument();
            int inserted = 0, updated = 0, replaced = 0, skipped = 0, okCount = 0;
            var itemsOut = new List<Dictionary<string, object>>(work.Count);
            var modifiedHandles = new List<object>();

            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var lt = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);
                var bt = (BlockTable)tr.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);

                BlockTableRecord blkDef = null;
                AttributeDefinition labelAttDef = null;
                if (needsDefinition)
                {
                    if (string.IsNullOrEmpty(blockName))
                        throw new ArgumentException("Parametre 'blockName' requis pour inserer des etiquettes d'axes.");
                    if (!bt.Has(blockName))
                        throw new ArgumentException("Definition de bloc introuvable dans le DWG : « " + blockName + " ».");
                    blkDef = tr.GetObject(bt[blockName], OpenMode.ForRead) as BlockTableRecord;
                    if (blkDef == null)
                        throw new ArgumentException("Definition de bloc introuvable dans le DWG : « " + blockName + " ».");
                    labelAttDef = FindAttributeDefinition(tr, blkDef, tag);
                    if (labelAttDef == null)
                        throw new InvalidOperationException("Le bloc « " + blockName + " » ne possede pas d'attribut « " + tag + " ».");
                }

                BlockTableRecord ms = null;
                if (!simulation) ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);

                for (int i = 0; i < work.Count; i++)
                {
                    if ((i % BatchYieldEveryEntities) == 0) EnsureOperationActive();
                    var item = work[i];
                    string action = Convert.ToString(item["action"]);
                    string label = Convert.ToString(item["axisLabel"]);
                    string axisHandle = Convert.ToString(item["axisHandle"]);
                    string endpoint = Convert.ToString(item["endpoint"]);
                    string handle = Convert.ToString(item["handle"]);
                    string layer = Convert.ToString(item["layer"]);
                    string status = simulation ? "DRY-RUN" : "OK";
                    string reason = "";
                    string previousTag = "";
                    string detailHandle = handle;
                    string actualBlock = "";

                    if (action == "IGNORE")
                    {
                        status = "IGNORE"; reason = "ACTION_IGNOREE"; skipped++;
                    }
                    else if (action == "INSERT")
                    {
                        actualBlock = blockName;
                        bool targetLocked = skipLocked && IsLayerLocked(tr, lt, layer);
                        if (targetLocked)
                        {
                            status = "IGNORE"; reason = "CALQUE_VERROUILLE"; skipped++;
                        }
                        else if (simulation)
                        {
                            inserted++; okCount++;
                        }
                        else
                        {
                            TryPrepareLayer(tr, lt, layer, autoCreateLayer);
                            double x = Convert.ToDouble(item["x"], CultureInfo.InvariantCulture);
                            double y = Convert.ToDouble(item["y"], CultureInfo.InvariantCulture);
                            double z = Convert.ToDouble(item["z"], CultureInfo.InvariantCulture);
                            double rotRad = Convert.ToDouble(item["rotation"], CultureInfo.InvariantCulture) * Math.PI / 180.0;
                            double scale = Convert.ToDouble(item["scale"], CultureInfo.InvariantCulture);
                            string appliedLayer = !string.IsNullOrEmpty(layer) && lt.Has(layer) ? layer : "";
                            BlockReference newBr = InsertTaggedBlock(tr, ms, blkDef, labelAttDef, tag, label, appliedLayer, x, y, z, rotRad, scale);
                            detailHandle = newBr.Handle.Value.ToString("X", CultureInfo.InvariantCulture);
                            actualBlock = blockName;
                            modifiedHandles.Add(detailHandle);
                            inserted++; okCount++;
                        }
                    }
                    else if (action == "UPDATE")
                    {
                        if (string.IsNullOrEmpty(handle))
                            throw new ArgumentException("Handle requis pour l'action UPDATE (index " + i + ").");
                        long hv;
                        ObjectId id = ObjectId.Null;
                        if (!long.TryParse(handle, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out hv)
                            || !doc.Database.TryGetObjectId(new Handle(hv), out id) || id.IsErased)
                        {
                            status = "IGNORE"; reason = "HANDLE_INTROUVABLE"; skipped++;
                        }
                        else
                        {
                            var ent = tr.GetObject(id, OpenMode.ForRead) as Entity;
                            var br = ent as BlockReference;
                            if (br == null)
                            {
                                status = "IGNORE"; reason = "PAS_UN_BLOC"; skipped++;
                            }
                            else if (skipLocked && IsLayerLocked(tr, lt, ent.Layer))
                            {
                                status = "IGNORE"; reason = "CALQUE_VERROUILLE"; skipped++;
                            }
                            else
                            {
                                string normalizedHandle = ent.Handle.Value.ToString("X", CultureInfo.InvariantCulture);
                                detailHandle = normalizedHandle;
                                actualBlock = GetBlockName(tr, br);
                                var defId = br.IsDynamicBlock ? br.DynamicBlockTableRecord : br.BlockTableRecord;
                                var def = tr.GetObject(defId, OpenMode.ForRead) as BlockTableRecord;
                                AttributeDefinition attDef = FindAttributeDefinition(tr, def, tag);
                                AttributeReference attRef = FindAttributeReference(tr, br, tag);
                                if (attRef == null && attDef == null)
                                    throw new InvalidOperationException("Le bloc « " + actualBlock + " » (handle " + normalizedHandle + ") ne possede pas d'attribut « " + tag + " ».");
                                if (attRef != null) previousTag = attRef.TextString ?? "";
                                bool lockedAtt = HasTruthyFlag(attRef, new[] { "LockPositionInBlock", "IsLocked", "LockPosition" })
                                    || HasTruthyFlag(attDef, new[] { "LockPositionInBlock", "IsLocked", "LockPosition" });
                                if (lockedAtt)
                                    throw new InvalidOperationException("Attribut « " + tag + " » verrouille dans le bloc « " + actualBlock + " » (handle " + normalizedHandle + ").");
                                bool constantAtt = HasTruthyFlag(attRef, new[] { "Constant", "IsConstant" })
                                    || HasTruthyFlag(attDef, new[] { "Constant", "IsConstant" });
                                if (constantAtt)
                                    throw new InvalidOperationException("Attribut « " + tag + " » constant dans le bloc « " + actualBlock + " » (handle " + normalizedHandle + ").");
                                if (!simulation)
                                {
                                    if (attRef != null)
                                    {
                                        attRef.UpgradeOpen();
                                        attRef.TextString = label;
                                    }
                                    else
                                    {
                                        br.UpgradeOpen();
                                        CreateTagAttribute(tr, br, attDef, tag, label, 0);
                                    }
                                    modifiedHandles.Add(normalizedHandle);
                                }
                                updated++; okCount++;
                            }
                        }
                    }
                    else if (action == "REPLACE")
                    {
                        if (string.IsNullOrEmpty(handle))
                            throw new ArgumentException("Handle requis pour l'action REPLACE (index " + i + ").");
                        bool targetLocked = skipLocked && IsLayerLocked(tr, lt, layer);
                        if (targetLocked)
                        {
                            status = "IGNORE"; reason = "CALQUE_VERROUILLE"; skipped++;
                        }
                        else
                        {
                            long hv;
                            ObjectId id = ObjectId.Null;
                            if (!long.TryParse(handle, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out hv)
                                || !doc.Database.TryGetObjectId(new Handle(hv), out id) || id.IsErased)
                            {
                                status = "IGNORE"; reason = "HANDLE_INTROUVABLE"; skipped++;
                            }
                            else
                            {
                                var ent = tr.GetObject(id, OpenMode.ForRead) as Entity;
                                var oldBr = ent as BlockReference;
                                if (oldBr == null)
                                {
                                    status = "IGNORE"; reason = "PAS_UN_BLOC"; skipped++;
                                }
                                else if (skipLocked && IsLayerLocked(tr, lt, ent.Layer))
                                {
                                    status = "IGNORE"; reason = "CALQUE_VERROUILLE"; skipped++;
                                }
                                else
                                {
                                    string oldHandle = ent.Handle.Value.ToString("X", CultureInfo.InvariantCulture);
                                    detailHandle = oldHandle;
                                    actualBlock = GetBlockName(tr, oldBr);
                                    var oldAtt = FindAttributeReference(tr, oldBr, tag);
                                    if (oldAtt != null) previousTag = oldAtt.TextString ?? "";
                                    if (simulation)
                                    {
                                        replaced++; okCount++;
                                    }
                                    else
                                    {
                                        TryPrepareLayer(tr, lt, layer, autoCreateLayer);
                                        oldBr.UpgradeOpen();
                                        oldBr.Erase();
                                        double x = Convert.ToDouble(item["x"], CultureInfo.InvariantCulture);
                                        double y = Convert.ToDouble(item["y"], CultureInfo.InvariantCulture);
                                        double z = Convert.ToDouble(item["z"], CultureInfo.InvariantCulture);
                                        double rotRad = Convert.ToDouble(item["rotation"], CultureInfo.InvariantCulture) * Math.PI / 180.0;
                                        double scale = Convert.ToDouble(item["scale"], CultureInfo.InvariantCulture);
                                        string appliedLayer = !string.IsNullOrEmpty(layer) && lt.Has(layer) ? layer : "";
                                        BlockReference newBr = InsertTaggedBlock(tr, ms, blkDef, labelAttDef, tag, label, appliedLayer, x, y, z, rotRad, scale);
                                        detailHandle = newBr.Handle.Value.ToString("X", CultureInfo.InvariantCulture);
                                        modifiedHandles.Add(detailHandle);
                                        replaced++; okCount++;
                                    }
                                }
                            }
                        }
                    }

                    var detail = new Dictionary<string, object>
                    {
                        { "action", action },
                        { "axisHandle", axisHandle },
                        { "axisLabel", label },
                        { "endpoint", endpoint },
                        { "handle", detailHandle },
                        { "label", label },
                        { "previousTag", previousTag },
                        { "block", actualBlock },
                        { "status", status }
                    };
                    if (!string.IsNullOrEmpty(reason)) detail["reason"] = reason;
                    itemsOut.Add(detail);
                }

                if (simulation) tr.Abort(); else SafeCommit(tr);
            }
            if (!simulation && okCount > 0) BridgeRuntimeInfo.TouchActivity();

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "simulated", false },
                { "simulation", simulation },
                { "committed", !simulation },
                { "count", okCount },
                { "inserted", inserted },
                { "updated", updated },
                { "replaced", replaced },
                { "skipped", skipped },
                { "modifiedHandles", modifiedHandles },
                { "items", itemsOut }
            };
        }

        private static AttributeDefinition FindAttributeDefinition(Transaction tr, BlockTableRecord def, string tag)
        {
            if (def == null) return null;
            try
            {
                foreach (ObjectId subId in def)
                {
                    if (subId.IsErased) continue;
                    var ad = tr.GetObject(subId, OpenMode.ForRead) as AttributeDefinition;
                    if (ad != null && string.Equals((ad.Tag ?? "").Trim(), tag, StringComparison.OrdinalIgnoreCase))
                        return ad;
                }
            }
            catch { }
            return null;
        }

        private static AttributeReference FindAttributeReference(Transaction tr, BlockReference br, string tag)
        {
            if (br == null) return null;
            try
            {
                foreach (ObjectId attId in br.AttributeCollection)
                {
                    if (attId.IsErased) continue;
                    var att = tr.GetObject(attId, OpenMode.ForRead) as AttributeReference;
                    if (att != null && string.Equals((att.Tag ?? "").Trim(), tag, StringComparison.OrdinalIgnoreCase))
                        return att;
                }
            }
            catch { }
            return null;
        }

        private static string GetBlockName(Transaction tr, BlockReference br)
        {
            try
            {
                var defId = br.IsDynamicBlock ? br.DynamicBlockTableRecord : br.BlockTableRecord;
                var def = tr.GetObject(defId, OpenMode.ForRead) as BlockTableRecord;
                return def != null ? def.Name ?? "" : "";
            }
            catch { return ""; }
        }

        private static bool IsLayerLocked(Transaction tr, LayerTable lt, string layer)
        {
            if (string.IsNullOrEmpty(layer) || lt == null || !lt.Has(layer)) return false;
            try
            {
                var ltr = tr.GetObject(lt[layer], OpenMode.ForRead) as LayerTableRecord;
                return ltr != null && ltr.IsLocked;
            }
            catch { return false; }
        }

        private static void TryPrepareLayer(Transaction tr, LayerTable lt, string layer, bool autoCreate)
        {
            if (string.IsNullOrEmpty(layer) || lt == null || lt.Has(layer) || !autoCreate) return;
            try
            {
                lt.UpgradeOpen();
                var ltr = new LayerTableRecord { Name = layer };
                lt.Add(ltr);
                tr.AddNewlyCreatedDBObject(ltr, true);
            }
            catch { }
        }

        private static bool HasTruthyFlag(object obj, string[] propertyNames)
        {
            if (obj == null) return false;
            Type t = obj.GetType();
            for (int i = 0; i < propertyNames.Length; i++)
            {
                try
                {
                    var prop = t.GetProperty(propertyNames[i], System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.IgnoreCase);
                    if (prop != null && prop.CanRead && prop.PropertyType == typeof(bool))
                    {
                        object v = prop.GetValue(obj, null);
                        if (v is bool && (bool)v) return true;
                    }
                }
                catch { }
            }
            return false;
        }

        private static AttributeReference CreateTagAttribute(Transaction tr, BlockReference br, AttributeDefinition attDef, string tag, string value, double fallbackHeight)
        {
            var newAtt = new AttributeReference();
            if (attDef != null)
            {
                try
                {
                    newAtt.Position = attDef.Position.TransformBy(br.BlockTransform);
                    double sy = 1.0;
                    try { sy = Math.Abs(br.ScaleFactors.Y); } catch { sy = 1.0; }
                    newAtt.Height = Math.Max(0.01, attDef.Height * sy);
                    newAtt.Rotation = attDef.Rotation + br.Rotation;
                }
                catch
                {
                    newAtt.Position = br.Position;
                    newAtt.Height = fallbackHeight > 0 ? fallbackHeight : 2.5;
                    newAtt.Rotation = br.Rotation;
                }
            }
            else
            {
                newAtt.Position = br.Position;
                newAtt.Height = fallbackHeight > 0 ? fallbackHeight : 2.5;
                newAtt.Rotation = br.Rotation;
            }
            newAtt.Tag = tag;
            newAtt.TextString = value;
            newAtt.Layer = br.Layer;
            br.AttributeCollection.AppendAttribute(newAtt);
            tr.AddNewlyCreatedDBObject(newAtt, true);
            return newAtt;
        }

        private static Dictionary<string, string> ApplyInsertAttributes(Transaction tr, BlockReference br, BlockTableRecord def, Dictionary<string, object> req)
        {
            var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var provided = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            object raw = FindDictValue(req, "attributes");
            if (raw == null) raw = FindDictValue(req, "attrs");
            var providedDict = raw as Dictionary<string, object>;
            if (providedDict != null)
            {
                foreach (var kv in providedDict)
                {
                    string key = string.IsNullOrEmpty(kv.Key) ? "" : kv.Key.Trim();
                    if (key.Length == 0) continue;
                    if (string.Equals(key, "__proto__", StringComparison.OrdinalIgnoreCase)
                        || string.Equals(key, "constructor", StringComparison.OrdinalIgnoreCase)
                        || string.Equals(key, "prototype", StringComparison.OrdinalIgnoreCase)) continue;
                    provided[key] = Convert.ToString(kv.Value, CultureInfo.InvariantCulture) ?? "";
                }
            }
            bool fillMissing = GetBool(req, "fillMissingAttrs", false);
            if (provided.Count == 0 && !fillMissing) return result;

            var defs = new List<AttributeDefinition>();
            var defTags = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (def != null)
            {
                try
                {
                    foreach (ObjectId subId in def)
                    {
                        if (subId.IsErased) continue;
                        var ad = tr.GetObject(subId, OpenMode.ForRead) as AttributeDefinition;
                        if (ad == null) continue;
                        string tag = (ad.Tag ?? "").Trim();
                        if (tag.Length == 0) continue;
                        if (HasTruthyFlag(ad, new[] { "Constant", "IsConstant" })) continue;
                        defs.Add(ad);
                        defTags.Add(tag);
                    }
                }
                catch { }
            }

            foreach (var ad in defs)
            {
                string tag = (ad.Tag ?? "").Trim();
                if (tag.Length == 0) continue;
                bool hasValue = false;
                string value = "";
                foreach (var kv in provided)
                {
                    if (string.Equals(kv.Key, tag, StringComparison.OrdinalIgnoreCase))
                    {
                        hasValue = true;
                        value = kv.Value;
                        break;
                    }
                }
                if (!hasValue && !fillMissing) continue;
                try
                {
                    CreateTagAttribute(tr, br, ad, ad.Tag ?? tag, value, 0);
                    result[tag] = value;
                }
                catch { }
            }

            foreach (var kv in provided)
            {
                if (defTags.Contains(kv.Key)) continue;
                if (result.ContainsKey(kv.Key)) continue;
                try
                {
                    CreateTagAttribute(tr, br, null, kv.Key, kv.Value, 0);
                    result[kv.Key] = kv.Value;
                }
                catch { }
            }
            return result;
        }

        private static BlockReference InsertTaggedBlock(Transaction tr, BlockTableRecord ms, BlockTableRecord blkDef, AttributeDefinition attDef, string tag, string value, string layer, double x, double y, double z, double rotRad, double scale)
        {
            var br = new BlockReference(new Point3d(x, y, z), blkDef.ObjectId)
            {
                Rotation = rotRad,
                ScaleFactors = new Scale3d(scale)
            };
            if (!string.IsNullOrEmpty(layer)) br.Layer = layer;
            ms.AppendEntity(br);
            tr.AddNewlyCreatedDBObject(br, true);
            CreateTagAttribute(tr, br, attDef, tag, value, 0);
            return br;
        }

        public Dictionary<string, object> FindReplaceAnnotations(Dictionary<string, object> req)
        {
            string find = GetString(req, "find", "");
            string replace = GetString(req, "replace", "");
            if (string.IsNullOrEmpty(find)) throw new ArgumentException("Parametre 'find' requis.");
            bool simulation = GetBool(req, "simulation", true);
            bool caseSensitive = GetBool(req, "caseSensitive", true);
            StringComparison cmp = caseSensitive ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase;
            HashSet<string> handleFilter = ParseCsvSet(req, "handles");

            Document doc = RequireDocument();
            int count = 0;
            var modifiedHandles = new List<string>();

            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var bt = (BlockTable)tr.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);
                var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);
                foreach (ObjectId oid in ms)
                {
                    if (oid.IsErased) continue;
                    var ent = tr.GetObject(oid, OpenMode.ForRead) as Entity;
                    if (ent == null) continue;
                    string h = ent.Handle.Value.ToString("X", CultureInfo.InvariantCulture);
                    if (handleFilter.Count > 0 && !handleFilter.Contains(h)) continue;

                    if (ent is DBText)
                    {
                        var t = (DBText)ent;
                        if (!string.IsNullOrEmpty(t.TextString) && t.TextString.IndexOf(find, cmp) >= 0)
                        {
                            if (!simulation)
                            {
                                t.UpgradeOpen();
                                t.TextString = ReplaceText(t.TextString, find, replace, cmp);
                            }
                            count++; modifiedHandles.Add(h);
                        }
                    }
                    else if (ent is MText)
                    {
                        var mt = (MText)ent;
                        if (!string.IsNullOrEmpty(mt.Contents) && mt.Contents.IndexOf(find, cmp) >= 0)
                        {
                            if (!simulation)
                            {
                                mt.UpgradeOpen();
                                mt.Contents = ReplaceText(mt.Contents, find, replace, cmp);
                            }
                            count++; modifiedHandles.Add(h);
                        }
                    }
                    else if (ent is BlockReference)
                    {
                        var br = (BlockReference)ent;
                        foreach (ObjectId attId in br.AttributeCollection)
                        {
                            if (attId.IsErased) continue;
                            var att = tr.GetObject(attId, OpenMode.ForRead) as AttributeReference;
                            if (att != null && !string.IsNullOrEmpty(att.TextString) && att.TextString.IndexOf(find, cmp) >= 0)
                            {
                                if (!simulation)
                                {
                                    att.UpgradeOpen();
                                    att.TextString = ReplaceText(att.TextString, find, replace, cmp);
                                }
                                count++; modifiedHandles.Add(h);
                            }
                        }
                    }
                }
                if (simulation) tr.Abort(); else SafeCommit(tr);
            }

            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "simulation", simulation }, { "count", count }, { "modifiedHandles", modifiedHandles }
            };
        }

        public Dictionary<string, object> AuditAnnotations(Dictionary<string, object> req)
        {
            double minHeight = GetDouble(req, "minTextHeight", 15.0);
            double maxHeight = GetDouble(req, "maxTextHeight", 500.0);
            HashSet<string> handleFilter = ParseCsvSet(req, "handles");
            Document doc = RequireDocument();
            var issues = new List<Dictionary<string, object>>();

            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var bt = (BlockTable)tr.GetObject(doc.Database.BlockTableId, OpenMode.ForRead);
                var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);
                foreach (ObjectId oid in ms)
                {
                    if (oid.IsErased) continue;
                    var ent = tr.GetObject(oid, OpenMode.ForRead) as Entity;
                    if (ent == null) continue;
                    string h = ent.Handle.Value.ToString("X", CultureInfo.InvariantCulture);
                    if (handleFilter.Count > 0 && !handleFilter.Contains(h)) continue;

                    if (ent is DBText)
                    {
                        var t = (DBText)ent;
                        if (string.IsNullOrWhiteSpace(t.TextString))
                            issues.Add(Issue("ANN-01", h, "Mineure", "DBText vide"));
                        else if (t.Height < minHeight || t.Height > maxHeight)
                            issues.Add(Issue("ANN-02", h, "Mineure", "Hauteur texte hors standard (" + Math.Round(t.Height, 2) + " mm)"));
                    }
                    else if (ent is MText)
                    {
                        var mt = (MText)ent;
                        if (string.IsNullOrWhiteSpace(mt.Text))
                            issues.Add(Issue("ANN-01", h, "Mineure", "MText vide"));
                        else if (mt.TextHeight < minHeight || mt.TextHeight > maxHeight)
                            issues.Add(Issue("ANN-02", h, "Mineure", "Hauteur MText hors standard (" + Math.Round(mt.TextHeight, 2) + " mm)"));
                    }
                }
                SafeCommit(tr);
            }

            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "count", issues.Count }, { "issues", issues }
            };
        }

        public Dictionary<string, object> ExecuteTransaction(Dictionary<string, object> req)
        {
            bool simulation = GetBool(req, "simulation", true);
            var rawHandles = req.ContainsKey("handles") ? req["handles"] as List<object> : null;
            string targetLayer = GetString(req, "layer", "").Trim();
            bool hasColor = HasNumber(req, "colorIndex");
            int colorIndex = (int)GetDouble(req, "colorIndex", 256);

            Document doc = RequireDocument();
            int touched = 0;
            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                var lt = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);
                bool validLayer = !string.IsNullOrEmpty(targetLayer) && lt.Has(targetLayer);

                if (rawHandles != null)
                {
                    int processed = 0;
                    foreach (object item in rawHandles)
                    {
                        if ((processed % BatchYieldEveryEntities) == 0) EnsureOperationActive();
                        processed++;
                        long hv; ObjectId oid;
                        if (!long.TryParse(Convert.ToString(item), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out hv)) continue;
                        if (!doc.Database.TryGetObjectId(new Handle(hv), out oid) || oid.IsErased) continue;
                        var ent = tr.GetObject(oid, simulation ? OpenMode.ForRead : OpenMode.ForWrite) as Entity;
                        if (ent == null) continue;
                        if (!simulation)
                        {
                            if (validLayer) ent.Layer = targetLayer;
                            if (hasColor && colorIndex >= 0 && colorIndex <= 256) ent.ColorIndex = colorIndex;
                        }
                        touched++;
                    }
                }
                if (simulation) tr.Abort(); else SafeCommit(tr);
            }

            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "simulation", simulation }, { "committed", !simulation },
                { "count", touched },
                { "status", simulation ? "Transaction C# dry-run annulee (" + touched + " entite(s))" : "Transaction C# commitée (" + touched + " entite(s))" }
            };
        }

        public Dictionary<string, object> ProcessBatchDwgs(Dictionary<string, object> req)
        {
            string rawFolder = GetString(req, "folder", "").Trim();
            string rawOutDir = GetString(req, "outputFolder", "").Trim();
            bool simulation = GetBool(req, "simulation", true);
            bool runQa = GetBool(req, "runQa", true);
            bool autoFix = GetBool(req, "autoFix", false);
            bool saveInPlace = GetBool(req, "saveInPlace", false);
            int limit = Math.Max(1, Math.Min(50, (int)GetDouble(req, "limit", 25)));
            string folder = ValidateSafePath(rawFolder, null, true);
            if (!Directory.Exists(folder)) throw new ArgumentException("Dossier introuvable : " + folder);

            string outDir = "";
            if (!string.IsNullOrEmpty(rawOutDir))
            {
                outDir = ValidateSafePath(rawOutDir, null, true);
                if (!simulation && !Directory.Exists(outDir))
                    Directory.CreateDirectory(outDir);
            }

            var qaCfg = (req.ContainsKey("qaProfile") ? req["qaProfile"] as Dictionary<string, object> : null)
                ?? new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
            bool checkDefpoints = GetBool(qaCfg, "checkDefpoints", true);
            bool checkLayer0 = GetBool(qaCfg, "checkLayer0", true);
            bool checkZeroLen = GetBool(qaCfg, "checkZeroLength", true);
            bool checkEmptyText = GetBool(qaCfg, "checkEmptyText", true);
            bool checkMissingMark = GetBool(qaCfg, "checkMissingMark", true);
            bool checkOpenPoly = GetBool(qaCfg, "checkOpenPolylines", false);
            bool checkDuplicates = GetBool(qaCfg, "checkDuplicates", true);
            double minTextH = GetDouble(qaCfg, "minTextHeight", 15.0);
            double qaTol = Math.Max(1e-6, GetDouble(qaCfg, "tolerance", 0.01));
            string fallbackLayer = GetString(qaCfg, "fallbackLayer", GetString(req, "fallbackLayer", "STRUCTURE"));
            var rawSteps = req.ContainsKey("steps") ? req["steps"] as List<object> : null;

            string[] files = Directory.GetFiles(folder, "*.dwg", SearchOption.TopDirectoryOnly);
            Array.Sort(files, StringComparer.OrdinalIgnoreCase);
            var rows = new List<Dictionary<string, object>>();
            int max = Math.Min(files.Length, limit);
            var batchSw = Stopwatch.StartNew();
            bool truncated = false;
            int remainingFiles = 0;

            for (int i = 0; i < max; i++)
            {
                if (IsCancellationRequested() || batchSw.ElapsedMilliseconds >= BatchTimeBudgetMs)
                {
                    truncated = true;
                    remainingFiles = max - i;
                    break;
                }
                string fp = files[i];
                string fname = Path.GetFileName(fp);
                var sw = Stopwatch.StartNew();
                try
                {
                    using (var sideDb = new Database(false, true))
                    {
                        sideDb.ReadDwgFile(fp, FileOpenMode.OpenForReadAndAllShare, true, "");
                        sideDb.CloseInput(true);

                        int msCount = 0;
                        int layerCount = 0;
                        int blockCount = 0;
                        int fixedCount = 0;
                        int modifiedCount = 0;
                        int matchedCount = 0;
                        string stepSummary = rawSteps != null && rawSteps.Count > 0 ? "0 etape" : "—";
                        var issues = new List<Dictionary<string, object>>();
                        bool didMutateDb = false;

                        using (Transaction tr = sideDb.TransactionManager.StartTransaction())
                        {
                            var lt = (LayerTable)tr.GetObject(sideDb.LayerTableId, OpenMode.ForRead);
                            foreach (ObjectId lid in lt) { if (!lid.IsErased) layerCount++; }

                            var bt = (BlockTable)tr.GetObject(sideDb.BlockTableId, OpenMode.ForRead);
                            foreach (ObjectId bid in bt)
                            {
                                if (bid.IsErased) continue;
                                var btr = tr.GetObject(bid, OpenMode.ForRead) as BlockTableRecord;
                                if (btr != null && !btr.IsLayout && !btr.IsAnonymous) blockCount++;
                            }

                            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);
                            var msEntities = new List<Entity>();
                            var msDtos = new List<Dictionary<string, object>>();
                            var entityByHandle = new Dictionary<string, Entity>(StringComparer.OrdinalIgnoreCase);
                            int scannedEntities = 0;
                            foreach (ObjectId oid in ms)
                            {
                                if ((scannedEntities % BatchYieldEveryEntities) == 0) EnsureBatchActive(batchSw);
                                scannedEntities++;
                                if (oid.IsErased) continue;
                                var ent = tr.GetObject(oid, OpenMode.ForRead) as Entity;
                                if (ent == null) continue;
                                msCount++;
                                msEntities.Add(ent);
                                bool closedFlag;
                                var dto = ReadEntityDto(ent, tr, out closedFlag);
                                msDtos.Add(dto);
                                entityByHandle[Convert.ToString(dto["handle"])] = ent;
                            }

                            // 1. Etapes du Workflow compilees executees sur la SideDatabase
                            var workingDtos = new List<Dictionary<string, object>>(msDtos);
                            matchedCount = workingDtos.Count;
                            int executedSteps = 0;
                            if (rawSteps != null && rawSteps.Count > 0)
                            {
                                for (int sIdx = 0; sIdx < rawSteps.Count; sIdx++)
                                {
                                    EnsureBatchActive(batchSw);
                                    var step = rawSteps[sIdx] as Dictionary<string, object>;
                                    if (step == null || !GetBool(step, "enabled", true)) continue;
                                    string op = GetString(step, "op", "").ToLowerInvariant();
                                    var sp = (step.ContainsKey("params") ? step["params"] as Dictionary<string, object> : null)
                                        ?? new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
                                    executedSteps++;

                                    if (op == "select")
                                    {
                                        string fLayer = GetString(sp, "layer", "");
                                        string fType = GetString(sp, "etype", "");
                                        string fBlkPfx = GetString(sp, "blockPrefix", "");
                                        string fMark = GetString(sp, "markContains", "");
                                        workingDtos = workingDtos.FindAll(d =>
                                            (string.IsNullOrEmpty(fLayer) || MatchesAnyCadPattern(Convert.ToString(d["layer"]), fLayer, false, "exact"))
                                            && (string.IsNullOrEmpty(fType) || MatchesAnyCadPattern(Convert.ToString(d["type"]), fType, false, "exact"))
                                            && (string.IsNullOrEmpty(fBlkPfx) || MatchesAnyCadPattern(Convert.ToString(d["block"]), fBlkPfx, false, "prefix"))
                                            && (string.IsNullOrEmpty(fMark) || MatchesAnyCadPattern(Convert.ToString(d["mark"]), fMark, false, "contains")));
                                        matchedCount = workingDtos.Count;
                                    }
                                    else if (op == "filter_exclude")
                                    {
                                        HashSet<string> exL = ParseCsvSet(sp, "excludeLayers");
                                        HashSet<string> exT = ParseCsvSet(sp, "excludeTypes");
                                        workingDtos = workingDtos.FindAll(d =>
                                            !MatchesAnyPatternSet(Convert.ToString(d["layer"]), exL, false, "exact") &&
                                            !MatchesAnyPatternSet(Convert.ToString(d["type"]), exT, false, "exact"));
                                        matchedCount = workingDtos.Count;
                                    }
                                    else if (op == "skip_locked")
                                    {
                                        var locked = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                                        bool skipFrozen = GetBool(sp, "skipFrozen", true);
                                        foreach (ObjectId lid in lt)
                                        {
                                            if (lid.IsErased) continue;
                                            var ltr = tr.GetObject(lid, OpenMode.ForRead) as LayerTableRecord;
                                            if (ltr != null && (ltr.IsLocked || (skipFrozen && ltr.IsFrozen))) locked.Add(ltr.Name);
                                        }
                                        workingDtos = workingDtos.FindAll(d => !locked.Contains(Convert.ToString(d["layer"])));
                                        matchedCount = workingDtos.Count;
                                    }
                                    else if (op == "overkill")
                                    {
                                        double otol = Math.Max(1e-6, GetDouble(sp, "tolerance", 0.01));
                                        var seenDto = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                                        var keptDto = new List<Dictionary<string, object>>();
                                        foreach (var d in workingDtos)
                                        {
                                            string k = Convert.ToString(d["type"]) + "|" + Convert.ToString(d["layer"]) + "|" +
                                                Math.Round(GetDouble(d, "x", 0) / otol) + "|" + Math.Round(GetDouble(d, "y", 0) / otol) + "|" + Math.Round(GetDouble(d, "length", 0) / otol);
                                            if (seenDto.Add(k)) keptDto.Add(d);
                                        }
                                        workingDtos = keptDto;
                                        matchedCount = workingDtos.Count;
                                    }
                                    else if (op == "sort")
                                    {
                                        SortDtos(workingDtos, GetString(sp, "by", "X"), string.Equals(GetString(sp, "dir", "ASC"), "DESC", StringComparison.OrdinalIgnoreCase));
                                    }
                                    else if (op == "guard")
                                    {
                                        int gmin = (int)GetDouble(sp, "min", 0);
                                        int gmax = (int)GetDouble(sp, "max", 0);
                                        if (workingDtos.Count < gmin)
                                            throw new InvalidOperationException("Garde batch echouee (" + workingDtos.Count + " < min " + gmin + ")");
                                        if (gmax > 0 && workingDtos.Count > gmax)
                                            throw new InvalidOperationException("Garde batch echouee (" + workingDtos.Count + " > max " + gmax + ")");
                                    }
                                    else if (op == "layer_create")
                                    {
                                        string newLayer = GetString(sp, "name", "").Trim();
                                        if (!string.IsNullOrEmpty(newLayer) && !lt.Has(newLayer) && !simulation)
                                        {
                                            lt.UpgradeOpen();
                                            var ltr = new LayerTableRecord();
                                            ltr.Name = newLayer;
                                            short ci = (short)Math.Max(1, Math.Min(255, (int)GetDouble(sp, "colorIndex", GetDouble(sp, "layerColorIndex", 4))));
                                            ltr.Color = BuildCadColor(ci, GetString(sp, "trueColor", GetString(sp, "layerTrueColor", "")));
                                            lt.Add(ltr);
                                            tr.AddNewlyCreatedDBObject(ltr, true);
                                            layerCount++;
                                            didMutateDb = true;
                                        }
                                    }
                                    else if (op == "modify")
                                    {
                                        string mop = GetString(sp, "op", "MOVE").ToUpperInvariant();
                                        string dstLayer = GetString(sp, "layer", "").Trim();
                                        double mdx = GetDouble(sp, "dx", 0);
                                        double mdy = GetDouble(sp, "dy", 0);
                                        bool canSetLayer = !string.IsNullOrEmpty(dstLayer) && lt.Has(dstLayer);
                                        foreach (var d in workingDtos)
                                        {
                                            Entity ent;
                                            if (!entityByHandle.TryGetValue(Convert.ToString(d["handle"]), out ent)) continue;
                                            if (!simulation)
                                            {
                                                ent.UpgradeOpen();
                                                if (mop == "CHANGE_LAYER" && canSetLayer) ent.Layer = dstLayer;
                                                else if (mop == "MOVE" && (mdx != 0 || mdy != 0)) ent.TransformBy(Matrix3d.Displacement(new Vector3d(mdx, mdy, 0)));
                                                else if (mop == "FLATTEN" && ent.Bounds.HasValue)
                                                    ent.TransformBy(Matrix3d.Displacement(new Vector3d(0, 0, -ent.Bounds.Value.MinPoint.Z)));
                                                didMutateDb = true;
                                            }
                                            modifiedCount++;
                                        }
                                    }
                                }
                                stepSummary = executedSteps + " etape(s) · " + matchedCount + " ent. ciblee(s)";
                            }

                            // 2. Controle QA/QC & Auto-Fix optionnel dans SideDatabase
                            if (runQa)
                            {
                                bool canAutoFix = autoFix && !simulation && !string.IsNullOrEmpty(fallbackLayer);
                                if (canAutoFix && !lt.Has(fallbackLayer))
                                {
                                    lt.UpgradeOpen();
                                    var fbLtr = new LayerTableRecord();
                                    fbLtr.Name = fallbackLayer;
                                    lt.Add(fbLtr);
                                    tr.AddNewlyCreatedDBObject(fbLtr, true);
                                    layerCount++;
                                    didMutateDb = true;
                                }
                                var seenQa = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                                int qaChecked = 0;
                                foreach (Entity ent in msEntities)
                                {
                                    if ((qaChecked % BatchYieldEveryEntities) == 0) EnsureBatchActive(batchSw);
                                    qaChecked++;
                                    string h = ent.Handle.Value.ToString("X", CultureInfo.InvariantCulture);
                                    if (checkDefpoints && string.Equals(ent.Layer, "DEFPOINTS", StringComparison.OrdinalIgnoreCase))
                                    {
                                        if (canAutoFix) { ent.UpgradeOpen(); ent.Layer = fallbackLayer; fixedCount++; didMutateDb = true; }
                                        else issues.Add(Issue("QA-01", h, "Majeure", "Entite sur DEFPOINTS"));
                                    }
                                    var pl = ent as Polyline;
                                    if (checkLayer0 && pl != null && ent.Layer == "0")
                                    {
                                        if (canAutoFix) { ent.UpgradeOpen(); ent.Layer = fallbackLayer; fixedCount++; didMutateDb = true; }
                                        else issues.Add(Issue("QA-02", h, "Majeure", "Polyligne sur calque 0"));
                                    }
                                    if (checkOpenPoly && pl != null && !pl.Closed)
                                        issues.Add(Issue("QA-08", h, "Mineure", "Polyligne ouverte"));
                                    var line = ent as Line;
                                    if (checkZeroLen && line != null && line.Length <= qaTol)
                                        issues.Add(Issue("QA-04", h, "Majeure", "Ligne de longueur nulle (<= " + qaTol + ")"));
                                    var txt = ent as DBText;
                                    if (txt != null)
                                    {
                                        if (checkEmptyText && string.IsNullOrWhiteSpace(txt.TextString))
                                            issues.Add(Issue("QA-03", h, "Mineure", "Texte vide"));
                                        else if (minTextH > 0 && txt.Height < minTextH)
                                            issues.Add(Issue("QA-07", h, "Mineure", "Hauteur texte " + Math.Round(txt.Height, 1) + " < " + minTextH));
                                    }
                                    if (checkMissingMark && ent is BlockReference)
                                    {
                                        bool hasMark = false;
                                        foreach (ObjectId attId in ((BlockReference)ent).AttributeCollection)
                                        {
                                            if (attId.IsErased) continue;
                                            var att = tr.GetObject(attId, OpenMode.ForRead) as AttributeReference;
                                            if (att != null && string.Equals(att.Tag, "MARK", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(att.TextString))
                                            { hasMark = true; break; }
                                        }
                                        if (!hasMark) issues.Add(Issue("QA-05", h, "Majeure", "Attribut MARK manquant"));
                                    }
                                    if (checkDuplicates && ent.Bounds.HasValue)
                                    {
                                        Point3d mn = ent.Bounds.Value.MinPoint;
                                        Point3d mx = ent.Bounds.Value.MaxPoint;
                                        string key = ent.GetRXClass().DxfName + "|" + ent.Layer + "|" +
                                            Math.Round(mn.X / qaTol) + "|" + Math.Round(mn.Y / qaTol) + "|" +
                                            Math.Round(mx.X / qaTol) + "|" + Math.Round(mx.Y / qaTol);
                                        if (!seenQa.Add(key)) issues.Add(Issue("CL-01", h, "Majeure", "Doublon geometrique (OVERKILL tol=" + qaTol + ")"));
                                    }
                                }
                            }

                            if (simulation || !didMutateDb) tr.Abort();
                            else
                            {
                                EnsureBatchActive(batchSw);
                                SafeCommit(tr);
                            }
                        }

                        string savedPath = "—";
                        if (!simulation && didMutateDb)
                        {
                            EnsureBatchActive(batchSw);
                            if (!string.IsNullOrEmpty(outDir))
                            {
                                savedPath = Path.Combine(outDir, fname);
                                sideDb.SaveAs(savedPath, DwgVersion.Current);
                            }
                            else if (saveInPlace)
                            {
                                savedPath = fp;
                                sideDb.SaveAs(fp, DwgVersion.Current);
                            }
                        }

                        int score = Math.Max(0, 100 - issues.Count * 9);
                        string statusLabel = simulation
                            ? "Analysé (dry-run)"
                            : (didMutateDb ? (savedPath != "—" ? "Modifié & enregistré" : "Modifié en mémoire") : "Conforme (lecture)");

                        rows.Add(new Dictionary<string, object>
                        {
                            { "Fichier", fname },
                            { "Chemin", fp },
                            { "Statut", statusLabel },
                            { "Entités", msCount },
                            { "Version", sideDb.OriginalFileVersion.ToString() },
                            { "Calques", layerCount },
                            { "Blocs", blockCount },
                            { "Score", score },
                            { "Anomalies", issues.Count },
                            { "Corrigées", fixedCount },
                            { "Modifiées", modifiedCount },
                            { "Sélectionnées", matchedCount },
                            { "Sauvegardé", savedPath },
                            { "DuréeMs", Math.Round(sw.Elapsed.TotalMilliseconds, 1) },
                            { "RésuméWorkflow", stepSummary },
                            { "Issues", issues }
                        });
                    }
                }
                catch (OperationCanceledException)
                {
                    truncated = true;
                    remainingFiles = max - i;
                    rows.Add(new Dictionary<string, object>
                    {
                        { "Fichier", fname },
                        { "Chemin", fp },
                        { "Statut", "Interrompu (budget ou annulation)" },
                        { "Entités", 0 },
                        { "Version", "?" },
                        { "Score", 0 },
                        { "Anomalies", 0 },
                        { "Corrigées", 0 },
                        { "Modifiées", 0 },
                        { "Sélectionnées", 0 },
                        { "Sauvegardé", "—" },
                        { "DuréeMs", Math.Round(sw.Elapsed.TotalMilliseconds, 1) },
                        { "Issues", new object[0] }
                    });
                    break;
                }
                catch (System.Exception ex)
                {
                    rows.Add(new Dictionary<string, object>
                    {
                        { "Fichier", fname },
                        { "Chemin", fp },
                        { "Statut", "Échec : " + ex.Message },
                        { "Entités", 0 },
                        { "Version", "?" },
                        { "Score", 0 },
                        { "Anomalies", 0 },
                        { "Corrigées", 0 },
                        { "Modifiées", 0 },
                        { "Sélectionnées", 0 },
                        { "Sauvegardé", "—" },
                        { "DuréeMs", Math.Round(sw.Elapsed.TotalMilliseconds, 1) },
                        { "Issues", new object[0] }
                    });
                }
            }

            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "simulation", simulation },
                { "folder", folder }, { "outputFolder", outDir },
                { "count", rows.Count }, { "processed", rows.Count }, { "remaining", remainingFiles },
                { "truncated", truncated }, { "rows", rows }
            };
        }

        public Dictionary<string, object> ExportPdf(Dictionary<string, object> req)
        {
            Document doc = RequireDocument();
            bool simulation = GetBool(req, "simulation", true);
            string rawOut = GetString(req, "outputPath", "").Trim();
            if (string.IsNullOrEmpty(rawOut))
            {
                string dir = Path.GetDirectoryName(doc.Name);
                string stem = Path.GetFileNameWithoutExtension(doc.Name);
                if (string.IsNullOrEmpty(dir)) dir = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                rawOut = Path.Combine(dir, stem + ".pdf");
            }
            string outPath = ValidateSafePath(rawOut, ".pdf", false);
            string parentDir = Path.GetDirectoryName(outPath);
            if (string.IsNullOrEmpty(parentDir) || !Directory.Exists(parentDir))
                throw new ArgumentException("Dossier de destination PDF introuvable : " + parentDir);

            string layoutName = LayoutManager.Current.CurrentLayout;
            if (simulation)
            {
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "simulated", false }, { "simulation", true },
                    { "exported", false }, { "path", outPath }, { "layout", layoutName }
                };
            }

            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                if (PlotFactory.ProcessPlotState != ProcessPlotState.NotPlotting)
                    throw new InvalidOperationException("Un trace AutoCAD est deja en cours.");

                ObjectId layoutId = LayoutManager.Current.GetLayoutId(layoutName);
                var layout = (Layout)tr.GetObject(layoutId, OpenMode.ForRead);
                using (var pi = new PlotInfo { Layout = layoutId })
                using (var ps = new PlotSettings(layout.ModelType))
                {
                    ps.CopyFrom(layout);

                    var psv = PlotSettingsValidator.Current;
                    try { psv.SetPlotConfigurationName(ps, "DWG To PDF.pc3", ps.CanonicalMediaName); }
                    catch { psv.SetPlotConfigurationName(ps, "AutoCAD PDF (General Documentation).pc3", ps.CanonicalMediaName); }
                    pi.OverrideSettings = ps;

                    using (var piv = new PlotInfoValidator { MediaMatchingPolicy = MatchingPolicy.MatchEnabled })
                    {
                        piv.Validate(pi);
                    }

                    using (PlotEngine pe = PlotFactory.CreatePublishEngine())
                    {
                        bool plotBegun = false;
                        bool documentBegun = false;
                        try
                        {
                            EnsureOperationActive();
                            pe.BeginPlot(null, null);
                            plotBegun = true;
                            pe.BeginDocument(pi, doc.Name, null, 1, true, outPath);
                            documentBegun = true;
                            using (var ppi = new PlotPageInfo())
                            {
                                pe.BeginPage(ppi, pi, true, null);
                                pe.BeginGenerateGraphics(null);
                                pe.EndGenerateGraphics(null);
                                pe.EndPage(null);
                            }
                            pe.EndDocument(null);
                            documentBegun = false;
                            pe.EndPlot(null);
                            plotBegun = false;
                        }
                        catch
                        {
                            try { if (documentBegun) pe.EndDocument(null); } catch { }
                            try { if (plotBegun) pe.EndPlot(null); } catch { }
                            throw;
                        }
                    }
                }
                SafeCommit(tr);
            }

            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "simulation", false },
                { "exported", true }, { "path", outPath }, { "layout", layoutName }
            };
        }

        public Dictionary<string, object> ExportDxf(Dictionary<string, object> req)
        {
            Document doc = RequireDocument();
            bool simulation = GetBool(req, "simulation", true);
            string rawOut = GetString(req, "outputPath", "").Trim();
            if (string.IsNullOrEmpty(rawOut))
            {
                string dir = Path.GetDirectoryName(doc.Name);
                string stem = Path.GetFileNameWithoutExtension(doc.Name);
                if (string.IsNullOrEmpty(dir)) dir = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                rawOut = Path.Combine(dir, stem + ".dxf");
            }
            string outPath = ValidateSafePath(rawOut, ".dxf", false);
            string parentDir = Path.GetDirectoryName(outPath);
            if (string.IsNullOrEmpty(parentDir) || !Directory.Exists(parentDir))
                throw new ArgumentException("Dossier de destination DXF introuvable : " + parentDir);

            if (simulation)
            {
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "simulated", false }, { "simulation", true },
                    { "exported", false }, { "path", outPath }
                };
            }

            using (doc.LockDocument())
            {
                EnsureOperationActive();
                doc.Database.DxfOut(outPath, 16, DwgVersion.Current);
            }

            return new Dictionary<string, object>
            {
                { "ok", true }, { "simulated", false }, { "simulation", false },
                { "exported", true }, { "path", outPath }
            };
        }

        private static List<Dictionary<string, object>> ReadSelectionIds(Document doc, ObjectId[] ids)
        {
            var entities = new List<Dictionary<string, object>>();
            using (doc.LockDocument())
            using (Transaction tr = doc.Database.TransactionManager.StartTransaction())
            {
                for (int i = 0; i < ids.Length && i < 2000; i++)
                {
                    ObjectId oid = ids[i];
                    if (oid.IsErased) continue;
                    var ent = tr.GetObject(oid, OpenMode.ForRead) as Entity;
                    if (ent == null) continue;
                    bool closedFlag;
                    entities.Add(ReadEntityDto(ent, tr, out closedFlag));
                }
                tr.Commit();
            }
            return entities;
        }

        private static string ReplaceText(string input, string find, string replace, StringComparison cmp)
        {
            if (string.IsNullOrEmpty(find)) return input;
            if (cmp == StringComparison.Ordinal) return input.Replace(find, replace ?? "");
            string replacement = replace ?? "";
            return Regex.Replace(input, Regex.Escape(find), m => replacement, RegexOptions.IgnoreCase, TimeSpan.FromMilliseconds(250));
        }

        private string ValidateSafePath(string rawPath, string expectedExt, bool isDirectory)
        {
            return BridgePathPolicy.ValidateSafePath(rawPath, expectedExt, isDirectory, _config != null ? _config.AllowedPathRoots : null);
        }

        private static Matrix3d BuildTransform(string op, Point3d basePt, double dx, double dy, double dz, double angleDeg, double factor, Dictionary<string, object> req)
        {
            if (op == "ROTATE")
                return Matrix3d.Rotation(angleDeg * Math.PI / 180.0, Vector3d.ZAxis, basePt);
            if (op == "SCALE")
                return Matrix3d.Scaling(factor, basePt);
            if (op == "MIRROR")
            {
                var p2 = new Point3d(GetDouble(req, "mirrorX", basePt.X), GetDouble(req, "mirrorY", basePt.Y + 100), basePt.Z);
                if (basePt.DistanceTo(p2) > 1e-6)
                    return Matrix3d.Mirroring(new Line3d(basePt, p2));
                return Matrix3d.Identity;
            }
            if (dx != 0 || dy != 0 || dz != 0)
                return Matrix3d.Displacement(new Vector3d(dx, dy, dz));
            return Matrix3d.Identity;
        }

        private static void ApplyTransform(Entity ent, string op, Point3d basePt, double dx, double dy, double dz, double angleDeg, double factor, Dictionary<string, object> req)
        {
            ent.TransformBy(BuildTransform(op, basePt, dx, dy, dz, angleDeg, factor, req));
        }

        private static void CopyBlockAttributes(Entity source, Entity target, Transaction tr, Matrix3d transform)
        {
            var sourceBr = source as BlockReference;
            var targetBr = target as BlockReference;
            if (sourceBr == null || targetBr == null) return;
            foreach (ObjectId attId in sourceBr.AttributeCollection)
            {
                if (attId.IsErased) continue;
                var att = tr.GetObject(attId, OpenMode.ForRead) as AttributeReference;
                if (att == null) continue;
                var attClone = att.Clone() as AttributeReference;
                if (attClone == null) continue;
                attClone.TransformBy(transform);
                targetBr.AttributeCollection.AppendAttribute(attClone);
                tr.AddNewlyCreatedDBObject(attClone, true);
            }
        }

        private static Dictionary<string, object> ReadEntityDto(Entity ent, Transaction tr, out bool isClosed)
        {
            isClosed = false;
            string dxfType = ent.GetRXClass().DxfName.ToUpperInvariant();
            string blockName = "";
            string mark = "";
            string text = "";
            Point3d pos = Point3d.Origin;
            double length = 0.0;
            double area = 0.0;
            double rot = 0.0;
            double scale = 1.0;
            double hText = 0.0;
            bool hasEndpoints = false;
            Point3d startPt = Point3d.Origin;
            Point3d endPt = Point3d.Origin;
            double radius = 0.0;
            double cx = double.NaN;
            double cy = double.NaN;
            double startAngleDeg = 0.0;
            double endAngleDeg = 0.0;
            bool hasArc = false;

            var br = ent as BlockReference;
            Dictionary<string, object> attributes = null;
            if (br != null)
            {
                pos = br.Position;
                rot = br.Rotation * 180.0 / Math.PI;
                try { scale = br.ScaleFactors.X; } catch { scale = 1.0; }
                var defId = br.IsDynamicBlock ? br.DynamicBlockTableRecord : br.BlockTableRecord;
                var def = (BlockTableRecord)tr.GetObject(defId, OpenMode.ForRead);
                blockName = def.Name;
                foreach (ObjectId attId in br.AttributeCollection)
                {
                    if (attId.IsErased) continue;
                    var att = tr.GetObject(attId, OpenMode.ForRead) as AttributeReference;
                    if (att == null) continue;
                    string attTag = (att.Tag ?? "").Trim();
                    if (attTag.Length == 0) continue;
                    if (attributes == null) attributes = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
                    if (!attributes.ContainsKey(attTag)) attributes[attTag] = att.TextString ?? "";
                    if (string.Equals(attTag, "MARK", StringComparison.OrdinalIgnoreCase))
                        mark = att.TextString ?? "";
                }
            }
            else if (ent is DBText)
            {
                var t = (DBText)ent;
                pos = t.Position; text = t.TextString; hText = t.Height; rot = t.Rotation * 180.0 / Math.PI;
            }
            else if (ent is MText)
            {
                var mt = (MText)ent;
                pos = mt.Location; text = mt.Text; hText = mt.TextHeight; rot = mt.Rotation * 180.0 / Math.PI;
            }
            else
            {
                var curve = ent as Curve;
                if (curve != null)
                {
                    try { pos = curve.StartPoint; } catch { }
                    try { length = curve.GetDistanceAtParameter(curve.EndParam); } catch { }
                    try { isClosed = curve.Closed; if (curve.Closed) area = curve.Area; } catch { }
                    if (ent is Line)
                    {
                        try { startPt = curve.StartPoint; endPt = curve.EndPoint; hasEndpoints = true; } catch { }
                    }
                    var polyClosed = ent as Polyline;
                    if (polyClosed != null)
                    {
                        try { isClosed = polyClosed.Closed; if (isClosed) area = polyClosed.Area; } catch { }
                    }
                    var circleEnt = ent as Circle;
                    if (circleEnt != null)
                    {
                        try { pos = circleEnt.Center; radius = circleEnt.Radius; } catch { }
                    }
                    var arcEnt = ent as Arc;
                    if (arcEnt != null)
                    {
                        try
                        {
                            pos = arcEnt.StartPoint;
                            radius = arcEnt.Radius;
                            cx = arcEnt.Center.X;
                            cy = arcEnt.Center.Y;
                            startAngleDeg = arcEnt.StartAngle * 180.0 / Math.PI;
                            endAngleDeg = arcEnt.EndAngle * 180.0 / Math.PI;
                            hasArc = true;
                        }
                        catch { hasArc = false; }
                    }
                }
                else if (ent.Bounds.HasValue)
                {
                    pos = ent.Bounds.Value.MinPoint;
                }
            }

            var polyPoints = new List<object>();
            var lwPoly = ent as Polyline;
            if (lwPoly != null)
            {
                try
                {
                    for (int i = 0; i < lwPoly.NumberOfVertices; i++)
                    {
                        Point2d vp = lwPoly.GetPoint2dAt(i);
                        double bulge = 0;
                        try { bulge = lwPoly.GetBulgeAt(i); } catch { bulge = 0; }
                        polyPoints.Add(new Dictionary<string, object>
                        {
                            { "x", Math.Round(vp.X, 3) },
                            { "y", Math.Round(vp.Y, 3) },
                            { "z", Math.Round(lwPoly.Elevation, 3) },
                            { "bulge", Math.Round(bulge, 6) }
                        });
                    }
                }
                catch { polyPoints.Clear(); }
            }
            if (polyPoints.Count == 0)
            {
                var sampledCurve = ent as Curve;
                if (sampledCurve != null && !(ent is Line) && !(ent is Polyline) && !(ent is Circle) && !(ent is Arc))
                {
                    try
                    {
                        double p0 = sampledCurve.StartParam;
                        double p1 = sampledCurve.EndParam;
                        if (!double.IsNaN(p0) && !double.IsNaN(p1) && Math.Abs(p1 - p0) > 1e-9)
                        {
                            const int steps = 48;
                            for (int i = 0; i <= steps; i++)
                            {
                                double t = p0 + (p1 - p0) * ((double)i / steps);
                                Point3d sp = sampledCurve.GetPointAtParameter(t);
                                polyPoints.Add(new Dictionary<string, object>
                                {
                                    { "x", Math.Round(sp.X, 3) },
                                    { "y", Math.Round(sp.Y, 3) },
                                    { "z", Math.Round(sp.Z, 3) }
                                });
                            }
                        }
                    }
                    catch { polyPoints.Clear(); }
                }
            }

            var dto = new Dictionary<string, object>
            {
                { "handle", ent.Handle.Value.ToString("X", CultureInfo.InvariantCulture) },
                { "type", dxfType },
                { "layer", ent.Layer },
                { "block", blockName },
                { "mark", mark },
                { "text", text },
                { "colorIndex", ent.ColorIndex },
                { "lt", ent.Linetype },
                { "x", Math.Round(pos.X, 3) },
                { "y", Math.Round(pos.Y, 3) },
                { "z", Math.Round(pos.Z, 3) },
                { "rot", Math.Round(rot, 2) },
                { "scale", Math.Round(scale, 4) },
                { "hText", Math.Round(hText, 2) },
                { "length", Math.Round(length, 3) },
                { "area", Math.Round(area, 3) }
            };
            if (polyPoints.Count > 0) dto["points"] = polyPoints;
            if (attributes != null && attributes.Count > 0) dto["attributes"] = attributes;
            if (hasEndpoints)
            {
                dto["start"] = new Dictionary<string, object>
                {
                    { "x", Math.Round(startPt.X, 3) },
                    { "y", Math.Round(startPt.Y, 3) },
                    { "z", Math.Round(startPt.Z, 3) }
                };
                dto["end"] = new Dictionary<string, object>
                {
                    { "x", Math.Round(endPt.X, 3) },
                    { "y", Math.Round(endPt.Y, 3) },
                    { "z", Math.Round(endPt.Z, 3) }
                };
            }
            if (!double.IsNaN(radius) && !double.IsInfinity(radius) && radius > 0)
                dto["radius"] = Math.Round(radius, 3);
            if (hasArc && !double.IsNaN(cx) && !double.IsNaN(cy))
            {
                dto["cx"] = Math.Round(cx, 3);
                dto["cy"] = Math.Round(cy, 3);
                dto["startAngle"] = Math.Round(startAngleDeg, 4);
                dto["endAngle"] = Math.Round(endAngleDeg, 4);
            }
            try
            {
                var ext = ent.Bounds;
                if (ext.HasValue && IsFinitePoint(ext.Value.MinPoint) && IsFinitePoint(ext.Value.MaxPoint))
                {
                    dto["bounds"] = new Dictionary<string, object>
                    {
                        { "min", Pt(ext.Value.MinPoint) },
                        { "max", Pt(ext.Value.MaxPoint) }
                    };
                }
            }
            catch { }
            dto["closed"] = isClosed;
            return dto;
        }

        private static void SortDtos(List<Dictionary<string, object>> list, string by, bool desc)
        {
            string k = by.ToLowerInvariant();
            list.Sort((a, b) =>
            {
                int r;
                if (k == "length" || k == "area" || k == "x" || k == "y" || k == "z")
                    r = GetDouble(a, k, 0).CompareTo(GetDouble(b, k, 0));
                else if (k == "layer" || k == "mark" || k == "type" || k == "block")
                    r = string.Compare(GetString(a, k, ""), GetString(b, k, ""), StringComparison.OrdinalIgnoreCase);
                else
                    r = string.Compare(GetString(a, "handle", ""), GetString(b, "handle", ""), StringComparison.OrdinalIgnoreCase);
                return desc ? -r : r;
            });
        }

        private static List<object> ExtractHandles(List<Dictionary<string, object>> list)
        {
            var outList = new List<object>(list.Count);
            for (int i = 0; i < list.Count; i++)
            {
                if (list[i].ContainsKey("handle")) outList.Add(list[i]["handle"]);
            }
            return outList;
        }

        private static HashSet<string> ParseCsvSet(Dictionary<string, object> d, string key)
        {
            var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (d == null || !d.ContainsKey(key) || d[key] == null) return set;
            var arr = d[key] as List<object>;
            if (arr != null)
            {
                foreach (object o in arr)
                {
                    string s = Convert.ToString(o).Trim();
                    if (!string.IsNullOrEmpty(s)) set.Add(s);
                }
                return set;
            }
            string raw = Convert.ToString(d[key]);
            foreach (string part in raw.Split(new[] { ',', ';' }, StringSplitOptions.RemoveEmptyEntries))
            {
                string s = part.Trim();
                if (!string.IsNullOrEmpty(s)) set.Add(s);
            }
            return set;
        }

        private static bool HasWildcard(string pattern)
        {
            return !string.IsNullOrEmpty(pattern) && (pattern.IndexOf('*') >= 0 || pattern.IndexOf('?') >= 0);
        }

        private static bool MatchesCadPattern(string value, string pattern, bool caseSensitive, string defaultMode)
        {
            string p = (pattern ?? "").Trim();
            if (string.IsNullOrEmpty(p)) return false;
            string v = (value ?? "").Trim();
            if (HasWildcard(p))
            {
                try
                {
                    string regexBody = "^" + Regex.Escape(p).Replace("\\*", ".*").Replace("\\?", ".") + "$";
                    RegexOptions opts = caseSensitive ? RegexOptions.None : RegexOptions.IgnoreCase;
                    return Regex.IsMatch(v, regexBody, opts, TimeSpan.FromMilliseconds(150));
                }
                catch
                {
                    return false;
                }
            }
            StringComparison cmp = caseSensitive ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase;
            if (defaultMode == "prefix") return v.StartsWith(p, cmp);
            if (defaultMode == "contains") return v.IndexOf(p, cmp) >= 0;
            return string.Equals(v, p, cmp);
        }

        private static bool MatchesAnyCadPattern(string value, string rawCsv, bool caseSensitive, string defaultMode)
        {
            if (string.IsNullOrEmpty(rawCsv)) return false;
            string[] parts = rawCsv.Split(new[] { ',', ';' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < parts.Length; i++)
            {
                string part = parts[i].Trim();
                if (!string.IsNullOrEmpty(part) && MatchesCadPattern(value, part, caseSensitive, defaultMode))
                    return true;
            }
            return false;
        }

        private static bool MatchesAnyPatternSet(string value, HashSet<string> patterns, bool caseSensitive, string defaultMode)
        {
            if (patterns == null || patterns.Count == 0) return false;
            foreach (string pat in patterns)
            {
                if (MatchesCadPattern(value, pat, caseSensitive, defaultMode))
                    return true;
            }
            return false;
        }

        private static double Snap(double v, double grid) { return grid > 0 ? Math.Round(v / grid) * grid : v; }

        private static Document RequireDocument()
        {
            Document doc = AcadApp.DocumentManager.MdiActiveDocument;
            if (doc == null) throw new InvalidOperationException("Aucun document DWG actif dans AutoCAD.");
            return doc;
        }

        private static Dictionary<string, object> StepTrace(string id, string op, string label, string status, int inCount, int outCount, double ms, string summary, string error)
        {
            var d = new Dictionary<string, object>
            {
                { "id", id }, { "op", op }, { "label", label }, { "status", status },
                { "inCount", inCount }, { "outCount", outCount },
                { "elapsedMs", Math.Round(ms, 2) }, { "summary", summary }
            };
            if (!string.IsNullOrEmpty(error)) d["error"] = error;
            return d;
        }

        private static Dictionary<string, object> Check(string id, bool ok, string detail)
        {
            return new Dictionary<string, object> { { "id", id }, { "ok", ok }, { "detail", detail } };
        }

        private static Dictionary<string, object> Issue(string rule, string handle, string severity, string msg)
        {
            return new Dictionary<string, object> { { "rule", rule }, { "handle", handle }, { "severity", severity }, { "msg", msg } };
        }

        private static Dictionary<string, object> Pt(Point3d p)
        {
            return new Dictionary<string, object> { { "x", Math.Round(p.X, 3) }, { "y", Math.Round(p.Y, 3) }, { "z", Math.Round(p.Z, 3) } };
        }

        private static bool IsFinitePoint(Point3d p)
        {
            return !double.IsNaN(p.X) && !double.IsNaN(p.Y) && !double.IsNaN(p.Z)
                && !double.IsInfinity(p.X) && !double.IsInfinity(p.Y) && !double.IsInfinity(p.Z);
        }

        private static string GetString(Dictionary<string, object> d, string k, string def)
        {
            return d != null && d.ContainsKey(k) && d[k] != null ? Convert.ToString(d[k], CultureInfo.InvariantCulture) : def;
        }

        private static bool TryParseTrueColorHex(string raw, out byte r, out byte g, out byte b)
        {
            r = 0; g = 0; b = 0;
            string s = (raw ?? "").Trim().TrimStart('#');
            if (s.Length == 3) s = new string(new[] { s[0], s[0], s[1], s[1], s[2], s[2] });
            if (s.Length != 6) return false;
            byte rr, gg, bb;
            if (!byte.TryParse(s.Substring(0, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out rr)) return false;
            if (!byte.TryParse(s.Substring(2, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out gg)) return false;
            if (!byte.TryParse(s.Substring(4, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out bb)) return false;
            r = rr; g = gg; b = bb;
            return true;
        }

        private static Color BuildCadColor(short fallbackAci, string trueColorHex)
        {
            byte r, g, b;
            if (!string.IsNullOrWhiteSpace(trueColorHex) && TryParseTrueColorHex(trueColorHex, out r, out g, out b))
                return Color.FromRgb(r, g, b);
            return Color.FromColorIndex(ColorMethod.ByAci, (short)Math.Max(1, Math.Min(255, (int)fallbackAci)));
        }

        private static Color BuildAutoLayerColor(Dictionary<string, object> req)
        {
            short ci = (short)Math.Max(1, Math.Min(255, (int)GetDouble(req, "layerColorIndex", 7)));
            return BuildCadColor(ci, GetString(req, "layerTrueColor", ""));
        }

        private static string ColorToTrueColorHex(Color color)
        {
            if (color == null || color.IsByAci || color.ColorMethod == ColorMethod.ByAci) return null;
            return string.Format(CultureInfo.InvariantCulture, "#{0:X2}{1:X2}{2:X2}", color.Red, color.Green, color.Blue);
        }

        private static bool GetBool(Dictionary<string, object> d, string k, bool def)
        {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return def;
            if (d[k] is bool) return (bool)d[k];
            bool b;
            return bool.TryParse(Convert.ToString(d[k]), out b) ? b : def;
        }

        private static bool HasNumber(Dictionary<string, object> d, string k)
        {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return false;
            string s = Convert.ToString(d[k], CultureInfo.InvariantCulture);
            double v;
            return !string.IsNullOrWhiteSpace(s) && double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out v);
        }

        private static double GetDouble(Dictionary<string, object> d, string k, double def)
        {
            if (!HasNumber(d, k)) return def;
            return double.Parse(Convert.ToString(d[k], CultureInfo.InvariantCulture), NumberStyles.Float, CultureInfo.InvariantCulture);
        }
    }
}
