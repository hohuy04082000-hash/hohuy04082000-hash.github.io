// Trang kết nối Google của cửa hàng (chủ cửa hàng đăng nhập Google 1 lần):
// - kết nối Google Drive lưu video (cửa hàng do nhà cung cấp tạo)
// - cài mới / cập nhật mã Google của cửa hàng tự lưu trữ (mã chạy trong tài khoản Google của cửa hàng)
import {$, esc} from './util.js';
import {icon} from './ui.js';
import {call, passKey} from './api.js';
import {loadAppConfig, serverUrlOf, cloudUrlOf} from './license.js';

const root = document.getElementById('app');
const here = location.origin + location.pathname;
const SUB = {drive: 'Kết nối Google Drive', update: 'Cập nhật mã Google của cửa hàng', install: 'Cài mã Google cho cửa hàng', store: 'Thêm kho lưu trữ của nhà cung cấp'};
const page = (inner, kind = 'drive') => {
  root.innerHTML = `<div style="min-height:100vh;display:grid;place-items:center;padding:20px"><div class="card" style="max-width:480px;width:100%"><div class="card-body" style="padding:28px">
    <div class="row nowrap mb" style="gap:10px"><img src="img/icon-192.png" alt="" style="width:40px;height:40px;border-radius:10px"><div><b>Quay & Quản lý đơn</b><div class="small muted">${SUB[kind] || SUB.drive}</div></div></div>
    ${inner}</div></div></div>`;
};
const bad = m => page(`<div class="alert bad">${icon('alert')}<div>${m}</div></div>`);
const unverified = `<li><div>Nếu Google báo <b>"Google chưa xác minh ứng dụng này"</b>: bấm <b>Nâng cao</b> → <b>Đi tới… (không an toàn)</b>.</div></li>`;
const authBox = (url, again) => `<div class="alert warn mt">${icon('lock')}<div class="small"><b>${again ? 'Cấp quyền lại một lần' : 'Bước 1: cấp quyền cho mã Google'}</b>
  <ol class="steps small mt-s"><li><div>Bấm <b>Cấp quyền</b> (mở tab mới), đăng nhập đúng tài khoản Google vừa chọn.</div></li>
  <li><div>Bấm <b>Xem xét quyền</b> → chọn tài khoản → <b>Nâng cao</b> → <b>Đi tới… (không an toàn)</b> → <b>Cho phép</b>.</div></li>
  <li><div>Thấy dòng chữ bắt đầu bằng <code>{"ok":true</code> là xong, đóng tab đó và quay lại đây.</div></li></ol>
  <a class="btn sm mt-s" href="${esc(url)}" target="_blank" rel="noopener">${icon('lock', 's')}Cấp quyền</a></div></div>`;

function errBox(c, kind, m) {
  if (/^APIOFF/.test(m)) {
    return page(`<div class="alert warn">${icon('alert')}<div>${esc(m.replace(/^APIOFF:\s*/, ''))}</div></div>
      <ol class="steps small mt"><li><div>Mở <a href="https://script.google.com/home/usersettings" target="_blank" rel="noopener"><b>script.google.com/home/usersettings</b></a> (đăng nhập đúng tài khoản Google của cửa hàng).</div></li>
      <li><div>Bật công tắc <b>Google Apps Script API</b> sang <b>Bật</b>. Chỉ cần làm một lần.</div></li>
      <li><div>Quay lại đây bấm <b>Thử lại</b>.</div></li></ol>
      <a class="btn pri block mt" href="?c=${encodeURIComponent(c)}">${icon('refresh')}Thử lại</a>`, kind);
  }
  return page(`<div class="alert bad">${icon('alert')}<div>${esc(m)}</div></div><a class="btn pri block mt" href="?c=${encodeURIComponent(c)}">Thử lại</a>`, kind);
}

function doneDrive(d) {
  page(`<div class="empty" style="padding:6px 0">${icon('check', 'xl')}<h2 class="mt-s">Đã kết nối xong</h2>
    <p class="mt-s">Video của <b>${esc(d.shopName)}</b> sẽ lưu vào Google Drive <b>${esc(d.email)}</b>, trong thư mục <b>QuayQuanLyDon</b>.</p>
    <p class="small muted">Bạn có thể đóng trang này và quay lại ứng dụng. Video đang chờ sẽ tự tải lên.</p></div>
    <a class="btn pri block mt" href="./">${icon('video')}Mở ứng dụng</a>`);
}

function doneStore(d) {
  page(`<div class="empty" style="padding:6px 0">${icon('check', 'xl')}<h2 class="mt-s">Đã thêm kho lưu trữ</h2>
    <p class="mt-s">Tài khoản <b>${esc(d.email)}</b> đã thành kho lưu video cho các cửa hàng tự đăng ký${d.quota ? ` (dung lượng ${(d.quota / 1099511627776).toFixed(d.quota >= 1099511627776 ? 1 : 3)} TB)` : ''}.</p>
    <p class="small muted">Khi kho đang dùng gần đầy (95%) hoặc bị lỗi, video mới tự chuyển sang kho còn trống nhiều nhất.</p></div>
    <a class="btn pri block mt" href="admin.html">${icon('shield')}Về trang quản trị</a>`, 'store');
}

function doneUpdate(d) {
  page(`<div class="empty" style="padding:6px 0">${icon('check', 'xl')}<h2 class="mt-s">Đã cập nhật lên bản ${esc(String(d.version))}</h2>
    <p class="mt-s">Mã Google của <b>${esc(d.shopName || 'cửa hàng')}</b> đã được thay bằng bản mới. Link cửa hàng, đơn hàng, video và mật khẩu giữ nguyên.</p></div>
    ${d.needAuth ? authBox(d.url, true) : ''}
    <a class="btn pri block mt" href="./">${icon('video')}Mở ứng dụng</a>`, 'update');
}

function doneInstall(d) {
  page(`<div class="alert ok">${icon('check')}<div>Đã cài mã Google (bản ${esc(String(d.version))}) vào tài khoản <b>${esc(d.email)}</b>. Video và dữ liệu đơn hàng sẽ lưu trong Google Drive của tài khoản này.</div></div>
    ${d.needAuth ? authBox(d.url) : ''}
    <h3 class="mt">${d.needAuth ? 'Bước 2: tạo' : 'Tạo'} tài khoản cửa hàng</h3>
    <form class="form" id="sf">
      <div class="field"><label>Tên cửa hàng</label><input class="input" name="name" required maxlength="80" placeholder="Đây cũng là tên đăng nhập"></div>
      <div class="field"><label>Mật khẩu quản lý</label><input class="input" name="p1" type="password" required minlength="6" autocomplete="new-password"></div>
      <div class="field"><label>Nhập lại mật khẩu</label><input class="input" name="p2" type="password" required autocomplete="new-password"></div>
      <div id="se"></div>
      <button class="btn pri lg block" type="submit">${icon('store')}Tạo cửa hàng</button>
    </form>
    <p class="small muted mt">Link máy chủ của cửa hàng (lưu lại phòng khi cần): <span class="mono" style="word-break:break-all">${esc(d.url)}</span></p>`, 'install');
  const f = $('#sf');
  f.onsubmit = async e => {
    e.preventDefault();
    const se = $('#se'), btn = f.querySelector('[type=submit]');
    if (f.p1.value !== f.p2.value) { se.innerHTML = `<div class="alert bad">${icon('alert')}<div>Hai mật khẩu không giống nhau</div></div>`; return; }
    btn.disabled = true; se.innerHTML = '';
    try {
      const key = await passKey(f.p1.value);
      await call('setup', {shopName: f.name.value.trim(), key}, {url: d.url, key, timeout: 60000});
      page(`<div class="empty" style="padding:6px 0">${icon('check', 'xl')}<h2 class="mt-s">Đã tạo cửa hàng</h2>
        <p class="mt-s">Đăng nhập ứng dụng bằng tên cửa hàng <b>${esc(f.name.value.trim())}</b> và mật khẩu vừa đặt.</p></div>
        <a class="btn pri block mt" href="./?s=${encodeURIComponent(d.url)}">${icon('video')}Mở ứng dụng</a>`, 'install');
    } catch (ex) {
      btn.disabled = false;
      se.innerHTML = `<div class="alert bad">${icon('alert')}<div>${esc(ex.message)}${d.needAuth ? '<div class="small mt-s">Nếu chưa làm, hãy làm <b>Bước 1: cấp quyền</b> ở trên rồi thử lại.</div>' : ''}</div></div>`;
    }
  };
}

async function boot() {
  await loadAppConfig();
  const q = new URLSearchParams(location.search);
  const cc = q.get('state') || q.get('c') || '';
  // mã bắt đầu bằng cf_: kết nối của máy chủ đám mây
  const server = /^cf_/.test(cc) && cloudUrlOf() ? cloudUrlOf() : serverUrlOf();
  if (!server) return bad('Ứng dụng chưa có máy chủ quản lý. Liên hệ nhà cung cấp.');
  // quay về từ Google
  if (q.get('state') && (q.get('code') || q.get('error'))) {
    const c = q.get('state'), k0 = sessionStorage.getItem('qd_ck') || 'drive';
    history.replaceState(null, '', location.pathname + '?c=' + encodeURIComponent(c));
    if (q.get('error')) return page(`<div class="alert warn">${icon('alert')}<div>Bạn chưa cho phép truy cập Google.</div></div><a class="btn pri block mt" href="?c=${encodeURIComponent(c)}">Thử lại</a>`, k0);
    page(`<div class="center" style="padding:30px"><span class="spin"></span><p class="muted mt">Đang xử lý, có thể mất tới 1 phút…</p></div>`, k0);
    try {
      const d = await call('oauthDone', {c, code: q.get('code'), redirectUri: here}, {url: server, key: '', timeout: 180000});
      return d.kind === 'update' ? doneUpdate(d) : d.kind === 'install' ? doneInstall(d) : d.kind === 'store' ? doneStore(d) : doneDrive(d);
    } catch (e) {
      return errBox(c, k0, e.message);
    }
  }
  const c = q.get('c');
  if (!c) return bad('Thiếu mã kết nối. Hãy mở đúng link được gửi cho bạn.');
  page(`<div class="center" style="padding:30px"><span class="spin"></span></div>`);
  let info;
  try { info = await call('connectInfo', {c}, {url: server, key: ''}); } catch (e) { return bad(esc(e.message)); }
  const kind = info.kind || 'drive';
  if (kind === 'update') {
    page(`<h2 style="margin:0 0 8px">Cập nhật mã Google</h2>
      <p class="muted" style="margin-top:0">Cửa hàng <b>${esc(info.shopName)}</b> đang dùng bản <b>${esc(String(info.from || '?'))}</b>, bản mới nhất là <b>${esc(String(info.version))}</b>. Dữ liệu, video, link và mật khẩu giữ nguyên.</p>
      <ol class="steps small"><li><div>Bấm nút dưới, đăng nhập Google bằng tài khoản <b>đã cài mã cửa hàng</b>${info.email ? ` (<b>${esc(info.email)}</b>)` : ''}.</div></li>
        ${unverified}
        <li><div><b>Tích chọn tất cả quyền</b> rồi bấm <b>Tiếp tục</b>. Ứng dụng tự ghi mã mới và triển khai lại.</div></li></ol>
      <button class="btn pri lg block mt" id="go">${icon('refresh')}Đăng nhập Google & cập nhật</button>`, kind);
  } else if (kind === 'install') {
    page(`<h2 style="margin:0 0 8px">Cài mã Google cho cửa hàng</h2>
      <p class="muted" style="margin-top:0">Mã của ứng dụng được cài vào <b>tài khoản Google của bạn</b>: video và dữ liệu đơn hàng lưu trong Google Drive của bạn. Sau này có bản mới, chỉ cần bấm <b>Cập nhật</b> trong ứng dụng.</p>
      <ol class="steps small"><li><div>Bấm nút dưới, đăng nhập tài khoản Google dùng để lưu video.</div></li>
        ${unverified}
        <li><div><b>Tích chọn tất cả quyền</b> rồi bấm <b>Tiếp tục</b>.</div></li></ol>
      <button class="btn pri lg block mt" id="go">${icon('drive')}Đăng nhập Google & cài đặt</button>`, kind);
  } else if (kind === 'store') {
    page(`<h2 style="margin:0 0 8px">Thêm kho lưu trữ</h2>
      <p class="muted" style="margin-top:0">Tài khoản Google bạn đăng nhập sẽ dùng làm <b>kho lưu video</b> cho các cửa hàng tự đăng ký. Nên dùng tài khoản có gói Google One lớn (2TB, 5TB…), chỉ dùng riêng cho việc này.</p>
      <ol class="steps small"><li><div>Bấm nút dưới, đăng nhập tài khoản Google làm kho.</div></li>
        ${unverified}
        <li><div><b>Tích chọn quyền Google Drive</b> rồi bấm <b>Tiếp tục</b>.</div></li></ol>
      <button class="btn pri lg block mt" id="go">${icon('drive')}Đăng nhập Google & thêm kho</button>`, kind);
  } else {
    page(`<h2 style="margin:0 0 8px">Kết nối Google Drive</h2>
      <p class="muted" style="margin-top:0">Cửa hàng <b>${esc(info.shopName)}</b> lưu video quay đơn vào Google Drive${info.email ? ` của <b>${esc(info.email)}</b>` : ''}.</p>
      ${info.connectedEmail ? `<div class="alert ok mb">${icon('check')}<div class="small">Đang kết nối với ${esc(info.connectedEmail)}. Kết nối lại nếu cần đổi hoặc bị mất quyền.</div></div>` : ''}
      <ol class="steps small"><li><div>Bấm nút dưới, đăng nhập Google${info.email ? ` bằng <b>${esc(info.email)}</b>` : ''}.</div></li>
        <li><div>Nếu Google hỏi, <b>tích chọn quyền Google Drive</b> rồi bấm <b>Tiếp tục / Cho phép</b>.</div></li>
        <li><div>Xong. Ứng dụng chỉ thấy các video nó tạo ra, không đọc được file khác trong Drive của bạn.</div></li></ol>
      <button class="btn pri lg block mt" id="go">${icon('drive')}Đăng nhập Google & cho phép</button>`);
  }
  $('#go').onclick = () => {
    sessionStorage.setItem('qd_ck', kind);
    const p = new URLSearchParams({client_id: info.clientId, redirect_uri: here, response_type: 'code', scope: info.scope, state: c,
      ...(kind === 'drive' || kind === 'store' ? {access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true'} : {access_type: 'online', prompt: 'select_account consent'})});
    if (info.email) p.set('login_hint', info.email);
    location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + p;
  };
}
boot();
