import {CuraWASM} from 'cura-wasm';
import {resolveDefinition} from 'cura-wasm-definitions';
import {openModel, listPlates, getTriangles, toStl} from './mesh.js';
import {analyze, contactArea} from './orient.js';
import {recommend, curaOverrides, MATERIALS, SUPPORT_DEFAULTS} from './profile.js';
import {parseGcode} from './gcode.js';
import {createViewer, LEGEND, FILAMENT_COLORS} from './viewer.js';
import {DEFAULT_QUOTE, calcQuote, quoteText, brl} from './quote.js';
import {MACHINES, machineById, idealName} from './machines.js';
import * as A from './account.js';
import * as X from './exporter.js';
import JSZip from 'jszip';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const fm = m => Math.floor(m / 60) + 'h' + String(Math.round(m % 60)).padStart(2, '0');

let S = {machines: ['ender3v3se'], cw: 220, cd: 220, ch: 250, material: 'PLA', nozzle: 220, bed: 85, done: false};
try { Object.assign(S, JSON.parse(localStorage.getItem('printos') || '{}')); } catch (e) {}
if (!Array.isArray(S.machines) || !S.machines.length) S.machines = [S.machine || 'ender3v3se'];
const saveS = () => { try { localStorage.setItem('printos', JSON.stringify(S)); } catch (e) {} };
const mname = m => m.custom ? m.name : m.brand + ' ' + m.name;
const resolve = m => m.custom ? {...m, w: +S.cw || 220, d: +S.cd || 220, h: +S.ch || 250} : m;
const getMachines = () => S.machines.map(id => resolve(machineById(id)));

let viewMode = 'model', viewColor = FILAMENT_COLORS[0][1], ans = {}, rec = null, model = null, plates = [], trisCache = new Map(), CAND = [], selRot = null, viewer = null, jobs = [], cur = -1;

function show(n) { [1, 2, 3].forEach(i => { $('p' + i).classList.toggle('hide', i !== n); $('s' + i).classList.toggle('on', i === n); }); }
const modal = (id, on) => $(id).classList.toggle('hide', !on);
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('.modal').classList.add('hide'));
document.querySelectorAll('.modal').forEach(m => m.addEventListener('mousedown', e => { if (e.target === m) m.classList.add('hide'); }));

/* =================== conta, planos e cota =================== */
function renderAcct() {
  const st = A.status();
  $('acctBox').innerHTML = st
    ? `<span class="chipu" id="chipAcct">${esc(st.user.name.split(' ')[0])} · <b>${st.plan.name}</b> · ${st.used}/${st.limit} hoje</span>`
    : '<button id="btnLogin">Entrar / Criar conta</button>';
  if (st) $('chipAcct').onclick = openAcct; else $('btnLogin').onclick = () => openAuth('in');
  $('quotaLine').innerHTML = st ? `Hoje: <b>${st.used}</b> de <b>${st.limit}</b> simulações usadas (plano ${st.plan.name}). Cada impressora conta 1.` : 'Crie uma conta grátis para fatiar: 5 simulações por dia.';
  renderGates();
}
let authMode = 'in', afterAuth = null;
function openAuth(mode, then) {
  authMode = mode; afterAuth = then || null;
  $('tabIn').classList.toggle('on', mode === 'in'); $('tabUp').classList.toggle('on', mode === 'up');
  $('rowName').classList.toggle('hide', mode === 'in'); $('authTitle').textContent = mode === 'in' ? 'Entrar' : 'Criar conta grátis'; $('aGo').textContent = mode === 'in' ? 'Entrar' : 'Criar conta';
  $('aMsg').classList.add('hide'); modal('mAuth', true);
}
$('tabIn').onclick = () => openAuth('in', afterAuth); $('tabUp').onclick = () => openAuth('up', afterAuth);
$('aGo').onclick = async () => {
  try {
    $('aGo').disabled = true;
    if (authMode === 'up') await A.signup($('aName').value, $('aEmail').value, $('aPass').value); else await A.login($('aEmail').value, $('aPass').value);
    modal('mAuth', false); $('aPass').value = ''; renderAcct(); loadProfiles(); const f = afterAuth; afterAuth = null; if (f) f();
  } catch (e) { $('aMsg').textContent = e.message; $('aMsg').classList.remove('hide'); }
  $('aGo').disabled = false;
};
['aName', 'aEmail', 'aPass'].forEach(id => $(id).addEventListener('keydown', e => { if (e.key === 'Enter') $('aGo').click(); }));
$('btnPlans').onclick = () => openPlans();

function openPlans(msg) {
  $('plansMsg').innerHTML = msg || 'Escolha o plano. <b>Demonstração:</b> o pagamento é simulado, nenhuma cobrança real é feita.';
  const st = A.status();
  $('plansGrid').innerHTML = Object.values(A.PLANS).map(p => {
    const cur = st && st.plan.id === p.id;
    return `<div class="plan ${cur ? 'cur' : ''} ${p.id === 'premium' ? 'hot' : ''}"><h3>${p.name}${cur ? '<span class="badge ok">seu plano</span>' : ''}${p.id === 'premium' ? '<span class="badge">completo</span>' : ''}</h3>
      <div class="pr">${p.price ? brl(p.price) : 'R$ 0'}<small>${p.price ? ' /mês' : ''}</small></div>
      <ul>${p.perks.map(x => `<li>${x}</li>`).join('')}</ul>
      <button data-plan="${p.id}" ${cur ? 'disabled class="ghost"' : (p.id === 'free' ? 'class="ghost"' : '')}>${cur ? 'Plano atual' : p.id === 'free' ? 'Voltar ao Grátis' : 'Assinar (simulado)'}</button></div>`;
  }).join('');
  $('plansGrid').querySelectorAll('[data-plan]').forEach(b => b.onclick = () => choosePlan(b.dataset.plan));
  modal('mPlans', true);
}
function choosePlan(id) {
  if (!A.status()) { modal('mPlans', false); openAuth('up', () => openPlans()); return; }
  const p = A.PLANS[id];
  if (id === 'free') { A.setPlan('free'); renderAcct(); openPlans('Plano alterado para Grátis.'); return; }
  $('plansGrid').innerHTML = `<div class="plan hot" style="grid-column:1/-1"><h3>Confirmar assinatura ${p.name}</h3><div class="pr">${brl(p.price)}<small> /mês</small></div>
    <ul>${p.perks.map(x => `<li>${x}</li>`).join('')}</ul>
    <div class="res sus" style="margin:0 0 14px"><b>Pagamento simulado.</b> Esta é uma demonstração: nenhum dado de cartão é pedido e nenhuma cobrança é feita.</div>
    <div style="display:flex;gap:10px"><button id="payOk">Confirmar assinatura de ${brl(p.price)}/mês</button><button class="ghost" id="payBack">Voltar</button></div></div>`;
  $('payBack').onclick = () => openPlans();
  $('payOk').onclick = () => { A.setPlan(id); renderAcct(); openPlans('Assinatura ' + p.name + ' ativada (simulação).'); };
}
function openAcct() {
  const st = A.status(); if (!st) return;
  $('acctBody').innerHTML = `<h2>${esc(st.user.name)}</h2><p class="sub">${esc(st.user.email)}</p>
    <div class="kv"><div><small>Plano</small><b>${st.plan.name}</b></div><div><small>Hoje</small><b>${st.used}/${st.limit}</b></div><div><small>Total de simulações</small><b>${st.user.total || 0}</b></div></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button id="acPlans">Planos</button><button class="ghost" id="acOut">Sair</button><button class="ghost" id="acReset" title="Só para testar o produto">Zerar contador de hoje (teste)</button></div>
    <div class="note">Conta de demonstração, salva só neste navegador. Em um lançamento real, conta e pagamento passariam a ser feitos em servidor.</div>`;
  $('acPlans').onclick = () => { modal('mAcct', false); openPlans(); };
  $('acOut').onclick = () => { A.logout(); modal('mAcct', false); renderAcct(); loadProfiles(); };
  $('acReset').onclick = () => { A.resetToday(); modal('mAcct', false); renderAcct(); };
  modal('mAcct', true);
}

/* =================== passo 1: impressoras (uma ou varias) =================== */
const brands = [...new Set(MACHINES.map(m => m.brand))];
$('machGrid').innerHTML = '<div class="mgrid">' + brands.map(b => `<div class="mb">${b}</div>` + MACHINES.filter(m => m.brand === b).map(m => `<label class="mg"><input type="checkbox" data-m="${m.id}"> ${m.name}</label>`).join('')).join('') + '</div>';
function syncGrid() { $('machGrid').querySelectorAll('input').forEach(cb => { cb.checked = S.machines.includes(cb.dataset.m); cb.parentElement.classList.toggle('sel', cb.checked); }); }
$('machGrid').querySelectorAll('input').forEach(cb => cb.onchange = () => {
  const id = cb.dataset.m;
  S.machines = cb.checked ? [...S.machines, id] : S.machines.filter(x => x !== id);
  if (!S.machines.length) S.machines = [id];   // sempre ao menos uma
  S.machines = MACHINES.map(m => m.id).filter(x => S.machines.includes(x));
  saveS(); syncGrid(); renderMachine();
});
function renderMachine() {
  const ms = getMachines();
  $('machInfo').innerHTML = ms.map(m => `<span><b>${mname(m)}</b> · mesa ${m.w}×${m.d}×${m.h} mm · bico até ${m.nozMax}°C${m.tested ? ' · <span style="color:var(--ok)">✓ verificado</span>' : ''}</span>`).join('');
  $('machNote').textContent = ms.filter(m => m.note).map(m => m.name + ': ' + m.note).join(' ') + (ms.some(m => m.bambu) ? ' Bambu Lab: o PrintOS gera G-code simples, sem a calibração de fluxo, a limpeza de bico nem o AMS do Bambu Studio. Para usar tudo isso, exporte o 3MF orientado e abra no Bambu Studio.' : '') + (ms.some(m => !m.tested && !m.custom) ? ' Confira as medidas e o G-code inicial com a sua máquina antes da primeira impressão.' : '');
  $('customRow').classList.toggle('hide', !ms.some(m => m.custom));
}
$('cw').value = S.cw; $('cd').value = S.cd; $('ch').value = S.ch;
['cw', 'cd', 'ch'].forEach(id => $(id).oninput = () => { S[id] = +$(id).value; saveS(); renderMachine(); });
$('material').value = S.material; $('nt').value = S.nozzle; $('bt').value = S.bed;
$('material').onchange = () => { const m = MATERIALS[$('material').value]; $('nt').value = m[0]; $('bt').value = m[1]; $('tnote').textContent = 'Temperaturas padrão do ' + $('material').value + '. Ajuste para o seu filamento se precisar.'; };
$('btnP1').onclick = () => {
  const nt = +$('nt').value, bt = +$('bt').value, bad = getMachines().filter(m => nt > m.nozMax || bt > m.bedMax);
  if (bad.length) { $('tnote').innerHTML = `<b style="color:var(--bad)">Temperatura acima do limite:</b> ${bad.map(m => `${m.name} (bico até ${m.nozMax}°C, mesa até ${m.bedMax}°C)`).join('; ')}. Ajuste ou desmarque essas impressoras.`; return; }
  S = {...S, material: $('material').value, nozzle: nt, bed: bt, done: true}; saveS(); show(2);
};
$('btnBack2').onclick = () => show(1);
syncGrid(); renderMachine();

/* =================== passo 2: perguntas =================== */
document.querySelectorAll('.opts').forEach(g => g.querySelectorAll('.opt').forEach(o => o.onclick = () => {
  g.querySelectorAll('.opt').forEach(x => x.classList.remove('sel')); o.classList.add('sel');
  const v = o.dataset.v; ans[g.dataset.k] = v === 'true' ? true : v === 'false' ? false : v;
  $('btnRec').disabled = !['finish', 'pretty', 'speed', 'strong', 'support'].every(k => k in ans);
}));
$('btnRec').onclick = () => { rec = recommend(ans); $('suptype').value = ans.support; syncSup(); fillFields(); renderRec(); show(3); };
$('btnBack3').onclick = () => show(2);

/* =================== perfil: campos, presets, perfis salvos, extras =================== */
const FIELDS = {layer: 'f_layer', walls: 'f_walls', infill: 'f_infill', top: 'f_top', bottom: 'f_bottom', outer: 'f_outer', inner: 'f_inner', infillSpeed: 'f_ispeed'};
function fillFields() { for (const [k, id] of Object.entries(FIELDS)) $(id).value = rec[k]; }
function renderRec() {
  const ms = getMachines();
  $('ptxt').textContent = `${ms.length > 1 ? ms.length + ' impressoras (' + ms.map(m => m.name).join(', ') + ')' : mname(ms[0])} · ${S.material} · bico ${S.nozzle}°C · mesa ${S.bed}°C`;
  const k = [['Altura de camada', rec.layer + ' mm'], ['Paredes', rec.walls], ['Preenchimento', rec.infill + '%'], ['Parede externa', rec.outer + ' mm/s'], ['Parede interna', rec.inner + ' mm/s'], ['Camadas topo/base', rec.top + '/' + rec.bottom]];
  $('pkv').innerHTML = k.map(x => `<div><small>${x[0]}</small><b>${x[1]}</b></div>`).join('');
  $('pwhy').innerHTML = rec.why.map(w => `<li>${w}</li>`).join('');
}
for (const [k, id] of Object.entries(FIELDS)) $(id).oninput = $(id).onchange = () => { if (!rec) return; const v = +$(id).value; if (v > 0 || (k === 'infill' && v >= 0)) { rec[k] = v; renderRec(); } };

const PRESETS = {rapido: ['Rápido (economia)', {finish: false, pretty: false, speed: 'rapida', strong: false, support: 'tree'}], padrao: ['Padrão', {finish: false, pretty: false, speed: 'normal', strong: false, support: 'tree'}],
  qualidade: ['Qualidade (bonito)', {finish: false, pretty: true, speed: 'capricho', strong: false, support: 'tree'}], resistente: ['Resistente (peça de uso)', {finish: false, pretty: false, speed: 'normal', strong: true, support: 'tree'}]};
let userProfiles = [];
function loadProfiles() {
  userProfiles = A.getProfiles();
  $('profSel').innerHTML = '<option value="">— escolher —</option><optgroup label="Prontos">' + Object.entries(PRESETS).map(([id, p]) => `<option value="p:${id}">${p[0]}</option>`).join('') + '</optgroup>' +
    (userProfiles.length ? '<optgroup label="Meus perfis">' + userProfiles.map((p, i) => `<option value="u:${i}">${esc(p.name)}</option>`).join('') + '</optgroup>' : '');
}
const EXTRA_IDS = {pattern: 'x_pattern', travel: 'x_travel', firstSpeed: 'x_first', retract: 'x_retract', retractSpeed: 'x_rspeed', fan: 'x_fan', flow: 'x_flow', adhesion: 'x_adh'};
function readExtras() { const E = {}; for (const [k, id] of Object.entries(EXTRA_IDS)) { const v = $(id).value; if (v !== '') E[k] = $(id).tagName === 'SELECT' ? v : +v; } return E; }
function writeExtras(E) { for (const [k, id] of Object.entries(EXTRA_IDS)) $(id).value = E && E[k] !== undefined ? E[k] : ''; }
$('profSel').onchange = () => {
  const v = $('profSel').value; if (!v) return;
  if (!rec) rec = recommend({finish: false, pretty: false, speed: 'normal', strong: false, support: 'tree'});
  if (v[0] === 'p') { const r = recommend(PRESETS[v.slice(2)][1]); Object.assign(rec, {layer: r.layer, walls: r.walls, infill: r.infill, top: r.top, bottom: r.bottom, outer: r.outer, inner: r.inner, infillSpeed: r.infillSpeed, why: r.why}); writeExtras(null); $('suptype').value = PRESETS[v.slice(2)][1].support; writeSup(null); }
  else { const p = userProfiles[+v.slice(2)]; Object.assign(rec, {layer: p.layer, walls: p.walls, infill: p.infill, top: p.top, bottom: p.bottom, outer: p.outer, inner: p.inner, infillSpeed: p.infillSpeed, why: ['Perfil salvo: ' + p.name]}); writeExtras(p.extras); $('suptype').value = p.support || 'tree'; writeSup(p.sup); }
  fillFields(); renderRec(); $('profMsg').textContent = 'Perfil carregado.';
};
$('profSave').onclick = () => {
  if (!A.status()) { openAuth('up', () => $('profSave').click()); return; }
  const name = $('profName').value.trim(); if (!name) { $('profMsg').textContent = 'Dê um nome ao perfil.'; return; }
  if (!rec) { $('profMsg').textContent = 'Responda as perguntas primeiro.'; return; }
  const p = {name, layer: rec.layer, walls: rec.walls, infill: rec.infill, top: rec.top, bottom: rec.bottom, outer: rec.outer, inner: rec.inner, infillSpeed: rec.infillSpeed, support: $('suptype').value, sup: readSup(), extras: A.status().plan.extras ? readExtras() : {}};
  const list = A.getProfiles().filter(x => x.name !== name); list.push(p); A.setProfiles(list); loadProfiles(); $('profName').value = ''; $('profMsg').textContent = 'Perfil "' + name + '" salvo na sua conta.';
};
/* ---- suporte personalizavel ---- */
const SUP_IDS = {where: 's_where', angle: 's_angle', xy: 's_xy', z: 's_z', density: 's_density', pattern: 's_pattern', treeAngle: 's_tangle', treeDia: 's_tdia', treeDist: 's_tdist'};
function readSup() { const c = {}; for (const [k, id] of Object.entries(SUP_IDS)) { const v = $(id).value; if (v !== '') c[k] = ['where', 'pattern'].includes(k) ? v : +v; } c.roof = $('s_roof').value === '1'; return c; }
function writeSup(c) { c = Object.assign({}, SUPPORT_DEFAULTS, c || {}); for (const [k, id] of Object.entries(SUP_IDS)) $(id).value = c[k]; $('s_roof').value = c.roof ? '1' : '0'; syncSup(); }
function syncSup() {
  const t = $('suptype').value;
  $('supNormal').classList.toggle('hide', t !== 'normal'); $('supTree').classList.toggle('hide', t !== 'tree');
  ['s_where', 's_angle', 's_xy', 's_z', 's_roof'].forEach(id => { $(id).disabled = t === 'none'; });
  $('supHint').textContent = {tree: 'Árvore: galhos finos que só tocam a peça onde precisa. Gasta menos material e sai mais fácil, mas pode ser menos estável em balanços muito grandes.', normal: 'Normal: colunas firmes sob os balanços. Mais estável, gasta mais e deixa mais marcas.', none: 'Sem suporte: balanços podem cair ou falhar.'}[t];
}
$('suptype').onchange = syncSup;
function renderGates() {
  const st = A.status(), ok = !!(st && st.plan.extras);
  $('advLock').classList.toggle('hide', ok); $('advFields').classList.toggle('hide', !ok); $('advBadge').classList.toggle('hide', ok);
  if (jobs.length) { renderJobs(); renderExport(); }
}
$('advUp').onclick = () => openPlans('Configurações extras fazem parte do plano Premium.');

/* =================== passo 3: arquivo =================== */
$('pickFile').onclick = () => $('file').click();
const plateNum = () => $('plate').value === 'all' ? (plates[0] && plates[0].n) : +$('plate').value;
$('file').onchange = async () => {
  const f = $('file').files[0]; if (!f) return;
  $('fname').textContent = 'Lendo ' + f.name + '...'; $('analysis').innerHTML = ''; $('result').innerHTML = ''; selRot = null; CAND = []; trisCache = new Map(); jobs = []; cur = -1; closeBed();
  if (viewer) { viewer.dispose(); viewer = null; }
  try {
    model = await openModel(f); plates = await listPlates(model);
    $('fname').textContent = f.name + ' (' + (f.size / 1e6).toFixed(1) + ' MB)' + (model.kind === 'bundle' ? ` — ${model.parts.length} arquivo(s) no ZIP, ${plates.length} peça(s)/mesa(s)` : '');
    $('plate').innerHTML = (plates.length > 1 ? `<option value="all">Todas (${plates.length})</option>` : '') + plates.map(p => `<option value="${p.n}">${plates.length > 1 ? p.n + ' — ' : ''}${esc(p.name)}</option>`).join('');
    if (plates.length > 1) $('plate').value = plates[0].n;
    $('plateRow').classList.toggle('hide', plates.length < 2);
    showOrig(); $('actions').classList.remove('hide');
  } catch (e) { $('fname').textContent = 'Erro: ' + e.message; $('actions').classList.add('hide'); }
  $('file').value = '';
};
$('plate').onchange = () => { selRot = null; CAND = []; $('analysis').innerHTML = ''; showOrig(); };
function showOrig() { const p = plates.find(x => x.n == plateNum()); $('orig').textContent = $('plate').value === 'all' ? 'Vai fatiar todas as peças/mesas, para cada impressora marcada. Cada fatiamento conta como 1 simulação.' : (p && p.origMin ? `No arquivo original: ${fm(p.origMin)} · ${p.origG} g` : ''); }
async function loadTris(n) { n = n || plateNum(); if (!trisCache.has(n)) trisCache.set(n, await getTriangles(model, n)); return trisCache.get(n); }

/* ---- analise de suportes / posicao ---- */
$('btnAn').onclick = async () => {
  $('btnAn').disabled = true; $('analysis').innerHTML = '<div class="note">Analisando balanços e testando posições...</div>';
  try {
    await new Promise(r => setTimeout(r, 30));
    const T = await loadTris(); const mm = getMachines()[0]; CAND = analyze(T, 45, rec ? rec.layer : 0.2, 3, {w: mm.w, d: mm.d, h: mm.h}); selRot = null;
    const best = CAND.slice(1).filter(c => c.supportRel < 85).sort((a, b) => a.supportRel - b.supportRel)[0];
    let h = $('plate').value === 'all' ? '<div class="note">Análise feita na primeira peça da lista. Para analisar outra, escolha-a no seletor.</div>' : '';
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

/* =================== ver a mesa de impressao (antes de fatiar) =================== */
let bedView = null;
function closeBed() { if (bedView) { bedView.dispose(); bedView = null; } $('bedBox').classList.add('hide'); $('bedBox').innerHTML = ''; }
$('btnBed').onclick = async () => {
  if (!model) return;
  closeBed(); const box = $('bedBox'); box.classList.remove('hide');
  const ms = getMachines();
  box.innerHTML = `<div class="res" style="padding:12px"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>Mesa de impressão</b><select id="bedSel" style="width:auto;max-width:100%">${ms.map((m, i) => `<option value="${i}">${esc(mname(m))} — ${m.w}×${m.d} mm</option>`).join('')}</select><button class="ghost" id="bedClose" style="padding:6px 12px">Fechar</button></div>
    <canvas id="bedCv" style="width:100%;height:380px;border-radius:8px;background:#0b0e14;touch-action:none;display:block;margin-top:10px"></canvas>
    <div class="vbtns"><button class="ghost" data-bv="bed">Mesa inteira</button><button class="ghost" data-bv="top">De cima</button><button class="ghost" data-bv="home">Peças</button></div>
    <div class="note" id="bedInfo">Montando a mesa...</div></div>`;
  $('bedClose').onclick = closeBed;
  const draw = async () => {
    if (bedView) { bedView.dispose(); bedView = null; const c = $('bedCv'), n = c.cloneNode(false); c.replaceWith(n); }
    const m = ms[+$('bedSel').value], list = $('plate').value === 'all' ? plates.map(p => p.n) : [plateNum()];
    const items = [];
    for (const n of list) { const T = await loadTris(n), {buf, size} = toStl(T, list.length === 1 ? selRot : null); items.push({name: (plates.find(p => p.n === n) || {}).name || String(n), tris: X.stlToTriangles(buf), size}); }
    items.sort((a, b) => b.size[1] - a.size[1]);
    const single = items.length === 1;
    const gap = 6, mar = 4; let x = mar, y = mar, rowH = 0, offX = m.w + 14, offY = 0; const parts = [], notes = []; let ok = 0;
    for (const it of items) {
      const [w, d, h] = it.size; let px, py, bad = false;
      if (w > m.w - 2 * mar || d > m.d - 2 * mar || h > m.h) { bad = true; px = m.w / 2; py = m.d / 2; notes.push(`${it.name}: ${w.toFixed(0)}×${d.toFixed(0)}×${h.toFixed(0)} mm é maior que a mesa/altura`); }
      else {
        if (single) { px = m.w / 2; py = m.d / 2; } else {
        if (x + w > m.w - mar) { x = mar; y += rowH + gap; rowH = 0; }
        if (y + d > m.d - mar) { bad = true; px = offX + w / 2; py = offY + d / 2; offY += d + gap; notes.push(`${it.name}: não cabe junto das outras (precisa de outra mesa)`); }
        else { px = x + w / 2; py = y + d / 2; x += w + gap; rowH = Math.max(rowH, d); }
        }
      }
      if (!bad) ok++;
      const t = it.tris; for (let i = 0; i < t.length; i += 3) { t[i] += px; t[i + 1] += py; }
      parts.push({tris: t, bad});
    }
    bedView = createViewer($('bedCv'), null, {bed: [m.w, m.d], parts, layerH: 0.2, startView: 'bed', onInfo: () => {}});
    $('bedInfo').innerHTML = `<b>${ok} de ${items.length}</b> peça(s) cabem na mesa ${m.w}×${m.d}×${m.h} mm da ${esc(mname(m))}. ${notes.length ? '<span style="color:var(--bad)">' + notes.map(esc).join('; ') + '.</span>' : 'Tudo cabe.'}${items.length > 1 ? ' A organização é só uma prévia: cada peça é fatiada separadamente.' : ''}`;
    document.querySelectorAll('#bedBox [data-bv]').forEach(b => b.onclick = () => bedView && bedView.setView(b.dataset.bv));
  };
  $('bedSel').onchange = draw; await draw();
};

/* =================== resultados: um cartao por impressora/peca =================== */
const canExport = () => { const st = A.status(); return !!(st && st.plan.export); };
function renderJobs() {
  const box = $('jobsBox'); if (!box) return;
  const ok = jobs.filter(j => j.ok), fastest = ok.length > 1 ? Math.min(...ok.map(j => j.minutes)) : -1, lightest = ok.length > 1 ? Math.min(...ok.map(j => j.grams)) : -1;
  const multiPlate = new Set(jobs.map(j => j.plate)).size > 1;
  box.innerHTML = (jobs.length > 1 ? `<div class="note" style="margin-top:0"><b>Comparação</b> — ${jobs.length} resultados. Clique em "Ver" para abrir o visualizador de cada um.</div>` : '') +
    '<div class="jobs">' + jobs.map((j, i) => `<div class="job ${i === cur ? 'cur' : ''} ${j.ok ? '' : 'bad'}"><h4>${esc(mname(j.mach))}${multiPlate ? '<br><small style="color:var(--mut);font-weight:400">' + esc(j.plateName) + '</small>' : ''}
      ${j.ok && j.minutes === fastest ? '<span class="badge ok">mais rápida</span>' : ''}${j.ok && j.grams === lightest ? '<span class="badge ok">menos material</span>' : ''}</h4>
      ${j.ok ? `<div class="kv"><div><small>Tempo</small><b>${fm(j.minutes)}</b></div><div><small>Filamento</small><b>${j.grams.toFixed(1)} g</b></div><div><small>Suporte</small><b>${j.support === 'none' ? '—' : j.supportPct.toFixed(0) + '%'}</b></div><div><small>Mesa</small><b>${j.mach.w}×${j.mach.d}</b></div></div>
      ${j.suspect ? '<div class="note" style="color:var(--warn)">⚠ tempo suspeito para o peso</div>' : ''}
      <button data-view="${i}" class="${i === cur ? '' : 'ghost'}">Ver</button><button data-save="${i}" class="ghost">${canExport() ? '📱 Salvar no celular (.gcode)' : '🔒 Salvar (Premium)'}</button>`
      : `<div class="note" style="color:var(--bad)">${esc(j.error)}</div>`}</div>`).join('') + '</div>';
  box.querySelectorAll('[data-view]').forEach(b => b.onclick = () => selectJob(+b.dataset.view));
  box.querySelectorAll('[data-save]').forEach(b => b.onclick = () => quickSave(+b.dataset.save));
}
async function quickSave(i) {
  if (!canExport()) { openPlans('Salvar arquivos e enviar para a impressora fazem parte do plano Premium.'); return; }
  const j = jobs[i]; const f = await X.buildFile('gcode', ctxOf(j)); X.download(f.blob, f.filename);
  window.__exported = (window.__exported || []).concat([f.filename + ':' + f.blob.size]); const m = $('exMsg'); if (m) m.textContent = 'Baixado: ' + f.filename + ' (vai para a pasta Downloads do aparelho).';
}
const ctxOf = j => ({gcode: j.g8, stl: j.stl, name: j.fname, summary: j.summary, cx: j.mach.w / 2, cy: j.mach.d / 2, config: j.config});

/* =================== exportacao (Premium) =================== */
function renderExport() {
  const box = $('exportBox'); const j = jobs[cur]; if (!box || !j || !j.ok) return;
  const st = A.status();
  if (!st || !st.plan.export) {
    box.innerHTML = `<h3 style="margin:0 0 4px;font-size:16px">Salvar e enviar para a impressora</h3>
      <div class="lock"><b>Recurso do plano Premium (${brl(A.PLANS.premium.price)}/mês).</b>
      <ul style="margin:8px 0;padding-left:18px;color:var(--mut);font-size:13px"><li>Salvar no celular ou PC no formato ideal para a sua impressora (.gcode, nome curto e sem acentos)</li><li>Outros formatos: .gco, .g, STL e 3MF orientados, pacote ZIP</li><li>Enviar: compartilhar, salvar no cartão SD, OctoPrint e Moonraker</li><li>Configurações extras de fatiamento</li></ul>
      <button id="exUp">Ver planos</button></div>
      <div class="note">A simulação (tempo, material, visualização e orçamento) continua liberada.</div>`;
    $('exUp').onclick = () => openPlans('Salvar arquivos e enviar para a impressora fazem parte do plano Premium.');
    return;
  }
  const cfg = (() => { try { return JSON.parse(localStorage.getItem('printos_send') || '{}'); } catch (e) { return {}; } })();
  const ctx = ctxOf(j);
  box.innerHTML = `<h3 style="margin:0 0 4px;font-size:16px">Salvar e enviar — ${esc(j.mach.name)} <span class="badge ok">Premium</span></h3>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
      <button id="exIdeal">📱 Salvar no celular — formato ideal (${esc(j.fname)}.gcode)</button>
      ${j.mach.bambu ? '<button id="exBambu">Abrir no Bambu Studio (3MF orientado)</button>' : ''}
      ${jobs.filter(x => x.ok).length > 1 ? '<button class="ghost" id="exAll">⬇ Todos os resultados (.zip)</button>' : ''}
      <button class="ghost" id="exShare">Compartilhar…</button>
      ${X.canSavePicker() ? '<button class="ghost" id="exPick">Salvar em pasta / cartão SD…</button>' : ''}</div>
    ${j.mach.bambu ? '<div class="res sus" style="margin:10px 0 0"><b>Bambu Lab:</b> o G-code do PrintOS é simples (sem calibração de fluxo, limpeza de bico, nivelamento nem AMS). Para imprimir com tudo isso, baixe o <b>3MF orientado</b> e abra no Bambu Studio, que fatia com o perfil oficial. O .gcode pode ser copiado no cartão SD, mas confira se o seu firmware o aceita.</div>' : ''}
    <div class="note">Formato ideal: G-code (.gcode) com nome curto, sem acentos nem espaços${['ender3', 'ender5', 'cr10', 'i3mega'].includes(j.mach.id) ? ' (8 caracteres, porque o firmware dessa máquina é antigo)' : ''}. No celular o arquivo vai para a pasta <b>Downloads</b>; de lá, copie para o cartão SD ou abra no app da sua impressora.</div>
    <details class="adv"><summary>Outros formatos</summary><div class="fmts">${X.FORMATS.filter(f => f.id !== 'gcode').map(f => `<button data-fmt="${f.id}">⬇ ${f.label}<small>${f.note}</small></button>`).join('')}</div></details>
    <details class="adv"><summary>Enviar direto para a impressora (rede local)</summary>
      <div class="note">Funciona com OctoPrint ou Moonraker (Klipper). Atenção: o navegador bloqueia um site https de falar com impressora em http. Se falhar, use "Salvar" ou "Compartilhar".</div>
      <div class="row4"><div><label>Sistema</label><select id="sdType"><option value="octo">OctoPrint</option><option value="moon">Moonraker / Klipper</option></select></div>
      <div><label>Endereço da impressora</label><input id="sdUrl" placeholder="http://192.168.0.50"></div>
      <div><label>Chave de API (OctoPrint)</label><input id="sdKey" type="password"></div></div>
      <label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" id="sdPrint" style="width:auto"> Iniciar a impressão ao enviar</label>
      <div style="margin-top:10px"><button id="sdGo">Enviar G-code</button> <span class="note" id="sdMsg"></span></div></details>
    <div class="note" id="exMsg"></div>`;
  $('sdType').value = cfg.type || 'octo'; $('sdUrl').value = cfg.url || ''; $('sdKey').value = cfg.key || '';
  const msg = t => { $('exMsg').textContent = t; };
  if ($('exBambu')) $('exBambu').onclick = async () => { try { const f = await X.buildFile('3mf', ctx); X.download(f.blob, f.filename); msg('Baixado: ' + f.filename + '. Abra no Bambu Studio.'); window.__exported = (window.__exported || []).concat([f.filename + ':' + f.blob.size]); } catch (e) { msg('Erro: ' + e.message); } };
  $('exIdeal').onclick = () => quickSave(cur).catch(e => msg('Erro: ' + e.message));
  if ($('exAll')) $('exAll').onclick = async () => { try { const f = await X.buildAll(jobs.filter(x => x.ok).map(x => ({folder: x.mach.id, ...ctxOf(x)}))); X.download(f.blob, f.filename); msg('Baixado: ' + f.filename); } catch (e) { msg('Erro: ' + e.message); } };
  box.querySelectorAll('[data-fmt]').forEach(b => b.onclick = async () => { try { const f = await X.buildFile(b.dataset.fmt, ctx); X.download(f.blob, f.filename); msg('Baixado: ' + f.filename); window.__exported = (window.__exported || []).concat([f.filename + ':' + f.blob.size]); } catch (e) { msg('Erro: ' + e.message); } });
  if ($('exPick')) $('exPick').onclick = async () => { try { const f = await X.buildFile('gcode', ctx); await X.saveAs(f.blob, f.filename); msg('Salvo: ' + f.filename); } catch (e) { if (e.name !== 'AbortError') msg('Erro: ' + e.message); } };
  $('exShare').onclick = async () => { try { const f = await X.buildFile('gcode', ctx); if (!X.canShare(f.blob)) { msg('Este navegador não compartilha arquivos. Use "Salvar no celular".'); return; } await X.share(f.blob, f.filename); } catch (e) { if (e.name !== 'AbortError') msg('Erro: ' + e.message); } };
  $('sdGo').onclick = async () => {
    const type = $('sdType').value, url = $('sdUrl').value.trim(), key = $('sdKey').value.trim();
    if (!/^https?:\/\//.test(url)) { $('sdMsg').textContent = 'Informe o endereço, ex.: http://192.168.0.50'; return; }
    localStorage.setItem('printos_send', JSON.stringify({type, url, key}));
    try { $('sdMsg').textContent = 'Enviando...'; const f = await X.buildFile('gcode', ctx); const go = $('sdPrint').checked;
      if (type === 'octo') await X.sendOctoPrint(url, key, f.blob, f.filename, go); else await X.sendMoonraker(url, f.blob, f.filename, go);
      $('sdMsg').textContent = 'Enviado.';
    } catch (e) { $('sdMsg').textContent = 'Não foi possível enviar (' + e.message + '). Verifique o endereço/chave e lembre do bloqueio https → http; use Salvar ou Compartilhar.'; }
  };
}

/* =================== visualizador + orcamento do resultado escolhido =================== */
function selectJob(i) {
  const j = jobs[i]; if (!j || !j.ok) return;
  cur = i; if (viewer) { viewer.dispose(); viewer = null; }
  renderJobs();
  const data = parseGcode(new TextDecoder().decode(j.g8)), minutes = j.minutes, grams = j.grams, base = j.base;
  $('detail').innerHTML = `<div class="res" id="exportBox"></div>
      <div class="res" id="quote"><h3 style="margin:0 0 4px;font-size:16px">Orçamento rápido — ${esc(j.mach.name)}</h3>
        <div class="note">Os valores abaixo são exemplos: ajuste para os seus custos (ficam salvos neste navegador).</div>
        <div class="row3">${[['kg', 'Filamento (R$/kg)'], ['kwh', 'Energia (R$/kWh)'], ['watts', 'Consumo médio (W)'], ['hora', 'Máquina (R$/hora)'], ['falha', 'Falhas/perdas (%)'], ['margem', 'Margem de lucro (%)'], ['fixo', 'Custo fixo por peça (R$)'], ['qtd', 'Quantidade']].map(([k, l]) => `<div><label style="margin:8px 0 4px;font-size:13px">${l}</label><input data-q="${k}" type="number" step="any" min="0"></div>`).join('')}</div>
        <div id="qres"></div></div>
      <div class="res" style="padding:10px"><canvas id="cv" style="width:100%;height:460px;border-radius:8px;background:#0b0e14;touch-action:none;display:block"></canvas>
      <div style="display:flex;gap:12px;align-items:center;margin-top:10px"><small id="laylbl" style="color:var(--mut);min-width:110px"></small><input id="lay" type="range" min="1" value="1" style="flex:1;padding:0"></div>
      <div class="vbtns" id="modeBtns"><button data-mode="model">Peça final</button><button class="ghost" data-mode="layers">Camadas (G-code)</button><span id="supTog" style="display:flex;align-items:center;gap:6px;font-size:13px;color:var(--mut);margin-left:6px"><input type="checkbox" id="showSup" checked style="width:auto"> suportes</span></div>
      <div class="vbtns"><button class="ghost" data-v="home">Vista 3D</button><button class="ghost" data-v="top">De cima</button><button class="ghost" data-v="side">De lado</button><button class="ghost" data-v="bed">Mesa inteira</button></div>
      <div class="swatches" id="swatches"></div>
      <div class="note" id="vinfo"></div>
      <div id="legendBox"><h3 style="margin:16px 0 0;font-size:15px">Legenda — o que cada cor significa</h3>
      <div class="note">Clique para mostrar ou esconder cada parte. A porcentagem é a parte do trajeto de extrusão de cada tipo.</div>
      <div class="legend" id="legend"></div></div></div>`;
  renderExport();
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
  const tris = X.stlToTriangles(j.stl); for (let i = 0; i < tris.length; i += 3) { tris[i] += j.mach.w / 2; tris[i + 1] += j.mach.d / 2; }
  viewer = createViewer($('cv'), data, {layerH: j.layer, bed: [j.mach.w, j.mach.d], parts: [{tris}], color: viewColor, onInfo: m => { $('vinfo').textContent = m; }});
  if (viewer) {
    const sl = $('lay'); sl.max = viewer.layers; sl.value = viewer.layers; $('laylbl').textContent = 'Camada ' + viewer.layers + ' / ' + viewer.layers;
    sl.oninput = () => { viewer.setLayer(+sl.value); $('laylbl').textContent = 'Camada ' + sl.value + ' / ' + viewer.layers; };
    document.querySelectorAll('.vbtns [data-v]').forEach(bt => bt.onclick = () => viewer.setView(bt.dataset.v));
    const setMode = m => { viewer.setMode(m); viewMode = m; document.querySelectorAll('#modeBtns [data-mode]').forEach(b => b.classList.toggle('ghost', b.dataset.mode !== m)); $('legendBox').classList.toggle('hide', m === 'model'); $('supTog').classList.toggle('hide', m !== 'model'); $('swatches').classList.toggle('hide', m !== 'model'); };
    document.querySelectorAll('#modeBtns [data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
    $('showSup').onchange = () => [4, 5, 6].forEach(k => viewer.setCategory(k, $('showSup').checked));
    $('swatches').innerHTML = FILAMENT_COLORS.map(([nm, c]) => `<button class="sw" title="${nm}" data-c="${c.join(',')}" style="background:rgb(${c.map(v => Math.round(v * 255)).join(',')})"></button>`).join('');
    $('swatches').querySelectorAll('.sw').forEach(b => b.onclick = () => { viewColor = b.dataset.c.split(',').map(Number); viewer.setColor(viewColor); });
    setMode(viewMode);
    $('legend').innerHTML = LEGEND.map((c, k) => {
      const pct = viewer.stats[k]; if (pct < 0.05) return '';
      const hex = '#' + c.color.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
      return `<label class="chip" title="${esc(c.desc)}"><input type="checkbox" data-k="${k}" checked><i style="background:${hex}"></i><span><b>${c.label}</b><em>${pct.toFixed(0)}%</em><small>${c.desc}</small></span></label>`;
    }).join('');
    $('legend').querySelectorAll('input').forEach(cb => cb.onchange = () => viewer.setCategory(+cb.dataset.k, cb.checked));
  }
}

/* =================== fatiar (uma ou varias impressoras/pecas) =================== */
$('btnSlice').onclick = async () => {
  const st = A.status();
  if (!st) { openAuth('up', () => $('btnSlice').click()); return; }
  if (st.left <= 0) { openPlans(`Você usou as ${st.limit} simulações de hoje no plano ${st.plan.name}. ${st.plan.id === 'free' ? 'Assine o Pro (20 por dia) ou o Premium para continuar.' : 'O limite volta amanhã.'}`); return; }
  $('btnSlice').disabled = true;
  const R = $('result'); R.innerHTML = '<div class="res"><div id="prog">Preparando...</div><div class="progbar"><i id="pbar"></i></div></div>';
  if (viewer) { viewer.dispose(); viewer = null; }
  jobs = []; cur = -1;
  const machs = getMachines(), plist = $('plate').value === 'all' ? plates.map(p => p.n) : [plateNum()];
  const spec = []; for (const n of plist) for (const m of machs) spec.push({n, m});
  const allowed = Math.min(spec.length, st.left);
  const support = $('suptype').value, extras = st.plan.extras ? readExtras() : null;
  try {
    for (let k = 0; k < allowed; k++) {
      const {n, m: mach} = spec[k], pl = plates.find(p => p.n === n);
      const label = `${k + 1}/${allowed} — ${mach.name}${plist.length > 1 ? ' · ' + (pl ? pl.name : n) : ''}`;
      $('prog').textContent = 'Fatiando ' + label; $('pbar').style.width = '0%';
      const job = {mach, plate: n, plateName: pl ? pl.name : String(n), support, ok: false};
      jobs.push(job);
      try {
        const T = await loadTris(n);
        const rot = plist.length === 1 ? selRot : null;
        const {buf, size} = toStl(T, rot);
        if (size[0] > mach.w - 2 || size[1] > mach.d - 2 || size[2] > mach.h) throw new Error(`A peça (${size.map(v => v.toFixed(0)).join('×')} mm) não cabe na ${mach.name} (${mach.w}×${mach.d}×${mach.h} mm). Escolha outra posição ou outra impressora.`);
        const brim = contactArea(T, rot) < 100;
        const ov = curaOverrides(S, rec, {support, brim, sup: readSup()}, mach, extras);
        const slicer = new CuraWASM({definition: resolveDefinition('creality_ender3'), overrides: ov, transfer: false, verbose: false});
        slicer.on('progress', p => { $('prog').textContent = 'Fatiando ' + label + ' — ' + p + '%'; $('pbar').style.width = p + '%'; });
        const t0 = performance.now();
        const {gcode, metadata} = await slicer.slice(buf, 'stl');
        try { slicer.dispose && slicer.dispose(); } catch (e) {}
        A.consume(); renderAcct();
        // o cabecalho do Cura sai com tempo/filamento de marcador (;TIME:6666): corrige com os valores reais (a tela da impressora le isso)
        const txt = new TextDecoder().decode(new Uint8Array(gcode)).replace(/^;TIME:\d+/m, ';TIME:' + Math.round(metadata.printTime)).replace(/^;Filament used: [^\n]*/m, ';Filament used: ' + (metadata.material1Usage / 2.405 / 1000).toFixed(5) + 'm');
        const g8 = new TextEncoder().encode(txt), data = parseGcode(txt);
        const grams = metadata.material1Usage * 1.24 / 1000, minutes = metadata.printTime / 60;
        const base = (model.name || 'modelo').replace(/\.(3mf|stl|zip)$/i, '').replace(/[^\w\-]+/g, '_') + (plist.length > 1 ? '_' + (pl ? pl.name : n).replace(/[^\w\-]+/g, '_') : '');
        const byPlate = plist.length > 1 || model.kind === 'bundle';
        const fname = idealName(mach, byPlate ? (pl ? pl.name : 'p' + n) : (model.name || 'modelo').replace(/\.(3mf|stl|zip)$/i, ''));
        const summary = `PrintOS — resumo\nPeça: ${base}\nImpressora: ${mach.brand} ${mach.name} (${mach.w}x${mach.d}x${mach.h} mm)\nMaterial: ${S.material}  bico ${S.nozzle} C  mesa ${S.bed} C\nCamada ${rec.layer} mm, ${rec.walls} paredes, ${rec.infill}% preenchimento\nSuporte: ${support}\nTempo estimado: ${fm(minutes)}\nFilamento: ${grams.toFixed(1)} g\n`;
        Object.assign(job, {ok: true, minutes, grams, supportPct: data.supportPct, g8, stl: buf, base, fname, summary, layer: rec.layer, secs: ((performance.now() - t0) / 1000).toFixed(1), segments: data.n, layers: data.layers.length, noPlaceholder: !/[{]machine_|[{]material_/.test(txt),
          suspect: (minutes / grams) > 18 * (0.2 / rec.layer) * 1.3 * 1.6,
          config: {machine: mach.id, material: S.material, nozzleC: S.nozzle, bedC: S.bed, supportConfig: readSup(), profile: {layer: rec.layer, walls: rec.walls, infill: rec.infill, top: rec.top, bottom: rec.bottom, outer: rec.outer, inner: rec.inner, infillSpeed: rec.infillSpeed}, support, extras, engine: 'CuraEngine (WASM)'}});
      } catch (e) { job.error = e && e.message || String(e); window.__err = window.__err || String(e && e.stack || e); }
    }
    const skipped = spec.length - allowed;
    R.innerHTML = (skipped > 0 ? `<div class="res sus" style="margin-top:0"><b>Limite do dia:</b> fatiei ${allowed} de ${spec.length}. O plano ${st.plan.name} permite ${st.limit} simulações por dia. <a href="#" id="upLink">Ver planos</a></div>` : '') + '<div id="jobsBox"></div><div id="detail"></div>';
    if ($('upLink')) $('upLink').onclick = e => { e.preventDefault(); openPlans(); };
    const first = jobs.findIndex(j => j.ok);
    renderJobs();
    if (first >= 0) selectJob(first);
    const j0 = jobs[first];
    if (j0) { window.__last = {minutes: j0.minutes, grams: j0.grams, supportPct: j0.supportPct, segments: j0.segments, layers: j0.layers, gcodeBytes: j0.g8.byteLength, machine: j0.mach.id, noPlaceholder: j0.noPlaceholder, jobs: jobs.length, okJobs: jobs.filter(j => j.ok).length}; document.title = 'PrintOS ✓'; }
    else { window.__err = window.__err || 'nenhum resultado'; }
  } catch (e) { R.innerHTML = '<div class="res err"><b>Não foi possível fatiar</b><br>' + esc(e && e.message || e) + '</div>'; window.__err = String(e && e.stack || e); }
  $('btnSlice').disabled = false;
};

renderAcct(); loadProfiles(); writeExtras(null); writeSup(null);
show(S.done ? 2 : 1);
window.__app = {S, show, A, X, JSZip, get jobs() { return jobs; }, get state() { return {rec, model, plates}; }, setAns(a) { ans = a; }, renderAcct, readExtras};
