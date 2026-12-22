"""Valida manifestos, telas e caminhos que a IA tenta gravar. Tudo aqui é recusa por padrão."""
import json
import re

ID_RE = re.compile(r"^[a-z][a-z0-9_]{1,30}$")
ARQUIVOS_PERMITIDOS = {"manifest.json", "tela.json", "modulo.py"}
MAX_ARQUIVO = 100_000
MAX_ALTERACOES = 12
TIPOS_CAMPO = {"texto", "numero", "data"}
TIPOS_WIDGET = {"kpi", "grafico", "tabela"}
TIPOS_GRAFICO = {"barras", "linha", "pizza"}
SITE_RE = re.compile(r"^https://(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+/[^\s*]*\*?$|^https://(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+/\*$")


class ErroValidacao(ValueError):
    pass


def _exigir(cond, msg):
    if not cond:
        raise ErroValidacao(msg)


def separar_caminho(caminho: str) -> tuple[str, str]:
    """'<modulo>/<arquivo>' -> (modulo, arquivo). Qualquer outra forma é recusada."""
    _exigir(isinstance(caminho, str) and caminho, "caminho vazio")
    _exigir("\\" not in caminho and "\x00" not in caminho, f"caminho inválido: {caminho!r}")
    _exigir(not caminho.startswith("/") and ":" not in caminho, f"caminho fora da pasta de módulos: {caminho!r}")
    partes = caminho.split("/")
    _exigir(len(partes) == 2, f"caminho fora do padrão <modulo>/<arquivo>: {caminho!r}")
    modulo, arquivo = partes
    _exigir(ID_RE.match(modulo), f"nome de módulo inválido: {modulo!r}")
    _exigir(arquivo in ARQUIVOS_PERMITIDOS, f"arquivo não permitido: {arquivo!r}")
    return modulo, arquivo


def _seletor(s, onde):
    _exigir(isinstance(s, str) and 0 < len(s) <= 300, f"{onde}: seletor inválido")
    _exigir("{" not in s and "}" not in s and "<" not in s, f"{onde}: seletor com caracteres proibidos")


def validar_manifest(m: dict, modulo_id: str):
    _exigir(isinstance(m, dict), "manifest deve ser um objeto")
    _exigir(m.get("id") == modulo_id, f"manifest.id deve ser {modulo_id!r}")
    _exigir(isinstance(m.get("nome"), str) and 0 < len(m["nome"]) <= 60, "manifest.nome inválido")
    _exigir(isinstance(m.get("descricao", ""), str) and len(m.get("descricao", "")) <= 400, "descricao inválida")
    _exigir(m.get("python") in (None, "modulo.py"), "python deve ser null ou 'modulo.py'")
    fontes = m.get("fontes", [])
    _exigir(isinstance(fontes, list) and len(fontes) <= 10, "fontes deve ser uma lista")
    vistas = set()
    for i, f in enumerate(fontes):
        w = f"fontes[{i}]"
        _exigir(isinstance(f, dict), f"{w} inválida")
        col = f.get("colecao")
        _exigir(isinstance(col, str) and ID_RE.match(col), f"{w}.colecao inválida")
        _exigir(col not in vistas, f"{w}.colecao repetida")
        vistas.add(col)
        _exigir(isinstance(f.get("nome", ""), str) and len(f.get("nome", "")) <= 60, f"{w}.nome inválido")
        sites = f.get("sites")
        _exigir(isinstance(sites, list) and 1 <= len(sites) <= 5, f"{w}.sites deve ter 1 a 5 padrões")
        for s in sites:
            _exigir(isinstance(s, str) and len(s) <= 200 and SITE_RE.match(s), f"{w}: padrão de site inválido {s!r} (use https://site.com/*)")
        _seletor(f.get("itens"), f"{w}.itens")
        campos = f.get("campos")
        _exigir(isinstance(campos, list) and 1 <= len(campos) <= 20, f"{w}.campos deve ter 1 a 20 itens")
        nomes = set()
        for j, c in enumerate(campos):
            cw = f"{w}.campos[{j}]"
            _exigir(isinstance(c, dict), f"{cw} inválido")
            _exigir(isinstance(c.get("nome"), str) and ID_RE.match(c["nome"]), f"{cw}.nome inválido")
            _exigir(c["nome"] not in nomes, f"{cw}.nome repetido")
            nomes.add(c["nome"])
            if c.get("seletor") not in (None, ""):
                _seletor(c["seletor"], cw)
            atr = c.get("atributo", "texto")
            _exigir(isinstance(atr, str) and re.match(r"^(texto|[a-zA-Z][a-zA-Z0-9_-]{0,40})$", atr), f"{cw}.atributo inválido")
            _exigir(c.get("tipo", "texto") in TIPOS_CAMPO, f"{cw}.tipo inválido")
        chave = f.get("chave")
        _exigir(isinstance(chave, list) and chave and all(k in nomes for k in chave), f"{w}.chave deve listar campos existentes")
        iv = f.get("intervalo_s", 15)
        _exigir(isinstance(iv, int) and 5 <= iv <= 3600, f"{w}.intervalo_s deve ser entre 5 e 3600")


def _campos_da_colecao(manifest: dict, colecao: str):
    for f in manifest.get("fontes", []):
        if f["colecao"] == colecao:
            return {c["nome"] for c in f["campos"]}
    return None


def validar_tela(t: dict, manifest: dict):
    _exigir(isinstance(t, dict), "tela deve ser um objeto")
    ws = t.get("widgets", [])
    _exigir(isinstance(ws, list) and len(ws) <= 20, "tela.widgets inválido")
    for i, w in enumerate(ws):
        nome = f"widgets[{i}]"
        _exigir(isinstance(w, dict), f"{nome} inválido")
        _exigir(w.get("tipo") in TIPOS_WIDGET, f"{nome}.tipo inválido")
        _exigir(isinstance(w.get("titulo", ""), str) and len(w.get("titulo", "")) <= 80, f"{nome}.titulo inválido")
        campos = _campos_da_colecao(manifest, w.get("colecao"))
        _exigir(campos is not None, f"{nome}.colecao não existe nas fontes do manifest")
        if w["tipo"] == "grafico":
            _exigir(w.get("grafico", "barras") in TIPOS_GRAFICO, f"{nome}.grafico inválido")
            _exigir(w.get("x") in campos, f"{nome}.x deve ser um campo da coleção")
            y = w.get("y", "contagem")
            _exigir(y == "contagem" or (isinstance(y, str) and re.match(r"^(soma|media):", y) and y.split(":", 1)[1] in campos), f"{nome}.y inválido")
        elif w["tipo"] == "kpi":
            y = w.get("valor", "contagem")
            _exigir(y == "contagem" or (isinstance(y, str) and re.match(r"^(soma|media):", y) and y.split(":", 1)[1] in campos), f"{nome}.valor inválido")
        else:
            cs = w.get("campos", sorted(campos))
            _exigir(isinstance(cs, list) and all(c in campos for c in cs), f"{nome}.campos inválido")


def validar_arquivo(modulo: str, arquivo: str, conteudo: str, outros: dict):
    """outros: conteúdo (str) dos demais arquivos do módulo após a alteração."""
    _exigir(isinstance(conteudo, str) and len(conteudo.encode()) <= MAX_ARQUIVO, f"{arquivo}: conteúdo grande demais ou inválido")
    if arquivo == "modulo.py":
        try:
            compile(conteudo, "modulo.py", "exec")
        except SyntaxError as e:
            raise ErroValidacao(f"modulo.py com erro de sintaxe: {e}") from e
        return
    try:
        dados = json.loads(conteudo)
    except ValueError as e:
        raise ErroValidacao(f"{arquivo} não é JSON válido: {e}") from e
    if arquivo == "manifest.json":
        validar_manifest(dados, modulo)
    else:
        mf = outros.get("manifest.json")
        _exigir(mf is not None, "tela.json exige um manifest.json no módulo")
        validar_tela(dados, json.loads(mf))
