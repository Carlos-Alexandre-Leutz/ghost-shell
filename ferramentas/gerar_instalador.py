"""Gera docs/baixar/ a partir de instalador/instalar.ps1.
O .cmd é um 'duplo clique' que roda o PowerShell sem mexer na política de execução do Windows."""
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CABECALHO = (
    "@echo off\r\n"
    "chcp 65001 >nul\r\n"
    "powershell -NoProfile -ExecutionPolicy Bypass -Command \"$t=[IO.File]::ReadAllText('%~f0',[Text.Encoding]::UTF8); "
    "$i=$t.IndexOf('#'+'<PS>'); & ([scriptblock]::Create($t.Substring($i+6)))\"\r\n"
    "echo.\r\n"
    "pause\r\n"
    "exit /b\r\n"
    "#<PS>\r\n"
)


def gerar():
    ps = (RAIZ / "instalador" / "instalar.ps1").read_text(encoding="utf-8").replace("\r\n", "\n").replace("\n", "\r\n")
    return ps, CABECALHO + ps


def main():
    ps, cmd = gerar()
    destino = RAIZ / "docs" / "baixar"
    destino.mkdir(parents=True, exist_ok=True)
    # BOM: o PowerShell 5.1 só lê acentos corretamente com BOM
    (destino / "instalar.ps1").write_bytes(b"\xef\xbb\xbf" + ps.encode("utf-8"))
    (destino / "Instalar-GhostShell.cmd").write_bytes(cmd.encode("utf-8"))
    print("gerado em", destino)


if __name__ == "__main__":
    sys.exit(main())
