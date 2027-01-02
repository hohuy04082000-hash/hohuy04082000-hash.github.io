// Bảng quản trị của nhà cung cấp: quản lý cửa hàng, gói, tính năng, cấu hình từ xa
import {SKINS, adminSkin, setAdminSkin, applySkin} from './skin.js';
import {$, $$, esc, fmtNum, fmtDate, fmtDateTime, relDay, copyText, debounce} from './util.js';
import {icon, toast, dialog, confirmBox, promptBox, setBusy} from './ui.js';
import {call, sha256, passKey} from './api.js';
import {APP} from './store.js';
import {VO_HAN, voHan} from './license.js';
import {watchUpdates} from './update.js';

const root = document.getElementById('app');
const LOGO = `<img class="brand-logo" src="img/icon-192.png" alt="">`;
const AK = 'qd_admin';
const adm = {
  get() { try { return JSON.parse(localStorage.getItem(AK) || '{}'); } catch { return {}; } },
  set(v) { localStorage.setItem(AK, JSON.stringify(v)); },
  patch(p) { this.set({...this.get(), ...p}); },
};
const adminKey = pw => sha256('quaydon-admin:v1:' + pw);

let defaultUrl = '';
let FEATURES = {};
// hạn mức tháng (chỉ áp dụng cửa hàng trên kho của nhà cung cấp). Mặc định giống máy chủ đám mây.
const QUOTA_FEATURES = {
  maxOrders: {label: 'Số đơn tối đa / tháng (kho nhà cung cấp)', type: 'number'},
  maxGB: {label: 'Dung lượng tối đa / tháng, GB (kho nhà cung cấp)', type: 'number'},
};
const PLAN_LIMITS = {trial: {maxOrders: 2000, maxGB: 20}, basic: {maxOrders: 5000, maxGB: 50}, pro: {maxOrders: 30000, maxGB: 300}, unlimited: {maxOrders: 50000, maxGB: 500}};
const withQuota = f => ({...(f || {}), ...QUOTA_FEATURES});
let CFG = null; // cấu hình chung đang tải
let MEM = null; // bảng giá bộ nhớ (chỉ máy chủ đám mây có); null = máy chủ chưa hỗ trợ
const gbTxt = gb => Number(gb).toLocaleString('vi-VN') + ' GB';
const gbNum = b => { const v = (b || 0) / 1e9; return v.toLocaleString('vi-VN', {maximumFractionDigits: v < 10 ? 2 : 1}) + ' GB'; };
const memAll = () => MEM?.mode === 'all';
let SRV_VER = 0;
const NEED_SRV = 14; // phiên bản mã máy chủ mà bản ứng dụng này cần
// Mã máy chủ KHÔNG để công khai trên web: web chỉ có bản mã hóa (Server.gs.enc), máy chủ đã cài đưa khóa giải mã cho quản trị.
// Lần đầu (máy chủ chưa có khóa): lấy mã trong kho GitHub riêng tư, chỉ tài khoản GitHub của nhà cung cấp mở được.
const GH_CODE = 'https://github.com/hohuy04082000-hash/video-dong-hang/blob/claude/festive-faraday-k41b22/vendor-server/Server.gs';
async function serverCode() {
  const {codeKey} = await api('codeKey');
  if (!codeKey) throw new Error('no key');
  const enc = await (await fetch('Server.gs.enc', {cache: 'no-store'})).json();
  const b64 = v => Uint8Array.from(atob(v), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', b64(codeKey), 'AES-GCM', false, ['decrypt']);
  const out = await crypto.subtle.decrypt({name: 'AES-GCM', iv: b64(enc.iv)}, key, b64(enc.data));
  return new TextDecoder().decode(out);
}
function githubGuide() {
  dialog({title: 'Lấy mã máy chủ', body: `<ol class="steps small">
    <li><div>Mở <a href="${GH_CODE}" target="_blank" rel="noopener"><b>mã máy chủ trên GitHub</b></a> (kho riêng tư, đăng nhập GitHub của bạn mới xem được).</div></li>
    <li><div>Bấm nút <b>Copy raw file</b> (biểu tượng 2 ô vuông ở đầu khung mã). Trên điện thoại: bấm <b>…</b> → <b>Copy</b>, hoặc mở bằng máy tính cho dễ.</div></li>
    <li><div>Dán vào Mã.gs, Lưu, rồi <b>Triển khai → Quản lý các tùy chọn triển khai → ✏️ → Phiên bản mới → Triển khai</b>.</div></li></ol>
    <p class="small muted">Từ bản 6 trở đi, nút <b>Sao chép mã máy chủ</b> tự lấy mã mới nhất, không cần GitHub nữa.</p>`, actions: [{label: 'Đóng'}]});
}
async function copyServerCode(btn) {
  setBusy(btn, true);
  try { await copyText(await serverCode()); toast('Đã sao chép mã máy chủ mới nhất'); }
  catch { githubGuide(); }
  finally { setBusy(btn, false); }
}

// Máy chủ đám mây (khách tự đăng ký, video lưu kho Drive của nhà cung cấp): bật khi config.json có cloudServer
let CLOUD = '';
const CLOUD_IDS = new Set();
const SHOP_ACTIONS = {shopGet: 1, shopUpdate: 1, shopExtend: 1, shopDelete: 1, deviceRemove: 1, shopOwnerPassword: 1, shopBranches: 1, shopBranchSave: 1, shopBranchDelete: 1};
const cloudApi = (action, body = {}) => api(action, body, {url: CLOUD});
const sumKeys = ['total', 'trial', 'active', 'expired', 'locked', 'pending', 'online24h', 'devices', 'ordersMonth', 'newThisMonth', 'outdatedScript'];
/** Con số tổng quan của các cửa hàng loại cũ còn lại */
function countShops(l) {
  const now = Date.now(), m0 = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime(), n = f => l.filter(f).length, sum = k => l.reduce((a, s) => a + (s[k] || 0), 0);
  return {total: l.length, ...Object.fromEntries(['trial', 'active', 'expired', 'locked', 'pending'].map(k => [k, n(s => s.effStatus === k)])), online24h: n(s => now - s.seen < 864e5), devices: sum('devices'), ordersMonth: sum('month'),
    newThisMonth: n(s => s.created >= m0), outdatedScript: 0, expiring: l.filter(s => !['expired', 'locked'].includes(s.effStatus) && s.daysLeft != null && s.daysLeft <= 7), newest: l};
}
async function api(action, body = {}, opt = {}) {
  const a = adm.get();
  if (CLOUD && !opt.url) {
    if (SHOP_ACTIONS[action] && CLOUD_IDS.has(body.shopId)) return api(action, body, {...opt, url: CLOUD});
    if (action === 'shops' || action === 'overview') {
      const [g0, c] = await Promise.all([api('shops', body, {...opt, url: a.url}), api(action, body, {...opt, url: CLOUD}).catch(e => ({cloudError: e.message}))]);
      // cửa hàng loại cũ: báo cho máy chủ mới biết gói và hạn dùng để lúc chuyển giữ nguyên; đã chuyển rồi thì ẩn dòng cũ
      const mv = c.cloudError ? {} : (await api('oldReg', {shops: g0.shops}, {...opt, url: CLOUD}).catch(() => ({}))).moved || {};
      const left = g0.shops.filter(x => !mv[x.id]), g = action === 'shops' ? {...g0, shops: left} : countShops(left);
      if (c.cloudError) return {...g, cloudError: c.cloudError};
      if (action === 'shops') {
        c.shops.forEach(x => CLOUD_IDS.add(x.id));
        return {...g, shops: [...g.shops, ...c.shops].sort((x, y) => (y.seen || 0) - (x.seen || 0))};
      }
      (c.newest || []).forEach(x => CLOUD_IDS.add(x.id)); (c.expiring || []).forEach(x => CLOUD_IDS.add(x.id));
      const o = {...g, stores: c.stores || []};
      sumKeys.forEach(k => { o[k] = (g[k] || 0) + (c[k] || 0); });
      o.expiring = [...(g.expiring || []), ...(c.expiring || [])].sort((x, y) => (x.endsAt || x.expires) - (y.endsAt || y.expires)).slice(0, 10);
      Object.assign(o, {memMode: c.memMode || '', paid: c.paid || 0, nearFull: c.nearFull || 0});
      o.newest = [...(g.newest || []), ...(c.newest || [])].sort((x, y) => y.created - x.created).slice(0, 8);
      return o;
    }
    if (action === 'logs') {
      const [g, c] = await Promise.all([api(action, body, {...opt, url: a.url}), api(action, body, {...opt, url: CLOUD}).catch(() => ({logs: []}))]);
      return {...g, logs: [...g.logs, ...c.logs.map(l => ({...l, action: '☁ ' + l.action}))].sort((x, y) => y.time - x.time).slice(0, body.limit || 300)};
    }
  }
  try {
    const out = await call(action, body, {url: opt.url || a.url, key: opt.key ?? a.key, timeout: 60000});
    if (CLOUD && !opt.url && (action === 'configSet' || action === 'oauthSet')) syncCloud(action === 'oauthSet' ? body : null);
    return out;
  } catch (e) {
    // chỉ đăng xuất khi chính mật khẩu quản trị bị từ chối, không phải lỗi mật khẩu của cửa hàng đang sửa
    if (e.auth && /quản trị|quá nhiều lần|đăng nhập lại|máy chủ chưa/.test(e.message) && a.key && !opt.key) { adm.patch({key: ''}); toast(e.message, 'bad', 5000); boot(); }
    throw e;
  }
}

/** Đẩy cấu hình chung + mã OAuth từ máy chủ quản lý sang máy chủ đám mây */
async function syncCloud(oauthBody) {
  if (!CLOUD) return;
  try {
    const {config} = await api('configGet');
    let oauth = null;
    if (oauthBody?.clientId && oauthBody?.clientSecret) oauth = {clientId: oauthBody.clientId, clientSecret: oauthBody.clientSecret};
    else { try { oauth = await api('oauthExport'); } catch { /* máy chủ cũ chưa có */ } }
    await cloudApi('configSync', {config, ...(oauth?.clientSecret ? {oauth} : {})});
  } catch { /* máy chủ đám mây chưa sẵn sàng */ }
}

// ---------------------------------------------------------------- nhãn
const STATUS = {
  trial: ['Dùng thử', 'warn'], active: ['Đang dùng', 'ok'], expired: ['Hết hạn', 'bad'],
  locked: ['Bị khóa', 'bad'], pending: ['Chờ duyệt', 'blue'],
};
const pill = st => { const [t, k] = STATUS[st] || [st, '']; return `<span class="pill ${k}">${t}</span>`; };
const money = n => (+n || 0).toLocaleString('vi-VN') + ' đ';
/** Thanh "đã dùng / hạn mức" */
const usageBar = (label, used, max, f) => {
  const pct = max > 0 ? Math.min(100, used / max * 100) : 0;
  return `<div class="small" style="margin:4px 0">${label}: <b>${f(used)}</b>${max > 0 ? ` / ${f(max)}` : ' · không giới hạn'}</div>${max > 0 ? `<div class="progress"><i style="width:${pct}%;${pct >= 100 ? 'background:var(--bad)' : pct >= 80 ? 'background:#f59e0b' : ''}"></i></div>` : ''}`;
};
const daysTxt = d => d == null ? 'Không thời hạn' : d < 0 ? `Quá hạn ${-d} ngày` : d === 0 ? 'Hết hạn hôm nay' : `Còn ${d} ngày`;
const seenTxt = ms => !ms ? 'Chưa từng' : Date.now() - ms < 15 * 60000 ? 'Vừa xong' : Date.now() - ms < 864e5 ? `${Math.round((Date.now() - ms) / 36e5) || 1} giờ trước` : relDay(ms);
const dateInput = ms => { if (!ms) return ''; const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const card = (title, body, extra = '') => `<div class="card mb"><div class="card-head"><h3 class="grow">${title}</h3>${extra}</div><div class="card-body">${body}</div></div>`;

// Các cài đặt của ứng dụng cửa hàng mà nhà cung cấp có thể ép từ xa
const SETTING_KEYS = {
  quality: {label: 'Độ phân giải video', opts: [['360', '360p'], ['480', '480p'], ['720', '720p'], ['1080', '1080p']]},
  fps: {label: 'Khung hình / giây', opts: [[10, '10'], [12, '12'], [15, '15'], [20, '20'], [24, '24'], [30, '30']], num: true},
  bitrate: {label: 'Mức nén video (kbps)', opts: [[400, '400 · siêu nhẹ'], [650, '650 · nhẹ'], [1000, '1000 · cân bằng'], [1600, '1600 · nét'], [3000, '3000 · rất nét']], num: true},
  maxMin: {label: 'Tự kết thúc đơn sau (phút)', opts: [[5, '5'], [10, '10'], [15, '15'], [20, '20'], [30, '30'], [60, '60']], num: true},
  overlay: {label: 'In mã đơn, người đóng, giờ lên video', bool: true},
  overlayShop: {label: 'In tên cửa hàng lên video', bool: true},
  audio: {label: 'Ghi âm thanh', bool: true},
  beep: {label: 'Âm bắt đầu / kết thúc ghi', bool: true},
  dupSound: {label: 'Báo động đơn trùng', bool: true},
  alertSound: {label: 'Âm cảnh báo (lỗi, quá giờ…)', bool: true},
  voice: {label: 'Giọng đọc cảnh báo', bool: true},
  soundVol: {label: 'Âm lượng', opts: [['low', 'Nhỏ'], ['mid', 'Vừa'], ['high', 'Lớn']]},
  vibrate: {label: 'Rung khi nhận mã', bool: true},
  ignoreProduct: {label: 'Bỏ qua mã vạch sản phẩm', bool: true},
  keyboardScanner: {label: 'Nhận máy quét cầm tay', bool: true},
  confirmHits: {label: 'Số lần đọc mã liên tiếp', opts: [[1, '1'], [2, '2'], [3, '3']], num: true},
  minLen: {label: 'Độ dài mã tối thiểu', opts: [[4, '4'], [6, '6'], [8, '8'], [10, '10']], num: true},
  scanNear: {label: 'Khoảng cách đọc mã bằng camera', opts: [[.16, 'Gần'], [.1, 'Vừa'], [0, 'Xa']], num: true},
  recentMin: {label: 'Hỏi trước khi quay lại tem đơn vừa đóng (phút)', opts: [[0, 'Tắt'], [2, '2'], [5, '5'], [10, '10'], [30, '30'], [60, '60']], num: true},
  aliasSec: {label: 'Gộp mã cùng tem (giây đầu)', opts: [[3, '3'], [6, '6'], [10, '10']], num: true},
  dupWarn: {label: 'Chặn đơn trùng (báo động, không quay / chụp)', bool: true},
};

/** Bộ chỉnh "cấu hình ép buộc": mỗi dòng chọn Không ép / giá trị */
function configEditor(cfg = {}) {
  return `<div class="cfg-ed">${Object.entries(SETTING_KEYS).map(([k, d]) => {
    const has = k in cfg;
    const opts = d.bool ? [['true', 'Bật'], ['false', 'Tắt']] : d.opts;
    return `<div class="cfg-row"><span class="grow small">${d.label}</span>
      <select class="input sm" data-cfg="${k}"><option value="">Thiết bị tự chọn</option>${opts.map(([v, t]) => `<option value="${v}" ${has && String(cfg[k]) === String(v) ? 'selected' : ''}>${d.bool ? '' : 'Ép: '}${t}</option>`).join('')}</select></div>`;
  }).join('')}</div>`;
}
function readConfigEditor(el) {
  const out = {};
  $$('[data-cfg]', el).forEach(s => {
    if (s.value === '') return;
    const d = SETTING_KEYS[s.dataset.cfg];
    out[s.dataset.cfg] = d.bool ? s.value === 'true' : d.num ? Number(s.value) : s.value;
  });
  return out;
}

/** Bộ chỉnh tính năng. base = giá trị của gói; override = ghi đè riêng (null: theo gói) */
function featureEditor(values = {}, {base = null} = {}) {
  return `<div class="cfg-ed">${Object.entries(FEATURES).map(([k, f]) => {
    const v = values[k];
    if (f.type === 'bool') {
      const bv = base ? (base[k] ? 'Bật' : 'Tắt') : '';
      return `<div class="cfg-row"><span class="grow small">${esc(f.label)}</span><select class="input sm" data-feat="${k}">
        ${base ? `<option value="" ${v == null ? 'selected' : ''}>Theo gói (${bv})</option>` : ''}
        <option value="true" ${v === true ? 'selected' : ''}>Bật</option><option value="false" ${v === false ? 'selected' : ''}>Tắt</option></select></div>`;
    }
    return `<div class="cfg-row"><span class="grow small">${esc(f.label)}</span>${soVoHan(k, v, base ? `Theo gói (${base[k] == null ? '—' : voHan(base[k], k in QUOTA_FEATURES) ? '∞' : base[k]})` : '')}</div>`;
  }).join('')}</div>`;
}
/** Ô số có nút ∞ bên cạnh. Bấm ∞ = không giới hạn, bấm lần nữa thì trở lại số cũ */
function soVoHan(k, v, goiY) {
  const on = v != null && voHan(v, k in QUOTA_FEATURES);
  return `<input class="input sm" style="width:130px" type="number" min="1" data-feat="${k}" data-goiy="${esc(goiY)}" ${on ? 'data-vh="1" disabled value="" placeholder="Vô hạn"' : `value="${v ?? ''}" placeholder="${esc(goiY)}"`}>
    <button type="button" class="btn sm icon vh ${on ? 'pri' : ''}" data-vohan="${k}" aria-pressed="${on}" title="Không giới hạn" aria-label="Không giới hạn">∞</button>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-vohan]');
  if (!b) return;
  const i = b.previousElementSibling, on = !i.dataset.vh;
  if (on) { i.dataset.cu = i.value; i.dataset.vh = '1'; i.value = ''; } else { delete i.dataset.vh; i.value = i.dataset.cu || ''; }
  i.disabled = on; i.placeholder = on ? 'Vô hạn' : i.dataset.goiy;
  b.classList.toggle('pri', on); b.setAttribute('aria-pressed', on);
  if (!on) i.focus();
});
function readFeatureEditor(el) {
  const out = {};
  $$('[data-feat]', el).forEach(i => {
    // số đơn, dung lượng: máy chủ hiểu 0 là không giới hạn; camera, thiết bị: 999 (máy chủ cũ hiểu 0 là không cho máy nào)
    if (i.dataset.vh) { out[i.dataset.feat] = i.dataset.feat in QUOTA_FEATURES ? 0 : VO_HAN; return; }
    if (i.value === '') return;
    out[i.dataset.feat] = FEATURES[i.dataset.feat].type === 'bool' ? i.value === 'true' : Number(i.value);
  });
  return out;
}

// ================================================================ đăng nhập / cài đặt máy chủ
function authScreen(msg, {edit = false} = {}) {
  const a = adm.get();
  root.innerHTML = `<div class="auth">
    <section class="auth-hero">
      <div class="brand" style="padding:0">${LOGO}<div><div class="brand-name">Quay & Quản lý đơn</div><div class="brand-sub" style="color:#bfdbfe">Bảng quản trị nhà cung cấp</div></div></div>
      <h1>Quản lý mọi cửa hàng dùng ứng dụng của bạn.</h1>
      <p>Kích hoạt, khóa tài khoản, đặt giá bộ nhớ. Đổi cấu hình và gửi thông báo tới ứng dụng của khách từ xa.</p>
      <ul class="feat">
        <li>${icon('store')}<div><b>Danh sách cửa hàng</b><br><span style="opacity:.85">Tự ghi nhận khi khách cài đặt, xem thiết bị và số đơn</span></div></li>
        <li>${icon('shield')}<div><b>Bộ nhớ & giá</b><br><span style="opacity:.85">Giá từng mức, số GB miễn phí, mức dùng của từng cửa hàng</span></div></li>
        <li>${icon('sliders')}<div><b>Cấu hình từ xa</b><br><span style="opacity:.85">Ép cài đặt, thông báo, bắt buộc cập nhật phiên bản</span></div></li>
      </ul>
    </section>
    <section class="auth-form"><div class="auth-box" id="box"></div></section></div>`;
  const box = $('#box');
  // đã biết máy chủ (đã lưu hoặc có trong config.json): vào thẳng bước mật khẩu
  const known = a.url || defaultUrl;
  if (known && !edit) {
    box.innerHTML = `<div class="center"><span class="spin"></span></div>`;
    call('adminInfo', {}, {url: known, key: ''})
      .then(info => { adm.patch({url: known}); passwordStep(box, known, info.initialized, msg); })
      .catch(ex => authScreen(ex.message, {edit: true}));
    return;
  }
  box.innerHTML = `
    ${msg ? `<div class="alert warn mb">${icon('alert')}<div>${esc(msg)}</div></div>` : ''}
    <h1>Máy chủ quản lý</h1>
    <p class="muted mt-s">Máy chủ quản lý là một Google Apps Script chạy trong tài khoản Google <b>của bạn</b> (nhà cung cấp), lưu danh sách cửa hàng trong Google Sheet.</p>
    <form class="form mt" id="f">
      <div class="field"><label>URL máy chủ quản lý</label><input class="input" id="url" value="${esc(a.url || defaultUrl)}" placeholder="https://script.google.com/macros/s/…/exec" required autocomplete="off"></div>
      <button class="btn pri lg block" id="go">Tiếp tục</button>
    </form>
    <details class="mt"><summary class="small" style="cursor:pointer;font-weight:600">Chưa có máy chủ? Cách tạo (làm một lần, khoảng 3 phút)</summary>
      <ol class="steps mt small">
        <li><div>Mở <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">Google Apps Script</a> bằng tài khoản Google của bạn.</div></li>
        <li><div>Xóa hết nội dung có sẵn, dán mã máy chủ, bấm Lưu.<div class="mt-s"><button type="button" class="btn sm" id="copySrv">${icon('copy', 's')}Sao chép mã máy chủ</button></div></div></li>
        <li><div><b>Triển khai → Tùy chọn triển khai mới → Ứng dụng web</b>. Thực thi dưới dạng: <b>Tôi</b>. Quyền truy cập: <b>Bất kỳ ai</b>. Cấp quyền khi được hỏi.</div></li>
        <li><div>Dán <b>URL ứng dụng web</b> vào ô trên. Để ứng dụng của khách tự báo về máy chủ này, URL cũng phải được đặt trong tệp <code>config.json</code> của ứng dụng.</div></li>
      </ol></details>`;
  $('#copySrv').onclick = () => githubGuide();
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const url = $('#url').value.trim();
    const btn = $('#go');
    setBusy(btn, true);
    try {
      const info = await call('adminInfo', {}, {url, key: ''});
      adm.set({url});
      passwordStep(box, url, info.initialized);
    } catch (ex) { toast(ex.message, 'bad', 5000); } finally { setBusy(btn, false); }
  };
}

function passwordStep(box, url, initialized, msg = '') {
  box.innerHTML = `
    ${msg ? `<div class="alert warn mb">${icon('alert')}<div>${esc(msg)}</div></div>` : ''}
    <h1>${initialized ? 'Đăng nhập quản trị' : 'Tạo mật khẩu quản trị'}</h1>
    <p class="muted mt-s">${initialized ? 'Nhập mật khẩu quản trị của máy chủ.' : 'Máy chủ mới. Đặt mật khẩu quản trị (tối thiểu 8 ký tự). Chỉ bạn biết mật khẩu này.'}</p>
    <form class="form mt" id="f">
      <div class="field"><label>Mật khẩu</label><input class="input" type="password" id="p1" required minlength="${initialized ? 1 : 8}" autocomplete="${initialized ? 'current-password' : 'new-password'}" autofocus></div>
      ${initialized ? '' : '<div class="field"><label>Nhập lại</label><input class="input" type="password" id="p2" required autocomplete="new-password"></div>'}
      <input type="text" name="username" value="quan-tri" autocomplete="username" hidden>
      <button class="btn pri lg block" id="go">${initialized ? 'Đăng nhập' : 'Tạo và đăng nhập'}</button>
      <button type="button" class="btn ghost sm" data-back>${icon('settings', 's')}Đổi máy chủ quản lý</button>
    </form>
    <a class="btn block mt" href="./">${icon('store', 's')}Về trang đăng nhập cửa hàng</a>`;
  $('[data-back]', box).onclick = () => authScreen('', {edit: true});
  setTimeout(() => $('#p1')?.focus(), 50);
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const p1 = $('#p1').value;
    if (!initialized) {
      if (p1.length < 8) return toast('Mật khẩu tối thiểu 8 ký tự', 'bad');
      if (p1 !== $('#p2').value) return toast('Hai mật khẩu không giống nhau', 'bad');
    }
    const btn = $('#go');
    setBusy(btn, true);
    try {
      const key = await adminKey(p1);
      const d = await call(initialized ? 'adminLogin' : 'adminSetup', {key}, {url, key});
      adm.set({url, key, sheetUrl: d.sheetUrl});
      FEATURES = withQuota(d.features);
      SRV_VER = d.version || 0;
      shell(); syncAdmSkin();
    } catch (ex) { toast(ex.message, 'bad', 5000); } finally { setBusy(btn, false); }
  };
}

// ================================================================ khung
const ROUTES = {
  'tong-quan': {title: 'Tổng quan', icon: 'chart', render: pOverview},
  'bao-cao': {title: 'Báo cáo', icon: 'bell', render: pReport, cloud: true},
  'cua-hang': {title: 'Cửa hàng', icon: 'store', render: pShops},
  'goi': {title: 'Bộ nhớ & giá', icon: 'package', render: pGia},
  'cau-hinh': {title: 'Cấu hình chung', icon: 'sliders', render: pConfig},
  'thanh-toan': {title: 'Thanh toán', icon: 'qr', render: pPay, cloud: true},
  'kho': {title: 'Kho lưu trữ', icon: 'drive', render: pStores, cloud: true},
  'tro-ly': {title: 'Trợ lý & khách', icon: 'chat', render: pBot, cloud: true},
  'nhat-ky': {title: 'Nhật ký', icon: 'file', render: pLogs},
  'tai-khoan': {title: 'Tài khoản', icon: 'user', render: pAccount},
};

function shell() {
  const nav = Object.entries(ROUTES).filter(([, r]) => !r.cloud || CLOUD).map(([k, r]) => `<a href="#/${k}" data-r="${k}">${icon(r.icon)}<span>${r.title}</span></a>`).join('');
  const navM = Object.entries(ROUTES).filter(([k, r]) => k !== 'nhat-ky' && k !== 'bao-cao' && k !== 'tro-ly' && k !== 'kho' && k !== 'goi' && (!r.cloud || CLOUD)).map(([k, r]) => `<a href="#/${k}" data-r="${k}">${icon(r.icon)}<span>${r.title.replace('Cấu hình chung', 'Cấu hình')}</span></a>`).join('');
  root.innerHTML = `<div class="app">
    <aside class="side">
      <div class="brand">${LOGO}<div><div class="brand-name">Quản trị</div><div class="brand-sub">Nhà cung cấp · ${esc(APP.short)}</div></div></div>
      <nav class="menu">${nav}</nav>
      <div class="side-foot"><div class="shop-chip"><div class="avatar">${icon('shield', 's')}</div>
        <div class="grow"><div class="ellipsis" style="font-weight:650">Nhà cung cấp</div><div class="xs faint ellipsis">Máy chủ quản lý</div></div></div></div>
    </aside>
    <div class="main">
      <header class="top" id="top">${LOGO.replace('brand-logo', 'top-logo')}<h1 id="pageTitle"></h1><div class="grow"></div><div class="row nowrap" id="topRight"></div></header>
      <main class="content">${SRV_VER && SRV_VER < NEED_SRV ? `<div class="alert warn mb">${icon('alert')}<div class="grow small"><b>Máy chủ cần cập nhật mã mới</b> (đang bản ${SRV_VER}, cần bản ${NEED_SRV}) để <b>nhân viên chưa gán chi nhánh không xem được đơn của chi nhánh khác</b>, và đăng nhập được sau khi cửa hàng đổi tên.
        Bấm <b>Sao chép mã máy chủ</b> → mở dự án máy chủ trên <a href="https://script.google.com/home" target="_blank" rel="noopener">script.google.com</a> → xóa hết mã cũ, dán mã mới, bấm Lưu → <b>Triển khai → Quản lý các bản triển khai → ✏️ → Phiên bản: Phiên bản mới → Triển khai</b>. Link máy chủ giữ nguyên.
        <div class="mt-s"><button class="btn sm" id="copySrvTop">${icon('copy', 's')}Sao chép mã máy chủ</button></div></div></div>` : ''}<div id="page"></div></main>
    </div>
    <nav class="bottom-nav">${navM}</nav>
  </div>`;
  applySkin();
  window.addEventListener('scroll', () => $('#top')?.classList.toggle('scrolled', scrollY > 4), {passive: true});
  $('#copySrvTop')?.addEventListener('click', e => copyServerCode(e.currentTarget));
  route();
}

async function route() {
  if (!$('#page')) return;
  const key = (location.hash.match(/^#\/([\w-]+)/) || [])[1];
  if (!ROUTES[key] || (ROUTES[key].cloud && !CLOUD)) { location.replace('#/tong-quan'); return; }
  const r = ROUTES[key];
  $$('[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === key));
  $('#pageTitle').textContent = r.title;
  document.title = `${r.title} · Quản trị`;
  $('#topRight').innerHTML = '';
  const page = $('#page');
  page.innerHTML = '';
  scrollTo(0, 0);
  try { await r.render(page, $('#topRight')); }
  catch (e) { if (page.isConnected) page.innerHTML = `<div class="card empty">${icon('alert', 'xl')}<h3>Không tải được</h3><p>${esc(e.message)}</p></div>`; }
}
window.addEventListener('hashchange', route);

const refreshBtn = (top, fn) => {
  top.innerHTML = `<button class="btn icon" id="refresh" title="Làm mới">${icon('refresh')}</button>`;
  $('#refresh').onclick = e => fn(e.currentTarget);
};
const skeleton = n => `<div class="grid grid-4 mb">${'<div class="card kpi"><div class="skel" style="height:14px;width:60%"></div><div class="skel mt" style="height:30px;width:40%"></div></div>'.repeat(4)}</div>` + `<div class="card"><div class="card-body">${'<div class="skel mb" style="height:16px"></div>'.repeat(n || 6)}</div></div>`;

// ================================================================ tổng quan
async function pOverview(page, top) {
  refreshBtn(top, btn => load(btn));
  page.innerHTML = skeleton();
  async function load(btn) {
    setBusy(btn, true);
    try {
      const o = await api('overview');
      if (!page.isConnected) return;
      const kpi = (ic, label, val, sub, href) => `<a class="card kpi" ${href ? `href="${href}"` : ''} style="text-decoration:none;color:inherit"><div class="label small muted">${icon(ic, 's')}${label}</div><div class="val">${val}</div><div class="sub">${sub}</div></a>`;
      page.innerHTML = `
        ${o.cloudError ? `<div class="alert warn mb">${icon('alert')}<div class="grow small">Không kết nối được máy chủ đám mây: ${esc(o.cloudError)}</div></div>` : ''}
        ${CLOUD ? '<div id="repBox"></div>' : storeAlerts(o.stores)}
        <div class="row mb adm-quick">${[CLOUD && ['bao-cao', 'bell', 'Báo cáo hàng ngày'], ['goi', 'package', 'Bộ nhớ & giá'], CLOUD && ['thanh-toan', 'qr', 'Thanh toán'], CLOUD && ['kho', 'drive', 'Kho lưu trữ'], CLOUD && ['tro-ly', 'chat', 'Khách cần gọi'], ['nhat-ky', 'file', 'Nhật ký']].filter(Boolean).map(([h, i, t]) => `<a class="btn sm" href="#/${h}">${icon(i, 's')}${t}</a>`).join('')}</div>
        ${o.pending ? `<div class="alert mb">${icon('clock')}<div class="grow"><b>${o.pending} cửa hàng đang chờ duyệt.</b> <a href="#/cua-hang?st=pending">Xem và kích hoạt</a></div></div>` : ''}
        ${o.outdatedScript ? `<div class="alert warn mb">${icon('alert')}<div class="grow small">${o.outdatedScript} cửa hàng đang dùng mã Google cũ. Ứng dụng của họ sẽ hiện hướng dẫn cập nhật.</div></div>` : ''}
        <div class="grid grid-4 mb">
          ${kpi('store', 'Tổng cửa hàng', fmtNum(o.total), `+${o.newThisMonth} trong tháng này`, '#/cua-hang')}
          ${o.memMode === 'all' ? kpi('shield', 'Đang mua bộ nhớ', fmtNum(o.paid), `${o.nearFull} sắp đầy bộ nhớ`, '#/cua-hang') : kpi('shield', 'Đang dùng (trả phí)', fmtNum(o.active), `${o.trial} đang dùng thử`, '#/cua-hang?st=active')}
          ${kpi('alert', o.memMode === 'all' ? 'Bị khóa' : 'Hết hạn / bị khóa', fmtNum((o.expired || 0) + (o.locked || 0)), `${o.expiring.length} ${o.memMode === 'all' ? 'sắp hết hạn bộ nhớ' : 'sắp hết hạn'} trong 7 ngày`, `#/cua-hang?st=${o.memMode === 'all' ? 'locked' : 'expired'}`)}
          ${kpi('wifi', 'Hoạt động 24 giờ', fmtNum(o.online24h), `${fmtNum(o.devices)} thiết bị · ${fmtNum(o.ordersMonth)} đơn tháng này`)}
        </div>
        <div class="grid grid-11">
          ${card(o.memMode === 'all' ? 'Bộ nhớ đã mua sắp hết hạn' : 'Sắp hết hạn', o.expiring.length ? miniList(o.expiring, s => `<span class="pill ${s.daysLeft <= 2 ? 'bad' : 'warn'}">${daysTxt(s.daysLeft)}</span>`) : '<p class="small muted">Không có cửa hàng nào sắp hết hạn.</p>')}
          ${card('Mới đăng ký', o.newest.length ? miniList(o.newest, s => `${pill(s.effStatus)}<div class="xs faint mt-s">${relDay(s.created)}</div>`) : '<p class="small muted">Chưa có cửa hàng nào. Khi khách cài đặt ứng dụng, cửa hàng sẽ tự xuất hiện ở đây.</p>')}
        </div>`;
      $$('[data-shop]', page).forEach(el => el.onclick = () => openShop(el.dataset.shop, () => load()));
      repCard($('#repBox', page));
    } catch (e) { if (page.isConnected) page.innerHTML = `<div class="card empty">${icon('alert', 'xl')}<h3>Không tải được</h3><p>${esc(e.message)}</p></div>`; }
    finally { setBusy(btn, false); }
  }
  await load();
}
const miniList = (list, right) => `<div class="list">${list.map(s => `
  <div class="list-item" data-shop="${esc(s.id)}" style="cursor:pointer"><div class="avatar">${esc(initialsOf(s.name))}</div>
    <div class="grow" style="min-width:0"><b class="ellipsis" style="display:block">${esc(s.name || 'Chưa đặt tên')}</b><div class="xs faint ellipsis">${esc(s.email || s.id)}</div></div>
    <div style="text-align:right">${right(s)}</div></div>`).join('')}</div>`;
/** Số ngày lưu video đặt riêng cho cửa hàng (0 = chưa đặt) */
const keepOwnOf = s => +(s.keepOwn ?? s.config?.keepDays) || 0;
const initialsOf = n => String(n || '?').trim().split(/\s+/).slice(-2).map(w => w[0]).join('').toUpperCase();

// ================================================================ cửa hàng
async function pShops(page, top) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  let st = params.get('st') || '', q = '', shops = [];
  refreshBtn(top, btn => load(btn));
  const FILTERS = [['', 'Tất cả'], ['trial', 'Dùng thử'], ['active', 'Đang dùng'], ['expired', 'Hết hạn'], ['locked', 'Bị khóa'], ['pending', 'Chờ duyệt'], ...(CLOUD ? [['old', 'Loại cũ, chờ chuyển']] : [])];
  page.innerHTML = `
    <div class="toolbar"><div class="input-group search">${icon('search')}<input class="input" id="q" placeholder="Tìm tên, email, mã cửa hàng, ghi chú…" autocomplete="off"></div>
      <button class="btn pri" id="newShop">${icon('plus')}Tạo cửa hàng</button></div>
    <div class="tabs mb" id="ft">${FILTERS.map(([k, t]) => `<button data-st="${k}">${t} <span class="xs faint" data-n="${k}"></span></button>`).join('')}</div>
    <div id="res"></div>`;
  $('#res').innerHTML = `<div class="card"><div class="card-body">${'<div class="skel mb" style="height:18px"></div>'.repeat(8)}</div></div>`;
  $('#newShop').onclick = () => createShop(() => load());
  $('#q').oninput = debounce(e => { q = e.target.value.trim().toLowerCase(); draw(); }, 150);
  $$('#ft [data-st]').forEach(b => b.onclick = () => { st = b.dataset.st; draw(); });

  function draw() {
    $$('#ft [data-st]').forEach(b => b.classList.toggle('on', b.dataset.st === st));
    const stOk = (s, k) => !k || (k === 'old' ? s.kind !== 'cloud' : s.effStatus === k);
    FILTERS.forEach(([k]) => { const el = $(`[data-n="${k}"]`); if (!el) return; const n = shops.filter(s => stOk(s, k)).length; el.textContent = n; el.parentElement.classList.toggle('hide', memAll() && !n && k !== st && ['trial', 'expired'].includes(k)); });
    const list = shops.filter(s => stOk(s, st) &&
      (!q || [s.name, s.email, s.id, s.note, s.contact, s.phone, s.owner?.name].join(' ').toLowerCase().includes(q)));
    const res = $('#res');
    if (!res) return;
    if (!list.length) { res.innerHTML = `<div class="card empty">${icon('store', 'xl')}<h3>${shops.length ? 'Không có cửa hàng phù hợp' : 'Chưa có cửa hàng nào'}</h3><p>${shops.length ? 'Thử bỏ bộ lọc hoặc từ khóa.' : 'Bấm <b>Tạo cửa hàng</b> để cấp tài khoản cho khách.'}</p></div>`; return; }
    res.innerHTML = `<div class="card adm-table shop-table"><table class="table"><thead><tr>
      <th>Cửa hàng</th><th>${memAll() ? 'Bộ nhớ' : 'Gói'}</th><th>Trạng thái</th><th>Hạn dùng</th><th class="num">Thiết bị</th><th class="num">Đơn tháng</th><th>Hoạt động</th></tr></thead><tbody>
      ${list.map(s => `<tr data-shop="${esc(s.id)}">
        <td><div class="row nowrap" style="gap:10px"><div class="avatar">${esc(initialsOf(s.name))}</div><div style="min-width:0"><b>${esc(s.name || 'Chưa đặt tên')}</b> ${s.kind === 'cloud' || !CLOUD ? '' : '<span class="pill warn">Loại cũ</span>'}<div class="xs faint">${esc(s.email || (s.kind === 'cloud' ? [s.owner?.name, s.phone].filter(Boolean).join(' · ') : '') || s.id.slice(0, 8))}</div></div></div></td>
        <td>${esc(s.planName || s.plan)}${s.stored == null ? '' : `<div class="xs ${s.mem && !s.mem.unl && s.stored >= s.mem.gb * 8e8 ? '' : 'faint'}" ${s.mem && !s.mem.unl && s.stored >= s.mem.gb * 8e8 ? 'style="color:var(--bad)"' : ''}>đang lưu ${gbNum(s.stored)}</div>`}</td><td>${pill(s.effStatus)}</td>
        <td><div class="small">${(s.endsAt ?? s.expires) ? fmtDate(s.endsAt ?? s.expires) : '—'}</div><div class="xs ${s.daysLeft != null && s.daysLeft <= 7 ? '' : 'faint'}" style="${s.daysLeft != null && s.daysLeft <= 7 ? 'color:var(--bad)' : ''}">${daysTxt(s.daysLeft)}</div></td>
        <td class="num">${s.devices}</td><td class="num">${fmtNum(s.month)}</td><td class="small muted">${seenTxt(s.seen)}</td></tr>`).join('')}
      </tbody></table></div>`;
    $$('[data-shop]', res).forEach(tr => tr.onclick = () => openShop(tr.dataset.shop, () => load()));
  }
  async function load(btn) {
    setBusy(btn, true);
    try { const [d] = await Promise.all([api('shops'), ensureConfig().catch(() => null)]); shops = d.shops; draw(); if (d.cloudError) toast('Máy chủ đám mây: ' + d.cloudError, 'bad', 5000); }
    catch (e) { $('#res').innerHTML = `<div class="card empty">${icon('alert', 'xl')}<h3>Không tải được</h3><p>${esc(e.message)}</p></div>`; }
    finally { setBusy(btn, false); }
  }
  draw();
  await load();
}

async function ensureConfig() {
  if (!CFG) {
    const [d, c] = await Promise.all([api('configGet'), CLOUD ? cloudApi('configSync', {}).catch(() => null) : null]);
    CFG = d.config; FEATURES = withQuota(d.features || FEATURES); MEM = c?.config?.mem || null;
  }
  return CFG;
}

/** Ô bộ nhớ trong trang một cửa hàng (thay cho ô Bản quyền khi tính tiền theo bộ nhớ) */
function memShop(s, M) {
  const opts = [['free', `Miễn phí ${gbTxt(MEM.freeGB)}`], ...MEM.tiers.map(t => ['gb:' + t.gb, `${gbTxt(t.gb)} · ${money(t.price)}/tháng`])];
  const cur = s.plan === 'trial' && s.expires ? 'free' : s.plan; // đang dùng thử theo cách cũ: nay là mức miễn phí
  if (!opts.some(o => o[0] === cur)) opts.push([s.plan, /^gb:/.test(s.plan) ? `${gbTxt(s.plan.slice(3))} (không còn bán)` : `Gói cũ: ${CFG.plans[s.plan]?.name || s.plan}${s.expires ? '' : ' · không giới hạn'}`]);
  const st = s.status === 'trial' ? 'active' : s.status;
  return `<div class="form">
    ${usageBar('Đang lưu', s.stored || 0, M.unl ? 0 : M.gb * 1e9, gbNum)}
    <div class="grid grid-2">
      <div class="field"><label>Mức bộ nhớ</label><select class="input" id="plan">${opts.map(([k, t]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label>Trạng thái</label><select class="input" id="status">${[['active', 'Đang dùng'], ['locked', 'Khóa'], ['pending', 'Chờ duyệt']].map(([k, t]) => `<option value="${k}" ${k === st ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label>Hạn của bộ nhớ đã mua</label><div class="row nowrap"><input class="input" type="date" id="expires" value="${cur === 'free' ? '' : dateInput(s.expires)}"><button class="btn sm" id="noExp" title="Không thời hạn">∞</button></div>
      <div class="hint">Mức miễn phí không có hạn. Với mức đã mua, để trống = dùng mãi. Hết hạn thì về mức miễn phí, app vẫn quay bình thường.</div></div>
    <div class="row">${[30, 90, 180, 365].map(n => `<button class="btn sm" data-ext="${n}">${icon('plus', 's')}${n === 365 ? '1 năm' : n + ' ngày'}</button>`).join('')}</div>
    <div class="field"><label>Cấp riêng cho cửa hàng này (GB)</label><input class="input" type="number" min="0" step="1" inputmode="numeric" id="memOwn" value="${s.features?.memGB ?? ''}" placeholder="Để trống: theo mức ở trên">
      <div class="hint">Tặng thêm chỗ, không có hạn. Ghi <b>0</b> = không giới hạn bộ nhớ.</div></div>
    <div class="row"><button class="btn pri" id="saveMem">${icon('check')}Lưu bộ nhớ</button>
      ${s.status === 'locked' ? `<button class="btn" id="unlock">${icon('lock')}Mở khóa</button>` : `<button class="btn danger" id="lock">${icon('lock')}Khóa ngay</button>`}</div></div>`;
}
async function openShop(id, onChange) {
  const d = dialog({title: 'Cửa hàng', size: 'wide', body: `<div class="center" style="padding:40px"><span class="spin"></span></div>`});
  let data;
  try { await ensureConfig(); data = await api('shopGet', {shopId: id}); }
  catch (e) { d.body.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  const changed = () => onChange?.();

  function draw() {
    const s = data.shop, L = s.license, devs = data.devices;
    const plan = CFG.plans[s.plan] || {features: {}}, M = MEM && s.mem ? s.mem : null; // M: cửa hàng tính theo bộ nhớ
    d.el.querySelector('.dialog-head h2').innerHTML = `${esc(s.name || 'Chưa đặt tên')} ${pill(L.status)}`;
    d.body.innerHTML = `${CLOUD && s.kind !== 'cloud' ? `<div class="alert warn mb">${icon('info')}<div class="grow small"><b>Cửa hàng loại cũ.</b> Khi chủ cửa hàng mở app bản mới, đơn hàng, chi nhánh, nhân viên tự chuyển sang loại mới, tên và mật khẩu giữ nguyên. Video cũ được chép dần sang kho của bạn.
        <div class="mt-s"><button class="btn sm" id="okMove">Cho phép chuyển</button> <span class="muted">chỉ cần bấm nếu cửa hàng đã mở app mà chưa chuyển</span></div></div></div>` : ''}
    <div class="grid grid-2 adm-detail">
      <div>
        ${M ? card('Bộ nhớ', memShop(s, M)) : card('Bản quyền', `
          <div class="form">
            <div class="grid grid-2">
              <div class="field"><label>Gói</label><select class="input" id="plan">${Object.entries(CFG.plans).map(([k, p]) => `<option value="${esc(k)}" ${k === s.plan ? 'selected' : ''}>${esc(p.name)} · ${money(p.price)}</option>`).join('')}</select></div>
              <div class="field"><label>Trạng thái</label><select class="input" id="status">
                ${[['trial', 'Dùng thử'], ['active', 'Đang dùng'], ['locked', 'Khóa'], ['pending', 'Chờ duyệt']].map(([k, t]) => `<option value="${k}" ${k === s.status ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
            </div>
            <div class="field"><label>Hạn dùng</label><div class="row nowrap"><input class="input" type="date" id="expires" value="${dateInput(s.expires)}"><button class="btn sm" id="noExp" title="Không thời hạn">∞</button></div>
              <div class="hint">${daysTxt(L.daysLeft)}. Để trống = không thời hạn.</div></div>
            ${s.usage ? `<div class="field"><label>Đã dùng tháng này</label><div>${usageBar('Đơn', s.usage.n, L.features?.maxOrders, fmtNum)}${usageBar('Dung lượng', s.usage.bytes / 1e9, L.features?.maxGB, v => v.toFixed(v < 10 ? 1 : 0) + ' GB')}</div></div>` : ''}
            <div class="row">${[30, 90, 180, 365].map(n => `<button class="btn sm" data-ext="${n}">${icon('plus', 's')}${n === 365 ? '1 năm' : n + ' ngày'}</button>`).join('')}</div>
            <div class="hint">Gia hạn cộng thêm từ hạn hiện tại (hoặc từ hôm nay nếu đã hết hạn) và chuyển sang "Đang dùng".</div>
            <div class="row">
              <button class="btn pri" id="saveLic">${icon('check')}Lưu bản quyền</button>
              ${s.status === 'locked' ? `<button class="btn" id="unlock">${icon('lock')}Mở khóa</button>` : `<button class="btn danger" id="lock">${icon('lock')}Khóa ngay</button>`}
            </div>
          </div>`)}
        ${card('Số ngày lưu video', `<div class="field"><label>Lưu video và ảnh trong (ngày)</label>
            <div class="row nowrap"><input class="input" type="number" inputmode="numeric" id="keepDays" min="1" max="3650" value="${keepOwnOf(s) || ''}" placeholder="${s.kind === 'cloud' ? `Mặc định ${s.keepDefault || 90} ngày` : 'Giữ mãi'}"><button class="btn" id="saveKeep">${icon('check')}Lưu</button></div>
            <div class="hint">Để trống = ${s.kind === 'cloud' ? `theo mặc định chung (${s.keepDefault || 90} ngày)` : 'giữ mãi, không tự xóa'}. Quá hạn thì tự xóa; đơn <b>gắn cờ</b> luôn được giữ, đơn đánh dấu sao vẫn xóa. ${M ? 'Chủ cửa hàng tự chọn được từ 15 đến 90 ngày.' : 'Cửa hàng chỉ xem, không đổi được.'}</div></div>`)}
        ${M ? '' : card('Tính năng riêng cho cửa hàng này', `<p class="small muted">Để "Theo gói" thì dùng tính năng của gói <b>${esc(plan.name || s.plan)}</b>. Chọn giá trị khác để ghi đè riêng.</p>
          <div id="feat">${featureEditor(s.features, {base: {...(PLAN_LIMITS[s.plan] || {maxOrders: 0, maxGB: 0}), ...plan.features}})}</div>
          <button class="btn mt" id="saveFeat">${icon('check')}Lưu tính năng</button>`)}
        ${card('Cấu hình ép buộc riêng', `<p class="small muted">Áp dụng cho mọi thiết bị của cửa hàng này, ghi đè cấu hình chung. Nhân viên không đổi được.</p>
          <div id="cfg">${configEditor(s.config)}</div><button class="btn mt" id="saveCfg">${icon('check')}Lưu cấu hình</button>`)}
      </div>
      <div>
        ${card('Thông tin', `<dl class="kv">
          <dt>Mã cửa hàng</dt><dd class="mono small">${esc(s.id)}</dd>
          ${s.kind === 'cloud' ? `<dt>Lưu trữ</dt><dd>☁ Kho ${esc(s.drive || '—')}</dd>` : `<dt>Email Google Drive</dt><dd>${esc(s.email || '—')} ${driveBadge(s)}</dd>`}
          ${s.kind === 'hosted' || s.kind === 'cloud' ? `<dt>Quản lý</dt><dd>${esc(s.owner?.name || '—')}${s.owner?.phone ? ' · ' + esc(s.owner.phone) : ''}</dd><dt>Nhân viên</dt><dd>${fmtNum(s.staff || 0)} tài khoản</dd>` : ''}
          <dt>Đăng ký</dt><dd>${s.created ? fmtDateTime(s.created) : '—'}</dd>
          <dt>Hoạt động</dt><dd>${seenTxt(s.seen)}</dd>
          <dt>Phiên bản</dt><dd>Ứng dụng ${esc(s.appVer || '—')}${s.kind === 'cloud' ? ' · máy chủ đám mây' : s.kind === 'hosted' ? ' · máy chủ trung tâm' : ` · mã Google v${s.scriptVer || '?'}${s.scriptVer && s.scriptVer < CFG.latestScriptVersion ? ' <span class="pill warn">cũ</span>' : ''}`}</dd>
          <dt>Số đơn</dt><dd>${fmtNum(s.month)} tháng này · ${fmtNum(s.total)} tổng</dd>
        </dl>
        <div class="form mt">
          <div class="field"><label>Tên cửa hàng (tài khoản đăng nhập)</label><input class="input" id="name" value="${esc(s.name)}" maxlength="80"><div class="hint">Đổi tên thì quản lý và nhân viên đăng nhập bằng tên mới, mật khẩu giữ nguyên.</div></div>
          ${s.kind === 'hosted' || s.kind === 'cloud' ? `<div class="grid grid-2">
            <div class="field"><label>Người quản lý</label><input class="input" id="ownerName" value="${esc(s.owner?.name || '')}" maxlength="60" placeholder="Họ tên"></div>
            <div class="field"><label>SĐT quản lý</label><input class="input" id="ownerPhone" type="tel" value="${esc(s.owner?.phone || '')}" maxlength="30"></div></div>
            ${s.kind === 'cloud' ? '' : `<div class="field"><label>Email Google Drive lưu video</label><input class="input" id="email" type="email" value="${esc(s.email)}" placeholder="vd: cuahang@gmail.com" autocapitalize="off"><div class="hint">Đổi email thì Drive cũ bị ngắt, video mới lưu vào Drive của email mới sau khi chủ email kết nối. Video cũ vẫn nằm ở Drive cũ. Nhân viên, đơn hàng và cài đặt giữ nguyên.</div></div>`}` : ''}
          <div class="field"><label>Liên hệ khách (SĐT, Zalo…)</label><input class="input" id="contact" value="${esc(s.contact)}" maxlength="200"></div>
          <div class="field"><label>Ghi chú nội bộ</label><textarea class="input" id="note" maxlength="1000" placeholder="Chỉ bạn thấy. Ví dụ: đã chuyển khoản 12/2, mua 1 năm">${esc(s.note)}</textarea></div>
          <button class="btn" id="saveInfo">${icon('check')}Lưu thông tin</button>
        </div>`)}
        ${s.kind === 'hosted' || s.kind === 'cloud' ? card(s.kind === 'cloud' ? 'Tài khoản' : 'Tài khoản & Google Drive', `<div class="list">
          ${s.kind === 'cloud' ? '' : `<div class="list-item"><div class="ico-box">${icon('drive')}</div><div class="grow"><b>Google Drive</b><div class="small muted">${s.connected ? 'Đã kết nối: ' + esc(s.drive) : 'Chưa kết nối. Gửi link kết nối cho chủ email ' + esc(s.email || '(chưa có email)')}</div></div><button class="btn sm" id="connLink">${icon('link', 's')}Link kết nối</button></div>`}
          <div class="list-item"><div class="ico-box">${icon('lock')}</div><div class="grow"><b>Mật khẩu quản lý</b><div class="small muted">Đặt lại khi khách quên mật khẩu</div></div><button class="btn sm" id="ownerPw">Đặt lại</button></div>
        </div>`) : ''}
        ${s.kind === 'hosted' || s.kind === 'cloud' ? card(`Chi nhánh (${(s.branches || []).length})`, `
          <p class="small muted">Mỗi chi nhánh một tài khoản quản lý. Quản lý chi nhánh đăng nhập bằng tên cửa hàng <b>${esc(s.name)}</b> + mật khẩu chi nhánh, chỉ thấy nhân viên và đơn của chi nhánh mình.</p>
          ${s.branches ? `<div class="list">${s.branches.map((x, i) => `
            <div class="list-item"><div class="ico-box">${icon('branch')}</div>
              <div class="grow" style="min-width:0"><b>${esc(x.branch)}</b>${x.disabled ? ' <span class="pill bad">Đã khóa</span>' : ''}<div class="xs faint">${esc(x.name)}${x.phone ? ' · ' + esc(x.phone) : ''} · ${fmtNum(x.staff || 0)} nhân viên</div></div>
              <button class="btn sm" data-br="${i}">${icon('edit', 's')}Sửa</button></div>`).join('') || '<p class="small muted">Chưa có chi nhánh.</p>'}</div>
            <button class="btn mt" id="addBr">${icon('plus')}Thêm chi nhánh</button>`
            : `<p class="small muted">Máy chủ cần cập nhật lên bản ${NEED_SRV} để dùng chi nhánh.</p>`}`) : ''}
        ${card('Thông báo riêng cho cửa hàng', `<div class="field"><textarea class="input" id="message" maxlength="500" placeholder="Hiện trên đầu ứng dụng của cửa hàng này. Ví dụ: Bản quyền hết hạn ngày 30/12, vui lòng gia hạn.">${esc(s.message)}</textarea></div>
          <div class="row mt-s"><button class="btn" id="saveMsg">${icon('check')}Gửi thông báo</button>${s.message ? `<button class="btn ghost" id="clearMsg">Xóa thông báo</button>` : ''}</div>`)}
        ${card(`Thiết bị (${devs.length})`, devs.length ? `<div class="list">${devs.map(x => `
          <div class="list-item"><div class="ico-box">${icon(/iOS|Android/.test(x.platform) ? 'phone' : 'monitor')}</div>
            <div class="grow" style="min-width:0"><b class="ellipsis" style="display:block">${esc(x.name || 'Thiết bị')}</b><div class="xs faint">${esc(x.platform)} · dùng gần nhất ${seenTxt(x.last)}</div></div>
            <button class="btn sm ghost" data-rmdev="${esc(x.id)}" title="Gỡ thiết bị">${icon('trash', 's')}</button></div>`).join('')}</div>
          <p class="hint mt-s">Gỡ thiết bị cũ để giải phóng chỗ khi khách đổi máy. Thiết bị không hoạt động quá 30 ngày tự không được tính.</p>` : '<p class="small muted">Chưa có thiết bị.</p>')}
        <div class="row"><button class="btn danger" id="del">${icon('trash')}Xóa cửa hàng khỏi danh sách</button></div>
      </div></div>`;

    const b = d.body;
    const run = async (btn, fn, ok) => {
      setBusy(btn, true);
      try { data = await fn(); toast(ok); draw(); changed(); }
      catch (e) { toast(e.message, 'bad', 5000); setBusy(btn, false); }
    };
    const upd = (btn, patch, ok = 'Đã lưu') => run(btn, () => api('shopUpdate', {shopId: id, patch}), ok);
    $('#okMove', b)?.addEventListener('click', async e => {
      const btn = e.currentTarget; setBusy(btn, true);
      try { await cloudApi('oldReg', {shops: [s], allow: s.id}); toast('Đã cho phép. Bảo chủ cửa hàng mở lại app'); } catch (ex) { toast(ex.message, 'bad'); } finally { setBusy(btn, false); }
    });
    $('#noExp', b).onclick = () => { $('#expires', b).value = ''; };
    $('#saveMem', b)?.addEventListener('click', e => {
      const v = $('#expires', b).value, own = $('#memOwn', b).value.trim(), pl = $('#plan', b).value;
      if (own && !(+own >= 0 && +own <= 1e5)) return toast('Số GB cấp riêng không hợp lệ', 'bad');
      const {memGB, ...rest} = s.features || {};
      upd(e.currentTarget, {plan: pl, status: $('#status', b).value, expires: v && pl !== 'free' ? new Date(v + 'T23:59:59').getTime() : 0, features: own === '' ? rest : {...rest, memGB: +own}}, 'Đã lưu bộ nhớ');
    });
    $('#saveLic', b)?.addEventListener('click', e => {
      const v = $('#expires', b).value;
      upd(e.currentTarget, {plan: $('#plan', b).value, status: $('#status', b).value, expires: v ? new Date(v + 'T23:59:59').getTime() : 0}, 'Đã lưu bản quyền');
    });
    $$('[data-ext]', b).forEach(x => x.onclick = e => M && $('#plan', b).value === 'free' ? toast('Chọn mức bộ nhớ trước rồi mới cộng ngày', 'warn', 4000)
      : M && !s.expires && $('#plan', b).value === s.plan ? toast('Mức này đang dùng mãi, không cần cộng ngày', 'warn', 4000) : run(e.currentTarget, () => api('shopExtend', {shopId: id, days: +x.dataset.ext, plan: $('#plan', b).value}), `Đã gia hạn ${x.dataset.ext} ngày`));
    $('#lock', b)?.addEventListener('click', async e => {
      if (!await confirmBox(`Khóa <b>${esc(s.name)}</b>? Mọi thiết bị của cửa hàng sẽ không dùng được ứng dụng (trong tối đa 30 phút). Video trên Drive của họ không bị ảnh hưởng.`, {danger: true, ok: 'Khóa'})) return;
      upd(e.target.closest('button'), {status: 'locked'}, 'Đã khóa cửa hàng');
    });
    $('#unlock', b)?.addEventListener('click', e => upd(e.currentTarget, {status: 'active'}, 'Đã mở khóa'));
    $('#saveKeep', b).onclick = async e => {
      const btn = e.currentTarget, v = $('#keepDays', b).value.trim(), d = +v;
      if (v && !(Number.isInteger(d) && d >= 1 && d <= 3650)) return toast('Nhập số ngày từ 1 đến 3650, hoặc để trống', 'bad');
      const old = s.kind === 'cloud' ? s.keepDays : keepOwnOf(s), next = d || (s.kind === 'cloud' ? s.keepDefault : 0);
      if (next && (!old || next < old) && !await confirmBox(`Đổi thời gian lưu của <b>${esc(s.name)}</b> còn <b>${next} ngày</b>? Video và ảnh cũ hơn ${next} ngày sẽ <b>bị xóa</b>, trừ đơn gắn cờ.`, {danger: true, ok: 'Đổi'})) return;
      upd(btn, {keepDays: d || 0}, 'Đã lưu số ngày lưu video');
    };
    $('#saveFeat', b)?.addEventListener('click', e => upd(e.currentTarget, {features: {...readFeatureEditor($('#feat', b)), ...(s.features?.memGB != null ? {memGB: s.features.memGB} : {})}}, 'Đã lưu tính năng'));
    $('#saveCfg', b).onclick = e => upd(e.currentTarget, {config: {...readConfigEditor($('#cfg', b)), ...(s.config?.keepDays != null ? {keepDays: s.config.keepDays} : {}), ...(s.config?.skin ? {skin: s.config.skin} : {}), ...(s.config?.ban ? {ban: s.config.ban} : {})}}, 'Đã lưu cấu hình');
    $('#saveInfo', b).onclick = async e => {
      const btn = e.currentTarget;
      const em = s.kind === 'cloud' ? undefined : $('#email', b)?.value.trim();
      const emailChanged = em != null && em.toLowerCase() !== String(s.email || '').toLowerCase();
      if (emailChanged && s.connected && !await confirmBox(`Đổi email Google Drive của <b>${esc(s.name)}</b> sang <b>${esc(em || '(trống)')}</b>?<br>Drive cũ (${esc(s.drive)}) sẽ bị ngắt. Chủ email mới cần mở link kết nối. Video cũ vẫn ở Drive cũ; nhân viên, đơn hàng, cài đặt giữ nguyên.`, {ok: 'Đổi email'})) return;
      const patch = {name: $('#name', b).value.trim(), contact: $('#contact', b).value.trim(), note: $('#note', b).value,
        ...(s.kind === 'cloud' ? {ownerName: $('#ownerName', b).value.trim(), ownerPhone: $('#ownerPhone', b).value.trim()} : {}),
        ...(em != null ? {email: em, ownerName: $('#ownerName', b).value.trim(), ownerPhone: $('#ownerPhone', b).value.trim()} : {})};
      setBusy(btn, true);
      try {
        if (s.kind !== 'cloud' && patch.name.toLowerCase() !== s.name.toLowerCase()) { const f = await cloudApi('nameFree', {name: patch.name}); if (f.free === false) throw new Error('Đã có cửa hàng tên "' + patch.name + '". Hãy chọn tên khác.'); }
        const r = await api('shopUpdate', {shopId: id, patch});
        data = r; toast('Đã lưu thông tin'); draw(); changed();
        if (r.connect) showConnect(r.shop.name, r.shop.email, r.connect);
      } catch (ex) {
        toast(/not a function|Hành động/.test(ex.message) ? 'Máy chủ cần cập nhật mã mới (xem thông báo trên đầu trang)' : ex.message, 'bad', 6000);
        setBusy(btn, false);
      }
    };
    $('#connLink', b)?.addEventListener('click', async e => {
      const btn = e.currentTarget; setBusy(btn, true);
      try { const r = await api('shopConnect', {shopId: id}); showConnect(s.name, s.email, r.connect); } catch (ex) { toast(ex.message, 'bad'); } finally { setBusy(btn, false); }
    });
    $('#ownerPw', b)?.addEventListener('click', async () => {
      const pw = await promptBox('Mật khẩu quản lý mới cho ' + s.name, {label: 'Mật khẩu mới (tối thiểu 6 ký tự)', ok: 'Đặt lại'});
      if (pw == null) return;
      if (pw.length < 6) return toast('Mật khẩu tối thiểu 6 ký tự', 'bad');
      try { await api('shopOwnerPassword', {shopId: id, ...(k => ({ownerKey: k, newKey: k}))(await passKey(pw))}); toast('Đã đặt lại mật khẩu quản lý'); } catch (ex) { toast(ex.message, 'bad'); }
    });
    const editBr = x => {
      const bd = dialog({
        title: x ? `Sửa chi nhánh · ${esc(x.branch)}` : `Thêm chi nhánh · ${esc(s.name)}`,
        body: `<div class="form">
          <div class="field"><label>Tên chi nhánh</label><input class="input" id="bName" maxlength="60" value="${esc(x?.branch || '')}" placeholder="vd. Quận 1"></div>
          <div class="grid grid-2">
            <div class="field"><label>Người quản lý chi nhánh</label><input class="input" id="bMgr" maxlength="60" value="${esc(x?.name || '')}"></div>
            <div class="field"><label>Số điện thoại</label><input class="input" id="bPhone" type="tel" maxlength="30" value="${esc(x?.phone || '')}"></div></div>
          <div class="field"><label>${x ? 'Mật khẩu mới (để trống nếu giữ nguyên)' : 'Mật khẩu quản lý chi nhánh'}</label><input class="input" id="bPw" autocomplete="off" placeholder="Tối thiểu 6 ký tự"></div>
          ${x ? `<label class="switch"><div><div style="font-weight:600">Khóa tài khoản chi nhánh</div></div><input type="checkbox" id="bOff" ${x.disabled ? 'checked' : ''}></label>` : ''}</div>`,
        actions: [
          ...(x ? [{label: 'Xóa', kind: 'ghost danger', onClick: async () => {
            if (!await confirmBox(`Xóa chi nhánh <b>${esc(x.branch)}</b>? Nhân viên của chi nhánh chuyển về cửa hàng chính. Đơn cũ giữ nguyên.`, {danger: true, ok: 'Xóa'})) return false;
            try { await api('shopBranchDelete', {shopId: id, id: x.id}); data = await api('shopGet', {shopId: id}); draw(); toast('Đã xóa chi nhánh'); } catch (ex) { toast(ex.message, 'bad'); return false; }
          }}] : []),
          {label: 'Hủy'},
          {label: x ? 'Lưu' : 'Thêm', kind: 'pri', onClick: async () => {
            const q = k => $(k, bd.body);
            const pw = q('#bPw').value;
            if (!q('#bName').value.trim()) { toast('Nhập tên chi nhánh', 'bad'); return false; }
            if (!q('#bMgr').value.trim()) { toast('Nhập tên người quản lý', 'bad'); return false; }
            if ((!x || pw) && pw.length < 6) { toast('Mật khẩu tối thiểu 6 ký tự', 'bad'); return false; }
            try {
              await api('shopBranchSave', {shopId: id, id: x?.id || '', branch: q('#bName').value.trim(), name: q('#bMgr').value.trim(), phone: q('#bPhone').value.trim(),
                ...(pw ? {newKey: await passKey(pw)} : {}), ...(x ? {disabled: q('#bOff').checked} : {})});
              data = await api('shopGet', {shopId: id}); draw(); toast(x ? 'Đã lưu chi nhánh' : 'Đã thêm chi nhánh');
            } catch (ex) { toast(ex.message, 'bad', 6000); return false; }
          }}],
      });
    };
    $$('[data-br]', b).forEach(x => x.onclick = () => editBr(s.branches[+x.dataset.br]));
    $('#addBr', b)?.addEventListener('click', () => editBr(null));
    $('#saveMsg', b).onclick = e => upd(e.currentTarget, {message: $('#message', b).value.trim()}, 'Đã gửi thông báo');
    $('#clearMsg', b)?.addEventListener('click', e => upd(e.currentTarget, {message: ''}, 'Đã xóa thông báo'));
    $$('[data-rmdev]', b).forEach(x => x.onclick = async e => {
      if (!await confirmBox('Gỡ thiết bị này khỏi cửa hàng? Nếu thiết bị vẫn dùng, nó sẽ tự đăng ký lại khi còn chỗ.', {ok: 'Gỡ'})) return;
      run(e.target.closest('button') || x, async () => { await api('deviceRemove', {shopId: id, deviceId: x.dataset.rmdev}); return api('shopGet', {shopId: id}); }, 'Đã gỡ thiết bị');
    });
    $('#del', b).onclick = async () => {
      if (!await confirmBox(`${s.kind === 'cloud' ? `Xóa hẳn cửa hàng <b>${esc(s.name)}</b>? Mọi thiết bị bị đăng xuất, <b>toàn bộ video của cửa hàng trong kho sẽ bị xóa</b> trong vòng vài giờ.` : s.kind === 'hosted' ? `Xóa hẳn cửa hàng <b>${esc(s.name)}</b>? Mọi thiết bị của cửa hàng sẽ bị đăng xuất, dữ liệu đơn trên máy chủ bị xóa. Video vẫn còn trong Google Drive của cửa hàng.` : `Xóa <b>${esc(s.name)}</b> khỏi danh sách? Nếu cửa hàng vẫn dùng ứng dụng, họ sẽ tự đăng ký lại như cửa hàng mới (dùng thử). Muốn chặn hẳn, hãy dùng <b>Khóa</b>.`}`, {danger: true, ok: 'Xóa'})) return;
      try { await api('shopDelete', {shopId: id}); toast('Đã xóa cửa hàng'); d.close(); changed(); } catch (e) { toast(e.message, 'bad'); }
    };
  }
  draw();
}

// ================================================================ tạo cửa hàng, kết nối Drive
const driveBadge = s => s.kind !== 'hosted' ? '' : s.connected ? `<span class="pill ok">Drive ✓</span>` : `<span class="pill warn">Chưa nối Drive</span>`;
const appBase = () => location.origin + location.pathname.replace(/[^/]*$/, '');
const connectUrl = c => appBase() + 'ket-noi.html?c=' + c;

function createShop(onDone) {
  const plans = memAll() ? [['free', {name: 'Miễn phí ' + gbTxt(MEM.freeGB)}], ...MEM.tiers.map(t => ['gb:' + t.gb, {name: gbTxt(t.gb)}])] : CFG?.plans ? Object.entries(CFG.plans) : [];
  const d = dialog({
    title: 'Tạo cửa hàng mới',
    body: `<form class="form" id="cs" autocomplete="off">
      <div class="field"><label>Tên cửa hàng</label><input class="input" name="name" required minlength="2" maxlength="80" placeholder="vd: Shop Mẹ Bắp"><div class="hint">Đây là <b>tài khoản đăng nhập</b> của cửa hàng. Không trùng với cửa hàng khác.</div></div>
      <div class="grid grid-2">
        <div class="field"><label>Mật khẩu quản lý</label><input class="input" name="pw" type="text" required minlength="6" autocomplete="off" autocapitalize="off"></div>
        <div class="field"><label>${memAll() ? 'Bộ nhớ' : 'Gói'}</label><select class="input" name="plan">${plans.map(([k, p]) => `<option value="${esc(k)}" ${k === (memAll() ? 'free' : CFG.defaultPlan) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label>Thời hạn${memAll() ? ' của bộ nhớ đã mua' : ''}</label><select class="input" name="days">${[...(memAll() ? [] : [[0, 'Theo số ngày dùng thử']]), [30, '30 ngày'], [90, '90 ngày'], [180, '180 ngày'], [365, '1 năm']].map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>
      <div class="grid grid-2">
        <div class="field"><label>Người quản lý</label><input class="input" name="ownerName" maxlength="60" placeholder="Họ tên"></div>
        <div class="field"><label>SĐT quản lý</label><input class="input" name="ownerPhone" type="tel" maxlength="30"></div>
      </div>
      <div class="field"><label>Liên hệ khách (SĐT, Zalo…)</label><input class="input" name="contact" maxlength="200"></div>
      <div class="hint">Video của cửa hàng lưu vào kho của bạn. Khách không cần email, đăng nhập là dùng được ngay.</div>
    </form>`,
    actions: [{label: 'Hủy'}, {label: 'Tạo cửa hàng', kind: 'pri', onClick: async () => {
      const f = $('#cs', d.body);
      if (!f.reportValidity()) return false;
      if (f.pw.value.length < 6) { toast('Mật khẩu tối thiểu 6 ký tự', 'bad'); return false; }
      try {
        await cloudApi('shopCreate', {name: f.name.value.trim(), ownerKey: await passKey(f.pw.value),
          plan: f.plan.value, days: +f.days.value || 0, contact: f.contact.value.trim() || f.ownerPhone.value.trim(),
          ownerName: f.ownerName.value.trim(), ownerPhone: f.ownerPhone.value.trim()});
        toast('Đã tạo cửa hàng');
        onDone?.();
        setTimeout(() => showAccount(f.name.value.trim(), f.pw.value), 50);
      } catch (ex) { toast(ex.message, 'bad', 5000); return false; }
    }}],
  });
  if (!CFG) ensureConfig().then(() => { d.close(); createShop(onDone); }).catch(() => {});
}
function showAccount(name, pw) {
  const msg = `Tài khoản ứng dụng Quay & Quản lý đơn\n- Mở ứng dụng: ${appBase()}\n- Tên cửa hàng: ${name}\n- Mật khẩu quản lý: ${pw}`;
  dialog({
    title: 'Gửi cho cửa hàng',
    body: `<p class="small muted" style="margin-top:0">Gửi nội dung dưới đây cho khách qua Zalo/Messenger. Khách đăng nhập là dùng được ngay.</p>
      <textarea class="input mono" rows="5" readonly style="font-size:13px">${esc(msg)}</textarea>`,
    actions: [{label: 'Đóng'}, {label: 'Sao chép', kind: 'pri', onClick: async () => { await copyText(msg); toast('Đã sao chép'); if (navigator.share) navigator.share({text: msg}).catch(() => {}); return false; }}],
  });
}

function showConnect(name, email, c, pw) {
  const link = connectUrl(c);
  const msg = `Tài khoản ứng dụng Quay & Quản lý đơn\n- Mở ứng dụng: ${appBase()}\n- Tên cửa hàng: ${name}${pw ? `\n- Mật khẩu quản lý: ${pw}` : ''}\n\nKết nối Google Drive (làm 1 lần, đăng nhập Google bằng ${email}):\n${link}`;
  const d = dialog({
    title: 'Gửi cho cửa hàng',
    body: `<p class="small muted" style="margin-top:0">Gửi nội dung dưới đây cho khách qua Zalo/Messenger. Chủ email <b>${esc(email)}</b> mở link kết nối, đăng nhập Google và bấm <b>Cho phép</b> là xong. Link có hạn 7 ngày.</p>
      <textarea class="input mono" rows="9" readonly style="font-size:13px">${esc(msg)}</textarea>`,
    actions: [{label: 'Đóng'}, {label: 'Mở link kết nối ngay', onClick: () => { window.open(link, '_blank'); return false; }},
      {label: 'Sao chép', kind: 'pri', onClick: async () => { await copyText(msg); toast('Đã sao chép'); if (navigator.share) navigator.share({text: msg}).catch(() => {}); return false; }}],
  });
}

async function oauthCard(box) {
  const draw = o => {
    box.innerHTML = card('Kết nối Google Drive (OAuth)', `
      ${o.clientId && o.hasSecret ? `<div class="alert ok mb">${icon('check')}<div class="small">Đã cài. Cửa hàng mới có thể kết nối Google Drive.</div></div>` : `<div class="alert warn mb">${icon('alert')}<div class="small">Chưa cài. Cửa hàng chưa kết nối được Google Drive cho tới khi bạn điền 2 ô dưới.</div></div>`}
      <div class="form">
        <div class="field"><label>Client ID</label><input class="input mono" id="oId" value="${esc(o.clientId)}" placeholder="....apps.googleusercontent.com" autocapitalize="off"></div>
        <div class="field"><label>Client secret</label><input class="input mono" id="oSec" type="password" placeholder="${o.hasSecret ? 'Đã lưu (để trống nếu không đổi)' : 'GOCSPX-...'}" autocomplete="off"></div>
        <div class="hint">Khi tạo mã OAuth trên Google Cloud, điền:<br>• Nguồn JavaScript được phép: <code>${esc(location.origin)}</code><br>• URI chuyển hướng được phép: <code>${esc(appBase() + 'ket-noi.html')}</code></div>
        <button class="btn" id="oSave">${icon('check')}Lưu mã kết nối</button>
      </div>`);
    $('#oSave', box).onclick = async e => {
      const btn = e.currentTarget; setBusy(btn, true);
      try { draw(await api('oauthSet', {clientId: $('#oId', box).value.trim(), clientSecret: $('#oSec', box).value.trim()})); toast('Đã lưu'); }
      catch (ex) { toast(ex.message, 'bad', 5000); setBusy(btn, false); }
    };
  };
  try { draw(await api('oauthGet')); } catch (e) { box.innerHTML = ''; }
}

// ================================================================ bộ nhớ & giá
const MEM_MODE = {off: ['Chưa áp dụng', 'Vẫn bán theo gói như trước.'], thu: ['Chỉ cửa hàng dùng thử bản mới', 'Những cửa hàng bạn đã bật ở Cấu hình → Bản dùng thử.'], all: ['Mọi cửa hàng', 'Mở hết tính năng cho tất cả, chỉ tính tiền bộ nhớ.']};
async function pGia(page, top) {
  const again = async () => { CFG = null; await pGia(page, top); };
  refreshBtn(top, again);
  page.innerHTML = skeleton(4);
  await ensureConfig();
  if (!MEM) {
    page.innerHTML = `${CLOUD ? `<div class="alert warn mb">${icon('alert')}<div class="small grow">Chưa đọc được bảng giá bộ nhớ: máy chủ chưa có bản mới, hoặc đang mất mạng.</div></div>` : ''}<div id="goiCu"></div>`;
    return pPlans($('#goiCu', page));
  }
  page.innerHTML = `<div id="memBox"></div>
    <details class="card" ${memAll() ? '' : 'open'}><summary style="padding:16px;cursor:pointer;font-weight:650">Các gói cũ ${memAll() ? '(không còn bán, chỉ giữ cho cửa hàng đã mua tới hết hạn)' : '(đang bán)'}</summary><div class="card-body" id="goiCu"></div></details>`;
  memEditor($('#memBox', page), again);
  await pPlans($('#goiCu', page));
}
function memEditor(box, again) {
  let tiers = MEM.tiers.map(t => ({...t}));
  const row = (t, i) => `<div class="row nowrap mb" data-tier="${i}"><input class="input" type="number" min="1" step="1" inputmode="numeric" data-gb value="${t.gb || ''}" aria-label="Số GB" style="flex:0 0 84px;width:84px;padding-left:10px;padding-right:4px"><span class="small muted">GB</span>
    <input class="input" type="number" min="1000" step="1000" inputmode="numeric" data-price value="${t.price || ''}" aria-label="Giá mỗi tháng" style="flex:1 1 90px;min-width:90px;padding-left:10px;padding-right:4px"><span class="small muted nowrap">đ</span><button class="btn icon sm ghost" data-xoa="${i}" title="Bỏ mức này">${icon('trash', 's')}</button></div>`;
  const read = () => { tiers = $$('[data-tier]', box).map(r => ({gb: +$('[data-gb]', r).value, price: +$('[data-price]', r).value})); };
  const draw = () => {
    $('#tiers', box).innerHTML = tiers.map(row).join('');
    $$('[data-xoa]', box).forEach(b => b.onclick = () => { read(); tiers.splice(+b.dataset.xoa, 1); draw(); });
  };
  box.innerHTML = card('Giá bộ nhớ', `<div class="form">
      <p class="small muted" style="margin:0">Mọi tính năng miễn phí, không giới hạn. Khách chỉ trả tiền cho chỗ chứa video. Sửa ở đây thì app, trợ lý và báo cáo tự theo.</p>
      <div class="field"><label>Các mức đang bán (GB và giá mỗi tháng)</label><div id="tiers"></div><button class="btn sm" id="addTier">${icon('plus', 's')}Thêm mức</button>
        <div class="hint">Sửa giá hay bỏ một mức không ảnh hưởng khách đã mua: họ giữ đúng số GB tới hết hạn. Giảm giá khi trả trước đặt ở mục <a href="#/thanh-toan">Thanh toán</a>.</div></div>
      <div class="grid grid-2">
        <div class="field"><label>Miễn phí mỗi cửa hàng (GB)</label><input class="input" type="number" min="0" step="1" inputmode="numeric" id="mFree" value="${MEM.freeGB}"><div class="hint">Áp dụng ngay cho mọi cửa hàng, cả cửa hàng cũ.</div></div>
        <div class="field"><label>Đầy rồi vẫn cho tải lên thêm (ngày)</label><input class="input" type="number" min="0" max="60" step="1" inputmode="numeric" id="mGrace" value="${MEM.graceDays}"><div class="hint">Hết số ngày này thì video mới nằm trên máy khách, có chỗ thì tự tải lên.</div></div>
      </div>
      <div class="field"><label>Áp dụng cho</label><select class="input" id="mMode">${Object.entries(MEM_MODE).map(([k, [t]]) => `<option value="${k}" ${k === MEM.mode ? 'selected' : ''}>${t}</option>`).join('')}</select><div class="hint" id="mModeTxt"></div></div>
      <div class="row"><button class="btn pri lg" id="memSave">${icon('check')}Lưu</button></div></div>`);
  const mode = $('#mMode', box), say = () => { $('#mModeTxt', box).textContent = MEM_MODE[mode.value][1]; };
  mode.onchange = say; say(); draw();
  $('#addTier', box).onclick = () => { read(); tiers.push({gb: 0, price: 0}); draw(); };
  $('#memSave', box).onclick = async e => {
    const btn = e.currentTarget, v = mode.value, free = $('#mFree', box).value.trim(), grace = $('#mGrace', box).value.trim();
    read();
    if (!tiers.length || tiers.some(t => !(t.gb > 0 && t.price > 0))) return toast('Nhập đủ số GB và giá của từng mức', 'bad', 4000);
    if (free === '' || grace === '') return toast('Nhập số GB miễn phí và số ngày', 'bad', 4000);
    if (v !== MEM.mode && !await confirmBox(v === 'all' ? `Chuyển <b>mọi cửa hàng</b> sang chỉ tính tiền bộ nhớ? Mỗi cửa hàng có ${gbTxt(free)} miễn phí, mở hết tính năng. Gói không có ngày hết hạn giữ bộ nhớ không giới hạn; gói đã trả tiền giữ nguyên tới hết hạn.` : v === 'thu' ? 'Chỉ cửa hàng được bật bản dùng thử mới chuyển sang tính theo bộ nhớ. Cửa hàng khác không đổi. Tiếp tục?' : 'Quay lại bán theo gói? Cửa hàng đã đăng ký hoặc đã mua theo bộ nhớ vẫn giữ cách tính bộ nhớ.', {ok: 'Áp dụng', danger: v === 'all'})) return;
    if (+free < MEM.freeGB && !await confirmBox(`Giảm phần miễn phí từ ${gbTxt(MEM.freeGB)} còn <b>${gbTxt(free)}</b>? Cửa hàng đang lưu nhiều hơn sẽ thấy báo đầy. Không video nào bị xóa vì việc này.`, {ok: 'Giảm', danger: true})) return;
    setBusy(btn, true);
    try { await cloudApi('configSync', {config: {mem: {mode: v, freeGB: +free, graceDays: +grace, tiers}}}); toast('Đã lưu giá bộ nhớ'); await again(); }
    catch (ex) { toast(ex.message, 'bad', 6000); setBusy(btn, false); }
  };
}
async function pPlans(page) {
  let plans = JSON.parse(JSON.stringify(CFG.plans));
  // gói chưa đặt hạn mức tháng: hiện con số mặc định đang áp dụng
  Object.entries(plans).forEach(([k, p]) => { p.features = p.features || {}; Object.keys(QUOTA_FEATURES).forEach(q => { if (p.features[q] == null) p.features[q] = PLAN_LIMITS[k]?.[q] ?? 0; }); });
  function draw() {
    page.innerHTML = `
      <div class="alert mb">${icon('info')}<div class="small grow">Mỗi gói quy định tính năng cửa hàng được dùng. Đổi tính năng của gói sẽ áp dụng cho <b>mọi cửa hàng</b> đang dùng gói đó (trong tối đa 30 phút). Muốn ngoại lệ cho một cửa hàng, mở cửa hàng đó và ghi đè riêng.</div></div>
      <div class="plans">${Object.entries(plans).map(([k, p]) => `
        <div class="card" data-plan="${esc(k)}"><div class="card-head"><div class="grow"><h3>${esc(p.name)}</h3><div class="xs faint mono">${esc(k)}${k === CFG.defaultPlan ? ' · gói cho cửa hàng mới' : ''}</div></div>
          ${k === CFG.defaultPlan ? '' : `<button class="btn icon sm ghost" data-del="${esc(k)}" title="Xóa gói">${icon('trash', 's')}</button>`}</div>
          <div class="card-body form">
            <div class="grid grid-2"><div class="field"><label>Tên gói</label><input class="input" data-f="name" value="${esc(p.name)}"></div>
              <div class="field"><label>Giá / tháng (đ)</label><input class="input" type="number" min="0" step="1000" data-f="price" value="${+p.price || 0}"></div></div>
            ${featureEditor(p.features)}
          </div></div>`).join('')}</div>
      <div class="row mt"><button class="btn" id="addPlan">${icon('plus')}Thêm gói</button><span class="grow"></span><button class="btn pri lg" id="save">${icon('check')}Lưu các gói</button></div>`;
    $$('[data-del]', page).forEach(b => b.onclick = async () => {
      if (!await confirmBox(`Xóa gói "${esc(plans[b.dataset.del].name)}"? Cửa hàng đang dùng gói này sẽ chuyển về tính năng của gói mặc định.`, {danger: true, ok: 'Xóa'})) return;
      collect(); delete plans[b.dataset.del]; draw();
    });
    $('#addPlan').onclick = async () => {
      const name = await promptBox('Thêm gói mới', {label: 'Tên gói', placeholder: 'Ví dụ: Doanh nghiệp', ok: 'Thêm'});
      if (!name) return;
      collect();
      let k = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'goi';
      while (plans[k]) k += '-2';
      plans[k] = {name, price: 0, features: {...(plans[CFG.defaultPlan]?.features || {})}};
      draw();
    };
    $('#save').onclick = async e => {
      const btn = e.currentTarget, trong = $$('[data-plan] input[data-feat]', page).find(i => !i.dataset.vh && !(+i.value > 0));
      if (trong) { trong.focus(); return toast('Nhập số lớn hơn 0, hoặc bấm ∞ nếu không giới hạn', 'bad', 4000); }
      collect();
      setBusy(btn, true);
      try { CFG = (await api('configSet', {config: {plans}})).config; plans = JSON.parse(JSON.stringify(CFG.plans)); toast('Đã lưu các gói'); draw(); }
      catch (ex) { toast(ex.message, 'bad', 5000); setBusy(btn, false); }
    };
  }
  function collect() {
    $$('[data-plan]', page).forEach(c => {
      const k = c.dataset.plan;
      if (!plans[k]) return;
      plans[k].name = $('[data-f="name"]', c).value.trim() || k;
      plans[k].price = +$('[data-f="price"]', c).value || 0;
      plans[k].features = readFeatureEditor(c);
    });
  }
  draw();
}

// ================================================================ cấu hình chung
const ANN_FOR = [[0, 'Không tự tắt'], [1, '1 giờ'], [3, '3 giờ'], [6, '6 giờ'], [12, '12 giờ'], [24, '1 ngày'], [72, '3 ngày'], [168, '7 ngày'], [720, '30 ngày']];
/** Thông báo tới mọi cửa hàng. Giờ tắt để trong vendor.ann: cả hai máy chủ chuyển nguyên mục vendor về app nên không phải cập nhật máy chủ */
function annCard() {
  const draw = () => {
    const an = CFG.announcement || {}, a = CFG.vendor?.ann, until = a?.text === an.text ? a?.until : 0, live = !!an.text && !(until && until <= Date.now());
    $('#annState').innerHTML = !an.text ? '<div class="small muted">Chưa có thông báo nào đang hiện.</div>'
      : `<div class="alert ${live ? 'ok' : 'info'}">${icon(live ? 'check' : 'info')}<div class="small">${!live ? 'Đã tự tắt lúc <b>' + fmtDateTime(until) + '</b>.' : until ? 'Đang hiện, tự tắt lúc <b>' + fmtDateTime(until) + '</b>.' : 'Đang hiện, không hẹn giờ tắt.'}</div></div>`;
    $('#annOff').classList.toggle('hide', !live);
  };
  const send = async (btn, text, hours, done) => {
    setBusy(btn, true);
    const announcement = {text, level: $('#annLevel').value};
    const {ann, ...vendor} = CFG.vendor || {};
    if (text && hours) vendor.ann = {text, until: Date.now() + hours * 36e5};
    try {
      CFG = (await api('configSet', {config: {announcement, vendor}})).config;
      if (CLOUD) await cloudApi('configSync', {config: {announcement, vendor}});
      toast(done);
    } catch (ex) { toast('Chưa gửi xong: ' + ex.message, 'bad', 6000); } finally { setBusy(btn, false); }
    if ($('#annState')) draw();
  };
  $('#annSend').onclick = e => {
    const btn = e.currentTarget, text = $('#annText').value.trim();
    if (!text) return toast('Nhập nội dung thông báo trước', 'bad');
    send(btn, text, +$('#annFor').value, 'Đã gửi thông báo');
  };
  $('#annOff').onclick = async e => { const btn = e.currentTarget; await send(btn, '', 0, 'Đã tắt thông báo'); if ($('#annText') && !CFG.announcement?.text) $('#annText').value = ''; };
  draw();
}
// ---- giao diện của trang quản trị, hết giờ tự tắt. Cửa hàng thì mỗi tài khoản tự chọn trong Cài đặt → Giao diện
// giao diện trang quản trị lưu trên máy chủ: bật ở máy tính thì điện thoại đang mở trang quản trị cũng đổi theo
let skinLuc = 0, skinGhi = 0; // lần hỏi gần nhất, lần bấm đổi gần nhất
async function syncAdmSkin(cho = 0) {
  if (document.hidden || !adm.get().key || !$('#page') || Date.now() - skinLuc < cho) return;
  const luc = skinLuc = Date.now();
  try {
    const {config} = await api('configGet');
    if (skinGhi > luc) return; // vừa bấm đổi trong lúc đang hỏi: câu trả lời này đã cũ
    CFG = config; setAdminSkin(config.vendor?.skinAdm);
    window.dispatchEvent(new Event('qd:skinadm'));
  } catch { /* mất mạng: giữ giao diện đang có, lần sau hỏi lại */ }
}
document.addEventListener('visibilitychange', () => syncAdmSkin(10e3));
window.addEventListener('focus', () => syncAdmSkin(10e3));
setInterval(() => syncAdmSkin(60e3), 120e3);

const TRY_FOR = [[1, '1 giờ'], [24, '1 ngày'], [72, '3 ngày'], [168, '7 ngày']];
function tryCard(box) {
  const draw = () => {
    if (!box.isConnected) return;
    const t = adminSkin();
    $('#tryList', box).innerHTML = `<div class="list-item"><div class="ico-box">${icon('shield')}</div>
    <div class="grow" style="min-width:0"><div class="ellipsis" style="font-weight:650">Trang quản trị này</div><div class="xs ${t ? '' : 'faint'}" ${t ? 'style="color:var(--ok)"' : ''}>${t ? `Đang dùng: ${SKINS[t.id].name}, tự tắt lúc ${fmtDateTime(t.to)}` : 'Mọi máy đang mở trang quản trị'}</div></div>
    ${t ? '<button class="btn sm" data-stop="">Dừng</button>' : '<button class="btn sm pri" data-try="">Dùng</button>'}</div>`;
    $$('[data-try]', box).forEach(b => b.onclick = () => set(b, {id: $('#tryId', box).value, to: Date.now() + $('#tryFor', box).value * 36e5}));
    $$('[data-stop]', box).forEach(b => b.onclick = () => set(b, null));
  };
  async function set(btn, t) {
    setBusy(btn, true);
    try {
      const {skinAdm: _, ...vendor} = (await api('configGet')).config.vendor || {};
      if (t) vendor.skinAdm = t;
      skinGhi = Infinity;
      CFG = (await api('configSet', {config: {vendor}})).config;
      setAdminSkin(t);
      toast(t ? 'Đã bật cho trang quản trị trên mọi máy của bạn' : 'Trang quản trị đã về giao diện thường', 'ok', 4000);
    } catch (e) { toast('Chưa đổi được: ' + e.message, 'bad', 5000); } finally { skinGhi = Date.now(); setBusy(btn, false); draw(); }
  }
  box.innerHTML = card('Giao diện trang quản trị', `<div class="form">
    <p class="small muted" style="margin:0">Chỉ đổi trang quản trị. Ở cửa hàng, mỗi tài khoản tự chọn trong Cài đặt → Giao diện.</p>
    <div class="grid grid-2"><div class="field"><label>Kiểu</label><select class="input" id="tryId">${Object.entries(SKINS).map(([k, x]) => `<option value="${k}" ${k === 'hong' ? 'selected' : ''}>${x.name}</option>`).join('')}</select></div>
      <div class="field"><label>Tự tắt sau</label><select class="input" id="tryFor">${TRY_FOR.map(([h, t]) => `<option value="${h}" ${h === 24 ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
    <div class="list" id="tryList"></div></div>`);
  draw();
  window.addEventListener('qd:skinadm', function f() { if (box.isConnected) draw(); else window.removeEventListener('qd:skinadm', f); });
}

/** Bản mới cho một vài cửa hàng dùng trước. Bản thử nằm trong thu/ của trang web, config.ban = 'thu' là được dùng */
async function banCard() {
  const box = $('#banThu');
  let shops = [], ban = '';
  const draw = () => {
    if (!box.isConnected) return;
    const dang = shops.filter(s => s.config?.ban === 'thu');
    $('#banTt', box).innerHTML = ban ? `Bản dùng thử: <b>${esc(ban)}</b> · ${dang.length ? `${dang.length} cửa hàng đang được dùng` : 'chưa mở cho cửa hàng nào'}` : 'Hiện chưa có bản dùng thử. Cửa hàng được chọn vẫn dùng bản chung, có bản thử thì tự nhận.';
    $('#banList', box).innerHTML = shops.map(s => { const on = s.config?.ban === 'thu'; return `<div class="list-item"><div class="grow" style="min-width:0"><b class="ellipsis" style="display:block">${esc(s.name || 'Chưa đặt tên')}</b><div class="small ${on ? '' : 'muted'}">${on ? 'Được dùng bản thử' : 'Bản chung'} · đang chạy ${esc(s.appVer || '?')}</div></div><button class="btn sm ${on ? '' : 'pri'}" data-ban="${esc(s.id)}">${on ? 'Về bản chung' : 'Cho dùng thử'}</button></div>`; }).join('') || '<div class="empty small muted">Đang tải…</div>';
    $$('[data-ban]', box).forEach(b => b.onclick = async () => {
      const id = b.dataset.ban, on = shops.find(x => x.id === id)?.config?.ban !== 'thu';
      setBusy(b, true);
      try {
        const {shop} = await api('shopGet', {shopId: id}), config = {...shop.config}; // cấu hình mới nhất, không đè mất phần khác
        if (on) config.ban = 'thu'; else delete config.ban;
        await api('shopUpdate', {shopId: id, patch: {config}});
        const s = shops.find(x => x.id === id); if (s) s.config = config;
        toast(on ? `${shop.name} sẽ nhận bản thử. Mở lại app 1–2 lần là đổi` : `${shop.name} sẽ về bản chung. Mở lại app 1–2 lần là đổi`, 'ok', 5000);
      } catch (e) { toast('Chưa đổi được: ' + e.message, 'bad', 5000); } finally { setBusy(b, false); draw(); }
    });
  };
  box.innerHTML = card('Cho cửa hàng dùng bản mới trước', '<p class="small muted" style="margin:0 0 10px" id="banTt"></p><div class="list" id="banList" style="max-height:380px;overflow:auto"></div>');
  draw();
  fetch('thu/ban.json', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).then(d => { ban = String(d?.ban || '').replace(/^qd-|-thu.*$/g, ''); draw(); }).catch(() => {});
  try { shops = (await api('shops')).shops; draw(); } catch (e) { toast('Chưa tải được danh sách cửa hàng: ' + e.message, 'bad', 5000); }
}

async function pConfig(page, top) {
  refreshBtn(top, async () => { CFG = null; await pConfig(page, top); });
  page.innerHTML = skeleton(4);
  const c = await ensureConfig();
  const v = c.vendor || {}, an = c.announcement || {};
  page.innerHTML = `<div class="grid grid-11">
    <div>
      ${card('Khách hàng mới', `<div class="form">
        <div class="grid grid-2">
          ${memAll() ? `<div class="alert" style="grid-column:1/-1">${icon('info')}<div class="small">Đang chỉ tính tiền bộ nhớ: cửa hàng mới được miễn phí ${gbTxt(MEM.freeGB)}, không có ngày dùng thử. Sửa ở <a href="#/goi">Bộ nhớ & giá</a>.</div></div>` : ''}
          <div class="field ${memAll() ? 'hide' : ''}"><label>Số ngày dùng thử</label><input class="input" type="number" min="0" max="365" id="trialDays" value="${c.trialDays}"></div>
          <div class="field ${memAll() ? 'hide' : ''}"><label>Gói khi đăng ký</label><select class="input" id="defaultPlan">${Object.entries(c.plans).map(([k, p]) => `<option value="${esc(k)}" ${k === c.defaultPlan ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
        </div>
        <label class="switch"><div><div style="font-weight:600">Tự duyệt cửa hàng mới</div><div class="hint">Tắt: cửa hàng mới phải chờ bạn duyệt mới dùng được</div></div><input type="checkbox" id="autoApprove" ${c.autoApprove ? 'checked' : ''}></label>
      </div>`)}
      ${card(memAll() ? 'Khi mất mạng' : 'Khi hết hạn và mất mạng', `<div class="form">
        <div class="field ${memAll() ? 'hide' : ''}"><label>Khi hết hạn</label><select class="input" id="expiredMode">
          <option value="readonly" ${c.expiredMode === 'readonly' ? 'selected' : ''}>Chỉ xem, tìm video cũ · không quay mới (khuyên dùng)</option>
          <option value="lock" ${c.expiredMode === 'lock' ? 'selected' : ''}>Khóa toàn bộ ứng dụng</option></select></div>
        <div class="field"><label>Cho dùng khi không kết nối được máy chủ quản lý</label><select class="input" id="offlineGraceDays">${[1, 3, 7, 14, 30].map(n => `<option value="${n}" ${+c.offlineGraceDays === n ? 'selected' : ''}>${n} ngày</option>`).join('')}</select>
          <div class="hint">Quá thời gian này ứng dụng của khách tạm khóa đến khi kiểm tra được bản quyền.</div></div>
      </div>`)}
      ${card('Cập nhật phiên bản', `<div class="form">
        <div class="field"><label>Phiên bản ứng dụng tối thiểu</label><input class="input" id="minVersion" value="${esc(c.minVersion)}" placeholder="Ví dụ: ${esc(APP.version)}">
          <div class="hint">Thiết bị dùng bản cũ hơn sẽ bị yêu cầu cập nhật mới dùng tiếp. Bản hiện tại: <b>${esc(APP.version)}</b>. Để trống nếu không bắt buộc.</div></div>
        <div class="field"><label>Phiên bản mã Google mới nhất</label><input class="input" type="number" min="1" id="latestScriptVersion" value="${c.latestScriptVersion}" ${c.shopCodeAuto ? 'disabled' : ''}>
          <div class="hint">${c.shopCodeAuto ? 'Tự theo mã cửa hàng đóng gói trong máy chủ. ' : ''}Cửa hàng tự lưu trữ có mã cũ hơn sẽ thấy nút <b>Cập nhật</b> trong ứng dụng: chủ cửa hàng bấm, đăng nhập Google là xong.</div></div>
      </div>`)}
    </div>
    <div>
      <div id="oauthBox"></div>
      <div id="cloudBox"></div>
      ${card('Thông báo tới mọi cửa hàng', `<div class="form">
        <div class="field"><textarea class="input" id="annText" maxlength="500" placeholder="Ví dụ: Tối nay 23h bảo trì 15 phút. Liên hệ Zalo để được hỗ trợ.">${esc(an.text || '')}</textarea></div>
        <div class="field"><label>Mức độ</label><select class="input" id="annLevel">${[['info', 'Thông tin (xanh)'], ['warn', 'Lưu ý (vàng)'], ['bad', 'Quan trọng (đỏ)']].map(([k, t]) => `<option value="${k}" ${an.level === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label>Tự tắt sau</label><select class="input" id="annFor">${ANN_FOR.map(([h, t]) => `<option value="${h}" ${h === 24 ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div id="annState"></div>
        <div class="row"><button class="btn pri" id="annSend">${icon('send')}Gửi thông báo</button><button class="btn" id="annOff">Tắt ngay</button></div>
        <div class="hint">Cửa hàng thấy trong tối đa 30 phút, hoặc ngay khi mở lại ứng dụng. Thông báo riêng của từng cửa hàng (nếu có) sẽ hiện thay cho thông báo chung.</div>
      </div>`)}
      <div id="banThu"></div><div id="tryBox"></div>
      ${card('Thông tin liên hệ', `<p class="small muted">Tất cả cửa hàng đều thấy: nút điện thoại ở đầu mọi trang, mục Hỗ trợ và màn hình khóa. Ô nào để trống thì không hiện.</p><div class="form">
        <div class="field"><label>Tên / thương hiệu</label><input class="input" id="vName" value="${esc(v.name)}"></div>
        <div class="grid grid-2"><div class="field"><label>Số điện thoại</label><input class="input" id="vPhone" value="${esc(v.phone)}" inputmode="tel"></div>
          <div class="field"><label>Zalo (số điện thoại)</label><input class="input" id="vZalo" value="${esc(v.zalo)}" inputmode="tel"></div></div>
        <div class="grid grid-2"><div class="field"><label>Email</label><input class="input" id="vEmail" value="${esc(v.email)}" type="email"></div>
          <div class="field"><label>Website</label><input class="input" id="vWeb" value="${esc(v.web)}" placeholder="https://"></div></div>
        <div class="field"><label>Lời nhắn thêm</label><textarea class="input" id="vNote" maxlength="300" placeholder="Ví dụ: Hỗ trợ từ 8h đến 22h mỗi ngày">${esc(v.note || '')}</textarea></div>
      </div>`)}
      ${card('Cấu hình ép buộc cho mọi cửa hàng', `<p class="small muted">Ghi đè cài đặt trên thiết bị của khách. Cấu hình riêng của từng cửa hàng được ưu tiên hơn.</p><div id="gcfg">${configEditor(c.config)}</div>`)}
    </div></div>
    <div class="save-bar"><span class="small muted grow">Thay đổi đến ứng dụng của khách trong tối đa 30 phút (hoặc khi họ mở lại ứng dụng).</span><button class="btn pri lg" id="save">${icon('check')}Lưu cấu hình</button></div>`;
  oauthCard($('#oauthBox'));
  cloudCard($('#cloudBox'));
  annCard();
  banCard();
  tryCard($('#tryBox'));
  $('#save').onclick = async e => {
    const btn = e.currentTarget;
    const config = {
      trialDays: +$('#trialDays').value || 0, defaultPlan: $('#defaultPlan').value, autoApprove: $('#autoApprove').checked,
      expiredMode: $('#expiredMode').value, offlineGraceDays: +$('#offlineGraceDays').value,
      minVersion: $('#minVersion').value.trim(), latestScriptVersion: +$('#latestScriptVersion').value || 1,
      vendor: {name: $('#vName').value.trim(), phone: $('#vPhone').value.trim(), zalo: $('#vZalo').value.trim(), email: $('#vEmail').value.trim(), web: $('#vWeb').value.trim(), note: $('#vNote').value.trim(), ...(CFG.vendor?.ann ? {ann: CFG.vendor.ann} : {}), ...(CFG.vendor?.skin ? {skin: CFG.vendor.skin} : {}), ...(CFG.vendor?.skinAdm ? {skinAdm: CFG.vendor.skinAdm} : {})},
      config: readConfigEditor($('#gcfg')),
    };
    if (config.minVersion && !/^\d+(\.\d+){0,2}$/.test(config.minVersion)) return toast('Phiên bản tối thiểu dạng 2.1.0', 'bad');
    const unsent = $('#annText').value.trim() !== (CFG.announcement?.text || '').trim();
    setBusy(btn, true);
    try { CFG = (await api('configSet', {config})).config; toast(unsent ? 'Đã lưu cấu hình. Thông báo chưa gửi, bấm Gửi thông báo' : 'Đã lưu cấu hình', unsent ? 'warn' : 'ok', unsent ? 5000 : 2600); }
    catch (ex) { toast(ex.message, 'bad', 5000); } finally { setBusy(btn, false); }
  };
}

// ================================================================ máy chủ đám mây
async function cloudCard(box) {
  if (!CLOUD || !box) return;
  let c;
  try { c = (await cloudApi('configSync', {})).config; } catch (e) {
    box.innerHTML = card('Khách tự đăng ký (máy chủ đám mây)', `<div class="alert warn">${icon('alert')}<div class="small">${esc(e.message)}</div></div>`); return;
  }
  const keep0 = +c.cloudKeepDays || (c.cloudKeepMonths >= 12 ? Math.round(c.cloudKeepMonths / 12 * 365) : (+c.cloudKeepMonths || 3) * 30);
  box.innerHTML = card('Khách tự đăng ký (máy chủ đám mây)', `<div class="form">
    <label class="switch"><div><div style="font-weight:600">Cho khách tự đăng ký</div><div class="hint">Khách bấm <b>Đăng ký cửa hàng mới</b> trên app, không cần email. Video lưu vào <a href="#/kho">kho lưu trữ</a> của bạn.</div></div><input type="checkbox" id="cSign" ${c.cloudSignup !== false ? 'checked' : ''}></label>
    <div class="field"><label>Số ngày lưu video (mặc định chung)</label><input class="input" type="number" inputmode="numeric" id="cKeep" min="1" max="3650" value="${keep0}">
      <div class="hint">Áp dụng cho mọi cửa hàng chưa đặt riêng (đặt riêng trong từng cửa hàng). Video cũ hơn bị xóa hẳn khỏi kho, trừ đơn gắn cờ. ${c.mem && c.mem.mode !== 'off' ? 'Cửa hàng tính theo bộ nhớ tự chọn được từ 15 đến 90 ngày.' : 'Cửa hàng không tự đổi được.'}</div></div>
    <button class="btn" id="cSave">${icon('check')}Lưu</button></div>`);
  $('#cSave', box).onclick = async e => {
    const btn = e.currentTarget, d = +$('#cKeep', box).value;
    if (!(Number.isInteger(d) && d >= 1 && d <= 3650)) return toast('Nhập số ngày từ 1 đến 3650', 'bad');
    if (d < keep0 && !await confirmBox(`Giảm số ngày lưu mặc định còn <b>${d} ngày</b>? Video và ảnh cũ hơn ${d} ngày của các cửa hàng chưa đặt riêng sẽ <b>bị xóa hẳn</b>, trừ đơn gắn cờ.`, {danger: true, ok: 'Đổi'})) return;
    setBusy(btn, true);
    try { await cloudApi('configSync', {config: {cloudSignup: $('#cSign', box).checked, cloudKeepDays: d}}); toast('Đã lưu'); await cloudCard(box); return; }
    catch (ex) { toast(ex.message, 'bad', 5000); } finally { setBusy(btn, false); }
  };
}

const TB = 1099511627776;
const fmtSize = b => b >= TB ? (b / TB).toFixed(2) + ' TB' : b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB';
const pctOf = s => s.quota ? s.used / s.quota * 100 : 0;
function storeAlerts(stores) {
  if (!CLOUD || !stores) return '';
  const act = stores.filter(s => s.active && !s.error);
  const free = act.reduce((n, s) => n + Math.max(0, (s.quota || 0) * 0.95 - s.used), 0);
  const msgs = [];
  if (!stores.length) msgs.push(['warn', 'Chưa có kho lưu trữ nào. Khách tự đăng ký chưa tải video lên được. <a href="#/kho">Thêm kho</a>']);
  stores.filter(s => s.error).forEach(s => msgs.push(['bad', `Kho <b>${esc(s.email)}</b> bị lỗi: ${esc(s.error)} <a href="#/kho">Xem</a>`]));
  stores.filter(s => s.active && !s.error && pctOf(s) >= 85).forEach(s => msgs.push(['warn', `Kho <b>${esc(s.email)}</b> đã dùng ${pctOf(s).toFixed(0)}%. Video mới sẽ tự chuyển sang kho khác khi đạt 95%.`]));
  if (stores.length && free < 200 * 1073741824) msgs.push(['bad', `Tổng dung lượng trống của các kho chỉ còn <b>${fmtSize(free)}</b>. Hãy <a href="#/kho">thêm kho</a> mới.`]);
  return msgs.map(([k, m]) => `<div class="alert ${k} mb">${icon('alert')}<div class="grow small">${m}</div></div>`).join('');
}

// ================================================================ báo cáo hàng ngày
const RK = {bad: ['bad', 'alert', 'Cần xử lý ngay'], warn: ['warn', 'alert', 'Cần để ý'], ok: ['ok', 'check', 'Đang ổn']};
const repList = l => `<div class="list">${l.map(x => `<${x.go ? `a href="#/${esc(x.go)}"` : 'div'} class="list-item" style="text-decoration:none;color:inherit"><span class="pill ${RK[x.m]?.[0] || ''}">${icon(RK[x.m]?.[1] || 'info', 's')}</span>
  <div class="grow" style="min-width:0"><b>${esc(x.t)}</b>${x.d ? `<div class="small muted">${esc(x.d)}</div>` : ''}</div></${x.go ? 'a' : 'div'}>`).join('')}</div>`;
async function repCard(box) {
  if (!box || !CLOUD) return;
  try {
    const {now: r} = await cloudApi('report'), l = r.items.filter(x => x.m !== 'ok');
    if (!box.isConnected) return;
    box.innerHTML = card(`Báo cáo hôm nay ${r.bad ? `<span class="pill bad">${r.bad} việc gấp</span>` : r.warn ? `<span class="pill warn">${r.warn} việc cần để ý</span>` : '<span class="pill ok">Mọi thứ đang ổn</span>'}`,
      l.length ? repList(l.slice(0, 5)) + (l.length > 5 ? `<p class="small muted mt-s">và ${l.length - 5} việc khác</p>` : '') : '<p class="small muted">Không có gì sắp hết hạn, sắp hết mức miễn phí hay quá tải.</p>', '<a class="btn sm" href="#/bao-cao">Xem hết</a>');
  } catch (e) { box.innerHTML = `<div class="alert warn mb">${icon('alert')}<div class="small">Chưa lấy được báo cáo: ${esc(e.message)}</div></div>`; }
}
const admDev = () => { let v = localStorage.getItem('qd_adm_dev'); if (!v) { v = crypto.randomUUID(); localStorage.setItem('qd_adm_dev', v); } return v; };
async function pReport(page, top) {
  refreshBtn(top, btn => load(btn));
  page.innerHTML = skeleton(6);
  async function pushSet(on) {
    if (!on) { await cloudApi('reportSub', {deviceId: admDev(), off: 1}); localStorage.removeItem('qd_adm_push'); return; }
    if (!('PushManager' in window) || !('Notification' in window)) throw new Error(/iPhone|iPad/.test(navigator.userAgent) ? 'Trên iPhone: mở trang quản trị bằng Safari, bấm Chia sẻ → Thêm vào MH chính, rồi mở từ đó và bật lại' : 'Trình duyệt này không nhận được thông báo');
    if (await Notification.requestPermission() !== 'granted') throw new Error('Bạn chưa cho phép thông báo');
    const reg = await navigator.serviceWorker.ready, {key} = await cloudApi('reportKey');
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))});
    await cloudApi('reportSub', {deviceId: admDev(), sub: sub.toJSON()});
    localStorage.setItem('qd_adm_push', '1');
  }
  const draw = d => {
    const r = d.now, g = k => r.items.filter(x => x.m === k);
    page.innerHTML = `<div style="max-width:860px">
      ${['bad', 'warn', 'ok'].map(k => g(k).length ? card(`${RK[k][2]} <span class="pill ${RK[k][0]}">${g(k).length}</span>`, repList(g(k))) : '').join('')}
      ${card('Nhận báo cáo mỗi sáng', `<label class="switch"><div><div style="font-weight:600">Gửi thông báo tới máy này</div><div class="hint">7 giờ sáng mỗi ngày. Trong ngày có việc gấp mới thì báo thêm.</div></div><input type="checkbox" id="rPush" ${localStorage.getItem('qd_adm_push') ? 'checked' : ''}></label>`)}
      ${card('Khoản tự nhắc đến hạn', `<p class="small muted">Ghi các khoản bạn phải trả (Google One, tên miền, SePay…) để được nhắc trước 30 ngày.</p>
        <div class="list">${d.dues.map((x, i) => `<div class="list-item"><div class="grow"><b>${esc(x.name)}</b><div class="small muted">${fmtDate(x.date)}</div></div><button class="btn sm ghost" data-due="${i}" aria-label="Xóa">${icon('trash', 's')}</button></div>`).join('')}</div>
        <div class="row nowrap mt-s"><input class="input grow" id="dName" maxlength="80" placeholder="VD: Google One 5 TB"><input class="input" id="dDate" type="date" style="max-width:160px"><button class="btn" id="dAdd">Thêm</button></div>`)}
      ${card('Các ngày trước', d.days.length ? d.days.map(x => `<details class="mb"><summary style="cursor:pointer"><b>${fmtDate(x.t)}</b> ${x.bad ? `<span class="pill bad">${x.bad} gấp</span>` : ''} ${x.warn ? `<span class="pill warn">${x.warn} để ý</span>` : ''} ${!x.bad && !x.warn ? '<span class="pill ok">ổn</span>' : ''}</summary>${x.items.length ? repList(x.items) : '<p class="small muted">Không có việc gì.</p>'}</details>`).join('') : '<p class="small muted">Báo cáo được lưu lúc 7 giờ sáng mỗi ngày, xem lại được 30 ngày.</p>')}</div>`;
    const dues = l => cloudApi('report', {dues: l}).then(v => { if (page.isConnected) draw(v); }).catch(e => toast(e.message, 'bad'));
    $$('[data-due]', page).forEach(b => b.onclick = async () => { if (await confirmBox(`Bỏ nhắc <b>${esc(d.dues[+b.dataset.due].name)}</b>?`, {ok: 'Bỏ'})) dues(d.dues.filter((_, i) => i !== +b.dataset.due)); });
    $('#dAdd', page).onclick = () => { const n = $('#dName', page).value.trim(), v = $('#dDate', page).value; if (!n || !v) return toast('Nhập tên khoản và ngày đến hạn', 'bad'); dues([...d.dues, {name: n, date: new Date(v + 'T12:00:00').getTime()}]); };
    $('#rPush', page).onchange = async e => { const c = e.target, on = c.checked; c.disabled = true; try { await pushSet(on); toast(on ? 'Đã bật, máy này vừa nhận một tin thử' : 'Đã tắt'); } catch (x) { c.checked = !on; toast(x.message, 'bad', 7000); } c.disabled = false; };
  };
  async function load(btn) {
    setBusy(btn, true);
    try { const d = await cloudApi('report'); if (page.isConnected) draw(d); }
    catch (e) { page.innerHTML = `<div class="card empty">${icon('alert', 'xl')}<h3>Không tải được</h3><p>${esc(e.message)}</p></div>`; }
    finally { setBusy(btn, false); }
  }
  await load();
}

async function pStores(page, top) {
  refreshBtn(top, btn => load(btn));
  page.innerHTML = skeleton(3);
  async function load(btn) {
    setBusy(btn, true);
    try {
      const {stores} = await cloudApi('stores');
      if (!page.isConnected) return;
      const used = stores.reduce((n, s) => n + s.used, 0), quota = stores.reduce((n, s) => n + (s.quota || 0), 0);
      page.innerHTML = `${storeAlerts(stores)}
        <div class="grid grid-4 mb">
          <div class="card kpi"><div class="label small muted">${icon('drive', 's')}Số kho</div><div class="val">${stores.length}</div><div class="sub">${stores.filter(s => s.active && !s.error).length} đang hoạt động</div></div>
          <div class="card kpi"><div class="label small muted">${icon('package', 's')}Đã dùng</div><div class="val">${fmtSize(used)}</div><div class="sub">trên ${fmtSize(quota)}</div></div>
          <div class="card kpi"><div class="label small muted">${icon('chart', 's')}Còn trống</div><div class="val">${fmtSize(Math.max(0, quota - used))}</div><div class="sub">≈ ${fmtNum(Math.floor(Math.max(0, quota - used) / 15728640))} đơn 2 phút</div></div>
          <div class="card kpi"><div class="label small muted">${icon('video', 's')}Video</div><div class="val">${fmtNum(stores.reduce((n, s) => n + (s.files || 0), 0))}</div><div class="sub">trong mọi kho</div></div>
        </div>
        ${card('Các kho lưu trữ', `<p class="small muted">Mỗi kho là một tài khoản Google (nên có gói Google One lớn, chỉ dùng cho việc này). Cửa hàng tự đăng ký lưu video vào kho đang dùng; kho đầy 95%, bị lỗi hay bạn tạm dừng thì video mới <b>tự chuyển</b> sang kho còn trống nhiều nhất. Video cũ vẫn xem được ở kho cũ.</p>
          <div class="list">${stores.map(s => `<div class="list-item" style="align-items:flex-start">
            <div class="ico-box">${icon('drive')}</div>
            <div class="grow" style="min-width:0"><b class="ellipsis" style="display:block">${esc(s.email)}</b>
              <div class="row between small mt-s"><span class="muted">${fmtSize(s.used)} / ${s.quota ? fmtSize(s.quota) : 'không giới hạn'}</span>
                <span>${s.error ? '<span class="pill bad">Lỗi</span>' : s.active ? '<span class="pill ok">Đang hoạt động</span>' : '<span class="pill">Tạm dừng</span>'}</span></div>
              ${s.quota ? `<div class="meter mt-s"><i style="width:${Math.min(100, pctOf(s)).toFixed(1)}%;${pctOf(s) >= 85 ? 'background:var(--warn)' : ''}"></i></div>` : ''}
              ${s.error ? `<div class="small mt-s" style="color:var(--bad)">${esc(s.error)}</div>` : ''}
              <div class="xs faint mt-s">${fmtNum(s.files || 0)} video · ${fmtNum(s.shops || 0)} cửa hàng · thêm ${fmtDate(s.created)}${s.checked ? ' · kiểm tra ' + fmtDateTime(s.checked) : ''}</div>
              <div class="row mt-s">
                <button class="btn sm" data-ref="${esc(s.id)}">${icon('refresh', 's')}Kiểm tra</button>
                ${s.error ? `<button class="btn sm pri" data-relink>${icon('link', 's')}Kết nối lại</button>` : ''}
                <button class="btn sm" data-act="${esc(s.id)}" data-on="${s.active ? 0 : 1}">${s.active ? 'Tạm dừng' : 'Bật lại'}</button>
                ${s.files ? '' : `<button class="btn sm ghost" data-del="${esc(s.id)}" style="color:var(--bad)">${icon('trash', 's')}Gỡ</button>`}
              </div></div></div>`).join('') || '<p class="small muted">Chưa có kho nào.</p>'}</div>
          <button class="btn pri mt" id="addStore">${icon('plus')}Thêm kho lưu trữ</button>
          <div class="hint mt-s">Bấm thêm kho, đăng nhập tài khoản Google làm kho, tích quyền Google Drive. Muốn kết nối lại kho bị lỗi: bấm thêm kho và đăng nhập đúng tài khoản đó.</div>`)}`;
      $('#addStore', page).onclick = e => addStore(e.currentTarget);
      $$('[data-relink]', page).forEach(b => b.onclick = e => addStore(e.currentTarget));
      $$('[data-ref]', page).forEach(b => b.onclick = async () => { setBusy(b, true); try { await cloudApi('storeRefresh', {id: b.dataset.ref}); await load(); } catch (ex) { toast(ex.message, 'bad', 5000); setBusy(b, false); } });
      $$('[data-act]', page).forEach(b => b.onclick = async () => { setBusy(b, true); try { await cloudApi('storeUpdate', {id: b.dataset.act, active: b.dataset.on === '1'}); await load(); } catch (ex) { toast(ex.message, 'bad', 5000); setBusy(b, false); } });
      $$('[data-del]', page).forEach(b => b.onclick = async () => {
        if (!await confirmBox('Gỡ kho này khỏi danh sách? (Không xóa gì trong Google Drive của tài khoản đó)', {ok: 'Gỡ', danger: true})) return;
        try { await cloudApi('storeDelete', {id: b.dataset.del}); await load(); } catch (ex) { toast(ex.message, 'bad', 5000); }
      });
    } catch (e) { if (page.isConnected) page.innerHTML = `<div class="card empty">${icon('alert', 'xl')}<h3>Không tải được</h3><p>${esc(e.message)}</p></div>`; }
    finally { setBusy(btn, false); }
  }
  await load();
}
async function addStore(btn) {
  setBusy(btn, true);
  try {
    await syncCloud();
    const r = await cloudApi('storeLink');
    location.href = appBase() + 'ket-noi.html?c=' + encodeURIComponent(r.connect);
  } catch (ex) { toast(ex.message, 'bad', 5000); setBusy(btn, false); }
}

// ================================================================ thanh toán (máy chủ đám mây)
const PAY_ST = {pending: ['Chờ chuyển khoản', 'warn'], paid: ['Đã thanh toán', 'ok'], short: ['Chuyển thiếu', 'bad'], cancelled: ['Đã hủy', ''], orphan: ['Cửa hàng đã xóa', 'bad']};
const TX_ST = {paid: ['Đã khớp', 'ok'], short: ['Thiếu tiền', 'bad'], dup: ['Chuyển thừa / mã đã trả', 'warn'], unmatched: ['Chưa khớp', 'bad'], ignored: ['Bỏ qua', '']};
async function pPay(page, top) {
  refreshBtn(top, btn => load(btn));
  page.innerHTML = skeleton(3);
  async function load(btn) {
    setBusy(btn, true);
    try {
      const [cf, d] = await Promise.all([cloudApi('payConfigGet'), cloudApi('payments', {limit: 200})]);
      if (!page.isConnected) return;
      const p = cf.pay, hook = CLOUD.replace(/\/?$/, '/') + 'sepay';
      const ready = p.on && p.bin && p.acc && p.accName;
      page.innerHTML = `
        ${!ready ? `<div class="alert warn mb">${icon('alert')}<div class="grow small"><b>Chưa bật thanh toán trong ứng dụng.</b> Nhập tài khoản ngân hàng nhận tiền bên dưới rồi bật lên: khách sẽ thấy nút mua ngay trong app, quét mã QR là chuyển khoản được.</div></div>` : ''}
        ${d.unmatched ? `<div class="alert bad mb">${icon('alert')}<div class="grow small">Có <b>${d.unmatched}</b> khoản tiền vào cần xử lý (khách ghi sai nội dung, hoặc chuyển thừa cho mã đã trả: gán sang mã khác hoặc hoàn tiền cho khách). Xem ở mục <b>Tiền vào tài khoản</b> bên dưới.</div></div>` : ''}
        <div class="grid grid-4 mb">
          <div class="card kpi"><div class="label small muted">${icon('chart', 's')}Doanh thu tháng này</div><div class="val">${money(d.month.total)}</div><div class="sub">${d.month.count} lượt thanh toán</div></div>
          <div class="card kpi"><div class="label small muted">${icon('star', 's')}Tổng doanh thu</div><div class="val">${money(d.all.total)}</div><div class="sub">${d.all.count} lượt</div></div>
          <div class="card kpi"><div class="label small muted">${icon('clock', 's')}Đang chờ</div><div class="val">${d.pending}</div><div class="sub">mã chưa chuyển khoản</div></div>
          <div class="card kpi"><div class="label small muted">${icon('zap', 's')}Tự động</div><div class="val" style="font-size:20px">${p.hookKey ? (cf.last ? 'Đang chạy' : 'Chờ SePay') : 'Chưa nối'}</div><div class="sub">${cf.last ? 'báo có gần nhất ' + fmtDateTime(cf.last) : 'SePay báo tiền về'}</div></div>
        </div>
        ${card('Tài khoản nhận tiền', `<div class="form">
          <div class="grid grid-2">
            <div class="field"><label>Ngân hàng</label><select class="input" id="pBin"><option value="">— Chọn ngân hàng —</option>${Object.entries(cf.banks).sort((a, b) => a[1].localeCompare(b[1])).map(([k, v]) => `<option value="${k}" ${k === p.bin ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
            <div class="field"><label>Số tài khoản</label><input class="input mono" id="pAcc" inputmode="numeric" value="${esc(p.acc)}" placeholder="VD: 0123456789"></div>
          </div>
          <div class="field"><label>Tên chủ tài khoản</label><input class="input" id="pName" value="${esc(p.accName)}" placeholder="VD: NGUYEN VAN A"><div class="hint">Viết đúng như trên thẻ ngân hàng (không dấu). Khách sẽ thấy tên này khi chuyển khoản.</div></div>
          <div class="field"><label>Giảm giá khi trả trước (%)</label><div class="grid grid-3">${[3, 6, 12].map(m => `<div><div class="xs muted">${m} tháng</div><input class="input" type="number" min="0" max="50" data-disc="${m}" value="${esc((p.disc || {})[m] || 0)}"></div>`).join('')}</div>
            <div class="hint">Giá mỗi tháng lấy theo mục <a href="#/goi">Bộ nhớ & giá</a>. VD giá 199.000đ, 12 tháng giảm 15% → khách trả 2.029.800đ, làm tròn 2.030.000đ.</div></div>
          <label class="switch"><div><div style="font-weight:600">Cho khách tự thanh toán trong ứng dụng</div><div class="hint">Áp dụng cho cửa hàng tự đăng ký (☁ Đám mây). Cửa hàng loại cũ thì bạn gia hạn tay.</div></div><input type="checkbox" id="pOn" ${p.on ? 'checked' : ''}></label>
          <div class="row"><button class="btn pri" id="pSave">${icon('check')}Lưu</button></div></div>`)}
        ${card('Tự động xác nhận tiền về (SePay)', `<p class="small muted">Chưa nối thì khách vẫn quét QR chuyển khoản được, nhưng bạn phải tự bấm <b>Xác nhận</b> ở danh sách bên dưới. Nối <b>SePay</b> (dịch vụ báo biến động số dư, có gói miễn phí) thì tiền về là cửa hàng <b>tự được cộng</b> trong vài giây, kể cả lúc bạn đang ngủ.</p>
          ${p.hookKey && cf.fail && cf.fail.t > (cf.last || 0) ? `<div class="alert bad mt">${icon('alert')}<div class="small"><b>SePay đã gọi lúc ${fmtDateTime(cf.fail.t)} nhưng bị từ chối:</b> ${{nokey: 'SePay chưa gửi API Key. Trong webhook của SePay chọn Kiểu chứng thực = <b>API Key</b> và dán khóa bên dưới.', scheme: 'Kiểu chứng thực chưa đúng. Chọn <b>API Key</b> (không chọn OAuth 2.0).', wrong: 'API Key không khớp. Chép lại khóa bên dưới, dán đè vào SePay (không thừa dấu cách).'}[cf.fail.why] || ''}</div></div>` : ''}
          ${p.hookKey ? `<div class="field mt"><label>Địa chỉ nhận (URL webhook)</label><div class="row nowrap"><input class="input mono" readonly value="${esc(hook)}"><button class="btn" data-cpv="${esc(hook)}">${icon('copy')}Chép</button></div></div>
            <div class="field"><label>API Key</label><div class="row nowrap"><input class="input mono" readonly value="${esc(p.hookKey)}"><button class="btn" data-cpv="${esc(p.hookKey)}">${icon('copy')}Chép</button></div><div class="hint">Giữ bí mật. Lộ thì bấm <b>Đổi khóa</b> rồi cập nhật lại bên SePay.</div></div>
            <ol class="small" style="padding-left:20px;line-height:1.7">
              <li>Đăng ký tại <b>my.sepay.vn</b>, liên kết tài khoản ngân hàng ở trên.</li>
              <li>Vào <b>Tích hợp WebHooks → Thêm webhooks</b>: Sự kiện <b>Có tiền vào</b>; chọn tài khoản ngân hàng; <b>Bỏ qua nếu nội dung giao dịch không có Code thanh toán: Không</b>.</li>
              <li>Gọi đến URL: dán <b>địa chỉ nhận</b> ở trên. Là WebHooks xác thực thanh toán: <b>Đúng</b>.</li>
              <li>Kiểu chứng thực: <b>API Key</b>, dán <b>API Key</b> ở trên. Request Content type: <b>application/json</b>. Bấm <b>Thêm</b>.</li>
              <li>Tự chuyển thử 2.000đ vào tài khoản: dòng mới hiện ở mục <b>Tiền vào tài khoản</b> bên dưới là đã nối xong.</li></ol>
            <div class="row"><button class="btn sm" id="pKey">${icon('refresh', 's')}Đổi khóa</button><button class="btn sm ghost" id="pDrop" style="color:var(--bad)">Ngắt SePay</button></div>`
          : `<div class="row mt"><button class="btn pri" id="pKey">${icon('zap')}Bật tự động xác nhận</button></div>`}`)}
        ${card('Mã thanh toán của khách', d.payments.length ? `<div class="list">${d.payments.map(x => {
          const [t, k] = x.stale ? ['Hết hạn', ''] : PAY_ST[x.status] || [x.status, ''];
          return `<div class="list-item" style="align-items:flex-start"><div class="grow" style="min-width:0">
            <div class="row between"><b class="ellipsis">${esc(x.shopName)}</b><span class="pill ${k}">${t}</span></div>
            <div class="small">${esc(x.planName)} · ${x.months} tháng · <b>${money(x.amount)}</b>${x.got && x.got !== x.amount ? ` · đã nhận ${money(x.got)}` : ''}</div>
            <div class="xs faint mt-s"><span class="mono">${esc(x.code)}</span> · tạo ${fmtDateTime(x.created)}${x.paid ? ' · trả ' + fmtDateTime(x.paid) + (x.via === 'auto' ? ' (tự động)' : x.via === 'admin' ? ' (xác nhận tay)' : '') : ''}${x.until ? ' · hạn đến ' + fmtDate(x.until) : ''}${x.phone ? ' · ' + esc(x.phone) : ''}</div>
            ${x.status === 'pending' || x.status === 'short' ? `<div class="row mt-s"><button class="btn sm pri" data-ok="${esc(x.code)}">${icon('check', 's')}Xác nhận đã nhận tiền</button><button class="btn sm ghost" data-cancel="${esc(x.code)}">Hủy mã</button></div>` : ''}
          </div></div>`;
        }).join('')}</div>` : '<p class="small muted">Chưa có khách nào tạo mã thanh toán.</p>')}
        ${p.hookKey ? card('Tiền vào tài khoản (SePay báo về)', d.tx.length ? `<div class="list">${d.tx.map(t => {
          const [s, k] = TX_ST[t.result] || [t.result, ''];
          return `<div class="list-item" style="align-items:flex-start"><div class="grow" style="min-width:0">
            <div class="row between"><b>+${money(t.amount)}</b><span class="pill ${k}">${s}</span></div>
            <div class="small muted" style="word-break:break-word">${esc(t.content)}</div><div class="xs faint">${fmtDateTime(t.time)}${t.code ? ' · mã ' + esc(t.code) : ''}</div>
            ${t.result === 'unmatched' || t.result === 'dup' ? `<div class="row mt-s"><button class="btn sm pri" data-assign="${esc(t.id)}">${icon('link', 's')}Gán vào mã thanh toán</button><button class="btn sm ghost" data-ign="${esc(t.id)}">Bỏ qua</button></div>` : ''}
          </div></div>`;
        }).join('')}</div>` : '<p class="small muted">Chưa có giao dịch nào được báo về.</p>') : ''}`;
      const cp = b => copyText(b.dataset.cpv).then(() => toast('Đã chép'));
      $$('[data-cpv]', page).forEach(b => b.onclick = () => cp(b));
      const save = async (q, b) => { setBusy(b, true); try { await cloudApi('payConfigSet', {pay: q}); toast('Đã lưu'); await load(); } catch (ex) { toast(ex.message, 'bad', 5000); setBusy(b, false); } };
      $('#pSave', page).onclick = e => {
        const disc = {}; $$('[data-disc]', page).forEach(i => { disc[i.dataset.disc] = Number(i.value) || 0; });
        save({bin: $('#pBin', page).value, acc: $('#pAcc', page).value, accName: $('#pName', page).value, disc, on: $('#pOn', page).checked}, e.currentTarget);
      };
      $('#pKey', page).onclick = async e => {
        if (p.hookKey && !await confirmBox('Đổi khóa mới? Khóa cũ bên SePay sẽ không dùng được nữa, bạn phải dán khóa mới vào SePay.', {ok: 'Đổi khóa'})) return;
        save({newKey: true}, e.currentTarget);
      };
      $('#pDrop', page)?.addEventListener('click', async e => {
        if (await confirmBox('Ngắt tự động xác nhận? Từ giờ bạn phải tự bấm xác nhận khi khách chuyển khoản.', {ok: 'Ngắt', danger: true})) save({dropKey: true}, e.currentTarget);
      });
      $$('[data-ok]', page).forEach(b => b.onclick = async () => {
        const x = d.payments.find(y => y.code === b.dataset.ok);
        if (!await confirmBox(`Xác nhận đã nhận <b>${money(x.amount)}</b> của <b>${esc(x.shopName)}</b> (nội dung ${esc(x.code)})? Cửa hàng sẽ được cộng ${x.months} tháng: ${esc(x.planName)}.`, {ok: 'Đã nhận tiền'})) return;
        setBusy(b, true);
        try { const r = await cloudApi('payConfirm', {code: x.code}); toast('Đã gia hạn đến ' + fmtDate(r.until)); await load(); } catch (ex) { toast(ex.message, 'bad', 5000); setBusy(b, false); }
      });
      $$('[data-cancel]', page).forEach(b => b.onclick = async () => {
        if (!await confirmBox('Hủy mã thanh toán này? (Khách chuyển tiền với mã này trong 30 ngày vẫn được tự cộng)', {ok: 'Hủy mã'})) return;
        try { await cloudApi('payCancel', {code: b.dataset.cancel}); await load(); } catch (ex) { toast(ex.message, 'bad', 5000); }
      });
      $$('[data-assign]', page).forEach(b => b.onclick = async () => {
        const code = await promptBox('Gán khoản tiền vào mã thanh toán', {label: 'Mã thanh toán (QD…)', placeholder: 'QDABC234', ok: 'Gán & gia hạn',
          hint: 'Xem mã ở danh sách <b>Mã thanh toán của khách</b> (hỏi khách tên cửa hàng). Cửa hàng được gia hạn ngay.'});
        if (!code) return;
        setBusy(b, true);
        const gan = force => cloudApi('payConfirm', {code, tx: b.dataset.assign, force});
        try {
          let r;
          try { r = await gan(); } catch (ex) {
            if (!/^Tiền chưa đủ/.test(ex.message)) throw ex;
            if (!await confirmBox(`${esc(ex.message)}.<br>Vẫn gia hạn đủ thời gian cho cửa hàng này?`, {danger: true, ok: 'Vẫn gia hạn'})) return setBusy(b, false);
            r = await gan(1);
          }
          toast('Đã gia hạn đến ' + fmtDate(r.until)); await load();
        } catch (ex) { toast(ex.message, 'bad', 5000); setBusy(b, false); }
      });
      $$('[data-ign]', page).forEach(b => b.onclick = async () => { try { await cloudApi('txIgnore', {id: b.dataset.ign}); await load(); } catch (ex) { toast(ex.message, 'bad', 5000); } });
    } catch (e) { if (page.isConnected) page.innerHTML = `<div class="card empty">${icon('alert', 'xl')}<h3>Không tải được</h3><p>${esc(e.message)}</p></div>`; }
    finally { setBusy(btn, false); }
  }
  await load();
}

// ================================================================ nhật ký
async function pLogs(page, top) {
  refreshBtn(top, btn => load(btn));
  page.innerHTML = `<div class="card"><div class="card-body">${'<div class="skel mb" style="height:16px"></div>'.repeat(10)}</div></div>`;
  async function load(btn) {
    setBusy(btn, true);
    try {
      const {logs} = await api('logs', {limit: 300});
      page.innerHTML = logs.length ? `<div class="card adm-table"><table class="table"><thead><tr><th>Thời gian</th><th>Hoạt động</th><th>Cửa hàng</th><th>Chi tiết</th></tr></thead><tbody>
        ${logs.map(l => `<tr style="cursor:default"><td class="small muted" style="white-space:nowrap">${fmtDateTime(l.time)}</td><td><b>${esc(l.action)}</b></td><td>${esc(l.shop)}</td><td class="small muted">${esc(l.detail)}</td></tr>`).join('')}
        </tbody></table></div>` : `<div class="card empty">${icon('file', 'xl')}<h3>Chưa có nhật ký</h3></div>`;
    } catch (e) { page.innerHTML = `<div class="card empty">${icon('alert', 'xl')}<h3>Không tải được</h3><p>${esc(e.message)}</p></div>`; }
    finally { setBusy(btn, false); }
  }
  await load();
}

// ================================================================ trợ lý trả lời khách
async function pBot(page, top) {
  refreshBtn(top, btn => load(btn));
  page.innerHTML = '<div class="card"><div class="card-body"><div class="skel" style="height:160px"></div></div></div>';
  const ve = d => {
    const cho = d.leads.filter(l => !l.xong).length;
    page.innerHTML = `<div style="max-width:860px">
      ${card(`Khách cần gọi lại${cho ? ` <span class="pill bad">${cho}</span>` : ''}`, d.leads.length ? `<div class="list">${d.leads.map(l => `<div class="list-item" style="align-items:flex-start;${l.xong ? 'opacity:.55' : ''}">
          <div class="grow"><b>${esc(l.name || 'Khách')}</b>${l.shop ? ` · ${esc(l.shop)}` : ''} <span class="xs faint">${fmtDateTime(l.t)}</span>
            ${l.note ? `<div class="small">${esc(l.note)}</div>` : ''}
            ${l.hoi?.length ? `<details class="small muted"><summary>Xem đoạn chat</summary><div style="white-space:pre-wrap">${esc(l.hoi.join('\n'))}</div></details>` : ''}
            <div class="row mt-s"><a class="btn sm pri" href="tel:${esc(l.phone.replace(/[^\d+]/g, ''))}">${icon('phone', 's')}${esc(l.phone)}</a>
              <button class="btn sm" data-xong="${esc(l.id)}">${icon('check', 's')}${l.xong ? 'Chưa xong' : 'Đã gọi'}</button></div></div></div>`).join('')}</div>`
        : '<p class="small muted">Chưa có khách nào để lại số.</p>')}
      ${card('Trợ lý tự trả lời', `<label class="switch"><div><div style="font-weight:600">Bật trợ lý</div><div class="hint">Hiện nút Hỏi trợ lý ở trang đăng nhập và trong app.</div></div><input type="checkbox" id="bOn" ${d.on ? 'checked' : ''}></label>
        <p class="small muted mt-s">${d.ai ? `Hôm nay đã dùng <b>${d.dung}%</b> lượt AI miễn phí. Hết lượt thì ô nhập câu hỏi tự khóa, khách chỉ chọn được câu có sẵn, không phát sinh tiền. 7 giờ sáng tự mở lại.` : 'AI chưa bật trên máy chủ, trợ lý đang dùng câu trả lời soạn sẵn.'}</p>
        <div class="field mt"><label>Dạy thêm cho trợ lý</label><textarea class="input" id="bThem" rows="5" maxlength="4000" style="height:auto;padding:10px 14px" placeholder="VD: Giờ hỗ trợ 8h–21h. Khách ở Cần Thơ có người đến cài tận nơi.">${esc(d.them)}</textarea>
          <div class="hint">Viết như dặn nhân viên. Giá và số GB miễn phí trợ lý tự lấy, không cần ghi. Khách có thể đọc được nội dung này, đừng ghi điều bí mật.</div></div>
        <button class="btn pri" id="bLuu">Lưu</button>`)}
      ${card('Câu trợ lý phải chuyển cho người', d.hoi.length ? `<div class="list">${d.hoi.map(h => `<div class="list-item"><div class="grow small"><b>${esc(h.q)}</b><div class="xs faint">${fmtDateTime(h.t)}</div></div></div>`).join('')}</div>` : '<p class="small muted">Chưa có. Câu khó hoặc khiếu nại sẽ hiện ở đây để bạn xem và dạy thêm.</p>')}</div>`;
    const lam = async (body, btn, xong) => { try { const r = await cloudApi('botAdmin', body); if (xong) toast(xong); if (page.isConnected) ve(r); } catch (e) { toast(e.message, 'bad'); if (btn?.isConnected && btn.type === 'checkbox') btn.checked = !btn.checked; } };
    $('#bOn', page).onchange = e => lam({set: {on: e.target.checked}}, e.target, 'Đã lưu');
    $('#bLuu', page).onclick = e => { setBusy(e.currentTarget, true); lam({set: {them: $('#bThem', page).value}}, null, 'Đã lưu').finally(() => { const b = $('#bLuu', page); if (b) setBusy(b, false); }); };
    $$('[data-xong]', page).forEach(b => b.onclick = () => lam({xong: b.dataset.xong}));
  };
  async function load(btn) {
    setBusy(btn, true);
    try { const d = await cloudApi('botAdmin'); if (page.isConnected) ve(d); }
    catch (e) { page.innerHTML = `<div class="card empty">${icon('alert', 'xl')}<h3>Không tải được</h3><p>${esc(e.message)}</p></div>`; }
    finally { setBusy(btn, false); }
  }
  await load();
}

// ================================================================ tài khoản
async function pAccount(page, top) {
  if (top) refreshBtn(top, async btn => { setBusy(btn, true); await route(); toast('Đã làm mới'); });
  const a = adm.get();
  const appUrl = new URL('./', location.href).href;
  page.innerHTML = `<div style="max-width:760px">
    ${card('Máy chủ quản lý', `<dl class="kv"><dt>URL</dt><dd class="mono small">${esc(a.url)}</dd>
      <dt>Trong ứng dụng</dt><dd>${defaultUrl === a.url ? '<span class="pill ok">Đã gắn vào config.json</span>' : '<span class="pill warn">Chưa gắn vào config.json</span>'}</dd></dl>
      ${defaultUrl === a.url ? '' : `<div class="alert warn mt">${icon('alert')}<div class="small">Ứng dụng của khách chỉ báo về máy chủ có URL trong tệp <code>config.json</code> của trang web ứng dụng. Hãy đặt <code>"licenseServer"</code> bằng URL trên rồi đăng lại trang web.</div></div>`}
      <div class="row mt">${a.sheetUrl ? `<a class="btn" href="${esc(a.sheetUrl)}" target="_blank" rel="noopener">${icon('table')}Mở Google Sheet dữ liệu</a>` : ''}
        <button class="btn" id="copySrv">${icon('copy')}Sao chép mã máy chủ mới nhất</button></div>`)}
    ${card('Ứng dụng của khách', `<p class="small muted">Link ứng dụng cho khách:</p>
      <div class="row nowrap"><input class="input mono" readonly value="${esc(appUrl)}"><button class="btn" id="copyApp">${icon('copy')}Sao chép</button></div>
      <p class="small muted mt">Ứng dụng của khách tự cập nhật. Khi bạn cập nhật máy chủ có mã cửa hàng mới, cửa hàng tự lưu trữ thấy nút <b>Cập nhật</b>: chủ cửa hàng bấm, đăng nhập Google là xong, không phải sao chép mã.</p>`)}
    ${card('Bảo mật', `<div class="list">
      <div class="list-item"><div class="ico-box">${icon('lock')}</div><div class="grow"><b>Đổi mật khẩu quản trị</b><div class="small muted">Các trình duyệt khác đang đăng nhập sẽ phải đăng nhập lại</div></div><button class="btn" id="chPw">Đổi</button></div>
      <div class="list-item"><div class="ico-box">${icon('logout')}</div><div class="grow"><b>Đăng xuất</b><div class="small muted">Trên trình duyệt này</div></div><button class="btn danger" id="out">Đăng xuất</button></div></div>`)}
    <p class="center xs faint">Bảng quản trị · ứng dụng phiên bản ${esc(APP.version)}</p></div>`;
  $('#copySrv').onclick = e => copyServerCode(e.currentTarget);
  $('#copyApp').onclick = () => copyText(appUrl).then(() => toast('Đã sao chép link'));
  $('#out').onclick = async () => { if (await confirmBox('Đăng xuất khỏi bảng quản trị?', {ok: 'Đăng xuất'})) { adm.patch({key: ''}); location.replace('./'); } };
  $('#chPw').onclick = () => {
    const d = dialog({
      title: 'Đổi mật khẩu quản trị',
      body: `<div class="form"><div class="field"><label>Mật khẩu mới</label><input class="input" type="password" id="p1" autocomplete="new-password" autofocus></div>
        <div class="field"><label>Nhập lại</label><input class="input" type="password" id="p2" autocomplete="new-password"></div><div class="hint">Tối thiểu 8 ký tự.</div></div>`,
      actions: [{label: 'Hủy'}, {label: 'Đổi mật khẩu', kind: 'pri', onClick: async () => {
        const p1 = $('#p1', d.body).value;
        if (p1.length < 8) { toast('Tối thiểu 8 ký tự', 'bad'); return false; }
        if (p1 !== $('#p2', d.body).value) { toast('Hai mật khẩu không giống nhau', 'bad'); return false; }
        try { const newKey = await adminKey(p1); await api('adminPassword', {newKey}); adm.patch({key: newKey});
          const het = await cloudApi('adminOut').then(() => 1, () => 0); toast(het ? 'Đã đổi mật khẩu, các máy khác phải đăng nhập lại' : 'Đã đổi mật khẩu. Máy khác có thể còn vào được thêm tối đa 30 phút.', het ? 'ok' : 'warn', 6000); }
        catch (e) { toast(e.message, 'bad'); return false; }
      }}],
    });
  };
}

// ================================================================ khởi động
navigator.serviceWorker?.addEventListener('message', e => { const h = e.data?.go && new URL(e.data.go).hash; if (h) location.hash = h; });
watchUpdates(() => !document.hidden && !!document.querySelector('.overlay'));
async function boot() {
  try { const j = await (await fetch('config.json', {cache: 'no-store'})).json(); defaultUrl = j.licenseServer || ''; CLOUD = j.cloudServer || ''; } catch { defaultUrl = ''; }
  const a = adm.get();
  if (defaultUrl && a.url !== defaultUrl) adm.set({url: defaultUrl}); // máy chủ trong config.json luôn được ưu tiên
  const b = adm.get();
  if (!b.key || !b.url) return authScreen();
  root.innerHTML = `<div style="min-height:100vh;display:grid;place-items:center"><span class="spin" style="color:#2563eb;width:28px;height:28px"></span></div>`;
  try {
    const d = await call('adminLogin', {}, {url: b.url, key: b.key, timeout: 60000});
    FEATURES = withQuota(d.features);
    SRV_VER = d.version || 0;
    adm.patch({sheetUrl: d.sheetUrl});
    shell(); syncAdmSkin();
    if (CLOUD && Date.now() - (+localStorage.getItem('qd_csync') || 0) > 6 * 36e5) { localStorage.setItem('qd_csync', Date.now()); syncCloud(); }
  } catch (e) {
    if (e.auth) { adm.patch({key: ''}); authScreen(e.message); } else authScreen(e.message);
  }
}
boot();
