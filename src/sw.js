// Funciona sem internet: tenta a rede primeiro (para nunca prender numa versao velha) e cai no que foi guardado.
const CACHE = 'printos-v1';
const FILES = ['./', 'index.html', 'app.html', 'app.js', 'manifest.webmanifest', 'img/preview.png', 'fonts/JetBrainsMono-400.woff2', 'fonts/JetBrainsMono-600.woff2', 'fonts/Poppins-500i.woff2', 'fonts/Poppins-600i.woff2', 'fonts/Poppins-800i.woff2', 'fonts/Poppins-900i.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('printos-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(fetch(r).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); } return res; })
    .catch(() => caches.match(r, {ignoreSearch: true}).then(m => m || Response.error())));
});
