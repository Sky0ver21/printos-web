// Funciona sem internet: tenta a rede primeiro (para nunca prender numa versao velha) e cai no que foi guardado.
const CACHE = 'printos-v5';
const FILES = ['./', 'index.html', 'app.html', 'app.js', 'aparencia.js', 'embreve.js', 'visuais.css', 'fonts/Archivo.woff2', 'fonts/Manrope.woff2', 'fonts/Barlow-500.woff2', 'fonts/Barlow-700.woff2', 'manifest.webmanifest', 'img/preview.png', 'img/hero.jpg', 'exemplos/cubo-20mm.stl', 'exemplos/suporte-celular.stl', 'exemplos/caixa-com-tampa.3mf', 'exemplos/chaveiro-2-cores.3mf', 'exemplos/foguete-4-cores.3mf', 'fonts/JetBrainsMono-400.woff2', 'fonts/JetBrainsMono-600.woff2', 'fonts/Poppins-500i.woff2', 'fonts/Poppins-600i.woff2', 'fonts/Poppins-800i.woff2', 'fonts/Poppins-900i.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('printos-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (/\.mp4$/.test(new URL(r.url).pathname)) return;   // o video da pagina inicial vem em pedacos: o navegador cuida dele
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(fetch(r).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); } return res; })
    .catch(() => caches.match(r, {ignoreSearch: true}).then(m => m || Response.error())));
});
