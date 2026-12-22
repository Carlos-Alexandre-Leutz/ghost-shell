/* Funções puras de leitura/mascaramento. Só LEEM o DOM; nunca clicam, digitam ou enviam nada.
   Também roda no Node (testes). */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.GhostShellLib = api;
})(typeof self !== 'undefined' ? self : this, function () {
  /** Mantém só o "formato" do texto: letras viram x/X, dígitos viram 9. */
  function mascarar(texto, max) {
    const t = String(texto == null ? '' : texto).replace(/\s+/g, ' ').trim().slice(0, max || 60);
    return t.replace(/\p{Lu}/gu, 'X').replace(/\p{Ll}/gu, 'x').replace(/\p{Lo}/gu, 'x').replace(/\d/g, '9');
  }

  function mascararCaminho(path) {
    return String(path || '/').replace(/\d{2,}/g, '9').replace(/[A-Za-z0-9_-]{16,}/g, 'x');
  }

  function valorDoCampo(el, campo) {
    if (!el) return null;
    const atr = campo.atributo || 'texto';
    const v = atr === 'texto' ? el.textContent : el.getAttribute(atr);
    return v == null ? null : String(v).replace(/\s+/g, ' ').trim();
  }

  /** Lê os itens da página conforme a configuração declarativa do módulo. */
  function extrairItens(doc, cfg) {
    const itens = Array.from(doc.querySelectorAll(cfg.itens));
    const vazios = {};
    cfg.campos.forEach(c => { vazios[c.nome] = 0; });
    const registros = itens.map(item => {
      const reg = {};
      for (const c of cfg.campos) {
        let alvo = item;
        if (c.seletor) { try { alvo = item.querySelector(c.seletor); } catch (e) { alvo = null; } }
        const v = valorDoCampo(alvo, c);
        reg[c.nome] = v === '' ? null : v;
        if (reg[c.nome] === null) vazios[c.nome]++;
      }
      return reg;
    });
    return { itens: itens.length, registros, vazios };
  }

  /** Devolve uma mensagem de erro se a captura parece quebrada; null se está tudo bem. */
  function diagnostico(res, cfg) {
    if (res.itens === 0) return `Nenhum item encontrado com o seletor "${cfg.itens}". A página mudou ou ainda não carregou.`;
    const chaveVazia = cfg.chave.filter(k => res.vazios[k] === res.itens);
    if (chaveVazia.length) return `Os campos-chave (${chaveVazia.join(', ')}) vieram vazios em todos os ${res.itens} itens. Os seletores dos campos podem estar desatualizados.`;
    const todosVazios = cfg.campos.every(c => res.vazios[c.nome] === res.itens);
    if (todosVazios) return `Encontrei ${res.itens} itens, mas nenhum campo trouxe valor.`;
    return null;
  }

  function chaveDoRegistro(reg, cfg) { return JSON.stringify(cfg.chave.map(k => reg[k])); }

  // ----- seletores estáveis (para o modo "selecionar na página") -----
  const ATRIBUTOS_ESTAVEIS = ['data-testid', 'data-icon', 'role', 'type', 'name', 'data-tab'];
  const valorSeguro = (v) => /^[\w:. -]{1,40}$/.test(v) && !/\d{4,}/.test(v);
  const classeSegura = (c) => /^[a-z][a-z-]{2,24}$/i.test(c);

  function segmento(el) {
    let s = el.tagName.toLowerCase();
    for (const a of ATRIBUTOS_ESTAVEIS) {
      const v = el.getAttribute && el.getAttribute(a);
      if (v && valorSeguro(v)) { s += `[${a}="${v}"]`; break; }
    }
    if (!/\[/.test(s)) {
      const cls = Array.from(el.classList || []).filter(classeSegura).slice(0, 2);
      if (cls.length) s += cls.map(c => '.' + c).join('');
    }
    return s;
  }

  function contar(doc, sel) { try { return doc.querySelectorAll(sel).length; } catch (e) { return 0; } }

  function gerarSeletor(el) {
    const doc = el.ownerDocument;
    const cadeia = [];
    let atual = el;
    for (let i = 0; i < 6 && atual && atual.nodeType === 1 && atual !== doc.documentElement; i++) {
      cadeia.unshift(segmento(atual));
      const sel = cadeia.join(' > ');
      if (contar(doc, sel) === 1) return sel;
      atual = atual.parentElement;
    }
    // não ficou único: o seletor genérico vale para listas (vários itens iguais)
    return cadeia.slice(-2).join(' > ');
  }

  function esqueleto(el, profundidade, largura) {
    const linhas = [];
    const prof = profundidade == null ? 3 : profundidade, larg = largura == null ? 6 : largura;
    (function visitar(n, nivel) {
      if (linhas.length >= 60) return;
      const attrs = ATRIBUTOS_ESTAVEIS.filter(a => n.getAttribute(a) && valorSeguro(n.getAttribute(a))).map(a => `[${a}="${n.getAttribute(a)}"]`).join('');
      const cls = Array.from(n.classList || []).filter(classeSegura).slice(0, 2).map(c => '.' + c).join('');
      const proprio = Array.from(n.childNodes).filter(c => c.nodeType === 3).map(c => c.textContent).join(' ');
      const texto = mascarar(proprio, 40);
      const rotuloAria = n.getAttribute('aria-label') ? ` aria-label~"${mascarar(n.getAttribute('aria-label'), 30)}"` : '';
      linhas.push('  '.repeat(nivel) + n.tagName.toLowerCase() + attrs + cls + rotuloAria + (texto ? ` "${texto}"` : ''));
      if (nivel >= prof) return;
      Array.from(n.children).slice(0, larg).forEach(f => visitar(f, nivel + 1));
    })(el, 0);
    return linhas.join('\n');
  }

  function descreverElemento(el, loc) {
    const sel = gerarSeletor(el);
    const atributos = {};
    ATRIBUTOS_ESTAVEIS.forEach(a => { const v = el.getAttribute(a); if (v && valorSeguro(v)) atributos[a] = v; });
    const proprios = el.textContent || '';
    const pai = el.parentElement || el;
    return {
      pagina: loc.origin + mascararCaminho(loc.pathname),
      tag: el.tagName.toLowerCase(),
      seletor: sel,
      correspondencias: contar(el.ownerDocument, sel),
      atributos,
      classes: Array.from(el.classList || []).filter(classeSegura).slice(0, 5),
      texto_mascarado: mascarar(proprios, 60),
      estrutura_do_elemento: esqueleto(el, 3, 6),
      estrutura_do_pai: esqueleto(pai, 2, 5),
    };
  }

  return { mascarar, mascararCaminho, extrairItens, diagnostico, chaveDoRegistro, gerarSeletor, esqueleto, descreverElemento, valorDoCampo };
});
