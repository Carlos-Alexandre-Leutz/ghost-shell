"""SQLite: registros capturados (sem duplicar), estado das capturas e seleções do seletor."""
import hashlib
import json
import sqlite3
import threading
import time


def _agora():
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


class Armazenamento:
    def __init__(self, caminho):
        self.caminho = str(caminho)
        self._lock = threading.Lock()
        with self._conn() as c:
            c.executescript("""
            CREATE TABLE IF NOT EXISTS registros(
              colecao TEXT NOT NULL, chave TEXT NOT NULL, dados TEXT NOT NULL,
              primeira TEXT NOT NULL, atualizado TEXT NOT NULL,
              PRIMARY KEY(colecao, chave));
            CREATE TABLE IF NOT EXISTS capturas(
              colecao TEXT PRIMARY KEY, modulo TEXT, fonte TEXT,
              ultima_tentativa TEXT, ultimo_ok TEXT, erro TEXT);
            CREATE TABLE IF NOT EXISTS selecoes(
              id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT, conteudo TEXT);
            """)

    def _conn(self):
        c = sqlite3.connect(self.caminho, timeout=10)
        c.row_factory = sqlite3.Row
        return c

    @staticmethod
    def hash_chave(valores) -> str:
        return hashlib.sha256(json.dumps(valores, ensure_ascii=False).encode()).hexdigest()[:32]

    def gravar(self, colecao, modulo, fonte, linhas, chave_campos):
        """Upsert por chave. Retorna (novos, atualizados)."""
        novos = atualizados = 0
        agora = _agora()
        with self._lock, self._conn() as c:
            for dados in linhas:
                h = self.hash_chave([dados.get(k) for k in chave_campos])
                antigo = c.execute("SELECT dados FROM registros WHERE colecao=? AND chave=?", (colecao, h)).fetchone()
                txt = json.dumps(dados, ensure_ascii=False, sort_keys=True)
                if antigo is None:
                    c.execute("INSERT INTO registros VALUES(?,?,?,?,?)", (colecao, h, txt, agora, agora))
                    novos += 1
                elif antigo["dados"] != txt:
                    c.execute("UPDATE registros SET dados=?, atualizado=? WHERE colecao=? AND chave=?", (txt, agora, colecao, h))
                    atualizados += 1
            c.execute("""INSERT INTO capturas(colecao,modulo,fonte,ultima_tentativa,ultimo_ok,erro) VALUES(?,?,?,?,?,NULL)
                         ON CONFLICT(colecao) DO UPDATE SET modulo=excluded.modulo, fonte=excluded.fonte,
                         ultima_tentativa=excluded.ultima_tentativa, ultimo_ok=excluded.ultimo_ok, erro=NULL""",
                      (colecao, modulo, fonte, agora, agora))
        return novos, atualizados

    def registrar_erro(self, colecao, modulo, fonte, erro):
        agora = _agora()
        with self._lock, self._conn() as c:
            c.execute("""INSERT INTO capturas(colecao,modulo,fonte,ultima_tentativa,ultimo_ok,erro) VALUES(?,?,?,?,NULL,?)
                         ON CONFLICT(colecao) DO UPDATE SET modulo=excluded.modulo, fonte=excluded.fonte,
                         ultima_tentativa=excluded.ultima_tentativa, erro=excluded.erro""",
                      (colecao, modulo, fonte, agora, str(erro)[:500]))

    def registrar_ok_sem_novidade(self, colecao, modulo, fonte):
        agora = _agora()
        with self._lock, self._conn() as c:
            c.execute("""INSERT INTO capturas(colecao,modulo,fonte,ultima_tentativa,ultimo_ok,erro) VALUES(?,?,?,?,?,NULL)
                         ON CONFLICT(colecao) DO UPDATE SET ultima_tentativa=excluded.ultima_tentativa,
                         ultimo_ok=excluded.ultimo_ok, erro=NULL""", (colecao, modulo, fonte, agora, agora))

    def linhas(self, colecao, limite=5000):
        with self._conn() as c:
            rs = c.execute("SELECT dados, atualizado FROM registros WHERE colecao=? ORDER BY atualizado DESC LIMIT ?",
                           (colecao, limite)).fetchall()
        out = []
        for r in rs:
            d = json.loads(r["dados"])
            d["_atualizado"] = r["atualizado"]
            out.append(d)
        return out

    def contagem(self, colecao) -> int:
        with self._conn() as c:
            return c.execute("SELECT COUNT(*) n FROM registros WHERE colecao=?", (colecao,)).fetchone()["n"]

    def captura(self, colecao):
        with self._conn() as c:
            r = c.execute("SELECT * FROM capturas WHERE colecao=?", (colecao,)).fetchone()
        return dict(r) if r else None

    def limpar_colecao(self, colecao):
        with self._lock, self._conn() as c:
            c.execute("DELETE FROM registros WHERE colecao=?", (colecao,))

    def adicionar_selecao(self, conteudo: dict):
        with self._lock, self._conn() as c:
            c.execute("INSERT INTO selecoes(quando, conteudo) VALUES(?,?)", (_agora(), json.dumps(conteudo, ensure_ascii=False)))
            c.execute("DELETE FROM selecoes WHERE id NOT IN (SELECT id FROM selecoes ORDER BY id DESC LIMIT 30)")

    def selecoes(self):
        with self._conn() as c:
            rs = c.execute("SELECT id, quando, conteudo FROM selecoes ORDER BY id").fetchall()
        return [{"id": r["id"], "quando": r["quando"], **json.loads(r["conteudo"])} for r in rs]

    def limpar_selecoes(self):
        with self._lock, self._conn() as c:
            c.execute("DELETE FROM selecoes")
