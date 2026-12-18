// Trang kết nối Google Drive cho cửa hàng: chủ email đăng nhập Google 1 lần, cho phép ứng dụng lưu video vào Drive
import {$, esc} from './util.js';
import {icon} from './ui.js';
import {call} from './api.js';
import {loadAppConfig, serverUrlOf} from './license.js';

const root = document.getElementById('app');
const here = location.origin + location.pathname;
const page = inner => {
  root.innerHTML = `<div style="min-height:100vh;display:grid;place-items:center;padding:20px"><div class="card" style="max-width:460px;width:100%"><div class="card-body" style="padding:28px">
    <div class="row nowrap mb" style="gap:10px"><img src="img/icon-192.png" alt="" style="width:40px;height:40px;border-radius:10px"><div><b>Quay & Quản lý đơn</b><div class="small muted">Kết nối Google Drive</div></div></div>
    ${inner}</div></div></div>`;
};
const bad = m => page(`<div class="alert bad">${icon('alert')}<div>${m}</div></div>`);

async function boot() {
  await loadAppConfig();
  const server = serverUrlOf();
  const q = new URLSearchParams(location.search);
  if (!server) return bad('Ứng dụng chưa có máy chủ quản lý. Liên hệ nhà cung cấp.');
  // quay về từ Google
  if (q.get('state') && (q.get('code') || q.get('error'))) {
    const c = q.get('state');
    history.replaceState(null, '', location.pathname + '?c=' + encodeURIComponent(c));
    if (q.get('error')) return page(`<div class="alert warn">${icon('alert')}<div>Bạn chưa cho phép truy cập Google Drive.</div></div><a class="btn pri block mt" href="?c=${encodeURIComponent(c)}">Thử lại</a>`);
    page(`<div class="center" style="padding:30px"><span class="spin"></span><p class="muted mt">Đang kết nối…</p></div>`);
    try {
      const d = await call('oauthDone', {c, code: q.get('code'), redirectUri: here}, {url: server, key: '', timeout: 60000});
      return page(`<div class="empty" style="padding:6px 0">${icon('check', 'xl')}<h2 class="mt-s">Đã kết nối xong</h2>
        <p class="mt-s">Video của <b>${esc(d.shopName)}</b> sẽ lưu vào Google Drive <b>${esc(d.email)}</b>, trong thư mục <b>QuayQuanLyDon</b>.</p>
        <p class="small muted">Bạn có thể đóng trang này và quay lại ứng dụng. Video đang chờ sẽ tự tải lên.</p></div>
        <a class="btn pri block mt" href="./">${icon('video')}Mở ứng dụng</a>`);
    } catch (e) {
      return page(`<div class="alert bad">${icon('alert')}<div>${esc(e.message)}</div></div><a class="btn pri block mt" href="?c=${encodeURIComponent(c)}">Thử lại</a>`);
    }
  }
  const c = q.get('c');
  if (!c) return bad('Thiếu mã kết nối. Hãy mở đúng link được gửi cho bạn.');
  page(`<div class="center" style="padding:30px"><span class="spin"></span></div>`);
  let info;
  try { info = await call('connectInfo', {c}, {url: server, key: ''}); } catch (e) { return bad(esc(e.message)); }
  page(`<h2 style="margin:0 0 8px">Kết nối Google Drive</h2>
    <p class="muted" style="margin-top:0">Cửa hàng <b>${esc(info.shopName)}</b> lưu video quay đơn vào Google Drive${info.email ? ` của <b>${esc(info.email)}</b>` : ''}.</p>
    ${info.connectedEmail ? `<div class="alert ok mb">${icon('check')}<div class="small">Đang kết nối với ${esc(info.connectedEmail)}. Kết nối lại nếu cần đổi hoặc bị mất quyền.</div></div>` : ''}
    <ol class="steps small"><li><div>Bấm nút dưới, đăng nhập Google${info.email ? ` bằng <b>${esc(info.email)}</b>` : ''}.</div></li>
      <li><div>Nếu Google hỏi, <b>tích chọn quyền Google Drive</b> rồi bấm <b>Tiếp tục / Cho phép</b>.</div></li>
      <li><div>Xong. Ứng dụng chỉ thấy các video nó tạo ra, không đọc được file khác trong Drive của bạn.</div></li></ol>
    <button class="btn pri lg block mt" id="go">${icon('drive')}Đăng nhập Google & cho phép</button>`);
  $('#go').onclick = () => {
    const p = new URLSearchParams({client_id: info.clientId, redirect_uri: here, response_type: 'code', scope: info.scope,
      access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state: c});
    if (info.email) p.set('login_hint', info.email);
    location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + p;
  };
}
boot();
