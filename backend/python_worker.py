"""Worker JSON isolé pour Python Studio. Appelé uniquement par python_runner.py."""
from __future__ import annotations

import ast
import builtins
import collections
import contextlib
import datetime
import functools
import io
import itertools
import json
import math
import re
import statistics
import sys

MAX_CODE_CHARS = 20_000
MAX_AST_NODES = 5_000
MAX_OUTPUT_CHARS = 1_000_000
MAX_MEMORY_BYTES = 512 * 1024 * 1024

ALLOWED_IMPORTS = {
    "math", "statistics", "json", "re", "datetime", "collections", "itertools", "functools",
}

BANNED_NAMES = {
    "open", "eval", "exec", "compile", "globals", "locals", "vars", "getattr", "setattr",
    "delattr", "input", "breakpoint", "exit", "quit", "help", "memoryview", "object",
    "super", "type", "ctypes", "os", "sys", "subprocess", "pathlib", "socket", "shutil",
    "importlib", "pickle", "marshal", "builtins", "codecs", "modules",
}

BANNED_ATTRIBUTES = {
    "format", "format_map", "system", "popen", "connect", "create_connection",
    "codecs", "modules", "sys", "open", "load", "dump",
    "gi_frame", "gi_code", "gi_yieldfrom", "cr_frame", "cr_code", "ag_frame", "ag_code",
    "f_back", "f_builtins", "f_globals", "f_locals", "f_trace",
    "tb_frame", "tb_next", "mro", "subclasses", "func_globals", "func_code",
}

SAFE_BUILTIN_NAMES = {
    "abs", "all", "any", "bool", "dict", "enumerate", "filter", "float", "int", "len",
    "list", "map", "max", "min", "print", "range", "reversed", "round", "set", "sorted",
    "str", "sum", "tuple", "zip", "isinstance", "Exception", "ValueError", "TypeError",
    "KeyError", "IndexError", "ZeroDivisionError",
}


class SecurityViolation(ValueError):
    pass


class _SafeModule:
    """Façade immuable n'exposant que des symboles explicitement autorisés (aucun sous-module)."""

    def __init__(self, mod_name: str, exports: dict[str, object]) -> None:
        object.__setattr__(self, "_mod_name", mod_name)
        object.__setattr__(self, "_exports", dict(exports))

    def __getattribute__(self, name: str):
        mod_name = object.__getattribute__(self, "_mod_name")
        exports = object.__getattribute__(self, "_exports")
        if name.startswith("_") or name not in exports:
            raise SecurityViolation(f"Attribut interdit sur le module {mod_name} : {name}.")
        return exports[name]

    def __setattr__(self, name: str, value: object) -> None:
        raise SecurityViolation("Modification d'un module autorisé interdite.")

    def __delattr__(self, name: str) -> None:
        raise SecurityViolation("Suppression d'attribut sur un module autorisé interdite.")

    def __repr__(self) -> str:
        mod_name = object.__getattribute__(self, "_mod_name")
        return f"<safe-module '{mod_name}'>"


def _pick_exports(mod: object, names: tuple[str, ...]) -> dict[str, object]:
    return {name: getattr(mod, name) for name in names if hasattr(mod, name)}


def _build_safe_modules() -> dict[str, _SafeModule]:
    return {
        "math": _SafeModule("math", _pick_exports(math, (
            "pi", "tau", "e", "inf", "nan",
            "sqrt", "pow", "sin", "cos", "tan", "asin", "acos", "atan", "atan2",
            "sinh", "cosh", "tanh", "asinh", "acosh", "atanh",
            "hypot", "degrees", "radians", "ceil", "floor", "trunc", "fabs", "fmod",
            "isfinite", "isinf", "isnan", "isclose", "log", "log10", "log2", "log1p",
            "exp", "expm1", "factorial", "gcd", "lcm", "comb", "perm", "prod", "fsum",
            "dist", "copysign", "remainder", "modf", "frexp", "ldexp",
        ))),
        "statistics": _SafeModule("statistics", _pick_exports(statistics, (
            "mean", "fmean", "geometric_mean", "harmonic_mean",
            "median", "median_low", "median_high", "median_grouped",
            "mode", "multimode", "stdev", "pstdev", "variance", "pvariance", "quantiles",
        ))),
        "json": _SafeModule("json", {
            "loads": json.loads,
            "dumps": json.dumps,
        }),
        "re": _SafeModule("re", _pick_exports(re, (
            "match", "fullmatch", "search", "findall", "finditer", "sub", "subn", "split",
            "escape", "compile",
            "IGNORECASE", "MULTILINE", "DOTALL", "VERBOSE", "ASCII", "I", "M", "S", "X", "A",
        ))),
        "datetime": _SafeModule("datetime", {
            "date": datetime.date,
            "time": datetime.time,
            "datetime": datetime.datetime,
            "timedelta": datetime.timedelta,
            "timezone": datetime.timezone,
        }),
        "collections": _SafeModule("collections", {
            "Counter": collections.Counter,
            "defaultdict": collections.defaultdict,
            "OrderedDict": collections.OrderedDict,
            "deque": collections.deque,
            "namedtuple": collections.namedtuple,
        }),
        "itertools": _SafeModule("itertools", _pick_exports(itertools, (
            "accumulate", "chain", "combinations", "combinations_with_replacement",
            "compress", "count", "cycle", "dropwhile", "filterfalse", "groupby",
            "islice", "pairwise", "permutations", "product", "repeat",
            "starmap", "takewhile", "tee", "zip_longest",
        ))),
        "functools": _SafeModule("functools", _pick_exports(functools, (
            "reduce", "partial", "cmp_to_key", "lru_cache", "cache",
        ))),
    }


SAFE_MODULES = _build_safe_modules()


class LimitedBuffer(io.StringIO):
    def __init__(self) -> None:
        super().__init__()
        self._length = 0

    def write(self, value: str) -> int:
        if self._length + len(value) > MAX_OUTPUT_CHARS:
            raise SecurityViolation("Sortie stdout trop volumineuse.")
        written = super().write(value)
        self._length += len(value)
        return written


def _identifier_forbidden(name: str | None) -> str | None:
    if not name:
        return None
    if name.startswith("_") or name in BANNED_NAMES:
        return name
    return None


def validate_code(code: str) -> ast.Module:
    if len(code) > MAX_CODE_CHARS:
        raise SecurityViolation(f"Code trop long ({len(code)} > {MAX_CODE_CHARS} caractères).")
    try:
        tree = ast.parse(code, mode="exec")
    except SyntaxError as exc:
        raise SecurityViolation(f"Syntaxe Python invalide : {exc.msg} (ligne {exc.lineno}).") from exc
    nodes = list(ast.walk(tree))
    if len(nodes) > MAX_AST_NODES:
        raise SecurityViolation("Code trop complexe pour le worker.")
    match_as = getattr(ast, "MatchAs", None)
    match_star = getattr(ast, "MatchStar", None)
    match_mapping = getattr(ast, "MatchMapping", None)
    match_class = getattr(ast, "MatchClass", None)
    type_var = getattr(ast, "TypeVar", None)
    param_spec = getattr(ast, "ParamSpec", None)
    type_var_tuple = getattr(ast, "TypeVarTuple", None)
    for node in nodes:
        if isinstance(node, (ast.ClassDef, ast.AsyncFunctionDef, ast.Await, ast.Global, ast.Nonlocal)):
            raise SecurityViolation(f"Construction interdite : {type(node).__name__}.")
        if isinstance(node, ast.Name):
            if _identifier_forbidden(node.id):
                raise SecurityViolation(f"Nom interdit : {node.id}.")
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("_") or node.attr in BANNED_ATTRIBUTES:
                raise SecurityViolation(f"Attribut interdit : {node.attr}.")
        elif isinstance(node, ast.arg):
            if _identifier_forbidden(node.arg):
                raise SecurityViolation(f"Paramètre interdit : {node.arg}.")
        elif isinstance(node, ast.FunctionDef):
            if _identifier_forbidden(node.name):
                raise SecurityViolation(f"Nom de fonction interdit : {node.name}.")
        elif isinstance(node, ast.keyword):
            if _identifier_forbidden(node.arg):
                raise SecurityViolation(f"Argument nommé interdit : {node.arg}.")
        elif isinstance(node, ast.ExceptHandler):
            if _identifier_forbidden(node.name):
                raise SecurityViolation(f"Variable d'exception interdite : {node.name}.")
        elif match_as is not None and isinstance(node, match_as):
            if _identifier_forbidden(node.name):
                raise SecurityViolation(f"Capture de motif interdite : {node.name}.")
        elif match_star is not None and isinstance(node, match_star):
            if _identifier_forbidden(node.name):
                raise SecurityViolation(f"Capture de motif interdite : {node.name}.")
        elif match_mapping is not None and isinstance(node, match_mapping):
            if _identifier_forbidden(node.rest):
                raise SecurityViolation(f"Capture de motif interdite : {node.rest}.")
        elif match_class is not None and isinstance(node, match_class):
            for attr_name in node.kwd_attrs:
                if _identifier_forbidden(attr_name):
                    raise SecurityViolation(f"Attribut de motif interdit : {attr_name}.")
        elif type_var is not None and isinstance(node, type_var):
            if _identifier_forbidden(getattr(node, "name", None)):
                raise SecurityViolation(f"Paramètre de type interdit : {node.name}.")
        elif param_spec is not None and isinstance(node, param_spec):
            if _identifier_forbidden(getattr(node, "name", None)):
                raise SecurityViolation(f"Paramètre de type interdit : {node.name}.")
        elif type_var_tuple is not None and isinstance(node, type_var_tuple):
            if _identifier_forbidden(getattr(node, "name", None)):
                raise SecurityViolation(f"Paramètre de type interdit : {node.name}.")
        elif isinstance(node, ast.Import):
            for alias in node.names:
                if "." in alias.name or alias.name not in ALLOWED_IMPORTS:
                    raise SecurityViolation(f"Import interdit : {alias.name}.")
                if alias.asname and alias.asname.startswith("_"):
                    raise SecurityViolation(f"Alias interdit : {alias.asname}.")
        elif isinstance(node, ast.ImportFrom):
            if node.level or not node.module or "." in node.module or node.module not in ALLOWED_IMPORTS:
                raise SecurityViolation(f"Import interdit : {node.module or 'relatif'}.")
            for alias in node.names:
                if alias.name == "*" or alias.name.startswith("_"):
                    raise SecurityViolation(f"Symbole d'import interdit : {alias.name}.")
                if alias.asname and alias.asname.startswith("_"):
                    raise SecurityViolation(f"Alias interdit : {alias.asname}.")
    return tree


def safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    if level or "." in name or name not in SAFE_MODULES:
        raise SecurityViolation(f"Import interdit : {name}.")
    mod = SAFE_MODULES[name]
    if fromlist:
        for item in fromlist:
            if not isinstance(item, str) or item == "*" or item.startswith("_"):
                raise SecurityViolation(f"Symbole d'import interdit : {item}.")
            getattr(mod, item)
    return mod


def execute(code: str, entities: list[dict]) -> dict:
    try:
        tree = validate_code(code)
    except SecurityViolation as exc:
        return {"ok": False, "error": {"code": "SECURITY_VIOLATION", "message": str(exc)}}
    safe_builtins = {name: getattr(builtins, name) for name in SAFE_BUILTIN_NAMES}
    safe_builtins["__import__"] = safe_import
    scope = {"__builtins__": safe_builtins, "entities": entities, "result": None}
    stdout = LimitedBuffer()
    try:
        with contextlib.redirect_stdout(stdout):
            exec(compile(tree, "<python-studio>", "exec"), scope, scope)
    except SecurityViolation as exc:
        return {
            "ok": False,
            "error": {"code": "SECURITY_VIOLATION", "message": str(exc)},
            "stdout": stdout.getvalue()[-MAX_OUTPUT_CHARS:],
        }
    except Exception as exc:  # L'erreur utilisateur est renvoyée sans traceback ni chemins locaux.
        return {
            "ok": False,
            "error": {"code": "SCRIPT_ERROR", "message": f"{type(exc).__name__}: {exc}"},
            "stdout": stdout.getvalue()[-MAX_OUTPUT_CHARS:],
        }
    result = scope.get("result")
    try:
        serialized = json.dumps(result, ensure_ascii=False, allow_nan=False)
    except (TypeError, ValueError) as exc:
        return {
            "ok": False,
            "error": {"code": "INVALID_RESULT", "message": f"result doit être sérialisable en JSON : {exc}"},
            "stdout": stdout.getvalue()[-MAX_OUTPUT_CHARS:],
        }
    if len(serialized) > MAX_OUTPUT_CHARS or len(stdout.getvalue()) > MAX_OUTPUT_CHARS:
        return {
            "ok": False,
            "error": {"code": "OUTPUT_TOO_LARGE", "message": "Sortie du script trop volumineuse."},
        }
    return {"ok": True, "result": result, "stdout": stdout.getvalue(), "simulated": False}


def _apply_memory_limit() -> None:
    if sys.platform != "win32":
        try:
            import resource  # type: ignore[import-not-found]
            resource.setrlimit(resource.RLIMIT_AS, (MAX_MEMORY_BYTES, MAX_MEMORY_BYTES))
        except Exception:  # noqa: BLE001
            pass


def main() -> None:
    _apply_memory_limit()
    try:
        payload_bytes = sys.stdin.buffer.read(MAX_OUTPUT_CHARS + 1)
        raw = payload_bytes.decode("utf-8", errors="replace")
        if len(raw) > MAX_OUTPUT_CHARS:
            raise ValueError("Entrée trop volumineuse.")
        payload = json.loads(raw)
        code = payload.get("code", "")
        entities = payload.get("entities", [])
        if not isinstance(code, str) or not isinstance(entities, list) or not all(isinstance(e, dict) for e in entities):
            raise ValueError("Payload code/entities invalide.")
        report = execute(code, entities)
    except Exception as exc:
        report = {"ok": False, "error": {"code": "WORKER_INPUT_ERROR", "message": str(exc)}}
    output = json.dumps(report, ensure_ascii=False, allow_nan=False).encode("utf-8", errors="replace")
    sys.stdout.buffer.write(output)
    sys.stdout.buffer.flush()


if __name__ == "__main__":
    main()
