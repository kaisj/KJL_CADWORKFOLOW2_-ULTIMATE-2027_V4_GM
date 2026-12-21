"""Exports documentaires réels, en mémoire et sans chemin de fichier utilisateur."""
from __future__ import annotations

import io
import json
import re
from datetime import date, datetime, time
from pathlib import Path

MAX_SHEETS = 20
MAX_ROWS = 20_000
MAX_COLUMNS = 100
MAX_TOTAL_CELLS = 250_000
MAX_CELL_CHARS = 32_767


def _safe_filename(value: str) -> str:
    name = value.strip() if isinstance(value, str) else ""
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,80}", name):
        raise ValueError("Nom de fichier invalide.")
    return name if name.lower().endswith(".xlsx") else f"{name}.xlsx"


def _cell_value(value):
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, (dict, list, tuple)):
        value = json.dumps(value, ensure_ascii=False)
    elif not isinstance(value, str):
        value = str(value)
    value = value[:MAX_CELL_CHARS]
    # Empêche l'injection de formules à l'ouverture du classeur dans Excel.
    if value.startswith(("=", "+", "-", "@", "\t", "\r")):
        value = "'" + value
    return value


def build_xlsx(sheets: list[dict], filename: str) -> tuple[bytes, str, int]:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    header_fill = PatternFill("solid", fgColor="1F4E78")
    header_align = Alignment(horizontal="center", vertical="center", wrap_text=True)
    body_align = Alignment(vertical="top", wrap_text=False)
    status_styles = {
        "Critique": ("C00000", True),
        "Majeure": ("C65911", True),
        "Mineure": ("BF8F00", False),
        "Info": ("2F5597", False),
        "Corrigée": ("2E7D32", True),
        "CORRIGÉ": ("2E7D32", True),
        "Conforme": ("2E7D32", True),
        "Ignorée": ("7F6000", False),
        "Manuelle": ("7F6000", False),
        "Échec": ("C00000", True),
    }

    safe_name = _safe_filename(filename)
    if not isinstance(sheets, list) or not 1 <= len(sheets) <= MAX_SHEETS:
        raise ValueError(f"Le classeur doit contenir 1 à {MAX_SHEETS} feuilles.")
    total_rows = sum(len(sheet.get("rows", [])) if isinstance(sheet, dict) else 0 for sheet in sheets)
    if total_rows > MAX_ROWS:
        raise ValueError(f"Trop de lignes ({total_rows} > {MAX_ROWS}).")

    workbook = Workbook()
    workbook.remove(workbook.active)
    used_names: set[str] = set()
    total_cells = 0
    for index, sheet in enumerate(sheets):
        if not isinstance(sheet, dict) or not isinstance(sheet.get("rows"), list):
            raise ValueError("Format de feuille invalide.")
        rows = sheet["rows"]
        if not all(isinstance(row, dict) for row in rows):
            raise ValueError("Chaque ligne doit être un objet clé/valeur.")
        if not all(isinstance(key, str) for row in rows for key in row):
            raise ValueError("Les clés de colonnes doivent être des chaînes.")
        raw_name = str(sheet.get("name") or f"Feuille {index + 1}")
        clean_name = re.sub(r"[\[\]:*?/\\]", "_", raw_name).strip()[:31] or f"Feuille {index + 1}"
        base = clean_name
        suffix = 2
        while clean_name.lower() in used_names:
            clean_name = f"{base[:27]}_{suffix}"
            suffix += 1
        used_names.add(clean_name.lower())
        ws = workbook.create_sheet(clean_name)

        columns: list[str] = []
        for row in rows:
            for key in row:
                label = str(key)
                if label not in columns:
                    columns.append(label)
        if len(columns) > MAX_COLUMNS:
            raise ValueError(f"Trop de colonnes dans {clean_name} ({len(columns)} > {MAX_COLUMNS}).")
        total_cells += len(rows) * len(columns)
        if total_cells > MAX_TOTAL_CELLS:
            raise ValueError(f"Trop de cellules dans le classeur ({total_cells} > {MAX_TOTAL_CELLS}).")
        widths = [max(12, min(48, len(label) + 4)) for label in columns]
        for col_index, label in enumerate(columns, 1):
            header_value = _cell_value(label)
            cell = ws.cell(row=1, column=col_index, value=header_value)
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = header_fill
            cell.alignment = header_align
        if columns:
            ws.row_dimensions[1].height = 24
        for row_index, row in enumerate(rows, 2):
            for col_index, label in enumerate(columns, 1):
                value = _cell_value(row.get(label))
                cell = ws.cell(row=row_index, column=col_index, value=value)
                cell.alignment = body_align
                if isinstance(value, str):
                    style = status_styles.get(value.strip())
                    if style:
                        cell.font = Font(color=style[0], bold=style[1])
                    sample = value.splitlines()[0] if value else ""
                    widths[col_index - 1] = min(48, max(widths[col_index - 1], min(60, len(sample)) + 2))
        if columns:
            ws.freeze_panes = "A2"
            ws.auto_filter.ref = f"A1:{get_column_letter(len(columns))}{max(1, len(rows) + 1)}"
            for col_index, width in enumerate(widths, 1):
                ws.column_dimensions[get_column_letter(col_index)].width = width

    output = io.BytesIO()
    workbook.save(output)
    return output.getvalue(), safe_name, total_rows


def _serialize_cell_value(value):
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    return str(value)


def read_xlsx_cell(
    cell_ref: str,
    *,
    rows=None,
    sheets=None,
    sheet_name: str = "",
    filename: str = "",
    base_dir: Path | None = None,
) -> dict:
    from openpyxl import load_workbook
    from openpyxl.utils.cell import coordinate_to_tuple

    ref = (cell_ref or "").strip().upper() if isinstance(cell_ref, str) else ""
    if not re.fullmatch(r"[A-Z]{1,3}[1-9][0-9]{0,5}", ref):
        raise ValueError("Référence de cellule invalide (attendu ex. B4).")
    try:
        _, col_idx = coordinate_to_tuple(ref)
        if col_idx > 16_384:
            raise ValueError("Colonne Excel hors limites.")
    except Exception as exc:  # noqa: BLE001
        raise ValueError("Référence de cellule invalide.") from exc

    clean_file = filename.strip() if isinstance(filename, str) else ""
    if clean_file:
        if any(sep in clean_file for sep in ("/", "\\", ":", "\x00")) or ".." in clean_file:
            raise ValueError("Nom de fichier Excel invalide (traversée interdite).")
        safe_name = _safe_filename(clean_file)
        if base_dir is None:
            raise ValueError("Répertoire exports non configuré.")
        root = base_dir.resolve()
        target = (root / safe_name).resolve()
        if not target.is_relative_to(root):
            raise ValueError("Chemin Excel hors du répertoire exports autorisé.")
        if not target.is_file():
            raise FileNotFoundError(f"Classeur introuvable dans exports/ : {safe_name}")
        wb = load_workbook(target, data_only=True, read_only=True)
    elif sheets is not None or rows is not None:
        effective_sheets = (
            sheets
            if isinstance(sheets, list) and len(sheets) > 0
            else [{"name": sheet_name.strip() or "Inventaire", "rows": rows if isinstance(rows, list) else []}]
        )
        content, _, _ = build_xlsx(effective_sheets, "kjl_read.xlsx")
        wb = load_workbook(io.BytesIO(content), data_only=True, read_only=True)
    else:
        raise ValueError("Spécifiez un fichier .xlsx dans exports/ ou des lignes à évaluer.")

    try:
        clean_sheet = sheet_name.strip() if isinstance(sheet_name, str) else ""
        if clean_sheet:
            if clean_sheet not in wb.sheetnames:
                raise ValueError(f"Feuille introuvable : {clean_sheet}")
            ws = wb[clean_sheet]
        else:
            ws = wb.active
        val = _serialize_cell_value(ws[ref].value)
        title = ws.title
    finally:
        wb.close()

    return {
        "ok": True,
        "simulated": False,
        "cell": ref,
        "sheet": title,
        "value": val,
    }
