import {CuraWASM} from 'cura-wasm';
import {resolveDefinition} from 'cura-wasm-definitions';
import {openModel, listPlates, getTriangles, toStl} from './mesh.js';
import {analyze, contactArea} from './orient.js';
import {erroTemperatura, recommend, curaOverrides, pesoGramas, MATERIALS, SUPPORT_DEFAULTS} from './profile.js';
import {parseGcode} from './gcode.js';
import {certify} from './certify.js';
import {layoutBed, concatTris, maxCopies} from './layout.js';
import {createViewer, LEGEND, FILAMENT_COLORS} from './viewer.js';
import {agrupar, distribuir, materializar, itemMesa, mover} from './mesas.js';
import {DEFAULT_QUOTE, calcMesa, quoteTextMesa, fm, brl} from './quote.js';
import {MACHINES, TROCADOR, machineById, idealName} from './machines.js';
import {corPorTraco, corPorAltura, unificarCores, trocas, porCor, hexRgb, LIMIAR_TROCA} from './cores.js';
import * as A from './account.js';
import * as X from './exporter.js';
import * as D from './dados.js';
import JSZip from 'jszip';
import {initExtras} from './extras.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const MAX_COPIAS = +$('copies').max;

D.migrar();   // antes de qualquer gravacao: anota de quem sao os dados de antes da separacao por conta
let S = {machines: [], cw: 220, cd: 220, ch: 250, material: 'PLA', nozzle: 220, bed: 85, done: false};
try { Object.assign(S, JSON.parse(localStorage.getItem('printos') || '{}')); } catch (e) {}
if (!Array.isArray(S.machines)) S.machines = S.machine ? [S.machine] : [];
S.machines = S.machines.filter(id => MACHINES.some(m => m.id === id));
// Ate 24/12/2026 a Ender-3 V3 SE vinha marcada sozinha: quem so tem ela salva escolhe de novo, uma vez.
if (!S.escolheu) { if (S.machines.join() === 'ender3v3se') S.machines = []; S.escolheu = true; }
if (!S.machines.length) S.done = false;
const saveS = () => { try { localStorage.setItem('printos', JSON.stringify(S)); } catch (e) {} };
const mname = m => m.custom ? m.name : m.brand + ' ' + m.name;
const resolve = m => m.custom ? {...m, w: +S.cw || 220, d: +S.cd || 220, h: +S.ch || 250} : m;
const getMachines = () => S.machines.map(id => resolve(machineById(id)));

let viewMode = 'model', viewColor = FILAMENT_COLORS[0][1], ans = {}, rec = null, model = null, plates = [], trisCache = new Map(), CAND = [], selRot = null, viewer = null, jobs = [], cur = -1;

const TAB_OF = {1: 1, 2: 2, 3: 2, 4: 3, 5: 4, 6: 5};
let maxTab = 1, pendingFile = null, curQuote = null, precos = D.le(D.PRECOS, {});
const manual = [];   // orcamentos de G-code importado ou digitados (sem fatiar aqui)
function show(n) {
  if (n > 1 && n < 5 && !S.machines.length) { n = 1; toast('Escolha a sua impressora para continuar.'); }
  for (let i = 1; i <= 6; i++) $('p' + i).classList.toggle('hide', i !== n);
  maxTab = Math.max(maxTab, TAB_OF[n]);
  for (let t = 1; t <= 5; t++) { const b = $('s' + t); b.classList.toggle('on', t === TAB_OF[n]); b.classList.toggle('done', t < TAB_OF[n] && t < maxTab + 1); if (t === TAB_OF[n]) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); }
  if (n === 5) $('bar5').classList.toggle('hide', !jobs.some(j => j.ok));
  window.scrollTo(0, 0);
  const h = $('p' + n).querySelector('h2'); if (h) { h.tabIndex = -1; h.focus({preventScroll: true}); }
  if (n === 4 && model) drawBed();
  if (n === 6) renderQuoteScreen();
  if (n === 4 && pendingFile) { const dt = new DataTransfer(); dt.items.add(pendingFile); pendingFile = null; $('file').files = dt.files; $('file').dispatchEvent(new Event('change')); }
}
const go = t => show(t === 1 ? 1 : t === 2 ? (rec ? 3 : 2) : t === 3 ? (rec ? 4 : 2) : t === 4 ? 5 : 6);
let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; clearTimeout(toastT); toastT = setTimeout(() => { t.textContent = ''; }, 3200); }
// acessibilidade: liga cada <label> ao seu campo e torna os grupos de opcoes navegaveis por teclado
function fixLabels(root = document) {
  root.querySelectorAll('label:not([for])').forEach(l => {
    if (l.querySelector('input,select')) return;
    let el = l.nextElementSibling; const f = el && (el.matches('input,select') ? el : el.querySelector('input,select'));
    if (f && f.id) l.htmlFor = f.id; else if (f) { f.id = 'f' + Math.random().toString(36).slice(2, 8); l.htmlFor = f.id; }
  });
}
function initOpts() {
  document.querySelectorAll('.opts').forEach(g => {
    g.setAttribute('role', 'radiogroup');
    const os = [...g.querySelectorAll('.opt')];
    const sync = () => os.forEach((o, i) => { o.setAttribute('aria-checked', o.classList.contains('sel')); o.tabIndex = o.classList.contains('sel') || (!g.querySelector('.sel') && i === 0) ? 0 : -1; });
    os.forEach((o, i) => {
      o.setAttribute('role', 'radio');
      o.addEventListener('click', () => setTimeout(sync, 0));
      o.addEventListener('keydown', e => {
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); o.click(); }
        else if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) { e.preventDefault(); const n = os[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : os.length - 1)) % os.length]; n.focus(); n.click(); }
      });
    });
    sync();
  });
}
document.querySelectorAll('#steps [data-t]').forEach(b => b.onclick = () => go(+b.dataset.t));
let lastFocus = null;
const modal = (id, on) => {
  const m = $(id); m.classList.toggle('hide', !on);
  if (on) { lastFocus = document.activeElement; setTimeout(() => { const f = m.querySelector('input,select,button:not(.mx)') || m.querySelector('button'); f && f.focus(); }, 30); }
  else if (lastFocus && lastFocus.focus) { lastFocus.focus(); lastFocus = null; }
};
document.addEventListener('keydown', e => { if (e.key === 'Escape') { const m = [...document.querySelectorAll('.modal:not(.hide)')].pop(); if (m) { m.classList.add('hide'); if (lastFocus && lastFocus.focus) lastFocus.focus(); } } });
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => modal(b.closest('.modal').id, false));
document.querySelectorAll('.modal').forEach(m => m.addEventListener('mousedown', e => { if (e.target === m) m.classList.add('hide'); }));

/* =================== conta, planos e cota =================== */
function renderAcct() {
  if (!D.dono()) D.assume();   // entrou agora: o que fizer daqui em diante ja e da conta
  const st = A.status();
  $('acctBox').innerHTML = st
    ? `<span class="chipu" id="chipAcct">${esc(st.user.name.split(' ')[0])} · <b>${st.plan.name}</b> · ${st.used}/${st.limit} hoje</span>`
    : '<button id="btnLogin">Entrar / Criar conta</button>';
  if (st) $('chipAcct').onclick = openAcct; else $('btnLogin').onclick = () => openAuth('in');
  $('quotaLine').innerHTML = st ? `Hoje: <b>${st.used}</b> de <b>${st.limit}</b> fatiamentos usados (plano ${st.plan.name}). Cada impressora conta 1.` : 'Crie uma conta grátis para fatiar: 5 simulações por dia.';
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
    const nova = authMode === 'up';
    modal('mAuth', false); $('aPass').value = ''; D.assume(); trazDados(nova); mudouConta(); const f = afterAuth; afterAuth = null; if (f) f();
  } catch (e) { $('aMsg').textContent = e.message; $('aMsg').classList.remove('hide'); }
  $('aGo').disabled = false;
};
['aName', 'aEmail', 'aPass'].forEach(id => $(id).addEventListener('keydown', e => { if (e.key === 'Enter') $('aGo').click(); }));
$('btnPlans').onclick = () => openPlans();
// Conta nova leva o que foi feito sem conta. Em conta que ja existe, pergunta: o aparelho pode ter sido usado por outra pessoa.
function trazDados(nova) {
  if (!D.temSemConta() || !(nova || confirm(`Há orçamentos, pedidos, estoque ou preços salvos sem conta neste navegador. Trazer para a conta de ${A.current().name}?`))) return;
  toast(D.trazerSemConta() ? 'O que você fez sem conta agora está na sua conta.' : 'Falta espaço neste navegador. O que faltou trazer continua salvo sem conta.');
}
// Dados de quem esta na conta agora, com a peca que esta na tela.
function mudouConta() { D.assume(); precos = D.le(D.PRECOS, {}); renderAcct(); loadProfiles(); redesenha(); if (!$('p6').classList.contains('hide')) renderQuoteScreen(); }
// Entraram ou sairam em outra aba: quem saiu nao deixa nada na tela nem mistura dados com quem entrou.
function confereConta() { if (document.hidden || A.conta() === D.dono()) return; if (D.dono()) location.reload(); else mudouConta(); }
window.addEventListener('storage', e => { if (e.key === null || e.key === 'printos_session' || e.key === 'printos_users') confereConta(); });
document.addEventListener('visibilitychange', confereConta);

function openPlans(msg) {
  $('plansMsg').innerHTML = msg || 'Escolha o plano. <b>Demonstração:</b> o pagamento é simulado, nenhuma cobrança real é feita.';
  const st = A.status();
  $('plansGrid').innerHTML = Object.values(A.PLANS).map(p => {
    const cur = st && st.plan.id === p.id;
    return `<div class="plan ${cur ? 'cur' : ''} ${p.id === 'premium' ? 'hot' : ''}"><h3>${p.name}${cur ? '<span class="badge ok">seu plano</span>' : ''}${p.id === 'premium' ? '<span class="badge">completo</span>' : ''}</h3><p class="ptag">${p.tag}</p>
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
  $('acOut').onclick = () => { if ((model || jobs.length || manual.length) && !confirm('Sair limpa a peça e os resultados que estão na tela. Sair mesmo?')) return; A.logout(); D.migrar(); location.reload(); };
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
  S.machines = MACHINES.map(m => m.id).filter(x => S.machines.includes(x));
  saveS(); syncGrid(); renderMachine();
});
function renderMachine() {
  const ms = getMachines();
  $('machInfo').innerHTML = !ms.length ? '<span>Nenhuma marcada. Escolha a sua na lista.</span>' : ms.map(m => `<span><b>${mname(m)}</b> · mesa ${m.w}×${m.d}×${m.h} mm · bico até ${m.nozMax}°C${m.tested ? ' · <span style="color:var(--ok)">✓ verificado</span>' : ''}</span>`).join('');
  $('machNote').textContent = ms.filter(m => m.note).map(m => m.name + ': ' + m.note).join(' ') + (ms.some(m => m.bambu) ? ' Bambu Lab: o PrintOS gera G-code simples, sem a calibração de fluxo, a limpeza de bico nem o AMS do Bambu Studio. Para usar tudo isso, exporte o 3MF orientado e abra no Bambu Studio.' : '') + (ms.some(m => !m.tested && !m.custom) ? ' Confira as medidas e o G-code inicial com a sua máquina antes da primeira impressão.' : '');
  $('customRow').classList.toggle('hide', !ms.some(m => m.custom));
}
$('cw').value = S.cw; $('cd').value = S.cd; $('ch').value = S.ch;
['cw', 'cd', 'ch'].forEach(id => $(id).oninput = () => { S[id] = +$(id).value; saveS(); renderMachine(); });
$('material').value = S.material; $('nt').value = S.nozzle; $('bt').value = S.bed;
$('material').onchange = () => { const m = MATERIALS[$('material').value]; $('nt').value = m[0]; $('bt').value = m[1]; $('tnote').textContent = 'Temperaturas padrão do ' + $('material').value + '. Ajuste para o seu filamento se precisar.'; };
function temperaturasValidas() {
  const erro = erroTemperatura($('nt').valueAsNumber, $('bt').valueAsNumber, getMachines());
  if (erro) { $('tnote').textContent = erro; toast(erro); show(1); return false; }
  return true;
}
$('btnP1').onclick = () => {
  if (!S.machines.length) { toast('Escolha a sua impressora para continuar.'); $('machGrid').scrollIntoView({block: 'center'}); return; }
  if (!temperaturasValidas()) return;
  S = {...S, material: $('material').value, nozzle: $('nt').valueAsNumber, bed: $('bt').valueAsNumber, done: true}; saveS(); show(2);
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
$('btnBack3Top').onclick = $('btnBack3').onclick = () => show(2);
$('btnToPiece').onclick = () => show(4);

/* =================== perfil: campos, presets, perfis salvos, extras =================== */
const FIELDS = {layer: 'f_layer', walls: 'f_walls', infill: 'f_infill', top: 'f_top', bottom: 'f_bottom', outer: 'f_outer', inner: 'f_inner', infillSpeed: 'f_ispeed'};
function fillFields() { for (const [k, id] of Object.entries(FIELDS)) $(id).value = rec[k]; }
function renderRec() {
  const ms = getMachines();
  $('ptxt').textContent = `${ms.length > 1 ? ms.length + ' impressoras (' + ms.map(m => m.name).join(', ') + ')' : mname(ms[0])} · ${S.material} · bico ${S.nozzle}°C · mesa ${S.bed}°C`;
  const k = [['Altura de camada', rec.layer + ' mm'], ['Paredes', rec.walls], ['Preenchimento', rec.infill + '%'], ['Parede externa', rec.outer + ' mm/s'], ['Parede interna', rec.inner + ' mm/s'], ['Camadas topo/base', rec.top + '/' + rec.bottom]];
  $('pkv').innerHTML = k.map(x => `<div><small>${x[0]}</small><b>${esc(x[1])}</b></div>`).join('');
  $('pwhy').innerHTML = rec.why.map(w => `<li>${esc(w)}</li>`).join('');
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
  ['s_angle', 's_xy', 's_z', 's_roof', 's_tangle', 's_tdia', 's_tdist'].forEach(id => { $(id).title = t === 'minimal' ? 'No modo Mínimo este valor é fixo (galhos finos, só balanços acima de 62°). Use Árvore para personalizar.' : $(id).title; });
  ['s_where', 's_angle', 's_xy', 's_z', 's_roof', 's_tangle', 's_tdia', 's_tdist'].forEach(id => { $(id).disabled = t === 'none' || t === 'minimal'; });
  $('supSum').textContent = {minimal: 'Mínimo', tree: 'Árvore', normal: 'Normal', none: 'Sem suporte'}[t];
  $('supHint').textContent = {minimal: 'Mínimo: árvore bem fina, só sob balanços muito inclinados (acima de 62°). Menor gasto e menos marcas; em balanços suaves a peça pode ficar mais áspera.', tree: 'Árvore: galhos finos que só tocam a peça onde precisa. Gasta menos material e sai mais fácil, mas pode ser menos estável em balanços muito grandes.', normal: 'Normal: colunas firmes sob os balanços. Mais estável, gasta mais e deixa mais marcas.', none: 'Sem suporte: balanços podem cair ou falhar.'}[t];
}
$('suptype').onchange = syncSup;
function renderGates() {
  $('limites').textContent = (p => `Plano ${p.name}: ${p.maxMB === Infinity ? `sem limite de tamanho no plano, com teto técnico de ${MAX_COPIAS} cópias por mesa` : `arquivos de até ${p.maxMB} MB e ${p.maxPecas} peças na mesa`}.`)((A.status() || {plan: A.PLANS.free}).plan);
  if (model && !$('p4').classList.contains('hide')) drawBed();
  const st = A.status(), ok = !!(st && st.plan.extras);
  $('advLock').classList.toggle('hide', ok); $('advFields').classList.toggle('hide', !ok); $('advBadge').classList.toggle('hide', ok);
  if (jobs.length) { renderJobs(); renderExport(); }
}
$('advUp').onclick = () => openPlans('Configurações extras fazem parte do plano Premium.');

/* =================== passo 3: arquivo =================== */
$('pickFile').onclick = () => $('file').click();
const plateNum = () => ['all', 'together'].includes($('plate').value) ? (plates[0] && plates[0].n) : +$('plate').value;
const multiMode = () => ['all', 'together'].includes($('plate').value);
function resetResult() { closeQ(); if (viewer) { viewer.dispose(); viewer = null; } $('progBox').innerHTML = ''; $('result').innerHTML = '<div class="card"><h2>Resultado</h2><p class="sub">Ainda não há resultado. Abra uma peça na aba <b>Peça</b> e clique em <b>Fatiar e orçar</b>.</p></div>'; }
const EXEMPLOS = [['cubo-20mm.stl', 'Cubo de 20 mm', '1 cor'], ['suporte-celular.stl', 'Suporte de celular', '1 cor'], ['caixa-com-tampa.3mf', 'Caixa com tampa', '2 cores'], ['chaveiro-2-cores.3mf', 'Chaveiro estrela', '2 cores'], ['foguete-4-cores.3mf', 'Foguete', '4 cores']];
$('exemplos').innerHTML = EXEMPLOS.map(([a, n, c]) => `<button type="button" class="ghost sm" data-ex="${a}">${n}<small>${c}</small></button>`).join('');
$('exemplos').querySelectorAll('[data-ex]').forEach(b => b.onclick = async () => {
  try { const r = await fetch('exemplos/' + b.dataset.ex); if (!r.ok) throw new Error(r.status); await abrirArquivo(new File([await r.blob()], b.dataset.ex)); }
  catch (e) { $('fname').textContent = 'Não consegui abrir o exemplo. Confira a internet e tente de novo.'; }
});
/* ---- limites do plano: valem para o tamanho do arquivo, os triangulos do modelo e as pecas na mesa ---- */
const plano = () => (A.status() || {plan: A.PLANS.free}).plan;
const milhar = n => n >= 1e6 ? (n / 1e6).toLocaleString('pt-BR', {maximumFractionDigits: 1}) + ' milhões de' : Math.round(n / 1000).toLocaleString('pt-BR') + ' mil';
const proximo = p => p.id === 'free' ? 'No Pro cabem arquivos de até 300 MB e 60 peças na mesa; no Premium o plano não limita.' : 'No Premium o plano não limita.';
function foraDoPlano({mb = 0, tri = 0, pecas = 0}) {
  const p = plano();
  if (mb > p.maxMB) return `O arquivo tem ${mb.toFixed(0)} MB e o plano ${p.name} abre até ${p.maxMB} MB.`;
  if (tri > p.maxTri) return `O modelo tem ${milhar(tri)} triângulos e o plano ${p.name} aceita até ${milhar(p.maxTri)}.`;
  if (pecas > p.maxPecas) return `São ${pecas} peças na mesa e o plano ${p.name} aceita até ${p.maxPecas}.`;
  return '';
}
function pesoTxt(tri) {
  if (tri < 15e4) return '';
  return `<b>${tri < 6e5 ? 'Modelo detalhado' : 'Modelo muito pesado'}</b> (${milhar(tri)} triângulos). Quanto mais pesado, mais lento fica o fatiamento${tri < 6e5 ? '.' : ': pode levar vários minutos e, em celular ou tablet, faltar memória. Se der, simplifique a malha antes.'}`;
}
let arquivoMB = 0;
$('file').onchange = async () => { const f = $('file').files[0]; $('file').value = ''; if (f) await abrirArquivo(f); };
async function abrirArquivo(f) {
  const fora = foraDoPlano({mb: f.size / 1e6}); if (fora) { openPlans(fora + ' ' + proximo(plano())); return; }
  $('fname').textContent = 'Lendo ' + f.name + '...'; $('analysis').innerHTML = ''; resetResult(); selRot = null; CAND = []; trisCache = new Map(); jobs = []; cur = -1;
  if (viewer) { viewer.dispose(); viewer = null; }
  try {
    const aberto = await openModel(f);
    if (aberto.kind === 'gcode') {   // ja fatiado: nao ha o que fatiar, vai direto para o orcamento
      $('fname').textContent = f.name + ': G-code pronto, aberto no Orçamento.' + (aberto.mais ? ` O ZIP tem mais ${aberto.mais} G-code(s): envie cada um separado.` : ''); $('actions').classList.add('hide');
      const dt = new DataTransfer(); dt.items.add(new File([aberto.text], f.name.replace(/(\.(3mf|zip|gcode|gco|g))+$/i, '') + '.gcode')); $('gcodeFile').files = dt.files; $('gcodeFile').dispatchEvent(new Event('change')); show(6); return;
    }
    resetMesas(); model = aberto; arquivoMB = f.size / 1e6; plates = await listPlates(model);
    $('fname').textContent = f.name + ' (' + (f.size / 1e6).toFixed(1) + ' MB)' + (model.kind === 'bundle' ? ` — ${model.parts.length} arquivo(s) no ZIP, ${plates.length} peça(s)/mesa(s)` : '');
    if (model.fora) $('fname').textContent += ` Atenção! ${model.fora} arquivo(s) de peça ficaram de fora pelo limite de 60.`;
    $('plate').innerHTML = (plates.length > 1 ? `<option value="together">Todas juntas na mesma mesa (${plates.length})</option><option value="all">Todas, cada uma em uma mesa (${plates.length})</option>` : '') + plates.map(p => `<option value="${p.n}">${plates.length > 1 ? p.n + ' — ' : ''}${esc(p.name)}</option>`).join('');
    if (plates.length > 1) $('plate').value = 'together';
    $('plateRow').classList.toggle('hide', plates.length < 2);
    showOrig(); $('actions').classList.remove('hide'); $('btnClearFile').classList.remove('hide'); $('copies').value = 1; cores.cortes = []; cores.troca = {}; await drawBed();
  } catch (e) { $('fname').textContent = 'Erro: ' + e.message; $('actions').classList.add('hide'); }
}
$('plate').onchange = () => { resetMesas(); selRot = null; CAND = []; $('analysis').innerHTML = ''; showOrig(); drawBed(); };
function showOrig() { const p = plates.find(x => x.n == plateNum()); $('orig').textContent = $('plate').value === 'together' ? 'Todas as peças vão juntas na mesma mesa: 1 simulação por impressora.' : $('plate').value === 'all' ? 'Vai fatiar cada peça/mesa separadamente, para cada impressora marcada. Cada fatiamento conta como 1 simulação.' : (p && p.origMin ? `No arquivo original: ${fm(p.origMin)} · ${p.origG} g` : ''); }
async function loadTris(n) { n = n || plateNum(); if (!trisCache.has(n)) trisCache.set(n, await getTriangles(model, n)); return trisCache.get(n); }

/* ---- analise de suportes / posicao ---- */
$('btnAn').onclick = async () => {
  $('btnAn').disabled = true; $('analysis').innerHTML = '<div class="note">Analisando balanços e testando posições...</div>';
  try {
    await new Promise(r => setTimeout(r, 30));
    const T = await loadTris(); const mm = getMachines()[0]; if (!mm) throw new Error('Escolha a sua impressora para continuar.'); CAND = analyze(T, 45, rec ? rec.layer : 0.2, 3, {w: mm.w, d: mm.d, h: mm.h}); selRot = null;
    const best = CAND.slice(1).filter(c => c.supportRel < 85).sort((a, b) => a.supportRel - b.supportRel)[0];
    let h = multiMode() ? '<div class="note">Análise feita na primeira peça da lista. Para analisar outra, escolha-a no seletor.</div>' : '';
    if (CAND.length === 1) h += '<div class="res ok" style="margin-top:12px"><b>✓ A posição atual já é a melhor.</b><br><span class="note">Testei dezenas de posições: nenhuma outra tem base de apoio segura (mínimo 30 mm² na mesa) e gasta menos suporte.</span></div>';
    else if (!best) h += '<div class="res ok" style="margin-top:12px"><b>✓ A posição atual é a melhor.</b><br><span class="note">As alternativas com base segura não reduzem o suporte de forma relevante.</span></div>';
    else h += `<div class="res sus" style="margin-top:12px"><b>Existe uma posição com menos suporte:</b> ${best.name}, cerca de ${100 - best.supportRel}% menos suporte. Selecione abaixo para fatiar nela.</div>`;
    h += '<div style="margin-top:12px">' + CAND.map(c => `<label class="res ${c === best ? 'ok' : ''}" style="display:block;cursor:pointer;margin-top:8px"><input type="radio" name="pos" value="${c.id}" ${c.id === 0 ? 'checked' : ''} style="width:auto;margin-right:8px"><b>${c.name}</b>${c === best ? ' — recomendada' : ''}
      <div class="kv"><div><small>Suporte estimado</small><b>${c.supportRel}% do atual</b></div><div><small>Base na mesa</small><b>${c.contact} mm²</b></div><div><small>Altura</small><b>${c.height} mm</b></div></div>
      <div class="note"><b>Camadas críticas</b> (onde o balanço pede suporte): ${c.zones.length ? c.zones.map(z => `<a href="#" data-l="${z.layerFrom}" class="zl">${z.layerFrom}–${z.layerTo}</a> (${z.zFrom}–${z.zTo} mm, ${z.area} mm²)`).join(' · ') : 'nenhuma'}</div></label>`).join('') + '</div>';
    $('analysis').innerHTML = h;
    $('analysis').querySelectorAll('input[name=pos]').forEach(r => r.onchange = () => { selRot = +r.value === 0 ? null : CAND[+r.value].rot; drawBed(); });
    $('analysis').querySelectorAll('.zl').forEach(a => a.onclick = e => { e.preventDefault(); if (viewer) { show(5); viewer.setLayer(+a.dataset.l); $('lay').value = a.dataset.l; $('laylbl').textContent = 'Camada ' + a.dataset.l + ' / ' + viewer.layers; $('cv').scrollIntoView({behavior: 'smooth', block: 'center'}); } });
  } catch (e) { $('analysis').innerHTML = '<div class="res err">' + esc(e.message) + '</div>'; }
  $('btnAn').disabled = false;
};

/* =================== mesa de impressao: previa com varias pecas/copias =================== */
/* ---- varias cores: as do arquivo (por triangulo) ou trocas por altura ---- */
const cores = {on: true, cortes: [], troca: {}, orig: [], purga: LIMIAR_TROCA.purga, seg: LIMIAR_TROCA.seg};   // troca: cor do arquivo -> cor escolhida
try { Object.assign(cores, JSON.parse(localStorage.getItem('printos_troca') || '{}')); } catch (e) {}
const hexDe = c => '#' + (c - 1).toString(16).padStart(6, '0'), BASE = '#c7ccd6';
const longe = (a, b) => hexRgb(a).reduce((s, v, i) => s + (v - hexRgb(b)[i]) ** 2, 0);
const corNome = h => FILAMENT_COLORS.map(([n, c]) => [n, c.reduce((s, v, i) => s + (v - hexRgb(h)[i]) ** 2, 0)]).sort((a, b) => a[1] - b[1])[0][0];
// placed na mesma ordem do STL que vai para o fatiador -> {pal, col}. Triangulo sem cor fica com a cor base.
function coresDaMesa(placed) {
  if (!placed.some(p => p.cor)) return null;
  const q = new Map(); for (const p of placed) { const n = p.tris.length / 9; if (p.cor) for (let i = 0; i < n; i++) q.set(p.cor[i], (q.get(p.cor[i]) || 0) + 1); else q.set(0, (q.get(0) || 0) + n); }
  const ord = [...q].sort((a, b) => b[1] - a[1]).map(x => x[0]), pal = ord.slice(0, 16).map(c => c ? hexDe(c) : BASE), ix = new Map(ord.map((c, i) => [c, i < 16 ? i : pal.reduce((m, h, k) => longe(h, hexDe(c || 1)) < longe(pal[m], hexDe(c || 1)) ? k : m, 0)]));
  const col = new Uint8Array(placed.reduce((s, p) => s + p.tris.length / 9, 0)); let k = 0; for (const p of placed) for (let i = 0; i < p.tris.length / 9; i++) col[k++] = ix.get(p.cor ? p.cor[i] : 0);
  return {pal, col};
}
const pintada = pal => pal.map(h => cores.troca[h] || h);
const cortesOk = () => cores.cortes.filter(c => c.z > 0).sort((a, b) => a.z - b.z);
const corBase = () => cores.troca.base || '#' + viewColor.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
let relCores = 0; const mudouCores = () => { clearTimeout(relCores); relCores = setTimeout(drawBed, 200); };
function telaCores(alt) {
  const doArq = cores.orig.length > 1, box = $('coresBox');
  $('coresTit').textContent = doArq ? `${cores.orig.length} cores no arquivo` : 'Trocar de cor por altura';
  $('coresOnL').classList.toggle('hide', !doArq); $('coresOn').checked = cores.on;
  if (doArq) $('coresLista').innerHTML = cores.orig.map((h, i) => `<label class="fil"><input type="color" value="${cores.troca[h] || h}" data-h="${h}" aria-label="Filamento ${i + 1}">Filamento ${i + 1}</label>`).join('');
  else $('coresLista').innerHTML = `<label class="fil"><input type="color" value="${corBase()}" data-h="base" aria-label="Cor inicial">Começa com</label>` + cores.cortes.map((c, i) => `<span class="fil">A partir de <input type="number" min="0.2" step="0.2" max="${alt.toFixed(1)}" value="${c.z}" data-z="${i}" aria-label="Altura da troca em milímetros"> mm <input type="color" value="${c.cor}" data-c="${i}" aria-label="Cor depois da troca"><button type="button" class="ghost sm" data-x="${i}" aria-label="Tirar esta troca">✕</button></span>`).join('') + `<button type="button" class="ghost sm" id="corMais">+ Troca de cor</button>`;
  box.querySelectorAll('[data-h]').forEach(i => i.oninput = () => { cores.troca[i.dataset.h] = i.value; mudouCores(); });
  box.querySelectorAll('[data-z]').forEach(i => i.onchange = () => { cores.cortes[+i.dataset.z].z = Math.max(.2, Math.min(alt, +i.value || .2)); mudouCores(); });
  box.querySelectorAll('[data-c]').forEach(i => i.oninput = () => { cores.cortes[+i.dataset.c].cor = i.value; mudouCores(); });
  box.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { cores.cortes.splice(+b.dataset.x, 1); drawBed(); });
  if ($('corMais')) $('corMais').onclick = () => { const z = cores.cortes.length ? Math.max(...cores.cortes.map(c => c.z)) : 0; cores.cortes.push({z: +((z + (alt - z) / 2) || .2).toFixed(1), cor: ['#d92929', '#f7d11e', '#2e6be0', '#33a64d'][cores.cortes.length % 4]}); drawBed(); };
  const n = doArq ? (cores.on ? new Set(pintada(cores.orig)).size : 1) : new Set([corBase(), ...cortesOk().map(c => c.cor)]).size;
  $('coresNota').innerHTML = n < 2 ? (doArq ? 'A simulação vai usar uma cor só.' : 'Para impressoras com troca de filamento: escolha em que altura a cor muda. Para cores na mesma camada, abra um 3MF colorido.')
    : getMachines().map(m => { const t = TROCADOR[m.id]; return t ? `<b>${esc(m.name)}</b>: ${t[0]} leva ${t[1]} cores por unidade${n > t[1] ? `, faltam ${n - t[1]}` : ''}.` : `<b>${esc(m.name)}</b>: não conheço trocador automático para ela, cada troca seria uma pausa manual.`; }).join('<br>');
}
$('coresOn').onchange = () => { cores.on = $('coresOn').checked; drawBed(); };
let bedView = null, bedSeq = 0;
const copiesN = () => Math.max(1, Math.min(MAX_COPIAS, Math.round(+$('copies').value) || 1));
function ajustarCopias() {
  $('copies').value = copiesN();
  if (copiesN() === MAX_COPIAS) toast(`Teto técnico atingido. São permitidas até ${MAX_COPIAS} cópias por mesa.`);
}
$('copies').onchange = ajustarCopias;
function closeBed() { if (bedView) { bedView.dispose(); bedView = null; } }
const whichNow = () => { const v = $('plate').value; return v === 'together' ? 'together' : v === 'all' ? plates[0].n : +v; };
async function buildItems(which, rot, count) {
  const list = which === 'together' ? plates.map(p => p.n) : [which], out = [];
  for (const n of list) {
    const T = await loadTris(n), {buf, size} = toStl(T, list.length === 1 ? rot : null);
    out.push({tris: X.stlToTriangles(buf), cor: T.cor, size, count, name: (plates.find(p => p.n == n) || {}).name || String(n), T});
  }
  return out;
}
const bedMach = () => { const ms = getMachines(); return ms[Math.min(+$('bedSel').value || 0, ms.length - 1)]; };
const separados = new WeakMap();
let planosMesas = new Map(), abaMesa = 0;
function resetMesas() {
  planosMesas.clear();
  $('moverMesa').onclick = null;
  $('abasMesas').innerHTML = '';
  abaMesa = 0;
  $('modoMesas').value = 'junto';
  $('umaMesa').checked = false;
  $('mesasBox').classList.add('hide');
}
const dividir = () => $('modoMesas').value === 'dividir' && $('plate').value !== 'all';
async function gruposAtuais() {
  if ($('plate').value === 'all') return [];
  const grupos = [];
  for (const n of whichNow() === 'together' ? plates.map(p => p.n) : [whichNow()]) {
    const T = await loadTris(n);
    if (!separados.has(T)) separados.set(T, agrupar(T));
    grupos.push(...separados.get(T));
  }
  return grupos;
}
function planoMesas(m, grupos, cps) {
  const rot = whichNow() === 'together' ? null : selRot;
  const chave = [m.id, m.w, m.d, m.h, whichNow(), cps, rot, $('umaMesa').checked].join(':');
  const salvo = planosMesas.get(m.id);
  if (salvo?.chave === chave) return salvo.mesas;
  const items = grupos.flatMap((g,i) => Array(cps).fill(itemMesa(g,i,rot)));
  const mesas = distribuir(items, m, $('umaMesa').checked);
  planosMesas.set(m.id, {chave, mesas});
  return mesas;
}
for (const id of ['modoMesas','umaMesa']) $(id).onchange = () => {
  abaMesa = 0;
  planosMesas.clear();
  drawBed();
};
function abas(mesas, m) {
  abaMesa = Math.min(abaMesa, mesas.length - 1);
  $('avisoMesas').textContent = mesas.length + ' mesa(s) nesta impressora. Cada mesa usa 1 simulação.';
  $('abasMesas').innerHTML = mesas.map((_, i) => `<button type="button" style="flex:none;min-height:44px" class="${i === abaMesa ? '' : 'ghost'}" aria-pressed="${i === abaMesa}">Mesa ${i+1}</button>`).join('');
  Array.from($('abasMesas').children).forEach((b,i) => {
    b.onclick = () => { abaMesa = i; drawBed(); };
    if (i === abaMesa) $('abasMesas').scrollLeft = b.offsetLeft - $('abasMesas').children[0].offsetLeft;
  });
  const atual = mesas[abaMesa];
  $('moverBox').classList.toggle('hide', $('umaMesa').checked);
  $('pecaMesa').innerHTML = atual.map((it,i) => `<option value="${i}">${it.name} · ${it.size.slice(0,2).map(Math.round).join('×')} mm</option>`).join('');
  $('destinoMesa').innerHTML = mesas.map((_,i) => i === abaMesa ? '' : `<option value="${i}">Mesa ${i+1}</option>`).join('') + (atual.length > 1 ? `<option value="${mesas.length}">Nova mesa</option>` : '');
  $('moverMesa').onclick = () => {
    const d = +$('destinoMesa').value;
    if (!mover(mesas, abaMesa, +$('pecaMesa').value, d, m)) return toast('A peça não cabe nessa mesa.');
    abaMesa = d - (!atual.length && d > abaMesa ? 1 : 0);
    drawBed();
  };
  return materializar(atual);
}
async function drawBed() {
  if (!model || !S.machines.length) return;
  const ms = getMachines(), sel = $('bedSel'), keep = sel.value;
  sel.innerHTML = ms.map((m, i) => `<option value="${i}">${esc(mname(m))} — ${m.w}×${m.d} mm</option>`).join(''); if (keep && +keep < ms.length) sel.value = keep;
  const m = bedMach(), seq = ++bedSeq;
  const grupos = await gruposAtuais();
  if (seq !== bedSeq) return;
  $('mesasBox').classList.toggle('hide', grupos.length < 2);
  const split = dividir() && grupos.length > 1;
  $('opMesas').classList.toggle('hide', !split);
  $('orig').classList.toggle('hide', split);
  $('btnFill').disabled = split;
  if (!split) $('moverMesa').onclick = null;
  let items;
  if (split) {
    try { items = abas(planoMesas(m, grupos, copiesN()), m); }
    catch (e) {
      closeBed();
      $('avisoMesas').textContent = e.message;
      $('abasMesas').innerHTML = '';
      $('moverBox').classList.add('hide');
      $('bedInfo').textContent = e.message;
      $('btnSlice').disabled = true;
      return;
    }
  } else items = await buildItems(whichNow(), selRot, copiesN());
  if (seq !== bedSeq) return;
  const tri = items.reduce((s, i) => s + i.tris.length / 9, 0), pecas = split ? items.length : items.length * copiesN(), fora = foraDoPlano({tri, pecas});
  $('limBox').classList.toggle('hide', !fora); $('btnSlice').disabled = !!fora || $('btnSlice').classList.contains('loading');
  if (fora) { $('limBox').innerHTML = `<b>${fora}</b><br>${proximo(plano())} <button type="button" class="sm" id="limUp">Ver planos</button>`; $('limUp').onclick = () => openPlans(fora + ' ' + proximo(plano())); }
  $('peso').innerHTML = pesoTxt(split ? tri : tri * copiesN()); $('peso').classList.toggle('hide', !$('peso').innerHTML);
  if (pecas > plano().maxPecas) { closeBed(); $('bedInfo').textContent = 'Diminua as cópias para ver a mesa.'; return; }
  const L = layoutBed(items, m), alt = Math.max(...items.map(i => i.size[2]));
  const q = coresDaMesa(L.placed); cores.orig = q ? q.pal : []; telaCores(alt);
  closeBed(); { const c = $('bedCv'), n = c.cloneNode(false); c.replaceWith(n); }
  const good = L.placed.filter(p => !p.bad).map(p => p.tris), bad = L.placed.filter(p => p.bad).map(p => p.tris), parts = [];
  const okp = L.placed.filter(p => !p.bad), qb = cores.on && coresDaMesa(okp);
  if (good.length && qb && qb.pal.length > 1) parts.push(...porCor(concatTris(good), qb.col, pintada(qb.pal)));
  else if (good.length) parts.push({tris: concatTris(good), color: cores.orig.length <= 1 && cortesOk().length ? hexRgb(corBase()) : null}); if (bad.length) parts.push({tris: concatTris(bad), bad: true});
  bedView = createViewer($('bedCv'), null, {bed: [m.w, m.d], parts, layerH: 0.2, startView: 'bed', onInfo: () => {}});
  const missing = L.total - L.fit;
  $('bedInfo').innerHTML = `<b>${L.fit} de ${L.total}</b> peça(s) cabem na mesa ${m.w}×${m.d}×${m.h} mm da ${esc(mname(m))}.` + (missing ? ` <span style="color:var(--bad)">${missing} não cabe(m) (em vermelho, fora da mesa). Reduza as cópias ou use "Encher a mesa".</span>` : ' Tudo cabe.') + (L.rot && L.fit > 1 ? ' As peças foram giradas 90° para caberem mais.' : '');
  window.__bed = {fit: L.fit, total: L.total};
}
document.querySelectorAll('#bedBox [data-bv]').forEach(b => b.onclick = () => bedView && bedView.setView(b.dataset.bv));
$('bedSel').onchange = drawBed;
let copiesTimer = 0; $('copies').oninput = () => { clearTimeout(copiesTimer); copiesTimer = setTimeout(drawBed, 250); };
$('btnFill').onclick = async () => {
  if (!model) return;
  const items = await buildItems(whichNow(), selRot, 1), cabe = maxCopies(items, bedMach(), MAX_COPIAS), n = Math.min(cabe, Math.floor(plano().maxPecas / items.length));
  if (!n) { $('bedInfo').innerHTML = '<span style="color:var(--bad)">A peça não cabe nesta mesa.</span>'; return; }
  $('copies').value = n; ajustarCopias(); await drawBed(); if (n < cabe) toast(`Cabem ${cabe}, mas o plano ${plano().name} vai até ${plano().maxPecas} peças.`);
};

/* =================== resultados: um cartao por impressora/peca =================== */
// Arquivo de impressao: todo plano salva, com limite por semana. O mesmo resultado salvo de novo nao conta outra vez.
const donoDaConta = () => (A.current() || {}).email, faltaGcode = js => js.filter(j => j.salvou !== donoDaConta()).length;
// Confira DEPOIS de montar o arquivo (que demora): assim dois pedidos ao mesmo tempo nao passam os dois pela ultima vaga.
function podeGcode(js) {
  const st = A.status(); if (!st) { openPlans('Crie uma conta grátis para salvar o arquivo de impressão.'); return false; }
  const n = faltaGcode(js); if (n <= st.gcodeLeft) return true;
  const quando = st.gcodeVolta ? ` A próxima vaga abre em ${new Date(st.gcodeVolta).toLocaleDateString('pt-BR')}.` : '', P = A.PLANS;
  openPlans(`${st.gcodeLeft ? `Faltam ${st.gcodeLeft} arquivos nesta semana e você quer salvar ${n}` : `Você já salvou os ${st.plan.gcode} arquivos desta semana no plano ${st.plan.name}`}.${quando}${st.plan.id === 'premium' ? '' : st.plan.id === 'free' ? ` No Pro são ${P.pro.gcode} por semana e no Premium, ${P.premium.gcode}.` : ` No Premium são ${P.premium.gcode} por semana.`}`); return false;
}
function salvouGcode(js) { const n = faltaGcode(js); if (n) A.contaGcode(n); for (const j of js) j.salvou = donoDaConta(); pintaGcode(); }
function pintaGcode() { const st = A.status(), e = $('exResta'); if (e && st) e.textContent = `Restam ${st.gcodeLeft} de ${st.plan.gcode} arquivos de impressão nesta semana. Salvar o mesmo resultado de novo não conta.`; }
// Tempo, peso e preco valem para a impressora escolhida: sempre com asterisco.
const simNota = j => j.manual ? '' : '* Simulação. Os valores podem mudar na impressão real.';
// Recria o STL apenas ao visualizar ou exportar.
function gerarStlMesa(itens, mach) {
  return () => {
    const L = layoutBed(materializar(itens), mach);
    return toStl(concatTris(L.placed.map(p => p.tris)), null).buf;
  };
}
function nomeMesa(mach, base, numero) {
  const nome = idealName(mach, base.slice(0, 18), 'mesa-' + numero);
  return nome.endsWith('_mesa-' + numero) ? nome.replace('_mesa-', '-mesa-') : idealName(mach, base, 'm' + numero);
}
function resumoMesas() {
  const Q = {...getQ(), qtd: 0};
  const grupos = new Map();
  for (const j of jobs) if (j.totalMesas && j.ok) {
    if (!grupos.has(j.mach.id)) grupos.set(j.mach.id, []);
    grupos.get(j.mach.id).push(j);
  }
  return Array.from(grupos.values(), lista => {
    let tempo = 0, peso = 0, preco = 0;
    const linhas = lista.map(j => {
      const valor = calcMesa(Q, j.minutes, j.grams, j.pieces).precoMesa;
      tempo += j.minutes; peso += j.grams; preco += valor;
      return `<div>${j.plateName} · ${fm(j.minutes)} · ${j.grams.toFixed(1)} g · ${brl(valor)}</div>`;
    });
    const j = lista[0], titulo = lista.length === j.totalMesas ? 'Total' : 'Parcial';
    return `<div class="res"><b>${esc(mname(j.mach))} · ${lista.length} de ${j.totalMesas} mesa(s)</b>
      ${linhas.join('')}<strong>${titulo}* · ${fm(tempo)} · ${peso.toFixed(1)} g · ${brl(preco)}</strong>
      <div class="note">* Simulação de uma impressão de cada mesa.</div></div>`;
  }).join('');
}
function renderJobs() {
  const box = $('jobsBox'); if (!box) return;
  const ok = jobs.filter(j => j.ok), fastest = ok.length > 1 ? Math.min(...ok.map(j => j.minutes)) : -1, lightest = ok.length > 1 ? Math.min(...ok.map(j => j.grams)) : -1;
  const multiPlate = new Set(jobs.map(j => j.plate)).size > 1;
  box.innerHTML = resumoMesas() + (jobs.length > 1 && !jobs[0].totalMesas ? `<div class="note" style="margin-top:0"><b>Comparação</b> — ${jobs.length} resultados. Clique em "Ver" para abrir o visualizador de cada um.</div>` : '') +
    '<div class="jobs">' + jobs.map((j, i) => `<div class="job ${i === cur ? 'cur' : ''} ${j.ok ? '' : 'bad'}"><h4>${esc(mname(j.mach))}${multiPlate ? '<br><small style="color:var(--mut);font-weight:400">' + esc(j.plateName) + '</small>' : ''}
      ${j.ok && j.minutes === fastest ? '<span class="badge ok">mais rápida</span>' : ''}${j.ok && j.grams === lightest ? '<span class="badge ok">menos material</span>' : ''}</h4>
      ${j.ok ? `<div class="kv"><div><small>Tempo*</small><b>${fm(j.minutes)}</b></div><div><small>Filamento*</small><b>${j.grams.toFixed(1)} g</b></div><div><small>Suporte</small><b>${j.support === 'none' ? '—' : j.supportPct.toFixed(0) + '%'}</b></div><div><small>Peças na mesa</small><b>${j.pieces}</b></div></div>
      <div class="note simnota">${esc(simNota(j))}</div>
      ${j.suspect ? '<div class="note" style="color:var(--warn)">Atenção: tempo suspeito para o peso</div>' : ''}
      <button data-view="${i}" class="sm ${i === cur ? '' : 'ghost'}">Ver</button><button data-quote="${i}" class="ghost sm"><svg class="ic" aria-hidden="true"><use href="#i-coin"/></svg>Orçamento</button><button data-save="${i}" class="ghost sm"><svg class="ic" aria-hidden="true"><use href="#i-phone"/></svg>Salvar (.gcode)</button>`
      : `<div class="note" style="color:var(--bad)">${esc(j.error)}</div>`}</div>`).join('') + '</div>';
  box.querySelectorAll('[data-view]').forEach(b => b.onclick = () => selectJob(+b.dataset.view));
  box.querySelectorAll('[data-quote]').forEach(b => b.onclick = () => { qSel = jobs.filter(x => x.ok).indexOf(jobs[+b.dataset.quote]); show(6); });
  box.querySelectorAll('[data-save]').forEach(b => b.onclick = () => quickSave(+b.dataset.save));
}
async function quickSave(i) {
  const j = jobs[i]; const f = await X.buildFile('gcode', ctxOf(j)); if (!podeGcode([j])) return; X.download(f.blob, f.filename); salvouGcode([j]);
  window.__exported = (window.__exported || []).concat([f.filename + ':' + f.blob.size]); const m = $('exMsg'); if (m) m.textContent = 'Baixado: ' + f.filename + ' (vai para a pasta Downloads do aparelho).';
}
const ctxOf = j => ({gcode: j.g8, get stl() { return j.stl; }, name: j.fname, get summary() { return `${j.cabecalho}Tempo estimado: ${fm(j.minutes)}\nFilamento: ${j.grams.toFixed(1)} g\n`; }, cx: j.mach.w / 2, cy: j.mach.d / 2, config: j.config});

/* =================== exportacao: G-code em todos os planos, com limite; o resto e Premium =================== */
function renderExport() {
  const box = $('exportBox'); const j = jobs[cur]; if (!box || !j || !j.ok) return;
  const st = A.status();
  if (!st || !st.plan.export) {
    box.innerHTML = `<h3 style="margin:0 0 4px;font-size:16px">Salvar e enviar para a impressora</h3>
      <div style="margin-top:8px"><button id="exIdeal"><svg class="ic" aria-hidden="true"><use href="#i-phone"/></svg>Salvar arquivo de impressão (${esc(j.fname)}.gcode)</button></div><div class="note" id="exResta"></div><div class="note" id="exMsg" aria-live="polite"></div>
      <div class="lock"><b>No plano Premium (${brl(A.PLANS.premium.price)}/mês).</b>
      <ul style="margin:8px 0;padding-left:18px;color:var(--mut);font-size:13px"><li>${A.PLANS.premium.gcode} arquivos de impressão por semana</li><li>Outros formatos: .gco, .g, STL e 3MF orientados, pacote ZIP</li><li>Enviar: compartilhar, salvar no cartão SD, OctoPrint e Moonraker</li><li>Configurações extras de fatiamento</li></ul>
      <button id="exUp">Ver planos</button></div>
      <div class="note">A simulação (tempo, material, visualização e orçamento) continua liberada.</div>`;
    $('exIdeal').onclick = () => quickSave(cur).catch(e => { $('exMsg').textContent = 'Erro: ' + e.message; }); pintaGcode();
    $('exUp').onclick = () => openPlans('Outros formatos e envio direto para a impressora fazem parte do plano Premium.');
    return;
  }
  const cfg = D.le(D.SEND, {});
  const ctx = ctxOf(j);
  box.innerHTML = `<h3 style="margin:0 0 4px;font-size:16px">Salvar e enviar — ${esc(j.mach.name)} <span class="badge ok">Premium</span></h3>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
      <button id="exIdeal"><svg class="ic" aria-hidden="true"><use href="#i-phone"/></svg>Salvar no celular — formato ideal (${esc(j.fname)}.gcode)</button>
      ${j.mach.bambu ? '<button id="exBambu">Abrir no Bambu Studio (3MF orientado)</button>' : ''}
      ${jobs.filter(x => x.ok).length > 1 ? '<button class="ghost" id="exAll"><svg class="ic" aria-hidden="true"><use href="#i-down"/></svg>Todos os resultados (.zip)</button>' : ''}
      <button class="ghost" id="exShare">Compartilhar…</button>
      ${X.canSavePicker() ? '<button class="ghost" id="exPick">Salvar em pasta / cartão SD…</button>' : ''}</div>
    ${j.mach.bambu ? '<div class="res sus" style="margin:10px 0 0"><b>Bambu Lab:</b> o G-code do PrintOS é simples (sem calibração de fluxo, limpeza de bico, nivelamento nem AMS). Para imprimir com tudo isso, baixe o <b>3MF orientado</b> e abra no Bambu Studio, que fatia com o perfil oficial. O .gcode pode ser copiado no cartão SD, mas confira se o seu firmware o aceita.</div>' : ''}
    <div class="note">Formato ideal: G-code (.gcode) com nome curto, sem acentos nem espaços${['ender3', 'ender5', 'cr10', 'i3mega'].includes(j.mach.id) ? ' (8 caracteres, porque o firmware dessa máquina é antigo)' : ''}. No celular o arquivo vai para a pasta <b>Downloads</b>; de lá, copie para o cartão SD ou abra no app da sua impressora.</div>
    <details class="adv"><summary>Outros formatos</summary><div class="fmts">${X.FORMATS.filter(f => f.id !== 'gcode').map(f => `<button data-fmt="${f.id}">${f.label}<small>${f.note}</small></button>`).join('')}</div></details>
    <details class="adv"><summary>Enviar direto para a impressora (rede local)</summary>
      <div class="note">Funciona com OctoPrint ou Moonraker (Klipper). Atenção: o navegador bloqueia um site https de falar com impressora em http. Se falhar, use "Salvar" ou "Compartilhar".</div>
      <div class="row4"><div><label>Sistema</label><select id="sdType"><option value="octo">OctoPrint</option><option value="moon">Moonraker / Klipper</option></select></div>
      <div><label>Endereço da impressora</label><input id="sdUrl" placeholder="http://192.168.0.50"></div>
      <div><label>Chave de API (OctoPrint)</label><input id="sdKey" type="password"></div></div>
      <label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" id="sdPrint" style="width:auto"> Iniciar a impressão ao enviar</label>
      <div style="margin-top:10px"><button id="sdGo">Enviar G-code</button> <span class="note" id="sdMsg"></span></div></details>
    <div class="note" id="exResta"></div><div class="note" id="exMsg" aria-live="polite"></div>`;
  pintaGcode(); $('sdType').value = cfg.type || 'octo'; $('sdUrl').value = cfg.url || ''; $('sdKey').value = cfg.key || '';
  const msg = t => { $('exMsg').textContent = t; };
  if ($('exBambu')) $('exBambu').onclick = async () => { try { const f = await X.buildFile('3mf', ctx); X.download(f.blob, f.filename); msg('Baixado: ' + f.filename + '. Abra no Bambu Studio.'); window.__exported = (window.__exported || []).concat([f.filename + ':' + f.blob.size]); } catch (e) { msg('Erro: ' + e.message); } };
  $('exIdeal').onclick = () => quickSave(cur).catch(e => msg('Erro: ' + e.message));
  if ($('exAll')) $('exAll').onclick = async () => { try { const js = jobs.filter(x => x.ok); const f = await X.buildAll(js.map(x => ({folder: x.mach.id, name: x.fname, gcode: x.g8, summary: ctxOf(x).summary}))); if (!podeGcode(js)) return; X.download(f.blob, f.filename); salvouGcode(js); msg('Baixado: ' + f.filename); } catch (e) { msg('Erro: ' + e.message); } };
  box.querySelectorAll('[data-fmt]').forEach(b => b.onclick = async () => { try { const g = !/^(stl|3mf)$/.test(b.dataset.fmt); const f = await X.buildFile(b.dataset.fmt, ctx); if (g && !podeGcode([j])) return; X.download(f.blob, f.filename); if (g) salvouGcode([j]); msg('Baixado: ' + f.filename); window.__exported = (window.__exported || []).concat([f.filename + ':' + f.blob.size]); } catch (e) { msg('Erro: ' + e.message); } });
  if ($('exPick')) $('exPick').onclick = async () => { try { if (!podeGcode([j])) return; const f = await X.buildFile('gcode', ctx); await X.saveAs(f.blob, f.filename); salvouGcode([j]); msg('Salvo: ' + f.filename); } catch (e) { if (e.name !== 'AbortError') msg('Erro: ' + e.message); } };
  $('exShare').onclick = async () => { try { if (!podeGcode([j])) return; const f = await X.buildFile('gcode', ctx); if (!X.canShare(f.blob)) { msg('Este navegador não compartilha arquivos. Use "Salvar no celular".'); return; } await X.share(f.blob, f.filename); salvouGcode([j]); } catch (e) { if (e.name !== 'AbortError') msg('Erro: ' + e.message); } };
  $('sdGo').onclick = async () => {
    const type = $('sdType').value, url = $('sdUrl').value.trim(), key = $('sdKey').value.trim();
    if (!/^https?:\/\//.test(url)) { $('sdMsg').textContent = 'Informe o endereço, ex.: http://192.168.0.50'; return; }
    if (!D.grava(D.SEND, {type, url, key})) toast('Endereço não salvo: falta espaço neste navegador.');
    if (!podeGcode([j])) return;
    try { $('sdMsg').textContent = 'Enviando...'; const f = await X.buildFile('gcode', ctx); const go = $('sdPrint').checked;
      if (type === 'octo') await X.sendOctoPrint(url, key, f.blob, f.filename, go); else await X.sendMoonraker(url, f.blob, f.filename, go);
      salvouGcode([j]); $('sdMsg').textContent = 'Enviado.';
    } catch (e) { $('sdMsg').textContent = 'Não foi possível enviar (' + e.message + '). Verifique o endereço/chave e lembre do bloqueio https → http; use Salvar ou Compartilhar.'; }
  };
}

/* =================== simulacao das trocas de cor =================== */
// O G-code salvo sai em uma cor: as trocas so entram no tempo, no peso e no preco se a pessoa marcar, ou se a maquina tem trocador automatico.
const contaTroca = m => cores.preco == null ? !!TROCADOR[m.mach] : cores.preco;
const somaTroca = m => { const k = contaTroca(m) ? m.tr.total : 0; return {grams: m.base.grams + k * cores.purga, minutes: m.base.minutes + k * cores.seg / 60}; };
const bola = h => `<i class="bola" style="background:${h}"></i>`;
let tocando = 0;
function telaTrocas(j) {
  const m = j.multi, t = m.tr, nc = m.pal.length, mt = TROCADOR[j.mach.id], tab = m.pal.map((h, i) => `<span class="fil">${bola(h)}${corNome(h)}: ${(m.base.grams * t.parte[i]).toFixed(1)} g</span>`).join('');
  $('trocas').innerHTML = `<h3 style="margin:14px 0 6px;font-size:15px">Troca de cores</h3>
    <div class="kv"><div><small>Trocas</small><b>${t.total}</b></div><div><small>Camadas com troca</small><b>${t.camadas} de ${viewer.layers}</b></div><div><small>Sobra estimada</small><b>${(t.total * cores.purga).toFixed(1)} g</b></div><div><small>Tempo só das trocas</small><b>${fm(t.total * cores.seg / 60)}</b></div></div>
    <div class="fils">${tab}</div>
    <canvas id="faixa" height="44" role="img" aria-label="Cores usadas em cada camada, da primeira à última"></canvas><div class="note" style="margin-top:4px">Cada coluna é uma camada, da base (esquerda) ao topo. Toque para ir até ela.</div>
    <div class="note">${t.total > 60 && !m.cortes ? 'Muitas trocas: deitar a peça ou juntar cores na mesma altura costuma diminuir bastante. ' : ''}${mt ? (nc > mt[1] ? `<b>São ${nc} cores e o ${mt[0]} leva ${mt[1]} por unidade.</b> ` : '') : `<b>Sem trocador automático conhecido, seriam ${t.total} pausas para trocar o filamento na mão.</b> `}É uma simulação: o G-code salvo aqui sai em uma cor só. Para imprimir colorido, ${m.cortes ? 'marque a troca na mesma altura' : 'fatie o 3MF original'} no programa da sua impressora.</div>
    <label style="display:flex;gap:8px;align-items:center;margin-top:8px;min-height:44px"><input type="checkbox" style="width:auto;flex:none" id="tPreco" ${contaTroca(m) ? 'checked' : ''}> Somar as trocas no tempo, no peso e no preço (+${(t.total * cores.purga).toFixed(1)} g, +${fm(t.total * cores.seg / 60)})</label>
    <details class="adv"><summary>Ajustar a estimativa das trocas</summary><div class="row4"><div><label>Sobra por troca (g)</label><input id="tPurga" type="number" min="0" step="0.1" value="${cores.purga}"></div><div><label>Tempo por troca (s)</label><input id="tSeg" type="number" min="0" step="5" value="${cores.seg}"></div></div><div class="note">Valores de partida. Muda com a máquina e com as cores (do escuro para o claro sobra mais). Entram no tempo, no peso e no orçamento quando a opção acima está marcada.</div></details>`;
  const refaz = () => { for (const x of jobs) if (x.multi) Object.assign(x, somaTroca(x.multi)); renderJobs(); telaTrocas(j); };
  $('tPreco').onchange = e => { cores.preco = e.target.checked; refaz(); };
  for (const [id, k] of [['tPurga', 'purga'], ['tSeg', 'seg']]) { const i = $(id); i.onchange = () => { cores[k] = Math.max(0, +i.value || 0); try { localStorage.setItem('printos_troca', JSON.stringify({purga: cores.purga, seg: cores.seg})); } catch (e) {} refaz(); }; }
  const cv = $('faixa'), nl = t.ordem.length, w = cv.width = Math.min(1600, Math.max(320, Math.round(cv.clientWidth * Math.min(2, devicePixelRatio || 1)))), h = cv.height, g = cv.getContext('2d');
  t.ordem.forEach((s, l) => s.forEach((c, i) => { g.fillStyle = m.pal[c]; g.fillRect(Math.floor(l * w / nl), i * h / s.length, Math.ceil(w / nl), Math.ceil(h / s.length)); }));
  cv.onclick = e => irCamada(1 + Math.floor(e.offsetX / cv.clientWidth * nl), j);
}
function irCamada(l, j) {
  if (!viewer) return; l = Math.max(1, Math.min(viewer.layers, l)); viewer.setLayer(l); $('lay').value = l;
  const m = j.multi, s = m && m.tr.ordem[l - 1];
  $('laylbl').innerHTML = `Camada ${l} / ${viewer.layers}` + (s && s.length ? '<br>' + s.map(c => bola(m.pal[c])).join(' → ') : '');
}
function tocar(j) {
  if (tocando) { cancelAnimationFrame(tocando); tocando = 0; $('play').textContent = '▶'; return; }
  const n = viewer.layers, v = viewer, dur = Math.min(20000, Math.max(6000, n * 60)), de = +$('lay').value >= n ? 0 : +$('lay').value, t0 = performance.now(); $('play').textContent = '⏸';
  const q = a => { if (viewer !== v || !$('play')) { tocando = 0; return; } const l = Math.min(n, Math.ceil(de + (a - t0) / dur * n)); irCamada(l || 1, j); if (l < n) tocando = requestAnimationFrame(q); else { tocando = 0; $('play').textContent = '▶'; } };
  tocando = requestAnimationFrame(q);
}

/* =================== visualizador + orcamento do resultado escolhido =================== */
function selectJob(i) {
  const j = jobs[i]; if (!j || !j.ok) return;
  cur = i; if (viewer) { viewer.dispose(); viewer = null; }
  renderJobs();
  let data = j.multi?.data || parseGcode(new TextDecoder().decode(j.g8));
  if (j.multi?.corTracos) data.cor = j.multi.corTracos;
  if (viewMode === 'cores' && !j.multi) viewMode = 'model'; else if (j.multi && !j.visto) { viewMode = 'cores'; j.visto = true; }
  $('detail').innerHTML = `<div class="res" id="exportBox"></div>
      <div class="res" style="padding:10px"><div id="cert" style="margin-bottom:8px"></div><canvas id="cv" style="width:100%;height:460px;border-radius:8px;background:#0b0e14;touch-action:none;display:block"></canvas>
      <div style="display:flex;gap:12px;align-items:center;margin-top:10px"><button type="button" class="sm" id="play" aria-label="Ver a impressão camada por camada">▶</button><small id="laylbl" style="color:var(--mut);min-width:110px"></small><input id="lay" type="range" min="1" value="1" style="flex:1;padding:0"></div>
      <div class="vbtns" id="modeBtns"><button data-mode="model">Peça final</button>${j.multi ? '<button class="ghost" data-mode="cores">Cores (G-code)</button>' : ''}<button class="ghost" data-mode="layers">Camadas (G-code)</button><span id="supTog" style="display:flex;align-items:center;gap:6px;font-size:13px;color:var(--mut);margin-left:6px"><input type="checkbox" id="showSup" checked style="width:auto"> suportes</span></div>
      <div class="vbtns"><button class="ghost" data-v="home">Vista 3D</button><button class="ghost" data-v="top">De cima</button><button class="ghost" data-v="side">De lado</button><button class="ghost" data-v="bed">Mesa inteira</button></div>
      <div class="swatches" id="swatches"></div><div id="trocas"></div>
      <div class="note" id="vinfo"></div>
      <div id="legendBox"><h3 style="margin:16px 0 0;font-size:15px">Legenda — o que cada cor significa</h3>
      <div class="note">Clique para mostrar ou esconder cada parte. A porcentagem é a parte do trajeto de extrusão de cada tipo.</div>
      <div class="legend" id="legend"></div></div></div>`;
  renderExport();
  const tris = X.stlToTriangles(j.stl); for (let i = 0; i < tris.length; i += 3) { tris[i] += j.mach.w / 2; tris[i + 1] += j.mach.d / 2; }
  if (j.totalMesas && j.multi?.col) data = corPorTraco(data, tris, j.multi.col, j.layer);
  viewer = createViewer($('cv'), data, {layerH: j.layer, bed: [j.mach.w, j.mach.d], parts: j.multi && j.multi.col ? porCor(tris, j.multi.col, j.multi.pal) : [{tris}], color: j.corUnica || viewColor, filamentos: j.multi && j.multi.pal.map(hexRgb), onInfo: m => { $('vinfo').textContent = m; }});
  if (viewer) {
    const sl = $('lay'); sl.max = viewer.layers; sl.value = viewer.layers; $('laylbl').textContent = 'Camada ' + viewer.layers + ' / ' + viewer.layers;
    sl.oninput = () => { if (tocando) tocar(j); irCamada(+sl.value, j); }; $('play').onclick = () => tocar(j); if (j.multi) telaTrocas(j);
    document.querySelectorAll('.vbtns [data-v]').forEach(bt => bt.onclick = () => viewer.setView(bt.dataset.v));
    const setMode = m => { viewer.setMode(m); viewMode = m; document.querySelectorAll('#modeBtns [data-mode]').forEach(b => b.classList.toggle('ghost', b.dataset.mode !== m)); $('legendBox').classList.toggle('hide', m !== 'layers'); $('supTog').classList.toggle('hide', m !== 'model'); $('swatches').classList.toggle('hide', m !== 'model' || !!(j.multi && j.multi.col)); };
    document.querySelectorAll('#modeBtns [data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
    $('showSup').onchange = () => [4, 5, 6].forEach(k => viewer.setCategory(k, $('showSup').checked));
    $('swatches').innerHTML = FILAMENT_COLORS.map(([nm, c]) => `<button class="sw" title="${nm}" data-c="${c.join(',')}" style="background:rgb(${c.map(v => Math.round(v * 255)).join(',')})"></button>`).join('');
    $('swatches').querySelectorAll('.sw').forEach(b => b.onclick = () => { j.corUnica = null; viewColor = b.dataset.c.split(',').map(Number); viewer.setColor(viewColor); });
    setMode(viewMode);
    showCert(data, tris, j);
    $('legend').innerHTML = LEGEND.map((c, k) => {
      const pct = viewer.stats[k]; if (pct < 0.05) return '';
      const hex = '#' + c.color.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
      return `<label class="chip" title="${esc(c.desc)}"><input type="checkbox" data-k="${k}" checked><i style="background:${hex}"></i><span><b>${c.label}</b><em>${pct.toFixed(0)}%</em><small>${c.desc}</small></span></label>`;
    }).join('');
    $('legend').querySelectorAll('input').forEach(cb => cb.onchange = () => viewer.setCategory(+cb.dataset.k, cb.checked));
  }
}

// certificacao do visual: dados (peca x G-code) + desenho de fato na tela
function showCert(data, tris, j) {
  const c = certify(data, tris, {layerH: j.layer, bed: [j.mach.w, j.mach.d]});
  const r = viewer.selfCheck(), drawn = !r.error && Object.values(r.cover).every(v => v > 0.002);
  c.checks.push({name: 'Imagem desenhada nas duas visões', ok: drawn, detail: drawn ? '' : 'o aparelho não desenhou a peça corretamente'});
  const bad = c.checks.filter(x => !x.ok);
  window.__cert = {ok: !bad.length, checks: c.checks, cover: r.cover};
  $('cert').innerHTML = bad.length
    ? `<b style="color:#f0b35a">⚠ Revise antes de imprimir</b><div class="note">${bad.map(x => `${x.name}: ${esc(x.detail)}`).join('<br>')}</div>`
    : `<span class="badge ok" style="margin-left:0" title="${c.checks.map(x => x.name).join(' · ')}">✓ Visual certificado · ${c.checks.length} verificações</span>`;
}

/* =================== tela de orcamento =================== */
let qSel = 0, qView = null;
const getQ = () => Object.assign({}, DEFAULT_QUOTE, precos);
const gravaQ = q => { precos = q; if (!D.grava(D.PRECOS, q)) toast('Preços não salvos: falta espaço neste navegador.'); };   // S.quote e a copia antiga: ninguem mais mexe nela
function closeQ() { if (qView) { qView.dispose(); qView = null; } }
const QF = [['kg', 'Filamento (R$/kg)'], ['kwh', 'Energia (R$/kWh)'], ['watts', 'Consumo médio (W)'], ['hora', 'Máquina (R$/hora)'], ['falha', 'Falhas/perdas (%)'], ['fixo', 'Extras por peça (R$): embalagem, argola...'], ['mao', 'Seu trabalho por peça (min): limpar, lixar'], ['horaTrab', 'Sua hora de trabalho (R$)'], ['taxa', 'Taxa do canal de venda (%)'], ['taxaFixa', 'Taxa fixa por peça vendida (R$)']];
const setQ = (k, v) => { const q = getQ(); q[k] = v; gravaQ(q); drawQuote(); };
const okJobs = () => [...jobs.filter(j => j.ok), ...manual];
function renderQuoteScreen() {
  const ok = okJobs();
  $('qEmpty').classList.toggle('hide', ok.length > 0); $('qBody').classList.toggle('hide', !ok.length);
  if (!ok.length) { curQuote = null; return; }
  if (qSel >= ok.length || qSel < 0) qSel = 0;
  if (!$('qInputs').children.length) {
    $('qInputs').innerHTML = QF.map(([k, l]) => `<div><label style="margin:8px 0 4px;font-size:13px">${l}</label><input data-q="${k}" type="number" step="any" min="0"${k === 'taxa' ? ' max="90"' : ''}></div>`).join('');
    fixLabels($('qInputs'));
    $('qInputs').querySelectorAll('[data-q]').forEach(inp => inp.oninput = () => {
      if (inp.dataset.q === 'taxa' && (+inp.value > 90 || +inp.value < 0)) inp.value = +inp.value > 90 ? 90 : 0;
      setQ(inp.dataset.q, +inp.value);
    });
    $('qMargins').innerHTML = [50, 100, 150, 200].map(v => `<button type="button" data-m="${v}">${v}%</button>`).join('');
    $('qMargins').querySelectorAll('[data-m]').forEach(b => b.onclick = () => setQ('margem', +b.dataset.m));
    $('qMargem').oninput = () => setQ('margem', +$('qMargem').value || 0);
    const qty = () => +getQ().qtd || (okJobs()[qSel] || {}).pieces || 1;
    $('qMinus').onclick = () => setQ('qtd', Math.max(1, qty() - 1));
    $('qPlus').onclick = () => setQ('qtd', qty() + 1);
    $('qQty').oninput = () => setQ('qtd', Math.max(0, Math.round(+$('qQty').value || 0)));
    $('qViewBox').ontoggle = () => drawQuoteView();
  }
  const Q = getQ();
  Q.taxa = Math.min(90, Math.max(0, +Q.taxa || 0));
  $('qInputs').querySelectorAll('[data-q]').forEach(inp => { if (document.activeElement !== inp) inp.value = Q[inp.dataset.q]; });
  drawQuote(); drawQuoteView();
}
function drawQuote() {
  $('qResumoMesas').innerHTML = resumoMesas();
  if (jobs[0]?.totalMesas) renderJobs();
  const ok = okJobs(), Q = getQ(), rows = ok.map(j => ({j, c: calcMesa(Q, j.minutes, j.grams, j.pieces || 1)}));
  const cheapest = rows.length > 1 ? Math.min(...rows.map(r => r.c.porPeca)) : -1;
  const manyPlates = new Set(ok.map(x => x.plate)).size > 1, manyMach = new Set(ok.map(x => x.mach.id)).size > 1;
  const title = j => manyPlates ? j.plateName + (manyMach ? ' · ' + mname(j.mach) : '') : mname(j.mach);
  $('qPickBox').classList.toggle('hide', rows.length < 2); $('qCmp').classList.toggle('hide', rows.length < 2);
  $('qPick').innerHTML = rows.map((r, i) => `<button type="button" class="${i === qSel ? 'on' : ''}" aria-pressed="${i === qSel}" data-i="${i}"><b>${esc(title(r.j))}</b><small>${brl(r.c.porPeca)}/peça${r.c.porPeca === cheapest ? ' · mais barata' : ''}</small></button>`).join('');
  $('qTable').innerHTML = `<tr><th>Mesa</th><th>Tempo</th><th>Custo/peça</th><th>Preço/peça</th></tr>` +
    rows.map((r, i) => `<tr class="qrow ${i === qSel ? 'cur' : ''}" data-i="${i}"><td><b>${esc(title(r.j))}</b></td><td>${fm(r.j.minutes)}</td><td>${brl(r.c.custoPeca)}</td><td><b>${brl(r.c.porPeca)}</b></td></tr>`).join('');
  document.querySelectorAll('#qPick [data-i], #qTable .qrow').forEach(el => el.onclick = () => { qSel = +el.dataset.i; drawQuote(); drawQuoteView(); });
  const {j, c} = rows[qSel];
  curQuote = {j, c};
  $('qTotal').textContent = brl(c.totalPedido);
  $('qPer').textContent = `${c.ordered} peça(s) × ${brl(c.porPeca)}`;
  $('qWarning').classList.toggle('hide', !c.abaixoDoCusto);
  $('qWarning').textContent = c.abaixoDoCusto ? `Atenção! O pedido dá prejuízo. O total${c.taxaPedido ? ' após descontar as taxas' : ''} não cobre o custo das mesas necessárias (${c.mesas}).` : '';
  $('qProfit').textContent = `Seu custo ${brl(c.custoPedido)} · reserva para falhas ${brl(c.reservaPedido)} · ${c.taxaPedido ? 'taxas ' + brl(c.taxaPedido) + ' · ' : ''}seu lucro ${brl(c.lucroPedido)} · ${fm(c.minutosPedido)} de impressão`;
  $('qSim').textContent = simNota(j); $('qSim').classList.toggle('hide', !!j.manual); $('qCobrar').textContent = 'Cobrar do cliente' + (j.manual ? '' : '*');
  if (document.activeElement !== $('qQty')) $('qQty').value = c.ordered;
  if (document.activeElement !== $('qMargem')) $('qMargem').value = Q.margem;
  $('qMargins').querySelectorAll('[data-m]').forEach(b => b.classList.toggle('ghost', +b.dataset.m !== +Q.margem));
  $('qMesas').textContent = `${c.mesas} mesa(s) de ${c.pieces} peça(s)${c.ordered % c.pieces ? ' · a última não fica cheia, mas o custo conta a impressão da mesa inteira' : ''}`;
  const line = (l, v, sum) => `<div class="qbreak${sum ? ' sum' : ''}"><span>${l}</span><span>${v}</span></div>`;
  $('qDetail').innerHTML = `<div class="note">Uma mesa: ${fm(j.minutes)} de impressão, ${j.grams.toFixed(1)} g de filamento, ${c.pieces} peça(s).</div>` +
    line('Filamento', brl(c.material)) + line('Energia', brl(c.energia)) + line('Máquina', brl(c.maquina)) + (c.fixo ? line('Extras', brl(c.fixo)) : '') + (c.mao ? line('Seu trabalho', brl(c.mao)) : '') +
    line('Custo da mesa', brl(c.custoMesa), true) + line('Reserva para falhas', brl(c.falhaVal)) + line('Lucro', brl(c.lucroMesa)) + (c.taxaVal ? line('Taxa do canal', brl(c.taxaVal)) : '') + line('Preço da mesa', brl(c.precoMesa), true);
  $('qzap').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(quoteTextMesa(j.base, j.minutes, j.grams, c)), '_blank', 'noopener');
  $('qcopy').onclick = async () => { const t = quoteTextMesa(j.base, j.minutes, j.grams, c); try { await navigator.clipboard.writeText(t); $('qmsg').textContent = 'Copiado. Cole no WhatsApp.'; toast('Texto copiado.'); } catch (e) { prompt('Copie o texto:', t); } };
  window.__quote = {rows: rows.map(r => ({pieces: r.j.pieces, custoMesa: r.c.custoMesa, precoMesa: r.c.precoMesa, porPeca: r.c.porPeca, mesas: r.c.mesas, total: r.c.totalPedido}))};
}
// a previa 3D so e criada quando o usuario abre a secao
function drawQuoteView() {
  closeQ(); const j = okJobs()[qSel]; $('qViewBox').classList.toggle('hide', !j || !!j.manual); if (!j || j.manual || !$('qViewBox').open) return;
  { const c = $('qCv'), n = c.cloneNode(false); c.replaceWith(n); }
  const tris = X.stlToTriangles(j.stl); for (let i = 0; i < tris.length; i += 3) { tris[i] += j.mach.w / 2; tris[i + 1] += j.mach.d / 2; }
  qView = createViewer($('qCv'), null, {bed: [j.mach.w, j.mach.d], parts: [{tris}], layerH: j.layer, startView: 'bed', color: viewColor, onInfo: () => {}});
  $('qViewInfo').textContent = `Mesa de ${j.mach.w}×${j.mach.d} mm com ${j.pieces} peça(s). Arraste para girar.`;
}

/* =================== fatiar (uma ou varias impressoras/pecas) =================== */
$('btnSlice').onclick = async () => {
  if (!temperaturasValidas()) return;
  S.nozzle = $('nt').valueAsNumber;
  S.bed = $('bt').valueAsNumber;
  const st = A.status();
  if (!st) { openAuth('up', () => $('btnSlice').click()); return; }
  if (st.left <= 0) { openPlans(`Você usou os ${st.limit} fatiamentos de hoje no plano ${st.plan.name}. ${st.plan.id === 'free' ? 'Assine o Pro (30 por dia) ou o Premium (100 por dia).' : 'O limite volta amanhã.'}`); return; }
  $('btnSlice').disabled = true; $('btnSlice').classList.add('loading');
  const R = $('result'); $('progBox').innerHTML = '<div class="res"><div id="prog">Preparando...</div><div class="progbar"><i id="pbar"></i></div></div>';
  ajustarCopias();
  const machs = getMachines(), mode = $('plate').value, plist = mode === 'together' ? ['together'] : mode === 'all' ? plates.map(p => p.n) : [plateNum()], cps = copiesN();
  const spec = [], split = dividir();
  const support = $('suptype').value, extras = st.plan.extras ? readExtras() : null;
  try {
    for (const n of plist) {
      const lista = n === 'together' ? plates.map(p => p.n) : [n];
      let tri = 0;
      for (const id of lista) tri += (await loadTris(id)).length / 9;
      const fora = foraDoPlano({mb: arquivoMB, tri, pecas: split ? 0 : lista.length * cps});
      if (fora) {
        $('progBox').textContent = '';
        openPlans(fora + ' ' + proximo(plano()));
        return;
      }
    }
    if (viewer) { viewer.dispose(); viewer = null; }
    if (split) {
      const grupos = await gruposAtuais();
      for (const m of machs) {
        const mesas = planoMesas(m, grupos, cps);
        mesas.forEach((itens, i) => {
          const fora = foraDoPlano({pecas: itens.length});
          if (fora) throw new Error(fora);
          spec.push({n: plist[0], m, itens: itens.slice(), numero: i+1, totalMesas: mesas.length});
        });
      }
    } else for (const n of plist) for (const m of machs) spec.push({n, m});
    const allowed = Math.min(spec.length, st.left);
    jobs = []; cur = -1;
    // Planos pagos fatiam varias mesas ao mesmo tempo; o limite real vem do aparelho (nucleos e memoria).
    const nucleos = Math.max(1, (navigator.hardwareConcurrency || 2) - 1), memCap = window.PrintOSLeve ? 1 : (navigator.deviceMemory || 8) <= 4 ? 2 : 6;
    const lanes = split ? 1 : Math.max(1, Math.min(st.plan.parallel || 1, nucleos, memCap, allowed)), pct = new Array(allowed).fill(0);
    let next = 0, done = 0;
    const paint = () => { const p = Math.round(pct.reduce((a, b) => a + b, 0) / allowed); $('prog').textContent = `Fatiando ${allowed > 1 ? done + ' de ' + allowed + ' prontas' + (lanes > 1 ? ' · ' + lanes + ' ao mesmo tempo' : '') + ' — ' : ''}${p}%`; $('pbar').style.width = p + '%'; };
    const run = async k => {
      const {n, m: mach, itens, numero, totalMesas} = spec[k], pl = plates.find(p => p.n === n);
      const pname = split ? 'Mesa ' + numero : n === 'together' ? 'todas juntas' : (pl ? pl.name : String(n)), slot = jobs[k];
      paint();
      const job = {mach, totalMesas, plate: numero || n, plateName: pname, support, ok: false, pieces: 1};
      Object.assign(slot, job);
      let slicer = null;
      try {
        const rot = plist.length === 1 && n !== 'together' ? selRot : null;
        const items = split ? materializar(itens) : await buildItems(n, rot, cps), L = layoutBed(items, mach);
        if (L.fit < L.total) throw new Error(`Só cabem ${L.fit} de ${L.total} peças na ${mach.name} (${mach.w}×${mach.d}×${mach.h} mm). Reduza as cópias ou use "Encher a mesa".`);
        const {buf, size} = toStl(concatTris(L.placed.map(p => p.tris)), null);
        const brim = L.total === 1 && n !== 'together' && contactArea(items[0].T, rot) < 100;
        const area = {
          x0: Math.min(...L.placed.map(p => p.x - p.w / 2)), x1: Math.max(...L.placed.map(p => p.x + p.w / 2)),
          y0: Math.min(...L.placed.map(p => p.y - p.d / 2)), y1: Math.max(...L.placed.map(p => p.y + p.d / 2)),
          topo: Math.max(...items.map(i => i.size[2]))
        };
        const ov = curaOverrides(S, rec, {area, support, brim, sup: readSup()}, mach, extras);
        slicer = new CuraWASM({definition: resolveDefinition('creality_ender3'), overrides: ov, transfer: false, verbose: false});
        slicer.on('progress', p => { pct[k] = p; paint(); });
        const t0 = performance.now();
        const {gcode, metadata} = await slicer.slice(buf, 'stl');
        A.consume(); renderAcct();
        // o cabecalho do Cura sai com tempo/filamento de marcador (;TIME:6666): corrige com os valores reais (a tela da impressora le isso)
        const txt = new TextDecoder().decode(new Uint8Array(gcode)).replace(/^;TIME:\d+/m, ';TIME:' + Math.round(metadata.printTime)).replace(/^;Filament used: [^\n]*/m, ';Filament used: ' + (metadata.material1Usage / 2.405 / 1000).toFixed(5) + 'm');
        const g8 = new TextEncoder().encode(txt); let data = parseGcode(txt), grams = pesoGramas(metadata.material1Usage, S.material), minutes = metadata.printTime / 60, multi = null;
        const q = coresDaMesa(L.placed), cortes = cortesOk();
        if (cores.on && q && q.pal.length > 1) {
          multi = unificarCores(pintada(q.pal), q.col);
          if (multi.pal.length > 1) {
            const T = X.stlToTriangles(buf); for (let i = 0; i < T.length; i += 3) { T[i] += mach.w / 2; T[i + 1] += mach.d / 2; }
            data = corPorTraco(data, T, multi.col, rec.layer);
          }
        }
        else if ((!q || q.pal.length <= 1) && cortes.length) {
          const {pal, col} = unificarCores([corBase(), ...cortes.map(c => c.cor)], cortes.map((_, i) => i + 1));
          if (pal.length > 1) data = corPorAltura(data, cortes.map((c, i) => ({z: c.z, cor: col[i]})));
          multi = {pal, cortes};
        }
        if (multi && multi.pal.length === 1) { slot.corUnica = hexRgb(multi.pal[0]); multi = null; }
        if (multi) { if (!split) multi.data = data; else if (multi.cortes) multi.corTracos = data.cor; multi.tr = trocas(data, multi.pal.length); multi.base = {grams, minutes}; multi.mach = mach.id; const s = somaTroca(multi); grams = s.grams; minutes = s.minutes; }
        const base = (model.name || 'modelo').replace(/\.(3mf|stl|zip)$/i, '').replace(/[^\w\-]+/g, '_') + (plist.length > 1 ? '_' + pname.replace(/[^\w\-]+/g, '_') : '') + (L.total > 1 ? '_x' + L.total : '');
        const byPlate = plist.length > 1 || model.kind === 'bundle';
        const fname = split ? nomeMesa(mach, base, numero) : idealName(mach, (byPlate && n !== 'together' ? (pl ? pl.name : 'p' + n) : (model.name || 'modelo').replace(/\.(3mf|stl|zip)$/i, '')) + (L.total > 1 ? '_x' + L.total : ''));
        const cabecalho = `PrintOS — resumo\nPeça: ${base}\nPeças na mesa: ${L.total}\nImpressora: ${mach.brand} ${mach.name} (${mach.w}x${mach.d}x${mach.h} mm)\nMaterial: ${S.material}  bico ${S.nozzle} C  mesa ${S.bed} C\nCamada ${rec.layer} mm, ${rec.walls} paredes, ${rec.infill}% preenchimento\nSuporte: ${support}\n`;
        Object.assign(slot, {ok: true, multi, pieces: L.total, minutes, grams, supportPct: data.supportPct, g8, stl: split ? null : buf, base, fname, cabecalho, layer: rec.layer, secs: ((performance.now() - t0) / 1000).toFixed(1), segments: data.n, layers: data.layers.length, noPlaceholder: !/[{]machine_|[{]material_/.test(txt),
          suspect: !multi && (minutes / grams) > 18 * (0.2 / rec.layer) * 1.3 * 1.6,
          config: {pieces: L.total, machine: mach.id, material: S.material, nozzleC: S.nozzle, bedC: S.bed, supportConfig: readSup(), profile: {layer: rec.layer, walls: rec.walls, infill: rec.infill, top: rec.top, bottom: rec.bottom, outer: rec.outer, inner: rec.inner, infillSpeed: rec.infillSpeed}, support, extras, engine: 'CuraEngine (WASM)'}});
        if (split) Object.defineProperty(slot, 'stl', {enumerable:true, get: gerarStlMesa(itens, mach)});
      } catch (e) { slot.error = e && e.message || String(e); window.__err = window.__err || String(e && e.stack || e); }
      finally { if (slicer && slicer.loaded) await slicer.destroy().catch(() => {}); }
      pct[k] = 100; done++; paint();
    };
    for (let k = 0; k < allowed; k++) jobs.push({mach: spec[k].m, plate: spec[k].n, plateName: '', ok: false, pieces: 1});
    const tAll = performance.now();
    await Promise.all(Array.from({length: lanes}, async () => { while (next < allowed) await run(next++); }));
    window.__batch = {lanes, jobs: allowed, ok: jobs.filter(j => j.ok).length, secs: +((performance.now() - tAll) / 1000).toFixed(1)};
    const skipped = spec.length - allowed;
    $('progBox').innerHTML = '';
    R.innerHTML = '<div class="card"><h2>Resultado</h2>' + (skipped > 0 ? `<div class="res sus" style="margin-top:0"><b>Limite do dia:</b> fatiei ${allowed} de ${spec.length}. O plano ${st.plan.name} permite ${st.limit} simulações por dia. <a href="#" id="upLink">Ver planos</a></div>` : '') + '<div id="jobsBox"></div><div id="detail"></div></div>';
    if (jobs.some(j => j.ok)) show(5);
    if ($('upLink')) $('upLink').onclick = e => { e.preventDefault(); openPlans(); };
    const first = jobs.findIndex(j => j.ok);
    renderJobs();
    if (first >= 0) selectJob(first);
    const j0 = jobs[first];
    if (j0) { window.__last = {minutes: j0.minutes, grams: j0.grams, supportPct: j0.supportPct, segments: j0.segments, layers: j0.layers, gcodeBytes: j0.g8.byteLength, machine: j0.mach.id, noPlaceholder: j0.noPlaceholder, jobs: jobs.length, okJobs: jobs.filter(j => j.ok).length}; document.title = 'PrintOS ✓'; }
    else { window.__err = window.__err || 'nenhum resultado'; }
  } catch (e) { $('progBox').innerHTML = '<div class="res err"><b>Não foi possível fatiar</b><br>' + esc(e && e.message || e) + '</div>'; window.__err = String(e && e.stack || e); }
  finally { $('btnSlice').disabled = false; $('btnSlice').classList.remove('loading'); }
};

renderAcct(); loadProfiles(); writeExtras(null); writeSup(null);
$('btnHelp').onclick = () => modal('mHelp', true);
$('btnBack4').onclick = () => show(rec ? 3 : 2);
$('btnGoPiece').onclick = () => go(3);
$('btnBack5').onclick = () => show(4);
$('btnToQuote').onclick = () => show(6);
$('btnBack6').onclick = () => show(5);
$('btnNew').onclick = () => { resetResult(); jobs = []; cur = -1; show(4); toast('Pronto para uma nova simulação.'); };
$('btnRestore').onclick = () => { if (!rec) return; fillFields(); writeExtras(null); writeSup(null); $('suptype').value = ans.support || 'tree'; syncSup(); $('profSel').value = ''; toast('Valores recomendados restaurados.'); };
$('btnClearFile').onclick = () => {
  resetMesas(); model = null; plates = []; trisCache = new Map(); CAND = []; selRot = null; jobs = []; cur = -1; closeBed(); resetResult();
  $('fname').textContent = ''; $('orig').textContent = ''; $('analysis').innerHTML = ''; $('actions').classList.add('hide'); $('plateRow').classList.add('hide'); $('btnClearFile').classList.add('hide'); toast('Arquivo removido.');
};
fixLabels(); initOpts();
const redesenha = initExtras({
  show, toast, modal,
  // 5 vistas da mesa (so as pecas, sem suportes); G-code importado ou valores digitados nao tem modelo 3D
  snapshots: (j, front = 0) => {
    const stl = j.stl;
    if (!stl) return [];
    const cv = document.createElement('canvas'); const k = Math.min(window.devicePixelRatio || 1, 2);   // mesma resolução (800x600) em qualquer tela
    cv.style.cssText = `position:fixed;left:-2000px;top:0;width:${800 / k}px;height:${600 / k}px`; document.body.appendChild(cv);
    const tris = X.stlToTriangles(stl); for (let i = 0; i < tris.length; i += 3) { tris[i] += j.mach.w / 2; tris[i + 1] += j.mach.d / 2; }
    const v = createViewer(cv, null, {bed: [j.mach.w, j.mach.d], parts: [{tris}], layerH: j.layer, color: viewColor, onInfo: () => {}});
    const half = Math.PI / 2;
    const base = -front * half;   // gira todas as vistas conforme o lado escolhido como frente
    const imgs = v ? v.snapshot([['Perspectiva', base + .6, .75, 1.22], ['Frontal', base, .35], ['Lateral direita', base - half, .35], ['Lateral esquerda', base + half, .35], ['Traseira', base + Math.PI, .35], ['Superior', base, half]]) : [];
    if (v) v.dispose(); cv.remove();
    return imgs;
  },
  goStep: go,
  openFile: () => { if (rec && S.machines.length) { show(4); $('file').click(); } else { show(S.done ? 2 : 1); toast('Escolha a impressora e o perfil; depois envie o arquivo.'); } },
  current: () => curQuote,
  addManual: j => { manual.push({...j, ok: true, manual: true, layer: 0.2, plate: 'm' + manual.length, plateName: j.base, mach: {id: 'manual', custom: true, name: j.base, w: 220, d: 220}}); qSel = okJobs().length - 1; const q = getQ(); q.qtd = 0; gravaQ(q); show(6); },
  quoteParam: (k, v) => { setQ(k, v); const i = document.querySelector('[data-q=' + k + ']'); if (i) i.value = k === 'taxa' ? Math.min(90, Math.max(0, v)) : v; }
});
show(S.done ? 2 : 1);
if (location.hash === '#login' && !A.status()) openAuth('in');
if (location.hash === '#planos') openPlans();
if (location.hash === '#receber') {
  const req = indexedDB.open('printos', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('pend');
  req.onsuccess = () => { const st = req.result.transaction('pend', 'readwrite').objectStore('pend'), g = st.get('file'); g.onsuccess = () => { if (!g.result) return; pendingFile = g.result; st.delete('file'); toast('Arquivo recebido. Escolha a impressora e o perfil.'); if (rec) show(4); }; };
}
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
window.__app = {S, show, A, X, JSZip, get jobs() { return jobs; }, get state() { return {rec, model, plates}; }, setAns(a) { ans = a; }, renderAcct, readExtras};
