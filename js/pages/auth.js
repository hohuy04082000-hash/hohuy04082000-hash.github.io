// Đăng nhập: chỉ có 2 khung — Cửa hàng (quản lý / nhân viên) và Quản trị (nhà cung cấp)
import {$, $$, esc} from '../util.js';
import {icon, toast, setBusy} from '../ui.js';
import {call, passKey, normalizeUrl, isScriptUrl} from '../api.js';
import {session, APP, accounts} from '../store.js';
import {findShopUrl, serverUrlOf, cloudUrlOf} from '../license.js';
import {dialog} from '../ui.js';
import {installButton} from '../install.js';
import {LOGO} from '../main.js';

export function render(root, {onDone, invite, message} = {}) {
  root.innerHTML = `<div class="auth">
    <section class="auth-hero">
      <div class="brand" style="padding:0">${LOGO}<div><div class="brand-name">Quay & Quản lý đơn</div><div class="brand-sub" style="color:#bfdbfe">${esc(APP.name)}</div></div></div>
      <h1>Quay video đóng hàng theo mã vận đơn. Tìm lại trong vài giây.</h1>
      <p>Quét tem là quay, quét đơn mới là tự cắt và lưu lên Google Drive của cửa hàng. Dùng điện thoại, webcam hay camera IP đều được.</p>
      <ul class="feat">
        <li>${icon('scan')}<div><b>Tự nhận mã vận đơn</b><br><span style="opacity:.85">Mọi đơn vị vận chuyển, mã vạch và QR, cả máy quét cầm tay</span></div></li>
        <li>${icon('camera')}<div><b>Mọi loại camera</b><br><span style="opacity:.85">Điện thoại, webcam USB, camera IP (Imou, Dahua, Hikvision, Ezviz, Tapo…)</span></div></li>
        <li>${icon('drive')}<div><b>Lưu trên Google Drive của cửa hàng</b><br><span style="opacity:.85">Video là của cửa hàng, nằm trong Drive của cửa hàng</span></div></li>
        <li>${icon('shield')}<div><b>Bằng chứng khi khiếu nại</b><br><span style="opacity:.85">In mã đơn, người đóng, giờ lên video. Gửi link cho sàn chỉ một chạm</span></div></li>
      </ul>
    </section>
    <section class="auth-form"><div class="auth-box" id="authBox"></div></section>
  </div>`;
  login($('#authBox', root), onDone, {url: invite || '', message});
}

const norm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').trim().replace(/\s+/g, ' ').toLowerCase();

/** Lưu phiên đăng nhập + nhớ tài khoản trên thiết bị */
export function startSession(url, key, d, remember) {
  session.set({url, key, shopName: d.shopName, folderUrl: d.folderUrl, sheetUrl: d.sheetUrl, retentionMonths: d.retentionMonths, keepDays: d.keepDays,
    shopId: d.shopId || '', ownerEmail: d.ownerEmail || '', scriptVersion: d.version || 0, total: d.total || 0, month: d.month || 0,
    role: d.role || 'owner', account: d.account || null, hosted: !!d.hosted, cloud: !!d.cloud, drive: d.drive || null, owner: d.owner || null,
    features: d.features || {}, branches: d.branches || []});
  accounts.save({url, hosted: !!d.hosted, cloud: !!d.cloud, shopId: d.shopId || '', shopName: d.shopName, role: d.role || 'owner',
    name: d.account?.name || '', station: d.account?.station || '', branch: d.account?.branch || '', key: remember ? key : ''});
}

const accLabel = a => a.role === 'staff' ? `${esc(a.name)} · ${esc(a.station)}${a.branch ? ' · ' + esc(a.branch) : ''}`
  : a.role === 'manager' ? `Quản lý chi nhánh ${esc(a.branch || '')} · ${esc(a.name)}` : 'Quản lý cửa hàng';
const hello = d => d.role === 'staff' && d.account ? `Xin chào ${d.account.name} · ${d.account.station}`
  : d.role === 'manager' && d.account ? `Xin chào ${d.account.name} · chi nhánh ${d.account.branch}` : `Xin chào ${d.shopName}`;

function login(box, onDone, {url = '', message = ''} = {}) {
  const saved = accounts.list();
  box.innerHTML = `
    <div class="tabs mb" style="display:flex"><button class="on" type="button">${icon('store', 's')} Cửa hàng</button><a href="admin.html" class="tab-link">${icon('shield', 's')} Quản trị</a></div>
    ${message ? `<div class="alert warn mb">${icon('alert')}<div>${esc(message)}</div></div>` : ''}
    <h1 id="lt">Đăng nhập cửa hàng</h1>
    <p class="muted mt-s mb">Nhập <b>tên cửa hàng</b> và <b>mật khẩu</b>. Mật khẩu quản lý vào quyền quản lý, mật khẩu quản lý chi nhánh vào đúng chi nhánh, mật khẩu nhân viên vào đúng bàn của nhân viên đó.</p>
    ${saved.length ? `<div class="field"><label>Tài khoản đã lưu trên máy này</label><div class="list saved-acc">${saved.map((a, i) => `
      <div class="list-item"><button type="button" class="grow saved-go" data-acc="${i}">
        <span class="ico-box">${icon(a.role === 'staff' ? 'user' : a.role === 'manager' ? 'users' : 'store')}</span>
        <span class="grow" style="text-align:left"><b>${esc(a.shopName)}</b><span class="small muted" style="display:block">${accLabel(a)}${a.key ? ' · đã nhớ mật khẩu' : ''}</span></span>${icon('chevron')}</button>
        <button type="button" class="btn icon sm ghost" data-forget="${i}" title="Bỏ khỏi máy này">${icon('x', 's')}</button></div>`).join('')}</div></div>
      <div class="small muted center mb">hoặc đăng nhập tài khoản khác</div>` : ''}
    <form class="form" id="f">
      <div class="field"><label>Tên cửa hàng</label><input class="input" name="acc" required autocomplete="username" autocapitalize="off" placeholder="Tên cửa hàng lúc đăng ký"></div>
      <div class="field"><label>Mật khẩu</label><input class="input" name="pw" type="password" required autocomplete="current-password"></div>
      <label class="check"><input type="checkbox" name="remember" checked> Ghi nhớ đăng nhập trên máy này</label>
      <div id="err"></div>
      <button class="btn pri lg block" type="submit">${icon('lock')}Đăng nhập</button>
    </form>
    ${cloudUrlOf() ? `<p class="small muted center mt">Chưa có tài khoản?</p>
      <button class="btn lg block mt-s" type="button" id="signup">${icon('plus')}Đăng ký dùng thử miễn phí</button>
      <p class="small faint mt-s center">Không cần email. Chỉ cần tên cửa hàng, số điện thoại và mật khẩu.</p>`
    : `<p class="small faint mt center">Chưa có tài khoản cửa hàng? Liên hệ nhà cung cấp để được cấp.</p>`}`;
  $('#signup', box)?.addEventListener('click', () => signup(onDone));
  box.appendChild(installButton({cls: 'btn ghost block mt'}));
  if (location.hostname.endsWith('github.io')) box.insertAdjacentHTML('afterbegin', `<div class="alert warn mb small">${icon('info')}<div>Ứng dụng đã chuyển sang địa chỉ mới <a href="https://quaydonhang.com/"><b>quaydonhang.com</b></a>. Hãy dùng địa chỉ mới (đăng nhập như cũ).</div></div>`);
  const f = $('#f', box), err = $('#err', box);
  const fail = m => { err.innerHTML = `<div class="alert bad">${icon('alert')}<div>${m}</div></div>`; };
  // link mời của cửa hàng cũ (tự cài mã Google)
  const inviteUrl = normalizeUrl(url);
  if (inviteUrl && isScriptUrl(inviteUrl)) {
    call('info', {}, {url: inviteUrl, key: ''}).then(i => { if (i.shopName) { f.acc.value = i.shopName; $('#lt', box).textContent = i.shopName; f.pw.focus(); } }).catch(() => {});
  } else if (new URLSearchParams(location.search).get('shop')) {
    f.acc.value = new URLSearchParams(location.search).get('shop');
    setTimeout(() => f.pw.focus(), 50);
  } else if (!saved.length) setTimeout(() => f.acc.focus(), 50);

  $$('[data-forget]', box).forEach(b => b.onclick = () => { accounts.remove(saved[+b.dataset.forget].id); login(box, onDone, {url}); });
  $$('[data-acc]', box).forEach(b => b.onclick = async () => {
    const a = saved[+b.dataset.acc];
    if (!a.key) { f.acc.value = a.shopName; f.pw.value = ''; f.pw.focus(); return; }
    setBusy(b, true);
    try {
      const d = await call('login', a.hosted ? {shop: a.shopId} : {}, {url: a.url, key: a.key, timeout: 45000});
      startSession(a.url, a.key, d, true);
      toast(hello(d));
      onDone();
    } catch (ex) {
      setBusy(b, false);
      if (ex.auth) {
        accounts.forgetKey(a.url, a.key);
        f.acc.value = a.shopName; f.pw.focus();
        fail('Mật khẩu đã được đổi hoặc tài khoản bị khóa. Hãy nhập lại mật khẩu.');
      } else showError(err, ex.message || '');
    }
  });

  f.onsubmit = async e => {
    e.preventDefault();
    err.innerHTML = '';
    const btn = f.querySelector('[type=submit]');
    setBusy(btn, true, 'Đang đăng nhập…');
    try {
      const key = await passKey(f.pw.value);
      const remember = f.remember.checked;
      // 0) cửa hàng trên máy chủ đám mây (tự đăng ký)
      // cửa hàng đã đổi tên lúc máy này đăng xuất: gửi kèm mã cửa hàng đã lưu để máy chủ nhận ra
      const sid = () => { const o = accounts.byName(f.acc.value); return o?.hosted && o.shopId ? {shopId: o.shopId} : {}; };
      const cloud = cloudUrlOf();
      if (cloud && !(inviteUrl && isScriptUrl(inviteUrl))) {
        let d = null;
        try { d = await call('shopLogin', {account: f.acc.value, ...sid()}, {url: cloud, key, timeout: 30000}); } catch (ex) { if (ex.auth || !ex.network) throw ex; }
        if (d?.found) {
          startSession(cloud, key, d, remember);
          toast(hello(d));
          return onDone();
        }
      }
      // 1) cửa hàng do quản trị tạo (máy chủ trung tâm)
      const server = serverUrlOf();
      if (server && !(inviteUrl && isScriptUrl(inviteUrl))) {
        const d = await call('shopLogin', {account: f.acc.value, ...sid()}, {url: server, key, timeout: 45000});
        if (d.found) {
          startSession(server, key, d, remember);
          toast(hello(d));
          return onDone();
        }
      }
      // 2) cửa hàng cũ tự cài mã Google: tìm link theo tên
      let u = inviteUrl && isScriptUrl(inviteUrl) ? inviteUrl : '';
      let known = '';   // tên cửa hàng theo danh bạ/máy này (có thể là tên cũ trước khi đổi)
      if (!u) {
        const old = accounts.byName(f.acc.value);
        if (old && !old.hosted) { u = old.url; known = old.shopName; }
      }
      if (!u) {
        const hit = await findShopUrl(f.acc.value);
        u = hit?.url || ''; known = hit?.shopName || '';
      }
      if (!u) return fail(`Không tìm thấy cửa hàng "<b>${esc(f.acc.value.trim())}</b>". Kiểm tra lại tên cửa hàng (không phân biệt chữ hoa/thường), hoặc liên hệ nhà cung cấp.`);
      const i = await call('info', {}, {url: u, key: '', timeout: 45000});
      // cửa hàng vừa đổi tên: chấp nhận cả tên cũ lẫn tên mới, mật khẩu vẫn được kiểm tra ở máy chủ cửa hàng
      if (i.shopName && norm(f.acc.value) !== norm(i.shopName) && !(known && norm(f.acc.value) === norm(known)))
        return fail(`Tên cửa hàng không đúng. Tên hiện tại của cửa hàng là <b>${esc(i.shopName)}</b>.`);
      const d = await call('login', {account: i.shopName || f.acc.value}, {url: u, key, timeout: 45000});
      startSession(u, key, d, remember);
      toast(hello(d));
      onDone();
    } catch (ex) {
      showError(err, ex.message || '');
    } finally { setBusy(btn, false); }
  };
}

/** Khách tự đăng ký cửa hàng mới: không cần email */
function signup(onDone) {
  const d = dialog({
    title: 'Đăng ký cửa hàng mới',
    body: `<form class="form" id="sf" autocomplete="off">
      <div class="field"><label>Tên cửa hàng</label><input class="input" name="name" required maxlength="80" placeholder="VD: Shop Hoa Mai">
        <div class="hint">Đây là <b>tên đăng nhập</b> của cửa hàng (không phân biệt hoa thường, có dấu hay không).</div></div>
      <div class="field"><label>Tên chủ shop</label><input class="input" name="owner" required maxlength="60" placeholder="Họ tên"></div>
      <div class="field"><label>Số điện thoại</label><input class="input" name="phone" type="tel" required maxlength="20" inputmode="tel" placeholder="09xx xxx xxx">
        <div class="hint">Để nhà cung cấp hỗ trợ và gia hạn cho bạn.</div></div>
      <div class="field"><label>Mật khẩu quản lý</label><input class="input" name="pw" type="password" required minlength="6" autocomplete="new-password"></div>
      <div class="field"><label>Nhập lại mật khẩu</label><input class="input" name="pw2" type="password" required minlength="6" autocomplete="new-password"></div>
      <div class="hint">Video được lưu an toàn trên kho Google Drive của nhà cung cấp, không tốn bộ nhớ điện thoại.</div>
      <div id="serr"></div>
    </form>`,
    actions: [{label: 'Hủy'}, {label: 'Đăng ký', kind: 'pri', onClick: async (close, b) => {
      const f = $('#sf', d.body), se = $('#serr', d.body);
      se.innerHTML = '';
      if (!f.reportValidity()) return false;
      if (f.pw.value !== f.pw2.value) { se.innerHTML = `<div class="alert bad">${icon('alert')}<div>Hai mật khẩu không giống nhau</div></div>`; return false; }
      setBusy(b, true, 'Đang tạo…');
      try {
        const key = await passKey(f.pw.value);
        const r = await call('signup', {name: f.name.value.trim(), ownerName: f.owner.value.trim(), phone: f.phone.value.trim()}, {url: cloudUrlOf(), key, timeout: 45000});
        startSession(cloudUrlOf(), key, r, true);
        toast('Đã tạo cửa hàng ' + r.shopName);
        setTimeout(onDone, 0);
        return true;
      } catch (ex) {
        se.innerHTML = `<div class="alert bad">${icon('alert')}<div>${esc(ex.message)}</div></div>`;
        setBusy(b, false);
        return false;
      }
    }}],
  });
  setTimeout(() => $('#sf', d.body)?.name.focus(), 50);
}

/** Lỗi thường gặp */
function showError(err, m) {
  if (/quyền thực hiện|permission|authoriz/i.test(m)) {
    err.innerHTML = `<div class="alert bad">${icon('alert')}<div><b>Mã Google của cửa hàng chưa được cấp đủ quyền Drive.</b> Làm trên máy tính:
      <ol style="margin:8px 0 0;padding-left:18px">
      <li>Mở <a href="https://myaccount.google.com/connections" target="_blank" rel="noopener">myaccount.google.com/connections</a>, chọn dự án Apps Script của cửa hàng → <b>Xóa tất cả kết nối</b> (gỡ quyền cũ bị thiếu).</li>
      <li>Mở dự án trên <a href="https://script.google.com/home" target="_blank" rel="noopener">script.google.com</a>, ở ô chọn hàm cạnh <b>▷ Chạy</b> chọn <b>setup</b> → <b>▷ Chạy</b>.</li>
      <li><b>Xem xét quyền</b> → chọn tài khoản → <b>Nâng cao</b> → <b>Đi tới… (không an toàn)</b> → tích <b>Chọn tất cả</b> → <b>Tiếp tục</b>. Đợi Nhật ký hiện "Xong".</li>
      <li><b>Triển khai → Quản lý các bản triển khai → ✏️ → Phiên bản: Phiên bản mới → Triển khai</b>.</li>
      <li>Quay lại đây thử lại.</li></ol></div></div>`;
  } else if (/Không kết nối được/.test(m)) {
    err.innerHTML = `<div class="alert bad">${icon('alert')}<div>${esc(m)}<div class="small mt-s">Mở thử link trên trình duyệt: đúng sẽ thấy <code>{"ok":true,"app":"quay-quan-ly-don"…}</code>. Nếu thấy <b>Script function not found: doGet</b> thì mã chưa được lưu: dán mã, bấm Lưu, rồi <b>Triển khai → Quản lý các bản triển khai → ✏️ → Phiên bản mới → Triển khai</b>. Nếu thấy trang đăng nhập Google thì chọn lại quyền truy cập <b>Bất kỳ ai</b>.</div></div></div>`;
  } else err.innerHTML = `<div class="alert bad">${icon('alert')}<div>${esc(m)}</div></div>`;
}
