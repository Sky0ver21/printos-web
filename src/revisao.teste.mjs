import test from 'node:test';
import assert from 'node:assert/strict';
import {unificarCores, corPorAltura, trocas} from './cores.js';
import {parseGcode} from './gcode.js';
import {parseSliced} from './gimport.js';
import {erroTemperatura, pesoGramas} from './profile.js';
import {gcodeBounds} from './machines.js';
import {DEFAULT_QUOTE, calcMesa, quoteText, quoteTextMesa, fm} from './quote.js';

test('cores finais iguais não geram troca', () => {
  const {pal, col} = unificarCores(['#aabbcc', '#AABBCC'], Uint8Array.of(0, 1));
  assert.equal(pal.length, 1);
  const t = trocas({layers: [0, 1], n: 2, cor: col, pos: new Float32Array(12), extrusao: [1, 2]}, pal.length);
  assert.equal(t.total, 0);
  assert.deepEqual(t.parte, [1]);
});

test('densidade por material e peso declarado no G-code', () => {
  for (const [mat, g] of Object.entries({PLA: 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, TPU: 1.21, Nylon: 1.14, PA: 1.14, PC: 1.20, outro: 1.24}))
    assert.equal(pesoGramas(1000, mat), g);
  assert.equal(parseSliced(';Filament used: 1m\n; filament used [g] = 7.5', 'PETG').grams, 7.5);
  assert.ok(Math.abs(parseSliced(';Filament used: 1m', 'PETG').grams - Math.PI * .875 ** 2 * 1.27) < 1e-8);
});

test('reserva separada do lucro, inclusive com taxa', () => {
  const c = calcMesa({...DEFAULT_QUOTE, margem: 0, taxa: 20, qtd: 4}, 0, 100, 2);
  assert.equal(c.reservaPedido, 2);
  assert.equal(c.lucroPedido, 0);
  assert.equal(c.lucroMesa, 0);
  assert.equal(c.abaixoDoCusto, false);
});

test('pedido parcial mantém preço e aviso fica fora do texto do cliente', () => {
  const c = calcMesa({...DEFAULT_QUOTE, qtd: 1}, 0, 100, 10);
  assert.equal(c.totalPedido, 2.2);
  assert.equal(c.abaixoDoCusto, true);
  assert.equal(c.lucroPedido, -8.8);
  assert.doesNotMatch(quoteTextMesa('Teste', 0, 100, c), /prejuízo|custo|reserva/i);
});

test('taxa deixa o pedido abaixo do custo mesmo com total bruto maior', () => {
  const c = calcMesa({...DEFAULT_QUOTE, taxa: 20, qtd: 4}, 0, 100, 10);
  assert.equal(c.totalPedido, 11);
  assert.equal(c.custoPedido, 10);
  assert.equal(c.reservaPedido, 1);
  assert.equal(c.taxaPedido, 2.2);
  assert.equal(c.lucroPedido.toFixed(2), '-2.20');
  assert.equal(c.abaixoDoCusto, true);
  assert.doesNotMatch(quoteTextMesa('Teste', 0, 100, c), /prejuízo|custo|reserva|taxas/i);
});

test('extrusão de traços unidos determina o peso por cor', () => {
  const d = parseGcode(';LAYER:0\nG1 Z0.2\nG1 X5 E1\nG1 X10 E3\n;LAYER:1\nG1 Z0.4\nG1 X0 E4');
  assert.deepEqual(trocas(corPorAltura(d, [{z: .2, cor: 1}]), 2).parte, [.75, .25]);
});

test('redução da prévia conserva a extrusão por camada', () => {
  const d = parseGcode(';TYPE:FILL\n;LAYER:0\nG1 Z0.2\nG1 X5 E1\nG1 X0 E3\n;LAYER:1\nG1 Z0.4\nG1 X5 E4\nG1 X0 E8', 2);
  assert.equal(d.dropped, 2);
  assert.deepEqual([...d.extrusao], [3, 5]);
});

test('arredonda antes de separar horas e minutos', () => {
  const c = calcMesa(DEFAULT_QUOTE, 119.8, 10, 1);
  assert.equal(fm(119.8), '2h00');
  assert.match(quoteText('Teste', 119.8, 10, c), /2h00/);
  assert.doesNotMatch(quoteTextMesa('Teste', 119.8, 10, c), /\dh\d|prazo|mesa|tempo/i);
});
test('vender exatamente pelo custo não é prejuízo', () => { const r = calcMesa({...DEFAULT_QUOTE, margem: 0, falha: 0}, 0, 10, 49); assert.equal(r.abaixoDoCusto, false); });
test('temperaturas respeitam os mínimos e todas as impressoras', () => {
  const ms = [{nozMax: 300, bedMax: 120}, {nozMax: 250, bedMax: 90}];
  for (const [n, b] of [[150, 0], [250, 90]]) assert.equal(erroTemperatura(n, b, ms), null);
  for (const [n, b] of [[149, 0], [200, -1], [251, 50], [200, 91], [NaN, 0], [200, ''], [200, Infinity]]) {
    assert.ok(erroTemperatura(n, b, ms));
  }
});

const mesa = {w: 220, d: 220, h: 250};
const placa = {x0: 5, x1: 215, y0: 5, y1: 215, topo: 249};
const v3 = {...mesa, id: 'ender3v3se'};

test('peça de 249 mm deixa 1 mm de subida em 250 mm', () => {
  for (const m of [mesa, {...mesa, bambu: true}, v3]) {
    const fim = topo => gcodeBounds(m, 200, 60, {...placa, topo}).end;
    const alturas = txt => [...txt.matchAll(/^G1 .*?Z([\d.]+)/gm)].map(x => +x[1]);
    assert.deepEqual(alturas(fim(249)), m === v3 ? [.2, .8] : [1]);
    assert.deepEqual(alturas(fim(250)), []);
    assert.match(gcodeBounds(m, 200, 60).end, /G1 Z10/);
  }
});

test('placa de 210 × 210 em mesa de 220 evita purga sobre a peça', () => {
  for (const m of [mesa, {...mesa, bambu: true}]) {
    const inicio = area => gcodeBounds(m, 200, 60, area).start;
    assert.doesNotMatch(inicio(placa), /Y1[02] /);
    assert.match(inicio(placa), /G28.*M109.*G92 E0.*G1 E-.*M82/s);
    assert.doesNotMatch(inicio({...placa, y0: 17}), /Purge line/);
    assert.match(inicio({...placa, y0: 18}), /Purge line 2/);
    assert.match(inicio({...placa, x0: 180}), /Purge line 1/);
  }
  assert.equal(gcodeBounds(v3, 200, 60, placa).start, gcodeBounds(v3, 200, 60).start);
});

test('filamento aceita unidades misturadas e prioriza gramas', () => {
  const peso = txt => parseSliced(txt, 'PLA').grams;
  const esperado = pesoGramas(4000 * Math.PI * .875 ** 2, 'PLA');
  assert.equal(peso(';Filament used: 1000mm, 100 cm, 1m, 1'), esperado);
  assert.equal(peso('; filament used [mm] = 1500, 2500'), esperado);
  assert.equal(peso('; filament used [mm] = 4000\n; filament used [g] = 7'), 7);
});

test('pedido parcial só inclui extras e trabalho das peças vendidas', () => {
  const c = calcMesa({...DEFAULT_QUOTE, qtd: 5, fixo: 1, mao: 3, horaTrab: 20}, 0, 100, 10);
  assert.equal(c.custoPedido, 20);
  assert.equal(c.reservaPedido, 1);
  assert.equal(c.totalPedido, 31);
  assert.equal(c.lucroPedido, 10);
  assert.equal(c.abaixoDoCusto, false);
});

test('deslocamento sem extrusão separa traços alinhados', () => {
  const d = parseGcode(';LAYER:0\nG1 Z0.2\nG1 X5 E1\nG0 X8\nG1 X10 E2');
  assert.equal(d.n, 2);
  assert.equal(d.pos[6], 8);
});
