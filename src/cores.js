// Simulacao de impressao em varias cores: diz de que filamento e cada traco do G-code, conta as trocas e estima a sobra.
// O CuraEngine fatia com um filamento so; as cores vem da superficie do modelo (ou de alturas escolhidas) e sao aplicadas por cima.

export const LIMIAR_TROCA = {purga: 0.6, seg: 90};   // estimativas iniciais por troca (g e s): cada maquina e cada par de cores e diferente

// Corta a malha colorida na altura z: devolve os trechos [x1,y1,x2,y2] e a cor de cada um
function fatia(T, col, tris, z) {
  const s = [], c = [];
  for (const i of tris) {
    const o = i * 9, p = [];
    for (let k = 0; k < 3; k++) {
      const a = o + k * 3, b = o + ((k + 1) % 3) * 3, za = T[a + 2] - z, zb = T[b + 2] - z;
      if (za < 0 === zb < 0) continue;
      const t = za / (za - zb); p.push(T[a] + (T[b] - T[a]) * t, T[a + 1] + (T[b + 1] - T[a + 1]) * t);
    }
    if (p.length === 4) { s.push(p[0], p[1], p[2], p[3]); c.push(col[i]); }
  }
  return {s, c};
}

class Grade {   // procura o trecho mais proximo de um ponto
  constructor(f, cel) {
    this.f = f; this.cel = cel; this.m = new Map(); let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (let i = 0; i < f.c.length; i++) {
      const [x1, y1, x2, y2] = [f.s[i * 4], f.s[i * 4 + 1], f.s[i * 4 + 2], f.s[i * 4 + 3]], n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / cel)); let u = null;
      a = Math.min(a, x1, x2); c = Math.max(c, x1, x2); b = Math.min(b, y1, y2); d = Math.max(d, y1, y2);
      for (let k = 0; k <= n; k++) { const q = this.ch(Math.floor((x1 + (x2 - x1) * k / n) / cel), Math.floor((y1 + (y2 - y1) * k / n) / cel)); if (q === u) continue; u = q; const l = this.m.get(q); if (l) l.push(i); else this.m.set(q, [i]); }
    }
    this.max = Math.ceil(Math.max(c - a, d - b, 1) / cel) + 2;
  }
  ch(i, j) { return (i + 32768) * 65536 + j + 32768; }
  cor(x, y) {
    const {f: {s, c}, cel} = this, I = Math.floor(x / cel), J = Math.floor(y / cel); let m = Infinity, r = -1;
    for (let q = 0; q <= this.max; q++) {
      if (r >= 0 && (q - 1) * cel > Math.sqrt(m)) break;
      for (let i = -q; i <= q; i++) for (let j = -q; j <= q; j += Math.abs(i) === q ? 1 : 2 * q || 1) {
        const l = this.m.get(this.ch(I + i, J + j)); if (!l) continue;
        for (const e of l) { const o = e * 4, dx = s[o + 2] - s[o], dy = s[o + 3] - s[o + 1], t = Math.max(0, Math.min(1, ((x - s[o]) * dx + (y - s[o + 1]) * dy) / (dx * dx + dy * dy || 1))), d = (s[o] + dx * t - x) ** 2 + (s[o + 1] + dy * t - y) ** 2; if (d < m) { m = d; r = c[e]; } }
      }
    }
    return r;
  }
}

/** data: saida do parseGcode. tris/col: malha nas coordenadas da mesa e a cor (0..n-1) de cada triangulo. Devolve um novo data com `cor` por traco. */
export function corPorTraco(data, tris, col, layerH) {
  const {pos, ty, layers, n} = data, nl = layers.length, nt = col.length, zs = new Float64Array(nl);
  for (let l = 0; l < nl; l++) zs[l] = layers[l] < n ? pos[layers[l] * 6 + 2] : l ? zs[l - 1] + layerH : layerH;
  const porCamada = Array.from({length: nl}, () => []), planos = [];
  for (let i = 0; i < nt; i++) {
    const o = i * 9, a = Math.min(tris[o + 2], tris[o + 5], tris[o + 8]), b = Math.max(tris[o + 2], tris[o + 5], tris[o + 8]);
    const ux = tris[o + 3] - tris[o], uy = tris[o + 4] - tris[o + 1], uz = tris[o + 5] - tris[o + 2], vx = tris[o + 6] - tris[o], vy = tris[o + 7] - tris[o + 1], vz = tris[o + 8] - tris[o + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (Math.abs(nz) > .7 * Math.hypot(nx, ny, nz)) planos.push(i);
    let lo = 0, hi = nl; while (lo < hi) { const m = (lo + hi) >> 1; if (zs[m] - layerH / 2 < a) lo = m + 1; else hi = m; }
    for (let l = lo; l < nl && zs[l] - layerH / 2 <= b; l++) porCamada[l].push(i);
  }
  // faces deitadas (topos pintados): a pele logo abaixo ou acima delas pega a cor delas
  const CP = 3, chao = new Map(), ck = (i, j) => (i + 32768) * 65536 + j + 32768;
  for (const i of planos) { const o = i * 9, x = [tris[o], tris[o + 3], tris[o + 6]], y = [tris[o + 1], tris[o + 4], tris[o + 7]]; for (let a = Math.floor(Math.min(...x) / CP); a <= Math.floor(Math.max(...x) / CP); a++) for (let b = Math.floor(Math.min(...y) / CP); b <= Math.floor(Math.max(...y) / CP); b++) { const k = ck(a, b), l = chao.get(k); if (l) l.push(i); else chao.set(k, [i]); } }
  const corPele = (x, y, z) => {
    let m = 5.2 * layerH, r = -1;
    for (const i of chao.get(ck(Math.floor(x / CP), Math.floor(y / CP))) || []) {
      const o = i * 9, x1 = tris[o], y1 = tris[o + 1], x2 = tris[o + 3], y2 = tris[o + 4], x3 = tris[o + 6], y3 = tris[o + 7], d = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3); if (!d) continue;
      const a = ((y2 - y3) * (x - x3) + (x3 - x2) * (y - y3)) / d, b = ((y3 - y1) * (x - x3) + (x1 - x3) * (y - y3)) / d; if (a < 0 || b < 0 || a + b > 1) continue;
      const dz = (a * tris[o + 2] + b * tris[o + 5] + (1 - a - b) * tris[o + 8] - z + layerH / 2) * Math.sign(d);   // topo olha para cima e fica acima do traco; base, o contrario
      if (dz >= 0 && dz < m) { m = dz; r = col[i]; }
    }
    return r;
  };
  const E = data.extrusao ? [] : null, P = [], TY = [], C = [], L = new Uint32Array(nl); let ultima = 0;
  for (let l = 0; l < nl; l++) {
    L[l] = TY.length; const ini = layers[l], fim = l + 1 < nl ? layers[l + 1] : n, z = zs[l] - layerH / 2, f = fatia(tris, col, porCamada[l], z), so = f.c.length && f.c.every(c => c === f.c[0]) ? f.c[0] : -1;
    const g = f.c.length && so < 0 ? new Grade(f, 2) : null, neutros = [], usa = new Map();
    const cor = (x, y, t) => { if (t === 5) { const c = corPele(x, y, zs[l]); if (c >= 0) return c; } return g ? g.cor(x, y) : so >= 0 ? so : ultima; };
    for (let i = ini; i < fim; i++) {
      const o = i * 6, t = ty[i], x1 = pos[o], y1 = pos[o + 1], x2 = pos[o + 3], y2 = pos[o + 4], d = Math.hypot(x2 - x1, y2 - y1), por = (a, b, c) => { P.push(x1 + (x2 - x1) * a, y1 + (y2 - y1) * a, pos[o + 2], x1 + (x2 - x1) * b, y1 + (y2 - y1) * b, pos[o + 5]); TY.push(t); C.push(c); if (E) E.push(data.extrusao[i] * (b - a)); };
      if (t >= 9) { neutros.push(C.length); por(0, 1, 0); continue; }   // suporte e saia aproveitam a cor que ja esta no bico
      const q = !g && t !== 5 ? 1 : Math.min(400, Math.max(1, Math.ceil(d / 1.2))); let a = 0, c0 = cor(x1 + (x2 - x1) * .5 / q, y1 + (y2 - y1) * .5 / q, t);
      for (let k = 1; k <= q; k++) { const c = k < q ? cor(x1 + (x2 - x1) * (k + .5) / q, y1 + (y2 - y1) * (k + .5) / q, t) : -9; if (c === c0) continue; por(a, k / q, c0); usa.set(c0, (usa.get(c0) || 0) + d * (k / q - a)); a = k / q; c0 = c; }
    }
    // migalhas (menos de 1 mm numa camada) nao valem uma troca: ficam com a cor principal da camada
    const ord = [...usa].sort((a, b) => b[1] - a[1]); if (ord.length) { const fica = new Set(ord.filter(([, d], i) => !i || d >= 1).map(x => x[0])); for (let i = L[l]; i < C.length; i++) if (!fica.has(C[i])) C[i] = ord[0][0]; ultima = ord[0][0]; }
    for (const i of neutros) C[i] = ultima;
  }
  return {...data, extrusao: E && Float32Array.from(E), pos: Float32Array.from(P), ty: Uint8Array.from(TY), layers: L, n: TY.length, cor: Uint8Array.from(C)};
}

export function unificarCores(cores, indices) {
  const pal = [], mapa = cores.map(h => {
    const cor = h.toLowerCase(), i = pal.indexOf(cor);
    return i < 0 ? pal.push(cor) - 1 : i;
  });
  return {pal, col: indices.map(i => mapa[i])};
}

/** Troca por altura: cortes = [{z, cor}] em ordem; tudo acima de z sai naquela cor. */
export function corPorAltura(data, cortes) {
  const cor = new Uint8Array(data.n); for (let i = 0; i < data.n; i++) { const z = data.pos[i * 6 + 5]; let c = 0; for (const k of cortes) if (z > k.z + 1e-4) c = k.cor; cor[i] = c; }
  return {...data, cor};
}

/** Ordem das cores em cada camada (começando pela que ja esta no bico) e a conta das trocas. */
export function trocas(data, nCores) {
  const {layers, n, cor, pos} = data, nl = layers.length, sets = [], comp = new Float64Array(nCores);
  for (let l = 0; l < nl; l++) { const s = new Set(); for (let i = layers[l], f = l + 1 < nl ? layers[l + 1] : n; i < f; i++) { s.add(cor[i]); comp[cor[i]] += data.extrusao?.[i] ?? Math.hypot(pos[i * 6 + 3] - pos[i * 6], pos[i * 6 + 4] - pos[i * 6 + 1]); } sets.push(s); }
  let bico = -1, total = 0, camadas = 0; const lista = [], ordem = [];
  for (let l = 0; l < nl; l++) {
    let s = [...sets[l]].sort((a, b) => a - b); if (!s.length) { ordem.push([]); continue; }
    if (s.includes(bico)) s = [bico, ...s.filter(c => c !== bico)];
    const prox = sets[l + 1]; if (s.length > 1 && prox) { const k = s.findIndex((c, i) => i > 0 && prox.has(c)); if (k > 0) s.push(...s.splice(k, 1)); }   // termina na cor que a proxima camada tambem usa
    let aqui = 0; for (const c of s) { if (bico >= 0 && c !== bico) { aqui++; lista.push({camada: l + 1, z: pos[layers[l] * 6 + 2], de: bico, para: c}); } bico = c; }
    if (aqui) camadas++; total += aqui; ordem.push(s);
  }
  const soma = comp.reduce((a, b) => a + b, 0) || 1;
  return {total, camadas, lista, ordem, parte: Array.from(comp, v => v / soma)};
}

export const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
/** Junta as malhas por cor, para pintar a "Peça final". */
export function porCor(tris, col, pal) {
  const q = new Uint32Array(pal.length); for (const c of col) q[c]++;
  const out = pal.map((h, i) => ({tris: new Float32Array(q[i] * 9), color: hexRgb(h)})), k = new Uint32Array(pal.length);
  for (let i = 0; i < col.length; i++) { const c = col[i]; out[c].tris.set(tris.subarray(i * 9, i * 9 + 9), 9 * k[c]++); }
  return out.filter(p => p.tris.length);
}
