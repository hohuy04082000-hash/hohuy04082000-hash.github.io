// Chụp ảnh bàn giao cho đơn vị vận chuyển: thấy mã vận đơn, chờ một nhịp cho người dùng canh gói hàng rồi tự chụp
import {settings, session, deviceName, book} from './store.js';
import {fmtClock} from './util.js';
import {detectCarrier, sameKind} from './carrier.js';

/** Khung canh gói hàng: cách mép khung hình (tỉ lệ) */
export const SAFE = {x: .06, y: .08};

/** Chụp ảnh từ nguồn camera + đóng dấu thông tin bàn giao ở dải dưới ảnh. Trả về {blob, thumb} */
export async function snap(src, w, h, info) {
  const k = Math.min(1, 1920 / Math.max(w, h));
  const cw = Math.round(w * k), ch = Math.round(h * k);
  const fs = Math.max(16, Math.round(Math.min(cw, ch) / 26));
  const band = Math.round(fs * 3.1);
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch + band;
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0, cw, ch);
  x.fillStyle = '#0b1220'; x.fillRect(0, ch, cw, band);
  x.fillStyle = '#16a34a'; x.fillRect(0, ch, Math.round(fs * .35), band);
  const font = (wt, k2) => `${wt} ${Math.round(fs * k2)}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
  const pad = Math.round(fs * .9);
  x.fillStyle = '#fff'; x.font = font(700, 1.05);
  const carrier = detectCarrier(info.code, info.aliases || '');
  x.fillText(`BÀN GIAO ĐVVC${carrier && carrier.id !== 'khac' ? ' · ' + carrier.name : ''} · ${info.code}`, pad, ch + fs * 1.3);
  x.fillStyle = '#cbd5e1'; x.font = font(500, .82);
  x.fillText([fmtClock(info.at), info.shopName, info.staff, info.device].filter(Boolean).join(' · '), pad, ch + fs * 2.45);
  const q = Math.min(.95, Math.max(.5, +settings.get('photoQuality') || .85));
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
  // ảnh nhỏ để hiện trong dải "vừa chụp"
  const t = document.createElement('canvas');
  t.height = 120; t.width = Math.round(120 * c.width / c.height);
  t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
  const thumb = t.toDataURL('image/jpeg', .7);
  return {blob, thumb};
}

/** Mã cửa hàng này đã chụp bàn giao trên máy này (12 giờ gần nhất) */
const HK = 'handover';
export const handed = {
  get() { return book.get(HK, {}); },
  add(codes, at) {
    const m = this.get(), now = Date.now();
    codes.forEach((c, i) => { m[(i ? '~' : '') + c] = at; }); // mã phụ ghi kèm dấu ~ (không đếm thành đơn riêng)
    for (const k in m) if (now - m[k] > 12 * 3600e3) delete m[k];
    book.set(HK, m);
  },
  /** ảnh đã bị quản lý xóa: quên đúng lần chụp đó */
  quen(codes, at) {
    const m = this.get(); let n = 0;
    for (const c of codes) for (const k of [c, '~' + c]) if (m[k] === at) { delete m[k]; n++; }
    if (n) book.set(HK, m);
  },
  /** bỏ ghi nhớ một đơn (kèm các mã phụ của nó) để chụp lại */
  drop(code) {
    const m = this.get(), at = this.when(code);
    for (const k in m) if (m[k] === at) delete m[k];
    book.set(HK, m);
  },
  when(code) {
    const m = this.get(), t = m['~' + code];
    if (m[code] || !t) return m[code] || 0;
    // mã gói khác từng bị gộp nhầm vào ảnh này: gói đó chưa chụp
    return Object.keys(m).some(k => m[k] === t && sameKind(k.replace(/^~/, ''), code)) ? 0 : t;
  },
  /** số đơn đã chụp hôm nay trên máy này */
  today() { const d = new Date(); d.setHours(0, 0, 0, 0); return Object.entries(this.get()).filter(([k, t]) => k[0] !== '~' && t >= d.getTime()).length; },
};

export const photoInfo = (code, aliases, staff) => ({code, aliases, staff, at: Date.now(), shopName: session.get()?.shopName || '', device: deviceName()});
