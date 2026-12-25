// Limite semanal de G-code com o relogio do aparelho mudando.   node --test src/account.teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {status, contaGcode} from './account.js';
import {saveAs, share} from './exporter.js';

const D = 864e5, HOJE = Date.UTC(2026, 11, 24, 12), real = Date.now;
let caixa, t;
const em = d => { t = HOJE + d * D; }, restam = () => status().gcodeLeft;
function zera(gcodes = []) {
  caixa = new Map([['printos_session', 't'], ['printos_users', JSON.stringify({t: {name: 'T', email: 't', plan: 'free', gcodes}})]]);
  globalThis.localStorage = {getItem: k => caixa.get(k) ?? null, setItem: (k, v) => void caixa.set(k, String(v)), removeItem: k => void caixa.delete(k)};
  em(0);
}
test.beforeEach(() => { Date.now = () => t; });
test.afterEach(() => { Date.now = real; });

test('sem mexer no relógio: 2 por semana, e as vagas voltam em 7 dias', () => {
  zera(); assert.equal(restam(), 2); contaGcode(2); assert.equal(restam(), 0); assert.equal(status().gcodeVolta, HOJE + 7 * D);
  em(6.9); assert.equal(restam(), 0); em(7.1); assert.equal(restam(), 2);
});
test('uso normal com muitos dias entre as visitas não atrasa nada', () => { zera(); status(); em(20); contaGcode(1); assert.equal(restam(), 1); em(28); assert.equal(restam(), 2); });
test('voltar o relógio, salvar e adiantar de novo não libera vagas', () => {
  zera(); status(); em(-8); contaGcode(2); assert.equal(restam(), 0); em(0); assert.equal(restam(), 0); em(-30); assert.equal(restam(), 0); em(-.1); assert.equal(restam(), 0);
});
test('ficar indo e voltando a data não soma uma semana', () => { zera(); contaGcode(2); for (let k = 0; k < 40; k++) { em(-4); assert.equal(restam(), 0); em(-.01); assert.equal(restam(), 0); } });
test('relógio adiantado por engano e depois corrigido: espera a semana de sempre, não até 2030', () => {
  zera(); em(1500); contaGcode(2); em(0); assert.equal(restam(), 0); assert.equal(status().gcodeVolta, HOJE + 7 * D, 'a data mostrada é a do relógio certo');
  for (let d = 1; d <= 6; d++) { em(d); assert.equal(restam(), 0); } em(7.1); assert.equal(restam(), 2);
});
test('relógio corrigido e só voltou oito dias depois: as vagas já estão livres', () => { zera(); em(365); contaGcode(2); em(0); assert.equal(restam(), 0); em(8); assert.equal(restam(), 2);
  zera(); em(10); contaGcode(2); em(0); assert.equal(restam(), 0); em(7.1); assert.equal(restam(), 2, 'dez dias adiantado'); });
test('conta antiga com registro no futuro também se resolve em uma semana', () => { zera([HOJE + 400 * D, HOJE + 400 * D]); assert.equal(restam(), 0); em(3); assert.equal(restam(), 0); em(5); status(); em(7.1); assert.equal(restam(), 2); });
test('ajuste pequeno do relógio não muda nada, e relógio guardado estragado não quebra', () => {
  zera(); contaGcode(1); t -= 5000; assert.equal(restam(), 1); caixa.set('printos_relogio', '{"v":"x"}'); assert.equal(restam(), 1); caixa.set('printos_relogio', 'lixo'); assert.equal(restam(), 1);
});
test('cancelar em "Salvar em pasta" ou em Compartilhar chega como AbortError, antes de contar', async () => {
  const cancela = async () => { throw new DOMException('cancelado', 'AbortError'); }, b = new Blob(['G1']);
  globalThis.window = {showSaveFilePicker: cancela}; Object.defineProperty(globalThis, 'navigator', {value: {share: cancela}, configurable: true});
  for (const f of [saveAs, share]) await assert.rejects(f(b, 'a.gcode'), {name: 'AbortError'});
});
