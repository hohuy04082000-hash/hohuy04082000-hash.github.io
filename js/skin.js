// Giao diện theo mùa (Tết): quản trị đặt ngày bắt đầu và ngày hết hạn, tới giờ máy tự đổi, hết hạn tự về giao diện thường.
// Lịch nằm trong vendor.skin (hai máy chủ chuyển nguyên mục vendor về app) và được nhớ trên máy, nên mất mạng vẫn đổi đúng ngày.
// Chỉ đổi màu và hình trang trí, không đụng tới camera, video hay đơn hàng.
import {esc} from './util.js';
import {session} from './store.js';
import {license} from './license.js';

/** Các kiểu có sẵn */
export const SKINS = {
  dao: {name: 'Tết · Hoa đào (hồng, đỏ)', bar: '#b3141f'},
  mai: {name: 'Tết · Hoa mai (vàng, đỏ)', bar: '#9f1519'},
};
export const SKIN_TEXT = 'Chúc mừng năm mới!';

// xem thử trên riêng máy này: mở app với ?giaodien=dao, đóng app là hết (chủ app xem trước khi đặt lịch)
const XEM = 'qd_giaodien';
const xin = new URLSearchParams(location.search).get('giaodien');
if (xin != null) { try { if (SKINS[xin]) sessionStorage.setItem(XEM, xin); else sessionStorage.removeItem(XEM); } catch { /* bỏ qua */ } }
const xemThu = () => { try { return sessionStorage.getItem(XEM); } catch { return null; } };

/** Lịch đang có hiệu lực vào lúc `now`? */
export const skinLive = (s, now = Date.now()) => !!s && !!SKINS[s.id] && now >= +s.from && now < +s.to;

/** Giao diện đang dùng: {id, text, petals} hoặc null */
export function skin() {
  const x = xemThu();
  const s = license.data?.vendor?.skin;
  if (SKINS[x]) return {id: x, text: s?.id === x && s.text != null ? s.text : SKIN_TEXT, petals: s?.id === x ? s.petals !== false : true, thu: true};
  return skinLive(s) ? {id: s.id, text: String(s.text ?? ''), petals: s.petals !== false} : null;
}

const LOGO0 = 'img/icon-192.png';
const root = document.documentElement;
let hen = null;

/** Vẽ (hoặc gỡ) giao diện mùa. Gọi lại bao nhiêu lần cũng được. */
export function applySkin() {
  if (/admin\.html$/.test(location.pathname)) return; // trang quản trị giữ nguyên
  const k = skin();
  if (k) root.dataset.skin = k.id; else delete root.dataset.skin;
  const dark = root.dataset.theme === 'dark';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', k ? SKINS[k.id].bar : dark ? '#111827' : '#ffffff');
  document.querySelectorAll('.brand-logo, .top-logo').forEach(i => { const u = k ? `img/tet/logo-${k.id}.svg` : LOGO0; if (i.getAttribute('src') !== u) i.src = u; });
  banner(k);
  petals(k);
  // đúng giờ bắt đầu / hết hạn thì tự đổi, không cần mở lại app
  clearTimeout(hen);
  const s = license.data?.vendor?.skin, now = Date.now();
  const toi = s ? [+s.from, +s.to].filter(t => t > now).sort((a, b) => a - b)[0] : 0;
  if (toi) hen = setTimeout(applySkin, Math.min(toi - now + 300, 6 * 36e5));
}

function banner(k) {
  const o = document.getElementById('skinBar');
  if (!o) return;
  const html = k && k.text ? `<div class="skin-bar"><img class="den" src="img/tet/den.svg" alt=""><b>${esc(k.text)}</b><img class="den" src="img/tet/den.svg" alt=""></div>` : '';
  if (o.dataset.k !== html) { o.dataset.k = html; o.innerHTML = html; }
}

/** Cánh hoa rơi: chỉ vài bông, không hiện ở trang Quay để máy dành sức cho camera */
function petals(k) {
  const o = document.getElementById('skinFall');
  const can = k && k.petals && session.get()?.key && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!can) { o?.remove(); return; }
  if (o?.dataset.k === k.id) return;
  o?.remove();
  const box = document.createElement('div');
  box.id = 'skinFall'; box.dataset.k = k.id; box.setAttribute('aria-hidden', 'true');
  const n = innerWidth > 900 ? 12 : 7;
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i'), z = 10 + Math.random() * 10, t = 11 + Math.random() * 9;
    p.style.cssText = `left:${(i + Math.random()) / n * 100}%;width:${z}px;height:${z}px;background-image:url(img/tet/hoa-${k.id}.svg);animation-duration:${t}s;animation-delay:${-Math.random() * t}s`;
    box.appendChild(p);
  }
  document.body.appendChild(box);
}
license.addEventListener('change', applySkin);
document.addEventListener('visibilitychange', () => { if (!document.hidden) applySkin(); });
