// Сервис-воркер игры: cache-first для хэшированных /assets/*, network-first для HTML и метаданных.
const CACHE = 'doroga-v3';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('/api/records')) return;

  // Хэшированные ассеты сборки иммутабельны — отдаём сразу из кеша.
  if (url.pathname.includes('/assets/')) {
    e.respondWith((async () => {
      const cached = await caches.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok) {
        const copy = res.clone();
        e.waitUntil(caches.open(CACHE).then((cache) => cache.put(req, copy)));
      }
      return res;
    })());
    return;
  }

  const network = fetch(req);
  e.waitUntil(network.then((res) => {
    if (!res.ok) return;
    const copy = res.clone();
    return caches.open(CACHE).then((cache) => cache.put(req, copy));
  }).catch(() => undefined));
  e.respondWith(network.catch(async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    if (req.mode === 'navigate') return await caches.match('./') || Response.error();
    return Response.error();
  }));
});
