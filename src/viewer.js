// Visualizador WebGL leve (sem bibliotecas). Dois modos:
//  - "Peça final": a malha original suave e iluminada (com linhas de camada sutis), os suportes por cima e a mesa;
//  - "Camadas": cada traço de extrusão do G-code como fita sólida (paredes, preenchimento, suporte...).
// Também serve para ver só a mesa com as peças posicionadas (data = null). Só redesenha quando o usuário mexe.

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
export const FILAMENT_COLORS = [['Cinza', [.78, .8, .84]], ['Branco', [.96, .96, .95]], ['Preto', [.13, .13, .15]], ['Vermelho', [.85, .16, .16]], ['Laranja', [.95, .5, .1]], ['Amarelo', [.97, .82, .15]], ['Verde', [.2, .65, .3]], ['Azul', [.18, .42, .88]], ['Roxo', [.5, .3, .8]]];
const CAT_OF = new Uint8Array(16).fill(7);
LEGEND.forEach((c, i) => c.types.forEach(t => { CAT_OF[t] = i; }));
const SUPPORT_CATS = [4, 5, 6];   // suporte, face do suporte, aba/saia (aparecem no modo "Peça final")

/* ---------- normais suaves (soldando vertices; vinco a partir de ~38 graus) ---------- */
export function smoothMesh(T, crease = 38) {
  const nT = T.length / 9, fn = new Float32Array(nT * 3), fa = new Float32Array(nT);
  for (let i = 0; i < nT; i++) {
    const o = i * 9, ax = T[o + 3] - T[o], ay = T[o + 4] - T[o + 1], az = T[o + 5] - T[o + 2], bx = T[o + 6] - T[o], by = T[o + 7] - T[o + 1], bz = T[o + 8] - T[o + 2];
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx, l = Math.hypot(cx, cy, cz) || 1e-12;
    fn[i * 3] = cx / l; fn[i * 3 + 1] = cy / l; fn[i * 3 + 2] = cz / l; fa[i] = l;
  }
  const map = new Map(), vid = new Int32Array(nT * 3); let nv = 0;
  for (let k = 0; k < nT * 3; k++) {
    const key = Math.round(T[k * 3] * 1000) + ',' + Math.round(T[k * 3 + 1] * 1000) + ',' + Math.round(T[k * 3 + 2] * 1000);
    let id = map.get(key); if (id === undefined) { id = nv++; map.set(key, id); } vid[k] = id;
  }
  map.clear();
  const cnt = new Uint32Array(nv + 1); for (let k = 0; k < nT * 3; k++) cnt[vid[k] + 1]++;
  for (let i = 0; i < nv; i++) cnt[i + 1] += cnt[i];
  const fill = cnt.slice(0, nv), adj = new Uint32Array(nT * 3);
  for (let k = 0; k < nT * 3; k++) adj[fill[vid[k]]++] = (k / 3) | 0;
  const cosC = Math.cos(crease * Math.PI / 180), out = new Float32Array(nT * 3 * 6);
  for (let k = 0; k < nT * 3; k++) {
    const f = (k / 3) | 0, v = vid[k]; let sx = 0, sy = 0, sz = 0;
    for (let q = cnt[v]; q < cnt[v + 1]; q++) {
      const g = adj[q], d = fn[g * 3] * fn[f * 3] + fn[g * 3 + 1] * fn[f * 3 + 1] + fn[g * 3 + 2] * fn[f * 3 + 2];
      if (d >= cosC) { sx += fn[g * 3] * fa[g]; sy += fn[g * 3 + 1] * fa[g]; sz += fn[g * 3 + 2] * fa[g]; }
    }
    const l = Math.hypot(sx, sy, sz) || 1, o = k * 6;
    out[o] = T[k * 3]; out[o + 1] = T[k * 3 + 1]; out[o + 2] = T[k * 3 + 2]; out[o + 3] = sx / l; out[o + 4] = sy / l; out[o + 5] = sz / l;
  }
  return out;
}

const VS = `
attribute vec3 a_pos; attribute vec2 a_n;
attribute vec3 i_p1; attribute vec3 i_p2; attribute vec4 i_m;
uniform mat4 u_m; uniform mat3 u_nm; uniform vec3 u_pal[10]; uniform vec3 u_fil[16]; uniform float u_cores;
varying vec3 v_c; varying vec3 v_n; varying float v_lit;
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
  float fil = floor((i_m.x + .5) / 16.), cat = i_m.x - fil * 16.;   // categoria + 16 x filamento
  v_c = u_cores > .5 && cat < 7.5 ? u_fil[int(fil + .5)] : u_pal[int(cat + .5)]; v_lit = cat > 7.5 && cat < 8.5 ? 0. : 1.;
}`;
const FS = `
precision mediump float;
varying vec3 v_c; varying vec3 v_n; varying float v_lit;
void main(){
  if (v_lit < .5) { gl_FragColor = vec4(v_c, 1.); return; }
  vec3 n = normalize(v_n);
  vec3 l = normalize(vec3(.35,.55,.75));
  float df = max(dot(n, l), 0.);
  float sp = pow(max(dot(reflect(-l, n), vec3(0.,0.,1.)), 0.), 20.);
  gl_FragColor = vec4(v_c * (.34 + .78 * df) + vec3(.10) * sp, 1.);
}`;
const MVS = `
attribute vec3 m_pos; attribute vec3 m_n;
uniform mat4 u_m; uniform mat3 u_nm;
varying vec3 v_n; varying vec3 v_nw; varying float v_z;
void main(){ v_n = u_nm * m_n; v_nw = m_n; v_z = m_pos.z; gl_Position = u_m * vec4(m_pos, 1.); }`;
const MFS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 v_n; varying vec3 v_nw; varying float v_z;
uniform vec3 u_col; uniform float u_clip; uniform float u_lh;
void main(){
  if (v_z > u_clip) discard;
  vec3 n = normalize(v_n); float back = 1.;
  if (!gl_FrontFacing) { n = -n; back = .45; }
  vec3 L1 = normalize(vec3(-.45,.55,.75)), L2 = normalize(vec3(.65,.15,.35)), H = normalize(L1 + vec3(0.,0.,1.));
  float key = max(dot(n, L1), 0.), fill = max(dot(n, L2), 0.);
  float amb = mix(.30, .46, n.y * .5 + .5);
  float spec = pow(max(dot(n, H), 0.), 48.) * .22;
  float rim = pow(1. - max(n.z, 0.), 3.) * .14;
  // linhas de camada sutis nas paredes (como numa impressao FDM real)
  float lines = .5 + .5 * sin(6.2831853 * v_z / u_lh);
  float wall = 1. - abs(v_nw.z);
  float shade = 1. - .045 * lines * wall;
  vec3 c = u_col * (amb + .62 * key + .22 * fill) * shade + vec3(spec) + u_col * rim;
  gl_FragColor = vec4(c * back, 1.);
}`;

export function createViewer(cv, data, opts = {}) {
  const {layerH = 0.2, onInfo, bed: BED = [220, 220], parts = null} = opts;
  let gl = cv.getContext('webgl2', {antialias: true}), v2 = !!gl, ext = null;
  if (!gl) { gl = cv.getContext('webgl', {antialias: true}); ext = gl && gl.getExtension('ANGLE_instanced_arrays'); }
  if (!gl || (!v2 && !ext)) { onInfo && onInfo('Seu navegador não suporta o visualizador 3D (WebGL).'); return null; }
  const divisor = (loc, d) => v2 ? gl.vertexAttribDivisor(loc, d) : ext.vertexAttribDivisorANGLE(loc, d);
  const drawInst = (cnt, inst) => v2 ? gl.drawArraysInstanced(gl.TRIANGLES, 0, cnt, inst) : ext.drawArraysInstancedANGLE(gl.TRIANGLES, 0, cnt, inst);

  const hasPath = !!(data && data.n > 0);
  if (!data) data = {pos: new Float32Array(0), ty: new Uint8Array(0), layers: new Uint32Array([0]), n: 0};
  const {pos, ty, layers, n} = data, nl = layers.length;
  const ncat = LEGEND.length;

  // caixa da peca (malhas ou G-code) e da mesa
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  const grow = (a, step) => { for (let i = 0; i < a.length; i += step) for (let k = 0; k < 3; k++) { const v = a[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; } };
  if (parts && parts.length) parts.forEach(p => grow(p.tris, 3)); else grow(pos, 3);
  if (mn[0] > mx[0]) { mn = [0, 0, 0]; mx = [BED[0], BED[1], 10]; }
  const cPart = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
  const RPart = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) || 1;
  const cBed = [BED[0] / 2, BED[1] / 2, 0], RBed = Math.max(BED[0], BED[1]);
  const bedOnly = !hasPath && !(parts && parts.length);

  // trajetos particionados por categoria
  const counts = new Uint32Array(ncat);
  for (let i = 0; i < n; i++) counts[CAT_OF[ty[i]]]++;
  const bufs = [], ends = [], fill = new Uint32Array(ncat), lens = new Float64Array(ncat);
  for (let k = 0; k < ncat; k++) { bufs.push(new Float32Array(counts[k] * 10)); ends.push(new Uint32Array(nl + 1)); }
  {
    let l = 0;
    for (let i = 0; i < n; i++) {
      while (l + 1 < nl && layers[l + 1] <= i) l++;
      const k = CAT_OF[ty[i]], o = fill[k]++ * 10, p = i * 6, B = bufs[k];
      B[o] = pos[p]; B[o + 1] = pos[p + 1]; B[o + 2] = pos[p + 2]; B[o + 3] = pos[p + 3]; B[o + 4] = pos[p + 4]; B[o + 5] = pos[p + 5];
      B[o + 6] = k + 16 * (data.cor ? data.cor[i] : 0); B[o + 7] = 0.42; B[o + 8] = layerH; B[o + 9] = 0.5;
      lens[k] += Math.hypot(pos[p + 3] - pos[p], pos[p + 4] - pos[p + 1]);
      ends[k][l + 1] = fill[k];
    }
    for (let k = 0; k < ncat; k++) for (let q = 1; q <= nl; q++) if (ends[k][q] < ends[k][q - 1]) ends[k][q] = ends[k][q - 1];
  }
  const catPal = new Float32Array(30);
  LEGEND.forEach((c2, i) => catPal.set(c2.color, i * 3));
  catPal.set([.11, .125, .16], 8 * 3); catPal.set([.26, .29, .36], 9 * 3);   // placa e grade
  const paperPal = catPal.slice(); paperPal.set([.84, .85, .87], 8 * 3); paperPal.set([.68, .7, .74], 9 * 3);   // mesa clara para o PDF

  // mesa: placa em faixas de 10 mm (as emendas viram a grade) + moldura. seg(x1,y1,x2,y2, z, cor, largura, altura)
  const bed = [];
  const seg = (x1, y1, x2, y2, z, col, w, h) => bed.push(x1, y1, z, x2, y2, z, col, w, h, 0);
  for (let y = 0; y < BED[1]; y += 10) seg(-1, Math.min(y + 5, BED[1] - 0.001), BED[0] + 1, Math.min(y + 5, BED[1] - 0.001), 0, 8, 12.6, 0.6);   // topos planos de 10 mm lado a lado
  for (let g = 50; g < BED[0]; g += 50) seg(g, 0, g, BED[1], 0.11, 9, 0.5, 0.1);
  for (let g = 50; g < BED[1]; g += 50) seg(0, g, BED[0], g, 0.11, 9, 0.5, 0.1);
  seg(0, 0, BED[0], 0, 0.12, 6, 1.2, 0.1); seg(0, BED[1], BED[0], BED[1], 0.12, 6, 1.2, 0.1);
  seg(0, 0, 0, BED[1], 0.12, 6, 1.2, 0.1); seg(BED[0], 0, BED[0], BED[1], 0.12, 6, 1.2, 0.1);
  seg(0, 0, 25, 0, 0.13, 0, 1.6, 0.1); seg(0, 0, 0, 25, 0.13, 3, 1.6, 0.1);   // eixos X (laranja) e Y (azul) na origem
  const bedArr = Float32Array.from(bed);

  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); return x; };
  const prog = (vs, fs, locs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); for (const [k, v] of Object.entries(locs)) gl.bindAttribLocation(p, v, k); gl.linkProgram(p); return p; };
  const pg = prog(VS, FS, {a_pos: 0, a_n: 1, i_p1: 2, i_p2: 3, i_m: 4});
  const mp = prog(MVS, MFS, {m_pos: 0, m_n: 1});
  const U = (p, n2) => gl.getUniformLocation(p, n2);
  const uM = U(pg, 'u_m'), uNM = U(pg, 'u_nm'), uPal = U(pg, 'u_pal'), uFil = U(pg, 'u_fil'), uCores = U(pg, 'u_cores');
  const filPal = new Float32Array(48).fill(.8); (opts.filamentos || []).slice(0, 16).forEach((c, i) => filPal.set(c, i * 3));
  const mM = U(mp, 'u_m'), mNM = U(mp, 'u_nm'), mCol = U(mp, 'u_col'), mClip = U(mp, 'u_clip'), mLh = U(mp, 'u_lh');
  gl.useProgram(pg); gl.uniform3fv(uPal, catPal);

  // secao transversal da fita (4 pontos) em instancias
  const ring = [[-1, 0], [-.8, 1], [.8, 1], [1, 0]];
  const rn = [[-1, 0], [-.45, .9], [.45, .9], [1, 0]].map(v => { const l2 = Math.hypot(v[0], v[1]); return [v[0] / l2, v[1] / l2]; });
  const tpl = [];
  for (let s = 0; s < 3; s++) {
    const a = ring[s], b = ring[s + 1], na = rn[s], nb = rn[s + 1];
    const q = (x, p, nn) => tpl.push(x, p[0], p[1], nn[0], nn[1]);
    q(0, a, na); q(1, a, na); q(1, b, nb); q(0, a, na); q(1, b, nb); q(0, b, nb);
  }
  const mkb = a => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); return b; };
  const tplBuf = mkb(new Float32Array(tpl)), NV = tpl.length / 5;
  const gpu = bufs.map(b => b.length ? mkb(b) : null), bedBuf = mkb(bedArr), bedCount = bedArr.length / 10;

  // malhas
  const meshes = [];
  const addMesh = (tris, color, bad) => { const m = smoothMesh(tris); meshes.push({buf: mkb(m), count: m.length / 6, color, bad}); };
  if (parts) parts.forEach(p => addMesh(p.tris, p.color || null, !!p.bad));

  const V = {yaw: .6, pitch: .9, tx: 0, ty: 0, dirty: false, layer: nl, vis: new Array(ncat).fill(true), mode: (parts && parts.length) ? 'model' : 'layers', color: opts.color || FILAMENT_COLORS[0][1], center: bedOnly ? cBed : cPart, R: bedOnly ? RBed : RPart};
  V.dist = V.R * (bedOnly ? 1.7 : 2.0);
  if (opts.startView === 'bed') Object.assign(V, {center: cBed, R: RBed, dist: RBed * 1.7, yaw: .5, pitch: 1.0});
  const home = {yaw: V.yaw, pitch: V.pitch, dist: V.dist, center: V.center, R: V.R};
  const mul = (A, B) => { const O = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += A[k * 4 + i] * B[j * 4 + k]; O[j * 4 + i] = s; } return O; };
  const tr = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const attribs = on => { for (const a of [2, 3, 4]) { if (on) gl.enableVertexAttribArray(a); else gl.disableVertexAttribArray(a); } };
  const bindInst = buf => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 40, 0); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 40, 12); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 40, 24); };
  const clipZ = () => { const li = Math.min(V.layer, nl); if (!hasPath || li >= nl) return 1e9; const first = layers[li]; return first < n ? pos[first * 6 + 2] - 0.01 : 1e9; };

  const draw = () => {
    V.dirty = false;
    const dpr = window.PrintOSNitidez ? window.PrintOSNitidez() : Math.min(window.devicePixelRatio || 1, 2), w = Math.max(1, Math.round(cv.clientWidth * dpr)), h = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h); if (V.paper) gl.clearColor(.95, .955, .96, 1); else gl.clearColor(.043, .055, .078, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const cy = Math.cos(V.yaw), sy = Math.sin(V.yaw), cp = Math.cos(V.pitch), sp = Math.sin(V.pitch), R = V.R, c = V.center;
    const Rz = new Float32Array([cy, sy, 0, 0, -sy, cy, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const Rx = new Float32Array([1, 0, 0, 0, 0, sp, -cp, 0, 0, cp, sp, 0, 0, 0, 0, 1]);
    const f = 1 / Math.tan(.4), a = w / h, zn = R * .05, zf = R * 40, q = (zf + zn) / (zn - zf), r = 2 * zf * zn / (zn - zf);
    const P = new Float32Array([f / a, 0, 0, 0, 0, f, 0, 0, 0, 0, q, -1, 0, 0, r, 0]);
    const RR = mul(Rx, Rz), M = mul(P, mul(tr(V.tx, V.ty, -V.dist), mul(RR, tr(-c[0], -c[1], -c[2])))), N3 = new Float32Array([RR[0], RR[1], RR[2], RR[4], RR[5], RR[6], RR[8], RR[9], RR[10]]);
    // mesa + trajetos (fitas instanciadas)
    gl.useProgram(pg); gl.uniform3fv(uPal, V.paper ? paperPal : catPal); gl.uniformMatrix4fv(uM, false, M); gl.uniformMatrix3fv(uNM, false, N3); gl.uniform3fv(uFil, filPal);
    gl.disableVertexAttribArray(1); gl.enableVertexAttribArray(1); attribs(true);
    gl.bindBuffer(gl.ARRAY_BUFFER, tplBuf); gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    divisor(0, 0); divisor(1, 0); divisor(2, 1); divisor(3, 1); divisor(4, 1);
    gl.uniform1f(uCores, 0); bindInst(bedBuf); drawInst(NV, bedCount); gl.uniform1f(uCores, V.mode === 'cores' ? 1 : 0);
    const li = Math.min(V.layer, nl);
    const cats = V.mode === 'model' ? SUPPORT_CATS : [...Array(ncat).keys()];
    for (const k of cats) { if (!V.vis[k] || !gpu[k]) continue; const cnt = ends[k][li]; if (!cnt) continue; bindInst(gpu[k]); drawInst(NV, cnt); }
    attribs(false); divisor(2, 0); divisor(3, 0); divisor(4, 0);
    // malha da peca
    if (V.mode === 'model' && meshes.length) {
      gl.useProgram(mp); gl.uniformMatrix4fv(mM, false, M); gl.uniformMatrix3fv(mNM, false, N3); gl.uniform1f(mClip, clipZ()); gl.uniform1f(mLh, layerH);
      gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
      for (const m of meshes) {
        gl.uniform3fv(mCol, m.bad ? [.95, .3, .3] : (m.color || V.color));
        gl.bindBuffer(gl.ARRAY_BUFFER, m.buf); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
        gl.drawArrays(gl.TRIANGLES, 0, m.count);
      }
    }
  };
  const req = () => { if (!V.dirty) { V.dirty = true; requestAnimationFrame(draw); } };
  const pts = new Map(), RM = () => V.R;
  cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY, e.button]); };
  cv.onpointerup = cv.onpointercancel = e => pts.delete(e.pointerId);
  cv.onpointermove = e => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p[0], dy = e.clientY - p[1];
    if (pts.size === 2) {
      const o = [...pts.entries()].find(k => k[0] !== e.pointerId)[1];
      const d0 = Math.hypot(p[0] - o[0], p[1] - o[1]), d1 = Math.hypot(e.clientX - o[0], e.clientY - o[1]);
      V.dist = Math.min(RM() * 8, Math.max(RM() * .25, V.dist * d0 / (d1 || 1))); V.tx += dx * RM() / 700; V.ty -= dy * RM() / 700;
    } else if (p[2] === 2) { V.tx += dx * RM() / 700; V.ty -= dy * RM() / 700; }
    else { V.yaw += dx * .008; V.pitch = Math.min(1.55, Math.max(.05, V.pitch + dy * .008)); }
    p[0] = e.clientX; p[1] = e.clientY; req();
  };
  cv.onwheel = e => { e.preventDefault(); V.dist = Math.min(RM() * 8, Math.max(RM() * .25, V.dist * (e.deltaY > 0 ? 1.1 : .9))); req(); };
  cv.ondblclick = () => { Object.assign(V, home, {tx: 0, ty: 0}); req(); };
  cv.oncontextmenu = e => e.preventDefault();
  const onResize = () => req(); window.addEventListener('resize', onResize);
  draw();
  const total = lens.reduce((s, v) => s + v, 0) || 1;
  const info = () => onInfo && onInfo(bedOnly ? `Mesa ${BED[0]}×${BED[1]} mm. Arraste para girar · roda/pinça para zoom · duplo clique volta à vista inicial.` : (V.mode === 'model' ? 'Peça final: a malha original com os suportes por baixo. ' : `${n.toLocaleString('pt-BR')} traços · ${nl} camadas. `) + 'Arraste para girar · roda/pinça para zoom · botão direito para mover · duplo clique volta à vista inicial.');
  info();
  return {
    layers: nl, hasModel: meshes.length > 0, mode: () => V.mode,
    stats: Array.from(lens, v => 100 * v / total),
    setLayer(l) { V.layer = Math.max(1, Math.min(nl, l)); req(); },
    setCategory(k, b) { V.vis[k] = b; req(); },
    setMode(m) { if (m === 'model' && !meshes.length) return; V.mode = m; info(); req(); },
    setColor(rgb) { V.color = rgb; req(); },
    // fotos da peca para o orcamento: views = [[nome, giro, inclinacao]]
    snapshot(views) {
      const keep = {yaw: V.yaw, pitch: V.pitch, dist: V.dist, center: V.center, R: V.R, tx: V.tx, ty: V.ty};
      Object.assign(V, {paper: true, center: [cBed[0], cBed[1], cPart[2] / 2], R: RBed, dist: RBed * 1.45, tx: 0, ty: 0});   // enquadra a mesa inteira
      const out = views.map(([name, yaw, pitch, far = 1]) => { Object.assign(V, {yaw, pitch, dist: RBed * 1.45 * far}); draw(); return {name, src: cv.toDataURL('image/jpeg', .9)}; });
      Object.assign(V, keep, {paper: false}); draw();
      return out;
    },
    // desenha cada modo sem a mesa de fundo contar e mede quanto da tela foi preenchido
    selfCheck() {
      const keep = V.mode, out = {};
      const shot = () => { draw(); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
      for (const m of meshes.length ? ['model', 'layers'] : ['layers']) {
        V.mode = m; const full = shot(), vis = V.vis.slice(), layer = V.layer, saved = meshes.splice(0);
        V.vis.fill(false); const empty = shot();   // so a mesa
        meshes.push(...saved); V.vis.splice(0, vis.length, ...vis); V.layer = layer;
        let diff = 0; for (let i = 0; i < full.length; i += 4) if (Math.abs(full[i] - empty[i]) + Math.abs(full[i + 1] - empty[i + 1]) + Math.abs(full[i + 2] - empty[i + 2]) > 12) diff++;
        out[m] = diff / (full.length / 4);
      }
      V.mode = keep; const error = gl.getError(); draw(); return {cover: out, error};
    },
    setView(kind) {
      if (kind === 'bed') { Object.assign(V, {center: cBed, R: RBed, dist: RBed * 1.7, yaw: .5, pitch: 1.0}); }
      else if (kind === 'top') { Object.assign(V, {center: bedOnly ? cBed : cPart, R: bedOnly ? RBed : RPart, pitch: 1.55, yaw: 0}); if (bedOnly) V.dist = RBed * 1.2; }
      else if (kind === 'side') { V.pitch = .12; V.yaw = 0; }
      else Object.assign(V, home);
      V.tx = V.ty = 0; req();
    },
    dispose() { window.removeEventListener('resize', onResize); const x = gl.getExtension('WEBGL_lose_context'); x && x.loseContext(); }
  };
}
