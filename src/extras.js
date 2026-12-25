// Menu principal, historico de orcamentos, estoque de filamento, PDF do cliente, importacao de G-code e instalacao.
// Tudo fica no proprio navegador (localStorage), separado por conta (dados.js).
import {quotePdf} from './pdf.js';
import {quoteTextMesa, brl} from './quote.js';
import {parseSliced} from './gimport.js';
import {le as read, grava, dono, HIST as K_HIST, STOCK as K_STOCK, BRAND as K_BRAND} from './dados.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => new Date().toLocaleDateString('pt-BR');

// ctx: {show, goStep, openFile, toast, modal, current(), addManual(job), quoteParam(k, v)}
export function initExtras(ctx) {
  const {toast, modal} = ctx;
  const write = (k, v) => grava(k, v) || (toast('Não foi possível salvar: falta espaço neste navegador.'), false);

  /* ---------- menu ---------- */
  const menu = $('menu'), open = on => {
    menu.classList.toggle('hide', !on); $('btnMenu').setAttribute('aria-expanded', on); document.body.classList.toggle('lock', on);
    (on ? $('menuClose') : $('btnMenu')).focus();
  };
  $('btnMenu').onclick = () => open(true); $('menuClose').onclick = () => open(false);
  menu.onclick = e => { if (e.target === menu) open(false); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.classList.contains('hide')) open(false); });
  const CINEMA = location.pathname.startsWith('/printos/') ? '/' : '../printos-cinema/';   // no app do computador o Cinema fica na raiz
  const actions = {
    printer: () => ctx.show(1), file: () => ctx.openFile(), settings: () => ctx.goStep(2), calc: () => ctx.show(6),
    result: () => ctx.show(5), hist: () => { drawHist(); modal('mHist', true); }, stock: () => { drawStock(); modal('mStock', true); },
    help: () => modal('mHelp', true), montar: () => { location.href = CINEMA + 'montagem.html'; }, filmar: () => { location.href = CINEMA; }
  };
  menu.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { open(false); actions[b.dataset.go](); });

  /* ---------- historico ---------- */
  const semConta = () => dono() ? '' : ' Para ver o que está em uma conta, entre nela.';
  const save = (extra = {}) => {
    const q = ctx.current(); if (!q) return null;
    const {j, c} = q, list = read(K_HIST, []);
    const item = {id: uid(), date: today(), name: j.base, client: '', qty: c.ordered, unit: c.porPeca, total: c.totalPedido, profit: c.lucroPedido, grams: c.gramasPedido, text: quoteTextMesa(j.base, j.minutes, j.grams, c), used: false, ...extra};
    list.unshift(item);
    if (!write(K_HIST, list.slice(0, Math.max(100, list.length - 1)))) return null;   // historico juntado de duas origens pode passar de 100: nao corta de uma vez
    return item;
  };
  function drawHist() {
    const list = read(K_HIST, []), spools = read(K_STOCK, []);
    $('histList').innerHTML = list.length ? list.map(h => `<div class="item" data-id="${h.id}">
      <div class="item-h"><b>${esc(h.name)}</b><b>${brl(h.total)}</b></div>
      <div class="note">${esc(h.date)}${h.client ? ' · ' + esc(h.client) : ''} · ${h.qty} peça(s) × ${brl(h.unit)} · lucro ${brl(h.profit)}</div>
      <div class="item-b"><button class="ghost sm" data-a="copy">Copiar</button><button class="ghost sm" data-a="zap">WhatsApp</button>
      ${h.used ? '<span class="badge ok">baixado do estoque</span>' : spools.length ? `<select data-spool aria-label="Carretel usado">${spools.map(s => `<option value="${s.id}">${esc(s.name)} (${Math.round(s.g)} g)</option>`).join('')}</select><button class="ghost sm" data-a="use">Impresso: baixar ${Math.round(h.grams)} g</button>` : ''}
      <button class="ghost sm" data-a="del">Excluir</button></div></div>`).join('')
      : '<p class="note">Nenhum orçamento salvo. Na calculadora, toque em <b>Salvar no histórico</b>.' + semConta() + '</p>';
    $('histList').querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
      const id = b.closest('.item').dataset.id, all = read(K_HIST, []), h = all.find(x => x.id === id); if (!h) return;
      const a = b.dataset.a;
      if (a === 'copy') { try { await navigator.clipboard.writeText(h.text); toast('Texto copiado.'); } catch (e) { prompt('Copie o texto:', h.text); } return; }
      if (a === 'zap') { window.open('https://wa.me/?text=' + encodeURIComponent(h.text), '_blank', 'noopener'); return; }
      if (a === 'del') { if (!confirm('Excluir este orçamento do histórico?')) return; write(K_HIST, all.filter(x => x.id !== id)); }
      if (a === 'use') {
        const st = read(K_STOCK, []), s = st.find(x => x.id === b.closest('.item').querySelector('[data-spool]').value); if (!s) return;
        if (s.g < h.grams && !confirm(`Esse carretel tem só ${Math.round(s.g)} g. Baixar mesmo assim?`)) return;
        s.g = Math.max(0, s.g - h.grams); h.used = true;
        const antes = read(K_STOCK, []); if (!write(K_STOCK, st)) return; if (!write(K_HIST, all)) { grava(K_STOCK, antes); return; }
        toast(`Restam ${Math.round(s.g)} g em ${s.name}.`);
      }
      drawHist();
    });
  }

  /* ---------- estoque ---------- */
  function drawStock() {
    const st = read(K_STOCK, []);
    $('stockList').innerHTML = st.length ? st.map(s => `<div class="item" data-id="${s.id}"><div class="item-h"><b>${esc(s.name)}</b><span>${s.g < 100 ? '<span class="badge">acabando</span> ' : ''}<b>${Math.round(s.g)} g</b></span></div>
      <div class="item-b"><button class="ghost sm" data-a="edit">Ajustar peso</button><button class="ghost sm" data-a="del">Excluir</button></div></div>`).join('')
      : '<p class="note">Cadastre seus carretéis para saber quanto ainda resta.' + semConta() + '</p>';
    $('stockList').querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
      const id = b.closest('.item').dataset.id, all = read(K_STOCK, []), s = all.find(x => x.id === id); if (!s) return;
      if (b.dataset.a === 'del') { if (!confirm(`Excluir ${s.name}?`)) return; write(K_STOCK, all.filter(x => x.id !== id)); }
      else { const v = prompt(`Peso atual de ${s.name} em gramas:`, Math.round(s.g)); if (v === null || !(parseFloat(v) >= 0)) return; s.g = parseFloat(v); write(K_STOCK, all); }
      drawStock();
    });
  }
  $('spAdd').onclick = () => {
    const name = $('spName').value.trim(), g = parseFloat($('spG').value);
    if (!name || !(g > 0)) { toast('Informe o nome e o peso do carretel.'); return; }
    const st = read(K_STOCK, []); st.push({id: uid(), name, g}); if (write(K_STOCK, st)) $('spName').value = ''; drawStock();
  };

  /* ---------- PDF para o cliente (so preco: sem custo nem lucro) ---------- */
  const brand = () => read(K_BRAND, {name: 'CKYS Impressão 3D', contact: '', days: 7});
  $('btnPrintQ').onclick = () => {
    if (!ctx.current()) { toast('Faça ou importe um orçamento primeiro.'); return; }
    const b = brand(); $('pdfBrand').value = b.name; $('pdfContact').value = b.contact; $('pdfDays').value = b.days; modal('mPdf', true);
  };
  // share = true: abre o compartilhar do aparelho (WhatsApp etc.); senão baixa o arquivo
  const makePdf = async share => {
    const q = ctx.current(); if (!q) return;
    const {j, c} = q, b = {name: $('pdfBrand').value.trim() || 'Orçamento', contact: $('pdfContact').value.trim(), days: Math.max(1, parseInt($('pdfDays').value) || 7)}, client = $('pdfClient').value.trim();
    write(K_BRAND, b);
    const min = Math.round(c.minutosPedido);
    let views = [];
    try { views = ctx.snapshots(j, +$('pdfFront').value || 0); } catch (e) { toast('Não foi possível gerar as imagens; o PDF sai sem elas.'); }
    const blob = await quotePdf({brand: b.name, contact: b.contact, views,
      lines: [`Data: ${today()} · válido por ${b.days} dia(s)`, ...(client ? ['Cliente: ' + client] : [])],
      head: ['Item', 'Qtd.', 'Valor unitário', 'Total'], row: [j.base, String(c.ordered), brl(c.porPeca), brl(c.totalPedido)],
      total: 'Total: ' + brl(c.totalPedido), note: `Tempo de impressão estimado: ${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}. O prazo de entrega é combinado à parte.`});
    const name = 'orcamento-' + (String(client || j.base).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'peca') + '.pdf';
    save({client}); modal('mPdf', false);
    if (share) {
      try { await navigator.share({files: [new File([blob], name, {type: 'application/pdf'})]}); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast('PDF salvo em Downloads.');
  };
  const pdfRun = share => makePdf(share).catch(() => toast('Não foi possível gerar o PDF.'));
  $('pdfGo').onclick = () => pdfRun(false);
  $('pdfShare').onclick = () => pdfRun(true);
  $('pdfShare').hidden = !(navigator.canShare && navigator.canShare({files: [new File([''], 'a.pdf', {type: 'application/pdf'})]}));
  // vira um cartao na tela Pedidos (mesmo navegador, mesma chave que web/pedidos-dados.js do Cinema).
  // Ainda comum a todas as contas: separar exige mudar a tela Pedidos do Cinema junto, senao o pedido some de la.
  $('qpedido').onclick = () => {
    const q = ctx.current(); if (!q) return; const {j, c} = q;
    let list; try { const t = localStorage.getItem('printos_pedidos'); list = t ? JSON.parse(t) : []; if (!Array.isArray(list)) throw 0; } catch (e) { toast('A lista de pedidos precisa de conserto. Abra a tela Pedidos.'); return; }
    if (list.length >= 500) { toast('Há 500 pedidos guardados. Exclua os antigos na tela Pedidos.'); return; }
    list.push({id: uid(), criado: Date.now(), cliente: '', fone: '', peca: String(j.base || 'Peça').slice(0, 80), qtd: Math.min(9999, Math.max(1, c.ordered)), total: Math.round(c.totalPedido * 100) / 100, minutos: Math.round(c.minutosPedido), gramas: Math.round(c.gramasPedido), entrega: '', nota: '', etapa: 'orcamento'});
    try { localStorage.setItem('printos_pedidos', JSON.stringify(list)); } catch (e) { toast('Não foi possível salvar neste navegador.'); return; }
    toast('Virou pedido. Complete o cliente e a entrega na tela Pedidos.');
    let a = $('qverped'); if (!a) { a = document.createElement('a'); a.id = 'qverped'; a.className = 'no-print'; a.href = location.pathname.startsWith('/printos/') ? '/pedidos.html' : '../printos-cinema/pedidos.html'; a.textContent = 'Abrir Pedidos'; a.style.cssText = 'display:inline-flex;align-items:center;min-height:44px;padding:0 10px'; $('qpedido').after(a); }
  };
  $('qsave').onclick = () => { if (save()) toast('Orçamento salvo no histórico.'); };

  /* ---------- orcamento sem fatiar aqui: G-code pronto ou digitado ---------- */
  $('btnGcode').onclick = () => $('gcodeFile').click();
  $('gcodeFile').onchange = async () => {
    const f = $('gcodeFile').files[0]; if (!f) return; $('gcodeFile').value = '';
    // os resumos ficam no comeco ou no fim do arquivo: nao precisa ler tudo
    const txt = await f.slice(0, 300000).text() + '\n' + await f.slice(Math.max(0, f.size - 300000)).text();
    const r = parseSliced(txt, $('material').value), name = f.name.replace(/\.(gcode|gco|g)$/i, '');
    if (!r.minutes || !r.grams) { toast('Não achei tempo e peso nesse arquivo. Digite os dois.'); openManual(name, r); return; }
    ctx.addManual({base: name, minutes: r.minutes, grams: r.grams, pieces: 1}); toast('G-code importado.');
  };
  const openManual = (name = '', r = {}) => { $('manName').value = name; $('manH').value = r.minutes ? Math.floor(Math.round(r.minutes) / 60) : ''; $('manM').value = r.minutes ? Math.round(r.minutes) % 60 : ''; $('manG').value = r.grams ? r.grams.toFixed(1) : ''; $('manP').value = 1; modal('mManual', true); };
  $('btnManual').onclick = () => openManual();
  $('manGo').onclick = () => {
    const minutes = (parseFloat($('manH').value) || 0) * 60 + (parseFloat($('manM').value) || 0), grams = parseFloat($('manG').value) || 0;
    if (!(minutes > 0) || !(grams > 0)) { toast('Informe o tempo e o peso.'); return; }
    modal('mManual', false); ctx.addManual({base: $('manName').value.trim() || 'Peça', minutes, grams, pieces: Math.max(1, parseInt($('manP').value) || 1)});
  };

  /* ---------- tarifa de energia pela conta de luz ---------- */
  $('billGo').onclick = () => {
    const v = parseFloat($('billValue').value), k = parseFloat($('billKwh').value);
    if (!(v > 0) || !(k > 0)) { toast('Informe o valor da conta e os kWh.'); return; }
    ctx.quoteParam('kwh', Math.round(v / k * 1000) / 1000); toast(`Sua tarifa: ${brl(v / k)} por kWh.`);
  };

  /* ---------- instalar e funcionar sem internet ---------- */
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  let prompted = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompted = e; $('mInstall').classList.remove('hide'); });
  $('mInstall').onclick = async () => { if (!prompted) return; prompted.prompt(); await prompted.userChoice; prompted = null; $('mInstall').classList.add('hide'); };
  // a conta mudou com a tela aberta: refaz as listas que estiverem na tela
  return () => { drawHist(); drawStock(); };
}
