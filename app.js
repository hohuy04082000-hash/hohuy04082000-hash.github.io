/* Video Đóng Hàng - app điện thoại
 * Quét mã vận đơn -> quay; quét mã khác -> lưu đơn trước, tải lên Google Drive (qua Apps Script của chủ shop).
 */
'use strict';
const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0');
const fmtClock = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const fmtDur = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const safeName = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd')
  .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'don';

// ------------------------------------------------------------ cấu hình
const CFG = {
  get url() { return localStorage.getItem('vdh_url') || ''; },
  set url(v) { localStorage.setItem('vdh_url', v); },
  get station() { return localStorage.getItem('vdh_station') || ''; },
  set station(v) { localStorage.setItem('vdh_station', v); },
  get maxMin() { return Number(localStorage.getItem('vdh_max')) || 15; },
  set maxMin(v) { localStorage.setItem('vdh_max', v); },
  get quality() { return localStorage.getItem('vdh_quality') || '720'; },
  set quality(v) { localStorage.setItem('vdh_quality', v); },
};
const RULES = {
  confirmHits: 2,        // mã phải đọc được 2 lần liên tiếp
  aliasMs: 6000,         // các mã khác trên cùng tem trong 6 giây đầu = cùng đơn
  recentIgnoreMs: 10 * 60000, // bỏ qua mã của đơn vừa xong trong 10 phút
  minLen: 6,
};
// mã vận đơn: bỏ EAN/UPC (mã sản phẩm trên hàng hóa)
const FORMATS = ['Code128', 'Code39', 'Code93', 'Codabar', 'ITF', 'QRCode', 'DataMatrix', 'PDF417', 'Aztec'];

// Link chia sẻ: ?s=<url apps script>
(() => {
  const p = new URLSearchParams(location.search);
  const s = p.get('s');
  if (s && /^https:\/\/script\.google(usercontent)?\.com\//.test(s)) CFG.url = s;
  if (s) history.replaceState(null, '', location.pathname);
})();

// ------------------------------------------------------------ máy chủ (Apps Script)
async function gas(action, body = {}, timeoutMs = 120000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(CFG.url, {
      method: 'POST', redirect: 'follow', signal: ctl.signal,
      headers: {'Content-Type': 'text/plain;charset=utf-8'},   // tránh preflight CORS
      body: JSON.stringify({action, ...body}),
    });
    const text = await r.text();
    let d;
    try { d = JSON.parse(text); } catch { throw new Error('Link Apps Script không đúng hoặc chưa triển khai cho "Bất kỳ ai"'); }
    if (!d.ok) throw new Error(d.error || 'Lỗi máy chủ');
    return d;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Mạng chậm, quá thời gian chờ');
    if (e instanceof TypeError) throw new Error('Không có mạng hoặc link không đúng');
    throw e;
  } finally { clearTimeout(t); }
}

// ------------------------------------------------------------ IndexedDB: hàng đợi video
const idb = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('vdh', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('queue', {keyPath: 'id'});
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('queue', mode);
      const out = fn(t.objectStore('queue'));
      t.oncomplete = () => res(out && out.result);
      t.onerror = () => rej(t.error);
    });
  };
  return {
    put: v => tx('readwrite', s => s.put(v)),
    del: id => tx('readwrite', s => s.delete(id)),
    all: () => tx('readonly', s => s.getAll()),
  };
})();
navigator.storage?.persist?.();

// ------------------------------------------------------------ đọc mã
ZXingWASM.prepareZXingModule({
  overrides: {
    locateFile: (path, prefix) => path.endsWith('.wasm') ? new URL('lib/zxing_reader.wasm', location.href).href : prefix + path,
  },
});
const scanCanvas = document.createElement('canvas');
const scanCtx = scanCanvas.getContext('2d', {willReadFrequently: true});
async function decode(video) {
  if (!video.videoWidth) return [];
  const k = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  scanCanvas.width = Math.round(video.videoWidth * k);
  scanCanvas.height = Math.round(video.videoHeight * k);
  scanCtx.drawImage(video, 0, 0, scanCanvas.width, scanCanvas.height);
  const img = scanCtx.getImageData(0, 0, scanCanvas.width, scanCanvas.height);
  try {
    const res = await ZXingWASM.readBarcodes(img, {formats: FORMATS, tryHarder: true, maxNumberOfSymbols: 4});
    const out = [];
    for (const r of res) {
      const t = (r.text || '').trim();
      if (t.length >= RULES.minLen && t.length <= 64 && !/\s/.test(t) && !out.includes(t)) out.push(t);
    }
    return out;
  } catch { return []; }
}

// ------------------------------------------------------------ quy tắc đơn hàng
const logic = {
  current: null,      // {code, codes:Set, start}
  hits: {},
  recent: JSON.parse(localStorage.getItem('vdh_recent') || '{}'),
  feed(codes, now) {
    const cur = this.current;
    for (const code of codes) {
      if (cur && cur.codes.has(code)) continue;
      if (cur && now - cur.start < RULES.aliasMs) { cur.codes.add(code); continue; }
      if (this.recent[code] && now - this.recent[code] < RULES.recentIgnoreMs) continue;
      const h = this.hits[code];
      const cnt = h && now - h.t < 1600 ? h.n + 1 : 1;
      this.hits[code] = {n: cnt, t: now};
      if (cnt >= RULES.confirmHits) {
        this.hits = {};
        return {code, others: codes.filter(c => c !== code)};
      }
    }
    return null;
  },
  remember(order) {
    const now = Date.now();
    order.codes.forEach(c => this.recent[c] = now);
    for (const k in this.recent) if (now - this.recent[k] > 6 * 3600e3) delete this.recent[k];
    localStorage.setItem('vdh_recent', JSON.stringify(this.recent));
  },
};

// ------------------------------------------------------------ camera + ghi hình
const cam = $('#cam'), view = $('#view'), vctx = view.getContext('2d');
let camStream = null, recStream = null, recorder = null, chunks = [], scanning = false, wakeLock = null;

function pickMime() {
  const list = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return list.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}

async function startCamera() {
  const q = Number(CFG.quality);
  try {
    camStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {facingMode: {ideal: 'environment'}, width: {ideal: q === 1080 ? 1920 : 1280}, height: {ideal: q}, frameRate: {ideal: 30}},
    });
  } catch (e) {
    alert('Không mở được camera: ' + e.message + '\nHãy cho phép app dùng camera.');
    return;
  }
  cam.srcObject = camStream;
  await cam.play().catch(() => {});
  $('#camStart').classList.add('hide');
  $('#recState').textContent = 'Đang chờ quét mã…';
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
  requestAnimationFrame(draw);
  if (view.captureStream) recStream = view.captureStream(30);
  scanLoop();
}

// vẽ khung hình + chữ (mã đơn, bàn, giờ) lên canvas -> video ghi lại có chữ
function draw() {
  if (!camStream) return;
  const w = cam.videoWidth, h = cam.videoHeight;
  if (w) {
    if (view.width !== w || view.height !== h) { view.width = w; view.height = h; }
    vctx.drawImage(cam, 0, 0, w, h);
    const cur = logic.current;
    if (cur) {
      const fs = Math.round(Math.min(w, h) / 22);
      const lines = [`Mã đơn: ${cur.code}`, `Bàn: ${CFG.station || '-'}`, fmtClock(new Date())];
      vctx.font = `600 ${fs}px system-ui, -apple-system, Roboto, Arial, sans-serif`;
      const bw = Math.max(...lines.map(l => vctx.measureText(l).width)) + fs;
      vctx.fillStyle = 'rgba(0,0,0,.55)';
      vctx.fillRect(0, 0, bw, fs * 1.35 * lines.length + fs * 0.5);
      vctx.fillStyle = '#fff';
      lines.forEach((l, i) => vctx.fillText(l, fs / 2, fs * 1.35 * (i + 1)));
    }
  }
  requestAnimationFrame(draw);
}

async function scanLoop() {
  if (scanning) return;
  scanning = true;
  while (camStream) {
    const t0 = Date.now();
    if (!document.hidden && !$('#tab-rec').classList.contains('hide')) {
      const codes = await decode(cam);
      const hit = logic.feed(codes, Date.now());
      if (hit) { await closeOrder('next_code'); openOrder(hit.code, hit.others); }
    }
    const cur = logic.current;
    if (cur) {
      $('#recTime').textContent = fmtDur((Date.now() - cur.start) / 1000);
      if (Date.now() - cur.start > CFG.maxMin * 60000) await closeOrder('timeout');
    }
    await sleep(Math.max(60, 280 - (Date.now() - t0)));
  }
  scanning = false;
}

function openOrder(code, others = []) {
  const start = Date.now();
  logic.current = {code, codes: new Set([code, ...others]), start};
  const stream = recStream || camStream;
  const mime = pickMime();
  const bps = CFG.quality === '1080' ? 3000000 : 1500000;
  chunks = [];
  try {
    recorder = new MediaRecorder(stream, {...(mime ? {mimeType: mime} : {}), videoBitsPerSecond: bps});
  } catch {
    recorder = new MediaRecorder(stream);
  }
  recorder.ondataavailable = e => e.data && e.data.size && chunks.push(e.data);
  recorder.start(2000);
  $('#recBar').classList.add('on');
  $('#recState').textContent = 'Đang quay';
  $('#recCode').textContent = code;
  $('#stopOrder').disabled = false;
  $('#flash').style.opacity = 1; setTimeout(() => $('#flash').style.opacity = 0, 400);
  beep(1200);
  navigator.vibrate?.(80);
}

function closeOrder(reason) {
  const cur = logic.current, rec = recorder;
  if (!cur || !rec) return Promise.resolve();
  logic.current = null; recorder = null;
  logic.remember(cur);
  $('#recBar').classList.remove('on');
  $('#recState').textContent = 'Đang chờ quét mã…';
  $('#recCode').textContent = ''; $('#recTime').textContent = '';
  $('#stopOrder').disabled = true;
  const myChunks = chunks;
  return new Promise(resolve => {
    rec.onstop = async () => {
      const type = rec.mimeType || myChunks[0]?.type || 'video/mp4';
      const blob = new Blob(myChunks, {type});
      if (blob.size > 0) {
        const end = Date.now();
        await idb.put({
          id: `${cur.start}_${safeName(cur.code)}`, blob, mime: type.split(';')[0],
          meta: {code: cur.code, aliases: [...cur.codes].filter(c => c !== cur.code).join(' '),
                 station: CFG.station, start: cur.start, end, reason},
        });
        uploader.kick();
      }
      resolve();
    };
    rec.stop();
  });
}

function beep(freq) {
  try {
    const ctx = beep.ctx || (beep.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq; o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(.3, ctx.currentTime); g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + .25);
    o.start(); o.stop(ctx.currentTime + .25);
  } catch {}
}

$('#startCam').onclick = () => { beep(1); startCamera(); };
$('#stopOrder').onclick = () => closeOrder('stopped');
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && camStream) { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {} }
});
window.addEventListener('beforeunload', e => { if (logic.current) { e.preventDefault(); e.returnValue = ''; } });

// ------------------------------------------------------------ tải lên Google Drive
const CHUNK = 4 * 1024 * 1024; // bội số của 256KB (yêu cầu của Google Drive)
const blobToB64 = b => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] || '');
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});

const uploader = {
  running: false, status: '',
  kick() { if (!this.running) this.run(); },
  async run() {
    this.running = true;
    while (true) {
      const items = (await idb.all()).sort((a, b) => a.meta.start - b.meta.start);
      showQueue(items);
      if (!items.length || !CFG.url) break;
      try {
        await this.one(items[0], items.length);
        this.status = '';
      } catch (e) {
        this.status = 'Lỗi tải lên: ' + e.message + ' · thử lại sau 20 giây';
        showQueue(items);
        await sleep(20000);
      }
    }
    this.status = '';
    this.running = false;
  },
  async one(it, n) {
    const {blob, meta, mime} = it;
    const ext = mime.includes('webm') ? 'webm' : 'mp4';
    const d = new Date(meta.start);
    const name = `${safeName(meta.code)}_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}_${safeName(meta.station || 'ban')}.${ext}`;
    const key = 'vdh_up_' + it.id;
    let prog = JSON.parse(localStorage.getItem(key) || 'null');
    const base = {mimeType: mime, total: blob.size, meta};
    let offset = 0;
    if (prog?.session) {
      const r = await gas('status', {...base, session: prog.session});
      if (r.done) return this.finish(it, key, r);
      if (r.expired) prog = null; else offset = r.next;
    }
    if (!prog?.session) {
      const r = await gas('init', {...base, name, size: blob.size});
      prog = {session: r.session};
      localStorage.setItem(key, JSON.stringify(prog));
      offset = 0;
    }
    while (offset < blob.size) {
      this.status = `Đang tải lên ${meta.code} · ${Math.round(offset / blob.size * 100)}%` + (n > 1 ? ` · còn ${n} video` : '');
      updateUpInfo();
      const data = await blobToB64(blob.slice(offset, offset + CHUNK));
      const r = await gas('chunk', {...base, session: prog.session, start: offset, data}, 300000);
      if (r.done) return this.finish(it, key, r);
      offset = r.next;
    }
    // đủ dữ liệu nhưng chưa có kết quả -> hỏi lại
    const r = await gas('status', {...base, session: prog.session});
    if (r.done) return this.finish(it, key, r);
    throw new Error('Tải lên chưa hoàn tất');
  },
  async finish(it, key, r) {
    await idb.del(it.id);
    localStorage.removeItem(key);
    const done = JSON.parse(localStorage.getItem('vdh_done') || '[]');
    done.unshift({code: it.meta.code, time: it.meta.start, station: it.meta.station, seconds: Math.round((it.meta.end - it.meta.start) / 1000), link: r.link, id: r.id});
    localStorage.setItem('vdh_done', JSON.stringify(done.slice(0, 30)));
  },
};

async function showQueue(items) {
  items = items || await idb.all();
  uploader.queueLen = items.length;
  updateUpInfo();
  $('#pending').innerHTML = items.length
    ? '<h2 style="margin-top:20px">Chờ tải lên</h2>' + items.map(i => `<div class="item"><div><div class="code">${esc(i.meta.code)}</div>
      <div class="muted">${fmtClock(new Date(i.meta.start))} · ${(i.blob.size / 1048576).toFixed(1)} MB</div></div><span class="tag">Chờ tải</span></div>`).join('')
    : '';
}
function updateUpInfo() {
  const n = uploader.queueLen || 0;
  $('#upInfo').textContent = uploader.status || (n ? `${n} video chờ tải lên` : (CFG.url ? 'Đã tải lên hết ✓' : ''));
}
window.addEventListener('online', () => uploader.kick());
setInterval(() => uploader.kick(), 60000);

// ------------------------------------------------------------ tìm kiếm
async function search() {
  const q = $('#q').value.trim();
  $('#qInfo').textContent = 'Đang tìm…';
  try {
    const d = await gas('search', {q, limit: 50}, 30000);
    $('#qInfo').textContent = q ? `${d.items.length} kết quả cho "${q}"` : 'Đơn mới nhất';
    renderResults(d.items);
  } catch (e) {
    $('#qInfo').textContent = 'Không tìm được: ' + e.message;
    if (!q) renderResults(JSON.parse(localStorage.getItem('vdh_done') || '[]'));
  }
}
function renderResults(items) {
  window._items = items;
  $('#results').innerHTML = items.map((o, i) => `<div class="item"><div>
      <div class="code">${esc(o.code)}</div>
      <div class="muted">${fmtClock(new Date(o.time))} · ${esc(o.station || '')} · ${fmtDur(o.seconds || 0)}</div>
      ${o.aliases ? `<div class="muted">${esc(o.aliases)}</div>` : ''}</div>
      <button class="btn pri" data-i="${i}">▶ Xem</button></div>`).join('') || '<p class="muted">Không có video</p>';
  $('#results').querySelectorAll('[data-i]').forEach(b => b.onclick = () => play(window._items[b.dataset.i]));
}
function play(o) {
  $('#pTitle').textContent = o.code;
  $('#pInfo').textContent = `${fmtClock(new Date(o.time))} · ${o.station || ''} · ${fmtDur(o.seconds || 0)}`;
  $('#pFrame').src = `https://drive.google.com/file/d/${encodeURIComponent(o.id)}/preview`;
  $('#pOpen').href = o.link;
  $('#pShare').onclick = () => share(`Video đóng hàng đơn ${o.code}`, o.link);
  $('#player').classList.remove('hide');
}
$('#qGo').onclick = search;
$('#q').addEventListener('keydown', e => { if (e.key === 'Enter') { e.target.blur(); search(); } });

// quét mã để tìm
let scanStream = null;
$('#qScan').onclick = async () => {
  if (logic.current) { alert('Đang quay đơn, hãy kết thúc đơn trước khi quét để tìm.'); return; }
  const v = $('#scanCam');
  try {
    scanStream = camStream || await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: 'environment'}, width: {ideal: 1280}}});
  } catch (e) { alert('Không mở được camera: ' + e.message); return; }
  v.srcObject = scanStream; await v.play().catch(() => {});
  $('#scanner').classList.remove('hide');
  while (!$('#scanner').classList.contains('hide')) {
    const codes = await decode(v);
    if (codes.length) { $('#q').value = codes[0]; beep(1200); closeModal(); search(); break; }
    await sleep(250);
  }
};
function closeModal() {
  document.querySelectorAll('.modal').forEach(m => m.classList.add('hide'));
  $('#pFrame').src = 'about:blank';
  if (scanStream && scanStream !== camStream) scanStream.getTracks().forEach(t => t.stop());
  scanStream = null;
}
document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModal);

// ------------------------------------------------------------ cài đặt
function loadSettings() {
  $('#sStation').value = CFG.station;
  $('#sMax').value = CFG.maxMin;
  $('#sQuality').value = CFG.quality;
  const links = JSON.parse(localStorage.getItem('vdh_links') || '{}');
  $('#lnkFolder').href = links.folderUrl || '#';
  $('#lnkSheet').href = links.sheetUrl || '#';
}
$('#sSave').onclick = () => {
  CFG.station = $('#sStation').value.trim();
  CFG.maxMin = Math.max(1, Math.min(60, Number($('#sMax').value) || 15));
  const qChanged = CFG.quality !== $('#sQuality').value;
  CFG.quality = $('#sQuality').value;
  $('#stationLbl').textContent = CFG.station ? `Điện thoại: ${CFG.station}` : '';
  $('#sMsg').textContent = 'Đã lưu ✓' + (qChanged && camStream ? ' Chất lượng mới áp dụng khi mở lại app.' : '');
};
async function testConn(target) {
  target.textContent = 'Đang kiểm tra…';
  try {
    const d = await gas('ping', {}, 60000);
    localStorage.setItem('vdh_links', JSON.stringify({folderUrl: d.folderUrl, sheetUrl: d.sheetUrl}));
    loadSettings();
    target.textContent = '✅ Kết nối Google Drive tốt';
    return true;
  } catch (e) { target.textContent = '❌ ' + e.message; return false; }
}
$('#sTest').onclick = () => testConn($('#connInfo'));
$('#sReset').onclick = () => {
  const v = prompt('Dán link Apps Script mới (https://script.google.com/macros/s/…/exec):', CFG.url);
  if (v) { CFG.url = v.trim(); testConn($('#connInfo')); }
};
function share(title, url) {
  if (navigator.share) navigator.share({title, url}).catch(() => {});
  else navigator.clipboard?.writeText(url).then(() => alert('Đã sao chép link:\n' + url));
}
$('#shareApp').onclick = () => {
  const url = `${location.origin}${location.pathname}?s=${encodeURIComponent(CFG.url)}`;
  share('App Video Đóng Hàng', url);
};

// cài lần đầu
$('#copyCode').onclick = async () => {
  try {
    const code = await (await fetch('Code.gs.txt', {cache: 'no-store'})).text();
    await navigator.clipboard.writeText(code);
    $('#copyCode').textContent = 'Đã sao chép ✓';
  } catch { window.open('Code.gs.txt', '_blank'); }
};
$('#setupGo').onclick = async () => {
  const v = $('#setupUrl').value.trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/.test(v)) {
    $('#setupErr').textContent = 'Link phải có dạng https://script.google.com/macros/s/…/exec'; return;
  }
  CFG.url = v;
  if (await testConn($('#setupErr'))) { setTimeout(boot, 600); }
};

// ------------------------------------------------------------ chuyển tab
function showTab(name) {
  ['rec', 'search', 'set'].forEach(t => $('#tab-' + t).classList.toggle('hide', t !== name));
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  if (name === 'search') { showQueue(); if (!$('#results').innerHTML) search(); }
  if (name === 'set') loadSettings();
}
document.querySelectorAll('#nav button').forEach(b => b.onclick = () => showTab(b.dataset.tab));

function boot() {
  if (!CFG.url) {
    $('#setup').classList.remove('hide');
    $('#nav').classList.add('hide');
    return;
  }
  $('#setup').classList.add('hide');
  $('#nav').classList.remove('hide');
  if (!CFG.station) {
    const n = prompt('Đặt tên cho điện thoại này (tên bàn hoặc người quay):', 'Bàn 1');
    CFG.station = (n || 'Bàn 1').trim();
  }
  $('#stationLbl').textContent = `Điện thoại: ${CFG.station}`;
  showTab('rec');
  uploader.kick();
  if (!localStorage.getItem('vdh_links')) testConn($('#connInfo'));
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
boot();
