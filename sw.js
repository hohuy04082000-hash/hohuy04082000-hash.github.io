// Bộ nhớ đệm để ứng dụng mở nhanh và dùng được khi mất mạng.
// Mỗi lần phát hành bản mới: tăng VERSION -> ứng dụng hiện thông báo "Đã có phiên bản mới".
const VERSION = 'qd-3.2.0';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/util.js', 'js/ui.js', 'js/store.js', 'js/api.js', 'js/db.js', 'js/uploader.js',
  'js/scanner.js', 'js/station.js', 'js/rig.js', 'js/license.js', 'js/carrier.js', 'js/sound.js', 'js/admin.js', 'admin.html', 'ket-noi.html', 'js/connect.js',
  'js/pages/auth.js', 'js/pages/record.js', 'js/pages/orders.js', 'js/pages/scan.js', 'js/pages/dashboard.js', 'js/pages/settings.js',
  'lib/zxing-reader.js', 'lib/zxing_reader.wasm', 'lib/qrcode.js',
  'img/icon-192.png', 'img/icon-512.png', 'img/apple-touch-icon.png',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'})))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('.zip')) return;
  if (/\/(config\.json|[^/]+\.gs\.txt)$/.test(url.pathname)) return; // luôn lấy bản mới từ mạng
  e.respondWith(
    caches.match(e.request, {ignoreSearch: true}).then(hit => hit || fetch(e.request).then(r => {
      if (r.ok && r.type === 'basic') { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return r;
    }))
  );
});
