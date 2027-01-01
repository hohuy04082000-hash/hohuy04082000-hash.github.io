// Nhắc tăng âm lượng ở trang Quay, khi quay và khi chụp.
// Trang web không đọc được mức âm lượng của điện thoại (iPhone, Android đều không cho), nên app nhắc mỗi ngày một lần và cho nghe thử để người dùng tự nghe.
// Âm lượng đặt trong chính app thì app biết: để Nhỏ, Vừa hay đang tắt tiếng báo thì nói rõ và bật lớn giúp.
import {icon} from './ui.js';
import {settings, isForced} from './store.js';
import {play} from './sound.js';
import {isIOS} from './util.js';

const KEY = 'qd_nhac_loa', TIENG = ['beep', 'dupSound', 'alertSound'];
const homNay = () => new Date().toDateString();
const doc = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const xong = ds => { const o = doc(); ds.forEach(k => { o[k] = homNay(); }); try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* bỏ qua */ } };

/** Âm trong app đang nhỏ hoặc tắt? (nhà cung cấp đặt sẵn thì không nhắc) */
const tat = () => TIENG.some(k => !settings.get(k) && !isForced(k));
const nho = () => settings.get('soundVol') !== 'high' && !isForced('soundVol');

/** Thanh nhắc trong `o`. mode(): '' khi camera chưa bật, 'video' khi quay, 'photo' khi chụp */
export function thanhLoa(o, mode) {
  let buoc = '', cu = '';
  const nut = (k, t, pri) => `<button type="button" class="btn sm ${pri ? 'pri' : ''}" data-l="${k}">${t}</button>`;
  const lam = {
    lon() { settings.set('soundVol', 'high'); TIENG.forEach(k => { if (!isForced(k)) settings.set(k, true); }); lam.nghe(); },
    nghe() { buoc = 'hoi'; play('start', {force: true, say: 'Bạn nghe rõ không'}); ve(); },
    ro() { buoc = ''; xong(['video', 'photo']); ve(); },
    nho() { if (nho()) settings.set('soundVol', 'high'); buoc = 'tang'; ve(); },
    dong() { buoc = ''; xong([mode() || 'video']); ve(); },
  };
  function ve() {
    const m = mode();
    let h = '';
    if (m && (buoc || doc()[m] !== homNay())) {
      const [t, n] = buoc === 'hoi' ? ['Bạn nghe rõ không?', nut('ro', 'Nghe rõ', 1) + nut('nho', 'Nhỏ quá')]
        : buoc === 'tang' ? [`Bấm nút tăng âm lượng ở cạnh máy${isIOS() ? ', tắt chế độ im lặng' : ''}`, nut('nghe', 'Nghe lại', 1) + nut('ro', 'Đã rõ')]
        : tat() ? ['App đang tắt bớt tiếng báo', nut('lon', 'Bật lớn', 1)]
        : nho() ? [`Âm trong app đang để ${settings.get('soundVol') === 'low' ? 'Nhỏ' : 'Vừa'}`, nut('lon', 'Bật lớn', 1)]
        : [`Tăng âm lượng để nghe báo khi ${m === 'photo' ? 'chụp' : 'quay'}`, nut('nghe', 'Nghe thử', 1)];
      h = `<div class="loa">${icon('volume')}<span class="grow">${t}</span>${n}${buoc ? '' : `<button type="button" class="btn sm icon ghost" data-l="dong" aria-label="Đóng">${icon('x', 's')}</button>`}</div>`;
    }
    if (h === cu) return;
    cu = h; o.innerHTML = h;
    o.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { b.blur(); lam[b.dataset.l](); }); // blur: trả lại cho máy quét cầm tay
  }
  return ve;
}
