// Quản lý các camera quay đang chạy trên thiết bị này (giữ chạy khi chuyển trang)
import {uploader} from './uploader.js';
import {keepAwake} from './awake.js';
import {Station} from './station.js';
import {stations as loadStations, settings, stationOn, canRecord} from './store.js';
import {initScanner} from './scanner.js';
import {makeTicker} from './util.js';
import {play} from './sound.js';
import {toast} from './ui.js';
import {license} from './license.js';
import {notShip} from './carrier.js';
import {events as goneEvents} from './gone.js';

const onQuay = () => /^#\/quay|^#?\/?$/.test(location.hash.split('?')[0]);

class Rig extends EventTarget {
  constructor() {
    super();
    this.list = [];       // Station[]
    this.activeId = null;
    this.ticker = null;
    this.scanning = false;
    this.scanIdx = 0;
    this.reload();
    this.listenKeyboard();
  }
  emit() { this.dispatchEvent(new Event('change')); }

  reload() {
    const cfgs = (canRecord() ? loadStations() : []).filter(stationOn)
      .filter(c => license.feature('ipCamera') || c.source?.kind !== 'ip')
      .slice(0, Math.max(1, +license.feature('maxStations') || 1));
    const keep = [];
    for (const cfg of cfgs) {
      let st = this.list.find(s => s.cfg.id === cfg.id);
      if (st && JSON.stringify(st.cfg.source) !== JSON.stringify(cfg.source)) { st.stop(); st = null; }
      if (st) st.cfg = cfg;
      else {
        st = new Station(cfg);
        ['state', 'open', 'close', 'seen', 'offer', 'dup'].forEach(ev => st.addEventListener(ev, () => this.emit()));
        // trang Quay đã có bảng đỏ, chỉ báo thêm khi đang ở trang khác
        st.addEventListener('dup', e => /^#\/quay|^#?$/.test(location.hash.split('?')[0]) || toast(`ĐƠN TRÙNG: ${e.detail.code} đã ${e.detail.kind === 'giao' ? 'chụp bàn giao' : 'quay'} trước đó. Chưa ${e.detail.kind === 'giao' ? 'chụp' : 'quay'} lại.`, 'warn', 5000));
        st.addEventListener('warn', e => toast(e.detail, 'warn', 5000));
      }
      keep.push(st);
    }
    this.list.filter(s => !keep.includes(s)).forEach(s => s.stop());
    this.list = keep;
    if (!this.list.find(s => s.cfg.id === this.activeId)) this.activeId = this.list[0]?.cfg.id || null;
    this.emit();
  }

  get active() { return this.list.find(s => s.cfg.id === this.activeId) || this.list[0]; }
  setActive(id) { this.activeId = id; this.emit(); }
  get running() { return this.list.some(s => s.state === 'ready' || s.state === 'recording'); }
  get recordingCount() { return this.list.filter(s => s.state === 'recording').length; }

  allowed() {
    if (!canRecord()) { toast('Tài khoản quản lý cửa hàng không quay đơn. Hãy quay bằng tài khoản chi nhánh hoặc nhân viên.', 'warn', 5000); return false; }
    if (license.canRecord) return true;
    toast(license.state === 'expired' ? 'Đã hết hạn sử dụng — không quay được đơn mới. Liên hệ nhà cung cấp để gia hạn.' : 'Chưa được phép quay trên thiết bị này.', 'bad', 5000);
    return false;
  }
  async startAll() {
    if (!this.allowed()) return;
    keepAwake(); // gọi ngay trong lần chạm (iPhone chỉ cho phát video lúc chạm)
    await initScanner().catch(e => toast(e.message, 'bad'));
    // mở lần lượt để trình duyệt hỏi quyền camera một lần
    for (const s of this.list) await s.start();
    this.ensureLoop();
  }
  async startOne(st) {
    if (!this.allowed()) return;
    keepAwake();
    await initScanner().catch(() => {});
    await st.start();
    this.ensureLoop();
  }
  async stopAll() {
    await Promise.all(this.list.map(s => s.stop()));
    this.ticker?.stop(); this.ticker = null;
    this.emit();
  }

  /** Mở khóa máy / quay lại app: hình camera chạy tiếp; camera đã bị máy tắt thì mở lại, đơn đang quay vẫn tiếp tục */
  async resume() {
    for (const s of this.list) {
      if (s.state !== 'ready' && s.state !== 'recording') continue;
      if (s.src?.lost) await s.reopen(); else s.src?.video?.play?.().catch(() => {});
    }
  }

  ensureLoop() {
    const fps = settings.get('fps');
    if (this.ticker) { this.ticker.set(Math.round(1000 / fps)); return; }
    this.ticker = makeTicker(Math.round(1000 / fps), () => this.onTick());
  }
  onTick() {
    const now = Date.now();
    for (const s of this.list) s.tick(now);
    if (now - (this.healAt || 0) > 2000) { this.healAt = now; this.list.forEach(s => s.heal(now)); }
    // chỉ đọc mã khi đang mở trang Quay; ở trang khác camera vẫn ghi tiếp đơn đang quay
    const on = onQuay();
    for (const s of this.list) s.away = !on;
    if (!on) { this.away ||= now; return; }
    if (this.away) { const ms = now - this.away; this.away = 0; this.list.forEach(s => s.back(ms)); }
    if (!this.scanning && now - (this.lastScan || 0) > 250) {
      const run = this.list.filter(s => s.state === 'ready' || s.state === 'recording');
      if (run.length) {
        this.scanning = true; this.lastScan = now;
        const st = run[this.scanIdx++ % run.length];
        st.scan(now).finally(() => { this.scanning = false; });
      }
    }
  }

  // máy quét mã cầm tay (USB / Bluetooth) hoạt động như bàn phím: gõ rất nhanh rồi Enter
  listenKeyboard() {
    let buf = '', last = 0, fast = 0, cut = 0;
    document.addEventListener('keydown', e => {
      if (!settings.get('keyboardScanner')) return;
      let t = e.target;
      if (t?.matches?.('select[data-type]') && e.key.length === 1) { t.blur(); e.preventDefault(); t = null; } // vừa chọn loại đơn xong quét ngay
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (typing) return;
      // giờ bấm phím thật, không phải giờ xử lý: máy khựng giữa lúc máy quét đang bắn thì mã không bị cụt đầu
      const now = e.timeStamp || performance.now();
      if (now - last > 120) { cut = buf.length > 2 && now - last < 800 ? 1 : 0; buf = ''; fast = 0; }
      last = now;
      if (e.key === 'Enter') {
        const code = buf.trim();
        buf = '';
        if (code.length >= settings.get('minLen') && fast >= code.length - 2) {
          e.preventDefault();
          if (cut) { play('error', {say: 'Mã bị ngắt, quét lại'}); toast('Mã quét bị ngắt giữa chừng, hãy quét lại', 'warn', 4000); }
          else this.onKeyboardCode(code);
        }
        return;
      }
      if (e.key.length === 1) { buf += e.key; fast++; }
    }, true);
  }
  async onKeyboardCode(code) {
    if (!location.hash.startsWith('#/quay') || !canRecord()) {
      this.dispatchEvent(new CustomEvent('search-code', {detail: code}));
      return;
    }
    const st = this.active;
    if (!st || (st.state !== 'ready' && st.state !== 'recording')) {
      play('error', {say: 'Hãy bật camera trước khi quét'}); toast('Hãy bật camera trước khi quét', 'warn');
      return;
    }
    if (notShip(code)) { play('error', {say: 'Không phải mã vận đơn'}); toast('Mã này không phải mã vận đơn. Hãy quét mã trên phiếu giao.', 'warn', 4000); return; }
    try { await st.manual(code); } catch (e) { toast(e.message, 'bad'); }
  }
}

export const rig = new Rig();

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && rig.running) rig.resume();
});
goneEvents.addEventListener('gone', e => rig.list.forEach(s => s.forget(e.detail)));
window.addEventListener('beforeunload', e => {
  if (rig.recordingCount || uploader.mem.size) { e.preventDefault(); e.returnValue = ''; }
});
