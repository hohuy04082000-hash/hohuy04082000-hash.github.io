// Lưu cài đặt trên thiết bị (localStorage)
import {uid} from './util.js';

export const APP = {
  name: 'Ứng dụng quay và quản lý đơn',
  short: 'Quay Đơn',
  version: '2.1.1',
  // Thông tin nhà cung cấp hiển thị ở mục Hỗ trợ (để trống thì ẩn)
  vendor: {name: '', phone: '', zalo: '', email: '', web: ''},
};

const K = 'qd_';
const read = (k, d) => { try { const v = localStorage.getItem(K + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const write = (k, v) => localStorage.setItem(K + k, JSON.stringify(v));

// ---------------------------------------------------------------- phiên đăng nhập cửa hàng
export const session = {
  get() { return read('session', null); },
  set(s) { write('session', s); },
  patch(p) { const s = this.get(); if (s) write('session', {...s, ...p}); },
  clear() { localStorage.removeItem(K + 'session'); },
};

// ---------------------------------------------------------------- cài đặt của thiết bị này
const DEF = {
  deviceName: '',
  quality: '720',        // 480 | 720 | 1080
  fps: 24,
  audio: false,
  maxMin: 15,            // tự kết thúc đơn sau N phút
  beep: true,
  vibrate: true,
  overlay: true,
  overlayShop: true,
  defaultType: 'dong',
  confirmHits: 2,        // số lần đọc mã liên tiếp mới nhận
  minLen: 6,
  ignoreProduct: true,   // bỏ qua mã vạch sản phẩm EAN/UPC
  recentMin: 10,         // bỏ qua mã của đơn vừa xong trong N phút
  aliasSec: 6,           // các mã khác trên cùng tem trong N giây đầu = cùng đơn
  keyboardScanner: true, // nhận máy quét cầm tay (USB/Bluetooth)
  helperUrl: 'http://127.0.0.1:8787',
  theme: 'auto',
  stations: null,        // [{id, name, enabled, source:{kind:'device'|'ip', ...}}]
};

// cấu hình do nhà cung cấp đặt từ xa (ghi đè cài đặt trên thiết bị)
let forced = {};
export function setForced(c) { forced = c && typeof c === 'object' ? c : {}; }
export const isForced = k => k in forced;

export const settings = {
  get(k) { if (k in forced) return forced[k]; const all = read('settings', {}); return k in all ? all[k] : DEF[k]; },
  set(k, v) { const all = read('settings', {}); all[k] = v; write('settings', all); },
  all() { return {...DEF, ...read('settings', {}), ...forced}; },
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

export function stations() {
  let s = settings.get('stations');
  if (!Array.isArray(s) || !s.length) {
    s = [{id: uid(), name: 'Bàn 1', enabled: true, type: settings.get('defaultType'), source: {kind: 'device', deviceId: '', facing: 'environment', label: 'Camera sau'}}];
    settings.set('stations', s);
  }
  return s;
}
export function saveStations(list) { settings.set('stations', list); }

// đơn tải lên gần đây trên thiết bị này (để xem khi mất mạng)
export const recent = {
  list() { return read('recent_done', []); },
  add(it) { const l = this.list(); l.unshift(it); write('recent_done', l.slice(0, 50)); },
};

// mã của các đơn vừa xong (để không tạo đơn mới khi tem cũ còn trên bàn)
export const recentCodes = {
  get() { return read('recent_codes', {}); },
  save(v) { write('recent_codes', v); },
};
