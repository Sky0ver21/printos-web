// Contas e planos SIMULADOS. Tudo fica no navegador (localStorage): serve para demonstrar o produto.
// Nao e seguranca real: quem abrir o console consegue mexer. Conta/cobranca de verdade exigem um servidor (fase futura).
// video, montagem: mesmos números de online/planos.js do Cinema.
// gcode: arquivos de impressao salvos em 7 dias corridos. Pedido do dono: Pro 2,5x e Premium 15x o Gratis. Mude so GCODE_GRATIS para mexer nos tres.
const GCODE_GRATIS = 2, GCODE = {free: GCODE_GRATIS, pro: GCODE_GRATIS * 2.5, premium: GCODE_GRATIS * 15}, SEMANA = 7 * 864e5;
export const PLANS = {
  free: {id: 'free', gcode: GCODE.free, name: 'Grátis', price: 0, tag: 'Para peças pequenas', sims: 5, parallel: 1, maxMB: 50, maxTri: 1000000, maxPecas: 10, export: false, extras: false, perks: ['5 fatiamentos por dia', 'Peças pequenas: arquivos de até 50 MB e até 10 peças na mesa', '1 vídeo por semana, de até 30 segundos', '1 montagem por semana, de até 10 peças', `Salva ${GCODE.free} arquivos de impressão (G-code) por semana`, 'Todas as impressoras, troca de cores e orçamento']},
  pro: {id: 'pro', gcode: GCODE.pro, name: 'Pro', price: 19.9, tag: 'Para quem imprime toda semana', sims: 30, parallel: 3, maxMB: 300, maxTri: Infinity, maxPecas: 60, export: false, extras: false, perks: ['30 fatiamentos por dia', `Salva ${GCODE.pro} arquivos de impressão (G-code) por semana`, 'Arquivos de até 300 MB e até 60 peças na mesa', '10 vídeos por mês, de até 60 segundos', 'Animações Clicker (o botão da peça afunda) e Ganha vida (bichos articulados)', '30 montagens por mês, de até 30 peças', 'Lotes de mesas mais rápidos, conforme o aparelho']},
  premium: {id: 'premium', gcode: GCODE.premium, name: 'Premium', price: 39.9, tag: 'Para quem vende', sims: 100, parallel: 6, maxMB: Infinity, maxTri: Infinity, maxPecas: Infinity, export: true, extras: true, perks: ['100 fatiamentos por dia', `Salva ${GCODE.premium} arquivos de impressão (G-code) por semana`, 'Arquivos sem limite de tamanho no plano. Quanto mais pesado, mais demora, e o aparelho precisa aguentar', '30 vídeos por mês, com as animações do Pro e mais 4 exclusivas: Levitar, Gelatina, Torção e Batida', 'Montagens sem limite por mês, de até 80 peças', 'Outros formatos (STL, 3MF e ZIP) e envio direto para a impressora', 'Configurações extras de impressão']}
};
const K_USERS = 'printos_users', K_SESSION = 'printos_session';
const load = () => { try { return JSON.parse(localStorage.getItem(K_USERS) || '{}'); } catch (e) { return {}; } };
const save = u => localStorage.setItem(K_USERS, JSON.stringify(u));
export const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

async function hash(pw, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const b = await crypto.subtle.deriveBits({name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 60000, hash: 'SHA-256'}, k, 256);
  return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
}
const norm = e => String(e || '').trim().toLowerCase();

export async function signup(name, email, pw) {
  email = norm(email); name = String(name || '').trim();
  if (name.length < 2) throw new Error('Informe seu nome.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('E-mail inválido.');
  if (String(pw).length < 6) throw new Error('A senha precisa ter pelo menos 6 caracteres.');
  const u = load(); if (u[email]) throw new Error('Esse e-mail já está cadastrado. Use "Entrar".');
  const salt = crypto.getRandomValues(new Uint32Array(4)).join('-');
  u[email] = {name, email, salt, hash: await hash(pw, salt), plan: 'free', created: Date.now(), usage: {date: today(), n: 0}, profiles: [], total: 0};
  save(u); localStorage.setItem(K_SESSION, email); return u[email];
}
export async function login(email, pw) {
  email = norm(email); const u = load()[email];
  if (!u || u.hash !== await hash(pw, u.salt)) throw new Error('E-mail ou senha incorretos.');
  localStorage.setItem(K_SESSION, email); return u;
}
export const logout = () => localStorage.removeItem(K_SESSION);
export function current() { const e = localStorage.getItem(K_SESSION); const u = e && load()[e]; return u || null; }
// Quem esta usando: o e-mail da conta aberta, ou '' sem conta. E a chave que separa os dados de cada um (dados.js).
export const conta = () => { try { return current() ? localStorage.getItem(K_SESSION) : ''; } catch (e) { return ''; } };
function update(fn) { const e = localStorage.getItem(K_SESSION); const all = load(); if (!e || !all[e]) return null; fn(all[e]); save(all); return all[e]; }

// Relogio que nao anda para tras: guarda o maior horario ja visto (v) e o ultimo lido no aparelho (u). Voltar a data nao libera vagas.
// Quem corrigiu um relogio adiantado nao fica preso ate aquela data: a contagem segue com o tempo que passar a partir dai (no maximo 3 dias entre uma visita e outra).
// Quem estava muito adiantado (mais de uma semana) e corrigiu uma vez conta a semana inteira mesmo sem abrir o PrintOS nesse meio tempo: cliente nao espera a mais.
// Cada nova volta de data (q) corta esse maximo pela metade: 3 + 1,5 + 0,75... nunca soma uma semana, entao ficar indo e voltando nao compensa.
const K_RELOGIO = 'printos_relogio', SALTO = 3 * 864e5;
function agora(marcas = []) {
  const t = Date.now(); let r = null; try { r = JSON.parse(localStorage.getItem(K_RELOGIO)); } catch (e) {}
  const novo = !r || !Number.isFinite(r.v) || !Number.isFinite(r.u); if (novo) r = {v: t, u: t, q: 0};
  const maior = Math.max(r.v, ...marcas.filter(Number.isFinite)), q = t >= maior ? 0 : (r.q || 0) + (r.u - t > 36e5 ? 1 : 0);
  const teto = maior - r.u > SEMANA && maior - t > 864e5 && q <= 1 ? SEMANA : SALTO / 2 ** Math.max(0, q - 1);
  const v = t >= maior ? t : maior + Math.min(teto, Math.max(0, t - r.u));
  if (novo || Math.abs(t - r.u) > 6e4) try { localStorage.setItem(K_RELOGIO, JSON.stringify({v, u: t, q})); } catch (e) {}
  return v;
}

export function status() {
  const u = current(); if (!u) return null;
  const plan = PLANS[u.plan] || PLANS.free;
  const used = u.usage && u.usage.date === today() ? u.usage.n : 0;
  const hora = agora(u.gcodes), salvos = (u.gcodes || []).filter(t => t > hora - SEMANA).sort((a, b) => a - b);
  return {user: u, plan, used, left: Math.max(0, plan.sims - used), limit: plan.sims, gcodeLeft: Math.max(0, plan.gcode - salvos.length), gcodeVolta: salvos.length ? salvos[Math.max(0, salvos.length - plan.gcode)] + SEMANA - hora + Date.now() : 0};
}
// Registra n arquivos de impressao salvos. So chame depois que o arquivo saiu.
export const contaGcode = (n = 1) => update(u => { const hora = agora(u.gcodes); u.gcodes = (u.gcodes || []).filter(t => t > hora - SEMANA).concat(Array(n).fill(hora)); });
// Registra 1 simulacao. Retorna false se o limite diario acabou.
export function consume() {
  const s = status(); if (!s || s.left <= 0) return false;
  update(u => { u.usage = {date: today(), n: s.used + 1}; u.total = (u.total || 0) + 1; });
  return true;
}
export const setPlan = id => update(u => { u.plan = id; });      // checkout simulado
export const resetToday = () => update(u => { u.usage = {date: today(), n: 0}; });  // so para testar o produto
export const getProfiles = () => (current() || {}).profiles || [];
export const setProfiles = list => update(u => { u.profiles = list; });
