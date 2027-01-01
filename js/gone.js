// Video, ảnh đã bị quản lý xóa: mọi máy của cửa hàng quên mã đó đi, quét lại không báo trùng.
// Máy chủ giữ lịch sử xóa. Máy chỉ hỏi thêm khi biết có lần xóa mới (login trả về goneT) hoặc khi vừa báo trùng.
import {book, bookTag, recentCodes, recent, session, hasFeature, canManage} from './store.js';
import {handed} from './handover.js';
import {call} from './api.js';

const key = (type, code) => (type || 'dong') === 'dong' ? code : type + '~' + code;
const codesOf = it => [it.code, ...String(it.aliases || '').split(/\s+/)].filter(Boolean);
export const events = new EventTarget();
/** Số lần máy này biết có video, ảnh bị xóa: trang đang giữ số liệu cũ so số này để biết phải tải lại */
export const dem = {n: 0};

/** Quên các đơn này trong sổ của máy. Chỉ quên đúng lần quay đã xóa: mã còn video khác thì vẫn báo trùng */
export function quen(items) {
  if (!items.length) return;
  const done = book.get('done_codes', {}), rc = recentCodes.get(), ids = new Set(items.map(i => i.id));
  let n = 0, m = 0;
  for (const it of items) {
    for (const c of codesOf(it)) {
      const k = key(it.type, c);
      if (done[k] !== +it.start) continue;
      delete done[k]; n++;
      if (it.type !== 'giao' && rc[c]) { delete rc[c]; m++; }
    }
    if (it.type === 'giao') handed.quen(codesOf(it), +it.start);
  }
  if (n) book.set('done_codes', done);
  if (m) recentCodes.save(rc);
  recent.drop(ids); dem.n++;
  events.dispatchEvent(new CustomEvent('gone', {detail: items}));
}

let busy = null, last = 0;
/** Hỏi máy chủ các lần xóa mới rồi quên theo */
export function hoi() {
  if (busy) return busy;
  if (!hasFeature('gone') || !navigator.onLine || Date.now() - last < 2000) return Promise.resolve();
  last = Date.now();
  return busy = (async () => {
    const tag = bookTag();
    for (let i = 0; i < 20; i++) {
      const since = book.get('gone_t', 0), d = await call('gone', {since}, {timeout: 20000});
      if (tag !== bookTag()) return; // vừa đổi tài khoản
      quen(d.items);
      if (d.items.length) book.set('gone_t', d.items[d.items.length - 1].t);
      if (!d.more) break;
    }
  })().catch(() => { /* mất mạng: lần sau hỏi lại */ }).finally(() => { busy = null; });
}
/** goneT: giờ của lần xóa gần nhất, máy chủ trả kèm khi kiểm tra tài khoản */
export const biet = goneT => { if (+goneT > book.get('gone_t', 0)) hoi(); guiCho(); };

// ---- xóa video còn nằm trên máy (chưa tải lên): máy chủ chưa có đơn này nên gửi riêng một dòng lịch sử, mất mạng thì gửi sau
export function xoaCho(meta, id) {
  quen([{id, code: meta.code, aliases: meta.aliases, type: meta.type, start: meta.start}]);
  if (!hasFeature('gone')) return;
  const l = book.get('gone_cho', []);
  l.push({id: String(id), t: Date.now(), code: meta.code, aliases: meta.aliases || '', type: meta.type || 'dong', start: meta.start, end: meta.end, staff: meta.staff || ''});
  book.set('gone_cho', l.slice(-200));
  guiCho();
}
let dangGui = false;
async function guiCho() {
  const l = book.get('gone_cho', []);
  if (!l.length || dangGui || !canManage() || !session.get()?.key || !navigator.onLine) return;
  dangGui = true;
  const tag = bookTag();
  try {
    await call('goneAdd', {items: l.slice(0, 50)}, {timeout: 20000});
    if (tag === bookTag()) { const xong = new Set(l.slice(0, 50).map(x => x.id)); book.set('gone_cho', book.get('gone_cho', []).filter(x => !xong.has(x.id))); }
  } catch { /* gửi lại lần sau */ } finally { dangGui = false; }
}
