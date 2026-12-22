/* Roda nas páginas dos módulos. SOMENTE LEITURA: nunca clica, digita nem envia nada na página.
   Lê os seletores declarados nos módulos (dados, não código) e entrega ao background. */
(function () {
  'use strict';
  if (window.__ghostShellAtivo) return;
  window.__ghostShellAtivo = true;
  const Lib = self.GhostShellLib;
  const TICK_MS = 5000, RECARREGAR_CONFIG_MS = 60000, FALHAS_ATE_AVISAR = 3;
  let caps = [], ultimaConfig = 0;
  const estado = {};  // colecao -> {ultima, falhas, avisado}

  function enviar(msg) {
    return new Promise(res => {
      try { chrome.runtime.sendMessage(msg, r => res(chrome.runtime.lastError ? null : r)); } catch (e) { res(null); }
    });
  }

  async function carregarConfig() {
    const r = await enviar({ tipo: 'config', url: location.href });
    if (r && r.ok) caps = r.capturas;
    ultimaConfig = Date.now();
  }

  async function rodar(cap) {
    const st = estado[cap.colecao] || (estado[cap.colecao] = { ultima: 0, falhas: 0, avisado: false });
    st.ultima = Date.now();
    let res, problema = null;
    try {
      res = Lib.extrairItens(document, cap);
      problema = Lib.diagnostico(res, cap);
    } catch (e) {
      problema = 'Seletor inválido ou erro ao ler a página: ' + (e && e.message ? e.message : e);
    }
    if (problema) {
      st.falhas++;
      if (st.falhas >= FALHAS_ATE_AVISAR && !st.avisado) {
        const r = await enviar({ tipo: 'erro', colecao: cap.colecao, erro: problema });
        if (r && r.ok) st.avisado = true;
      }
      return;
    }
    st.falhas = 0; st.avisado = false;
    await enviar({ tipo: 'dados', colecao: cap.colecao, chave: cap.chave, registros: res.registros });
  }

  async function tick() {
    if (Date.now() - ultimaConfig > RECARREGAR_CONFIG_MS) await carregarConfig();
    for (const cap of caps) {
      const st = estado[cap.colecao];
      if (!st || Date.now() - st.ultima >= cap.intervalo_s * 1000) await rodar(cap);
    }
  }

  carregarConfig().then(() => { tick(); setInterval(tick, TICK_MS); });
})();
