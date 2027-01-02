// Trang Cài đặt
import {canManageDevices, openDevices} from '../devices.js';
import {$, $$, esc, uid, copyText, isIOS, isStandalone, fmtBytes, TYPES} from '../util.js';
import {install} from '../install.js';
import {icon, toast, dialog, confirmBox, setBusy} from '../ui.js';
import {call, passKey} from '../api.js';
import {APP, session, settings, stations, saveStations, camLabel, deviceName, deviceId, isForced, isStaff, isManager, isOwner, canManage, hasFeature, canRecord, stationOn, setStationOn, QUALITY_PRESETS, SHOP_VIDEO, mbPerMin, accounts} from '../store.js';
import {flagLabels, saveFlagLabels, colorFor, multiFlags} from '../labels.js';
import {license, serverUrlOf, voHan} from '../license.js';
import {SKINS, skin} from '../skin.js';
import {canPay, openPay, gbTxt} from '../pay.js';
import {rig} from '../rig.js';
import {uploader} from '../uploader.js';
import {logout, applyTheme} from '../main.js';
import {pushCard, pendReset} from '../pending.js';
import {hasContact, contactRows} from '../contact.js';
import {openChat} from '../chat.js';
import {CARRIERS, customRules, carrierPill, detectCarrier} from '../carrier.js';
import {play, SOUND_LIST, hasVoice} from '../sound.js';
import {awakeMode} from '../awake.js';


const TABS = [
  ['cuahang', 'store', 'Cửa hàng'],
  ['taikhoan', 'user', 'Tài khoản'],
  ['chinhanh', 'branch', 'Chi nhánh'],
  ['nhanvien', 'users', 'Nhân viên'],
  ['ban', 'cctv', 'Camera'],
  ['ghihinh', 'video', 'Ghi hình'],
  ['quetma', 'scan', 'Quét mã'],
  ['nhan', 'flag', 'Nhãn cờ'],
  ['giaodien', 'palette', 'Giao diện'],
  ['amthanh', 'bell', 'Âm thanh'],
  ['chiase', 'share', 'Chia sẻ & thiết bị'],
  ['gioithieu', 'help', 'Hỗ trợ'],
];

export function render(page) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  // nhân viên: tự cài đặt máy của mình (camera, ghi hình, quét mã, âm thanh, thiết bị)
  // quản lý chi nhánh: như quản lý cửa hàng, trừ thông tin cửa hàng và chi nhánh
  const allow = isStaff() ? ['taikhoan', 'ban', 'ghihinh', 'quetma', 'giaodien', 'amthanh', 'chiase', 'gioithieu']
    : isManager() ? ['taikhoan', 'nhanvien', 'ban', 'ghihinh', 'quetma', 'nhan', 'giaodien', 'amthanh', 'chiase', 'gioithieu']
      : ['cuahang', 'chinhanh', 'nhanvien', 'ban', 'ghihinh', 'quetma', 'nhan', 'giaodien', 'amthanh', 'chiase', 'gioithieu'];
  const tabs = TABS.filter(t => allow.includes(t[0]) && (t[0] !== 'chinhanh' || hasFeature('branches')) && (t[0] !== 'nhan' || multiFlags())
    && (canRecord() || !['ban', 'ghihinh'].includes(t[0])));
  let tab = tabs.find(t => t[0] === params.get('tab'))?.[0] || (isStaff() ? 'ban' : tabs[0][0]);
  page.innerHTML = `<div class="settings">
    <nav class="settings-nav">${tabs.map(([k, ic, t]) => `<button data-t="${k}">${icon(ic)}${t}</button>`).join('')}</nav>
    <div id="pane"></div></div>`;
  const pane = $('#pane', page);
  const show = k => {
    tab = k;
    $$('[data-t]', page).forEach(b => b.classList.toggle('on', b.dataset.t === k));
    pane.innerHTML = '';
    ({cuahang, taikhoan, chinhanh, nhanvien, ban, ghihinh, quetma, nhan, giaodien, amthanh, chiase, gioithieu})[k](pane);
    history.replaceState(null, '', `#/cai-dat?tab=${k}`);
  };
  $$('[data-t]', page).forEach(b => b.onclick = () => show(b.dataset.t));
  show(tab);
}

// ---------------------------------------------------------------- tiện ích form
const syncNote = () => hasFeature('prefs')
  ? `<div class="alert ok mb">${icon('cloud')}<div class="small">Cấu hình được <b>lưu theo tài khoản</b>: đăng nhập máy nào cũng dùng đúng cấu hình này, sửa ở một máy thì máy khác tự cập nhật.</div></div>`
  : `<div class="alert mb">${icon('info')}<div class="small">Cấu hình đang lưu trên thiết bị này. ${session.get()?.hosted ? 'Máy chủ sẽ được cập nhật để lưu theo tài khoản.' : 'Cập nhật mã Google của cửa hàng (Cài đặt → Cửa hàng → Cập nhật) để lưu theo tài khoản.'}</div></div>`;
const card = (title, body, extra = '') => `<div class="card mb"><div class="card-head"><h3 class="grow">${title}</h3>${extra}</div><div class="card-body">${body}</div></div>`;
const LOCK = k => isForced(k) ? ` <span class="lockpill">${icon('lock', 's')}do nhà cung cấp đặt</span>` : '';
const DIS = k => isForced(k) ? 'disabled' : '';
const sw = (k, label, hint = '') => `<label class="switch"><div><div style="font-weight:600">${label}${LOCK(k)}</div>${hint ? `<div class="hint">${hint}</div>` : ''}</div><input type="checkbox" data-k="${k}" ${settings.get(k) ? 'checked' : ''} ${DIS(k)}></label>`;
const sel = (k, label, opts, hint = '') => `<div class="field"><label>${label}${LOCK(k)}</label><select class="input" data-k="${k}" ${DIS(k)}>${opts.map(([v, t]) => `<option value="${v}" ${String(settings.get(k)) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
function bindSettings(el, after) {
  $$('[data-k]', el).forEach(i => i.onchange = () => {
    const k = i.dataset.k;
    let v = i.type === 'checkbox' ? i.checked : i.value;
    if (i.type === 'number' || /^\d+(\.\d+)?$/.test(v) && typeof settings.get(k) === 'number') v = Number(v);
    settings.set(k, v);
    toast('Đã lưu');
    after?.(k, v);
  });
}

// ---------------------------------------------------------------- bản quyền
const STATE_TXT = {trial: ['Dùng thử', 'warn'], active: ['Đang hoạt động', 'ok'], expired: ['Hết hạn', 'bad'], locked: ['Bị khóa', 'bad'], pending: ['Chờ kích hoạt', 'warn'], device: ['Quá số thiết bị', 'bad'], offline: ['Chưa kiểm tra được', 'warn'], script: ['Cần cập nhật mã Google', 'warn'], update: ['Cần cập nhật ứng dụng', 'warn'], unknown: ['Đang kiểm tra…', '']};
// Thanh mức dùng của gói: xanh khi còn nhiều, đỏ khi gần hết (cùng mốc với dòng báo ở đầu trang)
const NEAR = 0.8, NEAR_DAYS = 7, DAYS_BAR = 30;
const num = n => n.toLocaleString('vi-VN');
/** fill: phần đã dùng (0 đến 1), null = không có giới hạn nên không vẽ thanh */
const planBar = (key, ic, label, value, fill, red, note) => `<div class="planbar" data-bar="${key}" data-red="${red ? 1 : 0}">
  <div class="row between nowrap"><span class="small">${icon(ic, 's')} ${label}</span><span class="val">${value}</span></div>
  ${fill == null ? '' : `<div class="meter ${red ? 'bad' : 'ok'}"><i style="width:${(fill > 0 ? Math.min(100, Math.max(2, fill * 100)) : 0).toFixed(1)}%"></i></div>`}
  <div class="xs ${red ? 'red' : 'muted'}">${note}</div></div>`;
function limitBar(key, ic, label, used, max, fmt) {
  if (used == null) return planBar(key, ic, label, '—', null, false, 'Chưa có số liệu');
  if (!(max > 0)) return planBar(key, ic, label, `<b>${fmt(used)}</b>`, null, false, 'Gói không giới hạn mục này');
  const fill = used / max, red = fill >= NEAR;
  return planBar(key, ic, label, `<b>${fmt(used)}</b> / ${fmt(max)}`, fill, red, fill >= 1 ? 'Đã dùng hết. Video mới được giữ trên máy tới khi nâng gói hoặc sang tháng mới' : `${red ? 'Sắp hết, còn' : 'Còn'} ${fmt(max - used)} trong tháng này`);
}
function dateBar(l, memNote) {
  const label = memNote ? 'Hạn của bộ nhớ đã mua' : 'Ngày đến hạn';
  if (!l.expires) return planBar('han', 'clock', label, '<b>Không thời hạn</b>', null, false, 'Gói không có ngày hết hạn');
  const left = l.expires - Date.now(), days = Math.ceil(left / 864e5), over = left <= 0, red = over || days <= NEAR_DAYS;
  return planBar('han', 'clock', label, `<b>${new Date(l.expires).toLocaleDateString('vi-VN')}</b>`, over ? 1 : Math.max(0.02, 1 - left / (DAYS_BAR * 864e5)), red,
    over ? (memNote ? 'Vừa hết hạn, mua tiếp để giữ chỗ' : 'Đã hết hạn, gia hạn để quay đơn mới') : `${red ? 'Sắp đến hạn, còn' : 'Còn'} ${days} ngày${memNote ? '. ' + memNote : ''}`);
}
/** Cửa hàng chỉ trả tiền bộ nhớ */
function memBox(l, m) {
  const u = l.usage, cap = m.gb * 1e9, used = m.used || 0, fill = cap > 0 ? used / cap : 1, day = t => new Date(t).toLocaleDateString('vi-VN');
  const note = m.stop ? 'Đã đầy. Video mới nằm trên máy, tự tải lên khi có chỗ' : m.full ? `Đã đầy. Vẫn tải lên được tới ${day(m.graceEnd)}` : `${fill >= NEAR ? 'Sắp đầy, còn' : 'Còn'} ${fmtBytes(Math.max(0, cap - used))}`;
  const [txt, k] = license.blocked ? STATE_TXT[license.state] || ['—', ''] : ['Đang hoạt động', 'ok'];
  return `<div class="row nowrap"><div class="ico-box">${icon('cloud')}</div><div class="grow"><b>${esc(l.planName || 'Bộ nhớ')}</b> <span class="pill ${k}">${txt}</span></div></div>
    ${m.unl ? planBar('gb', 'cloud', 'Bộ nhớ đang dùng', `<b>${fmtBytes(used)}</b>`, null, false, 'Không giới hạn bộ nhớ') : planBar('gb', 'cloud', 'Bộ nhớ đang dùng', `<b>${fmtBytes(used)}</b> / ${gbTxt(m.gb)}`, fill, fill >= NEAR, note)}
    ${m.until ? dateBar({expires: m.until}, `Hết hạn thì về mức miễn phí ${gbTxt(Math.max(m.free, m.own || 0))}`) : m.lapsed ? '<div class="hint">Bộ nhớ đã mua hết hạn, đang dùng mức miễn phí.</div>' : ''}
    ${planBar('video', 'video', 'Số video đã ghi tháng này', `<b>${u ? num(u.n) : '—'}</b>`, null, false, 'Không giới hạn số video')}
    <div class="hint">Chỉ tính video và ảnh <b>đang lưu</b>. Video tự xóa khi hết hạn lưu, hoặc bạn xóa bớt, thì có lại chỗ trống. Số này cập nhật trong khoảng 30 phút.</div>`;
}
function planBox() {
  if (license.mem) return memBox(license.lic, license.mem);
  const l = license.lic, [txt, k] = STATE_TXT[license.state] || ['—', ''], u = l?.usage;
  return `<div class="row nowrap"><div class="ico-box">${icon('shield')}</div><div class="grow"><b>${esc(l?.planName || 'Gói')}</b> <span class="pill ${k}">${txt}</span></div></div>
    ${l ? limitBar('gb', 'cloud', 'Dung lượng đã dùng', u ? u.bytes : null, l.features?.maxGB * 1e9, fmtBytes)
      + limitBar('video', 'video', 'Số video đã ghi', u ? u.n : null, +l.features?.maxOrders, num)
      + dateBar(l)
      + (u ? '<div class="hint">Dung lượng và số video tính lại từ đầu vào ngày 1 hằng tháng. Ảnh bàn giao có tính dung lượng, không tính vào số video. Xóa đơn không làm giảm số đã dùng.</div>' : '') : ''}`;
}
/** Đang mở mục Cửa hàng: hỏi lại máy chủ ngay và mỗi phút, quản trị đổi gói là thanh đổi theo */
let planTimer = null;
function livePlan(el) {
  clearInterval(planTimer);
  const box = $('[data-planbox]', el);
  if (!box) return;
  const draw = () => { if (box.isConnected) box.innerHTML = planBox(); else stop(); };
  const ask = () => { if (!box.isConnected) stop(); else if (!document.hidden) license.check(); };
  const timer = planTimer = setInterval(ask, 60e3);
  const stop = () => { clearInterval(timer); license.removeEventListener('change', draw); window.removeEventListener('qd:refresh', ask); };
  license.addEventListener('change', draw);
  window.addEventListener('qd:refresh', ask); // mở lại app sau khi chuyển sang app khác
  ask();
}
function licenseCard(s) {
  if (!license.enabled) return '';
  const l = license.lic;
  const f = k2 => license.feature(k2);
  const m = license.mem;
  return card(m ? 'Bộ nhớ' : 'Bản quyền', `
    <div data-planbox>${planBox()}</div>
    <div class="list">
      <div class="list-item"><div class="ico-box">${icon('grid')}</div><div class="grow small">${m ? '<b>Mọi tính năng miễn phí</b><div class="muted">Không giới hạn số video, camera, thiết bị, nhân viên. Chỉ tính tiền bộ nhớ.</div></div></div>' : `
        ${voHan(f('maxStations')) ? '<b>Không giới hạn</b> camera' : `Tối đa <b>${esc(f('maxStations'))}</b> camera mỗi thiết bị`} · ${voHan(f('maxDevices')) ? '<b>không giới hạn</b> thiết bị' : `<b>${esc(f('maxDevices'))}</b> thiết bị`}
        <div class="muted">${[['ipCamera', 'Camera IP'], ['dashboard', 'Tổng quan'], ['export', 'Xuất Excel'], ['share', 'Chia sẻ link'], ['audio', 'Ghi âm']].map(([x, t]) => `${f(x) ? '✓' : '✗'} ${t}`).join(' · ')}</div></div></div>`}
      <div class="list-item"><div class="ico-box">${icon('store')}</div><div class="grow small"><b>Mã cửa hàng</b><div class="muted mono">${esc(s.shopId || '—')}</div></div><button class="btn sm" id="copyId">${icon('copy', 's')}Sao chép</button></div>
    </div>
    ${!s.hosted && serverUrlOf() ? scriptBox(s, l) : ''}
    <div class="row mt">${canPay() && !isStaff() ? `<button class="btn pri sm" id="payBtn">${icon('qr', 's')}${m ? 'Mua bộ nhớ' : 'Gia hạn / nâng cấp gói'}</button>` : ''}${canManageDevices() ? `<button class="btn sm" id="devBtn">${icon('phone', 's')}Thiết bị</button>` : ''}<button class="btn sm" id="reLic">${icon('refresh', 's')}${m ? 'Cập nhật số liệu' : 'Kiểm tra lại bản quyền'}</button></div>`);
}
function scriptBox(s, l) {
  const latest = Number(l?.latestScriptVersion) || 0, cur = Number(s.scriptVersion) || 0;
  if (!latest) return '';
  if (cur >= latest) return `<div class="list-item"><div class="ico-box">${icon('check')}</div><div class="grow small"><b>Mã Google của cửa hàng</b><div class="muted">Bản ${cur} · mới nhất</div></div></div>`;
  if (!isOwner()) return `<div class="alert warn mt">${icon('alert')}<div class="small">Có bản cập nhật mã Google của cửa hàng (bản ${latest}). Báo <b>quản lý cửa hàng</b> vào Cài đặt → Cửa hàng bấm <b>Cập nhật</b>.</div></div>`;
  return `<div class="alert warn mt">${icon('refresh')}<div class="grow small"><b>Có bản cập nhật mã Google của cửa hàng</b> (bản ${latest}, đang dùng bản ${cur || '?'}).
    <div class="mt-s">Bấm <b>Cập nhật</b>, đăng nhập Google bằng tài khoản đã cài mã cửa hàng là xong. Đơn hàng, video, link và mật khẩu giữ nguyên.</div>
    <div class="mt-s"><button class="btn pri sm" id="scriptUpd">${icon('refresh', 's')}Cập nhật</button></div></div></div>`;
}

async function scriptUpdate(btn) {
  const s = session.get(), server = serverUrlOf();
  if (!s || s.hosted || !server) return;
  setBusy(btn, true);
  try {
    const r = await call('scriptLink', {url: s.url}, {url: server, key: s.key, timeout: 60000});
    location.href = location.pathname.replace(/[^/]*$/, '') + 'ket-noi.html?c=' + encodeURIComponent(r.connect);
  } catch (ex) {
    toast(/không hợp lệ|Yêu cầu không hợp lệ/.test(ex.message) && !/Link/.test(ex.message) ? 'Máy chủ chưa hỗ trợ cập nhật 1 nút. Báo nhà cung cấp cập nhật máy chủ.' : ex.message, 'bad', 8000);
    setBusy(btn, false);
  }
}

function bindLicense(el) {
  $('#copyId', el)?.addEventListener('click', () => copyText(session.get().shopId).then(() => toast('Đã sao chép mã cửa hàng')));
  $('#scriptUpd', el)?.addEventListener('click', e => scriptUpdate(e.currentTarget));
  $('#payBtn', el)?.addEventListener('click', () => openPay());
  $('#devBtn', el)?.addEventListener('click', () => openDevices());
  $('#reLic', el)?.addEventListener('click', async e => { setBusy(e.currentTarget, true); await license.check(); cuahang(el); toast('Đã kiểm tra'); });
}

// ---------------------------------------------------------------- cửa hàng
const driveStatus = s => s.drive?.connected
  ? `<b>Đã kết nối</b><div class="small muted">${esc(s.drive.email)} · video lưu trong thư mục QuayQuanLyDon</div>`
  : `<b style="color:var(--warn)">Chưa kết nối Google Drive</b><div class="small muted">Bấm Kết nối, đăng nhập Google${s.drive?.wanted ? ' bằng <b>' + esc(s.drive.wanted) + '</b>' : ''} và cho phép. Chỉ làm 1 lần.</div>`;
/** Số ngày lưu video (0 = giữ mãi). Máy chủ bản cũ chỉ trả về số tháng */
function keepText(s) {
  const d = s.keepDays != null ? s.keepDays : (s.retentionMonths || 0) * 30;
  return d ? `${d} ngày` : 'Giữ mãi, không tự xóa';
}
function cuahang(el) {
  const s = session.get();
  el.innerHTML = licenseCard(s) + card('Thông tin cửa hàng', `
      <div class="form">
        <div class="field"><label>Tên cửa hàng</label><div class="row nowrap"><input class="input" id="shopName" value="${esc(s.shopName)}" maxlength="80"><button class="btn" id="saveName">Lưu</button></div>
          <div class="hint">${s.hosted ? 'Đây cũng là <b>tài khoản đăng nhập</b> của cửa hàng: đổi tên thì mọi người (cả nhân viên) đăng nhập bằng tên mới, mật khẩu giữ nguyên.' : 'Hiện trên ứng dụng của mọi thiết bị và in lên video.'}</div></div>
      </div>`) +
    (s.cloud ? card('Độ phân giải video', '<div data-shopvideo></div>') : '') +
    (s.hosted ? card('Thông tin quản lý', `<div id="ownerBox">${ownerView(s)}</div>
      <div class="row mt"><button class="btn" id="editOwner">${icon('edit', 's')}Sửa thông tin quản lý</button></div>
      <div class="hint mt-s">Đổi thông tin quản lý, email Drive hay mật khẩu quản lý <b>không ảnh hưởng</b> tới tài khoản nhân viên, camera, đơn hàng và các cài đặt khác của cửa hàng.</div>`) : '') +
    card('Kho lưu trữ Google Drive', `
      ${s.cloud ? `<div class="list-item" style="padding-top:0"><div class="ico-box">${icon('drive')}</div><div class="grow"><b>Lưu trên kho của nhà cung cấp</b><div class="small muted">Video tự tải lên Google Drive của nhà cung cấp, không cần kết nối Drive. Tải xong là tự xóa khỏi máy.</div></div></div>` : ''}
      ${s.hosted && !s.cloud ? `<div class="list-item" style="padding-top:0"><div class="ico-box">${icon('drive')}</div><div class="grow" id="driveSt">${driveStatus(s)}</div><button class="btn ${s.drive?.connected ? '' : 'pri'}" id="connDrive">${icon('link', 's')}${s.drive?.connected ? 'Kết nối lại' : 'Kết nối Google Drive'}</button></div>
      <div class="row mb"><button class="btn sm" id="chMail">${icon('edit', 's')}Đổi email lưu trữ</button><span class="small muted">Chuyển video mới sang Google Drive của email khác</span></div>` : ''}
      <div id="storage" class="mb"><div class="skel" style="height:10px"></div></div>
      <div class="row">
        ${s.folderUrl ? `<a class="btn" href="${esc(s.folderUrl)}" target="_blank" rel="noopener">${icon('folder')}Thư mục video</a>` : ''}
        ${s.sheetUrl ? `<a class="btn" href="${esc(s.sheetUrl)}" target="_blank" rel="noopener">${icon('table')}Google Sheet dữ liệu</a>` : ''}
      </div>
      <div class="field mt"><label>Thời gian lưu video</label>
        <div class="list-item" style="padding:4px 0"><div class="ico-box">${icon('clock')}</div><div class="grow"><b id="keepTxt">${keepText(s)}</b><div class="small muted" id="keepBy">${s.keepPick ? KEEP_NOTE : 'Do nhà cung cấp đặt'}</div></div>${s.cloud && isOwner() ? `<button class="btn" id="keepEdit" ${s.keepPick ? '' : 'hidden'}>Đổi</button>` : ''}</div>
        <div class="hint">Quá hạn thì video và ảnh tự xóa. Đơn <b>gắn cờ</b> luôn được giữ lại; đơn chỉ đánh dấu sao vẫn bị xóa khi đến hạn.</div></div>`) +
    card('Bảo mật', `
      <div class="list">
        <div class="list-item"><div class="ico-box">${icon('lock')}</div><div class="grow"><b>Đổi mật khẩu quản lý</b><div class="small muted">Máy đăng nhập bằng mật khẩu quản lý phải đăng nhập lại</div></div><button class="btn" id="chPw">Đổi</button></div>
        <div class="list-item"><div class="ico-box">${icon('logout')}</div><div class="grow"><b>Đăng xuất trên thiết bị này</b><div class="small muted">Video chưa tải lên vẫn được giữ trên máy</div></div><button class="btn danger" id="logout">Đăng xuất</button></div>
      </div>`);
  bindLicense(el);
  livePlan(el);
  shopVideo(el);
  $('#saveName', el).onclick = async e => {
    const btn = e.currentTarget;
    setBusy(btn, true);
    try {
      const d = await call('settings', {shopName: $('#shopName', el).value});
      session.patch({shopName: d.shopName});
      const ex = savedOwner(session.get());
      if (ex) accounts.save({...ex, shopName: d.shopName});
      toast('Đã đổi tên cửa hàng');
      document.querySelectorAll('.shop-chip .ellipsis')[0].textContent = d.shopName;
    } catch (ex) { toast(ex.message, 'bad'); } finally { setBusy(btn, false); }
  };
  $('#connDrive', el)?.addEventListener('click', async e => {
    const btn = e.currentTarget; setBusy(btn, true);
    try {
      const r = await call('driveLink');
      location.href = location.pathname.replace(/[^/]*$/, '') + 'ket-noi.html?c=' + encodeURIComponent(r.connect);
    } catch (ex) { toast(ex.message, 'bad'); setBusy(btn, false); }
  });
  call('settings', {}).then(d => {
    session.patch({folderUrl: d.folderUrl, sheetUrl: d.sheetUrl, retentionMonths: d.retentionMonths, keepDays: d.keepDays, keepPick: d.keepPick || null, ...(d.hosted ? {drive: d.drive, ownerEmail: d.ownerEmail, ...(d.owner ? {owner: d.owner} : {})} : {})});
    if ($('#keepTxt', el)) $('#keepTxt', el).textContent = keepText(session.get());
    if ($('#keepEdit', el)) $('#keepEdit', el).hidden = !d.keepPick;
    if (d.cloud && $('#keepBy', el)) $('#keepBy', el).textContent = d.keepPick ? KEEP_NOTE : 'Do nhà cung cấp đặt';
    if (d.hosted && $('#driveSt', el)) $('#driveSt', el).innerHTML = driveStatus(d);
    if (d.owner && $('#ownerBox', el)) $('#ownerBox', el).innerHTML = ownerView(session.get());
    if (d.driveError) { const b = $('#storage', el); if (b) b.innerHTML = ''; return; }
    const box = $('#storage', el);
    if (!box) return;
    box.innerHTML = d.cloud ? `<div class="row between small"><span class="muted">Video của cửa hàng đang lưu</span><b>${fmtBytes(d.storageUsed)}</b></div>`

      : ''; // dung lượng Google Drive chỉ quản trị xem
  }).catch(ex => { const b = $('#storage', el); if (b) b.innerHTML = `<div class="small" style="color:var(--bad)">${esc(ex.message)}</div>`; });
  $('#chPw', el).onclick = () => changePassword();
  $('#keepEdit', el)?.addEventListener('click', () => editKeep(el));
  $('#editOwner', el)?.addEventListener('click', () => editOwner(() => cuahang(el)));
  $('#chMail', el)?.addEventListener('click', () => editOwner(() => cuahang(el), true));
  $('#logout', el).onclick = async () => {
    if (await confirmBox('Đăng xuất cửa hàng trên thiết bị này?', {ok: 'Đăng xuất'})) logout();
  };
}

const KEEP_NOTE = 'Lưu càng lâu càng tốn bộ nhớ';
/** Chủ cửa hàng chọn số ngày lưu video. Rút ngắn là video cũ bị xóa thật nên phải hỏi lại cho rõ */
function editKeep(el) {
  const s = session.get(), [lo, hi] = s.keepPick || [15, 90], cur = s.keepDays || 0;
  const days = [...new Set([15, 30, 45, 60, 90].filter(x => x >= lo && x <= hi).concat(cur >= lo && cur <= hi ? cur : []))].sort((a, b) => a - b);
  const d = dialog({title: 'Thời gian lưu video', body: `<div class="field"><label>Lưu video trong</label><select class="input" id="kd">${days.includes(cur) ? '' : `<option value="" selected>${cur ? cur + ' ngày' : 'Giữ mãi'} (đang dùng)</option>`}${days.map(x => `<option value="${x}" ${x === cur ? 'selected' : ''}>${x} ngày</option>`).join('')}</select>
      <div class="hint">${KEEP_NOTE}. Đơn gắn cờ luôn được giữ lại.</div></div>`,
    actions: [{label: 'Hủy'}, {label: 'Lưu', kind: 'pri', onClick: async () => {
      const v = Number($('#kd', d.body).value);
      if (!v || v === cur) return;
      if ((!cur || v < cur) && !await confirmBox(`Chỉ lưu <b>${v} ngày</b>? Video và ảnh cũ hơn ${v} ngày <b>sẽ bị xóa và không lấy lại được</b>, trừ đơn gắn cờ.`, {ok: `Chỉ lưu ${v} ngày`, danger: true})) return false;
      try {
        const r = await call('settings', {keepDays: v});
        session.patch({keepDays: r.keepDays, retentionMonths: r.retentionMonths, keepPick: r.keepPick || null});
        if ($('#keepTxt', el)) $('#keepTxt', el).textContent = keepText(session.get());
        toast(`Đã đổi: lưu ${r.keepDays} ngày`);
      } catch (ex) { toast(ex.message, 'bad'); return false; }
    }}]});
}

const savedOwner = s => accounts.list().find(a => (a.role || 'owner') === (s.role || 'owner') && (s.hosted ? a.shopId === s.shopId : a.url === s.url)
  && (s.role !== 'manager' || a.branch === s.account?.branch));
const ownerView = s => {
  const o = s.owner || {};
  const row = (ic, label, val) => `<div class="list-item"><div class="ico-box">${icon(ic)}</div><div class="grow"><div class="small muted">${label}</div><b>${val}</b></div></div>`;
  return `<div class="list">
    ${row('store', 'Tài khoản đăng nhập (tên cửa hàng)', esc(s.shopName))}
    ${row('user', 'Người quản lý', o.name ? esc(o.name) : '<span class="muted" style="font-weight:400">Chưa nhập</span>')}
    ${row('phone', 'Số điện thoại', o.phone ? esc(o.phone) : '<span class="muted" style="font-weight:400">Chưa nhập</span>')}
    ${s.cloud ? '' : row('drive', 'Email Google Drive lưu video', esc(s.drive?.wanted || s.ownerEmail || '—'))}
  </div>`;
};

function editOwner(done, mailOnly) {
  const s = session.get(), o = s.owner || {};
  const oldEmail = String(s.drive?.wanted || s.ownerEmail || '');
  const d = dialog({
    title: mailOnly ? 'Đổi email lưu trữ' : 'Sửa thông tin quản lý',
    body: `<form class="form" id="of" autocomplete="off">
      <div class="field" ${mailOnly ? 'hidden' : ''}><label>Người quản lý</label><input class="input" name="name" maxlength="60" value="${esc(o.name || '')}" placeholder="Họ tên"></div>
      <div class="field" ${mailOnly ? 'hidden' : ''}><label>Số điện thoại</label><input class="input" name="phone" type="tel" maxlength="30" value="${esc(o.phone || '')}"></div>
      <div class="field" ${s.cloud ? 'hidden' : ''}><label>Email Google Drive lưu video</label><input class="input" name="email" type="email" ${s.cloud ? '' : 'required'} autocapitalize="off" value="${esc(oldEmail)}">
        <div class="hint">Đổi sang email khác: Drive cũ bị ngắt, bạn cần <b>kết nối Google Drive bằng email mới</b>. Video cũ vẫn nằm trong Drive cũ.</div></div>
      <div class="field" id="curBox" hidden><label>Mật khẩu quản lý hiện tại</label><input class="input" name="cur" type="password" autocomplete="current-password">
        <div class="hint">Cần để xác nhận đổi email.</div></div>
      <div class="hint" ${mailOnly ? 'hidden' : ''}>Muốn đổi <b>tên đăng nhập</b>: sửa ô Tên cửa hàng. Muốn đổi <b>mật khẩu</b>: mục Bảo mật bên dưới.</div>
    </form>`,
    actions: [{label: 'Hủy'}, {label: 'Lưu', kind: 'pri', onClick: async () => {
      const f = $('#of', d.body);
      if (!f.reportValidity()) return false;
      const email = f.email.value.trim();
      const changed = email.toLowerCase() !== oldEmail.toLowerCase();
      if (changed && !f.cur.value) { $('#curBox', d.body).hidden = false; f.cur.focus(); toast('Nhập mật khẩu quản lý hiện tại để đổi email', 'bad'); return false; }
      try {
        const r = await call('profile', {ownerName: f.name.value.trim(), ownerPhone: f.phone.value.trim(),
          ...(changed ? {email, currentKey: await passKey(f.cur.value)} : {})});
        session.patch({owner: r.owner, ownerEmail: r.ownerEmail, drive: r.drive});
        toast(mailOnly ? (changed ? 'Đã đổi email lưu trữ' : 'Email không thay đổi') : 'Đã lưu thông tin quản lý');
        done?.();
        if (r.connect) {
          setTimeout(async () => {
            if (await confirmBox(`Đã đổi email lưu video sang <b>${esc(email)}</b>.<br>Bấm <b>Kết nối ngay</b>, đăng nhập Google bằng <b>${esc(email)}</b> và cho phép. Video chưa tải lên sẽ chờ tới khi kết nối xong.`, {ok: 'Kết nối ngay'})) {
              location.href = location.pathname.replace(/[^/]*$/, '') + 'ket-noi.html?c=' + encodeURIComponent(r.connect);
            }
          }, 50);
        }
      } catch (ex) {
        toast(/not a function/.test(ex.message) ? 'Máy chủ chưa hỗ trợ tính năng này. Báo nhà cung cấp cập nhật máy chủ.' : ex.message, 'bad', 6000);
        return false;
      }
    }}],
  });
  const f = $('#of', d.body);
  if (mailOnly) setTimeout(() => f.email.select(), 50);
  f.email.oninput = () => { $('#curBox', d.body).hidden = f.email.value.trim().toLowerCase() === oldEmail.toLowerCase(); };
}

function changePassword() {
  const mgr = isManager();
  const d = dialog({
    title: mgr ? 'Đổi mật khẩu của bạn' : 'Đổi mật khẩu cửa hàng',
    body: `<div class="form">${session.get().hosted ? `<div class="field"><label>Mật khẩu hiện tại</label><input class="input" type="password" id="p0" autocomplete="current-password" autofocus></div>` : ''}
      <div class="field"><label>Mật khẩu mới</label><input class="input" type="password" id="p1" minlength="6" autocomplete="new-password"></div>
      <div class="field"><label>Nhập lại</label><input class="input" type="password" id="p2" autocomplete="new-password"></div>
      <div class="hint">Tối thiểu 6 ký tự. ${mgr ? 'Đây là mật khẩu quản lý chi nhánh của bạn.' : 'Đây là mật khẩu quản lý, tài khoản nhân viên và chi nhánh không bị ảnh hưởng.'} Máy khác đang đăng nhập tài khoản này sẽ phải đăng nhập lại bằng mật khẩu mới.</div></div>`,
    actions: [{label: 'Hủy'}, {label: 'Đổi mật khẩu', kind: 'pri', onClick: async () => {
      const p1 = $('#p1', d.body).value, p2 = $('#p2', d.body).value;
      if (p1.length < 6) { toast('Mật khẩu tối thiểu 6 ký tự', 'bad'); return false; }
      if (p1 !== p2) { toast('Hai mật khẩu không giống nhau', 'bad'); return false; }
      try {
        const p0 = $('#p0', d.body);
        if (p0 && !p0.value) { toast('Nhập mật khẩu hiện tại', 'bad'); return false; }
        const newKey = await passKey(p1);
        await call('password', {newKey, ...(p0 ? {currentKey: await passKey(p0.value)} : {})});
        session.patch({key: newKey});
        const s = session.get();
        const ex = savedOwner(s);
        if (ex) accounts.save({...ex, key: ex.key ? newKey : ''});
        pendReset(true);
        toast('Đã đổi mật khẩu');
      } catch (ex) { toast(ex.message, 'bad'); return false; }
    }}],
  });
}

// ---------------------------------------------------------------- tài khoản nhân viên
const ACC_SCRIPT = 5;
function scriptUpdateBox(s) {
  return `<div class="alert warn mb">${icon('alert')}<div class="grow small"><b>Mã Google của cửa hàng là bản cũ (bản ${s.scriptVersion || 1})</b> nên chưa tạo được tài khoản nhân viên.
    Quản lý cửa hàng vào <b>Cài đặt → Cửa hàng</b> bấm <b>Cập nhật</b> (chỉ cần đăng nhập Google, không phải sao chép mã).
    <div class="row mt-s"><a class="btn sm pri" href="#/cai-dat?tab=cuahang">${icon('cloud', 's')}Mở mục Cửa hàng</a><button class="btn sm" id="recheck4">${icon('refresh', 's')}Kiểm tra lại</button></div></div></div>`;
}

let accCache = null;
async function loadAccounts() {
  accCache = (await call('accounts', {})).accounts || [];
  return accCache;
}

function nhanvien(el) {
  const s = session.get();
  const sup = !!s.cloud || (s.scriptVersion || 0) >= ACC_SCRIPT; // cửa hàng trên máy chủ đám mây: luôn có tài khoản nhân viên
  el.innerHTML = (sup ? '' : scriptUpdateBox(s)) +
    card(isManager() ? `Nhân viên chi nhánh ${esc(s.account?.branch || '')}` : 'Tài khoản nhân viên', `
      <p class="small muted">Mỗi nhân viên có <b>mật khẩu riêng</b> do bạn cấp, gắn cố định với <b>tên nhân viên</b>${isManager() ? ' của chi nhánh này' : ''}. Nhân viên đăng nhập bằng tài khoản <b>${esc(s.shopName)}</b> (tên cửa hàng) và mật khẩu đó. Video tự ghi tên người đóng; nhân viên tự cài camera và cấu hình máy của mình, nhưng <b>không đổi được tên</b> và không xóa video. Chỉ quản lý đổi được tên nhân viên.</p>
      <div id="accList">${sup ? '<div class="skel" style="height:44px"></div>' : ''}</div>
      <button class="btn pri mt" id="addAcc" ${sup ? '' : 'disabled'}>${icon('plus')}Tạo tài khoản nhân viên</button>`) +
    card('Đăng nhập trên máy nhân viên', `
      <ol class="steps small">
        <li><div>Mở ứng dụng trên điện thoại/máy của nhân viên đó (gửi <b>link mời</b> ở tab <b>Chia sẻ & thiết bị</b>).</div></li>
        <li><div>Chọn <b>Đăng nhập cửa hàng</b> → Tài khoản: <b>${esc(s.shopName)}</b> → Mật khẩu: mật khẩu của nhân viên.</div></li>
        <li><div>Ứng dụng tự hiện đúng tên nhân viên. Đổi mật khẩu hoặc khóa tài khoản thì máy đó tự đăng xuất trong vài phút.</div></li>
      </ol>`) +
    card('Người đóng ở các camera của bạn', `
      <p class="small muted">Áp dụng khi <b>quản lý</b> tự đăng nhập và quay. Camera để trống sẽ ghi người đóng là "Quản lý".</p>
      <div class="list">${stations().map((st, i) => `
        <div class="list-item"><div class="ico-box">${icon('user')}</div>
          <div class="grow"><b>${st.staff ? esc(st.staff) : 'Quản lý'}</b><div class="small muted ellipsis">${esc(st.source?.label || 'Camera của thiết bị')}</div></div>
          <button class="btn sm" data-assign="${i}">${icon('edit', 's')}Đổi</button></div>`).join('')}</div>`);
  const again = () => nhanvien(el);
  $('#recheck4', el)?.addEventListener('click', async e => {
    setBusy(e.currentTarget, true);
    try {
      const d = await call('login', {}, {timeout: 30000});
      session.patch({scriptVersion: d.version || 0});
      const ok = (d.version || 0) >= ACC_SCRIPT;
      toast(ok ? 'Đã cập nhật xong mã Google' : 'Mã Google vẫn là bản cũ. Kiểm tra lại bước Triển khai → Phiên bản mới.', ok ? 'ok' : 'warn', 6000);
    } catch (ex) { toast(ex.message, 'bad'); }
    again();
  });
  const renderList = list => {
    const box = $('#accList', el);
    if (!box) return;
    box.innerHTML = list.length ? `<div class="list">${list.map((a, i) => `
      <div class="list-item"><div class="ico-box">${icon('user')}</div>
        <div class="grow"><b>${esc(a.name)}</b>${a.disabled ? ' <span class="pill bad">Đã khóa</span>' : ''}${isOwner() && hasFeature('branches') ? `<div class="small muted">${a.branch ? 'CN ' + esc(a.branch) : 'Cửa hàng chính'}</div>` : ''}</div>
        <button class="btn sm" data-acc="${i}">${icon('edit', 's')}Sửa</button></div>`).join('')}</div>`
      : `<div class="small muted">Chưa có tài khoản nhân viên nào.</div>`;
    $$('[data-acc]', box).forEach(b => b.onclick = () => editAccount(list[+b.dataset.acc], renderList));
  };
  if (sup) loadAccounts().then(renderList).catch(ex => { const b = $('#accList', el); if (b) b.innerHTML = `<div class="small" style="color:var(--bad)">${esc(ex.message)}</div>`; });
  $('#addAcc', el).onclick = () => editAccount(null, renderList);
  const list = stations();
  $$('[data-assign]', el).forEach(b => b.onclick = () => assignStaff(list[+b.dataset.assign], again));
}

function editAccount(a, onSaved) {
  const isNew = !a;
  const brs = isOwner() && hasFeature('branches') ? (session.get().branches || []) : [];
  const d = dialog({
    title: isNew ? 'Tạo tài khoản nhân viên' : `Sửa tài khoản · ${esc(a.name)}`,
    body: `<div class="form">
      <div class="field"><label>Tên nhân viên (người đóng)</label><input class="input" id="aName" maxlength="40" value="${esc(a?.name || '')}" placeholder="vd. Lan" autofocus>
        <div class="hint">Tên in lên video và ghi vào đơn. Nhân viên không tự đổi được, chỉ quản lý đổi.</div></div>
      ${brs.length ? `<div class="field"><label>Chi nhánh</label><select class="input" id="aBr"><option value="">Cửa hàng chính</option>${brs.map(x => `<option value="${esc(x.id)}" ${a?.branchId === x.id ? 'selected' : ''}>${esc(x.branch)}</option>`).join('')}</select></div>` : ''}
      <div class="field"><label>${isNew ? 'Mật khẩu' : 'Mật khẩu mới (để trống nếu giữ nguyên)'}</label><input class="input" id="aPw" autocomplete="off" placeholder="Tối thiểu 4 ký tự"><div class="hint">Mỗi nhân viên một mật khẩu khác nhau, khác mật khẩu quản lý. Ghi lại để đưa cho nhân viên.</div></div>
      ${isNew ? '' : `<label class="switch"><div><div style="font-weight:600">Khóa tài khoản</div><div class="hint">Nhân viên nghỉ: khóa để không đăng nhập được nữa. Đơn cũ vẫn giữ tên.</div></div><input type="checkbox" id="aOff" ${a.disabled ? 'checked' : ''}></label>`}
    </div>`,
    actions: [
      ...(isNew ? [] : [{label: 'Xóa', kind: 'ghost danger', onClick: async () => {
        if (!await confirmBox(`Xóa tài khoản <b>${esc(a.name)}</b>? Máy đang dùng tài khoản này sẽ bị đăng xuất. Đơn cũ vẫn giữ tên người đóng.`, {danger: true, ok: 'Xóa'})) return false;
        try { const r = await call('accountDelete', {id: a.id}); accCache = r.accounts; onSaved(r.accounts); toast('Đã xóa tài khoản'); }
        catch (ex) { toast(ex.message, 'bad'); return false; }
      }}]),
      {label: 'Hủy'},
      {label: isNew ? 'Tạo tài khoản' : 'Lưu', kind: 'pri', onClick: async () => {
        const name = $('#aName', d.body).value.trim(), pw = $('#aPw', d.body).value;
        if (!name) { toast('Nhập tên nhân viên', 'bad'); return false; }
        if ((accCache || []).some(x => x.id !== a?.id && x.name.trim().toLowerCase() === name.toLowerCase())) { toast('Đã có nhân viên tên này', 'bad'); return false; }
        const station = name; // không còn "bàn": máy chủ cũ vẫn cần trường này, dùng luôn tên nhân viên
        if ((isNew || pw) && pw.length < 4) { toast('Mật khẩu tối thiểu 4 ký tự', 'bad'); return false; }
        try {
          const body = {id: a?.id || '', name, station};
          if (pw) body.newKey = await passKey(pw);
          if (!isNew) body.disabled = $('#aOff', d.body).checked;
          if ($('#aBr', d.body)) body.branchId = $('#aBr', d.body).value;
          if (pw && body.newKey === session.get().key) { toast('Mật khẩu nhân viên phải khác mật khẩu quản lý', 'bad'); return false; }
          const r = await call('accountSave', body);
          accCache = r.accounts;
          onSaved(r.accounts);
          toast(isNew ? `Đã tạo tài khoản cho ${name}` : 'Đã lưu');
        } catch (ex) { toast(String(ex.message).replace(/Mỗi tài khoản một bàn riêng\./, 'Tên nhân viên đã có.'), 'bad', 6000); return false; }
      }}],
  });
}

async function assignStaff(st, done) {
  let names = [];
  try { names = (accCache || await loadAccounts()).map(a => a.name); } catch { /* bỏ qua */ }
  const d = dialog({
    title: `Người đóng · ${esc(st.source?.label || 'Camera')}`,
    body: `<div class="form">
      ${names.length ? `<div class="field"><label>Chọn nhân viên</label><div class="pick-list">${names.map(n => `<button class="btn ${n === st.staff ? 'pri' : ''}" data-pick="${esc(n)}">${icon('user', 's')}${esc(n)}</button>`).join('')}</div></div>` : ''}
      <div class="field"><label>${names.length ? 'Hoặc nhập tên khác' : 'Tên người đóng'}</label><input class="input" id="staffName" maxlength="40" value="${esc(names.includes(st.staff) ? '' : st.staff || '')}" placeholder="vd. Lan"></div></div>`,
    actions: [
      ...(st.staff ? [{label: 'Để trống (Quản lý)', kind: 'ghost', onClick: () => { setStaff(''); }}] : []),
      {label: 'Hủy'},
      {label: 'Lưu', kind: 'pri', onClick: () => {
        const n = $('#staffName', d.body).value.trim();
        if (!n) { toast('Chọn hoặc nhập tên', 'bad'); return false; }
        setStaff(n);
      }}],
  });
  $$('[data-pick]', d.body).forEach(b => b.onclick = () => { setStaff(b.dataset.pick); d.close(); });
  function setStaff(n) {
    const all = stations();
    const i = all.findIndex(x => x.id === st.id);
    if (i < 0) return;
    all[i] = {...all[i], staff: n};
    saveStations(all);
    rig.reload();
    toast(n ? `Người đóng: ${n}` : 'Đã để trống');
    done();
  }
}

// ---------------------------------------------------------------- tài khoản (khi nhân viên đăng nhập)
function staffAccountCard() {
  const s = session.get();
  return card('Tài khoản đang đăng nhập', `
    <div class="list"><div class="list-item"><div class="ico-box">${icon('user')}</div>
      <div class="grow"><b>${esc(s.account?.name || '')}</b><div class="small muted">${esc(s.shopName)}</div></div>
      <button class="btn danger" id="logoutStaff">${icon('logout')}Đăng xuất</button></div></div>
    <p class="small muted mt-s">Tên người đóng do quản lý đặt, bạn không tự đổi được. Muốn đổi, hãy báo quản lý.</p>`);
}

// ---------------------------------------------------------------- tài khoản (quản lý chi nhánh / nhân viên)
function taikhoan(el) {
  const s = session.get();
  if (isStaff()) {
    el.innerHTML = staffAccountCard();
    $('#logoutStaff', el).onclick = async () => { if (await confirmBox('Đăng xuất trên thiết bị này?', {ok: 'Đăng xuất'})) logout(); };
    return;
  }
  el.innerHTML = card('Tài khoản quản lý chi nhánh', `
    <div class="list">
      <div class="list-item"><div class="ico-box">${icon('user')}</div><div class="grow"><div class="small muted">Người quản lý</div><b>${esc(s.account?.name || '')}</b></div></div>
      <div class="list-item"><div class="ico-box">${icon('branch')}</div><div class="grow"><div class="small muted">Chi nhánh</div><b>${esc(s.account?.branch || '')}</b></div></div>
      <div class="list-item"><div class="ico-box">${icon('store')}</div><div class="grow"><div class="small muted">Cửa hàng (tài khoản đăng nhập)</div><b>${esc(s.shopName)}</b></div></div>
    </div>
    <p class="small muted mt-s">Bạn quản lý nhân viên, camera và đơn hàng của chi nhánh này. Tên chi nhánh do quản lý cửa hàng đặt.</p>`) +
    card('Bảo mật', `<div class="list">
      <div class="list-item"><div class="ico-box">${icon('lock')}</div><div class="grow"><b>Đổi mật khẩu của bạn</b><div class="small muted">Máy khác đang đăng nhập tài khoản này phải đăng nhập lại</div></div><button class="btn" id="chPw">Đổi</button></div>
      <div class="list-item"><div class="ico-box">${icon('logout')}</div><div class="grow"><b>Đăng xuất trên thiết bị này</b><div class="small muted">Video chưa tải lên vẫn được giữ trên máy</div></div><button class="btn danger" id="logout">Đăng xuất</button></div>
    </div>`);
  $('#chPw', el).onclick = () => changePassword();
  $('#logout', el).onclick = async () => { if (await confirmBox('Đăng xuất trên thiết bị này?', {ok: 'Đăng xuất'})) logout(); };
}

// ---------------------------------------------------------------- chi nhánh (quản lý cửa hàng)
function chinhanh(el) {
  const s = session.get();
  el.innerHTML = card('Chi nhánh', `
    <p class="small muted">Mỗi chi nhánh có <b>một tài khoản quản lý riêng</b>. Quản lý chi nhánh đăng nhập bằng tài khoản <b>${esc(s.shopName)}</b> và mật khẩu của chi nhánh, chỉ thấy và quản lý <b>nhân viên, camera, đơn hàng của chi nhánh mình</b>. Bạn (quản lý cửa hàng) thấy tất cả và lọc được theo chi nhánh.</p>
    <p class="small muted">Khi đã có chi nhánh, tài khoản quản lý cửa hàng <b>chỉ quản lý, không quay đơn</b>. Việc quay đơn làm bằng tài khoản quản lý chi nhánh hoặc tài khoản nhân viên.</p>
    <div id="brList"><div class="skel" style="height:44px"></div></div>
    <button class="btn pri mt" id="addBr">${icon('plus')}Thêm chi nhánh</button>`);
  const renderList = list => {
    const could = canRecord();
    session.patch({branches: list.map(x => ({id: x.id, branch: x.branch, name: x.name}))});
    if (could !== canRecord()) {
      rig.reload();
      document.querySelectorAll('[data-r="quay"]').forEach(a => { a.hidden = !canRecord(); });
      if (!canRecord()) toast('Cửa hàng đã có chi nhánh: tài khoản quản lý cửa hàng chỉ quản lý, không quay đơn. Quay bằng tài khoản chi nhánh hoặc nhân viên.', 'info', 7000);
    }
    const box = $('#brList', el);
    if (!box) return;
    box.innerHTML = list.length ? `<div class="list">${list.map((x, i) => `
      <div class="list-item"><div class="ico-box">${icon('branch')}</div>
        <div class="grow"><b>${esc(x.branch)}</b>${x.disabled ? ' <span class="pill bad">Đã khóa</span>' : ''}
          <div class="small muted">${icon('user', 's')} ${esc(x.name)}${x.phone ? ' · ' + esc(x.phone) : ''} · ${x.staff} nhân viên</div></div>
        <button class="btn sm" data-br="${i}">${icon('edit', 's')}Sửa</button></div>`).join('')}</div>`
      : `<div class="small muted">Chưa có chi nhánh nào. Đơn hàng hiện thuộc <b>cửa hàng chính</b>.</div>`;
    $$('[data-br]', box).forEach(b => b.onclick = () => editBranch(list[+b.dataset.br], renderList));
  };
  call('branches', {}).then(r => renderList(r.branches || [])).catch(ex => { const b = $('#brList', el); if (b) b.innerHTML = `<div class="small" style="color:var(--bad)">${esc(ex.message)}</div>`; });
  $('#addBr', el).onclick = () => editBranch(null, renderList);
}

/** Thêm / sửa chi nhánh (dùng chung cho trang quản trị) */
export function branchForm(x) {
  const isNew = !x;
  return `<div class="form">
    <div class="field"><label>Tên chi nhánh</label><input class="input" id="bName" maxlength="60" value="${esc(x?.branch || '')}" placeholder="vd. Quận 1"></div>
    <div class="grid grid-2">
      <div class="field"><label>Người quản lý chi nhánh</label><input class="input" id="bMgr" maxlength="60" value="${esc(x?.name || '')}" placeholder="Họ tên"></div>
      <div class="field"><label>Số điện thoại</label><input class="input" id="bPhone" type="tel" maxlength="30" value="${esc(x?.phone || '')}"></div>
    </div>
    <div class="field"><label>${isNew ? 'Mật khẩu quản lý chi nhánh' : 'Mật khẩu mới (để trống nếu giữ nguyên)'}</label><input class="input" id="bPw" autocomplete="off" placeholder="Tối thiểu 6 ký tự">
      <div class="hint">Khác mật khẩu quản lý cửa hàng và mật khẩu nhân viên. Ghi lại để đưa cho quản lý chi nhánh.</div></div>
    ${isNew ? '' : `<label class="switch"><div><div style="font-weight:600">Khóa tài khoản chi nhánh</div><div class="hint">Quản lý chi nhánh không đăng nhập được nữa. Nhân viên và đơn hàng vẫn giữ nguyên.</div></div><input type="checkbox" id="bOff" ${x.disabled ? 'checked' : ''}></label>`}
  </div>`;
}
export async function readBranchForm(b, x) {
  const branch = $('#bName', b).value.trim(), name = $('#bMgr', b).value.trim(), pw = $('#bPw', b).value;
  if (!branch) throw new Error('Nhập tên chi nhánh');
  if (!name) throw new Error('Nhập tên người quản lý chi nhánh');
  if ((!x || pw) && pw.length < 6) throw new Error('Mật khẩu tối thiểu 6 ký tự');
  const body = {id: x?.id || '', branch, name, phone: $('#bPhone', b).value.trim()};
  if (pw) body.newKey = await passKey(pw);
  if (x) body.disabled = $('#bOff', b).checked;
  return body;
}
function editBranch(x, onSaved) {
  const d = dialog({
    title: x ? `Sửa chi nhánh · ${esc(x.branch)}` : 'Thêm chi nhánh',
    body: branchForm(x) + (x && hasFeature('branchAdopt') ? `<div class="alert info mt">${icon('info')}<div class="grow small">
      <b>Chuyển dữ liệu cửa hàng chính vào chi nhánh này</b><div class="muted">Nhân viên và đơn cũ chưa thuộc chi nhánh nào sẽ thuộc ${esc(x.branch)}.</div>
      <button type="button" class="btn sm mt-s" id="adoptBr">${icon('branch', 's')}Chuyển dữ liệu vào đây</button></div></div>` : ''),
    actions: [
      ...(x ? [{label: 'Xóa', kind: 'ghost danger', onClick: async () => {
        if (!await confirmBox(`Xóa chi nhánh <b>${esc(x.branch)}</b>? Tài khoản quản lý chi nhánh bị xóa, nhân viên của chi nhánh chuyển về cửa hàng chính. Đơn cũ vẫn giữ tên chi nhánh.`, {danger: true, ok: 'Xóa'})) return false;
        try { const r = await call('branchDelete', {id: x.id}); onSaved(r.branches); pendReset(); toast('Đã xóa chi nhánh'); } catch (ex) { toast(ex.message, 'bad'); return false; }
      }}] : []),
      {label: 'Hủy'},
      {label: x ? 'Lưu' : 'Thêm chi nhánh', kind: 'pri', onClick: async () => {
        try {
          const body = await readBranchForm(d.body, x);
          const r = await call('branchSave', body);
          onSaved(r.branches);
          pendReset();
          toast(x ? 'Đã lưu' : `Đã thêm chi nhánh ${body.branch}`);
        } catch (ex) { toast(ex.message, 'bad', 6000); return false; }
      }}],
  });
  const ad = $('#adoptBr', d.body);
  if (ad) ad.onclick = async () => {
    if (!await confirmBox(`Chuyển <b>tất cả nhân viên</b> và <b>tất cả đơn cũ</b> đang thuộc <b>cửa hàng chính</b> vào chi nhánh <b>${esc(x.branch)}</b>?<br><br>Video trên Drive giữ nguyên. Quản lý chi nhánh ${esc(x.branch)} sẽ thấy và quản lý các nhân viên, đơn này. Đơn đã thuộc chi nhánh khác không bị đổi.`, {ok: 'Chuyển dữ liệu'})) return;
    setBusy(ad, true);
    try {
      const r = await call('branchAdopt', {id: x.id});
      onSaved(r.branches);
      toast(`Đã chuyển ${r.staff} nhân viên và ${r.orders} đơn vào ${x.branch}`, 'ok', 6000);
      d.close?.();
    } catch (ex) { toast(ex.message, 'bad', 6000); } finally { setBusy(ad, false); }
  };
}

// ---------------------------------------------------------------- nhãn cờ (không giới hạn)
const LABEL_COLORS = ['#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#2563eb', '#7c3aed', '#db2777', '#475569'];
function nhan(el) {
  const draw = () => {
    const l = flagLabels();
    el.innerHTML = card('Nhãn gắn cờ đơn hàng', `
      <p class="small muted">Tạo bao nhiêu nhãn cũng được (khiếu nại, thiếu hàng, hàng lỗi, đổi trả…). Mỗi đơn gắn được <b>nhiều nhãn</b> cùng lúc. Đơn <b>gắn cờ không bị tự xóa</b>; đơn chỉ đánh dấu ★ vẫn bị xóa khi đến hạn. Nhãn dùng chung cho cả cửa hàng.</p>
      <div class="list">${l.map((x, i) => `
        <div class="list-item"><button class="mark-dot" data-color="${i}" style="--m:${esc(x.color || colorFor(x.name))}" title="Đổi màu"></button>
          <div class="grow"><span class="flag-chip" style="--c:${esc(x.color || colorFor(x.name))}">${icon('flag', 's')}${esc(x.name)}</span></div>
          <button class="btn sm ghost" data-up="${i}" title="Lên trên" ${i ? '' : 'disabled'}>↑</button>
          <button class="btn icon sm ghost" data-drop="${i}" title="Xóa nhãn">${icon('trash', 's')}</button></div>`).join('')}</div>
      <form class="row nowrap mt" id="lf"><input class="input grow" name="n" maxlength="40" placeholder="Tên nhãn mới, vd. Sai màu" required><button class="btn pri" type="submit">${icon('plus', 's')}Thêm</button></form>
      <div class="hint mt-s">Xóa nhãn ở đây không gỡ nhãn khỏi các đơn đã gắn.</div>`);
    $('#lf', el).onsubmit = e => {
      e.preventDefault();
      const n = e.target.n.value.replace(/[|\s]+/g, ' ').trim();
      if (!n) return;
      if (l.some(x => x.name.toLowerCase() === n.toLowerCase())) { toast('Đã có nhãn này', 'warn'); return; }
      saveFlagLabels([...l, {name: n, color: colorFor(n)}]);
      toast('Đã thêm nhãn'); draw();
    };
    $$('[data-drop]', el).forEach(b => b.onclick = async () => {
      const x = l[+b.dataset.drop];
      if (!await confirmBox(`Xóa nhãn <b>${esc(x.name)}</b>?`, {ok: 'Xóa', danger: true})) return;
      saveFlagLabels(l.filter((_, i) => i !== +b.dataset.drop)); draw();
    });
    $$('[data-up]', el).forEach(b => b.onclick = () => {
      const i = +b.dataset.up, n = l.slice();
      [n[i - 1], n[i]] = [n[i], n[i - 1]];
      saveFlagLabels(n); draw();
    });
    $$('[data-color]', el).forEach(b => b.onclick = () => {
      const i = +b.dataset.color, n = l.map(x => ({...x}));
      const cur = LABEL_COLORS.indexOf(n[i].color || colorFor(n[i].name));
      n[i].color = LABEL_COLORS[(cur + 1) % LABEL_COLORS.length];
      saveFlagLabels(n); draw();
    });
  };
  draw();
}

// ---------------------------------------------------------------- camera
function ban(el) {
  const list = stations();
  const max = Math.max(1, +license.feature('maxStations') || 1), ipOk = license.feature('ipCamera');
  const staff = isStaff();
  const full = staff || list.length >= max;
  el.innerHTML = syncNote() + card(staff ? 'Camera của bạn' : 'Camera quay', `
      <p class="small muted">${staff ? 'Bạn tự cài camera (camera máy hoặc camera IP) và loại đơn. Tên người đóng do quản lý đặt, bạn không tự đổi được.' : 'Mỗi camera gắn với <b>một người đóng</b>. Máy tính có thể chạy nhiều camera cùng lúc (nhiều webcam USB hoặc camera IP). Danh sách camera lưu theo tài khoản; mỗi máy tự chọn <b>camera nào quay trên máy đó</b>.'}</p>
      <div class="list">${list.map((s, i) => `
        <div class="list-item"><div class="ico-box">${icon(s.source.kind === 'ip' ? 'cctv' : 'camera')}</div>
          <div class="grow">${icon('user', 's')} <b>${esc(s.staff || (staff ? '' : 'Quản lý'))}</b>${staff ? '' : stationOn(s) ? ' <span class="pill ok">Quay trên máy này</span>' : ' <span class="pill">Không quay trên máy này</span>'}<div class="small muted ellipsis">${s.source.kind === 'ip' ? 'Camera IP · ' + esc(s.source.label || '') : esc(s.source.label || 'Camera của thiết bị')}</div></div>
          <button class="btn sm" data-edit="${i}">${icon('edit', 's')}Sửa</button></div>`).join('')}</div>
      ${full && !staff ? `<div class="alert warn mt">${icon('lock')}<div class="small">Gói hiện tại cho phép tối đa <b>${max}</b> camera mỗi thiết bị. Liên hệ nhà cung cấp để nâng gói.</div></div>` : ''}
      ${staff ? '' : `<button class="btn pri mt" id="add" ${full ? 'disabled' : ''}>${icon('plus')}Thêm camera</button>`}`) +
    (!ipOk ? card('Camera IP', `<div class="alert">${icon('lock')}<div class="small">Gói hiện tại chưa có tính năng <b>camera IP / wifi</b> (Imou, Hikvision…). Liên hệ nhà cung cấp để nâng gói.</div></div>`) : card('Trạm camera IP (cho máy tính)', `
      <p class="small muted">Trình duyệt không mở trực tiếp được camera wifi (Imou, Dahua, Hikvision, Ezviz, Tapo…). Cài <b>Trạm camera</b> miễn phí trên máy tính Windows ở kho, rồi thêm camera loại <b>Camera IP</b> trên chính máy tính đó.</p>
      <div class="row"><a class="btn" href="tram-camera.zip" download>${icon('download')}Tải Trạm camera (Windows)</a><button class="btn" id="checkHelper">${icon('refresh')}Kiểm tra kết nối</button></div>
      <div id="helperState" class="mt-s small"></div>
      <div class="field mt"><label>Địa chỉ Trạm camera</label><input class="input" data-k="helperUrl" value="${esc(settings.get('helperUrl'))}"><div class="hint">Mặc định http://127.0.0.1:8787 (chạy trên chính máy này)</div></div>`));
  $$('[data-edit]', el).forEach(b => b.onclick = () => editStation(list[+b.dataset.edit], () => ban(el)));
  $('#add', el)?.addEventListener('click', () => editStation(null, () => ban(el)));
  $('#logoutStaff', el)?.addEventListener('click', async () => {
    if (await confirmBox('Đăng xuất trên thiết bị này?', {ok: 'Đăng xuất'})) logout();
  });
  if ($('#checkHelper', el)) $('#checkHelper', el).onclick = () => checkHelper($('#helperState', el));
  bindSettings(el);
}

async function checkHelper(out) {
  out.innerHTML = '<span class="spin"></span>';
  try {
    const r = await fetch(settings.get('helperUrl').replace(/\/+$/, '') + '/info', {cache: 'no-store'});
    const d = await r.json();
    out.innerHTML = `<span class="pill ok">${icon('check', 's')}Trạm camera đang chạy · phiên bản ${esc(d.version)}${d.ffmpeg ? '' : ' · THIẾU FFmpeg'}</span>`;
    return d;
  } catch {
    out.innerHTML = `<span class="pill bad">${icon('alert', 's')}Chưa thấy Trạm camera trên máy này</span>`;
    return null;
  }
}

const BRANDS = {
  imou: {label: 'Imou / Dahua', user: 'admin', passLabel: 'Safety Code (tem dưới đáy camera) hoặc mật khẩu', url: (u, p, ip, ch, sub) => `rtsp://${u}:${p}@${ip}:554/cam/realmonitor?channel=${ch}&subtype=${sub ? 1 : 0}`},
  hik: {label: 'Hikvision / Ezviz', user: 'admin', passLabel: 'Mật khẩu (Ezviz: mã xác minh 6 chữ trên tem)', url: (u, p, ip, ch, sub) => `rtsp://${u}:${p}@${ip}:554/Streaming/Channels/${ch}0${sub ? 2 : 1}`},
  tapo: {label: 'TP-Link Tapo / Vigi', user: '', passLabel: 'Mật khẩu tài khoản camera (tạo trong app Tapo → Cài đặt nâng cao → Tài khoản camera)', url: (u, p, ip, ch, sub) => `rtsp://${u}:${p}@${ip}:554/stream${sub ? 2 : 1}`},
  other: {label: 'Hãng khác (dán link RTSP)', url: null},
};

async function editStation(st, done) {
  const isNew = !st;
  const taken = stations().map(x => String(x.name || '').toLowerCase());
  let cn = 1; while (taken.includes(`camera ${cn}`)) cn++;
  st = st ? JSON.parse(JSON.stringify(st)) : {id: uid(), name: `Camera ${cn}`, enabled: true, dev: deviceId(), type: settings.get('defaultType'), source: {kind: 'device', deviceId: '', facing: 'environment', label: 'Camera sau'}};
  const ipc = st.source.ip || {brand: 'imou', ip: '', user: 'admin', pass: '', ch: 1, sub: false, raw: ''};
  const d = dialog({
    title: isNew ? 'Thêm camera' : 'Sửa camera', size: 'mid',
    body: `<div class="form">
      <div class="grid grid-2">
        <div class="field"><label>Người đóng</label><input class="input" id="staffIn" list="staffList" value="${esc(st.staff || '')}" maxlength="40" placeholder="${isStaff() ? '' : 'Để trống: Quản lý'}" ${isStaff() ? 'disabled' : ''}><datalist id="staffList"></datalist>
          ${isStaff() ? '<div class="hint">Chỉ quản lý đổi được tên người đóng.</div>' : ''}</div>
        <div class="field"><label>Loại đơn mặc định</label><select class="input" id="type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${k === st.type ? 'selected' : ''}>${t.label}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label>Nguồn camera</label><div class="tabs" id="kind"><button data-kind="device">${icon('camera', 's')} Camera của thiết bị</button><button data-kind="ip">${icon('cctv', 's')} Camera IP / wifi</button></div></div>
      <div id="devBox" class="col">
        <div class="field"><label>Chọn camera</label><select class="input" id="dev"></select>
          <div class="hint">Điện thoại: camera sau. Máy tính: webcam, camera USB, thiết bị thu hình (capture card) đều được.</div></div>
        <button class="btn sm" id="perm" style="align-self:flex-start">${icon('camera', 's')}Cho phép camera để xem đủ danh sách</button>
      </div>
      <div id="ipBox" class="col">
        <div class="alert">${icon('info')}<div class="small">Camera IP cần <b>Trạm camera</b> chạy trên máy tính này và camera cùng mạng wifi/modem với máy tính.</div></div>
        <div class="alert warn">${icon('scan')}<div class="small"><b>Để camera IP đọc được mã:</b> đặt camera <b>gần bàn</b> (cách mặt bàn 40–60 cm) sao cho tem chiếm khoảng <b>1/4 khung hình</b>, dùng <b>Luồng chính</b>. Mã <b>QR</b> trên tem đọc dễ hơn mã vạch rất nhiều. Camera treo cao, góc rộng thì nên dùng thêm <b>máy quét cầm tay</b> (USB/Bluetooth) để quét mã, camera chỉ để quay.</div></div>
        <div class="field"><label>Hãng camera</label><select class="input" id="brand">${Object.entries(BRANDS).map(([k, b]) => `<option value="${k}" ${k === ipc.brand ? 'selected' : ''}>${b.label}</option>`).join('')}</select></div>
        <div id="ipFields" class="col">
          <div class="grid grid-2">
            <div class="field"><label>Địa chỉ IP camera</label><input class="input" id="ip" value="${esc(ipc.ip)}" placeholder="192.168.1.50" inputmode="decimal"><div class="hint">Xem trong app của camera → Thông tin thiết bị</div></div>
            <div class="field"><label>Tên đăng nhập</label><input class="input" id="user" value="${esc(ipc.user)}" autocomplete="off"></div>
          </div>
          <div class="field"><label id="passLabel">Mật khẩu</label><input class="input" id="pass" type="password" value="${esc(ipc.pass)}" autocomplete="new-password"></div>
          <div class="grid grid-2">
            <div class="field"><label>Kênh</label><input class="input" id="ch" type="number" min="1" max="64" value="${ipc.ch || 1}"><div class="hint">Camera rời: 1. Đầu ghi: số thứ tự camera</div></div>
            <div class="field"><label>Luồng hình</label><select class="input" id="sub"><option value="0" ${ipc.sub ? '' : 'selected'}>Chính (nét, khuyên dùng)</option><option value="1" ${ipc.sub ? 'selected' : ''}>Phụ (mờ, khó đọc mã)</option></select></div>
          </div>
        </div>
        <div class="field" id="rawBox"><label>Link RTSP</label><input class="input mono" id="raw" value="${esc(ipc.raw)}" placeholder="rtsp://user:pass@192.168.1.50:554/..."></div>
        <div class="row"><button class="btn sm" id="test">${icon('play', 's')}Xem thử</button><span id="testOut" class="small"></span></div>
        <div class="player hide" id="prev" style="aspect-ratio:16/9"><canvas style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain"></canvas></div>
      </div>
      <label class="switch ${isStaff() ? 'hide' : ''}"><div><div style="font-weight:600">Quay camera này trên thiết bị này</div><div class="hint">Cùng tài khoản đăng nhập nhiều máy: mỗi máy chỉ bật những camera nối với máy đó</div></div><input type="checkbox" id="enabled" ${isNew || stationOn(st) ? 'checked' : ''}></label>
    </div>`,
    actions: [
      ...(isNew || isStaff() ? [] : [{label: 'Xóa camera', kind: 'danger', icon: 'trash', onClick: async () => {
        if (!await confirmBox(`Xóa camera của "${esc(camLabel(st))}"? Camera bị xóa khỏi tài khoản trên mọi thiết bị.`, {danger: true, ok: 'Xóa'})) return false;
        saveStations(stations().filter(s => s.id !== st.id)); rig.reload(); done(); toast('Đã xóa camera');
      }}]),
      {label: 'Hủy'},
      {label: 'Lưu', kind: 'pri', onClick: () => save()},
    ],
    onClose: () => stopPreview(),
  });
  const b = d.body;
  if (!isStaff()) (accCache ? Promise.resolve(accCache) : loadAccounts()).then(list => {
    const dl = $('#staffList', b); if (dl) dl.innerHTML = list.filter(a => !a.disabled).map(a => `<option value="${esc(a.name)}">`).join('');
  }).catch(() => {});
  let kind = st.source.kind;
  const setKind = k => {
    kind = k;
    $$('#kind button', b).forEach(x => x.classList.toggle('on', x.dataset.kind === k));
    $('#devBox', b).classList.toggle('hide', k !== 'device');
    $('#ipBox', b).classList.toggle('hide', k !== 'ip');
  };
  $$('#kind button', b).forEach(x => x.onclick = () => setKind(x.dataset.kind));
  if (!license.feature('ipCamera')) { $('#kind [data-kind="ip"]', b).style.display = 'none'; if (kind === 'ip') kind = 'device'; }
  setKind(kind);

  // danh sách camera của thiết bị
  async function fillDevices() {
    let devs = [];
    try { devs = (await navigator.mediaDevices.enumerateDevices()).filter(x => x.kind === 'videoinput'); } catch { /* bỏ qua */ }
    const hasLabels = devs.some(x => x.label);
    $('#perm', b).classList.toggle('hide', hasLabels);
    const opts = [['', 'environment', 'Camera sau (mặc định)'], ['', 'user', 'Camera trước']]
      .concat(devs.map((x, i) => [x.deviceId, '', x.label || `Camera ${i + 1}`]));
    const cur = st.source.deviceId ? st.source.deviceId : '@' + (st.source.facing || 'environment');
    $('#dev', b).innerHTML = opts.map(([id, facing, label]) => {
      const v = id || '@' + facing;
      return `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
    }).join('');
  }
  fillDevices();
  $('#perm', b).onclick = async () => {
    try { const s = await navigator.mediaDevices.getUserMedia({video: true}); s.getTracks().forEach(t => t.stop()); } catch (e) { toast('Chưa được cho phép dùng camera', 'bad'); }
    fillDevices();
  };

  // camera IP
  const brandUi = () => {
    const br = BRANDS[$('#brand', b).value];
    $('#ipFields', b).classList.toggle('hide', !br.url);
    $('#rawBox', b).classList.toggle('hide', !!br.url);
    if (br.passLabel) $('#passLabel', b).textContent = br.passLabel;
    if (br.user != null && !$('#user', b).value) $('#user', b).value = br.user;
  };
  $('#brand', b).onchange = brandUi;
  brandUi();
  // kiểm tra ô địa chỉ IP: hay bị điền nhầm địa chỉ MAC hoặc số serial
  const ipError = () => {
    if (!BRANDS[$('#brand', b).value].url) return '';
    const ip = $('#ip', b).value.trim();
    if (!ip) return 'Nhập địa chỉ IP camera';
    if (/^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(ip)) return 'Đây là địa chỉ MAC, không phải địa chỉ IP. Địa chỉ IP có dạng 4 số cách nhau bởi dấu chấm, ví dụ 192.168.1.25 (xem bằng app Fing hoặc trong modem).';
    const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m || m.slice(1).some(n => +n > 255)) return 'Địa chỉ IP không đúng. Địa chỉ IP có dạng 4 số cách nhau bởi dấu chấm, ví dụ 192.168.1.25.';
    return '';
  };
  const ipUrl = () => {
    const br = BRANDS[$('#brand', b).value];
    if (!br.url) return $('#raw', b).value.trim();
    const ip = $('#ip', b).value.trim();
    if (!ip) return '';
    return br.url(encodeURIComponent($('#user', b).value.trim()), encodeURIComponent($('#pass', b).value), ip, Math.max(1, +$('#ch', b).value || 1), $('#sub', b).value === '1');
  };
  let prevCtl = null;
  function stopPreview() { prevCtl?.abort(); prevCtl = null; }
  $('#test', b).onclick = async () => {
    stopPreview();
    const url = ipUrl(), out = $('#testOut', b);
    const ie = ipError();
    if (ie) { out.innerHTML = `<span style="color:var(--bad)">${esc(ie)}</span>`; return; }
    if (!url) { out.textContent = 'Nhập địa chỉ camera trước'; return; }
    out.innerHTML = '<span class="spin"></span> Đang kết nối…';
    const ctl = prevCtl = new AbortController();
    try {
      const r = await fetch(`${settings.get('helperUrl').replace(/\/+$/, '')}/snapshot?url=${encodeURIComponent(url)}&w=960`, {signal: ctl.signal, cache: 'no-store'});
      if (!r.ok) { const t = await r.text(); throw new Error(/invalid argument|invalid data/i.test(t) ? 'Địa chỉ camera không đúng, kiểm tra lại ô Địa chỉ IP' : /401|unauthorized/i.test(t) ? 'Sai tên đăng nhập hoặc mật khẩu camera' : /403|forbidden|access denied/i.test(t) ? 'Camera từ chối đăng nhập: sai mật khẩu, camera tạm khóa do nhập sai nhiều lần (rút điện 1 phút), hoặc chưa bật RTSP' : t); }
      const bmp = await createImageBitmap(await r.blob());
      const c = $('#prev canvas', b); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0);
      $('#prev', b).classList.remove('hide');
      out.innerHTML = `<span class="pill ok">${icon('check', 's')}Kết nối tốt · ${bmp.width}×${bmp.height}</span>`;
    } catch (e) {
      if (ctl.signal.aborted) return;
      out.innerHTML = `<span class="pill bad">${icon('alert', 's')}${esc(e.name === 'TypeError' ? 'Chưa thấy Trạm camera trên máy này' : (e.message || 'Không kết nối được camera').slice(0, 160))}</span>`;
    }
  };

  function save() {
    const all = stations();
    if (!isStaff()) st.staff = $('#staffIn', b).value.trim().replace(/\s+/g, ' ').slice(0, 40);
    st.type = $('#type', b).value;
    st.enabled = true;
    if (!isStaff()) setStationOn(st.id, $('#enabled', b).checked);
    if (kind === 'device') {
      const v = $('#dev', b).value;
      const label = $('#dev', b).selectedOptions[0]?.textContent || '';
      st.source = v.startsWith('@') ? {kind: 'device', deviceId: '', facing: v.slice(1), label} : {kind: 'device', deviceId: v, label};
    } else {
      const url = ipUrl();
      const ie = ipError();
      if (ie) { toast(ie, 'bad', 7000); return false; }
      if (!url) { toast('Nhập địa chỉ camera', 'bad'); return false; }
      const br = $('#brand', b).value;
      st.source = {kind: 'ip', url, label: br === 'other' ? 'RTSP' : `${BRANDS[br].label.split(' ')[0]} · ${$('#ip', b).value.trim()}`,
        ip: {brand: br, ip: $('#ip', b).value.trim(), user: $('#user', b).value.trim(), pass: $('#pass', b).value, ch: +$('#ch', b).value || 1, sub: $('#sub', b).value === '1', raw: $('#raw', b).value.trim()}};
    }
    const i = all.findIndex(s => s.id === st.id);
    if (i >= 0) all[i] = st; else all.push(st);
    saveStations(all);
    rig.reload();
    done();
    toast(isNew ? 'Đã thêm camera' : 'Đã lưu');
  }
}

// ---------------------------------------------------------------- ghi hình
function ghihinh(el) {
  el.innerHTML = syncNote() + (session.get()?.cloud ? card('Độ phân giải video', '<div data-shopvideo></div>') : card('Chất lượng video', qualityBox(), `<span class="small muted" id="qEst"></span>`)) + card('Thời lượng', `<div class="form">
      ${sel('maxMin', 'Tự kết thúc đơn sau', [[5, '5 phút'], [10, '10 phút'], [15, '15 phút'], [20, '20 phút'], [30, '30 phút'], [60, '60 phút']], 'Phòng khi quên kết thúc đơn cuối cùng trong ngày.')}
      </div>`) +
    card('Trên video', `
      ${sw('overlay', 'In mã đơn, người đóng và giờ lên video', 'Bằng chứng rõ ràng khi khiếu nại với sàn hoặc đơn vị vận chuyển')}
      ${sw('overlayShop', 'In tên cửa hàng lên video')}
      ${license.feature('audio') ? sw('audio', 'Ghi âm thanh', 'Chỉ với camera của thiết bị. Tăng dung lượng video một chút.') : ''}`) +
    card('Chụp ảnh bàn giao', `${sel('photoDelayMs', 'Tự chụp sau khi nhận mã', [[1000, '1 giây'], [1500, '1,5 giây (khuyên dùng)'], [2000, '2 giây'], [3000, '3 giây'], [5000, '5 giây']], 'Khoảng thời gian để bạn canh gói hàng vào khung')}`) +
    card('Mặc định', `${sel('defaultType', 'Loại đơn mặc định cho camera mới', Object.entries(TYPES).map(([k, t]) => [k, t.label]))}`);
  bindSettings(el, k => { if (k === 'fps' && rig.running) rig.ensureLoop(); });
  if (session.get()?.cloud) shopVideo(el); else bindQuality(el);
}

/** Cửa hàng loại mới: chủ cửa hàng chọn độ phân giải cho mọi máy; quản lý chi nhánh và nhân viên chỉ xem */
function shopVideo(el) {
  const box = $('[data-shopvideo]', el);
  if (!box) return;
  const cur = String(settings.get('quality')), lock = !!license.lic?.videoLock;
  if (lock || !isOwner()) {
    box.innerHTML = `<div class="alert">${icon('lock')}<div class="small">Đang quay ở <b>${esc(cur)}p</b>. ${lock ? 'Mức này do nhà cung cấp đặt.' : 'Chủ cửa hàng đổi được trong Cài đặt → Cửa hàng.'}</div></div>`;
    return;
  }
  box.innerHTML = `<div class="qgrid">${Object.entries(SHOP_VIDEO).map(([v, p]) => `<button type="button" class="qopt ${cur === v ? 'on' : ''}" data-video="${v}">
      <b>${v}p · ${p.label}</b><span class="xs muted">${p.hint}</span><span class="qmb">~${mbPerMin(p.bitrate).toFixed(0)} MB/phút</span></button>`).join('')}</div>
    <p class="hint mt-s">Áp dụng cho <b>mọi máy của cửa hàng</b>, máy khác tự nhận trong khoảng 30 phút hoặc khi mở lại app. Máy đang bật camera thì tắt camera rồi bật lại. Video càng nét càng tốn bộ nhớ.</p>`;
  $$('[data-video]', box).forEach(b => b.onclick = async () => {
    const v = b.dataset.video;
    if (v === String(settings.get('quality'))) return;
    $$('[data-video]', box).forEach(x => { x.disabled = true; });
    try {
      const d = await call('settings', {video: v});
      if (d.video !== v) throw new Error('Máy chủ chưa hỗ trợ đổi độ phân giải, thử lại sau');
      await license.check(); // nhận mức mới về máy này ngay
      toast(`Đã đổi sang ${v}p cho cả cửa hàng`);
    } catch (ex) { toast(ex.message, 'bad'); }
    shopVideo(el);
  });
}

// ---------------------------------------------------------------- khung chất lượng video
const RES = [['360', '360p'], ['480', '480p'], ['720', '720p (HD)'], ['1080', '1080p (Full HD)']];
const FPS = [10, 12, 15, 20, 24, 30];
function currentPreset() {
  const q = String(settings.get('quality')), f = +settings.get('fps'), br = +settings.get('bitrate');
  const hit = Object.entries(QUALITY_PRESETS).find(([, p]) => p.quality === q && p.fps === f && p.bitrate === br);
  return hit ? hit[0] : 'custom';
}
function qualityBox() {
  const locked = ['quality', 'fps', 'bitrate'].some(isForced);
  const cur = currentPreset();
  return `${locked ? `<div class="alert mb">${icon('lock')}<div class="small">Chất lượng video do nhà cung cấp đặt.</div></div>` : ''}
    <div class="qgrid" id="qgrid">
      ${Object.entries(QUALITY_PRESETS).map(([k, p]) => `<button type="button" class="qopt ${cur === k ? 'on' : ''}" data-p="${k}" ${locked ? 'disabled' : ''}>
        <b>${p.label}</b><span class="xs muted">${p.hint}</span>
        <span class="xs mono">${p.quality}p · ${p.fps} hình/giây</span><span class="qmb">~${mbPerMin(p.bitrate).toFixed(1)} MB/phút</span></button>`).join('')}
      <button type="button" class="qopt ${cur === 'custom' ? 'on' : ''}" data-p="custom" ${locked ? 'disabled' : ''}><b>Tùy chỉnh</b><span class="xs muted">Tự chọn từng thông số</span></button>
    </div>
    <div class="form mt ${cur === 'custom' ? '' : 'hide'}" id="qcustom">
      <div class="grid grid-2">
        <div class="field"><label>Độ phân giải</label><select class="input" id="qRes" ${locked ? 'disabled' : ''}>${RES.map(([v, t]) => `<option value="${v}" ${settings.get('quality') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label>Khung hình / giây</label><select class="input" id="qFps" ${locked ? 'disabled' : ''}>${FPS.map(v => `<option value="${v}" ${+settings.get('fps') === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label>Mức nén (bitrate): <b id="qBrV"></b></label>
        <input type="range" id="qBr" min="200" max="4000" step="50" value="${settings.get('bitrate')}" ${locked ? 'disabled' : ''} style="width:100%">
        <div class="row between xs faint"><span>Nhẹ, mờ hơn</span><span>Nặng, nét hơn</span></div></div>
    </div>
    <div class="qinfo mt" id="qinfo"></div>
    <p class="hint mt-s">Mã vạch vẫn được đọc ở độ nét cao, chỉ video lưu lên Drive là nhẹ đi. Áp dụng cho đơn quay tiếp theo; đổi độ phân giải thì tắt camera rồi bật lại.</p>`;
}
function bindQuality(el) {
  const info = () => {
    const br = +settings.get('bitrate'), mpm = mbPerMin(br);
    const per = mpm * 2, month = mpm * 2 * 2000 / 1024;
    const up = per * 8 / 5; // giây, mạng tải lên 5 Mbps
    $('#qBrV', el) && ($('#qBrV', el).textContent = `${(br / 1000).toFixed(2)} Mbps`);
    $('#qinfo', el).innerHTML = `<div class="qstat"><span class="xs muted">Mỗi phút video</span><b>~${mpm.toFixed(1)} MB</b></div>
      <div class="qstat"><span class="xs muted">Đơn 2 phút</span><b>~${per.toFixed(0)} MB</b></div>
      <div class="qstat"><span class="xs muted">Tải lên (mạng 5 Mbps)</span><b>~${up < 60 ? Math.max(1, Math.round(up)) + ' giây' : (up / 60).toFixed(1) + ' phút'}</b></div>
      <div class="qstat"><span class="xs muted">2.000 đơn / tháng</span><b>~${month.toFixed(0)} GB</b></div>`;
    $('#qEst', el).textContent = `${settings.get('quality')}p · ${settings.get('fps')} hình/giây`;
  };
  const apply = (k, v) => {
    if (isForced(k)) return;
    settings.set(k, v);
    if (k === 'fps' && rig.running) rig.ensureLoop();
  };
  $$('[data-p]', el).forEach(b => b.onclick = () => {
    const k = b.dataset.p;
    settings.set('qualityPreset', k);
    $$('[data-p]', el).forEach(x => x.classList.toggle('on', x === b));
    $('#qcustom', el).classList.toggle('hide', k !== 'custom');
    if (k !== 'custom') {
      const p = QUALITY_PRESETS[k];
      apply('quality', p.quality); apply('fps', p.fps); apply('bitrate', p.bitrate);
      $('#qRes', el).value = settings.get('quality'); $('#qFps', el).value = String(settings.get('fps')); $('#qBr', el).value = settings.get('bitrate');
    }
    info();
    toast(rig.running ? 'Đã lưu · áp dụng từ đơn tiếp theo' : 'Đã lưu');
  });
  $('#qRes', el).onchange = e => { apply('quality', e.target.value); info(); };
  $('#qFps', el).onchange = e => { apply('fps', +e.target.value); info(); };
  $('#qBr', el).oninput = e => { apply('bitrate', +e.target.value); info(); };
  info();
}

// ---------------------------------------------------------------- quét mã
function quetma(el) {
  el.innerHTML = syncNote() + card('Nhận mã vận đơn', `
      ${sw('dupWarn', 'Chặn đơn trùng', 'Quét mã đã quay hoặc đã chụp bàn giao: phát báo động và <b>không quay, không chụp</b>. Chỉ khi bấm <b>Cho phép</b> mới làm lại, và đơn được ghi chú là quay lại')}
      ${sw('ignoreProduct', 'Bỏ qua mã vạch sản phẩm (EAN/UPC)', 'Mã trên vỏ hàng hóa không làm chuyển sang đơn mới khi đóng gói')}
      ${sw('keyboardScanner', 'Dùng máy quét mã cầm tay', 'Máy quét USB hoặc Bluetooth. Quét ở trang Quay là bắt đầu đơn, ở trang khác là tìm đơn.')}
      <div class="form mt">
        ${sel('confirmHits', 'Độ chắc chắn khi đọc mã bằng camera', [[1, 'Nhanh · đọc 1 lần là nhận'], [2, 'Khuyên dùng · đọc 2 lần liên tiếp'], [3, 'Chắc chắn · đọc 3 lần liên tiếp']])}
        ${sel('scanNear', 'Khoảng cách đọc mã', [[.16, 'Gần · đưa tem lại gần camera mới nhận (khuyên dùng)'], [.1, 'Vừa · cách khoảng 50 cm'], [0, 'Xa · mã nhỏ trong khung cũng nhận']], 'Để Gần thì tem nằm trên bàn, trên kệ phía sau không tự quay. Camera gắn cố định trên cao thì chọn Vừa hoặc Xa. Camera IP luôn nhận mã ở xa.')}
        ${sel('minLen', 'Độ dài mã tối thiểu', [[4, '4 ký tự'], [6, '6 ký tự (khuyên dùng)'], [8, '8 ký tự'], [10, '10 ký tự']], 'Mã ngắn hơn sẽ bị bỏ qua')}
        ${sel('recentMin', 'Tem của đơn vừa đóng trong', [[0, 'Tắt · quay lại ngay khi thấy'], [2, '2 phút'], [5, '5 phút'], [10, '10 phút'], [30, '30 phút'], [60, '60 phút']], 'Tem cũ còn nằm trên bàn thì không báo động, chỉ hiện nút <b>Quay lại đơn này</b>.')}
        ${sel('aliasSec', 'Gộp các mã trên cùng một tem trong', [[3, '3 giây đầu'], [6, '6 giây đầu'], [10, '10 giây đầu']], 'Tem có cả mã vạch lẫn QR được tính là một đơn; tìm bằng mã nào cũng ra')}
      </div>`) + card('Đơn vị vận chuyển', `<div id="carrierBox"></div>`);
  bindSettings(el);
  carrierEditor($('#carrierBox', el));
}

// ---------------------------------------------------------------- âm thanh
function amthanh(el) {
  const groups = [
    ['beep', 'Âm bắt đầu / kết thúc ghi', 'Chuông đi lên khi bắt đầu ghi đơn, đi xuống khi kết thúc và lưu đơn. Quét đơn tiếp theo sẽ nghe cả hai. Gồm cả âm camera sẵn sàng và đã tải hết video.'],
    ['dupSound', 'Báo động đơn trùng', 'Còi 4 tiếng khi quét mã đã từng quay'],
    ['alertSound', 'Âm cảnh báo', 'Lỗi camera, chưa bật camera mà đã quét, đơn tự kết thúc vì quá giờ, hỏi quay lại đơn vừa quay, tải video lỗi'],
  ];
  const testBtn = k => `<button class="btn sm ghost" data-test="${k}" title="Nghe thử">${icon('play', 's')}Nghe</button>`;
  el.innerHTML = card('Âm thanh', `
      <div class="form">${sel('soundVol', 'Âm lượng', [['low', 'Nhỏ'], ['mid', 'Vừa'], ['high', 'Lớn (kho ồn)']])}</div>
      ${groups.map(([k, t, h]) => sw(k, t, h)).join('')}
      ${sw('voice', 'Đọc cảnh báo bằng giọng nói', hasVoice() ? 'Ví dụ: "Đơn trùng. Đã quay lúc 9 giờ 5 phút". Cũng nhắc khi tem ở xa hoặc ngoài khung. Không đọc mỗi đơn.' : 'Máy này chưa có giọng đọc tiếng Việt nên chỉ phát âm báo.')}
      ${sw('vibrate', 'Rung khi nhận mã (điện thoại Android)')}`) +
    card('Nghe thử', `<div class="list">${SOUND_LIST.map(s => `
      <div class="list-item"><div class="ico-box">${icon(s.cat === 'beep' ? 'bell' : 'alert')}</div><div class="grow"><b>${esc(s.label)}</b>
        <div class="small muted">${({beep: 'Âm bắt đầu / kết thúc ghi', dupSound: 'Báo động đơn trùng', alertSound: 'Âm cảnh báo'})[s.cat]}${settings.get(s.cat) ? '' : ' · <span style="color:var(--warn)">đang tắt</span>'}</div></div>${testBtn(s.key)}</div>`).join('')}</div>
      <div class="hint mt-s">iPhone: gạt nút <b>im lặng</b> bên hông máy sang chế độ có chuông và tăng âm lượng, nếu không sẽ không nghe được âm báo.</div>`);
  bindSettings(el, () => amthanh(el));
  $$('[data-test]', el).forEach(b => b.onclick = () => {
    const k = b.dataset.test;
    play(k, {force: true, ...(k === 'dup' ? {say: 'Đơn trùng. Đã quay lúc 9 giờ 5 phút'} : k === 'ask' ? {say: 'Đơn này vừa quay. Quay lại?'} : k === 'error' ? {say: 'Lỗi camera Lan'} : {})});
  });
}

function carrierEditor(box) {
  const pre = new URLSearchParams(location.hash.split('?')[1] || '').get('prefix') || '';
  const draw = () => {
    const rules = customRules.list();
    box.innerHTML = `
      <p class="small muted" style="margin-top:0">Ứng dụng tự nhận đơn vị vận chuyển từ mã vận đơn và áp dụng cho cả đơn cũ. Lọc theo đơn vị ở trang <b>Đơn hàng</b>.</p>
      <div class="pick-list mb">${CARRIERS.map(carrierPill).join('')}</div>
      <label class="small" style="font-weight:600">Quy tắc riêng của cửa hàng (ưu tiên hơn quy tắc có sẵn)</label>
      <div class="list mb">${rules.length ? rules.map((r, i) => `<div class="list-item"><div class="grow">${carrierPill(detectCarrier(r.prefix))} <span class="small muted">mã bắt đầu bằng</span> <b class="mono">${esc(r.prefix)}</b></div><button class="btn icon sm ghost" data-drop-rule="${i}" title="Xóa">${icon('trash', 's')}</button></div>`).join('') : '<div class="small faint">Chưa có quy tắc riêng.</div>'}</div>
      <form class="row" id="ruleF" style="align-items:flex-end">
        <div class="field grow" style="min-width:140px"><label>Đơn vị</label><input class="input" name="name" list="carrierNames" required placeholder="Ví dụ: GHN"></div>
        <div class="field grow" style="min-width:120px"><label>Mã bắt đầu bằng</label><input class="input mono" name="prefix" required value="${esc(pre)}" placeholder="Ví dụ: GY" autocapitalize="characters"></div>
        <button class="btn pri" type="submit">${icon('plus', 's')}Thêm</button>
      </form>
      <datalist id="carrierNames">${CARRIERS.map(k => `<option value="${esc(k.name)}">`).join('')}</datalist>
      <div class="hint">Mã không nhận ra sẽ là <b>Khác</b>. Mở một đơn "Khác" ở trang Đơn hàng, xem vài ký tự đầu của mã rồi thêm quy tắc ở đây. ${hasFeature('prefs') ? 'Quy tắc dùng chung cho cả cửa hàng.' : 'Quy tắc lưu trên thiết bị này.'}</div>`;
    if (isStaff()) { $('#ruleF', box)?.remove(); $$('[data-drop-rule]', box).forEach(x => x.remove()); }
    $$('[data-drop-rule]', box).forEach(b => b.onclick = () => { customRules.drop(rules[+b.dataset.dropRule].prefix); draw(); });
    $('#ruleF', box).onsubmit = e => {
      e.preventDefault();
      const f = e.target;
      if (customRules.add(f.name.value, f.prefix.value)) { toast('Đã thêm quy tắc'); draw(); }
    };
  };
  draw();
}

// ---------------------------------------------------------------- giao diện: mỗi tài khoản tự chọn
const NEN = [['light', 'Sáng'], ['dark', 'Tối']];
const KIEU = [['none', 'Thường', 'Không trang trí'], ['hong', 'Hồng đáng yêu', 'Hoa hồng, tim'], ['dao', 'Hoa đào', 'Hồng, đỏ'], ['mai', 'Hoa mai', 'Vàng, đỏ']];
function giaodien(el) {
  const dang = {theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light', look: skin()?.id || 'none'};
  const o = (k, ds) => ds.map(([v, t, h = '']) => {
    const on = dang[k] === v, hoa = SKINS[v] ? `<img src="img/tet/hoa-${v}.svg" alt="">`.repeat(3) : '';
    return `<button type="button" class="kieu ${on ? 'on' : ''}" data-chon="${k}" data-v="${v}" aria-pressed="${on}"><span class="mau mau-${v}" aria-hidden="true"><i class="m-dau"><i></i></i><i class="m-the"></i><i class="m-the"></i><i class="m-nut"></i>${hoa}</span><b>${t}</b>${h ? `<small>${h}</small>` : ''}</button>`;
  }).join('');
  el.innerHTML = `<div class="alert mb">${icon('user')}<div class="small">Bạn chọn cho <b>tài khoản của mình</b>. Tài khoản khác trong cửa hàng không bị đổi theo.</div></div>`
    + card('Nền', `<div class="kieus">${o('theme', NEN)}</div>`) + card('Kiểu trang trí', `<div class="kieus">${o('look', KIEU)}</div>`);
  $$('[data-chon]', el).forEach(b => b.onclick = () => { settings.set(b.dataset.chon, b.dataset.v); applyTheme(); giaodien(el); });
}

// ---------------------------------------------------------------- chia sẻ & thiết bị
function chiase(el) {
  const s = session.get();
  const invite = s.hosted ? `${location.origin}${location.pathname}?shop=${encodeURIComponent(s.shopName)}` : `${location.origin}${location.pathname}?s=${encodeURIComponent(s.url)}`;
  el.innerHTML = (isStaff() ? '' : card('Mời nhân viên và thiết bị khác', `
      <div class="row" style="align-items:flex-start;gap:20px">
        <div class="qr" id="qr"></div>
        <div class="col" style="flex:1 1 240px;min-width:0;max-width:100%">
          <p class="small muted" style="margin:0">Nhân viên mở link (hoặc quét mã QR bằng camera điện thoại) một lần, rồi đăng nhập bằng <b>tài khoản bạn cấp</b>. Máy sẽ tự nhớ, lần sau chỉ cần chạm vào tài khoản đã lưu.</p>
          <div class="linkbox"><span>${esc(invite)}</span><button class="btn sm" id="cp">${icon('copy', 's')}Sao chép</button></div>
          <div class="row"><button class="btn" id="shareInv">${icon('share')}Gửi qua Zalo, Messenger…</button></div>
          <div class="hint">Link không chứa mật khẩu. Đổi mật khẩu bất cứ lúc nào để chặn người cũ.</div>
        </div></div>`)) +
    card('Thiết bị này', `<div class="form">
      <div class="field"><label>Tên thiết bị</label><div class="row nowrap"><input class="input" id="dn" value="${esc(deviceName())}" maxlength="40"><button class="btn" id="saveDn">Lưu</button></div><div class="hint">Ghi kèm mỗi video để biết video quay từ máy nào</div></div>
      </div>`) +
    card('Cài ứng dụng lên màn hình chính', installGuide());
  if ($('#qr', el)) try {
    const qr = window.qrcode(0, 'M');
    qr.addData(invite); qr.make();
    $('#qr', el).innerHTML = qr.createImgTag(5, 8, 'Mã QR link mời');
  } catch { $('#qr', el).classList.add('hide'); }
  if ($('#cp', el)) $('#cp', el).onclick = async () => { await copyText(invite); toast('Đã sao chép link mời'); };
  if ($('#shareInv', el)) $('#shareInv', el).onclick = async () => {
    const text = `Mời bạn dùng ứng dụng quay đơn của ${s.shopName}. Mở link rồi nhập mật khẩu cửa hàng:`;
    if (navigator.share) navigator.share({title: APP.name, text, url: invite}).catch(() => {});
    else { await copyText(`${text}\n${invite}`); toast('Đã sao chép lời mời'); }
  };
  $('#saveDn', el).onclick = () => { settings.set('deviceName', $('#dn', el).value.trim() || deviceName()); toast('Đã lưu'); document.getElementById('devName') && (document.getElementById('devName').textContent = settings.get('deviceName')); };
  $('#install', el)?.addEventListener('click', async () => { if (await install()) chiase(el); });
}

function installGuide() {
  if (isStandalone()) return `<div class="alert ok">${icon('check')}<div>Ứng dụng đã được cài trên thiết bị này.</div></div>`;
  return `<p class="small muted">Cài để mở nhanh như ứng dụng thật, toàn màn hình, không có thanh địa chỉ.</p><button class="btn pri" id="install">${icon('download')}Cài ứng dụng lên màn hình chính</button>`;
}

// ---------------------------------------------------------------- hỗ trợ
function gioithieu(el) {
  const v = license.vendor;
  const contact = hasContact(v) ? contactRows(v) : '';
  el.innerHTML = '<div id="nhacBox"></div>' + (contact ? card('Liên hệ hỗ trợ', `<p class="small muted">${esc(v.name || '')}</p>${contact}`) : '') + (document.body.classList.contains('has-chat') ? card('Hỏi trợ lý', `<p class="small muted">Hỏi cách dùng, giá gói, lỗi thường gặp. Trả lời ngay, cả ban đêm.</p><button class="btn pri" id="askBot">${icon('chat')}Hỏi trợ lý</button>`) : '') +
    card('Hướng dẫn nhanh', `<ol class="steps">
      <li><div><b>Đặt camera</b> nhìn từ trên xuống mặt bàn, cách khoảng 50–80 cm, đủ sáng.</div></li>
      <li><div>Vào <b>Quay đơn</b>, bấm <b>Bật camera</b>.</div></li>
      <li><div>Đưa <b>tem vận đơn</b> vào khung 1–2 giây. Nghe tiếng bíp là bắt đầu quay.</div></li>
      <li><div>Đóng gói như bình thường. Đưa tem của <b>đơn tiếp theo</b> thì đơn trước tự lưu. Đơn cuối bấm <b>Kết thúc đơn</b>.</div></li>
      <li><div>Video tự tải lên Google Drive. Tìm lại ở <b>Đơn hàng</b> bằng cách gõ hoặc quét mã.</div></li>
    </ol>`) +
    card('Mẹo', `<ul class="small muted" style="margin:0;padding-left:18px;display:grid;gap:6px">
      <li>Điện thoại nên cắm sạc và đặt trên giá đỡ. Ứng dụng giữ màn hình luôn sáng khi đang bật camera.</li>
      <li>Trên máy tính, để cửa sổ ứng dụng luôn mở (có thể để phía sau cửa sổ khác) trong giờ làm việc.</li>
      <li>Mất mạng vẫn quay bình thường. Video nằm tạm trên máy và tự tải lên khi có mạng lại.</li>
      <li>Đơn có khiếu nại: mở đơn → <b>Gắn cờ khiếu nại</b> → <b>Chia sẻ</b> link video cho sàn.</li>
      <li>Xuất danh sách đơn ra Excel ở trang <b>Đơn hàng</b> → <b>Xuất Excel</b>.</li></ul>`) +
    card('Kiểm tra hệ thống', `<div id="diag" class="list"></div><button class="btn mt" id="runDiag">${icon('refresh')}Kiểm tra lại</button>`) +
    card('Quyền riêng tư & dữ liệu', `<p class="small muted">${session.get()?.cloud ? 'Video và ảnh được lưu trong <b>kho Google Drive của nhà cung cấp</b>, danh sách đơn lưu trên máy chủ của nhà cung cấp.' : 'Video được lưu trong <b>Google Drive của cửa hàng</b>.'} Link video ở chế độ "ai có link đều xem được" để nhân viên và sàn xem được khi cần. Chỉ người có tài khoản của cửa hàng mới xem được danh sách đơn.</p>
      <div class="row ${isStaff() ? 'hide' : ''}"><button class="btn danger" id="wipe">${icon('trash')}Xóa dữ liệu ứng dụng trên thiết bị này</button></div>`) +
    `<p class="center xs faint">${esc(APP.name)} · phiên bản ${APP.version}</p>`;
  pushCard($('#nhacBox', el));
  const runDiag = async () => {
    const out = $('#diag', el);
    const rows = [];
    const row = (ok, label, detail) => `<div class="list-item"><div class="ico-box" style="color:${ok ? 'var(--ok)' : ok === null ? 'var(--warn)' : 'var(--bad)'}">${icon(ok ? 'check' : 'alert')}</div><div class="grow"><b>${label}</b><div class="small muted">${detail}</div></div></div>`;
    out.innerHTML = '<span class="spin"></span>';
    rows.push(row(navigator.onLine, 'Mạng', navigator.onLine ? 'Đang có mạng' : 'Mất mạng'));
    try { const t = Date.now(); await call('login', {}, {timeout: 30000}); rows.push(row(true, 'Google Drive của cửa hàng', `Kết nối tốt (${((Date.now() - t) / 1000).toFixed(1)} giây)`)); }
    catch (e) { rows.push(row(false, 'Google Drive của cửa hàng', esc(e.message))); }
    rows.push(row(!!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream), 'Ghi hình', window.MediaRecorder ? 'Trình duyệt hỗ trợ ghi hình' : 'Trình duyệt không hỗ trợ ghi hình. Hãy cập nhật trình duyệt.'));
    rows.push(row(!!navigator.mediaDevices?.getUserMedia, 'Camera', navigator.mediaDevices ? 'Trình duyệt hỗ trợ camera' : 'Không hỗ trợ camera'));
    rows.push(row(!!awakeMode(), 'Giữ màn hình sáng', awakeMode() ? 'Đang bật, màn hình không tự tắt khi mở app' : 'Máy này không cho giữ màn hình sáng. Vào Cài đặt của điện thoại → Màn hình → Tự động khóa → chọn Không bao giờ.'));
    try {
      const est = await navigator.storage?.estimate?.();
      if (est) rows.push(row(est.quota - est.usage > 500 * 1048576 ? true : null, 'Bộ nhớ tạm trên máy', `Trống khoảng ${fmtBytes(est.quota - est.usage)} cho video chờ tải lên`));
    } catch { /* bỏ qua */ }
    rows.push(row(uploader.count ? null : true, 'Video chờ tải lên', uploader.count ? `${uploader.count} video${uploader.error ? ' · ' + esc(uploader.error) : ''}` : 'Không có'));
    out.innerHTML = rows.join('');
  };
  $('#askBot', el)?.addEventListener('click', openChat);
  $('#runDiag', el).onclick = runDiag;
  runDiag();
  $('#wipe', el).onclick = async () => {
    const n = uploader.count;
    if (!await confirmBox(`Xóa cài đặt và đăng xuất trên thiết bị này?${n ? ` <b>${n} video chưa tải lên sẽ bị mất.</b>` : ''} Video đã lưu trên Google Drive không bị ảnh hưởng.`, {danger: true, ok: 'Xóa dữ liệu'})) return;
    await rig.stopAll();
    for (const it of uploader.items) await uploader.remove(it.id);
    Object.keys(localStorage).filter(k => k.startsWith('qd_')).forEach(k => localStorage.removeItem(k));
    location.reload();
  };
}
