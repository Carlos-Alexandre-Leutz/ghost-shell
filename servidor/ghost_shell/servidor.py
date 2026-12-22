"""Servidor HTTP em 127.0.0.1: CORS restrito, Private Network Access e código de pareamento."""
import json
import mimetypes
import sys
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from . import VERSAO
from .config import Caminhos, carregar_config
from .nucleo import Nucleo
from .seguranca import CABECALHO_CODIGO, Pareamento, host_ok, origem_ok
from .validacao import ErroValidacao

PAINEL = Path(__file__).parent / "painel"
MAX_CORPO = 2_000_000
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def criar_servidor(caminhos: Caminhos | None = None, porta: int | None = None):
    caminhos = caminhos or Caminhos()
    cfg = carregar_config(caminhos)
    if porta is not None:
        cfg["porta"] = porta
    nucleo = Nucleo(caminhos)
    pareamento = Pareamento(cfg)

    class H(BaseHTTPRequestHandler):
        server_version = "GhostShell"
        sys_version = ""

        def log_message(self, *a):  # silencioso: sem vazar dados no console
            pass

        # ----- utilitários -----
        def _cors(self):
            o = self.headers.get("Origin")
            if o:
                self.send_header("Access-Control-Allow-Origin", o)
                self.send_header("Vary", "Origin")

        def _resp(self, status, corpo: bytes, tipo="application/json; charset=utf-8", extra=None):
            self.send_response(status)
            self._cors()
            self.send_header("Content-Type", tipo)
            self.send_header("Content-Length", str(len(corpo)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(corpo)

        def _json(self, status, obj):
            self._resp(status, json.dumps(obj, ensure_ascii=False).encode())

        def _erro(self, status, msg):
            self._json(status, {"ok": False, "erro": msg})

        def _corpo_json(self):
            n = int(self.headers.get("Content-Length") or 0)
            if n > MAX_CORPO:
                raise ErroValidacao("corpo grande demais")
            if n == 0:
                return {}
            try:
                return json.loads(self.rfile.read(n))
            except ValueError as e:
                raise ErroValidacao("JSON inválido") from e

        def _guarda(self):
            """Host e origem valem para tudo, inclusive preflight."""
            if not host_ok(self.headers.get("Host"), cfg):
                self._erro(403, "host não permitido")
                return False
            if not origem_ok(self.headers.get("Origin"), cfg):
                self._erro(403, "origem não permitida")
                return False
            return True

        # ----- métodos -----
        def do_OPTIONS(self):
            if not self._guarda():
                return
            self.send_response(204)
            self._cors()
            self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", f"Content-Type, {CABECALHO_CODIGO}")
            if self.headers.get("Access-Control-Request-Private-Network", "").lower() == "true":
                self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Max-Age", "600")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            self._despachar("GET")

        def do_POST(self):
            self._despachar("POST")

        def do_DELETE(self):
            self._despachar("DELETE")

        def _despachar(self, metodo):
            if not self._guarda():
                return
            url = urlparse(self.path)
            try:
                if not url.path.startswith("/api/"):
                    return self._estatico(url.path) if metodo == "GET" else self._erro(405, "método não permitido")
                if url.path == "/api/ping" and metodo == "GET":
                    return self._json(200, {"ok": True, "nome": "Ghost Shell", "versao": VERSAO})
                if not pareamento.verificar(self.headers.get(CABECALHO_CODIGO)):
                    return self._erro(401, "código de pareamento inválido")
                self._api(metodo, url.path, parse_qs(url.query))
            except ErroValidacao as e:
                self._erro(400, str(e))
            except Exception:  # noqa: BLE001
                _log(caminhos, traceback.format_exc())
                self._erro(500, "erro interno (veja dados/ghost.log)")

        def _api(self, metodo, caminho, q):
            n = nucleo
            if (metodo, caminho) == ("GET", "/api/pareamento"):
                return self._json(200, {"ok": True})
            if (metodo, caminho) == ("GET", "/api/estado"):
                return self._json(200, {"ok": True, **n.estado()})
            if (metodo, caminho) == ("GET", "/api/capturas"):
                return self._json(200, {"ok": True, "capturas": n.capturas_para_extensao()})
            if (metodo, caminho) == ("GET", "/api/arquivo"):
                conteudo = n.ler_arquivo((q.get("caminho") or [""])[0])
                return self._json(200, {"ok": True, "conteudo": conteudo})
            if (metodo, caminho) == ("GET", "/api/dados"):
                col = (q.get("colecao") or [""])[0]
                if not any(c["colecao"] == col for c in n.estado()["colecoes"]):
                    raise ErroValidacao("coleção desconhecida")
                lim = min(int((q.get("limite") or ["5000"])[0]), 20000)
                return self._json(200, {"ok": True, "linhas": n.db.linhas(col, lim)})
            if (metodo, caminho) == ("GET", "/api/exportar"):
                col = (q.get("colecao") or [None])[0]
                dados = n.exportar(col)
                nome = f"ghost-shell-{col or 'tudo'}.xlsx"
                return self._resp(200, dados, XLSX, {"Content-Disposition": f'attachment; filename="{nome}"'})
            if (metodo, caminho) == ("GET", "/api/selecoes"):
                return self._json(200, {"ok": True, "selecoes": n.db.selecoes()})
            if (metodo, caminho) == ("DELETE", "/api/selecoes"):
                n.db.limpar_selecoes()
                return self._json(200, {"ok": True})
            if (metodo, caminho) == ("POST", "/api/selecoes"):
                corpo = self._corpo_json()
                if not isinstance(corpo, dict) or len(json.dumps(corpo)) > 60000:
                    raise ErroValidacao("seleção inválida")
                n.db.adicionar_selecao(corpo)
                return self._json(200, {"ok": True})
            if (metodo, caminho) == ("POST", "/api/ingest"):
                c = self._corpo_json()
                r = n.receber(c.get("colecao"), c.get("registros"))
                return self._json(200, {"ok": True, **r})
            if (metodo, caminho) == ("POST", "/api/captura/erro"):
                c = self._corpo_json()
                n.erro_captura(c.get("colecao"), c.get("erro") or "erro desconhecido")
                return self._json(200, {"ok": True})
            if (metodo, caminho) == ("POST", "/api/captura/vazio"):
                c = self._corpo_json()
                n.captura_vazia_ok(c.get("colecao"))
                return self._json(200, {"ok": True})
            if (metodo, caminho) == ("POST", "/api/aplicar"):
                c = self._corpo_json()
                mods = n.aplicar(c.get("alteracoes"), c.get("confirmar_python") is True, str(c.get("resumo", ""))[:200])
                return self._json(200, {"ok": True, "modulos": mods})
            if (metodo, caminho) == ("POST", "/api/desfazer"):
                meta = n.desfazer()
                if meta is None:
                    raise ErroValidacao("nada para desfazer")
                return self._json(200, {"ok": True, "desfeito": meta})
            if (metodo, caminho) == ("POST", "/api/modulos/remover"):
                n.remover_modulo(self._corpo_json().get("id"))
                return self._json(200, {"ok": True})
            if (metodo, caminho) == ("POST", "/api/dados/limpar"):
                n.db.limpar_colecao(self._corpo_json().get("colecao"))
                return self._json(200, {"ok": True})
            self._erro(404, "rota não encontrada")

        def _estatico(self, caminho):
            nome = "index.html" if caminho in ("/", "") else caminho.lstrip("/")
            p = (PAINEL / nome).resolve()
            if PAINEL.resolve() not in p.parents or not p.is_file():
                return self._erro(404, "não encontrado")
            tipo = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
            csp = {"Content-Security-Policy": "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'"}
            self._resp(200, p.read_bytes(), tipo + ("; charset=utf-8" if tipo.startswith("text/") or tipo.endswith("javascript") else ""), csp)

    srv = ThreadingHTTPServer(("127.0.0.1", cfg["porta"]), H)
    srv.nucleo = nucleo
    srv.cfg = cfg
    return srv


def _log(caminhos, texto):
    try:
        with open(caminhos.log, "a", encoding="utf-8") as f:
            f.write(texto + "\n")
    except OSError:
        pass
