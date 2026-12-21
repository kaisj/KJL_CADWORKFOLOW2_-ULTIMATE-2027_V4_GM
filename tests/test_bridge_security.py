"""Tests de non-régression P0 : CORS strict, authentification Flask et proxy borné."""
from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qs, urlsplit

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "backend"))

try:
    from flask import Flask
    import bridge_deployer as bd
except ImportError:  # Les tests stdlib historiques restent utilisables sans Flask.
    Flask = None
    bd = None

GOOD_ORIGIN = "http://localhost:5173"
TEST_TOKEN = "kjl_test_0123456789abcdef0123456789abcdef"


class FakeResponse:
    def __init__(self, body: bytes, content_type: str = "application/json", status: int = 200):
        self.body = body
        self.headers = {"Content-Type": content_type}
        self.status = status

    def read(self, limit: int = -1) -> bytes:
        return self.body if limit < 0 else self.body[:limit]

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


@unittest.skipIf(bd is None, "Flask non installé dans l'interpréteur courant")
class TestBridgeApiSecurity(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(os.environ, {
            "KJL_API_TOKEN": TEST_TOKEN,
            "KJL_API_TOKEN_FILE": str(Path(self.tmp.name) / "absent-token"),
            "KJL_ALLOWED_ORIGINS": "http://localhost:5173,http://127.0.0.1:5173",
            "KJL_BRIDGE_PORT": "5280",
        }, clear=False)
        self.env.start()
        app = Flask(__name__)
        app.config["TESTING"] = True
        app.register_blueprint(bd.bridge_bp, url_prefix="/api/bridge")
        self.client = app.test_client()

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    @staticmethod
    def auth_headers(origin: str = GOOD_ORIGIN, token: str = TEST_TOKEN):
        return {"Origin": origin, bd.API_AUTH_HEADER: token}

    @staticmethod
    def request_nonce(req) -> str:
        return (parse_qs(urlsplit(req.full_url).query).get("nonce") or [""])[0]

    @classmethod
    def health_response(cls, req, app_id: str = None, service: str = None, *, extra: dict | None = None,
                        with_proof: bool = True, proof_override: str | None = None) -> "FakeResponse":
        app_id = bd.DEFAULT_APP_ID if app_id is None else app_id
        service = bd.DEFAULT_BUNDLE_NAME if service is None else service
        nonce = cls.request_nonce(req)
        payload = {
            "ok": True, "simulated": False, "appId": app_id, "service": service,
            "version": "3.0.0", "target": "R25.1 (2026 / net8.0-windows)", "pid": 1001,
            "isForeground": False, "lastActivityUtcMs": 1000,
        }
        if extra:
            payload.update(extra)
        if nonce and with_proof:
            payload["nonce"] = nonce
            payload["proof"] = proof_override if proof_override is not None else bd._bridge_health_proof(TEST_TOKEN, nonce, app_id, service)
        return FakeResponse(json.dumps(payload).encode())

    @staticmethod
    def request_has_token(req) -> bool:
        for name, value in req.header_items():
            if name.lower() in {bd.API_AUTH_HEADER.lower(), "x-kjl-token"} and TEST_TOKEN in str(value):
                return True
        return False

    def test_ping_est_public_mais_refuse_les_origines_par_prefixe(self):
        ok = self.client.get("/api/bridge/ping", headers={"Origin": GOOD_ORIGIN})
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.headers.get("Access-Control-Allow-Origin"), GOOD_ORIGIN)
        self.assertTrue(ok.get_json()["authConfigured"])

        for origin in (
            "http://localhost.evil.example",
            "http://127.0.0.1.evil.example",
            "http://localhost:5173.evil.example",
            "https://example.com",
        ):
            with self.subTest(origin=origin):
                response = self.client.get("/api/bridge/ping", headers={"Origin": origin})
                self.assertEqual(response.status_code, 403)
                self.assertIsNone(response.headers.get("Access-Control-Allow-Origin"))

    def test_routes_sensibles_exigent_le_bon_jeton(self):
        missing = self.client.get("/api/bridge/environment", headers={"Origin": GOOD_ORIGIN})
        self.assertEqual(missing.status_code, 401)
        wrong = self.client.get("/api/bridge/environment", headers=self.auth_headers(token="mauvais"))
        self.assertEqual(wrong.status_code, 401)

        completed = mock.Mock(returncode=0, stdout='{"ok":true,"dotnetAvailable":true}', stderr="")
        with mock.patch.object(bd, "_run_ps", return_value=completed):
            valid = self.client.get("/api/bridge/environment", headers=self.auth_headers())
        self.assertEqual(valid.status_code, 200)
        self.assertTrue(valid.get_json()["ok"])

    def test_configuration_absente_echoue_de_maniere_fermee(self):
        os.environ["KJL_API_TOKEN"] = ""
        response = self.client.get("/api/bridge/environment", headers=self.auth_headers())
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.get_json()["code"], "API_AUTH_NOT_CONFIGURED")

    def test_preflight_ne_demande_pas_le_jeton_mais_reste_strict(self):
        response = self.client.options("/api/bridge/environment", headers={
            "Origin": GOOD_ORIGIN,
            "Access-Control-Request-Headers": "content-type, x-kjl-studio-token",
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers.get("Access-Control-Allow-Origin"), GOOD_ORIGIN)
        forbidden = self.client.options("/api/bridge/environment", headers={"Origin": "http://localhost.evil.example"})
        self.assertEqual(forbidden.status_code, 403)

        with mock.patch.dict(os.environ, {"KJL_ALLOWED_ORIGINS": ""}, clear=False):
            for default_origin in ("http://localhost:3000", "http://127.0.0.1:3000"):
                opt_3000 = self.client.options("/api/bridge/pipeline", headers={
                    "Origin": default_origin,
                    "Access-Control-Request-Headers": "content-type, x-kjl-studio-token",
                })
                self.assertEqual(opt_3000.status_code, 200)
                self.assertEqual(opt_3000.headers.get("Access-Control-Allow-Origin"), default_origin)

    def test_origines_strictes_et_absence_private_network(self):
        for origin in (
            "https://localhost:5173",
            "http://localhost:8080",
            "http://localhost:5173/path",
            "http://localhost:5173?x=1",
            "http://localhost:5173#frag",
            "http://user:pass@localhost:5173",
        ):
            with self.subTest(origin=origin):
                os.environ["KJL_ALLOWED_ORIGINS"] = origin
                response = self.client.get("/api/bridge/ping", headers={"Origin": origin})
                self.assertEqual(response.status_code, 403)
                self.assertIsNone(response.headers.get("Access-Control-Allow-Origin"))

        os.environ["KJL_ALLOWED_ORIGINS"] = GOOD_ORIGIN
        preflight = self.client.options("/api/bridge/environment", headers={
            "Origin": GOOD_ORIGIN,
            "Access-Control-Request-Headers": "content-type",
        })
        self.assertEqual(preflight.status_code, 200)
        self.assertNotIn("Access-Control-Allow-Private-Network", preflight.headers)

    def test_requete_trop_volumineuse_refusee_en_json(self):
        with mock.patch.object(bd, "MAX_REQUEST_BYTES", 32):
            response = self.client.post(
                "/api/bridge/python/execute",
                data=json.dumps({"code": "result = 1" + " " * 64}),
                headers={**self.auth_headers(), "Content-Type": "application/json"},
            )
        self.assertEqual(response.status_code, 413)
        body = response.get_json()
        self.assertFalse(body["ok"])
        self.assertEqual(body["code"], "PAYLOAD_TOO_LARGE")

    def test_verify_live_borne_aux_ports_bridge_et_identite_attendue(self):
        with mock.patch.object(bd, "verify_live_bridge", return_value={"ok": True}) as verify:
            forbidden = self.client.post(
                "/api/bridge/verify-live",
                json={"port": 6000},
                headers=self.auth_headers(),
            )
            self.assertEqual(forbidden.status_code, 403)
            self.assertEqual(forbidden.get_json()["code"], "BRIDGE_PORT_FORBIDDEN")
            verify.assert_not_called()

            bad_header = self.client.post(
                "/api/bridge/verify-live",
                json={"port": 5280, "authHeader": "Bad Header"},
                headers=self.auth_headers(),
            )
            self.assertEqual(bad_header.status_code, 400)
            verify.assert_not_called()

            ok = self.client.post(
                "/api/bridge/verify-live",
                json={"port": 5280, "appId": "", "bundleName": ""},
                headers=self.auth_headers(),
            )
        self.assertEqual(ok.status_code, 200)
        verify.assert_called_once()
        kwargs = verify.call_args.kwargs
        self.assertEqual(kwargs["expected_app_id"], "")
        self.assertEqual(kwargs["expected_service"], "")

    def test_proxy_refuse_autres_ports_et_routes(self):
        with mock.patch.object(bd.urllib.request, "urlopen") as urlopen:
            other_port = self.client.get("/api/bridge/proxy/health?port=5173", headers=self.auth_headers())
            self.assertEqual(other_port.status_code, 403)
            out_of_span = self.client.get("/api/bridge/proxy/health?port=5296", headers=self.auth_headers())
            self.assertEqual(out_of_span.status_code, 403)
            unknown = self.client.get("/api/bridge/proxy/index.html?port=5280", headers=self.auth_headers())
            self.assertEqual(unknown.status_code, 404)
            urlopen.assert_not_called()

        sess2_health = FakeResponse(json.dumps({
            "ok": True, "simulated": False, "appId": bd.DEFAULT_APP_ID, "service": bd.DEFAULT_BUNDLE_NAME,
        }).encode())
        with mock.patch.object(bd.urllib.request, "urlopen", side_effect=lambda req, timeout=0: self.health_response(req)):
            sess2 = self.client.get("/api/bridge/proxy/health?port=5281", headers=self.auth_headers())
        self.assertEqual(sess2.status_code, 200)

    def test_sessions_discovery_authentifiee_et_multi_versions(self):
        unauth = self.client.get("/api/bridge/sessions", headers={"Origin": GOOD_ORIGIN})
        self.assertEqual(unauth.status_code, 401)

        def fake_urlopen(req, timeout=0):
            url = req.full_url
            if url.startswith("http://127.0.0.1:5280/health"):
                return self.health_response(req, extra={
                    "version": "3.0.0", "target": "R25.1 (2026 / net8.0-windows)", "pid": 1001, "isForeground": False, "lastActivityUtcMs": 1000,
                })
            if url == "http://127.0.0.1:5280/api/v1/documents":
                return FakeResponse(json.dumps({
                    "ok": True, "simulated": False, "activeDocument": "PLAN_2026.dwg",
                    "documents": [{"name": "PLAN_2026.dwg", "path": "C:\\P\\PLAN_2026.dwg", "identity": "ID26", "isActive": True}],
                }).encode())
            if url.startswith("http://127.0.0.1:5281/health"):
                return self.health_response(req, extra={
                    "version": "3.0.0", "target": "R26.0 (2027 / net10.0-windows)", "pid": 2002, "isForeground": True, "lastActivityUtcMs": 2000,
                })
            if url == "http://127.0.0.1:5281/api/v1/documents":
                return FakeResponse(json.dumps({
                    "ok": True, "simulated": False, "activeDocument": "CHANTIER_2027.dwg",
                    "documents": [{"name": "CHANTIER_2027.dwg", "path": "C:\\P\\CHANTIER_2027.dwg", "identity": "ID27", "isActive": True}],
                }).encode())
            if url.startswith("http://127.0.0.1:5282/health"):
                return FakeResponse(json.dumps({
                    "ok": True, "simulated": False, "appId": "autre-plugin", "service": "AutreBridge",
                }).encode())
            raise OSError("connection refused")

        with mock.patch.object(bd.urllib.request, "urlopen", side_effect=fake_urlopen):
            res = self.client.get("/api/bridge/sessions", headers=self.auth_headers())
        self.assertEqual(res.status_code, 200)
        body = res.get_json()
        self.assertTrue(body["ok"])
        self.assertEqual(len(body["sessions"]), 2)
        self.assertEqual(body["sessions"][0]["port"], 5281)
        self.assertEqual(body["sessions"][0]["year"], 2027)
        self.assertEqual(body["sessions"][0]["activeDocument"], "CHANTIER_2027.dwg")
        self.assertEqual(body["sessions"][1]["port"], 5280)
        self.assertEqual(body["sessions"][1]["year"], 2026)
        self.assertEqual(len(body["conflicts"]), 1)
        self.assertEqual(body["conflicts"][0]["port"], 5282)

    def test_proxy_refuse_html_et_mauvaise_identite(self):
        html = FakeResponse(b"<html>secret local</html>", "text/html")
        with mock.patch.object(bd.urllib.request, "urlopen", return_value=html):
            response = self.client.get("/api/bridge/proxy/health?port=5280", headers=self.auth_headers())
        self.assertEqual(response.status_code, 502)
        self.assertNotIn(b"secret local", response.data)

        wrong_identity = FakeResponse(json.dumps({
            "ok": True, "simulated": False, "appId": "autre-app", "service": "AutreService",
        }).encode())
        with mock.patch.object(bd.urllib.request, "urlopen", return_value=wrong_identity):
            response = self.client.get("/api/bridge/proxy/health?port=5280", headers=self.auth_headers())
        self.assertEqual(response.status_code, 502)

    def test_proxy_accepte_un_vrai_health_json(self):
        with mock.patch.object(bd.urllib.request, "urlopen", side_effect=lambda req, timeout=0: self.health_response(req)):
            response = self.client.get("/api/bridge/proxy/health?port=5280", headers=self.auth_headers())
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.get_json()["ok"])

        with mock.patch.object(bd.urllib.request, "urlopen", side_effect=lambda req, timeout=0: self.health_response(req, "kjl-custom", "KJLCustom")):
            custom = self.client.get(
                "/api/bridge/proxy/health?port=5280&expectedAppId=kjl-custom&expectedService=KJLCustom",
                headers=self.auth_headers(),
            )
        self.assertEqual(custom.status_code, 200)

    def test_proxy_ne_transmet_jamais_le_jeton_a_un_imposteur(self):
        seen = []

        def impostor(req, timeout=0):
            seen.append(req)
            # L'imposteur connait appId/service publics mais ne peut pas forger la preuve HMAC.
            return self.health_response(req, with_proof=False)

        with mock.patch.object(bd.urllib.request, "urlopen", side_effect=impostor):
            response = self.client.post(
                "/api/bridge/proxy/api/v1/layers?port=5280",
                json={"action": "state", "layer": "0"},
                headers=self.auth_headers(),
            )
        self.assertEqual(response.status_code, 502)
        self.assertTrue(seen, "la sonde /health doit avoir lieu")
        for req in seen:
            self.assertIn("/health?nonce=", req.full_url, "aucune route metier ne doit etre appelee chez l'imposteur")
            self.assertFalse(self.request_has_token(req), "le jeton ne doit jamais etre transmis a un port non prouve")

        forged = []
        with mock.patch.object(bd.urllib.request, "urlopen", side_effect=lambda req, timeout=0: forged.append(req) or self.health_response(req, proof_override="00" * 32)):
            response2 = self.client.post(
                "/api/bridge/proxy/api/v1/layers?port=5280",
                json={"action": "state", "layer": "0"},
                headers=self.auth_headers(),
            )
        self.assertEqual(response2.status_code, 502)
        for req in forged:
            self.assertIn("/health?nonce=", req.full_url)
            self.assertFalse(self.request_has_token(req))

    def test_sessions_ne_transmet_pas_le_jeton_a_un_imposteur(self):
        seen = []

        def fake_urlopen(req, timeout=0):
            url = req.full_url
            seen.append(req)
            if url.startswith("http://127.0.0.1:5280/health"):
                return self.health_response(req, with_proof=False)  # imposteur : bonne identite, preuve absente
            if url.startswith("http://127.0.0.1:5280/api/v1/documents"):
                raise AssertionError("documents ne doit jamais etre appele chez un imposteur")
            if url.startswith("http://127.0.0.1:5281/health"):
                return self.health_response(req, extra={"pid": 2002, "target": "R26.0 (2027 / net10.0-windows)"})
            if url == "http://127.0.0.1:5281/api/v1/documents":
                return FakeResponse(json.dumps({
                    "ok": True, "simulated": False, "activeDocument": "LEGIT.dwg",
                    "documents": [{"name": "LEGIT.dwg", "path": "C:\\P\\LEGIT.dwg", "identity": "IDL", "isActive": True}],
                }).encode())
            raise OSError("connection refused")

        running = [{"pid": 1001, "name": "acad", "path": r"C:\Program Files\Autodesk\AutoCAD 2026\acad.exe", "title": "AutoCAD 2026"}]
        installed = []
        with mock.patch.object(bd, "_get_running_acad_processes", return_value=running), \
             mock.patch.object(bd, "_get_cached_installed_versions", return_value=installed), \
             mock.patch.object(bd.urllib.request, "urlopen", side_effect=fake_urlopen):
            res = self.client.get("/api/bridge/sessions", headers=self.auth_headers())
        self.assertEqual(res.status_code, 200)
        body = res.get_json()
        by_port = {s["port"]: s for s in body["sessions"]}
        self.assertIn(5280, by_port)
        self.assertTrue(by_port[5280]["authFailed"], "un imposteur doit etre marque authFailed")
        self.assertEqual(by_port[5280]["documents"], [])
        self.assertIn(5281, by_port)
        self.assertFalse(by_port[5281]["authFailed"])
        self.assertEqual(by_port[5281]["activeDocument"], "LEGIT.dwg")
        for req in seen:
            if "/api/v1/documents" in req.full_url:
                self.assertIn(":5281/", req.full_url)
                self.assertNotIn(":5280/", req.full_url)

    def test_python_endpoint_execute_reellement(self):
        response = self.client.post("/api/bridge/python/execute", json={
            "code": "result = sum(e['length'] for e in entities)",
            "entities": [{"length": 2.5}, {"length": 4.5}],
        }, headers=self.auth_headers())
        self.assertEqual(response.status_code, 200)
        payload = response.get_json()
        self.assertTrue(payload["ok"], payload)
        self.assertEqual(payload["result"], 7.0)
        self.assertFalse(payload["simulated"])

    def test_xlsx_endpoint_telecharge_un_vrai_classeur(self):
        response = self.client.post("/api/bridge/export/xlsx", json={
            "filename": "audit.xlsx",
            "sheets": [{"name": "Audit", "rows": [{"Handle": "A1", "Layer": "STRUCTURE"}]}],
        }, headers=self.auth_headers())
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data.startswith(b"PK"))
        self.assertEqual(
            response.headers.get("Content-Type"),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        self.assertIn('filename="audit.xlsx"', response.headers.get("Content-Disposition", ""))
        self.assertEqual(response.headers.get("X-KJL-Rows-Exported"), "1")
        self.assertIn("X-KJL-Rows-Exported", response.headers.get("Access-Control-Expose-Headers", ""))

    def test_excel_read_cell_et_nouvelles_routes_proxy(self):
        read_ok = self.client.post("/api/bridge/excel/read-cell", json={
            "cell": "B2",
            "rows": [{"Handle": "A1", "Layer": "STRUCTURE"}],
        }, headers=self.auth_headers())
        if read_ok.status_code != 503:
            self.assertEqual(read_ok.status_code, 200)
            self.assertEqual(read_ok.get_json()["value"], "STRUCTURE")

        bad_file = self.client.post("/api/bridge/excel/read-cell", json={
            "cell": "B2",
            "filename": "../etc/passwd",
        }, headers=self.auth_headers())
        self.assertIn(bad_file.status_code, (400, 503))

        docs_resp = FakeResponse(json.dumps({"ok": True, "simulated": False, "count": 1, "names": ["A.dwg"]}).encode())
        with mock.patch.object(bd.urllib.request, "urlopen", side_effect=lambda req, timeout=0: self.health_response(req) if "/health?nonce=" in req.full_url else docs_resp):
            proxied = self.client.get("/api/bridge/proxy/api/v1/documents?port=5280", headers=self.auth_headers())
        self.assertEqual(proxied.status_code, 200)
        self.assertEqual(proxied.get_json()["names"], ["A.dwg"])

    def test_pipeline_impose_authentification_du_bridge(self):
        with mock.patch.object(bd, "_run_ps") as run_ps:
            disabled = self.client.post("/api/bridge/pipeline", json={
                "targets": [2026], "requireToken": False, "authToken": TEST_TOKEN,
            }, headers=self.auth_headers())
            self.assertEqual(disabled.status_code, 400)
            short = self.client.post("/api/bridge/pipeline", json={
                "targets": [2026], "requireToken": True, "authToken": "court",
            }, headers=self.auth_headers())
            self.assertEqual(short.status_code, 400)
            run_ps.assert_not_called()

        completed = mock.Mock(returncode=0, stdout="", stderr="")
        with mock.patch.object(bd, "_run_ps", return_value=completed) as run_ps:
            valid = self.client.post("/api/bridge/pipeline", json={
                "targets": [2026],
                "requireToken": True,
                "authToken": TEST_TOKEN,
                "allowedOrigins": [GOOD_ORIGIN],
            }, headers=self.auth_headers())
        self.assertEqual(valid.status_code, 200)
        args = run_ps.call_args.args[0]
        self.assertIn("-RequireToken", args)
        self.assertIn("-AllowedOrigins", args)
        self.assertNotIn("-AuthToken", args)
        self.assertEqual(run_ps.call_args.kwargs.get("extra_env"), {"KJL_BRIDGE_AUTH_TOKEN": TEST_TOKEN})

    def test_sessions_registre_local_et_correlation_sans_bridge(self):
        sessions_dir = Path(self.tmp.name) / "KJLAutomationStudio" / "sessions"
        sessions_dir.mkdir(parents=True, exist_ok=True)
        # Port hors plage par défaut mais enregistré par un vrai PID vivant
        (sessions_dir / "port_5400.json").write_text(json.dumps({
            "port": 5400,
            "pid": os.getpid(),
            "appId": bd.DEFAULT_APP_ID,
            "service": bd.DEFAULT_BUNDLE_NAME,
            "target": "R24.3 (2024 / net48)",
        }), encoding="utf-8")

        def fake_urlopen(req, timeout=0):
            url = req.full_url
            if url.startswith("http://127.0.0.1:5400/health"):
                return self.health_response(req, extra={
                    "version": "3.0.0", "target": "R24.3 (2024 / net48)", "pid": os.getpid(), "isForeground": True, "lastActivityUtcMs": 3000,
                })
            if url == "http://127.0.0.1:5400/api/v1/documents":
                return FakeResponse(json.dumps({
                    "ok": True, "simulated": False, "activeDocument": "LOT_A.dwg",
                    "documents": [{"name": "LOT_A.dwg", "path": "C:\\P\\LOT_A.dwg", "identity": "IDA", "isActive": True}],
                }).encode())
            raise OSError("connection refused")

        running = [
            {"pid": os.getpid(), "name": "acad", "path": r"C:\Program Files\Autodesk\AutoCAD 2024\acad.exe", "title": "Autodesk AutoCAD 2024 - [LOT_A.dwg]"},
            {"pid": 99441, "name": "acad", "path": r"C:\Program Files\Autodesk\AutoCAD 2026\acad.exe", "title": "Autodesk AutoCAD 2026 - [FACADE_SUD.dwg *]"},
        ]
        installed = [
            {"year": 2024, "series": "R24.3", "name": "AutoCAD 2024", "exePath": r"C:\Program Files\Autodesk\AutoCAD 2024\acad.exe", "exeExists": True, "supported": True, "isLt": False, "pluginForThisVersion": True, "runningInstances": 0},
            {"year": 2026, "series": "R25.1", "name": "AutoCAD 2026", "exePath": r"C:\Program Files\Autodesk\AutoCAD 2026\acad.exe", "exeExists": True, "supported": True, "isLt": False, "pluginForThisVersion": False, "runningInstances": 0},
        ]

        with mock.patch.dict(os.environ, {"LOCALAPPDATA": self.tmp.name}, clear=False), \
             mock.patch.object(bd, "_get_running_acad_processes", return_value=running), \
             mock.patch.object(bd, "_get_cached_installed_versions", return_value=installed), \
             mock.patch.object(bd.urllib.request, "urlopen", side_effect=fake_urlopen):
            res = self.client.get("/api/bridge/sessions", headers=self.auth_headers())

        self.assertEqual(res.status_code, 200)
        body = res.get_json()
        self.assertEqual(len(body["sessions"]), 1)
        self.assertEqual(body["sessions"][0]["port"], 5400)
        self.assertEqual(body["sessions"][0]["activeDocument"], "LOT_A.dwg")
        self.assertEqual(len(body["unbridgedProcesses"]), 1)
        self.assertEqual(body["unbridgedProcesses"][0]["pid"], 99441)
        self.assertEqual(body["unbridgedProcesses"][0]["year"], 2026)
        self.assertEqual(body["unbridgedProcesses"][0]["inferredDocument"], "FACADE_SUD.dwg")
        self.assertFalse(body["unbridgedProcesses"][0]["pluginForThisVersion"])

    def test_focus_pid_valide_authentification_et_liste_autocad(self):
        unauth = self.client.post("/api/bridge/sessions/focus-pid", json={"pid": 1234}, headers={"Origin": GOOD_ORIGIN})
        self.assertEqual(unauth.status_code, 401)

        bad_pid = self.client.post("/api/bridge/sessions/focus-pid", json={"pid": -5}, headers=self.auth_headers())
        self.assertEqual(bad_pid.status_code, 400)

        with mock.patch.object(bd, "_get_running_acad_processes", return_value=[{"pid": 5555, "name": "acad", "path": "", "title": "AutoCAD"}]):
            non_cad = self.client.post("/api/bridge/sessions/focus-pid", json={"pid": 9999}, headers=self.auth_headers())
            self.assertEqual(non_cad.status_code, 404)

    def test_inventaire_conserve_le_cache_si_le_scan_echoue(self):
        original_cache = dict(bd._INSTALL_CACHE)
        fake_inst = {
            "year": 2026, "series": "R25.1", "name": "AutoCAD 2026",
            "exePath": r"C:\Program Files\Autodesk\AutoCAD 2026\acad.exe", "exeExists": True,
            "supported": True, "isLt": False, "pluginForThisVersion": False,
            "reason": None, "runningInstances": 0,
        }
        try:
            bd._INSTALL_CACHE.clear()
            bd._INSTALL_CACHE.update({"ts": 0.0, "bundle": "", "rows": []})
            with mock.patch.object(bd.os, "name", "nt"), \
                 mock.patch.object(bd, "scan_autocad", return_value={"ok": True, "installations": [
                     {"year": 2026, "series": "R25.1", "name": "AutoCAD 2026", "exePath": fake_inst["exePath"],
                      "exeExists": True, "supported": True, "isLt": False, "pluginForThisVersion": False,
                      "reason": None},
                 ]}) as scan_mock:
                rows = bd._get_cached_installed_versions("KJLAutomationStudioBridge", force=True)
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["year"], 2026)
            self.assertFalse(scan_mock.call_args.kwargs.get("include_runtime", True))

            with mock.patch.object(bd.os, "name", "nt"), \
                 mock.patch.object(bd, "scan_autocad", side_effect=RuntimeError("scan en échec")):
                rows_after = bd._get_cached_installed_versions("KJLAutomationStudioBridge", force=True)
            self.assertEqual(rows_after, rows)
            with mock.patch.object(bd.os, "name", "nt"), \
                 mock.patch.object(bd, "scan_autocad", return_value={"ok": False, "installations": []}):
                rows_failed = bd._get_cached_installed_versions("KJLAutomationStudioBridge", force=True)
            self.assertEqual(rows_failed, rows)
        finally:
            bd._INSTALL_CACHE.clear()
            bd._INSTALL_CACHE.update(original_cache)

    def test_launch_autocad_valide_auth_inventaire_et_dwg(self):
        unauth = self.client.post("/api/bridge/sessions/launch", json={"year": 2026}, headers={"Origin": GOOD_ORIGIN})
        self.assertEqual(unauth.status_code, 401)

        bad_dwg_flag = self.client.post("/api/bridge/sessions/launch", json={"year": 2026, "dwgPath": "-switch.dwg"}, headers=self.auth_headers())
        self.assertEqual(bad_dwg_flag.status_code, 400)

        bad_ext = self.client.post("/api/bridge/sessions/launch", json={"year": 2026, "dwgPath": "C:\\tmp\\evil.exe"}, headers=self.auth_headers())
        self.assertEqual(bad_ext.status_code, 400)

        fake_exe = Path(self.tmp.name) / "acad.exe"
        fake_exe.write_bytes(b"MZ")
        installed = [
            {"year": 2026, "series": "R25.1", "name": "AutoCAD 2026", "exePath": str(fake_exe), "exeExists": True, "supported": True, "isLt": False, "pluginForThisVersion": True, "runningInstances": 0},
        ]

        with mock.patch.object(bd, "_get_cached_installed_versions", return_value=installed):
            unknown = self.client.post("/api/bridge/sessions/launch", json={"exePath": r"C:\Windows\System32\cmd.exe"}, headers=self.auth_headers())
            self.assertEqual(unknown.status_code, 404)

        fake_proc = mock.Mock()
        fake_proc.pid = 42424
        with mock.patch.object(bd, "_get_cached_installed_versions", return_value=installed), \
             mock.patch.object(bd.os, "name", "nt"), \
             mock.patch.object(bd.subprocess, "Popen", return_value=fake_proc) as popen_mock:
            ok_res = self.client.post("/api/bridge/sessions/launch", json={"exePath": str(fake_exe)}, headers=self.auth_headers())
        self.assertEqual(ok_res.status_code, 200)
        body = ok_res.get_json()
        self.assertTrue(body["ok"])
        self.assertEqual(body["pid"], 42424)
        self.assertEqual(body["year"], 2026)
        popen_mock.assert_called_once()


if __name__ == "__main__":
    unittest.main()
