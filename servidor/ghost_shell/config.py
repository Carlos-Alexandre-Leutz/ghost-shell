"""Caminhos, constantes e configuração persistente."""
import json
import os
import secrets
import sys
from pathlib import Path

PORTA_PADRAO = 47831
# ID fixo da extensão (derivado da chave pública no manifest.json da extensão).
EXTENSAO_ID = "bhffhclhpljfmanjnfgbdkgalfajaccd"
# Origem do site no GitHub Pages (o instalador pode sobrescrever em config.json).
PAGES_ORIGEM_PADRAO = "https://carlos-alexandre-leutz.github.io"

_ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def pasta_base() -> Path:
    env = os.environ.get("GHOSTSHELL_HOME")
    if env:
        return Path(env)
    if sys.platform == "win32":
        return Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "GhostShell"
    return Path.home() / ".ghost-shell"


class Caminhos:
    def __init__(self, base: Path | None = None):
        self.base = Path(base) if base else pasta_base()
        self.modulos = self.base / "modulos"
        self.dados = self.base / "dados"
        self.historico = self.base / "historico"
        self.config = self.base / "config.json"
        self.banco = self.dados / "ghost.db"
        self.aprovacoes = self.dados / "aprovacoes.json"  # fora da pasta de módulos de propósito
        self.log = self.dados / "ghost.log"

    def criar(self):
        for p in (self.base, self.modulos, self.dados, self.historico):
            p.mkdir(parents=True, exist_ok=True)


def gerar_codigo() -> str:
    partes = ["".join(secrets.choice(_ALFABETO) for _ in range(4)) for _ in range(3)]
    return "-".join(partes)


def normalizar_codigo(c: str) -> str:
    return "".join(ch for ch in (c or "").upper() if ch.isalnum())


def carregar_config(caminhos: Caminhos) -> dict:
    caminhos.criar()
    cfg = {}
    if caminhos.config.exists():
        try:
            cfg = json.loads(caminhos.config.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            cfg = {}
    mudou = False
    padrao = {
        "codigo": None,
        "porta": PORTA_PADRAO,
        "pages_origem": PAGES_ORIGEM_PADRAO,
        "extensao_id": EXTENSAO_ID,
    }
    for k, v in padrao.items():
        if cfg.get(k) in (None, ""):
            cfg[k] = v if k != "codigo" else gerar_codigo()
            mudou = True
    if mudou:
        salvar_config(caminhos, cfg)
    return cfg


def salvar_config(caminhos: Caminhos, cfg: dict):
    tmp = caminhos.config.with_suffix(".tmp")
    tmp.write_text(json.dumps(cfg, indent=2), encoding="utf-8")
    os.replace(tmp, caminhos.config)
