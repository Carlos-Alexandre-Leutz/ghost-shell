/* Chamada direta à API do Gemini, a partir do navegador. A chave vai só no cabeçalho. */
(function (raiz, fabrica) { raiz.Gemini = fabrica(); })(self, function () {
  const MODELO_PADRAO = 'gemini-2.5-flash';

  const ESQUEMA = {
    type: 'OBJECT',
    properties: {
      resposta: { type: 'STRING' },
      alteracoes: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: { caminho: { type: 'STRING' }, conteudo: { type: 'STRING' }, resumo: { type: 'STRING' } },
          required: ['caminho', 'conteudo', 'resumo'],
        },
      },
    },
    required: ['resposta'],
  };

  async function conversar({ chave, modelo, sistema, historico }) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo || MODELO_PADRAO)}:generateContent`;
    let r;
    try {
      r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sistema }] },
          contents: historico.map(m => ({ role: m.papel === 'ia' ? 'model' : 'user', parts: [{ text: m.texto }] })),
          generationConfig: { responseMimeType: 'application/json', responseSchema: ESQUEMA, temperature: 0.3 },
        }),
      });
    } catch (e) { throw new Error('Sem conexão com o Gemini. Verifique sua internet.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (j.error && j.error.message) || ('Erro ' + r.status);
      if (r.status === 400 && /API key/i.test(msg)) throw new Error('A chave do Gemini foi recusada. Confira se copiou inteira.');
      if (r.status === 403) throw new Error('Chave sem permissão (403). Crie outra no Google AI Studio.');
      if (r.status === 404) throw new Error(`Modelo "${modelo}" não encontrado. Troque o nome do modelo em Configurações.`);
      if (r.status === 429) throw new Error('Limite de uso do Gemini atingido. Espere um pouco e tente de novo.');
      throw new Error('Gemini: ' + msg);
    }
    const cand = j.candidates && j.candidates[0];
    const texto = cand && cand.content && cand.content.parts && cand.content.parts.map(p => p.text || '').join('');
    if (!texto) throw new Error('O Gemini não respondeu (talvez bloqueou o conteúdo). Reformule o pedido.');
    return interpretar(texto);
  }

  /** Modelos de texto que a chave consegue usar (generateContent), Flash primeiro. */
  async function listarModelos(chave) {
    let r;
    try { r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': chave } }); }
    catch (e) { throw new Error('Sem conexão com o Gemini. Verifique sua internet.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || ('Erro ' + r.status));
    return filtrarModelos(j.models || []);
  }

  function filtrarModelos(models) {
    const ruim = /embed|tts|image|imagen|veo|live|audio|vision|robotics|computer-use|aqa|learnlm|gemma|native/i;
    const ids = models
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => String(m.name || '').replace(/^models\//, ''))
      .filter(id => /^gemini-/.test(id) && !ruim.test(id));
    const peso = id => (/flash/.test(id) ? 0 : 1) + (/lite/.test(id) ? 0.5 : 0) + (/preview|exp/.test(id) ? 2 : 0);
    return [...new Set(ids)].sort((a, b) => peso(a) - peso(b) || b.localeCompare(a));
  }

  function interpretar(texto) {
    let o;
    try { o = JSON.parse(texto); } catch (e) {
      const m = texto.match(/\{[\s\S]*\}/);
      try { o = m ? JSON.parse(m[0]) : null; } catch (e2) { o = null; }
    }
    if (!o || typeof o !== 'object') return { resposta: texto, alteracoes: [] };
    return { resposta: String(o.resposta || ''), alteracoes: Array.isArray(o.alteracoes) ? o.alteracoes.filter(a => a && typeof a.caminho === 'string' && typeof a.conteudo === 'string') : [] };
  }

  const MODELOS_INICIAIS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-flash-latest'];

  return { conversar, interpretar, listarModelos, filtrarModelos, MODELO_PADRAO, MODELOS_INICIAIS };
});
