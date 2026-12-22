// Tải video lên Google Drive qua Apps Script, theo từng phần 4MB, tự gửi tiếp khi mất mạng
import {play} from './sound.js';
import {call} from './api.js';
import {queue} from './db.js';
import {session, recent, deviceId} from './store.js';
import {pad, safeName, sleep} from './util.js';

const CHUNK = 4 * 1024 * 1024; // bội số của 256KB (yêu cầu của Google Drive)

/** Video thuộc cửa hàng nào (đăng xuất rồi đăng nhập cửa hàng khác trên cùng máy: không tải nhầm sang) */
export const shopTag = () => { const s = session.get() || {}; return String(s.shopId || s.url || ''); };
const mine = i => !i.meta.shop || i.meta.shop === shopTag();

const toB64 = b => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] || '');
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});

class Uploader extends EventTarget {
  constructor() {
    super();
    this.items = [];      // [{id, code, size, start, station}]
    this.current = null;  // {id, pct}
    this.error = '';
    this.running = false;
    this.wake = null;
  }
  emit() { this.dispatchEvent(new Event('change')); }
  get count() { return this.items.length; }

  async refresh() {
    const every = await queue.all();
    const all = every.filter(mine);
    const other = every.filter(i => !mine(i));
    this.foreign = other.length;
    this.foreignNames = [...new Set(other.map(i => i.meta.shopName || 'khác'))];
    this.items = all.map(i => ({id: i.id, code: i.meta.code, size: i.blob.size, start: i.meta.start, station: i.meta.station, type: i.meta.type}))
      .sort((a, b) => a.start - b.start);
    this.emit();
    return all;
  }

  async add(item) {
    await queue.put(item);
    await this.refresh();
    this.kick();
  }

  async remove(id) {
    await queue.del(id);
    localStorage.removeItem('qd_up_' + id);
    await this.refresh();
  }

  kick() {
    if (this.running) { this.wake?.(); return; }
    this.run();
  }

  async run() {
    this.running = true;
    // mở app ở nhiều tab / cửa sổ: chỉ một nơi tải lên, tránh tải trùng một video hai lần
    if (navigator.locks?.request) {
      let got = false;
      try {
        await navigator.locks.request('qd-upload', {ifAvailable: true}, async lock => { if (lock) { got = true; await this.loop(); } });
      } finally {
        if (!got) {
          this.running = false;
          await this.refresh().catch(() => {});
          setTimeout(() => this.kick(), 15000);
        }
      }
      return;
    }
    await this.loop();
  }

  async loop() {
    this.running = true;
    let done = 0, hadErr = false;
    try {
      while (true) {
        const all = await this.refresh();
        if (!all.length && (hadErr || done >= 3)) play('synced'); // tải xong một loạt video hoặc hết lỗi
        if (!all.length || !session.get()?.key) break;
        all.sort((a, b) => a.meta.start - b.meta.start);
        try {
          await this.one(all[0]);
          this.error = '';
          done++;
        } catch (e) {
          const msg = e.message || String(e);
          if (msg !== this.error && !e.auth) play('uploadErr', /Google Drive/.test(msg) ? {say: 'Chưa kết nối Google Drive, video chưa tải lên được'} : {});
          hadErr = true;
          this.error = msg;
          this.current = null;
          this.emit();
          if (e.auth) break; // sai mật khẩu -> dừng, chờ đăng nhập lại
          await new Promise(r => { this.wake = r; setTimeout(r, /hạn mức|của gói .* trong tháng này|Gói đã hết hạn/.test(this.error) ? 600000 : /chưa kết nối Google Drive|Mất kết nối Google Drive/.test(this.error) ? 120000 : 20000); });
          this.wake = null;
        }
      }
    } finally {
      this.current = null;
      this.running = false;
      this.emit();
    }
  }

  async one(it) {
    let {blob, meta, mime} = it;
    const ext = mime.includes('jpeg') ? 'jpg' : mime.includes('webm') ? 'webm' : 'mp4';
    const d = new Date(meta.start);
    const name = `${meta.type === 'giao' ? 'BanGiao_' : ''}${safeName(meta.code)}_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}_${safeName(meta.station || 'ban')}.${ext}`;
    const key = 'qd_up_' + it.id;
    let prog = JSON.parse(localStorage.getItem(key) || 'null');
    const {ukey, shop, shopName, ...m0} = meta;
    meta = m0;
    const base = {mimeType: mime, total: blob.size, meta};
    // tải bằng tài khoản của người đã quay (ghi đúng tên nhân viên); tài khoản đó đổi mật khẩu thì dùng tài khoản đang đăng nhập
    let who = ukey && ukey !== session.get()?.key ? ukey : undefined;
    const api = async (a, b, o = {}) => {
      try { return await call(a, b, {...o, key: who}); } catch (e) {
        if (e.auth && who) { who = undefined; return call(a, b, o); }
        throw e;
      }
    };
    let offset = 0;
    const setPct = p => { this.current = {id: it.id, pct: p}; this.emit(); };
    setPct(0);
    if (prog?.session) {
      const r = await api('status', {...base, session: prog.session});
      if (r.done) return this.finish(it, key, r);
      if (r.expired) prog = null; else offset = r.next;
    }
    if (!prog?.session) {
      const r = await api('init', {...base, name, size: blob.size, origin: location.origin, deviceId: deviceId()});
      prog = {session: r.session, direct: !!r.direct && localStorage.getItem('qd_direct') !== '0'};
      localStorage.setItem(key, JSON.stringify(prog));
      offset = 0;
    }
    // cửa hàng do quản trị tạo: gửi thẳng video lên Google Drive (nhanh, không qua máy chủ)
    while (prog.direct && offset < blob.size) {
      setPct(Math.round(offset / blob.size * 100));
      const part = blob.slice(offset, offset + CHUNK);
      let res;
      try {
        res = await fetch(prog.session, {method: 'PUT', body: part, headers: {'Content-Range': `bytes ${offset}-${offset + part.size - 1}/${blob.size}`}});
      } catch {
        // trình duyệt chặn gửi thẳng -> chuyển sang gửi qua máy chủ, hỏi lại đã nhận tới đâu
        if (!navigator.onLine) throw new Error('Không có mạng, sẽ thử lại');
        localStorage.setItem('qd_direct', '0');
        prog.direct = false;
        localStorage.setItem(key, JSON.stringify(prog));
        const st = await api('status', {...base, session: prog.session});
        if (st.done) return this.finish(it, key, st);
        if (st.expired) { localStorage.removeItem(key); throw new Error('Phiên tải lên hết hạn, sẽ tải lại'); }
        offset = st.next;
        break;
      }
      if (res.status === 200 || res.status === 201) {
        const f = await res.json();
        const r = await api('finalize', {fileId: f.id, meta, total: blob.size});
        return this.finish(it, key, r);
      }
      if (res.status === 308) { offset += part.size; continue; }
      if (res.status === 404 || res.status === 410) { localStorage.removeItem(key); throw new Error('Phiên tải lên hết hạn, sẽ tải lại'); }
      const st = await api('status', {...base, session: prog.session});
      if (st.done) return this.finish(it, key, st);
      if (st.expired) { localStorage.removeItem(key); throw new Error('Phiên tải lên hết hạn, sẽ tải lại'); }
      offset = st.next;
      throw new Error('Google Drive báo lỗi ' + res.status + ', sẽ thử lại');
    }
    while (offset < blob.size) {
      setPct(Math.round(offset / blob.size * 100));
      const data = await toB64(blob.slice(offset, offset + CHUNK));
      const r = await api('chunk', {...base, session: prog.session, start: offset, data}, {timeout: 300000});
      if (r.done) return this.finish(it, key, r);
      offset = r.next;
    }
    const r = await api('status', {...base, session: prog.session});
    if (r.done) return this.finish(it, key, r);
    await sleep(1000);
    throw new Error('Tải lên chưa hoàn tất, sẽ thử lại');
  }

  async finish(it, key, r) {
    await queue.del(it.id);
    localStorage.removeItem(key);
    const m = it.meta;
    recent.add({id: r.id, link: r.link, code: m.code, aliases: m.aliases, start: m.start, end: m.end, type: m.type,
      station: m.station, device: m.device, staff: m.staff || '', seconds: Math.round((m.end - m.start) / 1000), mb: +(it.blob.size / 1048576).toFixed(1)});
    if (m.note) call('update', {id: r.id, note: m.note}).catch(() => {});
    this.dispatchEvent(new CustomEvent('uploaded', {detail: r}));
  }
}

export const uploader = new Uploader();
window.addEventListener('online', () => uploader.kick());
setInterval(() => uploader.kick(), 60000);
