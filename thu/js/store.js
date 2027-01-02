// Cài đặt: lưu trên thiết bị (localStorage) và đồng bộ theo tài khoản lên máy chủ (sync.js)
import {uid} from './util.js';

export const APP = {
  name: 'Ứng dụng quay và quản lý đơn',
  short: 'Quay Đơn',
  version: '5.5.3',
  // Thông tin nhà cung cấp hiển thị ở mục Hỗ trợ (để trống thì ẩn)
  vendor: {name: '', phone: '', zalo: '', email: '', web: ''},
};

const K = 'qd_';
const read = (k, d) => { try { const v = localStorage.getItem(K + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const write = (k, v) => localStorage.setItem(K + k, JSON.stringify(v));

// ---------------------------------------------------------------- mức chất lượng video
export const QUALITY_PRESETS = {
  tiny: {label: 'Siêu nhẹ', hint: 'Mạng rất yếu · vẫn đọc rõ mã trên tem', quality: '480', fps: 12, bitrate: 400},
  light: {label: 'Nhẹ', hint: 'Mạng 4G hoặc wifi yếu', quality: '480', fps: 15, bitrate: 650},
  balanced: {label: 'Cân bằng', hint: 'Khuyên dùng · đủ rõ khi khiếu nại', quality: '720', fps: 15, bitrate: 1000},
  sharp: {label: 'Nét', hint: 'Wifi mạnh', quality: '720', fps: 24, bitrate: 1600},
  max: {label: 'Rất nét', hint: 'Cáp quang mạnh · tốn dung lượng', quality: '1080', fps: 24, bitrate: 3000},
};
/** Cửa hàng loại mới: chủ cửa hàng chọn một mức cho mọi máy (máy chủ giữ, khớp SHOP_VIDEO trong cloud/src/index.js) */
export const SHOP_VIDEO = {
  480: {label: 'Nhẹ', hint: 'Mạng yếu', bitrate: 650},
  720: {label: 'Cân bằng', hint: 'Khuyên dùng', bitrate: 1000},
  1080: {label: 'Rất nét', hint: 'Wifi mạnh, tốn dung lượng gấp đôi', bitrate: 2000},
};
/** Ước tính MB cho mỗi phút video */
export const mbPerMin = kbps => kbps * 60 / 8 / 1000 + 0.3;

// ---------------------------------------------------------------- phiên đăng nhập cửa hàng
export const session = {
  get() { return read('session', null); },
  set(s) { write('session', s); },
  patch(p) { const s = this.get(); if (s) write('session', {...s, ...p}); },
  clear() { localStorage.removeItem(K + 'session'); },
};

// ---------------------------------------------------------------- tài khoản đã lưu trên thiết bị (đăng xuất vẫn còn)
// {id, url, shopName, role, name, station, key?, at}
export const accounts = {
  list() { return read('accounts', []).sort((a, b) => b.at - a.at); },
  save(a) {
    const id = (a.shopId && a.hosted ? 'h:' + a.shopId : a.url) + '|' + (a.role === 'staff' ? 'nv:' + (a.name || '') : a.role === 'manager' ? 'cn:' + (a.branch || a.name || '') : 'ql');
    const l = this.list().filter(x => x.id !== id);
    l.unshift({...a, id, at: Date.now()});
    write('accounts', l.slice(0, 12));
  },
  remove(id) { write('accounts', this.list().filter(x => x.id !== id)); },
  forgetKey(url, key) { write('accounts', this.list().map(x => x.url === url && x.key === key ? {...x, key: ''} : x)); },
  rename(s, name) {
    const l = this.list(), same = x => s.hosted ? x.hosted && x.shopId === s.shopId : x.url === s.url;
    if (l.some(x => same(x) && x.shopName !== name)) write('accounts', l.map(x => same(x) ? {...x, shopName: name} : x));
  },
  byName(name) {
    const n = String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
    return this.list().find(x => String(x.shopName || '').trim().replace(/\s+/g, ' ').toLowerCase() === n);
  },
};

// ---------------------------------------------------------------- cửa hàng loại cũ đã chuyển sang loại mới
export const moved = {
  /** nhãn cửa hàng mới của một video quay lúc còn ở loại cũ */
  to(tag) { return read('moved', {})[tag] || ''; },
  /** đổi mọi thứ máy này nhớ về cửa hàng cũ sang mã cửa hàng mới */
  apply(old, id, s, url, name) {
    const m = read('moved', {}); m[old] = id; write('moved', m);
    // sổ đơn trùng, đơn vừa quay
    Object.keys(localStorage).forEach(k => {
      const i = k.indexOf('@' + old + '|');
      if (i < 0 || !k.startsWith(K)) return;
      const to = k.slice(0, i) + '@' + id + k.slice(i + 1 + old.length);
      if (localStorage.getItem(to) == null) localStorage.setItem(to, localStorage.getItem(k));
      localStorage.removeItem(k);
    });
    const y = read('sync', {});
    if (String(y.acc || '').startsWith(old + '|')) write('sync', {...y, acc: id + y.acc.slice(old.length)});
    const p = read('pend_sent', []);
    if (p.includes(old)) write('pend_sent', [...p.filter(x => x !== old && x !== id), id]);
    // tài khoản đã lưu trên máy
    const l = read('accounts', []), same = a => s.hosted ? a.hosted && a.shopId === s.shopId : a.url === s.url;
    const seen = new Set();
    write('accounts', l.map(a => same(a) ? {...a, url, hosted: true, cloud: true, shopId: id, shopName: name, id: 'h:' + id + '|' + a.id.split('|').slice(1).join('|')} : a).filter(a => !seen.has(a.id) && seen.add(a.id)));
  },
};

// ---------------------------------------------------------------- cài đặt của thiết bị này
const DEF = {
  deviceName: '',
  qualityPreset: 'balanced', // xem QUALITY_PRESETS
  quality: '720',        // độ phân giải video lưu: 360 | 480 | 720 | 1080
  fps: 15,
  bitrate: 1000,         // kbps
  audio: false,
  maxMin: 15,            // tự kết thúc đơn sau N phút
  photoDelayMs: 1500,    // chụp bàn giao: thấy mã rồi chờ N ms (để canh gói hàng) thì tự chụp
  photoQuality: .85,     // chất lượng ảnh JPEG bàn giao
  beep: true,           // âm bắt đầu / kết thúc ghi
  dupSound: true,        // báo động đơn trùng
  alertSound: true,      // âm cảnh báo: lỗi, quá giờ, hỏi quay lại, tải lỗi
  voice: true,           // đọc cảnh báo bằng giọng tiếng Việt
  soundVol: 'high',      // low | mid | high
  vibrate: true,
  overlay: true,
  overlayShop: true,
  defaultType: 'dong',
  confirmHits: 2,        // số lần đọc mã liên tiếp mới nhận
  minLen: 6,
  scanNear: .16,         // mã phải to cỡ này trong hình mới nhận (xem sizeOf ở scanner.js): .16 = tem cách camera khoảng 30 cm | .1 = khoảng 50 cm | 0 = thấy là nhận
  ignoreProduct: true,   // bỏ qua mã vạch sản phẩm EAN/UPC
  recentMin: 10,         // mã của đơn vừa xong trong N phút: không tự quay, hỏi "Quay lại đơn này?"
  dupWarn: true,         // đơn trùng: báo động, không quay / chụp cho tới khi bấm cho phép
  aliasSec: 6,           // các mã khác trên cùng tem trong N giây đầu = cùng đơn
  keyboardScanner: true, // nhận máy quét cầm tay (USB/Bluetooth)
  helperUrl: 'http://127.0.0.1:8787',
  theme: 'light',        // mặc định sáng; người dùng tự đổi thì nhớ theo máy và theo tài khoản
  look: 'none',         // kiểu trang trí tài khoản này tự bấm chọn: none | hong | dao | mai (xem skin.js)
  stations: null,        // [{id, name, enabled, source:{kind:'device'|'ip', ...}}]
};

// cấu hình do nhà cung cấp đặt từ xa (ghi đè cài đặt trên thiết bị)
let forced = {};
export function setForced(c) { forced = c && typeof c === 'object' ? c : {}; }
export const isForced = k => k in forced;

// cài đặt chỉ thuộc về thiết bị này (không đồng bộ theo tài khoản)
export const DEVICE_KEYS = ['deviceName'];
// cài đặt chung của cả cửa hàng (quản lý đặt, mọi tài khoản dùng chung)
export const SHARED_KEYS = ['carrierRules', 'flagLabels'];
const hooks = [];
export const onSettingChange = fn => hooks.push(fn);

export const settings = {
  get(k) { if (k in forced) return forced[k]; const all = read('settings', {}); return k in all ? all[k] : DEF[k]; },
  set(k, v, {silent = false} = {}) {
    const all = read('settings', {});
    if (JSON.stringify(all[k]) === JSON.stringify(v)) return;
    all[k] = v; write('settings', all);
    if (!silent) hooks.forEach(fn => { try { fn(k, v); } catch { /* bỏ qua */ } });
  },
  all() { return {...DEF, ...read('settings', {}), ...forced}; },
  raw() { return read('settings', {}); },
  /** thay toàn bộ cài đặt (dữ liệu tải về từ tài khoản), giữ cài đặt riêng của thiết bị */
  replace(obj, keep = DEVICE_KEYS) {
    const cur = read('settings', {}), next = {...obj};
    keep.forEach(k => { if (k in cur) next[k] = cur[k]; else delete next[k]; });
    write('settings', next);
  },
};

export function deviceName() {
  let n = settings.get('deviceName');
  if (!n) {
    const ua = navigator.userAgent;
    const kind = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Máy tính' : /Mac/.test(ua) ? 'Mac' : 'Thiết bị';
    n = `${kind} ${uid().slice(0, 4).toUpperCase()}`;
    settings.set('deviceName', n);
  }
  return n;
}

export function deviceId() {
  let id = localStorage.getItem(K + 'device_id');
  if (!id) { id = (crypto.randomUUID ? crypto.randomUUID() : uid() + uid() + uid()); localStorage.setItem(K + 'device_id', id); }
  return id;
}

/** Vai trò: owner = quản lý cửa hàng, manager = quản lý chi nhánh, staff = nhân viên */
export const role = () => session.get()?.role || 'owner';
export const isStaff = () => role() === 'staff';
export const isManager = () => role() === 'manager';
export const isOwner = () => role() === 'owner';
/** Quản lý (cửa hàng hoặc chi nhánh): xem tổng quan, quản lý nhân viên, xóa đơn, gắn cờ */
export const canManage = () => !isStaff();
export const hasFeature = f => !!session.get()?.features?.[f];
/** Tài khoản quản lý cửa hàng có chi nhánh = quản lý tất cả chi nhánh, không quay đơn (quay bằng tài khoản chi nhánh / nhân viên) */
/** Chụp ảnh bàn giao ĐVVC: máy chủ đám mây luôn có; máy chủ Google cần bản mới (biết loại đơn 'giao') */
export const PHOTO_VER = {hosted: 8, script: 10};
export const canPhoto = () => { const s = session.get(); if (!s) return false; return !!s.cloud || (s.scriptVersion || 0) >= (s.hosted ? PHOTO_VER.hosted : PHOTO_VER.script); };
export const canRecord = () => !(isOwner() && (session.get()?.branches || []).length > 0);

// camera nào chạy trên thiết bị này: danh sách camera đồng bộ theo tài khoản, còn việc bật camera trên máy nào là của từng máy
// Mỗi camera hiện bằng tên người đóng (không còn khái niệm "bàn"); tên nội bộ chỉ để phân biệt camera.
export const camLabel = st => (st?.staff || '').trim() || String(st?.name || 'Camera').replace(/^bàn\b/i, 'Camera');
const devOn = () => read('dev_on', {});
export function stationOn(st) {
  if (isStaff()) return true;
  const v = devOn()[st.id];
  if (v != null) return !!v;
  return st.enabled !== false && (!st.dev || st.dev === deviceId());
}
export function setStationOn(id, on) { const m = devOn(); m[id] = !!on; write('dev_on', m); }

export function stations() {
  let s = settings.get('stations');
  const acc = isStaff() ? session.get().account : null;
  if (acc) {
    // tài khoản nhân viên: đúng 1 camera mang tên nhân viên, tên do quản lý đặt
    const base = Array.isArray(s) && s[0] ? s[0] : null;
    const one = {id: base?.id || uid(), type: base?.type || settings.get('defaultType'),
      source: base?.source || {kind: 'device', deviceId: '', facing: 'environment', label: 'Camera sau'},
      name: acc.station || acc.name, staff: acc.name, enabled: true};
    if (!Array.isArray(s) || s.length !== 1 || JSON.stringify(s[0]) !== JSON.stringify(one)) settings.set('stations', [one]);
    return [one];
  }
  if (!Array.isArray(s) || !s.length) {
    s = [{id: uid(), name: 'Camera 1', enabled: true, dev: deviceId(), type: settings.get('defaultType'), source: {kind: 'device', deviceId: '', facing: 'environment', label: 'Camera sau'}}];
    settings.set('stations', s);
  }
  return s;
}
export function saveStations(list) { settings.set('stations', list); }

// Sổ nhớ trên máy (mã đã quay, đã chụp, vừa tải lên) tách riêng từng cửa hàng, từng chi nhánh:
// nhiều cửa hàng đăng nhập chung một máy thì đơn của nơi này không bị báo trùng ở nơi khác
export const bookTag = () => {
  const s = session.get() || {};
  return String(s.shopId || s.url || '') + '|' + (s.role === 'staff' || s.role === 'manager' ? s.account?.branch || '' : '');
};
export const book = {
  get(k, d) { return read(k + '@' + bookTag(), d); },
  set(k, v) { write(k + '@' + bookTag(), v); },
};
// sổ cũ (tới 5.0.7) ghi lẫn mọi cửa hàng, không biết mã nào của ai: bỏ. Đơn trùng thật vẫn được máy chủ báo
['done_codes', 'recent_codes', 'recent_done', 'handover'].forEach(k => localStorage.removeItem(K + k));

// đơn tải lên gần đây trên thiết bị này (để xem khi mất mạng)
export const recent = {
  list() { return book.get('recent_done', []); },
  add(it) { const l = this.list(); l.unshift(it); book.set('recent_done', l.slice(0, 50)); },
  drop(ids) { const l = this.list(), k = l.filter(x => !ids.has(x.id)); if (k.length !== l.length) book.set('recent_done', k); },
};

// mã đã quay trên thiết bị này trong 60 ngày (để báo đơn trùng ngay, không cần mạng)
export const doneCodes = {
  get() { return book.get('done_codes', {}); },
  add(codes, t = Date.now()) {
    const m = this.get();
    codes.forEach(c => { m[c] = t; });
    const keys = Object.keys(m);
    const cut = t - 60 * 864e5;
    for (const k of keys) if (m[k] < cut) delete m[k];
    const left = Object.keys(m);
    if (left.length > 8000) left.sort((a, b) => m[a] - m[b]).slice(0, left.length - 8000).forEach(k => delete m[k]);
    book.set('done_codes', m);
  },
  /** ghi nhớ mã mà máy khác đã quay (giữ nguyên thời điểm quay) */
  note(k, t) { const m = this.get(); if (!m[k]) { m[k] = t; book.set('done_codes', m); } },
};

// mã của các đơn vừa xong (để không tạo đơn mới khi tem cũ còn trên bàn)
export const recentCodes = {
  get() { return book.get('recent_codes', {}); },
  save(v) { book.set('recent_codes', v); },
};
