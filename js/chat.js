// Trợ lý trả lời khách: nút nổi ở trang đăng nhập và trong app (ẩn ở trang Quay đơn để không che camera)
import {esc} from './util.js';
import {icon, toast, setBusy} from './ui.js';
import {call} from './api.js';
import {session} from './store.js';
import {cloudUrlOf, license} from './license.js';

const KEY = 'qd_chat';
const CHAO = 'Dạ em chào anh/chị! Em là trợ lý của app Quay & Quản lý đơn. Anh/chị cần em giúp gì ạ?';
let info = null, panel = null, fab = null, busy = false, moRong = false, henMo = 0;
let msgs = [];
try { msgs = JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch { msgs = []; }
const luu = () => { try { sessionStorage.setItem(KEY, JSON.stringify(msgs.slice(-40))); } catch { /* bỏ qua */ } };
const goi = (action, body) => call(action, body, {url: cloudUrlOf(), key: '', timeout: 40000});

/** Gọi 1 lần lúc mở app. Máy chủ chưa có trợ lý hoặc quản trị đã tắt thì không hiện nút. */
export async function initChat() {
  if (!cloudUrlOf() || info) return;
  try { info = await goi('chatInfo', {}); } catch { return void window.addEventListener('online', initChat, {once: true}); }
  if (!info.on) return;
  fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'chat-fab';
  fab.setAttribute('aria-label', 'Hỏi trợ lý');
  fab.innerHTML = `${icon('chat')}<span>Hỏi trợ lý</span>`;
  fab.onclick = openChat;
  document.body.appendChild(fab);
  document.body.classList.add('has-chat');
}

/** Hết lượt AI hoặc có lượt mới thì máy chủ báo, app khóa / mở ô nhập theo */
async function capNhatLuot() {
  try { const r = await goi('chatInfo', {}); 
    if (!r.on) return;
    const doi = !!info.het !== !!r.het;
    info = r;
    if (!panel || busy) return;
    if (doi) ve(); else if (r.het) khoaO(true); // không đổi thì đừng vẽ lại, khách có thể đang gõ số điện thoại
  } catch { /* mất mạng: giữ trạng thái cũ */ }
}
function luc(t) {
  const d = new Date(t), p = d.getMinutes();
  return `${d.getHours()} giờ${p ? ' ' + p : ''} ${d.toDateString() === new Date().toDateString() ? 'hôm nay' : 'ngày mai'}`;
}

const bong = m => `<div class="chat-m ${m.role === 'bot' ? 'bot' : 'me'}">${esc(m.text)}</div>`;

export function openChat() {
  if (panel || !info?.on) return;
  document.body.classList.add('chat-open');
  panel = document.createElement('div');
  panel.className = 'chat-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Trợ lý');
  panel.innerHTML = `
    <div class="chat-head"><img src="img/icon-192.png" alt=""><div class="grow"><b>Trợ lý Quay đơn</b><div class="xs">Trả lời tự động, có thể nhầm</div></div>
      <button class="chat-x" type="button" data-new aria-label="Cuộc trò chuyện mới" title="Cuộc trò chuyện mới">${icon('refresh', 's')}</button>
      <button class="chat-x" type="button" data-x aria-label="Đóng">${icon('x')}</button></div>
    <div class="chat-body" aria-live="polite"></div>
    <div class="chat-khoa" hidden></div>
    <form class="chat-foot"><textarea rows="1" maxlength="800" placeholder="Nhập câu hỏi…" aria-label="Câu hỏi" enterkeyhint="send"></textarea>
      <button class="btn pri icon" type="submit" aria-label="Gửi">${icon('send')}</button></form>`;
  document.body.appendChild(panel);
  const ta = panel.querySelector('textarea');
  panel.querySelector('[data-x]').onclick = close;
  panel.querySelector('[data-new]').onclick = () => { if (busy) return; msgs = []; luu(); ve(); };
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 110) + 'px'; });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); gui(ta.value); } });
  panel.querySelector('form').onsubmit = e => { e.preventDefault(); gui(ta.value); };
  ve();
  capNhatLuot();
  if (!info.het && matchMedia('(pointer: fine)').matches) ta.focus();
}
function close() { clearTimeout(henMo); panel?.remove(); panel = null; document.body.classList.remove('chat-open'); fab?.focus({preventScroll: true}); }
window.addEventListener('hashchange', () => { if (panel && /^#\/quay/.test(location.hash)) close(); });

function ve() {
  if (!panel) return;
  const b = panel.querySelector('.chat-body');
  const cuoi = msgs[msgs.length - 1];
  const het = !!info.het, nut = g => `<button type="button" data-g="${esc(g.id)}">${esc(g.q)}</button>`;
  b.innerHTML = bong({role: 'bot', text: CHAO}) + msgs.map(bong).join('') +
    (busy ? '<div class="chat-m bot chat-dots"><i></i><i></i><i></i></div>' : '') +
    (!busy && cuoi?.nguoi && !cuoi.xong ? mau() : '') +
    (!busy && (het || !msgs.length) ? `<div class="chat-chips">${[...info.goiY, ...(het && moRong ? info.them || [] : [])].map(nut).join('')}${het && !moRong && info.them?.length ? '<button type="button" data-them>Xem thêm câu hỏi…</button>' : ''}</div>` : '') +
    (!busy && !het && msgs.length && !cuoi?.nguoi ? '<div class="chat-chips"><button type="button" data-g="nguoi">Gặp người hỗ trợ</button></div>' : '');
  b.querySelectorAll('[data-g]').forEach(x => x.onclick = () => gui(x.textContent, x.dataset.g));
  const xt = b.querySelector('[data-them]');
  if (xt) xt.onclick = () => { const y = b.scrollTop; moRong = true; ve(); b.scrollTop = y; };
  const f = b.querySelector('.chat-lead');
  if (f) f.onsubmit = e => { e.preventDefault(); guiSo(f, cuoi); };
  panel.querySelector('.chat-foot [type=submit]').disabled = busy;
  khoaO(het);
  b.scrollTop = msgs.length ? b.scrollHeight : 0; // mới mở: thấy lời chào trước
  const hoi = het && !busy && [...b.querySelectorAll('.chat-m.me')].pop();
  if (hoi) b.scrollTop = hoi.offsetTop - b.offsetTop - 10; // danh sách câu có sẵn nằm dưới, đừng cuộn trôi mất câu trả lời
}
function khoaO(het) {
  const k = panel.querySelector('.chat-khoa'), v = license.vendor || {};
  panel.querySelector('.chat-foot').hidden = het;
  k.hidden = !het;
  clearTimeout(henMo);
  if (!het) return;
  k.innerHTML = `<div><b>Trợ lý đã hết lượt trả lời hôm nay.</b> Anh/chị chọn câu có sẵn ở trên nhé. Ô nhập câu hỏi mở lại lúc ${luc(info.moLai)}.</div>
    ${v.zalo ? `<a class="btn sm" href="https://zalo.me/${esc(v.zalo)}" target="_blank" rel="noopener">${icon('chat', 's')}Nhắn Zalo hỗ trợ</a>` : ''}`;
  henMo = setTimeout(capNhatLuot, Math.max(60e3, info.moLai - Date.now() + 5e3));
}
function mau() {
  const v = license.vendor || {}, s = session.get();
  return `<form class="chat-lead">
    <b>Để lại số, bên em gọi lại</b>
    <input class="input" name="phone" type="tel" inputmode="tel" required maxlength="16" autocomplete="tel" placeholder="Số điện thoại">
    <input class="input" name="name" maxlength="60" autocomplete="name" placeholder="Tên của anh/chị">
    <input class="input" name="shop" maxlength="80" placeholder="Tên cửa hàng (nếu có)" value="${esc(s?.key ? s.shopName || '' : '')}">
    <input class="input" name="note" maxlength="500" placeholder="Cần hỗ trợ gì?">
    <button class="btn pri block" type="submit">${icon('phone', 's')}Gửi</button>
    <div class="xs muted">Đừng ghi mật khẩu vào đây.</div>
    ${v.phone || v.zalo ? `<div class="row">${v.phone ? `<a class="btn sm" href="tel:${esc(v.phone)}">${icon('phone', 's')}Gọi ${esc(v.phone)}</a>` : ''}${v.zalo ? `<a class="btn sm" href="https://zalo.me/${esc(v.zalo)}" target="_blank" rel="noopener">Zalo</a>` : ''}</div>` : ''}</form>`;
}
const gonMsgs = () => msgs.slice(-9).map(({role, text}) => ({role, text}));

async function gui(text, id = '') {
  text = String(text || '').trim();
  if (!text || busy) return;
  const ta = panel?.querySelector('textarea');
  if (ta && !id) { ta.value = ''; ta.style.height = 'auto'; }
  msgs.push({role: 'user', text});
  busy = true; ve();
  try {
    const s = session.get();
    const r = await goi('chat', {id, messages: gonMsgs(), vai: s?.key ? s.role || 'owner' : ''});
    msgs.push({role: 'bot', text: r.reply, nguoi: r.nguoi});
    if ('het' in r) Object.assign(info, {het: r.het, moLai: r.moLai});
  } catch (e) {
    msgs.pop();
    if (ta && !id && !ta.value) ta.value = text; // giữ lại câu hỏi để gửi lại
    toast(e.network ? 'Chưa gửi được, kiểm tra mạng rồi thử lại' : e.message, 'warn', 4000);
  } finally { busy = false; luu(); ve(); }
}
async function guiSo(f, m) {
  const b = f.querySelector('[type=submit]');
  setBusy(b, true);
  try {
    await goi('chatLead', {phone: f.phone.value.trim(), name: f.name.value, shopName: f.shop.value, note: f.note.value, messages: gonMsgs()});
    m.xong = true;
    msgs.push({role: 'bot', text: 'Dạ em đã nhận được số của anh/chị. Bên em sẽ gọi lại sớm ạ. Anh/chị cần hỏi thêm gì cứ nhắn em nhé.'});
    luu(); ve();
  } catch (e) { toast(e.message, 'bad', 4000); setBusy(b, false); }
}
