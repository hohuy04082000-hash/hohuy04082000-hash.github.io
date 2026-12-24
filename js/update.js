// Cập nhật ứng dụng: bản mới tải sẵn ngầm, chỉ đổi sang khi trang được làm mới VÀ mọi video trên máy đã tải lên hết.
// Đang dùng, đang quay thì không bao giờ tự tải lại.
import {queue, parts} from './db.js';
import {icon} from './ui.js';

const sw = navigator.serviceWorker;
/** Còn video chờ tải hoặc đoạn đang quay dở (kể cả ở cửa sổ khác, tài khoản khác trên máy này) */
export async function videosLeft() {
  try { return (await queue.all()).length + (await parts.keys()).length; } catch { return 1; } // không đọc được: coi như còn, để lần sau
}
/** busy(): trang này đang dở việc (quay, tải lên, mở camera, đang nhập) */
export function watchUpdates(busy = () => false) {
  if (!sw) return;
  const had = !!sw.controller;
  let want = true, reg = null, reloading = false; // want: trang vừa được làm mới, chờ đủ điều kiện là đổi bản
  const reload = () => { if (!reloading) { reloading = true; location.reload(); } };
  const ready = async () => !busy() && !(await videosLeft());
  const go = async () => {
    const w = reg?.waiting;
    if (!w || !had) return false;
    if (want && await ready()) { w.postMessage('skip'); return true; }
    note(want);
    return false;
  };
  const note = async w => {
    if (document.querySelector('.banner') || Date.now() - (note.t || 0) < 30 * 60e3 || document.querySelector('.auth')) return;
    note.t = Date.now();
    const n = await videosLeft(), b = document.createElement('div');
    b.className = 'banner';
    b.innerHTML = `${icon('refresh')}<span class="grow">Có bản mới. ${n ? 'App tự cập nhật khi tải hết video và bạn làm mới trang' : w ? 'App tự cập nhật khi bạn làm xong việc đang mở' : 'Làm mới trang để cập nhật'}</span>`;
    document.body.appendChild(b);
    setTimeout(() => b.remove(), 8000);
  };
  // cửa sổ khác vừa đổi bản: trang này chỉ tải lại khi đang rảnh
  let later = false;
  sw.addEventListener('controllerchange', async () => { if (!had) return; if (await ready()) reload(); else later = true; });
  setInterval(async () => { if (later ? await ready() : false) reload(); else if (want && reg?.waiting) go(); }, 10e3);
  sw.register('sw.js').then(r => {
    reg = r;
    const seen = w => w?.addEventListener('statechange', () => { if (w.state === 'installed') go(); });
    seen(r.installing);
    r.addEventListener('updatefound', () => seen(r.installing));
    if (r.waiting) go();
    const check = () => { if (navigator.onLine) r.update().catch(() => {}); };
    check();
    // mở trang quá 2 phút rồi mới có bản mới: chờ lần làm mới sau
    setTimeout(() => { if (!r.waiting && !r.installing) want = false; }, 120e3);
    setInterval(check, 5 * 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  }).catch(() => {});
  /** Nút Làm mới: hỏi bản mới, đủ điều kiện thì đổi ngay. force: bản bắt buộc do quản trị đặt */
  watchUpdates.now = async force => {
    if (!reg) { if (force) reload(); return; }
    want = true;
    await reg.update().catch(() => {});
    const w = reg.installing;
    if (w) await new Promise(res => { w.addEventListener('statechange', () => { if (w.state !== 'installing') res(); }); setTimeout(res, 25000); });
    if (force) { if (reg.waiting) { later = true; reg.waiting.postMessage('skip'); setTimeout(reload, 3000); } else reload(); return; }
    await go();
  };
}
