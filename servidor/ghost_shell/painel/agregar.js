/* Agregações usadas pelos gráficos. Sem dependências; também roda no Node (testes). */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.Agregar = api;
})(typeof self !== 'undefined' ? self : this, function () {
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : (v === null || v === undefined || v === '' ? null : (isFinite(Number(v)) ? Number(v) : null)); }

  function calcular(linhas, expr) {
    const [op, campo] = String(expr || 'contagem').split(':');
    if (op === 'contagem') return linhas.length;
    const nums = linhas.map(l => num(l[campo])).filter(n => n !== null);
    if (!nums.length) return 0;
    const soma = nums.reduce((a, b) => a + b, 0);
    return op === 'media' ? soma / nums.length : soma;
  }

  /** Agrupa por `x` e calcula `y` em cada grupo. Devolve [{rotulo, valor}] do maior ao menor. */
  function agrupar(linhas, x, y, limite) {
    const grupos = new Map();
    for (const l of linhas) {
      const k = l[x] === null || l[x] === undefined || l[x] === '' ? '(vazio)' : String(l[x]);
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k).push(l);
    }
    const out = [...grupos].map(([rotulo, ls]) => ({ rotulo, valor: calcular(ls, y) }));
    out.sort((a, b) => b.valor - a.valor);
    return out.slice(0, limite || 10);
  }

  function formatar(n) {
    if (n === null || n === undefined) return '–';
    return Math.abs(n) >= 100 ? Math.round(n).toLocaleString('pt-BR') : (Math.round(n * 100) / 100).toLocaleString('pt-BR');
  }
  return { calcular, agrupar, formatar };
});
