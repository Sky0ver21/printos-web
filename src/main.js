import {CuraWASM} from 'cura-wasm';
import {resolveDefinition} from 'cura-wasm-definitions';
import {openModel, listPlates, getTriangles, toStl} from './mesh.js';
import {analyze, contactArea} from './orient.js';
import {recommend, curaOverrides, MATERIALS} from './profile.js';
import {parseGcode} from './gcode.js';
import {createViewer, LEGEND} from './viewer.js';
import {DEFAULT_QUOTE, calcQuote, quoteText, brl} from './quote.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const fm = m => Math.floor(m / 60) + 'h' + String(Math.round(m % 60)).padStart(2, '0');

let S = {printer: 'Creality Ender-3 V3 SE', material: 'PLA', nozzle: 220, bed: 85, done: false};
try { Object.assign(S, JSON.parse(localStorage.getItem('printos') || '{}')); } catch (e) {}
const saveS = () => { try { localStorage.setItem('printos', JSON.stringify(S)); } catch (e) {} };

let ans = {}, rec = null, model = null, plates = [], tris = null, CAND = [], selRot = null, viewer = null, gcodeUrl = null;

function show(n) { [1, 2, 3].forEach(i => { $('p' + i).classList.toggle('hide', i !== n); $('s' + i).classList.toggle('on', i === n); }); }

/* ---- passo 1: impressora ---- */
$('material').value = S.material; $('nt').value = S.nozzle; $('bt').value = S.bed;
$('material').onchange = () => { const m = MATERIALS[$('material').value]; $('nt').value = m[0]; $('bt').value = m[1]; $('tnote').textContent = 'Temperaturas padrão do ' + $('material').value + '. Ajuste para o seu filamento se precisar.'; };
$('btnP1').onclick = () => { S = {...S, material: $('material').value, nozzle: +$('nt').value, bed: +$('bt').value, done: true}; saveS(); show(2); };
$('btnBack2').onclick = () => show(1);

/* ---- passo 2: perguntas ---- */
document.querySelectorAll('.opts').forEach(g => g.querySelectorAll('.opt').forEach(o => o.onclick = () => {
  g.querySelectorAll('.opt').forEach(x => x.classList.remove('sel')); o.classList.add('sel');
  const v = o.dataset.v; ans[g.dataset.k] = v === 'true' ? true : v === 'false' ? false : v;
  $('btnRec').disabled = !['finish', 'pretty', 'speed', 'strong', 'support'].every(k => k in ans);
}));
$('btnRec').onclick = () => {
  rec = recommend(ans);
  $('suptype').value = ans.support;
  $('ptxt').textContent = `${S.printer} · ${S.material} · bico ${S.nozzle}°C · mesa ${S.bed}°C`;
  const k = [['Altura de camada', rec.layer + ' mm'], ['Paredes', rec.walls], ['Preenchimento', rec.infill + '%'], ['Parede externa', rec.outer + ' mm/s'], ['Parede interna', rec.inner + ' mm/s'], ['Camadas topo/base', rec.top + '/' + rec.bottom]];
  $('pkv').innerHTML = k.map(x => `<div><small>${x[0]}</small><b>${x[1]}</b></div>`).join('');
  $('pwhy').innerHTML = rec.why.map(w => `<li>${w}</li>`).join('');
  show(3);
};
$('btnBack3').onclick = () => show(2);

/* ---- passo 3: arquivo ---- */
$('pickFile').onclick = () => $('file').click();
$('file').onchange = async () => {
  const f = $('file').files[0]; if (!f) return;
  $('fname').textContent = 'Lendo ' + f.name + '...'; $('analysis').innerHTML = ''; $('result').innerHTML = ''; selRot = null; CAND = []; tris = null;
  try {
    model = await openModel(f); plates = await listPlates(model);
    $('fname').textContent = f.name + ' (' + (f.size / 1e6).toFixed(1) + ' MB)';
    $('plate').innerHTML = plates.map(p => `<option value="${p.n}">${plates.length > 1 ? 'Mesa ' + p.n + ' — ' : ''}${esc(p.name)}</option>`).join('');
    $('plateRow').classList.toggle('hide', plates.length < 2);
    showOrig(); $('actions').classList.remove('hide');
  } catch (e) { $('fname').textContent = 'Erro: ' + e.message; $('actions').classList.add('hide'); }
  $('file').value = '';
};
$('plate').onchange = () => { tris = null; selRot = null; CAND = []; $('analysis').innerHTML = ''; showOrig(); };
function showOrig() { const p = plates.find(x => x.n == $('plate').value); $('orig').textContent = p && p.origMin ? `No arquivo original: ${fm(p.origMin)} · ${p.origG} g` : ''; }
async function loadTris() { if (!tris) tris = await getTriangles(model, +$('plate').value); return tris; }

/* ---- analise de suportes / posicao ---- */
$('btnAn').onclick = async () => {
  $('btnAn').disabled = true; $('analysis').innerHTML = '<div class="note">Analisando balanços e testando posições...</div>';
  try {
    await new Promise(r => setTimeout(r, 30));
    const T = await loadTris(); CAND = analyze(T, 45, rec.layer); selRot = null;
    const best = CAND.slice(1).filter(c => c.supportRel < 85).sort((a, b) => a.supportRel - b.supportRel)[0];
    let h = '';
    if (CAND.length === 1) h += '<div class="res ok" style="margin-top:12px"><b>✓ A posição atual já é a melhor.</b><br><span class="note">Testei dezenas de posições: nenhuma outra tem base de apoio segura (mínimo 30 mm² na mesa) e gasta menos suporte.</span></div>';
    else if (!best) h += '<div class="res ok" style="margin-top:12px"><b>✓ A posição atual é a melhor.</b><br><span class="note">As alternativas com base segura não reduzem o suporte de forma relevante.</span></div>';
    else h += `<div class="res sus" style="margin-top:12px"><b>Existe uma posição com menos suporte:</b> ${best.name}, cerca de ${100 - best.supportRel}% menos suporte. Selecione abaixo para fatiar nela.</div>`;
    h += '<div style="margin-top:12px">' + CAND.map(c => `<label class="res ${c === best ? 'ok' : ''}" style="display:block;cursor:pointer;margin-top:8px"><input type="radio" name="pos" value="${c.id}" ${c.id === 0 ? 'checked' : ''} style="width:auto;margin-right:8px"><b>${c.name}</b>${c === best ? ' — recomendada' : ''}
      <div class="kv"><div><small>Suporte estimado</small><b>${c.supportRel}% do atual</b></div><div><small>Base na mesa</small><b>${c.contact} mm²</b></div><div><small>Altura</small><b>${c.height} mm</b></div></div>
      <div class="note"><b>Camadas críticas</b> (onde o balanço pede suporte): ${c.zones.length ? c.zones.map(z => `<a href="#" data-l="${z.layerFrom}" class="zl">${z.layerFrom}–${z.layerTo}</a> (${z.zFrom}–${z.zTo} mm, ${z.area} mm²)`).join(' · ') : 'nenhuma'}</div></label>`).join('') + '</div>';
    $('analysis').innerHTML = h;
    $('analysis').querySelectorAll('input[name=pos]').forEach(r => r.onchange = () => { selRot = +r.value === 0 ? null : CAND[+r.value].rot; });
    $('analysis').querySelectorAll('.zl').forEach(a => a.onclick = e => { e.preventDefault(); if (viewer) { viewer.setLayer(+a.dataset.l); $('lay').value = a.dataset.l; $('laylbl').textContent = 'Camada ' + a.dataset.l + ' / ' + viewer.layers; $('cv').scrollIntoView({behavior: 'smooth', block: 'center'}); } });
  } catch (e) { $('analysis').innerHTML = '<div class="res err">' + esc(e.message) + '</div>'; }
  $('btnAn').disabled = false;
};

/* ---- fatiar (CuraEngine em WebAssembly, dentro do navegador) ---- */
$('btnSlice').onclick = async () => {
  $('btnSlice').disabled = true;
  const R = $('result'); R.innerHTML = '<div class="res"><div id="prog">Preparando...</div><div class="progbar"><i id="pbar"></i></div></div>';
  if (viewer) { viewer.dispose(); viewer = null; }
  if (gcodeUrl) { URL.revokeObjectURL(gcodeUrl); gcodeUrl = null; }
  try {
    const T = await loadTris();
    const {buf} = toStl(T, selRot);
    const support = $('suptype').value, supports = support !== 'none';
    const brim = contactArea(T, selRot) < 100;
    const ov = curaOverrides(S, rec, {support, brim});
    const slicer = new CuraWASM({definition: resolveDefinition('creality_ender3'), overrides: ov, transfer: false, verbose: false});
    slicer.on('progress', p => { $('prog').textContent = 'Fatiando... ' + p + '%'; $('pbar').style.width = p + '%'; });
    const t0 = performance.now();
    const {gcode, metadata} = await slicer.slice(buf, 'stl');
    try { slicer.dispose && slicer.dispose(); } catch (e) {}
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    const txt = new TextDecoder().decode(new Uint8Array(gcode));
    const data = parseGcode(txt);
    const grams = metadata.material1Usage * 1.24 / 1000;
    const minutes = metadata.printTime / 60;
    const perG = minutes / grams, limit = 18 * (0.2 / rec.layer) * 1.3;
    const suspect = perG > limit * 1.6;
    const p = plates.find(x => x.n == $('plate').value);
    const cmp = p && p.origMin ? `<div class="note">Original do arquivo: ${fm(p.origMin)} · ${p.origG} g</div>` : '';
    gcodeUrl = URL.createObjectURL(new Blob([gcode], {type: 'text/plain'}));
    const base = (model.name || 'modelo').replace(/\.(3mf|stl)$/i, '') + (plates.length > 1 ? '_mesa' + $('plate').value : '');
    R.innerHTML = `<div class="res ${suspect ? 'sus' : 'ok'}"><div class="kv"><div><small>Tempo estimado</small><b>${fm(minutes)}</b></div><div><small>Filamento</small><b>${grams.toFixed(1)} g</b></div><div><small>Suporte</small><b>${supports ? (grams * data.supportPct / 100).toFixed(1) + ' g (' + data.supportPct.toFixed(0) + '%)' : 'desligado'}</b></div><div><small>Fatiado em</small><b>${secs} s</b></div></div>
      ${suspect ? '<b style="color:var(--warn)">⚠ Tempo suspeito:</b> muito alto para o peso. Confira o modelo.' : '<b style="color:var(--ok)">✓ Tempo coerente com o peso.</b>'}${cmp}
      <div style="margin-top:12px"><a class="btn" id="dl" href="${gcodeUrl}" download="${esc(base)}.gcode">⬇ Baixar G-code (${(gcode.byteLength / 1e6).toFixed(1)} MB)</a>
      <span class="note"> Copie para o cartão SD da impressora. Início e fim do G-code seguem a sua Ender-3 V3 SE.</span></div></div>
      <div class="res" id="quote"><h3 style="margin:0 0 4px;font-size:16px">Orçamento rápido</h3>
        <div class="note">Os valores abaixo são exemplos: ajuste para os seus custos (ficam salvos neste navegador).</div>
        <div class="row3">${[['kg','Filamento (R$/kg)'],['kwh','Energia (R$/kWh)'],['watts','Consumo médio (W)'],['hora','Máquina (R$/hora)'],['falha','Falhas/perdas (%)'],['margem','Margem de lucro (%)'],['fixo','Custo fixo por peça (R$)'],['qtd','Quantidade']].map(([k, l]) => `<div><label style="margin:8px 0 4px;font-size:13px">${l}</label><input data-q="${k}" type="number" step="any" min="0"></div>`).join('')}</div>
        <div id="qres"></div></div>
      <div class="res" style="padding:10px"><canvas id="cv" style="width:100%;height:460px;border-radius:8px;background:#0b0e14;touch-action:none;display:block"></canvas>
      <div style="display:flex;gap:12px;align-items:center;margin-top:10px"><small id="laylbl" style="color:var(--mut);min-width:110px"></small><input id="lay" type="range" min="1" value="1" style="flex:1;padding:0"></div>
      <div class="vbtns"><button class="ghost" data-v="home">Vista 3D</button><button class="ghost" data-v="top">De cima</button><button class="ghost" data-v="side">De lado</button></div>
      <div class="note" id="vinfo"></div>
      <h3 style="margin:16px 0 0;font-size:15px">Legenda — o que cada cor significa</h3>
      <div class="note">Clique para mostrar ou esconder cada parte. A porcentagem é a parte do trajeto de extrusão de cada tipo.</div>
      <div class="legend" id="legend"></div></div>`;
    const Q = Object.assign({}, DEFAULT_QUOTE, S.quote || {});
    const renderQuote = () => {
      const c = calcQuote(Q, minutes, grams);
      $('qres').innerHTML = `<div class="kv"><div><small>Filamento</small><b>${brl(c.material)}</b></div><div><small>Energia</small><b>${brl(c.energia)}</b></div><div><small>Máquina</small><b>${brl(c.maquina)}</b></div><div><small>Falhas</small><b>${brl(c.falhaVal)}</b></div><div><small>Lucro por peça</small><b>${brl(c.lucroUn)}</b></div></div>
        <div style="display:flex;gap:16px;align-items:baseline;flex-wrap:wrap"><div><small style="color:var(--mut)">Preço unitário</small><div style="font-size:22px;font-weight:700">${brl(c.precoUn)}</div></div><div><small style="color:var(--mut)">Total (${c.n}×)</small><div style="font-size:26px;font-weight:800;color:var(--ok)">${brl(c.total)}</div></div></div>
        <div style="margin-top:10px"><button class="ghost" id="qcopy">Copiar texto para o cliente</button> <span class="note" id="qmsg"></span></div>`;
      $('qcopy').onclick = async () => { const t = quoteText(base, minutes, grams, c); try { await navigator.clipboard.writeText(t); $('qmsg').textContent = 'Copiado. Cole no WhatsApp.'; } catch (e) { prompt('Copie o texto:', t); } };
    };
    document.querySelectorAll('#quote [data-q]').forEach(inp => { inp.value = Q[inp.dataset.q]; inp.oninput = () => { Q[inp.dataset.q] = inp.value === '' ? 0 : +inp.value; S.quote = Q; saveS(); renderQuote(); }; });
    renderQuote();
    viewer = createViewer($('cv'), data, {layerH: rec.layer, onInfo: m => { $('vinfo').textContent = m; }});
    if (viewer) {
      const sl = $('lay'); sl.max = viewer.layers; sl.value = viewer.layers; $('laylbl').textContent = 'Camada ' + viewer.layers + ' / ' + viewer.layers;
      sl.oninput = () => { viewer.setLayer(+sl.value); $('laylbl').textContent = 'Camada ' + sl.value + ' / ' + viewer.layers; };
      document.querySelectorAll('.vbtns button').forEach(bt => bt.onclick = () => viewer.setView(bt.dataset.v));
      $('legend').innerHTML = LEGEND.map((c, i) => {
        const pct = viewer.stats[i]; if (pct < 0.05) return '';
        const hex = '#' + c.color.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
        return `<label class="chip" title="${esc(c.desc)}"><input type="checkbox" data-k="${i}" checked><i style="background:${hex}"></i><span><b>${c.label}</b><em>${pct.toFixed(0)}%</em><small>${c.desc}</small></span></label>`;
      }).join('');
      $('legend').querySelectorAll('input').forEach(cb => cb.onchange = () => viewer.setCategory(+cb.dataset.k, cb.checked));
    }
    window.__last = {minutes, grams, supportPct: data.supportPct, segments: data.n, layers: data.layers.length, gcodeBytes: gcode.byteLength, noPlaceholder: !/[{]machine_|[{]material_/.test(txt)};
    document.title = 'PrintOS ✓';
  } catch (e) { R.innerHTML = '<div class="res err"><b>Erro ao fatiar</b><br>' + esc(e && e.message || e) + '</div>'; window.__err = String(e && e.stack || e); }
  $('btnSlice').disabled = false;
};

show(S.done ? 2 : 1);
window.__app = {S, show, get state() { return {rec, model, plates}; }, setAns(a) { ans = a; }};
