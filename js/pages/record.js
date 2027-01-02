// Trang Quay đơn: mỗi camera có 2 chế độ — Quay video đóng hàng / Chụp ảnh bàn giao ĐVVC (thấy mã, chờ một nhịp rồi tự chụp)
import {carrierPill, detectCarrier, AIM} from '../carrier.js';
import {$, esc, fmtDur, fmtTimeS, fmtTime, fmtDate, TYPES} from '../util.js';
import {icon, toast, promptBox, dialog} from '../ui.js';
import {rig} from '../rig.js';
import {uploader} from '../uploader.js';
import {settings, isStaff, isOwner, stations, setStationOn, camLabel, canPhoto, session} from '../store.js';
import {license} from '../license.js';
import {SAFE, handed} from '../handover.js';
import {thanhLoa} from '../loa.js';

const GUIDE = {
  idle: ['', 'Đưa tem vận đơn vào khung'],
  hold: ['ok', 'Đã nhận mã · canh gói hàng vào khung'],
  done: ['ok', ''],
};

export function render(page, {topRight, go}) {
  topRight.innerHTML = `<span id="upMini"></span>`;
  page.innerHTML = `
    <div class="rec-bar">
      <div class="grow" id="recHint"></div>
      <button class="btn" id="addSt">${icon(isStaff() ? 'camera' : 'plus')}<span class="hide-m">Camera</span></button>
      <button class="btn pri" id="toggleAll"></button>
    </div>
    <div id="loaBar"></div>
    <div class="stations" id="stations"></div>`;
  const wrap = $('#stations', page);
  const tiles = new Map();
  const loa = thanhLoa($('#loaBar', page), () => rig.running ? (rig.active || rig.list[0])?.mode || 'video' : '');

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

  function photoBlocked() {
    const s = session.get() || {};
    dialog({title: 'Chụp bàn giao cần máy chủ mới', body: `<p>Tính năng chụp ảnh bàn giao cần ${s.hosted
      ? '<b>nhà cung cấp cập nhật máy chủ</b> lên bản mới. Hãy báo nhà cung cấp ứng dụng.'
      : isOwner() ? '<b>cập nhật mã Google của cửa hàng</b> lên bản mới: vào <b>Cài đặt → Cửa hàng</b> và bấm Cập nhật.' : '<b>quản lý cửa hàng cập nhật mã Google</b> lên bản mới (Cài đặt → Cửa hàng).'}</p>`,
    actions: [{label: 'Đã hiểu', kind: 'pri'}]});
  }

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
          <div class="seg" data-modes role="tablist" aria-label="Chế độ">
            <button type="button" data-mode="video" role="tab">${icon('video', 's')}<span>Quay đóng hàng</span></button>
            <button type="button" data-mode="photo" role="tab">${icon('truck', 's')}<span>Chụp bàn giao</span></button>
          </div>
        </div>
        <div class="tile-sub">
          <span data-pill></span><span class="grow"></span>
          <select class="input sm" data-type style="width:auto" title="Loại đơn">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join('')}</select>
          <span class="xs muted" data-photostat></span>
        </div>
        <div class="tile-view">
          <div class="ph" data-ph></div>
          <div class="vlayer" data-layer>
            <div class="aim" data-aim style="left:${AIM.x * 100}%;right:${AIM.x * 100}%;top:${AIM.y * 100}%;bottom:${AIM.y * 100}%"></div>
            <div class="safe" data-safe style="left:${SAFE.x * 100}%;right:${SAFE.x * 100}%;top:${SAFE.y * 100}%;bottom:${SAFE.y * 100}%"><i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i></div>
            <div class="cbox" data-cbox></div>
          </div>
          <div class="rec-chip"><span class="dot pulse"></span><span data-timer>0:00</span></div>
          <div class="guide hide" data-guide></div>
          <div class="seen hide" data-seen></div>
          <div class="offer hide" data-offer></div>
          <div class="dupbox hide" data-dup role="alert"></div>
          <div class="flash" data-flash></div>
        </div>
        <div class="shots hide" data-shots></div>
        <div class="tile-order" data-order></div>
        <div class="tile-foot">
          <button class="btn rec" data-end>${icon('stop')}Kết thúc đơn</button>
          <button class="btn pri hide" data-shoot>${icon('aperture')}Chụp ngay</button>
          <button class="btn hide" data-find title="Tìm ảnh theo mã vận đơn">${icon('search')}<span class="hide-m">Tìm ảnh</span></button>
          <button class="btn" data-manual>${icon('keyboard')}Nhập mã</button>
          <button class="btn icon hide" data-torch title="Đèn">${icon('zap')}</button>
          <button class="btn icon" data-power title="Bật / tắt camera này">${icon('power')}</button>
        </div>`;
      el.querySelector('.tile-view').prepend(st.canvas);
      el.addEventListener('pointerdown', () => { if (rig.activeId !== st.cfg.id) rig.setActive(st.cfg.id); });
      el.querySelector('.tile-name').onclick = () => go('cai-dat?tab=ban');
      el.querySelector('[data-type]').value = st.type;
      el.querySelector('[data-type]').onchange = e => { st.setType(e.target.value); e.target.blur(); }; // trả lại cho máy quét cầm tay
      el.querySelectorAll('[data-mode]').forEach(b => b.onclick = async () => {
        const m = b.dataset.mode;
        if (m === st.mode) return;
        if (m === 'photo' && !canPhoto()) return photoBlocked();
        if (st.order && !confirm('Đang quay đơn. Chuyển sang chụp bàn giao sẽ kết thúc và lưu đơn đang quay. Tiếp tục?')) return;
        await st.setMode(m);
        update(); fit();
      });
      el.querySelector('[data-end]').onclick = () => st.closeOrder('stopped');
      el.querySelector('[data-shoot]').onclick = async () => {
        if (st.state !== 'ready' && st.state !== 'recording') await rig.startOne(st);
        const seen = st.seen?.length && Date.now() - st.seenAt < 2000 ? st.seen : Date.now() - (st.farAt || 0) < 2000 ? st.farSeen : null; // bấm tay thì mã ở xa cũng dùng
        let code = seen ? seen[0] : null;
        if (!code) code = await promptBox(`Chụp bàn giao · ${camLabel(st.cfg)}`, {label: 'Mã vận đơn', placeholder: 'Gõ hoặc dùng máy quét', ok: 'Chụp', hint: 'Camera chưa đọc được mã: nhập mã để chụp ngay.'});
        if (code) st.capture(code, seen ? seen.slice(1) : [], 'button').catch(e => toast(e.message, 'bad'));
      };
      el.querySelector('[data-manual]').onclick = async () => {
        const photo = st.mode === 'photo';
        const code = await promptBox(`${photo ? 'Chụp bàn giao' : 'Nhập mã đơn'} · ${camLabel(st.cfg)}`, {label: 'Mã vận đơn', placeholder: 'Gõ hoặc dùng máy quét', ok: photo ? 'Chụp' : 'Bắt đầu quay', hint: photo ? 'Chụp ngay ảnh bàn giao cho mã này.' : 'Đơn đang quay (nếu có) sẽ được lưu lại.'});
        if (code) {
          if (st.state !== 'ready' && st.state !== 'recording') await rig.startOne(st);
          st.manual(code).catch(e => toast(e.message, 'bad'));
        }
      };
      el.querySelector('[data-find]').onclick = () => go('don-hang?type=giao');
      el.querySelector('[data-torch]').onclick = () => st.toggleTorch();
      el.querySelector('[data-power]').onclick = async () => {
        if (st.state === 'ready' || st.state === 'recording') await st.stop(); else await rig.startOne(st);
        update();
      };
      const flash = () => { const f = el.querySelector('[data-flash]'); f.style.opacity = .7; setTimeout(() => f.style.opacity = 0, 250); };
      st.addEventListener('open', flash);
      st.addEventListener('shot', () => { flash(); el.classList.add('shot'); setTimeout(() => el.classList.remove('shot'), 900); renderShots(st, el); renderPhoto(st, el); update(); });
      st.addEventListener('photo', () => renderPhoto(st, el));
      tiles.set(st, el);
      wrap.appendChild(el);
    }
  }

  // lớp phủ (khung an toàn, vị trí mã) nằm đúng trên phần ảnh hiện ra (canvas co theo kiểu "contain")
  function placeLayer(st, el) {
    const v = el.querySelector('.tile-view'), L = el.querySelector('[data-layer]');
    const vw = v.clientWidth, vh = v.clientHeight, cw = st.canvas.width || 16, ch = st.canvas.height || 9;
    const k = Math.min(vw / cw, vh / ch), w = cw * k, h = ch * k;
    Object.assign(L.style, {left: (vw - w) / 2 + 'px', top: (vh - h) / 2 + 'px', width: w + 'px', height: h + 'px'});
  }

  function renderPhoto(st, el) {
    const photo = st.mode === 'photo';
    const on = st.state === 'ready' || st.state === 'recording';
    const P = st.ph || {};
    const g = el.querySelector('[data-guide]'), safe = el.querySelector('[data-safe]');
    g.classList.toggle('hide', !photo || !on || !!st.block);
    const [lvl, txt] = GUIDE[P.status] || GUIDE.idle;
    safe.className = 'safe ' + (lvl || '') + (photo ? '' : ' hide');
    if (photo && on) {
      const xa = P.status === 'idle' && Date.now() - (st.farAt || 0) < 1200;
      let html;
      if (P.status === 'done') {
        html = P.fresh && Date.now() - P.at < 4000
          ? `${icon('check', 's')}<span>Đã chụp <b class="mono">${esc(P.code)}</b></span>`
          : `${icon('check', 's')}<span><b class="mono">${esc(P.code)}</b> đã chụp lúc ${fmtTime(P.at)}</span><button class="btn sm" data-retake>${icon('refresh', 's')}Chụp lại</button>`;
      } else html = `${icon(lvl ? 'check' : 'focus', 's')}<span>${xa ? farTip(st) : txt}</span>`;
      const key = (xa ? st.farWhy : P.status) + '|' + (P.code || '') + '|' + (P.fresh && Date.now() - P.at < 4000);
      if (g.dataset.key !== key) {
        g.dataset.key = key;
        g.className = 'guide ' + (lvl || '') + (st.block ? ' hide' : '');
        g.innerHTML = html;
        g.querySelector('[data-retake]')?.addEventListener('click', () => st.retake(P.code));
      }
    }
    // khung quanh mã đang thấy
    const cb = el.querySelector('[data-cbox]');
    const b = photo && on && P.box && Date.now() - (P.boxAt || 0) < 900 ? P.box : null;
    cb.classList.toggle('hide', !b);
    if (b) Object.assign(cb.style, {left: b[0] * 100 + '%', top: b[1] * 100 + '%', width: (b[2] - b[0]) * 100 + '%', height: (b[3] - b[1]) * 100 + '%'});
    cb.className = 'cbox ' + (lvl || '') + (b ? '' : ' hide');
  }

  function renderShots(st, el) {
    const box = el.querySelector('[data-shots]');
    const show = st.mode === 'photo' && st.shots.length;
    box.classList.toggle('hide', !show);
    const key = show ? st.shots.map(x => x.code + x.at).join() : '';
    if (!show || box.dataset.key === key) return; // chỉ vẽ lại khi có ảnh mới
    box.dataset.key = key;
    box.innerHTML = `<div class="xs muted shots-h">${icon('image', 's')} Vừa chụp</div>` + st.shots.map(s => `<figure data-code="${esc(s.code)}" title="${esc(s.code)} · ${fmtTimeS(s.at)}"><img src="${s.thumb}" alt=""><figcaption class="mono">${esc(s.code)}</figcaption></figure>`).join('');
    box.querySelectorAll('[data-code]').forEach(n => n.onclick = () => go('don-hang?type=giao&q=' + encodeURIComponent(n.dataset.code)));
  }

  function updateTile(st, el) {
    const on = st.state === 'ready' || st.state === 'recording';
    const photo = st.mode === 'photo';
    el.dataset.mode = st.mode;
    el.classList.toggle('recording', st.state === 'recording');
    el.classList.toggle('live', on);
    el.classList.toggle('has-order', !!st.order);
    el.classList.toggle('tall', on && (st.src?.height || 0) > (st.src?.width || 0)); // camera cầm đứng
    el.classList.toggle('active', rig.list.length > 1 && rig.activeId === st.cfg.id);
    el.querySelectorAll('[data-mode]').forEach(b => { b.classList.toggle('on', b.dataset.mode === st.mode); b.setAttribute('aria-selected', b.dataset.mode === st.mode); });
    el.querySelector('[data-mode="photo"]').classList.toggle('locked', !canPhoto());
    const pill = {
      off: '<span class="pill">Đang tắt</span>',
      starting: '<span class="pill blue"><span class="spin" style="width:12px;height:12px;border-width:2px"></span>Đang mở</span>',
      ready: photo ? '<span class="pill ok"><span class="dot"></span>Sẵn sàng chụp</span>' : '<span class="pill ok"><span class="dot"></span>Chờ quét mã</span>',
      recording: '<span class="pill rec"><span class="dot pulse"></span>Đang quay</span>',
      error: '<span class="pill bad">Lỗi</span>',
    }[st.state];
    const dead = st.dead;
    el.querySelector('[data-pill]').innerHTML = dead ? '<span class="pill bad">Mất camera</span>' : pill;
    const who = st.order ? st.order.staff : st.cfg.staff;
    // ô camera hiện tên người đóng (không còn "bàn"); chỉ quản lý đổi được tên
    const nEl = el.querySelector('.tile-name');
    nEl.innerHTML = `${icon('user', 's')} ${who ? esc(who) : 'Quản lý'}`;
    nEl.title = 'Người đóng hàng (chỉ quản lý đổi được, trong Cài đặt → Camera)';
    el.querySelector('[data-staff]').className = 'hide';
    const ph = el.querySelector('[data-ph]');
    ph.classList.toggle('hide', on && !dead);
    st.canvas.style.visibility = on && !dead ? 'visible' : 'hidden';
    el.querySelector('[data-layer]').classList.toggle('hide', !on);
    el.querySelector('[data-aim]').classList.toggle('hide', photo);
    el.querySelector('[data-safe]').classList.toggle('hide', !photo);
    if (!on) {
      ph.innerHTML = st.state === 'starting'
        ? `<span class="spin"></span><div>Đang mở camera…</div>`
        : st.state === 'error'
          ? `${icon('alert', 'xl')}<div style="max-width:420px">${esc(st.error)}</div><button class="btn pri" data-retry>${icon('refresh')}Thử lại</button>`
          : `${icon(photo ? 'truck' : 'video', 'xl')}<div>${photo ? 'Chế độ chụp ảnh bàn giao · camera đang tắt' : 'Camera đang tắt'}</div><button class="btn pri lg" data-retry>${icon('power')}Bật camera</button>`;
      ph.querySelector('[data-retry]')?.addEventListener('click', async () => { await rig.startOne(st); update(); });
    }
    else if (dead) ph.innerHTML = `${icon('alert', 'xl')}<div style="max-width:420px"><b>Mất hình camera, chưa quay được đơn mới</b><br>${esc(st.lostWhy || 'Đang thử mở lại camera…')}</div>`;
    const o = st.order;
    el.querySelector('[data-end]').disabled = !o;
    el.querySelector('[data-end]').classList.toggle('hide', photo);
    el.querySelector('[data-shoot]').classList.toggle('hide', !photo);
    el.querySelector('[data-find]').classList.toggle('hide', !photo);
    el.querySelector('[data-type]').classList.toggle('hide', photo);
    el.querySelector('[data-torch]').classList.toggle('hide', !st.src?.hasTorch);
    el.querySelector('[data-torch]').classList.toggle('on', !!st.torchOn);
    el.querySelector('[data-power]').classList.toggle('on', on);
    el.querySelector('[data-type]').value = st.type;
    el.querySelector('[data-photostat]').innerHTML = photo ? `${icon('truck', 's')} Đã chụp <b>${handed.today()}</b> đơn` : '';
    el.querySelector('[data-order]').innerHTML = photo
      ? `<div class="grow muted small">${on ? `Đưa <b>tem vận đơn</b> trước camera rồi canh gói hàng vào khung. App tự chụp và lưu sau ${String(settings.get('photoDelayMs') / 1000).replace('.', ',')} giây.` : 'Bật camera để chụp ảnh bàn giao cho đơn vị vận chuyển.'}</div>`
      : o
        ? `<div class="grow" style="min-width:0"><div class="xs faint">Đang quay đơn · từ ${fmtTimeS(o.start)}${o.codes.size > 1 ? ` · ${o.codes.size} mã` : ''}</div><div class="code ellipsis">${esc(o.code)}</div><div>${carrierPill(detectCarrier(o.code, [...o.codes].join(' ')))}</div>
         ${o.dup ? `<span class="pill bad dup-pill mt-s" title="Mã này đã được quay trước đó">${icon('alert', 's')}Đơn trùng · đã quay ${fmtTime(o.dup.at)} ${fmtDate(o.dup.at).slice(0, 5)}</span>` : ''}</div>`
        : `<div class="grow muted small">${on ? 'Đưa <b>tem vận đơn</b> vào khung để bắt đầu quay. Quét đơn tiếp theo thì đơn này tự lưu.' : 'Bật camera để bắt đầu.'}</div>`;
    renderShots(st, el);
    renderPhoto(st, el);
    placeLayer(st, el);
    tickTile(st, el);
  }
  function renderOffer(st, el) {
    const box = el.querySelector('[data-offer]');
    const of = st.mode !== 'photo' && st.offer && !st.block && Date.now() < st.offer.until ? st.offer : null;
    box.classList.toggle('hide', !of);
    if (!of) { box.dataset.code = ''; return; }
    if (box.dataset.code === of.code) return;
    box.dataset.code = of.code;
    box.innerHTML = `<div class="grow small"><b>${icon('alert', 's')} Mã đã quay lúc ${fmtTime(of.at)}</b><div class="mono ellipsis">${esc(of.code)}</div></div>
      <button class="btn sm pri" data-redo>${icon('refresh', 's')}Quay lại đơn này</button><button class="btn sm icon ghost" data-no title="Bỏ qua">${icon('x', 's')}</button>`;
    box.querySelector('[data-redo]').onclick = () => st.redo(of.code).catch(e => toast(e.message, 'bad'));
    box.querySelector('[data-no]').onclick = () => st.dismissOffer();
  }
  /** Đơn trùng: che khung hình bằng bảng đỏ, chỉ quay / chụp khi bấm cho phép */
  function renderDup(st, el) {
    const box = el.querySelector('[data-dup]');
    const b = st.block && (st.state === 'ready' || st.state === 'recording') ? st.block : null;
    box.classList.toggle('hide', !b);
    el.classList.toggle('dup', !!b);
    const key = b ? b.code + b.kind + b.at : '';
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    if (!b) { box.innerHTML = ''; return; }
    const photo = b.kind === 'giao';
    box.innerHTML = `<div class="dup-t">${icon('alert')}<b>ĐƠN TRÙNG</b></div>
      <div class="mono dup-c">${esc(b.code)}</div>
      <div class="small">Đã ${photo ? 'chụp bàn giao' : 'quay'} lúc <b>${fmtTime(b.at)} ${fmtDate(b.at)}</b>. Đơn này <b>chưa được ${photo ? 'chụp' : 'quay'} lại</b>.</div>
      <div class="dup-b"><button class="btn" data-dupno>Bỏ qua</button><button class="btn danger-fill" data-dupok>${icon(photo ? 'camera' : 'video')}Cho phép ${photo ? 'chụp' : 'quay'} lại</button></div>`;
    box.querySelector('[data-dupok]').onclick = () => st.allowDup().catch(e => toast(e.message, 'bad'));
    box.querySelector('[data-dupno]').onclick = () => st.dismissDup();
  }
  const farTip = st => st.farWhy === 'xong' ? 'Đã quay xong: ' + st.farSeen.join(', ') : st.farWhy === 'khung' ? 'Đưa tem vào trong khung' : 'Đưa tem lại gần camera hơn';
  function tickTile(st, el) {
    renderOffer(st, el);
    renderDup(st, el);
    if (st.order) el.querySelector('[data-timer]').textContent = fmtDur((Date.now() - st.order.start) / 1000);
    const seen = el.querySelector('[data-seen]');
    const show = st.mode !== 'photo' && st.seen?.length && Date.now() - st.seenAt < 1500 && !st.order && !st.block;
    seen.classList.toggle('hide', !show);
    if (show) seen.textContent = (st.justDone(st.seen) ? 'Đã quay xong: ' : 'Thấy mã: ') + st.seen.join(', ');
    else if (st.mode !== 'photo' && Date.now() - (st.farAt || 0) < 1200 && !st.order && !st.block && !st.offer) { seen.classList.remove('hide'); seen.textContent = farTip(st); }
    if (st.mode === 'photo') renderPhoto(st, el);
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
      : rig.list.length === 1 ? `<b class="only-m ellipsis">${icon('user', 's')} ${esc(rig.list[0].cfg.staff || 'Quản lý')}</b>` : '';
    // điện thoại đang mở camera: dành chỗ cho hình, tạm ẩn thanh mời cài app
    document.body.classList.toggle('cam-live', rig.running && rig.list.length === 1);
    loa();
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
    for (const [st, el] of tiles) {
      const v = el.querySelector('.tile-view');
      if (!one || innerWidth > 900) v.style.height = '';
      else {
        const vh = window.visualViewport?.height || innerHeight;
        const top = v.getBoundingClientRect().top + scrollY;
        const below = [...el.querySelectorAll('[data-order], .tile-foot')].reduce((a, n) => a + (getComputedStyle(n).position === 'absolute' ? 0 : n.offsetHeight), 0);
        const nav = document.querySelector('.bottom-nav')?.offsetHeight || 0;
        const room = Math.max(240, Math.round(vh - top - below - nav - 8));
        // camera cầm ngang: khung cao vừa bằng hình; cầm đứng: dùng hết chỗ trống
        const fitH = el.classList.contains('live') && st.src?.width ? Math.ceil(v.clientWidth * st.src.height / st.src.width) : room;
        v.style.height = Math.max(180, Math.min(room, fitH)) + 'px';
      }
      placeLayer(st, el);
    }
  }
  const ro = window.ResizeObserver ? new ResizeObserver(() => fit()) : null;
  ['#licBar', '.rec-bar', '#loaBar', '#top'].forEach(q => { const n = document.querySelector(q); if (n && ro) ro.observe(n); });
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
  const timer = setInterval(() => { for (const [st, el] of tiles) { tickTile(st, el); const dim = st.canvas.width + 'x' + st.canvas.height; if (dim !== el.dataset.dim) { el.dataset.dim = dim; fit(); } } }, 500);
  // lần đầu: bật luôn camera nếu đã từng cho phép
  if (!rig.running && rig.list.length && settings.get('autoStart') !== false && sessionStorage.getItem('qd_started')) rig.startAll();
  sessionStorage.setItem('qd_started', '1');
  return () => {
    ro?.disconnect();
    document.body.classList.remove('cam-live');
    removeEventListener('resize', fit);
    window.visualViewport?.removeEventListener('resize', fit);
    rig.removeEventListener('change', onChange);
    uploader.removeEventListener('change', upMini);
    clearInterval(timer);
  };
}
