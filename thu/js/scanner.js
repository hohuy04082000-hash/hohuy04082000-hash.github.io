// Đọc mã vạch / QR từ khung hình (zxing-wasm, chạy ngay trên thiết bị)
import {settings} from './store.js';

const SHIP = ['Code128', 'Code39', 'Code93', 'Codabar', 'ITF', 'QRCode', 'DataMatrix', 'PDF417', 'Aztec'];
const PRODUCT = ['EAN13', 'EAN8', 'UPCA', 'UPCE'];

let ready = null;
export function initScanner() {
  if (ready) return ready;
  ready = new Promise((res, rej) => {
    if (!window.ZXingWASM) return rej(new Error('Không tải được bộ đọc mã'));
    window.ZXingWASM.prepareZXingModule({
      overrides: {
        locateFile: (path, prefix) => path.endsWith('.wasm') ? new URL('lib/zxing_reader.wasm', location.href).href : prefix + path,
      },
      fireImmediately: true,
    }).then(res, rej);
  });
  return ready;
}

function boxOf(p, w, h) {
  try {
    const xs = [p.topLeft.x, p.topRight.x, p.bottomLeft.x, p.bottomRight.x], ys = [p.topLeft.y, p.topRight.y, p.bottomLeft.y, p.bottomRight.y];
    return [Math.min(...xs) / w, Math.min(...ys) / h, Math.max(...xs) / w, Math.max(...ys) / h];
  } catch { return null; }
}
// mã to cỡ nào trong hình: bề dài của mã so với cạnh dài khung hình, không phụ thuộc mã nằm nghiêng hay máy cầm dọc.
// Mã QR trên tem nhỏ hơn mã vạch hơn 2 lần nên quy về cùng một thước: số càng lớn là tem càng gần
function sizeOf(r, w, h) {
  try {
    const p = r.position, d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    return Math.max(d(p.topLeft, p.topRight), d(p.topLeft, p.bottomLeft)) / Math.max(w, h) * (/QR|Matrix|Aztec/i.test(r.format) ? 2.6 : 1.2);
  } catch { return null; }
}

const cv = document.createElement('canvas');
const cx = cv.getContext('2d', {willReadFrequently: true});

// ---- luồng phụ đọc mã (không chặn khung hình quay). Lỗi thì quay về đọc trên luồng chính.
let worker = null, wOk = false, wOff = false, wSeq = 0;
const wWait = new Map();
function startWorker() {
  if (worker || typeof Worker === 'undefined' || localStorage.getItem('qd_noworker') === '1') return;
  try {
    worker = new Worker(new URL('scan-worker.js', import.meta.url));
    worker.onmessage = e => {
      const d = e.data;
      if (d.hello) { wOk = true; wOff = !!d.offscreen; return; }
      const f = wWait.get(d.id);
      if (f) { wWait.delete(d.id); const c = d.codes || []; c.boxes = d.boxes || []; c.sizes = d.sizes || []; f(c); }
    };
    worker.onerror = () => { wOk = false; worker?.terminate(); worker = null; wWait.forEach(f => f(null)); wWait.clear(); };
  } catch { worker = null; }
}
startWorker();
export const scannerMode = () => wOk ? (wOff ? 'worker+bitmap' : 'worker') : 'main';

function viaWorker(msg, transfer) {
  return new Promise(res => {
    const id = ++wSeq;
    const t = setTimeout(() => { if (wWait.delete(id)) res([]); }, 4000);
    wWait.set(id, codes => { clearTimeout(t); res(codes); });
    worker.postMessage({...msg, id}, transfer);
  });
}

/** source: video / canvas / ImageBitmap. Trả về danh sách mã đọc được; codes.boxes[i] = vị trí mã thứ i (tỉ lệ 0..1: trái, trên, phải, dưới), codes.sizes[i] = độ lớn (xem sizeOf) */
// Đọc ở độ phân giải gốc (tối đa 1920): thu nhỏ khung hình làm vạch mã mảnh bị nhòe, nhất là camera IP góc rộng
export async function decode(source, w, h, maxSide = 1920) {
  if (!w || !h) return [];
  const k = Math.min(1, maxSide / Math.max(w, h));
  cv.width = Math.round(w * k);
  cv.height = Math.round(h * k);
  cx.drawImage(source, 0, 0, cv.width, cv.height);
  const s = settings.all();
  const formats = s.ignoreProduct ? SHIP : SHIP.concat(PRODUCT);
  if (wOk && worker) {
    try {
      let codes;
      if (wOff && window.createImageBitmap) {
        const bitmap = await createImageBitmap(cv);
        codes = await viaWorker({bitmap, w: cv.width, h: cv.height, formats, minLen: s.minLen}, [bitmap]);
      } else {
        const img = cx.getImageData(0, 0, cv.width, cv.height);
        codes = await viaWorker({data: img.data.buffer, w: cv.width, h: cv.height, formats, minLen: s.minLen}, [img.data.buffer]);
      }
      if (codes) return codes;
    } catch { /* quay về luồng chính */ }
  }
  const img = cx.getImageData(0, 0, cv.width, cv.height);
  try {
    await initScanner();
    const res = await window.ZXingWASM.readBarcodes(img, {formats, tryHarder: true, maxNumberOfSymbols: 4});
    const out = [];
    out.boxes = []; out.sizes = [];
    for (const r of res) {
      const t = (r.text || '').trim();
      if (t.length >= s.minLen && t.length <= 80 && !/\s/.test(t) && !out.includes(t)) { out.push(t); out.boxes.push(boxOf(r.position, cv.width, cv.height)); out.sizes.push(sizeOf(r, cv.width, cv.height)); }
    }
    return out;
  } catch { return []; }
}
