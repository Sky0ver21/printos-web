import {componentes} from './malha3mf.js';
import {layoutBed} from './layout.js';
import {toStl} from './mesh.js';
import {stlToTriangles} from './exporter.js';

function caixa() {
  return {min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], n: 0};
}
function incluir(a, b) {
  for (let j = 0; j < 3; j++) {
    a.min[j] = Math.min(a.min[j], b.min[j]);
    a.max[j] = Math.max(a.max[j], b.max[j]);
  }
  a.n += b.n;
}
function distancia(a, b) {
  let d = 0;
  for (let j = 0; j < 3; j++) {
    const gap = Math.max(0, a.min[j] - b.max[j], b.min[j] - a.max[j]);
    d += gap * gap;
  }
  return d;
}

// Guardamos só os índices. A malha original continua intacta para o modo padrão.
export function agrupar(T) {
  const {de, q} = componentes(T);
  if (q < 2 || q > 4096) return [T]; // malha muito fragmentada: preservar a montagem
  const caixas = Array.from({length: q}, caixa);
  for (let i = 0; i < de.length; i++) {
    const c = caixas[de[i]];
    c.n++;
    for (let k = 0; k < 9; k++) {
      const x = T[i * 9 + k], j = k % 3;
      if (x < c.min[j]) c.min[j] = x;
      if (x > c.max[j]) c.max[j] = x;
    }
  }
  const grupos = [], sobras = [];
  for (const c of caixas) {
    if (c.n < 4 || Math.hypot(...c.max.map((x,j) => x - c.min[j])) < 1) {
      sobras.push(c);
      continue;
    }
    c.partes = [c];
    grupos.push(c);
  }
  if (grupos.length < 2) return [T];
  for (const c of sobras) {
    let g = grupos[0], d = distancia(c, g);
    for (const b of grupos) {
      const v = distancia(c, b);
      if (v < d) { g = b; d = v; }
    }
    incluir(g, c);
    g.partes.push(c);
  }
  // Reavaliar a caixa ampliada para preservar cadeias de articulações.
  for (let i = 0; i < grupos.length; i++) {
    const a = grupos[i];
    for (let j = 0; j < i; j++) {
      const b = grupos[j];
      if (distancia(a, b) > 0.250001) continue;
      incluir(a, b);
      a.partes.push(...b.partes);
      grupos.splice(j, 1);
      i--; j = -1;
    }
  }
  if (grupos.length < 2) return [T];
  for (const g of grupos) {
    g.indices = new Uint32Array(g.n);
    g.pos = 0;
    for (const c of g.partes) c.grupo = g;
  }
  for (let i = 0; i < de.length; i++) {
    const g = caixas[de[i]].grupo;
    g.indices[g.pos++] = i;
  }
  return grupos.map(g => ({T, indices: g.indices, min: g.min, max: g.max}));
}

function extrair(g) {
  if (!g.indices) return g;
  const {T, indices} = g, t = new Float32Array(indices.length * 9);
  if (T.cor) t.cor = new Int32Array(indices.length);
  for (let i = 0; i < indices.length; i++) {
    const p = indices[i];
    for (let k = 0; k < 9; k++) t[i * 9 + k] = T[p * 9 + k];
    if (T.cor) t.cor[i] = T.cor[p];
  }
  return t;
}

export function itemMesa(g, i, rot) {
  const size = g.indices && !rot ? g.max.map((x,j) => x - g.min[j]) : toStl(extrair(g), rot).size;
  return {name: 'Peça ' + (i + 1), size, count: 1, g, rot};
}

export function materializar(items) {
  const cache = new Map();
  return items.map(it => {
    if (!cache.has(it.g)) {
      const T = extrair(it.g);
      let tris;
      if (it.g.indices && !it.rot) {
        const {min, max} = it.g;
        tris = T;
        const x = (min[0] + max[0]) / 2, y = (min[1] + max[1]) / 2;
        for (let k = 0; k < tris.length; k += 3) {
          tris[k] -= x; tris[k+1] -= y; tris[k+2] -= min[2];
        }
      } else tris = stlToTriangles(toStl(T, it.rot).buf);
      cache.set(it.g, {T, tris, cor: T.cor});
    }
    const {T, tris, cor} = cache.get(it.g);
    return {...it, T, tris, cor};
  });
}

export function distribuir(items, mach, uma = false) {
  let livres = items.slice();
  const mesas = [];
  for (const it of livres) {
    if (!layoutBed([it], mach, {geom:false}).fit)
      throw new Error(it.name + ' não cabe na mesa da ' + mach.name + ' com margem de 3 mm. Escolha uma impressora maior.');
  }
  if (uma) return livres.map(it => [it]);
  while (livres.length) {
    let L = layoutBed(livres, mach, {geom:false});
    // Testa também a combinação de peças deitadas e em pé no plano XY.
    if (L.fit < livres.length) {
      const alinhadas = livres.map(it => {
        const [w,d,h] = it.size;
        return w >= d ? it : {...it, size:[d,w,h], girar:true};
      });
      const alt = layoutBed(alinhadas, mach, {geom:false});
      if (alt.fit > L.fit) {
        L = alt;
        livres = alinhadas;
      }
    }
    const usados = new Set(L.placed.filter(p => !p.bad).map(p => p.index));
    mesas.push(livres.filter((_, i) => usados.has(i)));
    livres = livres.filter((_, i) => !usados.has(i));
  }
  return mesas;
}

export function mover(mesas, origem, indice, destino, mach) {
  const alvo = [...(mesas[destino] || []), mesas[origem][indice]];
  if (layoutBed(alvo, mach, {geom:false}).fit !== alvo.length) return false;
  mesas[destino] = alvo;
  mesas[origem].splice(indice, 1);
  if (!mesas[origem].length) mesas.splice(origem, 1);
  return true;
}
