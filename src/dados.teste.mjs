// Dados de negocio separados por conta, sem perder o que ja existia.   node --test src/dados.teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

let caixa, cheio, n = 0;
globalThis.localStorage = {getItem: k => caixa.get(k) ?? null, setItem: (k, v) => { if (cheio(k)) throw new DOMException('cheio', 'QuotaExceededError'); caixa.set(k, String(v)); }, removeItem: k => void caixa.delete(k)};
const abrir = async () => { const D = await import('./dados.js?' + ++n); abertas.push(D); return D; };   // cada import e uma pagina aberta de novo
const J = JSON.stringify, h = (...ids) => ids.map(id => ({id, name: 'orc ' + id}));
const contas = {a: {name: 'Ana', email: 'a', plan: 'free'}, b: {name: 'Bia', email: 'b', plan: 'free'}};
let abertas = [];
const entra = e => { e ? caixa.set('printos_session', e) : caixa.delete('printos_session'); for (const D of abertas) D.assume(); };
const ids = D => D.le(D.HIST, []).map(x => x.id).join();
function zera(quem, velho = true) {
  abertas = []; cheio = () => false; caixa = new Map([['printos_users', J(contas)]]); entra(quem);
  if (velho) { caixa.set('printos_hist', J(h('1', '2'))); caixa.set('printos_stock', J([{id: 's', name: 'PLA', g: 500}])); caixa.set('printos_brand', J({name: 'Loja da Ana'})); caixa.set('printos', J({machines: ['ender3'], quote: {kg: 77}})); }
}

test('o que já existia fica com a conta aberta no primeiro uso, uma vez só, e a cópia antiga não muda', async () => {
  zera('a'); const antes = [...caixa]; let D = await abrir(); D.migrar();
  assert.equal(ids(D), '1,2'); assert.equal(D.le(D.PRECOS, {}).kg, 77); assert.equal(D.le(D.BRAND).name, 'Loja da Ana');
  entra('b'); assert.equal(ids(D), ''); assert.deepEqual(D.le(D.STOCK, []), []); assert.deepEqual(D.le(D.PRECOS, {}), {}); assert.equal(D.temSemConta(), false);
  assert.ok(D.grava(D.HIST, h('9'))); D = await abrir(); D.migrar(); assert.equal(ids(D), '9');
  entra('a'); assert.equal(ids(D), '1,2'); D.grava(D.HIST, []); D.grava(D.PRECOS, {kg: 1}); D = await abrir(); D.migrar();
  assert.equal(ids(D), '', 'apagado não volta da cópia antiga'); assert.equal(D.le(D.PRECOS).kg, 1);
  for (const [k, v] of antes) if (k !== 'printos_session') assert.equal(caixa.get(k), v, k);
});
test('sem conta continua funcionando, e a conta nova leva tudo sem deixar para a próxima', async () => {
  zera(null); const D = await abrir(); D.migrar(); assert.equal(ids(D), '1,2'); D.grava(D.HIST, h('3', '1', '2'));
  entra('b'); assert.equal(ids(D), ''); assert.ok(D.temSemConta()); assert.ok(D.trazerSemConta());
  assert.equal(ids(D), '3,1,2'); assert.equal(D.le(D.STOCK)[0].g, 500); assert.equal(D.le(D.PRECOS).kg, 77); assert.equal(D.temSemConta(), false);
  entra('a'); assert.equal(D.temSemConta(), false); assert.equal(ids(D), ''); entra(null); assert.equal(ids(D), ''); assert.equal(caixa.get('printos_hist'), J(h('1', '2')));
});
test('conta que já tem dados junta as listas, não repete itens e mantém os próprios preços', async () => {
  zera('a', false); const D = await abrir(); D.migrar(); D.grava(D.HIST, h('5', '1')); D.grava(D.PRECOS, {kg: 10}); entra(null); D.grava(D.HIST, h('6', '1')); D.grava(D.PRECOS, {kg: 20});
  entra('a'); assert.ok(D.trazerSemConta()); assert.equal(ids(D), '6,5,1'); assert.equal(D.le(D.PRECOS).kg, 10); assert.equal(D.temSemConta(), false);
});
test('interrompido depois de gravar o destino e antes de esvaziar a origem: refazer não duplica', async () => {
  zera(null); let D = await abrir(); D.migrar(); entra('a'); cheio = k => k === 'printos_hist@'; assert.equal(D.trazerSemConta(), false); assert.equal(ids(D), '1,2');
  cheio = () => false; D = await abrir(); D.migrar(); assert.ok(D.temSemConta()); assert.ok(D.trazerSemConta()); assert.equal(ids(D), '1,2'); assert.equal(D.temSemConta(), false);
});
test('armazenamento cheio: nada some, gravar avisa que falhou, e depois segue normal', async () => {
  zera('a'); cheio = () => true; let D = await abrir(); D.migrar(); assert.equal(ids(D), '1,2'); assert.equal(D.grava(D.HIST, h('9')), false); assert.equal(ids(D), '1,2');
  entra('b'); assert.equal(ids(D), '', 'mesmo sem espaço a outra conta não vê'); entra('a'); cheio = () => false; D = await abrir(); D.migrar(); assert.equal(caixa.get('printos_dono'), 'a');
  zera(null); D = await abrir(); D.migrar(); entra('b'); cheio = () => true; assert.equal(D.trazerSemConta(), false); entra(null); assert.equal(ids(D), '1,2');
});
test('duas abas abrindo juntas concordam sobre o dono', async () => { zera('a'); const [x, y] = [await abrir(), await abrir()]; x.migrar(); entra('b'); y.migrar(); assert.equal(ids(y), ''); entra('a'); assert.equal(ids(x), '1,2'); assert.equal(ids(y), '1,2'); });
test('conta apagada: os dados dela não aparecem sem conta nem para outros, e voltam se o mesmo e-mail for recriado', async () => {
  zera('a'); const D = await abrir(); D.migrar(); caixa.set('printos_users', J({b: contas.b})); entra('a'); assert.equal(ids(D), ''); entra('b'); assert.equal(ids(D), '');
  caixa.set('printos_users', J({...contas, c: {name: 'Ana', email: 'c'}})); entra('c'); assert.equal(ids(D), '', 'mesmo nome, outro e-mail'); entra('a'); assert.equal(ids(D), '1,2');
});
test('limite de G-code e uso do dia não passam por aqui', async () => {
  zera('a'); caixa.set('printos_users', J({...contas, a: {...contas.a, gcodes: [Date.now(), Date.now()]}})); const {status} = await import('./account.js'), D = await abrir(), antes = caixa.get('printos_users'); D.migrar(); assert.equal(status().gcodeLeft, 0);
  entra(null); D.grava(D.HIST, h('7')); entra('a'); D.trazerSemConta(); assert.equal(status().gcodeLeft, 0); assert.equal(caixa.get('printos_users'), antes);
});
test('outra aba trocou a conta com um diálogo aberto aqui: esta aba grava na conta dela, não na nova', async () => {
  zera('a'); const D = await abrir(); D.migrar(); const lista = D.le(D.STOCK, []); caixa.set('printos_session', 'b'); lista[0].g = 1; D.grava(D.STOCK, lista);
  D.assume(); assert.deepEqual(D.le(D.STOCK, []), []); entra('a'); assert.equal(D.le(D.STOCK)[0].g, 1);
});
test('passagem que parou no meio termina na mesma conta, mesmo que outra pessoa abra depois', async () => {
  zera(null); let D = await abrir(); D.migrar(); caixa.set('printos_levando', 'a'); caixa.set('printos_hist@a', caixa.get('printos_hist')); caixa.set('printos_brand@a', caixa.get('printos_brand'));   // como fica se a pagina fechar entre as duas gravacoes
  entra('b'); D = await abrir(); D.migrar(); assert.equal(D.temSemConta(), false); assert.equal(ids(D), ''); entra('a'); assert.equal(ids(D), '1,2'); assert.equal(caixa.has('printos_levando'), false);
});
test('cheio até o último byte: ao sair, a anotação do dono cabe no espaço liberado', async () => {
  zera('a'); const tam = () => [...caixa].reduce((s, [k, v]) => s + k.length + v.length, 0), max = tam(); cheio = (k) => tam() + k.length + 1 > max; let D = await abrir(); D.migrar(); assert.equal(caixa.has('printos_dono'), false);
  caixa.delete('printos_session'); D.migrar(); assert.equal(caixa.get('printos_dono'), 'a'); cheio = () => false; entra('b'); D = await abrir(); D.migrar(); assert.equal(ids(D), '');
});
