// Visualizador WebGL leve (sem bibliotecas). Desenha so quando o usuario mexe.
const PAL = [[.35, .65, 1], [.2, .45, .85], [1, .55, .2], [.9, .3, .3], [.95, .8, .2], [.4, .85, .5], [.3, .7, .4], [.8, .4, .9], [.9, .5, .6], [1, .3, .8], [.85, .6, 1], [.5, .5, .5], [.5, .5, .5], [.7, .7, .7], [.7, .7, .7], [1, 1, 1]];

export function createViewer(cv, data, onInfo) {
  const gl = cv.getContext('webgl', {antialias: true});
  if (!gl) { onInfo && onInfo('Seu navegador não suporta WebGL.'); return null; }
  const {pos, ty, layers, n} = data, nl = layers.length;
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = pos[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
  const c = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
  const R = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) || 1;
  const isS = i => ty[i] === 9 || ty[i] === 10;
  let nm = 0, ns = 0; for (let i = 0; i < n; i++) isS(i) ? ns++ : nm++;
  const mP = new Float32Array(nm * 6), sP = new Float32Array(ns * 6), mC = new Float32Array(nm * 6), sC = new Float32Array(ns * 6);
  const mEnd = new Uint32Array(nl + 1), sEnd = new Uint32Array(nl + 1);
  {
    let a = 0, b = 0, l = 0;
    for (let i = 0; i < n; i++) {
      while (l + 1 < nl && layers[l + 1] <= i) l++;
      const s = isS(i), p = PAL[ty[i]] || PAL[15];
      for (let v = 0; v < 2; v++) {
        const z = pos[i * 6 + v * 3 + 2], br = .55 + .45 * (z - mn[2]) / ((mx[2] - mn[2]) || 1), k = (s ? b : a) * 2 + v;
        (s ? sP : mP).set(pos.subarray(i * 6 + v * 3, i * 6 + v * 3 + 3), k * 3);
        (s ? sC : mC).set([p[0] * br, p[1] * br, p[2] * br], k * 3);
      }
      s ? b++ : a++; mEnd[l + 1] = a; sEnd[l + 1] = b;
    }
    for (let q = 1; q <= nl; q++) { if (mEnd[q] < mEnd[q - 1]) mEnd[q] = mEnd[q - 1]; if (sEnd[q] < sEnd[q - 1]) sEnd[q] = sEnd[q - 1]; }
  }
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; };
  const pg = gl.createProgram();
  gl.attachShader(pg, sh(gl.VERTEX_SHADER, 'attribute vec3 p;attribute vec3 c;uniform mat4 m;varying vec3 vc;void main(){vc=c;gl_Position=m*vec4(p,1.);}'));
  gl.attachShader(pg, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec3 vc;void main(){gl_FragColor=vec4(vc,1.);}'));
  gl.linkProgram(pg); gl.useProgram(pg);
  const mkb = a => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); return b; };
  const aP = gl.getAttribLocation(pg, 'p'), aC = gl.getAttribLocation(pg, 'c');
  gl.enableVertexAttribArray(aP); gl.enableVertexAttribArray(aC);
  const SETS = [{p: mkb(mP), c: mkb(mC), end: mEnd}, {p: mkb(sP), c: mkb(sC), end: sEnd, sup: true}];
  const um = gl.getUniformLocation(pg, 'm');
  const V = {yaw: .6, pitch: .9, dist: R * 1.25, tx: 0, ty: 0, dirty: false, layer: nl, showSup: true};
  const mul = (A, B) => { const O = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += A[k * 4 + i] * B[j * 4 + k]; O[j * 4 + i] = s; } return O; };
  const tr = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const draw = () => {
    V.dirty = false;
    const dpr = window.devicePixelRatio || 1, w = Math.max(1, Math.round(cv.clientWidth * dpr)), h = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(.043, .055, .078, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const cy = Math.cos(V.yaw), sy = Math.sin(V.yaw), cp = Math.cos(V.pitch), sp = Math.sin(V.pitch);
    const Rz = new Float32Array([cy, sy, 0, 0, -sy, cy, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const Rx = new Float32Array([1, 0, 0, 0, 0, sp, -cp, 0, 0, cp, sp, 0, 0, 0, 0, 1]);
    const f = 1 / Math.tan(.4), a = w / h, zn = R * .05, zf = R * 30, q = (zf + zn) / (zn - zf), r = 2 * zf * zn / (zn - zf);
    const P = new Float32Array([f / a, 0, 0, 0, 0, f, 0, 0, 0, 0, q, -1, 0, 0, r, 0]);
    const M = mul(P, mul(tr(V.tx, V.ty, -V.dist), mul(Rx, mul(Rz, tr(-c[0], -c[1], -c[2])))));
    gl.uniformMatrix4fv(um, false, M);
    const li = Math.min(V.layer, nl);
    for (const s of SETS) {
      if (s.sup && !V.showSup) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, s.p); gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, s.c); gl.vertexAttribPointer(aC, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, s.end[li] * 2);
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
      V.dist = Math.min(R * 8, Math.max(R * .3, V.dist * d0 / (d1 || 1))); V.tx += dx * R / 700; V.ty -= dy * R / 700;
    } else if (p[2] === 2) { V.tx += dx * R / 700; V.ty -= dy * R / 700; }
    else { V.yaw += dx * .008; V.pitch = Math.min(1.55, Math.max(.05, V.pitch + dy * .008)); }
    p[0] = e.clientX; p[1] = e.clientY; req();
  };
  cv.onwheel = e => { e.preventDefault(); V.dist = Math.min(R * 8, Math.max(R * .3, V.dist * (e.deltaY > 0 ? 1.1 : .9))); req(); };
  cv.oncontextmenu = e => e.preventDefault();
  const onResize = () => req(); window.addEventListener('resize', onResize);
  draw();
  onInfo && onInfo(`${n.toLocaleString('pt-BR')} segmentos · ${nl} camadas. Arraste para girar, roda/pinça para zoom, botão direito para mover.`);
  return {
    layers: nl,
    setLayer(l) { V.layer = Math.max(1, Math.min(nl, l)); req(); },
    setShowSupport(b) { V.showSup = b; req(); },
    dispose() { window.removeEventListener('resize', onResize); const x = gl.getExtension('WEBGL_lose_context'); x && x.loseContext(); }
  };
}
