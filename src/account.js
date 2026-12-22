// Contas e planos SIMULADOS. Tudo fica no navegador (localStorage): serve para demonstrar o produto.
// Nao e seguranca real: quem abrir o console consegue mexer. Conta/cobranca de verdade exigem um servidor (fase futura).
export const PLANS = {
  free: {id: 'free', name: 'Grátis', price: 0, sims: 5, parallel: 1, export: false, extras: false, perks: ['5 simulações por dia', 'Todas as impressoras e perfis', 'Visualizador, análise de suporte e orçamento']},
  pro: {id: 'pro', name: 'Pro', price: 15, sims: 20, parallel: 3, export: false, extras: false, perks: ['20 simulações por dia', 'Lotes de mesas até 2,5x mais rápidos (conforme o aparelho)', 'Tudo do plano Grátis']},
  premium: {id: 'premium', name: 'Premium', price: 25.9, sims: 20, parallel: 6, export: true, extras: true, perks: ['20 simulações por dia', 'Lotes de mesas até 4x mais rápidos (conforme o aparelho)', 'Salvar/exportar arquivos (G-code, STL, 3MF, pacote ZIP)', 'Enviar para a impressora (compartilhar, salvar no cartão, OctoPrint, Moonraker)', 'Configurações extras de fatiamento', 'Tudo do plano Pro']}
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
function update(fn) { const e = localStorage.getItem(K_SESSION); const all = load(); if (!e || !all[e]) return null; fn(all[e]); save(all); return all[e]; }

export function status() {
  const u = current(); if (!u) return null;
  const plan = PLANS[u.plan] || PLANS.free;
  const used = u.usage && u.usage.date === today() ? u.usage.n : 0;
  return {user: u, plan, used, left: Math.max(0, plan.sims - used), limit: plan.sims};
}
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
