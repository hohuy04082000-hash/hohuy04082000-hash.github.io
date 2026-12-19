// Trang Quay đơn: các camera quay, trạng thái
import {carrierPill, detectCarrier} from '../carrier.js';
import {$, esc, fmtDur, fmtTimeS, fmtTime, fmtDate, TYPES} from '../util.js';
import {icon, toast, promptBox} from '../ui.js';
import {rig} from '../rig.js';
import {uploader} from '../uploader.js';
import {settings, isStaff, stations, setStationOn, camLabel} from '../store.js';
import {license} from '../license.js';

export function render(page, {topRight, go}) {
  topRight.innerHTML = `<span id="upMini"></span>`;
  page.innerHTML = `
    <div class="rec-bar">
      <div class="grow" id="recHint"></div>
      <button class="btn" id="addSt">${icon(isStaff() ? 'camera' : 'plus')}<span class="hide-m">Camera</span></button>
      <button class="btn pri" id="toggleAll"></button>
    </div>
    <div class="stations" id="stations"></div>`;
  const wrap = $('#stations', page);
  const tiles = new Map();

  $('#addSt', page).onclick = () => go('cai-dat?tab=ban');
  $('#toggleAll', page).onclick = async e => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      if (rig.running) {
        if (rig.recordingCount && !confirm('Đang quay đơn. Tắt camera sẽ kết thúc và lưu các đơn đang quay. Tiếp tục?')) return;
        await rig.stopAll();
      } else await rig.startAll();
    } finally { b.disabled = false; update(); }
  };

  function build() {
    wrap.innerHTML = '';
    tiles.clear();
    wrap.classList.toggle('one', rig.list.length === 1);
    if (!rig.list.length) {
      // tài khoản có camera nhưng chưa bật camera nào trên máy này (vd. đăng nhập máy mới)
      const off = isStaff() ? [] : stations();
      wrap.innerHTML = off.length
        ? `<div class="card empty">${icon('video', 'xl')}<h3>Chưa bật camera nào trên thiết bị này</h3><p>Tài khoản có ${off.length} camera. Chọn camera sẽ quay trên máy này:</p>
            <div class="row" style="justify-content:center">${off.map((x, i) => `<button class="btn pri" data-on="${i}">${icon(x.source?.kind === 'ip' ? 'cctv' : 'camera')}${esc(camLabel(x))}</button>`).join('')}</div>
            <button class="btn ghost mt" id="goAdd">${icon('plus')}Thêm camera mới</button></div>`
        : `<div class="card empty">${icon('video', 'xl')}<h3>Chưa có camera nào</h3><p>Thêm camera và người đóng trong Cài đặt.</p><button class="btn pri" id="goAdd">${icon('plus')}Thêm camera</button></div>`;
      $('#goAdd', wrap).onclick = () => go('cai-dat?tab=ban');
      wrap.querySelectorAll('[data-on]').forEach(b => b.onclick = () => { setStationOn(off[+b.dataset.on].id, true); rig.reload(); });
      return;
    }
    for (const st of rig.list) {
      const el = document.createElement('div');
      el.className = 'tile';
      const srcLabel = st.cfg.source.kind === 'ip' ? `Camera IP · ${st.cfg.source.label || ''}` : (st.cfg.source.label || 'Camera thiết bị');
      el.innerHTML = `
        <div class="tile-head">
          <div class="grow"><div class="tile-name ellipsis">${esc(camLabel(st.cfg))}</div><div class="xs faint ellipsis">${esc(srcLabel)}</div><div data-staff></div></div>
          <span data-pill></span>
          <select class="input sm" data-type style="width:auto" title="Loại đơn">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join('')}</select>
        </div>
        <div class="tile-view">
          <div class="ph" data-ph></div>
          <div class="aim" data-aim></div>
          <div class="rec-chip"><span class="dot pulse"></span><span data-timer>0:00</span></div>
          <div class="seen hide" data-seen></div>
          <div class="offer hide" data-offer></div>
          <div class="flash" data-flash></div>
        </div>
        <div class="tile-order" data-order></div>
        <div class="tile-foot">
          <button class="btn rec" data-end>${icon('stop')}Kết thúc đơn</button>
          <button class="btn" data-manual>${icon('keyboard')}Nhập mã</button>
          <button class="btn icon hide" data-torch title="Đèn">${icon('zap')}</button>
          <button class="btn icon" data-power title="Bật / tắt camera này">${icon('power')}</button>
        </div>`;
      el.querySelector('.tile-view').prepend(st.canvas);
      el.addEventListener('pointerdown', () => { if (rig.activeId !== st.cfg.id) rig.setActive(st.cfg.id); });
      el.querySelector('.tile-name').onclick = () => go('cai-dat?tab=ban');
      el.querySelector('[data-type]').value = st.type;
      el.querySelector('[data-type]').onchange = e => st.setType(e.target.value);
      el.querySelector('[data-end]').onclick = () => st.closeOrder('stopped');
      el.querySelector('[data-manual]').onclick = async () => {
        const code = await promptBox(`Nhập mã đơn · ${camLabel(st.cfg)}`, {label: 'Mã vận đơn', placeholder: 'Gõ hoặc dùng máy quét', ok: 'Bắt đầu quay', hint: 'Đơn đang quay (nếu có) sẽ được lưu lại.'});
        if (code) {
          if (st.state !== 'ready' && st.state !== 'recording') await rig.startOne(st);
          st.manual(code).catch(e => toast(e.message, 'bad'));
        }
      };
      el.querySelector('[data-torch]').onclick = () => st.toggleTorch();
      el.querySelector('[data-power]').onclick = async () => {
        if (st.state === 'ready' || st.state === 'recording') await st.stop(); else await rig.startOne(st);
        update();
      };
      st.addEventListener('open', flash);
      function flash() { const f = el.querySelector('[data-flash]'); f.style.opacity = .7; setTimeout(() => f.style.opacity = 0, 250); }
      tiles.set(st, el);
      wrap.appendChild(el);
    }
  }

  function updateTile(st, el) {
    const on = st.state === 'ready' || st.state === 'recording';
    el.classList.toggle('recording', st.state === 'recording');
    el.classList.toggle('active', rig.list.length > 1 && rig.activeId === st.cfg.id);
    const pill = {
      off: '<span class="pill">Đang tắt</span>',
      starting: '<span class="pill blue"><span class="spin" style="width:12px;height:12px;border-width:2px"></span>Đang mở</span>',
      ready: '<span class="pill ok"><span class="dot"></span>Chờ quét mã</span>',
      recording: '<span class="pill rec"><span class="dot pulse"></span>Đang quay</span>',
      error: '<span class="pill bad">Lỗi</span>',
    }[st.state];
    el.querySelector('[data-pill]').innerHTML = pill;
    const who = st.order ? st.order.staff : st.cfg.staff;
    const sEl = el.querySelector('[data-staff]');
    // ô camera hiện tên người đóng (không còn "bàn"); chỉ quản lý đổi được tên
    const nEl = el.querySelector('.tile-name');
    nEl.innerHTML = `${icon('user', 's')} ${who ? esc(who) : 'Quản lý'}`;
    nEl.title = 'Người đóng hàng (chỉ quản lý đổi được, trong Cài đặt → Camera)';
    sEl.className = 'hide';
    const ph = el.querySelector('[data-ph]');
    ph.classList.toggle('hide', on);
    st.canvas.style.visibility = on ? 'visible' : 'hidden';
    el.querySelector('[data-aim]').classList.toggle('hide', !on);
    if (!on) {
      ph.innerHTML = st.state === 'starting'
        ? `<span class="spin"></span><div>Đang mở camera…</div>`
        : st.state === 'error'
          ? `${icon('alert', 'xl')}<div style="max-width:420px">${esc(st.error)}</div><button class="btn pri" data-retry>${icon('refresh')}Thử lại</button>`
          : `${icon('video', 'xl')}<div>Camera đang tắt</div><button class="btn pri lg" data-retry>${icon('power')}Bật camera</button>`;
      ph.querySelector('[data-retry]')?.addEventListener('click', async () => { await rig.startOne(st); update(); });
    }
    const o = st.order;
    el.querySelector('[data-end]').disabled = !o;
    el.querySelector('[data-torch]').classList.toggle('hide', !st.src?.hasTorch);
    el.querySelector('[data-torch]').classList.toggle('on', !!st.torchOn);
    el.querySelector('[data-power]').classList.toggle('on', on);
    el.querySelector('[data-type]').value = st.type;
    el.querySelector('[data-order]').innerHTML = o
      ? `<div class="grow" style="min-width:0"><div class="xs faint">Đang quay đơn · từ ${fmtTimeS(o.start)}${o.codes.size > 1 ? ` · ${o.codes.size} mã` : ''}</div><div class="code ellipsis">${esc(o.code)}</div><div>${carrierPill(detectCarrier(o.code, [...o.codes].join(' ')))}</div>
         ${o.dup ? `<span class="pill bad dup-pill mt-s" title="Mã này đã được quay trước đó">${icon('alert', 's')}Đơn trùng · đã quay ${fmtTime(o.dup.at)} ${fmtDate(o.dup.at).slice(0, 5)}</span>` : ''}</div>`
      : `<div class="grow muted small">${on ? 'Đưa <b>tem vận đơn</b> vào khung để bắt đầu quay. Quét đơn tiếp theo thì đơn này tự lưu.' : 'Bật camera để bắt đầu.'}</div>`;
    tickTile(st, el);
  }
  function renderOffer(st, el) {
    const box = el.querySelector('[data-offer]');
    const of = st.offer && Date.now() < st.offer.until ? st.offer : null;
    box.classList.toggle('hide', !of);
    if (!of) { box.dataset.code = ''; return; }
    if (box.dataset.code === of.code) return;
    box.dataset.code = of.code;
    box.innerHTML = `<div class="grow small"><b>${icon('alert', 's')} Mã đã quay lúc ${fmtTime(of.at)}</b><div class="mono ellipsis">${esc(of.code)}</div></div>
      <button class="btn sm pri" data-redo>${icon('refresh', 's')}Quay lại đơn này</button><button class="btn sm icon ghost" data-no title="Bỏ qua">${icon('x', 's')}</button>`;
    box.querySelector('[data-redo]').onclick = () => st.redo(of.code).catch(e => toast(e.message, 'bad'));
    box.querySelector('[data-no]').onclick = () => st.dismissOffer();
  }
  function tickTile(st, el) {
    renderOffer(st, el);
    if (st.order) el.querySelector('[data-timer]').textContent = fmtDur((Date.now() - st.order.start) / 1000);
    const seen = el.querySelector('[data-seen]');
    const show = st.seen?.length && Date.now() - st.seenAt < 1500 && !st.order;
    seen.classList.toggle('hide', !show);
    if (show) seen.textContent = 'Thấy mã: ' + st.seen.join(', ');
  }

  function update() {
    const b = $('#toggleAll', page);
    if (!b) return;
    b.innerHTML = rig.running ? `${icon('power')}<span>Tắt camera</span>` : `${icon('video')}<span>Bật ${rig.list.length > 1 ? 'tất cả' : ''} camera</span>`;
    b.className = rig.running ? 'btn' : 'btn pri';
    for (const [st, el] of tiles) updateTile(st, el);
    const hint = $('#recHint', page);
    const kb = settings.get('keyboardScanner');
    hint.innerHTML = !license.canRecord
      ? `<span class="pill bad">${icon('lock', 's')}${license.state === 'expired' ? 'Hết hạn · không quay được' : 'Chưa được phép quay'}</span>`
      : rig.list.length > 1 && kb
      ? `<span class="small muted">${icon('scan', 's')} Máy quét cầm tay đang nhận cho: <b>${esc(rig.active ? camLabel(rig.active.cfg) : '')}</b> (bấm vào camera để đổi)</span>`
      : '';
    upMini();
    fit();
  }
  function upMini() {
    const n = uploader.count;
    const el = $('#upMini');
    if (!el) return;
    el.innerHTML = !navigator.onLine ? `<span class="pill warn">${icon('wifi-off', 's')}Mất mạng${n ? ` · ${n} chờ` : ''}</span>`
      : uploader.current ? `<span class="pill blue"><span class="spin" style="width:12px;height:12px;border-width:2px"></span>Tải lên ${uploader.current.pct}%${n > 1 ? ` · còn ${n}` : ''}</span>`
        : n ? `<span class="pill warn">${icon('cloud', 's')}${n} chờ tải lên</span>` : `<span class="pill ok">${icon('check', 's')}Đã lưu hết</span>`;
  }

  // điện thoại: khung camera vừa khít phần màn hình còn lại (không bị dài hơn màn hình)
  function fit() {
    const one = wrap.classList.contains('one');
    for (const [, el] of tiles) {
      const v = el.querySelector('.tile-view');
      if (!one || innerWidth > 900) { v.style.height = ''; continue; }
      const vh = window.visualViewport?.height || innerHeight;
      const top = v.getBoundingClientRect().top + scrollY;
      const below = el.querySelector('[data-order]').offsetHeight + el.querySelector('.tile-foot').offsetHeight;
      const nav = document.querySelector('.bottom-nav')?.offsetHeight || 0;
      v.style.height = Math.max(160, Math.round(vh - top - below - nav - 8)) + 'px';
    }
  }
  const ro = window.ResizeObserver ? new ResizeObserver(() => fit()) : null;
  ['#licBar', '.rec-bar', '#top'].forEach(q => { const n = document.querySelector(q); if (n && ro) ro.observe(n); });
  addEventListener('resize', fit);
  window.visualViewport?.addEventListener('resize', fit);

  build();
  update();
  fit();
  const onChange = () => {
    if (rig.list.length !== tiles.size || rig.list.some(s => !tiles.has(s))) { build(); update(); fit(); return; }
    update();
  };
  rig.addEventListener('change', onChange);
  uploader.addEventListener('change', upMini);
  const timer = setInterval(() => { for (const [st, el] of tiles) tickTile(st, el); }, 500);
  // lần đầu: bật luôn camera nếu đã từng cho phép
  if (!rig.running && rig.list.length && settings.get('autoStart') !== false && sessionStorage.getItem('qd_started')) rig.startAll();
  sessionStorage.setItem('qd_started', '1');
  return () => {
    ro?.disconnect();
    removeEventListener('resize', fit);
    window.visualViewport?.removeEventListener('resize', fit);
    rig.removeEventListener('change', onChange);
    uploader.removeEventListener('change', upMini);
    clearInterval(timer);
  };
}
