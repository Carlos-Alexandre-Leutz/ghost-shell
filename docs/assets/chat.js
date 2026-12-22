(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const LS = { chave: 'ghostshell.gemini.chave', modelo: 'ghostshell.gemini.modelo', codigo: 'ghostshell.codigo', lembrar: 'ghostshell.lembrar' };
  const cfg = { chave: '', modelo: Gemini.MODELO_PADRAO, codigo: '', lembrar: true };
  const historico = [];       // {papel:'voce'|'ia', texto}
  let anexos = [];            // seleções da página (já mascaradas) a enviar junto
  let ocupado = false;

  // ---- armazenamento (chave só neste navegador) ----
  function lerArmazenado(k) { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k) ?? ''; } catch (e) { return ''; } }
  function carregar() {
    cfg.chave = lerArmazenado(LS.chave); cfg.codigo = lerArmazenado(LS.codigo);
    cfg.modelo = lerArmazenado(LS.modelo) || Gemini.MODELO_PADRAO;
    cfg.lembrar = lerArmazenado(LS.lembrar) !== '0';
  }
  function salvar() {
    try {
      [localStorage, sessionStorage].forEach(a => { a.removeItem(LS.chave); a.removeItem(LS.codigo); });
      const alvo = cfg.lembrar ? localStorage : sessionStorage;
      alvo.setItem(LS.chave, cfg.chave); alvo.setItem(LS.codigo, cfg.codigo);
      localStorage.setItem(LS.modelo, cfg.modelo); localStorage.setItem(LS.lembrar, cfg.lembrar ? '1' : '0');
    } catch (e) { /* armazenamento bloqueado: segue só na memória */ }
  }

  function h(tag, attrs, ...filhos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== false && v != null) el.setAttribute(k, v);
    }
    for (const f of filhos.flat()) if (f != null && f !== false) el.append(f.nodeType ? f : document.createTextNode(String(f)));
    return el;
  }
  const msgs = () => $('#mensagens');
  function adicionar(classe, ...conteudo) {
    const el = h('div', { class: 'msg ' + classe }, ...conteudo);
    msgs().append(el); msgs().scrollTop = msgs().scrollHeight; return el;
  }
  function local(caminho, o) { return Local.chamar(caminho, Object.assign({ codigo: cfg.codigo }, o || {})); }

  // ---- modelos ----
  function preencherModelos(ids, escolhido) {
    const sel = $('#modelo');
    const lista = [...new Set([escolhido, ...ids].filter(Boolean))];
    sel.replaceChildren(...lista.map(id => h('option', { value: id }, id + (id === Gemini.MODELO_PADRAO ? ' (padrão)' : ''))));
    sel.value = escolhido;
  }
  async function atualizarModelos(silencioso) {
    const chave = $('#chave').value.trim() || cfg.chave;
    if (!chave) { if (!silencioso) adicionar('sistema', 'Cole a chave do Gemini para listar os modelos.'); return; }
    const atual = $('#modelo').value || cfg.modelo;
    try {
      const ids = await Gemini.listarModelos(chave);
      if (!ids.length) throw new Error('A chave não listou nenhum modelo de texto.');
      const salvo = lerArmazenado(LS.modelo);
      let alvo = ids.includes(salvo) ? salvo : ids.includes(Gemini.MODELO_PADRAO) ? Gemini.MODELO_PADRAO : (ids.find(i => /flash/.test(i)) || ids[0]);
      if (ids.includes(atual) && salvo) alvo = atual;
      preencherModelos(ids, alvo);
      $('#dica-modelos').textContent = `${ids.length} modelos disponíveis para a sua chave.`;
    } catch (e) { if (!silencioso) adicionar('sistema', e.message); }
  }

  // ---- conexão ----
  async function testar() {
    const st = $('#estado-local');
    st.textContent = 'testando…'; st.className = 'pilula';
    try {
      if (!(await Local.ping())) throw Object.assign(new Error('Painel local fora do ar'), { rede: true });
      await local('/api/pareamento');
      st.textContent = 'painel local: conectado'; st.className = 'pilula ok'; return true;
    } catch (e) {
      st.textContent = e.rede ? 'painel local: fora do ar' : 'painel local: código recusado'; st.className = 'pilula ruim';
      adicionar('sistema', e.message); return false;
    }
  }

  // ---- diff simples por linhas ----
  function diffLinhas(antes, depois) {
    const a = antes.split('\n'), b = depois.split('\n');
    const n = a.length, m = b.length;
    if (n * m > 160000) return b.map(l => ['+', l]);
    const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    const out = []; let i = 0, j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { out.push([' ', a[i]]); i++; j++; }
      else if (t[i + 1][j] >= t[i][j + 1]) { out.push(['-', a[i++]]); } else { out.push(['+', b[j++]]); }
    }
    while (i < n) out.push(['-', a[i++]]); while (j < m) out.push(['+', b[j++]]);
    return out;
  }
  function blocoDiff(antes, depois) {
    const pre = h('pre', { class: 'diff' });
    const linhas = antes == null ? depois.split('\n').map(l => ['+', l]) : diffLinhas(antes, depois);
    linhas.forEach(([t, l]) => pre.append(h('div', { class: t === '+' ? 'mais' : t === '-' ? 'menos' : 'igual' }, (t === ' ' ? '  ' : t + ' ') + l)));
    return pre;
  }

  // ---- proposta de alteração ----
  async function mostrarProposta(alteracoes, resposta) {
    const lista = h('div');
    let temPython = false;
    const validas = [];
    for (const a of alteracoes) {
      if (!/^[a-z][a-z0-9_]{1,30}\/(manifest\.json|tela\.json|modulo\.py)$/.test(a.caminho)) {
        lista.append(h('div', { class: 'caixa erro' }, `Ignorei um arquivo com caminho não permitido: ${a.caminho}`)); continue;
      }
      let atual = null;
      try { atual = (await local('/api/arquivo?caminho=' + encodeURIComponent(a.caminho))).conteudo; } catch (e) { /* sem versão anterior */ }
      const py = a.caminho.endsWith('.py'); temPython = temPython || py;
      validas.push(a);
      lista.append(h('div', { class: 'arquivo' },
        h('span', { class: 'nome' }, a.caminho), h('span', { class: 'selo ' + (py ? 'py' : atual == null ? 'novo' : 'alt') }, py ? 'código Python' : atual == null ? 'novo' : 'alterado'),
        a.resumo ? h('div', { class: 'selo' }, a.resumo) : null, blocoDiff(atual, a.conteudo)));
    }
    if (!validas.length) return;
    const confirma = h('input', { type: 'checkbox', id: 'ck-py' });
    const aplicar = h('button', { class: 'btn', disabled: temPython }, 'Aplicar no painel');
    confirma.addEventListener('change', () => { aplicar.disabled = !confirma.checked; });
    const caixa = h('div', { class: 'proposta' }, h('h3', {}, 'Isto vai mudar no seu painel'), lista,
      temPython ? h('div', { class: 'caixa erro' }, h('b', {}, 'Atenção: este módulo inclui código Python. '),
        'Ele roda no seu computador com as suas permissões e não fica preso à pasta de módulos. Leia o código acima e só continue se entender e confiar.',
        h('div', {}, confirma, h('label', { for: 'ck-py', style: 'display:inline;margin-left:6px' }, 'Li o código e quero aplicar'))) : h('div', { class: 'caixa ok' }, 'Somente configuração declarativa (sem código).'),
      h('div', { class: 'linha-botoes' }, aplicar, h('button', { class: 'btn fantasma', onclick: () => caixa.replaceWith(h('div', { class: 'msg sistema' }, 'Proposta descartada.')) }, 'Descartar')));
    aplicar.addEventListener('click', async () => {
      aplicar.disabled = true;
      try {
        const r = await local('/api/aplicar', { metodo: 'POST', corpo: { alteracoes: validas.map(a => ({ caminho: a.caminho, conteudo: a.conteudo })), confirmar_python: temPython && confirma.checked, resumo: validas[0].resumo || resposta.slice(0, 120) } });
        caixa.replaceWith(h('div', { class: 'msg sistema' }, `Aplicado: ${r.modulos.join(', ')}. Veja a nova aba no painel local. `,
          h('a', { href: Local.BASE + '/', target: '_blank', rel: 'noopener' }, 'Abrir painel'), ' · ',
          h('a', { href: '#', onclick: (e) => { e.preventDefault(); desfazer(); } }, 'Desfazer')));
      } catch (e) { aplicar.disabled = false; adicionar('sistema', 'Não apliquei: ' + e.message); }
    });
    msgs().append(caixa); msgs().scrollTop = msgs().scrollHeight;
  }

  async function desfazer() {
    try { const r = await local('/api/desfazer', { metodo: 'POST', corpo: {} }); adicionar('sistema', `Desfeito: ${r.desfeito.resumo || 'última alteração'}.`); }
    catch (e) { adicionar('sistema', e.message); }
  }

  // ---- seleções da extensão ----
  async function trazerSelecao() {
    try {
      const { selecoes } = await local('/api/selecoes');
      if (!selecoes.length) { adicionar('sistema', 'Nenhuma seleção. Na página desejada, clique no ícone da extensão > "Selecionar na página" e clique no que quer capturar.'); return; }
      anexos = selecoes.map(s => ({ id: s.id, texto: `Seleção ${s.id} em ${s.pagina}\n- elemento: <${s.tag}> seletor sugerido: ${s.seletor} (${s.correspondencias} correspondência(s) na página)\n- atributos: ${JSON.stringify(s.atributos)}; classes: ${(s.classes || []).join(' ')}\n- texto (mascarado): ${s.texto_mascarado}\n- estrutura do elemento:\n${s.estrutura_do_elemento}\n- estrutura do pai:\n${s.estrutura_do_pai}` }));
      desenharAnexos();
    } catch (e) { adicionar('sistema', e.message); }
  }
  function desenharAnexos() {
    const alvo = $('#anexos'); alvo.replaceChildren();
    if (!anexos.length) return;
    alvo.append(h('div', { class: 'anexo' }, `${anexos.length} seleção(ões) da página serão enviadas ao Gemini (já mascaradas): `,
      h('a', { href: '#', onclick: (e) => { e.preventDefault(); anexos = []; desenharAnexos(); } }, 'remover'),
      h('pre', {}, anexos.map(a => a.texto).join('\n\n'))));
  }

  // ---- envio ----
  async function enviar() {
    if (ocupado) return;
    const caixa = $('#texto'); const bruto = caixa.value.trim();
    if (!bruto) return;
    if (!cfg.chave) { $('#config').open = true; adicionar('sistema', 'Cole sua chave do Gemini em Configurações primeiro.'); return; }
    const { texto: limpo, trocas } = Mascara.mascararSensivel(bruto);
    const anexoTexto = anexos.length ? '\n\n[SELEÇÕES DA PÁGINA — estrutura mascarada]\n' + anexos.map(a => a.texto).join('\n\n') : '';
    const enviado = limpo + anexoTexto;
    caixa.value = '';
    adicionar('voce', limpo);
    if (trocas) adicionar('sistema', `Por segurança, troquei ${trocas} trecho(s) que pareciam número, e-mail ou link antes de enviar ao Gemini.`);
    historico.push({ papel: 'voce', texto: enviado });
    $('#enviado').replaceChildren(h('summary', {}, 'Ver exatamente o que foi enviado ao Gemini nesta mensagem'), h('pre', {}, enviado));
    const idsAnexos = anexos.map(a => a.id); anexos = []; desenharAnexos();
    ocupado = true; $('#enviar').disabled = true;
    const espera = adicionar('sistema', 'pensando…');
    try {
      let modulos = [];
      try { modulos = (await local('/api/estado')).modulos.map(m => ({ id: m.id, nome: m.nome, descricao: m.descricao, erro: m.erro, tem_python: m.tem_python, fontes: m.fontes, tela: m.tela })); } catch (e) { /* segue sem contexto */ }
      const r = await Gemini.conversar({ chave: cfg.chave, modelo: cfg.modelo, sistema: PromptGhost.montar(modulos), historico: historico.slice(-14) });
      espera.remove();
      historico.push({ papel: 'ia', texto: r.resposta + (r.alteracoes.length ? `\n[propôs ${r.alteracoes.length} arquivo(s)]` : '') });
      adicionar('ia', r.resposta);
      if (r.alteracoes.length) await mostrarProposta(r.alteracoes, r.resposta);
      if (idsAnexos.length) { try { await local('/api/selecoes', { metodo: 'DELETE' }); } catch (e) { /* ok */ } }
    } catch (e) { espera.remove(); adicionar('sistema', e.message); historico.pop(); }
    finally { ocupado = false; $('#enviar').disabled = false; caixa.focus(); }
  }

  // ---- inicialização ----
  function init() {
    carregar();
    $('#chave').value = cfg.chave; $('#codigo').value = cfg.codigo; preencherModelos(Gemini.MODELOS_INICIAIS, cfg.modelo); $('#lembrar').checked = cfg.lembrar;
    if (!cfg.chave || !cfg.codigo) $('#config').open = true;
    $('#salvar').addEventListener('click', async () => {
      cfg.chave = $('#chave').value.trim(); cfg.codigo = $('#codigo').value.trim();
      cfg.modelo = $('#modelo').value || Gemini.MODELO_PADRAO; cfg.lembrar = $('#lembrar').checked; salvar();
      if (await testar()) adicionar('sistema', 'Configurações salvas neste navegador.');
    });
    $('#atualizar-modelos').addEventListener('click', () => atualizarModelos(false));
    $('#modelo').addEventListener('change', () => { cfg.modelo = $('#modelo').value; try { localStorage.setItem(LS.modelo, cfg.modelo); } catch (e) { /* ok */ } });
    if (cfg.chave) atualizarModelos(true);
    $('#esquecer').addEventListener('click', () => { cfg.chave = ''; cfg.codigo = ''; salvar(); $('#chave').value = ''; $('#codigo').value = ''; adicionar('sistema', 'Chave e código apagados deste navegador.'); });
    $('#enviar').addEventListener('click', enviar);
    $('#texto').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); enviar(); } });
    $('#selecao').addEventListener('click', trazerSelecao);
    $('#desfazer').addEventListener('click', desfazer);
    adicionar('ia', 'Oi! Diga de onde vêm os dados (por exemplo, o WhatsApp Web), quais você quer e como quer o gráfico. Eu preparo a mudança, mostro o que vai alterar e só aplico depois do seu clique.');
    if (cfg.codigo) testar();
  }
  init();
})();
