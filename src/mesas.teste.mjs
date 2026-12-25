import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {agrupar, distribuir, mover, itemMesa, materializar} from './mesas.js';
import {getTriangles, toStl} from './mesh.js';
import {layoutBed} from './layout.js';
import {calcMesa, DEFAULT_QUOTE} from './quote.js';
import {make3mf} from './exporter.js';

function tetra(x, l = 10) {
  const a = [x,0,0], b = [x+l,0,0], c = [x,l,0], d = [x,0,l];
  return [a,c,b,a,b,d,a,d,c,b,c,d].flat();
}
const malha = (...xs) => new Float32Array(xs.flatMap(x => tetra(x)));
const m = {w:30,d:16,h:12,name:'Teste'};
const itens = () => agrupar(malha(0,20,40)).map((g,i) => itemMesa(g,i,null));

test('uma peça mantém a malha e o STL', () => {
  const T = malha(0), antes = toStl(T).buf;
  assert.equal(agrupar(T)[0], T);
  assert.deepEqual(toStl(T).buf, antes);
});
test('encaixe, folga de 0,5 mm e cadeia de articulações', () => {
  assert.equal(agrupar(malha(0,19,9)).length,1);
  assert.equal(agrupar(malha(0,10.5)).length,1);
  assert.equal(agrupar(malha(0,10.6)).length,2);
});
test('casca, migalha, cor e triângulos preservados', () => {
  const T = new Float32Array([...tetra(0),...tetra(1,2),...tetra(30),...tetra(42,.1)]);
  T.cor = Int32Array.from({length:16}, (_,i) => i+1);
  const grupos = agrupar(T);
  assert.deepEqual(grupos.map(g => g.indices.length),[8,8]);
  const itens = materializar(grupos.map((g,i) => itemMesa(g,i,null)));
  assert.deepEqual(itens.flatMap(x => [...x.cor]), [...T.cor]);
});
test('arranjo, margem, folga e movimento', () => {
  const mesas = distribuir(itens(),m);
  assert.deepEqual(mesas.map(x => x.length),[2,1]);
  const {placed:[a,b]} = layoutBed(materializar(mesas[0]),m);
  assert.equal(a.x-a.w/2,3);
  assert.equal(b.x-a.x-a.w,4);
  assert.equal(mover(mesas,1,0,0,m),false);
  assert.equal(mover(mesas,0,0,1,m),true);
  assert.deepEqual(mesas.map(x => x.length),[1,2]);
  assert.equal(distribuir(itens(),m,true).length,3);
});
test('grande demais em altura ou largura', () => {
  for (const mod of [{h:9},{w:15}]) assert.throws(() => distribuir(itens(),{...m,...mod}),/não cabe/);
});
test('3MF com dois sólidos', async () => {
  const b = await make3mf(toStl(malha(0,20)).buf,'dupla');
  const buf = b instanceof Blob ? await b.arrayBuffer() : b.buffer || b;
  assert.equal(agrupar(await getTriangles({kind:'3mf',buf},1)).length,2);
});
test('preço das mesas inclui cada extra uma vez por peça', () => {
  const q = {...DEFAULT_QUOTE,fixo:2,mao:5,taxaFixa:1,taxa:10};
  const preco = (t,g,n) => calcMesa(q,t,g,n).precoMesa;
  assert.ok(Math.abs(preco(20,15,2)+preco(10,10,1)-preco(30,25,3)) < 1e-9);
});
for (const nome of ['tartaruga','puffer_fish']) {
  const path = 'C:/Claude-Codex/tartaruga/'+nome+'.stl';
  test(nome+' articulado permanece junto', {skip: !fs.existsSync(path)}, async () => {
    const b = fs.readFileSync(path);
    const T = await getTriangles({kind:'stl',buf:b.buffer},1);
    assert.equal(agrupar(T).length,1);
  });
}

test('combina orientações diferentes na mesma mesa', () => {
  const a = {size:[10,6,5],count:1}, b = {size:[6,10,5],count:1};
  const mesas = distribuir([a,b],{...m,d:12});
  assert.equal(mesas.length,1);
  assert.equal(mesas[0][1].girar,true);
});

test('3MF com duas instâncias transformadas do mesmo objeto', async () => {
  const {default: JSZip} = await import('jszip');
  const zip = await JSZip.loadAsync(await make3mf(toStl(malha(0)).buf,'dupla'));
  const path = '3D/3dmodel.model';
  const xml = await zip.file(path).async('string');
  zip.file(path, xml.replace('</build>', '<item objectid="1" transform="1 0 0 0 1 0 0 0 1 135 110 0"/></build>'));
  const buf = await zip.generateAsync({type:'arraybuffer'});
  const T = await getTriangles({kind:'3mf',buf},1);
  assert.equal(agrupar(T).length,2);
});
