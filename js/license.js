// Bản quyền: báo về máy chủ quản lý của nhà cung cấp, nhận trạng thái, gói, tính năng, cấu hình
import {APP, session, settings, deviceName, deviceId, setForced} from './store.js';

const KEY = 'qd_license';
let serverUrl = '';
let cloudUrl = '';
let shopDir = {};

export const serverUrlOf = () => serverUrl;
/** Máy chủ đám mây (khách tự đăng ký, video lưu kho của nhà cung cấp) */
export const cloudUrlOf = () => cloudUrl;

export async function loadAppConfig() {
  let c = {};
  try {
    const r = await fetch('config.json', {cache: 'no-store'});
    c = await r.json();
    localStorage.setItem('qd_appcfg', JSON.stringify(c));
  } catch {
    try { c = JSON.parse(localStorage.getItem('qd_appcfg') || '{}'); } catch { c = {}; }
  }
  serverUrl = c.licenseServer || '';
  cloudUrl = c.cloudServer || '';
  shopDir = c.shops && typeof c.shops === 'object' ? c.shops : {};
  return c;
}

const normName = v => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
/**
 * Tìm link cửa hàng theo tên (tài khoản): danh bạ trong config.json, rồi máy chủ quản lý của nhà cung cấp.
 * Trả về {url, shopName} hoặc {many:true} / null.
 */
export async function findShopUrl(name) {
  const n = normName(name);
  for (const [k, u] of Object.entries(shopDir)) if (normName(k) === n) return {url: u, shopName: k};
  if (!serverUrl) return null;
  try {
    const r = await fetch(serverUrl, {method: 'POST', redirect: 'follow', cache: 'no-store',
      headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify({action: 'findShop', name})});
    const d = await r.json();
    if (d.ok && d.found) return {url: d.url, shopName: d.shopName};
    if (d.ok && d.many) return {many: true};
  } catch { /* không có mạng / máy chủ lỗi */ }
  return null;
}

export function cmpVersion(a, b) {
  const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

/** Số camera, số thiết bị: 0 hoặc từ 999 trở lên là không giới hạn. Hạn mức tháng (số đơn, GB): chỉ 0 là không giới hạn */
export const VO_HAN = 999;
export const voHan = (v, thang) => !(+v > 0) || (!thang && +v >= VO_HAN);
const DEFAULT_FEATURES = {maxStations: 20, maxDevices: 99, ipCamera: true, dashboard: true, export: true, share: true, audio: true};

class License extends EventTarget {
  constructor() {
    super();
    try { this.data = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { this.data = null; }
    this.error = '';
    this.apply();
  }
  get enabled() { return !!(serverUrl || cloudUrl); }
  emit() { this.dispatchEvent(new Event('change')); }

  apply() { setForced(this.enabled && this.data?.config ? this.data.config : {}); }

  async check() {
    if (!this.enabled) { this.data = null; this.apply(); this.emit(); return; }
    const s = session.get();
    if (!s?.shopId) { this.emit(); return; }
    try {
      const ua = navigator.userAgent;
      const platform = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'macOS' : 'Khác';
      const r = await fetch(s.cloud && cloudUrl ? cloudUrl : serverUrl, {
        method: 'POST', redirect: 'follow', cache: 'no-store', headers: {'Content-Type': 'text/plain;charset=utf-8'},
        body: JSON.stringify({action: 'checkin', shopId: s.shopId, shopName: s.hosted ? '' : s.shopName, ownerEmail: s.ownerEmail || '', url: s.url || '',
          appVersion: APP.version, scriptVersion: s.scriptVersion || 0, month: s.month || 0, total: s.total || 0,
          deviceId: deviceId(), deviceName: deviceName(), platform}),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Máy chủ quản lý báo lỗi');
      this.data = {...d.license, shopId: s.shopId};
      if (d.license.moved && !s.hosted) this.dispatchEvent(new CustomEvent('moved', {detail: d.license.moved}));
      localStorage.setItem(KEY, JSON.stringify(this.data));
      this.error = '';
    } catch (e) {
      this.error = e.message || String(e);
    }
    this.apply();
    this.emit();
  }

  get lic() { return this.enabled && this.data && this.data.shopId === session.get()?.shopId ? this.data : null; }

  /** Trạng thái: free | unknown | trial | active | expired | locked | pending | device | offline | script | update */
  get state() {
    if (!this.enabled) return 'free';
    const s = session.get();
    if (s && !s.shopId) return 'script';           // mã Google cũ, chưa có mã cửa hàng
    const l = this.lic;
    if (!l) return 'unknown';
    if (l.minVersion && cmpVersion(APP.version, l.minVersion) < 0) return 'update';
    if (l.status === 'locked') return 'locked';
    if (l.status === 'pending') return 'pending';
    if (l.deviceBlocked) return 'device';
    if (Date.now() - l.checkedAt > (l.graceDays || 7) * 864e5) return 'offline';
    if (l.status === 'expired' || (l.expires && Date.now() > l.expires)) return 'expired';
    return l.status;
  }
  /** Chặn toàn bộ ứng dụng? */
  get blocked() {
    const st = this.state;
    return ['locked', 'pending', 'device', 'update', 'script'].includes(st) || (st === 'expired' && this.lic?.expiredMode === 'lock') || st === 'offline';
  }
  /** Được quay video mới? */
  get canRecord() { return !this.blocked && this.state !== 'expired'; }
  feature(k) {
    const l = this.lic;
    if (!l) return DEFAULT_FEATURES[k];
    const v = l.features?.[k] ?? DEFAULT_FEATURES[k];
    return (k === 'maxStations' || k === 'maxDevices') && voHan(v) ? VO_HAN : v;
  }
  /** Thông báo của nhà cung cấp. Thông báo chung có giờ tắt (vendor.ann, máy chủ chuyển nguyên về app) thì hết giờ là ẩn */
  get message() {
    const l = this.lic, left = this.messageLeft;
    return l?.message && (left == null || left > 0) ? l.message : '';
  }
  /** Còn bao nhiêu mili giây thì tự tắt; null = không hẹn giờ */
  get messageLeft() {
    const l = this.lic, a = l?.vendor?.ann;
    return a?.until && a.text === l.message ? a.until - Date.now() : null;
  }
  /** Cửa hàng chỉ trả tiền bộ nhớ: {unl, gb, free, paid, own, until, lapsed, used, full, graceEnd, stop, sell}; null = còn tính theo gói cũ */
  get mem() { return this.lic?.mem || null; }
  get vendor() {
    const v = this.lic?.vendor;
    return v && Object.entries(v).some(([k, x]) => !['ann', 'skin', 'skinAdm'].includes(k) && x) ? v : APP.vendor;
  }
  get daysLeft() {
    const l = this.lic;
    return l?.expires ? Math.ceil((l.expires - Date.now()) / 864e5) : null;
  }
}

export const license = new License();
setInterval(() => { if (session.get()?.key) license.check(); }, 30 * 60000);
window.addEventListener('online', () => { if (session.get()?.key) license.check(); });
