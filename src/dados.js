// Dados de negocio separados por conta: cada chave vira "chave@email" (sem conta: "chave@"). Preferencia do aparelho nao passa por aqui.
// O que foi gravado antes da separacao (chave sem "@") NUNCA e alterado nem apagado: so anotamos, uma vez, de quem ele e (K_DONO).
// Esse dono le a copia antiga ate gravar a primeira vez na chave dele. Como nada e copiado, nao ha migracao pela metade nem falta de espaco.
import {conta} from './account.js';

export const HIST = 'printos_hist', STOCK = 'printos_stock', BRAND = 'printos_brand', SEND = 'printos_send', PRECOS = 'printos_precos';
const LISTAS = [HIST, STOCK], UNICOS = [BRAND, SEND, PRECOS], K_DONO = 'printos_dono', K_LEVA = 'printos_levando';   // K_DONO menor que 'printos_session': cabe no espaco que sair da conta libera
// Pedidos: a tela fica no Cinema (web/pedidos-dados.js, MESMAS chaves e regras: mude os dois juntos), que pode estar em outra versao.
// A lista antiga (sem "@") segue recebendo pedidos de versao antiga; K_DONOS diz de quem e cada pedido dela (0 = ja esta na chave da conta).
const PEDIDOS = 'printos_pedidos', K_DONOS = 'printos_pedidos_donos', K_TELA = 'printos_pedidos_v';   // K_TELA: a tela Pedidos deste navegador ja separa por conta
const pega = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const abre = t => { try { return JSON.parse(t); } catch (e) { return null; } };
const antigo = k => k === PRECOS ? (abre(pega('printos')) || {}).quote ?? null : abre(pega(k));   // os precos ficavam dentro de "printos"

let reserva = null;   // aparelho sem espaco ate para a anotacao: vale enquanto a pagina estiver aberta
function donoDoAntigo() {
  const d = pega(K_DONO); if (d !== null) return d;
  if (reserva === null && ![...LISTAS, ...UNICOS, PEDIDOS].some(k => antigo(k) !== null)) return null;
  reserva ??= eu; try { localStorage.setItem(K_DONO, reserva); } catch (e) {}
  return reserva;
}
function leDe(quem, k) { const t = pega(k + '@' + quem); return t !== null ? abre(t) : donoDoAntigo() === quem ? antigo(k) : null; }
function poe(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
const gravaDe = (quem, k, v) => poe(k + '@' + quem, v);

// A conta desta pagina. Fica fixa ate a tela trocar (assume): se sairem ou entrarem em outra aba, esta nao grava os dados de um na conta do outro.
let eu = conta();
export const dono = () => eu;
export const assume = () => { eu = conta(); };
// Ao abrir e logo depois de sair. Termina tambem a passagem que tenha parado no meio, para a mesma conta que a comecou.
export function migrar() { donoDoAntigo(); antigos(); const q = pega(K_LEVA); if (q) passa(q); }
export const le = (k, padrao) => leDe(eu, k) ?? padrao;
export const grava = (k, v) => gravaDe(eu, k, v);

const lista = (quem, k) => { const l = leDe(quem, k); return Array.isArray(l) ? l : []; };
const idDe = x => typeof x?.id === 'number' ? String(x.id) : typeof x?.id === 'string' ? x.id.trim().slice(0, 128) : '';
// Lista antiga de pedidos e o dono de cada um. Na primeira vez vao todos para o dono dos dados antigos; o que aparecer depois, para quem esta na conta.
function antigos() {
  const l = abre(pega(PEDIDOS)), itens = Array.isArray(l) ? l : [], r = abre(pega(K_DONOS)), donos = r || {}; let mudou = !r;
  for (const x of itens) { const id = idDe(x); if (id && !Object.hasOwn(donos, id)) { donos[id] = r ? eu : donoDoAntigo(); mudou = true; } }
  if (mudou) poe(K_DONOS, donos);
  return {itens, donos};
}
const proprios = quem => { const l = abre(pega(PEDIDOS + '@' + quem)); return Array.isArray(l) ? l : []; };
function pedidos(quem) { const meus = proprios(quem), tem = new Set(meus.map(idDe)), {itens, donos} = antigos(); return [...meus, ...itens.filter(x => donos[idDe(x)] === quem && !tem.has(idDe(x)))]; }
// Devolve '' se guardou, ou o motivo: 'conserto', 'limite', 'espaco'.
export function novoPedido(p) {
  const nova = pega(K_TELA) !== null, bruto = pega(nova ? PEDIDOS + '@' + eu : PEDIDOS);
  if (bruto !== null && !Array.isArray(abre(bruto))) return 'conserto';
  const l = pedidos(eu), {itens, donos} = antigos();
  if (l.length >= 500 || !nova && itens.length >= 500) return 'limite';
  if (!nova) { donos[p.id] = eu; return poe(K_DONOS, donos) && poe(PEDIDOS, [...itens, p]) ? '' : 'espaco'; }   // a tela ainda e a antiga: so enxerga a lista antiga
  if (!gravaDe(eu, PEDIDOS, [...l, p])) return 'espaco';
  for (const id in donos) if (donos[id] === eu) donos[id] = 0;
  poe(K_DONOS, donos); return '';
}
// Ha algo feito sem conta que a conta atual ainda nao tem?
export function temSemConta() {
  if (!eu) return false;
  return LISTAS.some(k => lista('', k).length) || pedidos('').length > 0 || UNICOS.some(k => leDe('', k) && !leDe(eu, k));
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
  // pedido da lista antiga so troca de dono: a tela antiga pode ainda estar mudando a etapa dele la
  const {donos} = antigos(), meu = Object.keys(donos).filter(id => donos[id] === '');
  if (meu.length) { for (const id of meu) donos[id] = eu; ok = poe(K_DONOS, donos) && ok; }
  const de = proprios(''); if (de.length) { const meus = proprios(eu), tem = new Set(meus.map(x => x?.id)); ok = gravaDe(eu, PEDIDOS, [...de.filter(x => !tem.has(x?.id)), ...meus]) && gravaDe('', PEDIDOS, []) && ok; }
  for (const k of UNICOS) { const v = leDe('', k), meu = leDe(eu, k); if (v && (!meu || JSON.stringify(meu) === JSON.stringify(v))) ok = gravaDe(eu, k, v) && gravaDe('', k, null) && ok; }   // igual = ja tinha passado
  try { localStorage.removeItem(K_LEVA); } catch (e) {}
  return ok;
}
