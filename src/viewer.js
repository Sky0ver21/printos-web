// Visualizador WebGL leve: cada traco de extrusao vira uma "fita" solida arredondada, desenhada por
// instanciamento (poucos MB de memoria, sem bibliotecas). So redesenha quando o usuario mexe.

// categorias da legenda (a ordem define a cor e o que o usuario pode ligar/desligar)
export const LEGEND = [
  {label: 'Parede externa', color: [1, .58, .15], desc: 'A "pele" da peça: é o que você vê e toca. Define o acabamento da superfície.', types: [0]},
  {label: 'Parede interna', color: [.98, .86, .3], desc: 'Paredes por baixo da pele. Dão resistência e sustentam o topo.', types: [1]},
  {label: 'Preenchimento', color: [.86, .27, .27], desc: 'A estrutura oca dentro da peça. Quanto mais denso, mais forte e mais pesada.', types: [3]},
  {label: 'Topo e base', color: [.31, .62, 1], desc: 'Camadas sólidas que fecham a peça em cima e embaixo.', types: [5]},
  {label: 'Suporte', color: [1, .3, .78], desc: 'Estrutura temporária sob os balanços. É removida depois de imprimir.', types: [9]},
  {label: 'Face do suporte', color: [.72, .55, 1], desc: 'Camada fina entre o suporte e a peça, para soltar mais fácil e deixar a superfície melhor.', types: [10]},
  {label: 'Aba / saia', color: [.62, .66, .72], desc: 'Linhas no entorno que ajudam a peça a grudar na mesa. Também são removidas.', types: [11]},
  {label: 'Outros', color: [.85, .85, .85], desc: 'Demais movimentos de extrusão.', types: [14]}
];
const CAT_OF = new Uint8Array(16).fill(7);
LEGEND.forEach((c, i) => c.types.forEach(t => { CAT_OF[t] = i; }));

const VS = `
attribute vec3 a_pos; attribute vec2 a_n;
attribute vec3 i_p1; attribute vec3 i_p2; attribute vec4 i_m;
uniform mat4 u_m; uniform mat3 u_nm; uniform vec3 u_pal[10];
varying vec3 v_c; varying vec3 v_n;
void main(){
  vec3 d = i_p2 - i_p1; float L = length(d);
  vec3 a = L > 1e-5 ? d / L : vec3(1.,0.,0.);
  vec3 up = vec3(0.,0.,1.);
  vec3 b = normalize(cross(up, a));
  float hw = i_m.y * .5; float e = hw * i_m.w;
  float al = a_pos.x > .5 ? L + e : -e;
  vec3 p = i_p1 + a * al + b * (a_pos.y * hw) + up * (a_pos.z * i_m.z - i_m.z);
  gl_Position = u_m * vec4(p, 1.);
  v_n = u_nm * (b * a_n.x + up * a_n.y);
  v_c = u_pal[int(i_m.x + .5)];
}`;
const FS = `
precision mediump float;
varying vec3 v_c; varying vec3 v_n;
void main(){
  vec3 n = normalize(v_n);
  vec3 l = normalize(vec3(.35,.55,.75));
  float df = max(dot(n, l), 0.);
  float sp = pow(max(dot(reflect(-l, n), vec3(0.,0.,1.)), 0.), 20.);
  gl_FragColor = vec4(v_c * (.34 + .78 * df) + vec3(.10) * sp, 1.);
}`;

export function createViewer(cv, data, opts = {}) {
  const {layerH = 0.2, onInfo, bed: BED = [220, 220]} = opts;
  let gl = cv.getContext('webgl2', {antialias: true}), v2 = !!gl, ext = null;
  if (!gl) { gl = cv.getContext('webgl', {antialias: true}); ext = gl && gl.getExtension('ANGLE_instanced_arrays'); }
  if (!gl || (!v2 && !ext)) { onInfo && onInfo('Seu navegador não suporta o visualizador 3D (WebGL).'); return null; }
  const divisor = (loc, d) => v2 ? gl.vertexAttribDivisor(loc, d) : ext.vertexAttribDivisorANGLE(loc, d);
  const drawInst = (cnt, inst) => v2 ? gl.drawArraysInstanced(gl.TRIANGLES, 0, cnt, inst) : ext.drawArraysInstancedANGLE(gl.TRIANGLES, 0, cnt, inst);

  const {pos, ty, layers, n} = data, nl = layers.length;
  const ncat = LEGEND.length;
  // caixa e centro
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = pos[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
  const c = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
  const R = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) || 1;

  // particiona em categorias, com fim acumulado por camada
  const counts = new Uint32Array(ncat);
  for (let i = 0; i < n; i++) counts[CAT_OF[ty[i]]]++;
  const bufs = [], ends = [], fill = new Uint32Array(ncat), lens = new Float64Array(ncat);
  for (let k = 0; k < ncat; k++) { bufs.push(new Float32Array(counts[k] * 10)); ends.push(new Uint32Array(nl + 1)); }
  {
    let l = 0;
    for (let i = 0; i < n; i++) {
      while (l + 1 < nl && layers[l + 1] <= i) l++;
      const k = CAT_OF[ty[i]], o = fill[k]++ * 10, p = i * 6;
      const B = bufs[k];
      B[o] = pos[p]; B[o + 1] = pos[p + 1]; B[o + 2] = pos[p + 2]; B[o + 3] = pos[p + 3]; B[o + 4] = pos[p + 4]; B[o + 5] = pos[p + 5];
      B[o + 6] = k; B[o + 7] = 0.42; B[o + 8] = layerH; B[o + 9] = 0.5;
      lens[k] += Math.hypot(pos[p + 3] - pos[p], pos[p + 4] - pos[p + 1]);
      ends[k][l + 1] = fill[k];
    }
    for (let k = 0; k < ncat; k++) for (let q = 1; q <= nl; q++) if (ends[k][q] < ends[k][q - 1]) ends[k][q] = ends[k][q - 1];
  }
  // paleta por categoria (0..7) + mesa (8) + grade (9)
  const catPal = new Float32Array(30);
  LEGEND.forEach((c2, i) => catPal.set(c2.color, i * 3));
  catPal.set([.1, .12, .15], 8 * 3); catPal.set([.2, .23, .28], 9 * 3);

  // mesa de impressao (tamanho da maquina escolhida) + grade (instancias estaticas)
  const bed = [];
  const bx = (x1, y1, x2, y2, w, h, col, z) => bed.push(x1, y1, z, x2, y2, z, col, w, h, 0);
  bx(0, BED[1] / 2, 0, BED[0], BED[1] / 2, 0, 8, BED[1], 0.6, 0); // placa
  for (let g = 20; g < BED[1]; g += 20) bx(0, g, 0.02, BED[0], g, 0.02, 9, 0.25, 0.1, 0);
  for (let g = 20; g < BED[0]; g += 20) bx(g, 0, 0.02, g, BED[1], 0.02, 9, 0.25, 0.1, 0);
  const bedArr = Float32Array.from(bed);
  // corrige z da grade (acima da placa)
  for (let i = 0; i < bedArr.length; i += 10) if (bedArr[i + 6] === 9) { bedArr[i + 2] = 0.12; bedArr[i + 5] = 0.12; }

  // programa
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); return x; };
  const pg = gl.createProgram();
  gl.attachShader(pg, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pg, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(pg); gl.useProgram(pg);
  const L = n2 => gl.getAttribLocation(pg, n2);
  const aPos = L('a_pos'), aN = L('a_n'), iP1 = L('i_p1'), iP2 = L('i_p2'), iM = L('i_m');
  const uM = gl.getUniformLocation(pg, 'u_m'), uNM = gl.getUniformLocation(pg, 'u_nm'), uPal = gl.getUniformLocation(pg, 'u_pal');
  gl.uniform3fv(uPal, catPal);

  // geometria base: secao transversal (across, up) em 4 pontos -> 3 faixas, em x=0 e x=1
  const ring = [[-1, 0], [-.7, 1], [.7, 1], [1, 0]];
  const rn = [[-1, 0], [-.55, .83], [.55, .83], [1, 0]].map(v => { const l2 = Math.hypot(v[0], v[1]); return [v[0] / l2, v[1] / l2]; });
  const tpl = [];
  for (let s = 0; s < 3; s++) {
    const a = ring[s], b = ring[s + 1], na = rn[s], nb = rn[s + 1];
    const q = (x, p, nn) => tpl.push(x, p[0], p[1], nn[0], nn[1]);
    q(0, a, na); q(1, a, na); q(1, b, nb);
    q(0, a, na); q(1, b, nb); q(0, b, nb);
  }
  const tplBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, tplBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(tpl), gl.STATIC_DRAW);
  const NV = tpl.length / 5;
  const mkb = a => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); return b; };
  const gpu = bufs.map(b => b.length ? mkb(b) : null);
  const bedBuf = mkb(bedArr), bedCount = bedArr.length / 10;
  for (const a of [aPos, aN, iP1, iP2, iM]) gl.enableVertexAttribArray(a);
  divisor(aPos, 0); divisor(aN, 0); divisor(iP1, 1); divisor(iP2, 1); divisor(iM, 1);

  const V = {yaw: .6, pitch: .9, dist: R * 2.0, tx: 0, ty: 0, dirty: false, layer: nl, vis: new Array(ncat).fill(true)};
  const home = {yaw: V.yaw, pitch: V.pitch, dist: V.dist};
  const mul = (A, B) => { const O = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += A[k * 4 + i] * B[j * 4 + k]; O[j * 4 + i] = s; } return O; };
  const tr = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const bindInst = (buf) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.vertexAttribPointer(iP1, 3, gl.FLOAT, false, 40, 0); gl.vertexAttribPointer(iP2, 3, gl.FLOAT, false, 40, 12); gl.vertexAttribPointer(iM, 4, gl.FLOAT, false, 40, 24);
  };
  const draw = () => {
    V.dirty = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2), w = Math.max(1, Math.round(cv.clientWidth * dpr)), h = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(.043, .055, .078, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const cy = Math.cos(V.yaw), sy = Math.sin(V.yaw), cp = Math.cos(V.pitch), sp = Math.sin(V.pitch);
    const Rz = new Float32Array([cy, sy, 0, 0, -sy, cy, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const Rx = new Float32Array([1, 0, 0, 0, 0, sp, -cp, 0, 0, cp, sp, 0, 0, 0, 0, 1]);
    const f = 1 / Math.tan(.4), a = w / h, zn = R * .05, zf = R * 40, q = (zf + zn) / (zn - zf), r = 2 * zf * zn / (zn - zf);
    const P = new Float32Array([f / a, 0, 0, 0, 0, f, 0, 0, 0, 0, q, -1, 0, 0, r, 0]);
    const RR = mul(Rx, Rz);
    const M = mul(P, mul(tr(V.tx, V.ty, -V.dist), mul(RR, tr(-c[0], -c[1], -c[2]))));
    gl.uniformMatrix4fv(uM, false, M);
    gl.uniformMatrix3fv(uNM, false, new Float32Array([RR[0], RR[1], RR[2], RR[4], RR[5], RR[6], RR[8], RR[9], RR[10]]));
    gl.bindBuffer(gl.ARRAY_BUFFER, tplBuf);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 20, 0); gl.vertexAttribPointer(aN, 2, gl.FLOAT, false, 20, 12);
    bindInst(bedBuf); drawInst(NV, bedCount);
    const li = Math.min(V.layer, nl);
    for (let k = 0; k < ncat; k++) {
      if (!V.vis[k] || !gpu[k]) continue;
      const cnt = ends[k][li]; if (!cnt) continue;
      bindInst(gpu[k]); drawInst(NV, cnt);
    }
  };
  const req = () => { if (!V.dirty) { V.dirty = true; requestAnimationFrame(draw); } };
  const pts = new Map();
  cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY, e.button]); };
  cv.onpointerup = cv.onpointercancel = e => pts.delete(e.pointerId);
  cv.onpointermove = e => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p[0], dy = e.clientY - p[1];
    if (pts.size === 2) {
      const o = [...pts.entries()].find(k => k[0] !== e.pointerId)[1];
      const d0 = Math.hypot(p[0] - o[0], p[1] - o[1]), d1 = Math.hypot(e.clientX - o[0], e.clientY - o[1]);
      V.dist = Math.min(R * 8, Math.max(R * .25, V.dist * d0 / (d1 || 1))); V.tx += dx * R / 700; V.ty -= dy * R / 700;
    } else if (p[2] === 2) { V.tx += dx * R / 700; V.ty -= dy * R / 700; }
    else { V.yaw += dx * .008; V.pitch = Math.min(1.55, Math.max(.05, V.pitch + dy * .008)); }
    p[0] = e.clientX; p[1] = e.clientY; req();
  };
  cv.onwheel = e => { e.preventDefault(); V.dist = Math.min(R * 8, Math.max(R * .25, V.dist * (e.deltaY > 0 ? 1.1 : .9))); req(); };
  cv.ondblclick = () => { Object.assign(V, home, {tx: 0, ty: 0}); req(); };
  cv.oncontextmenu = e => e.preventDefault();
  const onResize = () => req(); window.addEventListener('resize', onResize);
  draw();
  const total = lens.reduce((s, v) => s + v, 0) || 1;
  onInfo && onInfo(`${n.toLocaleString('pt-BR')} traços · ${nl} camadas. Arraste para girar · roda/pinça para zoom · botão direito para mover · duplo clique volta à vista inicial.`);
  return {
    layers: nl,
    stats: Array.from(lens, v => 100 * v / total),
    setLayer(l) { V.layer = Math.max(1, Math.min(nl, l)); req(); },
    setCategory(k, b) { V.vis[k] = b; req(); },
    setView(kind) { if (kind === 'top') { V.pitch = 1.55; V.yaw = 0; } else if (kind === 'side') { V.pitch = .12; V.yaw = 0; } else Object.assign(V, home); V.tx = V.ty = 0; req(); },
    dispose() { window.removeEventListener('resize', onResize); const x = gl.getExtension('WEBGL_lose_context'); x && x.loseContext(); }
  };
}
