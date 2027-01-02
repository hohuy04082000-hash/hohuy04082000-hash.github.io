// Gọi phần lưu trữ (Google Apps Script của cửa hàng)
import {session} from './store.js';

export class ApiError extends Error {
  constructor(msg, {auth = false, network = false} = {}) { super(msg); this.auth = auth; this.network = network; }
}

export const isScriptUrl = u => /^https:\/\/script\.google(usercontent)?\.com\/.+/.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(u);

/** Rút link Apps Script từ: link /exec, hoặc link mời của ứng dụng (?s=...) */
export function normalizeUrl(v) {
  v = String(v || '').trim();
  try {
    const u = new URL(v);
    const s = u.searchParams.get('s');
    if (s && isScriptUrl(s)) return s;
  } catch { /* không phải URL */ }
  return v;
}

export async function call(action, body = {}, {timeout = 60000, url, key} = {}) {
  const s = session.get() || {};
  url = url || s.url;
  key = key ?? s.key;
  if (!url) throw new ApiError('Chưa kết nối cửa hàng', {auth: true});
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  let text;
  try {
    const r = await fetch(url, {
      method: 'POST', redirect: 'follow', signal: ctl.signal, cache: 'no-store',
      headers: {'Content-Type': 'text/plain;charset=utf-8'}, // tránh preflight CORS
      body: JSON.stringify({action, key, ...(s.hosted && s.url === url ? {shop: s.shopId} : {}), ...body}),
    });
    text = await r.text();
  } catch (e) {
    if (e.name === 'AbortError') throw new ApiError('Mạng chậm, quá thời gian chờ', {network: true});
    throw new ApiError(!navigator.onLine ? 'Không có mạng' : s.hosted ? 'Không kết nối được máy chủ. Video vẫn an toàn trong máy và sẽ tự tải lên lại.' : 'Không kết nối được tới Google. Kiểm tra lại link hoặc mạng.', {network: true});
  } finally { clearTimeout(t); }
  let d;
  try { d = JSON.parse(text); } catch {
    const e = new ApiError(s.hosted ? 'Máy chủ đang bận. Video vẫn an toàn trong máy và sẽ tự tải lên lại.' : 'Link không đúng, hoặc chưa triển khai với quyền truy cập "Bất kỳ ai"');
    e.unsure = true; // Google trả trang lỗi (quá tải): có thể máy chủ đã ghi xong
    throw e;
  }
  if (!d.ok) throw new ApiError(d.error || 'Lỗi máy chủ', {auth: !!d.auth});
  return d;
}

/** Tải tệp ảnh / video của đơn qua máy chủ (chỉ cửa hàng loại mới). Trả về Response, lỗi thì ném ApiError */
export async function callFile(id, signal) {
  const s = session.get() || {};
  const r = await fetch(s.url, {method: 'POST', cache: 'no-store', signal, headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify({action: 'file', key: s.key, shop: s.shopId, id})});
  if (!r.ok || !/^(video|image)\//.test(r.headers.get('content-type') || '')) throw new ApiError((await r.json().catch(() => ({}))).error || 'Chưa tải được');
  return r;
}

/** Link xem video của đơn (chỉ cửa hàng loại mới): dùng được 3 giờ, chỉ mở đúng video đó */
export async function watchUrl(id) {
  const {ticket} = await call('watch', {id}, {timeout: 12000});
  return new URL('xem/' + ticket, session.get().url).href;
}

export async function sha256(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export const passKey = pw => sha256('quaydon:v1:' + pw);
