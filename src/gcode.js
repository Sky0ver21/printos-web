// Le o G-code do Cura e gera os tracos de extrusao para a previa 3D (porta do toolpath_bin do server.py).
// Tipos: 0 parede ext, 1 parede int, 3 preenchimento, 5 topo/base (skin), 9 suporte, 10 interface suporte, 11 skirt/brim, 14 outro
const TYPE = {'WALL-OUTER': 0, 'WALL-INNER': 1, 'FILL': 3, 'SKIN': 5, 'SUPPORT': 9, 'SUPPORT-INTERFACE': 10, 'SKIRT': 11};

export function parseGcode(txt, maxSeg = 900000) {
  const extrusao = [], segs = [], ty = [], layers = [];
  let x = 0, y = 0, z = 0, e = 0, cur = 14, last = null, started = false;
  let eTot = 0, eSup = 0;
  const lines = txt.split('\n');
  for (const raw of lines) {
    if (raw.charCodeAt(0) === 59) { // ';'
      if (raw.startsWith(';TYPE:')) cur = TYPE[raw.slice(6).trim()] ?? 14;
      else if (raw.startsWith(';LAYER:')) { const n = +raw.slice(7); if (n >= 0) { layers.push(segs.length / 6); last = null; started = true; } }
      continue;
    }
    if (raw.length < 3) continue;
    const c = raw.split(';')[0].trim().split(/\s+/);
    const g = c[0];
    if (g === 'G92') { for (const t of c) if (t[0] === 'E') e = parseFloat(t.slice(1)); continue; }
    if (g !== 'G1' && g !== 'G0') continue;
    let nx = x, ny = y, nz = z, ne = null;
    for (let i = 1; i < c.length; i++) {
      const k = c[i][0], v = parseFloat(c[i].slice(1));
      if (isNaN(v)) continue;
      if (k === 'X') nx = v; else if (k === 'Y') ny = v; else if (k === 'Z') nz = v; else if (k === 'E') ne = v;
    }
    let ext = 0;
    if (ne !== null) { const d = ne - e; ext = Math.max(0, d); e = ne; if (ext && started) { eTot += d; if (cur === 9 || cur === 10) eSup += d; } }
    if (ext && started && (nx !== x || ny !== y)) {
      let merged = false;
      if (last && last.t === cur && last.z === nz && last.z === z && last.pz === z && segs.at(-3) === x && segs.at(-2) === y) {
        const s = segs.length - 6;
        const dx1 = segs[s + 3] - segs[s], dy1 = segs[s + 4] - segs[s + 1], dx2 = nx - x, dy2 = ny - y;
        if (Math.abs(dx1 * dy2 - dy1 * dx2) < 1e-6 * (Math.abs(dx1) + Math.abs(dy1) + 1) && dx1 * dx2 + dy1 * dy2 > 0) {
          segs[s + 3] = nx; segs[s + 4] = ny; extrusao[ty.length - 1] += ext; merged = true;
        }
      }
      if (!merged) { segs.push(x, y, z, nx, ny, nz); ty.push(cur); extrusao.push(ext); last = {t: cur, z: nz, pz: z}; }
    }
    x = nx; y = ny; z = nz;
  }
  let E = Float32Array.from(extrusao), S = Float32Array.from(segs), T = Uint8Array.from(ty), L = Uint32Array.from(layers);
  const n = T.length;
  let dropped = 0;
  if (n > maxSeg) { // pesado demais: afina SO o preenchimento (paredes, topo e suporte ficam inteiros)
    let fillN = 0; for (let i = 0; i < n; i++) if (T[i] === 3) fillN++;
    const step = Math.max(2, Math.ceil(fillN / Math.max(1, maxSeg - (n - fillN)))), keep = [];
    // Cada amostra representa a extrusão do grupo de preenchimento na mesma camada.
    for (let l = 0; l < L.length; l++) {
      let amostra = -1, f = 0;
      for (let i = L[l], fim = L[l + 1] ?? n; i < fim; i++) {
        if (T[i] !== 3) keep.push(i);
        else if (f++ % step === 0) { amostra = i; keep.push(i); }
        else E[amostra] += E[i];
      }
    }
    dropped = n - keep.length;
    const remap = new Int32Array(n).fill(-1); keep.forEach((o, i) => remap[o] = i);
    const nl = [...L].map(l => { for (let j = l; j < n; j++) if (remap[j] >= 0) return remap[j]; return keep.length; });
    const S2 = new Float32Array(keep.length * 6), T2 = new Uint8Array(keep.length);
    keep.forEach((o, i) => { S2.set(S.subarray(o * 6, o * 6 + 6), i * 6); T2[i] = T[o]; });
    E = Float32Array.from(keep, i => E[i]); S = S2; T = T2; L = Uint32Array.from(nl);
  }
  return {extrusao: E, pos: S, ty: T, layers: L, n: T.length, dropped, supportPct: eTot ? 100 * eSup / eTot : 0};
}
