/* Mascaramento do que sai do navegador rumo ao Gemini. */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.Mascara = api;
})(typeof self !== 'undefined' ? self : this, function () {
  /** Troca telefones, e-mails, CPFs, links e códigos longos que o usuário digitou sem querer. */
  function mascararSensivel(texto) {
    let n = 0;
    const marca = (re, rotulo) => { texto = texto.replace(re, () => { n++; return rotulo; }); };
    marca(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]');
    marca(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[cpf]');
    marca(/(\+?\d[\d\s().-]{7,}\d)/g, '[número]');
    marca(/https?:\/\/\S+/g, (m) => '[link]');
    marca(/\b[A-Za-z0-9_-]{32,}\b/g, '[código]');
    return { texto, trocas: n };
  }
  return { mascararSensivel };
});
