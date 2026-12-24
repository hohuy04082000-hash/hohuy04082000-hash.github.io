// Cài ứng dụng lên màn hình chính bằng một nút bấm
// - Android / máy tính (Chrome, Edge, Samsung Internet…): bấm là hiện hộp cài của trình duyệt
// - iPhone / iPad: Apple không cho web tự cài -> hiện mũi tên chỉ đúng nút Chia sẻ + 2 bước
import {isIOS, isStandalone, esc} from './util.js';
import {icon} from './ui.js';

let evt = null;
const subs = new Set();
const emit = () => subs.forEach(f => { try { f(); } catch { /* bỏ qua */ } });
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); evt = e; emit(); });
window.addEventListener('appinstalled', () => { evt = null; localStorage.setItem('qd_installed', '1'); emit(); });

const ua = navigator.userAgent;
const iosSafari = () => isIOS() && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA|FBAN|FBAV|Instagram|Zalo|Line\//i.test(ua);
const inApp = () => /FBAN|FBAV|Instagram|Zalo|Line\/|TikTok|Messenger/i.test(ua);
const isIPad = () => /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Có nên hiện nút cài không */
export function canInstall() {
  if (isStandalone()) return false;
  return !!evt || isIOS() || inApp() || /Android/.test(ua);
}
export const onInstallChange = f => { subs.add(f); return () => subs.delete(f); };

/** Bấm nút cài */
export async function install() {
  if (evt) {
    const e = evt;
    evt = null;
    e.prompt();
    const r = await e.userChoice.catch(() => null);
    if (r?.outcome !== 'accepted') evt = e; // khách bấm hủy -> giữ để bấm lại được
    emit();
    return r?.outcome === 'accepted';
  }
  guide();
  return false;
}

function guide() {
  document.querySelector('.inst-ov')?.remove();
  const ov = document.createElement('div');
  ov.className = 'inst-ov';
  const here = location.origin + location.pathname.replace(/[^/]*$/, '');
  let body;
  if (inApp()) {
    body = `<h2>Mở bằng trình duyệt trước</h2>
      <p>Bạn đang mở trong ứng dụng khác (Zalo, Facebook…), ở đây không cài được.</p>
      <ol><li>Bấm nút <b>⋯</b> hoặc <b>⋮</b> ở góc màn hình</li><li>Chọn <b>Mở bằng trình duyệt</b> (${isIOS() ? 'Safari' : 'Chrome'})</li><li>Bấm lại nút <b>Cài app</b></li></ol>
      <button class="btn block mt" data-copy>${icon('copy', 's')}Sao chép link</button>`;
  } else if (isIOS() && !iosSafari()) {
    body = `<h2>Cài lên màn hình chính</h2>
      <ol><li>Bấm nút <b>Chia sẻ</b> ${shareIco} (góc trên hoặc dưới màn hình)</li><li>Chọn <b>Thêm vào MH chính</b></li><li>Bấm <b>Thêm</b></li></ol>
      <p class="small">Không thấy mục này? Mở link bằng <b>Safari</b> rồi làm lại.</p>
      <button class="btn block mt" data-copy>${icon('copy', 's')}Sao chép link</button>`;
  } else if (isIOS()) {
    body = `<h2>Chỉ còn 2 chạm</h2>
      <ol><li>Bấm nút <b>Chia sẻ</b> ${shareIco} ${isIPad() ? 'ở góc trên bên phải' : 'ở <b>dưới màn hình</b>'} (mũi tên đang chỉ)</li>
      <li>Kéo xuống, chọn <b>Thêm vào MH chính</b> ${addIco} rồi bấm <b>Thêm</b></li></ol>
      <p class="small">Xong sẽ có biểu tượng <b>Quay Đơn</b> trên màn hình chính, mở toàn màn hình như ứng dụng thật.</p>`;
  } else {
    body = `<h2>Cài lên màn hình chính</h2>
      <ol><li>Bấm menu <b>⋮</b> của trình duyệt (góc trên bên phải)</li><li>Chọn <b>Cài đặt ứng dụng</b> hoặc <b>Thêm vào màn hình chính</b></li></ol>
      <p class="small">Không thấy? Mở link bằng <b>Chrome</b>: ${esc(here)}</p>`;
  }
  const arrow = iosSafari() ? `<div class="inst-arrow ${isIPad() ? 'top' : ''}">${arrowSvg}</div>` : '';
  ov.innerHTML = `<div class="inst-card"><button class="btn icon sm ghost inst-x" aria-label="Đóng">${icon('x')}</button>
    <img src="img/icon-192.png" alt="" class="inst-logo">${body}<button class="btn pri block mt" data-ok>Đã hiểu</button></div>${arrow}`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.querySelector('.inst-x').onclick = close;
  ov.querySelector('[data-ok]').onclick = close;
  ov.addEventListener('click', e => { if (e.target === ov) close(); });
  ov.querySelector('[data-copy]')?.addEventListener('click', async e => {
    try { await navigator.clipboard.writeText(here); e.currentTarget.textContent = 'Đã sao chép'; } catch { /* bỏ qua */ }
  });
}
const shareIco = `<svg class="inst-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8"/></svg>`;
const addIco = `<svg class="inst-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>`;
const arrowSvg = `<svg viewBox="0 0 40 60" width="40" height="60" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 4v48M8 40l12 14 12-14"/></svg>`;

/** Nút cài (tự ẩn khi đã cài / không cài được) */
export function installButton({cls = 'btn', label = 'Cài app lên màn hình chính'} = {}) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls + ' inst-btn';
  b.innerHTML = `${icon('download', 's')}<span>${label}</span>`;
  const upd = () => { b.hidden = !canInstall(); };
  upd();
  onInstallChange(upd);
  b.onclick = () => install();
  return b;
}

/** Thẻ nhắc cài nằm đầu trang, không che nội dung (ẩn 3 ngày nếu bấm Để sau) */
export function installBar() {
  const slot = document.getElementById('instSlot');
  if (!slot || slot.querySelector('.inst-bar:not(.ask-push)')) return;
  const snooze = +localStorage.getItem('qd_inst_later') || 0;
  if (Date.now() - snooze < 3 * 864e5) return;
  const bar = document.createElement('div');
  bar.className = 'inst-bar';
  bar.innerHTML = `<img src="img/icon-192.png" alt=""><div class="grow"><b>Cài Quay Đơn lên màn hình chính</b><div class="xs">Mở nhanh, toàn màn hình, quay ổn định hơn</div></div>
    <button class="btn sm pri" data-i>Cài</button><button class="btn icon sm ghost" data-l aria-label="Để sau">${icon('x', 's')}</button>`;
  const upd = () => { bar.hidden = !canInstall(); };
  upd();
  onInstallChange(upd);
  bar.querySelector('[data-i]').onclick = async () => { if (await install()) bar.remove(); };
  bar.querySelector('[data-l]').onclick = () => { localStorage.setItem('qd_inst_later', Date.now()); bar.remove(); };
  slot.appendChild(bar);
}

const css = document.createElement('style');
css.textContent = `
.inst-ov{position:fixed;inset:0;z-index:2000;background:rgba(15,23,42,.62);display:flex;align-items:center;justify-content:center;padding:20px;animation:pop .18s}
.inst-card{position:relative;background:var(--panel,#fff);color:var(--text,#0f172a);border-radius:20px;padding:24px 22px 20px;max-width:380px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.35)}
.inst-card h2{margin:10px 0 8px;font-size:20px}.inst-card ol{margin:8px 0;padding-left:20px;display:grid;gap:8px;line-height:1.45}.inst-card p{margin:8px 0 0;color:var(--muted,#64748b)}
.inst-logo{width:56px;height:56px;border-radius:14px;box-shadow:0 4px 14px rgba(0,0,0,.15)}
.inst-x{position:absolute;top:10px;right:10px}
.inst-i{width:20px;height:20px;vertical-align:-4px;color:#2563eb}
.inst-arrow{position:fixed;left:50%;bottom:calc(8px + env(safe-area-inset-bottom));transform:translateX(-50%);animation:inst-bob 1s ease-in-out infinite}
.inst-arrow.top{left:auto;right:70px;bottom:auto;top:8px;transform:rotate(180deg)}
@keyframes inst-bob{0%,100%{margin-bottom:0}50%{margin-bottom:-12px}}
.inst-bar{display:flex;align-items:center;gap:10px;padding:10px 10px 10px 12px;margin:8px 28px 0;border-radius:14px;background:var(--panel,#fff);border:1px solid var(--line,#e2e8f0)}
@media (max-width:899px){.inst-bar{margin:8px 12px 0}}
.inst-bar img{width:40px;height:40px;border-radius:10px}.inst-bar .xs{color:var(--muted,#64748b)}
.inst-btn[hidden],.inst-bar[hidden]{display:none!important}`;
document.head.appendChild(css);
