"""Verificações do repositório: instalador em sincronia, site sem segredos, links internos."""
import re
import sys
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "ferramentas"))
import gerar_instalador  # noqa: E402


class TestProjeto(unittest.TestCase):
    def test_instalador_publicado_em_sincronia(self):
        ps, cmd = gerar_instalador.gerar()
        self.assertEqual((RAIZ / "docs/baixar/Instalar-GhostShell.cmd").read_bytes(), cmd.encode("utf-8"))
        self.assertEqual((RAIZ / "docs/baixar/instalar.ps1").read_bytes(), b"\xef\xbb\xbf" + ps.encode("utf-8"))

    def test_cmd_tem_marcador_uma_vez_e_cabecalho_ascii(self):
        _, cmd = gerar_instalador.gerar()
        cab = cmd.split("#<PS>\r\n")[0]
        cab.encode("ascii")
        self.assertEqual(cmd.count("#<PS>"), 1)

    def test_instalador_preserva_dados(self):
        txt = (RAIZ / "instalador/instalar.ps1").read_text()
        # nunca apaga modulos/dados/config
        for perigoso in re.findall(r"Remove-Item\s+([^\n|]+)", txt):
            self.assertNotRegex(perigoso, r"modulos|dados|config\.json|\$Base\s*(-|$)")
        self.assertIn("RegisterScheduledTask".replace("Register", "Register-"), txt)
        self.assertIn("AtLogOn", txt)

    def test_site_sem_chaves_embutidas(self):
        for p in list((RAIZ / "docs").rglob("*")) + list((RAIZ / "extensao").rglob("*")):
            if p.is_file() and p.suffix in {".js", ".html", ".json", ".css", ".ps1", ".cmd"}:
                self.assertFalse(re.search(r"AIza[0-9A-Za-z_-]{30,}", p.read_text(encoding="utf-8-sig")), p)

    def test_links_internos_do_site(self):
        for pag in ("index.html", "chat.html"):
            html = (RAIZ / "docs" / pag).read_text(encoding="utf-8")
            for alvo in re.findall(r'(?:href|src)="([^"#:]+)"', html):
                self.assertTrue((RAIZ / "docs" / alvo).exists(), f"{pag} -> {alvo}")

    def test_nome_ghost_shell_em_todas_as_pontas(self):
        import json
        self.assertEqual(json.loads((RAIZ / "extensao/manifest.json").read_text())["name"], "Ghost Shell")
        for f in ("docs/index.html", "docs/chat.html", "servidor/ghost_shell/painel/index.html", "extensao/popup.html", "instalador/instalar.ps1"):
            self.assertIn("Ghost", (RAIZ / f).read_text(encoding="utf-8"), f)



class TestCli(unittest.TestCase):
    def test_pages_origem_grava_e_sai(self):
        import os, subprocess, tempfile
        with tempfile.TemporaryDirectory() as d:
            env = dict(os.environ, GHOSTSHELL_HOME=d)
            r = subprocess.run([sys.executable, "-m", "ghost_shell", "--pages-origem", "https://x.github.io/"],
                               cwd=RAIZ / "servidor", env=env, timeout=15, capture_output=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn('"https://x.github.io"', (Path(d) / "config.json").read_text())


if __name__ == "__main__":
    unittest.main()
