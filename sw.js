// Bộ nhớ đệm để ứng dụng dùng được khi mất mạng.
// 4.0: mã ứng dụng lấy MỚI từ mạng trước (luôn là bản mới nhất), mất mạng mới dùng bản đã lưu.
// Mỗi lần phát hành bản mới: tăng VERSION -> ứng dụng tự cài bản mới (không cần bấm Cập nhật).
const VERSION = 'qd-5.0.9';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/util.js', 'js/ui.js', 'js/store.js', 'js/api.js', 'js/db.js', 'js/uploader.js',
  'js/scanner.js', 'js/scan-worker.js', 'js/station.js', 'js/rig.js', 'js/license.js', 'js/carrier.js', 'js/sound.js', 'js/admin.js', 'admin.html', 'ket-noi.html', 'js/connect.js',
  'js/install.js', 'js/pay.js', 'js/chat.js', 'js/devices.js', 'js/handover.js', 'js/live.js', 'js/pending.js', 'js/contact.js', 'js/awake.js', 'js/pages/auth.js', 'js/pages/record.js', 'js/pages/orders.js', 'js/pages/scan.js', 'js/pages/dashboard.js', 'js/pages/settings.js', 'js/sync.js', 'js/labels.js',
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
// nhắc đơn chưa tải lên: hiện thông báo kể cả khi app đã tắt; bấm vào thì mở app (app mở là tự tải tiếp)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch { /* không có nội dung */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Quay Đơn', {body: d.body || 'Mở app để kiểm tra đơn chưa tải lên.', tag: d.tag || 'qd', renotify: true, icon: 'img/icon-192.png', badge: 'img/icon-192.png', data: {url: d.url || './'}}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(l => {
    const c = l.find(x => x.url.startsWith(self.registration.scope) && !x.url.includes('admin.html'));
    if (!c) return self.clients.openWindow(url);
    c.postMessage({go: url}); // không tải lại trang: có thể đang quay đơn
    return c.focus();
  }));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
// thư viện, ảnh: ít đổi -> lấy từ bộ nhớ đệm cho nhanh
const STATIC = /\/(lib|img)\//;
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('.zip')) return;
  if (/\/(config\.json|[^/]+\.gs\.txt)$/.test(url.pathname)) return; // luôn lấy bản mới từ mạng
  const save = r => {
    if (r.ok && r.type === 'basic') { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return r;
  };
  if (STATIC.test(url.pathname)) {
    e.respondWith(caches.match(e.request, {ignoreSearch: true}).then(hit => hit || fetch(e.request).then(save)));
    return;
  }
  // mạng trước (chờ tối đa 4 giây), lỗi / mất mạng thì dùng bản đã lưu
  e.respondWith(new Promise(resolve => {
    let done = false;
    const fallback = () => caches.match(e.request, {ignoreSearch: true}).then(hit => hit || (e.request.mode === 'navigate' ? caches.match('index.html') : undefined));
    const timer = setTimeout(() => fallback().then(hit => { if (!done && hit) { done = true; resolve(hit); } }), 4000);
    fetch(e.request, {cache: 'no-cache'}).then(r => {
      clearTimeout(timer);
      if (done) { save(r); return; }
      done = true;
      resolve(r.ok ? save(r) : fallback().then(hit => hit || r));
    }).catch(() => {
      clearTimeout(timer);
      if (!done) { done = true; resolve(fallback().then(hit => hit || Response.error())); }
    });
  }));
});
