// Giao diện theo mùa (Tết, hồng đáng yêu): quản trị đặt ngày bắt đầu và ngày hết hạn, tới giờ máy tự đổi, hết hạn tự về giao diện thường.
// Lịch nằm trong vendor.skin (hai máy chủ chuyển nguyên mục vendor về app) và được nhớ trên máy, nên mất mạng vẫn đổi đúng ngày.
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

/** Lịch đang có hiệu lực vào lúc `now`? */
export const skinLive = (s, now = Date.now()) => !!s && !!SKINS[s.id] && now >= +s.from && now < +s.to;
/** Bản chạy thử còn hạn? Chỉ quản trị bật được: riêng từng cửa hàng nằm trong cấu hình của cửa hàng đó, trang quản trị nằm trong vendor.skinAdm nên mọi máy quản trị giống nhau (máy chỉ nhớ lại để mở lên có màu ngay) */
export const tryLive = (s, now = Date.now()) => !!s && !!SKINS[s.id] && now < +s.to;

const QT = /admin\.html$/.test(location.pathname);
let thuQT = null; // trang quản trị: bản chạy thử của chính trang này
try { if (QT) thuQT = JSON.parse(localStorage.getItem('qd_adm_skin') || 'null'); } catch { /* bỏ qua */ }
export const adminSkin = () => tryLive(thuQT) ? thuQT : null;
export function setAdminSkin(s) { thuQT = s || null; try { localStorage.setItem('qd_adm_skin', JSON.stringify(thuQT)); } catch { /* bỏ qua */ } applySkin(); }

const lich = () => QT ? null : license.data?.vendor?.skin;
const thu = () => QT ? thuQT : license.data?.shopId === session.get()?.shopId ? license.data?.config?.skin : null;
/** Kiểu tài khoản này tự chọn (Cài đặt → Giao diện): 'auto' = theo lịch chung. Đi theo tài khoản, không ảnh hưởng người khác */
const rieng = () => QT || !session.get()?.key ? 'auto' : settings.get('look');
/** Giao diện đang dùng: {id, text, petals, tet, chucTet} hoặc null. Tự chọn thì hơn lịch chung và bản chạy thử */
export function skin() {
  const s = lich(), t = thu(), r = rieng();
  if (r === 'none') return null;
  if (SKINS[r]) { // câu chúc Tết chỉ hiện khi đang trong lịch Tết
    const live = skinLive(s), dung = live && s.id === r, tet = !!SKINS[r].tet;
    return {id: r, text: dung ? String(s.text ?? '') : tet ? '' : SKINS[r].text, petals: dung ? s.petals !== false : true, tet, chucTet: tet && live && !!SKINS[s.id].tet};
  }
  const k = tryLive(t) ? {id: t.id, text: s?.id === t.id && s.text != null ? s.text : SKINS[t.id].text, petals: true} : skinLive(s) ? {id: s.id, text: String(s.text ?? ''), petals: s.petals !== false} : null;
  return k && {...k, tet: !!SKINS[k.id].tet, chucTet: !!SKINS[k.id].tet};
}

const LOGO0 = 'img/icon-192.png';
const root = document.documentElement;
let hen = null;

/** Vẽ (hoặc gỡ) giao diện mùa. Gọi lại bao nhiêu lần cũng được. */
export function applySkin() {
  const k = skin();
  if (k) root.dataset.skin = k.id; else delete root.dataset.skin;
  if (k?.tet) root.dataset.tet = ''; else delete root.dataset.tet;
  const dark = root.dataset.theme === 'dark';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', k ? SKINS[k.id].bar : dark ? '#111827' : '#ffffff');
  document.querySelectorAll('.brand-logo, .top-logo').forEach(i => { const u = k ? `img/tet/logo-${k.id}.svg` : LOGO0; if (i.getAttribute('src') !== u) i.src = u; });
  banner(k);
  petals(k);
  // đúng giờ bắt đầu / hết hạn thì tự đổi, không cần mở lại app
  clearTimeout(hen);
  const s = lich(), now = Date.now();
  const toi = [s?.from, s?.to, thu()?.to].map(Number).filter(t => t > now).sort((a, b) => a - b)[0];
  if (toi) hen = setTimeout(applySkin, Math.min(toi - now + 300, 6 * 36e5));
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
