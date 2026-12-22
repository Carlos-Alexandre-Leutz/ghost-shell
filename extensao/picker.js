/* Modo "selecionar na página". Injetado só quando o usuário aperta o botão no popup.
   Intercepta cliques para que NADA na página seja acionado; só descreve o elemento (mascarado). */
(function () {
  'use strict';
  if (window.__ghostShellPicker) { window.__ghostShellPicker.parar(); }
  const Lib = self.GhostShellLib;
  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const raiz = host.attachShadow({ mode: 'open' });
  raiz.innerHTML = `<style>
    .caixa{position:fixed;border:2px solid #4fd1c5;background:#4fd1c522;pointer-events:none;display:none;border-radius:2px}
    .barra{position:fixed;top:10px;left:50%;transform:translateX(-50%);background:#0d1420;color:#d7e3f4;border:1px solid #4fd1c5;
      font:13px ui-monospace,Consolas,monospace;padding:8px 14px;border-radius:4px;pointer-events:auto;display:flex;gap:12px;align-items:center}
    button{font:inherit;background:#4fd1c5;color:#04201d;border:0;border-radius:3px;padding:4px 10px;cursor:pointer}
  </style><div class="caixa"></div><div class="barra"><span>GHOST SHELL · clique no que quer capturar (nada será acionado)</span><b class="n">0</b><button>Concluir</button></div>`;
  document.documentElement.append(host);
  const caixa = raiz.querySelector('.caixa'), barra = raiz.querySelector('.barra'), n = raiz.querySelector('.n');
  let enviadas = 0;

  const alvo = (e) => { const t = e.target; return t && t.nodeType === 1 && t !== host && t !== document.documentElement && t !== document.body ? t : null; };
  const nossa = (e) => e.composedPath().includes(host);

  function mover(e) {
    if (nossa(e)) return;
    const t = alvo(e);
    if (!t) { caixa.style.display = 'none'; return; }
    const r = t.getBoundingClientRect();
    Object.assign(caixa.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  }

  function bloquear(e) {
    if (nossa(e)) return;
    e.preventDefault(); e.stopImmediatePropagation();
  }

  function clicar(e) {
    if (nossa(e)) return;
    bloquear(e);
    const t = alvo(e);
    if (!t) return;
    const selecao = Lib.descreverElemento(t, location);
    chrome.runtime.sendMessage({ tipo: 'selecao', selecao }, (r) => {
      if (r && r.ok) { enviadas++; n.textContent = enviadas; }
      else alert('Ghost Shell: não consegui enviar ao painel local. Ele está aberto e pareado?');
    });
  }

  const BLOQUEAR = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick', 'contextmenu', 'submit', 'touchstart', 'touchend'];
  function tecla(e) { if (e.key === 'Escape') { e.preventDefault(); parar(); } }

  function parar() {
    window.removeEventListener('mousemove', mover, true);
    window.removeEventListener('click', clicar, true);
    BLOQUEAR.forEach(t => window.removeEventListener(t, bloquear, true));
    window.removeEventListener('keydown', tecla, true);
    host.remove();
    window.__ghostShellPicker = null;
  }

  window.addEventListener('mousemove', mover, true);
  window.addEventListener('click', clicar, true);
  BLOQUEAR.forEach(t => window.addEventListener(t, bloquear, true));
  window.addEventListener('keydown', tecla, true);
  barra.querySelector('button').addEventListener('click', parar);
  window.__ghostShellPicker = { parar };
})();
