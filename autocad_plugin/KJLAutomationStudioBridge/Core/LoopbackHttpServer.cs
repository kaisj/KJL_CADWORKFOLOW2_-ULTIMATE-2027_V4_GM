using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace KJL.AutomationStudio.Bridge.Core
{
    /// <summary>
    /// Serveur HTTP/1.1 leger sur TcpListener(IPAddress.Loopback, port).
    /// Zero dependance Autodesk : testable directement en vrai TCP/HTTP via KJLAutomationStudioBridge.Tests.
    /// Ne requiert AUCUN droit administrateur ni 'netsh http add urlacl'.
    /// Lie strictement a 127.0.0.1 (jamais expose sur le reseau local/public).
    /// </summary>
    public sealed class LoopbackHttpServer
    {
        private const int MaxConcurrentClients = 32;
        private static readonly UTF8Encoding Utf8NoBom = new UTF8Encoding(false);

        private readonly BridgeConfig _config;
        private readonly IBridgeDispatcher _dispatcher;
        private readonly ICadBridgeService _cad;
        private readonly SemaphoreSlim _connectionSlots = new SemaphoreSlim(MaxConcurrentClients, MaxConcurrentClients);
        private TcpListener _listener;
        private CancellationTokenSource _cts;
        private long _totalRequests;
        private int _boundPort;
        private volatile bool _running;

        public LoopbackHttpServer(BridgeConfig config, IBridgeDispatcher dispatcher, ICadBridgeService cad)
        {
            _config = config;
            _dispatcher = dispatcher;
            _cad = cad;
        }

        public bool IsRunning { get { return _running; } }
        public int BoundPort { get { return _boundPort > 0 ? _boundPort : _config.Port; } }
        public long TotalRequests { get { return Interlocked.Read(ref _totalRequests); } }

        public void Start()
        {
            if (_running) return;
            if (_config.RequireToken && (string.IsNullOrWhiteSpace(_config.AuthToken) || _config.AuthToken.Length < 16))
                throw new InvalidOperationException("Bridge refuse de demarrer : AuthToken de 16 caracteres minimum requis quand RequireToken est actif.");
            _cts = new CancellationTokenSource();
            // Liaison stricte sur IPAddress.Loopback (127.0.0.1). Port 0 autorise uniquement pour tests ephemeres.
            // Si le port principal est deja occupe par une autre session AutoCAD, bascule automatiquement sur la plage 5280..5295.
            _listener = StartListenerWithFallback(_config.Port, BridgeRuntimeInfo.PortRangeSpan);
            var ep = _listener.LocalEndpoint as IPEndPoint;
            _boundPort = ep != null ? ep.Port : _config.Port;
            BridgeRuntimeInfo.AuthHeader = !string.IsNullOrEmpty(_config.AuthHeader) ? _config.AuthHeader : BridgeRuntimeInfo.DefaultAuthHeader;
            _running = true;
            if (BridgeRuntimeInfo.IsRealAutoCadHost)
            {
                SessionRegistryHelper.WriteSessionFile(
                    BoundPort,
                    _config.AppId,
                    BridgeRuntimeInfo.ServiceName,
                    BridgeRuntimeInfo.TargetSeries,
                    BridgeRuntimeInfo.ExePath);
            }

            CancellationToken token = _cts.Token;
            Task.Run(() => AcceptLoopAsync(token));
        }

        private static TcpListener StartListenerWithFallback(int basePort, int span)
        {
            if (basePort == 0)
            {
                var ephemeral = new TcpListener(IPAddress.Loopback, 0);
                ephemeral.Server.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, false);
                ephemeral.Start(64);
                return ephemeral;
            }
            int maxAttempts = Math.Max(1, span);
            SocketException lastEx = null;
            for (int offset = 0; offset < maxAttempts; offset++)
            {
                int candidate = basePort + offset;
                if (candidate > 65535) break;
                var candidateListener = new TcpListener(IPAddress.Loopback, candidate);
                try
                {
                    candidateListener.Server.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, false);
                    candidateListener.Start(64);
                    return candidateListener;
                }
                catch (SocketException ex)
                {
                    lastEx = ex;
                    try { candidateListener.Stop(); } catch { }
                    if (ex.SocketErrorCode != SocketError.AddressAlreadyInUse && ex.SocketErrorCode != SocketError.AccessDenied)
                    {
                        throw;
                    }
                }
            }
            int endPort = Math.Min(65535, basePort + maxAttempts - 1);
            throw new InvalidOperationException(
                "Aucun port loopback disponible dans la plage " + basePort + "-" + endPort +
                (lastEx != null ? " (" + lastEx.SocketErrorCode + ")" : "."));
        }

        public void Stop()
        {
            int closingPort = _boundPort;
            _running = false;
            try { if (_cts != null) _cts.Cancel(); } catch { }
            try { if (_listener != null) _listener.Stop(); } catch { }
            try { if (_cts != null) _cts.Dispose(); } catch { }
            if (BridgeRuntimeInfo.IsRealAutoCadHost && closingPort > 0)
            {
                SessionRegistryHelper.RemoveSessionFile(closingPort);
            }
            _listener = null;
            _cts = null;
            _boundPort = 0;
        }

        private async Task AcceptLoopAsync(CancellationToken token)
        {
            while (_running && !token.IsCancellationRequested)
            {
                TcpClient client = null;
                try
                {
                    client = await _listener.AcceptTcpClientAsync().ConfigureAwait(false);
                    if (!_connectionSlots.Wait(0))
                    {
                        try { client.Close(); } catch { }
                        continue;
                    }
                    TcpClient captured = client;
                    var ignored = Task.Run(() => HandleClientWithSlotAsync(captured));
                }
                catch (ObjectDisposedException) { break; }
                catch (SocketException) { if (!_running) break; }
                catch
                {
                    if (client != null) { try { client.Close(); } catch { } }
                }
            }
        }

        private async Task HandleClientWithSlotAsync(TcpClient client)
        {
            try
            {
                await HandleClientAsync(client).ConfigureAwait(false);
            }
            finally
            {
                try { _connectionSlots.Release(); } catch { }
            }
        }

        private async Task HandleClientAsync(TcpClient client)
        {
            var sw = Stopwatch.StartNew();
            string allowedOrigin = null;
            using (client)
            {
                try
                {
                client.ReceiveTimeout = 10000;
                client.SendTimeout = 10000;
                using (NetworkStream stream = client.GetStream())
                {
                    try
                    {
            // Double verification : refuser tout pair non-loopback (le point distant peut
            // deja etre ferme si le client a annule entre l'accept et la lecture).
                        IPEndPoint remote = null;
                        try { remote = client.Client.RemoteEndPoint as IPEndPoint; } catch { remote = null; }
                        if (remote == null || !IPAddress.IsLoopback(remote.Address))
                        {
                            await SafeWriteAsync(stream, 403, "Forbidden", Error("FORBIDDEN", "Acces reserve a 127.0.0.1."), null).ConfigureAwait(false);
                            return;
                        }

                        string method, rawPath, body;
                        Dictionary<string, string> headers;
                        int readCode = ReadHttpRequest(stream, _config.MaxPayloadBytes, out method, out rawPath, out headers, out body);
                        string origin = headers.ContainsKey("origin") ? headers["origin"] : null;
                        allowedOrigin = IsAllowedLocalOrigin(origin) ? origin : null;
                        if (!string.IsNullOrEmpty(origin) && allowedOrigin == null)
                        {
                            await SafeWriteAsync(stream, 403, "Forbidden", Error("ORIGIN_FORBIDDEN", "Origine locale non autorisee."), null).ConfigureAwait(false);
                            return;
                        }

                        if (readCode == 413)
                        {
                            await SafeWriteAsync(stream, 413, "Payload Too Large", Error("PAYLOAD_TOO_LARGE", "Corps HTTP superieur a maxPayloadBytes."), allowedOrigin).ConfigureAwait(false);
                            return;
                        }
                        if (readCode != 200)
                        {
                            await SafeWriteAsync(stream, 400, "Bad Request", Error("BAD_REQUEST", "Requete HTTP invalide."), allowedOrigin).ConfigureAwait(false);
                            return;
                        }

                        if (!IsAllowedHostHeader(headers))
                        {
                            await SafeWriteAsync(stream, 403, "Forbidden", Error("HOST_FORBIDDEN", "En-tete Host non autorise (loopback uniquement)."), null).ConfigureAwait(false);
                            return;
                        }

                        if (string.Equals(method, "OPTIONS", StringComparison.OrdinalIgnoreCase))
                        {
                            await SafeWriteAsync(stream, 204, "No Content", null, allowedOrigin).ConfigureAwait(false);
                            return;
                        }

                        long reqSeq = Interlocked.Increment(ref _totalRequests);
                        string cleanPath = rawPath.Split(new[] { '?' }, 2)[0].TrimEnd('/');
                        if (string.IsNullOrEmpty(cleanPath)) cleanPath = "/";

                        // Verification du jeton local en temps constant : seules les sondes GET /health et GET /api/v1/ping sont publiques.
                        // Les autres methodes (POST, etc.) exigent le jeton avant tout parsing de corps.
                        bool isPublicProbe = string.Equals(method, "GET", StringComparison.OrdinalIgnoreCase)
                            && (string.Equals(cleanPath, "/health", StringComparison.OrdinalIgnoreCase)
                                || string.Equals(cleanPath, "/api/v1/ping", StringComparison.OrdinalIgnoreCase));
                        if (_config.RequireToken && !isPublicProbe)
                        {
                            string authHdr = !string.IsNullOrEmpty(_config.AuthHeader) ? _config.AuthHeader : BridgeRuntimeInfo.DefaultAuthHeader;
                            string provided = headers.ContainsKey(authHdr) ? headers[authHdr] : "";
                            if (!FixedTimeEquals(provided, _config.AuthToken))
                            {
                                await SafeWriteAsync(stream, 401, "Unauthorized", Error("UNAUTHORIZED", "En-tete " + authHdr + " invalide ou manquant."), allowedOrigin).ConfigureAwait(false);
                                return;
                            }
                        }

                        Dictionary<string, object> payload = await RouteAsync(method, rawPath, body, reqSeq).ConfigureAwait(false);
                        int status = payload.ContainsKey("_httpStatus") ? Convert.ToInt32(payload["_httpStatus"]) : 200;
                        string reason = status == 200 ? "OK" : status == 404 ? "Not Found" : status == 400 ? "Bad Request" : status == 409 ? "Conflict" : "Error";
                        payload.Remove("_httpStatus");
                        payload["elapsedMs"] = Math.Round(sw.Elapsed.TotalMilliseconds, 2);

                        await SafeWriteAsync(stream, status, reason, payload, allowedOrigin).ConfigureAwait(false);
                    }
                    catch (TimeoutException tex)
                    {
                        await SafeWriteAsync(stream, 504, "Gateway Timeout", Error("AUTOCAD_TIMEOUT", tex.Message), allowedOrigin).ConfigureAwait(false);
                    }
                    catch (FormatException fex)
                    {
                        await SafeWriteAsync(stream, 400, "Bad Request", Error("INVALID_JSON", fex.Message), allowedOrigin).ConfigureAwait(false);
                    }
                    catch (ArgumentException aex)
                    {
                        await SafeWriteAsync(stream, 400, "Bad Request", Error("INVALID_ARGUMENT", aex.Message), allowedOrigin).ConfigureAwait(false);
                    }
                    catch (InvalidOperationException ioex)
                    {
                        await SafeWriteAsync(stream, 409, "Conflict", Error("INVALID_STATE", ioex.Message), allowedOrigin).ConfigureAwait(false);
                    }
                    catch (Exception ex)
                    {
                        await SafeWriteAsync(stream, 500, "Internal Server Error", Error("BRIDGE_ERROR", "Erreur interne du bridge (" + ex.GetType().Name + ")."), allowedOrigin).ConfigureAwait(false);
                    }
                }
                }
                catch (Exception)
                {
                    // Client disparu brutalement (socket ferme, reset TCP...) : le bridge reste actif.
                }
            }
        }

        /// <summary>
        /// Ecriture de reponse tolérante : une socket déjà fermée ne doit jamais faire tomber le serveur.
        /// </summary>
        private static async Task SafeWriteAsync(NetworkStream stream, int status, string reason, Dictionary<string, object> payload, string allowedOrigin)
        {
            try
            {
                await WriteJsonAsync(stream, status, reason, payload, allowedOrigin).ConfigureAwait(false);
            }
            catch (Exception)
            {
                // Reponse impossible (client parti) : ignorée volontairement.
            }
        }

        private async Task<Dictionary<string, object>> RouteAsync(string method, string rawPath, string body, long reqSeq)
        {
            string[] parts = rawPath.Split(new[] { '?' }, 2);
            string path = parts[0].TrimEnd('/').ToLowerInvariant();
            if (string.IsNullOrEmpty(path)) path = "/";
            Dictionary<string, string> query = ParseQuery(parts.Length > 1 ? parts[1] : "");
            string m = method.ToUpperInvariant();
            int timeout = _config.RequestTimeoutMs;

            if (m == "GET" && path == "/health")
            {
                // Preuve HMAC(token, nonce) : permet au backend de verifier l'identite reelle du bridge
                // avant de lui transmettre le jeton (un processus local imposteur ne peut pas la forger).
                string healthNonce = query.ContainsKey("nonce") ? query["nonce"] : "";
                bool withProof = healthNonce.Length > 0 && healthNonce.Length <= 128 && !string.IsNullOrWhiteSpace(_config.AuthToken);
                var health = new Dictionary<string, object>
                {
                    { "ok", true },
                    { "simulated", false },
                    { "realAutoCadHost", BridgeRuntimeInfo.IsRealAutoCadHost },
                    { "appId", _config.AppId },
                    { "service", BridgeRuntimeInfo.ServiceName },
                    { "bundleName", _config.BundleName },
                    { "productCode", _config.ProductCode },
                    { "commandPrefix", _config.CommandPrefix },
                    { "authHeader", _config.AuthHeader },
                    { "version", BridgeRuntimeInfo.Version },
                    { "contractVersion", BridgeRuntimeInfo.ContractVersion },
                    { "target", BridgeRuntimeInfo.TargetSeries },
                    { "host", "127.0.0.1" },
                    { "port", BoundPort },
                    { "pid", Process.GetCurrentProcess().Id },
                    { "exePath", BridgeRuntimeInfo.ExePath },
                    { "windowTitle", BridgeWindowHelper.GetCurrentWindowTitle() },
                    { "isForeground", BridgeWindowHelper.IsCurrentProcessForeground() },
                    { "lastActivityUtcMs", BridgeRuntimeInfo.LastActivityUtcMs },
                    { "mainThreadId", _dispatcher.MainThreadId },
                    { "pendingQueue", _dispatcher.PendingCount },
                    { "totalRequests", TotalRequests },
                    { "requestSeq", reqSeq },
                    { "uptimeSec", Math.Round((DateTime.UtcNow - BridgeRuntimeInfo.StartedAtUtc).TotalSeconds, 1) },
                    { "requireToken", _config.RequireToken },
                    { "timestampUtc", DateTime.UtcNow }
                };
                if (withProof)
                {
                    health["nonce"] = healthNonce;
                    health["proof"] = ComputeHealthProof(_config.AuthToken, healthNonce, _config.AppId, BridgeRuntimeInfo.ServiceName);
                }
                return health;
            }

            if (m == "GET" && path == "/api/v1/ping")
            {
                string nonce = query.ContainsKey("nonce") ? query["nonce"] : "";
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "pong", true },
                    { "simulated", false },
                    { "appId", _config.AppId },
                    { "service", BridgeRuntimeInfo.ServiceName },
                    { "nonce", nonce },
                    { "requestSeq", reqSeq },
                    { "pid", Process.GetCurrentProcess().Id },
                    { "timestampUtc", DateTime.UtcNow }
                };
            }

            if (m == "GET" && path == "/api/v1/capabilities")
            {
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "simulated", false },
                    { "appId", _config.AppId },
                    { "bundleName", _config.BundleName },
                    { "commandPrefix", _config.CommandPrefix },
                    { "authHeader", _config.AuthHeader },
                    { "contractVersion", BridgeRuntimeInfo.ContractVersion },
                    { "pluginVersion", BridgeRuntimeInfo.Version },
                    { "target", BridgeRuntimeInfo.TargetSeries },
                    { "supportsBricks", true },
                    { "supportsAtomicPipeline", true },
                    { "endpoints", new[] {
                        "GET /health", "GET /api/v1/ping", "GET /api/v1/capabilities", "POST /api/v1/selftest",
                        "GET /api/v1/document/active", "GET /api/v1/documents", "POST /api/v1/document/switch", "POST /api/v1/document/open",
                        "POST /api/v1/session/focus",
                        "POST /api/v1/document/export-pdf", "POST /api/v1/document/export-dxf",
                        "GET /api/v1/layers", "POST /api/v1/layers", "POST /api/v1/layers/state", "POST /api/v1/layers/audit",
                        "GET /api/v1/blocks", "POST /api/v1/blocks/replace", "POST /api/v1/blocks/rename", "POST /api/v1/blocks/rename-selected", "POST /api/v1/blocks/grid-tagging",
                        "POST /api/v1/selection/query", "POST /api/v1/selection/interactive", "POST /api/v1/selection/point", "POST /api/v1/selection/previous",
                        "POST /api/v1/entities/create", "POST /api/v1/entities/modify",
                        "POST /api/v1/annotations/find-replace", "POST /api/v1/annotations/audit",
                        "POST /api/v1/qa/audit", "POST /api/v1/command/execute",
                        "POST /api/v1/transaction/execute", "POST /api/v1/pipeline/execute", "POST /api/v1/batch/process"
                    }},
                    { "pipelineOps", new[] {
                        "select", "filter_exclude", "skip_locked", "overkill", "sort", "limit",
                        "guard", "modify", "create", "layer_create", "layer_state", "audit",
                        "highlight", "snapshot", "command"
                    }},
                    { "persistentId", "Handle + DocumentFingerprintGuid (jamais ObjectId)" },
                    { "threadModel", "MainThreadDispatcher (Application.Idle + SynchronizationContext + LockDocument)" }
                };
            }

            Dictionary<string, object> req = (m == "POST") ? BridgeJson.ParseObject(body) : new Dictionary<string, object>();

            if (m == "POST" && path == "/api/v1/selftest")
                return await _dispatcher.InvokeAsync(() => _cad.RunSelfTest(), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/session/focus")
                return await _dispatcher.InvokeAsync(() => _cad.FocusSession(req), timeout).ConfigureAwait(false);
            if (m == "GET" && path == "/api/v1/document/active")
                return await _dispatcher.InvokeAsync(() => _cad.GetActiveDocument(), timeout).ConfigureAwait(false);
            if (m == "GET" && path == "/api/v1/documents")
            {
                if (BridgeRuntimeInfo.IsRealAutoCadHost && BridgeSessionCache.HasSnapshot)
                {
                    if (BridgeSessionCache.IsFresh(1200))
                    {
                        return BridgeSessionCache.BuildResponse(
                            Process.GetCurrentProcess().Id,
                            BridgeRuntimeInfo.TargetSeries,
                            BridgeRuntimeInfo.ExePath,
                            BridgeWindowHelper.IsCurrentProcessForeground(),
                            BridgeRuntimeInfo.LastActivityUtcMs);
                    }
                    try
                    {
                        var fresh = await _dispatcher.InvokeAsync(() => _cad.ListDocuments(), Math.Min(timeout, 450)).ConfigureAwait(false);
                        BridgeSessionCache.UpdateFromResponse(fresh);
                        return fresh;
                    }
                    catch (TimeoutException)
                    {
                        return BridgeSessionCache.BuildResponse(
                            Process.GetCurrentProcess().Id,
                            BridgeRuntimeInfo.TargetSeries,
                            BridgeRuntimeInfo.ExePath,
                            BridgeWindowHelper.IsCurrentProcessForeground(),
                            BridgeRuntimeInfo.LastActivityUtcMs);
                    }
                }
                var directDocs = await _dispatcher.InvokeAsync(() => _cad.ListDocuments(), timeout).ConfigureAwait(false);
                BridgeSessionCache.UpdateFromResponse(directDocs);
                return directDocs;
            }
            if (m == "POST" && path == "/api/v1/document/switch")
                return await _dispatcher.InvokeAsync(() => _cad.SwitchDocument(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/document/open")
                return await _dispatcher.InvokeAsync(() => _cad.OpenDocument(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/document/export-pdf")
                return await _dispatcher.InvokeAsync(() => _cad.ExportPdf(req), Math.Max(timeout, 30000)).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/document/export-dxf")
                return await _dispatcher.InvokeAsync(() => _cad.ExportDxf(req), Math.Max(timeout, 30000)).ConfigureAwait(false);
            if (m == "GET" && path == "/api/v1/layers")
                return await _dispatcher.InvokeAsync(() => _cad.GetLayers(), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/layers")
                return await _dispatcher.InvokeAsync(() => _cad.CreateLayer(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/layers/state")
                return await _dispatcher.InvokeAsync(() => _cad.SetLayerState(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/layers/audit")
                return await _dispatcher.InvokeAsync(() => _cad.AuditLayers(req), timeout).ConfigureAwait(false);
            if (m == "GET" && path == "/api/v1/blocks")
                return await _dispatcher.InvokeAsync(() => _cad.GetBlocks(), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/blocks/replace")
                return await _dispatcher.InvokeAsync(() => _cad.ReplaceBlocks(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/blocks/rename")
                return await _dispatcher.InvokeAsync(() => _cad.RenameBlocks(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/blocks/rename-selected")
                return await _dispatcher.InvokeAsync(() => _cad.RenameSelectedBlocks(req), Math.Max(timeout, 120000)).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/blocks/grid-tagging")
                return await _dispatcher.InvokeAsync(() => _cad.GridTagging(req), Math.Max(timeout, 120000)).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/selection/query")
                return await _dispatcher.InvokeAsync(() => _cad.QuerySelection(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/selection/interactive")
                return await _dispatcher.InvokeAsync(() => _cad.InteractiveSelection(req), Math.Max(timeout, 300000)).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/selection/point")
                return await _dispatcher.InvokeAsync(() => _cad.PickPoint(req), Math.Max(timeout, 300000)).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/selection/previous")
                return await _dispatcher.InvokeAsync(() => _cad.PreviousSelection(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/entities/create")
                return await _dispatcher.InvokeAsync(() => _cad.CreateEntity(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/entities/modify")
                return await _dispatcher.InvokeAsync(() => _cad.ModifyEntities(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/annotations/find-replace")
                return await _dispatcher.InvokeAsync(() => _cad.FindReplaceAnnotations(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/annotations/audit")
                return await _dispatcher.InvokeAsync(() => _cad.AuditAnnotations(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/qa/audit")
                return await _dispatcher.InvokeAsync(() => _cad.AuditDrawing(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/command/execute")
                return await _dispatcher.InvokeAsync(() => _cad.ExecuteCommand(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/transaction/execute")
                return await _dispatcher.InvokeAsync(() => _cad.ExecuteTransaction(req), timeout).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/pipeline/execute")
                return await _dispatcher.InvokeAsync(() => _cad.ExecutePipeline(req), Math.Max(timeout, 30000)).ConfigureAwait(false);
            if (m == "POST" && path == "/api/v1/batch/process")
                return await _dispatcher.InvokeAsync(() => _cad.ProcessBatchDwgs(req), Math.Max(timeout, 60000)).ConfigureAwait(false);

            var nf = Error("NOT_FOUND", "Endpoint inconnu : " + m + " " + path);
            nf["_httpStatus"] = 404;
            return nf;
        }

        private static Dictionary<string, string> ParseQuery(string qs)
        {
            var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (string.IsNullOrEmpty(qs)) return dict;
            string[] pairs = qs.Split(new[] { '&' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < pairs.Length; i++)
            {
                int eq = pairs[i].IndexOf('=');
                if (eq <= 0) { dict[Uri.UnescapeDataString(pairs[i])] = ""; continue; }
                string k = Uri.UnescapeDataString(pairs[i].Substring(0, eq).Replace('+', ' '));
                string v = Uri.UnescapeDataString(pairs[i].Substring(eq + 1).Replace('+', ' '));
                dict[k] = v;
            }
            return dict;
        }

        private const string HealthProofContext = "kjl-bridge-proof-v1";

        private static string ComputeHealthProof(string token, string nonce, string appId, string service)
        {
            string message = HealthProofContext + "|" + nonce + "|" + (appId ?? "") + "|" + (service ?? "");
            using (var hmac = new HMACSHA256(Utf8NoBom.GetBytes(token ?? "")))
            {
                byte[] hash = hmac.ComputeHash(Utf8NoBom.GetBytes(message));
                var sb = new StringBuilder(hash.Length * 2);
                for (int i = 0; i < hash.Length; i++) sb.Append(hash[i].ToString("x2", CultureInfo.InvariantCulture));
                return sb.ToString();
            }
        }

        private static bool FixedTimeEquals(string a, string b)
        {
            if (a == null || b == null) return false;
            byte[] ba = Utf8NoBom.GetBytes(a);
            byte[] bb = Utf8NoBom.GetBytes(b);
            int diff = ba.Length ^ bb.Length;
            int len = Math.Min(ba.Length, bb.Length);
            for (int i = 0; i < len; i++) diff |= (ba[i] ^ bb[i]);
            return diff == 0;
        }

        private static int ReadHttpRequest(
            NetworkStream stream, int maxPayload,
            out string method, out string path,
            out Dictionary<string, string> headers, out string body)
        {
            method = ""; path = ""; body = "";
            headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            using (var ms = new MemoryStream())
            {
                var buf = new byte[4096];
                int headerEnd = -1;
                while (headerEnd < 0)
                {
                    int read = stream.Read(buf, 0, buf.Length);
                    if (read <= 0) return 400;
                    ms.Write(buf, 0, read);
                    if (ms.Length > 65536) return 400;
                    headerEnd = FindHeaderEnd(ms.GetBuffer(), (int)ms.Length);
                }

                byte[] raw = ms.GetBuffer();
                int total = (int)ms.Length;
                string headerText = Encoding.ASCII.GetString(raw, 0, headerEnd);
                string[] lines = headerText.Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
                if (lines.Length == 0) return 400;

                string[] reqParts = lines[0].Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                if (reqParts.Length < 2) return 400;
                method = reqParts[0];
                path = reqParts[1];

                for (int i = 1; i < lines.Length; i++)
                {
                    int colon = lines[i].IndexOf(':');
                    if (colon <= 0) continue;
                    string k = lines[i].Substring(0, colon).Trim();
                    string v = lines[i].Substring(colon + 1).Trim();
                    headers[k] = v;
                }

                int bodyStart = headerEnd + 4;
                int alreadyRead = total - bodyStart;
                int contentLength = 0;
                if (headers.ContainsKey("content-length"))
                {
                    if (!int.TryParse(headers["content-length"], out contentLength) || contentLength < 0)
                        return 400;
                    if (contentLength > maxPayload)
                    {
                        // Sous Windows, fermer avant la fin de l'envoi provoque un reset cote client.
                        // Draine un petit surplus borne pour pouvoir renvoyer un vrai HTTP 413.
                        int remaining = Math.Max(0, contentLength - alreadyRead);
                        if (remaining <= 65536)
                        {
                            var discard = new byte[4096];
                            while (remaining > 0)
                            {
                                int read = stream.Read(discard, 0, Math.Min(discard.Length, remaining));
                                if (read <= 0) break;
                                remaining -= read;
                            }
                        }
                        return 413;
                    }
                }

                var bodyBytes = new byte[contentLength];
                if (contentLength > 0)
                {
                    int copy = Math.Min(alreadyRead, contentLength);
                    if (copy > 0) Buffer.BlockCopy(raw, bodyStart, bodyBytes, 0, copy);
                    int offset = copy;
                    while (offset < contentLength)
                    {
                        int read = stream.Read(bodyBytes, offset, contentLength - offset);
                        if (read <= 0) return 400;
                        offset += read;
                    }
                    body = Utf8NoBom.GetString(bodyBytes);
                }
                return 200;
            }
        }

        private static int FindHeaderEnd(byte[] data, int length)
        {
            for (int i = 0; i <= length - 4; i++)
            {
                if (data[i] == 13 && data[i + 1] == 10 && data[i + 2] == 13 && data[i + 3] == 10)
                    return i;
            }
            return -1;
        }

        private bool IsAllowedHostHeader(Dictionary<string, string> headers)
        {
            string host;
            if (headers == null || !headers.TryGetValue("host", out host) || string.IsNullOrWhiteSpace(host)) return false;
            host = host.Trim();
            string hostName;
            int port = -1;
            if (host.StartsWith("[", StringComparison.Ordinal))
            {
                int end = host.IndexOf(']');
                if (end < 0) return false;
                hostName = host.Substring(1, end - 1);
                string rest = host.Substring(end + 1);
                if (!string.IsNullOrEmpty(rest))
                {
                    if (!rest.StartsWith(":", StringComparison.Ordinal) || !int.TryParse(rest.Substring(1), out port)) return false;
                }
            }
            else
            {
                int colon = host.IndexOf(':');
                if (colon >= 0)
                {
                    if (host.IndexOf(':', colon + 1) >= 0) return false;
                    hostName = host.Substring(0, colon);
                    if (!int.TryParse(host.Substring(colon + 1), out port)) return false;
                }
                else
                {
                    hostName = host;
                }
            }
            if (!string.Equals(hostName, "127.0.0.1", StringComparison.Ordinal)
                && !string.Equals(hostName, "localhost", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(hostName, "::1", StringComparison.Ordinal))
                return false;
            int expectedPort = BoundPort;
            if (expectedPort > 0 && port >= 0 && port != expectedPort) return false;
            return true;
        }

        private bool IsAllowedLocalOrigin(string origin)
        {
            if (string.IsNullOrEmpty(origin) || _config.AllowedOrigins == null) return false;
            for (int i = 0; i < _config.AllowedOrigins.Length; i++)
            {
                if (string.Equals(origin, _config.AllowedOrigins[i], StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        private static async Task WriteJsonAsync(NetworkStream stream, int status, string reason, Dictionary<string, object> payload, string allowedOrigin)
        {
            byte[] bodyBytes = payload != null ? Utf8NoBom.GetBytes(BridgeJson.Serialize(payload)) : new byte[0];
            var sb = new StringBuilder();
            sb.Append("HTTP/1.1 ").Append(status).Append(' ').Append(reason).Append("\r\n");
            sb.Append("Content-Type: application/json; charset=utf-8\r\n");
            sb.Append("Content-Length: ").Append(bodyBytes.Length).Append("\r\n");
            sb.Append("Connection: close\r\n");
            sb.Append("Cache-Control: no-store\r\n");
            sb.Append("X-Content-Type-Options: nosniff\r\n");
            if (!string.IsNullOrEmpty(allowedOrigin))
            {
                sb.Append("Access-Control-Allow-Origin: ").Append(allowedOrigin).Append("\r\n");
                sb.Append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n");
                sb.Append("Access-Control-Allow-Headers: Content-Type, ").Append(BridgeRuntimeInfo.AuthHeader).Append("\r\n");
                sb.Append("Vary: Origin\r\n");
            }
            sb.Append("\r\n");

            byte[] headerBytes = Encoding.ASCII.GetBytes(sb.ToString());
            await stream.WriteAsync(headerBytes, 0, headerBytes.Length).ConfigureAwait(false);
            if (bodyBytes.Length > 0)
            {
                await stream.WriteAsync(bodyBytes, 0, bodyBytes.Length).ConfigureAwait(false);
            }
            await stream.FlushAsync().ConfigureAwait(false);
        }

        private static Dictionary<string, object> Error(string code, string message)
        {
            return new Dictionary<string, object>
            {
                { "ok", false },
                { "simulated", false },
                { "error", new Dictionary<string, object> { { "code", code }, { "message", message } } }
            };
        }
    }
}
