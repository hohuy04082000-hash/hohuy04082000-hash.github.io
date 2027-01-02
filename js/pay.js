// Mua bộ nhớ (hoặc gia hạn gói, với cửa hàng còn theo gói cũ) ngay trong ứng dụng: chọn gói + số tháng -> quét mã QR chuyển khoản -> tự gia hạn khi tiền về
import {esc, copyText, fmtBytes} from './util.js';
import {icon, toast, dialog, setBusy} from './ui.js';
import {call} from './api.js';
import {session, isStaff} from './store.js';
import {license, voHan} from './license.js';

const money = n => Number(n || 0).toLocaleString('vi-VN') + 'đ';
const fmtD = ms => new Date(ms).toLocaleDateString('vi-VN');
const FEAT = f => [f.maxStations != null && voHan(f.maxStations) ? 'Không giới hạn camera' : `${f.maxStations ?? '?'} camera/thiết bị`, f.maxDevices != null && voHan(f.maxDevices) ? 'Không giới hạn thiết bị' : `${f.maxDevices ?? '?'} thiết bị`, f.maxOrders > 0 && `${(+f.maxOrders).toLocaleString('vi-VN')} đơn/tháng`, f.maxGB > 0 && `${f.maxGB} GB/tháng`, f.ipCamera && 'Camera IP', f.export && 'Xuất Excel', f.audio && 'Ghi âm'].filter(Boolean).join(' · ');

/** Có cho cửa hàng này tự thanh toán trong ứng dụng không */
export const canPay = () => {
  const m = license.mem;
  return !!(session.get()?.cloud && license.lic?.payOn) && (!m || !!(m.sell && !m.unl && !(m.paid && !m.until))); // bộ nhớ không giới hạn hoặc được cấp vĩnh viễn: không có gì để mua
};
export const gbTxt = gb => Number(gb).toLocaleString('vi-VN') + ' GB';
/** Chứa được khoảng bao nhiêu video 1 phút (trung bình 9 MB mỗi phút), làm tròn cho dễ đọc */
const chua = gb => { const n = gb * 1000 / 9, k = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return (Math.round(n / k) * k).toLocaleString('vi-VN'); };

export async function openPay() {
  if (isStaff()) return toast(license.mem ? 'Báo quản lý cửa hàng để mua thêm bộ nhớ' : 'Báo quản lý cửa hàng để gia hạn', 'info', 4000);
  let poll = 0, info = null, sel = {plan: '', months: 1};
  const d = dialog({title: license.mem ? 'Mua bộ nhớ' : 'Gia hạn / nâng cấp gói', size: 'mid', body: '<div class="skel" style="height:220px"></div>', onClose: () => clearInterval(poll)});
  const B = d.body;
  try { info = await call('payInfo'); }
  catch (e) { B.innerHTML = `<div class="alert bad">${icon('alert')}<div>${esc(e.message)}</div></div>`; return; }
  if (!info.on) { B.innerHTML = `<p class="muted">Nhà cung cấp chưa bật thanh toán trong ứng dụng. Hãy liên hệ nhà cung cấp.</p>`; return; }
  const M = info.mem || null; // tính theo bộ nhớ
  // mức không hơn phần đang có sẵn, hoặc nhỏ hơn số video đang lưu: không cho chọn (máy chủ cũng chặn)
  const off = x => !M ? '' : x.gb <= Math.max(M.free, M.own || 0) ? 'Bạn đã có sẵn bằng hoặc hơn mức này' : M.used >= x.gb * 1e9 ? `Đang lưu ${fmtBytes(M.used)}, nhiều hơn mức này` : '';
  if (M && (M.unl || !info.plans.some(x => !off(x)))) { B.innerHTML = `<p class="muted">${M.unl ? 'Cửa hàng đang có bộ nhớ không giới hạn, không cần mua thêm.' : 'Không còn mức nào lớn hơn để mua. Hãy liên hệ nhà cung cấp.'}</p>`; return; }
  if (M) { // mua lại mức đang dùng; sắp đầy thì gợi ý mức kế tiếp
    const c = info.plans.find(p => p.id === info.current && !off(p) && M.used < p.gb * 8e8);
    sel.plan = (c || info.plans.find(p => !off(p) && p.gb > M.gb) || info.plans.find(p => !off(p))).id;
  } else sel.plan = info.plans.find(p => p.id === info.current)?.id || info.plans[Math.min(1, info.plans.length - 1)]?.id || '';
  const pending = (info.history || []).find(h => h.status === 'pending' || h.status === 'short');

  /** Đổi sang gói khác khi còn hạn: thời hạn còn lại quy đổi theo giá (giống máy chủ) */
  function conv(p) {
    const cur = M ? M.until && {id: info.current, name: M.curName, price: M.curPrice} : info.plans.find(x => x.id === info.current), left = (info.expires || 0) - Date.now();
    if (!cur || cur.id === p.id || left <= 0 || !cur.price || !p.price) return '';
    const d0 = Math.round(left / 864e5), d1 = Math.round(left * cur.price / p.price / 864e5);
    if (M) return `<div class="alert info mt-s">${icon('info')}<div class="small">Đổi sang <b>${esc(p.name)}</b>: ${d0} ngày còn lại của ${esc(cur.name)} được quy đổi thành <b>${d1} ngày</b> của mức mới (theo giá), rồi cộng thêm thời gian bạn mua.</div></div>`;
    return `<div class="alert info mt-s">${icon('info')}<div class="small">Đổi sang gói <b>${esc(p.name)}</b>: ${d0} ngày còn lại của gói ${esc(cur.name)} được quy đổi thành <b>${d1} ngày</b> gói ${esc(p.name)} (theo giá), rồi cộng thêm thời gian bạn mua.</div></div>`;
  }
  function pick() {
    const p = info.plans.find(x => x.id === sel.plan) || info.plans[0];
    const pr = p.prices.find(x => x.months === sel.months) || p.prices[0];
    B.innerHTML = `
      ${M ? `<p class="small muted">Mọi tính năng đều <b>miễn phí, không giới hạn</b>. Bạn chỉ trả tiền cho chỗ chứa video.</p>
        <p class="small muted">Đang lưu <b>${fmtBytes(M.used)}</b> trên <b>${gbTxt(M.gb)}</b>${M.until ? ` · phần đã mua dùng đến <b>${fmtD(M.until)}</b>, mua tiếp được <b>cộng dồn</b>` : ''}.</p>` : info.expires ? `<p class="small muted">Gói hiện tại: <b>${esc(license.lic?.planName || info.current)}</b> · hạn đến <b>${fmtD(info.expires)}</b>. Thời gian còn lại được <b>cộng dồn</b>.</p>` : ''}
      <div class="field"><label>${M ? 'Chọn mức bộ nhớ' : 'Chọn gói'}</label><div class="list">${info.plans.map(x => `
        <label class="list-item" style="cursor:pointer;${off(x) ? 'opacity:.55;' : ''}${x.id === p.id ? 'border-color:var(--brand);background:var(--brand-50)' : ''}">
          <input type="radio" name="pl" value="${esc(x.id)}" ${x.id === p.id ? 'checked' : ''} ${off(x) ? 'disabled' : ''} style="width:18px;height:18px">
          <div class="grow"><b>${esc(x.name)}</b>${x.id === info.current && (!M || M.until) ? ' <span class="pill blue">Đang dùng</span>' : ''}<div class="xs muted">${M ? off(x) || `Chứa khoảng ${chua(x.gb)} video 1 phút` : esc(FEAT(x.features))}</div></div>
          <b class="nowrap">${money(x.price)}<span class="xs muted">/tháng</span></b></label>`).join('')}</div></div>
      <div class="field"><label>Thời gian</label><div class="seg" style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px">${p.prices.map(x => `
        <button class="btn ${x.months === pr.months ? 'pri' : ''}" data-m="${x.months}" style="flex-direction:column;height:auto;padding:8px 4px;gap:2px">
          <b>${x.months} tháng</b>${x.off ? `<span class="xs">-${x.off}%</span>` : ''}</button>`).join('')}</div></div>
      <div class="card" style="padding:14px 16px;margin-top:6px"><div class="row between"><span class="muted">Tổng tiền</span><b style="font-size:22px">${money(pr.amount)}</b></div></div>
      ${conv(p)}
      ${pending ? `<p class="xs muted mt-s">Bạn có mã ${esc(pending.code)} ${pending.status === 'short' ? `còn thiếu ${money(pending.amount - pending.got)}` : `đang chờ chuyển khoản (${money(pending.amount)})`}. <a href="#" data-old>Mở lại mã này</a></p>` : ''}
      <button class="btn pri lg mt" id="pGo" style="width:100%">${icon('qr')}Thanh toán ${money(pr.amount)}</button>`;
    B.querySelectorAll('[name=pl]').forEach(r => r.onchange = () => { sel.plan = r.value; pick(); });
    B.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { sel.months = Number(b.dataset.m); pick(); });
    B.querySelector('[data-old]')?.addEventListener('click', e => { e.preventDefault(); sel = {plan: pending.plan, months: pending.months}; go(); });
    B.querySelector('#pGo').onclick = go;
  }
  async function go() {
    const btn = B.querySelector('#pGo');
    setBusy(btn, true);
    try { show((await call('payCreate', sel)).pay); }
    catch (e) { toast(e.message, 'bad', 5000); setBusy(btn, false); }
  }
  function show(p) {
    let img = '';
    try { const q = window.qrcode(0, 'M'); q.addData(p.qr); q.make(); img = q.createDataURL(6, 2); } catch { /* không vẽ được QR */ }
    const row = (k, v, c, cp = v) => `<div class="list-item"><div class="grow small"><div class="muted xs">${k}</div><b class="${c || ''}" style="word-break:break-all">${esc(v)}</b></div><button class="btn sm" data-cp="${esc(cp)}">${icon('copy', 's')}Chép</button></div>`;
    B.innerHTML = `
      <div class="center"><div style="display:inline-block;background:#fff;padding:10px;border-radius:14px;box-shadow:var(--shadow-1, 0 1px 4px #0002)">
        ${img ? `<img src="${img}" alt="Mã QR chuyển khoản" id="pQr" style="width:230px;height:230px;image-rendering:pixelated;display:block">` : ''}</div>
        <div class="small muted mt-s">Mở app ngân hàng → <b>Quét QR</b>. Số tiền và nội dung đã điền sẵn.</div>
        ${/Android|iPhone|iPad|iPod/.test(navigator.userAgent) ? `<div class="xs muted mt-s">Chuyển khoản bằng chính điện thoại này? Bấm <b>Lưu ảnh QR</b>, rồi trong app ngân hàng chọn Quét QR → <b>chọn ảnh</b> vừa lưu.</div>` : ''}
        ${img ? `<a class="btn sm mt-s" id="pSave" href="${img}" download="thanh-toan-${esc(p.code)}.png">${icon('download', 's')}Lưu ảnh QR</a>` : ''}</div>
      <div class="list mt">${row(p.need < p.amount ? 'Số tiền còn thiếu' : 'Số tiền', money(p.need ?? p.amount), '', String(p.need ?? p.amount))}${row('Nội dung chuyển khoản', p.note, 'mono')}${row('Số tài khoản · ' + p.bank, p.acc, 'mono')}
        <div class="list-item"><div class="grow small"><div class="muted xs">Chủ tài khoản</div><b>${esc(p.accName)}</b></div></div></div>
      ${p.need < p.amount ? `<div class="alert info mt">${icon('info')}<div class="small">Đã nhận <b>${money(p.got)}</b> trên tổng ${money(p.amount)}. Chuyển nốt <b>${money(p.need)}</b> là ${M ? 'có thêm bộ nhớ' : 'được gia hạn'}.</div></div>` : ''}
      <div class="alert warn mt">${icon('alert')}<div class="small">Chuyển <b>đúng số tiền</b> và giữ nguyên nội dung <b class="mono">${esc(p.note)}</b> để hệ thống nhận ra đơn của bạn.</div></div>
      <div class="alert info mt" id="pSt">${icon('clock')}<div class="grow small"><b>Đang chờ tiền về…</b><div class="muted">${p.auto ? `Tiền về là ${M ? 'bộ nhớ <b>tự tăng</b>' : 'ứng dụng <b>tự gia hạn</b>'} ngay, thường trong 1 phút. Có thể đóng cửa sổ này.` : `Nhà cung cấp sẽ xác nhận và ${M ? 'mở thêm bộ nhớ' : 'gia hạn'} cho bạn sau khi nhận được tiền.`}</div>
        <div class="xs muted mt-s">${esc(p.planName)} · ${p.months} tháng · mã ${esc(p.code)}</div></div></div>`;
    B.querySelectorAll('[data-cp]').forEach(b => b.onclick = () => copyText(b.dataset.cp).then(() => toast('Đã chép')));
    B.scrollTop = 0; const dl = d.el.querySelector('.dialog'); if (dl) dl.scrollTop = 0;
    clearInterval(poll);
    const tick = async () => {
      if (!B.isConnected) return clearInterval(poll);
      try {
        const {pay} = await call('payStatus', {code: p.code}, {timeout: 20000});
        if (pay.status === 'paid') { clearInterval(poll); done(pay); }
        else if (pay.status === 'short') B.querySelector('#pSt').innerHTML = `${icon('alert')}<div class="grow small"><b>Đã nhận ${money(pay.got)}, còn thiếu ${money(pay.amount - pay.got)}</b><div class="muted">Chuyển thêm số còn thiếu với cùng nội dung <b class="mono">${esc(p.note)}</b>.</div></div>`;
      } catch { /* mạng chập chờn: thử lại lần sau */ }
    };
    poll = setInterval(tick, 4000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  }
  async function done(pay) {
    B.innerHTML = `<div class="empty" style="padding:18px 0">${icon('check', 'xl')}<h2 class="mt-s">Thanh toán thành công</h2>
      <p class="mt-s">${M ? 'Đã mua' : 'Đã gia hạn'} <b>${pay.months} tháng</b>${M ? ' bộ nhớ' : ''}${pay.until ? `, dùng đến <b>${fmtD(pay.until)}</b>` : ''}. Cảm ơn bạn!</p>
      <button class="btn pri mt" data-ok>Xong</button></div>`;
    B.querySelector('[data-ok]').onclick = d.close;
    await license.check().catch(() => {});
  }
  pick();
}
