// Nhắc đơn chưa tải lên: báo máy chủ số video còn trên máy lúc tắt app, nhận thông báo, báo quản lý máy nào còn sót
import {$, esc, fmtDateTime} from './util.js';
import {icon, toast, confirmBox} from './ui.js';
import {call as api, isScriptUrl} from './api.js';
import {session, deviceId, deviceName, isStaff} from './store.js';
import {uploader} from './uploader.js';
import {rig} from './rig.js';
import {license, cloudUrlOf} from './license.js';

// cửa hàng loại cũ (máy chủ Google riêng): phần nhắc vẫn do máy chủ đám mây lo, đơn và video không đi qua đó
const old = s => !s.cloud && !!cloudUrlOf() && isScriptUrl(s.url || '');
const ready = () => { const s = session.get(); return !!s?.key && (s.cloud ? !!license.lic?.live : old(s)); };
const extra = s => s.cloud ? {shop: s.shopId} : {gas: s.url, ...(s.hosted ? {shop: s.shopId} : {})};
const call = (a, body = {}, o = {}) => { const s = session.get(); return api(a, {...body, ...extra(s)}, s.cloud ? o : {...o, url: cloudUrlOf()}); };
const sid = s => s?.shopId || s?.url;
const SK = 'qd_pend_sent'; // các cửa hàng đang được máy chủ ghi là "máy này còn video"
const sentList = () => { try { return JSON.parse(localStorage.getItem(SK) || '[]'); } catch { return []; } };
const sent = () => sentList().includes(sid(session.get()));
const mark = (id, on) => localStorage.setItem(SK, JSON.stringify([...sentList().filter(x => x !== id), ...(on ? [id] : [])]));

/** Các đơn còn trên máy: đang chờ tải + đang quay dở */
function left() {
  const rec = rig.list.filter(s => s.state === 'recording' && s.order).map(s => ({code: s.order.code, start: s.order.start}));
  return [...uploader.items, ...rec];
}
function payload(hid) {
  const l = left();
  return {deviceId: deviceId(), deviceName: deviceName(), n: l.length, codes: l.slice(0, 20).map(i => i.code), oldest: l.length ? Math.min(...l.map(i => i.start)) : 0, hid: hid ? 1 : 0};
}
/** beacon: app sắp tắt, trình duyệt vẫn gửi nốt sau khi trang đóng */
async function report(hid, beacon) {
  if (!ready()) return;
  const s = session.get();
  if (!beacon) { await uploader.refresh().catch(() => {}); if (sid(session.get()) !== sid(s)) return; }
  const p = payload(hid);
  if (!p.n && !sent()) return;
  if (beacon && navigator.sendBeacon) {
    const ok = navigator.sendBeacon(s.cloud ? s.url : cloudUrlOf(), new Blob([JSON.stringify({action: 'pendSet', key: s.key, ...extra(s), ...p})], {type: 'text/plain;charset=utf-8'}));
    if (ok) { if (p.n) mark(sid(s), true); return; } // về 0 thì để lần báo có trả lời xóa dấu
  }
  try {
    await call('pendSet', p, {timeout: 20000});
    mark(sid(s), p.n > 0);
  } catch { /* lần sau báo lại */ }
}
let timer = 0;
const soon = () => { clearTimeout(timer); timer = setTimeout(() => report(false), 3000); };
// bình thường không gửi gì: chỉ báo khi rời app, khi chờ lâu, và khi đã tải hết
uploader.addEventListener('change', () => { if (!uploader.count && sent()) soon(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { report(true, true); alive(); } else if (sent()) soon(); });
// thu nhỏ cửa sổ trên máy tính: app vẫn chạy và vẫn tải -> báo là còn mở. Điện thoại tắt app thì hẹn giờ này không chạy
let aliveT = 0;
const alive = () => { clearTimeout(aliveT); aliveT = setTimeout(() => { if (document.hidden && sent()) report(false); }, 60e3); };
window.addEventListener('pagehide', () => report(true, true));
setInterval(() => { if (uploader.count && navigator.onLine) report(false); }, 5 * 60e3);

// ---------------------------------------------------------------- nhận thông báo trên máy này
const canPush = () => 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator;
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const PK = 'qd_push_on';
const sig = () => { const s = session.get(); return [sid(s), s.role, s.account?.name || '', (s.key || '').slice(0, 8)].join('|'); };
const toKey = k => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export function pushState() {
  if (!ready()) return 'none';
  if (!canPush()) return ios() ? 'install' : 'none';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && localStorage.getItem(PK) === sig() ? 'on' : 'off';
}
export async function pushOn() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Bạn chưa cho phép thông báo');
  await subscribe();
}
async function subscribe() {
  const reg = await navigator.serviceWorker.ready;
  const {key} = await call('pushKey');
  let sub = await reg.pushManager.getSubscription();
  const same = sub && sub.options?.applicationServerKey && String(new Uint8Array(sub.options.applicationServerKey)) === String(toKey(key));
  if (sub && !same) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: toKey(key)});
  await call('pushSub', {deviceId: deviceId(), sub: sub.toJSON()});
  localStorage.setItem(PK, sig());
  localStorage.setItem('qd_push_t', Date.now());
}
/** Cửa hàng loại cũ vừa đổi mật khẩu / sửa chi nhánh: máy khác của quản lý phải xác nhận lại */
export async function pendReset(pass) {
  const s = session.get();
  if (!s || s.cloud || !ready()) return;
  try { await call('oldReset', {deviceId: deviceId(), pass: pass ? 1 : 0}); if (localStorage.getItem(PK)) await subscribe(); } catch { /* quá 14 ngày không mở lại app thì cũng tự thôi nhận */ }
}
/** Đăng xuất: báo số video còn lại, thôi nhận tin dành cho quản lý trên máy này */
export async function pendLogout() {
  if (!ready()) return;
  await Promise.race([Promise.all([report(true), localStorage.getItem(PK) ? call('pushSub', {deviceId: deviceId(), out: 1}).catch(() => {}) : 0]), new Promise(r => setTimeout(r, 4000))]);
  if (localStorage.getItem(PK)) localStorage.setItem(PK, ''); // lần đăng nhập sau tự đăng ký lại
}

// ---------------------------------------------------------------- máy nào còn đơn chưa tải: chủ, quản lý; nhân viên thấy của chi nhánh mình để nhắc nhau
let items = [], seen = '', pullAt = 0;
async function pull(e) {
  if (!ready() || document.hidden || !navigator.onLine) return;
  if (isStaff() && e && !e.detail?.force && Date.now() - pullAt < (lost().length ? 50e3 : 5 * 60e3)) return; // nhiều máy nhân viên: hỏi thưa cho nhẹ máy chủ; đang có máy sót thì hỏi mỗi phút để dòng báo mau mất
  pullAt = Date.now();
  try { items = (await call('pendList', {}, {timeout: 20000})).items; } catch { return; }
  draw();
}
/** Máy đã tắt app mà còn đơn; máy đang mở app thì vẫn đang tải, không cần báo */
const lost = () => ready() ? items.filter(x => x.shut && x.dev !== deviceId()) : [];
export function pendBar() {
  const l = lost();
  if (!l.length) return '';
  const n = l.reduce((a, x) => a + x.n, 0);
  if (isStaff()) return `Máy của ${l.slice(0, 3).map(x => `<b>${esc(x.who)}</b> còn <b>${x.n} đơn</b>`).join(', ')}${l.length > 3 ? ` và ${l.length - 3} máy khác` : ''} chưa tải lên mà app đã tắt. Nhắc giúp để mở lại app nhé.`;
  return `<b>${l.length === 1 ? 'Máy của ' + esc(l[0].who) : l.length + ' máy'}</b> còn <b>${n} đơn chưa tải lên</b> mà app đã tắt. <a href="#/tong-quan"><b>Xem</b></a>`;
}
export function pendCard() {
  const l = lost();
  if (!l.length) return '';
  return `<div class="card mb" id="pendCard"><div class="card-head">${icon('cloud')}<h3 class="grow">Máy còn đơn chưa tải lên</h3></div>
    <div class="card-body" style="padding-top:4px;padding-bottom:8px"><div class="list">${l.map(x => `<div class="list-item"><div class="ico-box" style="color:var(--warn)">${icon('phone')}</div>
      <div class="grow" style="min-width:0"><div><b>${esc(x.who)}</b> · còn <b>${x.n} đơn</b></div>
        <div class="xs faint">${esc([x.branch, x.name].filter(Boolean).join(' · '))} · tắt app lúc ${fmtDateTime(x.t)}</div>
        <div class="xs mono" style="overflow-wrap:anywhere">${esc(x.codes.slice(0, 6).join(', '))}${x.n > 6 ? ` và ${x.n - Math.min(6, x.codes.length)} đơn khác` : ''}</div></div>
      <button class="btn sm" data-pdrop="${esc(x.dev)}">Bỏ qua</button></div>`).join('')}</div>
      <p class="small muted mt-s">Video vẫn nằm trong các máy này. Mở lại app trên đúng máy đó, đúng tài khoản cửa hàng, giữ app mở tới khi báo "Đã lưu hết".</p></div></div>`;
}
document.addEventListener('click', async e => {
  const b = e.target.closest?.('[data-pdrop]');
  if (!b) return;
  if (!(await confirmBox('Thôi nhắc máy này? Dùng khi máy đã mất hoặc không cần các video đó nữa. Video trên máy (nếu còn) không bị xóa.', {ok: 'Bỏ qua'}))) return;
  try { items = (await call('pendList', {drop: b.dataset.pdrop})).items; draw(); } catch (x) { toast(x.message, 'bad'); }
});
export const events = new EventTarget();
function draw() {
  const now = JSON.stringify(lost().map(x => [x.dev, x.n, x.codes]));
  if (now === seen) return;
  seen = now;
  events.dispatchEvent(new Event('change'));
}
window.addEventListener('qd:refresh', pull);

/** Gọi sau khi đăng nhập / máy chủ trả lời xong */
export function pendStart() {
  if (!ready()) return;
  if (sent()) soon();
  else if (!session.get().cloud && isStaff()) call('pushKey').catch(() => {}); // xác nhận sẵn, lúc tắt app báo được ngay
  if (canPush() && Notification.permission === 'granted' && localStorage.getItem(PK) !== null && (localStorage.getItem(PK) !== sig() || ((!session.get().cloud || isStaff()) && Date.now() - (+localStorage.getItem('qd_push_t') || 0) > 12 * 36e5))) subscribe().catch(() => {});
  items = []; draw(); pull();
  setTimeout(askBar, 6000); // sau thẻ mời cài app
}

// ---------------------------------------------------------------- mời bật thông báo
function askBar() {
  const slot = document.getElementById('instSlot');
  if (!slot || slot.querySelector('.ask-push, .inst-bar:not([hidden])') || pushState() !== 'off' || (Notification.permission === 'granted' && localStorage.getItem(PK) !== null) || Date.now() - (+localStorage.getItem('qd_push_later') || 0) < 3 * 864e5) return;
  const el = document.createElement('div');
  el.className = 'inst-bar ask-push';
  el.innerHTML = `<span class="ico-box">${icon('bell')}</span><div class="grow"><b>Bật nhắc đơn chưa tải lên</b><div class="xs">Lỡ tắt app khi chưa tải xong, điện thoại sẽ nhắc bạn</div></div>
    <button class="btn sm pri" data-i>Bật</button><button class="btn icon sm ghost" data-l aria-label="Để sau">${icon('x', 's')}</button>`;
  el.querySelector('[data-i]').onclick = async e => {
    e.currentTarget.disabled = true;
    try { await pushOn(); toast('Đã bật thông báo'); } catch (x) { toast(x.message, 'warn', 5000); }
    localStorage.setItem('qd_push_later', Date.now()); el.remove();
  };
  el.querySelector('[data-l]').onclick = () => { localStorage.setItem('qd_push_later', Date.now()); el.remove(); };
  slot.appendChild(el);
}
const khac = () => isStaff() ? ' Người cùng chi nhánh còn đơn chưa tải thì máy này cũng được báo để nhắc nhau.' : ' Tài khoản quản lý còn được báo khi máy khác còn đơn chưa tải.';
/** Thẻ trong Cài đặt → Hỗ trợ */
export function pushCard(box) {
  const st = pushState();
  if (!box || st === 'none') return;
  const say = {on: 'Đang bật trên máy này. Lỡ tắt app khi còn đơn chưa tải lên, máy sẽ nhận thông báo nhắc mở lại.' + khac(),
    off: 'Bật để máy này được nhắc khi lỡ tắt app mà còn đơn chưa tải lên.' + khac(),
    install: 'Trên iPhone: cài app ra màn hình chính rồi mở app từ đó thì mới nhận được thông báo (cần iOS 16.4 trở lên).',
    denied: 'Thông báo đang bị chặn. Vào Cài đặt của điện thoại → Thông báo → Quay Đơn (hoặc trình duyệt) → Cho phép.'}[st];
  box.innerHTML = `<div class="card mb"><div class="card-head"><h3>Nhắc đơn chưa tải lên</h3></div><div class="card-body"><p class="small muted">${say}</p>
    ${st === 'on' ? `<button class="btn" data-try>${icon('bell')}Gửi thử</button>` : st === 'off' ? `<button class="btn pri" data-on>${icon('bell')}Bật thông báo</button>` : ''}</div></div>`;
  const go = (q, f) => { const b = $(q, box); if (b) b.onclick = async () => { b.disabled = true; try { await f(); } catch (e) { toast(e.message, 'bad', 5000); } if (b.isConnected) b.disabled = false; }; };
  go('[data-on]', async () => { await pushOn(); toast('Đã bật thông báo'); document.querySelector('.ask-push')?.remove(); pushCard(box); });
  go('[data-try]', async () => { await call('pushTest', {deviceId: deviceId()}); toast('Đã gửi, chờ vài giây'); });
}

// bấm vào thông báo khi app đang mở: chuyển trang, không tải lại
navigator.serviceWorker?.addEventListener('message', e => { const h = e.data?.go && new URL(e.data.go).hash; if (h) location.hash = h; });
