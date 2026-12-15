// 固定版本缓存整套模块，避免离线时切到未打开过的页面却缺少脚本。
const prefix = 'coffee-journal-' + encodeURIComponent(self.registration.scope) + '-v';
const cacheName = prefix + '6';
const assets = [
  './index.html', './manifest.json', './icon.svg',
  './css/style.css', './css/journal.css', './art/morning.svg', './art/notebook.svg',
  './vendor/chart.js', './vendor/qrcode.js', './vendor/icons.css', './vendor/solid.woff2',
  './methods/filter.png', './methods/origami.png', './methods/switchcup.png',
  './js/app.js', './js/store.js',
  ...['backup','flavors','inventory','methods','worldmap'].map(file => './js/domain/' + file + '.js'),
  ...['bean','entry','library','map','settings','stats','timeline','visit'].map(file => './js/pages/' + file + '.js'),
  ...['backups','image','llm','shops'].map(file => './js/services/' + file + '.js'),
  ...['common','lifecycle','recognition','share','wheel'].map(file => './js/ui/' + file + '.js'),
];
const urls = new Set(assets.map(asset => new URL(asset, self.registration.scope).href));
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== cacheName && (key.startsWith(prefix) || /^coffee-journal-v[1-5]$/.test(key))) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  const target = url.pathname === new URL(self.registration.scope).pathname
    ? new URL('./index.html', self.registration.scope).href : url.origin + url.pathname;
  if (!urls.has(target)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(req);
      if (response.ok) await cache.put(target, response.clone()).catch(() => {});
      return response;
    } catch (error) {
      const saved = await cache.match(target);
      if (saved) return saved;
      throw error;
    }
  })());
});
