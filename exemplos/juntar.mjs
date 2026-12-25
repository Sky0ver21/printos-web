// node exemplos/juntar.mjs -> docs/exemplos/ (STL de uma cor e 3MF coloridos)
import fs from 'fs'; import JSZip from 'jszip';
const D = new URL('./partes/', import.meta.url), S = new URL('../docs/exemplos/', import.meta.url), ler = n => fs.readFileSync(new URL(n + '.stl', D));
const malha = (n, m = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]) => { const b = ler(n), q = b.readUInt32LE(80), v = new Map(), vs = [], ts = []; for (let i = 0; i < q; i++) { const t = []; for (let k = 0; k < 3; k++) { const o = 96 + i * 50 + k * 12, p = [0, 4, 8].map(e => +b.readFloatLE(o + e).toFixed(4)), c = p.join(' '); if (!v.has(c)) { v.set(c, vs.length); vs.push(p); } t.push(v.get(c)); } if (new Set(t).size === 3) ts.push(t); } return {vs, ts, m}; };
async function tresMF(nome, partes) {
  const cores = [...new Set(partes.map(p => p.cor))]; let r = `<basematerials id="1">${cores.map((c, i) => `<base name="Cor ${i + 1}" displaycolor="${c}FF"/>`).join('')}</basematerials>`;
  partes.forEach((p, i) => { const g = malha(p.stl); r += `<object id="${i + 2}" type="model" pid="1" pindex="${cores.indexOf(p.cor)}"><mesh><vertices>${g.vs.map(v => `<vertex x="${v[0]}" y="${v[1]}" z="${v[2]}"/>`).join('')}</vertices><triangles>${g.ts.map(t => `<triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`).join('')}</triangles></mesh></object>`; });
  const id = partes.length + 2; r += `<object id="${id}" type="model"><components>${partes.map((p, i) => `<component objectid="${i + 2}" transform="${(p.m || [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]).join(' ')}"/>`).join('')}</components></object>`;
  const z = new JSZip(); z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>');
  z.file('3D/3dmodel.model', `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="pt-BR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>${r}</resources><build><item objectid="${id}"/></build></model>`);
  fs.writeFileSync(new URL(nome + '.3mf', S), await z.generateAsync({type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: {level: 9}}));
}
fs.mkdirSync(S, {recursive: true});
fs.copyFileSync(new URL('cubo.stl', D), new URL('cubo-20mm.stl', S)); fs.copyFileSync(new URL('suporte.stl', D), new URL('suporte-celular.stl', S));
await tresMF('chaveiro-2-cores', [{stl: 'chaveiro-base', cor: '#1F4FB8'}, {stl: 'chaveiro-estrela', cor: '#F7D11E'}]);
const em = (x, y, z) => [1, 0, 0, 0, 1, 0, 0, 0, 1, x, y, z];
await tresMF('foguete-4-cores', [{stl: 'foguete-motor', cor: '#2BB3A3'}, {stl: 'foguete-corpo', cor: '#F2EEE6', m: em(0, 0, 21.87)}, {stl: 'foguete-ponta', cor: '#FF6A1A', m: em(0, 0, 57.87)}, {stl: 'foguete-vidro', cor: '#1F4FB8', m: [1, 0, 0, 0, 0, 1, 0, -1, 0, 0, -16.6, 46.87]}]);
await tresMF('caixa-com-tampa', [{stl: 'caixa', cor: '#C9CDD4'}, {stl: 'tampa', cor: '#C8232C', m: em(70, 0, 0)}]);
for (const f of fs.readdirSync(S)) console.log(f, fs.statSync(new URL(f, S)).size);
