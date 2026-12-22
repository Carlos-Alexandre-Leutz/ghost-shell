# Ghost Shell

Um painel que roda **só no seu computador** e cresce conversando com o Gemini: capture dados de sites (começando pelo WhatsApp Web), veja em gráficos e exporte para Excel (.xlsx).

- **Site (GitHub Pages)** — instalação passo a passo e chat com o Gemini: `https://carlos-alexandre-leutz.github.io/ghost-shell/`
- **Servidor local (Python)** — `127.0.0.1:47831`, painel, módulos, desfazer, exportação.
- **Extensão (Chrome/Edge, MV3)** — somente leitura; lê o que cada módulo declara.

## Como funciona

```
Chat (Pages) ──Gemini──▶ proposta de arquivos ──você confirma──▶ servidor local ──▶ pasta de módulos
WhatsApp Web ──extensão (lê seletores declarados)──▶ servidor local ──▶ painel / Excel
```

Cada módulo é uma pasta `modulos/<id>/` com `manifest.json` (de onde vêm os dados: site, seletores, campos), `tela.json` (gráficos) e, só se indispensável, `modulo.py`.

## Segurança (resumo)

- Servidor só em `127.0.0.1`; confere `Host` (anti DNS-rebinding) e `Origin` (painel, extensão com ID fixo, origem do GitHub Pages) e exige o **código de pareamento** em toda chamada da API. Responde ao preflight de CORS e de *Private Network Access*.
- A IA só grava `modulos/<id>/{manifest.json,tela.json,modulo.py}`; qualquer outro caminho é recusado, links simbólicos também.
- Módulos são declarativos por padrão. `modulo.py` só é gravado depois de o usuário ver o código e confirmar; o servidor guarda o hash aprovado **fora** da pasta de módulos e não carrega código alterado depois. **Importante:** esse código roda com as permissões do usuário; restringir a pasta não o isola.
- O Gemini recebe só a estrutura da página, com textos/nomes/números mascarados (`x` letras, `9` dígitos). O que você digita também passa por um filtro de telefone/e-mail/CPF/links.
- A chave do Gemini fica no navegador (`localStorage`, ou `sessionStorage` se desmarcar "lembrar"). Nunca vai para o repositório. Obs.: todos os sites em `*.github.io` do mesmo usuário compartilham o mesmo `localStorage`; não publique outras páginas não confiáveis nessa conta.
- Se a captura falha (a página mudou), o painel mostra o erro em vez de gráficos vazios.

## Desenvolvimento

```bash
python -m venv .venv && .venv/bin/pip install -r servidor/requirements.txt
.venv/bin/python -m unittest discover -s testes     # Python
npm install && npm test                              # extensão e painel (jsdom)
python ferramentas/gerar_instalador.py               # regenera docs/baixar/ depois de mexer em instalador/instalar.ps1
```

Rodar local: `cd servidor && python -m ghost_shell` (dados em `~/.ghost-shell`, ou `GHOSTSHELL_HOME`). `python -m ghost_shell --codigo` mostra o código.

## Estrutura

```
docs/        site (GitHub Pages) + docs/baixar (instalador gerado)
instalador/  instalar.ps1 (instala e atualiza, preservando modulos/ e dados/)
servidor/    ghost_shell/ (núcleo fixo) + painel/
extensao/    extensão MV3
testes/      unittest (Python) e node:test (JS)
```
