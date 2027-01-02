// Nút liên hệ nhà cung cấp: có ở đầu mọi trang của mọi cửa hàng (thông tin nhập ở Quản trị → Cấu hình chung)
import {esc} from './util.js';
import {icon, dialog} from './ui.js';
import {license} from './license.js';

const tel = p => String(p).replace(/[^\d+]/g, '');
const web = u => /^https?:\/\//i.test(u) ? u : 'https://' + u;
export const hasContact = v => !!v && [v.phone, v.zalo, v.email, v.web, v.note].some(Boolean);
export function contactRows(v) {
  const row = (ic, t, val, href) => `<a class="list-item" href="${esc(href)}" ${/^http/.test(href) ? 'target="_blank" rel="noopener"' : ''} style="color:inherit;text-decoration:none"><div class="ico-box">${icon(ic)}</div>
    <div class="grow" style="min-width:0"><div class="xs faint">${t}</div><b style="overflow-wrap:anywhere">${esc(val)}</b></div>${icon('chevron')}</a>`;
  return (v.note ? `<p class="small" style="white-space:pre-line;margin:0 0 8px">${esc(v.note)}</p>` : '') + '<div class="list">' + [
    v.phone && row('call', 'Gọi điện', v.phone, 'tel:' + tel(v.phone)), v.zalo && row('chat', 'Nhắn Zalo', v.zalo, 'https://zalo.me/' + tel(v.zalo).replace(/^\+/, '')),
    v.email && row('mail', 'Email', v.email, 'mailto:' + v.email), v.web && row('external', 'Website', v.web, web(v.web))].filter(Boolean).join('') + '</div>';
}
export function contactButton(slot) {
  if (!slot) return;
  const v = license.vendor;
  if (!hasContact(v)) { slot.innerHTML = ''; return; }
  if (slot.firstChild) return;
  slot.innerHTML = `<button class="btn icon" title="Liên hệ hỗ trợ" aria-label="Liên hệ hỗ trợ">${icon('call')}</button>`;
  slot.firstChild.onclick = () => { const x = license.vendor; dialog({title: x.name ? 'Liên hệ ' + esc(x.name) : 'Liên hệ hỗ trợ', body: contactRows(x)}); };
}
