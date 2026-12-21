"""
KJL AutoCAD Automation Studio — Flask Blueprint : Bridge Builder, Verifier & Deployer.
A enregistrer dans le backend Flask existant :
    from bridge_deployer import bridge_bp
    app.register_blueprint(bridge_bp, url_prefix="/api/bridge")

Securite :
- Ecoute uniquement sur 127.0.0.1 (jamais 0.0.0.0).
- Aucune execution shell arbitraire : arguments strictement valides et passes en liste a subprocess.run.
- Ne deploie dans %APPDATA%\\Autodesk\\ApplicationPlugins que si Build-Verify-Deploy-Bridge.ps1
  valide 100% des gates bloquantes (G01..G10).
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from flask import Blueprint, Flask, Response, jsonify, request
try:
    from .bridge_verifier import run_csharp_tests, verify_bundle_dir, verify_live_bridge
    from .autocad_inventory import list_autocad_processes, scan_autocad
    from .python_runner import run_python_script
    from .document_exporters import build_xlsx, read_xlsx_cell
except ImportError:
    from bridge_verifier import run_csharp_tests, verify_bundle_dir, verify_live_bridge
    from autocad_inventory import list_autocad_processes, scan_autocad
    from python_runner import run_python_script
    from document_exporters import build_xlsx, read_xlsx_cell

bridge_bp = Blueprint("kjl_bridge", __name__)

REPO_ROOT = Path(__file__).resolve().parent.parent
PS_SCRIPT = REPO_ROOT / "scripts" / "Build-Verify-Deploy-Bridge.ps1"
VALID_YEARS = set(range(2015, 2028))
VALID_STRATEGIES = {"Family", "PerYear"}
VALID_SDK_MODES = {"Hybrid", "NuGet", "Local"}
VALID_CONFIGS = {"Release", "Debug"}
VALID_SCOPES = {"User", "AllUsers", "ProgramFiles", "Custom"}
SAFE_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_.-]{1,48}$")
SAFE_ID_RE = re.compile(r"^[a-z][a-z0-9._-]{2,64}$")
SAFE_VER_RE = re.compile(r"^\d+\.\d+\.\d+$")
SAFE_PREFIX_RE = re.compile(r"^[A-Z][A-Z0-9_]{1,24}$")
SAFE_HEADER_RE = re.compile(r"^X-[A-Za-z0-9-]{2,40}$")
SAFE_GUID_RE = re.compile(r"^\{[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\}$")
SAFE_BACKUP_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$")

DEFAULT_BUNDLE_NAME = "KJLAutomationStudioBridge"
DEFAULT_APP_ID = "kjl-automation-studio-bridge"
DEFAULT_COMMAND_GROUP = "KJLAUTOSTUDIO"
DEFAULT_COMMAND_PREFIX = "KJLASTUDIO_"
DEFAULT_AUTH_HEADER = "X-KJL-Studio-Token"
DEFAULT_PRODUCT_CODE = "{0BA4B1BA-2CCD-44DE-80E8-77161DAF637E}"
DEFAULT_UPGRADE_CODE = "{EDA3241E-EF22-4A2B-996F-1B42084C0171}"
DEFAULT_APP_VERSION = "3.0.0"
DEFAULT_BRIDGE_PORT = 5280
BRIDGE_PORT_SPAN = 16
API_AUTH_HEADER = DEFAULT_AUTH_HEADER
DEFAULT_ALLOWED_ORIGINS = (
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
)
MAX_PROXY_RESPONSE_BYTES = 10 * 1024 * 1024
MAX_REQUEST_BYTES = 16 * 1024 * 1024
DEFAULT_DEV_ORIGIN_PORTS = frozenset({3000, 4173, 5173})
_RUNTIME_LOCK = threading.Lock()
_RUNTIME_STATE: dict[str, str] = {}
SYSTEM_DIR_NAMES = {"windows", "system32", "syswow64", "winsxs", "etc", "usr", "bin", "sbin", "system"}
PROXY_ROUTES = {
    "GET": {
        "/health", "/api/v1/ping", "/api/v1/capabilities", "/api/v1/document/active",
        "/api/v1/documents", "/api/v1/layers", "/api/v1/blocks",
    },
    "POST": {
        "/api/v1/selftest", "/api/v1/session/focus",
        "/api/v1/document/switch", "/api/v1/document/open",
        "/api/v1/document/export-pdf", "/api/v1/document/export-dxf",
        "/api/v1/layers", "/api/v1/layers/state", "/api/v1/layers/audit",
        "/api/v1/blocks/replace", "/api/v1/blocks/rename", "/api/v1/blocks/rename-selected",
        "/api/v1/selection/query", "/api/v1/selection/interactive", "/api/v1/selection/point", "/api/v1/selection/previous",
        "/api/v1/entities/create", "/api/v1/entities/modify",
        "/api/v1/annotations/find-replace", "/api/v1/annotations/audit",
        "/api/v1/qa/audit", "/api/v1/command/execute",
        "/api/v1/transaction/execute", "/api/v1/batch/process",
        "/api/v1/pipeline/execute",
    },
}


_LOCAL_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
_PROCESS_CACHE_LOCK = threading.Lock()
_PROCESS_CACHE: dict[str, object] = {"ts": 0.0, "rows": []}
_INSTALL_CACHE_LOCK = threading.Lock()
_INSTALL_CACHE: dict[str, object] = {"ts": 0.0, "bundle": "", "rows": []}


def _urlopen_local(req: urllib.request.Request, timeout: float):
    """Appel HTTP loopback sans passer par un proxy systeme Windows (sauf si urlopen est mocke en test)."""
    fn = urllib.request.urlopen
    mod = getattr(type(fn), "__module__", "") or ""
    if mod.startswith("unittest.mock") or hasattr(fn, "assert_called"):
        return fn(req, timeout=timeout)
    return _LOCAL_OPENER.open(req, timeout=timeout)


def _session_registry_dir() -> Path | None:
    local_app_data = os.environ.get("LOCALAPPDATA", "").strip()
    if not local_app_data:
        if os.name != "nt":
            return None
        local_app_data = str(Path.home() / "AppData" / "Local")
    return Path(local_app_data) / "KJLAutomationStudio" / "sessions"


def _is_pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if os.name == "nt":
        try:
            import ctypes
            handle = ctypes.windll.kernel32.OpenProcess(0x1000, False, int(pid))
            if not handle:
                return False
            try:
                exit_code = ctypes.c_ulong(0)
                if ctypes.windll.kernel32.GetExitCodeProcess(handle, ctypes.byref(exit_code)):
                    return exit_code.value == 259  # STILL_ACTIVE
                return True
            finally:
                ctypes.windll.kernel32.CloseHandle(handle)
        except Exception:  # noqa: BLE001
            return True
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False


def _read_registered_session_ports(expected_app_id: str, expected_service: str) -> list[int]:
    reg_dir = _session_registry_dir()
    if reg_dir is None or not reg_dir.is_dir():
        return []
    ports: list[int] = []
    for path in sorted(reg_dir.glob("port_*.json")):
        m = re.match(r"^port_(\d+)\.json$", path.name)
        if not m:
            continue
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            continue
        if not isinstance(payload, dict):
            continue
        try:
            port = int(payload.get("port") or int(m.group(1)))
            pid = int(payload.get("pid") or 0)
        except (TypeError, ValueError):
            continue
        if not (1024 <= port <= 65535):
            continue
        if expected_app_id and str(payload.get("appId") or "") != expected_app_id:
            continue
        if expected_service and str(payload.get("service") or "") != expected_service:
            continue
        if pid > 0 and not _is_pid_alive(pid):
            try:
                path.unlink(missing_ok=True)
            except OSError:
                pass
            continue
        if port not in ports:
            ports.append(port)
    return ports


def _is_allowed_bridge_port(
    port: int,
    bridge_port: int,
    expected_app_id: str = "",
    expected_service: str = "",
) -> bool:
    if bridge_port <= port < min(65536, bridge_port + BRIDGE_PORT_SPAN):
        return True
    app_id = expected_app_id or _get_runtime_cfg("app_id", "KJL_APP_ID", DEFAULT_APP_ID)
    service = expected_service or _get_runtime_cfg("bundle_name", "KJL_BUNDLE_NAME", DEFAULT_BUNDLE_NAME)
    return port in _read_registered_session_ports(app_id, service)


def _extract_acad_year(target: str) -> int | None:
    match = re.search(r"\b(20\d{2})\b", target or "")
    return int(match.group(1)) if match else None


def _allowed_dev_origin_ports() -> set[int]:
    ports = set(DEFAULT_DEV_ORIGIN_PORTS)
    for raw in os.environ.get("KJL_DEV_ORIGIN_PORTS", "").split(","):
        raw = raw.strip()
        if raw.isdigit() and 1 <= int(raw) <= 65535:
            ports.add(int(raw))
    return ports


def _is_local_origin(value: str) -> bool:
    """Valide une origine de développement locale explicite (HTTP loopback uniquement)."""
    try:
        parsed = urllib.parse.urlsplit(value)
        if parsed.scheme != "http" or parsed.hostname not in {"localhost", "127.0.0.1"}:
            return False
        if parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in {"", "/"}:
            return False
        return parsed.port in _allowed_dev_origin_ports()
    except (TypeError, ValueError):
        return False


def _allowed_origins() -> set[str]:
    raw = os.environ.get("KJL_ALLOWED_ORIGINS", "")
    candidates = raw.split(",") if raw else DEFAULT_ALLOWED_ORIGINS
    return {value.strip() for value in candidates if _is_local_origin(value.strip())}


def _load_api_token() -> str:
    token = os.environ.get("KJL_API_TOKEN", "").strip()
    if token:
        return token
    token_file = Path(os.environ.get("KJL_API_TOKEN_FILE", str(REPO_ROOT / ".kjl_cache" / "local-api-token")))
    try:
        return token_file.read_text(encoding="utf-8").strip()
    except OSError:
        return ""


def _api_auth_error():
    expected = _load_api_token()
    if len(expected) < 16:
        return jsonify({
            "ok": False,
            "error": "API locale non configurée : démarrez avec npm run dev ou définissez KJL_API_TOKEN.",
            "code": "API_AUTH_NOT_CONFIGURED",
        }), 503
    provided = request.headers.get(API_AUTH_HEADER, "")
    if not provided or not hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8")):
        return jsonify({"ok": False, "error": "Jeton API local invalide ou manquant.", "code": "UNAUTHORIZED"}), 401
    return None


@bridge_bp.record_once
def _configure_bridge_limits(state):
    state.app.config.setdefault("MAX_CONTENT_LENGTH", MAX_REQUEST_BYTES)


@bridge_bp.errorhandler(413)
def _bridge_payload_too_large(_exc):
    return jsonify({"ok": False, "error": "Requête trop volumineuse.", "code": "PAYLOAD_TOO_LARGE"}), 413


@bridge_bp.before_request
def _secure_bridge_api():
    origin = request.headers.get("Origin", "")
    if origin and origin not in _allowed_origins():
        return jsonify({"ok": False, "error": "Origine locale non autorisée.", "code": "ORIGIN_FORBIDDEN"}), 403
    if request.content_length is not None and request.content_length > MAX_REQUEST_BYTES:
        return jsonify({"ok": False, "error": "Requête trop volumineuse.", "code": "PAYLOAD_TOO_LARGE"}), 413
    if request.method == "OPTIONS" or request.endpoint == "kjl_bridge.api_ping":
        return None
    return _api_auth_error()


@bridge_bp.after_request
def _bridge_cors(resp):
    origin = request.headers.get("Origin", "")
    if origin and origin in _allowed_origins():
        req_hdrs = request.headers.get("Access-Control-Request-Headers", "")
        allow_hdrs = ["Content-Type", API_AUTH_HEADER]
        for header in [value.strip() for value in req_hdrs.split(",") if value.strip()]:
            if re.match(r"^X-KJL-[A-Za-z0-9-]{2,40}$", header, re.IGNORECASE):
                if header.lower() not in {value.lower() for value in allow_hdrs}:
                    allow_hdrs.append(header)
        resp.headers["Access-Control-Allow-Origin"] = origin
        resp.headers["Access-Control-Allow-Headers"] = ", ".join(allow_hdrs)
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        resp.headers["Access-Control-Expose-Headers"] = "Content-Disposition, X-KJL-Rows-Exported"
        resp.headers["Vary"] = "Origin"
    return resp


def _redact_secrets(text: str, *extra_tokens: str) -> str:
    if not text:
        return ""
    masked = text
    candidates = [t for t in (_load_api_token(), *extra_tokens) if isinstance(t, str) and len(t) >= 8]
    for secret in candidates:
        if secret in masked:
            masked = masked.replace(secret, "***REDACTED***")
    return masked


def _get_runtime_cfg(key: str, env_key: str, default: str) -> str:
    with _RUNTIME_LOCK:
        val = _RUNTIME_STATE.get(key)
    return val if val else os.environ.get(env_key, default)


def _set_runtime_cfg(port: int, app_id: str, bundle_name: str) -> None:
    with _RUNTIME_LOCK:
        _RUNTIME_STATE["port"] = str(port)
        _RUNTIME_STATE["app_id"] = app_id
        _RUNTIME_STATE["bundle_name"] = bundle_name


def _run_ps(extra_args: list[str], timeout: int = 300, extra_env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    if os.name != "nt":
        raise RuntimeError("La compilation/deploiement Windows ApplicationPlugins requiert Windows + PowerShell.")
    cmd = [
        "powershell.exe",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        str(PS_SCRIPT),
        *extra_args,
    ]
    env = os.environ.copy()
    if extra_env:
        env.update(extra_env)
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, cwd=str(REPO_ROOT), env=env)


@bridge_bp.get("/ping")
def api_ping():
    """Sonde de disponibilite legere (utilisee par `npm run dev` pour attendre le backend)."""
    return jsonify({
        "ok": True,
        "service": "kjl-bridge-backend",
        "windows": os.name == "nt",
        "bundle": DEFAULT_BUNDLE_NAME,
        "port": int(os.environ.get("KJL_FLASK_PORT", "5000")),
        "authConfigured": len(_load_api_token()) >= 16,
        "time": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    })


@bridge_bp.get("/environment")
def inspect_environment():
    try:
        proc = _run_ps(["-InspectEnv"], timeout=30)
        if proc.returncode != 0:
            return jsonify({"ok": False, "error": _redact_secrets(proc.stderr or proc.stdout)}), 500
        return jsonify(json.loads(proc.stdout))
    except Exception as exc:  # noqa: BLE001
        return jsonify({"ok": False, "error": _redact_secrets(str(exc))}), 500


@bridge_bp.get("/inventory")
def api_inventory():
    """Inventaire REEL (lecture seule) des installations AutoCAD du poste + detection de conflits plugins."""
    bundle_name = str(request.args.get("bundle", DEFAULT_BUNDLE_NAME))
    product_code = str(request.args.get("productCode", DEFAULT_PRODUCT_CODE))
    upgrade_code = str(request.args.get("upgradeCode", DEFAULT_UPGRADE_CODE))
    if not SAFE_NAME_RE.match(bundle_name):
        return jsonify({"ok": False, "error": "Nom de bundle invalide."}), 400
    if not SAFE_GUID_RE.match(product_code) or not SAFE_GUID_RE.match(upgrade_code):
        return jsonify({"ok": False, "error": "ProductCode / UpgradeCode GUID invalide."}), 400
    try:
        report = scan_autocad(bundle_name=bundle_name, product_code=product_code, upgrade_code=upgrade_code)
        return jsonify(report), 200
    except Exception as exc:  # noqa: BLE001
        return jsonify({"ok": False, "windows": os.name == "nt", "error": f"Inventaire AutoCAD impossible : {exc}"}), 200


@bridge_bp.post("/pipeline")
def run_pipeline():
    data = request.get_json(silent=True) or {}
    targets = [int(y) for y in data.get("targets", [2026]) if str(y).isdigit() and int(y) in VALID_YEARS]
    if not targets:
        return jsonify({"ok": False, "error": "Aucune cible AutoCAD valide (2015-2027)."}), 400

    strategy = data.get("strategy", "Family")
    sdk_mode = data.get("sdkMode", "Hybrid")
    configuration = data.get("configuration", "Release")
    scope = data.get("scope", "User")
    bundle_name = str(data.get("bundleName", DEFAULT_BUNDLE_NAME))
    app_id = str(data.get("appId", DEFAULT_APP_ID))
    command_group = str(data.get("commandGroup", DEFAULT_COMMAND_GROUP))
    command_prefix = str(data.get("commandPrefix", DEFAULT_COMMAND_PREFIX))
    auth_header = str(data.get("authHeader", DEFAULT_AUTH_HEADER))
    product_code = str(data.get("productCode", DEFAULT_PRODUCT_CODE))
    upgrade_code = str(data.get("upgradeCode", DEFAULT_UPGRADE_CODE))
    app_version = str(data.get("appVersion", DEFAULT_APP_VERSION))
    try:
        port = int(data.get("port", DEFAULT_BRIDGE_PORT))
    except (TypeError, ValueError):
        return jsonify({"ok": False, "error": "Port invalide."}), 400
    verify_only = bool(data.get("verifyOnly", False))

    if strategy not in VALID_STRATEGIES or sdk_mode not in VALID_SDK_MODES:
        return jsonify({"ok": False, "error": "Parametre strategy/sdkMode invalide."}), 400
    if configuration not in VALID_CONFIGS or scope not in VALID_SCOPES:
        return jsonify({"ok": False, "error": "Parametre configuration/scope invalide."}), 400
    if not SAFE_NAME_RE.match(bundle_name) or not SAFE_VER_RE.match(app_version):
        return jsonify({"ok": False, "error": "Nom de bundle ou version SemVer invalide."}), 400
    if not SAFE_ID_RE.match(app_id) or not SAFE_PREFIX_RE.match(command_group) or not SAFE_PREFIX_RE.match(command_prefix):
        return jsonify({"ok": False, "error": "Identifiant unique appId, groupe ou prefixe de commandes invalide."}), 400
    if not SAFE_HEADER_RE.match(auth_header):
        return jsonify({"ok": False, "error": "Nom d'en-tete HTTP authHeader invalide (attendu X-...)."}), 400
    if not SAFE_GUID_RE.match(product_code) or not SAFE_GUID_RE.match(upgrade_code):
        return jsonify({"ok": False, "error": "ProductCode / UpgradeCode GUID invalide."}), 400
    if not (1024 <= port <= 65535):
        return jsonify({"ok": False, "error": "Port hors plage 1024-65535."}), 400
    bridge_token = str(data.get("authToken", ""))
    if not data.get("requireToken") or not 16 <= len(bridge_token) <= 512:
        return jsonify({"ok": False, "error": "Le bridge doit activer requireToken avec un jeton de 16 à 512 caractères."}), 400
    allowed_origins = data.get("allowedOrigins", list(DEFAULT_ALLOWED_ORIGINS))
    if not isinstance(allowed_origins, list) or not allowed_origins or not all(
        isinstance(origin, str) and _is_local_origin(origin) for origin in allowed_origins
    ):
        return jsonify({"ok": False, "error": "allowedOrigins invalide : utilisez des origines HTTP(S) localhost/127.0.0.1 explicites."}), 400

    custom_plugins_dir = ""
    if scope == "Custom":
        raw_custom = str(data.get("customPluginsDir", "")).strip()
        if not raw_custom or ".." in Path(raw_custom).parts or any(ch in raw_custom for ch in ('"', "'", ";", "|", "\r", "\n")):
            return jsonify({"ok": False, "error": "customPluginsDir invalide."}), 400
        custom_path = Path(raw_custom)
        if not custom_path.is_absolute() or custom_path == Path(custom_path.anchor):
            return jsonify({"ok": False, "error": "customPluginsDir doit être un chemin absolu non racine."}), 400
        if any(part.lower() in SYSTEM_DIR_NAMES for part in custom_path.parts):
            return jsonify({"ok": False, "error": "customPluginsDir ne peut pas cibler un répertoire système."}), 400
        custom_plugins_dir = str(custom_path)

    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as tmp:
        report_path = tmp.name

    try:
        args = [
            "-Targets", ",".join(str(y) for y in sorted(set(targets))),
            "-Strategy", strategy,
            "-SdkMode", sdk_mode,
            "-Configuration", configuration,
            "-Scope", scope,
            "-BundleName", bundle_name,
            "-AppId", app_id,
            "-CommandGroup", command_group,
            "-CommandPrefix", command_prefix,
            "-AuthHeader", auth_header,
            "-ProductCode", product_code,
            "-UpgradeCode", upgrade_code,
            "-AppVersion", app_version,
            "-Port", str(port),
            "-AllowedOrigins", ",".join(allowed_origins),
            "-RequireToken",
            "-JsonReport", report_path,
        ]
        if scope == "Custom" and custom_plugins_dir:
            args += ["-CustomPluginsDir", custom_plugins_dir]
        if verify_only:
            args.append("-VerifyOnly")

        proc = _run_ps(args, timeout=600, extra_env={"KJL_BRIDGE_AUTH_TOKEN": bridge_token})
        if proc.returncode == 0:
            # Le proxy suit le profil qui vient d'être vérifié/déployé avec succès.
            _set_runtime_cfg(port, app_id, bundle_name)
        report = {}
        if os.path.exists(report_path) and os.path.getsize(report_path) > 0:
            report = json.loads(Path(report_path).read_text(encoding="utf-8-sig"))
        err_msg = None
        if proc.returncode not in (0, 2):
            raw_err = (proc.stderr or proc.stdout or f"PowerShell termine avec le code {proc.returncode}").strip()
            lines = [ln.strip() for ln in raw_err.splitlines() if ln.strip()]
            err_msg = _redact_secrets(" | ".join(lines[-4:]) if lines else f"Code retour {proc.returncode}", bridge_token)
        return jsonify({
            "ok": proc.returncode == 0,
            "exitCode": proc.returncode,
            "error": err_msg,
            "stdout": _redact_secrets(proc.stdout, bridge_token),
            "stderr": _redact_secrets(proc.stderr, bridge_token),
            "report": report,
        }), (200 if proc.returncode in (0, 2) else 500)
    except Exception as exc:  # noqa: BLE001
        return jsonify({"ok": False, "error": _redact_secrets(str(exc), bridge_token)}), 500
    finally:
        try:
            os.remove(report_path)
        except OSError:
            pass


@bridge_bp.post("/rollback")
def rollback_bundle():
    data = request.get_json(silent=True) or {}
    args = ["-Rollback"]
    if data.get("backupName"):
        backup_name = str(data["backupName"]).strip()
        if ".." in backup_name or not SAFE_BACKUP_RE.match(backup_name):
            return jsonify({"ok": False, "error": "Nom de sauvegarde invalide."}), 400
        args += ["-BackupName", backup_name]
    try:
        proc = _run_ps(args, timeout=60)
        return jsonify({"ok": proc.returncode == 0, "stdout": _redact_secrets(proc.stdout), "stderr": _redact_secrets(proc.stderr)})
    except Exception as exc:  # noqa: BLE001
        return jsonify({"ok": False, "error": _redact_secrets(str(exc))}), 500


@bridge_bp.post("/uninstall")
def uninstall_bundle():
    try:
        proc = _run_ps(["-Uninstall"], timeout=60)
        return jsonify({"ok": proc.returncode == 0, "stdout": _redact_secrets(proc.stdout), "stderr": _redact_secrets(proc.stderr)})
    except Exception as exc:  # noqa: BLE001
        return jsonify({"ok": False, "error": _redact_secrets(str(exc))}), 500


@bridge_bp.post("/verify-live")
def api_verify_live():
    data = request.get_json(silent=True) or {}
    try:
        port = int(data.get("port", DEFAULT_BRIDGE_PORT))
    except (TypeError, ValueError):
        return jsonify({"ok": False, "error": "Port invalide (1024-65535)."}), 400
    if not (1024 <= port <= 65535):
        return jsonify({"ok": False, "error": "Port invalide (1024-65535)."}), 400
    token = str(data.get("authToken", ""))
    require_token = bool(data.get("requireToken", False))
    auth_header = str(data.get("authHeader", DEFAULT_AUTH_HEADER))
    expected_app_id = str(data.get("appId", DEFAULT_APP_ID))
    expected_service = str(data.get("bundleName", DEFAULT_BUNDLE_NAME))
    if not SAFE_HEADER_RE.match(auth_header):
        return jsonify({"ok": False, "error": "Nom d'en-tête HTTP authHeader invalide (attendu X-...)."}), 400
    try:
        bridge_port = int(_get_runtime_cfg("port", "KJL_BRIDGE_PORT", str(DEFAULT_BRIDGE_PORT)))
    except ValueError:
        bridge_port = DEFAULT_BRIDGE_PORT
    if not _is_allowed_bridge_port(port, bridge_port, expected_app_id, expected_service):
        end_port = min(65535, bridge_port + BRIDGE_PORT_SPAN - 1)
        return jsonify({
            "ok": False,
            "error": f"Vérification limitée à la plage bridge configurée ({bridge_port}..{end_port}) et aux sessions enregistrées.",
            "code": "BRIDGE_PORT_FORBIDDEN",
        }), 403
    report = verify_live_bridge(
        "127.0.0.1", port, token=token, require_token=require_token,
        auth_header=auth_header, expected_app_id=expected_app_id, expected_service=expected_service,
    )
    return jsonify(report), 200


def _validate_bundle_dir(raw_dir: str) -> Path:
    candidate = Path(raw_dir)
    if ".." in candidate.parts:
        raise ValueError("Chemin bundleDir invalide (traversée '..' refusée).")
    resolved = candidate.resolve()
    if not resolved.name.lower().endswith(".bundle"):
        raise ValueError("bundleDir doit cibler un dossier *.bundle.")
    allowed_roots: list[Path] = [(REPO_ROOT / ".staging").resolve()]
    for env_key in ("APPDATA", "PROGRAMDATA", "PROGRAMFILES"):
        base = os.environ.get(env_key, "").strip()
        if base:
            allowed_roots.append((Path(base) / "Autodesk" / "ApplicationPlugins").resolve())
    is_confined = any(resolved.is_relative_to(root) for root in allowed_roots)
    if not is_confined:
        raise ValueError("bundleDir hors des répertoires ApplicationPlugins/.staging autorisés.")
    return resolved


@bridge_bp.post("/verify-bundle")
def api_verify_bundle():
    data = request.get_json(silent=True) or {}
    bundle_name = str(data.get("bundleName", DEFAULT_BUNDLE_NAME))
    if not SAFE_NAME_RE.match(bundle_name):
        return jsonify({"ok": False, "error": "Nom de bundle invalide."}), 400
    raw_dir = str(data.get("bundleDir", "")).strip()
    if not raw_dir:
        appdata = os.environ.get("APPDATA", "")
        bundle_path = (Path(appdata) / "Autodesk" / "ApplicationPlugins" / f"{bundle_name}.bundle") if appdata else (REPO_ROOT / ".staging" / f"{bundle_name}.bundle")
    else:
        try:
            bundle_path = _validate_bundle_dir(raw_dir)
        except ValueError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 400
    report = verify_bundle_dir(str(bundle_path))
    return jsonify(report), 200


@bridge_bp.post("/run-tests")
def api_run_tests():
    report = run_csharp_tests(REPO_ROOT)
    return jsonify(report), 200


@bridge_bp.post("/python/execute")
def api_python_execute():
    data = request.get_json(silent=True) or {}
    report = run_python_script(data.get("code", ""), data.get("entities", []), timeout=10)
    return jsonify(report), 200


@bridge_bp.post("/export/xlsx")
def api_export_xlsx():
    data = request.get_json(silent=True) or {}
    try:
        content, filename, row_count = build_xlsx(data.get("sheets", []), data.get("filename", "kjl_inventaire.xlsx"))
    except ImportError:
        return jsonify({"ok": False, "error": "OpenPyXL manquant : installez requirements.txt dans .venv."}), 503
    except (TypeError, ValueError) as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400
    return Response(
        content,
        status=200,
        headers={
            "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Content-Length": str(len(content)),
            "X-KJL-Rows-Exported": str(row_count),
            "Cache-Control": "no-store",
        },
    )


@bridge_bp.post("/excel/read-cell")
def api_excel_read_cell():
    data = request.get_json(silent=True) or {}
    cell = str(data.get("cell", "B4"))
    sheet = str(data.get("sheet", ""))
    filename = str(data.get("filename", "")).strip()
    rows = data.get("rows")
    sheets = data.get("sheets")
    try:
        result = read_xlsx_cell(
            cell,
            rows=rows,
            sheets=sheets,
            sheet_name=sheet,
            filename=filename,
            base_dir=REPO_ROOT / "exports",
        )
        return jsonify(result), 200
    except ImportError:
        return jsonify({"ok": False, "error": "OpenPyXL manquant : installez requirements.txt dans .venv."}), 503
    except FileNotFoundError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 404
    except (TypeError, ValueError) as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400


def _read_proxy_json(resp, path: str) -> bytes:
    content_type = resp.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
    if content_type != "application/json":
        raise ValueError("Le service local interrogé ne répond pas en JSON ; proxy refusé.")
    raw = resp.read(MAX_PROXY_RESPONSE_BYTES + 1)
    if len(raw) > MAX_PROXY_RESPONSE_BYTES:
        raise ValueError("Réponse du bridge trop volumineuse.")
    payload = json.loads(raw.decode("utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("Réponse JSON du bridge invalide.")
    if path == "/health":
        expected_app_id = request.args.get("expectedAppId", _get_runtime_cfg("app_id", "KJL_APP_ID", DEFAULT_APP_ID))
        expected_service = request.args.get("expectedService", _get_runtime_cfg("bundle_name", "KJL_BUNDLE_NAME", DEFAULT_BUNDLE_NAME))
        if payload.get("simulated") is True or payload.get("appId") != expected_app_id or payload.get("service") != expected_service:
            raise ValueError("Le service sur le port du bridge ne possède pas l'identité KJL attendue.")
    return raw


def _normalize_win_path(value: str) -> str:
    return os.path.normcase(os.path.normpath(str(value or "").strip())) if str(value or "").strip() else ""


def _infer_doc_from_window_title(title: str) -> str | None:
    text = str(title or "").strip()
    if not text:
        return None
    bracketed = re.search(r"\[([^\[\]]+\.(?:dwg|dwt|dxf))(?:\s*\*)?\]", text, re.IGNORECASE)
    if bracketed:
        return Path(bracketed.group(1).strip()).name
    dashed = re.search(r"(?:^|\s-\s)([^-\[\]\r\n]+\.(?:dwg|dwt|dxf))\b", text, re.IGNORECASE)
    if dashed:
        return Path(dashed.group(1).strip()).name
    return None


def _get_running_acad_processes(force: bool = False) -> list[dict]:
    now = time.monotonic()
    cached_rows: list[dict] = []
    with _PROCESS_CACHE_LOCK:
        cached_ts = float(_PROCESS_CACHE.get("ts") or 0.0)
        cached_rows = [dict(r) for r in (_PROCESS_CACHE.get("rows") or []) if isinstance(r, dict)]
        if not force and (now - cached_ts) < 4.0 and isinstance(_PROCESS_CACHE.get("rows"), list):
            return cached_rows
    if os.name != "nt":
        return []
    try:
        rows, err = list_autocad_processes(subprocess.run)
    except Exception:  # noqa: BLE001
        rows, err = [], "Erreur lors de la lecture des processus AutoCAD."
    with _PROCESS_CACHE_LOCK:
        _PROCESS_CACHE["ts"] = time.monotonic()
        if err and cached_rows:
            _PROCESS_CACHE["rows"] = [dict(r) for r in cached_rows]
            return [dict(r) for r in cached_rows]
        _PROCESS_CACHE["rows"] = [dict(r) for r in rows]
    return [dict(r) for r in rows]


def _get_cached_installed_versions(bundle_name: str, force: bool = False) -> list[dict]:
    if os.name != "nt":
        return []
    now = time.monotonic()
    stale_rows: list[dict] = []
    with _INSTALL_CACHE_LOCK:
        cached_ts = float(_INSTALL_CACHE.get("ts") or 0.0)
        cached_bundle = str(_INSTALL_CACHE.get("bundle") or "")
        cached_rows = _INSTALL_CACHE.get("rows")
        if cached_bundle == bundle_name and isinstance(cached_rows, list):
            stale_rows = [dict(r) for r in cached_rows]
            if not force and (now - cached_ts) < 30.0:
                return stale_rows
    try:
        report = scan_autocad(bundle_name=bundle_name, runner=None, is_windows=True, include_runtime=False)
    except Exception:  # noqa: BLE001
        return stale_rows
    if not report.get("ok"):
        return stale_rows
    out: list[dict] = []
    for inst in report.get("installations") or []:
        if not isinstance(inst, dict):
            continue
        out.append({
            "year": inst.get("year"),
            "series": inst.get("series"),
            "name": inst.get("name"),
            "exePath": inst.get("exePath") or "",
            "exeExists": bool(inst.get("exeExists")),
            "supported": bool(inst.get("supported")),
            "isLt": bool(inst.get("isLt")),
            "pluginForThisVersion": bool(inst.get("pluginForThisVersion")),
            "reason": inst.get("reason"),
            "runningInstances": 0,
        })
    with _INSTALL_CACHE_LOCK:
        _INSTALL_CACHE["ts"] = time.monotonic()
        _INSTALL_CACHE["bundle"] = bundle_name
        _INSTALL_CACHE["rows"] = [dict(r) for r in out]
    return [dict(r) for r in out]


_BRIDGE_PROOF_CONTEXT = "kjl-bridge-proof-v1"


def _bridge_health_proof(token: str, nonce: str, app_id: str, service: str) -> str:
    message = f"{_BRIDGE_PROOF_CONTEXT}|{nonce}|{app_id}|{service}".encode("utf-8")
    return hmac.new(token.encode("utf-8"), message, hashlib.sha256).hexdigest()


def _fetch_bridge_health(port: int) -> tuple[dict | None, str]:
    """Sonde publique GET /health?nonce=... ; retourne (health_json, nonce) ou (None, nonce)."""
    nonce = secrets.token_hex(16)
    health_url = f"http://127.0.0.1:{port}/health?nonce={nonce}"
    req_health = urllib.request.Request(health_url, method="GET")
    try:
        with _urlopen_local(req_health, timeout=0.5) as resp:
            ctype = resp.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
            if ctype != "application/json":
                return None, nonce
            raw = resp.read(MAX_PROXY_RESPONSE_BYTES + 1)
            if len(raw) > MAX_PROXY_RESPONSE_BYTES:
                return None, nonce
            hd = json.loads(raw.decode("utf-8"))
            if not isinstance(hd, dict) or hd.get("simulated") is True:
                return None, nonce
            return hd, nonce
    except Exception:  # noqa: BLE001
        return None, nonce


def _health_proof_valid(hd: dict, nonce: str) -> bool:
    """Verifie la preuve HMAC emise par le vrai bridge (empeche qu'un imposteur local recoive le jeton)."""
    token = _load_api_token()
    if len(token) < 16:
        return False
    proof = hd.get("proof")
    if not isinstance(proof, str) or not proof:
        return False
    expected = _bridge_health_proof(token, nonce, str(hd.get("appId") or ""), str(hd.get("service") or ""))
    return hmac.compare_digest(proof, expected)


def _bridge_outbound_headers() -> dict[str, str]:
    """En-tetes serveur -> bridge : le jeton vient du stockage local du backend, jamais de la requete entrante."""
    headers = {"Content-Type": "application/json"}
    token = _load_api_token()
    if token:
        headers[API_AUTH_HEADER] = token
    return headers


def _probe_session_port(
    port: int,
    expected_app_id: str,
    expected_service: str,
) -> tuple[dict | None, dict | None]:
    hd, health_nonce = _fetch_bridge_health(port)
    if hd is None:
        return None, None

    got_app_id = str(hd.get("appId") or "")
    got_service = str(hd.get("service") or "")
    if got_app_id != expected_app_id or got_service != expected_service:
        return None, {"port": port, "appId": got_app_id, "service": got_service}

    # Identite publicitaire (appId/service) non prouvee : aucun jeton n'est transmis a ce port.
    proof_ok = _health_proof_valid(hd, health_nonce)

    target = str(hd.get("target") or "")
    session = {
        "port": int(hd.get("port") or port),
        "pid": int(hd.get("pid") or 0),
        "appId": got_app_id,
        "service": got_service,
        "version": str(hd.get("version") or ""),
        "target": target,
        "year": _extract_acad_year(target),
        "exePath": str(hd.get("exePath") or ""),
        "windowTitle": str(hd.get("windowTitle") or ""),
        "isForeground": bool(hd.get("isForeground")),
        "lastActivityUtcMs": int(hd.get("lastActivityUtcMs") or 0),
        "authFailed": not proof_ok,
        "activeDocument": None,
        "activeIdentity": "",
        "documents": [],
    }

    if proof_ok:
        docs_req = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/v1/documents",
            headers=_bridge_outbound_headers(),
            method="GET",
        )
        try:
            with _urlopen_local(docs_req, timeout=0.9) as dresp:
                if dresp.headers.get("Content-Type", "").split(";", 1)[0].strip().lower() == "application/json":
                    draw = dresp.read(MAX_PROXY_RESPONSE_BYTES + 1)
                    if len(draw) <= MAX_PROXY_RESPONSE_BYTES:
                        dd = json.loads(draw.decode("utf-8"))
                        if isinstance(dd, dict) and dd.get("simulated") is not True:
                            raw_docs = dd.get("documents") if isinstance(dd.get("documents"), list) else []
                            docs = []
                            active_doc = str(dd.get("activeDocument") or "") or None
                            active_identity = str(dd.get("activeIdentity") or "")
                            for item in raw_docs:
                                if not isinstance(item, dict):
                                    continue
                                is_active = bool(item.get("isActive"))
                                name = str(item.get("name") or "")
                                ident = str(item.get("identity") or "")
                                if is_active and not active_doc and name:
                                    active_doc = name
                                if is_active and not active_identity and ident:
                                    active_identity = ident
                                docs.append({
                                    "name": name,
                                    "path": str(item.get("path") or ""),
                                    "identity": ident,
                                    "isReadOnly": bool(item.get("isReadOnly")),
                                    "isActive": is_active,
                                })
                            session["documents"] = docs
                            session["activeDocument"] = active_doc
                            session["activeIdentity"] = active_identity
                            if "isForeground" in dd:
                                session["isForeground"] = bool(dd["isForeground"])
                            if dd.get("lastActivityUtcMs"):
                                session["lastActivityUtcMs"] = int(dd["lastActivityUtcMs"])
                            if dd.get("exePath") and not session["exePath"]:
                                session["exePath"] = str(dd["exePath"])
                            if dd.get("windowTitle") and not session["windowTitle"]:
                                session["windowTitle"] = str(dd["windowTitle"])
        except urllib.error.HTTPError as err:
            if err.code == 401:
                session["authFailed"] = True
        except Exception:  # noqa: BLE001
            pass

    return session, None


@bridge_bp.get("/sessions")
def discover_bridge_sessions():
    try:
        bridge_port = int(_get_runtime_cfg("port", "KJL_BRIDGE_PORT", str(DEFAULT_BRIDGE_PORT)))
    except ValueError:
        return jsonify({"ok": False, "error": "Port bridge invalide"}), 400
    expected_app_id = request.args.get("expectedAppId", _get_runtime_cfg("app_id", "KJL_APP_ID", DEFAULT_APP_ID))
    expected_service = request.args.get("expectedService", _get_runtime_cfg("bundle_name", "KJL_BUNDLE_NAME", DEFAULT_BUNDLE_NAME))
    force_refresh = str(request.args.get("force", "")).lower() in {"1", "true", "yes"}

    port_set: list[int] = list(range(bridge_port, min(65536, bridge_port + BRIDGE_PORT_SPAN)))
    for extra_port in _read_registered_session_ports(expected_app_id, expected_service):
        if extra_port not in port_set:
            port_set.append(extra_port)

    sessions = []
    conflicts = []
    with ThreadPoolExecutor(max_workers=min(10, len(port_set) or 1)) as pool:
        for sess, conflict in pool.map(
            lambda p: _probe_session_port(p, expected_app_id, expected_service),
            port_set,
        ):
            if sess is not None:
                sessions.append(sess)
            elif conflict is not None:
                conflicts.append(conflict)

    running_procs = _get_running_acad_processes(force=force_refresh)
    installed_versions = _get_cached_installed_versions(expected_service, force=force_refresh)

    inst_by_exe: dict[str, dict] = {}
    for inst in installed_versions:
        norm_exe = _normalize_win_path(str(inst.get("exePath") or ""))
        if norm_exe:
            inst_by_exe[norm_exe] = inst
        inst["runningInstances"] = 0

    proc_by_pid: dict[int, dict] = {}
    for proc in running_procs:
        pid = int(proc.get("pid") or 0)
        if pid > 0:
            proc_by_pid[pid] = proc
        norm_exe = _normalize_win_path(str(proc.get("path") or ""))
        if norm_exe and norm_exe in inst_by_exe:
            inst_by_exe[norm_exe]["runningInstances"] += 1

    bridged_pids = {int(s.get("pid") or 0) for s in sessions if int(s.get("pid") or 0) > 0}
    for sess in sessions:
        proc = proc_by_pid.get(int(sess.get("pid") or 0))
        if proc:
            if not sess.get("exePath") and proc.get("path"):
                sess["exePath"] = str(proc["path"])
            if not sess.get("windowTitle") and proc.get("title"):
                sess["windowTitle"] = str(proc["title"])
        if not sess.get("year") and sess.get("exePath"):
            sess["year"] = _extract_acad_year(str(sess.get("exePath") or ""))
        if not sess.get("activeDocument") and sess.get("windowTitle"):
            inferred = _infer_doc_from_window_title(str(sess.get("windowTitle") or ""))
            if inferred:
                sess["activeDocument"] = inferred
                if not sess["documents"]:
                    sess["documents"] = [{
                        "name": inferred,
                        "path": "",
                        "identity": "",
                        "isReadOnly": False,
                        "isActive": True,
                    }]

    unbridged_processes: list[dict] = []
    for proc in running_procs:
        pid = int(proc.get("pid") or 0)
        pname = str(proc.get("name") or "")
        if pid <= 0 or pid in bridged_pids or pname.lower() == "accoreconsole":
            continue
        exe_path = str(proc.get("path") or "")
        title = str(proc.get("title") or "")
        norm_exe = _normalize_win_path(exe_path)
        inst = inst_by_exe.get(norm_exe) if norm_exe else None
        is_lt = bool(inst.get("isLt")) if inst else (pname.lower() == "acadlt" or "autocad lt" in exe_path.lower())
        year = inst.get("year") if inst and inst.get("year") else (_extract_acad_year(exe_path) or _extract_acad_year(title))
        unbridged_processes.append({
            "pid": pid,
            "name": pname,
            "exePath": exe_path,
            "title": title,
            "year": year,
            "isLt": is_lt,
            "supported": (not is_lt) and (year is None or year in VALID_YEARS),
            "pluginForThisVersion": bool(inst.get("pluginForThisVersion")) if inst else False,
            "inferredDocument": _infer_doc_from_window_title(title),
        })

    sessions.sort(key=lambda s: (not s["isForeground"], -s["lastActivityUtcMs"], s["port"]))
    return jsonify({
        "ok": True,
        "simulated": False,
        "windows": os.name == "nt",
        "basePort": bridge_port,
        "portSpan": BRIDGE_PORT_SPAN,
        "sessions": sessions,
        "conflicts": conflicts,
        "unbridgedProcesses": unbridged_processes,
        "installedVersions": installed_versions,
    })


@bridge_bp.post("/sessions/focus-pid")
def focus_autocad_pid():
    data = request.get_json(silent=True) or {}
    try:
        pid = int(data.get("pid", 0))
    except (TypeError, ValueError):
        return jsonify({"ok": False, "error": "PID invalide."}), 400
    if pid <= 0:
        return jsonify({"ok": False, "error": "PID AutoCAD positif requis."}), 400

    running_procs = _get_running_acad_processes(force=True)
    target_proc = next((p for p in running_procs if int(p.get("pid") or 0) == pid), None)
    if target_proc is None:
        return jsonify({"ok": False, "error": f"Aucun processus AutoCAD actif avec le PID {pid}."}), 404

    if os.name != "nt":
        return jsonify({"ok": False, "error": "Activation de fenêtre AutoCAD disponible uniquement sous Windows."}), 400

    ps_focus = (
        "$pidVal = [int]$env:KJL_FOCUS_PID; "
        "$p = Get-Process -Id $pidVal -ErrorAction Stop; "
        "Add-Type @'\n"
        "using System;\n"
        "using System.Runtime.InteropServices;\n"
        "public static class KjlWinFocus {\n"
        "  [DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr hWnd);\n"
        "  [DllImport(\"user32.dll\")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);\n"
        "  [DllImport(\"user32.dll\")] public static extern bool IsIconic(IntPtr hWnd);\n"
        "}\n"
        "'@; "
        "$h = $p.MainWindowHandle; "
        "if ($h -eq [IntPtr]::Zero) { exit 2 }; "
        "if ([KjlWinFocus]::IsIconic($h)) { [void][KjlWinFocus]::ShowWindowAsync($h, 9) }; "
        "$ok = [KjlWinFocus]::SetForegroundWindow($h); "
        "if ($ok) { exit 0 } else { exit 0 }"
    )
    env = os.environ.copy()
    env["KJL_FOCUS_PID"] = str(pid)
    try:
        proc = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", ps_focus],
            capture_output=True, text=True, timeout=8, env=env,
        )
        focused = proc.returncode == 0
        return jsonify({
            "ok": True,
            "focused": focused,
            "pid": pid,
            "title": str(target_proc.get("title") or ""),
        }), 200
    except Exception as exc:  # noqa: BLE001
        return jsonify({"ok": False, "error": _redact_secrets(str(exc))}), 500


@bridge_bp.post("/sessions/launch")
def launch_installed_autocad():
    """Lance une installation AutoCAD réelle détectée sur le poste Windows (optionnellement avec un DWG)."""
    data = request.get_json(silent=True) or {}
    req_exe = str(data.get("exePath") or "").strip()
    req_dwg = str(data.get("dwgPath") or "").strip()
    raw_year = data.get("year")
    req_year: int | None = None
    if raw_year is not None and raw_year != "":
        try:
            req_year = int(raw_year)
        except (TypeError, ValueError):
            return jsonify({"ok": False, "error": "Année AutoCAD invalide."}), 400

    if not req_exe and req_year is None:
        return jsonify({"ok": False, "error": "Précisez exePath ou year pour lancer AutoCAD."}), 400

    if req_dwg:
        if "\x00" in req_dwg or any(ord(c) < 32 for c in req_dwg):
            return jsonify({"ok": False, "error": "Chemin DWG invalide."}), 400
        if req_dwg.startswith("-") or (req_dwg.startswith("/") and not os.path.isabs(req_dwg)):
            return jsonify({"ok": False, "error": "Chemin DWG invalide (option de ligne de commande refusée)."}), 400
        if Path(req_dwg).suffix.lower() not in {".dwg", ".dwt", ".dxf"}:
            return jsonify({"ok": False, "error": "Extension non supportée (attendu : .dwg, .dwt ou .dxf)."}), 400

    expected_service = _get_runtime_cfg("bundle_name", "KJL_BUNDLE_NAME", DEFAULT_BUNDLE_NAME)
    installed = _get_cached_installed_versions(expected_service, force=False)

    def _find_target(items: list[dict]) -> dict | None:
        if req_exe:
            norm_req = _normalize_win_path(req_exe)
            for inst in items:
                if _normalize_win_path(str(inst.get("exePath") or "")) == norm_req:
                    return inst
        if req_year is not None:
            matches = [i for i in items if i.get("year") == req_year]
            if matches:
                # Privilégier une version complète supportée et présente sur disque
                matches.sort(key=lambda i: (not bool(i.get("exeExists")), not bool(i.get("supported")), bool(i.get("isLt"))))
                return matches[0]
        return None

    target = _find_target(installed)
    if target is None:
        installed = _get_cached_installed_versions(expected_service, force=True)
        target = _find_target(installed)
    if target is None:
        return jsonify({"ok": False, "error": "Version AutoCAD demandée introuvable dans l'inventaire du poste."}), 404

    exe_path_str = str(target.get("exePath") or "").strip()
    if not exe_path_str or not target.get("exeExists"):
        return jsonify({"ok": False, "error": f"Exécutable AutoCAD introuvable : {exe_path_str or '?'}"}), 400

    if os.name != "nt":
        return jsonify({"ok": False, "error": "Lancement d'AutoCAD disponible uniquement sous Windows."}), 400

    exe_path = Path(exe_path_str)
    if not exe_path.is_file():
        return jsonify({"ok": False, "error": f"Exécutable AutoCAD absent du disque : {exe_path_str}"}), 400

    args = [str(exe_path)]
    dwg_resolved: str | None = None
    if req_dwg:
        dwg_file = Path(req_dwg)
        if not dwg_file.is_file():
            return jsonify({"ok": False, "error": f"Fichier DWG introuvable : {req_dwg}"}), 404
        dwg_resolved = str(dwg_file)
        args.append(dwg_resolved)

    creationflags = int(getattr(subprocess, "DETACHED_PROCESS", 0)) | int(getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0))
    try:
        proc = subprocess.Popen(
            args,
            cwd=str(exe_path.parent),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
            creationflags=creationflags,
        )
        return jsonify({
            "ok": True,
            "pid": int(proc.pid),
            "name": str(target.get("name") or f"AutoCAD {target.get('year') or ''}").strip(),
            "year": target.get("year"),
            "exePath": str(exe_path),
            "dwgPath": dwg_resolved,
        }), 200
    except Exception as exc:  # noqa: BLE001
        return jsonify({"ok": False, "error": _redact_secrets(str(exc))}), 500


@bridge_bp.route("/proxy/<path:subpath>", methods=["GET", "POST"])
def proxy_to_autocad(subpath: str):
    try:
        port = int(request.args.get("port", DEFAULT_BRIDGE_PORT))
        bridge_port = int(_get_runtime_cfg("port", "KJL_BRIDGE_PORT", str(DEFAULT_BRIDGE_PORT)))
    except ValueError:
        return jsonify({"ok": False, "error": "Port invalide"}), 400
    expected_app_id = request.args.get("expectedAppId", "")
    expected_service = request.args.get("expectedService", "")
    if not _is_allowed_bridge_port(port, bridge_port, expected_app_id, expected_service):
        end_port = min(65535, bridge_port + BRIDGE_PORT_SPAN - 1)
        return jsonify({"ok": False, "error": f"Proxy limité à la plage bridge configurée ({bridge_port}..{end_port})."}), 403
    path = ("/" + subpath.lstrip("/")).rstrip("/") or "/"
    if path not in PROXY_ROUTES.get(request.method or "", set()):
        return jsonify({"ok": False, "error": "Route bridge non autorisée.", "code": "PROXY_ROUTE_FORBIDDEN"}), 404

    # Verification d'identite par defi HMAC avant tout transfert de requete/jeton :
    # un processus local imposteur sur un port de la plage ne recoit jamais le secret.
    expected_app_id = expected_app_id or _get_runtime_cfg("app_id", "KJL_APP_ID", DEFAULT_APP_ID)
    expected_service = expected_service or _get_runtime_cfg("bundle_name", "KJL_BUNDLE_NAME", DEFAULT_BUNDLE_NAME)
    health, health_nonce = _fetch_bridge_health(port)
    if health is None:
        return jsonify({"ok": False, "error": f"Bridge AutoCAD injoignable sur le port {port} (sonde /health)."}), 502
    got_app_id = str(health.get("appId") or "")
    got_service = str(health.get("service") or "")
    if got_app_id != expected_app_id or got_service != expected_service or not _health_proof_valid(health, health_nonce):
        return jsonify({"ok": False, "error": "Identité du bridge non vérifiée (appId/service/preuve HMAC invalides)."}), 502

    extra_qs = urllib.parse.urlencode([
        (k, v) for k, v in request.args.items() if k not in {"port", "expectedAppId", "expectedService"}
    ])
    url = f"http://127.0.0.1:{port}{path}" + (f"?{extra_qs}" if extra_qs else "")
    headers = _bridge_outbound_headers()
    body = request.get_data() if request.method == "POST" else None
    req = urllib.request.Request(url, data=body, headers=headers, method=request.method)
    # La sélection interactive et le point d'insertion attendent le clic de l'utilisateur dans AutoCAD : délai large dédié.
    _normalized_path = path.strip("/").lower()
    if _normalized_path in {"api/v1/selection/interactive", "api/v1/selection/point"}:
        proxy_timeout = 300
    elif _normalized_path == "api/v1/blocks/rename-selected":
        proxy_timeout = 120
    else:
        proxy_timeout = 15
    try:
        with _urlopen_local(req, timeout=proxy_timeout) as resp:
            return _read_proxy_json(resp, path), resp.status, {"Content-Type": "application/json; charset=utf-8"}
    except urllib.error.HTTPError as err:
        try:
            return _read_proxy_json(err, path), err.code, {"Content-Type": "application/json; charset=utf-8"}
        except (ValueError, UnicodeDecodeError, json.JSONDecodeError) as exc:
            return jsonify({"ok": False, "error": f"Réponse du bridge rejetée : {exc}"}), 502
    except (ValueError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        return jsonify({"ok": False, "error": f"Réponse du bridge rejetée : {exc}"}), 502
    except Exception as exc:  # noqa: BLE001
        return jsonify({"ok": False, "error": f"Bridge AutoCAD injoignable ({url}) : {exc}"}), 502


if __name__ == "__main__":
    app = Flask(__name__)
    app.register_blueprint(bridge_bp, url_prefix="/api/bridge")

    # Port configurable via KJL_FLASK_PORT (orchestrateur `npm run dev`) — loopback uniquement.
    app.run(host="127.0.0.1", port=int(os.environ.get("KJL_FLASK_PORT", "5000")), debug=False)
