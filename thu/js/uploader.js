// Tải video lên Google Drive qua Apps Script, theo từng phần 4MB, tự gửi tiếp khi mất mạng
import {play} from './sound.js';
import {call} from './api.js';
import {queue} from './db.js';
import {session, recent, deviceId, moved} from './store.js';
import {pad, safeName, sleep} from './util.js';

const CHUNK = 4 * 1024 * 1024; // bội số của 256KB (yêu cầu của Google Drive)

/** Video thuộc cửa hàng nào (đăng xuất rồi đăng nhập cửa hàng khác trên cùng máy: không tải nhầm sang) */
/** Tên file trên Drive */
const EXT = m => m.includes('jpeg') ? 'jpg' : m.includes('webm') ? 'webm' : 'mp4';
export function fileName(meta, mime) {
  const d = new Date(meta.start);
  return `${meta.type === 'giao' ? 'BanGiao_' : ''}${safeName(meta.code)}_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}_${safeName(meta.station || 'ban')}.${EXT(mime)}`;
}
export const upKey = id => 'qd_up_' + id;
export const shopTag = () => { const s = session.get() || {}; return String(s.shopId || s.url || ''); };
const mine = i => !i.meta.shop || i.meta.shop === shopTag();

const toB64 = b => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] || '');
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});

// video đã tải xong (mã trong hàng đợi): dù máy chưa kịp xóa khỏi hàng đợi cũng không bao giờ tải lại
const doneUp = {
  list() { try { return JSON.parse(localStorage.getItem('qd_up_done') || '[]'); } catch { return []; } },
  has(id) { return this.list().includes(id); },
  add(id) { try { localStorage.setItem('qd_up_done', JSON.stringify([id, ...this.list().filter(x => x !== id)].slice(0, 300))); } catch { /* bộ nhớ đầy */ } },
};
// gửi thẳng lên Drive bị chặn: tạm chuyển sang gửi qua máy chủ 1 giờ (trước đây là vĩnh viễn, chỉ vì một lần mạng chập chờn)
const directOff = () => Date.now() < +(localStorage.getItem('qd_direct_off') || 0);
localStorage.removeItem('qd_direct');

class Uploader extends EventTarget {
  constructor() {
    super();
    this.items = [];      // [{id, code, size, start, station}]
    this.current = null;  // {id, pct}
    this.error = '';
    this.running = false;
    this.wake = null;
    this.mem = new Map(); // bộ nhớ máy đầy: video giữ tạm trong app, ưu tiên tải thẳng lên
    this.fails = {};      // số lần lỗi của từng video: video lỗi xếp ra sau, không chặn video khác
    this.live = new Map(); // video đang tải dở từ lúc còn quay: chờ gửi xong đoạn cuối rồi mới tải tiếp phần còn lại
    this.hold = null;
    this.put = null;      // đang gửi một đoạn: {ctl, at}
  }
  emit() { this.dispatchEvent(new Event('change')); }
  get count() { return this.items.length; }

  async refresh() {
    let every = [];
    try { every = await queue.all(); } catch (e) { if (!this.mem.size) throw e; }
    every = [...every.filter(i => !this.mem.has(i.id)), ...this.mem.values()];
    // video quay lúc cửa hàng còn ở loại cũ: đưa sang cửa hàng mới, phiên tải dở ở kho cũ thì bỏ
    for (const i of every) {
      const to = i.meta.shop && moved.to(i.meta.shop);
      if (!to || i.id === this.current?.id) continue;
      i.meta = {...i.meta, shop: to, moved: 1};
      localStorage.removeItem(upKey(i.id));
      if (!this.mem.has(i.id)) await queue.put(i).catch(() => {});
    }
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
    if (doneUp.has(item.id)) return;
    let kept = true;
    try { await queue.put(item); } catch { this.mem.set(item.id, item); kept = false; }
    await this.refresh();
    this.kick();
    return kept;
  }
  /** Đọc lại một video đang chờ (kể cả video chỉ nằm trong app vì bộ nhớ máy đầy) */
  async get(id) { return this.mem.get(id) || queue.get(id); }
  /** Vừa có chỗ trống: cất video đang giữ tạm vào bộ nhớ máy */
  async settle() {
    for (const [id, it] of [...this.mem]) { try { await queue.put(it); this.mem.delete(id); } catch { return; } }
  }

  async remove(id) {
    this.mem.delete(id);
    await queue.del(id);
    localStorage.removeItem('qd_up_' + id);
    await this.refresh();
  }

  /** force: người dùng bấm Thử lại, hoặc vừa có mạng lại -> ngắt lần gửi đang bị treo */
  kick(force) {
    if (force && this.put && Date.now() - this.put.at > 8000) this.put.ctl.abort();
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
        const nf = i => this.fails[i.id] || 0;
        all.sort((a, b) => nf(a) - nf(b) || a.meta.start - b.meta.start);
        const it = all[0];
        if (this.hold) { await this.hold; continue; } // đang chuyển cửa hàng sang loại mới: chờ xong rồi tải sang đó
        try {
          await this.one(it);
          delete this.fails[it.id];
          this.error = '';
          done++;
        } catch (e) {
          const msg = e.message || String(e);
          if (msg !== this.error && !e.auth) play('uploadErr', /Google Drive/.test(msg) ? {say: 'Chưa kết nối Google Drive, video chưa tải lên được'} : {});
          hadErr = true;
          this.fails[it.id] = nf(it) + 1;
          this.error = msg;
          this.current = null;
          this.emit();
          if (e.auth) break; // sai mật khẩu -> dừng, chờ đăng nhập lại
          // lỗi riêng của video này: thử ngay video kế tiếp. Lỗi chung (mạng, hết hạn mức, Google Drive): chờ một lúc
          const common = e.network || e.unsure || !navigator.onLine || /mạng|hạn mức|của gói|Gói đã hết hạn|Google Drive|đang bận/.test(msg);
          if (!common && all.some(x => x !== it && nf(x) < nf(it))) { await sleep(300); continue; }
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

  /** Đơn này đã có trên máy chủ chưa? sentAt: lúc gửi lệnh ghi đơn mà không nhận được trả lời -> máy chủ có thể còn đang ghi, chờ tới 45 giây */
  async already(api, m, sentAt) {
    while (true) {
      const d = await api('list', {q: m.code, from: m.start - 1000, to: m.start + 1000, limit: 20});
      const hit = (d.items || []).find(x => x.code === m.code && x.type === m.type && Math.abs(x.start - m.start) <= 1000 && x.seconds === Math.round((m.end - m.start) / 1000));
      if (hit) return hit;
      if (Date.now() - sentAt > 45000) return null;
      await sleep(4000);
    }
  }

  async one(it) {
    if (doneUp.has(it.id)) { await this.remove(it.id); return; }
    await this.live.get(it.id);
    let {blob, meta, mime} = it;
    const name = fileName(meta, mime);
    const key = upKey(it.id);
    let prog = JSON.parse(localStorage.getItem(key) || 'null');
    const {ukey, shop, shopName, moved: mv, ...m0} = meta;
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
    const save = () => localStorage.setItem(key, JSON.stringify(prog));
    // lệnh có thể làm máy chủ ghi đơn: nhớ lại đã gửi, mất trả lời thì lần sau hỏi máy chủ trước, không gửi lại ngay (tránh ghi 2 lần)
    const commit = async (a, b, o = {}) => {
      prog.sent = Date.now(); save();
      try {
        const r = await api(a, b, {timeout: 180000, ...o});
        if (!r.done) { delete prog.sent; save(); }
        return r;
      } catch (e) {
        if (!e.network && !e.unsure) { delete prog.sent; save(); }
        throw e;
      }
    };
    const setPct = p => { this.current = {id: it.id, pct: p}; this.emit(); };
    setPct(0);
    if (prog?.session) {
      if (prog.sent) { const x = await this.already(api, meta, prog.sent); if (x) return this.finish(it, key, x); }
      let r;
      try { r = await commit('status', {...base, session: prog.session}); } catch (e) {
        if (!prog.live || e.network || e.unsure || e.auth) throw e;
        r = {expired: true}; // phiên tải lúc đang quay không dùng tiếp được: tải lại từ đầu
      }
      if (prog.live && r.next > blob.size) r = {expired: true}; // máy tắt đột ngột, đoạn cứu được ngắn hơn đoạn đã gửi
      if (r.done) return this.finish(it, key, r);
      if (r.expired) { // phiên cũ hết hạn: chắc chắn đơn chưa có trên máy chủ rồi mới tải lại từ đầu
        const x = await this.already(api, meta, 0);
        if (x) return this.finish(it, key, x);
        prog = null;
      } else offset = r.next;
    }
    if (!prog?.session) {
      // vừa đổi cửa hàng: có thể đơn đã lên máy chủ cũ và được chép sang rồi
      if (mv) { const x = await this.already(api, meta, 0); if (x) return this.finish(it, key, x); }
      const r = await api('init', {...base, name, size: blob.size, origin: location.origin, deviceId: deviceId()});
      prog = {session: r.session, direct: !!r.direct && !directOff()};
      localStorage.setItem(key, JSON.stringify(prog));
      offset = 0;
    }
    // cửa hàng do quản trị tạo: gửi thẳng video lên Google Drive (nhanh, không qua máy chủ)
    let blips = 0;
    while (prog.direct && offset < blob.size) {
      setPct(Math.round(offset / blob.size * 100));
      const part = blob.slice(offset, offset + CHUNK);
      let res;
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 120000);
      this.put = {ctl, at: Date.now()};
      try {
        res = await fetch(prog.session, {method: 'PUT', body: part, signal: ctl.signal, headers: {'Content-Range': `bytes ${offset}-${offset + part.size - 1}/${blob.size}`}});
      } catch {
        // trình duyệt chặn gửi thẳng -> chuyển sang gửi qua máy chủ, hỏi lại đã nhận tới đâu
        if (!navigator.onLine) throw new Error('Không có mạng, sẽ thử lại');
        if (ctl.signal.aborted) { /* mạng quá chậm hoặc bị treo: hỏi Google đã nhận tới đâu rồi gửi tiếp */ }
        else if (++blips > 1) { localStorage.setItem('qd_direct_off', String(Date.now() + 3600e3)); prog.direct = false; save(); }
        else await sleep(1500); // mạng chập chờn: thử lại một lần trước khi đổi cách gửi
        const st = await commit('status', {...base, session: prog.session});
        if (st.done) return this.finish(it, key, st);
        if (st.expired) throw new Error('Phiên tải lên hết hạn, sẽ tải lại');
        offset = st.next;
        continue;
      } finally { clearTimeout(timer); this.put = null; }
      if (res.status === 200 || res.status === 201) {
        const f = await res.json();
        const r = await commit('finalize', {fileId: f.id, meta, total: blob.size});
        return this.finish(it, key, r);
      }
      if (res.status === 308) { offset += part.size; blips = 0; continue; }
      if (res.status === 404 || res.status === 410) throw new Error('Phiên tải lên hết hạn, sẽ tải lại');
      const st = await commit('status', {...base, session: prog.session});
      if (st.done) return this.finish(it, key, st);
      if (st.expired) throw new Error('Phiên tải lên hết hạn, sẽ tải lại');
      offset = st.next;
      throw new Error('Google Drive báo lỗi ' + res.status + ', sẽ thử lại');
    }
    while (offset < blob.size) {
      setPct(Math.round(offset / blob.size * 100));
      const data = await toB64(blob.slice(offset, offset + CHUNK));
      const last = offset + CHUNK >= blob.size; // phần cuối: máy chủ ghi đơn luôn
      const r = await (last ? commit : api)('chunk', {...base, session: prog.session, start: offset, data}, {timeout: 300000});
      if (r.done) return this.finish(it, key, r);
      offset = r.next;
    }
    const r = await commit('status', {...base, session: prog.session});
    if (r.done) return this.finish(it, key, r);
    await sleep(1000);
    throw new Error('Tải lên chưa hoàn tất, sẽ thử lại');
  }

  async finish(it, key, r) {
    doneUp.add(it.id);
    this.mem.delete(it.id);
    await queue.del(it.id).catch(() => {});
    if (this.mem.size) await this.settle();
    localStorage.removeItem(key);
    const m = it.meta;
    if (!m.shop || m.shop === shopTag()) recent.add({id: r.id, link: r.link, code: m.code, aliases: m.aliases, start: m.start, end: m.end, type: m.type,
      station: m.station, device: m.device, staff: m.staff || '', seconds: Math.round((m.end - m.start) / 1000), mb: +(it.blob.size / 1048576).toFixed(1)});
    if (m.note) call('update', {id: r.id, note: m.note}).catch(() => {});
    this.dispatchEvent(new CustomEvent('uploaded', {detail: r}));
  }
}

export const uploader = new Uploader();
window.addEventListener('online', () => uploader.kick(true));
setInterval(() => uploader.kick(), 60000);
