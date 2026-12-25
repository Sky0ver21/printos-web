// node --test src/cores.teste.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import {corPorTraco, corPorAltura, trocas} from './cores.js';
const caixa = (x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; return [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]].flatMap(t => t.flatMap(i => v[i])); };
const gcode = (x0, y0, x1, y1, nl, h, pele = () => false) => { const pos = [], ty = [], layers = []; for (let l = 0; l < nl; l++) { layers.push(ty.length); const z = (l + 1) * h, s = (a, b, c, d, t) => { pos.push(a, b, z, c, d, z); ty.push(t); }; s(x0, y0, x1, y0, 0); s(x1, y0, x1, y1, 0); s(x1, y1, x0, y1, 0); s(x0, y1, x0, y0, 0); if (pele(l)) s(x0 + 1, (y0 + y1) / 2, x1 - 1, (y0 + y1) / 2, 5); } return {pos: Float32Array.from(pos), ty: Uint8Array.from(ty), layers: Uint32Array.from(layers), n: ty.length}; };
test('duas cores lado a lado: divide os traços no lugar certo e troca uma vez por camada', () => {
  const T = Float32Array.from([...caixa(0, 0, 0, 10, 10, 4), ...caixa(10, 0, 0, 20, 10, 4)]), col = new Uint8Array(24).fill(1, 12), d = corPorTraco(gcode(0, 0, 20, 10, 20, .2), T, col, .2);
  for (let i = 0; i < d.n; i++) { const m = (d.pos[i * 6] + d.pos[i * 6 + 3]) / 2; if (Math.abs(m - 10) > 1.3) assert.equal(d.cor[i], m > 10 ? 1 : 0); }
  assert.equal(trocas(d, 2).total, 20);   // cada camada tem as duas: comeca na que ja esta no bico
});
test('cor em cima da outra: uma troca só, sem contar a face escondida', () => {
  const T = Float32Array.from([...caixa(0, 0, 0, 20, 20, 2), ...caixa(0, 0, 2, 20, 20, 4)]), col = new Uint8Array(24).fill(1, 12), t = trocas(corPorTraco(gcode(0, 0, 20, 20, 20, .2, () => true), T, col, .2), 2);
  assert.equal(t.total, 1); assert.equal(t.lista[0].camada, 11);
});
test('troca por altura', () => { const t = trocas(corPorAltura(gcode(0, 0, 20, 20, 20, .2), [{z: 1, cor: 1}, {z: 3, cor: 2}]), 3); assert.deepEqual(t.lista.map(x => x.camada), [6, 16]); });
