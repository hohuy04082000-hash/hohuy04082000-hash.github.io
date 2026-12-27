// Tiện ích dùng chung
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const pad = n => String(n).padStart(2, '0');
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

export const fmtDate = ms => { const d = new Date(ms); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
export const fmtTime = ms => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const fmtTimeS = ms => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
export const fmtDateTime = ms => `${fmtTime(ms)} · ${fmtDate(ms)}`;
export const fmtClock = ms => `${fmtDate(ms)} ${fmtTimeS(ms)}`;
export const fmtDur = s => {
  s = Math.max(0, Math.round(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
};
// 1 GB = 1.000 MB, cùng cách tính với giới hạn của gói, để mọi trang ra cùng một số
export const fmtBytes = b => {
  b = +b || 0;
  const [v, u] = b >= 1e9 ? [b / 1e9, 'GB'] : [b / 1e6, 'MB'];
  return `${v.toLocaleString('vi-VN', {maximumFractionDigits: u === 'GB' || v < 10 ? 1 : 0})} ${u}`;
};
export const fmtMB = mb => fmtBytes(mb * 1048576); // mb trong đơn hàng ghi theo 1.048.576 byte
export const fmtNum = n => (n || 0).toLocaleString('vi-VN');
export const relDay = ms => {
  const d = new Date(ms), t = new Date();
  const k = x => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  if (k(d) === k(t)) return 'Hôm nay';
  t.setDate(t.getDate() - 1);
  if (k(d) === k(t)) return 'Hôm qua';
  return fmtDate(ms);
};
export const safeName = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd')
  .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'don';
export const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
export const initials = name => String(name || '?').trim().split(/\s+/).slice(-2).map(w => w[0]).join('').toUpperCase();
export const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export const TYPES = {
  dong: {label: 'Đóng hàng', short: 'Đóng hàng', icon: 'package'},
  hoan: {label: 'Hàng hoàn', short: 'Hoàn', icon: 'undo'},
  kiem: {label: 'Kiểm hàng', short: 'Kiểm', icon: 'check-square'},
};
/** Ảnh bàn giao ĐVVC: không phải loại đơn quay video, chỉ để hiện nhãn */
export const PHOTO_TYPE = {label: 'Bàn giao ĐVVC', short: 'Bàn giao', icon: 'camera'};
export const typeLabel = t => t === 'giao' ? PHOTO_TYPE.label : (TYPES[t] || TYPES.dong).label;

export const isMobile = () => matchMedia('(max-width: 900px)').matches;
export const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export function copyText(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  const ta = document.createElement('textarea');
  ta.value = text; document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); } finally { ta.remove(); }
  return Promise.resolve();
}

export function download(name, content, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], {type}));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// âm báo
let actx;
export function beep(freq = 1200, dur = .18, vol = .3) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = freq; o.type = 'sine'; o.connect(g); g.connect(actx.destination);
    g.gain.setValueAtTime(vol, actx.currentTime); g.gain.exponentialRampToValueAtTime(.001, actx.currentTime + dur);
    o.start(); o.stop(actx.currentTime + dur);
  } catch { /* bỏ qua */ }
}
export const unlockAudio = () => beep(1, .01, .001);

// nhịp đồng hồ chạy cả khi cửa sổ bị ẩn (Worker không bị trình duyệt làm chậm như setTimeout)
export function makeTicker(ms, fn) {
  let w;
  try {
    w = new Worker(URL.createObjectURL(new Blob([`let t;onmessage=e=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data)}`], {type: 'text/javascript'})));
    w.onmessage = fn;
    w.postMessage(ms);
    return {set: v => w.postMessage(v), stop: () => w.terminate()};
  } catch {
    let t = setInterval(fn, ms);
    return {set: v => { clearInterval(t); t = setInterval(fn, v); }, stop: () => clearInterval(t)};
  }
}

/** Khoảng thời gian dùng chung cho Tổng quan và Đơn hàng: {from, to} (ms). 'all' = không giới hạn */
export function rangeOf(r, from, to) {
  const now = new Date();
  if (r === 'today') return {from: startOfDay()};
  if (r === 'yesterday') return {from: startOfDay(new Date(startOfDay() - 432e5)), to: startOfDay() - 1};
  if (r === '7') return {from: startOfDay() - 6 * 864e5};
  if (r === '30') return {from: startOfDay() - 29 * 864e5};
  if (r === 'month') return {from: new Date(now.getFullYear(), now.getMonth(), 1).getTime()};
  if (r === 'custom') {
    const o = {};
    if (from) o.from = new Date(from + 'T00:00:00').getTime();
    if (to) o.to = new Date(to + 'T23:59:59').getTime();
    return o;
  }
  return {};
}
