// Le tempo e peso de um G-code ja fatiado em outro programa (Cura, Orca, Prusa, Creality Print, Bambu).
const hms = t => {
  let s = 0, hit = false;
  for (const [, v, u] of t.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/g)) { s += +v * {d: 86400, h: 3600, m: 60, s: 1}[u]; hit = true; }
  return hit ? s / 60 : 0;
};
import {pesoGramas} from './profile.js';

export function parseSliced(txt, material) {
  let minutes = 0, grams = 0, m;
  if ((m = txt.match(/;\s*(?:estimated printing time \(normal mode\)|total estimated time)\s*[:=]\s*([^\n;]+)/i))) minutes = hms(m[1]);
  if (!minutes && (m = txt.match(/^;TIME:(\d+(?:\.\d+)?)/m))) minutes = +m[1] / 60;
  // pesos em gramas (varias cores vem separadas por virgula)
  if ((m = txt.match(/;\s*(?:total filament used \[g\]|total filament weight \[g\]|filament used \[g\])\s*[:=]\s*([\d.,\s]+)/i))) grams = m[1].split(',').reduce((a, v) => a + (parseFloat(v) || 0), 0);
  if (!grams && (m = txt.match(/;[ \t]*filament used[ \t]*(?:(\[mm\])\s*=|:)([^\n;]+)/i))) {
    const mm = m[2].split(',').reduce((s, v) => {
      const unidade = v.trim().match(/(mm|cm|m)$/i)?.[1].toLowerCase() || (m[1] ? 'mm' : 'm');
      return s + (parseFloat(v) || 0) * {mm: 1, cm: 10, m: 1000}[unidade];
    }, 0);
    grams = pesoGramas(mm * Math.PI * 0.875 ** 2, material);
  }
  return {minutes, grams};
}
