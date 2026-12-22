// Gera o PDF do orçamento no próprio navegador (mesma página A4 em qualquer aparelho, sem a janela de impressão):
// a folha é desenhada num canvas e guardada como uma imagem dentro de um PDF mínimo.
const W = 1240, H = 1754, M = 70;

const load = src => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });

export async function quotePdf({brand, contact, lines, head, row, total, note, views}) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.textBaseline = 'alphabetic';
  const fit = (s, max) => { s = String(s); if (g.measureText(s).width <= max) return s; while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1); return s + '…'; };
  const text = (s, x, y, size, {bold = false, color = '#111', align = 'left', max = W - 2 * M} = {}) => {
    g.font = `${bold ? '700 ' : ''}${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`; g.fillStyle = color; g.textAlign = align; g.fillText(fit(s, max), x, y);
  };
  let y = M + 30;
  text(brand, M, y, 40, {bold: true});
  if (contact) text(contact, M, y += 36, 22, {color: '#444'});
  g.fillStyle = '#C47F3A'; g.fillRect(M, y += 18, W - 2 * M, 4);
  text('Orçamento de impressão 3D', M, y += 52, 30, {bold: true});
  for (const l of lines) text(l, M, y += 32, 21, {color: '#333'});

  const cols = [M, M + 520, M + 650, M + 880, W - M];   // item, qtd, unitário, total
  y += 24;
  for (const [cells, bold] of [[head, true], [row, false]]) {
    g.strokeStyle = '#999'; g.lineWidth = 1.5;
    cells.forEach((c, i) => { g.strokeRect(cols[i], y, cols[i + 1] - cols[i], 48); text(c, cols[i] + 14, y + 32, 21, {bold, max: cols[i + 1] - cols[i] - 24}); });
    y += 48;
  }
  text(total, W - M, y += 48, 34, {bold: true, align: 'right'});
  text(note, M, y += 40, 21, {color: '#333'});

  if (views.length) {
    text('Sua peça na mesa de impressão', M, y += 52, 25, {bold: true});
    y += 16;
    const nr = Math.ceil(views.length / 2), gap = 14, cap = 26, foot = M - 30;
    const ih = Math.min((W - 2 * M - gap) / 2 * .75, (H - foot - y - (nr - 1) * gap) / nr - cap), iw = ih / .75;
    const x0 = (W - 2 * iw - gap) / 2;
    const imgs = await Promise.all(views.map(v => load(v.src)));
    imgs.forEach((im, i) => {
      const x = x0 + (i % 2) * (iw + gap), yy = y + Math.floor(i / 2) * (ih + cap + gap);
      g.drawImage(im, x, yy, iw, ih); g.strokeStyle = '#bbb'; g.lineWidth = 1.5; g.strokeRect(x, yy, iw, ih);
      text(views[i].name, x + iw / 2, yy + ih + 20, 19, {color: '#333', align: 'center'});
    });
  }
  return jpegToPdf(cv.toDataURL('image/jpeg', .92), W, H);
}

function jpegToPdf(dataUrl, w, h) {
  const jpg = Uint8Array.from(atob(dataUrl.split(',')[1]), c => c.charCodeAt(0));
  const enc = new TextEncoder(), parts = [], offs = [];
  let len = 0;
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body, stream) => { offs[n] = len; put(`${n} 0 obj\n${body}\n`); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
  const draw = 'q 595.28 0 0 841.89 0 0 cm /I Do Q';
  put('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>');
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
  obj(5, `<< /Length ${draw.length} >>`, draw);
  const xref = len;
  put(`xref\n0 6\n0000000000 65535 f \n` + [1, 2, 3, 4, 5].map(n => String(offs[n]).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, {type: 'application/pdf'});
}
