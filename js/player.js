// Trình phát video của app: nút nhỏ một hàng sát đáy, tự ẩn sau 2 giây không thao tác, chạm vào video thì hiện lại.
// Khung xem của Google Drive nằm ở trang của Google nên app không chỉnh được nút trong đó.
// Thứ tự: phát thẳng qua máy chủ → tải cả video về rồi phát → khung xem của Google Drive (onFail).
import {$, fmtDur} from './util.js';
import {icon, toast} from './ui.js';
import {watchUrl} from './api.js';

const HIDE_MS = 2000, SPEEDS = [1, 1.5, 2, 0.5];

export function mountPlayer(box, {id, seconds, signal, fetchFile, onFail}) {
  box.classList.add('vp');
  box.innerHTML = `<video playsinline preload="metadata"></video><div class="vp-tap"></div>
    <button type="button" class="vp-big" aria-label="Phát">${icon('play')}</button>
    <div class="vp-wait" hidden></div>
    <div class="vp-bar" hidden><button type="button" data-v="play"></button><span class="vp-time"></span>
      <input class="vp-seek" type="range" min="0" max="1000" value="0" aria-label="Tua video">
      <button type="button" data-v="speed" aria-label="Tốc độ">1x</button><button type="button" data-v="mute"></button>
      <button type="button" data-v="full" aria-label="Toàn màn hình">${icon('expand')}</button></div>`;
  const v = $('video', box), big = $('.vp-big', box), wait = $('.vp-wait', box), bar = $('.vp-bar', box), seek = $('.vp-seek', box), time = $('.vp-time', box);
  const btn = k => $(`[data-v="${k}"]`, box);
  let mode = '', want = false, drag = false, rate = 1, blobUrl = '', target = null, hideT, slowT, seekT, run = 0;
  const over = () => signal.aborted || mode === 'drive';

  // ---- hiện / ẩn
  const show = () => { box.classList.remove('an'); clearTimeout(hideT); hideT = setTimeout(hide, HIDE_MS); };
  const hide = () => { clearTimeout(hideT); if (drag) return show(); box.classList.add('an'); };
  const busy = t => { wait.hidden = t == null; wait.textContent = t || ''; };
  const idle = () => { want = false; busy(null); big.hidden = false; bar.hidden = true; }; // chờ người dùng bấm phát

  // video vừa quay xong có khi không ghi sẵn độ dài: dùng số giây của đơn
  const dur = () => Number.isFinite(v.duration) && v.duration > seconds * .8 ? v.duration : Math.max(seconds, v.currentTime) || 0;
  const draw = () => {
    const d = dur(), t = drag ? seek.value / 1000 * d : target ?? v.currentTime;
    if (!drag) seek.value = d ? t / d * 1000 : 0;
    seek.style.setProperty('--p', seek.value / 10 + '%');
    time.textContent = `${fmtDur(t)} / ${fmtDur(d)}`;
  };
  const drawBtns = () => {
    btn('play').innerHTML = icon(v.paused ? 'play' : 'pause'); btn('play').setAttribute('aria-label', v.paused ? 'Phát' : 'Tạm dừng');
    btn('mute').innerHTML = icon(v.muted ? 'mute' : 'volume'); btn('mute').setAttribute('aria-label', v.muted ? 'Bật tiếng' : 'Tắt tiếng');
  };

  // ---- nguồn phát
  const play = () => { v.playbackRate = rate; v.play().catch(e => { if (!over() && e.name === 'NotAllowedError') idle(); }); }; // máy đòi bấm thêm một lần
  const watchSlow = () => { clearTimeout(slowT); slowT = setTimeout(() => { if (want && mode === 'stream' && !v.readyState) toFile(); }, 12000); };
  async function toStream() {
    const n = ++run;
    mode = 'stream';
    try {
      const url = await watchUrl(id);
      if (over() || n !== run) return;
      v.src = url + '#t=0.001'; // iPhone: có mốc giờ thì mới hiện hình đầu tiên khi chưa bấm phát
      if (want) play();
    } catch { if (!over() && n === run) toFile(); }
  }
  /** Phát thẳng không được, hoặc không tua được: tải cả video về máy rồi phát tiếp đúng chỗ */
  async function toFile(at = target ?? v.currentTime) {
    if (over() || mode === 'file') return;
    const n = ++run;
    mode = 'file'; target = at || null;
    clearTimeout(slowT); clearTimeout(seekT);
    if (!want) return; // chưa bấm phát thì chưa tải, đỡ tốn mạng
    v.pause(); busy('Đang tải…');
    try {
      const f = await fetchFile(p => { if (n === run) busy(`Đang tải ${p}%`); }, m => !!v.canPlayType(m));
      if (over() || n !== run) return;
      blobUrl = URL.createObjectURL(f);
      v.src = blobUrl;
      play();
    } catch { if (!over() && n === run) fail(); }
  }
  function fail() {
    if (navigator.onLine === false) { mode = ''; idle(); toast('Đang mất mạng, có mạng rồi bấm xem lại', 'bad'); return; }
    clean(); mode = 'drive';
    box.classList.remove('vp', 'an');
    onFail();
  }
  function clean() {
    run++;
    [hideT, slowT, seekT].forEach(clearTimeout);
    v.pause(); v.removeAttribute('src'); v.load();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = '';
  }
  signal.addEventListener('abort', clean, {once: true});

  function start() {
    want = true;
    big.hidden = true; bar.hidden = false; busy('');
    show(); draw(); drawBtns();
    if (mode === 'stream' && v.src) { play(); watchSlow(); return; }
    if (mode === 'file' && blobUrl) return play();
    v.load(); // gọi ngay trong lúc bấm: iPhone mới cho phát có tiếng khi video tới sau
    if (mode === 'file') { mode = ''; toFile(); } else { if (!mode) toStream(); watchSlow(); }
  }
  function seekTo(t) {
    target = t;
    clearTimeout(seekT);
    const s = v.seekable, end = s.length ? s.end(s.length - 1) : 0;
    if (mode === 'stream') {
      if (end < t - 1) return toFile(t);
      seekT = setTimeout(() => { if (v.seeking) toFile(t); }, 10000);
    }
    if (v.readyState) v.currentTime = t;
  }

  // ---- sự kiện của video
  v.addEventListener('error', () => { if (over() || !v.getAttribute('src')) return; if (mode === 'stream') toFile(); else if (blobUrl && v.src === blobUrl) fail(); });
  v.addEventListener('loadedmetadata', () => { if (want && target) v.currentTime = target; draw(); });
  v.addEventListener('seeked', () => {
    clearTimeout(seekT);
    if (target != null && mode === 'stream' && want && Math.abs(v.currentTime - target) > 3) return toFile(target);
    target = null; draw(); if (mode === 'stream' || blobUrl) busy(null);
  });
  v.addEventListener('waiting', () => { if (want) busy(''); });
  v.addEventListener('playing', () => { busy(null); drawBtns(); show(); });
  v.addEventListener('pause', () => { drawBtns(); if (want) show(); });
  v.addEventListener('timeupdate', draw);
  v.addEventListener('volumechange', drawBtns);
  v.addEventListener('ended', idle);

  // ---- thao tác
  big.onclick = start;
  const toggle = () => { if (mode === 'file' && !blobUrl) return; if (v.paused) play(); else v.pause(); }; // đang tải cả video thì chờ
  let mouse = false;
  $('.vp-tap', box).addEventListener('pointerdown', e => { mouse = e.pointerType === 'mouse'; });
  // chạm: hiện / ẩn nút. Chuột: rê là hiện nên bấm vào video là dừng / phát
  $('.vp-tap', box).onclick = () => { if (!want) start(); else if (mouse) { toggle(); show(); } else if (box.classList.contains('an')) show(); else hide(); };
  box.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') show(); });
  bar.addEventListener('pointerdown', show);
  bar.addEventListener('focusin', show);
  bar.addEventListener('keydown', show);
  btn('play').onclick = () => { toggle(); show(); };
  btn('mute').onclick = () => { v.muted = !v.muted; show(); };
  btn('speed').onclick = () => { rate = SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length]; v.playbackRate = rate; btn('speed').textContent = rate + 'x'; show(); };
  btn('full').onclick = () => {
    show();
    if (document.fullscreenElement) document.exitFullscreen();
    else if (box.requestFullscreen) box.requestFullscreen().catch(() => {});
    else v.webkitEnterFullscreen?.(); // iPhone chỉ cho phóng to bằng trình phát của máy
  };
  seek.addEventListener('input', () => { drag = true; draw(); show(); });
  seek.addEventListener('pointercancel', () => { drag = false; draw(); });
  seek.addEventListener('change', () => { drag = false; seekTo(seek.value / 1000 * dur()); draw(); show(); });
  toStream();
}
