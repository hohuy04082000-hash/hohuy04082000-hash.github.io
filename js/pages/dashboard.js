// Trang Tổng quan: số liệu, biểu đồ, năng suất từng người đóng
import {$, $$, esc, fmtNum, fmtDur, fmtMB, fmtBytes, fmtTime, relDay, TYPES} from '../util.js';
import {icon, setBusy} from '../ui.js';
import {call} from '../api.js';
import {openDetail} from './orders.js';
import {license} from '../license.js';
import {vendorButtons} from '../main.js';
import {pendCard, events as pendEvents} from '../pending.js';
import {session, isOwner} from '../store.js';
import {labelColor, marksOn} from '../labels.js';

/** 8 đơn quay mới nhất. Ảnh bàn giao không phải đơn quay (có mục riêng ở trang Đơn hàng): lẫn vào thì lấy riêng từng loại đơn */
async function newest(first) {
  if (!first.items.some(it => it.type === 'giao')) return first.items;
  const l = await Promise.all(Object.keys(TYPES).map(type => call('list', {type, limit: 8}, {timeout: 60000})));
  return l.flatMap(d => d.items).sort((a, b) => b.start - a.start).slice(0, 8);
}

let cache = null; // {at, stats, recent, storage}

export function render(page, {topRight, go}) {
  if (!license.feature('dashboard')) {
    page.innerHTML = `<div class="card empty" style="max-width:560px;margin:24px auto">${icon('lock', 'xl')}<h3>Tổng quan chưa có trong gói hiện tại</h3>
      <p>Biểu đồ số đơn, năng suất từng người đóng và dung lượng lưu trữ có ở gói cao hơn. Liên hệ nhà cung cấp để nâng gói.</p><div class="row" style="justify-content:center">${vendorButtons()}</div></div>`;
    return;
  }
  topRight.innerHTML = `<select class="input sm" id="days" style="width:auto"><option value="7">7 ngày</option><option value="30" selected>30 ngày</option><option value="90">90 ngày</option></select>`;
  let days = 30;
  $('#days').value = String(cache?.days || 30);
  days = +$('#days').value;
  $('#days').onchange = e => { days = +e.target.value; load(true); };

  async function load(force, btn, quiet) {
    const who = session.get()?.key || '';
    if (cache && cache.who !== who) cache = null;
    if (!force && cache && Date.now() - cache.at < 60000 && cache.days === days) return draw(cache);
    if (!cache) page.innerHTML = skeleton();
    setBusy(btn, true);
    try {
      // tự làm mới mỗi phút: chưa có đơn nào mới hay bị sửa thì thôi
      const day = new Date().getDate(), old = quiet && cache && cache.days === days && cache.day === day ? cache : null;
      const first = await call('list', {limit: 8, rev: old?.rev || ''}, {timeout: 60000});
      if (first.same && old) { old.at = Date.now(); return; }
      const [stats, recent, storage] = await Promise.all([
        call('stats', {days}, {timeout: 60000}),
        newest(first),
        call('settings', {}, {timeout: 60000}).catch(() => ({})),
      ]);
      cache = {at: Date.now(), day, rev: first.rev || '', days, who, stats, recent, storage};
      if (page.isConnected) draw(cache);
    } catch (e) {
      if (page.isConnected) page.innerHTML = `<div class="card empty">${icon('wifi-off', 'xl')}<h3>Không tải được số liệu</h3><p>${esc(e.message)}</p><button class="btn pri" id="retry">${icon('refresh')}Thử lại</button></div>`;
      $('#retry', page)?.addEventListener('click', () => load(true));
    } finally { setBusy(btn, false); }
  }

  function draw({stats: s, recent, storage}) {
    page.innerHTML = `<div id="pendBox">${pendCard()}</div>
      <div class="grid grid-4">
        ${kpi('calendar', 'Hôm nay', fmtNum(s.today), `đơn đã quay · TB ${fmtDur(s.avgSeconds)}/đơn`)}
        ${kpi('chart', '7 ngày qua', fmtNum(s.week), `trung bình ${fmtNum(Math.round(s.week / 7))} đơn/ngày`)}
        ${kpi('package', 'Tháng này', fmtNum(s.month), `tổng ${fmtNum(s.total)} video đã lưu`)}
        ${s.handover ? kpi('truck', 'Bàn giao ĐVVC hôm nay', fmtNum(s.handover.today), `7 ngày: ${fmtNum(s.handover.week)} · tháng: ${fmtNum(s.handover.month)} ảnh`)
          : kpi('clock', 'Thời gian đóng TB', fmtDur(s.avgSeconds), 'mỗi đơn')}
      </div>
      <div class="grid mt grid-21">
        <div class="card"><div class="card-head"><h3 class="grow">Số đơn mỗi ngày</h3><span class="small muted">${days} ngày gần nhất</span></div>
          <div class="card-body">${chart(s.byDay)}</div></div>
        <div class="card"><div class="card-head"><h3 class="grow">Kho lưu trữ</h3>${storage.folderUrl ? `<a class="btn sm" href="${esc(storage.folderUrl)}" target="_blank" rel="noopener">${icon('folder', 's')}Mở</a>` : ''}</div>
          <div class="card-body col">
            <div><div class="kpi" style="padding:0"><div class="val" style="font-size:26px">${fmtMB(s.totalMB)}</div><div class="sub">video của ứng dụng</div></div></div>
            <div class="list">
              ${mini('undo', 'Hàng hoàn', s.returns)}
              <a class="list-item" href="#/don-hang?flag=*" style="color:inherit;text-decoration:none"><div class="ico-box flag-on">${icon('flag')}</div><div class="grow">Đơn gắn cờ</div><b>${fmtNum(s.flagged)}</b></a>
              ${Object.entries(s.byFlag || {}).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, c]) => `<a class="list-item" href="#/don-hang?flag=${encodeURIComponent(n)}" style="color:inherit;text-decoration:none;padding-left:52px"><span class="flag-chip" style="--c:${labelColor(n)}">${esc(n)}</span><div class="grow"></div><b>${fmtNum(c)}</b></a>`).join('')}
              ${marksOn() ? `<a class="list-item" href="#/don-hang?mark=any" style="color:inherit;text-decoration:none"><div class="ico-box" style="color:#f59e0b">${icon('star')}</div><div class="grow">Đơn đã đánh dấu</div><b>${fmtNum(s.marked || 0)}</b></a>` : ''}
              ${mini('check-square', 'Kiểm hàng', s.byType?.kiem || 0)}
            </div>
          </div></div>
      </div>
      <div class="grid mt grid-11">
        ${isOwner() && (s.byBranch || []).some(b => b.name !== '-') ? `<div class="card"><div class="card-head"><h3 class="grow">Theo chi nhánh</h3></div>
          <table class="table"><thead><tr><th>Chi nhánh</th><th class="num">Hôm nay</th><th class="num">Tổng</th><th class="num">TB / đơn</th></tr></thead><tbody>
            ${s.byBranch.map(b => `<tr style="cursor:default"><td><b>${b.name === '-' ? 'Cửa hàng chính' : esc(b.name)}</b></td><td class="num">${fmtNum(b.today)}</td><td class="num">${fmtNum(b.n)}</td><td class="num">${fmtDur(b.avgSeconds)}</td></tr>`).join('')}
          </tbody></table></div>` : ''}
        ${s.byStaff ? `<div class="card"><div class="card-head"><h3 class="grow">Năng suất theo người đóng</h3></div>
          ${s.byStaff.length ? `<table class="table"><thead><tr><th>Người đóng</th><th class="num">Hôm nay</th><th class="num">Tổng</th><th class="num">TB / đơn</th></tr></thead><tbody>
            ${s.byStaff.map(b => `<tr style="cursor:default"><td><b>${b.name === '-' ? '<span class="muted">Chưa gán</span>' : esc(b.name)}</b></td><td class="num">${fmtNum(b.today)}</td><td class="num">${fmtNum(b.n)}</td><td class="num">${fmtDur(b.avgSeconds)}</td></tr>`).join('')}
          </tbody></table>` : `<div class="empty small">Chưa có dữ liệu</div>`}</div>` : ''}
        <div class="card"><div class="card-head"><h3 class="grow">Đơn mới nhất</h3><a class="btn sm" href="#/don-hang">Xem tất cả</a></div>
          <div class="card-body" style="padding-top:4px;padding-bottom:4px"><div class="list">
          ${recent.length ? recent.map((it, i) => `<div class="list-item" data-i="${i}" style="cursor:pointer"><div class="ico-box">${icon('play')}</div>
            <div class="grow"><div class="mono ellipsis" style="font-weight:650">${esc(it.code)}</div><div class="xs faint">${fmtTime(it.start)} · ${relDay(it.start)}${it.staff ? ' · ' + esc(it.staff) : ''}</div></div>
            <span class="small muted">${fmtDur(it.seconds)}</span></div>`).join('') : '<div class="empty small">Chưa có đơn nào</div>'}
          </div></div></div>
      </div>`;
    $$('[data-i]', page).forEach(r => r.onclick = () => openDetail(recent[+r.dataset.i], () => { cache = null; }));
  }
  load(false);
  // tự làm mới số liệu khi quay lại ứng dụng / mỗi phút
  const onRefresh = e => { if (e.detail?.force) e.detail.wait(load(true)); else if (!document.querySelector('.overlay')) load(true, null, true); };
  window.addEventListener('qd:refresh', onRefresh);
  const onPend = () => { const b = $('#pendBox', page); if (b) b.innerHTML = pendCard(); };
  pendEvents.addEventListener('change', onPend);
  return () => { window.removeEventListener('qd:refresh', onRefresh); pendEvents.removeEventListener('change', onPend); };
}

const kpi = (ic, label, val, sub) => `<div class="card kpi"><div class="label small muted">${icon(ic, 's')}${label}</div><div class="val">${val}</div><div class="sub">${sub}</div></div>`;
const mini = (ic, label, n, cls = '') => `<div class="list-item"><div class="ico-box ${cls === 'flag' ? 'flag-on' : ''}">${icon(ic)}</div><div class="grow">${label}</div><b>${fmtNum(n)}</b></div>`;

function chart(data) {
  const W = 720, H = 220, pl = 32, pb = 26, pt = 10;
  const max = Math.max(4, ...data.map(d => d.n));
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  const bw = (W - pl) / data.length;
  const y = v => pt + (H - pt - pb) * (1 - v / top);
  const grid = [0, .25, .5, .75, 1].map(k => `<line class="gl" x1="${pl}" x2="${W}" y1="${y(top * k)}" y2="${y(top * k)}"/><text class="axis" x="${pl - 6}" y="${y(top * k) + 4}" text-anchor="end">${Math.round(top * k)}</text>`).join('');
  const every = Math.ceil(data.length / 10);
  const bars = data.map((d, i) => {
    const x = pl + i * bw + bw * .18, w = bw * .64, yy = y(d.n);
    const [yr, m, dd] = d.d.split('-');
    return `<rect class="bar" x="${x}" y="${yy}" width="${w}" height="${Math.max(0, H - pb - yy)}" rx="${Math.min(4, w / 3)}"><title>${dd}/${m}/${yr}: ${d.n} đơn</title></rect>` +
      (i % every === 0 || i === data.length - 1 ? `<text class="axis" x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${dd}/${m}</text>` : '');
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Số đơn mỗi ngày">${grid}${bars}</svg>`;
}

function skeleton() {
  return `<div class="grid grid-4">${'<div class="card kpi"><div class="skel" style="height:14px;width:50%"></div><div class="skel mt-s" style="height:30px;width:40%"></div></div>'.repeat(4)}</div>
    <div class="card mt card-body"><div class="skel" style="height:220px"></div></div>`;
}
