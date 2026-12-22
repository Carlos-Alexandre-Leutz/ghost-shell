"""Pareamento, origens permitidas e validação do cabeçalho Host."""
import hmac
import threading
import time

from .config import normalizar_codigo

CABECALHO_CODIGO = "X-Ghost-Codigo"


def origens_permitidas(cfg: dict) -> set:
    porta = cfg["porta"]
    o = {
        f"http://127.0.0.1:{porta}",
        f"http://localhost:{porta}",
        f"chrome-extension://{cfg['extensao_id']}",
    }
    if cfg.get("pages_origem"):
        o.add(cfg["pages_origem"].rstrip("/"))
    return o


def origem_ok(origem: str | None, cfg: dict) -> bool:
    """Sem Origin = requisição não-CORS (ex.: o painel abrindo a si mesmo); o código segue obrigatório."""
    if origem is None:
        return True
    return origem.rstrip("/") in origens_permitidas(cfg)


def host_ok(host: str | None, cfg: dict) -> bool:
    """Bloqueia DNS rebinding: só aceita 127.0.0.1 ou localhost na porta certa."""
    if not host:
        return False
    return host.lower() in (f"127.0.0.1:{cfg['porta']}", f"localhost:{cfg['porta']}")


class Pareamento:
    """Compara o código em tempo constante e atrasa quem erra muito."""

    def __init__(self, cfg: dict):
        self.cfg = cfg
        self._falhas = 0
        self._bloqueado_ate = 0.0
        self._lock = threading.Lock()

    def verificar(self, enviado: str | None) -> bool:
        with self._lock:
            if time.time() < self._bloqueado_ate:
                return False
            ok = hmac.compare_digest(
                normalizar_codigo(enviado or "").encode(),
                normalizar_codigo(self.cfg["codigo"]).encode(),
            )
            if ok:
                self._falhas = 0
            else:
                self._falhas += 1
                if self._falhas >= 8:
                    self._bloqueado_ate = time.time() + 30
                    self._falhas = 0
            return ok
