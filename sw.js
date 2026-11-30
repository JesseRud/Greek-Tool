// Service Worker: macht das Greek Study Tool offline-fähig.
// App-Dateien: sofort aus dem Cache, im Hintergrund aktualisiert.
// Daten (data/…): einmal geladen, danach immer aus dem Cache (Cache-Name hängt an der Datenversion).
const VERSION = new URL(self.location).searchParams.get('v') || 'dev';
const SHELL = 'gst-shell';
const DATA = 'gst-data-' + VERSION;
const SHELL_FILES = [
  './', 'index.html', 'manifest.webmanifest', 'app/style.css', 'app/greek.js', 'app/morphrules.js', 'app/paradigm.js', 'app/app.js', 'app/fonts/fonts.css',
  'app/icons/apple-touch-icon.png', 'app/icons/icon-192.png', 'app/icons/icon-512.png',
  'data/manifest.json', 'data/stats.js', 'data/texts/index.js', 'app/gemoll.js'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    await shell.addAll(SHELL_FILES.map(f => new Request(f, { cache: 'reload' })));
    // Schriften aus fonts.css ebenfalls vorhalten
    const css = await (await shell.match('app/fonts/fonts.css')).text();
    const fonts = [...css.matchAll(/url\(([^)]+)\)/g)].map(m => 'app/fonts/' + m[1].replace(/['"]/g, ''));
    await shell.addAll([...new Set(fonts)]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('gst-data-') && k !== DATA) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Prüf-/Entwicklungsseiten laden Daten mit ?t=… – immer frisch vom Server, nie aus dem Cache
  if (url.searchParams.has('t') || url.pathname.includes('/api/')) return;
  const path = url.pathname;

  // Datendateien (außer Manifest/Index, die sich mit jedem Build ändern)
  // (Index-Dateien, die sich bei Korrekturen ändern, laufen über „Netz zuerst“ weiter unten)
  if (path.includes('/data/') && !/\/data\/(manifest\.json|stats\.js|texts\/index\.js|gemoll\/entries\.js|gemoll\/pages\.js)$/.test(path)) {
    event.respondWith((async () => {
      const cache = await caches.open(DATA);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  // App-Dateien: zuerst Netz (max. 3 s), sonst Cache – so kommen Updates sofort an, offline geht es trotzdem
  event.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const key = req.mode === 'navigate' ? 'index.html' : req;
    const net = fetch(req).then(res => {
      if (res.ok && res.type === 'basic') cache.put(key, res.clone());
      return res;
    }).catch(() => null);
    const timeout = new Promise(r => setTimeout(() => r(null), 3000));
    const res = await Promise.race([net, timeout]);
    if (res) return res;
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    return (await net) || new Response('Offline – Datei nicht verfügbar', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  })());
});
