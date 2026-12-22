"""Histórico da pasta de módulos por cópias; base do botão 'desfazer'."""
import json
import os
import shutil
import time

MAX_VERSOES = 50


class Versoes:
    def __init__(self, modulos, historico):
        self.modulos = modulos
        self.historico = historico

    def _lista(self):
        return sorted(p for p in self.historico.iterdir() if p.is_dir()) if self.historico.exists() else []

    def salvar(self, resumo: str) -> str:
        self.historico.mkdir(parents=True, exist_ok=True)
        nome = time.strftime("%Y%m%d-%H%M%S") + f"-{len(self._lista()):04d}"
        destino = self.historico / nome
        shutil.copytree(self.modulos, destino / "modulos") if self.modulos.exists() else (destino / "modulos").mkdir(parents=True)
        (destino / "meta.json").write_text(json.dumps({"resumo": resumo, "quando": time.strftime("%Y-%m-%d %H:%M:%S")}, ensure_ascii=False), encoding="utf-8")
        for antigo in self._lista()[:-MAX_VERSOES]:
            shutil.rmtree(antigo, ignore_errors=True)
        return nome

    def listar(self):
        out = []
        for p in reversed(self._lista()):
            try:
                meta = json.loads((p / "meta.json").read_text(encoding="utf-8"))
            except (OSError, ValueError):
                meta = {}
            out.append({"id": p.name, **meta})
        return out

    def desfazer(self):
        """Restaura o estado salvo mais recente (o de antes da última alteração) e o consome."""
        lista = self._lista()
        if not lista:
            return None
        ultimo = lista[-1]
        meta = {}
        try:
            meta = json.loads((ultimo / "meta.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass
        tmp = self.modulos.with_name(self.modulos.name + ".antes")
        shutil.rmtree(tmp, ignore_errors=True)
        if self.modulos.exists():
            os.replace(self.modulos, tmp)
        try:
            shutil.copytree(ultimo / "modulos", self.modulos)
        except Exception:
            shutil.rmtree(self.modulos, ignore_errors=True)
            if tmp.exists():
                os.replace(tmp, self.modulos)
            raise
        shutil.rmtree(tmp, ignore_errors=True)
        shutil.rmtree(ultimo, ignore_errors=True)
        return meta
