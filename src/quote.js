// Orcamento rapido: custo (filamento + energia + desgaste da maquina + fixo) -> preco com falha e margem.
export const DEFAULT_QUOTE = {kg: 100, kwh: 1, watts: 120, hora: 3, falha: 10, margem: 100, fixo: 0, qtd: 0};
export const brl = v => v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});

export function calcQuote(q, minutes, grams) {
  const h = minutes / 60, n = Math.max(1, +q.qtd || 1);
  const material = grams * (q.kg / 1000);
  const energia = h * (q.watts / 1000) * q.kwh;
  const maquina = h * q.hora;
  const fixo = +q.fixo || 0;
  const custoUn = material + energia + maquina + fixo;
  const comFalha = custoUn * (1 + q.falha / 100);
  const precoUn = comFalha * (1 + q.margem / 100);
  return {material, energia, maquina, fixo, custoUn, falhaVal: comFalha - custoUn, margemVal: precoUn - comFalha, precoUn, n, total: precoUn * n, lucroUn: precoUn - custoUn};
}

export function quoteText(name, minutes, grams, c) {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return `Orçamento de impressão 3D\nPeça: ${name}\nTempo de impressão: ~${h ? h + 'h' : ''}${String(m).padStart(h ? 2 : 1, '0')}${h ? '' : ' min'}\nMaterial: ~${grams.toFixed(0)} g\nQuantidade: ${c.n}\nValor unitário: ${brl(c.precoUn)}\nTotal: ${brl(c.total)}`;
}

// Uma mesa de impressao inteira (varias pecas): custo/preco da mesa, por peca e do pedido (qtd pedida em pecas).
export function calcMesa(q, minutes, grams, pieces) {
  const np = Math.max(1, pieces | 0), c = calcQuote({...q, fixo: (+q.fixo || 0) * np, qtd: 1}, minutes, grams);
  const ordered = +q.qtd > 0 ? Math.round(+q.qtd) : np, mesas = Math.ceil(ordered / np);
  const porPeca = c.precoUn / np, totalPedido = porPeca * ordered, custoPedido = c.custoUn * mesas;
  return {...c, pieces: np, custoMesa: c.custoUn, precoMesa: c.precoUn, lucroMesa: c.lucroUn, custoPeca: c.custoUn / np, porPeca, lucroPeca: c.lucroUn / np,
    ordered, mesas, totalPedido, custoPedido, lucroPedido: totalPedido - custoPedido, minutosPedido: minutes * mesas, gramasPedido: grams * mesas};
}

export function quoteTextMesa(name, minutes, grams, c) {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60), t = `${h ? h + 'h' : ''}${String(m).padStart(h ? 2 : 1, '0')}${h ? '' : ' min'}`;
  return `Orçamento de impressão 3D\nPeça: ${name}\nQuantidade pedida: ${c.ordered} peça(s)\nValor por peça: ${brl(c.porPeca)}\nTotal: ${brl(c.totalPedido)}\nPrazo de produção: ~${Math.floor(c.minutosPedido / 60)}h${String(Math.round(c.minutosPedido % 60)).padStart(2, '0')} de impressão (${c.mesas} mesa(s) de ${c.pieces} peça(s), ~${t} cada)`;
}
