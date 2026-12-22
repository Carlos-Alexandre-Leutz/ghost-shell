(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const CHAVE = 'ghostshell.codigo';
  const CORES = ['s1', 's2', 's3', 's4', 's5', 's6'];
  let codigo = '';
  let estado = null;
  let abaAtual = 'painel';
  let ultimoJson = '';
  let falhouRede = false;

  try { codigo = localStorage.getItem(CHAVE) || ''; } catch (e) { /* storage bloqueado */ }
  const m = /[#&]c=([A-Za-z0-9-]+)/.exec(location.hash);
  if (m) {
    codigo = m[1];
    try { localStorage.setItem(CHAVE, codigo); } catch (e) { /* ok */ }
    history.replaceState(null, '', location.pathname);  // tira o código da barra de endereços
  }

  function h(tag, attrs, ...filhos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, v);
    }
    for (const f of filhos.flat()) if (f !== null && f !== undefined && f !== false) el.append(f.nodeType ? f : document.createTextNode(String(f)));
    return el;
  }
  const NS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs, ...filhos) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k === 'class' ? 'class' : k, v);
    for (const f of filhos) if (f !== null && f !== undefined) el.append(f.nodeType ? f : document.createTextNode(String(f)));
    return el;
  }

  function aviso(msg) {
    const t = $('#aviso'); t.textContent = msg; t.hidden = false;
    clearTimeout(aviso.t); aviso.t = setTimeout(() => { t.hidden = true; }, 3500);
  }

  async function api(caminho, opts) {
    opts = opts || {};
    const r = await fetch(caminho, {
      method: opts.metodo || 'GET',
      headers: Object.assign({ 'X-Ghost-Codigo': codigo }, opts.corpo ? { 'Content-Type': 'application/json' } : {}),
      body: opts.corpo ? JSON.stringify(opts.corpo) : undefined,
    });
    if (opts.blob && r.ok) return r.blob();
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { pedirCodigo(); throw new Error('Código de pareamento inválido'); }
    if (!r.ok) throw new Error(j.erro || ('Erro ' + r.status));
    return j;
  }

  function pedirCodigo() {
    if ($('.modal')) return;
    const campo = h('input', { placeholder: 'XXXX-XXXX-XXXX', autocomplete: 'off', value: codigo });
    const ok = h('button', { class: 'primario', onclick: () => {
      codigo = campo.value.trim();
      try { localStorage.setItem(CHAVE, codigo); } catch (e) { /* ok */ }
      modal.remove(); atualizar(true);
    } }, 'Conectar');
    const modal = h('div', { class: 'modal' }, h('div', { class: 'cartao' },
      h('h3', {}, 'Código de pareamento'),
      h('p', { class: 'suave' }, 'É o código mostrado pelo instalador. Para ver de novo, abra "Codigo do Ghost Shell" no menu Iniciar do Windows.'),
      campo, ok));
    document.body.append(modal);
    campo.focus();
  }

  // ---------- gráficos ----------
  function vazioNada(msg) { return h('div', { class: 'vazio' }, msg || 'Nada conectado ainda'); }

  function graficoBarras(dados) {
    const L = 560, linhaH = 26, topo = 6, esq = 150;
    const max = Math.max(...dados.map(d => d.valor), 1);
    const svg = s('svg', { class: 'grafico', viewBox: `0 0 ${L} ${topo + dados.length * linhaH + 6}`, role: 'img' });
    dados.forEach((d, i) => {
      const y = topo + i * linhaH, w = Math.max(2, (L - esq - 60) * d.valor / max);
      const rot = d.rotulo.length > 20 ? d.rotulo.slice(0, 19) + '…' : d.rotulo;
      svg.append(s('text', { x: esq - 8, y: y + 15, 'text-anchor': 'end' }, rot),
        s('rect', { class: CORES[0], x: esq, y: y + 3, width: w, height: 16, rx: 2, opacity: .85 }),
        s('text', { x: esq + w + 6, y: y + 15 }, Agregar.formatar(d.valor)));
    });
    return svg;
  }

  function graficoLinha(dados) {
    const d = dados.slice().reverse(), L = 560, A = 200, p = 30;
    const max = Math.max(...d.map(x => x.valor), 1);
    const pts = d.map((x, i) => [p + (d.length === 1 ? (L - 2 * p) / 2 : i * (L - 2 * p) / (d.length - 1)), A - p - (A - 2 * p) * x.valor / max]);
    const svg = s('svg', { class: 'grafico', viewBox: `0 0 ${L} ${A}`, role: 'img' });
    svg.append(s('path', { class: 'linha-ref', d: `M${p} ${A - p}H${L - p}` }),
      s('path', { class: 'tracado s1', d: 'M' + pts.map(q => q.join(' ')).join('L') }));
    pts.forEach((q, i) => {
      svg.append(s('circle', { class: 's1', cx: q[0], cy: q[1], r: 3 }));
      if (d.length <= 8 || i % Math.ceil(d.length / 8) === 0)
        svg.append(s('text', { x: q[0], y: A - 10, 'text-anchor': 'middle' }, d[i].rotulo.slice(0, 10)));
    });
    return svg;
  }

  function graficoPizza(dados) {
    const total = dados.reduce((a, b) => a + Math.max(b.valor, 0), 0) || 1;
    const R = 80, r = 48, c = 100;
    const svg = s('svg', { class: 'grafico', viewBox: '0 0 200 200', role: 'img' });
    let ang = -Math.PI / 2;
    dados.slice(0, 6).forEach((d, i) => {
      const fim = ang + 2 * Math.PI * Math.max(d.valor, 0) / total * 0.9999;
      const g = (a, rr) => `${c + rr * Math.cos(a)} ${c + rr * Math.sin(a)}`;
      const grande = fim - ang > Math.PI ? 1 : 0;
      svg.append(s('path', { class: CORES[i], d: `M${g(ang, R)}A${R} ${R} 0 ${grande} 1 ${g(fim, R)}L${g(fim, r)}A${r} ${r} 0 ${grande} 0 ${g(ang, r)}Z`, stroke: 'var(--painel)', 'stroke-width': 1 }));
      ang = fim;
    });
    const caixa = h('div', {}, svg, h('div', { class: 'legenda' }, dados.slice(0, 6).map((d, i) =>
      h('span', {}, h('i', { class: 'cor-' + CORES[i] }), `${d.rotulo.slice(0, 22)} (${Agregar.formatar(d.valor)})`))));
    caixa.querySelectorAll('.legenda i').forEach((el, i) => { el.style.background = `var(--${CORES[i]})`; });
    return caixa;
  }

  async function widget(w, colecoes) {
    const col = colecoes.find(c => c.colecao === w.colecao);
    const cartao = h('div', { class: 'cartao' }, h('h3', {}, w.titulo || w.colecao));
    if (!col || col.erro || !col.total) {
      cartao.append(col && col.erro ? h('div', { class: 'erro-caixa' }, 'Captura com erro: ', col.erro) : vazioNada());
      return cartao;
    }
    let linhas;
    try { linhas = (await api('/api/dados?colecao=' + encodeURIComponent(w.colecao))).linhas; }
    catch (e) { cartao.append(h('div', { class: 'erro-caixa' }, e.message)); return cartao; }
    if (w.tipo === 'kpi') cartao.append(h('div', { class: 'kpi' }, Agregar.formatar(Agregar.calcular(linhas, w.valor || 'contagem'))));
    else if (w.tipo === 'tabela') {
      const campos = w.campos || col.campos;
      cartao.append(h('div', { class: 'rolavel' }, h('table', {}, h('thead', {}, h('tr', {}, campos.map(c => h('th', {}, c)))),
        h('tbody', {}, linhas.slice(0, w.limite || 100).map(l => h('tr', {}, campos.map(c => h('td', {}, l[c] === null || l[c] === undefined ? '' : l[c]))))))));
    } else {
      const dados = Agregar.agrupar(linhas, w.x, w.y || 'contagem', w.limite || 10);
      cartao.append(w.grafico === 'linha' ? graficoLinha(dados) : w.grafico === 'pizza' ? graficoPizza(dados) : graficoBarras(dados));
    }
    return cartao;
  }

  // ---------- telas ----------
  function fmtData(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return isNaN(d) ? iso : d.toLocaleString('pt-BR');
  }

  async function exportar(colecao) {
    try {
      const blob = await api('/api/exportar' + (colecao ? '?colecao=' + encodeURIComponent(colecao) : ''), { blob: true });
      const a = h('a', { href: URL.createObjectURL(blob), download: `ghost-shell-${colecao || 'tudo'}.xlsx` });
      document.body.append(a); a.click(); a.remove();
    } catch (e) { aviso(e.message); }
  }

  function cartaoColecao(c) {
    const velho = c.ultimo_ok && (Date.now() - new Date(c.ultimo_ok).getTime()) > Math.max(c.intervalo_s * 4, 120) * 1000;
    return h('div', { class: 'cartao' }, h('h3', {}, c.colecao),
      h('div', { class: 'meta' }, h('span', {}, 'Origem: ', h('b', {}, c.fonte)), h('span', {}, 'Registros: ', h('b', {}, c.total)), h('span', {}, 'Última atualização: ', h('b', {}, fmtData(c.ultimo_ok)))),
      c.erro ? h('div', { class: 'erro-caixa' }, h('b', {}, 'A captura falhou. '), c.erro, h('br'), 'Os dados abaixo podem estar desatualizados. O site pode ter mudado: peça ao chat para refazer os seletores.') : null,
      !c.erro && velho ? h('div', { class: 'aviso-caixa' }, 'Sem novidades há um tempo. A página de origem está aberta?') : null,
      h('button', { class: 'primario', disabled: !c.total, onclick: () => exportar(c.colecao) }, 'Exportar para Excel'));
  }

  async function telaPainel(el) {
    const cols = estado.colecoes;
    el.append(h('h2', {}, 'Visão geral'));
    if (!cols.length) {
      el.append(h('div', { class: 'grade' }, ['Mensagens por conversa', 'Atividade por dia', 'Itens por origem'].map(t =>
        h('div', { class: 'cartao' }, h('h3', {}, t), vazioNada()))));
      el.append(h('p', { class: 'suave' }, 'Abra o chat no site do Ghost Shell e diga de onde vêm os dados e como quer o gráfico. Uma nova aba aparece aqui.'));
      return;
    }
    el.append(h('div', { class: 'grade' }, cols.map(cartaoColecao)));
    if (cols.length > 1) el.append(h('p', {}, h('button', { class: 'fantasma', onclick: () => exportar(null) }, 'Exportar tudo (uma aba por coleção)')));
  }

  async function telaModulo(el, id) {
    const mod = estado.modulos.find(x => x.id === id);
    if (!mod) { el.append(vazioNada('Módulo não encontrado')); return; }
    el.append(h('h2', {}, mod.nome), mod.descricao ? h('p', { class: 'suave' }, mod.descricao) : null);
    if (mod.erro) { el.append(h('div', { class: 'erro-caixa' }, h('b', {}, 'Este módulo está com problema e foi isolado. '), mod.erro, h('br'), 'Os outros módulos continuam funcionando. Use "Desfazer" na aba Módulos ou peça ao chat para corrigir.')); return; }
    if (mod.python_erro) el.append(h('div', { class: 'erro-caixa' }, 'Erro no código Python do módulo: ', h('pre', {}, mod.python_erro)));
    if (mod.tem_python && !mod.python_aprovado) el.append(h('div', { class: 'aviso-caixa' }, 'O código Python deste módulo não está aprovado (foi alterado fora do chat) e não está rodando.'));
    const mine = estado.colecoes.filter(c => c.modulo === id);
    el.append(h('div', { class: 'grade' }, mine.map(cartaoColecao)));
    const ws = (mod.tela && mod.tela.widgets) || [];
    if (ws.length) { el.append(h('h2', {}, 'Gráficos')); const g = h('div', { class: 'grade' }); el.append(g); for (const w of ws) g.append(await widget(w, estado.colecoes)); }
  }

  function telaGestao(el) {
    el.append(h('h2', {}, 'Módulos instalados'));
    if (!estado.modulos.length) el.append(h('p', { class: 'suave' }, 'Nenhum módulo ainda.'));
    estado.modulos.forEach(m => el.append(h('div', { class: 'linha-modulo' },
      h('div', {}, h('b', {}, m.nome), m.tem_python ? h('span', { class: 'selo py' }, m.python_aprovado ? 'Python aprovado' : 'Python NÃO aprovado') : h('span', { class: 'selo' }, 'declarativo'),
        m.erro ? h('span', { class: 'selo err' }, 'com erro') : null, m.erro ? h('div', { class: 'suave' }, m.erro) : null),
      h('button', { class: 'perigo', onclick: async () => {
        if (!confirm(`Remover o módulo "${m.nome}"? Os dados capturados continuam guardados e dá para desfazer.`)) return;
        try { await api('/api/modulos/remover', { metodo: 'POST', corpo: { id: m.id } }); aviso('Módulo removido'); atualizar(true); } catch (e) { aviso(e.message); }
      } }, 'Remover'))));
    el.append(h('h2', {}, 'Histórico de alterações'));
    el.append(h('p', {}, h('button', { class: 'primario', disabled: !estado.historico.length, onclick: async () => {
      const topo = estado.historico[0];
      if (!confirm(`Desfazer a última alteração (“${topo.resumo || 'sem descrição'}”)?`)) return;
      try { await api('/api/desfazer', { metodo: 'POST', corpo: {} }); aviso('Alteração desfeita'); atualizar(true); } catch (e) { aviso(e.message); }
    } }, '↶ Desfazer última alteração')));
    estado.historico.forEach(v => el.append(h('div', { class: 'meta' }, h('span', {}, fmtData(v.quando && v.quando.replace(' ', 'T'))), h('b', {}, v.resumo || 'sem descrição'))));
    if (!estado.historico.length) el.append(h('p', { class: 'suave' }, 'Nada para desfazer.'));
  }

  async function desenhar() {
    const nav = $('#abas'), el = $('#conteudo');
    nav.replaceChildren();
    const abas = [['painel', 'Painel'], ...estado.modulos.map(m => ['m:' + m.id, m.nome + (m.erro ? ' ●' : '')]), ['gestao', 'Módulos']];
    if (!abas.some(a => a[0] === abaAtual)) abaAtual = 'painel';
    abas.forEach(([id, nome]) => nav.append(h('button', { class: 'aba' + (id === abaAtual ? ' ativa' : ''), role: 'tab', onclick: () => { abaAtual = id; desenhar(); } }, nome)));
    const novo = h('div');
    if (abaAtual === 'painel') await telaPainel(novo);
    else if (abaAtual === 'gestao') telaGestao(novo);
    else await telaModulo(novo, abaAtual.slice(2));
    el.replaceChildren(novo);
  }

  async function atualizar(forcar) {
    const st = $('#status');
    if (!codigo) { pedirCodigo(); return; }
    try {
      const novo = await api('/api/estado');
      falhouRede = false;
      st.textContent = 'conectado'; st.className = 'pilula ok';
      const j = JSON.stringify(novo);
      estado = novo;
      if (forcar || j !== ultimoJson) { ultimoJson = j; await desenhar(); }
    } catch (e) {
      st.textContent = 'sem conexão'; st.className = 'pilula ruim';
      if (!falhouRede) { falhouRede = true; $('#conteudo').replaceChildren(h('div', { class: 'erro-caixa' }, 'Não consegui falar com o servidor local: ', e.message)); }
    }
  }

  $('#btn-codigo').addEventListener('click', pedirCodigo);
  atualizar(true);
  setInterval(() => atualizar(false), 5000);
})();
