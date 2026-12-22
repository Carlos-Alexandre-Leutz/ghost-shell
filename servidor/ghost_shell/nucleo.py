"""Lógica do núcleo (sem HTTP): aplicar alterações, receber dados, estado. Fácil de testar."""
import json
import os
import re
import threading

from . import validacao
from .armazenamento import Armazenamento
from .config import Caminhos
from .modulos import Aprovacoes, Carregador, sha
from .validacao import ErroValidacao
from .versoes import Versoes

MAX_REGISTROS = 500
MAX_TEXTO = 2000


def _numero(v):
    if isinstance(v, (int, float)):
        return v
    s = re.sub(r"[^\d,.\-]", "", str(v))
    if not s or s in "-.,":
        return None
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".")
    elif re.fullmatch(r"-?\d{1,3}(\.\d{3})+", s):  # pt-BR: 1.234 = mil duzentos e trinta e quatro
        s = s.replace(".", "")
    try:
        f = float(s)
        return int(f) if f.is_integer() else f
    except ValueError:
        return None


class Nucleo:
    def __init__(self, caminhos: Caminhos):
        self.c = caminhos
        self.c.criar()
        self.db = Armazenamento(self.c.banco)
        self.versoes = Versoes(self.c.modulos, self.c.historico)
        self.carregador = Carregador(self.c.modulos, Aprovacoes(self.c.aprovacoes))
        self._lock = threading.RLock()
        self._assinatura = None
        self._sincronizar()

    def _sincronizar(self):
        """Recarrega só se algo mudou em disco (inclusive edições manuais)."""
        partes = []
        for p in sorted(self.c.modulos.rglob("*")):
            try:
                st = p.lstat()
                partes.append((str(p), st.st_mtime_ns, st.st_size))
            except OSError:
                pass
        assinatura = tuple(partes)
        if assinatura != self._assinatura:
            with self._lock:
                self.carregador.recarregar()
                self._assinatura = assinatura

    # ---------- módulos ----------
    def ler_arquivo(self, caminho):
        modulo, arquivo = validacao.separar_caminho(caminho)
        p = self.c.modulos / modulo / arquivo
        if p.is_symlink() or not p.is_file():
            return None
        return p.read_text(encoding="utf-8")

    def aplicar(self, alteracoes, confirmar_python=False, resumo=""):
        if not isinstance(alteracoes, list) or not alteracoes:
            raise ErroValidacao("nenhuma alteração enviada")
        if len(alteracoes) > validacao.MAX_ALTERACOES:
            raise ErroValidacao("alterações demais de uma vez")
        novos: dict[str, dict[str, str]] = {}
        for a in alteracoes:
            if not isinstance(a, dict):
                raise ErroValidacao("alteração inválida")
            mod, arq = validacao.separar_caminho(a.get("caminho"))
            if not isinstance(a.get("conteudo"), str):
                raise ErroValidacao(f"{a.get('caminho')}: conteúdo ausente")
            novos.setdefault(mod, {})[arq] = a["conteudo"]
        if any("modulo.py" in f for f in novos.values()) and confirmar_python is not True:
            raise ErroValidacao("modulo.py só é gravado com confirmação explícita do usuário")
        # estado final de cada módulo, validado antes de tocar no disco
        for mod, arqs in novos.items():
            pasta = self.c.modulos / mod
            if pasta.is_symlink():
                raise ErroValidacao(f"{mod}: pasta inválida")
            final = {}
            for nome in validacao.ARQUIVOS_PERMITIDOS:
                p = pasta / nome
                if p.is_file() and not p.is_symlink():
                    final[nome] = p.read_text(encoding="utf-8")
            final.update(arqs)
            if "manifest.json" not in final:
                raise ErroValidacao(f"{mod}: falta manifest.json")
            for nome in ("manifest.json", "tela.json", "modulo.py"):
                if nome in final and (nome in arqs or nome == "tela.json"):
                    validacao.validar_arquivo(mod, nome, final[nome], final)
            if json.loads(final["manifest.json"]).get("python") and "modulo.py" not in final:
                raise ErroValidacao(f"{mod}: manifest pede python mas não há modulo.py")
        with self._lock:
            self.versoes.salvar(resumo or "alteração via chat")
            for mod, arqs in novos.items():
                pasta = self.c.modulos / mod
                pasta.mkdir(parents=True, exist_ok=True)
                for arq, conteudo in arqs.items():
                    destino = pasta / arq
                    if destino.is_symlink():
                        raise ErroValidacao(f"{mod}/{arq}: link simbólico recusado")
                    tmp = destino.with_name(arq + ".tmp")
                    tmp.write_text(conteudo, encoding="utf-8")
                    os.replace(tmp, destino)
                    if arq == "modulo.py":
                        self.carregador.aprovacoes.aprovar(sha(conteudo))
            self._sincronizar()
        return sorted(novos)

    def remover_modulo(self, modulo):
        import shutil
        if not validacao.ID_RE.match(modulo or ""):
            raise ErroValidacao("nome de módulo inválido")
        pasta = self.c.modulos / modulo
        if not pasta.is_dir() or pasta.is_symlink():
            raise ErroValidacao("módulo não encontrado")
        with self._lock:
            self.versoes.salvar(f"remover módulo {modulo}")
            shutil.rmtree(pasta)
            self._sincronizar()

    def desfazer(self):
        with self._lock:
            meta = self.versoes.desfazer()
            self._sincronizar()
        return meta

    # ---------- dados ----------
    def capturas_para_extensao(self):
        """Somente configuração declarativa."""
        self._sincronizar()
        out = []
        for m in self.carregador.modulos.values():
            if m.erro:
                continue
            for f in m.fontes:
                out.append({"modulo": m.id, "colecao": f["colecao"], "nome": f.get("nome", f["colecao"]),
                            "sites": f["sites"], "itens": f["itens"], "campos": f["campos"],
                            "chave": f["chave"], "intervalo_s": f.get("intervalo_s", 15)})
        return out

    def receber(self, colecao, registros):
        self._sincronizar()
        m, fonte = self.carregador.fonte_da_colecao(colecao)
        if not fonte:
            raise ErroValidacao("coleção desconhecida")
        if not isinstance(registros, list) or len(registros) > MAX_REGISTROS:
            raise ErroValidacao("registros inválidos")
        campos = {c["nome"]: c.get("tipo", "texto") for c in fonte["campos"]}
        limpos = []
        for r in registros:
            if not isinstance(r, dict):
                continue
            d = {}
            for nome, tipo in campos.items():
                v = r.get(nome)
                if v is None or v == "":
                    d[nome] = None
                elif tipo == "numero":
                    d[nome] = _numero(v) if _numero(v) is not None else str(v)[:MAX_TEXTO]
                else:
                    d[nome] = str(v)[:MAX_TEXTO]
            if all(d.get(k) in (None, "") for k in fonte["chave"]):
                continue
            limpos.append(d)
        limpos = self.carregador.transformar(m, colecao, limpos)
        novos, atualizados = self.db.gravar(colecao, m.id, fonte.get("nome", colecao), limpos, fonte["chave"])
        return {"novos": novos, "atualizados": atualizados, "recebidos": len(limpos)}

    def erro_captura(self, colecao, erro):
        m, fonte = self.carregador.fonte_da_colecao(colecao)
        if not fonte:
            raise ErroValidacao("coleção desconhecida")
        self.db.registrar_erro(colecao, m.id, fonte.get("nome", colecao), erro)

    def captura_vazia_ok(self, colecao):
        m, fonte = self.carregador.fonte_da_colecao(colecao)
        if fonte:
            self.db.registrar_ok_sem_novidade(colecao, m.id, fonte.get("nome", colecao))

    def estado(self):
        self._sincronizar()
        mods = [m.resumo() for m in self.carregador.modulos.values()]
        cols = []
        for m in self.carregador.modulos.values():
            if m.erro:
                continue
            for f in m.fontes:
                cap = self.db.captura(f["colecao"]) or {}
                cols.append({"colecao": f["colecao"], "modulo": m.id, "fonte": f.get("nome", f["colecao"]),
                             "campos": [c["nome"] for c in f["campos"]], "total": self.db.contagem(f["colecao"]),
                             "ultimo_ok": cap.get("ultimo_ok"), "ultima_tentativa": cap.get("ultima_tentativa"),
                             "erro": cap.get("erro"), "intervalo_s": f.get("intervalo_s", 15)})
        return {"modulos": mods, "colecoes": cols, "historico": self.versoes.listar()[:20]}

    def exportar(self, colecao=None):
        from .exportador import gerar_xlsx
        todas = [c for c in self.estado()["colecoes"]]
        if colecao:
            todas = [c for c in todas if c["colecao"] == colecao]
            if not todas:
                raise ErroValidacao("coleção desconhecida")
        pacotes = [{"nome": c["colecao"], "campos": c["campos"], "linhas": self.db.linhas(c["colecao"], 100000),
                    "fonte": c["fonte"], "ultima_atualizacao": c["ultimo_ok"]} for c in todas]
        if not pacotes:
            raise ErroValidacao("Nada conectado ainda: não há dados para exportar")
        return gerar_xlsx(pacotes)
