// Luồng phụ đọc mã vạch: giải mã nặng chạy ở đây để khung hình quay và giao diện không bị khựng
/* global ZXingWASM */
importScripts('../lib/zxing-reader.js');
const ready = ZXingWASM.prepareZXingModule({
  overrides: {locateFile: (path, prefix) => path.endsWith('.wasm') ? new URL('../lib/zxing_reader.wasm', self.location.href).href : prefix + path},
  fireImmediately: true,
});
let cv = null, cx = null;
self.onmessage = async e => {
  const {id, bitmap, data, w, h, formats, minLen} = e.data;
  let out = [];
  try {
    await ready;
    let img;
    if (bitmap) {
      if (!cv) { cv = new OffscreenCanvas(w, h); cx = cv.getContext('2d', {willReadFrequently: true}); }
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      cx.drawImage(bitmap, 0, 0, w, h);
      bitmap.close();
      img = cx.getImageData(0, 0, w, h);
    } else img = new ImageData(new Uint8ClampedArray(data), w, h);
    const res = await ZXingWASM.readBarcodes(img, {formats, tryHarder: true, maxNumberOfSymbols: 4});
    for (const r of res) {
      const t = (r.text || '').trim();
      if (t.length >= minLen && t.length <= 80 && !/\s/.test(t) && !out.includes(t)) out.push(t);
    }
  } catch { out = []; }
  self.postMessage({id, codes: out});
};
self.postMessage({hello: true, offscreen: typeof OffscreenCanvas !== 'undefined'});
