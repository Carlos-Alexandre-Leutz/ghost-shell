"""Exporta coleções para .xlsx."""
import io
import re

from openpyxl import Workbook
from openpyxl.styles import Font

_PERIGOSOS = ("=", "+", "-", "@", "\t", "\r")


def _seguro(v):
    """Evita que texto capturado vire fórmula no Excel."""
    if isinstance(v, str) and v.startswith(_PERIGOSOS):
        return "'" + v
    return v


def _nome_aba(nome, usados):
    base = re.sub(r"[\[\]\*\?/\\:]", "_", nome)[:31] or "dados"
    n, i = base, 2
    while n in usados:
        n = f"{base[:28]}_{i}"
        i += 1
    usados.add(n)
    return n


def gerar_xlsx(colecoes: list[dict]) -> bytes:
    """colecoes: [{nome, campos:[...], linhas:[dict], fonte, ultima_atualizacao}]"""
    wb = Workbook()
    wb.remove(wb.active)
    usados = set()
    for c in colecoes:
        ws = wb.create_sheet(_nome_aba(c["nome"], usados))
        cab = list(c["campos"]) + ["atualizado_em"]
        ws.append(cab)
        for cel in ws[1]:
            cel.font = Font(bold=True)
        for l in c["linhas"]:
            ws.append([_seguro(l.get(k)) for k in c["campos"]] + [l.get("_atualizado")])
        ws.freeze_panes = "A2"
    info = wb.create_sheet(_nome_aba("Origem", usados))
    info.append(["Coleção", "Fonte", "Última atualização", "Registros"])
    for c in colecoes:
        info.append([c["nome"], c.get("fonte") or "", c.get("ultima_atualizacao") or "", len(c["linhas"])])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
