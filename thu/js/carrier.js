// Nhận diện đơn vị vận chuyển từ mã vận đơn (tự động, áp dụng cả cho đơn cũ)
import {settings} from './store.js';
import {esc} from './util.js';

// Quy tắc có sẵn theo định dạng mã phổ biến. Mã không khớp sẽ là "Khác";
// cửa hàng có thể tự thêm quy tắc theo tiền tố trong Cài đặt → Quét mã.
// `soft`: dạng mã không có tiền tố riêng, dễ trùng mã nội bộ, nên chỉ xét khi không mã nào của đơn khớp `re`.
export const CARRIERS = [
  {id: 'spx', name: 'SPX (Shopee)', color: '#ee4d2d', re: /^(SPXVN|SPEVN|SPX)/},
  {id: 'ghtk', name: 'GHTK', color: '#069255', re: /^S\d{5,}\.[A-Z0-9.]+$/, soft: /^[1-9]\d{9}$/},
  {id: 'ghn', name: 'GHN', color: '#f26522', re: /^GHN/, soft: /^G(?=[A-Z]*\d)[A-Z0-9]{7}$/},
  {id: 'jt', name: 'J&T Express', color: '#d0021b', re: /^(JT|JNT)\d|^8\d{11}$/},
  {id: 'vtp', name: 'Viettel Post', color: '#c8102e', re: /^(VTP|VTPVN)/},
  {id: 'vnpost', name: 'VNPost / EMS', color: '#f7a600', re: /^[A-Z]{2}\d{9}VN$/},
  {id: 'lex', name: 'Lazada (LEX)', color: '#0f146d', re: /^(LEX|VNLEX|LZD|LGS)/},
  {id: 'ninja', name: 'Ninja Van', color: '#c3002f', re: /^(NLVN|NVVN|NJV|NINJA)/},
  {id: 'best', name: 'BEST Express', color: '#2b2b2b', re: /^(BEST|BEVN)/},
  {id: 'tiktok', name: 'TikTok Shop', color: '#111111', re: /^(TTVN|TTS)/},
  {id: 'ahamove', name: 'Ahamove', color: '#ff8200', re: /^AHA/},
];
export const OTHER = {id: 'khac', name: 'Khác', color: '#64748b'};

const PALETTE = ['#7c3aed', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#2563eb', '#9333ea', '#0d9488'];

/** Quy tắc riêng của cửa hàng: [{name, prefix}] — ưu tiên hơn quy tắc có sẵn */
export const customRules = {
  list() { return (settings.get('carrierRules') || []).filter(r => r && r.name && r.prefix); },
  save(l) { settings.set('carrierRules', l); },
  add(name, prefix) {
    name = String(name || '').trim(); prefix = String(prefix || '').trim().toUpperCase();
    if (!name || !prefix) return false;
    const l = this.list().filter(r => r.prefix !== prefix);
    l.push({name, prefix});
    l.sort((a, b) => b.prefix.length - a.prefix.length);
    this.save(l);
    return true;
  },
  drop(prefix) { this.save(this.list().filter(r => r.prefix !== prefix)); },
};

const key = v => String(v || '').trim().toLowerCase().replace(/[^a-z0-9&]/g, '');
// tên tự đặt trùng đơn vị có sẵn (vd "GHN", "spx", "J&T") thì dùng chung đơn vị đó
const builtinByName = name => CARRIERS.find(k => key(k.name) === key(name) || key(k.name.split(/[\s(/]/)[0]) === key(name) || k.id === key(name));
const customId = name => builtinByName(name)?.id || 'c:' + String(name).trim().toLowerCase();
function customColor(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/** Đơn vị vận chuyển của một mã (xét cả mã khác đi kèm) */
export function detectCarrier(code, aliases = '') {
  const codes = [code, ...String(aliases || '').split(/[\s,;|]+/)].map(c => String(c || '').trim().toUpperCase()).filter(Boolean);
  const rules = customRules.list();
  for (const c of codes) {
    const r = rules.find(x => c.startsWith(x.prefix));
    if (r) return builtinByName(r.name) || {id: customId(r.name), name: r.name, color: customColor(r.name)};
  }
  for (const loai of ['re', 'soft']) {
    for (const c of codes) {
      const k = CARRIERS.find(x => x[loai]?.test(c));
      if (k) return k;
    }
  }
  return OTHER;
}

export const carrierOf = it => detectCarrier(it.code, it.aliases);

/** Chắc chắn không phải mã vận đơn: đường dẫn, QR wifi / danh thiếp / chuyển khoản, chữ không có số nào, mã vạch hàng hóa.
 *  Chặn nhầm mã vận đơn thật thì shop không quay được đơn, nên dạng nào còn nghi ngờ đều cho qua. Quy tắc riêng của cửa hàng được ưu tiên. */
export function notShip(code) {
  const c = String(code || '').trim(), up = c.toUpperCase();
  if (customRules.list().some(r => up.startsWith(r.prefix))) return false;
  if (/:\/\/|^www\.|^(wifi|mailto|tel|sms|smsto|geo|begin|mecard|matmsg|otpauth|market):|[?&=@%{}]/i.test(c) || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\/./i.test(c)) return true;
  if (/^000201\d/.test(c) && c.length > 30) return true; // QR chuyển khoản
  if (!/\d/.test(c)) return true;
  // mã hàng hóa Việt Nam (893), Trung Quốc (69), 13 số đúng số kiểm tra, in kiểu khác nên bộ đọc không tự loại
  return !!settings.get('ignoreProduct') && /^(893\d{10}|69\d{11})$/.test(c) && [...c].reduce((t, x, i) => t + x * (i % 2 ? 3 : 1), 0) % 10 === 0;
}
/** Bỏ các mã đó khỏi danh sách camera vừa đọc (giữ đúng vị trí từng mã) */
export function shipOnly(codes) {
  const keep = codes.map(c => !notShip(c));
  if (keep.every(Boolean)) return codes;
  const out = codes.filter((c, i) => keep[i]);
  out.boxes = (codes.boxes || []).filter((b, i) => keep[i]);
  out.sizes = (codes.sizes || []).filter((b, i) => keep[i]);
  return out;
}

// ---- hai mã trước camera là của MỘT gói (mã vận đơn + mã đơn hàng trên cùng tem) hay HAI gói?
const SAN = ['lex', 'tiktok']; // mã của sàn: có thể in kèm mã của đơn vị giao
function strong(c) {
  const r = customRules.list().find(x => c.startsWith(x.prefix));
  return r ? customId(r.name) : CARRIERS.find(k => k.re.test(c))?.id || '';
}
/** Hai mã KHÁC nhau nhưng cùng loại (cùng là mã vận đơn SPX, cùng là mã đơn hàng 14 ký tự…) là hai gói khác nhau, không bao giờ gộp */
export function sameKind(a, b) {
  a = String(a || '').trim().toUpperCase(); b = String(b || '').trim().toUpperCase();
  if (!a || !b || a.includes(b) || b.includes(a)) return false;
  const x = strong(a), y = strong(b);
  if (x && y) return x === y ? Math.abs(a.length - b.length) <= 3 : ![x, y].some(k => SAN.includes(k) || k.startsWith('c:'));
  if (x || y) return false;
  if (CARRIERS.some(k => k.soft?.test(a) && k.soft.test(b))) return true;
  const dau = c => c.match(/^[A-Z]{0,2}/)[0]; // khác chữ đầu (TEM… và PHU…) là hai dạng mã khác nhau
  return a.length === b.length && a.length >= 6 && dau(a) === dau(b) && /\d/.test(a) && /\d/.test(b) && /^\d+$/.test(a) === /^\d+$/.test(b);
}
export const clash = (codes, code) => [...codes].some(c => sameKind(c, code));

const boxAt = (codes, c) => codes.boxes?.[codes.indexOf(c)] || null;
const mid = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const gap = (a, b) => Math.hypot(mid(a)[0] - mid(b)[0], mid(a)[1] - mid(b)[1]);
const off = b => gap(b, [.5, .5, .5, .5]);
/** Tem nằm trong khung ngắm (không phải nằm ngoài rìa hình)? Không biết vị trí thì coi như có */
export const inAim = b => !b || mid(b).every(v => v > .15 && v < .85);
/** Khung nét đứt lúc quay: chừa mỗi bên bấy nhiêu phần của hình. Khung vẽ trên màn hình và chỗ nhận mã dùng chung số này */
export const AIM = {x: .22, y: .24};
/** Tâm của mã nằm trong khung k (le > 0: nới ra, < 0: thu vào)? Không biết vị trí thì coi như có */
export const inFrame = (b, k, le = 0) => !b || [k.x, k.y].every((m, i) => mid(b)[i] > m - le && mid(b)[i] < 1 - m + le);
/** Tem đã được nhấc lên / đưa sang chỗ khác? */
export const moved = (a, b) => !!a && !!b && (gap(a, b) > .12 || Math.max(b[2] - b[0], b[3] - b[1]) > 1.4 * Math.max(a[2] - a[0], a[3] - a[1]));
/** Trong các tem cùng loại đang thấy, có tem nào nằm giữa khung hình hơn mã này? */
export function outAimed(codes, code, pool) {
  const b = boxAt(codes, code);
  return !!b && pool.some(c => c !== code && sameKind(c, code) && boxAt(codes, c) && off(boxAt(codes, c)) < off(b) - .02);
}
/** Mã `code` in cùng tem với các mã `own`? Có tem gói khác trong hình thì mã phải nằm gần tem của mình hơn */
export function onLabel(codes, own, code) {
  if (clash(own, code)) return false;
  const rivals = codes.filter(c => clash(own, c));
  if (!rivals.length) return true;
  const b = boxAt(codes, code), near = l => Math.min(9, ...l.map(c => boxAt(codes, c)).filter(Boolean).map(x => gap(x, b)));
  return !!b && near(codes.filter(c => own.includes(c))) < near(rivals);
}
/** Các mã khác cùng tem với `code` trong khung hình */
export function labelOf(codes, code) {
  const own = [code];
  for (const c of codes) if (!own.includes(c) && onLabel(codes, own, c)) own.push(c);
  return own.slice(1);
}

/** Danh sách lựa chọn cho bộ lọc */
export function carrierOptions() {
  const seen = new Set(CARRIERS.map(k => k.id)), out = [];
  for (const r of customRules.list()) {
    const id = customId(r.name);
    if (!seen.has(id)) { seen.add(id); out.push({id, name: r.name}); }
  }
  for (const k of CARRIERS) out.push({id: k.id, name: k.name});
  out.push(OTHER);
  return out;
}

export const carrierPill = c => `<span class="carrier" style="--c:${c.color}">${esc(c.name)}</span>`;
