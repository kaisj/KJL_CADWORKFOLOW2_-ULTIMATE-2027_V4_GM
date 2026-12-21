"""Tests du vrai worker Python et de la génération XLSX OpenPyXL."""
from __future__ import annotations

import io
import sys
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "backend"))

from python_runner import run_python_script  # noqa: E402

import tempfile

try:
    from openpyxl import load_workbook
    from document_exporters import build_xlsx, read_xlsx_cell
except ImportError:
    load_workbook = None
    build_xlsx = None
    read_xlsx_cell = None


ENTITIES = [
    {"handle": "A1", "layer": "STRUCTURE", "length": 10.0, "x": 0.0, "y": 2.0},
    {"handle": "B2", "layer": "ARCHI", "length": 5.0, "x": 4.0, "y": 6.0},
]


class TestRealPythonWorker(unittest.TestCase):
    def test_filtre_reel_et_stdout(self):
        report = run_python_script(
            "result = [e for e in entities if e['layer'] == 'STRUCTURE']\n"
            "print(f\"Sélection : {len(result)}\")",
            ENTITIES,
        )
        self.assertTrue(report["ok"], report)
        self.assertEqual(len(report["result"]), 1)
        self.assertEqual(report["result"][0]["handle"], "A1")
        self.assertIn("Sélection : 1", report["stdout"])
        self.assertFalse(report["simulated"])

    def test_calculs_et_import_autorise(self):
        total = run_python_script("result = sum(e['length'] for e in entities)", ENTITIES)
        self.assertTrue(total["ok"], total)
        self.assertEqual(total["result"], 15.0)
        sqrt = run_python_script(
            "import math, json, statistics\n"
            "from collections import Counter\n"
            "c = Counter(e['layer'] for e in entities)\n"
            "result = {'sqrt': math.sqrt(81), 'mean': statistics.mean([e['length'] for e in entities]), 'count': json.loads(json.dumps(dict(c)))}",
            ENTITIES,
        )
        self.assertTrue(sqrt["ok"], sqrt)
        self.assertEqual(sqrt["result"]["sqrt"], 9.0)
        self.assertEqual(sqrt["result"]["mean"], 7.5)
        self.assertEqual(sqrt["result"]["count"], {"STRUCTURE": 1, "ARCHI": 1})

    def test_code_dangereux_refuse(self):
        samples = [
            "import os\nresult = os.getcwd()",
            "from pathlib import Path\nresult = str(Path('.'))",
            "result = open('secret.txt').read()",
            "result = entities[0].__class__",
            "result = getattr(entities[0], 'layer')",
            "import subprocess\nresult = subprocess.run(['id'])",
            "import json\nresult = json.codecs.open('/etc/hostname').read()",
            "import collections\nresult = list(collections._sys.modules.keys())",
            "from json import codecs\nresult = 1",
            "from collections import _sys\nresult = 1",
            "import collections.abc\nresult = 1",
            "from math import *\nresult = pi",
            "import math\nresult = math.__loader__",
            "import json\njson.dumps = lambda x: x\nresult = 1",
        ]
        for code in samples:
            with self.subTest(code=code):
                report = run_python_script(code, ENTITIES)
                self.assertFalse(report["ok"])
                self.assertIn(report["error"]["code"], {"SECURITY_VIOLATION", "SCRIPT_ERROR"})

    def test_evasions_ast_par_identifiants_refusees(self):
        samples = [
            "match entities[0]:\n    case int(__class__=c):\n        result = c",
            "match entities[0]:\n    case {**__rest}:\n        result = 1",
            "def f(getattr):\n    return getattr\nresult = f(1)",
            "def _f():\n    return 1\nresult = 1",
            "result = (lambda _x: 0)(1)",
            "try:\n    result = 1 / 0\nexcept ZeroDivisionError as _e:\n    result = 0",
            "result = len(entities, __class__=1)",
            "from math import sqrt as _s\nresult = 1",
            "match entities[0]:\n    case [x, *_rest]:\n        result = x",
        ]
        for code in samples:
            with self.subTest(code=code):
                report = run_python_script(code, ENTITIES)
                self.assertFalse(report["ok"], f"code accepte a tort : {code!r}")
                self.assertEqual(report["error"]["code"], "SECURITY_VIOLATION")

    def test_match_case_legitime_accepte(self):
        report = run_python_script(
            "match len(entities):\n"
            "    case 2:\n        result = 'deux'\n"
            "    case other:\n        result = f'{other}'\n",
            ENTITIES,
        )
        self.assertTrue(report["ok"], report)
        self.assertEqual(report["result"], "deux")

    def test_sortie_non_json_refusee(self):
        report = run_python_script("result = {1, 2, 3}", [])
        self.assertFalse(report["ok"])
        self.assertEqual(report["error"]["code"], "INVALID_RESULT")

    def test_unicode_accents_et_emoji_preserves(self):
        report = run_python_script(
            "result = {'texte': 'Été — métré 🏗️', 'n': len('🏗️')}\n"
            "print('Résultat : Été 🏗️')",
            ENTITIES,
        )
        self.assertTrue(report["ok"], report)
        self.assertEqual(report["result"]["texte"], "Été — métré 🏗️")
        self.assertEqual(report["result"]["n"], 2)
        self.assertIn("Résultat : Été 🏗️", report["stdout"])

    def test_sortie_stdout_bornee(self):
        report = run_python_script("print('a' * 1000001)", [])
        self.assertFalse(report["ok"])
        self.assertEqual(report["error"]["code"], "SECURITY_VIOLATION")

    def test_boucle_infinie_interrompue(self):
        report = run_python_script("while True:\n    pass", [], timeout=1)
        self.assertFalse(report["ok"])
        self.assertEqual(report["error"]["code"], "TIMEOUT")


@unittest.skipIf(build_xlsx is None, "OpenPyXL non installé")
class TestRealXlsxExport(unittest.TestCase):
    def test_classeur_reel_lisible_et_formules_neutralisees(self):
        content, filename, count = build_xlsx([
            {"name": "Inventaire", "rows": [
                {"Handle": "A1", "Layer": "STRUCTURE", "Length": 10},
                {"Handle": "=HYPERLINK(\"https://evil.example\")", "Layer": "+ARCHI", "Length": -5},
            ]},
            {"name": "Métré", "rows": [{"Layer": "STRUCTURE", "Count": 1}]},
        ], "rapport.xlsx")
        self.assertEqual(filename, "rapport.xlsx")
        self.assertEqual(count, 3)
        self.assertTrue(content.startswith(b"PK"))
        workbook = load_workbook(io.BytesIO(content), data_only=False)
        self.assertEqual(workbook.sheetnames, ["Inventaire", "Métré"])
        sheet = workbook["Inventaire"]
        self.assertEqual(sheet["A2"].value, "A1")
        self.assertEqual(sheet["C2"].value, 10)
        self.assertTrue(str(sheet["A3"].value).startswith("'="))
        self.assertTrue(str(sheet["B3"].value).startswith("'+"))
        self.assertEqual(sheet["C3"].value, -5)

    def test_entrees_invalides_refusees(self):
        with self.assertRaises(ValueError):
            build_xlsx([], "rapport.xlsx")
        with self.assertRaises(ValueError):
            build_xlsx([{"name": "X", "rows": []}], "../../rapport.xlsx")
        import document_exporters as de
        with mock.patch.object(de, "MAX_TOTAL_CELLS", 1):
            with self.assertRaises(ValueError):
                build_xlsx([{"name": "Cap", "rows": [{"A": 1, "B": 2}]}], "cap.xlsx")

    def test_entetes_neutralises_contre_injection_formules(self):
        header = '=HYPERLINK("https://evil.example")'
        content, _, _ = build_xlsx([
            {"name": "Entetes", "rows": [{header: "valeur", "Layer": "STRUCTURE"}]},
        ], "entetes.xlsx")
        workbook = load_workbook(io.BytesIO(content), data_only=False)
        cell = workbook["Entetes"]["A1"]
        self.assertEqual(cell.data_type, "s")
        self.assertTrue(str(cell.value).startswith("'="))
        self.assertTrue(cell.font.bold)
        workbook.close()

    def test_mise_en_forme_enrichie_rapport_qa(self):
        content, _, total = build_xlsx([
            {"name": "Anomalies", "rows": [
                {"Règle": "BR-01", "Sévérité": "Critique", "Statut": "Corrigée", "Description": "Texte trop petit"},
                {"Règle": "QA-01", "Sévérité": "Majeure", "Statut": "Manuelle", "Description": "Entité sur DEFPOINTS"},
            ]},
        ], "qa_enrichi.xlsx")
        self.assertEqual(total, 2)
        workbook = load_workbook(io.BytesIO(content), data_only=False)
        sheet = workbook["Anomalies"]
        header = sheet["A1"]
        self.assertTrue(header.font.bold)
        self.assertTrue(str(header.font.color.rgb).endswith("FFFFFF"))
        self.assertEqual(header.alignment.horizontal, "center")
        self.assertEqual(sheet.row_dimensions[1].height, 24)
        self.assertEqual(sheet.freeze_panes, "A2")
        self.assertEqual(sheet.auto_filter.ref, "A1:D3")
        critical = sheet["B2"]
        self.assertTrue(critical.font.bold)
        self.assertTrue(str(critical.font.color.rgb).endswith("C00000"))
        fixed = sheet["C2"]
        self.assertTrue(str(fixed.font.color.rgb).endswith("2E7D32"))
        manual = sheet["C3"]
        self.assertTrue(str(manual.font.color.rgb).endswith("7F6000"))
        self.assertFalse(manual.font.bold)
        self.assertGreaterEqual(sheet.column_dimensions["D"].width, 18)
        workbook.close()

    def test_lecture_cellule_openpyxl_et_confinement(self):
        rows = [{"Handle": "A1", "Layer": "STRUCTURE", "Length": 10}]
        res = read_xlsx_cell("B2", rows=rows)
        self.assertTrue(res["ok"])
        self.assertFalse(res["simulated"])
        self.assertEqual(res["cell"], "B2")
        self.assertEqual(res["value"], "STRUCTURE")

        with tempfile.TemporaryDirectory() as tmpdir:
            base = Path(tmpdir)
            xlsx_bytes, name, _ = build_xlsx([{"name": "Metre", "rows": rows}], "test_ok.xlsx")
            (base / name).write_bytes(xlsx_bytes)
            from_file = read_xlsx_cell("C2", filename="test_ok.xlsx", sheet_name="Metre", base_dir=base)
            self.assertEqual(from_file["value"], 10)
            self.assertEqual(from_file["sheet"], "Metre")
            with self.assertRaises(ValueError):
                read_xlsx_cell("C2", filename="../secret.xlsx", base_dir=base)
            with self.assertRaises(ValueError):
                read_xlsx_cell("INVALID!", rows=rows)


if __name__ == "__main__":
    unittest.main()
