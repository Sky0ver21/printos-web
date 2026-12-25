// Leitura de STL / 3MF no navegador. Triangulos = Float32Array [x1,y1,z1,x2,y2,z2,x3,y3,z3, ...]
import JSZip from 'jszip';
import {Pacote} from './malha3mf.js';

const num = s => parseFloat(s);

// Quem decide o tipo e o conteudo, nao o nome: o celular salva 3MF como .zip ou sem extensao. Mesmas regras do PrintOS Cinema.
const EXT = /(\.(stl|3mf|gcode|gco|g|bgcode|zip))+$/i;
const OUTROS = [['Rar!', 'Este arquivo é um RAR. Extraia e envie os arquivos de dentro, ou compacte como ZIP.'], ['7z\xbc\xaf', 'Este arquivo é um 7z. Extraia e envie os arquivos de dentro, ou compacte como ZIP.'], ['GCDE', 'Este é um G-code binário da Prusa. No fatiador, desligue o G-code binário e exporte de novo.'], ['ISO-10303', 'Este é um arquivo STEP. Abra no programa de desenho e exporte como STL ou 3MF.'], ['<!doctype html', 'Isto é uma página da internet, não a peça. Baixe o arquivo de novo pelo botão de download do site.'], ['<html', 'Isto é uma página da internet, não a peça. Baixe o arquivo de novo pelo botão de download do site.']];
async function abrir(buf, name) {
  const b = new Uint8Array(buf);
  if (b.length >= 84) { const n = new DataView(buf).getUint32(80, true); if (n && b.length === 84 + 50 * n) return {kind: 'stl', name, buf}; }
  if (b[0] === 80 && b[1] === 75) {
    let zip; try { zip = await JSZip.loadAsync(buf); } catch { throw new Error('Este arquivo está incompleto ou danificado. Baixe ou exporte de novo.'); }
    const nomes = Object.keys(zip.files), modelos = nomes.filter(n => /\.model$/i.test(n)), gs = nomes.filter(n => /^\/?Metadata\/[^/]*\.gcode$/i.test(n)).sort();
    const solto = nomes.some(n => /\.(stl|3mf)$/i.test(n)) && !nomes.some(n => /^\/?(\[Content_Types\]\.xml|_rels\/\.rels|3D\/)/i.test(n));   // pasta compactada, nao um 3MF
    if (solto || !modelos.length && !gs.length) return {kind: 'zip', name, zip};
    if (gs.length) { let tem = false; for (const n of modelos) if (!tem && (await zip.files[n].async('string')).search(/<triangle\s/) >= 0) tem = true; if (!tem) return {kind: 'gcode', name, text: await zip.files[gs[0]].async('string')}; }
    return {kind: '3mf', name, buf, zip};
  }
  const t = new TextDecoder('latin1').decode(b.subarray(0, 4e6)), ini = t.slice(0, 4096).trimStart().toLowerCase();
  for (const [m, aviso] of OUTROS) if (ini.startsWith(m.toLowerCase())) throw new Error(aviso);
  if (ini.startsWith('solid') && /\bfacet\b/i.test(t)) return {kind: 'stl', name, buf};
  if (!t.includes('\0') && /^\s*(G0*[0-3]\s*[XYZEF]|G28|G9[0-2]\b|M10[49]\b|M8[23]\b|M1[49]0\b)/im.test(t)) return {kind: 'gcode', name, text: new TextDecoder().decode(b)};
  if (/\.stl$/i.test(name) && b.length > 84) return {kind: 'stl', name, buf};
  throw new Error('Este arquivo não abre aqui. Use STL, 3MF, G-code ou ZIP.');
}
export async function openModel(file) {
  const name = file.name, m = await abrir(await file.arrayBuffer(), name);
  if (m.kind !== 'zip') return m;
  const parts = [], gcodes = [];   // ZIP: cada arquivo (e cada mesa de um 3MF) vira uma "mesa"; ZIP dentro de ZIP tambem
  let fora = 0;
  const entrar = async (zip, nivel) => {
    for (const path of Object.keys(zip.files).sort()) {
      const f = zip.files[path], short = path.split('/').pop();
      if (f.dir || /(^|\/)(__MACOSX|\.)/.test(path) || !(EXT.test(short) || !short.includes('.'))) continue;
      if (parts.length >= 60) { if (/\.(stl|3mf)$/i.test(short)) fora++; continue; }
      let p; try { p = await abrir(await f.async('arraybuffer'), short); } catch { continue; }
      if (p.kind === 'zip') { if (nivel < 3) await entrar(p.zip, nivel + 1); } else (p.kind === 'gcode' ? gcodes : parts).push(p);
    }
  };
  await entrar(m.zip, 0);
  if (!parts.length && gcodes.length) return {...gcodes[0], mais: gcodes.length - 1};
  if (!parts.length) throw new Error('O ZIP não tem nenhum arquivo STL, 3MF ou G-code que eu consiga abrir.');
  return {kind: 'bundle', name, parts, fora};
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
      model.flat.push({n: model.flat.length + 1, name: part.name.replace(EXT, '') + (part.kind === '3mf' ? ' · mesa ' + pl.n + (multi ? ' — ' + pl.name : '') : ''), origMin: pl.origMin, origG: pl.origG, sub: part, subPlate: pl.n});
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
      const b = new Uint8Array(buf, 0, 84);   // STL montado no PrintOS Cinema: a paleta vai no cabecalho e o indice no fim de cada triangulo
      if (b[14] === 0 && b[15] === 67) { const pal = [0]; for (let i = 0; i < Math.min(21, b[16]); i++) pal.push((b[17 + i * 3] << 16 | b[18 + i * 3] << 8 | b[19 + i * 3]) + 1); T.cor = new Int32Array(n); for (let i = 0; i < n; i++) T.cor[i] = pal[dv.getUint16(84 + i * 50 + 48, true)] || 0; }
      return T;
    }
  }
  const txt = new TextDecoder().decode(buf);
  const v = [...txt.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].flatMap(m => [num(m[1]), num(m[2]), num(m[3])]);
  return Float32Array.from(v.slice(0, Math.floor(v.length / 9) * 9));
}

// Le a mesa pedida com as cores (partes por filamento, materiais do 3MF e pintura a mao). T.cor: 0xRRGGBB + 1 por triangulo.
async function tresMF(model, plate) {
  const p = model.pacote || (model.pacote = await Pacote.abrir(new Blob([model.buf]))), usos = p.lista().filter(([, , m]) => m === null || m === plate), partes = [];
  for (const [oid, m] of usos) {
    const t = await p.malha(oid), T = new Float32Array(t.length), e = p.escala;
    for (let i = 0; i < t.length; i += 3) { const [x, y, z] = [t[i], t[i + 1], t[i + 2]]; T[i] = (x * m[0] + y * m[3] + z * m[6] + m[9]) * e; T[i + 1] = (x * m[1] + y * m[4] + z * m[7] + m[10]) * e; T[i + 2] = (x * m[2] + y * m[5] + z * m[8] + m[11]) * e; }
    partes.push([T, t.cor]);
  }
  const n = partes.reduce((s, [T]) => s + T.length, 0), out = new Float32Array(n), cor = new Int32Array(n / 9); let k = 0;
  for (const [T, c] of partes) { out.set(T, k); if (c) cor.set(c, k / 9); k += T.length; }
  if (cor.some(c => c)) out.cor = cor;
  return out;
}

export async function getTriangles(model, plate) {
  if (model.kind === 'bundle') { const e = model.flat.find(x => x.n === plate); if (!e) throw new Error('Peça não encontrada no ZIP.'); return getTriangles(e.sub, e.subPlate); }
  if (model.kind === 'stl') return stlTriangles(model.buf);
  try { const T = await tresMF(model, plate); if (T.length) return T; } catch (e) { console.warn('leitura com cores falhou, usando a simples:', e); }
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
