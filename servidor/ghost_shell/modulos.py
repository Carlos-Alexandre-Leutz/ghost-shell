"""Carregador de módulos. Um módulo quebrado vira um aviso; os outros seguem."""
import hashlib
import importlib.util
import json
import threading
import traceback
from dataclasses import dataclass, field
from pathlib import Path

from . import validacao


def sha(texto: str) -> str:
    return hashlib.sha256(texto.encode("utf-8")).hexdigest()


@dataclass
class Modulo:
    id: str
    manifest: dict | None = None
    tela: dict | None = None
    erro: str | None = None
    tem_python: bool = False
    python_aprovado: bool = False
    python_erro: str | None = None
    py: object = None
    fontes: list = field(default_factory=list)

    def resumo(self):
        return {
            "id": self.id,
            "nome": (self.manifest or {}).get("nome", self.id),
            "descricao": (self.manifest or {}).get("descricao", ""),
            "erro": self.erro,
            "tem_python": self.tem_python,
            "python_aprovado": self.python_aprovado,
            "python_erro": self.python_erro,
            "tela": self.tela,
            "fontes": self.fontes,
        }


class Aprovacoes:
    """Hashes de modulo.py que o usuário aprovou. Guardado FORA da pasta de módulos."""

    def __init__(self, caminho: Path):
        self.caminho = caminho
        self._lock = threading.Lock()

    def _ler(self):
        try:
            return set(json.loads(self.caminho.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            return set()

    def aprovado(self, h):
        return h in self._ler()

    def aprovar(self, h):
        with self._lock:
            s = self._ler()
            s.add(h)
            self.caminho.write_text(json.dumps(sorted(s)), encoding="utf-8")


class Carregador:
    def __init__(self, pasta: Path, aprovacoes: Aprovacoes):
        self.pasta = pasta
        self.aprovacoes = aprovacoes
        self.modulos: dict[str, Modulo] = {}

    def recarregar(self):
        novos = {}
        if self.pasta.exists():
            for d in sorted(self.pasta.iterdir()):
                if d.is_dir() and not d.is_symlink() and validacao.ID_RE.match(d.name):
                    novos[d.name] = self._carregar(d)
        self.modulos = novos
        return novos

    def _carregar(self, d: Path) -> Modulo:
        m = Modulo(id=d.name)
        try:
            txt = (d / "manifest.json").read_text(encoding="utf-8")
            m.manifest = json.loads(txt)
            validacao.validar_manifest(m.manifest, d.name)
            m.fontes = m.manifest.get("fontes", [])
            tp = d / "tela.json"
            if tp.exists():
                m.tela = json.loads(tp.read_text(encoding="utf-8"))
                validacao.validar_tela(m.tela, m.manifest)
        except FileNotFoundError:
            m.erro = "manifest.json não encontrado"
            m.fontes = []
            return m
        except Exception as e:  # noqa: BLE001 — qualquer defeito do módulo fica isolado nele
            m.erro = f"{type(e).__name__}: {e}"
            m.fontes = []
            m.tela = None
            return m
        pyp = d / "modulo.py"
        if m.manifest.get("python") and pyp.exists():
            m.tem_python = True
            codigo = pyp.read_text(encoding="utf-8")
            if self.aprovacoes.aprovado(sha(codigo)):
                m.python_aprovado = True
                try:
                    spec = importlib.util.spec_from_file_location(f"ghostshell_mod_{d.name}", pyp)
                    mod = importlib.util.module_from_spec(spec)
                    spec.loader.exec_module(mod)
                    m.py = mod
                except Exception:  # noqa: BLE001
                    m.python_erro = traceback.format_exc(limit=3)
        return m

    def fonte_da_colecao(self, colecao):
        for m in self.modulos.values():
            if m.erro:
                continue
            for f in m.fontes:
                if f["colecao"] == colecao:
                    return m, f
        return None, None

    def transformar(self, m: Modulo, colecao, registros):
        """Hook opcional do modulo.py aprovado; falha nele não derruba a captura."""
        fn = getattr(m.py, "transformar", None) if m.py else None
        if not callable(fn):
            return registros
        try:
            r = fn(colecao, [dict(x) for x in registros])
            if isinstance(r, list) and all(isinstance(x, dict) for x in r):
                return r
            m.python_erro = "transformar() deve devolver uma lista de dicionários"
        except Exception:  # noqa: BLE001
            m.python_erro = traceback.format_exc(limit=3)
        return registros
