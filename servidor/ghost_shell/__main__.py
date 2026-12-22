import argparse
import sys

from .config import Caminhos, carregar_config
from .servidor import criar_servidor


def main():
    ap = argparse.ArgumentParser(prog="ghost_shell", description="Ghost Shell - servidor local")
    ap.add_argument("--codigo", action="store_true", help="mostra o código de pareamento e sai")
    ap.add_argument("--pages-origem", help="origem do site no GitHub Pages (ex.: https://fulano.github.io)")
    ap.add_argument("--porta", type=int)
    a = ap.parse_args()
    caminhos = Caminhos()
    cfg = carregar_config(caminhos)
    if a.pages_origem:
        from .config import salvar_config
        cfg["pages_origem"] = a.pages_origem.rstrip("/")
        salvar_config(caminhos, cfg)
        return 0  # só grava a configuração e sai (o instalador usa assim)
    if a.codigo:
        print(cfg["codigo"])
        return 0
    try:
        srv = criar_servidor(caminhos, a.porta)
    except OSError as e:
        print(f"Não foi possível iniciar (porta em uso?): {e}", file=sys.stderr)
        return 1
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
