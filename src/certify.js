// Certificacao do visual: confere se o que sera mostrado (G-code e peca final) esta completo e bate com a peca.
// Sao verificacoes objetivas; nao julgam estetica.

// tris: Float32Array em coordenadas da mesa (9 numeros por triangulo); data: saida do parseGcode
export function certify(data, tris, {layerH, bed}) {
  const checks = [], add = (name, ok, fail) => checks.push({name, ok, detail: ok ? '' : fail});
  const box = () => ({mn: [1e9, 1e9, 1e9], mx: [-1e9, -1e9, -1e9]});
  const grow = (b, a, o) => { for (let k = 0; k < 3; k++) { const v = a[o + k]; if (v < b.mn[k]) b.mn[k] = v; if (v > b.mx[k]) b.mx[k] = v; } };
  const mesh = box(), wall = box(), all = box(), part = box();
  for (let o = 0; o < tris.length; o += 3) grow(mesh, tris, o);
  const {pos, ty, layers, n} = data;
  for (let i = 0; i < n; i++) for (const o of [i * 6, i * 6 + 3]) {
    grow(all, pos, o);
    if (ty[i] === 0) grow(wall, pos, o);
    if (ty[i] === 0 || ty[i] === 1 || ty[i] === 3 || ty[i] === 5) grow(part, pos, o);
  }

  let empty = 0;
  for (let l = 0; l < layers.length; l++) if ((l + 1 < layers.length ? layers[l + 1] : n) <= layers[l]) empty++;
  add('Caminho de impressão gerado', n > 0 && layers.length > 0, 'o fatiamento não gerou traços');
  add('Todas as camadas desenhadas', layers.length > 0 && !empty, `${empty} camada(s) vazia(s): pode haver parte solta ou fina demais`);
  add('Desenho completo', !data.dropped, `peça muito grande: ${data.dropped} traços de preenchimento foram omitidos da prévia`);
  const dz = Math.abs(part.mx[2] - mesh.mx[2]), tolZ = Math.max(1, 3 * layerH);
  add('Altura igual à da peça', n > 0 && dz <= tolZ, `diferença de ${dz.toFixed(1)} mm: o topo pode ter detalhes que não serão impressos`);
  let dxy = 0;
  for (let k = 0; k < 2; k++) dxy = Math.max(dxy, Math.abs(wall.mn[k] - mesh.mn[k]), Math.abs(wall.mx[k] - mesh.mx[k]));
  add('Contorno igual ao da peça', n > 0 && dxy <= 1.5, `diferença de ${dxy.toFixed(1)} mm: partes finas podem não ser impressas`);
  add('Dentro da mesa', n > 0 && all.mn[0] >= -0.5 && all.mn[1] >= -0.5 && all.mx[0] <= bed[0] + 0.5 && all.mx[1] <= bed[1] + 0.5, 'há traços fora da área da mesa');

  // malha fechada: cada aresta deve pertencer a dois (ou um numero par de) triangulos
  const ids = new Map(), edges = new Map();
  const id = o => { const key = Math.round(tris[o] * 1000) + ',' + Math.round(tris[o + 1] * 1000) + ',' + Math.round(tris[o + 2] * 1000); let v = ids.get(key); if (v === undefined) { v = ids.size; ids.set(key, v); } return v; };
  for (let o = 0; o + 8 < tris.length; o += 9) {
    const a = id(o), b = id(o + 3), c = id(o + 6);
    for (const [p, q] of [[a, b], [b, c], [c, a]]) { if (p === q) continue; const e = p < q ? p * 1e7 + q : q * 1e7 + p; edges.set(e, (edges.get(e) || 0) ^ 1); }
  }
  let open = 0; for (const v of edges.values()) open += v;
  add('Modelo sem buracos', open <= edges.size * 0.005, `o arquivo tem ${open} arestas abertas: a peça final pode mostrar falhas`);
  return {ok: checks.every(c => c.ok), checks};
}
