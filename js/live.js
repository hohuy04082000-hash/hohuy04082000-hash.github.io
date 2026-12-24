// Vừa quay vừa tải lên: gửi dần các đoạn đã quay lên Drive ngay trong lúc quay. Xong đơn thì chỉ còn đoạn cuối.
// Phần này chỉ giúp nhanh hơn: có lỗi gì thì thôi, video vẫn nằm đủ trên máy và được tải như bình thường.
import {call} from './api.js';
import {deviceId, session} from './store.js';
import {license} from './license.js';
import {uploader, fileName, upKey} from './uploader.js';

const STEP = 256 * 1024;        // Google Drive chỉ nhận từng phần là bội số của 256KB khi chưa biết tổng dung lượng
const MIN = STEP, MAX = 16 * STEP;
const WAIT = 6000;              // chờ biết chắc không phải đơn trùng / quét nhầm rồi mới bắt đầu gửi
let line = Promise.resolve();   // nhiều camera: gửi lần lượt từng đoạn

export class LiveUp {
  constructor(seg, id, meta, mime) { Object.assign(this, {seg, id, meta, mime, off: 0, fails: 0, retry: 0, busy: null, over: false}); }

  /** Máy chủ hỗ trợ thì mới dùng (cửa hàng trên máy chủ Google cũ: tải sau khi quay xong như trước) */
  static get on() { return !!session.get()?.cloud && !!license.lic?.live && !(Date.now() < +(localStorage.getItem('qd_direct_off') || 0)); }

  /** Gọi mỗi khi có thêm một đoạn 2 giây */
  poke() {
    const now = Date.now();
    if (this.over || this.busy || this.fails > 3 || now < this.retry || now - this.seg.start < WAIT || !navigator.onLine) return;
    if (uploader.current) return; // đang tải video của đơn trước: nhường
    if (this.seg.chunks.reduce((n, c) => n + c.size, 0) - this.off < MIN) return;
    this.busy = line = line.then(() => this.push()).catch(() => { this.fails++; this.retry = Date.now() + 5000 * this.fails; this.ask = true; }).finally(() => { this.busy = null; });
  }

  async push() {
    if (this.over) return;
    await this.seg.wr; // đoạn nào đã cất vào máy rồi mới gửi
    const {ukey, shop, shopName, ...meta} = this.meta;
    const key = upKey(this.id), o = {key: ukey, timeout: 30000};
    if (!this.url) {
      const r = await call('init', {mimeType: this.mime, total: 0, size: 0, meta, name: fileName(meta, this.mime), origin: location.origin, deviceId: deviceId()}, o);
      if (!r.direct) { this.over = true; return; }
      if (this.over) return;
      this.url = r.session;
      localStorage.setItem(key, JSON.stringify({session: r.session, direct: true, live: 1}));
    } else if (this.ask) { // lần trước lỗi giữa chừng: hỏi lại đã nhận tới đâu
      const r = await call('status', {mimeType: this.mime, total: '*', meta, session: this.url}, o);
      if (r.done || r.expired) { this.over = true; localStorage.removeItem(key); return; }
      this.off = r.next;
    }
    this.ask = false;
    while (!this.over && !uploader.current) {
      const all = new Blob(this.seg.chunks, {type: this.mime});
      const n = Math.min(MAX, Math.floor((all.size - this.off) / STEP) * STEP);
      if (n < MIN) break;
      this.ctl = new AbortController();
      const t = setTimeout(() => this.ctl.abort(), 60000);
      try {
        const r = await fetch(this.url, {method: 'PUT', body: all.slice(this.off, this.off + n), signal: this.ctl.signal, headers: {'Content-Range': `bytes ${this.off}-${this.off + n - 1}/*`}});
        if (r.status !== 308) throw new Error('Drive ' + r.status);
      } finally { clearTimeout(t); }
      this.off += n; this.fails = 0;
    }
  }

  /** Quay xong: không gửi thêm; phần đang gửi dở được chờ tối đa 10 giây, còn lại hàng đợi tải tiếp */
  end() {
    this.over = true;
    if (!this.busy) return;
    const t = setTimeout(() => this.ctl?.abort(), 10000);
    const p = this.busy.finally(() => { clearTimeout(t); uploader.live.delete(this.id); });
    uploader.live.set(this.id, p);
  }
  /** Đơn trùng / quay quá ngắn: bỏ, Drive tự hủy phần đã gửi (chưa thành file) */
  drop() { this.over = true; this.ctl?.abort(); const f = () => localStorage.removeItem(upKey(this.id)); f(); this.busy?.finally(f); }
}
