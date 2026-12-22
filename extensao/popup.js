'use strict';
const $ = (s) => document.querySelector(s);
const PAINEL = 'http://127.0.0.1:47831/';

function msg(m) { return new Promise(r => chrome.runtime.sendMessage(m, x => r(x || null))); }

async function atualizar() {
  const st = await msg({ tipo: 'status' });
  const el = $('#estado');
  $('#pareamento').hidden = !!(st && st.ok);
  $('#acoes').hidden = !(st && st.ok);
  if (!st || st.offline) { el.textContent = 'Servidor local fora do ar. Reinicie o Windows ou abra o atalho Ghost Shell.'; el.className = 'estado ruim'; $('#pareamento').hidden = false; $('#acoes').hidden = true; return; }
  if (!st.temCodigo) { el.textContent = 'Não pareado. Digite o código do instalador.'; el.className = 'estado'; return; }
  if (!st.ok) { el.textContent = 'Código recusado. Confira o código.'; el.className = 'estado ruim'; return; }
  el.textContent = 'Conectado ao painel local'; el.className = 'estado ok';
  await listarSites();
}

async function listarSites() {
  const r = await msg({ tipo: 'capturas' });
  const alvo = $('#sites'); alvo.replaceChildren();
  const sites = [...new Set(((r && r.capturas) || []).flatMap(c => c.sites))];
  if (!sites.length) { alvo.textContent = 'Nenhum módulo pede sites ainda.'; return; }
  for (const s of sites) {
    const linha = document.createElement('div'); linha.className = 'site';
    const nome = document.createElement('span'); nome.textContent = s.replace('https://', '');
    const b = document.createElement('button');
    const ja = s.startsWith('https://web.whatsapp.com/') || await chrome.permissions.contains({ origins: [s] });
    b.textContent = ja ? 'ativo' : 'Permitir'; b.disabled = ja;
    b.addEventListener('click', async () => {
      const ok = await chrome.permissions.request({ origins: [s] });  // precisa do clique do usuário
      if (ok) { await msg({ tipo: 'registrar-site', padrao: s }); listarSites(); }
    });
    linha.append(nome, b); alvo.append(linha);
  }
}

$('#salvar').addEventListener('click', async () => {
  await chrome.storage.local.set({ codigo: $('#codigo').value.trim() });
  atualizar();
});
$('#trocar').addEventListener('click', async () => { await chrome.storage.local.remove('codigo'); atualizar(); });
$('#painel').addEventListener('click', () => chrome.tabs.create({ url: PAINEL }));
$('#selecionar').addEventListener('click', async () => {
  const [aba] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!aba) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ['lib/extrair.js', 'picker.js'] });  // activeTab: vale por este clique
    window.close();
  } catch (e) { $('#estado').textContent = 'Não consigo selecionar nesta página (' + e.message + ')'; $('#estado').className = 'estado ruim'; }
});
atualizar();
