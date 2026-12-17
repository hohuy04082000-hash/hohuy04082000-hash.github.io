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

const cv = document.createElement('canvas');
const cx = cv.getContext('2d', {willReadFrequently: true});

/** source: video / canvas / ImageBitmap. Trả về danh sách mã đọc được. */
// Đọc ở độ phân giải gốc (tối đa 1920): thu nhỏ khung hình làm vạch mã mảnh bị nhòe, nhất là camera IP góc rộng
export async function decode(source, w, h, maxSide = 1920) {
  if (!w || !h) return [];
  const k = Math.min(1, maxSide / Math.max(w, h));
  cv.width = Math.round(w * k);
  cv.height = Math.round(h * k);
  cx.drawImage(source, 0, 0, cv.width, cv.height);
  const img = cx.getImageData(0, 0, cv.width, cv.height);
  const s = settings.all();
  const formats = s.ignoreProduct ? SHIP : SHIP.concat(PRODUCT);
  try {
    const res = await window.ZXingWASM.readBarcodes(img, {formats, tryHarder: true, maxNumberOfSymbols: 4});
    const out = [];
    for (const r of res) {
      const t = (r.text || '').trim();
      if (t.length >= s.minLen && t.length <= 80 && !/\s/.test(t) && !out.includes(t)) out.push(t);
    }
    return out;
  } catch { return []; }
}
