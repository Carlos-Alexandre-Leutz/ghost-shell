import http.client
import io
import json
import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "servidor"))

from ghost_shell.config import Caminhos  # noqa: E402
from ghost_shell.servidor import criar_servidor  # noqa: E402

MANIFEST = {
    "id": "conversas", "nome": "Conversas", "descricao": "teste", "python": None,
    "fontes": [{
        "colecao": "chats", "nome": "WhatsApp Web", "sites": ["https://web.whatsapp.com/*"],
        "itens": "div[role=listitem]", "intervalo_s": 10,
        "campos": [{"nome": "titulo", "seletor": "span[title]", "atributo": "title"},
                   {"nome": "nao_lidas", "seletor": "span[aria-label]", "tipo": "numero"}],
        "chave": ["titulo"]}],
}
TELA = {"widgets": [{"tipo": "grafico", "titulo": "Não lidas", "colecao": "chats", "grafico": "barras", "x": "titulo", "y": "soma:nao_lidas"}]}
PAGES = "https://amigo.github.io"


def alt(caminho, obj):
    return {"caminho": caminho, "conteudo": obj if isinstance(obj, str) else json.dumps(obj)}


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        os.environ.pop("GHOSTSHELL_HOME", None)
        self.cam = Caminhos(Path(self.tmp.name))
        self.srv = criar_servidor(self.cam, porta=0)
        self.porta = self.srv.server_address[1]
        self.srv.cfg["porta"] = self.porta  # Host/Origin passam a usar a porta real
        self.srv.cfg["pages_origem"] = PAGES
        self.codigo = self.srv.cfg["codigo"]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()
        self.tmp.cleanup()

    def req(self, metodo, caminho, corpo=None, codigo="ok", origem=None, host="auto", extra=None):
        c = http.client.HTTPConnection("127.0.0.1", self.porta, timeout=5)
        h = {"Host": f"127.0.0.1:{self.porta}" if host == "auto" else host}
        if codigo == "ok":
            h["X-Ghost-Codigo"] = self.codigo
        elif codigo:
            h["X-Ghost-Codigo"] = codigo
        if origem:
            h["Origin"] = origem
        h.update(extra or {})
        dados = None
        if corpo is not None:
            dados = json.dumps(corpo).encode()
            h["Content-Type"] = "application/json"
        c.request(metodo, caminho, dados, h)
        r = c.getresponse()
        raw = r.read()
        c.close()
        return r, raw

    def js(self, *a, **k):
        r, raw = self.req(*a, **k)
        return r.status, json.loads(raw)

    def aplicar_basico(self):
        return self.js("POST", "/api/aplicar", {"alteracoes": [alt("conversas/manifest.json", MANIFEST), alt("conversas/tela.json", TELA)]})


class TestSeguranca(Base):
    def test_sem_codigo_ou_errado(self):
        self.assertEqual(self.js("GET", "/api/estado", codigo=None)[0], 401)
        self.assertEqual(self.js("GET", "/api/estado", codigo="AAAA-BBBB-CCCC")[0], 401)
        self.assertEqual(self.js("GET", "/api/estado")[0], 200)

    def test_origens(self):
        self.assertEqual(self.js("GET", "/api/estado", origem="https://evil.example")[0], 403)
        self.assertEqual(self.js("GET", "/api/estado", origem="https://amigo.github.io.evil.com")[0], 403)
        for o in (PAGES, f"http://127.0.0.1:{self.porta}", "chrome-extension://bhffhclhpljfmanjnfgbdkgalfajaccd"):
            self.assertEqual(self.js("GET", "/api/estado", origem=o)[0], 200, o)
        self.assertEqual(self.js("GET", "/api/estado", origem="chrome-extension://outroidqualquer")[0], 403)

    def test_host_rebinding(self):
        self.assertEqual(self.js("GET", "/api/ping", host="evil.com")[0], 403)

    def test_preflight_pna(self):
        r, _ = self.req("OPTIONS", "/api/estado", origem=PAGES, codigo=None,
                        extra={"Access-Control-Request-Private-Network": "true", "Access-Control-Request-Method": "GET"})
        self.assertEqual(r.status, 204)
        self.assertEqual(r.getheader("Access-Control-Allow-Private-Network"), "true")
        self.assertEqual(r.getheader("Access-Control-Allow-Origin"), PAGES)
        self.assertIn("X-Ghost-Codigo", r.getheader("Access-Control-Allow-Headers"))
        r, _ = self.req("OPTIONS", "/api/estado", origem="https://evil.example", codigo=None)
        self.assertEqual(r.status, 403)

    def test_painel_estatico_sem_traversal(self):
        r, raw = self.req("GET", "/", codigo=None)
        self.assertEqual(r.status, 200)
        self.assertIn(b"Ghost Shell", raw)
        r, _ = self.req("GET", "/../config.py", codigo=None)
        self.assertEqual(r.status, 404)
        r, _ = self.req("GET", "/%2e%2e/config.py", codigo=None)
        self.assertEqual(r.status, 404)

    def test_bloqueio_apos_falhas(self):
        for _ in range(8):
            self.req("GET", "/api/estado", codigo="ERRO-ERRO-ERRO")
        self.assertEqual(self.js("GET", "/api/estado")[0], 401)  # bloqueado temporariamente


class TestModulos(Base):
    def test_aplicar_e_listar(self):
        st, r = self.aplicar_basico()
        self.assertEqual(st, 200, r)
        _, est = self.js("GET", "/api/estado")
        self.assertEqual(est["modulos"][0]["id"], "conversas")
        self.assertEqual(est["colecoes"][0]["total"], 0)
        _, caps = self.js("GET", "/api/capturas")
        self.assertEqual(caps["capturas"][0]["colecao"], "chats")

    def test_caminhos_fora_da_pasta_recusados(self):
        ruins = ["../x/manifest.json", "/etc/passwd", "conversas/../../a.json", "conversas/outro.py",
                 "conversas/sub/manifest.json", "C:/x/manifest.json", "..\\x\\manifest.json", "Conversas/manifest.json",
                 "conversas/manifest.json\x00.py", "", "manifest.json"]
        for c in ruins:
            st, r = self.js("POST", "/api/aplicar", {"alteracoes": [alt(c, MANIFEST)]})
            self.assertEqual(st, 400, c)
        self.assertFalse((self.cam.base / "x").exists())
        self.assertEqual(list(self.cam.modulos.iterdir()), [])

    def test_symlink_recusado(self):
        alvo = Path(self.tmp.name) / "fora"
        alvo.mkdir()
        os.symlink(alvo, self.cam.modulos / "conversas")
        st, _ = self.aplicar_basico()
        self.assertEqual(st, 400)
        self.assertEqual(list(alvo.iterdir()), [])

    def test_manifest_invalido(self):
        m = json.loads(json.dumps(MANIFEST))
        m["fontes"][0]["sites"] = ["<all_urls>"]
        self.assertEqual(self.js("POST", "/api/aplicar", {"alteracoes": [alt("conversas/manifest.json", m)]})[0], 400)
        m["fontes"][0]["sites"] = ["https://*/*"]
        self.assertEqual(self.js("POST", "/api/aplicar", {"alteracoes": [alt("conversas/manifest.json", m)]})[0], 400)
        m["fontes"][0]["sites"] = ["http://site.com/*"]
        self.assertEqual(self.js("POST", "/api/aplicar", {"alteracoes": [alt("conversas/manifest.json", m)]})[0], 400)
        m["fontes"][0]["sites"] = ["https://web.whatsapp.com/*"]
        m["fontes"][0]["chave"] = ["inexistente"]
        self.assertEqual(self.js("POST", "/api/aplicar", {"alteracoes": [alt("conversas/manifest.json", m)]})[0], 400)

    def test_python_exige_confirmacao_e_aprovacao(self):
        m = dict(MANIFEST, python="modulo.py")
        codigo = "def transformar(colecao, regs):\n    for r in regs:\n        r['titulo'] = r['titulo'].upper()\n    return regs\n"
        alts = [alt("conversas/manifest.json", m), alt("conversas/modulo.py", codigo)]
        st, r = self.js("POST", "/api/aplicar", {"alteracoes": alts})
        self.assertEqual(st, 400)
        self.assertIn("confirmação", r["erro"])
        self.assertEqual(list(self.cam.modulos.iterdir()), [])
        st, _ = self.js("POST", "/api/aplicar", {"alteracoes": alts, "confirmar_python": True})
        self.assertEqual(st, 200)
        self.js("POST", "/api/ingest", {"colecao": "chats", "registros": [{"titulo": "ana"}]})
        _, d = self.js("GET", "/api/dados?colecao=chats")
        self.assertEqual(d["linhas"][0]["titulo"], "ANA")
        # editar o .py por fora (ou via disco) invalida a aprovação: não carrega
        (self.cam.modulos / "conversas" / "modulo.py").write_text(codigo + "\n# alterado\n")
        self.srv.nucleo.carregador.recarregar()
        mod = self.srv.nucleo.carregador.modulos["conversas"]
        self.assertTrue(mod.tem_python)
        self.assertFalse(mod.python_aprovado)
        self.assertIsNone(mod.py)

    def test_python_com_erro_nao_derruba(self):
        m = dict(MANIFEST, python="modulo.py")
        codigo = "raise RuntimeError('boom')\n"
        st, _ = self.js("POST", "/api/aplicar", {"alteracoes": [alt("conversas/manifest.json", m), alt("conversas/modulo.py", codigo)], "confirmar_python": True})
        self.assertEqual(st, 200)
        mod = self.srv.nucleo.carregador.modulos["conversas"]
        self.assertIn("boom", mod.python_erro)
        self.assertEqual(self.js("POST", "/api/ingest", {"colecao": "chats", "registros": [{"titulo": "a"}]})[0], 200)

    def test_modulo_quebrado_isolado(self):
        self.aplicar_basico()
        quebrado = self.cam.modulos / "ruim"
        quebrado.mkdir()
        (quebrado / "manifest.json").write_text("{nao é json")
        outro = self.cam.modulos / "vazio"
        outro.mkdir()
        _, est = self.js("GET", "/api/estado")
        por_id = {m["id"]: m for m in est["modulos"]}
        self.assertIsNone(por_id["conversas"]["erro"])
        self.assertIn("JSONDecodeError", por_id["ruim"]["erro"])
        self.assertIn("não encontrado", por_id["vazio"]["erro"])
        self.assertEqual(self.js("GET", "/api/capturas")[1]["capturas"][0]["colecao"], "chats")

    def test_desfazer(self):
        self.aplicar_basico()
        m2 = dict(MANIFEST, nome="Novo nome")
        self.js("POST", "/api/aplicar", {"alteracoes": [alt("conversas/manifest.json", m2)], "resumo": "renomear"})
        self.assertEqual(self.js("GET", "/api/estado")[1]["modulos"][0]["nome"], "Novo nome")
        st, r = self.js("POST", "/api/desfazer", {})
        self.assertEqual(st, 200)
        self.assertEqual(r["desfeito"]["resumo"], "renomear")
        self.assertEqual(self.js("GET", "/api/estado")[1]["modulos"][0]["nome"], "Conversas")
        self.js("POST", "/api/desfazer", {})  # volta ao início: sem módulos
        self.assertEqual(self.js("GET", "/api/estado")[1]["modulos"], [])
        self.assertEqual(self.js("POST", "/api/desfazer", {})[0], 400)

    def test_tela_referencia_coluna_inexistente(self):
        t = json.loads(json.dumps(TELA))
        t["widgets"][0]["x"] = "nada"
        st, _ = self.js("POST", "/api/aplicar", {"alteracoes": [alt("conversas/manifest.json", MANIFEST), alt("conversas/tela.json", t)]})
        self.assertEqual(st, 400)


class TestDados(Base):
    def setUp(self):
        super().setUp()
        self.aplicar_basico()

    def test_ingest_sem_duplicar_e_atualiza(self):
        regs = [{"titulo": "Ana", "nao_lidas": "3"}, {"titulo": "Bia", "nao_lidas": "1.234"}]
        st, r = self.js("POST", "/api/ingest", {"colecao": "chats", "registros": regs})
        self.assertEqual((r["novos"], r["atualizados"]), (2, 0))
        _, r = self.js("POST", "/api/ingest", {"colecao": "chats", "registros": regs})
        self.assertEqual((r["novos"], r["atualizados"]), (0, 0))
        regs[0]["nao_lidas"] = "5"
        _, r = self.js("POST", "/api/ingest", {"colecao": "chats", "registros": regs})
        self.assertEqual((r["novos"], r["atualizados"]), (0, 1))
        _, d = self.js("GET", "/api/dados?colecao=chats")
        self.assertEqual(len(d["linhas"]), 2)
        self.assertEqual({l["titulo"]: l["nao_lidas"] for l in d["linhas"]}, {"Ana": 5, "Bia": 1234})

    def test_ingest_colecao_desconhecida_e_campos_extras(self):
        self.assertEqual(self.js("POST", "/api/ingest", {"colecao": "outra", "registros": []})[0], 400)
        self.js("POST", "/api/ingest", {"colecao": "chats", "registros": [{"titulo": "Ana", "extra": "x", "": "y"}, {"titulo": ""}]})
        _, d = self.js("GET", "/api/dados?colecao=chats")
        self.assertEqual(len(d["linhas"]), 1)
        self.assertNotIn("extra", d["linhas"][0])

    def test_erro_de_captura_aparece_no_estado(self):
        self.js("POST", "/api/captura/erro", {"colecao": "chats", "erro": "seletor não encontrou nada"})
        _, est = self.js("GET", "/api/estado")
        self.assertEqual(est["colecoes"][0]["erro"], "seletor não encontrou nada")
        self.js("POST", "/api/ingest", {"colecao": "chats", "registros": [{"titulo": "A"}]})
        _, est = self.js("GET", "/api/estado")
        self.assertIsNone(est["colecoes"][0]["erro"])
        self.assertIsNotNone(est["colecoes"][0]["ultimo_ok"])

    def test_exportar_xlsx(self):
        from openpyxl import load_workbook
        self.js("POST", "/api/ingest", {"colecao": "chats", "registros": [{"titulo": "=HYPERLINK(\"x\")", "nao_lidas": "2"}, {"titulo": "Bia", "nao_lidas": "4"}]})
        r, raw = self.req("GET", "/api/exportar?colecao=chats")
        self.assertEqual(r.status, 200)
        self.assertIn("spreadsheetml", r.getheader("Content-Type"))
        wb = load_workbook(io.BytesIO(raw))
        ws = wb["chats"]
        self.assertEqual([c.value for c in ws[1]][:2], ["titulo", "nao_lidas"])
        valores = {ws.cell(r, 1).value for r in (2, 3)}
        self.assertIn("'=HYPERLINK(\"x\")", valores)  # fórmula neutralizada
        self.assertEqual(wb["Origem"]["B2"].value, "WhatsApp Web")

    def test_exportar_sem_nada(self):
        self.js("POST", "/api/desfazer", {})
        self.js("POST", "/api/desfazer", {})
        st, r = self.js("GET", "/api/exportar")
        self.assertEqual(st, 400)
        self.assertIn("Nada conectado", r["erro"])

    def test_selecoes(self):
        self.js("POST", "/api/selecoes", {"seletor": "div", "texto": "xxx"})
        _, r = self.js("GET", "/api/selecoes")
        self.assertEqual(r["selecoes"][0]["seletor"], "div")
        self.js("DELETE", "/api/selecoes")
        self.assertEqual(self.js("GET", "/api/selecoes")[1]["selecoes"], [])


class TestExtensaoId(unittest.TestCase):
    def test_id_bate_com_a_chave_do_manifest(self):
        import base64, hashlib
        from ghost_shell.config import EXTENSAO_ID
        m = json.loads((Path(__file__).resolve().parent.parent / "extensao" / "manifest.json").read_text())
        h = hashlib.sha256(base64.b64decode(m["key"])).hexdigest()[:32]
        self.assertEqual("".join(chr(ord("a") + int(c, 16)) for c in h), EXTENSAO_ID)


if __name__ == "__main__":
    unittest.main()
