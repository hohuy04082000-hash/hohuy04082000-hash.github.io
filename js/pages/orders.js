// Trang Đơn hàng: tìm kiếm, lọc, xem video, gắn cờ, ghi chú, chia sẻ, xuất Excel
import {$, $$, esc, fmtDate, fmtTime, fmtDur, fmtMB, fmtBytes, fmtDateTime, relDay, rangeOf, TYPES, typeLabel, copyText, download, debounce, pad, isIOS, sleep} from '../util.js';
import {icon, toast, dialog, confirmBox, setBusy} from '../ui.js';
import {call, callFile} from '../api.js';
import {uploader} from '../uploader.js';
import {recent, session, isStaff, isOwner, canManage, hasFeature} from '../store.js';
import {quen, xoaCho} from '../gone.js';
import {flagLabels, flagsOf, flagChips, markBtn, markOf, MARKS, multiFlags, marksOn, labelColor, addFlagLabel} from '../labels.js';
import {license} from '../license.js';
import {mountPlayer} from '../player.js';
import {scanOnce} from './scan.js';
import {carrierOf, carrierOptions, carrierPill} from '../carrier.js';

const PAGE = 50;
// các mục ở đầu trang: [loại, hình, chữ đứng trước (chỉ máy tính), tên]
const KINDS = [['dong', 'video', 'Video', 'đóng hàng'], ['hoan', 'undo', 'Video', 'hoàn hàng'], ['kiem', 'check-square', 'Video', 'kiểm hàng'], ['giao', 'image', 'Ảnh', 'bàn giao']];
const RANGES = [['today', 'Hôm nay'], ['yesterday', 'Hôm qua'], ['7', '7 ngày qua'], ['30', '30 ngày qua'], ['month', 'Tháng này'], ['all', 'Tất cả thời gian'], ['custom', 'Chọn ngày…']];
let staffNames = null, statBranch = '';

// cùng một lần quay bị ghi 2 dòng (lỗi bản cũ): chỉ hiện một, dòng đã có ghi chú / gắn cờ thì luôn hiện. Quay lại đơn cũ là lần quay khác nên vẫn hiện đủ.
const uniq = list => {
  const k = it => [it.code, it.type, it.start, it.seconds, it.device].join('|'), own = it => !!(it.note || it.mark || flagsOf(it).length);
  const kept = new Set(list.filter(own).map(k)), ids = new Set();
  return list.filter(it => {
    if (ids.has(it.id)) return false;
    if (!own(it)) { if (kept.has(k(it))) return false; kept.add(k(it)); }
    ids.add(it.id);
    return true;
  });
};

export function render(page, {topRight}) {
  const params = new URLSearchParams((location.hash.split('?')[1]) || '');
  const f = {q: params.get('q') || '', range: RANGES.some(x => x[0] === params.get('range')) ? params.get('range') : 'today', from: '', to: '', station: '', staff: '', type: KINDS.some(k => k[0] === params.get('type')) ? params.get('type') : 'dong', carrier: params.get('carrier') || '',
    flag: params.get('flag') || '', mark: params.get('mark') || '', branch: isOwner() ? params.get('branch') || '' : ''};
  const branches = isOwner() ? (session.get()?.branches || []) : [];
  let all = null; // khi lọc theo đơn vị vận chuyển: toàn bộ kết quả đã lọc ở máy
  let items = [], got = 0, total = 0, loading = false, lastItems = null;
  let rev = {}; // dấu bản danh sách đang hiện: tự làm mới mỗi phút chỉ tải lại khi có thay đổi

  topRight.innerHTML = license.feature('export') ? `<button class="btn" id="exportBtn" title="Xuất Excel">${icon('download')}<span class="hide-m">Xuất Excel</span></button>` : '';
  page.innerHTML = `
    <div id="pending"></div>
    <div class="kinds" id="kind">${KINDS.map(([k, ic, pre, name]) => `<button data-kind="${k}">${icon(ic)}<b data-n="${k}"></b><span><span class="hide-m">${pre} </span>${name}</span></button>`).join('')}</div>
    <div class="card fbox">
      <div class="toolbar">
        <div class="input-group search">${icon('search')}<input class="input" id="q" placeholder="Tìm mã đơn, ghi chú…" value="${esc(f.q)}" enterkeyhint="search" autocomplete="off"></div>
        <button class="btn" id="scanBtn" title="Quét mã bằng camera">${icon('scan')}<span class="hide-m">Quét mã</span></button>
        <button class="btn only-s" id="moreF" aria-expanded="false" title="Bộ lọc">${icon('sliders')}<span>Lọc<b id="nF"></b></span></button>
      </div>
      <div class="filters">
        <label class="fl"><span>Thời gian</span><select class="input sm" id="range">
          ${RANGES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
        <label class="fl hide" data-day><span>Từ ngày</span><input class="input sm" type="date" id="from"></label>
        <label class="fl hide" data-day><span>Đến ngày</span><input class="input sm" type="date" id="to"></label>
        <label class="fl"><span>Người đóng</span><select class="input sm" id="staff"><option value="">Tất cả</option></select></label>
        <label class="fl"><span>Hãng vận chuyển</span><select class="input sm" id="carrier"><option value="">Tất cả</option>${carrierOptions().map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select></label>
        ${branches.length ? `<label class="fl"><span>Chi nhánh</span><select class="input sm" id="branch"><option value="">Tất cả</option><option value="-">Cửa hàng chính</option>${branches.map(x => `<option value="${esc(x.branch)}">${esc(x.branch)}</option>`).join('')}</select></label>` : ''}
        <label class="fl"><span>Gắn cờ</span><select class="input sm" id="flagSel"><option value="">Tất cả</option><option value="*">Có gắn cờ</option>${multiFlags() ? flagLabels().map(l => `<option value="${esc(l.name)}">Cờ: ${esc(l.name)}</option>`).join('') : ''}</select></label>
        ${marksOn() ? `<label class="fl"><span>Đánh dấu</span><select class="input sm" id="markSel"><option value="">Tất cả</option><option value="any">★ Đã đánh dấu</option>${MARKS.map(m => `<option value="${m.id}">★ ${m.name}</option>`).join('')}</select></label>` : ''}
      </div>
    </div>
    <div id="other"></div>
    <div class="sec"><h2 id="count"></h2><span class="grow"></span>${canManage() && hasFeature('gone') ? `<button class="btn sm" id="goneBtn">${icon('trash', 's')}<span></span></button>` : ''}<button class="btn sm hide" id="clearF">${icon('x', 's')}Bỏ lọc</button></div>
    <div id="results"></div>
    <div class="center mt"><button class="btn hide" id="more">Xem thêm</button></div>`;
  const res = $('#results', page);

  // ------------------------------------------------ bộ lọc
  // mặc định chỉ xem hôm nay; đang tìm mã mà chưa tự chọn ngày thì tìm trong mọi ngày, kẻo tưởng mất đơn cũ
  let picked = !!params.get('range');
  const autoRange = () => { if (!picked) { f.range = f.q ? 'all' : 'today'; } $('#range', page).value = f.range; };
  autoRange();
  const nFilter = () => [f.range !== 'today' && !(f.q && !picked), f.staff, f.carrier, f.branch, f.flag, f.mark].filter(Boolean).length;
  const drawF = () => { const n = nFilter(); $('#nF', page).textContent = n ? ` (${n})` : ''; $('#moreF', page).classList.toggle('on', n > 0); $('#clearF', page).classList.toggle('hide', !n && !f.q); };
  const showDays = () => $$('[data-day]', page).forEach(x => x.classList.toggle('hide', f.range !== 'custom'));
  const reload = () => { autoRange(); drawF(); load(true); };
  $('#moreF', page).onclick = e => { const on = $('.fbox', page).classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', on); };
  $('#clearF', page).onclick = () => {
    picked = false;
    Object.assign(f, {q: '', range: 'today', from: '', to: '', staff: '', carrier: '', branch: '', flag: '', mark: ''});
    $$('.fbox select, .fbox input', page).forEach(x => { x.value = x.id === 'range' ? 'today' : ''; });
    showDays(); reload(); loadStations();
  };
  drawF();
  if ($('#goneBtn', page)) $('#goneBtn', page).onclick = () => openGone(f.branch, f.type === 'giao');
  $('#q', page).addEventListener('input', debounce(() => { f.q = $('#q', page).value.trim(); reload(); }, 450));
  $('#q', page).addEventListener('keydown', e => { if (e.key === 'Enter') { e.target.blur(); f.q = e.target.value.trim(); reload(); } });
  $('#range', page).onchange = e => {
    f.range = e.target.value; picked = true;
    showDays();
    reload();
  };
  $('#from', page).onchange = e => { f.from = e.target.value; reload(); };
  $('#to', page).onchange = e => { f.to = e.target.value; reload(); };
  $('#staff', page).onchange = e => { f.staff = e.target.value; reload(); };
  const kinds = () => {
    $$('#kind button', page).forEach(b => b.classList.toggle('on', b.dataset.kind === f.type));
    if ($('#goneBtn span', page)) $('#goneBtn span', page).textContent = f.type === 'giao' ? 'Ảnh đã xóa' : 'Video đã xóa'; // đang xem ảnh bàn giao thì mở mục ảnh
  };
  const setKind = k => { f.type = k; kinds(); reload(); };
  kinds();
  $$('#kind button', page).forEach(b => b.onclick = () => setKind(b.dataset.kind));
  $('#carrier', page).value = f.carrier;
  $('#carrier', page).onchange = e => { f.carrier = e.target.value; reload(); };
  $('#flagSel', page).value = f.flag;
  $('#flagSel', page).onchange = e => { f.flag = e.target.value; reload(); };
  if ($('#markSel', page)) { $('#markSel', page).value = f.mark; $('#markSel', page).onchange = e => { f.mark = e.target.value; reload(); }; }
  if ($('#branch', page)) { $('#branch', page).value = f.branch; $('#branch', page).onchange = e => { f.branch = e.target.value; reload(); loadStations(); }; }
  $('#more', page).onclick = () => load(false);
  $('#scanBtn', page).onclick = async () => {
    const code = await scanOnce();
    if (code) { $('#q', page).value = code; f.q = code; reload(); }
  };
  if ($('#exportBtn')) $('#exportBtn').onclick = e => exportCsv(e.currentTarget);

  const query = () => ({q: f.q, station: f.station, staff: f.staff, type: f.type, flag: !!f.flag,
    ...(f.flag && f.flag !== '*' ? {flagName: f.flag} : {}), ...(f.mark ? {mark: f.mark} : {}), ...(f.branch ? {branch: f.branch} : {}),
    ...rangeOf(f.range, f.from, f.to)});

  /** Đang tìm mã / lọc cờ mà đơn nằm ở loại khác (ảnh bàn giao, hàng hoàn…): báo và cho bấm sang xem */
  async function hintOther(my) {
    const box = $('#other', page);
    if (!f.q && !f.flag && !f.mark) { box.innerHTML = ''; return; }
    let list = [];
    try { list = (await call('list', {...query(), type: '', offset: 0, limit: 500}, {timeout: 45000})).items; } catch { /* chỉ là gợi ý */ }
    if (my !== load.seq) return;
    const n = {};
    uniq(list).forEach(it => { if (it.type !== f.type && (!f.carrier || carrierOf(it).id === f.carrier)) n[it.type] = (n[it.type] || 0) + 1; });
    box.innerHTML = Object.keys(n).length ? `<div class="row mb small" style="flex-wrap:wrap;gap:8px"><span class="muted">Cũng có ở:</span>${Object.entries(n).map(([k, c]) =>
      `<button class="btn sm" data-go="${esc(k)}">${icon(k === 'giao' ? 'image' : 'video', 's')}${k === 'giao' ? 'Ảnh bàn giao' : 'Video ' + esc(typeLabel(k).toLowerCase())} (${c})</button>`).join('')}</div>` : '';
    $$('[data-go]', box).forEach(b => b.onclick = () => setKind(b.dataset.go));
  }

  async function loadStations() {
    // tên người đóng đi theo chi nhánh đang chọn
    const br = f.branch;
    if (!staffNames || statBranch !== br) {
      try {
        const st = await call('stats', {days: 7, ...(br ? {branch: br} : {})});
        if (br !== f.branch) return;
        statBranch = br;
        staffNames = (st.byStaff || []).map(s => s.name).filter(n => n !== '-');
      } catch { staffNames ||= []; }
    }
    const sf = $('#staff', page);
    if (sf) {
      const names = [...staffNames];
      if (f.staff && !names.includes(f.staff)) names.push(f.staff);
      sf.innerHTML = '<option value="">Tất cả</option>' + names.map(n => `<option>${esc(n)}</option>`).join('');
      sf.value = f.staff;
    }
  }

  /** Số trên 4 ô đầu trang: đúng theo ngày và bộ lọc đang chọn, khớp với danh sách bên dưới */
  async function loadCounts(my) {
    const put = (k, v) => { const x = $(`[data-n="${k}"]`, page); if (x) x.textContent = v == null ? '' : v.toLocaleString('vi-VN'); };
    const q = query();
    try {
      if (f.carrier || f.range === 'today' || f.range === 'yesterday') { // ít đơn: hỏi một lần rồi đếm tại máy
        const d = await call('list', {...q, type: '', offset: 0, limit: 5000}, {timeout: 60000});
        if (my !== load.seq) return;
        const n = {};
        d.items.forEach(it => { if (!f.carrier || carrierOf(it).id === f.carrier) n[it.type || 'dong'] = (n[it.type || 'dong'] || 0) + 1; });
        KINDS.forEach(([k]) => put(k, n[k] || 0));
      } else await Promise.all(KINDS.map(async ([k]) => { const d = await call('list', {...q, type: k, offset: 0, limit: 1}, {timeout: 60000}); if (my === load.seq) put(k, d.total); }));
    } catch { /* mất mạng: giữ số đang có */ }
  }

  /** Mạng vừa thức dậy hay lỗi ngay lần gọi đầu: thử lại một lần rồi mới báo */
  const lay = async (...a) => { try { return await call(...a); } catch (e) { if (!e.network && !e.unsure) throw e; await sleep(1500); return call(...a); } };
  async function load(reset, quiet = false) {
    if (loading && !reset) return;
    loading = true;
    const my = (load.seq = (load.seq || 0) + 1);
    if (reset && !quiet) { items = []; got = 0; res.innerHTML = skeleton(); } // tự làm mới: giữ nguyên danh sách đang xem cho tới khi có bản mới
    const off = reset ? 0 : got, had = reset ? [] : items;
    if (!quiet) $('#more', page).classList.add('hide');
    if (reset && !quiet) { hintOther(my); loadCounts(my); }
    try {
      if (f.carrier) {
        // máy chủ không biết đơn vị vận chuyển: tải đơn theo các bộ lọc khác rồi lọc tại máy
        if (reset || !all) {
          const d = await call('list', {...query(), offset: 0, limit: 5000}, {timeout: 90000});
          if (my !== load.seq) return;
          all = uniq(d.items).filter(it => carrierOf(it).id === f.carrier);
        }
        items = all.slice(0, had.length + PAGE);
        total = all.length; got = items.length;
        draw();
        return;
      }
      all = null;
      const qk = JSON.stringify(query()) + new Date().getDate();
      const d = await lay('list', {...query(), offset: off, limit: PAGE, ...(reset ? {rev: quiet && rev.k === qk ? rev.v : ''} : {})}, {timeout: 45000});
      if (my !== load.seq) return;
      if (d.same) return; // không có đơn nào mới hay bị sửa
      if (reset) rev = {k: qk, v: d.rev || ''};
      if (quiet && reset && JSON.stringify(d.items) === JSON.stringify(lastItems) && total === d.total) return;
      if (quiet) loadCounts(my);
      if (reset) lastItems = d.items;
      items = uniq(had.concat(d.items)); got = off + d.items.length;
      total = d.total;
      draw();
    } catch (e) {
      if (my !== load.seq || quiet) return; // tự làm mới mà mạng chập chờn: giữ danh sách đang xem, phút sau thử lại
      const local = recent.list().filter(it => (it.type || 'dong') === f.type).filter(it => !f.q || (it.code + ' ' + (it.aliases || '')).toUpperCase().includes(f.q.toUpperCase()));
      res.innerHTML = `<div class="alert warn mb">${icon('wifi-off')}<div><b>Không tải được danh sách:</b> ${esc(e.message)}${local.length ? '<br>Đang hiện các đơn vừa tải lên từ thiết bị này.' : ''}</div></div>`;
      items = local; got = total = local.length;
      if (local.length) res.insertAdjacentHTML('beforeend', table(local) + cards(local));
      bindRows();
    } finally { if (my === load.seq) loading = false; }
  }

  function draw() {
    const khi = f.range === 'custom' ? '' : (RANGES.find(x => x[0] === f.range) || [])[1];
    $('#count', page).textContent = total ? `${khi && f.range !== 'all' ? khi + ' · ' : ''}${total.toLocaleString('vi-VN')} ${f.type === 'giao' ? 'ảnh' : 'đơn'}` : '';
    if (!items.length) {
      res.innerHTML = `<div class="card empty">${icon('search', 'xl')}<h3>${f.q ? 'Không tìm thấy đơn' : f.range === 'today' ? 'Hôm nay chưa có ' + (f.type === 'giao' ? 'ảnh bàn giao' : 'đơn ' + typeLabel(f.type).toLowerCase()) : 'Chưa có đơn nào'}</h3><p>${f.q ? `Không có ${f.type === 'giao' ? 'ảnh bàn giao' : 'video ' + typeLabel(f.type).toLowerCase()} nào khớp với "${esc(f.q)}". Thử bỏ bớt bộ lọc.` : f.type === 'giao' ? 'Ảnh bàn giao sẽ hiện ở đây sau khi chụp và tải lên.' : 'Video đơn hàng sẽ hiện ở đây sau khi quay và tải lên.'}</p>${f.range !== 'all' ? `<button class="btn" data-allday>${icon('calendar')}Xem tất cả thời gian</button>` : ''}</div>`;
      $('[data-allday]', res)?.addEventListener('click', () => { f.range = 'all'; picked = true; showDays(); reload(); });
      return;
    }
    res.innerHTML = table(items) + cards(items);
    bindRows();
    $('#more', page).classList.toggle('hide', got >= total);
  }

  function bindRows() {
    $$('[data-i]', res).forEach(r => r.onclick = () => openDetail(items[+r.dataset.i], updated => {
      const cu = items[+r.dataset.i];
      if (updated === null) { items.splice(+r.dataset.i, 1); total--; got--; if (all) all = all.filter(x => x !== cu); loadCounts(load.seq); } else Object.assign(items[+r.dataset.i], updated);
      draw();
    }));
    // đánh dấu nhanh ngay trên danh sách
    $$('[data-mark]', res).forEach(b => b.onclick = async e => {
      e.stopPropagation();
      const it = items[+b.dataset.mark];
      if (!it || !canManage()) return;
      const next = it.mark ? '' : 'yellow';
      b.disabled = true;
      try { const r = await call('update', {id: it.id, mark: next}); Object.assign(it, r.item); draw(); }
      catch (ex) { toast(ex.message, 'bad'); b.disabled = false; }
    });
  }
  // tự làm mới danh sách (dữ liệu từ máy khác) khi quay lại ứng dụng / mỗi phút
  const onRefresh = e => {
    if (e.detail?.force) { staffNames = null; drawPending(); e.detail.wait(Promise.all([loadStations(), load(true)])); return; } // bấm nút Làm mới
    if (loading || items.length > PAGE || document.querySelector('.overlay') || document.activeElement?.id === 'q') return;
    load(true, true);
  };
  window.addEventListener('qd:refresh', onRefresh);

  // ------------------------------------------------ video chờ tải lên trên thiết bị này
  function drawPending() {
    const el = $('#pending', page);
    if (!el) return;
    const list = uploader.items;
    if (!list.length) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="card mb"><div class="card-head">${icon('cloud')}<h3 class="grow">Chờ tải lên từ thiết bị này (${list.length})</h3>
      <button class="btn sm" id="retryUp">${icon('refresh', 's')}Thử lại</button></div>
      ${uploader.error ? `<div class="small" style="color:var(--bad);padding:8px 16px 0">${esc(uploader.error)}</div>` : ''}
      <div class="card-body" style="padding-top:6px;padding-bottom:6px"><div class="list">${list.map(it => `
        <div class="list-item"><div class="ico-box">${icon(it.type === 'giao' ? 'image' : 'video')}</div><div class="grow">
          <div class="mono" style="font-weight:650">${esc(it.code)}</div>
          <div class="xs faint">${fmtDateTime(it.start)} ${it.staff ? ' · ' + esc(it.staff) : ''} · ${fmtBytes(it.size)}</div>
          ${uploader.current?.id === it.id ? `<div class="progress mt-s"><i style="width:${uploader.current.pct}%"></i></div>` : ''}</div>
          <button class="btn sm" data-play="${esc(it.id)}">${icon('play', 's')}</button>
          ${isStaff() ? '' : `<button class="btn sm danger" data-del="${esc(it.id)}">${icon('trash', 's')}</button>`}</div>`).join('')}</div></div></div>`;
    $('#retryUp', el).onclick = () => { uploader.kick(true); toast('Đang thử tải lên lại', 'info'); };
    $$('[data-del]', el).forEach(b => b.onclick = async () => {
      if (await confirmBox('Video này chưa được tải lên. Xóa sẽ mất hẳn video. Bạn chắc chắn?', {danger: true, ok: 'Xóa video'})) { const it = await uploader.get(b.dataset.del); await uploader.remove(b.dataset.del); if (it) xoaCho(it.meta, it.id); }
    });
    $$('[data-play]', el).forEach(b => b.onclick = async () => {
      const it = await uploader.get(b.dataset.play);
      if (!it) return;
      const url = URL.createObjectURL(it.blob);
      const img = it.meta.type === 'giao';
      dialog({title: esc(it.meta.code), size: 'wide', body: `<div class="player xem">${img ? `<img src="${url}" alt="">` : `<video src="${url}" controls autoplay playsinline></video>`}</div><p class="small muted mt-s">${img ? 'Ảnh bàn giao' : 'Video'} đang nằm trên thiết bị này, chờ tải lên Google Drive.</p>`, onClose: () => URL.revokeObjectURL(url)});
    });
  }
  uploader.addEventListener('change', drawPending);
  const onUploaded = () => { staffNames = null; if (!f.q) load(true, items.length > 0); };
  uploader.addEventListener('uploaded', onUploaded);

  // ------------------------------------------------ xuất Excel (CSV)
  async function exportCsv(btn) {
    setBusy(btn, true);
    try {
      // tải hết theo từng trang 5000 đơn (shop nhiều đơn không bị cắt mất)
      const d = await call('list', {...query(), offset: 0, limit: 5000}, {timeout: 90000});
      for (let i = 0; d.items.length < d.total && i < 40; i++) {
        btn.textContent = `Đang tải ${d.items.length}/${d.total}…`;
        const more = await call('list', {...query(), offset: d.items.length, limit: 5000}, {timeout: 90000});
        if (!more.items.length) break;
        d.items.push(...more.items);
      }
      if (f.carrier) d.items = d.items.filter(it => carrierOf(it).id === f.carrier);
      const head = ['Ngày', 'Giờ', 'Mã đơn', 'Mã khác', 'Đơn vị vận chuyển', 'Loại', 'Chi nhánh', 'Người đóng', 'Thiết bị', 'Thời lượng (giây)', 'Dung lượng (MB)', 'Gắn cờ', 'Đánh dấu', 'Ghi chú', 'Link video'];
      // ô bắt đầu bằng = + - @ thì Excel coi là công thức: thêm dấu ' để chỉ hiện chữ
      const q = v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+([.,]\d+)?$/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
      const rows = d.items.map(it => [fmtDate(it.start), fmtTime(it.start), it.code, it.aliases, carrierOf(it).name, typeLabel(it.type), it.branch || '', it.staff || '', it.device, it.seconds, it.mb, flagsOf(it).join(', '), markOf(it.mark)?.name || '', it.note, it.link].map(q).join(','));
      const n = new Date();
      download(`don-hang_${n.getFullYear()}${pad(n.getMonth() + 1)}${pad(n.getDate())}.csv`, '\ufeff' + [head.map(q).join(','), ...rows].join('\r\n'), 'text/csv;charset=utf-8');
      toast(`Đã xuất ${d.items.length} đơn`);
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(btn, false); }
  }

  drawPending();
  loadStations();
  load(true);
  return () => {
    uploader.removeEventListener('change', drawPending);
    uploader.removeEventListener('uploaded', onUploaded);
    window.removeEventListener('qd:refresh', onRefresh);
  };
}

function skeleton() {
  return `<div class="card">${Array.from({length: 6}, () => `<div style="display:flex;gap:16px;padding:16px 20px;border-bottom:1px solid var(--line-2)"><div class="skel" style="height:16px;width:30%"></div><div class="skel" style="height:16px;width:15%"></div><div class="skel" style="height:16px;width:20%"></div></div>`).join('')}</div>`;
}

const isPhoto = it => it.type === 'giao';

/** Danh sách mới nhất trước: chen tên ngày trước đơn đầu tiên của mỗi ngày */
const byDays = (items, day, row) => { let last = ''; return items.map((it, i) => { const d = relDay(it.start), h = d === last ? '' : day(d); last = d; return h + row(it, i); }).join(''); };
const aiXoa = it => it.who || (it.role === 'manager' ? 'Quản lý chi nhánh' : 'Quản lý cửa hàng');
const noteLine = it => it.note ? `<div class="xs muted ellipsis">📝 ${esc(it.note)}</div>` : '';

// máy tính: mỗi đơn một ô riêng, các cột vẫn thẳng hàng
function table(items) {
  const photo = items.some(isPhoto);
  return `<div class="table-wrap"><table class="table otable"><thead><tr>
    <th>Mã đơn</th><th>Hãng vận chuyển</th><th>${photo ? 'Giờ chụp' : 'Giờ quay'}</th><th>${photo ? 'Người bàn giao' : 'Người đóng'}</th>${photo ? '' : '<th class="num">Thời lượng</th>'}<th class="num">Dung lượng</th><th></th></tr></thead><tbody>
    ${byDays(items, d => `<tr class="day"><td colspan="${photo ? 6 : 7}">${d}</td></tr>`, (it, i) => `<tr data-i="${i}" class="${it.mark ? 'marked' : ''}" style="${it.mark ? `--m:${markOf(it.mark).color}` : ''}">
      <td class="ocode"><div class="code">${esc(it.code)}</div>${it.aliases ? `<div class="xs faint ellipsis">${esc(it.aliases)}</div>` : ''}${flagChips(it)}${noteLine(it)}</td>
      <td>${carrierPill(carrierOf(it))}</td>
      <td>${fmtTime(it.start)}</td>
      <td>${esc(it.staff || '—')}${it.branch ? `<div class="xs faint">${esc(it.branch)}</div>` : ''}</td>
      ${photo ? '' : `<td class="num">${fmtDur(it.seconds)}</td>`}
      <td class="num">${fmtMB(it.mb)}</td>
      <td class="num"><div class="row nowrap" style="justify-content:flex-end;gap:4px">${markBtn(it, `data-mark="${i}"`)}<span class="btn sm">${icon(isPhoto(it) ? 'image' : 'play', 's')}Xem</span></div></td></tr>`)}
    </tbody></table></div>`;
}

function cards(items) {
  return `<div class="cards">${byDays(items, d => `<div class="day">${d}</div>`, (it, i) => `<div class="ocard ${it.mark ? 'card-row marked' : ''}" data-i="${i}" style="${it.mark ? `--m:${markOf(it.mark).color}` : ''}">
    <div class="thumb ${isPhoto(it) ? 'photo' : ''}">${icon(isPhoto(it) ? 'image' : 'play')}</div>
    <div class="grow"><div class="code ellipsis">${esc(it.code)}</div>
      <div class="oline">${carrierPill(carrierOf(it))}<span>${icon('clock', 's')}${fmtTime(it.start)}</span>${isPhoto(it) ? '' : `<span>${icon('video', 's')}${fmtDur(it.seconds)}</span>`}</div>
      ${it.staff || it.branch ? `<div class="oline"><span class="ellipsis">${icon('user', 's')}${esc([it.staff, it.branch].filter(Boolean).join(' · '))}</span></div>` : ''}
      ${flagChips(it)}${noteLine(it)}</div>
    ${markBtn(it, `data-mark="${i}"`)}</div>`)}</div>`;
}

// ------------------------------------------------ tải ảnh / video về máy
// đơn chép từ cửa hàng loại cũ: mã đơn giữ nguyên, tệp đang dùng nằm trong link
const fileId = it => encodeURIComponent((/\/file\/d\/([\w-]+)/.exec(it.link || '') || [])[1] || it.id);
const canSaveFile = f => { try { return !!navigator.canShare?.({files: [f]}); } catch { return false; } };
/** App tự tải tệp rồi mới lưu: iPhone mở bảng chia sẻ (Lưu video / Lưu hình ảnh), máy khác lưu vào thư mục Tải về.
 *  Không mở link Google Drive nữa vì app cài trên màn hình chính iPhone mở link đó không lưu được gì. */
async function fetchFile(it, signal, onPct, okType) {
  const r = await callFile(it.id, signal), mime = r.headers.get('content-type').split(';')[0];
  if (okType && !okType(mime)) { r.body.cancel().catch(() => {}); throw new Error('Máy không phát được loại video này'); }
  const total = Number(r.headers.get('content-length')) || 0, parts = [], rd = r.body.getReader();
  let got = 0;
  for (;;) {
    const {done, value} = await rd.read();
    if (done) break;
    parts.push(value); got += value.length;
    onPct(Math.min(99, Math.round(got / (total || (Number(it.mb) || 1) * 1048576) * 100)));
  }
  if (!got || got < total) throw new Error('Tải chưa đủ');
  const ext = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/webm': 'webm', 'video/quicktime': 'mov'}[mime] || (isPhoto(it) ? 'jpg' : 'mp4');
  const t = new Date(it.start), name = `${String(it.code || 'don').replace(/[^\w-]+/g, '-').slice(0, 60)}_${pad(t.getDate())}-${pad(t.getMonth() + 1)}-${t.getFullYear()}_${pad(t.getHours())}h${pad(t.getMinutes())}.${ext}`;
  return new File(parts, name, {type: mime});
}
function bindSave(a, it, signal) {
  const label = (ic, t) => { a.innerHTML = icon(ic) + t; };
  let file = null, busy = false, viaDrive = !session.get()?.cloud;
  const save = async () => {
    if (!isIOS()) { download(file.name, file); toast('Đã lưu vào thư mục Tải về'); return; }
    if (!canSaveFile(file)) { viaDrive = true; label('download', 'Tải về'); toast('Máy này chưa lưu thẳng được. Bấm lần nữa để tải qua Google Drive', 'bad'); return; }
    try { await navigator.share({files: [file]}); } catch (e) {
      // tải lâu quá thì iPhone đòi bấm thêm một lần mới cho mở bảng lưu
      if (e.name !== 'AbortError') toast(`Tải xong. Bấm "Lưu vào máy" rồi chọn ${isPhoto(it) ? 'Lưu hình ảnh' : 'Lưu video'}`);
    }
  };
  a.addEventListener('click', async e => {
    if (viaDrive) return; // để link Google Drive chạy như thường
    e.preventDefault();
    if (busy) return;
    busy = true;
    try {
      if (!file) {
        label('download', 'Đang tải…');
        file = await fetchFile(it, signal, p => label('download', `Đang tải ${p}%`));
        label('download', isIOS() ? 'Lưu vào máy' : 'Tải về');
      }
      await save();
    } catch (x) {
      if (signal.aborted) return;
      label('download', 'Tải về');
      if (navigator.onLine === false) toast('Đang mất mạng, có mạng rồi bấm tải lại', 'bad');
      else { viaDrive = true; toast('Chưa tải được. Bấm lần nữa để tải qua Google Drive', 'bad'); }
    } finally { busy = false; }
  });
}

// ------------------------------------------------ đơn đã xóa video, lịch sử xóa
function openXoa(it) {
  const photo = isPhoto(it);
  dialog({title: `<span class="mono">${esc(it.code)}</span>`, body: `<div class="alert mb">${icon('trash')}<div>${photo ? 'Ảnh' : 'Video'} của đơn này <b>đã bị xóa</b>. Quét lại mã này sẽ ${photo ? 'chụp' : 'quay'} như đơn mới, không báo trùng.</div></div>
    <dl class="kv"><dt>Người xóa</dt><dd><b>${esc(aiXoa(it))}</b></dd><dt>Xóa lúc</dt><dd>${fmtDateTime(it.xoa)}</dd>
      <dt>${photo ? 'Giờ chụp' : 'Giờ quay'}</dt><dd>${fmtDateTime(it.start)}</dd>${photo ? '' : `<dt>Thời lượng</dt><dd>${fmtDur(it.seconds)}</dd>`}
      <dt>Loại</dt><dd>${esc(typeLabel(it.type))}</dd><dt>${photo ? 'Người bàn giao' : 'Người đóng'}</dt><dd>${esc(it.staff || '-')}</dd>
      ${it.branch ? `<dt>Chi nhánh</dt><dd>${esc(it.branch)}</dd>` : ''}${it.aliases ? `<dt>Mã khác</dt><dd class="mono">${esc(it.aliases)}</dd>` : ''}${it.note ? `<dt>Ghi chú</dt><dd>${esc(it.note)}</dd>` : ''}</dl>`});
}
function openGone(branch = '', photo = false) {
  let l = [], seq = 0;
  const ten = photo ? 'Ảnh' : 'Video';
  const d = dialog({title: ten + ' đã xóa', size: 'mid', body: `<div class="input-group search mb">${icon('search')}<input class="input" data-q placeholder="Tìm mã đơn" autocomplete="off" enterkeyhint="search"></div>
    <div class="list" data-l></div><div class="center mt"><button class="btn hide" data-more>Xem thêm</button></div><p class="hint mt-s">Chỉ chủ cửa hàng và quản lý chi nhánh thấy mục này. ${ten} đã xóa không xem lại được. Danh sách lưu trong 1 năm.</p>`}), b = d.body;
  const tai = async them => {
    const my = ++seq, q = $('[data-q]', b).value.trim();
    if (!them) { l = []; $('[data-l]', b).innerHTML = '<div class="empty small muted">Đang tải…</div>'; }
    try {
      const r = await call('goneLog', {q, kind: photo ? 'giao' : 'video', offset: l.length, ...(branch ? {branch} : {})}, {timeout: 30000});
      if (my !== seq) return;
      l = l.concat(r.items);
      $('[data-l]', b).innerHTML = l.length ? l.map((it, i) => `<div class="list-item" data-g="${i}" style="cursor:pointer"><div class="ico-box">${icon(isPhoto(it) ? 'image' : 'video')}</div><div class="grow" style="min-width:0">
        <div class="mono ellipsis" style="font-weight:650">${esc(it.code)}</div>
        <div class="small"><b>${esc(aiXoa(it))}</b> xóa lúc ${fmtDateTime(it.xoa)}</div>
        <div class="xs faint">${esc(typeLabel(it.type))} · ${isPhoto(it) ? 'chụp' : 'quay'} ${fmtDateTime(it.start)}${it.staff ? ' · ' + esc(it.staff) : ''}${it.branch ? ' · ' + esc(it.branch) : ''}</div></div></div>`).join('') : `<div class="empty small muted">${q ? 'Không có mã này trong mục đã xóa' : `Chưa xóa ${photo ? 'ảnh' : 'video'} nào`}</div>`;
      $$('[data-g]', b).forEach(x => x.onclick = () => openXoa(l[+x.dataset.g]));
      $('[data-more]', b).classList.toggle('hide', !r.more);
    } catch (e) { if (my === seq) $('[data-l]', b).innerHTML = `<div class="alert warn">${icon('wifi-off')}<div>${esc(e.message)}</div></div>`; }
  };
  $('[data-q]', b).addEventListener('input', debounce(() => tai(), 400));
  $('[data-more]', b).onclick = () => tai(true);
  tai();
}
// ------------------------------------------------ chi tiết đơn
export function openDetail(it, onChange) {
  const dl = `https://drive.google.com/uc?export=download&id=${fileId(it)}`;
  const photo = isPhoto(it), what = photo ? 'ảnh bàn giao' : 'video';
  // video của cửa hàng loại mới: phát bằng trình phát của app; ảnh, cửa hàng loại cũ và khi trục trặc: khung xem của Google Drive
  const own = !photo && !!session.get()?.cloud;
  const drive = `<iframe src="https://drive.google.com/file/d/${fileId(it)}/preview" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
  const stop = new AbortController(); // đóng khung thì thôi tải
  const d = dialog({
    title: `<span class="mono">${esc(it.code)}</span>`, size: 'wide', onClose: () => stop.abort(),
    body: `<div class="detail">
      <div>
        <div class="player xem">${own ? '' : drive}</div>
        <p class="xs faint mt-s" data-vnote ${own ? 'hidden' : ''}>${photo ? 'Ảnh bàn giao cho đơn vị vận chuyển, có đóng dấu mã đơn và giờ chụp.' : 'Video vừa tải lên có thể cần vài phút để Google Drive xử lý trước khi phát được.'}</p>
        <div class="row mt-s">
          ${license.feature('share') ? `<button class="btn" data-share>${icon('share')}Chia sẻ</button>
          <button class="btn" data-copy>${icon('link')}Sao chép link</button>` : ''}
          <a class="btn" data-dl href="${dl}" target="_blank" rel="noopener">${icon('download')}Tải về</a>
          <a class="btn" href="${esc(it.link)}" target="_blank" rel="noopener">${icon('external')}Mở Drive</a>
        </div>
      </div>
      <div class="col">
        <div class="box"><h3>Thông tin đơn</h3><dl class="kv">
          <dt>Hãng vận chuyển</dt><dd>${carrierPill(carrierOf(it))}${carrierOf(it).id === 'khac' && !isStaff() ? ` <a class="small" data-assign href="#/cai-dat?tab=quetma&prefix=${encodeURIComponent(String(it.code).slice(0, 4).toUpperCase())}">Gán đơn vị</a>` : ''}</dd>
          <dt>${photo ? 'Giờ chụp' : 'Thời gian'}</dt><dd>${fmtDateTime(it.start)}</dd>
          ${photo ? '' : `<dt>Thời lượng</dt><dd>${fmtDur(it.seconds)}</dd>`}
          ${it.branch ? `<dt>Chi nhánh</dt><dd>${esc(it.branch)}</dd>` : ''}
          <dt>${photo ? 'Người bàn giao' : 'Người đóng'}</dt><dd><b>${esc(it.staff || '-')}</b></dd>
          <dt>Thiết bị</dt><dd>${esc(it.device || '-')}</dd>
          ${it.aliases ? `<dt>Mã khác</dt><dd class="mono">${esc(it.aliases)}</dd>` : ''}
          <dt>Dung lượng</dt><dd>${fmtMB(it.mb)}</dd>
        </dl></div>
        <div data-related></div>
        <div class="box"><h3>${photo ? 'Ghi chú' : 'Loại đơn và ghi chú'}</h3>
        ${photo ? '<input type="hidden" data-type value="giao">' : `<select class="input" data-type aria-label="Loại đơn">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${k === it.type ? 'selected' : ''}>${t.label}</option>`).join('')}</select>`}
        <textarea class="input" data-note aria-label="Ghi chú" placeholder="Ghi chú, ví dụ: khách báo thiếu hàng, đã gửi video cho sàn…">${esc(it.note)}</textarea>
        <div class="row">
          ${multiFlags() ? '' : `<button class="btn ${it.flag ? 'on' : ''}" data-flag>${icon('flag')}${it.flag ? 'Bỏ gắn cờ' : 'Gắn cờ khiếu nại'}</button>`}
          <button class="btn pri" data-save>${icon('check')}Lưu</button>
        </div></div>
        ${multiFlags() ? `<div class="box"><h3>Gắn cờ</h3><div class="hint">Đơn gắn cờ không bị tự xóa khi hết hạn lưu</div><div class="flags" data-flags></div>
          <div class="row nowrap"><input class="input sm grow" data-newflag placeholder="Nhãn mới, ví dụ: Sai màu" maxlength="40"><button class="btn sm" data-addflag type="button">${icon('plus', 's')}Thêm</button></div></div>` : ''}
        ${marksOn() && canManage() ? `<div class="box"><h3>Đánh dấu sao</h3><div class="hint">Vẫn tự xóa khi hết hạn lưu</div><div class="row" data-marks style="gap:10px"></div></div>` : ''}
        <div class="grow"></div>
        ${canManage() ? `<button class="btn danger mt" data-del>${icon('trash')}Xóa ${what}</button>` : ''}
      </div></div>`,
  });
  const b = d.body;
  bindSave($('[data-dl]', b), it, stop.signal);
  if (own) mountPlayer($('.player', b), {id: it.id, seconds: Number(it.seconds) || 0, signal: stop.signal, fetchFile: (onPct, okType) => fetchFile(it, stop.signal, onPct, okType),
    onFail: () => { $('.player', b).innerHTML = drive; $('[data-vnote]', b).hidden = false; }});
  // video đóng hàng <-> ảnh bàn giao của cùng mã đơn
  call('list', {q: it.code, limit: 20}).then(r => {
    const rel = (r.items || []).filter(x => x.id !== it.id && (x.code === it.code || String(x.aliases || '').split(/\s+/).includes(it.code)));
    const box = $('[data-related]', b);
    if (!box || !rel.length) return;
    box.innerHTML = `<div class="related mt"><div class="label">Cùng mã đơn</div>${rel.map((x, i) => `<button type="button" class="rel-item" data-rel="${i}">${icon(isPhoto(x) ? 'truck' : 'video', 's')}<span class="grow">${isPhoto(x) ? 'Ảnh bàn giao ĐVVC' : 'Video ' + esc(typeLabel(x.type).toLowerCase())}</span><span class="xs faint">${fmtTime(x.start)} ${fmtDate(x.start).slice(0, 5)}</span></button>`).join('')}</div>`;
    $$('[data-rel]', box).forEach(x => x.onclick = () => { d.close(); // đơn khác cùng mã: sửa / xóa thì tải lại danh sách, không đụng vào dòng đang mở lúc đầu
      openDetail(rel[+x.dataset.rel], () => { window.dispatchEvent(new CustomEvent('qd:refresh', {detail: {force: true, wait() {}}})); }); });
  }).catch(() => {});
  const shareText = `${photo ? 'Ảnh bàn giao' : 'Video đóng gói'} đơn ${it.code} (${fmtDateTime(it.start)})${session.get()?.shopName ? ' - ' + session.get().shopName : ''}`;
  if ($('[data-share]', b)) $('[data-share]', b).onclick = async () => {
    if (navigator.share) navigator.share({title: shareText, text: shareText, url: it.link}).catch(() => {});
    else { await copyText(`${shareText}\n${it.link}`); toast('Đã sao chép link ' + what); }
  };
  if ($('[data-copy]', b)) $('[data-copy]', b).onclick = async () => { await copyText(it.link); toast('Đã sao chép link ' + what); };
  // ---- nhiều cờ: bấm nhãn để gắn / bỏ, lưu ngay
  const flagBox = $('[data-flags]', b);
  const drawFlags = () => {
    if (!flagBox) return;
    const cur = flagsOf(it);
    const names = [...new Set([...flagLabels().map(l => l.name), ...cur])];
    flagBox.innerHTML = names.map(n => `<button type="button" class="flag-chip pick ${cur.includes(n) ? 'on' : ''}" data-fl="${esc(n)}" style="--c:${labelColor(n)}">${icon('flag', 's')}${esc(n)}</button>`).join('');
    $$('[data-fl]', flagBox).forEach(x => x.onclick = () => setFlag(x.dataset.fl, !cur.includes(x.dataset.fl)));
  };
  // chỉ gửi đúng nhãn vừa bấm: người khác gắn cờ cùng lúc trên máy khác không bị mất
  async function setFlag(n, on) {
    flagBox.style.opacity = .5;
    try {
      const r = await call('update', {id: it.id, ...(session.get()?.cloud ? {[on ? 'addFlag' : 'delFlag']: n} : {flags: on ? [...flagsOf(it), n] : flagsOf(it).filter(v => v !== n)})});
      Object.assign(it, r.item);
      onChange?.(r.item);
    } catch (ex) { toast(ex.message, 'bad'); } finally { flagBox.style.opacity = 1; drawFlags(); }
  }
  drawFlags();
  if ($('[data-addflag]', b)) {
    const add = () => {
      const inp = $('[data-newflag]', b);
      const n = addFlagLabel(inp.value);
      if (!n) return;
      inp.value = '';
      if (!flagsOf(it).includes(n)) setFlag(n, true);
    };
    $('[data-addflag]', b).onclick = add;
    $('[data-newflag]', b).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  }
  // ---- đánh dấu
  const markBox = $('[data-marks]', b);
  const drawMarks = () => {
    if (!markBox) return;
    markBox.innerHTML = MARKS.map(m => `<button type="button" class="mark-dot ${it.mark === m.id ? 'on' : ''}" data-mk="${m.id}" style="--m:${m.color}" title="${m.name}"></button>`).join('')
      + `<button type="button" class="btn sm ghost" data-mk="">${icon('x', 's')}Bỏ</button>`;
    $$('[data-mk]', markBox).forEach(x => x.onclick = async () => {
      markBox.style.opacity = .5;
      try { const r = await call('update', {id: it.id, mark: x.dataset.mk}); Object.assign(it, r.item); onChange?.(r.item); }
      catch (ex) { toast(ex.message, 'bad'); } finally { markBox.style.opacity = 1; drawMarks(); }
    });
  };
  drawMarks();
  if ($('[data-flag]', b)) $('[data-flag]', b).onclick = async e => {
    const btn = e.currentTarget;
    setBusy(btn, true);
    try {
      const r = await call('update', {id: it.id, flag: !it.flag});
      Object.assign(it, r.item);
      btn.classList.toggle('on', it.flag);
      setBusy(btn, false);
      btn.innerHTML = `${icon('flag')}${it.flag ? 'Bỏ gắn cờ' : 'Gắn cờ khiếu nại'}`;
      toast(it.flag ? 'Đã gắn cờ. Video này không bị tự xóa.' : 'Đã bỏ gắn cờ');
      onChange?.(r.item);
    } catch (ex) { setBusy(btn, false); toast(ex.message, 'bad'); }
  };
  $('[data-assign]', b)?.addEventListener('click', () => d.close());
  // chỉ gửi ô đã sửa: mở sẵn đơn rồi bấm Lưu không xóa ghi chú người khác vừa ghi
  const was = {note: $('[data-note]', b)?.value, type: $('[data-type]', b)?.value};
  $('[data-save]', b).onclick = async e => {
    const btn = e.currentTarget, now = {note: $('[data-note]', b).value, type: $('[data-type]', b).value}, ch = {};
    for (const k of ['note', 'type']) if (now[k] !== was[k]) ch[k] = now[k];
    if (!Object.keys(ch).length) return toast('Chưa có gì thay đổi');
    setBusy(btn, true);
    try {
      const r = await call('update', {id: it.id, ...ch});
      Object.assign(it, r.item); Object.assign(was, now);
      toast('Đã lưu');
      onChange?.(r.item);
    } catch (ex) { toast(ex.message, 'bad'); } finally { setBusy(btn, false); }
  };
  if ($('[data-del]', b)) $('[data-del]', b).onclick = async () => {
    if (!await confirmBox(`${flagsOf(it).length ? 'Đơn này <b>đang gắn cờ</b>. ' : ''}Xóa ${what} đơn <b>${esc(it.code)}</b>? Không khôi phục được từ ứng dụng.${hasFeature('gone') ? `<br><br>${photo ? 'Ảnh chuyển sang mục “Ảnh' : 'Đơn chuyển sang mục “Video'} đã xóa”. Quét lại mã này sẽ không báo trùng.` : ''}`, {danger: true, ok: 'Xóa'})) return;
    try {
      await call('remove', {id: it.id});
      quen([it]);
      toast('Đã xóa ' + what);
      d.close();
      onChange?.(null);
    } catch (ex) { toast(ex.message, 'bad'); }
  };
}
