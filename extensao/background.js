/* Service worker: fala com o servidor local (127.0.0.1), evita reenvio de registros iguais
   e registra scripts de leitura nos sites que o usuário permitiu. Não executa código baixado. */
'use strict';
const BASE = 'http://127.0.0.1:47831';

async function codigo() {
  const { codigo } = await chrome.storage.local.get('codigo');
  return codigo || '';
}

async function api(caminho, metodo, corpo) {
  const c = await codigo();
  if (!c) return { ok: false, erro: 'Sem código de pareamento. Abra o ícone da extensão.' };
  try {
    const r = await fetch(BASE + caminho, {
      method: metodo || 'GET',
      headers: Object.assign({ 'X-Ghost-Codigo': c }, corpo ? { 'Content-Type': 'application/json' } : {}),
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    return Object.assign({ ok: r.ok, status: r.status }, j);
  } catch (e) {
    return { ok: false, offline: true, erro: 'Servidor local fora do ar' };
  }
}

function casa(padrao, url) {
  // padrão tipo https://host/caminho/*  (já validado pelo servidor)
  const re = new RegExp('^' + padrao.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
  return re.test(url);
}

async function enviarDados(msg) {
  const chaves = msg.chave;
  const sessao = await chrome.storage.session.get('vistos');
  const vistos = sessao.vistos || {};
  const memo = vistos[msg.colecao] || {};
  const novos = [], proximo = {};
  for (const reg of msg.registros) {
    const k = JSON.stringify(chaves.map(c => reg[c]));
    const h = JSON.stringify(reg);
    proximo[k] = h;
    if (memo[k] !== h) novos.push(reg);
  }
  if (!novos.length) return api('/api/captura/vazio', 'POST', { colecao: msg.colecao });
  const r = await api('/api/ingest', 'POST', { colecao: msg.colecao, registros: novos.slice(0, 500) });
  if (r.ok) {
    vistos[msg.colecao] = Object.assign(memo, proximo);
    await chrome.storage.session.set({ vistos });
  }
  return r;
}

async function registrarSite(padrao) {
  const id = 'gs-' + padrao.replace(/[^a-z0-9]/gi, '_');
  const ja = await chrome.scripting.getRegisteredContentScripts({ ids: [id] }).catch(() => []);
  if (ja.length) return;
  await chrome.scripting.registerContentScripts([{
    id, matches: [padrao], js: ['lib/extrair.js', 'content.js'], runAt: 'document_idle', persistAcrossSessions: true,
  }]);
}

chrome.runtime.onMessage.addListener((msg, remetente, responder) => {
  (async () => {
    switch (msg.tipo) {
      case 'config': {
        const r = await api('/api/capturas');
        if (!r.ok) return responder({ ok: false });
        return responder({ ok: true, capturas: r.capturas.filter(c => c.sites.some(s => casa(s, msg.url))) });
      }
      case 'dados': return responder(await enviarDados(msg));
      case 'erro': return responder(await api('/api/captura/erro', 'POST', { colecao: msg.colecao, erro: msg.erro }));
      case 'selecao': return responder(await api('/api/selecoes', 'POST', msg.selecao));
      case 'status': {
        const p = await api('/api/pareamento');
        return responder({ ok: p.ok, status: p.status, offline: p.offline, temCodigo: !!(await codigo()) });
      }
      case 'capturas': return responder(await api('/api/capturas'));
      case 'registrar-site': await registrarSite(msg.padrao); return responder({ ok: true });
      default: return responder({ ok: false });
    }
  })();
  return true;  // resposta assíncrona
});

chrome.runtime.onInstalled.addListener(() => { chrome.storage.session.setAccessLevel && chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {}); });
