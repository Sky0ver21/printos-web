// Leitura de STL / 3MF no navegador. Triangulos = Float32Array [x1,y1,z1,x2,y2,z2,x3,y3,z3, ...]
import JSZip from 'jszip';

const num = s => parseFloat(s);

export async function openModel(file) {
  const buf = await file.arrayBuffer();
  const name = file.name;
  if (/\.stl$/i.test(name)) return {kind: 'stl', name, buf};
  if (/\.3mf$/i.test(name)) return {kind: '3mf', name, buf, zip: await JSZip.loadAsync(buf)};
  if (/\.zip$/i.test(name)) {   // ZIP com varios STL / 3MF dentro: cada arquivo (e cada mesa de um 3MF) vira uma "mesa"
    const z = await JSZip.loadAsync(buf), parts = [];
    for (const path of Object.keys(z.files).sort()) {
      const f = z.files[path];
      if (f.dir || /(^|\/)(__MACOSX|\.)/.test(path) || !/\.(stl|3mf)$/i.test(path)) continue;
      if (parts.length >= 60) break;
      const b = await f.async('arraybuffer'), short = path.split('/').pop();
      parts.push(/\.stl$/i.test(short) ? {kind: 'stl', name: short, buf: b} : {kind: '3mf', name: short, buf: b, zip: await JSZip.loadAsync(b)});
    }
    if (!parts.length) throw new Error('O ZIP não tem nenhum arquivo .stl ou .3mf.');
    return {kind: 'bundle', name, parts};
  }
  throw new Error('Formato não suportado. Use .stl, .3mf ou um .zip com eles');
}

async function text(zip, path) {
  const f = zip.file(path.replace(/^\//, ''));
  return f ? await f.async('string') : null;
}

export async function listPlates(model) {
  if (model.kind === 'bundle') {
    model.flat = [];
    for (const part of model.parts) for (const pl of await listPlates(part)) {
      const multi = part.kind === '3mf' && pl.name;
      model.flat.push({n: model.flat.length + 1, name: part.name.replace(/\.(stl|3mf)$/i, '') + (part.kind === '3mf' ? ' · mesa ' + pl.n + (multi ? ' — ' + pl.name : '') : ''), origMin: pl.origMin, origG: pl.origG, sub: part, subPlate: pl.n});
    }
    return model.flat;
  }
  if (model.kind === 'stl') return [{n: 1, name: 'peça única', origMin: null, origG: null}];
  const zip = model.zip;
  const info = {};
  const si = await text(zip, 'Metadata/slice_info.config');
  if (si) {
    for (const pl of si.matchAll(/<plate>([\s\S]*?)<\/plate>/g)) {
      const idx = /key="index" value="(\d+)"/.exec(pl[1]);
      const pred = /key="prediction" value="(\d+)"/.exec(pl[1]);
      const w = /key="weight" value="([\d.]+)"/.exec(pl[1]);
      const nm = [...pl[1].matchAll(/<object [^>]*name="([^"]*)"/g)].map(m => m[1]);
      if (idx) info[+idx[1]] = {origMin: pred ? +pred[1] / 60 : null, origG: w ? +w[1] : null, name: nm.join(', ')};
    }
  }
  const ms = await text(zip, 'Metadata/model_settings.config');
  let ids = [];
  if (ms) for (const m of ms.matchAll(/key="plater_id" value="(\d+)"/g)) ids.push(+m[1]);
  ids = [...new Set(ids)].sort((a, b) => a - b);
  if (!ids.length) ids = [1];
  return ids.map(n => ({n, name: (info[n] && info[n].name) || (ids.length > 1 ? `mesa ${n}` : 'projeto'), origMin: info[n] ? info[n].origMin : null, origG: info[n] ? info[n].origG : null}));
}

function parseMat(s) {
  const v = s ? s.trim().split(/\s+/).map(num) : [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  return v.length === 12 ? v : [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
}
const apply = (m, x, y, z) => [x * m[0] + y * m[3] + z * m[6] + m[9], x * m[1] + y * m[4] + z * m[7] + m[10], x * m[2] + y * m[5] + z * m[8] + m[11]];

function readObjects(xml) {
  const out = {};
  for (const o of xml.matchAll(/<object\b[^>]*\bid="(\d+)"[^>]*>([\s\S]*?)<\/object>/g)) {
    const body = o[2];
    if (!body.includes('<mesh>')) continue;
    const vs = [];
    for (const v of body.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)) vs.push(num(v[1]), num(v[2]), num(v[3]));
    const ts = [];
    for (const t of body.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)) ts.push(+t[1], +t[2], +t[3]);
    out[o[1]] = {vs, ts};
  }
  return out;
}

function stlTriangles(buf) {
  const dv = new DataView(buf);
  if (buf.byteLength > 84) {
    const n = dv.getUint32(80, true);
    if (84 + n * 50 === buf.byteLength) {
      const T = new Float32Array(n * 9);
      for (let i = 0; i < n; i++) {
        const o = 84 + i * 50 + 12;
        for (let k = 0; k < 9; k++) T[i * 9 + k] = dv.getFloat32(o + k * 4, true);
      }
      return T;
    }
  }
  const txt = new TextDecoder().decode(buf);
  const v = [...txt.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].flatMap(m => [num(m[1]), num(m[2]), num(m[3])]);
  return Float32Array.from(v.slice(0, Math.floor(v.length / 9) * 9));
}

export async function getTriangles(model, plate) {
  if (model.kind === 'bundle') { const e = model.flat.find(x => x.n === plate); if (!e) throw new Error('Peça não encontrada no ZIP.'); return getTriangles(e.sub, e.subPlate); }
  if (model.kind === 'stl') return stlTriangles(model.buf);
  const zip = model.zip;
  const main = await text(zip, '3D/3dmodel.model');
  if (!main) throw new Error('3MF inválido (sem 3D/3dmodel.model)');
  // objetos da mesa pedida
  let ids = null;
  const ms = await text(zip, 'Metadata/model_settings.config');
  if (ms) {
    for (const pl of ms.matchAll(/<plate>([\s\S]*?)<\/plate>/g)) {
      const m = /key="plater_id" value="(\d+)"/.exec(pl[1]);
      if (m && +m[1] === plate) ids = [...pl[1].matchAll(/key="object_id" value="(\d+)"/g)].map(x => x[1]);
    }
  }
  const items = {};
  for (const tag of main.matchAll(/<item\b([^>]*)\/>/g)) {
    const oid = /objectid="(\d+)"/.exec(tag[1]);
    const tr = /transform="([^"]*)"/.exec(tag[1]);
    if (oid) items[oid[1]] = tr ? tr[1] : '';
  }
  if (!ids) ids = Object.keys(items);
  const cache = {};
  const tris = [];
  const mainObjs = () => cache['3D/3dmodel.model'] || (cache['3D/3dmodel.model'] = readObjects(main));
  for (const oid of ids) {
    if (!(oid in items)) continue;
    const itemM = parseMat(items[oid]);
    const ob = new RegExp('<object\\b[^>]*\\bid="' + oid + '"[^>]*>([\\s\\S]*?)</object>').exec(main);
    if (!ob) continue;
    const comps = [...ob[1].matchAll(/<component\b([^>]*)\/>/g)];
    const parts = [];
    if (!comps.length) parts.push([mainObjs()[oid], parseMat('')]);
    else for (const c of comps) {
      const p = /p:path="([^"]*)"/.exec(c[1]);
      const cid = /objectid="(\d+)"/.exec(c[1])[1];
      const tr = /transform="([^"]*)"/.exec(c[1]);
      let objs;
      if (p) {
        const path = p[1].replace(/^\//, '');
        if (!cache[path]) cache[path] = readObjects(await text(zip, path));
        objs = cache[path];
      } else objs = mainObjs();
      parts.push([objs[cid], parseMat(tr ? tr[1] : '')]);
    }
    for (const [mesh, cm] of parts) {
      if (!mesh) continue;
      const {vs, ts} = mesh;
      const tv = new Float64Array(vs.length);
      for (let i = 0; i < vs.length; i += 3) {
        const a = apply(cm, vs[i], vs[i + 1], vs[i + 2]);
        const b = apply(itemM, a[0], a[1], a[2]);
        tv[i] = b[0]; tv[i + 1] = b[1]; tv[i + 2] = b[2];
      }
      for (let i = 0; i < ts.length; i += 3) for (let k = 0; k < 3; k++) { const o = ts[i + k] * 3; tris.push(tv[o], tv[o + 1], tv[o + 2]); }
    }
  }
  if (!tris.length) throw new Error('Nenhuma malha encontrada nessa mesa.');
  return Float32Array.from(tris);
}

// Aplica rotacao R (3x3 linha-maior), apoia na mesa (z min = 0) e centra em XY na origem. Retorna STL binario.
export function toStl(T, R) {
  const n = T.length / 9;
  const P = new Float64Array(T.length);
  let mnx = 1e18, mxx = -1e18, mny = 1e18, mxy = -1e18, mnz = 1e18, mxz = -1e18;
  for (let i = 0; i < T.length; i += 3) {
    let x = T[i], y = T[i + 1], z = T[i + 2];
    if (R) { const a = R[0][0] * x + R[0][1] * y + R[0][2] * z, b = R[1][0] * x + R[1][1] * y + R[1][2] * z, c = R[2][0] * x + R[2][1] * y + R[2][2] * z; x = a; y = b; z = c; }
    P[i] = x; P[i + 1] = y; P[i + 2] = z;
    if (x < mnx) mnx = x; if (x > mxx) mxx = x; if (y < mny) mny = y; if (y > mxy) mxy = y; if (z < mnz) mnz = z; if (z > mxz) mxz = z;
  }
  const cx = (mnx + mxx) / 2, cy = (mny + mxy) / 2;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, n, true);
  for (let i = 0; i < n; i++) {
    const o = 84 + i * 50 + 12;
    for (let v = 0; v < 3; v++) {
      dv.setFloat32(o + v * 12, P[i * 9 + v * 3] - cx, true);
      dv.setFloat32(o + v * 12 + 4, P[i * 9 + v * 3 + 1] - cy, true);
      dv.setFloat32(o + v * 12 + 8, P[i * 9 + v * 3 + 2] - mnz, true);
    }
  }
  return {buf, size: [mxx - mnx, mxy - mny, mxz - mnz]};
}
