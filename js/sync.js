// Đồng bộ cấu hình theo TÀI KHOẢN: đăng nhập máy nào cũng có đúng cấu hình của mình.
// - Cấu hình riêng của tài khoản (bàn, camera, chất lượng, âm thanh, quét mã…) lưu trên máy chủ cửa hàng.
// - Cấu hình chung của cửa hàng (quy tắc đơn vị vận chuyển, nhãn cờ) do quản lý đặt, mọi tài khoản dùng chung.
// - Tên thiết bị và việc bật bàn nào trên máy nào vẫn là của từng máy.
import {settings, session, isStaff, deviceId, onSettingChange, DEVICE_KEYS, SHARED_KEYS} from './store.js';
import {call} from './api.js';

const META = 'qd_sync';
const readMeta = () => { try { return JSON.parse(localStorage.getItem(META) || '{}'); } catch { return {}; } };
const writeMeta = m => localStorage.setItem(META, JSON.stringify(m));

const enabled = () => { const s = session.get(); return !!(s?.key && s.features?.prefs); };
/** tài khoản đang đăng nhập (cấu hình trên máy đang là của tài khoản nào) */
function accKey() {
  const s = session.get();
  if (!s) return '';
  const who = s.role === 'staff' ? 'nv:' + (s.account?.name || '') : s.role === 'manager' ? 'cn:' + (s.account?.branch || '') : 'ql';
  return (s.shopId || s.url) + '|' + who;
}

export const events = new EventTarget();
let timer = null, busy = false, again = false;

function ownPrefs() {
  const all = settings.raw(), out = {};
  for (const [k, v] of Object.entries(all)) if (!DEVICE_KEYS.includes(k) && !SHARED_KEYS.includes(k)) out[k] = v;
  return out;
}
function sharedPrefs() {
  const all = settings.raw(), out = {};
  SHARED_KEYS.forEach(k => { if (k in all) out[k] = all[k]; });
  return out;
}

// thay đổi trên máy này -> đánh dấu và gửi lên sau 1,5 giây
onSettingChange(k => {
  if (DEVICE_KEYS.includes(k) || !enabled()) return;
  const m = readMeta();
  if (m.acc !== accKey()) return; // chưa tải cấu hình của tài khoản này về
  if (SHARED_KEYS.includes(k)) { if (isStaff()) return; m.sharedDirty = true; }
  else { m.dirty = true; m.t = Date.now(); }
  writeMeta(m);
  schedule();
});

function schedule(ms = 1500) {
  clearTimeout(timer);
  timer = setTimeout(() => push().catch(() => {}), ms);
}

export async function push() {
  if (!enabled()) return;
  if (busy) { again = true; return; }
  const m = readMeta();
  if (m.acc !== accKey() || (!m.dirty && !m.sharedDirty)) return;
  busy = true;
  try {
    const body = {};
    if (m.dirty) { body.prefs = ownPrefs(); body.t = m.t || Date.now(); }
    if (m.sharedDirty && !isStaff()) body.shared = sharedPrefs();
    const r = await call('prefsSet', body, {timeout: 30000});
    const n = readMeta();
    if (m.dirty && n.t === m.t) { n.dirty = false; n.t = r.t || n.t; }
    if (m.sharedDirty) { n.sharedDirty = false; if (r.sharedT) n.sharedT = r.sharedT; }
    writeMeta(n);
  } catch { schedule(30000); } finally {
    busy = false;
    if (again) { again = false; schedule(300); }
  }
}

/** tài khoản chưa từng chọn giao diện sáng / tối: giữ lựa chọn đang có trên máy này */
const keepTheme = (next, local) => { if (!('theme' in next) && 'theme' in local) next.theme = local.theme; };

/** gộp bàn của máy này vào cấu hình tài khoản (lần đồng bộ đầu tiên, không mất bàn đã cài) */
function mergeStations(server, local) {
  const sv = Array.isArray(server) ? server : [];
  const lc = (Array.isArray(local) ? local : []).map(s => s.dev ? s : {...s, dev: deviceId()});
  if (!sv.length) return lc;
  const ids = new Set(sv.map(s => s.id));
  const names = new Set(sv.map(s => String(s.name || '').trim().toLowerCase()));
  return sv.concat(lc.filter(s => !ids.has(s.id) && !names.has(String(s.name || '').trim().toLowerCase())));
}

/**
 * Tải cấu hình của tài khoản về. Trả về true nếu cấu hình trên máy đã thay đổi.
 */
export async function pull() {
  if (!enabled()) return false;
  if (busy) return false;
  const d = await call('prefsGet', {}, {timeout: 30000});
  const m = readMeta(), key = accKey();
  let changed = false;
  if (m.acc !== key) {
    // máy này vừa đổi sang tài khoản khác, hoặc lần đầu đồng bộ
    const first = !m.acc;
    const local = settings.raw();
    if (d.prefs) {
      const next = {...d.prefs};
      if (first && !isStaff()) next.stations = mergeStations(d.prefs.stations, local.stations);
      SHARED_KEYS.forEach(k => { if (k in local) next[k] = local[k]; });
      keepTheme(next, local);
      settings.replace(next);
      changed = true;
      writeMeta({acc: key, t: d.t, dirty: first && JSON.stringify(next.stations) !== JSON.stringify(d.prefs.stations), sharedT: 0});
    } else {
      // tài khoản chưa có cấu hình trên máy chủ: lấy cấu hình hiện tại của máy này làm cấu hình tài khoản
      // (kiểu trang trí của người dùng trước trên máy này thì không lấy theo)
      if (!first && 'look' in local) { const con = settings.raw(); delete con.look; settings.replace(con); changed = true; }
      if (Array.isArray(local.stations) && !isStaff()) settings.set('stations', mergeStations(null, local.stations), {silent: true});
      writeMeta({acc: key, t: Date.now(), dirty: true, sharedT: 0});
    }
  } else if (d.prefs && d.t > (m.t || 0) && !m.dirty) {
    const next = {...d.prefs};
    const local = settings.raw();
    SHARED_KEYS.forEach(k => { if (k in local) next[k] = local[k]; });
    keepTheme(next, local);
    if (JSON.stringify(ownPrefs()) !== JSON.stringify(d.prefs)) { settings.replace(next); changed = true; }
    writeMeta({...m, t: d.t});
  }
  // cấu hình chung của cửa hàng
  const n = readMeta();
  if (d.shared && (d.sharedT || 0) > (n.sharedT || 0) && !n.sharedDirty) {
    const all = settings.raw();
    let ch = false;
    SHARED_KEYS.forEach(k => {
      if (k in d.shared && JSON.stringify(all[k]) !== JSON.stringify(d.shared[k])) { all[k] = d.shared[k]; ch = true; }
    });
    if (ch) { settings.replace(all, []); changed = true; }
    n.sharedT = d.sharedT;
    writeMeta(n);
  } else if (!d.sharedT && !isStaff() && Object.keys(sharedPrefs()).length && !n.sharedDirty) {
    // cửa hàng chưa có cấu hình chung: đưa quy tắc của máy quản lý này lên
    n.sharedDirty = true; writeMeta(n);
  }
  if (readMeta().dirty || readMeta().sharedDirty) schedule(500);
  if (changed) events.dispatchEvent(new Event('change'));
  return changed;
}

/** đăng xuất / đổi tài khoản: gửi nốt thay đổi chưa gửi */
export async function flush() { clearTimeout(timer); await push().catch(() => {}); }
