using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using KJL.AutomationStudio.Bridge.Core;

namespace KJL.AutomationStudio.Bridge.Tests
{
    /// <summary>
    /// Execute de vrais tests d'integration sur le vrai LoopbackHttpServer (sockets TCP 127.0.0.1)
    /// et le vrai BridgeJson (RFC 8259), avant tout deploiement dans ApplicationPlugins.
    /// Retourne code 0 si 100% PASS, code 1 sinon.
    /// </summary>
    internal static class Program
    {
        private sealed class InlineDispatcher : IBridgeDispatcher
        {
            private readonly int _id = Thread.CurrentThread.ManagedThreadId;
            public bool ForceTimeout { get; set; }
            public int PendingCount { get { return 0; } }
            public int MainThreadId { get { return _id; } }
            public bool IsOnMainThread { get { return Thread.CurrentThread.ManagedThreadId == _id; } }
            public Task<T> InvokeAsync<T>(Func<T> action, int timeoutMs)
            {
                if (ForceTimeout)
                {
                    var tcs = new TaskCompletionSource<T>();
                    tcs.SetException(new TimeoutException("Timeout test " + timeoutMs + " ms"));
                    return tcs.Task;
                }
                return Task.Run(action);
            }
        }

        private sealed class ProbeCadService : ICadBridgeService
        {
            public Dictionary<string, object> RunSelfTest() { return new Dictionary<string, object> { { "ok", true }, { "passed", true }, { "checks", new object[0] } }; }
            public Dictionary<string, object> GetActiveDocument() { return new Dictionary<string, object> { { "ok", true }, { "document", new Dictionary<string, object> { { "name", "PROBE.dwg" }, { "identity", "GUID-PROBE" } } } }; }
            public Dictionary<string, object> ListDocuments() { return new Dictionary<string, object> { { "ok", true }, { "count", 1 }, { "names", new object[] { "PROBE.dwg" } }, { "documents", new object[0] } }; }
            public Dictionary<string, object> SwitchDocument(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "switched", false }, { "document", new Dictionary<string, object> { { "name", "PROBE.dwg" } } } }; }
            public Dictionary<string, object> OpenDocument(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "opened", false }, { "document", new Dictionary<string, object> { { "name", "PROBE.dwg" } } } }; }
            public Dictionary<string, object> GetLayers() { return new Dictionary<string, object> { { "ok", true }, { "count", 1 }, { "layers", new object[] { new Dictionary<string, object> { { "handle", "10" }, { "name", "0" } } } } }; }
            public Dictionary<string, object> CreateLayer(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "created", false }, { "simulation", true } }; }
            public Dictionary<string, object> SetLayerState(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "name", req.ContainsKey("name") ? req["name"] : "0" } }; }
            public Dictionary<string, object> AuditLayers(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "count", 0 }, { "issues", new object[0] } }; }
            public Dictionary<string, object> GetBlocks() { return new Dictionary<string, object> { { "ok", true }, { "count", 0 }, { "blocks", new object[0] } }; }
            public Dictionary<string, object> ReplaceBlocks(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "count", 0 } }; }
            public Dictionary<string, object> RenameBlocks(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "count", 0 }, { "renamed", new object[0] } }; }
            public Dictionary<string, object> RenameSelectedBlocks(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "count", 0 }, { "items", new object[0] } }; }
            public Dictionary<string, object> GridTagging(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "count", 0 }, { "inserted", 0 }, { "updated", 0 }, { "replaced", 0 }, { "skipped", 0 }, { "items", new object[0] } }; }
            public Dictionary<string, object> QuerySelection(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "totalMatched", 0 }, { "entities", new object[0] } }; }
            public Dictionary<string, object> InteractiveSelection(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "status", "ok" }, { "entities", new object[0] } }; }
            public Dictionary<string, object> PickPoint(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "simulated", false }, { "cancelled", false }, { "status", "Point selectionne" }, { "x", 12.5 }, { "y", 34.5 }, { "z", 0.0 } }; }
            public Dictionary<string, object> PreviousSelection(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "totalMatched", 0 }, { "entities", new object[0] } }; }
            public Dictionary<string, object> CreateEntity(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "created", false }, { "simulation", true } }; }
            public Dictionary<string, object> ModifyEntities(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "modified", 0 } }; }
            public Dictionary<string, object> FindReplaceAnnotations(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "count", 0 } }; }
            public Dictionary<string, object> AuditAnnotations(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "count", 0 }, { "issues", new object[0] } }; }
            public Dictionary<string, object> AuditDrawing(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "score", 100 }, { "issues", new object[0] } }; }
            public Dictionary<string, object> ExecuteCommand(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "queued", req.ContainsKey("command") ? req["command"] : "" } }; }
            public Dictionary<string, object> ExecuteTransaction(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "simulation", true }, { "status", "ok" } }; }
            public Dictionary<string, object> ExecutePipeline(Dictionary<string, object> req)
            {
                var steps = req.ContainsKey("steps") ? req["steps"] as List<object> : null;
                if (steps == null) throw new ArgumentException("steps requis");
                return new Dictionary<string, object> { { "ok", true }, { "simulation", true }, { "committed", false }, { "stepCount", steps.Count } };
            }
            public Dictionary<string, object> ProcessBatchDwgs(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "count", 0 }, { "rows", new object[0] } }; }
            public Dictionary<string, object> ExportPdf(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "path", "probe.pdf" } }; }
            public Dictionary<string, object> ExportDxf(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "path", "probe.dxf" } }; }
            public Dictionary<string, object> FocusSession(Dictionary<string, object> req) { return new Dictionary<string, object> { { "ok", true }, { "focused", true } }; }
        }

        private static int Main(string[] args)
        {
            string jsonOut = null;
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == "--json") jsonOut = args[i + 1];

            var results = new List<Dictionary<string, object>>();
            int passed = 0, failed = 0;

            Action<string, Action> run = (name, fn) =>
            {
                var sw = Stopwatch.StartNew();
                try
                {
                    fn();
                    passed++;
                    Console.WriteLine("[PASS] " + name + " (" + sw.ElapsedMilliseconds + " ms)");
                    results.Add(new Dictionary<string, object> { { "name", name }, { "ok", true }, { "ms", sw.ElapsedMilliseconds } });
                }
                catch (Exception ex)
                {
                    failed++;
                    Console.WriteLine("[FAIL] " + name + " -> " + ex.Message);
                    results.Add(new Dictionary<string, object> { { "name", name }, { "ok", false }, { "ms", sw.ElapsedMilliseconds }, { "error", ex.Message } });
                }
            };

            run("JSON_Roundtrip_UTF8_Escapes", () =>
            {
                var src = new Dictionary<string, object>
                {
                    { "txt", "Étage R+2 \"A\\B\"\n\tOK" },
                    { "num", -123.456 },
                    { "flag", true },
                    { "nil", null },
                    { "arr", new object[] { 1, 2, "trois" } }
                };
                var back = BridgeJson.ParseObject(BridgeJson.Serialize(src));
                Assert(Convert.ToString(back["txt"]) == "Étage R+2 \"A\\B\"\n\tOK", "UTF-8/escape mismatch");
                Assert(Math.Abs(Convert.ToDouble(back["num"]) + 123.456) < 1e-9, "float mismatch");
                Assert(back["nil"] == null, "null mismatch");
            });

            run("JSON_Rejects_Malformed", () =>
            {
                bool threw = false;
                try { BridgeJson.ParseObject("{bad json"); } catch (FormatException) { threw = true; }
                Assert(threw, "FormatException attendue");
            });

            run("JSON_Rejects_Deep_Nesting_And_Keeps_Legit_Depth", () =>
            {
                string deep = "{\"a\":" + new string('[', 80) + new string(']', 80) + "}";
                bool threw = false;
                try { BridgeJson.ParseObject(deep); } catch (FormatException) { threw = true; }
                Assert(threw, "FormatException attendue au-dela de la profondeur maximale");
                var ok = BridgeJson.ParseObject("{\"steps\":[{\"id\":\"s1\",\"params\":{\"handles\":[\"1A\",\"2B\"]}}]}");
                Assert(ok.ContainsKey("steps"), "JSON legitime de profondeur raisonnable doit rester accepte");
            });

            var disp = new InlineDispatcher();
            var cfg = new BridgeConfig { Port = 0, RequireToken = true, AuthToken = "secret_kjl_12345", MaxPayloadBytes = 4096, RequestTimeoutMs = 2000 };
            var server = new LoopbackHttpServer(cfg, disp, new ProbeCadService());
            server.Start();
            int port = server.BoundPort;

            try
            {
                run("TCP_Health_Loopback_And_NotSimulated", () =>
                {
                    var r = RawHttp(port, "GET", "/health", null, null);
                    Assert(r.Item1 == 200, "HTTP " + r.Item1);
                    var d = BridgeJson.ParseObject(r.Item3);
                    Assert((bool)d["ok"] && !(bool)d["simulated"], "simulated doit etre false");
                    Assert(Convert.ToString(d["host"]) == "127.0.0.1", "host != 127.0.0.1");
                    Assert(Convert.ToString(d["appId"]) == BridgeRuntimeInfo.DefaultAppId, "appId inattendu");
                    Assert(Convert.ToString(d["service"]) == BridgeRuntimeInfo.DefaultServiceName, "service inattendu");
                    Assert(Convert.ToInt32(d["pid"]) > 0, "pid invalide");
                });

                run("TCP_Ping_Nonce_Echo", () =>
                {
                    string nonce = Guid.NewGuid().ToString("N");
                    var r = RawHttp(port, "GET", "/api/v1/ping?nonce=" + nonce, null, null);
                    Assert(r.Item1 == 200, "HTTP " + r.Item1);
                    var d = BridgeJson.ParseObject(r.Item3);
                    Assert(Convert.ToString(d["nonce"]) == nonce, "nonce non echo");
                });

                run("TCP_Health_Proof_Hmac_With_Nonce", () =>
                {
                    string nonce = "n" + Guid.NewGuid().ToString("N");
                    var r = RawHttp(port, "GET", "/health?nonce=" + nonce, null, null);
                    Assert(r.Item1 == 200, "HTTP " + r.Item1);
                    var d = BridgeJson.ParseObject(r.Item3);
                    string proof = d.ContainsKey("proof") ? Convert.ToString(d["proof"]) : "";
                    Assert(Convert.ToString(d["nonce"]) == nonce, "nonce health non echo");
                    string message = "kjl-bridge-proof-v1|" + nonce + "|" + BridgeRuntimeInfo.DefaultAppId + "|" + BridgeRuntimeInfo.DefaultServiceName;
                    using (var hmac = new HMACSHA256(new UTF8Encoding(false).GetBytes("secret_kjl_12345")))
                    {
                        byte[] hash = hmac.ComputeHash(new UTF8Encoding(false).GetBytes(message));
                        var sb = new StringBuilder();
                        for (int i = 0; i < hash.Length; i++) sb.Append(hash[i].ToString("x2"));
                        Assert(proof == sb.ToString(), "preuve HMAC /health incorrecte");
                    }
                    var noNonce = RawHttp(port, "GET", "/health", null, null);
                    var dn = BridgeJson.ParseObject(noNonce.Item3);
                    Assert(!dn.ContainsKey("proof"), "pas de preuve sans nonce");
                    var wrongLength = RawHttp(port, "GET", "/health?nonce=" + new string('a', 200), null, null);
                    var dw = BridgeJson.ParseObject(wrongLength.Item3);
                    Assert(!dw.ContainsKey("proof"), "nonce trop long doit etre ignore");
                });

                run("TCP_Auth_401_Without_Or_Wrong_Token", () =>
                {
                    var failClosed = new LoopbackHttpServer(new BridgeConfig { Port = 0, RequireToken = true, AuthToken = "" }, disp, new ProbeCadService());
                    bool refused = false;
                    try { failClosed.Start(); } catch (InvalidOperationException) { refused = true; } finally { failClosed.Stop(); }
                    Assert(refused, "Un jeton vide doit empecher le demarrage du bridge");
                    var r1 = RawHttp(port, "GET", "/api/v1/layers", null, null);
                    Assert(r1.Item1 == 401, "Attendu 401 sans token, recu " + r1.Item1);
                    var r2 = RawHttp(port, "GET", "/api/v1/layers", null, new Dictionary<string, string> { { "X-KJL-Studio-Token", "wrong" } });
                    Assert(r2.Item1 == 401, "Attendu 401 mauvais token, recu " + r2.Item1);
                    var r3 = RawHttp(port, "GET", "/api/v1/layers", null, new Dictionary<string, string> { { "X-KJL-Token", "secret_kjl_12345" } });
                    Assert(r3.Item1 == 401, "Attendu 401 avec ancien en-tete X-KJL-Token, recu " + r3.Item1);
                });

                var auth = new Dictionary<string, string> { { "X-KJL-Studio-Token", "secret_kjl_12345" } };

                run("TCP_Auth_200_With_Valid_Token", () =>
                {
                    var r = RawHttp(port, "GET", "/api/v1/capabilities", null, auth);
                    Assert(r.Item1 == 200, "HTTP " + r.Item1);
                    var d = BridgeJson.ParseObject(r.Item3);
                    Assert((bool)d["supportsAtomicPipeline"], "supportsAtomicPipeline attendu");
                });

                run("TCP_CORS_Allows_Localhost_Blocks_External", () =>
                {
                    var ok = RawHttp(port, "OPTIONS", "/health", null, new Dictionary<string, string> { { "Origin", "http://localhost:5173" } });
                    Assert(ok.Item1 == 204 && ok.Item2.IndexOf("Access-Control-Allow-Origin: http://localhost:5173", StringComparison.OrdinalIgnoreCase) >= 0, "CORS local refuse");
                    Assert(ok.Item2.IndexOf("Access-Control-Allow-Private-Network", StringComparison.OrdinalIgnoreCase) < 0, "En-tete Private-Network interdit");
                    var bad = RawHttp(port, "OPTIONS", "/health", null, new Dictionary<string, string> { { "Origin", "https://evil.example.com" } });
                    Assert(bad.Item1 == 403 && bad.Item2.IndexOf("Access-Control-Allow-Origin", StringComparison.OrdinalIgnoreCase) < 0, "CORS externe autorise a tort");
                    var subdomain = RawHttp(port, "OPTIONS", "/health", null, new Dictionary<string, string> { { "Origin", "http://localhost.evil.example" } });
                    Assert(subdomain.Item1 == 403 && subdomain.Item2.IndexOf("Access-Control-Allow-Origin", StringComparison.OrdinalIgnoreCase) < 0, "Contournement localhost.evil accepte");
                    var ipSubdomain = RawHttp(port, "OPTIONS", "/health", null, new Dictionary<string, string> { { "Origin", "http://127.0.0.1.evil.example" } });
                    Assert(ipSubdomain.Item1 == 403 && ipSubdomain.Item2.IndexOf("Access-Control-Allow-Origin", StringComparison.OrdinalIgnoreCase) < 0, "Contournement 127.0.0.1.evil accepte");
                });

                run("TCP_Host_Header_Loopback_Only", () =>
                {
                    var okLocalhost = RawHttpHost(port, "GET", "/health", null, null, "localhost:" + port);
                    Assert(okLocalhost.Item1 == 200, "Host localhost valide refuse: " + okLocalhost.Item1);
                    var okLoopback = RawHttpHost(port, "GET", "/health", null, null, "127.0.0.1:" + port);
                    Assert(okLoopback.Item1 == 200, "Host 127.0.0.1 valide refuse: " + okLoopback.Item1);
                    var evil = RawHttpHost(port, "GET", "/health", null, null, "evil.example:" + port);
                    Assert(evil.Item1 == 403, "Host etranger doit etre 403, recu " + evil.Item1);
                    var wrongPort = RawHttpHost(port, "GET", "/health", null, null, "127.0.0.1:" + (port + 1));
                    Assert(wrongPort.Item1 == 403, "Host mauvais port doit etre 403, recu " + wrongPort.Item1);
                    var missing = RawHttpHost(port, "GET", "/health", null, null, null);
                    Assert(missing.Item1 == 403, "Host absent doit etre 403, recu " + missing.Item1);
                });

                run("TCP_InvalidJson_400_And_NotFound_404", () =>
                {
                    var r400 = RawHttp(port, "POST", "/api/v1/selection/query", "{invalid", auth);
                    Assert(r400.Item1 == 400, "Attendu 400, recu " + r400.Item1);
                    var r404 = RawHttp(port, "GET", "/api/v1/does-not-exist", null, auth);
                    Assert(r404.Item1 == 404, "Attendu 404, recu " + r404.Item1);
                });

                run("TCP_Public_Probes_Get_Only", () =>
                {
                    var postHealth = RawHttp(port, "POST", "/health", "{}", null);
                    Assert(postHealth.Item1 == 401, "POST /health sans jeton doit etre 401, recu " + postHealth.Item1);
                    var postPing = RawHttp(port, "POST", "/api/v1/ping?nonce=x", "{}", null);
                    Assert(postPing.Item1 == 401, "POST /api/v1/ping sans jeton doit etre 401, recu " + postPing.Item1);
                    var getHealth = RawHttp(port, "GET", "/health", null, null);
                    Assert(getHealth.Item1 == 200, "GET /health public doit rester 200, recu " + getHealth.Item1);
                    var getPing = RawHttp(port, "GET", "/api/v1/ping?nonce=ok", null, null);
                    Assert(getPing.Item1 == 200, "GET /api/v1/ping public doit rester 200, recu " + getPing.Item1);
                });

                run("TCP_Deep_Json_Rejected_Without_Crash", () =>
                {
                    string deep = "{\"a\":" + new string('[', 200) + new string(']', 200) + "}";
                    var unauth = RawHttp(port, "POST", "/health", deep, null);
                    Assert(unauth.Item1 == 401, "POST /health imbrique sans jeton doit etre 401 avant tout parsing, recu " + unauth.Item1);
                    var authDeep = RawHttp(port, "POST", "/api/v1/selection/query", deep, auth);
                    Assert(authDeep.Item1 == 400, "JSON trop profond authentifie doit etre 400, recu " + authDeep.Item1);
                    var alive = RawHttp(port, "GET", "/health", null, null);
                    Assert(alive.Item1 == 200, "Le bridge doit rester vivant apres un JSON trop profond, recu " + alive.Item1);
                });

                run("TCP_PayloadTooLarge_413", () =>
                {
                    string big = "{\"x\":\"" + new string('A', 6000) + "\"}";
                    var r = RawHttp(port, "POST", "/api/v1/selection/query", big, auth);
                    Assert(r.Item1 == 413, "Attendu 413, recu " + r.Item1);
                });

                run("TCP_Pipeline_Route_And_Validation", () =>
                {
                    var rOk = RawHttp(port, "POST", "/api/v1/pipeline/execute", "{\"simulation\":true,\"steps\":[{\"op\":\"select\"},{\"op\":\"guard\"}]}", auth);
                    Assert(rOk.Item1 == 200, "HTTP " + rOk.Item1);
                    Assert(Convert.ToInt32(BridgeJson.ParseObject(rOk.Item3)["stepCount"]) == 2, "stepCount != 2");
                    var rBad = RawHttp(port, "POST", "/api/v1/pipeline/execute", "{}", auth);
                    Assert(rBad.Item1 == 400, "Attendu 400 sans steps, recu " + rBad.Item1);
                });

                run("TCP_Timeout_Maps_To_504", () =>
                {
                    disp.ForceTimeout = true;
                    try
                    {
                        var r = RawHttp(port, "GET", "/api/v1/document/active", null, auth);
                        Assert(r.Item1 == 504, "Attendu 504, recu " + r.Item1);
                    }
                    finally { disp.ForceTimeout = false; }
                });

                run("HTTP_Post_Blocks_Rename", () =>
                {
                    var r = RawHttp(port, "POST", "/api/v1/blocks/rename", "{\"renames\":[{\"oldName\":\"A\",\"newName\":\"B\"}],\"simulation\":true}", auth);
                    Assert(r.Item1 == 200, "Attendu 200, recu " + r.Item1);
                    var d = BridgeJson.ParseObject(r.Item3);
                    Assert((bool)d["ok"], "ok != true");
                });

                run("TCP_Concurrent_Burst_12_Requests", () =>
                {
                    long before = server.TotalRequests;
                    var tasks = new Task[12];
                    for (int i = 0; i < tasks.Length; i++)
                    {
                        tasks[i] = Task.Run(() =>
                        {
                            var r = RawHttp(port, "GET", "/health", null, null);
                            Assert(r.Item1 == 200, "Burst HTTP " + r.Item1);
                        });
                    }
                    Task.WaitAll(tasks);
                    Assert(server.TotalRequests >= before + 12, "Compteur totalRequests non incremente");
                });
            }
            finally
            {
                server.Stop();
            }

            run("TCP_Clean_Shutdown_Releases_Port", () =>
            {
                Assert(!server.IsRunning, "Serveur encore marque actif");
                var probe = new TcpListener(IPAddress.Loopback, port);
                probe.Start();
                probe.Stop();
            });

            run("TCP_MultiInstance_Fallback_Port", () =>
            {
                var probePort = new TcpListener(IPAddress.Loopback, 0);
                probePort.Start();
                int basePort = ((IPEndPoint)probePort.LocalEndpoint).Port;
                probePort.Stop();

                var s1 = new LoopbackHttpServer(new BridgeConfig { Port = basePort, RequireToken = true, AuthToken = "secret_kjl_12345" }, disp, new ProbeCadService());
                var s2 = new LoopbackHttpServer(new BridgeConfig { Port = basePort, RequireToken = true, AuthToken = "secret_kjl_12345" }, disp, new ProbeCadService());
                try
                {
                    s1.Start();
                    s2.Start();
                    Assert(s1.BoundPort == basePort, "Premier serveur attendu sur " + basePort + ", obtenu " + s1.BoundPort);
                    Assert(s2.BoundPort > basePort && s2.BoundPort < basePort + BridgeRuntimeInfo.PortRangeSpan, "Second serveur attendu sur port repli, obtenu " + s2.BoundPort);
                    var h2 = RawHttp(s2.BoundPort, "GET", "/health", null, null);
                    Assert(h2.Item1 == 200, "Health second serveur HTTP " + h2.Item1);
                    var d2 = BridgeJson.ParseObject(h2.Item3);
                    Assert(Convert.ToInt32(d2["port"]) == s2.BoundPort, "Port health != BoundPort");
                }
                finally
                {
                    s2.Stop();
                    s1.Stop();
                }
            });

            run("TCP_Cached_Documents_NonBlocking_When_AutoCad_Busy", () =>
            {
                var disp2 = new InlineDispatcher { ForceTimeout = true };
                var cfg2 = new BridgeConfig { Port = 0, RequireToken = true, AuthToken = "secret_kjl_12345" };
                var srv2 = new LoopbackHttpServer(cfg2, disp2, new ProbeCadService());
                bool prevHost = BridgeRuntimeInfo.IsRealAutoCadHost;
                try
                {
                    BridgeRuntimeInfo.IsRealAutoCadHost = false;
                    srv2.Start();
                    BridgeRuntimeInfo.IsRealAutoCadHost = true;
                    BridgeSessionCache.Update("PLAN_BG.dwg", "{BG-ID}", new List<Dictionary<string, object>>
                    {
                        new Dictionary<string, object>
                        {
                            { "name", "PLAN_BG.dwg" },
                            { "path", "C:\\Plans\\PLAN_BG.dwg" },
                            { "identity", "{BG-ID}" },
                            { "isReadOnly", false },
                            { "isActive", true }
                        }
                    });
                    var auth2 = new Dictionary<string, string> { { "X-KJL-Studio-Token", "secret_kjl_12345" } };
                    var docsRes = RawHttp(srv2.BoundPort, "GET", "/api/v1/documents", null, auth2);
                    Assert(docsRes.Item1 == 200, "Attendu 200 depuis cache meme si dispatcher bloque, recu " + docsRes.Item1);
                    var dd = BridgeJson.ParseObject(docsRes.Item3);
                    Assert((bool)dd["cached"], "cached=true attendu");
                    Assert(Convert.ToString(dd["activeDocument"]) == "PLAN_BG.dwg", "activeDocument cache mismatch");
                    Assert(Convert.ToInt32(dd["count"]) == 1, "count cache != 1");
                }
                finally
                {
                    BridgeSessionCache.Clear();
                    BridgeRuntimeInfo.IsRealAutoCadHost = prevHost;
                    srv2.Stop();
                }
            });

            run("Command_Policy_Allowlist_Blocks_Destructive_And_Unsafe", () =>
            {
                string err;
                string[] allowed = { "_.REGEN", "REGEN", "ZOOM E", "-PURGE", "AUDIT", "OVERKILL", "_.KJLASTUDIO_STATUS", "KJLASTUDIO_SELFTEST" };
                foreach (string c in allowed)
                    Assert(BridgeCommandPolicy.TryValidate(c, "KJLASTUDIO_", out err), "Doit autoriser '" + c + "' -> " + err);
                string[] blocked = {
                    "_.-WBLOCK", "_.-SAVEAS", "_.ERASE _ALL", "_.-PLOT", "SHELL", "_.NETLOAD evil.dll",
                    "_.SCRIPT foo.scr", "_.LISPSYS", "ERASE", "MOVE", "FOO", "KJLASTUDIO_",
                    "_.ZOOM(1)", "REGEN;ERASE", "REGEN\nERASE", new string('A', 300)
                };
                foreach (string c in blocked)
                    Assert(!BridgeCommandPolicy.TryValidate(c, "KJLASTUDIO_", out err), "Doit bloquer '" + c + "'");
                Assert(!BridgeCommandPolicy.TryValidate("KJLASTUDIO_STATUS", "", out err), "Prefixe vide ne doit rien autoriser");
                Assert(!BridgeCommandPolicy.TryValidate("KJLASTUDIO_STATUS", "K", out err), "Prefixe trop court ne doit rien autoriser");
                Assert(BridgeCommandPolicy.TryValidate("KJLBRIDGE_STATUS", "KJLBRIDGE_", out err), "Prefixe personnalise attendu");
            });

            run("Path_Policy_Blocks_System_ShortNames_ADS_UNC_And_Junctions", () =>
            {
                if (Path.DirectorySeparatorChar != '\\') return;
                string ok = BridgePathPolicy.ValidateSafePath("C:\\Projets\\QA\\PLAN_R+2.dwg", ".dwg", false, null);
                Assert(ok.EndsWith("PLAN_R+2.dwg", StringComparison.OrdinalIgnoreCase), "Chemin valide refuse: " + ok);

                string[] blocked = {
                    "C:\\Windows\\System32\\evil.dwg",
                    "c:\\WINDOWS\\System32\\evil.dwg",
                    "C:\\Windows.\\System32\\evil.dwg",
                    "C:\\Projets \\PLAN.dwg",
                    "C:\\Program Files\\Autodesk\\PLAN.dwg",
                    "C:\\ProgramData\\KJL\\PLAN.dwg",
                    "C:\\Users\\Public\\AppData\\Local\\KJL\\PLAN.dwg",
                    "C:\\Projets\\NUL.pdf",
                    "C:\\Projets\\out.pdf:stream",
                    "C:\\Projets\\.ssh\\id.dwg",
                    "C:\\Projets\\..\\Windows\\PLAN.dwg",
                    "\\\\localhost\\C$\\Windows\\evil.dwg",
                    "\\\\?\\C:\\Windows\\evil.dwg",
                    "\\\\.\\PhysicalDrive0",
                    "C:\\"
                };
                foreach (string p in blocked)
                    AssertThrowsArg(() => BridgePathPolicy.ValidateSafePath(p, ".dwg", false, null), "interdit");
                AssertThrowsArg(() => BridgePathPolicy.ValidateSafePath("C:\\Projets\\PLAN.txt", ".pdf", false, null), "Extension attendue");
                AssertThrowsArg(() => BridgePathPolicy.ValidateSafePath("C:\\Projets\\PLAN.dwg", ".dwg", false, new[] { "C:\\Autre" }), "allowedPathRoots");
                string confined = BridgePathPolicy.ValidateSafePath("c:\\projets\\Sub\\PLAN.dwg", ".dwg", false, new[] { "C:\\Projets" });
                Assert(confined.EndsWith("PLAN.dwg", StringComparison.OrdinalIgnoreCase), "Racine autorisee refusee");

                string docs = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                if (string.IsNullOrEmpty(docs) || !Directory.Exists(docs)) return;
                string baseDir = Path.Combine(docs, "KJLPolicyTest_" + Guid.NewGuid().ToString("N"));
                string link = Path.Combine(baseDir, "lien_systeme");
                try
                {
                    Directory.CreateDirectory(baseDir);
                    string winDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
                    string system32 = Path.Combine(winDir, "System32");
                    if (TryCreateJunction(link, system32))
                    {
                        AssertThrowsArg(() => BridgePathPolicy.ValidateSafePath(Path.Combine(link, "evil.dwg"), ".dwg", false, null), "interdit");
                    }
                }
                finally
                {
                    try { if (Directory.Exists(link)) Directory.Delete(link, false); } catch { }
                    try { if (Directory.Exists(baseDir)) Directory.Delete(baseDir, true); } catch { }
                }
            });

            var summary = new Dictionary<string, object>
            {
                { "ok", failed == 0 }, { "passed", passed }, { "failed", failed },
                { "total", passed + failed }, { "tests", results }
            };
            if (!string.IsNullOrEmpty(jsonOut))
                File.WriteAllText(jsonOut, BridgeJson.Serialize(summary), new UTF8Encoding(false));

            Console.WriteLine(string.Format("RESULTAT: {0}/{1} PASS ({2} FAIL)", passed, passed + failed, failed));
            return failed == 0 ? 0 : 1;
        }

        private static Tuple<int, string, string> RawHttp(int port, string method, string path, string body, Dictionary<string, string> headers)
        {
            return RawHttpHost(port, method, path, body, headers, "127.0.0.1:" + port);
        }

        private static Tuple<int, string, string> RawHttpHost(int port, string method, string path, string body, Dictionary<string, string> headers, string hostHeader)
        {
            byte[] bodyBytes = body != null ? Encoding.UTF8.GetBytes(body) : new byte[0];
            var sb = new StringBuilder();
            sb.Append(method).Append(' ').Append(path).Append(" HTTP/1.1\r\n");
            if (hostHeader != null)
                sb.Append("Host: ").Append(hostHeader).Append("\r\n");
            sb.Append("Connection: close\r\n");
            if (body != null)
            {
                sb.Append("Content-Type: application/json\r\n");
                sb.Append("Content-Length: ").Append(bodyBytes.Length).Append("\r\n");
            }
            if (headers != null)
                foreach (var kv in headers) sb.Append(kv.Key).Append(": ").Append(kv.Value).Append("\r\n");
            sb.Append("\r\n");

            using (var client = new TcpClient())
            {
                client.Connect(IPAddress.Loopback, port);
                using (var ns = client.GetStream())
                {
                    byte[] hb = Encoding.ASCII.GetBytes(sb.ToString());
                    ns.Write(hb, 0, hb.Length);
                    if (bodyBytes.Length > 0) ns.Write(bodyBytes, 0, bodyBytes.Length);
                    ns.Flush();

                    using (var ms = new MemoryStream())
                    {
                        var buf = new byte[4096];
                        int n;
                        while ((n = ns.Read(buf, 0, buf.Length)) > 0) ms.Write(buf, 0, n);
                        string raw = Encoding.UTF8.GetString(ms.ToArray());
                        int sep = raw.IndexOf("\r\n\r\n", StringComparison.Ordinal);
                        string hdr = sep >= 0 ? raw.Substring(0, sep) : raw;
                        string bdy = sep >= 0 ? raw.Substring(sep + 4) : "";
                        string[] first = hdr.Split(new[] { ' ' }, 3);
                        int code = first.Length >= 2 ? int.Parse(first[1]) : 0;
                        return Tuple.Create(code, hdr, bdy);
                    }
                }
            }
        }

        private static void Assert(bool cond, string msg)
        {
            if (!cond) throw new InvalidOperationException(msg);
        }

        private static void AssertThrowsArg(Action action, string expectedFragment)
        {
            try
            {
                action();
            }
            catch (ArgumentException ex)
            {
                Assert(ex.Message.IndexOf(expectedFragment, StringComparison.OrdinalIgnoreCase) >= 0, "Message inattendu : " + ex.Message);
                return;
            }
            throw new InvalidOperationException("ArgumentException attendue (" + expectedFragment + ")");
        }

        private static bool TryCreateJunction(string link, string target)
        {
            try
            {
                var psi = new ProcessStartInfo("cmd.exe", "/c mklink /J \"" + link + "\" \"" + target + "\"");
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                using (var p = Process.Start(psi))
                {
                    if (p == null) return false;
                    p.WaitForExit(5000);
                    return p.ExitCode == 0 && Directory.Exists(link);
                }
            }
            catch { return false; }
        }
    }
}
