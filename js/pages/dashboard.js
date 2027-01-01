// Trang Tổng quan: số liệu, biểu đồ, năng suất từng người đóng
import {$, $$, esc, fmtNum, fmtDur, fmtMB, rangeOf, sleep} from '../util.js';
import {icon, setBusy, toast} from '../ui.js';
import {call} from '../api.js';
import {license} from '../license.js';
import {vendorButtons} from '../main.js';
import {pendCard, events as pendEvents} from '../pending.js';
import {session, isOwner} from '../store.js';
import {labelColor, marksOn} from '../labels.js';
import {events as goneEvents, dem} from '../gone.js';

let cache = null; // {at, stats, storage, range, items, br: số liệu riêng từng chi nhánh (chỉ khi xem Tất cả)}

// mặc định xem số liệu hôm nay; muốn xem rộng hơn thì bấm chọn
const RANGES = [['today', 'Hôm nay'], ['7', '7 ngày'], ['month', 'Tháng này'], ['all', 'Tất cả']];

/** Gộp danh sách đơn thành số liệu */
function gop(items) {
  const o = {n: 0, giao: 0, hoan: 0, kiem: 0, s: 0, mb: 0, flagged: 0, marked: 0, byFlag: {}, staff: new Map()};
  for (const it of items) {
    if (!it.xoa) o.mb += +it.mb || 0;
    (it.flags || []).forEach(x => { o.byFlag[x] = (o.byFlag[x] || 0) + 1; });
    if (it.type === 'giao') { if (!it.xoa) o.giao++; continue; } // ảnh đã xóa thì không đếm nữa
    o.n++; o.s += +it.seconds || 0;
    if (it.type === 'hoan') o.hoan++; else if (it.type === 'kiem') o.kiem++;
    if (it.flags?.length || it.flag) o.flagged++;
    if (it.mark) o.marked++;
    const k = it.staff || '-', x = o.staff.get(k) || {name: k, n: 0, s: 0}; x.n++; x.s += +it.seconds || 0; o.staff.set(k, x);
  }
  return {...o, avg: o.n ? Math.round(o.s / o.n) : 0, byStaff: [...o.staff.values()].map(x => ({name: x.name, n: x.n, avgSeconds: Math.round(x.s / x.n)})).sort((a, b) => b.n - a.n)};
}
/** Số liệu từ trước tới nay do máy chủ đếm sẵn */
const tuStats = s => ({n: s.total, giao: Math.max(0, (s.handover?.total || 0) - (s.xoa?.[1] || 0)), hoan: s.returns || 0, kiem: s.byType?.kiem || 0, mb: s.totalMB, flagged: s.flagged || 0, marked: s.marked || 0, byFlag: s.byFlag || {}, avg: s.avgSeconds, byStaff: s.byStaff || []});

export function render(page, {topRight, go}) {
  if (!license.feature('dashboard')) {
    page.innerHTML = `<div class="card empty" style="max-width:560px;margin:24px auto">${icon('lock', 'xl')}<h3>Tổng quan chưa có trong gói hiện tại</h3>
      <p>Biểu đồ số đơn, năng suất từng người đóng và dung lượng lưu trữ có ở gói cao hơn. Liên hệ nhà cung cấp để nâng gói.</p><div class="row" style="justify-content:center">${vendorButtons()}</div></div>`;
    return;
  }
  topRight.innerHTML = '';
  let range = 'today', seq = 0; // mở trang lúc nào cũng bắt đầu từ hôm nay

  /** Mọi đơn trong khoảng ngày đang xem (máy chủ trả tối đa 5.000 đơn mỗi lần) */
  async function taiDon(r) {
    if (r === 'all') return null;
    const q = {...rangeOf(r), type: '', limit: 5000, gone: 1}, d = await call('list', {...q, offset: 0}, {timeout: 60000}), l = d.items, xoa = d.gone || [];
    for (let i = 0; l.length < d.total && i < 10; i++) { const m = await call('list', {...q, offset: l.length, goneTo: l[l.length - 1].start}, {timeout: 60000}); if (!m.items.length) break; l.push(...m.items); xoa.push(...(m.gone || [])); }
    return l.concat(xoa); // đơn đã xóa video vẫn tính là đơn đã đóng
  }
  async function load(force, btn, quiet) {
    const who = session.get()?.key || '', r = range, my = ++seq, day = new Date().getDate();
    if (cache && (cache.who !== who || cache.day !== day)) cache = null;
    if (cache && cache.xoa !== dem.n) Object.assign(cache, {at: 0, rev: '', xoa: dem.n}); // vừa xóa video, ảnh (ở máy này hay máy khác): số đang giữ đã cũ
    const co = cache?.range === r ? cache : null; // số liệu đang có của đúng khoảng ngày này
    if (!force && co && Date.now() - co.at < 60000) return draw(co);
    if (!co?.at && !quiet) page.innerHTML = skeleton();
    setBusy(btn, true);
    const tai = async () => {
      const xoa = dem.n;
      // tự làm mới mỗi phút: chưa có đơn nào mới hay bị sửa thì thôi
      const first = await call('list', {limit: 1, rev: quiet && co?.rev || ''}, {timeout: 60000});
      if (first.same && co) { co.at = Date.now(); return null; }
      const [stats, storage, items] = await Promise.all([
        call('stats', {days: 90, gone: 1}, {timeout: 60000}),
        call('settings', {}, {timeout: 60000}).catch(() => cache?.storage || {}),
        taiDon(r),
      ]);
      return {at: Date.now(), day, rev: first.rev || '', range: r, who, xoa, stats, storage, items, br: co?.br || null};
    };
    try {
      let c;
      try { c = await tai(); } catch (e) { if (!e.network && !e.unsure) throw e; await sleep(1500); if (my !== seq) return; c = await tai(); } // mạng vừa thức dậy hay lỗi lần đầu: thử lại rồi mới báo
      if (!c || my !== seq) return;
      cache = c;
      if (page.isConnected) { draw(cache); loadBranches(cache); }
    } catch (e) {
      if (my !== seq || !page.isConnected) return;
      // đang có số liệu trên màn hình thì giữ nguyên, không thay cả trang bằng dòng báo lỗi
      if (co) { if (!quiet) toast('Chưa làm mới được: ' + e.message, 'warn'); return; }
      page.innerHTML = `<div class="card empty">${icon('wifi-off', 'xl')}<h3>Không tải được số liệu</h3><p>${esc(e.message)}</p><button class="btn pri" id="retry">${icon('refresh')}Thử lại</button></div>`;
      $('#retry', page)?.addEventListener('click', () => load(true));
    } finally { setBusy(btn, false); }
  }

  function draw({stats: s, storage, items}) {
    const v = items ? gop(items) : tuStats(s), ten = {today: 'hôm nay', 7: '7 ngày qua', month: 'tháng này', all: 'từ trước tới nay'}[range], to = '&range=' + range;
    const flags = Object.entries(v.byFlag).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const br = branchList(s), homQua = s.byDay?.[s.byDay.length - 2]?.n || 0, xoa = items ? items.filter(it => it.xoa && it.type !== 'giao').length : s.xoa?.[0] || 0;
    page.innerHTML = `<div id="pendBox">${pendCard()}</div>
      <div class="seg ranges" role="tablist" aria-label="Khoảng thời gian">${RANGES.map(([k, t]) => `<button type="button" role="tab" data-range="${k}" aria-selected="${k === range}" class="${k === range ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div class="grid grid-4">
        ${kpi('package', 'Đơn đã quay', fmtNum(v.n), (range === 'today' ? `hôm qua ${fmtNum(homQua)} đơn` : ten) + (xoa ? ` · ${fmtNum(xoa)} đã xóa video` : ''))}
        ${kpi('truck', 'Ảnh bàn giao', fmtNum(v.giao), ten)}
        ${kpi('clock', 'Thời gian đóng', fmtDur(v.avg), 'trung bình mỗi đơn')}
        ${kpi('flag', 'Đơn gắn cờ', fmtNum(v.flagged), ten)}
      </div>
      ${br.length ? `${sec('Chi nhánh', `<span class="small muted">${br.length} chi nhánh${br.length > 1 ? '<span class="only-s">&nbsp;· vuốt ngang để xem</span>' : ''}</span>`)}<div id="brBox"></div>${sec('Toàn cửa hàng')}` : ''}
      <div class="ov-top">
        <div class="card"><div class="card-head"><h3 class="grow">${range === 'today' ? 'Số đơn theo giờ hôm nay' : 'Số đơn mỗi ngày' + (range === 'all' ? ' (90 ngày gần đây)' : '')}</h3></div>
          <div class="card-body" id="chartBox"></div></div>
        <div class="ov-side">
          <div class="card kpi"><div class="label small muted">${icon('drive', 's')}<span class="grow">Kho lưu trữ</span>${storage.folderUrl ? `<a class="btn sm" href="${esc(storage.folderUrl)}" target="_blank" rel="noopener">${icon('folder', 's')}Mở</a>` : ''}</div>
            <div class="val">${fmtMB(s.totalMB)}</div><div class="sub">tất cả: ${fmtNum(s.total - (s.xoa?.[0] || 0))} video${s.handover?.total ? ` · ${fmtNum(s.handover.total - (s.xoa?.[1] || 0))} ảnh` : ''}</div></div>
        </div>
      </div>
      ${sec('Theo loại đơn')}
      <div class="tiles">
        ${tile('video', 'Đóng hàng', v.n - v.hoan - v.kiem, '?type=dong' + to)}
        ${tile('undo', 'Hoàn hàng', v.hoan, '?type=hoan' + to)}
        ${tile('check-square', 'Kiểm hàng', v.kiem, '?type=kiem' + to)}
        ${tile('image', 'Ảnh bàn giao', v.giao, '?type=giao' + to)}
      </div>
      ${sec('Cần theo dõi')}
      <div class="tiles">
        ${tile('flag', 'Đơn gắn cờ', v.flagged, '?flag=*' + to, 'var(--bad)')}
        ${marksOn() ? tile('star', 'Đã đánh dấu', v.marked, '?mark=any' + to, '#f59e0b') : ''}
        ${flags.map(([n, c]) => tile('tag', esc(n), c, '?flag=' + encodeURIComponent(n) + to, labelColor(n))).join('')}
      </div>
      ${people(v.byStaff, ten)}
`;
    $$('[data-range]', page).forEach(b => b.onclick = () => { if (b.dataset.range === range) return; range = b.dataset.range; load(true); });
    drawBranches();
    chartBox = $('#chartBox', page); cot = range === 'today' ? theoGio(items) : theoNgay(s.byDay, range); drawChart();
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
    box.innerHTML = `<div class="brs" style="--n:${Math.min(4, list.length)}">${list.map(b => branchCard(b, cuaChiNhanh(b.name), range)).join('')}</div>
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
  const cuaChiNhanh = name => cache.items ? gop(cache.items.filter(it => (it.branch || '-') === name)) : cache.br?.[name] && tuStats(cache.br[name]);
  /** Số liệu riêng từng chi nhánh; tải sau để trang hiện ngay */
  async function loadBranches(c) {
    const list = branchList(c.stats).slice(0, 20);
    if (!list.length || c.items) return; // đã có danh sách đơn thì đếm tại máy, không phải hỏi thêm
    const got = await Promise.all(list.map(b => call('stats', {days: 7, gone: 1, branch: b.name}, {timeout: 60000}).catch(() => null)));
    if (cache !== c) return;
    c.br = {...c.br, ...Object.fromEntries(list.map((b, i) => [b.name, got[i]]).filter(x => x[1]))};
    if (page.isConnected) drawBranches();
  }
  // vẽ đúng bề rộng của ô để chữ không bị thu nhỏ trên điện thoại
  let chartBox = null, cot = [], chartW = 0;
  function drawChart() {
    if (!chartBox?.isConnected) return;
    const st = getComputedStyle(chartBox), w = Math.floor(chartBox.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight));
    if (w > 0) { chartW = w; chartBox.innerHTML = chart(cot, w); }
  }
  const onResize = () => { if (chartBox?.isConnected && Math.abs(chartBox.clientWidth - chartW) > 60) drawChart(); };
  window.addEventListener('resize', onResize);
  load(false);
  // tự làm mới số liệu khi quay lại ứng dụng / mỗi phút
  const onRefresh = e => { if (e.detail?.force) e.detail.wait(load(true)); else if (!document.querySelector('.overlay')) load(true, null, true); };
  window.addEventListener('qd:refresh', onRefresh);
  const onGone = () => load(true, null, true);
  goneEvents.addEventListener('gone', onGone);
  const onPend = () => { const b = $('#pendBox', page); if (b) b.innerHTML = pendCard(); };
  pendEvents.addEventListener('change', onPend);
  return () => { window.removeEventListener('resize', onResize); window.removeEventListener('qd:refresh', onRefresh); pendEvents.removeEventListener('change', onPend); goneEvents.removeEventListener('gone', onGone); };
}

const kpi = (ic, label, val, sub) => `<div class="card kpi"><div class="label small muted">${icon(ic, 's')}${label}</div><div class="val">${val}</div><div class="sub">${sub}</div></div>`;
/** v: số liệu của chi nhánh trong khoảng ngày đang xem (chưa tải xong thì trống) */
function branchCard(b, v, range) {
  const to = '#/don-hang?branch=' + encodeURIComponent(b.name) + '&range=' + range, so = x => v ? fmtNum(x) : '…';
  const line = (ic, label, n, type) => `<a class="brow" href="${to}${type}">${icon(ic, 's')}<span class="grow">${label}</span><b>${so(n)}</b></a>`;
  return `<div class="card brc">
    <div class="bname">${icon('branch')}<b class="ellipsis">${b.name === '-' ? 'Cửa hàng chính' : esc(b.name)}</b></div>
    <div class="bnum"><b>${v ? fmtNum(v.n) : range === 'all' ? fmtNum(b.n) : '…'}</b> ${{today: 'đơn hôm nay', 7: 'đơn 7 ngày qua', month: 'đơn tháng này', all: 'đơn tất cả'}[range]}</div>
    <div>${line('video', 'Đóng hàng', v && v.n - v.hoan - v.kiem, '&type=dong')}${line('undo', 'Hoàn hàng', v?.hoan, '&type=hoan')}${line('check-square', 'Kiểm hàng', v?.kiem, '&type=kiem')}
      ${line('image', 'Ảnh bàn giao', v?.giao, '&type=giao')}${line('flag', 'Đơn gắn cờ', v?.flagged, '&flag=*')}
      <div class="brow">${icon('clock', 's')}<span class="grow">Trung bình mỗi đơn</span><b>${v ? fmtDur(v.avg) : '…'}</b></div></div>
    <a class="btn block" href="${to}">Xem đơn</a></div>`;
}
const sec = (title, right = '') => `<div class="sec"><h2 class="grow">${title}</h2>${right}</div>`;
const tile = (ic, label, n, to, color = '') => `<a class="stile" href="#/don-hang${to}" ${color ? `style="--c:${color}"` : ''}><span class="ico-box">${icon(ic)}</span><span class="grow"><b>${fmtNum(n)}</b><span>${label}</span></span></a>`;
const people = (list, ten) => `<div class="card mt"><div class="card-head"><h3 class="grow">Người đóng · ${ten}</h3></div>
  ${list.length ? `<table class="table"><thead><tr><th>Người đóng</th><th class="num">Số đơn</th><th class="num">TB / đơn</th></tr></thead><tbody>
    ${list.map(b => `<tr style="cursor:default"><td><b>${b.name === '-' ? '<span class="muted">Chưa gán</span>' : esc(b.name)}</b></td><td class="num">${fmtNum(b.n)}</td><td class="num">${fmtDur(b.avgSeconds)}</td></tr>`).join('')}
  </tbody></table>` : `<div class="empty small">Chưa có đơn nào ${ten}</div>`}</div>`;

// cột của biểu đồ: {n: số đơn, lb: nhãn dưới, tip: chữ khi rê chuột}
function theoGio(items) {
  const h = Array(24).fill(0);
  items.forEach(it => { if (it.type !== 'giao') h[new Date(it.start).getHours()]++; });
  const co = h.map((n, i) => n ? i : -1).filter(i => i >= 0), a = Math.min(7, ...co), b = Math.max(21, ...co);
  return h.map((n, i) => ({n, lb: i + 'h', tip: `${i}h đến ${i + 1}h: ${n} đơn`})).slice(a, b + 1);
}
const theoNgay = (byDay, range) => (range === 'all' ? byDay : byDay.slice(-(range === '7' ? 7 : new Date().getDate()))).map(({d, n}) => { const [y, m, dd] = d.split('-'); return {n, lb: `${dd}/${m}`, tip: `${dd}/${m}/${y}: ${n} đơn`}; });

function chart(data, W) {
  const H = 230, pl = 32, pb = 26, pt = 10;
  const max = Math.max(4, ...data.map(d => d.n));
  // 4 vạch chia đều, số luôn chẵn: 1, 2, 5, 10, 20, 25, 50…
  const p10 = Math.pow(10, Math.floor(Math.log10(max / 4)));
  const top = 4 * [1, 2, 2.5, 5, 10].map(k => k * p10).find(q => Number.isInteger(q) && q * 4 >= max);
  const bw = (W - pl) / data.length;
  const y = v => pt + (H - pt - pb) * (1 - v / top);
  const grid = [0, .25, .5, .75, 1].map(k => `<line class="gl" x1="${pl}" x2="${W}" y1="${y(top * k)}" y2="${y(top * k)}"/><text class="axis" x="${pl - 6}" y="${y(top * k) + 4}" text-anchor="end">${Math.round(top * k)}</text>`).join('');
  const bw2 = Math.min(bw * .64, 46), every = Math.ceil((data[0]?.lb.length > 3 ? 52 : 34) / bw), last = data.length - 1; // mỗi nhãn ngày cần khoảng 52px, tính ngược từ hôm nay
  const bars = data.map((d, i) => {
    const w = bw2, x = pl + i * bw + (bw - w) / 2, yy = y(d.n);
    const lx = Math.min(x + w / 2, W - 16);
    return `<rect class="bar" x="${x}" y="${yy}" width="${w}" height="${Math.max(0, H - pb - yy)}" rx="${Math.min(4, w / 3)}"><title>${d.tip}</title></rect>` +
      ((last - i) % every === 0 && lx > pl + 4 ? `<text class="axis" x="${lx}" y="${H - 8}" text-anchor="middle">${d.lb}</text>` : '');
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Biểu đồ số đơn">${grid}${bars}</svg>`;
}

function skeleton() {
  return `<div class="grid grid-4">${'<div class="card kpi"><div class="skel" style="height:14px;width:50%"></div><div class="skel mt-s" style="height:30px;width:40%"></div></div>'.repeat(4)}</div>
    <div class="card mt card-body"><div class="skel" style="height:220px"></div></div>`;
}
