// Dados de negocio separados por conta: cada chave vira "chave@email" (sem conta: "chave@"). Preferencia do aparelho nao passa por aqui.
// O que foi gravado antes da separacao (chave sem "@") NUNCA e alterado nem apagado: so anotamos, uma vez, de quem ele e (K_DONO).
// Esse dono le a copia antiga ate gravar a primeira vez na chave dele. Como nada e copiado, nao ha migracao pela metade nem falta de espaco.
import {conta} from './account.js';

export const HIST = 'printos_hist', STOCK = 'printos_stock', BRAND = 'printos_brand', SEND = 'printos_send', PRECOS = 'printos_precos';
const LISTAS = [HIST, STOCK], UNICOS = [BRAND, SEND, PRECOS], K_DONO = 'printos_dono', K_LEVA = 'printos_levando';   // K_DONO menor que 'printos_session': cabe no espaco que sair da conta libera
const pega = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const abre = t => { try { return JSON.parse(t); } catch (e) { return null; } };
const antigo = k => k === PRECOS ? (abre(pega('printos')) || {}).quote ?? null : abre(pega(k));   // os precos ficavam dentro de "printos"

let reserva = null;   // aparelho sem espaco ate para a anotacao: vale enquanto a pagina estiver aberta
function donoDoAntigo() {
  const d = pega(K_DONO); if (d !== null) return d;
  if (reserva === null && ![...LISTAS, ...UNICOS].some(k => antigo(k) !== null)) return null;
  reserva ??= eu; try { localStorage.setItem(K_DONO, reserva); } catch (e) {}
  return reserva;
}
function leDe(quem, k) { const t = pega(k + '@' + quem); return t !== null ? abre(t) : donoDoAntigo() === quem ? antigo(k) : null; }
function gravaDe(quem, k, v) { try { localStorage.setItem(k + '@' + quem, JSON.stringify(v)); return true; } catch (e) { return false; } }

// A conta desta pagina. Fica fixa ate a tela trocar (assume): se sairem ou entrarem em outra aba, esta nao grava os dados de um na conta do outro.
let eu = conta();
export const dono = () => eu;
export const assume = () => { eu = conta(); };
// Ao abrir e logo depois de sair. Termina tambem a passagem que tenha parado no meio, para a mesma conta que a comecou.
export function migrar() { donoDoAntigo(); const q = pega(K_LEVA); if (q) passa(q); }
export const le = (k, padrao) => leDe(eu, k) ?? padrao;
export const grava = (k, v) => gravaDe(eu, k, v);

const lista = (quem, k) => { const l = leDe(quem, k); return Array.isArray(l) ? l : []; };
// Ha algo feito sem conta que a conta atual ainda nao tem?
export function temSemConta() {
  if (!eu) return false;
  return LISTAS.some(k => lista('', k).length) || UNICOS.some(k => leDe('', k) && !leDe(eu, k));
}
// Passa para a conta atual o que foi feito sem conta. Grava no destino antes de esvaziar a origem, e nao repete itens: pode ser interrompido e refeito.
export const trazerSemConta = () => !!eu && passa(eu);
function passa(eu) {
  let ok = true; try { localStorage.setItem(K_LEVA, eu); } catch (e) {}
  for (const k of LISTAS) {
    const de = lista('', k); if (!de.length) continue;
    const meus = lista(eu, k), tem = new Set(meus.map(x => x?.id).filter(Boolean));
    ok = gravaDe(eu, k, [...de.filter(x => !tem.has(x?.id)), ...meus]) && gravaDe('', k, null) && ok;
  }
  for (const k of UNICOS) { const v = leDe('', k), meu = leDe(eu, k); if (v && (!meu || JSON.stringify(meu) === JSON.stringify(v))) ok = gravaDe(eu, k, v) && gravaDe('', k, null) && ok; }   // igual = ja tinha passado
  try { localStorage.removeItem(K_LEVA); } catch (e) {}
  return ok;
}
