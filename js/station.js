// Một camera quay: nguồn camera -> vẽ khung hình + chữ -> đọc mã -> ghi video từng đơn
import {license} from './license.js';
import {settings, recentCodes, doneCodes, deviceName, session, camLabel} from './store.js';
import {call} from './api.js';
import {decode} from './scanner.js';
import {uploader, shopTag} from './uploader.js';
import {fmtClock, fmtTime, fmtDate, safeName, sleep, typeLabel} from './util.js';
import {play, whenText, soundInterrupted} from './sound.js';
import {snap, handed, photoInfo} from './handover.js';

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
    this.mode = localStorage.getItem('qd_mode_' + cfg.id) === 'photo' ? 'photo' : 'video';
    this.ph = {status: 'idle'};
    this.shots = []; // ảnh vừa chụp: {code, at, thumb}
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
    this.src?.close();
    this.src = null;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.setState('off');
  }

  // gọi đều đặn theo fps
  tick(now) {
    const src = this.src;
    if (!src || (this.state !== 'ready' && this.state !== 'recording')) return;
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
      if (now - o.start > settings.get('maxMin') * 60000) this.closeOrder('timeout');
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
      lines.push([`${typeLabel(o.type)}${o.staff ? ' · ' + o.staff : ''}`, .85]);
      if (o.dup) lines.push([`QUAY LẠI · đã quay ${fmtTime(o.dup.at)} ${fmtDate(o.dup.at)}`, .8]);
      lines.push([fmtClock(now), 1]);
      const rows = lines.filter(l => l[0]);
      const font = k => `600 ${Math.round(fs * k)}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
      const x = c.cv.getContext('2d');
      let bw = 0;
      rows.forEach(([t, k]) => { x.font = font(k); bw = Math.max(bw, x.measureText(t).width); });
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
    if (codes.length) { this.seen = codes; this.seenAt = now; this.emit('seen'); }
    if (this.mode === 'photo') return this.photoScan(codes);
    const hit = this.feed(codes, Date.now());
    if (hit) await this.switchTo(hit.code, hit.others, 'camera');
  }

  feed(codes, now) {
    const s = settings.all();
    const cur = this.order;
    const recent = recentCodes.get();
    for (const code of codes) {
      if (cur && cur.codes.has(code)) continue;
      if (cur && now - cur.start < s.aliasSec * 1000) { cur.codes.add(code); continue; } // mã khác trên cùng tem
      if (recent[code] && now - recent[code] < s.recentMin * 60000) { this.offerRedo(code, recent[code], now); continue; }
      const h = this.hits[code];
      const n = h && now - h.t < 1800 ? h.n + 1 : 1;
      this.hits[code] = {n, t: now};
      if (n >= s.confirmHits) { this.hits = {}; return {code, others: codes.filter(c => c !== code)}; }
    }
    return null;
  }

  /** Mã của đơn vừa đóng lại hiện trước camera: không tự quay (tránh tem cũ còn trên bàn), mà hỏi "Quay lại?" */
  offerRedo(code, at, now) {
    if (this.order && now - this.order.start < 15000) return; // tem đơn trước còn nằm trên bàn lúc vừa sang đơn mới
    if (this.offer?.code === code && now < this.offer.until) return;
    if (this.offerSkip?.[code] && now - this.offerSkip[code] < 30000) return;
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
    if (this.state !== 'ready' && this.state !== 'recording') throw new Error('Camera này chưa bật');
    await this.switchTo(code, [], 'redo');
  }

  /** Nhập mã từ máy quét cầm tay hoặc gõ tay: nhận ngay (kể cả mã đã quay -> báo trùng) */
  async manual(code) {
    code = String(code || '').trim();
    if (!code) return;
    if (this.order && this.order.codes.has(code)) return;
    if (this.state !== 'ready' && this.state !== 'recording') throw new Error('Camera này chưa bật');
    if (this.mode === 'photo') return this.capture(code, [], 'manual');
    await this.switchTo(code, [], 'manual');
  }

  /** Chuyển sang đơn mới. Các lần quét nối đuôi nhau (không chồng lên nhau), nên quét dồn dập không làm mất video. */
  switchTo(code, others, via) {
    const run = async () => {
      // tem có 2 mã vạch / máy quét bắn 2 lần: mã thứ hai đến ngay sau khi mở đơn -> gộp làm mã phụ của đơn đó
      const o = this.order;
      if (o && via !== 'redo' && Date.now() - o.start < 1500) {
        if (!o.codes.has(code)) { o.codes.add(code); [...(others || [])].forEach(c => o.codes.add(c)); this.emit('state'); }
        return;
      }
      if (o && o.codes.has(code) && via !== 'redo') return;
      await this.closeOrder('next_code');
      this.openOrder(code, others, via);
    };
    this._q = (this._q || Promise.resolve()).then(run, run);
    return this._q;
  }

  openOrder(code, others = [], via = 'camera') {
    if (!this.stream) { this.setState('error', 'Trình duyệt này không hỗ trợ ghi hình. Hãy dùng Chrome, Edge hoặc Safari mới.'); play('error'); return; }
    const now = Date.now();
    this.order = {code, codes: new Set([code, ...others]), start: now, type: this.type, via, staff: this.cfg.staff || ""};
    this.offer = null;
    play('start');
    this.checkDup(this.order);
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
    try { rec = new MediaRecorder(new MediaStream(tracks), {...(mime ? {mimeType: mime} : {}), videoBitsPerSecond: bps}); }
    catch { rec = new MediaRecorder(new MediaStream(tracks)); }
    o.parts = (o.parts || 0) + 1;
    const seg = {o, rec, chunks: [], start: o.parts === 1 ? o.start : Date.now(), part: o.parts, audio: tracks.length > 1 ? at : null, reason: 'interrupted'};
    seg.done = new Promise(r => { seg.resolve = r; });
    rec.ondataavailable = e => { if (e.data && e.data.size) seg.chunks.push(e.data); };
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
    try {
      const type = rec.mimeType || chunks[0]?.type || 'video/mp4';
      const blob = new Blob(chunks, {type});
      const end = Date.now();
      if (blob.size > 0 && end - seg.start > 1500) {
        const notes = [];
        if (seg.part > 1) notes.push(`Phần ${seg.part}: quay tiếp sau khi bị ngắt (có cuộc gọi đến?)`);
        if (o.dup) notes.push(`Quay lại (đơn trùng, đã quay ${fmtTime(o.dup.at)} ${fmtDate(o.dup.at)})`);
        await uploader.add({
          id: `${seg.start}_${safeName(o.code)}`, blob, mime: type.split(';')[0],
          meta: {code: o.code, aliases: [...o.codes].filter(c => c !== o.code).join(' '), type: o.type,
            station: this.cfg.name, device: o.staff && (session.get()?.scriptVersion || 0) < 4 ? `${o.staff} · ${deviceName()}` : deviceName(),
            staff: o.staff || '', start: seg.start, end, reason: seg.reason,
            shop: shopTag(), shopName: session.get()?.shopName || '', ukey: session.get()?.key || '',
            ...(notes.length ? {note: notes.join('. ')} : {})},
        });
      }
    } catch (e) {
      this.emit('warn', 'Không lưu được video vào máy (bộ nhớ đầy?): ' + e.message);
      play('error', {say: 'Không lưu được video, bộ nhớ máy có thể đã đầy'});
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
    } catch {
      old.lost = true; // còn đang gọi: ticker sẽ thử lại
      if (!this.lostWarned && !document.hidden) { this.lostWarned = true; this.emit('warn', 'Camera đang bị cuộc gọi hoặc ứng dụng khác giữ. Sẽ tự chạy lại khi rảnh.'); }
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
      doneCodes.add([...o.codes], o.start);
      for (const k in rc) if (now - rc[k] > 6 * 3600e3) delete rc[k];
      recentCodes.save(rc);
    } else this.emit('warn', `Đơn ${o.code} quay chưa tới 2 giây nên không lưu. Quét lại mã nếu cần quay đơn này.`);
    if (this.state === 'recording') this.setState('ready');
    if (reason === 'timeout') { play('timeout'); navigator.vibrate?.([200, 100, 200]); } else play('end');
    if (!seg) { this.emit('close', {order: o, reason}); return Promise.resolve(); }
    seg.reason = reason;
    return this.endSeg(seg).then(() => this.emit('close', {order: o, reason}));
  }

  /** Báo đơn trùng: mã đã quay trên máy này, hoặc đã có trong dữ liệu cửa hàng */
  async checkDup(o) {
    if (!settings.get('dupWarn')) return;
    const local = doneCodes.get();
    let at = 0;
    for (const c of o.codes) if (local[c] && local[c] < o.start) at = Math.max(at, local[c]);
    if (!at && navigator.onLine) {
      try {
        const d = await call('list', session.get()?.cloud ? {dup: o.code} : {q: o.code, limit: 10}, {timeout: 20000});
        const hit = (d.items || []).find(it => it.type !== 'giao' && it.start < o.start - 1000 &&
          (it.code === o.code || String(it.aliases || '').split(/\s+/).includes(o.code)));
        if (hit) at = hit.start;
      } catch { /* mất mạng: bỏ qua */ }
    }
    if (!at || this.order !== o) return;
    o.dup = {at};
    play('dup', {say: `Đơn trùng. Đã quay lúc ${whenText(at)}`});
    navigator.vibrate?.([120, 80, 120, 80, 300]);
    this.emit('dup', o);
    this.emit('state');
  }

  // ---------------------------------------------------------------- chụp ảnh bàn giao
  async setMode(m) {
    m = m === 'photo' ? 'photo' : 'video';
    if (m === this.mode) return;
    if (this.order) await this.closeOrder('stopped');
    this.mode = m;
    localStorage.setItem('qd_mode_' + this.cfg.id, m);
    this.ph = {status: 'idle'};
    this.offer = null;
    this.emit('state');
  }
  phSet(status, extra = {}) {
    const P = this.ph;
    const changed = P.status !== status || P.code !== extra.code ;
    Object.assign(P, {status, code: undefined, fresh: false}, extra);
    if (changed) this.emit('photo');
  }
  /** Thấy mã mới -> chờ photoDelayMs (người dùng tự canh gói hàng) -> tự chụp. Không bắt điều kiện nào khác. */
  async photoScan(codes) {
    const P = this.ph, now = Date.now();
    if (!this.src || P.busy) return;
    const A = P.armed;
    if (codes.length) { P.box = (codes.boxes || [])[0] || null; P.boxAt = now; }
    if (A) {
      if (codes.includes(A.code)) A.seenAt = now;
      // mã khác trên cùng tem: ghi kèm; mã cũ đã mất hẳn mà thấy mã khác: là gói khác, tính lại từ đầu
      const others = codes.filter(c => c !== A.code);
      if (now - A.seenAt < 1000) others.forEach(c => A.aliases.add(c));
      else if (others.length || now - A.seenAt > 3000) { P.armed = null; return this.photoScan(codes); }
      // tới giờ: chụp khi mã vẫn còn trước camera (tay che thoáng qua thì chờ thấy lại rồi chụp ngay)
      if (now - A.at >= (+settings.get('photoDelayMs') || 1500) - 100 && now - A.seenAt < 1000) {
        P.armed = null;
        await this.capture(A.code, [...A.aliases], 'auto');
      }
      return;
    }
    if (!codes.length) return this.phSet('idle');
    const old = codes.find(c => handed.when(c));
    if (old) return this.phSet('done', {code: old, at: handed.when(old)});
    P.armed = {code: codes[0], aliases: new Set(codes.slice(1)), at: now, seenAt: now};
    play('scan'); // báo đã nhận mã: bắt đầu canh gói hàng
    this.phSet('hold', {code: codes[0]});
  }
  /** Chụp ngay (tự động, máy quét cầm tay, nhập tay hoặc bấm nút chụp) */
  async capture(code, aliases = [], via = 'manual') {
    const src = this.src, P = this.ph;
    if (!src?.ok) throw new Error('Camera này chưa bật');
    if (P.busy) return;
    P.busy = true;
    P.armed = null;
    try {
      const staff = this.cfg.staff || '';
      const info = photoInfo(code, aliases.join(' '), staff);
      const {blob, thumb} = await snap(src.drawable, src.width, src.height, info);
      if (!blob) throw new Error('Không chụp được ảnh');
      handed.add([code, ...aliases], info.at);
      this.shots.unshift({code, at: info.at, thumb});
      this.shots.length = Math.min(this.shots.length, 8);
      play('shot');
      if (settings.get('vibrate')) navigator.vibrate?.(60);
      this.emit('shot', {code, via});
      this.phSet('done', {code, at: info.at, fresh: true});
      await uploader.add({
        id: `${info.at}_${safeName(code)}_bg`, blob, mime: 'image/jpeg',
        meta: {code, aliases: aliases.join(' '), type: 'giao', station: this.cfg.name, device: deviceName(), staff,
          start: info.at, end: info.at, reason: via === 'auto' ? 'photo' : 'photo_' + via,
          shop: shopTag(), shopName: session.get()?.shopName || '', ukey: session.get()?.key || ''},
      });
      this.checkHandedDup(code, info.at);
    } catch (e) {
      this.emit('warn', 'Không lưu được ảnh: ' + e.message);
      play('error', {say: 'Không lưu được ảnh'});
    } finally { P.busy = false; }
  }
  /** Mã này đã chụp bàn giao trước đó (máy khác)? báo để kiểm tra giao trùng */
  async checkHandedDup(code, at) {
    if (!navigator.onLine) return;
    try {
      const d = await call('list', session.get()?.cloud ? {dup: code, dupKind: 'giao'} : {q: code, type: 'giao', limit: 10}, {timeout: 20000});
      const hit = (d.items || []).find(it => it.type === 'giao' && it.start < at - 60000 &&
        (it.code === code || String(it.aliases || '').split(/\s+/).includes(code)));
      if (hit) { play('dup', {say: `Đơn này đã bàn giao lúc ${whenText(hit.start)}`}); this.emit('warn', `Đơn ${code} đã chụp bàn giao trước đó lúc ${fmtTime(hit.start)} ${fmtDate(hit.start)}. Kiểm tra có giao trùng không.`); }
    } catch { /* mất mạng: bỏ qua */ }
  }
  /** Chụp lại đơn đã chụp (ảnh trước bị mờ / thiếu) */
  async retake(code) {
    handed.drop(code);
    this.phSet('idle');
  }

  setType(t) {
    this.type = t;
    // vừa quét xong mới đổi (chọn nhầm loại): đổi cho đơn đang quay; còn lại: áp dụng từ đơn tiếp theo
    if (this.order && Date.now() - this.order.start < 10000) this.order.type = t;
    this.emit('state');
  }

  async toggleTorch() {
    if (!this.src?.hasTorch) return false;
    this.torchOn = !this.torchOn;
    await this.src.torch(this.torchOn);
    this.emit('state');
    return true;
  }
}
