// Fatiamento de verdade na tela: uma mesa igual ao de antes, e dividido em mesas.   node build.mjs && node --test src/mesas.tela.teste.mjs
//   VELHO=<pasta com app.html e app.js antigos>  compara o G-code padrao byte a byte.
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {abrir} from 'file:///C:/PrintOS-Cinema-dev/testes/navegador.mjs';
const DOCS = path.resolve(import.meta.dirname, '../docs'), TIPO = {html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', wasm: 'application/wasm', webmanifest: 'application/manifest+json'};
const caixa = (a, b) => { const v = i => [i & 1 ? b[0] : a[0], i & 2 ? b[1] : a[1], i & 4 ? b[2] : a[2]]; return [[0,2,3],[0,3,1],[4,5,7],[4,7,6],[0,1,5],[0,5,4],[2,6,7],[2,7,3],[0,4,6],[0,6,2],[1,3,7],[1,7,5]].flatMap(f => f.flatMap(v)); };
const stl = t => { const n = t.length / 9, b = Buffer.alloc(84 + n * 50); b.writeUInt32LE(n, 80); for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) b.writeFloatLE(t[i * 9 + k], 84 + i * 50 + 12 + k * 4); return b; };
const arq = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mesas-')), 'kit.stl'); fs.writeFileSync(arq, stl([...caixa([0,0,0],[20,15,4]), ...caixa([30,0,0],[40,10,6]), ...caixa([0,25,0],[15,40,3])]));
let n, s, base, velho = false;
before(async () => {
  s = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1), v = velho && process.env.VELHO && path.join(process.env.VELHO, p), f = v && fs.existsSync(v) ? v : path.join(DOCS, p); if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end(); r.writeHead(200, {'Content-Type': TIPO[path.extname(f).slice(1)] || 'application/octet-stream', 'Cache-Control': 'no-store'}); fs.createReadStream(f).pipe(r); });
  await new Promise(ok => s.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${s.address().port}/`; n = await abrir();
});
after(async () => { await n?.fechar(); s?.closeAllConnections(); s?.close(); });
async function fatia(modo) {
  const p = await n.pagina({largura: 837, altura: 1338}); await p.ir(base + 'manifest.webmanifest'); await p.js(() => { localStorage.clear(); localStorage.printos_users = JSON.stringify({t: {name: 'Teste', email: 't', plan: 'premium'}}); localStorage.printos_session = 't'; }); await p.ir(base + 'app.html'); await p.ate(() => window.__app && document.getElementById('acctBox').children.length, 15000);
  await p.js(() => { document.querySelector('#machGrid input[data-m=ender3v3se]').click(); __app.setAns({finish: false, pretty: false, speed: 'normal', strong: false, support: 'tree'}); document.getElementById('btnRec').disabled = false; document.getElementById('btnRec').click(); __app.show(4); });
  await p.arquivos('#file', [arq]); await p.ate(() => __app.state.model && __app.state.plates?.length && document.getElementById('bedSel').options.length, 20000);
  if (modo) await p.ate(() => !document.getElementById('mesasBox').classList.contains('hide'), 10000, 'a opção de mesas');
  const tela = modo ? await p.js(async m => { const $ = i => document.getElementById(i); $('modoMesas').value = 'dividir'; $('modoMesas').onchange(); if (m === 'uma') { $('umaMesa').checked = true; $('umaMesa').onchange(); } await new Promise(q => setTimeout(q, 700)); return {abas: $('abasMesas').children.length, aviso: $('avisoMesas').textContent, lado: document.documentElement.scrollWidth - innerWidth}; }, modo) : null;
  if (process.env.FOTO && modo) { await p.js(() => document.getElementById('mesasBox').scrollIntoView({block: 'center'})); await p.foto(process.env.FOTO + `mesas-${modo}.png`); }
  await p.js(() => document.getElementById('btnSlice').click()); await p.ate(() => __app.jobs.length && __app.jobs.every(j => j.ok || j.err || j.error) && !document.getElementById('btnSlice').disabled, 60000, 'fatiar');
  const r = await p.js(() => ({jobs: __app.jobs.map(j => ({ok: j.ok, nome: j.fname, mesa: j.plateName, erro: j.error, pecas: j.pieces, g: j.grams, min: j.minutes, cod: new TextDecoder().decode(j.g8)})), txt: document.getElementById('jobs')?.innerText.slice(0, 700) || ''}));
  if (process.env.FOTO) await p.foto(process.env.FOTO + `resultado-${modo || 'junto'}.png`); const erros = p.erros.filter(e => !/^JANELA|favicon/.test(e)); await p.fechar(); return {...r, tela, erros};
}
const limpo = g => g.replace(/^;.*(date|time|generated|gerado|data).*$/gim, ';');
test('uma mesa: mesmo G-code de antes', {timeout: 110000, skip: !process.env.VELHO}, async () => { velho = true; const a = await fatia(''); velho = false; const b = await fatia(''); assert.ok(a.jobs[0].ok && b.jobs[0].ok); assert.equal(a.jobs[0].pecas, b.jobs[0].pecas); assert.ok(a.jobs[0].cod.length > 5000); assert.equal(limpo(b.jobs[0].cod), limpo(a.jobs[0].cod)); assert.deepEqual([b.jobs[0].nome, b.jobs[0].g, b.jobs[0].min], [a.jobs[0].nome, a.jobs[0].g, a.jobs[0].min]); console.log('identico:', a.jobs[0].cod.length, 'letras', b.jobs[0].nome, b.jobs[0].g.toFixed(2) + ' g'); });
test('uma peça por mesa: três G-codes, só com a peça de cada mesa', {timeout: 110000}, async () => { const r = await fatia('uma'); console.log(JSON.stringify({...r, jobs: r.jobs.map(({cod, ...j}) => ({...j, letras: cod.length}))})); assert.equal(r.tela.abas, 3); assert.ok(r.tela.lado <= 0); assert.equal(r.jobs.length, 3); assert.ok(r.jobs.every(j => j.ok && j.pecas === 1 && j.g > 0)); assert.equal(new Set(r.jobs.map(j => j.nome)).size, 3); assert.equal(new Set(r.jobs.map(j => j.cod)).size, 3); assert.deepEqual(r.erros, []); });
