// Quét mã bằng camera để tìm đơn
import {dialog, toast, icon} from '../ui.js';
import {decode, initScanner} from '../scanner.js';
import {rig} from '../rig.js';
import {sleep} from '../util.js';
import {play} from '../sound.js';
import {steady} from '../lens.js';

export function scanOnce() {
  return new Promise(async resolve => {
    await initScanner().catch(() => {});
    // dùng lại camera của bàn đang bật (điện thoại chỉ có 1 camera sau)
    const busy = rig.list.find(s => s.cfg.source.kind === 'device' && (s.state === 'ready' || s.state === 'recording'));
    if (busy?.state === 'recording') { toast('Đang quay đơn. Hãy kết thúc đơn trước khi quét để tìm, hoặc gõ mã.', 'warn', 4000); return resolve(null); }
    let stream = null, video, own = false, done = false, result = null;
    if (busy) { video = busy.src.video; busy.paused = true; }
    else {
      try {
        stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: 'environment'}, width: {ideal: 1280}, height: {ideal: 720}}});
      } catch (e) { toast('Không mở được camera: ' + e.message, 'bad'); return resolve(null); }
      await steady(stream.getVideoTracks()[0], {width: {ideal: 1280}, height: {ideal: 720}});
      own = true;
      video = document.createElement('video');
      video.muted = true; video.playsInline = true; video.setAttribute('playsinline', '');
      video.srcObject = stream;
      video.play().catch(() => {});
    }
    const view = document.createElement('div');
    view.innerHTML = `<div class="player" style="aspect-ratio:4/3"><div class="aim"></div></div><p class="small muted mt-s center">${icon('scan', 's')} Đưa mã vạch hoặc QR vào khung</p>`;
    const box = view.querySelector('.player');
    const shown = own ? video : busy.canvas.cloneNode();
    if (!own) { // vẽ lại khung hình của bàn vào ô xem trước
      const c = shown, cx = c.getContext('2d');
      (function loop() { if (done) return; c.width = video.videoWidth || 640; c.height = video.videoHeight || 480; try { cx.drawImage(video, 0, 0, c.width, c.height); } catch { /* bỏ qua */ } requestAnimationFrame(loop); })();
    }
    Object.assign(shown.style, {position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover'});
    box.prepend(shown);
    const d = dialog({title: 'Quét mã để tìm', body: view, size: 'mid', onClose: () => {
      done = true;
      if (own) stream.getTracks().forEach(t => t.stop());
      if (busy) busy.paused = false;
      resolve(result);
    }});
    while (!done) {
      if (video.videoWidth) {
        const codes = await decode(video, video.videoWidth, video.videoHeight);
        if (codes.length) { result = codes[0]; play('scan', {force: true}); d.close(); break; }
      }
      await sleep(200);
    }
  });
}
