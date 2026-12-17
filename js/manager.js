// Quyền quản lý cửa hàng: mật khẩu quản lý (lưu trên Apps Script của cửa hàng, bản 4 trở lên)
import {$, esc} from './util.js';
import {dialog, toast} from './ui.js';
import {call, sha256} from './api.js';
import {session} from './store.js';

export const MANAGER_SCRIPT = 4;
export const mgrHash = pw => sha256('quaydon-mgr:v1:' + pw);

let cached = null; // {key, until}
const TTL = 10 * 60e3;

export const manager = {
  /** mã Google của cửa hàng đã hỗ trợ quản lý / người đóng hàng chưa */
  get supported() { return (session.get()?.scriptVersion || 0) >= MANAGER_SCRIPT; },
  get hasPassword() { return !!session.get()?.hasManager; },
  get unlocked() { return !this.hasPassword || !!(cached && cached.until > Date.now()); },
  get key() { return cached && cached.until > Date.now() ? cached.key : ''; },
  lock() { cached = null; },
  remember(key) { cached = {key, until: Date.now() + TTL}; },

  /**
   * Hỏi mật khẩu quản lý (nếu cửa hàng đã đặt). Trả về mgrKey ('' khi chưa đặt), hoặc null nếu hủy.
   * Nhập đúng một lần thì 10 phút sau không hỏi lại trên thiết bị này.
   */
  async ask(why = 'Thao tác này chỉ người quản lý cửa hàng được làm.') {
    if (!this.hasPassword) return '';
    if (this.key) { cached.until = Date.now() + TTL; return cached.key; }
    return new Promise(resolve => {
      let done = false;
      const d = dialog({
        title: 'Mật khẩu quản lý',
        body: `<form class="form" id="mgrForm"><p class="small muted" style="margin:0">${esc(why)}</p>
          <div class="field"><input class="input" type="password" id="mgrPw" autocomplete="off" placeholder="Nhập mật khẩu quản lý" autofocus></div>
          <div class="hint">Quên mật khẩu: chủ cửa hàng mở dự án Apps Script, chọn hàm <b>resetManager</b> và bấm Chạy, rồi đặt lại.</div></form>`,
        actions: [{label: 'Hủy'}, {label: 'Mở khóa', kind: 'pri', onClick: async () => {
          const pw = $('#mgrPw', d.body).value;
          if (!pw) { toast('Nhập mật khẩu quản lý', 'bad'); return false; }
          try {
            const key = await mgrHash(pw);
            await call('managerCheck', {mgrKey: key});
            this.remember(key);
            done = true;
            resolve(key);
          } catch (ex) { toast(ex.network ? ex.message : 'Mật khẩu quản lý không đúng', 'bad'); return false; }
        }}],
        onClose: () => { if (!done) resolve(null); },
      });
      $('#mgrForm', d.body).onsubmit = e => { e.preventDefault(); d.el?.querySelector('.btn.pri')?.click(); };
    });
  },
};
