// Offline support: the app shell is cached on first visit; workout files are never cached.
// Cache Storage is shared by every app on the same origin (rumpleristvan.github.io),
// so only caches with this prefix are ours to delete.
const PREFIX = 'swim-fit-merger-';
const CACHE = PREFIX + 'v6';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/apple-touch-icon.png'];

// The first page load happens before this worker takes over, so the built JS/CSS (hashed
// names) must be cached here too: they are read from the index.html being cached.
async function cacheShell() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL.map(url => new Request(url, { cache: 'reload' })));
  const html = await (await cache.match('./index.html')).text();
  await cache.addAll([...html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)].map(m => m[1]));
}

self.addEventListener('install', e => {
  e.waitUntil(cacheShell().then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // network first, so a new version arrives as soon as you're online
    e.respondWith(fetch(req).then(res => {
      // an error page must not replace the working offline copy
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', copy)); }
      return res;
    }).catch(() => caches.match('./index.html')));
    return;
  }
  // hashed build assets: cache first (ignoreVary: module scripts send an Origin header, the install did not)
  e.respondWith(caches.match(req, { ignoreVary: true }).then(hit => hit || fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  })));
});
