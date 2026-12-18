// Màn hình chào, cài đặt cửa hàng mới, đăng nhập
import {$, $$, esc, copyText} from '../util.js';
import {icon, toast, setBusy} from '../ui.js';
import {call, passKey, normalizeUrl, isScriptUrl} from '../api.js';
import {session, APP, accounts} from '../store.js';
import {findShopUrl} from '../license.js';
import {LOGO} from '../main.js';

export function render(root, {onDone, invite, message} = {}) {
  root.innerHTML = `<div class="auth">
    <section class="auth-hero">
      <div class="brand" style="padding:0">${LOGO}<div><div class="brand-name">Quay & Quản lý đơn</div><div class="brand-sub" style="color:#bfdbfe">${esc(APP.name)}</div></div></div>
      <h1>Quay video đóng hàng theo mã vận đơn. Tìm lại trong vài giây.</h1>
      <p>Quét tem là quay, quét đơn mới là tự cắt và lưu lên Google Drive của bạn. Dùng điện thoại, webcam hay camera IP đều được.</p>
      <ul class="feat">
        <li>${icon('scan')}<div><b>Tự nhận mã vận đơn</b><br><span style="opacity:.85">Mọi đơn vị vận chuyển, mã vạch và QR, cả máy quét cầm tay</span></div></li>
        <li>${icon('camera')}<div><b>Mọi loại camera</b><br><span style="opacity:.85">Điện thoại, webcam USB, camera IP (Imou, Dahua, Hikvision, Ezviz, Tapo…)</span></div></li>
        <li>${icon('drive')}<div><b>Lưu trên Google Drive của bạn</b><br><span style="opacity:.85">Dữ liệu là của bạn, không qua máy chủ trung gian</span></div></li>
        <li>${icon('shield')}<div><b>Bằng chứng khi khiếu nại</b><br><span style="opacity:.85">In mã đơn, bàn, giờ lên video. Gửi link cho sàn chỉ một chạm</span></div></li>
      </ul>
    </section>
    <section class="auth-form"><div class="auth-box" id="authBox"></div></section>
  </div>`;
  const box = $('#authBox', root);
  const views = {welcome, setup, login};
  function show(v, arg) { box.innerHTML = ''; views[v](box, show, onDone, arg); }
  if (invite) show('login', {url: invite, message});
  else if (accounts.list().length) show('login', {message});
  else show('welcome', {message});
}

function welcome(box, show, onDone, {message} = {}) {
  box.innerHTML = `
    ${message ? `<div class="alert warn mb">${icon('alert')}<div>${esc(message)}</div></div>` : ''}
    <h1>Bắt đầu</h1>
    <p class="muted mt-s mb">Chọn cách bạn dùng ứng dụng trên thiết bị này.</p>
    <div class="choice">
      <button data-v="login"><div class="ico-box">${icon('lock')}</div><div class="grow"><b>Đăng nhập cửa hàng</b><div class="small muted">Quản lý hoặc nhân viên của cửa hàng đã cài đặt</div></div>${icon('chevron')}</button>
      <button data-v="setup"><div class="ico-box">${icon('store')}</div><div class="grow"><b>Cài đặt cửa hàng mới</b><div class="small muted">Chủ cửa hàng làm một lần, khoảng 3 phút</div></div>${icon('chevron')}</button>
    </div>
    <p class="small faint mt">Bằng việc sử dụng, bạn đồng ý rằng video và dữ liệu đơn hàng được lưu trong Google Drive của chính cửa hàng.</p>
    <p class="xs faint mt center"><a href="admin.html" style="color:inherit">${icon('shield', 's')} Dành cho nhà cung cấp</a></p>`;
  box.querySelectorAll('[data-v]').forEach(b => b.onclick = () => show(b.dataset.v));
}

function setup(box, show, onDone) {
  box.innerHTML = `
    <button class="btn ghost sm" data-back style="margin-left:-10px">${icon('chevron', 's')} Quay lại</button>
    <h1 class="mt-s">Cài đặt cửa hàng mới</h1>
    <p class="muted mt-s">Ứng dụng lưu video vào <b>Google Drive của bạn</b>. Nên làm trên máy tính cho dễ thao tác.</p>
    <ol class="steps mt">
      <li><div><b>Mở Google Apps Script</b> bằng tài khoản Google có dung lượng Drive (ví dụ gói Google One).
        <div class="mt-s"><a class="btn sm" href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">${icon('external', 's')}Mở Apps Script</a></div></div></li>
      <li><div><b>Dán mã của ứng dụng:</b> bấm nút dưới đây, rồi trong trang Apps Script <b>xóa hết</b> nội dung có sẵn, dán vào và bấm <b>Lưu</b> (Ctrl+S).
        <div class="mt-s"><button class="btn sm" id="copyCode">${icon('copy', 's')}Sao chép mã</button></div></div></li>
      <li><div><b>Triển khai:</b> bấm <b>Triển khai → Tùy chọn triển khai mới</b> → bánh răng ⚙ chọn <b>Ứng dụng web</b>.
        <ul><li>Thực thi dưới dạng: <b>Tôi</b></li><li>Người có quyền truy cập: <b>Bất kỳ ai</b></li></ul>
        Bấm <b>Triển khai</b>, rồi <b>Cấp quyền truy cập</b> → chọn tài khoản → <b>Nâng cao</b> → <b>Đi tới… (không an toàn)</b> → <b>Cho phép</b>.
        <div class="hint mt-s">Đây là mã của chính bạn chạy trong tài khoản của bạn, nên Google hiện cảnh báo này.</div></div></li>
      <li><div><b>Sao chép "URL ứng dụng web"</b> (kết thúc bằng <code>/exec</code>) và điền bên dưới.</div></li>
    </ol>
    <form class="form mt" id="f">
      <div class="field"><label>URL ứng dụng web</label><input class="input" name="url" placeholder="https://script.google.com/macros/s/…/exec" required autocomplete="off"></div>
      <div class="field"><label>Tên cửa hàng</label><input class="input" name="shop" placeholder="Ví dụ: Shop Mẹ Bắp" required maxlength="80"><div class="hint">Hiện trên ứng dụng, in lên video, và là <b>tài khoản đăng nhập</b> của cửa hàng</div></div>
      <div class="grid grid-2">
        <div class="field"><label>Mật khẩu cửa hàng</label><input class="input" name="pw" type="password" minlength="6" required autocomplete="new-password"></div>
        <div class="field"><label>Nhập lại mật khẩu</label><input class="input" name="pw2" type="password" minlength="6" required autocomplete="new-password"></div>
      </div>
      <div class="hint" style="margin-top:-8px">Đây là <b>mật khẩu quản lý</b>, không đưa cho nhân viên. Sau khi cài xong, vào <b>Cài đặt → Nhân viên</b> để tạo mật khẩu riêng cho từng nhân viên. Tối thiểu 6 ký tự.</div>
      <div id="err"></div>
      <button class="btn pri lg block" type="submit">${icon('check')}Hoàn tất cài đặt</button>
    </form>`;
  box.querySelector('[data-back]').onclick = () => show('welcome');
  $('#copyCode', box).onclick = async e => {
    try {
      const code = await (await fetch('Code.gs.txt', {cache: 'no-store'})).text();
      await copyText(code);
      e.currentTarget.innerHTML = `${icon('check', 's')}Đã sao chép`;
      toast('Đã sao chép mã. Dán vào Apps Script.');
    } catch { window.open('Code.gs.txt', '_blank'); }
  };
  const f = $('#f', box), err = $('#err', box);
  f.onsubmit = async e => {
    e.preventDefault();
    err.innerHTML = '';
    const url = normalizeUrl(f.url.value);
    const fail = m => { err.innerHTML = `<div class="alert bad">${icon('alert')}<div>${esc(m)}</div></div>`; };
    if (!isScriptUrl(url)) return fail('Link phải có dạng https://script.google.com/macros/s/…/exec');
    if (f.pw.value !== f.pw2.value) return fail('Hai mật khẩu không giống nhau');
    const btn = f.querySelector('[type=submit]');
    setBusy(btn, true, 'Đang kết nối Google Drive…');
    try {
      const info = await call('info', {}, {url, key: ''});
      if (info.initialized) {
        fail(`Link này đã được cài cho cửa hàng "${info.shopName}". Hãy chọn Đăng nhập.`);
        return;
      }
      const key = await passKey(f.pw.value);
      const d = await call('setup', {shopName: f.shop.value.trim()}, {url, key, timeout: 90000});
      startSession(url, key, d, true);
      toast('Cài đặt cửa hàng thành công');
      onDone();
    } catch (ex) {
      showError(err, ex.message || '');
    } finally { setBusy(btn, false); }
  };
}

const norm = v => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Lưu phiên đăng nhập + nhớ tài khoản trên thiết bị */
function startSession(url, key, d, remember) {
  session.set({url, key, shopName: d.shopName, folderUrl: d.folderUrl, sheetUrl: d.sheetUrl, retentionMonths: d.retentionMonths,
    shopId: d.shopId || '', ownerEmail: d.ownerEmail || '', scriptVersion: d.version || 0, total: d.total || 0, month: d.month || 0,
    role: d.role || 'owner', account: d.account || null});
  accounts.save({url, shopName: d.shopName, role: d.role || 'owner', name: d.account?.name || '', station: d.account?.station || '',
    key: remember ? key : ''});
}

const accLabel = a => a.role === 'staff' ? `${esc(a.name)} · ${esc(a.station)}` : 'Quản lý';
const hello = d => d.role === 'staff' && d.account ? `Xin chào ${d.account.name} · ${d.account.station}` : `Xin chào ${d.shopName}`;

function login(box, show, onDone, {url = '', message = ''} = {}) {
  const saved = accounts.list();
  box.innerHTML = `
    ${message ? `<div class="alert warn mb">${icon('alert')}<div>${esc(message)}</div></div>` : ''}
    <h1 id="lt">Đăng nhập</h1>
    <p class="muted mt-s mb">Tài khoản là <b>tên cửa hàng</b>. Mật khẩu do quản lý cấp.</p>
    ${saved.length ? `<div class="field"><label>Tài khoản đã lưu trên máy này</label><div class="list saved-acc">${saved.map((a, i) => `
      <div class="list-item"><button type="button" class="grow saved-go" data-acc="${i}">
        <span class="ico-box">${icon(a.role === 'staff' ? 'user' : 'store')}</span>
        <span class="grow" style="text-align:left"><b>${esc(a.shopName)}</b><span class="small muted" style="display:block">${accLabel(a)}${a.key ? ' · đã nhớ mật khẩu' : ''}</span></span>${icon('chevron')}</button>
        <button type="button" class="btn icon sm ghost" data-forget="${i}" title="Bỏ khỏi máy này">${icon('x', 's')}</button></div>`).join('')}</div></div>
      <div class="small muted center mb">hoặc đăng nhập tài khoản khác</div>` : ''}
    <form class="form" id="f">
      <div class="field"><label>Tài khoản</label><input class="input" name="acc" required autocomplete="username" autocapitalize="off" placeholder="Tên cửa hàng"></div>
      <div class="field"><label>Mật khẩu</label><input class="input" name="pw" type="password" required autocomplete="current-password"></div>
      <label class="check"><input type="checkbox" name="remember" checked> Ghi nhớ đăng nhập trên máy này</label>
      <details id="adv" ${url ? 'open' : ''}><summary class="small" style="cursor:pointer;font-weight:600">Link cửa hàng (tùy chọn)</summary>
        <div class="field mt-s"><input class="input" name="url" value="${esc(url)}" placeholder="Link mời hoặc https://script.google.com/…/exec" autocomplete="off">
        <div class="hint">Chỉ cần khi ứng dụng không tự tìm thấy cửa hàng theo tên.</div></div></details>
      <div id="err"></div>
      <button class="btn pri lg block" type="submit">${icon('lock')}Đăng nhập</button>
    </form>
    <button type="button" class="btn ghost sm mt" data-back>${icon('store', 's')}Cài đặt cửa hàng mới</button>`;
  box.querySelector('[data-back]').onclick = () => show('welcome');
  const f = $('#f', box), err = $('#err', box);
  const fail = m => { err.innerHTML = `<div class="alert bad">${icon('alert')}<div>${m}</div></div>`; };
  if (url) {
    call('info', {}, {url, key: ''}).then(i => { if (i.shopName) { f.acc.value = i.shopName; $('#lt', box).textContent = i.shopName; f.pw.focus(); } }).catch(() => {});
  } else if (!saved.length) setTimeout(() => f.acc.focus(), 50);

  $$('[data-forget]', box).forEach(b => b.onclick = () => { accounts.remove(saved[+b.dataset.forget].id); login(box, show, onDone, {url}); });
  $$('[data-acc]', box).forEach(b => b.onclick = async () => {
    const a = saved[+b.dataset.acc];
    if (!a.key) { f.acc.value = a.shopName; f.url.value = a.url; f.pw.value = ''; f.pw.focus(); return; }
    setBusy(b, true);
    try {
      const d = await call('login', {account: a.shopName}, {url: a.url, key: a.key, timeout: 45000});
      startSession(a.url, a.key, d, true);
      toast(hello(d));
      onDone();
    } catch (ex) {
      setBusy(b, false);
      if (ex.auth) {
        accounts.forgetKey(a.url, a.key);
        f.acc.value = a.shopName; f.url.value = a.url; f.pw.focus();
        fail('Mật khẩu đã được đổi hoặc tài khoản bị khóa. Hãy nhập lại mật khẩu.');
      } else showError(err, ex.message || '');
    }
  });

  f.onsubmit = async e => {
    e.preventDefault();
    err.innerHTML = '';
    const btn = f.querySelector('[type=submit]');
    setBusy(btn, true, 'Đang tìm cửa hàng…');
    try {
      // tìm link cửa hàng: ô tùy chọn → tài khoản đã lưu → danh bạ / máy chủ nhà cung cấp
      let u = normalizeUrl(f.url.value);
      if (u && !isScriptUrl(u)) return fail('Link cửa hàng không đúng. Link phải có dạng https://script.google.com/macros/s/…/exec');
      if (!u) u = accounts.byName(f.acc.value)?.url || '';
      if (!u) {
        const hit = await findShopUrl(f.acc.value);
        if (hit?.many) { $('#adv', box).open = true; return fail('Có nhiều cửa hàng trùng tên này. Mở <b>Link cửa hàng (tùy chọn)</b> và dán link mời quản lý gửi.'); }
        u = hit?.url || '';
      }
      if (!u) {
        $('#adv', box).open = true;
        return fail(`Chưa tìm thấy cửa hàng "<b>${esc(f.acc.value.trim())}</b>". Kiểm tra lại tên. Nếu đúng tên, hãy mở <b>link mời</b> quản lý gửi, hoặc dán link vào ô <b>Link cửa hàng</b> bên dưới (chỉ cần làm 1 lần trên máy này).`);
      }
      setBusy(btn, true, 'Đang đăng nhập…');
      const i = await call('info', {}, {url: u, key: '', timeout: 45000});
      if (i.shopName && norm(f.acc.value) !== norm(i.shopName)) return fail('Tài khoản không đúng. Tài khoản là tên cửa hàng (hỏi quản lý nếu chưa biết).');
      const key = await passKey(f.pw.value);
      const d = await call('login', {account: f.acc.value}, {url: u, key, timeout: 45000});
      startSession(u, key, d, f.remember.checked);
      toast(hello(d));
      onDone();
    } catch (ex) {
      showError(err, ex.message || '');
    } finally { setBusy(btn, false); }
  };
}

/** Lỗi thường gặp khi cài mã Google: hiện hướng dẫn tiếng Việt */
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
