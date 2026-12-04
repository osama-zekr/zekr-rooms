const SHELL = 'zekr-rooms-shell-v1';
const FILES = ['./', './index.html', './app.css', './app.js', './vendor/supabase.js', './manifest.webmanifest'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).catch(() => undefined).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return; // never cache the live backend
  e.respondWith(
    fetch(r).then((res) => { const c = res.clone(); caches.open(SHELL).then((s) => s.put(r, c)).catch(() => undefined); return res; })
      .catch(() => caches.match(r).then((h) => h || caches.match('./index.html')))
  );
});
