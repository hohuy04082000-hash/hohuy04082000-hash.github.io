// Lời chào khi vừa mở app: chủ cửa hàng chào theo tên cửa hàng, quản lý chi nhánh và nhân viên chào theo tên người
import {esc} from './util.js';
import {session, isOwner} from './store.js';
import {skin} from './skin.js';

// Chủ app dặn: đơn giản, dễ thương, không làm quá
const SHOP = ['chúc bạn hôm nay bão đơn nhé!', 'chúc bạn một ngày thật vui!', 'chúc bạn hôm nay bán đắt hàng nhé!', 'chúc bạn một ngày suôn sẻ!', 'hôm nay cũng cố lên nhé!'];
const NGUOI = [t => `chúc ${t} một ngày tốt lành!`, t => `chúc ${t} một ngày thật vui!`, t => `chúc ${t} làm việc vui vẻ nhé!`, t => `hôm nay cũng cố lên ${t} nhé!`, t => `${t} nhớ uống nước nhé!`];
const SHOP_TET = ['chúc bạn năm mới vui vẻ!', 'chúc bạn năm mới bình an!', 'chúc bạn năm mới nhiều đơn nhé!', 'chúc bạn ăn Tết thật vui!'];
const NGUOI_TET = [t => `chúc ${t} năm mới vui vẻ!`, t => `chúc ${t} năm mới bình an!`, t => `chúc ${t} ăn Tết thật vui!`, t => `chúc ${t} năm mới nhiều may mắn!`];

/** Tên để gọi: "Nguyễn Thị Nhi" -> "Nhi"; tên ngắn ("Nhi", "Minh Anh", "Bàn 2") giữ nguyên */
export function goiTen(v) {
  const w = String(v || '').trim().split(/\s+/).filter(Boolean);
  return w.length > 2 && !/\d/.test(w.join('')) ? w[w.length - 1] : w.join(' ');
}
const hoaDau = t => t.charAt(0).toUpperCase() + t.slice(1);
function chon(ds, khoa) { // không lặp lại câu của lần mở trước
  let cu = -1; try { cu = +(localStorage.getItem(khoa) ?? -1); } catch { /* bỏ qua */ }
  let i = Math.floor(Math.random() * ds.length);
  if (i === cu) i = (i + 1) % ds.length;
  try { localStorage.setItem(khoa, i); } catch { /* bỏ qua */ }
  return ds[i];
}
export function loiChao(s = session.get(), tet = !!skin()?.chucTet) {
  const nguoi = !isOwner() && s?.account ? hoaDau(goiTen(s.account.name) || goiTen(s.account.branch)) : '';
  if (nguoi) return {ten: nguoi, chuc: chon(tet ? NGUOI_TET : NGUOI, 'qd_chao_n')(nguoi)};
  return {ten: s?.shopName || 'bạn', chuc: chon(tet ? SHOP_TET : SHOP, 'qd_chao_s')};
}

// ---- hình động vẽ sẵn (không tải từ mạng). Lớp cg-* là phần cử động, xem app.css
const tim = `<g class="cg-tim"><path d="M0 0c-3-4-9-2-9 2 0 4 6 7 9 10 3-3 9-6 9-10 0-4-6-6-9-2z" fill="#ff5c8a"/></g>`;
const mat = (x1, x2, y) => `<g class="cg-mat" style="transform-origin:0 ${y}px"><circle cx="${x1}" cy="${y}" r="4.2" fill="#3b2417"/><circle cx="${x2}" cy="${y}" r="4.2" fill="#3b2417"/><circle cx="${x1 + 1.4}" cy="${y - 1.5}" r="1.4" fill="#fff"/><circle cx="${x2 + 1.4}" cy="${y - 1.5}" r="1.4" fill="#fff"/></g>`;
const ma = (x1, x2, y) => `<ellipse cx="${x1}" cy="${y}" rx="4.500" ry="2.800" fill="#ff9aa8" opacity=".85"/><ellipse cx="${x2}" cy="${y}" rx="4.500" ry="2.800" fill="#ff9aa8" opacity=".85"/>`;
const mieng = (x, y) => `<path d="M${x - 5} ${y}q5 7 10 0z" fill="#c2413a" stroke="#3b2417" stroke-width="1.400" stroke-linejoin="round"/>`;
const lixi = `<g transform="translate(84 62) rotate(12)"><rect x="-8" y="-11" width="16" height="22" rx="2.500" fill="#e01e2b"/><path d="M-8-6q8 7 16 0" fill="none" stroke="#ffd866" stroke-width="1.400"/><circle cy="2" r="4" fill="#ffd866"/></g>`;
const khung = x => `<svg class="cg" viewBox="0 0 110 104" aria-hidden="true"><ellipse class="cg-bong" cx="54" cy="97" rx="28" ry="4.500" fill="#000" opacity=".12"/><g class="cg-nhun">${x}</g><g transform="translate(94 26)">${tim}</g><g transform="translate(14 22) scale(.7)" class="cg-tre">${tim}</g></svg>`;
const HINH = {
  // thùng hàng vẫy tay
  hop: tet => khung(`<g class="cg-vay" style="transform-origin:25px 62px"><path d="M27 62Q14 56 12 42" fill="none" stroke="#c98a4b" stroke-width="6" stroke-linecap="round"/><circle cx="12" cy="40" r="5" fill="#e0a566"/></g>
    <path d="M82 62q9 4 6 14" fill="none" stroke="#c98a4b" stroke-width="6" stroke-linecap="round"/><path d="M40 86v8M68 86v8" stroke="#a86f38" stroke-width="7" stroke-linecap="round"/>
    <g class="cg-nap" style="transform-origin:26px 36px"><path d="M26 36 12 25l24-3 14 14z" fill="#d79a5b"/></g><g class="cg-nap r" style="transform-origin:82px 36px"><path d="M82 36 96 25l-24-3-14 14z" fill="#d79a5b"/></g>
    <rect x="25" y="35" width="58" height="53" rx="8" fill="#eab676"/><path d="M48 35h12v13l-6-4-6 4z" fill="#fff3d6"/>${mat(42, 66, 62)}${ma(35, 73, 70)}${mieng(54, 68)}${tet ? lixi : ''}`),
  // mèo vẫy tay
  meo: tet => khung(`<path class="cg-duoi" style="transform-origin:76px 84px" d="M76 84q18-2 14-22" fill="none" stroke="#f3a14d" stroke-width="7" stroke-linecap="round"/><ellipse cx="54" cy="80" rx="24" ry="15" fill="#ffb963"/><ellipse cx="54" cy="83" rx="13" ry="10" fill="#fff4e2"/>
    <path d="M29 34 27 12l19 12zM79 34l2-22-19 12z" fill="#ffb963"/><path d="M32 28l-1-10 9 6zM76 28l1-10-9 6z" fill="#ff9aa8"/><ellipse cx="54" cy="45" rx="29" ry="25" fill="#ffb963"/><path d="M54 21v9M46 23l2 7M62 23l-2 7" stroke="#e58a35" stroke-width="3" stroke-linecap="round"/>
    <ellipse cx="54" cy="55" rx="13" ry="9" fill="#fff4e2"/>${mat(42, 66, 45)}${ma(34, 74, 54)}<path d="M51 50h6l-3 3.500z" fill="#e8636f"/><path d="M54 53.500q-3 5-7 2M54 53.500q3 5 7 2" fill="none" stroke="#3b2417" stroke-width="1.500" stroke-linecap="round"/>
    <g class="cg-vay" style="transform-origin:32px 78px"><path d="M34 78Q20 72 18 58" fill="none" stroke="#ffb963" stroke-width="9" stroke-linecap="round"/><circle cx="18" cy="56" r="2.600" fill="#ff9aa8"/></g>${tet ? lixi : ''}`),
  // thỏ hồng đeo nơ (giao diện hồng)
  tho: () => khung(`<ellipse cx="54" cy="81" rx="21" ry="14" fill="#ffd9e6"/><ellipse cx="54" cy="84" rx="12" ry="9" fill="#fff"/>
    <g class="cg-nap" style="transform-origin:42px 32px"><ellipse cx="40" cy="17" rx="8" ry="18" transform="rotate(-10 40 17)" fill="#ffd9e6"/><ellipse cx="40" cy="18" rx="4" ry="12" transform="rotate(-10 40 18)" fill="#ff9fc0"/></g><g class="cg-nap r" style="transform-origin:66px 32px"><ellipse cx="68" cy="17" rx="8" ry="18" transform="rotate(10 68 17)" fill="#ffd9e6"/><ellipse cx="68" cy="18" rx="4" ry="12" transform="rotate(10 68 18)" fill="#ff9fc0"/></g>
    <ellipse cx="54" cy="51" rx="28" ry="24" fill="#ffe6ef"/>${mat(42, 66, 50)}${ma(34, 74, 58)}<path d="M51 55h6l-3 3.500z" fill="#e8639a"/><path d="M54 58.500q-3 5-7 2M54 58.500q3 5 7 2" fill="none" stroke="#3b2417" stroke-width="1.500" stroke-linecap="round"/>
    <g transform="translate(74 31) rotate(16)"><path d="M0 0C-5-8-15-8-15-2-15 4-9 6 0 2ZM0 0C5-8 15-8 15-2 15 4 9 6 0 2Z" fill="#f26a9f"/><circle r="3.600" fill="#d6387b"/></g>
    <g class="cg-vay" style="transform-origin:34px 80px"><path d="M36 80Q23 74 21 62" fill="none" stroke="#ffd9e6" stroke-width="8" stroke-linecap="round"/></g>`),
  // dê con (Tết Đinh Mùi 2027)
  de: () => khung(`<ellipse cx="54" cy="80" rx="23" ry="15" fill="#fffaf2" stroke="#eadfcf"/><path d="M44 90v5M64 90v5" stroke="#b08b67" stroke-width="7" stroke-linecap="round"/>
    <path d="M42 26Q36 10 24 12q8 6 8 20zM66 26q6-16 18-14-8 6-8 20z" fill="#d6a566"/><g class="cg-nap" style="transform-origin:32px 40px"><ellipse cx="22" cy="42" rx="12" ry="6" transform="rotate(18 22 42)" fill="#f3e6d3"/></g><g class="cg-nap r" style="transform-origin:76px 40px"><ellipse cx="86" cy="42" rx="12" ry="6" transform="rotate(-18 86 42)" fill="#f3e6d3"/></g>
    <ellipse cx="54" cy="46" rx="25" ry="24" fill="#fffaf2" stroke="#eadfcf"/><path d="M40 28q4-9 10-4 4-7 10 0 7-4 9 5-6 6-15 5-10 0-14-6z" fill="#fff" stroke="#eadfcf"/>
    <ellipse cx="54" cy="58" rx="12" ry="8.500" fill="#fde7dc"/><path d="M50 69q4 10 8 0z" fill="#efe2cf"/>${mat(43, 65, 46)}${ma(36, 72, 54)}<path d="M50 55h3M55 55h3" stroke="#b07a63" stroke-width="2" stroke-linecap="round"/><path d="M49 60q5 5 10 0" fill="none" stroke="#3b2417" stroke-width="1.600" stroke-linecap="round"/>
    <path d="M36 72q18 9 36 0l1 6q-19 9-38 0z" fill="#e01e2b"/><circle cx="54" cy="81" r="3.600" fill="#ffd866"/><g class="cg-vay" style="transform-origin:33px 80px"><path d="M35 80Q22 74 20 62" fill="none" stroke="#fffaf2" stroke-width="8" stroke-linecap="round"/><circle cx="20" cy="60" r="4" fill="#b08b67"/></g>${lixi}`),
};

let hen = null;
const dong = o => { clearTimeout(hen); if (!o || o.classList.contains('out')) return; o.classList.add('out'); setTimeout(() => o.remove(), 260); };
/** Hiện thẻ chào vài giây rồi tự ẩn; chạm vào là ẩn ngay. Không chặn thao tác bên dưới. */
export function chao() {
  const s = session.get();
  if (!s?.key || document.getElementById('licLock')) return;
  document.getElementById('chao')?.remove();
  const k = skin(), tet = !!k?.chucTet, {ten, chuc} = loiChao(s, tet);
  const ds = tet ? (Date.now() < Date.UTC(2028, 0, 20) ? ['de', 'hop'] : ['hop', 'meo']) : k?.id === 'hong' ? ['tho', 'meo'] : ['hop', 'meo'];
  const o = document.createElement('button');
  o.type = 'button'; o.id = 'chao'; o.className = 'chao'; o.setAttribute('aria-live', 'polite');
  o.innerHTML = `<span class="chao-t"><b>Chào ${esc(ten)},</b><span>${esc(chuc)}</span></span>${HINH[ds[Math.floor(Math.random() * ds.length)]](tet)}`;
  o.onclick = () => dong(o);
  document.body.appendChild(o);
  clearTimeout(hen); hen = setTimeout(() => dong(o), 6500);
}

const DA = 'qd_da_chao';
/** Vừa mở app: chào một lần. App tự tải lại để đổi bản thì không chào lại; vừa đăng nhập thì luôn chào. */
export function chaoMoApp(moi = false) {
  try { if (!moi && sessionStorage.getItem(DA)) return; sessionStorage.setItem(DA, '1'); } catch { /* bỏ qua */ }
  setTimeout(chao, 500);
}
// app nằm sẵn trong máy (không tắt hẳn): mở lại sau từ 4 giờ cũng tính là vừa mở
let an = 0;
export const chaoTroLai = dangQuay => {
  if (document.hidden) { an = Date.now(); return false; }
  const lau = an && Date.now() - an > 4 * 36e5; an = 0;
  if (lau && !dangQuay && session.get()?.key) chao();
  return !!lau;
};
