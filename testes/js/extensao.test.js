const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const Lib = require('../../extensao/lib/extrair.js');
const Agregar = require('../../servidor/ghost_shell/painel/agregar.js');

const HTML = `<div id="lista">
 <div role="listitem" class="x1n2onr6"><span title="Maria Souza">Maria Souza</span><span class="hora">12:30</span><span aria-label="3 mensagens não lidas">3</span></div>
 <div role="listitem" class="x1n2onr6"><span title="Pedro 11 99999-0000">Pedro 11 99999-0000</span><span class="hora">11:05</span><span aria-label=""></span></div>
</div>`;
const CFG = { itens: 'div[role=listitem]', chave: ['titulo'], campos: [
  { nome: 'titulo', seletor: 'span[title]', atributo: 'title' },
  { nome: 'hora', seletor: 'span.hora' },
  { nome: 'nao_lidas', seletor: 'span[aria-label]', tipo: 'numero' }] };
const doc = () => new JSDOM(HTML).window.document;

test('mascarar preserva só o formato', () => {
  assert.strictEqual(Lib.mascarar('Maria Souza'), 'Xxxxx Xxxxx');
  assert.strictEqual(Lib.mascarar('+55 11 99999-0000'), '+99 99 99999-9999');
  assert.strictEqual(Lib.mascarar('Olá, João!'), 'Xxx, Xxxx!');
  assert.ok(Lib.mascarar('a'.repeat(500)).length <= 60);
});

test('extrairItens lê campos por seletor e atributo', () => {
  const r = Lib.extrairItens(doc(), CFG);
  assert.strictEqual(r.itens, 2);
  assert.deepStrictEqual(r.registros[0], { titulo: 'Maria Souza', hora: '12:30', nao_lidas: '3' });
  assert.strictEqual(r.registros[1].nao_lidas, null);
  assert.strictEqual(Lib.diagnostico(r, CFG), null);
});

test('diagnostico acusa mudança da página (sem itens / chave vazia)', () => {
  const vazio = Lib.extrairItens(new JSDOM('<p>x</p>').window.document, CFG);
  assert.match(Lib.diagnostico(vazio, CFG), /Nenhum item encontrado/);
  const ruim = Lib.extrairItens(doc(), { ...CFG, campos: [{ nome: 'titulo', seletor: 'b.nao-existe' }, ...CFG.campos.slice(1)] });
  assert.match(Lib.diagnostico(ruim, CFG), /campos-chave/);
});

test('seletor inválido não quebra a leitura de campos', () => {
  const r = Lib.extrairItens(doc(), { ...CFG, campos: [{ nome: 'titulo', seletor: '###' }] });
  assert.strictEqual(r.registros[0].titulo, null);
});

test('descrição do elemento não vaza texto, nomes ou números', () => {
  const d = doc();
  const el = d.querySelectorAll('div[role=listitem]')[1];
  const desc = Lib.descreverElemento(el, { origin: 'https://web.whatsapp.com', pathname: '/send/5511999990000' });
  const json = JSON.stringify(desc);
  for (const segredo of ['Maria', 'Souza', 'Pedro', '0000', 'mensagens não lidas']) assert.ok(!json.includes(segredo), 'vazou: ' + segredo);
  assert.strictEqual(desc.pagina, 'https://web.whatsapp.com/send/9');
  assert.strictEqual(desc.tag, 'div');
  assert.match(desc.seletor, /role="listitem"/);
  assert.strictEqual(desc.correspondencias, 2);
  assert.match(desc.estrutura_do_elemento, /span\[role|span/);
});

test('seletor ignora classes ofuscadas (com dígitos) e ids pessoais', () => {
  const d = new JSDOM('<div data-testid="cell-frame" data-id="true_5511999990000@c.us"><b class="abc1d2">x</b></div>').window.document;
  const sel = Lib.gerarSeletor(d.querySelector('div'));
  assert.strictEqual(sel, 'div[data-testid="cell-frame"]');
  assert.ok(!Lib.gerarSeletor(d.querySelector('b')).includes('abc1d2'));
});

test('picker: captura cliques sem acionar a página e envia descrição mascarada', () => {
  const dom = new JSDOM(`<body><button id="b">Apagar Maria</button></body>`, { runScripts: 'outside-only', url: 'https://web.whatsapp.com/' });
  const w = dom.window;
  const enviados = [];
  w.chrome = { runtime: { sendMessage: (m, cb) => { enviados.push(m); cb({ ok: true }); } } };
  w.eval(fs.readFileSync(path.join(__dirname, '../../extensao/lib/extrair.js'), 'utf8'));
  w.eval(fs.readFileSync(path.join(__dirname, '../../extensao/picker.js'), 'utf8'));
  let acionou = false;
  w.document.getElementById('b').addEventListener('click', () => { acionou = true; });
  w.document.getElementById('b').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
  assert.strictEqual(acionou, false, 'o clique chegou à página');
  assert.strictEqual(enviados.length, 1);
  assert.ok(!JSON.stringify(enviados[0]).includes('Maria'));
  assert.strictEqual(enviados[0].selecao.texto_mascarado, 'Xxxxxx Xxxxx');
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.strictEqual(w.__ghostShellPicker, null);
});

test('agregações do painel', () => {
  const ls = [{ n: 'a', v: 2 }, { n: 'a', v: '3' }, { n: 'b', v: 10 }, { n: null, v: 1 }];
  assert.deepStrictEqual(Agregar.agrupar(ls, 'n', 'contagem'), [{ rotulo: 'a', valor: 2 }, { rotulo: 'b', valor: 1 }, { rotulo: '(vazio)', valor: 1 }]);
  assert.strictEqual(Agregar.calcular(ls, 'soma:v'), 16);
  assert.strictEqual(Agregar.calcular(ls, 'media:v'), 4);
  assert.strictEqual(Agregar.calcular([], 'soma:v'), 0);
});

test('manifest da extensão: sem permissões amplas fixas e sem código remoto', () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '../../extensao/manifest.json'), 'utf8'));
  assert.strictEqual(m.manifest_version, 3);
  assert.deepStrictEqual(m.host_permissions, ['http://127.0.0.1/*', 'https://web.whatsapp.com/*']);
  assert.ok(!JSON.stringify(m).includes('unsafe-eval'));
  for (const f of ['content.js', 'background.js', 'picker.js', 'lib/extrair.js']) {
    const src = fs.readFileSync(path.join(__dirname, '../../extensao', f), 'utf8');
    assert.ok(!/\beval\(|new Function\(|\.click\(\)|\.submit\(\)|\.dispatchEvent\(/.test(src), `${f} usa algo proibido`);
  }
});

test('lista de modelos do Gemini: só texto, Flash primeiro, sem embeddings/imagem', () => {
  global.self = global;
  delete require.cache[require.resolve('../../docs/assets/gemini.js')];
  require('../../docs/assets/gemini.js');
  const gen = ['generateContent'];
  const ids = global.Gemini.filtrarModelos([
    { name: 'models/gemini-2.5-pro', supportedGenerationMethods: gen },
    { name: 'models/gemini-2.5-flash', supportedGenerationMethods: gen },
    { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: gen },
    { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-2.5-flash-image', supportedGenerationMethods: gen },
    { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: gen },
    { name: 'models/gemma-3-27b-it', supportedGenerationMethods: gen },
  ]);
  assert.deepStrictEqual(ids, ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro']);
});
