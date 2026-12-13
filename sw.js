// Service worker : appli utilisable hors ligne + cache des photos.
const VERSION = 'v1';
const SHELL = `mc-shell-${VERSION}`;
const IMAGES = 'mc-images';

const ASSETS = [
  './',
  'index.html',
  'css/style.css',
  'js/app.js',
  'js/store.js',
  'js/ui.js',
  'js/export.js',
  'js/config.js',
  'js/off.js',
  'js/scanner.js',
  'js/camera.js',
  'vendor/supabase.js',
  'vendor/zxing.min.js',
  'fonts/dancing-script-700.woff2',
  'fonts/poppins-400.woff2',
  'fonts/poppins-500.woff2',
  'fonts/poppins-600.woff2',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('mc-shell-') && k !== SHELL).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Photos (Supabase Storage, Open Food Facts) : cache d'abord, elles ne changent pas.
  if (url.pathname.includes('/storage/v1/object/public/') || url.hostname === 'images.openfoodfacts.org') {
    e.respondWith(cacheFirstImage(url.href));
    return;
  }

  // Fichiers de l'appli : réseau d'abord (toujours à jour), cache si hors ligne.
  if (url.origin === self.location.origin) {
    e.respondWith(networkFirst(req));
  }
  // Le reste (API Supabase…) passe directement par le réseau.
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') return cache.match('index.html');
    return Response.error();
  }
}

async function cacheFirstImage(href) {
  const cache = await caches.open(IMAGES);
  const hit = await cache.match(href);
  if (hit) return hit;
  // Requête CORS pour que l'image reste utilisable dans l'export PNG.
  try {
    const res = await fetch(new Request(href, { mode: 'cors', credentials: 'omit' }));
    if (res.ok) cache.put(href, res.clone());
    return res;
  } catch {
    // Pas de CORS ou hors ligne : on retente en simple image (non mise en cache).
    return fetch(href, { mode: 'no-cors' });
  }
}
