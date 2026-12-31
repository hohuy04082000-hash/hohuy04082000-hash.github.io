// Cửa hàng loại cũ (máy chủ Google) tự chuyển sang loại mới: chủ cửa hàng mở app là chuyển, các máy khác tự theo.
// Video chưa tải lên trên máy được giữ nguyên và tải sang cửa hàng mới.
import {session, accounts, deviceId, APP, moved} from './store.js';
import {call, isScriptUrl} from './api.js';
import {cloudUrlOf} from './license.js';
import {uploader, shopTag} from './uploader.js';
import {rig} from './rig.js';
import * as sync from './sync.js';

let last = 0, busy = false;
const idle = () => !rig.recordingCount && !uploader.current && !document.querySelector('.overlay') && !(document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName));
/** Trả về dữ liệu đăng nhập mới khi máy này vừa chuyển xong. 'later': chuyển được nhưng máy đang dở việc */
export async function moveCheck(start) {
  const s = session.get(), url = cloudUrlOf();
  if (busy || !s?.key || s.cloud || !url || !isScriptUrl(s.url || '') || Date.now() - last < 60e3) return false;
  busy = true; last = Date.now();
  let free;
  uploader.hold = new Promise(r => { free = r; });
  try {
    const ask = o => call('oldMove', {gas: s.url, ...(s.hosted ? {shop: s.shopId} : {shop: ''}), deviceId: deviceId(), appVersion: APP.version, ...o}, {url, key: s.key, timeout: 90000});
    if ((await ask({ask: 1})).state !== 'go') return false;
    if (!idle()) { last = 0; return 'later'; }
    await sync.flush();
    const d = await ask({});
    if (d.state !== 'ok') return false;
    // trong lúc chờ có thể đã đăng xuất, đổi tài khoản hoặc bắt đầu quay: để lần sau, máy chủ đã xong phần của nó
    const c = session.get();
    if (c?.key !== s.key || c.url !== s.url || !idle()) { last = 0; return 'later'; }
    const old = shopTag(), remember = accounts.list().some(a => a.url === s.url && a.key === s.key);
    await rig.stopAll();
    moved.apply(old, d.shopId, s, url, d.shopName);
    start(url, s.key, d, remember);
    await uploader.refresh();
    return d;
  } catch { return false; } finally { busy = false; uploader.hold = null; free(); }
}

/** Máy của chủ cửa hàng: chép nốt đơn cũ. Mất mạng, tắt app thì lần sau chép tiếp */
let pulling = false;
export async function pullOld(say) {
  const s = session.get();
  if (pulling || !s?.cloud || !s.old || s.role !== 'owner') return;
  pulling = true;
  let n = 0;
  try {
    for (let i = 0; i < 400; i++) {
      const r = await call('oldPull', {}, {timeout: 90000});
      n += r.add || 0;
      if (session.get()?.shopId !== s.shopId) return;
      if (r.done) { session.patch({old: {done: 1}}); say?.(null); break; }
      if (r.full || r.fail) { say?.(null); break; }
      say?.(r);
    }
  } catch { say?.(null); } finally { pulling = false; }
  return n;
}
