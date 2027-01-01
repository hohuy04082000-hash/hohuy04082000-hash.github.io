// Bộ nhớ đệm để ứng dụng dùng được khi mất mạng.
// 5.1: mỗi bản nằm trọn trong bộ nhớ đệm của nó. Bản mới tải sẵn ngầm, chỉ đổi sang khi js/update.js cho phép (trang được làm mới, video đã tải hết).
// Mỗi lần phát hành: tăng VERSION, rồi chạy node tools/ma-kiem.js để ghi lại mã kiểm của từng tệp.
const VERSION = 'qd-5.5.1';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/util.js', 'js/ui.js', 'js/store.js', 'js/api.js', 'js/db.js', 'js/uploader.js',
  'js/scanner.js', 'js/scan-worker.js', 'js/station.js', 'js/lens.js', 'js/rig.js', 'js/license.js', 'js/carrier.js', 'js/sound.js', 'js/admin.js', 'admin.html', 'ket-noi.html', 'js/connect.js',
  'js/install.js', 'js/pay.js', 'js/player.js', 'js/chat.js', 'js/devices.js', 'js/handover.js', 'js/live.js', 'js/pending.js', 'js/contact.js', 'js/update.js', 'js/move.js', 'js/awake.js', 'js/pages/auth.js', 'js/pages/record.js', 'js/pages/orders.js', 'js/pages/scan.js', 'js/pages/dashboard.js', 'js/pages/settings.js', 'js/sync.js', 'js/labels.js', 'js/skin.js', 'js/greet.js', 'js/gone.js', 'js/loa.js',
  'lib/zxing-reader.js', 'lib/zxing_reader.wasm', 'lib/qrcode.js',
  'img/icon-192.png', 'img/icon-512.png', 'img/apple-touch-icon.png',
  'img/tet/canh-dao.svg', 'img/tet/canh-mai.svg', 'img/tet/hoa-dao.svg', 'img/tet/hoa-mai.svg', 'img/tet/logo-dao.svg', 'img/tet/logo-mai.svg', 'img/tet/den.svg', 'img/tet/canh-hong.svg', 'img/tet/hoa-hong.svg', 'img/tet/logo-hong.svg', 'img/tet/no-hong.svg',
];
// mã kiểm từng tệp: máy chủ trung gian còn giữ tệp cũ thì không cài, lần sau thử lại (không để lẫn hai bản)
const SUMS = {"./":"52c247b5c675","index.html":"52c247b5c675","manifest.webmanifest":"1bfc9b086f93","css/app.css":"6a207c959e5c","js/main.js":"d9dff243dc03","js/util.js":"037a4a3b548d","js/ui.js":"28abf5bc3350","js/store.js":"6391ed5ddde2","js/api.js":"300113691839","js/db.js":"1f8e56e11ea6","js/uploader.js":"f38573a43c1a","js/scanner.js":"e2f0aa759755","js/scan-worker.js":"1b39bbd8dea2","js/station.js":"09bcd7807e81","js/lens.js":"26dd4ecb926b","js/rig.js":"ed528855141d","js/license.js":"0c640c56d483","js/carrier.js":"142719cf6b0c","js/sound.js":"948684e49395","js/admin.js":"fbb81ae1e71f","admin.html":"da92d7f20b58","ket-noi.html":"99538222c3ab","js/connect.js":"64ecd22e1a06","js/install.js":"339dcda9cd28","js/pay.js":"40dfbe75bb22","js/player.js":"dc525e9d8d42","js/chat.js":"b8bde218c2fb","js/devices.js":"7ddd1051ed14","js/handover.js":"6895cfba2b1d","js/live.js":"354961687cf7","js/pending.js":"23fafc1563aa","js/contact.js":"a6fcd8d3b652","js/update.js":"57bc2be51d71","js/move.js":"8baedda6cb66","js/awake.js":"1bd849418bad","js/pages/auth.js":"acc0b9e370f8","js/pages/record.js":"d620f8778773","js/pages/orders.js":"dd905c75d9ef","js/pages/scan.js":"2065c56d45ba","js/pages/dashboard.js":"933bd20e34cf","js/pages/settings.js":"2c202b5314fb","js/sync.js":"ca096d8b5865","js/labels.js":"33a74569fe69","js/skin.js":"fc8ebe2d4f76","js/greet.js":"760e2cdc30ff","js/gone.js":"bdd8d7572ffd","js/loa.js":"6741232256b5","lib/zxing-reader.js":"456a27a109cf","lib/zxing_reader.wasm":"98354cd653ca","lib/qrcode.js":"18ae399f8118","img/icon-192.png":"7c151c238abe","img/icon-512.png":"750d4c0bcb48","img/apple-touch-icon.png":"1d0867b029b1","img/tet/canh-dao.svg":"191e27e66e07","img/tet/canh-mai.svg":"a286e0997908","img/tet/hoa-dao.svg":"68297fc71ce7","img/tet/hoa-mai.svg":"c4e4164d5cd1","img/tet/logo-dao.svg":"755a4602c4bd","img/tet/logo-mai.svg":"d4e6ea8769b4","img/tet/den.svg":"35cf4178623b","img/tet/canh-hong.svg":"2ad5c1b52d85","img/tet/hoa-hong.svg":"815a0a6de0fd","img/tet/logo-hong.svg":"3dcd906f1670","img/tet/no-hong.svg":"62c7312900ce"};
// Bản dùng thử cho cửa hàng quản trị chọn (tools/ban-thu.js): tệp nằm trong thu/, cất dưới tên bình thường. Xem js/update.js
const THU = new URL(location.href).searchParams.get('ban') || '';
if (THU) importScripts('thu/ban.js?v=' + THU);
if (THU && self.BAN_THU?.ban !== THU) throw new Error('chưa có bản thử ' + THU);
const BAN = THU ? self.BAN_THU.ban : VERSION, TEP = THU ? self.BAN_THU.files : FILES, MA = THU ? self.BAN_THU.sums : SUMS, GOC = THU ? 'thu/' : '';
const sum = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].slice(0, 6).map(x => x.toString(16).padStart(2, '0')).join('');
self.addEventListener('install', e => {
  e.waitUntil(caches.open(BAN).then(c => Promise.all(TEP.map(async f => {
    const r = await fetch(GOC + f, {cache: 'reload'});
    if (!r.ok) throw new Error(f + ' ' + r.status);
    const b = await r.arrayBuffer();
    if (MA[f] && MA[f] !== await sum(b)) throw new Error('chưa đúng bản: ' + f);
    await c.put(f, new Response(b, {headers: {'content-type': r.headers.get('content-type') || 'application/octet-stream'}}));
  }))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== BAN).map(k => caches.delete(k))))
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
    const adm = url.includes('admin.html'), c = l.find(x => x.url.startsWith(self.registration.scope) && x.url.includes('admin.html') === adm);
    if (!c) return self.clients.openWindow(url);
    c.postMessage({go: url}); // không tải lại trang: có thể đang quay đơn
    return c.focus();
  }));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('.zip')) return;
  if (/\/(config\.json|thu\/ban\.js(on)?|[^/]+\.gs\.txt)$/.test(url.pathname)) return; // luôn lấy bản mới từ mạng
  if (/\/(sw\.js|[^/]+\.enc)$/.test(url.pathname)) return;
  const save = r => {
    if (r.ok && r.type === 'basic' && !url.search) { const copy = r.clone(); caches.open(BAN).then(c => c.put(e.request, copy)); }
    return r;
  };
  // tệp của bản đang dùng: lấy trong bộ nhớ đệm; thiếu (bộ nhớ bị dọn) thì lấy từ mạng, trang lạ thì mở trang chính
  e.respondWith((async () => {
    const c = await caches.open(BAN);
    const hit = await c.match(e.request, {ignoreSearch: true});
    if (hit) return hit;
    const ten = url.href.startsWith(registration.scope) ? url.pathname.slice(new URL(registration.scope).pathname.length) || './' : '';
    try { return save(await fetch(GOC && TEP.includes(ten) ? GOC + ten : e.request)); } catch (x) {
      const m = e.request.mode === 'navigate' && await c.match('index.html');
      if (m) return m;
      throw x;
    }
  })());
});
