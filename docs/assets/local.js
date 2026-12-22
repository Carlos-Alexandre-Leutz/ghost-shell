/* Cliente do servidor local (http://127.0.0.1:47831). */
(function (raiz, fabrica) { raiz.Local = fabrica(); })(self, function () {
  const BASE = 'http://127.0.0.1:47831';

  async function chamar(caminho, { metodo = 'GET', corpo, codigo } = {}) {
    let r;
    try {
      r = await fetch(BASE + caminho, {
        method: metodo,
        headers: Object.assign({ 'X-Ghost-Codigo': codigo || '' }, corpo ? { 'Content-Type': 'application/json' } : {}),
        body: corpo ? JSON.stringify(corpo) : undefined,
      });
    } catch (e) {
      const err = new Error('Não consegui falar com o painel local. Ele está ligado? Se o navegador perguntou sobre "acessar dispositivos na rede local", clique em Permitir (clique no cadeado ao lado do endereço para rever).');
      err.rede = true; throw err;
    }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new Error('Código de pareamento inválido.');
    if (!r.ok) throw new Error(j.erro || ('Erro ' + r.status));
    return j;
  }

  async function ping() {
    try { const r = await fetch(BASE + '/api/ping'); return r.ok; } catch (e) { return false; }
  }
  return { chamar, ping, BASE };
});
