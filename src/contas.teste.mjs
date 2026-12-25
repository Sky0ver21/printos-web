// Troca de conta e migracao na tela de verdade, com docs/ gerado.   node build.mjs && node --test src/contas.teste.mjs
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {abrir, dorme} from 'file:///C:/PrintOS-Cinema-dev/testes/navegador.mjs';

const DOCS = path.resolve(import.meta.dirname, '../docs'), TIPO = {html: 'text/html', js: 'text/javascript', css: 'text/css', webmanifest: 'application/manifest+json', woff2: 'font/woff2'};
let n, s, url;
before(async () => {
  s = http.createServer((q, r) => { const f = path.join(DOCS, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(DOCS) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end(); r.writeHead(200, {'Content-Type': TIPO[path.extname(f).slice(1)] || 'application/octet-stream'}); fs.createReadStream(f).pipe(r); });
  await new Promise(ok => s.listen(0, '127.0.0.1', ok)); url = `http://127.0.0.1:${s.address().port}/app.html`; n = await abrir();
});
after(async () => { await n?.fechar(); s?.closeAllConnections(); s?.close(); });

const VELHO = {printos_hist: JSON.stringify([{id: 'v1', date: '01/12/2026', name: 'Vaso antigo', client: 'Cliente da Ana', qty: 1, unit: 10, total: 10, profit: 5, grams: 50, text: 'x', used: false}]), printos_stock: JSON.stringify([{id: 'c1', name: 'PLA da Ana', g: 800}]), printos_brand: JSON.stringify({name: 'Loja da Ana', contact: '', days: 7}), printos: JSON.stringify({machines: ['ender3'], cw: 220, cd: 220, ch: 250, material: 'PLA', nozzle: 220, bed: 85, done: true, escolheu: true, quote: {kg: 77}})};
const pronta = p => p.ate(() => window.__app && document.getElementById('acctBox').children.length);
async function nova(guardado = {}, contexto) {
  const p = await n.pagina({contexto}); await p.ir(url.replace('app.html', 'manifest.webmanifest'));
  await p.js(g => { for (const k in g) localStorage.setItem(k, g[k]); }, guardado); await p.ir(url); await pronta(p); return p;
}
const clica = (p, id) => p.js(i => document.getElementById(i).click(), id);
async function conta(p, modo, nome) {
  await clica(p, 'btnLogin'); await p.js((modo, nome) => { const $ = i => document.getElementById(i); $(modo).click(); $('aName').value = nome; $('aEmail').value = nome + '@x.com'; $('aPass').value = 'segredo1'; $('aGo').click(); }, modo, nome);
  await p.ate(() => document.getElementById('chipAcct') && document.getElementById('mAuth').classList.contains('hide'), 15000, 'entrar');
}
async function sai(p) { await clica(p, 'chipAcct'); await clica(p, 'acOut'); await dorme(300); await p.ate(() => window.__app && document.getElementById('btnLogin'), 15000, 'sair'); }
const ve = p => p.js(() => { const $ = i => document.getElementById(i), abre = g => document.querySelector(`#menu [data-go=${g}]`).click(); abre('hist'); abre('stock'); const r = $('histList').textContent + ' | ' + $('stockList').textContent; document.querySelectorAll('.modal').forEach(m => m.classList.add('hide')); return r; });
const kg = p => p.js(() => { const $ = i => document.getElementById(i); $('btnManual').click(); $('manName').value = 'T'; $('manH').value = 1; $('manG').value = 10; $('manGo').click(); return +document.querySelector('[data-q=kg]').value; });
const janela = p => p.erros.filter(e => !/^JANELA|favicon\.ico/.test(e));

test('sem conta vê o antigo, a conta nova leva, a segunda conta não vê, e a primeira reencontra tudo', {timeout: 50000}, async () => {
  const p = await nova(VELHO); assert.match(await ve(p), /Vaso antigo.*PLA da Ana/s); await conta(p, 'tabUp', 'ana'); assert.match(await ve(p), /Vaso antigo.*PLA da Ana/s); assert.equal(await kg(p), 77);
  await sai(p); assert.doesNotMatch(await ve(p), /Vaso|Ana/); await conta(p, 'tabUp', 'bia'); assert.doesNotMatch(await ve(p), /Vaso|Ana/); assert.notEqual(await kg(p), 77);
  await p.js(() => { const $ = i => document.getElementById(i); $('qsave').click(); $('spName').value = 'PETG da Bia'; $('spG').value = 900; $('spAdd').click(); }); assert.match(await ve(p), /T.*PETG da Bia/s);
  await sai(p); await conta(p, 'tabIn', 'ana'); const v = await ve(p); assert.match(v, /Vaso antigo.*PLA da Ana/s); assert.doesNotMatch(v, /Bia/); assert.equal(await kg(p), 77);
  for (const k of ['printos_hist', 'printos_stock', 'printos_brand']) assert.equal(await p.js(k => localStorage.getItem(k), k), VELHO[k], k); assert.equal(await p.js(() => JSON.parse(localStorage.printos).quote.kg), 77);
  assert.deepEqual(janela(p), []); await p.fechar();
});
test('duas abas: sair e trocar de conta em uma limpa a outra', {timeout: 50000}, async () => {
  const p = await nova(VELHO); await conta(p, 'tabUp', 'ana'); const q = await nova({}, p.contexto); await q.js(() => document.querySelector('#menu [data-go=hist]').click()); assert.match(await q.js(() => document.getElementById('histList').textContent), /Vaso antigo/);
  await sai(p); await conta(p, 'tabUp', 'bia'); await dorme(500); await q.ate(() => window.__app && /^bia/.test(document.getElementById('chipAcct')?.textContent), 15000, 'a outra aba acompanha'); assert.doesNotMatch(await q.js(() => document.getElementById('histList').textContent), /Vaso/); assert.doesNotMatch(await ve(q), /Vaso|Ana/); assert.deepEqual([...janela(p), ...janela(q)], []); await p.fechar(); await q.fechar();
});
test('trocar de conta não devolve fatiamento do dia nem vaga de G-code', {timeout: 50000}, async () => {
  const p = await nova(VELHO); await conta(p, 'tabUp', 'ana'); await p.js(() => { const A = window.__app.A; A.consume(); A.consume(); A.contaGcode(2); }); const le = () => p.js(() => { const s = window.__app.A.status(); return [s.used, s.gcodeLeft]; }); assert.deepEqual(await le(), [2, 0]);
  await sai(p); await conta(p, 'tabUp', 'bia'); assert.deepEqual(await le(), [0, 2]); await sai(p); await conta(p, 'tabIn', 'ana'); assert.deepEqual(await le(), [2, 0]); await p.recarregar(); await pronta(p); assert.deepEqual(await le(), [2, 0]); await p.fechar();
});
test('atualizou sem estar na conta: ao entrar pergunta; recusar não mistura nem apaga, aceitar traz', {timeout: 50000}, async () => {
  const p = await nova(); await conta(p, 'tabUp', 'ana'); await sai(p); await p.js(g => { for (const k in g) localStorage.setItem(k, g[k]); }, VELHO); await p.recarregar(); await pronta(p); assert.match(await ve(p), /Vaso antigo/);
  await p.js(() => { window.confirm = m => { window.__perguntou = m; return false; }; }); await conta(p, 'tabIn', 'ana'); assert.match(await p.js('window.__perguntou'), /Trazer para a conta de ana/); assert.doesNotMatch(await ve(p), /Vaso/);
  await p.recarregar(); await pronta(p); await sai(p); assert.match(await ve(p), /Vaso antigo/); await conta(p, 'tabIn', 'ana'); assert.match(await ve(p), /Vaso antigo.*PLA da Ana/s); await p.fechar();
});
