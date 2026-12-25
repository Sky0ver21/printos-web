// Organizacao de varias pecas (ou varias copias) na mesa: "prateleiras" (linha apos linha), testando a mesa normal e girada 90 graus.
// items: [{tris (Float32Array centrada no XY, base em z=0), size:[w,d,h], count, name}]
// Devolve {placed:[{tris, bad, name}], fit, total, rot}. Pecas que nao cabem vao para o lado da mesa (bad = true).
export function layoutBed(items, mach, opts = {}) {
  const gap = opts.gap ?? 4, mar = opts.mar ?? 3, geom = opts.geom !== false, W = mach.w, D = mach.d;
  const insts = [];
  items.forEach((it, i) => { for (let c = 0; c < it.count; c++) insts.push({it, i}); });
  const run = rot => {
    const arr = insts.map(o => ({o, w: rot ? o.it.size[1] : o.it.size[0], d: rot ? o.it.size[0] : o.it.size[1], h: o.it.size[2]}));
    arr.sort((a, b) => b.d - a.d || b.w - a.w);
    let x = mar, y = mar, rowH = 0, fit = 0; const pos = [];
    for (const a of arr) {
      if (a.w > W - 2 * mar || a.d > D - 2 * mar || a.h > mach.h) { pos.push({a, ok: false}); continue; }
      if (x + a.w > W - mar) { x = mar; y += rowH + gap; rowH = 0; }
      if (y + a.d > D - mar) { pos.push({a, ok: false}); continue; }
      pos.push({a, ok: true, x: x + a.w / 2, y: y + a.d / 2}); x += a.w + gap; rowH = Math.max(rowH, a.d); fit++;
    }
    return {pos, fit, rot};
  };
  const r0 = run(false), r1 = run(true), best = r1.fit > r0.fit ? r1 : r0;
  // centraliza o conjunto na mesa (o CuraEngine tambem centra o modelo no centro da mesa)
  let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9;
  for (const p of best.pos) if (p.ok) { mnx = Math.min(mnx, p.x - p.a.w / 2); mxx = Math.max(mxx, p.x + p.a.w / 2); mny = Math.min(mny, p.y - p.a.d / 2); mxy = Math.max(mxy, p.y + p.a.d / 2); }
  const sx = best.fit ? W / 2 - (mnx + mxx) / 2 : 0, sy = best.fit ? D / 2 - (mny + mxy) / 2 : 0;
  let offY = 0; const placed = [];
  for (const p of best.pos) {
    const {a} = p; let px, py;
    if (p.ok) { px = p.x + sx; py = p.y + sy; } else { px = W + 14 + a.w / 2; py = offY + a.d / 2; offY += a.d + 6; }
    placed.push({index: a.o.i, tris: geom ? xform(a.o.it.tris, best.rot !== !!a.o.it.girar, px, py) : null, bad: !p.ok, name: a.o.it.name, cor: a.o.it.cor, x: px, y: py, w: a.w, d: a.d});
  }
  return {placed, fit: best.fit, total: insts.length, rot: best.rot};
}

function xform(T, rot, px, py) {
  const out = new Float32Array(T.length);
  for (let i = 0; i < T.length; i += 3) { let x = T[i], y = T[i + 1]; if (rot) { const t = x; x = -y; y = t; } out[i] = x + px; out[i + 1] = y + py; out[i + 2] = T[i + 2]; }
  return out;
}

export function concatTris(list) {
  let n = 0; for (const t of list) n += t.length;
  const out = new Float32Array(n); let o = 0; for (const t of list) { out.set(t, o); o += t.length; }
  return out;
}

// maior numero de copias (de cada item) que cabe na mesa
export function maxCopies(items, mach, cap = 300) {
  const test = n => { const L = layoutBed(items.map(i => ({...i, count: n})), mach, {geom: false}); return L.fit === L.total; };
  if (!test(1)) return 0;
  let lo = 1, hi = 2; while (hi < cap && test(hi)) { lo = hi; hi *= 2; }
  hi = Math.min(hi, cap + 1);
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (test(mid)) lo = mid; else hi = mid; }
  return lo;
}
