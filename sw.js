// Service worker da Minha Estante: funciona sem internet e mantém as capas em cache.
const VERSAO = 'estante-v1';
const APP = ['./', './index.html', './seed.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];
const IMGS = 'estante-capas';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(APP)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSAO && k !== IMGS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Rede primeiro (para pegar a versão mais nova), cache se estiver sem internet.
async function redePrimeiro(req) {
  const c = await caches.open(VERSAO);
  try {
    const r = await fetch(req, { cache: 'no-store' });
    if (r.ok) c.put(req, r.clone());
    return r;
  } catch (e) {
    return (await c.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? c.match('./index.html') : Response.error());
  }
}
// Cache primeiro para capas e fontes; atualiza em segundo plano.
async function cachePrimeiro(req) {
  const c = await caches.open(IMGS);
  const hit = await c.match(req);
  const rede = fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }).catch(() => hit);
  return hit || rede;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.hostname === 'api.github.com') return;                 // sincronização: sempre direto
  if (u.origin === location.origin) {
    if (u.pathname.endsWith('/estante.json')) return;          // dados: sempre direto
    e.respondWith(redePrimeiro(req));
    return;
  }
  if (req.destination === 'image' || /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) e.respondWith(cachePrimeiro(req));
});
