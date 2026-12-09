const V = 'racuni-v3';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'manifest.json', 'icon-180.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)));
    await self.clients.claim();
    (await self.clients.matchAll()).forEach(c => c.postMessage('updated'));
  })());
});
function fetchT(req, ms) {
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), ms);
  return fetch(req, {cache:'no-cache', signal:ac.signal}).finally(() => clearTimeout(tm));
}
// aplikacija se otvara odmah iz memorije telefona (radi i na slaboj mobilnoj mreži), a nova verzija se povlači u pozadini
async function swr(e) {
  const cache = await caches.open(V), req = e.request, hit = await cache.match(req, {ignoreSearch:true});
  const net = fetchT(req, 15000).then(r => { if (r && r.ok) cache.put(req, r.clone()); return r; }).catch(() => null);
  e.waitUntil(net);
  return hit || (await net) || Response.error();
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(swr(e));
});
