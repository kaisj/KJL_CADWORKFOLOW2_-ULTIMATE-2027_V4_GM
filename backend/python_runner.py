"""Lance Python Studio dans un processus isolé, sans shell, avec imports contrôlés."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

WORKER = Path(__file__).resolve().with_name("python_worker.py")
MAX_ENTITIES = 5_000
MAX_CODE_CHARS = 20_000
MAX_WORKER_MEMORY_BYTES = 512 * 1024 * 1024


class _WindowsJob:
    """Job Object Windows bornant la mémoire du worker (et tuant le process à la fermeture)."""

    def __init__(self, process: subprocess.Popen) -> None:
        self._handle = None
        self._kernel32 = None
        if os.name != "nt":
            return
        try:
            import ctypes
            from ctypes import wintypes

            class IO_COUNTERS(ctypes.Structure):
                _fields_ = [(name, ctypes.c_ulonglong) for name in (
                    "ReadOperationCount", "WriteOperationCount", "OtherOperationCount",
                    "ReadTransferCount", "WriteTransferCount", "OtherTransferCount",
                )]

            class JOBOBJECT_BASIC_LIMIT_INFORMATION(ctypes.Structure):
                _fields_ = [
                    ("PerProcessUserTimeLimit", ctypes.c_longlong),
                    ("PerJobUserTimeLimit", ctypes.c_longlong),
                    ("LimitFlags", wintypes.DWORD),
                    ("MinimumWorkingSetSize", ctypes.c_size_t),
                    ("MaximumWorkingSetSize", ctypes.c_size_t),
                    ("ActiveProcessLimit", wintypes.DWORD),
                    ("Affinity", ctypes.c_size_t),
                    ("PriorityClass", wintypes.DWORD),
                    ("SchedulingClass", wintypes.DWORD),
                ]

            class JOBOBJECT_EXTENDED_LIMIT_INFORMATION(ctypes.Structure):
                _fields_ = [
                    ("BasicLimitInformation", JOBOBJECT_BASIC_LIMIT_INFORMATION),
                    ("IoInfo", IO_COUNTERS),
                    ("ProcessMemoryLimit", ctypes.c_size_t),
                    ("JobMemoryLimit", ctypes.c_size_t),
                    ("PeakProcessMemoryUsed", ctypes.c_size_t),
                    ("PeakJobMemoryUsed", ctypes.c_size_t),
                ]

            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel32.CreateJobObjectW.restype = wintypes.HANDLE
            kernel32.CreateJobObjectW.argtypes = [wintypes.LPVOID, wintypes.LPCWSTR]
            kernel32.SetInformationJobObject.argtypes = [
                wintypes.HANDLE, ctypes.c_int, wintypes.LPVOID, wintypes.DWORD,
            ]
            kernel32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
            kernel32.CloseHandle.argtypes = [wintypes.HANDLE]

            handle = kernel32.CreateJobObjectW(None, None)
            if not handle:
                return
            info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION()
            # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_PROCESS_MEMORY
            info.BasicLimitInformation.LimitFlags = 0x2000 | 0x100
            info.ProcessMemoryLimit = MAX_WORKER_MEMORY_BYTES
            info.JobMemoryLimit = MAX_WORKER_MEMORY_BYTES
            if not kernel32.SetInformationJobObject(handle, 9, ctypes.byref(info), ctypes.sizeof(info)):
                kernel32.CloseHandle(handle)
                return
            if not kernel32.AssignProcessToJobObject(handle, wintypes.HANDLE(int(process._handle))):  # noqa: SLF001
                kernel32.CloseHandle(handle)
                return
            self._handle = handle
            self._kernel32 = kernel32
        except Exception:  # noqa: BLE001
            self.close()

    def close(self) -> None:
        if self._handle and self._kernel32:
            try:
                self._kernel32.CloseHandle(self._handle)
            except Exception:  # noqa: BLE001
                pass
        self._handle = None
        self._kernel32 = None


def run_python_script(code: str, entities: list[dict], timeout: int = 10) -> dict:
    if not isinstance(code, str) or not code.strip():
        return {"ok": False, "error": {"code": "EMPTY_CODE", "message": "Le code Python est vide."}}
    if len(code) > MAX_CODE_CHARS:
        return {"ok": False, "error": {"code": "CODE_TOO_LARGE", "message": "Le code dépasse 20 000 caractères."}}
    if not isinstance(entities, list) or len(entities) > MAX_ENTITIES or not all(isinstance(e, dict) for e in entities):
        return {"ok": False, "error": {"code": "INVALID_ENTITIES", "message": f"entities doit contenir 0 à {MAX_ENTITIES} objets."}}
    try:
        payload = json.dumps({"code": code, "entities": entities}, ensure_ascii=False, allow_nan=False)
    except (TypeError, ValueError) as exc:
        return {"ok": False, "error": {"code": "INVALID_ENTITIES", "message": str(exc)}}

    env = {
        "PATH": os.environ.get("PATH", ""),
        "PYTHONIOENCODING": "utf-8",
        "PYTHONDONTWRITEBYTECODE": "1",
    }
    if os.name == "nt":
        env["SYSTEMROOT"] = os.environ.get("SYSTEMROOT", r"C:\Windows")
    proc = None
    job = None
    try:
        with tempfile.TemporaryDirectory(prefix="kjl-python-") as workdir:
            proc = subprocess.Popen(
                [sys.executable, "-I", "-S", str(WORKER)],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                cwd=workdir,
                env=env,
                shell=False,
            )
            job = _WindowsJob(proc)
            try:
                stdout_bytes, stderr_bytes = proc.communicate(
                    input=payload.encode("utf-8"),
                    timeout=timeout,
                )
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.communicate()
                return {"ok": False, "error": {"code": "TIMEOUT", "message": f"Exécution interrompue après {timeout} s."}}
    except (OSError, UnicodeError) as exc:
        return {"ok": False, "error": {"code": "WORKER_UNAVAILABLE", "message": str(exc)}}
    finally:
        if job is not None:
            job.close()
        if proc is not None and proc.poll() is None:
            try:
                proc.kill()
                proc.communicate(timeout=1)
            except Exception:  # noqa: BLE001
                pass

    stdout = (stdout_bytes or b"").decode("utf-8", errors="replace")
    stderr = (stderr_bytes or b"").decode("utf-8", errors="replace")
    if proc.returncode != 0:
        return {
            "ok": False,
            "error": {"code": "WORKER_CRASH", "message": (stderr or "Le worker s'est arrêté.")[-2000:]},
        }
    try:
        report = json.loads(stdout)
    except json.JSONDecodeError:
        return {"ok": False, "error": {"code": "WORKER_PROTOCOL", "message": "Réponse du worker illisible."}}
    if not isinstance(report, dict) or "ok" not in report:
        return {"ok": False, "error": {"code": "WORKER_PROTOCOL", "message": "Réponse du worker invalide."}}
    return report
