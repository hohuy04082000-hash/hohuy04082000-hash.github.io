// Trang Tổng quan: số liệu, biểu đồ, năng suất từng người đóng
import {$, $$, esc, fmtNum, fmtDur, fmtMB} from '../util.js';
import {icon, setBusy} from '../ui.js';
import {call} from '../api.js';
import {license} from '../license.js';
import {vendorButtons} from '../main.js';
import {pendCard, events as pendEvents} from '../pending.js';
import {session, isOwner} from '../store.js';
import {labelColor, marksOn} from '../labels.js';

let cache = null; // {at, stats, storage, br: số liệu riêng từng chi nhánh}

export function render(page, {topRight, go}) {
  if (!license.feature('dashboard')) {
    page.innerHTML = `<div class="card empty" style="max-width:560px;margin:24px auto">${icon('lock', 'xl')}<h3>Tổng quan chưa có trong gói hiện tại</h3>
      <p>Biểu đồ số đơn, năng suất từng người đóng và dung lượng lưu trữ có ở gói cao hơn. Liên hệ nhà cung cấp để nâng gói.</p><div class="row" style="justify-content:center">${vendorButtons()}</div></div>`;
    return;
  }
  topRight.innerHTML = '';
  let days = cache?.days || 30;

  async function load(force, btn, quiet) {
    const who = session.get()?.key || '';
    if (cache && cache.who !== who) cache = null;
    if (!force && cache && Date.now() - cache.at < 60000 && cache.days === days) return draw(cache);
    if (!cache) page.innerHTML = skeleton();
    setBusy(btn, true);
    try {
      // tự làm mới mỗi phút: chưa có đơn nào mới hay bị sửa thì thôi
      const day = new Date().getDate(), old = quiet && cache && cache.days === days && cache.day === day ? cache : null;
      const first = await call('list', {limit: 1, rev: old?.rev || ''}, {timeout: 60000});
      if (first.same && old) { old.at = Date.now(); return; }
      const [stats, storage] = await Promise.all([
        call('stats', {days}, {timeout: 60000}),
        call('settings', {}, {timeout: 60000}).catch(() => ({})),
      ]);
      cache = {at: Date.now(), day, rev: first.rev || '', days, who, stats, storage, br: cache?.who === who ? cache.br : null};
      if (page.isConnected) { draw(cache); loadBranches(cache); }
    } catch (e) {
      if (page.isConnected) page.innerHTML = `<div class="card empty">${icon('wifi-off', 'xl')}<h3>Không tải được số liệu</h3><p>${esc(e.message)}</p><button class="btn pri" id="retry">${icon('refresh')}Thử lại</button></div>`;
      $('#retry', page)?.addEventListener('click', () => load(true));
    } finally { setBusy(btn, false); }
  }

  function draw({stats: s, storage}) {
    const giao = s.handover?.total || 0, hoan = s.returns || 0, kiem = s.byType?.kiem || 0;
    const flags = Object.entries(s.byFlag || {}).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const br = branchList(s);
    page.innerHTML = `<div id="pendBox">${pendCard()}</div>
      <div class="grid grid-4">
        ${kpi('calendar', 'Hôm nay', fmtNum(s.today), 'đơn đã quay')}
        ${kpi('chart', '7 ngày qua', fmtNum(s.week), `trung bình ${fmtNum(Math.round(s.week / 7))} đơn/ngày`)}
        ${kpi('package', 'Tháng này', fmtNum(s.month), 'đơn đã quay')}
        ${s.handover ? kpi('truck', 'Bàn giao hôm nay', fmtNum(s.handover.today), `tháng này ${fmtNum(s.handover.month)} ảnh`)
          : kpi('video', 'Tất cả', fmtNum(s.total), 'video đã lưu')}
      </div>
      ${br.length ? `${sec('Chi nhánh', `<span class="small muted">${br.length} chi nhánh${br.length > 1 ? '<span class="only-s">&nbsp;· vuốt ngang để xem</span>' : ''}</span>`)}<div id="brBox"></div>${sec('Toàn cửa hàng')}` : ''}
      <div class="ov-top">
        <div class="card"><div class="card-head"><h3 class="grow">Số đơn mỗi ngày</h3>
          <select class="input sm" id="days" aria-label="Số ngày trên biểu đồ" style="width:auto">${[7, 30, 90].map(n => `<option value="${n}" ${n === days ? 'selected' : ''}>${n} ngày</option>`).join('')}</select></div>
          <div class="card-body" id="chartBox"></div></div>
        <div class="ov-side">
          <div class="card kpi"><div class="label small muted">${icon('drive', 's')}<span class="grow">Kho lưu trữ</span>${storage.folderUrl ? `<a class="btn sm" href="${esc(storage.folderUrl)}" target="_blank" rel="noopener">${icon('folder', 's')}Mở</a>` : ''}</div>
            <div class="val">${fmtMB(s.totalMB)}</div><div class="sub">${fmtNum(s.total)} video${giao ? ` · ${fmtNum(giao)} ảnh` : ''}</div></div>
          ${kpi('clock', 'Thời gian đóng', fmtDur(s.avgSeconds), 'trung bình mỗi đơn')}
        </div>
      </div>
      ${sec('Theo loại đơn')}
      <div class="tiles">
        ${tile('video', 'Đóng hàng', s.total - hoan - kiem, '?type=dong')}
        ${tile('undo', 'Hoàn hàng', hoan, '?type=hoan')}
        ${tile('check-square', 'Kiểm hàng', kiem, '?type=kiem')}
        ${s.handover ? tile('image', 'Ảnh bàn giao', giao, '?type=giao') : ''}
      </div>
      ${sec('Cần theo dõi')}
      <div class="tiles">
        ${tile('flag', 'Đơn gắn cờ', s.flagged, '?flag=*', 'var(--bad)')}
        ${marksOn() ? tile('star', 'Đã đánh dấu', s.marked || 0, '?mark=any', '#f59e0b') : ''}
        ${flags.map(([n, c]) => tile('tag', esc(n), c, '?flag=' + encodeURIComponent(n), labelColor(n))).join('')}
      </div>
      ${s.byStaff ? people(s.byStaff) : ''}
`;
    $('#days', page).onchange = e => { days = +e.target.value; load(true); };
    drawBranches();
    chartBox = $('#chartBox', page); byDay = s.byDay; drawChart();
  }
  // ---- mỗi chi nhánh một khung: máy tính hiện 4 khung cùng lúc, điện thoại lướt ngang từng khung
  const branchList = s => {
    if (!isOwner()) return [];
    const had = s.byBranch || [], names = (session.get()?.branches || []).map(b => b.branch).filter(n => !had.some(b => b.name === n));
    return names.length || had.some(b => b.name !== '-') ? [...had, ...names.map(name => ({name, n: 0, today: 0, avgSeconds: 0}))] : []; // chi nhánh chưa có đơn cũng hiện
  };
  function drawBranches() {
    const box = $('#brBox', page);
    if (!box || !cache) return;
    const list = branchList(cache.stats), at = $('.brs', box)?.scrollLeft ?? brAt;
    box.innerHTML = `<div class="brs" style="--n:${Math.min(4, list.length)}">${list.map(b => branchCard(b, cache.br?.[b.name])).join('')}</div>
      ${list.length > 1 ? `<div class="dots">${list.map((b, i) => `<button type="button" data-dot="${i}" aria-label="Xem chi nhánh ${i + 1}"></button>`).join('')}</div>` : ''}`;
    const row = $('.brs', box), dots = $$('[data-dot]', box), kids = [...row.children];
    const mark = () => {
      brAt = row.scrollLeft;
      const end = row.scrollLeft + row.clientWidth >= row.scrollWidth - 4;
      const on = end ? kids.length - 1 : kids.reduce((x, k, i) => Math.abs(k.offsetLeft - row.offsetLeft - brAt) < Math.abs(kids[x].offsetLeft - row.offsetLeft - brAt) ? i : x, 0);
      dots.forEach((d, i) => d.classList.toggle('on', i === on));
    };
    dots.forEach((d, i) => d.onclick = () => row.scrollTo({left: kids[i].offsetLeft - row.offsetLeft, behavior: 'smooth'}));
    row.addEventListener('scroll', mark, {passive: true});
    row.scrollLeft = at; mark();
    box.firstElementChild.classList.toggle('more', row.scrollWidth > row.clientWidth + 4);
  }
  let brAt = 0;
  /** Số liệu riêng từng chi nhánh; tải sau để trang hiện ngay */
  async function loadBranches(c) {
    const list = branchList(c.stats).slice(0, 20);
    if (!list.length) return;
    const got = await Promise.all(list.map(b => call('stats', {days: 7, branch: b.name}, {timeout: 60000}).catch(() => null)));
    if (cache !== c) return;
    c.br = {...c.br, ...Object.fromEntries(list.map((b, i) => [b.name, got[i]]).filter(x => x[1]))};
    if (page.isConnected) drawBranches();
  }
  // vẽ đúng bề rộng của ô để chữ không bị thu nhỏ trên điện thoại
  let chartBox = null, byDay = [], chartW = 0;
  function drawChart() {
    if (!chartBox?.isConnected) return;
    const st = getComputedStyle(chartBox), w = Math.floor(chartBox.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight));
    if (w > 0) { chartW = w; chartBox.innerHTML = chart(byDay, w); }
  }
  const onResize = () => { if (chartBox?.isConnected && Math.abs(chartBox.clientWidth - chartW) > 60) drawChart(); };
  window.addEventListener('resize', onResize);
  load(false);
  // tự làm mới số liệu khi quay lại ứng dụng / mỗi phút
  const onRefresh = e => { if (e.detail?.force) e.detail.wait(load(true)); else if (!document.querySelector('.overlay')) load(true, null, true); };
  window.addEventListener('qd:refresh', onRefresh);
  const onPend = () => { const b = $('#pendBox', page); if (b) b.innerHTML = pendCard(); };
  pendEvents.addEventListener('change', onPend);
  return () => { window.removeEventListener('resize', onResize); window.removeEventListener('qd:refresh', onRefresh); pendEvents.removeEventListener('change', onPend); };
}

const kpi = (ic, label, val, sub) => `<div class="card kpi"><div class="label small muted">${icon(ic, 's')}${label}</div><div class="val">${val}</div><div class="sub">${sub}</div></div>`;
/** b: số liệu gọn có sẵn; s: số liệu đầy đủ của chi nhánh (chưa tải xong thì trống) */
function branchCard(b, s) {
  const to = '#/don-hang?branch=' + encodeURIComponent(b.name), v = x => s ? fmtNum(x) : '…';
  const hoan = s?.returns || 0, kiem = s?.byType?.kiem || 0;
  const line = (ic, label, n, type) => `<a class="brow" href="${to}${type}">${icon(ic, 's')}<span class="grow">${label}</span><b>${v(n)}</b></a>`;
  return `<div class="card brc">
    <div class="bname">${icon('branch')}<b class="ellipsis">${b.name === '-' ? 'Cửa hàng chính' : esc(b.name)}</b></div>
    <div class="bnum"><b>${fmtNum(s ? s.today : b.today)}</b> đơn hôm nay</div>
    <div class="bstat"><span><b>${v(s?.week)}</b>7 ngày</span><span><b>${v(s?.month)}</b>Tháng này</span><span><b>${fmtDur(b.avgSeconds)}</b>TB / đơn</span></div>
    <div>${line('video', 'Đóng hàng', (s?.total || 0) - hoan - kiem, '&type=dong')}${line('undo', 'Hoàn hàng', hoan, '&type=hoan')}${line('check-square', 'Kiểm hàng', kiem, '&type=kiem')}
      ${!s || s.handover ? line('image', 'Ảnh bàn giao', s?.handover?.total, '&type=giao') : ''}${line('flag', 'Đơn gắn cờ', s?.flagged, '&flag=*')}</div>
    <a class="btn block" href="${to}">Xem đơn</a></div>`;
}
const sec = (title, right = '') => `<div class="sec"><h2 class="grow">${title}</h2>${right}</div>`;
const tile = (ic, label, n, to, color = '') => `<a class="stile" href="#/don-hang${to}" ${color ? `style="--c:${color}"` : ''}><span class="ico-box">${icon(ic)}</span><span class="grow"><b>${fmtNum(n)}</b><span>${label}</span></span></a>`;
const people = list => `<div class="card mt"><div class="card-head"><h3 class="grow">Năng suất theo người đóng</h3></div>
  ${list.length ? `<table class="table"><thead><tr><th>Người đóng</th><th class="num">Hôm nay</th><th class="num">Tổng</th><th class="num">TB / đơn</th></tr></thead><tbody>
    ${list.map(b => `<tr style="cursor:default"><td><b>${b.name === '-' ? '<span class="muted">Chưa gán</span>' : esc(b.name)}</b></td><td class="num">${fmtNum(b.today)}</td><td class="num">${fmtNum(b.n)}</td><td class="num">${fmtDur(b.avgSeconds)}</td></tr>`).join('')}
  </tbody></table>` : '<div class="empty small">Chưa có dữ liệu</div>'}</div>`;

function chart(data, W) {
  const H = 230, pl = 32, pb = 26, pt = 10;
  const max = Math.max(4, ...data.map(d => d.n));
  // 4 vạch chia đều, số luôn chẵn: 1, 2, 5, 10, 20, 25, 50…
  const p10 = Math.pow(10, Math.floor(Math.log10(max / 4)));
  const top = 4 * [1, 2, 2.5, 5, 10].map(k => k * p10).find(q => Number.isInteger(q) && q * 4 >= max);
  const bw = (W - pl) / data.length;
  const y = v => pt + (H - pt - pb) * (1 - v / top);
  const grid = [0, .25, .5, .75, 1].map(k => `<line class="gl" x1="${pl}" x2="${W}" y1="${y(top * k)}" y2="${y(top * k)}"/><text class="axis" x="${pl - 6}" y="${y(top * k) + 4}" text-anchor="end">${Math.round(top * k)}</text>`).join('');
  const every = Math.ceil(52 / bw), last = data.length - 1; // mỗi nhãn ngày cần khoảng 52px, tính ngược từ hôm nay
  const bars = data.map((d, i) => {
    const x = pl + i * bw + bw * .18, w = bw * .64, yy = y(d.n);
    const [yr, m, dd] = d.d.split('-');
    const lx = Math.min(x + w / 2, W - 16);
    return `<rect class="bar" x="${x}" y="${yy}" width="${w}" height="${Math.max(0, H - pb - yy)}" rx="${Math.min(4, w / 3)}"><title>${dd}/${m}/${yr}: ${d.n} đơn</title></rect>` +
      ((last - i) % every === 0 && lx > pl + 4 ? `<text class="axis" x="${lx}" y="${H - 8}" text-anchor="middle">${dd}/${m}</text>` : '');
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Số đơn mỗi ngày">${grid}${bars}</svg>`;
}

function skeleton() {
  return `<div class="grid grid-4">${'<div class="card kpi"><div class="skel" style="height:14px;width:50%"></div><div class="skel mt-s" style="height:30px;width:40%"></div></div>'.repeat(4)}</div>
    <div class="card mt card-body"><div class="skel" style="height:220px"></div></div>`;
}
