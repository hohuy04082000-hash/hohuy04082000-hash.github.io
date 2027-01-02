// Một camera quay: nguồn camera -> vẽ khung hình + chữ -> đọc mã -> ghi video từng đơn
import {license} from './license.js';
import {settings, recentCodes, doneCodes, deviceName, session, camLabel, bookTag, isManager} from './store.js';
import {call} from './api.js';
import {decode} from './scanner.js';
import {shipOnly, sameKind, clash, onLabel, labelOf, outAimed, inAim, inFrame, AIM, moved} from './carrier.js';
import {uploader, shopTag} from './uploader.js';
import {LiveUp} from './live.js';
import {parts, queue} from './db.js';
import {fmtClock, fmtTime, fmtDate, safeName, sleep, typeLabel} from './util.js';
import {steady} from './lens.js';
import {play, tell, whenText, soundInterrupted} from './sound.js';
import {snap, handed, photoInfo, SAFE} from './handover.js';
import {hoi} from './gone.js';

const QUALITY = {
  '360': {w: 640, h: 360},
  '480': {w: 854, h: 480},
  '720': {w: 1280, h: 720},
  '1080': {w: 1920, h: 1080},
};
// lỗi tiếng Anh của FFmpeg -> tiếng Việt (Trạm camera bản cũ chưa dịch)
const camErr = m => /invalid argument|invalid data/i.test(m || '')
  ? 'Địa chỉ camera không đúng. Vào Cài đặt → Camera → Sửa: ô Địa chỉ IP phải có dạng 192.168.1.25 (không phải địa chỉ MAC).'
  : /401|unauthorized/i.test(m || '') ? 'Sai tên đăng nhập hoặc mật khẩu camera (Imou: dùng Safety Code dưới đáy camera)'
  : /403|forbidden|access denied/i.test(m || '') ? 'Camera từ chối đăng nhập: sai mật khẩu, hoặc camera tạm khóa do nhập sai nhiều lần (rút điện camera 1 phút rồi thử lại), hoặc chưa bật RTSP trong app Imou Life.' : m;
// camera luôn mở tối thiểu 720p để đọc mã vạch rõ; video lưu được thu nhỏ theo cài đặt
const camQ = quality => (+quality >= 1080 ? QUALITY['1080'] : QUALITY['720']);

export function pickMime() {
  const list = ['video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return list.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}

// ---------------------------------------------------------------- nguồn: camera của thiết bị
class DeviceSource {
  constructor(src) { this.src = src; this.video = null; this.stream = null; }
  async open({quality, fps, audio}) {
    const q = camQ(quality);
    const video = {width: {ideal: q.w}, height: {ideal: q.h}, frameRate: {ideal: Math.max(fps, 24)}};
    if (this.src.deviceId) video.deviceId = {exact: this.src.deviceId};
    else video.facingMode = {ideal: this.src.facing || 'environment'};
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({video, audio: !!audio});
    } catch (e) {
      if (this.src.deviceId && e.name === 'OverconstrainedError') { // camera đã rút ra -> dùng camera mặc định
        delete video.deviceId; video.facingMode = {ideal: 'environment'};
        this.stream = await navigator.mediaDevices.getUserMedia({video, audio: !!audio});
      } else throw e;
    }
    // iPhone: giữ một ống kính, khỏi giật hình khi đưa đồ lại gần
    const {deviceId, facingMode, ...size} = video;
    await steady(this.track, size);
    const v = this.video = document.createElement('video');
    v.muted = true; v.playsInline = true; v.setAttribute('playsinline', '');
    v.srcObject = this.stream;
    await v.play().catch(() => {});
    for (let i = 0; i < 50 && !v.videoWidth; i++) await sleep(100);
    const tr = this.stream.getVideoTracks()[0];
    tr.addEventListener('ended', () => { this.lost = true; soundInterrupted(); });
    // cuộc gọi đến: máy tạm khóa camera / micro rồi trả lại
    for (const t of this.stream.getTracks()) {
      t.addEventListener('mute', soundInterrupted);
      t.addEventListener('unmute', () => { soundInterrupted(); this.video?.play().catch(() => {}); });
    }
  }
  get drawable() { return this.video; }
  get width() { return this.video?.videoWidth || 0; }
  get height() { return this.video?.videoHeight || 0; }
  get ok() { return !!this.width && !this.lost; }
  get audioTrack() { return this.stream?.getAudioTracks()[0] || null; }
  get track() { return this.stream?.getVideoTracks()[0]; }
  get hasTorch() { try { return !!this.track?.getCapabilities?.().torch; } catch { return false; } }
  // chỉ gửi đúng lệnh đèn: Safari chỉ nhận MỘT bộ trong `advanced`, kèm mức phóng thì lệnh đèn bị bỏ qua. Mức phóng đã đặt vẫn được giữ
  async torch(on) { try { await this.track.applyConstraints({advanced: [{torch: on}]}); return true; } catch { return false; } }
  close() { this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; if (this.video) this.video.srcObject = null; }
}

// ---------------------------------------------------------------- nguồn: camera IP qua "Trạm camera" trên máy tính
class IpSource {
  constructor(src, helper) { this.src = src; this.helper = helper.replace(/\/+$/, ''); this.frame = null; this.w = 0; this.h = 0; this.closed = false; this.err = ''; this.lastFrame = 0; }
  async open({quality, fps}) {
    // luôn lấy hình gốc (tối đa 1920px) để đọc mã; video lưu vẫn theo chất lượng đã chọn
    this.params = `w=1920&fps=${Math.min(fps, 25)}`;
    this.loop();
    for (let i = 0; i < 150 && !this.frame && !this.closed; i++) {
      if (this.fatal) throw new Error(this.fatal);
      await sleep(100);
    }
    if (!this.frame) throw new Error(this.err || 'Camera IP không phản hồi. Kiểm tra Trạm camera và địa chỉ camera.');
  }
  async loop() {
    let wait = 1000;
    while (!this.closed) {
      this.ctl = new AbortController();
      try {
        const r = await fetch(`${this.helper}/stream?url=${encodeURIComponent(this.src.url)}&${this.params}`, {signal: this.ctl.signal, cache: 'no-store'});
        if (!r.ok) throw new Error((await r.text().catch(() => '')) || `Trạm camera báo lỗi ${r.status}`);
        const reader = r.body.getReader();
        let buf = new Uint8Array(0);
        while (!this.closed) {
          const {value, done} = await reader.read();
          if (done) break;
          const nb = new Uint8Array(buf.length + value.length); nb.set(buf); nb.set(value, buf.length); buf = nb;
          while (buf.length >= 4) {
            const len = (buf[0] << 24 | buf[1] << 16 | buf[2] << 8 | buf[3]) >>> 0;
            if (buf.length < 4 + len) break;
            const jpg = buf.slice(4, 4 + len);
            buf = buf.slice(4 + len);
            try {
              const bmp = await createImageBitmap(new Blob([jpg], {type: 'image/jpeg'}));
              this.frame?.close?.();
              this.frame = bmp; this.w = bmp.width; this.h = bmp.height; this.lastFrame = Date.now(); this.err = '';
              wait = 1000;
            } catch { /* khung hỏng, bỏ qua */ }
          }
        }
      } catch (e) {
        if (this.closed) break;
        this.err = e.name === 'TypeError' ? 'Không kết nối được Trạm camera trên máy tính này' : camErr(e.message);
      }
      if (this.closed) break;
      await sleep(wait); wait = Math.min(wait * 2, 15000);
    }
  }
  get drawable() { return this.frame; }
  get width() { return this.w; }
  get height() { return this.h; }
  get ok() { return !!this.frame && Date.now() - this.lastFrame < 8000; }
  get audioTrack() { return null; }
  get hasTorch() { return false; }
  async torch() { return false; }
  close() { this.closed = true; this.ctl?.abort(); this.frame?.close?.(); this.frame = null; }
}

const MODES = new Map(); // camera -> chế độ đang chọn trong lần mở app này
/** Khóa ghi nhớ "đã làm": xét trùng riêng từng loại (đóng hàng, hàng hoàn, kiểm hàng, ảnh bàn giao) */
const dupKey = (kind, code) => kind === 'dong' ? code : kind + '~' + code;
const REST = 15000; // tem đơn vừa xong phải rời camera lâu chừng này mới tính là đã cất đi
const bare = k => k.replace(/^[a-z]+~/, '');
const aliasOf = it => String(it.aliases || '').split(/\s+/).filter(Boolean);

let lowAt = 0;
/** Sắp hết bộ nhớ: nhắc trước khi không lưu được video */
async function lowSpace() {
  try {
    const e = await navigator.storage.estimate();
    if (!e.quota || e.quota - e.usage > 250e6 || Date.now() - lowAt < 30 * 60e3) return false;
    lowAt = Date.now();
    return true;
  } catch { return false; }
}

/** Mở app: ghép lại video đang quay dở lúc app bị tắt hẳn. Trả về danh sách mã đơn cứu được */
export async function recoverParts() {
  const out = [];
  let segs = [];
  try { segs = await parts.keys(); } catch { return out; }
  for (const seg of segs) {
    const one = async () => {
      const l = await parts.get(seg);
      const last = l[l.length - 1];
      if (!last) return;
      if (!navigator.locks && Date.now() - last.t < 15000) return; // có thể tab khác đang quay
      const m = last.meta, id = `${m.start}_${safeName(m.code)}`;
      // thiếu đoạn đầu thì video không mở được
      if (l[0].i === 0 && last.t - m.start > 1500 && !(await queue.get(id).catch(() => null))) {
        const ok = l.findIndex((x, i) => x.i !== i); // chỉ ghép tới chỗ còn liền mạch
        const use = ok < 0 ? l : l.slice(0, ok), end = use[use.length - 1].t;
        const kept = await uploader.add({id, blob: new Blob(use.map(x => x.data), {type: last.type}), mime: last.type.split(';')[0],
          meta: {...m, end, reason: 'recovered', note: [m.note, 'Khôi phục sau khi ứng dụng bị tắt lúc đang quay'].filter(Boolean).join('. ')}});
        if (kept === false) return; // bộ nhớ đầy: giữ nguyên các đoạn, lần sau ghép lại
        if (kept) { out.push(m.code); if (!m.shop || m.shop === shopTag()) doneCodes.add([m.code, ...m.aliases.split(' ').filter(Boolean)].map(c => dupKey(m.type, c)), m.start); }
      }
      await parts.del(seg);
    };
    try {
      if (navigator.locks) await navigator.locks.request('qd-rec-' + seg, {ifAvailable: true}, lock => lock ? one() : null);
      else await one();
    } catch { /* thử lại lần mở sau */ }
  }
  return out;
}

// ---------------------------------------------------------------- camera quay
export class Station extends EventTarget {
  constructor(cfg) {
    super();
    this.cfg = cfg;
    this.state = 'off';        // off | starting | ready | recording | error
    this.error = '';
    this.order = null;         // {code, codes:Set, start, type}
    this.type = cfg.type || settings.get('defaultType');
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1280; this.canvas.height = 720;
    this.ctx = this.canvas.getContext('2d');
    this.hits = {};
    this.seen = [];
    this.lastScan = 0;
    this.torchOn = false;
    this.paused = false;
    // chế độ: 'video' = quay đóng hàng, 'photo' = chụp ảnh bàn giao ĐVVC (nhớ theo từng camera trên máy này)
    this.mode = MODES.get(cfg.id) || 'video'; // mở app là quay; chỉ nhớ chế độ chụp trong lúc app còn đang mở
    this.ph = {status: 'idle'};
    this.shots = []; // ảnh vừa chụp: {code, at, thumb}
    this.block = null;  // đơn trùng đang bị chặn, chờ bấm cho phép: {code, others, at, kind, via, seenAt}
    this.rest = {};     // tem của đơn vừa xong / vừa bỏ qua còn nằm trước camera: không báo lại cho tới khi lấy ra rồi đưa vào lại
    this.pass = null;   // ảnh bàn giao được phép chụp lại: {code, until}
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, {detail})); }
  setState(s, err = '') { this.state = s; this.error = err; this.emit('state'); }

  async start() {
    if (this.state === 'starting' || this.state === 'ready' || this.state === 'recording') return;
    this.setState('starting');
    this.micSeen = false; this.micAt = 0; this.micTry = 0; this.lostWarned = false;
    const s = settings.all();
    this.src = this.cfg.source.kind === 'ip' ? new IpSource(this.cfg.source, s.helperUrl) : new DeviceSource(this.cfg.source);
    try {
      await this.src.open({quality: s.quality, fps: s.fps, audio: s.audio && license.feature('audio') && this.cfg.source.kind !== 'ip'});
      this.fps = s.fps;
      this.stream = this.canvas.captureStream ? this.canvas.captureStream(this.fps) : null;
      this.setState('ready');
      play('ready');
    } catch (e) {
      this.src?.close();
      this.src = null;
      let msg = e.message || String(e);
      if (e.name === 'NotAllowedError') {
        const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const app = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
        msg = ios ? (app ? 'Chưa cho phép dùng camera. Vào Cài đặt của iPhone → Safari → Camera → chọn Cho phép (hoặc Hỏi), rồi mở lại ứng dụng và bấm Bật camera.'
          : 'Chưa cho phép dùng camera. Bấm nút "aA" (hoặc ⋯) trên thanh địa chỉ Safari → Cài đặt trang web → Camera → Cho phép, rồi bấm Bật camera lại.')
          : /Android/.test(navigator.userAgent) ? 'Chưa cho phép dùng camera. Bấm biểu tượng ổ khóa / cài đặt cạnh địa chỉ trang → Quyền → Camera → Cho phép (ứng dụng đã cài: giữ biểu tượng app → Thông tin ứng dụng → Quyền → Camera), rồi bật camera lại.'
          : 'Chưa cho phép dùng camera. Bấm biểu tượng camera / ổ khóa trên thanh địa chỉ và chọn Cho phép, rồi bật camera lại.';
      }
      else if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') msg = 'Không tìm thấy camera này. Kiểm tra dây cắm hoặc chọn camera khác.';
      else if (e.name === 'NotReadableError') msg = 'Camera đang được ứng dụng khác dùng. Hãy tắt ứng dụng đó rồi thử lại.';
      this.setState('error', msg);
      play('error', {say: `Lỗi camera ${camLabel(this.cfg)}`});
    }
  }

  async stop() {
    await this.closeOrder('stopped');
    this.block = null; this.pass = null; this.offer = null;
    this.src?.close();
    this.src = null;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.setState('off');
  }

  /** Camera đã mở nhưng bị rút dây, bị app khác hoặc cuộc gọi giữ: không có hình để quay */
  get dead() { return !!this.src?.lost && (this.state === 'ready' || this.state === 'recording'); }
  needCam() {
    if (this.state !== 'ready' && this.state !== 'recording') throw new Error('Camera này chưa bật');
    if (this.dead) { play('error', {say: 'Mất camera, chưa quay được'}); throw new Error('Mất hình camera nên chưa nhận đơn. Kiểm tra dây cắm hoặc tắt ứng dụng đang dùng camera, rồi quét lại.'); }
  }

  // gọi đều đặn theo fps
  tick(now) {
    const src = this.src;
    if (!src || (this.state !== 'ready' && this.state !== 'recording')) return;
    if (this.order && now - this.order.start > settings.get('maxMin') * 60000) this.closeOrder('timeout');
    if (this.dead !== !!this.wasDead) { this.wasDead = this.dead; this.deadAt = now; this.deadN = 0; this.emit('state'); }
    // mất camera khi đang mở app: kêu lại mỗi 15 giây (tối đa 6 lần) để người đóng hàng biết mà dừng
    if (this.dead && !document.hidden && this.deadN < 6 && now - (this.deadAt || 0) > 15000) { this.deadAt = now; this.deadN++; play('error', {say: 'Mất camera'}); }
    const sw = src.width, sh = src.height;
    if (!sw) return;
    // thu nhỏ khung hình lưu theo độ phân giải đã chọn (cạnh ngắn = 360/480/720/1080)
    const target = (QUALITY[settings.get('quality')] || QUALITY['720']).h;
    const k = Math.min(1, target / Math.min(sw, sh));
    const w = Math.round(sw * k / 2) * 2, h = Math.round(sh * k / 2) * 2;
    const c = this.canvas, x = this.ctx;
    // không đổi kích thước khi đang quay (video đang ghi sẽ hỏng)
    if ((c.width !== w || c.height !== h) && !this.order) { c.width = w; c.height = h; }
    try { x.drawImage(src.drawable, 0, 0, c.width, c.height); } catch { return; }
    const o = this.order;
    if (o && settings.get('overlay')) this.drawOverlay(o, now, c.width, c.height);
    if (o) {
      if (this.needRec && now > this.needRec && src.ok && !document.hidden) { try { this.startRec(o); } catch { this.needRec = now + 2000; } }
    }
  }

  // chữ trên video: vẽ sẵn ra một tấm ảnh, mỗi giây vẽ lại 1 lần (đồng hồ đổi), các khung hình còn lại chỉ dán ảnh -> nhẹ máy
  drawOverlay(o, now, w, h) {
    const sec = Math.floor(now / 1000);
    const c = this.ovl || (this.ovl = {cv: document.createElement('canvas'), key: ''});
    const key = sec + '|' + w + 'x' + h + '|' + o.code + '|' + o.type + '|' + (o.staff || '') + '|' + (o.dup?.at || '') + '|' + settings.get('overlayShop');
    if (c.key !== key) {
      c.key = key;
      const fs = Math.max(14, Math.round(Math.min(w, h) / 20));
      const lines = [];
      if (settings.get('overlayShop')) lines.push([session.get()?.shopName || '', .8]);
      lines.push([`Mã đơn: ${o.code}`, 1]);
      // camera chưa gán tên: vẫn ghi ai quay (quản lý chi nhánh hoặc quản lý cửa hàng)
      lines.push([`Người đóng: ${o.staff || (isManager() && session.get()?.account?.name) || 'Quản lý'}`, 1]);
      if (o.dup) lines.push([`QUAY LẠI · đã quay ${fmtTime(o.dup.at)} ${fmtDate(o.dup.at)}`, .8]);
      lines.push([`${typeLabel(o.type)} · ${fmtClock(now)}`, .85]);
      const rows = lines.filter(l => l[0]);
      const font = k => `600 ${Math.round(fs * k)}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
      const x = c.cv.getContext('2d');
      let bw = 0;
      rows.forEach(l => {
        x.font = font(l[1]);
        let tw = x.measureText(l[0]).width;
        const max = w - fs * 3; // chừa chỗ cho chấm đỏ; tên dài thì thu nhỏ chữ để không bị cắt
        if (tw > max) { l[1] *= max / tw; tw = max; }
        bw = Math.max(bw, tw);
      });
      const lh = fs * 1.3;
      c.w = Math.ceil(bw + fs * 1.1); c.h = Math.ceil(lh * rows.length + fs * .55);
      c.cv.width = c.w; c.cv.height = c.h;
      x.fillStyle = 'rgba(0,0,0,.55)';
      x.fillRect(0, 0, c.w, c.h);
      x.fillStyle = '#fff';
      rows.forEach(([t, k], i) => { x.font = font(k); x.fillText(t, fs * .55, lh * (i + 1)); });
      c.fs = fs;
    }
    const x = this.ctx;
    x.drawImage(c.cv, 0, 0);
    // chấm đỏ góc phải
    x.fillStyle = '#e11d48';
    x.beginPath(); x.arc(w - c.fs * 1.2, c.fs * 1.2, c.fs * .45, 0, Math.PI * 2); x.fill();
  }

  // đọc mã (được gọi lần lượt từng camera)
  async scan(now) {
    const src = this.src;
    if (!src || this.paused || !src.ok) return;
    const codes = await decode(src.drawable, src.width, src.height);
    if (this.away) return; // vừa rời trang Quay trong lúc đang đọc
    return this.onCodes(codes, now);
  }
  /** Vừa trở lại trang Quay sau ms: tem nằm yên trên bàn từ trước vẫn tính là nằm yên, không báo trùng nhầm */
  back(ms) {
    const now = Date.now(), shift = t => Math.min(now, t + ms);
    for (const m of [this.rest, this.offerSkip || {}]) for (const k in m) m[k] = shift(m[k]);
    if (this.block) this.block.seenAt = shift(this.block.seenAt);
    if (this.ph?.armed) { this.ph.armed = null; this.phSet('idle'); }
  }
  /** Mã còn ở xa camera (nhỏ trong hình) hoặc nằm ngoài khung: chỉ theo dõi, không tự mở đơn, không báo trùng, không tự chụp.
   *  Trả về cả hai loại; .small = riêng các mã ở xa. Lọc trên kết quả đã đọc, không đụng gì tới camera.
   *  Camera IP gắn cố định trên cao nên không lọc. Không đo được thì coi như gần, trong khung */
  farOf(codes, now) {
    const ip = this.cfg.source?.kind === 'ip', min = ip ? 0 : +settings.get('scanNear') || 0, out = new Set(), was = this.farT ||= {}, ngoai = this.outT ||= {};
    const khung = this.mode === 'photo' ? SAFE : AIM;
    out.small = new Set();
    for (const m of [was, ngoai]) for (const c in m) if (now - m[c] > 3000) delete m[c];
    codes.forEach((c, i) => {
      const z = codes.sizes?.[i];
      // vừa ở xa thì phải gần hẳn mới nhận: tem nằm ngay mức giới hạn không lúc nhận lúc không
      if (min && z != null && z < (was[c] ? min * 1.08 : min)) { out.add(c); out.small.add(c); was[c] = now; } else delete was[c];
      if (!ip && !inFrame(codes.boxes?.[i], khung, ngoai[c] ? -.02 : .02)) { out.add(c); ngoai[c] = now; } else delete ngoai[c];
    });
    return out;
  }
  async onCodes(codes, now) {
    codes = shipOnly(codes); // đường dẫn, mã hàng hóa…: không mở đơn, không cắt đơn đang quay
    const far = this.farOf(codes, now), gan = codes.filter(c => !far.has(c));
    if (gan.length) { this.seen = gan; this.seenAt = now; this.emit('seen'); } else if (codes.length) { this.farSeen = [...codes]; this.farAt = now; this.farWhy = this.justDone(codes) ? 'xong' : codes.some(c => !far.small.has(c)) ? 'khung' : 'xa'; this.emit('seen'); this.tip(codes, Date.now()); }
    if (this.mode === 'photo') return this.photoScan(codes, far);
    const hit = this.feed(codes, Date.now(), far);
    if (hit?.dupAt) this.blockDup({code: hit.code, others: hit.others, at: hit.dupAt, kind: this.type, via: 'camera'});
    else if (hit) await this.switchTo(hit.code, hit.others, 'camera');
  }

  /** Đang chờ mà tem cứ ở xa / ngoài khung: đọc nhắc. Mỗi tem nhắc tối đa 2 lần, cách nhau ít nhất 8 giây; tem đi khỏi 10 giây mới tính lại */
  tip(codes, now) {
    if (this.order || this.block || this.farWhy === 'xong' || (this.offer && now < this.offer.until) || (this.mode === 'photo' && this.ph.status !== 'idle') || now - (this.seenAt || 0) < 1500) return;
    const T = this.tipT ||= {};
    for (const c in T) if (now - T[c].seen > 10000) delete T[c];
    let hot = false;
    for (const c of codes) {
      const t = T[c] ||= {from: now, seen: now, n: 0};
      if (now - t.seen > 1500) t.from = now;
      t.seen = now;
      if (now - t.from >= 1500 && t.n < 2) hot = true; // đang đưa dần lại gần thì chưa nhắc
    }
    if (!hot || now - (this.tipAt || 0) < 8000) return;
    if (!tell(this.farWhy === 'khung' ? 'khung' : 'gan', this.farWhy === 'khung' ? 'Đưa tem vào trong khung' : 'Đưa tem lại gần hơn')) return;
    this.tipAt = now;
    codes.forEach(c => { T[c].n++; });
  }
  feed(codes, now, far = new Set()) {
    const small = far.small || far; // ở xa; mã ở gần mà ngoài khung thì vẫn được gộp vào đơn của chính tem đó
    const s = settings.all();
    const cur = this.order, boxes = codes.boxes || [];
    if (cur && (!cur.seenAt || codes.some(c => cur.codes.has(c)))) cur.seenAt = now;
    if (cur) for (const c of codes) if (cur.codes.has(c) && !small.has(c)) { cur.z = codes.sizes?.[codes.indexOf(c)] || 0; cur.zAt = now; }
    const recent = recentCodes.get();
    const lying = new Set(codes.filter(c => this.resting(this.type, c, now)));
    const held = this.held(codes, now); // tem đang bị báo trùng, chờ cho phép
    for (const code of codes) {
      if (cur && cur.codes.has(code)) continue;
      const other = cur && clash(cur.codes, code); // cùng loại với mã của đơn đang quay: chắc chắn là gói khác
      if (cur && !other && now - cur.start < s.aliasSec * 1000) {
        if (lying.has(code) && cur.via !== 'redo') continue; // mã của đơn vừa xong còn nằm trên bàn
        if (small.has(code) && !this.sameTem(codes, [...cur.codes], small, code, now - (cur.zAt || 0) < 2000 ? cur.z : 0)) continue; // mã ở phía sau: không gộp vào đơn
        if (onLabel(codes, [...cur.codes], code)) { cur.codes.add(code); delete cur.near?.[code]; } // mã khác trên cùng tem
        else (cur.near ||= {})[code] = {t: now, box: boxes[codes.indexOf(code)]};
        continue;
      }
      if (held.has(code)) continue;
      if (far.has(code)) { if (cur && !small.has(code)) this.beside(cur, codes, code, now, now - cur.start < s.aliasSec * 1000); continue; } // tem chồng cạnh, ngoài khung: chỉ ghi nhớ
      if (lying.has(code)) continue; // tem đơn vừa xong còn trước camera: im lặng, không hỏi, không báo trùng
      const near = recent[code] && now - recent[code] < s.recentMin * 60000;
      // tem đơn cũ lướt qua khi đang quay đơn khác: chỉ hỏi nhẹ, không báo động
      if (near && (cur || !s.dupWarn)) { this.offerRedo(code, recent[code], now); continue; }
      if (cur && this.beside(cur, codes, code, now, now - cur.start < s.aliasSec * 1000)) continue;
      const h = this.hits[code];
      const n = h && now - h.t < 1800 ? h.n + 1 : 1;
      this.hits[code] = {n, t: now};
      if (n >= s.confirmHits) {
        if (cur && now - cur.start < 1600) continue; // đơn trước phải đủ dài mới lưu được: chờ thêm chút rồi mới chuyển
        if (outAimed(codes, code, codes.filter(c => !far.has(c) && !lying.has(c) && !held.has(c) && !(cur && (cur.near?.[c] || cur.codes.has(c) || recent[c]))))) continue; // hai tem trong hình: lấy tem ở giữa
        this.hits = {};
        const others = labelOf(codes, code).filter(c => !lying.has(c) && (!far.has(c) || this.sameTem(codes, [code], small, c)));
        return {code, others, dupAt: this.dupLocal([code, ...others], this.type)};
      }
    }
    return null;
  }

  /** Mã nhỏ này là mã phụ in cùng tem với mã đang ở gần (own), hay là mã của thứ nằm phía sau? */
  sameTem(codes, own, far, code, truoc = 0) { // truoc: cỡ của mã chính ở lần đọc ngay trước (camera có thể đọc luân phiên từng mã)
    const z = c => codes.sizes?.[codes.indexOf(c)] || 0;
    const m = Math.max(truoc, ...own.filter(c => codes.includes(c) && !far.has(c)).map(z));
    return m > 0 && z(code) >= m * .4;
  }
  /** Tem của gói khác nằm cạnh lúc bắt đầu quay (chồng hàng chờ đóng): không gộp vào đơn, cũng không cắt đơn đang quay.
   *  Chỉ chuyển sang gói đó khi tem đơn đang quay đã rời camera và tem kia được đưa vào giữa khung hình. */
  beside(cur, codes, code, now, early) {
    const box = codes.boxes?.[codes.indexOf(code)] || null, n = cur.near?.[code], own = codes.some(c => cur.codes.has(c));
    if (!n) {
      if (!early) return false;
      if (own || !inAim(box)) { (cur.near ||= {})[code] = {t: now, box}; return true; }
      return now - cur.seenAt < 1000; // hai tem đọc luân phiên: chờ xem tem của đơn đang quay còn đó không
    }
    if (!own && now - cur.seenAt >= 1500 && inAim(box) && (moved(n.box, box) || now - n.t >= 5000)) { delete cur.near[code]; return false; }
    n.t = now;
    return true;
  }

  /** Các mã thuộc tem đang bị báo trùng (tem có 2 mã: camera có thể đọc luân phiên từng mã) -> không báo động lại */
  held(codes, now) {
    const b = this.block, out = new Set();
    if (!b || now - b.seenAt >= 5000) return out;
    const all = [b.code, ...b.others], done = doneCodes.get();
    for (const c of codes) if (all.includes(c) || (done[dupKey(b.kind, c)] === b.at && !clash(all, c))) out.add(c);
    if (out.size) { b.seenAt = now; b.others = [...new Set([...b.others, ...out])].filter(c => c !== b.code); }
    if (out.size) for (const c of codes) if (clash(all, c)) (b.near ||= new Set()).add(c); // tem gói khác nằm cạnh: đừng để nó tắt mất báo động
    for (const c of codes) if (b.near?.has(c)) out.add(c);
    return out;
  }

  /** Mã của đơn vừa đóng lại hiện trước camera: không tự quay (tránh tem cũ còn trên bàn), mà hỏi "Quay lại?" */
  offerRedo(code, at, now) {
    if (this.order && now - this.order.start < 15000) return; // tem đơn trước còn nằm trên bàn lúc vừa sang đơn mới
    if (this.offer?.code === code && now < this.offer.until) return;
    if (this.offerSkip?.[code] && now - this.offerSkip[code] < 30000) { this.offerSkip[code] = now; return; } // đã bấm bỏ qua, tem vẫn nằm đó
    this.offer = {code, at, until: now + 10000};
    play('ask', {say: 'Đơn này vừa quay. Quay lại?'});
    this.emit('offer', this.offer);
  }
  dismissOffer() {
    if (this.offer) (this.offerSkip ||= {})[this.offer.code] = Date.now();
    this.offer = null;
    this.emit('offer', null);
  }
  /** Quay lại một đơn đã quay (đóng nhầm, đóng lại) */
  async redo(code) {
    this.offer = null;
    this.needCam();
    await this.switchTo(code, [], 'redo', this.dupLocal([code], this.type) || recentCodes.get()[code] || 0);
  }

  /** Nhập mã từ máy quét cầm tay hoặc gõ tay: nhận ngay. Mã đã quay thì báo trùng và chờ cho phép */
  async manual(code) {
    code = String(code || '').trim();
    if (!code) return;
    if (this.order && this.order.codes.has(code)) return;
    this.needCam();
    if (this.mode === 'photo') return this.capture(code, [], 'manual');
    // tem có 2 mã / máy quét bắn 2 lần ngay sau khi mở đơn: để switchTo gộp vào đơn đang quay
    const at = this.order && Date.now() - this.order.start < 1500 && !clash(this.order.codes, code) ? 0 : this.dupLocal([code], this.type);
    if (at) return this.blockDup({code, others: [], at, kind: this.type, via: 'manual'});
    await this.switchTo(code, [], 'manual');
  }

  /** Chuyển sang đơn mới. Các lần quét nối đuôi nhau (không chồng lên nhau), nên quét dồn dập không làm mất video. */
  switchTo(code, others, via, dupAt = 0) {
    const run = async () => {
      // tem có 2 mã vạch / máy quét bắn 2 lần: mã thứ hai đến ngay sau khi mở đơn -> gộp làm mã phụ của đơn đó
      const o = this.order;
      if (o && via !== 'redo' && Date.now() - o.start < 1500) {
        if (o.codes.has(code)) return;
        if (!clash(o.codes, code)) { [code, ...(others || [])].forEach(c => o.codes.add(c)); this.emit('state'); return; }
        // hai gói quét sát nhau: chờ đơn trước đủ dài để được lưu rồi mới chuyển, không gộp và không mất đơn nào
        await sleep(1600 - (Date.now() - o.start));
        if (!this.stream || this.mode !== 'video' || this.order?.codes.has(code)) return;
        return this.nextOrder(code, others, via, dupAt);
      }
      if (o && o.codes.has(code) && via !== 'redo') return;
      return this.nextOrder(code, others, via, dupAt);
    };
    this._q = (this._q || Promise.resolve()).then(run, run);
    return this._q;
  }

  async nextOrder(code, others, via, dupAt) {
    await this.closeOrder('next_code');
    this.openOrder(code, others, via, dupAt);
  }

  openOrder(code, others = [], via = 'camera', dupAt = 0) {
    if (!this.stream) { this.setState('error', 'Trình duyệt này không hỗ trợ ghi hình. Hãy dùng Chrome, Edge hoặc Safari mới.'); play('error'); return; }
    const now = Date.now();
    this.order = {code, codes: new Set([code, ...others]), start: now, type: this.type, via, staff: this.cfg.staff || ""};
    if (dupAt) this.order.dup = {at: dupAt}; // đã được cho phép quay lại
    this.offer = null;
    this.block = null;
    play('start');
    if (via !== 'redo') this.checkDup(this.order);
    this.startRec(this.order);
    this.setState('recording');
    if (settings.get('vibrate')) navigator.vibrate?.(80);
    this.emit('open', this.order);
  }

  /** Bắt đầu ghi một đoạn video của đơn. Bình thường mỗi đơn 1 đoạn; chỉ khi máy ngắt ghi hình (cuộc gọi đến) mới có đoạn tiếp theo. */
  startRec(o) {
    const tracks = [...this.stream.getVideoTracks()];
    const at = this.src?.audioTrack;
    if (at && at.readyState === 'live') tracks.push(at);
    const mime = pickMime();
    const bps = Math.max(150, +settings.get('bitrate') || 1000) * 1000;
    let rec;
    try { rec = new MediaRecorder(new MediaStream(tracks), {...(mime ? {mimeType: mime} : {}), videoBitsPerSecond: bps, videoKeyFrameIntervalDuration: 2000}) } // khung khóa mỗi 2 giây: Chrome mới trả từng đoạn mp4 đều đặn
    catch { rec = new MediaRecorder(new MediaStream(tracks)); }
    o.parts = (o.parts || 0) + 1;
    const seg = {o, rec, chunks: [], start: o.parts === 1 ? o.start : Date.now(), part: o.parts, audio: tracks.length > 1 ? at : null, reason: 'interrupted'};
    seg.done = new Promise(r => { seg.resolve = r; });
    seg.id = `${seg.start}-${Math.random().toString(36).slice(2, 8)}`;
    navigator.locks?.request('qd-rec-' + seg.id, () => new Promise(r => { seg.unlock = r; if (seg.over) r(); })).catch(() => {}); // tab khác biết đoạn này đang quay
    rec.ondataavailable = e => { if (e.data && e.data.size) { seg.chunks.push(e.data); this.keepPart(seg, e.data); if (!seg.saved) this.liveUp(seg); } };
    rec.onerror = e => { this.emit('warn', 'Lỗi ghi hình: ' + (e.error?.message || '')); play('error', {say: 'Lỗi ghi hình'}); };
    rec.onstop = () => {
      // máy tự ngắt ghi hình giữa đơn (cuộc gọi đến): giữ đoạn đã quay, quay tiếp ngay khi camera chạy lại
      if (this.order === o && this.seg === seg) { this.seg = null; this.needRec = Date.now() + 500; }
      this.saveSeg(seg);
    };
    this.seg = seg;
    this.needRec = 0;
    rec.start(2000);
  }
  /** Thông tin đơn đi kèm một đoạn video */
  segMeta(seg) {
    const {o} = seg, notes = [];
    if (seg.part > 1) notes.push(`Phần ${seg.part}: quay tiếp sau khi bị ngắt (có cuộc gọi đến?)`);
    if (o.dup) notes.push(`Quay lại (đơn trùng, đã quay ${fmtTime(o.dup.at)} ${fmtDate(o.dup.at)})`);
    return {code: o.code, aliases: [...o.codes].filter(c => c !== o.code).join(' '), type: o.type,
      station: this.cfg.name, device: o.staff && (session.get()?.scriptVersion || 0) < 4 ? `${o.staff} · ${deviceName()}` : deviceName(),
      staff: o.staff || '', start: seg.start, reason: seg.reason,
      shop: shopTag(), shopName: session.get()?.shopName || '', ukey: session.get()?.key || '',
      ...(notes.length ? {note: notes.join('. ')} : {})};
  }
  /** Cất ngay đoạn 2 giây vừa quay vào máy, phòng khi app bị tắt hẳn */
  keepPart(seg, data) {
    if (seg.saved || seg.noParts) return;
    const v = {seg: seg.id, i: seg.chunks.length - 1, t: Date.now(), data, type: seg.rec.mimeType || data.type || 'video/mp4', meta: this.segMeta(seg)};
    seg.wr = (seg.wr || Promise.resolve()).then(() => parts.put(v)).catch(() => { seg.noParts = true; });
  }
  /** Vừa quay vừa tải lên */
  liveUp(seg) {
    try {
      if (!LiveUp.on) return;
      const type = seg.rec.mimeType || seg.chunks[0].type || 'video/mp4';
      seg.live ||= new LiveUp(seg, `${seg.start}_${safeName(seg.o.code)}`, this.segMeta(seg), type.split(';')[0]);
      seg.live.poke();
    } catch { /* tải sau khi quay xong */ }
  }
  async dropParts(seg) {
    seg.over = true;
    try { await seg.wr; await parts.del(seg.id); } catch { /* bỏ qua */ }
    seg.unlock?.();
  }
  /** Dừng một đoạn và chờ lưu xong. Máy đã tự dừng ghi hoặc không báo lại thì vẫn lưu những gì đã quay. */
  endSeg(seg) {
    try { if (seg.rec.state !== 'inactive') seg.rec.stop(); else setTimeout(() => this.saveSeg(seg), 300); } catch { this.saveSeg(seg); }
    setTimeout(() => this.saveSeg(seg), 5000);
    return seg.done;
  }
  async saveSeg(seg) {
    if (seg.saved) return; // chỉ lưu đúng một lần
    seg.saved = true;
    const {o, rec, chunks} = seg;
    seg.live?.end();
    try {
      const type = rec.mimeType || chunks[0]?.type || 'video/mp4';
      const blob = new Blob(chunks, {type});
      const end = Date.now();
      if (blob.size > 0 && end - seg.start > 1500) {
        const item = {id: `${seg.start}_${safeName(o.code)}`, blob, mime: type.split(';')[0], meta: {...this.segMeta(seg), end}};
        if (await uploader.add(item) === false) {
          // bộ nhớ đầy: bỏ các đoạn ghi tạm để lấy chỗ rồi cất lại; vẫn không được thì giữ trong app và tải thẳng lên
          await this.dropParts(seg);
          await uploader.settle();
          if (uploader.mem.has(item.id)) {
            this.emit('warn', `Bộ nhớ máy đầy. Video đơn ${o.code} đang được tải thẳng lên, ĐỪNG TẮT ứng dụng cho tới khi tải xong. Hãy xóa bớt ảnh, video trong máy.`);
            play('error', {say: 'Bộ nhớ máy đầy. Đừng tắt ứng dụng cho tới khi tải xong'});
          }
        } else if (await lowSpace()) this.emit('warn', 'Bộ nhớ máy sắp đầy. Hãy xóa bớt ảnh, video trong máy để tiếp tục quay.');
      }
      this.dropParts(seg);
    } catch (e) {
      this.emit('warn', 'Không lưu được video vào máy: ' + (e?.message || 'lỗi bộ nhớ'));
      play('error', {say: 'Không lưu được video'});
    } finally { seg.resolve(); }
  }

  /** Camera bị máy lấy mất (cuộc gọi, app khác): mở lại, đơn đang quay vẫn tiếp tục */
  async reopen() {
    if (this.reopening || !this.src || this.cfg.source.kind === 'ip') return;
    this.reopening = true;
    const old = this.src, s = settings.all();
    try {
      old.close(); // iPhone chỉ cho mở lại sau khi đã trả camera
      const src = new DeviceSource(this.cfg.source);
      try { await src.open({quality: s.quality, fps: s.fps, audio: s.audio && license.feature('audio')}); }
      catch (e) { src.close(); throw e; }
      if (this.src !== old) { src.close(); return; } // đã tắt camera trong lúc chờ
      this.src = src;
      this.lostWarned = false;
      if (this.torchOn) src.torch(true);
      this.emit('state');
    } catch (e) {
      old.lost = true; // còn đang gọi: ticker sẽ thử lại
      this.lostWhy = /NotFound|Overconstrained/.test(e?.name) ? 'Không thấy camera. Kiểm tra dây cắm, cắm lại là tự chạy tiếp.' : 'Camera đang bị cuộc gọi hoặc ứng dụng khác giữ. Sẽ tự chạy lại khi rảnh.';
      if (!this.lostWarned && !document.hidden) { this.lostWarned = true; this.emit('warn', this.lostWhy); }
      this.emit('state');
    } finally { this.reopening = false; }
  }
  /** Gọi đều mỗi 2 giây: phát hiện camera / micro chết sau cuộc gọi và tự khôi phục */
  heal(now) {
    if (document.hidden || this.reopening || !this.src || (this.state !== 'ready' && this.state !== 'recording')) return;
    if (this.src.lost) { if (now - (this.healAt || 0) > 4000) { this.healAt = now; this.reopen(); } return; }
    const seg = this.seg;
    if (seg && seg.rec.state === 'paused') { try { seg.rec.resume(); } catch { /* bỏ qua */ } }
    if (this.src.video?.paused) this.src.video.play().catch(() => {});
    const a = this.src.audioTrack, v = this.src.track;
    const live = !!a && a.readyState === 'live' && !a.muted;
    if (live) this.micSeen = true;
    // đơn đang quay còn gắn micro cũ đã bị cắt: ghi tiếp đoạn mới để phần còn lại có tiếng
    if (live && this.order && seg && seg.audio !== a && now - seg.start > 1600) {
      this.endSeg(seg);
      this.startRec(this.order);
    }
    const dead = (a && (a.readyState === 'ended' || (a.muted && this.micSeen))) || v?.muted;
    if (!dead) { this.micAt = 0; this.micTry = 0; return; }
    this.micAt ||= now;
    // bị im quá 6 giây dù đang mở app: mở lại camera + micro. Đang gọi thì máy chưa trả, nên thử thưa dần (tối đa 1 phút một lần)
    const n = this.micTry || 0;
    if (now - this.micAt > Math.min(60000, 6000 * 2 ** n) && (n < 8 || a?.readyState === 'ended')) { this.micTry = n + 1; this.micAt = now; this.reopen(); }
  }

  closeOrder(reason) {
    const o = this.order, seg = this.seg;
    if (!o) return Promise.resolve();
    this.order = null; this.seg = null; this.needRec = 0;
    const now = Date.now();
    const tooShort = now - o.start <= 1500;
    if (!tooShort) {
      const rc = recentCodes.get();
      o.codes.forEach(c => rc[c] = now);
      doneCodes.add([...o.codes].map(c => dupKey(o.type, c)), o.start);
      o.codes.forEach(c => { this.rest[dupKey(o.type, c)] = now; });
      for (const k in rc) if (now - rc[k] > 6 * 3600e3) delete rc[k];
      recentCodes.save(rc);
    } else this.emit('warn', `Đơn ${o.code} quay chưa tới 2 giây nên không lưu. Quét lại mã nếu cần quay đơn này.`);
    if (this.state === 'recording') this.setState('ready');
    if (reason === 'timeout') { play('timeout'); navigator.vibrate?.([200, 100, 200]); } else play('end');
    if (!seg) { this.emit('close', {order: o, reason}); return Promise.resolve(); }
    seg.reason = reason;
    return this.endSeg(seg).then(() => this.emit('close', {order: o, reason}));
  }

  // ---------------------------------------------------------------- đơn trùng: báo động, không quay / chụp cho tới khi được cho phép
  /** Tem này nằm yên trước camera từ lúc xong đơn (chưa rời đi quá REST giây; tay che, tem nhòe một lúc vẫn tính là còn đó)? */
  resting(kind, code, now) {
    const k = dupKey(kind, code), t = this.rest[k];
    if (!t) return false;
    if (now - t < REST) { this.rest[k] = now; return true; }
    delete this.rest[k];
    return false;
  }
  /** Các mã đang thấy đều là của đơn vừa quay xong? (chỉ để hiện chữ) */
  justDone(codes) { return codes.every(c => Date.now() - (this.rest[dupKey(this.mode === 'photo' ? 'giao' : this.type, c)] || 0) < REST); }
  /** Máy này đã quay / chụp một trong các mã này chưa? Trả về thời điểm, 0 = chưa */
  dupLocal(codes, kind) {
    if (!settings.get('dupWarn')) return 0;
    const done = doneCodes.get();
    return Math.max(0, ...codes.map(c => {
      const k = dupKey(kind, c), t = done[k];
      // lần đó quay một gói khác (mã này chỉ bị gộp nhầm, hoặc là mã in giống nhau trên nhiều gói): không phải đơn trùng.
      // Đúng là đơn trùng thật thì máy chủ vẫn báo ngay khi mở đơn
      const wrong = t && Object.keys(done).some(x => done[x] === t && x !== k && dupKey(kind, bare(x)) === x && !codes.includes(bare(x)) && clash(codes, bare(x)));
      return (!wrong && t) || (kind === 'giao' && handed.when(c)) || 0;
    }));
  }
  /** Máy khác của cửa hàng đã quay / chụp mã này chưa? */
  async dupRemote(code, kind, before) {
    if (!settings.get('dupWarn') || !navigator.onLine) return 0;
    const tag = bookTag();
    try {
      const d = await call('list', session.get()?.cloud ? {dup: code, dupKind: kind} : {q: code, type: kind, limit: 10}, {timeout: 20000});
      if (tag !== bookTag()) return 0; // đã đổi sang tài khoản khác trong lúc chờ
      const hit = (d.items || []).find(it => (it.type || 'dong') === kind && it.start < before &&
        (it.code === code || (aliasOf(it).includes(code) && !clash([it.code, ...aliasOf(it).slice(0, aliasOf(it).indexOf(code))], code)))); // gói khác từng bị gộp nhầm vào đơn đó thì chưa quay
      if (!hit) return 0;
      [code, hit.code, ...aliasOf(hit).filter(c => !sameKind(c, hit.code))].forEach(c => doneCodes.note(dupKey(kind, c), hit.start)); // lần sau báo ngay, không cần hỏi lại
      return hit.start;
    } catch { return 0; /* mất mạng: bỏ qua */ }
  }
  /** Đơn vừa mở: tra lại xem có trùng không. Trùng thì dừng, bỏ đoạn vừa quay và chờ cho phép */
  async checkDup(o) {
    const kind = o.type;
    const at = this.dupLocal([...o.codes], kind) || await this.dupRemote(o.code, kind, o.start - 1000);
    if (!at || o.type !== kind) return;
    if (this.order !== o) { if (!o.dropped) this.lateDup(o.code, at, kind); return; }
    this.dropOrder();
    this.blockDup({code: o.code, others: [...o.codes].filter(c => c !== o.code), at, kind, via: o.via});
  }
  /** Bỏ hẳn đơn đang quay, không lưu */
  dropOrder() {
    const o = this.order, seg = this.seg;
    if (!o) return;
    o.dropped = true;
    this.order = null; this.seg = null; this.needRec = 0;
    if (seg) {
      seg.saved = true;
      try { if (seg.rec.state !== 'inactive') seg.rec.stop(); } catch { /* bỏ qua */ }
      seg.live?.drop();
      this.dropParts(seg);
      seg.resolve();
    }
    if (this.state === 'recording') this.setState('ready');
    this.emit('close', {order: o, reason: 'dup'});
  }
  /** Mạng chậm: đơn đã lưu rồi máy chủ mới báo trùng */
  lateDup(code, at, kind) {
    const did = kind === 'giao' ? 'chụp bàn giao' : 'quay';
    play('dup', {say: `Đơn trùng. Đã ${did} lúc ${whenText(at)}`});
    this.emit('warn', `ĐƠN TRÙNG: ${code} đã ${did} trước đó lúc ${fmtTime(at)} ${fmtDate(at)}. Kiểm tra lại đơn vừa lưu.`);
  }
  blockDup(b) {
    const was = this.block;
    if (was && was.code !== b.code && was.via === 'manual' && Date.now() - was.seenAt < 4000) this.emit('warn', `Đơn trùng ${was.code}: chưa ${was.kind === 'giao' ? 'chụp' : 'quay'}.`);
    this.block = {...b, seenAt: Date.now()};
    this.offer = null;
    const did = b.kind === 'giao' ? 'chụp' : 'quay';
    play('dup', {say: `Đơn trùng. Đã ${did} lúc ${whenText(b.at)}`});
    navigator.vibrate?.([120, 80, 120, 80, 300]);
    hoi(); // có thể video cũ vừa bị quản lý xóa ở máy khác
    this.emit('dup', this.block);
    this.emit('state');
  }
  /** Video / ảnh cũ của đơn đang bị báo trùng đã bị quản lý xóa: bỏ báo trùng, làm tiếp như đơn mới */
  forget(items) {
    const b = this.block;
    if (!b || !items.some(i => (i.type || 'dong') === b.kind && +i.start === b.at)) return;
    if (this.dupLocal([b.code, ...b.others], b.kind)) return; // mã này còn video khác
    this.block = null;
    this.emit('state');
    this.emit('warn', `Video cũ của đơn ${b.code} đã bị xóa nên không tính là trùng.`);
    if (b.via === 'manual' && (this.state === 'ready' || this.state === 'recording')) this.manual(b.code).catch(() => {}); // máy quét / nhập tay: làm luôn; camera thì tự đọc lại tem
  }
  /** Người dùng bấm "Cho phép" */
  async allowDup() {
    const b = this.block;
    if (!b) return;
    if (this.state !== 'ready' && this.state !== 'recording') throw new Error('Camera này chưa bật');
    if (b.kind !== 'giao') return this.switchTo(b.code, b.others, 'redo', b.at);
    this.block = null;
    this.emit('state');
    // mã đọc bằng camera: canh lại gói hàng rồi tự chụp như bình thường; máy quét / nhập tay: chụp luôn
    if (b.via === 'auto') return this.retake(b.code);
    return this.capture(b.code, b.others, 'manual', {pass: true});
  }
  /** Người dùng bấm "Bỏ qua" */
  dismissDup() {
    const b = this.block;
    if (!b) return;
    this.block = null;
    [b.code, ...b.others].forEach(c => { this.rest[dupKey(b.kind, c)] = (this.offerSkip ||= {})[c] = Date.now(); });
    this.emit('state');
  }

  // ---------------------------------------------------------------- chụp ảnh bàn giao
  async setMode(m) {
    m = m === 'photo' ? 'photo' : 'video';
    if (m === this.mode) return;
    if (this.order) await this.closeOrder('stopped');
    this.mode = m;
    MODES.set(this.cfg.id, m);
    this.ph = {status: 'idle'};
    this.offer = null; this.block = null; this.pass = null;
    this.emit('state');
  }
  phSet(status, extra = {}) {
    const P = this.ph;
    const changed = P.status !== status || P.code !== extra.code ;
    Object.assign(P, {status, code: undefined, fresh: false}, extra);
    if (changed) this.emit('photo');
  }
  /** Thấy mã mới -> chờ photoDelayMs (người dùng tự canh gói hàng) -> tự chụp. Không bắt điều kiện nào khác. */
  async photoScan(codes, far = new Set()) {
    const P = this.ph, now = Date.now();
    if (!this.src || P.busy) return;
    if (codes.some(c => this.pend?.has(c))) return; // vừa chụp, đang chờ máy chủ kiểm tra trùng
    const A = P.armed;
    const gan = codes.filter(c => !far.has(c)), to = A && codes.includes(A.code) ? A.code : gan[0]; // khung khoanh quanh mã đang nhận
    if (to) { P.box = (codes.boxes || [])[codes.indexOf(to)] || null; P.boxAt = now; }
    if (A) {
      if (codes.includes(A.code)) A.seenAt = now;
      // mã khác trên cùng tem: ghi kèm; mã cũ đã mất hẳn mà thấy mã khác: là gói khác, tính lại từ đầu
      const others = gan.filter(c => c !== A.code);
      if (now - A.seenAt < 1000) others.forEach(c => { if (onLabel(codes, [A.code, ...A.aliases], c)) A.aliases.add(c); });
      else if (others.length || now - A.seenAt > 3000) { P.armed = null; return this.photoScan(codes, far); }
      // tới giờ: chụp khi mã vẫn còn trước camera (tay che thoáng qua thì chờ thấy lại rồi chụp ngay)
      if (now - A.at >= (+settings.get('photoDelayMs') || 1500) - 100 && now - A.seenAt < 1000) {
        P.armed = null;
        this.capture(A.code, [...A.aliases], 'auto', A).catch(() => {}); // không chờ máy chủ: gói kế tiếp vẫn đọc được mã
      }
      return;
    }
    if (!codes.length) return this.phSet('idle');
    const pass = this.pass && now < this.pass.until && codes.includes(this.pass.code) ? this.pass.code : '';
    const main = pass || gan.find(c => !outAimed(codes, c, gan)) || gan[0]; // hai tem trong hình: lấy tem ở giữa
    const kem = () => labelOf(codes, main).filter(c => !far.has(c) || this.sameTem(codes, [main], far.small || far, c));
    if (!pass) {
      // vừa chụp xong (hoặc vừa bấm Bỏ qua), gói hàng còn nằm trước camera: im lặng
      const lying = codes.filter(c => this.resting('giao', c, now));
      const old = lying[0] || (!settings.get('dupWarn') && codes.find(c => handed.when(c)));
      if (old) return this.phSet('done', {code: old, at: handed.when(old) || doneCodes.get()[dupKey('giao', old)] || now});
      if (this.held(codes, now).size || !main) return this.phSet('idle'); // chỉ thấy mã ở xa: chờ đưa lại gần
      const at = this.dupLocal([main, ...kem()], 'giao');
      if (at) { this.phSet('idle'); return this.blockDup({code: main, others: kem(), at, kind: 'giao', via: 'auto'}); }
    }
    P.armed = {code: main, aliases: new Set(kem()), at: now, seenAt: now, pass: !!pass};
    if (!pass) this.armCheck(P.armed, now);
    play('scan'); // báo đã nhận mã: bắt đầu canh gói hàng
    this.phSet('hold', {code: main});
  }
  /** Hỏi máy chủ ngay trong lúc chờ canh gói hàng: máy khác đã chụp mã này thì chặn trước khi chụp */
  armCheck(A, now) {
    A.check = this.dupRemote(A.code, 'giao', now - 1000);
    A.check.then(at => {
      if (!at || this.ph.armed !== A) return;
      this.ph.armed = null;
      this.phSet('idle');
      this.blockDup({code: A.code, others: [...A.aliases], at, kind: 'giao', via: 'auto'});
    });
  }
  /** Chụp ngay (tự động, máy quét cầm tay, nhập tay hoặc bấm nút chụp).
   *  Chụp trước, hỏi máy chủ có trùng không sau: quét dồn dập lúc mạng chậm cũng không sót gói nào. */
  capture(code, aliases = [], via = 'manual', opt = {}) {
    if (!this.src?.ok) return Promise.reject(new Error('Camera này chưa bật'));
    if (via === 'auto' && this.ph.busy) return Promise.resolve();
    this.pend ||= new Set();
    if (this.pend.has(code)) return Promise.resolve(); // máy quét bắn 2 lần
    this.pend.add(code);
    let shot;
    const run = () => { shot = this.snapOne(code, aliases, via, opt); return shot.then(x => x, () => null); };
    this._cap = (this._cap || Promise.resolve()).then(run, run); // các lần chụp nối đuôi nhau, không bỏ lần nào
    return this._cap.then(x => x && this.keepShot(x)).finally(() => this.pend.delete(code));
  }
  async snapOne(code, aliases, via, {pass = false, check = null}) {
    const src = this.src, P = this.ph;
    P.armed = null;
    const was = this.dupLocal([code, ...aliases], 'giao');
    if (was && !pass) { this.phSet('idle'); this.blockDup({code, others: aliases, at: was, kind: 'giao', via}); return null; }
    P.busy = true;
    try {
      const staff = this.cfg.staff || '';
      const info = photoInfo(code, aliases.join(' '), staff);
      const {blob, thumb} = await snap(src.drawable, src.width, src.height, info);
      if (!blob) throw new Error('Không chụp được ảnh');
      return {code, aliases, via, pass, check, was, staff, info, blob, thumb};
    } catch (e) {
      this.emit('warn', `Không chụp được ảnh đơn ${code}: ` + (e?.message || ''));
      play('error', {say: 'Không chụp được ảnh'});
      return null;
    } finally { P.busy = false; }
  }
  async keepShot({code, aliases, via, pass, check, was, staff, info, blob, thumb}) {
    try {
      if (!pass) {
        // mạng chậm thì không bắt chờ lâu: lưu ảnh trước, máy chủ báo trùng sau thì cảnh báo
        const ask = check || this.dupRemote(code, 'giao', info.at - 1000);
        const slow = via === 'auto' ? 0 : setTimeout(() => play('scan'), 400); // báo đã nhận mã trong lúc chờ
        const at = await Promise.race([ask, sleep(3000).then(() => -1)]);
        clearTimeout(slow);
        if (at > 0 && this.mode === 'photo') { if (!this.ph.armed) this.phSet('idle'); return this.blockDup({code, others: aliases, at, kind: 'giao', via}); }
        if (at) ask.then(t => { if (t) this.lateDup(code, t, 'giao'); });
      }
      if (this.pass?.code === code) this.pass = null;
      if (this.block && [this.block.code, ...this.block.others].includes(code)) this.block = null;
      handed.add([code, ...aliases], info.at);
      doneCodes.add([code, ...aliases].map(c => dupKey('giao', c)), info.at);
      [code, ...aliases].forEach(c => { this.rest[dupKey('giao', c)] = Date.now(); });
      this.shots.unshift({code, at: info.at, thumb});
      this.shots.length = Math.min(this.shots.length, 8);
      play('shot');
      if (settings.get('vibrate')) navigator.vibrate?.(60);
      this.emit('shot', {code, via});
      if (!this.ph.armed) this.phSet('done', {code, at: info.at, fresh: true});
      const kept = await uploader.add({
        id: `${info.at}_${safeName(code)}_bg`, blob, mime: 'image/jpeg',
        meta: {code, aliases: aliases.join(' '), type: 'giao', station: this.cfg.name, device: deviceName(), staff,
          start: info.at, end: info.at, reason: via === 'auto' ? 'photo' : 'photo_' + via,
          shop: shopTag(), shopName: session.get()?.shopName || '', ukey: session.get()?.key || '',
          ...(was ? {note: `Chụp lại (đã chụp ${fmtTime(was)} ${fmtDate(was)})`} : {})},
      });
      if (kept === false) {
        this.emit('warn', `Bộ nhớ máy đầy. Ảnh đơn ${code} đang được tải thẳng lên, ĐỪNG TẮT ứng dụng cho tới khi tải xong.`);
        play('error', {say: 'Bộ nhớ máy đầy. Đừng tắt ứng dụng cho tới khi tải xong'});
      }
    } catch (e) {
      this.emit('warn', 'Không lưu được ảnh: ' + (e?.message || 'lỗi bộ nhớ'));
      play('error', {say: 'Không lưu được ảnh'});
    }
  }
  /** Chụp lại đơn đã chụp (ảnh trước bị mờ / thiếu) */
  async retake(code) {
    this.block = null;
    this.pass = {code, until: Date.now() + 60000};
    this.phSet('idle');
  }

  setType(t) {
    this.type = t;
    // vừa quét xong mới đổi (chọn nhầm loại): đổi cho đơn đang quay; còn lại: áp dụng từ đơn tiếp theo
    if (this.order && Date.now() - this.order.start < 10000 && this.order.type !== t) { this.order.type = t; if (this.order.via !== 'redo') this.checkDup(this.order); }
    this.block = null; // loại đơn khác thì xét trùng lại từ đầu (vd. chuyển sang Hàng hoàn)
    this.emit('state');
  }

  async toggleTorch() {
    if (!this.src?.hasTorch) return false;
    this.torchOn = !this.torchOn;
    if (!await this.src.torch(this.torchOn) && this.torchOn) { this.torchOn = false; this.emit('warn', 'Máy chưa bật được đèn. Bấm lại lần nữa nhé.'); }
    this.emit('state');
    return true;
  }
}
