// Analise de balancos (overhang), camadas criticas e busca de posicao com menos suporte. (porta do orient.py)
const MIN_BASE = 30;

function prep(T) {
  const n = T.length / 9;
  const nx = new Float64Array(n), ny = new Float64Array(n), nz = new Float64Array(n), ar = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 9;
    const ax = T[o + 3] - T[o], ay = T[o + 4] - T[o + 1], az = T[o + 5] - T[o + 2];
    const bx = T[o + 6] - T[o], by = T[o + 7] - T[o + 1], bz = T[o + 8] - T[o + 2];
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
    const L = Math.hypot(cx, cy, cz) || 1e-12;
    nx[i] = cx / L; ny[i] = cy / L; nz[i] = cz / L; ar[i] = L / 2;
  }
  return {n, nx, ny, nz, ar};
}

function rotFromDown(d) {
  const l = Math.hypot(d[0], d[1], d[2]); d = d.map(x => x / l);
  const t = [0, 0, -1];
  const v = [d[1] * t[2] - d[2] * t[1], d[2] * t[0] - d[0] * t[2], d[0] * t[1] - d[1] * t[0]];
  const c = d[0] * t[0] + d[1] * t[1] + d[2] * t[2];
  const s = Math.hypot(...v);
  if (s < 1e-9) return c > 0 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : [[1, 0, 0], [0, -1, 0], [0, 0, -1]];
  const vx = [[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]];
  const vx2 = vx.map(r => [0, 1, 2].map(j => r[0] * vx[0][j] + r[1] * vx[1][j] + r[2] * vx[2][j]));
  const k = (1 - c) / (s * s);
  return [0, 1, 2].map(i => [0, 1, 2].map(j => (i === j ? 1 : 0) + vx[i][j] + vx2[i][j] * k));
}

function metrics(T, P, R, angle, layer, wantLayers) {
  const sinA = Math.sin(angle * Math.PI / 180);
  const r2 = R[2], r0 = R[0], r1 = R[1];
  const n = P.n;
  let mnz = 1e18, mxz = -1e18, mnx = 1e18, mxx = -1e18, mny = 1e18, mxy = -1e18;
  const zc = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 9; let zs = 0;
    for (let v = 0; v < 3; v++) {
      const x = T[o + v * 3], y = T[o + v * 3 + 1], z = T[o + v * 3 + 2];
      const zz = r2[0] * x + r2[1] * y + r2[2] * z, xx = r0[0] * x + r0[1] * y + r0[2] * z, yy = r1[0] * x + r1[1] * y + r1[2] * z;
      zs += zz;
      if (zz < mnz) mnz = zz; if (zz > mxz) mxz = zz; if (xx < mnx) mnx = xx; if (xx > mxx) mxx = xx; if (yy < mny) mny = yy; if (yy > mxy) mxy = yy;
    }
    zc[i] = zs / 3;
  }
  let contact = 0, over = 0, proxy = 0;
  const per = wantLayers ? [] : null;
  for (let i = 0; i < n; i++) {
    const nzr = r2[0] * P.nx[i] + r2[1] * P.ny[i] + r2[2] * P.nz[i];
    const z = zc[i] - mnz;
    if (nzr < -0.95 && z < 0.35) { contact += P.ar[i]; continue; }
    if (nzr < -sinA && z > 0.35) {
      over += P.ar[i]; proxy += P.ar[i] * z;
      if (per) { const l = Math.max(1, Math.ceil(z / layer)); per[l] = (per[l] || 0) + P.ar[i]; }
    }
  }
  return {overhang: over, proxy, contact, height: mxz - mnz, xy: [mxx - mnx, mxy - mny], per};
}

function zonesOf(per, layer, minArea = 1) {
  if (!per) return [];
  const crit = [];
  for (let l = 0; l < per.length; l++) if ((per[l] || 0) >= minArea) crit.push(l);
  const groups = []; let s = null, p = null;
  for (const l of crit) { if (s === null) { s = p = l; } else if (l - p <= 3) p = l; else { groups.push([s, p]); s = p = l; } }
  if (s !== null) groups.push([s, p]);
  return groups.map(([a, b]) => {
    let area = 0; for (let l = a; l <= b; l++) area += per[l] || 0;
    return {layerFrom: a, layerTo: b, zFrom: +((a - 1) * layer).toFixed(2), zTo: +(b * layer).toFixed(2), area: +area.toFixed(1)};
  }).sort((x, y) => y.area - x.area);
}

export function analyze(T, angle = 45, layer = 0.2, top = 3, bed = {w: 210, d: 210, h: 250}) {
  const P = prep(T);
  // direcoes: maiores faces planas + esfera de Fibonacci
  const flat = new Map();
  for (let i = 0; i < P.n; i++) {
    const k = Math.round(P.nx[i] * 20) + ',' + Math.round(P.ny[i] * 20) + ',' + Math.round(P.nz[i] * 20);
    flat.set(k, (flat.get(k) || 0) + P.ar[i]);
  }
  const dirs = [[0, 0, -1]];
  [...flat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).forEach(([k]) => dirs.push(k.split(',').map(x => +x / 20)));
  const K = 48;
  for (let i = 0; i < K; i++) { const z = 1 - 2 * (i + .5) / K, r = Math.sqrt(1 - z * z), ph = i * Math.PI * (3 - Math.sqrt(5)); dirs.push([r * Math.cos(ph), r * Math.sin(ph), z]); }
  const rows = dirs.map(d => {
    const R = rotFromDown(d);
    const m = metrics(T, P, R, angle, layer, false);
    const fits = m.xy[0] <= bed.w - 10 && m.xy[1] <= bed.d - 10 && m.height <= bed.h;
    const score = m.proxy + (m.contact < MIN_BASE ? 1e6 : 0) + 2 * m.height + (fits ? 0 : 1e9);
    const dn = Math.hypot(...d);
    return {score, R, m, d: d.map(x => x / dn)};
  });
  const base = rows[0];
  const sorted = rows.slice(1).filter(r => r.score < 1e6).sort((a, b) => a.score - b.score);
  const picked = [];
  for (const r of sorted) {
    if ([...picked, base].every(p => Math.acos(Math.max(-1, Math.min(1, r.d[0] * p.d[0] + r.d[1] * p.d[1] + r.d[2] * p.d[2]))) * 180 / Math.PI > 12)) picked.push(r);
    if (picked.length >= top) break;
  }
  const ref = base.m.proxy || 1;
  return [base, ...picked].map((r, i) => {
    const full = metrics(T, P, r.R, angle, layer, true);
    return {id: i, name: i === 0 ? 'Posição atual (como está no arquivo)' : 'Alternativa ' + i, rot: r.R,
      supportRel: Math.round(100 * r.m.proxy / ref), contact: +r.m.contact.toFixed(1), height: +r.m.height.toFixed(1),
      zones: zonesOf(full.per, layer).slice(0, 6)};
  });
}

export function contactArea(T, R, angle = 45) {
  const P = prep(T);
  return metrics(T, P, R || [[1, 0, 0], [0, 1, 0], [0, 0, 1]], angle, 0.2, false).contact;
}
