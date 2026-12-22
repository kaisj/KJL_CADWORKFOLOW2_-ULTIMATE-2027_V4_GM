using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;

namespace KJL.AutomationStudio.Bridge.Core
{
    /// <summary>
    /// Identite unique et metadonnees runtime du plugin KJL AutoCAD Automation Studio.
    /// Evite toute confusion ou collision avec d'autres plugins KJL (ex. KJLProToolsBridge, KJLCadBridge).
    /// Zero dependance Autodesk pour permettre les tests TCP/HTTP autonomes.
    /// </summary>
    public static class BridgeRuntimeInfo
    {
        public const string ContractVersion = "1.3";
        public const string DefaultAppId = "kjl-automation-studio-bridge";
        public const string DefaultServiceName = "KJLAutomationStudioBridge";
        public const string DefaultProductCode = "{0BA4B1BA-2CCD-44DE-80E8-77161DAF637E}";
        public const string DefaultUpgradeCode = "{EDA3241E-EF22-4A2B-996F-1B42084C0171}";
        public const string DefaultCommandGroup = "KJLAUTOSTUDIO";
        public const string DefaultCommandPrefix = "KJLASTUDIO_";
        public const string DefaultAuthHeader = "X-KJL-Studio-Token";
        public const int DefaultPort = 5280;
        public const int PortRangeSpan = 16;

        private static readonly DateTime UnixEpochUtc = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        private static long _lastActivityUtcMs = CurrentUnixMs();

        public static string AppId = DefaultAppId;
        public static string ServiceName = DefaultServiceName;
        public static string BundleName = DefaultServiceName;
        public static string ProductCode = DefaultProductCode;
        public static string CommandPrefix = DefaultCommandPrefix;
        public static string AuthHeader = DefaultAuthHeader;
        public static string Version = "3.0.0";
        public static string TargetSeries = "R25.1 (2026 / net8.0-windows)";
        public static DateTime StartedAtUtc = DateTime.UtcNow;
        public static bool IsRealAutoCadHost = false;

        private static string _exePath;
        public static string ExePath
        {
            get
            {
                if (_exePath != null) return _exePath;
                try
                {
                    var mod = System.Diagnostics.Process.GetCurrentProcess().MainModule;
                    _exePath = mod != null ? (mod.FileName ?? "") : "";
                }
                catch
                {
                    _exePath = "";
                }
                return _exePath;
            }
            set
            {
                _exePath = value ?? "";
            }
        }

        public static long CurrentUnixMs()
        {
            return (long)(DateTime.UtcNow - UnixEpochUtc).TotalMilliseconds;
        }

        public static long LastActivityUtcMs
        {
            get { return System.Threading.Interlocked.Read(ref _lastActivityUtcMs); }
        }

        public static void TouchActivity()
        {
            System.Threading.Interlocked.Exchange(ref _lastActivityUtcMs, CurrentUnixMs());
        }
    }

    /// <summary>
    /// Snapshot thread-safe des documents ouverts dans la session AutoCAD courante.
    /// Evite les blocages HTTP (504) quand AutoCAD est en arriere-plan ou minimise.
    /// </summary>
    public static class BridgeSessionCache
    {
        private static readonly object Sync = new object();
        private static bool _hasSnapshot;
        private static long _updatedUtcMs;
        private static string _activeDocument = "";
        private static string _activeIdentity = "";
        private static List<Dictionary<string, object>> _documents = new List<Dictionary<string, object>>();

        public static bool HasSnapshot
        {
            get { lock (Sync) { return _hasSnapshot; } }
        }

        public static bool IsFresh(long maxAgeMs)
        {
            lock (Sync)
            {
                if (!_hasSnapshot) return false;
                return (BridgeRuntimeInfo.CurrentUnixMs() - _updatedUtcMs) <= maxAgeMs;
            }
        }

        public static void Clear()
        {
            lock (Sync)
            {
                _hasSnapshot = false;
                _updatedUtcMs = 0;
                _activeDocument = "";
                _activeIdentity = "";
                _documents = new List<Dictionary<string, object>>();
            }
        }

        public static void Update(string activeDocument, string activeIdentity, List<Dictionary<string, object>> docs)
        {
            var cloned = CloneDocs(docs);
            lock (Sync)
            {
                _activeDocument = activeDocument ?? "";
                _activeIdentity = activeIdentity ?? "";
                _documents = cloned;
                _updatedUtcMs = BridgeRuntimeInfo.CurrentUnixMs();
                _hasSnapshot = true;
            }
        }

        public static void UpdateFromResponse(Dictionary<string, object> payload)
        {
            if (payload == null || !payload.ContainsKey("documents")) return;
            var rawList = payload["documents"] as List<Dictionary<string, object>>;
            if (rawList == null)
            {
                var objList = payload["documents"] as List<object>;
                if (objList == null) return;
                rawList = new List<Dictionary<string, object>>();
                for (int i = 0; i < objList.Count; i++)
                {
                    var d = objList[i] as Dictionary<string, object>;
                    if (d != null) rawList.Add(d);
                }
            }
            string activeDoc = payload.ContainsKey("activeDocument") && payload["activeDocument"] != null
                ? Convert.ToString(payload["activeDocument"]) : "";
            string activeId = payload.ContainsKey("activeIdentity") && payload["activeIdentity"] != null
                ? Convert.ToString(payload["activeIdentity"]) : "";
            Update(activeDoc, activeId, rawList);
        }

        public static Dictionary<string, object> BuildResponse(int pid, string target, string exePath, bool isForeground, long lastActivityUtcMs)
        {
            lock (Sync)
            {
                var docs = CloneDocs(_documents);
                var names = new List<string>(docs.Count);
                for (int i = 0; i < docs.Count; i++)
                {
                    object n;
                    if (docs[i].TryGetValue("name", out n) && n != null)
                        names.Add(Convert.ToString(n));
                }
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "simulated", false },
                    { "cached", true },
                    { "pid", pid },
                    { "target", target ?? "" },
                    { "exePath", exePath ?? "" },
                    { "isForeground", isForeground },
                    { "lastActivityUtcMs", lastActivityUtcMs },
                    { "cacheUpdatedUtcMs", _updatedUtcMs },
                    { "activeDocument", _activeDocument },
                    { "activeIdentity", _activeIdentity },
                    { "count", docs.Count },
                    { "names", names },
                    { "documents", docs }
                };
            }
        }

        private static List<Dictionary<string, object>> CloneDocs(List<Dictionary<string, object>> source)
        {
            var copy = new List<Dictionary<string, object>>(source != null ? source.Count : 0);
            if (source == null) return copy;
            for (int i = 0; i < source.Count; i++)
            {
                var item = source[i];
                if (item == null) continue;
                copy.Add(new Dictionary<string, object>(item));
            }
            return copy;
        }
    }

    /// <summary>
    /// Registre local de decouverte multi-sessions (%LOCALAPPDATA%\KJLAutomationStudio\sessions).
    /// Ne stocke JAMAIS aucun jeton ou secret (port, pid, appId, service, target, exePath uniquement).
    /// </summary>
    public static class SessionRegistryHelper
    {
        public static string GetSessionsDirectory()
        {
            string baseDir = "";
            try { baseDir = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData); } catch { baseDir = ""; }
            if (string.IsNullOrWhiteSpace(baseDir)) baseDir = Path.GetTempPath();
            return Path.Combine(baseDir, "KJLAutomationStudio", "sessions");
        }

        public static void WriteSessionFile(int port, string appId, string service, string target, string exePath)
        {
            if (port <= 0) return;
            try
            {
                string dir = GetSessionsDirectory();
                Directory.CreateDirectory(dir);
                string path = Path.Combine(dir, "port_" + port + ".json");
                var data = new Dictionary<string, object>
                {
                    { "port", port },
                    { "pid", System.Diagnostics.Process.GetCurrentProcess().Id },
                    { "appId", appId ?? BridgeRuntimeInfo.DefaultAppId },
                    { "service", service ?? BridgeRuntimeInfo.DefaultServiceName },
                    { "target", target ?? BridgeRuntimeInfo.TargetSeries },
                    { "exePath", exePath ?? "" },
                    { "updatedUtcMs", BridgeRuntimeInfo.CurrentUnixMs() }
                };
                File.WriteAllText(path, BridgeJson.Serialize(data), new UTF8Encoding(false));
            }
            catch
            {
                // Best effort uniquement : l'absence de fichier n'empeche jamais le serveur loopback de fonctionner.
            }
        }

        public static void RemoveSessionFile(int port)
        {
            if (port <= 0) return;
            try
            {
                string path = Path.Combine(GetSessionsDirectory(), "port_" + port + ".json");
                if (File.Exists(path)) File.Delete(path);
            }
            catch
            {
                // Ignore cleanly on shutdown.
            }
        }
    }

    /// <summary>
    /// Detection et mise au premier plan de la fenetre AutoCAD courante (loopback multi-sessions).
    /// </summary>
    public static class BridgeWindowHelper
    {
        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool IsIconic(IntPtr hWnd);

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        public static bool IsCurrentProcessForeground()
        {
            try
            {
                IntPtr fg = GetForegroundWindow();
                if (fg == IntPtr.Zero) return false;
                uint pid;
                GetWindowThreadProcessId(fg, out pid);
                return pid == (uint)System.Diagnostics.Process.GetCurrentProcess().Id;
            }
            catch
            {
                return false;
            }
        }

        public static IntPtr ResolveMainWindowHandle(IntPtr preferredHandle)
        {
            if (preferredHandle != IntPtr.Zero) return preferredHandle;
            try
            {
                var proc = System.Diagnostics.Process.GetCurrentProcess();
                if (proc.MainWindowHandle != IntPtr.Zero) return proc.MainWindowHandle;
                uint targetPid = (uint)proc.Id;
                IntPtr found = IntPtr.Zero;
                EnumWindows((hwnd, lparam) =>
                {
                    if (!IsWindowVisible(hwnd)) return true;
                    uint pid;
                    GetWindowThreadProcessId(hwnd, out pid);
                    if (pid == targetPid && GetWindowTextLength(hwnd) > 0)
                    {
                        found = hwnd;
                        return false;
                    }
                    return true;
                }, IntPtr.Zero);
                return found;
            }
            catch
            {
                return IntPtr.Zero;
            }
        }

        public static string GetCurrentWindowTitle()
        {
            try
            {
                var proc = System.Diagnostics.Process.GetCurrentProcess();
                if (!string.IsNullOrEmpty(proc.MainWindowTitle)) return proc.MainWindowTitle;
                IntPtr hwnd = ResolveMainWindowHandle(IntPtr.Zero);
                if (hwnd == IntPtr.Zero) return "";
                int len = GetWindowTextLength(hwnd);
                if (len <= 0) return "";
                var sb = new StringBuilder(len + 2);
                GetWindowText(hwnd, sb, sb.Capacity);
                return sb.ToString();
            }
            catch
            {
                return "";
            }
        }

        public static bool FocusMainWindow(IntPtr preferredHandle)
        {
            try
            {
                IntPtr hwnd = ResolveMainWindowHandle(preferredHandle);
                if (hwnd == IntPtr.Zero) return false;
                if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
                return SetForegroundWindow(hwnd);
            }
            catch
            {
                return false;
            }
        }
    }

    /// <summary>
    /// Configuration runtime chargee depuis Contents/bridge.config.json (ou valeurs par defaut isolees).
    /// </summary>
    public sealed class BridgeConfig
    {
        public string Host { get; set; } = "127.0.0.1";
        public int Port { get; set; } = BridgeRuntimeInfo.DefaultPort;
        public string AppId { get; set; } = BridgeRuntimeInfo.DefaultAppId;
        public string BundleName { get; set; } = BridgeRuntimeInfo.DefaultServiceName;
        public string ProductCode { get; set; } = BridgeRuntimeInfo.DefaultProductCode;
        public string CommandPrefix { get; set; } = BridgeRuntimeInfo.DefaultCommandPrefix;
        public string AuthHeader { get; set; } = BridgeRuntimeInfo.DefaultAuthHeader;
        public bool AutoStart { get; set; } = true;
        public bool RequireToken { get; set; } = true;
        public string AuthToken { get; set; } = "";
        public string[] AllowedOrigins { get; set; } = new[] { "http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:5173", "http://127.0.0.1:5173" };
        public string[] AllowedPathRoots { get; set; } = new string[0];
        public int RequestTimeoutMs { get; set; } = 15000;
        public int MaxPayloadBytes { get; set; } = 10 * 1024 * 1024;

        public static BridgeConfig LoadNearAssembly()
        {
            var cfg = new BridgeConfig();
            try
            {
                string asmDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location) ?? "";
                // Dossier utilisateur dedie a KJL AutoCAD Automation Studio (jamais partage avec d'autres plugins KJL).
                string[] candidates = new[]
                {
                    Path.Combine(asmDir, "bridge.config.json"),
                    Path.GetFullPath(Path.Combine(asmDir, "..", "..", "bridge.config.json")),
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "KJLAutomationStudio", "bridge.config.json")
                };

                foreach (string path in candidates)
                {
                    if (!File.Exists(path)) continue;
                    var dict = BridgeJson.ParseObject(File.ReadAllText(path, Encoding.UTF8));
                    if (dict == null) continue;

                    int port;
                    if (dict.ContainsKey("port") && int.TryParse(Convert.ToString(dict["port"]), out port) && port >= 1024 && port <= 65535)
                        cfg.Port = port;
                    if (dict.ContainsKey("appId") && !string.IsNullOrWhiteSpace(Convert.ToString(dict["appId"])))
                        cfg.AppId = Convert.ToString(dict["appId"]).Trim();
                    if (dict.ContainsKey("bundleName") && !string.IsNullOrWhiteSpace(Convert.ToString(dict["bundleName"])))
                        cfg.BundleName = Convert.ToString(dict["bundleName"]).Trim();
                    if (dict.ContainsKey("productCode") && !string.IsNullOrWhiteSpace(Convert.ToString(dict["productCode"])))
                        cfg.ProductCode = Convert.ToString(dict["productCode"]).Trim();
                    if (dict.ContainsKey("commandPrefix") && !string.IsNullOrWhiteSpace(Convert.ToString(dict["commandPrefix"])))
                        cfg.CommandPrefix = Convert.ToString(dict["commandPrefix"]).Trim();
                    if (dict.ContainsKey("authHeader") && !string.IsNullOrWhiteSpace(Convert.ToString(dict["authHeader"])))
                        cfg.AuthHeader = Convert.ToString(dict["authHeader"]).Trim();
                    if (dict.ContainsKey("autoStart") && dict["autoStart"] is bool)
                        cfg.AutoStart = (bool)dict["autoStart"];
                    if (dict.ContainsKey("requireToken") && dict["requireToken"] is bool)
                        cfg.RequireToken = (bool)dict["requireToken"];
                    if (dict.ContainsKey("authToken") && dict["authToken"] != null)
                        cfg.AuthToken = Convert.ToString(dict["authToken"]);
                    if (dict.ContainsKey("allowedOrigins") && dict["allowedOrigins"] is List<object>)
                    {
                        var origins = new List<string>();
                        foreach (object item in (List<object>)dict["allowedOrigins"])
                        {
                            string origin = Convert.ToString(item);
                            if (!string.IsNullOrWhiteSpace(origin)) origins.Add(origin.Trim());
                        }
                        if (origins.Count > 0) cfg.AllowedOrigins = origins.ToArray();
                    }
                    if (dict.ContainsKey("allowedPathRoots") && dict["allowedPathRoots"] is List<object>)
                    {
                        var roots = new List<string>();
                        foreach (object item in (List<object>)dict["allowedPathRoots"])
                        {
                            string root = Convert.ToString(item);
                            if (!string.IsNullOrWhiteSpace(root)) roots.Add(root.Trim());
                        }
                        cfg.AllowedPathRoots = roots.ToArray();
                    }
                    int timeout;
                    if (dict.ContainsKey("requestTimeoutMs") && int.TryParse(Convert.ToString(dict["requestTimeoutMs"]), out timeout) && timeout >= 1000)
                        cfg.RequestTimeoutMs = timeout;
                    int maxBytes;
                    if (dict.ContainsKey("maxPayloadBytes") && int.TryParse(Convert.ToString(dict["maxPayloadBytes"]), out maxBytes) && maxBytes >= 1024)
                        cfg.MaxPayloadBytes = maxBytes;
                    break;
                }
            }
            catch
            {
                // Repli sur la configuration loopback isolee par defaut.
            }

            // Securite absolue : loopback et authentification ne sont pas desactivables par configuration.
            cfg.Host = "127.0.0.1";
            cfg.RequireToken = true;
            return cfg;
        }
    }

    /// <summary>
    /// Contrat de dispatch vers le thread principal AutoCAD.
    /// </summary>
    public interface IBridgeDispatcher
    {
        int PendingCount { get; }
        int MainThreadId { get; }
        bool IsOnMainThread { get; }
        Task<T> InvokeAsync<T>(Func<T> action, int timeoutMs);
    }

    /// <summary>
    /// Expose l'etat d'annulation de l'operation en cours d'execution sur le thread principal,
    /// afin d'empecher tout commit tardif apres un timeout HTTP.
    /// </summary>
    public interface IBridgeOperationContext
    {
        bool IsCancellationRequested { get; }
    }

    /// <summary>
    /// Contrat des operations CAD exposees par le serveur HTTP loopback (v1.3).
    /// </summary>
    public interface ICadBridgeService
    {
        Dictionary<string, object> RunSelfTest();
        Dictionary<string, object> GetActiveDocument();
        Dictionary<string, object> ListDocuments();
        Dictionary<string, object> SwitchDocument(Dictionary<string, object> req);
        Dictionary<string, object> OpenDocument(Dictionary<string, object> req);
        Dictionary<string, object> GetLayers();
        Dictionary<string, object> CreateLayer(Dictionary<string, object> req);
        Dictionary<string, object> SetLayerState(Dictionary<string, object> req);
        Dictionary<string, object> AuditLayers(Dictionary<string, object> req);
        Dictionary<string, object> GetBlocks();
        Dictionary<string, object> ReplaceBlocks(Dictionary<string, object> req);
        Dictionary<string, object> RenameBlocks(Dictionary<string, object> req);
        Dictionary<string, object> RenameSelectedBlocks(Dictionary<string, object> req);
        Dictionary<string, object> GridTagging(Dictionary<string, object> req);
        Dictionary<string, object> QuerySelection(Dictionary<string, object> req);
        Dictionary<string, object> InteractiveSelection(Dictionary<string, object> req);
        Dictionary<string, object> PickPoint(Dictionary<string, object> req);
        Dictionary<string, object> PreviousSelection(Dictionary<string, object> req);
        Dictionary<string, object> CreateEntity(Dictionary<string, object> req);
        Dictionary<string, object> ModifyEntities(Dictionary<string, object> req);
        Dictionary<string, object> FindReplaceAnnotations(Dictionary<string, object> req);
        Dictionary<string, object> AuditAnnotations(Dictionary<string, object> req);
        Dictionary<string, object> AuditDrawing(Dictionary<string, object> req);
        Dictionary<string, object> ExecuteCommand(Dictionary<string, object> req);
        Dictionary<string, object> ExecuteTransaction(Dictionary<string, object> req);
        Dictionary<string, object> ExecutePipeline(Dictionary<string, object> req);
        Dictionary<string, object> ProcessBatchDwgs(Dictionary<string, object> req);
        Dictionary<string, object> ExportPdf(Dictionary<string, object> req);
        Dictionary<string, object> ExportDxf(Dictionary<string, object> req);
        Dictionary<string, object> FocusSession(Dictionary<string, object> req);
    }
}
