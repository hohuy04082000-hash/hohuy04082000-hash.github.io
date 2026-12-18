// Trang Đơn hàng: tìm kiếm, lọc, xem video, gắn cờ, ghi chú, chia sẻ, xuất Excel
import {$, $$, esc, fmtDate, fmtTime, fmtDur, fmtMB, fmtBytes, fmtDateTime, relDay, startOfDay, TYPES, typeLabel, copyText, download, debounce, pad} from '../util.js';
import {icon, toast, dialog, confirmBox, setBusy} from '../ui.js';
import {call} from '../api.js';
import {uploader} from '../uploader.js';
import {queue} from '../db.js';
import {recent, session, isStaff} from '../store.js';
import {license} from '../license.js';
import {scanOnce} from './scan.js';
import {carrierOf, carrierOptions, carrierPill} from '../carrier.js';

const PAGE = 50;
let stationNames = null, staffNames = null;

function rangeOf(r, from, to) {
  const now = new Date();
  if (r === 'today') return {from: startOfDay()};
  if (r === '7') return {from: startOfDay() - 6 * 864e5};
  if (r === '30') return {from: startOfDay() - 29 * 864e5};
  if (r === 'month') return {from: new Date(now.getFullYear(), now.getMonth(), 1).getTime()};
  if (r === 'custom') {
    const o = {};
    if (from) o.from = new Date(from + 'T00:00:00').getTime();
    if (to) o.to = new Date(to + 'T23:59:59').getTime();
    return o;
  }
  return {};
}

export function render(page, {topRight}) {
  const params = new URLSearchParams((location.hash.split('?')[1]) || '');
  const f = {q: params.get('q') || '', range: params.get('q') ? 'all' : 'all', from: '', to: '', station: '', staff: '', type: '', carrier: params.get('carrier') || '', flag: false};
  let all = null; // khi lọc theo đơn vị vận chuyển: toàn bộ kết quả đã lọc ở máy
  let items = [], total = 0, loading = false;

  topRight.innerHTML = license.feature('export') ? `<button class="btn" id="exportBtn" title="Xuất Excel">${icon('download')}<span class="hide-m">Xuất Excel</span></button>` : '';
  page.innerHTML = `
    <div id="pending"></div>
    <div class="toolbar">
      <div class="input-group search">${icon('search')}<input class="input" id="q" placeholder="Tìm mã vận đơn, mã khác, ghi chú…" value="${esc(f.q)}" enterkeyhint="search" autocomplete="off"></div>
      <button class="btn" id="scanBtn" title="Quét mã bằng camera">${icon('scan')}<span class="hide-m">Quét mã</span></button>
    </div>
    <div class="filters mb">
      <select class="input sm" id="range">
        <option value="all">Tất cả thời gian</option><option value="today">Hôm nay</option><option value="7">7 ngày qua</option>
        <option value="30">30 ngày qua</option><option value="month">Tháng này</option><option value="custom">Chọn ngày…</option></select>
      <input class="input sm hide" type="date" id="from"><input class="input sm hide" type="date" id="to">
      <select class="input sm" id="station"><option value="">Tất cả bàn</option></select>
      <select class="input sm hide" id="staff"><option value="">Tất cả người đóng</option></select>
      <select class="input sm" id="carrier"><option value="">Tất cả đơn vị VC</option>${carrierOptions().map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select>
      <select class="input sm" id="type"><option value="">Tất cả loại</option>${Object.entries(TYPES).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join('')}</select>
      <button class="btn sm" id="flagBtn">${icon('flag', 's')}Gắn cờ</button>
      <span class="grow"></span><span class="small muted" id="count"></span>
    </div>
    <div id="results"></div>
    <div class="center mt"><button class="btn hide" id="more">Xem thêm</button></div>`;
  const res = $('#results', page);

  // ------------------------------------------------ bộ lọc
  const reload = () => load(true);
  $('#q', page).addEventListener('input', debounce(() => { f.q = $('#q', page).value.trim(); reload(); }, 450));
  $('#q', page).addEventListener('keydown', e => { if (e.key === 'Enter') { e.target.blur(); f.q = e.target.value.trim(); reload(); } });
  $('#range', page).onchange = e => {
    f.range = e.target.value;
    $('#from', page).classList.toggle('hide', f.range !== 'custom');
    $('#to', page).classList.toggle('hide', f.range !== 'custom');
    reload();
  };
  $('#from', page).onchange = e => { f.from = e.target.value; reload(); };
  $('#to', page).onchange = e => { f.to = e.target.value; reload(); };
  $('#station', page).onchange = e => { f.station = e.target.value; reload(); };
  $('#staff', page).onchange = e => { f.staff = e.target.value; reload(); };
  $('#type', page).onchange = e => { f.type = e.target.value; reload(); };
  $('#carrier', page).value = f.carrier;
  $('#carrier', page).onchange = e => { f.carrier = e.target.value; reload(); };
  $('#flagBtn', page).onclick = e => { f.flag = !f.flag; e.currentTarget.classList.toggle('on', f.flag); reload(); };
  $('#more', page).onclick = () => load(false);
  $('#scanBtn', page).onclick = async () => {
    const code = await scanOnce();
    if (code) { $('#q', page).value = code; f.q = code; reload(); }
  };
  if ($('#exportBtn')) $('#exportBtn').onclick = e => exportCsv(e.currentTarget);

  const query = () => ({q: f.q, station: f.station, staff: f.staff, type: f.type, flag: f.flag, ...rangeOf(f.range, f.from, f.to)});

  async function loadStations() {
    if (!stationNames) {
      try {
        const st = await call('stats', {days: 7});
        stationNames = st.byStation.map(s => s.name);
        staffNames = (st.byStaff || []).map(s => s.name).filter(n => n !== '-');
      } catch { stationNames = []; staffNames = []; }
    }
    const sf = $('#staff', page);
    if (sf) {
      const names = staffNames || [];
      sf.innerHTML = '<option value="">Tất cả người đóng</option>' + names.map(n => `<option>${esc(n)}</option>`).join('');
      sf.value = f.staff;
      sf.classList.toggle('hide', !names.length);
    }
    const sel = $('#station', page);
    if (sel) sel.innerHTML = '<option value="">Tất cả bàn</option>' + stationNames.map(n => `<option>${esc(n)}</option>`).join('');
    if (sel) sel.value = f.station;
  }

  async function load(reset) {
    if (loading && !reset) return;
    loading = true;
    const my = (load.seq = (load.seq || 0) + 1);
    if (reset) { items = []; res.innerHTML = skeleton(); }
    $('#more', page).classList.add('hide');
    try {
      if (f.carrier) {
        // máy chủ không biết đơn vị vận chuyển: tải đơn theo các bộ lọc khác rồi lọc tại máy
        if (reset || !all) {
          const d = await call('list', {...query(), offset: 0, limit: 5000}, {timeout: 90000});
          if (my !== load.seq) return;
          all = d.items.filter(it => carrierOf(it).id === f.carrier);
        }
        items = all.slice(0, items.length + PAGE);
        total = all.length;
        draw();
        return;
      }
      all = null;
      const d = await call('list', {...query(), offset: items.length, limit: PAGE}, {timeout: 45000});
      if (my !== load.seq) return;
      items = items.concat(d.items);
      total = d.total;
      draw();
    } catch (e) {
      if (my !== load.seq) return;
      const local = recent.list().filter(it => !f.q || (it.code + ' ' + (it.aliases || '')).toUpperCase().includes(f.q.toUpperCase()));
      res.innerHTML = `<div class="alert warn mb">${icon('wifi-off')}<div><b>Không tải được danh sách:</b> ${esc(e.message)}${local.length ? '<br>Đang hiện các đơn vừa tải lên từ thiết bị này.' : ''}</div></div>`;
      items = local; total = local.length;
      if (local.length) res.insertAdjacentHTML('beforeend', table(local) + cards(local));
      bindRows();
    } finally { if (my === load.seq) loading = false; }
  }

  function draw() {
    $('#count', page).textContent = total ? `${total.toLocaleString('vi-VN')} đơn` : '';
    if (!items.length) {
      res.innerHTML = `<div class="card empty">${icon('search', 'xl')}<h3>${f.q ? 'Không tìm thấy đơn' : 'Chưa có đơn nào'}</h3><p>${f.q ? `Không có video nào khớp với "${esc(f.q)}". Thử bỏ bớt bộ lọc.` : 'Video đơn hàng sẽ hiện ở đây sau khi quay và tải lên.'}</p></div>`;
      return;
    }
    res.innerHTML = table(items) + cards(items);
    bindRows();
    $('#more', page).classList.toggle('hide', items.length >= total);
  }

  function bindRows() {
    $$('[data-i]', res).forEach(r => r.onclick = () => openDetail(items[+r.dataset.i], updated => {
      if (updated === null) { const gone = items.splice(+r.dataset.i, 1)[0]; total--; if (all) all = all.filter(x => x !== gone); } else Object.assign(items[+r.dataset.i], updated);
      draw();
    }));
  }

  // ------------------------------------------------ video chờ tải lên trên thiết bị này
  function drawPending() {
    const el = $('#pending', page);
    if (!el) return;
    const list = uploader.items;
    if (!list.length) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="card mb"><div class="card-head">${icon('cloud')}<h3 class="grow">Chờ tải lên từ thiết bị này (${list.length})</h3>
      ${uploader.error ? `<span class="small" style="color:var(--bad)">${esc(uploader.error)}</span>` : ''}
      <button class="btn sm" id="retryUp">${icon('refresh', 's')}Thử lại</button></div>
      <div class="card-body" style="padding-top:6px;padding-bottom:6px"><div class="list">${list.map(it => `
        <div class="list-item"><div class="ico-box">${icon('video')}</div><div class="grow">
          <div class="mono" style="font-weight:650">${esc(it.code)}</div>
          <div class="xs faint">${fmtDateTime(it.start)} · ${esc(it.station || '')} · ${fmtBytes(it.size)}</div>
          ${uploader.current?.id === it.id ? `<div class="progress mt-s"><i style="width:${uploader.current.pct}%"></i></div>` : ''}</div>
          <button class="btn sm" data-play="${esc(it.id)}">${icon('play', 's')}</button>
          ${isStaff() ? '' : `<button class="btn sm danger" data-del="${esc(it.id)}">${icon('trash', 's')}</button>`}</div>`).join('')}</div></div></div>`;
    $('#retryUp', el).onclick = () => uploader.kick();
    $$('[data-del]', el).forEach(b => b.onclick = async () => {
      if (await confirmBox('Video này chưa được tải lên. Xóa sẽ mất hẳn video. Bạn chắc chắn?', {danger: true, ok: 'Xóa video'})) uploader.remove(b.dataset.del);
    });
    $$('[data-play]', el).forEach(b => b.onclick = async () => {
      const it = await queue.get(b.dataset.play);
      if (!it) return;
      const url = URL.createObjectURL(it.blob);
      dialog({title: esc(it.meta.code), size: 'wide', body: `<div class="player"><video src="${url}" controls autoplay playsinline></video></div><p class="small muted mt-s">Video đang nằm trên thiết bị này, chờ tải lên Google Drive.</p>`, onClose: () => URL.revokeObjectURL(url)});
    });
  }
  uploader.addEventListener('change', drawPending);
  const onUploaded = () => { stationNames = null; staffNames = null; if (!f.q) load(true); };
  uploader.addEventListener('uploaded', onUploaded);

  // ------------------------------------------------ xuất Excel (CSV)
  async function exportCsv(btn) {
    setBusy(btn, true);
    try {
      const d = await call('list', {...query(), offset: 0, limit: 5000}, {timeout: 90000});
      if (f.carrier) d.items = d.items.filter(it => carrierOf(it).id === f.carrier);
      const head = ['Ngày', 'Giờ', 'Mã đơn', 'Mã khác', 'Đơn vị vận chuyển', 'Loại', 'Bàn', 'Người đóng', 'Thiết bị', 'Thời lượng (giây)', 'Dung lượng (MB)', 'Gắn cờ', 'Ghi chú', 'Link video'];
      const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = d.items.map(it => [fmtDate(it.start), fmtTime(it.start), it.code, it.aliases, carrierOf(it).name, typeLabel(it.type), it.station, it.staff || '', it.device, it.seconds, it.mb, it.flag ? 'Có' : '', it.note, it.link].map(q).join(','));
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
  };
}

function skeleton() {
  return `<div class="card">${Array.from({length: 6}, () => `<div style="display:flex;gap:16px;padding:16px 20px;border-bottom:1px solid var(--line-2)"><div class="skel" style="height:16px;width:30%"></div><div class="skel" style="height:16px;width:15%"></div><div class="skel" style="height:16px;width:20%"></div></div>`).join('')}</div>`;
}

function typePill(t) {
  const cls = {dong: 'blue', hoan: 'warn', kiem: 'ok'}[t] || 'blue';
  return `<span class="pill ${cls}">${esc(typeLabel(t))}</span>`;
}

function table(items) {
  return `<div class="card table-wrap"><table class="table"><thead><tr>
    <th>Mã đơn</th><th>Đơn vị VC</th><th>Thời gian</th><th>Loại</th><th>Bàn</th><th>Người đóng</th><th class="num">Thời lượng</th><th class="num">Dung lượng</th><th></th></tr></thead><tbody>
    ${items.map((it, i) => `<tr data-i="${i}">
      <td><div class="code">${esc(it.code)}</div>${it.aliases ? `<div class="xs faint ellipsis" style="max-width:260px">${esc(it.aliases)}</div>` : ''}${it.note ? `<div class="xs muted ellipsis" style="max-width:260px">📝 ${esc(it.note)}</div>` : ''}</td>
      <td>${carrierPill(carrierOf(it))}</td>
      <td><div>${fmtTime(it.start)}</div><div class="xs faint">${relDay(it.start)}</div></td>
      <td>${typePill(it.type)}</td>
      <td>${esc(it.station)}</td>
      <td>${esc(it.staff || '')}</td>
      <td class="num">${fmtDur(it.seconds)}</td>
      <td class="num">${fmtMB(it.mb)}</td>
      <td class="num">${it.flag ? `<span class="flag-on">${icon('flag', 's')}</span>` : ''} <span class="btn sm">${icon('play', 's')}Xem</span></td></tr>`).join('')}
    </tbody></table></div>`;
}

function cards(items) {
  return `<div class="cards">${items.map((it, i) => `<div class="ocard" data-i="${i}">
    <div class="thumb">${icon('play')}</div>
    <div class="grow"><div class="code ellipsis">${esc(it.code)}</div>
      <div style="margin:2px 0">${carrierPill(carrierOf(it))}</div>
      <div class="xs faint">${fmtTime(it.start)} · ${relDay(it.start)} · ${esc(it.station)}${it.staff ? ' · ' + esc(it.staff) : ''} · ${fmtDur(it.seconds)}</div>
      ${it.note ? `<div class="xs muted ellipsis">📝 ${esc(it.note)}</div>` : ''}</div>
    ${it.flag ? `<span class="flag-on">${icon('flag', 's')}</span>` : ''}${it.type !== 'dong' ? typePill(it.type) : ''}</div>`).join('')}</div>`;
}

// ------------------------------------------------ chi tiết đơn
export function openDetail(it, onChange) {
  const dl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(it.id)}`;
  const d = dialog({
    title: `<span class="mono">${esc(it.code)}</span>`, size: 'wide',
    body: `<div class="detail">
      <div>
        <div class="player"><iframe src="https://drive.google.com/file/d/${encodeURIComponent(it.id)}/preview" allow="autoplay; fullscreen" allowfullscreen></iframe></div>
        <p class="xs faint mt-s">Video vừa tải lên có thể cần vài phút để Google Drive xử lý trước khi phát được.</p>
        <div class="row mt-s">
          ${license.feature('share') ? `<button class="btn" data-share>${icon('share')}Chia sẻ</button>
          <button class="btn" data-copy>${icon('link')}Sao chép link</button>` : ''}
          <a class="btn" href="${dl}" target="_blank" rel="noopener">${icon('download')}Tải về</a>
          <a class="btn" href="${esc(it.link)}" target="_blank" rel="noopener">${icon('external')}Mở Drive</a>
        </div>
      </div>
      <div class="col">
        <dl class="kv">
          <dt>Đơn vị VC</dt><dd>${carrierPill(carrierOf(it))}${carrierOf(it).id === 'khac' && !isStaff() ? ` <a class="small" data-assign href="#/cai-dat?tab=quetma&prefix=${encodeURIComponent(String(it.code).slice(0, 4).toUpperCase())}">Gán đơn vị</a>` : ''}</dd>
          <dt>Thời gian</dt><dd>${fmtDateTime(it.start)}</dd>
          <dt>Thời lượng</dt><dd>${fmtDur(it.seconds)}</dd>
          <dt>Bàn</dt><dd>${esc(it.station || '-')}</dd>
          <dt>Người đóng</dt><dd><b>${esc(it.staff || '-')}</b></dd>
          <dt>Thiết bị</dt><dd>${esc(it.device || '-')}</dd>
          ${it.aliases ? `<dt>Mã khác</dt><dd class="mono">${esc(it.aliases)}</dd>` : ''}
          <dt>Dung lượng</dt><dd>${fmtMB(it.mb)}</dd>
        </dl>
        <div class="field mt"><label>Loại đơn</label><select class="input" data-type>${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${k === it.type ? 'selected' : ''}>${t.label}</option>`).join('')}</select></div>
        <div class="field"><label>Ghi chú</label><textarea class="input" data-note placeholder="Ví dụ: khách báo thiếu hàng, đã gửi video cho sàn…">${esc(it.note)}</textarea></div>
        <div class="row">
          <button class="btn ${it.flag ? 'on' : ''}" data-flag>${icon('flag')}${it.flag ? 'Bỏ gắn cờ' : 'Gắn cờ khiếu nại'}</button>
          <button class="btn pri" data-save>${icon('check')}Lưu</button>
        </div>
        <div class="grow"></div>
        ${isStaff() ? '' : `<button class="btn danger mt" data-del>${icon('trash')}Xóa video</button>`}
      </div></div>`,
  });
  const b = d.body;
  const shareText = `Video đóng gói đơn ${it.code} (${fmtDateTime(it.start)})${session.get()?.shopName ? ' - ' + session.get().shopName : ''}`;
  if ($('[data-share]', b)) $('[data-share]', b).onclick = async () => {
    if (navigator.share) navigator.share({title: shareText, text: shareText, url: it.link}).catch(() => {});
    else { await copyText(`${shareText}\n${it.link}`); toast('Đã sao chép link video'); }
  };
  if ($('[data-copy]', b)) $('[data-copy]', b).onclick = async () => { await copyText(it.link); toast('Đã sao chép link video'); };
  $('[data-flag]', b).onclick = async e => {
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
  $('[data-save]', b).onclick = async e => {
    const btn = e.currentTarget;
    setBusy(btn, true);
    try {
      const r = await call('update', {id: it.id, note: $('[data-note]', b).value, type: $('[data-type]', b).value});
      Object.assign(it, r.item);
      toast('Đã lưu');
      onChange?.(r.item);
    } catch (ex) { toast(ex.message, 'bad'); } finally { setBusy(btn, false); }
  };
  if ($('[data-del]', b)) $('[data-del]', b).onclick = async () => {
    if (!await confirmBox(`Xóa video đơn <b>${esc(it.code)}</b>? Video được chuyển vào Thùng rác của Google Drive (khôi phục được trong 30 ngày).`, {danger: true, ok: 'Xóa'})) return;
    try {
      await call('remove', {id: it.id});
      toast('Đã xóa video');
      d.close();
      onChange?.(null);
    } catch (ex) { toast(ex.message, 'bad'); }
  };
}
