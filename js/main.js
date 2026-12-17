// Khung ứng dụng: đăng nhập, menu, chuyển trang, cập nhật phiên bản
import {$, $$, esc, initials, isMobile} from './util.js';
import {icon, toast} from './ui.js';
import {APP, session, settings} from './store.js';
import {call} from './api.js';
import {uploader} from './uploader.js';
import {rig} from './rig.js';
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

let cleanup = null;
const root = document.getElementById('app');

// ---------------------------------------------------------------- giao diện sáng / tối
export function applyTheme() {
  const t = settings.get('theme');
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#111827' : '#ffffff');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

// ---------------------------------------------------------------- khung
function shell() {
  const s = session.get();
  const nav = Object.entries(ROUTES).map(([k, r]) => `<a href="#/${k}" data-r="${k}">${icon(r.icon)}<span>${r.title}</span>${k === 'don-hang' ? '<span class="badge hide" data-qbadge></span>' : ''}</a>`).join('');
  root.innerHTML = `<div class="app">
    <aside class="side">
      <div class="brand">${LOGO}<div><div class="brand-name">Quay & Quản lý đơn</div><div class="brand-sub">Phiên bản ${APP.version}</div></div></div>
      <nav class="menu">${nav}</nav>
      <div class="side-foot">
        <div id="upStatus" class="mb"></div>
        <div class="shop-chip"><div class="avatar">${esc(initials(s.shopName))}</div>
          <div class="grow"><div class="ellipsis" style="font-weight:650">${esc(s.shopName)}</div><div class="xs faint ellipsis" id="devName"></div></div></div>
      </div>
    </aside>
    <div class="main">
      <header class="top" id="top">${LOGO.replace('brand-logo', 'top-logo')}<h1 id="pageTitle"></h1><div class="grow"></div><div class="row nowrap" id="topRight"></div></header>
      <main class="content" id="page"></main>
    </div>
    <nav class="bottom-nav">${nav}</nav>
  </div>`;
  window.addEventListener('scroll', () => $('#top')?.classList.toggle('scrolled', scrollY > 4), {passive: true});
  renderStatus();
}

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
window.addEventListener('online', renderStatus);
window.addEventListener('offline', renderStatus);

async function route() {
  if (!session.get()?.key) return;
  let key = (location.hash.match(/^#\/([\w-]+)/) || [])[1];
  if (!ROUTES[key]) { location.replace('#/quay'); return; }
  if (!$('#page')) shell();
  const r = ROUTES[key];
  if (cleanup) { try { cleanup(); } catch { /* bỏ qua */ } cleanup = null; }
  $$('[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === key));
  $('#pageTitle').textContent = r.title;
  document.title = `${r.title} · ${APP.name}`;
  $('#topRight').innerHTML = '';
  const page = $('#page');
  page.className = 'content' + (key === 'quay' ? ' full' : '');
  page.innerHTML = '';
  scrollTo(0, 0);
  cleanup = await r.mod.render(page, {topRight: $('#topRight'), go: k => location.hash = '#/' + k}) || null;
}
window.addEventListener('hashchange', route);

// ---------------------------------------------------------------- đăng nhập / đăng xuất
export function onLoggedIn() {
  root.innerHTML = '';
  uploader.kick();
  if (!location.hash || location.hash === '#/') location.hash = '#/quay'; // hashchange -> route()
  else route();
}

export async function logout(msg) {
  await rig.stopAll();
  session.clear();
  if (cleanup) { try { cleanup(); } catch { /* bỏ qua */ } cleanup = null; }
  root.innerHTML = '';
  authPage.render(root, {onDone: onLoggedIn, message: msg});
}

async function refreshShop() {
  try {
    const d = await call('login', {}, {timeout: 30000});
    session.patch({shopName: d.shopName, folderUrl: d.folderUrl, sheetUrl: d.sheetUrl, retentionMonths: d.retentionMonths});
  } catch (e) {
    if (e.auth) logout('Mật khẩu cửa hàng đã được đổi. Hãy đăng nhập lại.');
  }
}

// mở trang tìm đơn khi máy quét cầm tay quét ngoài trang Quay
rig.addEventListener('search-code', e => { location.hash = '#/don-hang?q=' + encodeURIComponent(e.detail); });

// ---------------------------------------------------------------- cập nhật phiên bản
function watchUpdates() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then(reg => {
    const show = w => {
      if (document.querySelector('.banner')) return;
      const b = document.createElement('div');
      b.className = 'banner';
      b.innerHTML = `${icon('refresh')}<span class="grow">Đã có phiên bản mới</span><button class="btn sm pri">Cập nhật</button>`;
      b.querySelector('button').onclick = () => {
        if (rig.recordingCount) { toast('Hãy kết thúc các đơn đang quay trước khi cập nhật', 'warn'); return; }
        w.postMessage('skip');
      };
      document.body.appendChild(b);
    };
    if (reg.waiting && navigator.serviceWorker.controller) show(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) show(w); });
    });
    setInterval(() => reg.update().catch(() => {}), 30 * 60000);
  }).catch(() => {});
  // chỉ tải lại khi người dùng bấm Cập nhật (không tải lại ở lần cài đầu tiên)
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; location.reload(); } });
}

// ---------------------------------------------------------------- khởi động
function boot() {
  applyTheme();
  watchUpdates();
  const p = new URLSearchParams(location.search);
  const invite = p.get('s');
  if (invite) history.replaceState(null, '', location.pathname + location.hash);
  const s = session.get();
  if (s?.key && (!invite || invite === s.url)) {
    onLoggedIn();
    refreshShop();
  } else {
    authPage.render(root, {onDone: onLoggedIn, invite});
  }
}
boot();
export {isMobile};
