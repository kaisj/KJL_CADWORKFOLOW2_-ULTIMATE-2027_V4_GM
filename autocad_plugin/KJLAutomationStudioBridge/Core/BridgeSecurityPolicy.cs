using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace KJL.AutomationStudio.Bridge.Core
{
    /// <summary>
    /// Politique d'execution des commandes AutoCAD : allowlist explicite (jamais de liste noire).
    /// Refuse toute commande systeme/fichier/script/chargement de code et les separateurs de script.
    /// </summary>
    public static class BridgeCommandPolicy
    {
        public const int MaxCommandLength = 256;

        private static readonly HashSet<string> AllowedCommands = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            // Affichage / regeneration / consultation (aucune ecriture fichier ni execution de code)
            "REGEN", "REGENALL", "REDRAW", "REDRAWALL", "ZOOM", "PAN", "VIEW",
            "STATUS", "LIST", "ID", "DIST", "AREA", "TIME",
            // Nettoyage / audit natifs utilises par les actions Studio et le NLP
            "AUDIT", "OVERKILL", "PURGE",
            // Calques / unites (commandes de dessin, sans acces fichier/systeme)
            "LAYER", "LAYISO", "LAYUNISO", "LAYFRZ", "LAYTHW", "LAYON", "LAYOFF", "LAYCUR", "LAYMCUR",
            "DWGUNITS", "UNITS", "DWGPROPS",
            // Enregistrement du document courant uniquement (jamais SAVEAS/WBLOCK/PLOT)
            "QSAVE", "CLEANSCREENON", "CLEANSCREENOFF"
        };

        private static readonly char[] ForbiddenChars = new[] { '\r', '\n', '(', ')', ';', '"', '\'' };

        public static bool TryValidate(string command, string commandPrefix, out string error)
        {
            error = "";
            string cmd = (command ?? "").Trim();
            if (cmd.Length == 0)
            {
                error = "Parametre 'command' requis.";
                return false;
            }
            if (cmd.Length > MaxCommandLength)
            {
                error = "Commande AutoCAD trop longue (max " + MaxCommandLength + " caracteres).";
                return false;
            }
            for (int i = 0; i < cmd.Length; i++)
            {
                if (cmd[i] < 32 && cmd[i] != '\t')
                {
                    error = "Caracteres de controle interdits dans la commande AutoCAD.";
                    return false;
                }
            }
            if (cmd.IndexOfAny(ForbiddenChars) >= 0)
            {
                error = "Caracteres interdits dans la commande AutoCAD (LISP/scripts non autorises).";
                return false;
            }

            string head = NormalizeHead(cmd);
            if (AllowedCommands.Contains(head)) return true;
            if (IsSafePluginCommand(head, commandPrefix)) return true;

            error = "Commande AutoCAD non autorisee par la politique de securite : " + head;
            return false;
        }

        public static string NormalizeHead(string command)
        {
            string trimmed = (command ?? "").Trim();
            if (trimmed.Length == 0) return "";
            string[] parts = trimmed.Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length == 0) return "";
            return parts[0].TrimStart('_', '.', '-').ToUpperInvariant();
        }

        private static bool IsSafePluginCommand(string head, string commandPrefix)
        {
            string prefix = (commandPrefix ?? "").Trim().ToUpperInvariant();
            // Le prefixe doit etre distinctif et termine par '_' pour ne jamais couvrir une commande native.
            if (prefix.Length < 4 || !prefix.EndsWith("_", StringComparison.Ordinal)) return false;
            if (!head.StartsWith(prefix, StringComparison.Ordinal) || head.Length <= prefix.Length) return false;
            for (int i = prefix.Length; i < head.Length; i++)
            {
                char c = head[i];
                bool ok = (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_';
                if (!ok) return false;
            }
            return true;
        }
    }

    /// <summary>
    /// Validation des chemins exposes par le bridge (DWG, DXF, PDF, dossiers batch).
    /// Canonicalisation (GetFullPath + noms longs 8.3 + resolution jonctions/liens symboliques)
    /// puis refus des repertoires systeme/sensibles, UNC, ADS, noms de peripheriques et racines.
    /// </summary>
    public static class BridgePathPolicy
    {
        private static readonly char[] ForbiddenChars = new[] { '"', '\'', ';', '|', '<', '>', '*', '?', '\r', '\n' };

        private static readonly HashSet<string> BlockedSegments = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "windows", "system32", "syswow64", "winsxs",
            "program files", "program files (x86)", "programdata", "appdata",
            "$recycle.bin", "system volume information",
            ".ssh", ".gnupg", ".aws", ".kube", ".azure"
        };

        private static readonly HashSet<string> ReservedDeviceNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "CON", "PRN", "AUX", "NUL",
            "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
            "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"
        };

        private const uint FileReadAttributes = 0x80;
        private const uint FileShareAll = 0x7;
        private const uint OpenExisting = 3;
        private const uint FileFlagBackupSemantics = 0x02000000;
        private const uint VolumeNameDos = 0;

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern uint GetLongPathNameW(string lpszShortPath, StringBuilder lpszLongPath, int cchBuffer);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr CreateFileW(string lpFileName, uint dwDesiredAccess, uint dwShareMode, IntPtr lpSecurityAttributes, uint dwCreationDisposition, uint dwFlagsAndAttributes, IntPtr hTemplateFile);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern uint GetFinalPathNameByHandleW(IntPtr hFile, StringBuilder lpszFilePath, uint cchFilePath, uint dwFlags);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        public static string ValidateSafePath(string rawPath, string expectedExt, bool isDirectory, string[] allowedRoots)
        {
            if (string.IsNullOrWhiteSpace(rawPath))
                throw new ArgumentException("Chemin de fichier ou dossier requis.");
            string raw = rawPath.Trim();
            if (raw.IndexOf("..", StringComparison.Ordinal) >= 0)
                throw new ArgumentException("Traversee '..' interdite dans le chemin.");
            if (raw.IndexOfAny(ForbiddenChars) >= 0)
                throw new ArgumentException("Caracteres interdits dans le chemin.");
            for (int i = 0; i < raw.Length; i++)
            {
                if (raw[i] < 32)
                    throw new ArgumentException("Caracteres de controle interdits dans le chemin.");
            }
            if (HasInvalidColon(raw))
                throw new ArgumentException("Flux alternatifs (ADS) et ':' interdits dans le chemin.");
            if (IsDeviceNamespace(raw))
                throw new ArgumentException("Chemin de peripherique/namespace interdit.");

            string full;
            try { full = Path.GetFullPath(raw); }
            catch (Exception) { throw new ArgumentException("Chemin invalide."); }

            if (IsDeviceNamespace(full))
                throw new ArgumentException("Chemin de peripherique/namespace interdit.");

            string[] roots = NormalizeRoots(allowedRoots);
            string canonical;
            if (IsUnc(full))
            {
                if (roots.Length == 0 || !MatchesAnyRoot(full, roots))
                    throw new ArgumentException("Chemin reseau UNC interdit (ajoutez la racine dans allowedPathRoots si necessaire).");
                canonical = full;
            }
            else
            {
                try { canonical = CanonicalizeLocal(full); }
                catch (Exception) { throw new ArgumentException("Chemin invalide."); }
                if (IsDeviceNamespace(canonical))
                    throw new ArgumentException("Chemin de peripherique/namespace interdit.");
                if (IsUnc(canonical))
                {
                    if (roots.Length == 0 || !MatchesAnyRoot(canonical, roots))
                        throw new ArgumentException("Chemin reseau UNC interdit (ajoutez la racine dans allowedPathRoots si necessaire).");
                }
                else if (roots.Length > 0 && !MatchesAnyRoot(canonical, roots))
                {
                    throw new ArgumentException("Chemin hors des racines autorisees (allowedPathRoots).");
                }
            }

            ValidateSegments(full);
            if (!string.Equals(canonical, full, StringComparison.OrdinalIgnoreCase))
                ValidateSegments(canonical);

            string pathRoot = Path.GetPathRoot(canonical) ?? "";
            if (!string.IsNullOrEmpty(pathRoot) &&
                string.Equals(canonical.TrimEnd('\\', '/'), pathRoot.TrimEnd('\\', '/'), StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Chemin racine interdit.");

            if (!isDirectory && !string.IsNullOrEmpty(expectedExt) &&
                !canonical.EndsWith(expectedExt, StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Extension attendue : " + expectedExt);

            return canonical;
        }

        private static bool HasInvalidColon(string path)
        {
            for (int i = 0; i < path.Length; i++)
            {
                if (path[i] != ':') continue;
                bool driveColon = i == 1 && path.Length >= 2 && IsAsciiLetter(path[0]);
                if (!driveColon) return true;
            }
            return false;
        }

        private static bool IsAsciiLetter(char c)
        {
            return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
        }

        private static bool IsDeviceNamespace(string path)
        {
            if (string.IsNullOrEmpty(path)) return false;
            string p = path.Replace('/', '\\');
            return p.StartsWith("\\\\?\\", StringComparison.Ordinal)
                || p.StartsWith("\\\\.\\", StringComparison.Ordinal)
                || p.StartsWith("\\??\\", StringComparison.Ordinal);
        }

        private static bool IsUnc(string path)
        {
            if (string.IsNullOrEmpty(path)) return false;
            string p = path.Replace('/', '\\');
            return p.Length > 2 && p.StartsWith("\\\\", StringComparison.Ordinal) && !IsDeviceNamespace(p);
        }

        private static void ValidateSegments(string path)
        {
            bool unc = IsUnc(path);
            string root = unc ? "" : (Path.GetPathRoot(path) ?? "");
            string rest = unc ? path.Substring(2) : (path.Length > root.Length ? path.Substring(root.Length) : "");
            string[] parts = rest.Split(new[] { '\\', '/' }, StringSplitOptions.RemoveEmptyEntries);
            int start = unc ? 2 : 0; // ignore \\serveur\partage
            for (int i = start; i < parts.Length; i++)
            {
                string seg = parts[i];
                if (seg == "." || seg == "..")
                    throw new ArgumentException("Traversee '..' interdite dans le chemin.");
                if (seg.EndsWith(".", StringComparison.Ordinal) || seg.EndsWith(" ", StringComparison.Ordinal))
                    throw new ArgumentException("Nom de dossier ou fichier termine par un point ou un espace interdit.");
                if (BlockedSegments.Contains(seg))
                    throw new ArgumentException("Acces aux repertoires systeme ou sensibles interdit.");
                int dot = seg.IndexOf('.');
                string baseName = dot >= 0 ? seg.Substring(0, dot) : seg;
                if (ReservedDeviceNames.Contains(baseName.Trim()))
                    throw new ArgumentException("Nom de peripherique reserve interdit dans le chemin.");
            }
        }

        private static string CanonicalizeLocal(string full)
        {
            string root = Path.GetPathRoot(full) ?? "";
            string remaining = full.Length > root.Length ? full.Substring(root.Length) : "";
            string[] parts = remaining.Split(new[] { '\\', '/' }, StringSplitOptions.RemoveEmptyEntries);

            string current = root;
            int existingCount = 0;
            for (int i = 0; i < parts.Length; i++)
            {
                string candidate = Path.Combine(current, parts[i]);
                if (Directory.Exists(candidate) || File.Exists(candidate))
                {
                    current = candidate;
                    existingCount = i + 1;
                }
                else
                {
                    break;
                }
            }

            string existingPath = existingCount == 0 ? root : current;
            string tail = "";
            for (int i = existingCount; i < parts.Length; i++)
                tail = string.IsNullOrEmpty(tail) ? parts[i] : Path.Combine(tail, parts[i]);

            if (!string.IsNullOrEmpty(existingPath) && (Directory.Exists(existingPath) || File.Exists(existingPath)))
            {
                string expanded = TryGetLongPathName(existingPath);
                if (!string.IsNullOrEmpty(expanded)) existingPath = expanded;
                string finalPath = TryGetFinalPathName(existingPath);
                if (!string.IsNullOrEmpty(finalPath)) existingPath = finalPath;
            }

            string combined = string.IsNullOrEmpty(tail) ? existingPath : Path.Combine(existingPath, tail);
            return Path.GetFullPath(combined);
        }

        private static string TryGetLongPathName(string path)
        {
            try
            {
                var sb = new StringBuilder(512);
                uint n = GetLongPathNameW(path, sb, sb.Capacity);
                if (n == 0) return null;
                if (n >= sb.Capacity)
                {
                    sb = new StringBuilder((int)n + 2);
                    n = GetLongPathNameW(path, sb, sb.Capacity);
                    if (n == 0 || n >= sb.Capacity) return null;
                }
                return sb.ToString();
            }
            catch { return null; }
        }

        private static string TryGetFinalPathName(string path)
        {
            IntPtr handle = IntPtr.Zero;
            try
            {
                handle = CreateFileW(path, FileReadAttributes, FileShareAll, IntPtr.Zero, OpenExisting, FileFlagBackupSemantics, IntPtr.Zero);
                if (handle == IntPtr.Zero || handle == new IntPtr(-1)) return null;
                var sb = new StringBuilder(1024);
                uint n = GetFinalPathNameByHandleW(handle, sb, (uint)sb.Capacity, VolumeNameDos);
                if (n == 0) return null;
                if (n >= sb.Capacity)
                {
                    sb = new StringBuilder((int)n + 2);
                    n = GetFinalPathNameByHandleW(handle, sb, (uint)sb.Capacity, VolumeNameDos);
                    if (n == 0 || n >= sb.Capacity) return null;
                }
                return NormalizeFinalPath(sb.ToString());
            }
            catch { return null; }
            finally
            {
                if (handle != IntPtr.Zero && handle != new IntPtr(-1)) CloseHandle(handle);
            }
        }

        private static string NormalizeFinalPath(string path)
        {
            if (string.IsNullOrEmpty(path)) return null;
            if (path.StartsWith("\\\\?\\UNC\\", StringComparison.OrdinalIgnoreCase))
                return "\\\\" + path.Substring(8);
            if (path.StartsWith("\\\\?\\", StringComparison.Ordinal))
                return path.Substring(4);
            if (path.StartsWith("\\??\\", StringComparison.Ordinal))
                return path.Substring(4);
            return path;
        }

        private static string[] NormalizeRoots(string[] allowedRoots)
        {
            if (allowedRoots == null || allowedRoots.Length == 0) return new string[0];
            var list = new List<string>();
            foreach (string rawRoot in allowedRoots)
            {
                if (string.IsNullOrWhiteSpace(rawRoot)) continue;
                try
                {
                    string expanded = Environment.ExpandEnvironmentVariables(rawRoot.Trim());
                    string full = Path.GetFullPath(expanded);
                    if (IsDeviceNamespace(full)) continue;
                    string canonical = IsUnc(full) ? full.Replace('/', '\\') : CanonicalizeLocal(full);
                    list.Add(canonical.TrimEnd('\\', '/'));
                }
                catch
                {
                    // Racine invalide ignoree.
                }
            }
            return list.ToArray();
        }

        private static bool MatchesAnyRoot(string path, string[] roots)
        {
            string normalizedPath = path.Replace('/', '\\').TrimEnd('\\', '/');
            for (int i = 0; i < roots.Length; i++)
            {
                string r = roots[i];
                if (string.IsNullOrEmpty(r)) continue;
                if (string.Equals(normalizedPath, r, StringComparison.OrdinalIgnoreCase)) return true;
                if (normalizedPath.Length > r.Length &&
                    normalizedPath.StartsWith(r, StringComparison.OrdinalIgnoreCase) &&
                    normalizedPath[r.Length] == '\\')
                    return true;
            }
            return false;
        }
    }
}
