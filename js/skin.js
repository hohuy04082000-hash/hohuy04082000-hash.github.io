// Giao diện trang trí (Tết, hồng đáng yêu): mỗi tài khoản tự bấm chọn ở Cài đặt → Giao diện. Chưa bấm thì luôn là giao diện thường.
// Chủ app chốt 01/01/2027: không tự đổi theo mùa, theo lịch hay theo quản trị. vendor.skin và config.skin của các bản trước không còn tác dụng ở app cửa hàng.
// Chỉ đổi màu và hình trang trí, không đụng tới camera, video hay đơn hàng.
import {esc} from './util.js';
import {session, settings} from './store.js';
import {license} from './license.js';

/** Các kiểu có sẵn. deo: hình hai bên câu chúc */
export const SKINS = {
  dao: {name: 'Tết · Hoa đào (hồng, đỏ)', bar: '#b3141f', tet: true, deo: 'den', text: 'Chúc mừng năm mới!'},
  mai: {name: 'Tết · Hoa mai (vàng, đỏ)', bar: '#9f1519', tet: true, deo: 'den', text: 'Chúc mừng năm mới!'},
  hong: {name: 'Hồng đáng yêu', bar: '#ffc9de', deo: 'no-hong', text: 'Chúc bạn một ngày thật vui!'},
};

/** Giao diện trang quản trị tự chọn cho mình, có hạn. Nằm trong vendor.skinAdm nên mọi máy quản trị giống nhau (máy chỉ nhớ lại để mở lên có màu ngay) */
export const tryLive = (s, now = Date.now()) => !!s && !!SKINS[s.id] && now < +s.to;

const QT = /admin\.html$/.test(location.pathname);
let thuQT = null; // trang quản trị: bản chạy thử của chính trang này
try { if (QT) thuQT = JSON.parse(localStorage.getItem('qd_adm_skin') || 'null'); } catch { /* bỏ qua */ }
export const adminSkin = () => tryLive(thuQT) ? thuQT : null;
export function setAdminSkin(s) { thuQT = s || null; try { localStorage.setItem('qd_adm_skin', JSON.stringify(thuQT)); } catch { /* bỏ qua */ } applySkin(); }

/** Giao diện đang dùng: {id, text, petals, tet, chucTet} hoặc null (giao diện thường) */
export function skin() {
  const id = QT ? tryLive(thuQT) && thuQT.id : session.get()?.key && settings.get('look');
  if (!SKINS[id]) return null;
  // chọn hoa đào, hoa mai trong tháng 1, 2 thì chúc năm mới; tháng khác vẫn có hoa nhưng không chúc Tết
  const tet = !!SKINS[id].tet, chucTet = tet && new Date().getMonth() < 2;
  return {id, text: tet && !chucTet ? '' : SKINS[id].text, petals: true, tet, chucTet};
}

const LOGO0 = 'img/icon-192.png';
const root = document.documentElement;
let hen = null;

/** Vẽ (hoặc gỡ) phần trang trí. Gọi lại bao nhiêu lần cũng được. */
export function applySkin() {
  const k = skin();
  if (k) root.dataset.skin = k.id; else delete root.dataset.skin;
  if (k?.tet) root.dataset.tet = ''; else delete root.dataset.tet;
  const dark = root.dataset.theme === 'dark';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', k ? SKINS[k.id].bar : dark ? '#111827' : '#ffffff');
  document.querySelectorAll('.brand-logo, .top-logo').forEach(i => { const u = k ? `img/tet/logo-${k.id}.svg` : LOGO0; if (i.getAttribute('src') !== u) i.src = u; });
  banner(k);
  petals(k);
  clearTimeout(hen); // trang quản trị: hết hạn thì tự về giao diện thường
  const con = QT && thuQT ? +thuQT.to - Date.now() : 0;
  if (con > 0) hen = setTimeout(applySkin, Math.min(con + 300, 6 * 36e5));
}

function banner(k) {
  const o = document.getElementById('skinBar');
  if (!o) return;
  const deo = k && `<img class="den" src="img/tet/${SKINS[k.id].deo}.svg" alt="">`, html = k && k.text ? `<div class="skin-bar">${deo}<b>${esc(k.text)}</b>${deo}</div>` : '';
  if (o.dataset.k !== html) { o.dataset.k = html; o.innerHTML = html; }
}

/** Cánh hoa rơi: chỉ vài bông, không hiện ở trang Quay để máy dành sức cho camera */
function petals(k) {
  const o = document.getElementById('skinFall');
  const can = k && k.petals && (QT || session.get()?.key) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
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
