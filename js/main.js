// Khung ứng dụng: đăng nhập, menu, chuyển trang, cập nhật phiên bản
import {$, $$, esc, initials, isMobile, fmtNum, fmtBytes} from './util.js';
import {icon, toast, setBusy} from './ui.js';
import {APP, session, settings, isStaff, isManager, isOwner, accounts, canRecord} from './store.js';
import * as sync from './sync.js';
import {call} from './api.js';
import {uploader} from './uploader.js';
import {rig} from './rig.js';
import {recoverParts} from './station.js';
import {license, loadAppConfig, serverUrlOf, voHan} from './license.js';
import {keepAwake} from './awake.js';
import {installBar} from './install.js';
import {canPay, openPay, gbTxt} from './pay.js';
import {initChat} from './chat.js';
import {pendStart, pendBar, pendLogout, events as pendEvents} from './pending.js';
import {contactButton} from './contact.js';
import {watchUpdates, datKenh} from './update.js';
import {moveCheck, pullOld} from './move.js';
import {canManageDevices, openDevices} from './devices.js';
import {applySkin} from './skin.js';
import {biet} from './gone.js';
import {chaoMoApp, chaoTroLai} from './greet.js';
import * as authPage from './pages/auth.js';
import * as recordPage from './pages/record.js';
import * as ordersPage from './pages/orders.js';
import * as dashPage from './pages/dashboard.js';
import * as settingsPage from './pages/settings.js';

export const LOGO = `<img class="brand-logo" src="img/icon-192.png" alt="">`;

const ROUTES = {
  'quay': {title: 'Quay đơn', icon: 'video', mod: recordPage},
  'don-hang': {title: 'Đơn hàng', icon: 'list', mod: ordersPage},
  'tong-quan': {title: 'Tổng quan', icon: 'chart', mod: dashPage},
  'cai-dat': {title: 'Cài đặt', icon: 'settings', mod: settingsPage},
};

const QUIET = 60e3;
let cleanup = null, refreshTimer = null;
const root = document.getElementById('app');

// ---------------------------------------------------------------- giao diện sáng / tối
export function applyTheme() {
  const t = settings.get('theme');
  document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'light'; // không theo máy: tự bấm chọn Tối mới tối
  applySkin(); // màu thanh trên cùng, trang trí theo mùa
}

// ---------------------------------------------------------------- khung
function shell() {
  const s = session.get();
  const nav = Object.entries(ROUTES).filter(([k]) => !(isStaff() && k === 'tong-quan')).map(([k, r]) => `<a href="#/${k}" data-r="${k}">${icon(r.icon)}<span>${r.title}</span>${k === 'don-hang' ? '<span class="badge hide" data-qbadge></span>' : ''}</a>`).join('');
  root.innerHTML = `<div class="app">
    <aside class="side">
      <div class="brand">${LOGO}<div><div class="brand-name">Quay & Quản lý đơn</div><div class="brand-sub">Phiên bản ${APP.version}</div></div></div>
      <nav class="menu">${nav}</nav>
      <div class="side-foot">
        <div id="upStatus" class="mb"></div>
        <div class="shop-chip"><div class="avatar">${esc(initials(s.account?.name || s.shopName))}</div>
          <div class="grow"><div class="ellipsis" style="font-weight:650">${esc(whoLabel(s))}</div><div class="xs faint ellipsis" id="devName"></div></div></div>
      </div>
    </aside>
    <div class="main">
      <header class="top" id="top">${LOGO.replace('brand-logo', 'top-logo')}<h1 id="pageTitle"></h1><div class="grow"></div><div class="row nowrap" id="topRight"></div><span id="lienHe"></span><button class="btn icon" id="refresh" title="Làm mới" aria-label="Làm mới">${icon('refresh')}</button></header>
      <div id="skinBar"></div><div id="licBar"></div><div id="instSlot"></div>
      <main class="content" id="page"></main>
    </div>
    <nav class="bottom-nav">${nav}</nav>
  </div>`;
  window.addEventListener('scroll', () => $('#top')?.classList.toggle('scrolled', scrollY > 4), {passive: true});
  $('#refresh').onclick = e => refreshPage(e.currentTarget);
  renderStatus();
  renderLicense();
  applySkin();
}

/** Tên hiển thị của tài khoản đang đăng nhập */
export function whoLabel(s = session.get()) {
  if (!s) return '';
  if (s.role === 'staff' && s.account) return `${s.account.name} · ${s.account.station}${s.account.branch ? ' · ' + s.account.branch : ''}`;
  if (s.role === 'manager' && s.account) return `${s.account.name} · CN ${s.account.branch}`;
  return s.shopName;
}

// ---------------------------------------------------------------- bản quyền: thanh thông báo + màn hình khóa
export function vendorButtons(v = license.vendor) {
  return [v.phone && `<a class="btn" href="tel:${esc(v.phone)}">${icon('phone')}${esc(v.phone)}</a>`,
    v.zalo && `<a class="btn" href="https://zalo.me/${esc(v.zalo)}" target="_blank" rel="noopener">Zalo</a>`,
    v.email && `<a class="btn" href="mailto:${esc(v.email)}">Email</a>`,
    v.web && `<a class="btn" href="${esc(v.web)}" target="_blank" rel="noopener">${icon('external')}Website</a>`].filter(Boolean).join('');
}

/** Cửa hàng trả tiền theo bộ nhớ: báo trước ở 80% và 95%, báo khi đầy, báo khi phần đã mua sắp hết hạn */
function memMsgs(m, msgs) {
  if (m.unl) return;
  const buy = isStaff() ? ' Báo quản lý cửa hàng để mua thêm bộ nhớ.' : canPay() ? ' <a href="#" data-pay><b>Mua thêm bộ nhớ</b></a>' + (isOwner() ? ' hoặc xóa bớt video cũ.' : '.') : ' Liên hệ nhà cung cấp để có thêm bộ nhớ, hoặc xóa bớt video cũ.';
  const has = `<b>${fmtBytes(m.used || 0)}/${gbTxt(m.gb)}</b>`, p = m.gb > 0 ? (m.used || 0) / (m.gb * 1e9) : 1, day = t => new Date(t).toLocaleDateString('vi-VN');
  const why = m.lapsed ? 'Bộ nhớ đã mua hết hạn. ' : '';
  if (m.full && (m.stop || Date.now() >= m.graceEnd)) msgs.push(['bad', `${why}Bộ nhớ đã đầy: ${has}. Vẫn quay bình thường, nhưng video mới <b>nằm trên máy này</b> và tự tải lên khi có chỗ. Đừng xóa app.${buy}`]);
  else if (m.full) msgs.push(['bad', `${why}Bộ nhớ đã đầy: ${has}. Video vẫn tải lên được tới <b>${day(m.graceEnd)}</b>, sau đó video mới nằm trên máy chờ có chỗ.${buy}`]);
  else if (p >= 0.8) msgs.push([p >= 0.95 ? 'bad' : 'warn', `${why}${p >= 0.95 ? 'Bộ nhớ gần đầy' : 'Bộ nhớ sắp đầy'}: ${has}.${buy}`]);
  const d = m.until ? Math.ceil((m.until - Date.now()) / 864e5) : null;
  if (d != null && d <= 7) msgs.push(['warn', d > 0 ? `Bộ nhớ đã mua còn <b>${d} ngày</b>. Hết hạn thì về mức miễn phí ${gbTxt(Math.max(m.free, m.own || 0))}, video đang lưu không bị xóa vì hết hạn.${isStaff() ? ' Báo quản lý cửa hàng để mua tiếp.' : canPay() ? ' <a href="#" data-pay><b>Mua tiếp</b></a>' : ''}` : `Bộ nhớ đã mua vừa hết hạn.${buy}`]);
}
let annTimer = null;
function renderLicense() {
  // thông báo có hẹn giờ: đúng giờ thì tự ẩn, không cần tải lại trang
  clearTimeout(annTimer);
  if (license.messageLeft > 0) annTimer = setTimeout(renderLicense, Math.min(license.messageLeft + 500, 864e5));
  const st = license.state, l = license.lic, s = session.get();
  // màn hình khóa
  let lock = document.getElementById('licLock');
  if (license.blocked && s?.key) {
    if (rig.running) rig.stopAll();
    const days = l?.graceDays || 7;
    const T = {
      locked: ['lock', 'Cửa hàng đang bị tạm khóa', 'Vui lòng liên hệ nhà cung cấp để được hỗ trợ.'],
      pending: ['clock', 'Đang chờ kích hoạt', `Cửa hàng của bạn đã được ghi nhận và đang chờ nhà cung cấp kích hoạt. Mã cửa hàng: <b class="mono">${esc((s.shopId || '').slice(0, 8).toUpperCase())}</b>`],
      device: ['phone', 'Đã đủ số thiết bị của gói', `Gói hiện tại cho phép tối đa ${esc(l?.features?.maxDevices)} thiết bị và đã dùng hết. ${canManageDevices() ? 'Gỡ máy không còn dùng để dùng máy này, hoặc nâng gói để có thêm thiết bị.' : isStaff() || isManager() ? 'Báo chủ cửa hàng vào Cài đặt → Cửa hàng → Thiết bị để gỡ máy cũ, hoặc nâng gói.' : 'Liên hệ nhà cung cấp để nâng gói hoặc gỡ thiết bị cũ.'}`],
      update: ['refresh', 'Cần cập nhật ứng dụng', 'Đã có phiên bản mới bắt buộc. Bấm Cập nhật để tiếp tục sử dụng.'],
      script: ['drive', 'Cần cập nhật mã Google của cửa hàng', 'Mã Google của cửa hàng quá cũ. Liên hệ nhà cung cấp để được hỗ trợ cập nhật (giữ nguyên đơn hàng và video).'],
      expired: ['alert', 'Đã hết hạn sử dụng', 'Liên hệ nhà cung cấp để gia hạn. Video đã lưu vẫn còn nguyên trong Google Drive của bạn.'],
      offline: ['wifi-off', 'Không kiểm tra được bản quyền', `Thiết bị chưa kết nối được máy chủ bản quyền quá ${days} ngày. Hãy kiểm tra mạng rồi bấm Kiểm tra lại.`],
    }[st] || ['alert', 'Không dùng được', ''];
    if (!lock) { lock = document.createElement('div'); lock.id = 'licLock'; lock.className = 'overlay'; lock.style.zIndex = 150; document.body.appendChild(lock); }
    lock.innerHTML = `<div class="dialog mid"><div class="dialog-body" style="padding:28px">
      <div class="empty" style="padding:8px 0 16px">${icon(T[0], 'xl')}<h2 class="mt-s">${T[1]}</h2><p class="mt-s">${T[2]}</p>
      ${license.message ? `<div class="alert warn" style="text-align:left">${icon('info')}<div>${esc(license.message)}</div></div>` : ''}</div>

      <div class="row" style="justify-content:center">
        ${st === 'expired' && canPay() && !isStaff() ? `<button class="btn pri lg" data-pay>${icon('qr')}Gia hạn ngay</button>` : ''}
        ${st === 'device' && canManageDevices() ? `<button class="btn pri lg" data-devs>${icon('phone')}Gỡ thiết bị cũ</button>` : ''}
        ${st === 'device' && canPay() && isOwner() ? `<button class="btn" data-pay>${icon('qr')}Nâng gói</button>` : ''}
        ${st === 'update' ? `<button class="btn pri lg" data-upd>${icon('refresh')}Cập nhật</button>` : `<button class="btn ${st === 'expired' && canPay() ? '' : 'pri'}" data-retry>${icon('refresh')}Kiểm tra lại</button>`}
        ${vendorButtons()}
      </div>
      <div class="center mt"><button class="btn ghost sm" data-out>${icon('logout', 's')}Đăng xuất</button></div></div></div>`;
    lock.querySelector('[data-retry]')?.addEventListener('click', async e => { const b = e.currentTarget; b.disabled = true; await refreshShop(); await license.check(); b.disabled = false; if (license.blocked) toast('Vẫn chưa dùng được', 'warn'); });
    lock.querySelector('[data-upd]')?.addEventListener('click', e => { setBusy(e.currentTarget, true); watchUpdates.now ? watchUpdates.now(true) : location.reload(); });
    lock.querySelector('[data-out]').onclick = () => logout();
    lock.querySelector('[data-pay]')?.addEventListener('click', () => openPay());
    lock.querySelector('[data-devs]')?.addEventListener('click', () => openDevices());
  } else if (lock) lock.remove();
  // thanh thông báo
  const bar = document.getElementById('licBar');
  if (!bar) return;
  const msgs = [];
  const dl = license.daysLeft, mem = license.mem;
  const pay = canPay() ? (isStaff() ? ' Báo quản lý cửa hàng để gia hạn.' : ' <a href="#" data-pay><b>Gia hạn ngay</b></a> bằng chuyển khoản QR, tự kích hoạt.') : '';
  const soon = dl != null && dl <= 3;
  if (st === 'trial') msgs.push([soon ? 'warn' : 'info', `Dùng thử${dl != null ? ` còn <b>${Math.max(0, dl)} ngày</b>` : ''}${soon ? '. Hết hạn vẫn xem được video cũ nhưng <b>không quay được đơn mới</b>.' : voHan(license.feature('maxDevices')) ? '.' : ' · tối đa ' + esc(l?.features?.maxDevices ?? '') + ' thiết bị.'}` + (pay ? (soon || isStaff() ? pay.replace('Gia hạn ngay', 'Mua gói') : ' <a href="#" data-pay><b>Mua gói</b></a>') : ' Liên hệ nhà cung cấp để mua bản quyền.')]);
  if (st === 'expired') msgs.push(['bad', 'Đã hết hạn sử dụng. Bạn vẫn xem và tìm được video cũ nhưng <b>không quay được đơn mới</b>.' + (pay || ' Liên hệ nhà cung cấp để gia hạn.')]);
  if (st === 'active' && dl != null && dl <= 7) msgs.push(['warn', `Bản quyền sắp hết hạn: còn <b>${Math.max(0, dl)} ngày</b>.` + pay]);
  if (mem && !license.blocked) memMsgs(mem, msgs);
  const u = l?.usage, fq = l?.features || {};
  if (!mem && u && st !== 'expired') {
    const parts = [];
    if (fq.maxOrders > 0 && u.n >= fq.maxOrders * 0.8) parts.push(`<b>${u.n.toLocaleString('vi-VN')}/${fq.maxOrders.toLocaleString('vi-VN')} đơn</b>`);
    if (fq.maxGB > 0 && u.bytes / 1e9 >= fq.maxGB * 0.8) parts.push(`<b>${(u.bytes / 1e9).toFixed(1)}/${fq.maxGB} GB</b>`);
    const full = (fq.maxOrders > 0 && u.n >= fq.maxOrders) || (fq.maxGB > 0 && u.bytes / 1e9 >= fq.maxGB);
    if (parts.length) msgs.push([full ? 'bad' : 'warn', (full ? 'Đã dùng hết hạn mức tháng này: ' : 'Sắp hết hạn mức tháng này: ') + parts.join(' · ') + '.' + (full ? ' Vẫn quay được, video được giữ trên máy và tự tải lên khi nâng gói hoặc sang tháng mới.' : '') + (pay ? pay.replace('Gia hạn ngay', 'Nâng gói') : '')]);
  }
  if (location.hostname.endsWith('github.io')) msgs.push(['warn', `Ứng dụng đã có địa chỉ mới: <a href="https://quaydonhang.com/" target="_blank" rel="noopener"><b>quaydonhang.com</b></a>. ${uploader.count ? `Đợi tải lên hết <b>${uploader.count} video</b> trên máy này, rồi mở` : 'Mở'} địa chỉ mới, đăng nhập lại và cài lên màn hình chính. Đơn hàng, video giữ nguyên.`]);
  if (uploader.foreign) msgs.push(['warn', `Máy này còn <b>${uploader.foreign} video</b> của cửa hàng <b>${esc(uploader.foreignNames.join(', '))}</b> chưa tải lên. Video được giữ trên máy: đăng nhập lại cửa hàng đó để tải lên.`]);
  contactButton($('#lienHe'));
  if (pullMsg) msgs.push(['info', pullMsg]);
  if (pendBar()) msgs.push(['warn', pendBar()]);
  if (license.message && !license.blocked) msgs.push([l.level === 'warn' ? 'warn' : l.level === 'bad' ? 'bad' : 'info', esc(license.message)]);
  if (s?.hosted && !s.cloud && s.drive && !s.drive.connected) msgs.push(['warn', isStaff() ? 'Cửa hàng <b>chưa kết nối Google Drive</b>. Video quay xong được giữ trên máy và tự tải lên khi quản lý kết nối xong.' : 'Cửa hàng <b>chưa kết nối Google Drive</b> nên chưa tải video lên được. <a href="#/cai-dat?tab=cuahang">Kết nối ngay</a> (đăng nhập Google ' + esc(s.drive.wanted || '') + ' một lần).']);
  if (s && !s.hosted && s.shopId && l?.latestScriptVersion > (s.scriptVersion || 0)) msgs.push(['info', isOwner() ? `Có bản cập nhật mã Google của cửa hàng (bản ${l.latestScriptVersion}). <a href="#/cai-dat?tab=cuahang">Cập nhật ngay</a>, chỉ cần đăng nhập Google.` : 'Có bản cập nhật mã Google của cửa hàng. Báo quản lý cửa hàng vào Cài đặt → Cửa hàng bấm Cập nhật.']);
  bar.innerHTML = msgs.map(([k, m]) => `<div class="alert ${k}" style="margin:8px 28px 0;border-radius:12px">${icon(k === 'info' ? 'info' : 'alert')}<div class="grow small">${m}</div></div>`).join('');
  bar.querySelectorAll('[data-pay]').forEach(x => x.onclick = e => { e.preventDefault(); openPay(); });
}
const licSigOf = () => JSON.stringify([license.state, {...license.lic?.features, maxGB: 0, maxOrders: 0}, {...license.lic?.config, skin: 0, ban: 0}]); // đổi giao diện hay mua thêm bộ nhớ không được làm khởi động lại camera đang quay
let licSig = licSigOf();
let memStop = false;
license.addEventListener('change', () => {
  renderLicense();
  const stop = !!license.mem?.stop;
  if (memStop && !stop) uploader.kick(true); // vừa có thêm chỗ: tải ngay, không chờ lượt thử sau
  memStop = stop;
  if (license.lic) datKenh(license.lic.config?.ban === 'thu' ? 'thu' : ''); // cửa hàng được dùng bản mới trước
  const sig = licSigOf();
  if (sig === licSig) return;
  licSig = sig;
  rig.reload();
  if (document.getElementById('page')) route();
});

// cửa hàng đã chuyển lên máy chủ trung tâm: máy này đang đăng nhập mã Google cũ -> đăng nhập lại máy chủ mới
license.addEventListener('moved', async e => {
  const s = session.get();
  if (!s?.key || s.hosted) return;
  try {
    const d = await call('shopLogin', {account: e.detail.shopName}, {url: serverUrlOf(), key: s.key, timeout: 45000});
    if (!d.found) throw new Error('not found');
    accounts.list().filter(a => a.url === s.url).forEach(a => accounts.remove(a.id));
    await rig.stopAll();
    authPage.startSession(serverUrlOf(), s.key, d, true);
    toast('Cửa hàng đã chuyển lên máy chủ mới');
    location.reload();
  } catch {
    accounts.list().filter(a => a.url === s.url).forEach(a => accounts.remove(a.id));
    logout('Cửa hàng đã chuyển lên máy chủ mới. Hãy đăng nhập lại (nhân viên xin quản lý cấp lại mật khẩu).');
  }
});

function renderStatus() {
  const n = uploader.count;
  $$('[data-qbadge]').forEach(b => { b.textContent = n; b.classList.toggle('hide', !n); });
  const el = $('#upStatus');
  if (el) {
    if (!navigator.onLine) el.innerHTML = `<span class="pill warn">${icon('wifi-off', 's')}Mất mạng · ${n} video chờ</span>`;
    else if (uploader.current) el.innerHTML = `<div class="small muted mb" style="margin-bottom:6px">Đang tải lên · ${n} video</div><div class="progress"><i style="width:${uploader.current.pct}%"></i></div>`;
    else if (n) el.innerHTML = `<span class="pill warn">${icon('cloud', 's')}${n} video chờ tải lên</span>`;
    else el.innerHTML = `<span class="pill ok">${icon('check', 's')}Đã lưu hết lên Drive</span>`;
  }
  const dn = $('#devName');
  if (dn) dn.textContent = settings.get('deviceName');
}
uploader.addEventListener('change', renderStatus);
pendEvents.addEventListener('change', renderLicense);
let foreignSeen = 0;
uploader.addEventListener('change', () => { if ((uploader.foreign || 0) !== foreignSeen) { foreignSeen = uploader.foreign || 0; renderLicense(); } });
window.addEventListener('online', renderStatus);
window.addEventListener('offline', renderStatus);

async function route() {
  if (!session.get()?.key) return;
  let key = (location.hash.match(/^#\/([\w-]+)/) || [])[1];
  if (!ROUTES[key] || (key === 'tong-quan' && isStaff()) || (key === 'quay' && !canRecord())) { location.replace(homeRoute()); return; }
  if (!$('#page')) shell();
  const r = ROUTES[key];
  if (cleanup) { try { cleanup(); } catch { /* bỏ qua */ } cleanup = null; }
  $$('[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === key));
  $$('[data-r="quay"]').forEach(a => { a.hidden = !canRecord(); });
  $('#pageTitle').textContent = r.title;
  document.title = `${r.title} · ${APP.name}`;
  $('#topRight').innerHTML = '';
  const page = $('#page');
  page.className = 'content' + (key === 'quay' ? ' full' : '');
  document.body.className = document.body.className.replace(/\broute-\S+/g, '').trim() + ' route-' + key;
  page.innerHTML = '';
  scrollTo(0, 0);
  cleanup = await r.mod.render(page, {topRight: $('#topRight'), go: k => location.hash = '#/' + k}) || null;
}
window.addEventListener('hashchange', route);
/** Trang đầu: quay đơn; quản lý cửa hàng có chi nhánh thì vào Tổng quan */
const homeRoute = () => canRecord() ? '#/quay' : '#/tong-quan';

// ---------------------------------------------------------------- đăng nhập / đăng xuất
export function onLoggedIn(fresh = false) {
  root.innerHTML = '';
  rig.reload(); // camera theo tài khoản vừa đăng nhập
  refreshShop().then(() => {
    // máy chủ ghi nhận máy này cho cửa hàng vừa đăng nhập xong rồi mới tải video chờ (tải trước sẽ bị từ chối)
    license.check().finally(() => { uploader.kick(); pendStart(); }); pullPrefs();
    // vừa đăng nhập: tài khoản không quay đơn (quản lý có chi nhánh) -> vào Tổng quan
    if (fresh && !canRecord() && /^#\/quay/.test(location.hash)) location.hash = homeRoute();
  });
  // kiểm tra lại tài khoản định kỳ: quản lý đổi tên / khóa tài khoản thì áp dụng ngay
  if (!refreshTimer) refreshTimer = setInterval(() => { if (session.get()?.key && navigator.onLine && !document.hidden) refreshShop(); }, 5 * 60e3);
  // vừa đăng nhập: luôn vào trang chính (Quay đơn, hoặc Tổng quan nếu tài khoản không quay đơn)
  const home = homeRoute();
  if (fresh ? location.hash !== home : (!location.hash || location.hash === '#/')) location.hash = home; // hashchange -> route()
  else route();
  setTimeout(installBar, 4000);
  chaoMoApp(fresh);
}

// ---------------------------------------------------------------- tự làm mới: cấu hình tài khoản + dữ liệu, không cần tải lại trang
let pendingApply = false;
async function pullPrefs() {
  try { await sync.pull(); } catch { /* mất mạng: dùng cấu hình đang có */ }
}
function applySynced() {
  applyTheme();
  if (rig.recordingCount) { pendingApply = true; return; } // đang quay: áp dụng khi xong đơn
  pendingApply = false;
  rig.reload();
  const key = (location.hash.match(/^#\/([\w-]+)/) || [])[1];
  const busy = document.querySelector('.overlay') || (document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName));
  if (key === 'cai-dat' && busy) { toast('Cấu hình vừa được cập nhật từ thiết bị khác'); return; }
  if (key !== 'quay') route();
}
sync.events.addEventListener('change', applySynced);
rig.addEventListener('change', () => { if (pendingApply && !rig.recordingCount) applySynced(); });

/** Nút Làm mới (có ở mọi trang, mọi tài khoản): tải lại cấu hình, bản quyền, dữ liệu của trang đang xem. Không ngắt đơn đang quay. */
async function refreshPage(btn) {
  if (btn.disabled) return;
  if (!navigator.onLine) return toast('Đang mất mạng, chưa làm mới được', 'warn');
  setBusy(btn, true);
  try {
    const jobs = [];
    const key = (location.hash.match(/^#\/([\w-]+)/) || [])[1];
    await Promise.all([refreshShop(), pullPrefs(), license.check()]);
    if (!session.get()?.key) return;
    uploader.kick();
    if (key === 'quay') { if (!rig.recordingCount) { rig.reload(); await Promise.all(rig.list.filter(s => s.state === 'error').map(s => rig.startOne(s))); } }
    else if (key === 'cai-dat') await route();
    else window.dispatchEvent(new CustomEvent('qd:refresh', {detail: {force: true, wait: p => jobs.push(p)}}));
    await Promise.all(jobs);
    toast('Đã làm mới');
    watchUpdates.now?.(); // có bản mới và máy đã tải hết video: đổi bản ngay
  } catch (e) { toast(e.message, 'bad'); }
  finally { if (btn.isConnected) setBusy(btn, false); }
}

// đơn đang quay dở lúc app bị tắt hẳn lần trước: ghép lại và tải lên
setTimeout(() => recoverParts().then(l => { if (l.length) toast(`Đã cứu lại video đơn ${l.join(', ')} đang quay dở lúc ứng dụng bị tắt`, 'warn', 8000); }), 2500);

let lastWake = 0;
function wake(e) {
  if (document.hidden || !session.get()?.key || !navigator.onLine) return;
  const now = Date.now();
  if (now - lastWake < 20e3) return;
  lastWake = now;
  pullPrefs();
  window.dispatchEvent(new Event('qd:refresh')); // các trang tự tải lại dữ liệu
  if (now - (wake.shop || 0) > 60e3) { wake.shop = now; refreshShop(); }
  // vừa quay lại app thì hỏi ngay quản trị có đổi gì không (giao diện, gói, thông báo); đang mở sẵn thì 5 phút một lần
  if (now - (wake.lic || 0) > (e?.type === 'visibilitychange' ? 60e3 : 300e3)) { wake.lic = now; license.check(); }
}
document.addEventListener('visibilitychange', wake);
document.addEventListener('visibilitychange', () => {
  // app nằm sẵn trong máy, mở lại sau từ 4 giờ cũng tính là vừa vào app: về chế độ quay
  if (chaoTroLai(rig.recordingCount) && !rig.recordingCount) rig.list.forEach(s => s.setMode('video'));
});
keepAwake();
window.addEventListener('focus', wake);
window.addEventListener('online', wake);
setInterval(() => { lastWake = 0; wake(); }, 60e3);

export async function logout(msg) {
  await rig.stopAll();
  await sync.flush();
  await pendLogout();
  session.clear();
  if (cleanup) { try { cleanup(); } catch { /* bỏ qua */ } cleanup = null; }
  document.body.className = document.body.className.replace(/\broute-\S+/g, '').trim();
  root.innerHTML = '';
  authPage.render(root, {onDone: () => onLoggedIn(true), message: msg});
  applySkin();
}

/** Cửa hàng dùng mã Google riêng: số ngày lưu video do nhà cung cấp đặt được gửi kèm cấu hình, máy của quản lý áp dụng giúp */
async function pushKeepDays() {
  const s = session.get(), want = license.lic?.config?.keepDays;
  if (!s?.key || s.hosted || (s.role || 'owner') !== 'owner' || want == null) return;
  const months = Math.ceil(want / 31); // mã Google bản cũ chỉ hiểu tháng
  if (s.keepDays != null ? s.keepDays === want : s.retentionMonths === months) return;
  try { const d = await call('settings', {keepDays: want, retentionMonths: months}); session.patch({keepDays: d.keepDays, retentionMonths: d.retentionMonths}); } catch { /* thử lại lần sau */ }
}
license.addEventListener('change', pushKeepDays);

/** Cửa hàng loại cũ: chuyển sang loại mới rồi chép đơn sang (máy của chủ cửa hàng làm) */
let pullMsg = '';
async function toNew() {
  const s = session.get();
  if (s?.cloud) {
    if (!s.old || !isOwner()) return;
    const n = await pullOld(r => { pullMsg = r ? `Đang chuyển đơn cũ sang: <b>${fmtNum(r.off)}/${fmtNum(r.total)}</b>. Vẫn dùng app bình thường.` : ''; renderLicense(); });
    if (n) window.dispatchEvent(new Event('qd:refresh'));
    return;
  }
  const d = await moveCheck(authPage.startSession);
  if (d === 'later') { setTimeout(toNew, 30e3); return; }
  if (!d) return;
  toast('Cửa hàng đã được nâng cấp. Tên và mật khẩu đăng nhập giữ nguyên' + (d.shopName !== s.shopName ? `, tên đăng nhập mới là ${d.shopName}` : ''), 'ok', 7000);
  onLoggedIn();
}

async function refreshShop() {
  try {
    const before = JSON.stringify([session.get()?.role, session.get()?.account, canRecord()]);
    const d = await call('login', {}, {timeout: 30000});
    session.patch({shopName: d.shopName, folderUrl: d.folderUrl, sheetUrl: d.sheetUrl, retentionMonths: d.retentionMonths, keepDays: d.keepDays,
      shopId: d.shopId || '', ownerEmail: d.ownerEmail || '', scriptVersion: d.version || 0, total: d.total || 0, month: d.month || 0, role: d.role || 'owner', account: d.account || null,
      hosted: !!d.hosted, cloud: !!d.cloud, drive: d.drive || null, owner: d.owner || null, features: d.features || {}, branches: d.branches || [], old: d.old || null});
    renderLicense();
    biet(d.goneT);
    toNew();
    if (JSON.stringify([session.get().role, session.get().account, canRecord()]) !== before) {
      // quản lý vừa đổi tên của tài khoản này
      rig.reload();
      root.innerHTML = '';
      route();
    }
    const nameNow = d.shopName; // cửa hàng đổi tên: tài khoản đã lưu trên máy này cũng đổi theo
    if (nameNow) accounts.rename(session.get(), nameNow);
  } catch (e) {
    if (e.auth && /cửa hàng đã bị khóa/.test(e.message)) {
      const v = license.vendor || {};
      return logout('Cửa hàng đang bị khóa. Hãy liên hệ nhà cung cấp' + (v.phone || v.zalo ? ' (' + (v.phone || v.zalo) + ')' : '') + ' để mở lại. Mật khẩu và đơn hàng của bạn không thay đổi.');
    }
    if (e.auth) { const ss = session.get(); if (ss) accounts.forgetKey(ss.url, ss.key); }
    if (e.auth) logout(isStaff() || isManager() ? 'Mật khẩu của bạn đã được đổi hoặc tài khoản bị khóa. Hãy đăng nhập lại.' : 'Mật khẩu cửa hàng đã được đổi. Hãy đăng nhập lại.');
  }
}

// đang quay mà chuyển sang trang khác: hiện nút nổi "Đang quay" để quay lại (camera vẫn ghi hình)
function recPill() {
  let el = document.getElementById('recPill');
  const n = rig.recordingCount, onRec = /^#\/quay|^#?$/.test(location.hash.split('?')[0]);
  if (!n || onRec) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('a'); el.id = 'recPill'; el.href = '#/quay';
    el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(var(--nav, 0px) + env(safe-area-inset-bottom) + 14px);z-index:120;background:#dc2626;color:#fff;padding:10px 16px;border-radius:999px;font-weight:700;font-size:14px;box-shadow:0 4px 14px #0004;text-decoration:none;white-space:nowrap;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis;box-sizing:border-box';
    document.body.appendChild(el);
  }
  const code = rig.list.find(x => x.state === 'recording')?.order?.code || '';
  el.textContent = `● Đang quay${code ? ' đơn ' + code : ''} · bấm để quay lại`;
}
rig.addEventListener('change', recPill);
rig.addEventListener('change', () => { if (rig.recordingCount) document.getElementById('chao')?.remove(); }); // vào đơn là nhường chỗ ngay
window.addEventListener('hashchange', recPill);

// thông báo kiểm tra ô nhập bằng tiếng Việt (trình duyệt mặc định hiện tiếng Anh: "Please fill out this field")
document.addEventListener('invalid', e => {
  const el = e.target;
  if (!el.setCustomValidity) return;
  const v = el.validity;
  el.setCustomValidity(v.valueMissing ? 'Vui lòng điền vào ô này' : v.tooShort ? `Cần ít nhất ${el.minLength} ký tự` : v.typeMismatch ? 'Giá trị chưa đúng định dạng'
    : v.patternMismatch ? (el.title || 'Giá trị chưa đúng định dạng') : v.rangeUnderflow || v.rangeOverflow ? 'Giá trị nằm ngoài khoảng cho phép' : '');
}, true);
document.addEventListener('input', e => { if (e.target.setCustomValidity && e.target.validationMessage) e.target.setCustomValidity(''); }, true);

// mở trang tìm đơn khi máy quét cầm tay quét ngoài trang Quay
rig.addEventListener('search-code', e => { location.hash = '#/don-hang?q=' + encodeURIComponent(e.detail); });

// ---------------------------------------------------------------- khởi động
async function boot() {
  applyTheme();
  try { navigator.storage?.persist?.(); } catch { /* bỏ qua */ }
  await loadAppConfig();
  initChat();
  // camera đang mở mà vừa quay xong chưa tới 1 phút: có thể sắp quét đơn kế tiếp, chưa đổi bản
  let work = Date.now();
  rig.addEventListener('change', () => { if (rig.recordingCount) work = Date.now(); });
  watchUpdates(() => rig.recordingCount || (rig.running && Date.now() - work < QUIET) || uploader.current || (!document.hidden && (document.querySelector('.overlay') || (document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.value))));
  const p = new URLSearchParams(location.search);
  const invite = p.get('s');
  if (invite) history.replaceState(null, '', location.pathname + location.hash);
  const s = session.get();
  if (s?.key && (!invite || invite === s.url)) {
    // phiên cũ (trước 2.6): ghi nhớ tài khoản để lần sau không phải nhập lại
    if (!accounts.list().some(a => a.url === s.url)) accounts.save({url: s.url, shopName: s.shopName, role: s.role || 'owner', name: s.account?.name || '', station: s.account?.station || '', key: s.key});
    onLoggedIn();
  } else {
    authPage.render(root, {onDone: () => onLoggedIn(true), invite});
    applySkin();
  }
}
boot();
export {isMobile};
