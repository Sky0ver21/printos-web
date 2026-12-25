import JSZip from 'jszip';
// Exportacao (plano Premium): G-code, STL e 3MF orientados, pacote ZIP, compartilhar, salvar em pasta/cartao, OctoPrint e Moonraker.
const te = s => new TextEncoder().encode(s);
export const FORMATS = [
  {id: 'gcode', label: 'G-code (.gcode)', ext: 'gcode', note: 'Aceito por Creality, Prusa, Anycubic, Elegoo, Artillery, Sovol, Klipper e OctoPrint.', mime: 'text/plain'},
  {id: 'gco', label: 'G-code Marlin (.gco)', ext: 'gco', note: 'Mesmo conteúdo, extensão curta para firmwares que só listam .gco.', mime: 'text/plain'},
  {id: 'g', label: 'G-code curto (.g)', ext: 'g', note: 'Mesmo conteúdo, extensão usada por RepRap/Duet.', mime: 'text/plain'},
  {id: 'stl', label: 'Modelo orientado (.stl)', ext: 'stl', note: 'A peça na posição escolhida, para abrir em qualquer fatiador (inclusive Bambu Studio, Orca e Cura).', mime: 'model/stl'},
  {id: '3mf', label: 'Modelo orientado (.3mf)', ext: '3mf', note: 'Mesma peça em 3MF (aceito por Bambu Studio, Orca, PrusaSlicer, Creality Print e Cura).', mime: 'model/3mf'},
  {id: 'zip', label: 'Pacote completo (.zip)', ext: 'zip', note: 'G-code + STL + resumo da impressão + configurações usadas.', mime: 'application/zip'}
];
export function stlToTriangles(buf) { const dv = new DataView(buf), n = dv.getUint32(80, true), out = new Float32Array(n * 9); for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) out[i * 9 + k] = dv.getFloat32(84 + i * 50 + 12 + k * 4, true); return out; }

export async function make3mf(stlBuf, name, cx = 110, cy = 110) {
  const T = stlToTriangles(stlBuf), map = new Map(), verts = [], tri = [];
  const vid = (x, y, z) => { const key = x + ',' + y + ',' + z; let i = map.get(key); if (i === undefined) { i = verts.length / 3; map.set(key, i); verts.push(x, y, z); } return i; };
  for (let i = 0; i < T.length; i += 9) tri.push(vid(T[i], T[i + 1], T[i + 2]), vid(T[i + 3], T[i + 4], T[i + 5]), vid(T[i + 6], T[i + 7], T[i + 8]));
  let vx = '', tx = '';
  for (let i = 0; i < verts.length; i += 3) vx += `<vertex x="${verts[i]}" y="${verts[i + 1]}" z="${verts[i + 2]}"/>`;
  for (let i = 0; i < tri.length; i += 3) tx += `<triangle v1="${tri[i]}" v2="${tri[i + 1]}" v3="${tri[i + 2]}"/>`;
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>');
  z.file('3D/3dmodel.model', `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${name.replace(/[<>&"]/g, '')}</metadata><metadata name="Application">PrintOS</metadata><resources><object id="1" type="model"><mesh><vertices>${vx}</vertices><triangles>${tx}</triangles></mesh></object></resources><build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 ${cx} ${cy} 0"/></build></model>`);
  return z.generateAsync({type: 'uint8array', compression: 'DEFLATE'});
}

// ctx: {gcode:Uint8Array, stl:ArrayBuffer, name, summary:string, config:object}
export async function buildFile(id, ctx) {
  const f = FORMATS.find(x => x.id === id);
  let data;
  if (id === 'gcode' || id === 'gco' || id === 'g') data = ctx.gcode;
  else if (id === 'stl') data = new Uint8Array(ctx.stl);
  else if (id === '3mf') data = await make3mf(ctx.stl, ctx.name, ctx.cx, ctx.cy);
  else {
    const z = new JSZip(); z.file(ctx.name + '.gcode', ctx.gcode); z.file(ctx.name + '.stl', ctx.stl);
    z.file('resumo.txt', ctx.summary); z.file('configuracoes.json', JSON.stringify(ctx.config, null, 2));
    data = await z.generateAsync({type: 'uint8array', compression: 'DEFLATE'});
  }
  return {blob: new Blob([data], {type: f.mime}), filename: ctx.name + '.' + f.ext};
}
export function download(blob, filename) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
export const canSavePicker = () => 'showSaveFilePicker' in window;
export async function saveAs(blob, filename) { const h = await window.showSaveFilePicker({suggestedName: filename}); const w = await h.createWritable(); await w.write(blob); await w.close(); }
export const canShare = blob => { try { return !!(navigator.canShare && navigator.canShare({files: [new File([blob], 'a.gcode', {type: 'text/plain'})]})); } catch (e) { return false; } };
export async function share(blob, filename) { await navigator.share({files: [new File([blob], filename, {type: blob.type || 'text/plain'})], title: filename}); }

// Envio direto para a rede local. Observacao: um site https so consegue falar com impressoras que tambem usem https
// (o navegador bloqueia http local). Por isso a UI avisa e oferece as outras opcoes.
export async function sendOctoPrint(base, key, blob, filename, print) {
  const fd = new FormData(); fd.append('file', blob, filename); fd.append('select', 'true'); fd.append('print', print ? 'true' : 'false');
  const r = await fetch(base.replace(/\/+$/, '') + '/api/files/local', {method: 'POST', headers: {'X-Api-Key': key}, body: fd});
  if (!r.ok) throw new Error('OctoPrint respondeu ' + r.status);
}
export async function sendMoonraker(base, blob, filename, print) {
  const fd = new FormData(); fd.append('file', blob, filename); if (print) fd.append('print', 'true');
  const r = await fetch(base.replace(/\/+$/, '') + '/server/files/upload', {method: 'POST', body: fd});
  if (!r.ok) throw new Error('Moonraker respondeu ' + r.status);
}

// Todos os resultados num ZIP: uma pasta por impressora, cada uma com o G-code e o resumo.
export async function buildAll(items) {
  const z = new JSZip();
  for (const it of items) { const d = (it.folder || 'impressora') + '/'; let nome = it.name;
    for (let k = 2; z.file(d + nome + '.gcode'); k++) nome = it.name.slice(0, Math.max(1, Math.min(it.name.length, 8 - String(k).length))) + k; // mesas com nome igual: nao apaga a anterior e cabe em 8 letras
    z.file(d + nome + '.gcode', it.gcode); z.file(d + nome + '_resumo.txt', it.summary); }
  const data = await z.generateAsync({type: 'uint8array', compression: 'DEFLATE'});
  return {blob: new Blob([data], {type: 'application/zip'}), filename: 'printos_resultados.zip'};
}
