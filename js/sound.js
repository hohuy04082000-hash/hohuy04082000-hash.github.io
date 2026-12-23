// Âm thanh của ứng dụng: tạo bằng Web Audio (không cần tệp, chạy cả khi mất mạng) + giọng đọc tiếng Việt
import {settings} from './store.js';

let ctx = null, master = null, nextAt = 0, dirty = false, voiceOk = false;
let pend = []; // tiếng vừa phát, chưa chắc loa đã kêu
const VOL = {low: .35, mid: .7, high: 1};

/** Cuộc gọi đến / rời app: iPhone khóa bộ âm thanh, có máy báo "đang chạy" mà vẫn im -> bỏ bộ cũ, tạo bộ mới */
function renew() {
  const old = ctx, oldMaster = master;
  ctx = null; nextAt = 0;
  const me = ac();
  const close = c => { try { c?.close()?.catch?.(() => {}); } catch { /* bỏ qua */ } };
  if (old) setTimeout(() => {
    // máy không cho bộ mới tự chạy mà bộ cũ vẫn chạy: quay về bộ cũ
    if (ctx === me && me?.state !== 'running' && old.state === 'running') { ctx = old; master = oldMaster; nextAt = 0; close(me); } else close(old);
  }, 350);
  return me;
}
export function soundInterrupted() { dirty = true; voiceOk = false; }

function ac() {
  if (ctx?.state === 'closed') ctx = null;
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.connect(ctx.destination);
    const me = ctx;
    me.onstatechange = () => { if (me === ctx && me.state === 'interrupted') soundInterrupted(); };
  }
  if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
  return ctx;
}

/** Một nốt: sóng chính + bồi âm nhẹ cho tiếng "chuông" dễ nghe trong kho ồn */
function note(t, freq, dur, {type = 'sine', vol = .5, to = 0, bell = true} = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + .012);
  g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + .02);
  if (bell && type === 'sine') {
    const o2 = ctx.createOscillator(), g2 = ctx.createGain();
    o2.frequency.setValueAtTime(freq * 2, t);
    g2.gain.setValueAtTime(.0001, t);
    g2.gain.exponentialRampToValueAtTime(vol * .18, t + .01);
    g2.gain.exponentialRampToValueAtTime(.0001, t + dur * .6);
    o2.connect(g2); g2.connect(master);
    o2.start(t); o2.stop(t + dur);
  }
}

// [thời điểm (giây), tần số, độ dài, tùy chọn]
const SOUNDS = {
  start:    {cat: 'beep', label: 'Bắt đầu ghi đơn', notes: [[0, 880, .14], [.11, 1320, .26]]},
  end:      {cat: 'beep', label: 'Kết thúc, lưu đơn', notes: [[0, 1320, .12, {vol: .4}], [.1, 880, .24, {vol: .4}]]},
  ready:    {cat: 'beep', label: 'Camera sẵn sàng', notes: [[0, 660, .1, {vol: .3}], [.09, 990, .16, {vol: .3}]]},
  shot:     {cat: 'beep', label: 'Đã chụp ảnh bàn giao', notes: [[0, 1568, .13, {vol: .8}], [.12, 2349, .4, {vol: .8}]]},
  scan:     {cat: 'beep', label: 'Đọc được mã', notes: [[0, 1760, .09, {vol: .55, bell: false}]]},
  synced:   {cat: 'beep', label: 'Đã tải hết video lên', notes: [[0, 784, .12, {vol: .35}], [.1, 988, .12, {vol: .35}], [.2, 1175, .25, {vol: .35}]],
    say: 'Đã tải xong video'},
  dup:      {cat: 'dupSound', label: 'Cảnh báo đơn trùng', notes: [
    [0, 740, .16, {type: 'square', vol: .22}], [.2, 740, .16, {type: 'square', vol: .22}], [.4, 740, .16, {type: 'square', vol: .22}],
    [.62, 523, .45, {type: 'square', vol: .22}]]},
  ask:      {cat: 'alertSound', label: 'Hỏi quay lại đơn vừa quay', notes: [[0, 660, .14, {vol: .4}], [.2, 990, .22, {vol: .4}]]},
  timeout:  {cat: 'alertSound', label: 'Đơn tự kết thúc vì quá giờ', notes: [[0, 988, .16, {vol: .4}], [.18, 784, .16, {vol: .4}], [.36, 587, .3, {vol: .4}]],
    say: 'Đơn đã tự kết thúc vì quá thời gian'},
  error:    {cat: 'alertSound', label: 'Lỗi (camera, chưa bật camera…)', notes: [[0, 220, .22, {type: 'sawtooth', vol: .16, bell: false}], [.26, 196, .3, {type: 'sawtooth', vol: .16, bell: false}]]},
  uploadErr: {cat: 'alertSound', label: 'Tải video lên bị lỗi', notes: [[0, 523, .16, {type: 'triangle', vol: .4}], [.2, 392, .32, {type: 'triangle', vol: .4}]],
    say: 'Lỗi tải video lên'},
};
export const SOUND_LIST = Object.entries(SOUNDS).map(([k, v]) => ({key: k, label: v.label, cat: v.cat}));

/** Phát âm thanh theo tên. Các âm nối đuôi nhau, không chồng lên nhau. force: bỏ qua cài đặt tắt (nút Nghe thử). */
export function play(name, {say = '', force = false, again = false} = {}) {
  const s = SOUNDS[name];
  if (!s) return;
  if (!force && !settings.get(s.cat)) return;
  if (!again) dispatchEvent(new CustomEvent('qd-sound', {detail: name}));
  let c;
  if (dirty && !document.hidden) { dirty = false; c = renew(); } else c = ac();
  if (c && c.state !== 'closed') {
    try {
      master.gain.value = VOL[settings.get('soundVol')] ?? 1;
      if (nextAt - c.currentTime > 3) nextAt = 0; // máy đang tạm khóa âm thanh: không dồn âm cũ lại
      const t0 = Math.max(c.currentTime + .02, nextAt);
      let end = t0;
      for (const [at, f, d, o] of s.notes) { note(t0 + at, f, d, o); end = Math.max(end, t0 + at + d); }
      nextAt = end + .04;
      // kiểm tra tiếng có chạy thật không: đồng hồ âm thanh đứng yên -> tạo lại bộ âm thanh rồi phát lại một lần
      if (!again) {
        const t = c.currentTime;
        pend.push(name);
        setTimeout(() => {
          const i = pend.indexOf(name);
          if (i < 0) return; // đã được phát lại cùng tiếng trước
          if (document.hidden || (c === ctx && c.state === 'running' && c.currentTime > t)) { pend.splice(i, 1); return; }
          const list = pend.splice(0);
          if (c === ctx) renew();
          list.forEach(n => play(n, {force: true, again: true}));
        }, 400);
      }
    } catch { /* bỏ qua */ }
  }
  const text = say || s.say;
  if (text && !again && settings.get('voice')) speak(text, (Math.max(0, nextAt - (ctx?.currentTime || 0))) * 1000);
}

// ---------------------------------------------------------------- giọng đọc tiếng Việt
let viVoice;
function pickVoice() {
  const vs = window.speechSynthesis?.getVoices() || [];
  viVoice = vs.find(v => /^vi/i.test(v.lang) && v.localService) || vs.find(v => /^vi/i.test(v.lang)) || null;
  return viVoice;
}
window.speechSynthesis?.addEventListener?.('voiceschanged', pickVoice);
export const hasVoice = () => !!(viVoice || pickVoice());

export function speak(text, delayMs = 0) {
  const ss = window.speechSynthesis;
  if (!ss || !hasVoice()) return;
  setTimeout(() => {
    try {
      ss.cancel(); ss.resume?.(); // sau cuộc gọi giọng đọc có thể bị treo ở trạng thái tạm dừng
      const u = new SpeechSynthesisUtterance(text);
      u.voice = viVoice; u.lang = viVoice.lang; u.rate = 1.05;
      u.volume = Math.min(1, (VOL[settings.get('soundVol')] ?? 1) + .2);
      ss.speak(u);
    } catch { /* bỏ qua */ }
  }, delayMs);
}

/** "đã quay lúc 9 giờ 5 phút" (hôm nay) / "... ngày 3 tháng 12" */
export function whenText(ms) {
  const d = new Date(ms), now = new Date();
  const t = `${d.getHours()} giờ ${d.getMinutes()} phút`;
  return d.toDateString() === now.toDateString() ? t : `${t} ngày ${d.getDate()} tháng ${d.getMonth() + 1}`;
}

// iPhone/iPad chỉ cho phát âm thanh sau khi chạm, và khóa lại khi rời app / có cuộc gọi: mỗi lần chạm mà âm đang khóa thì mở lại
function unlock() {
  if (ctx?.state === 'running' && voiceOk && !dirty) return;
  const c = dirty ? renew() : ac();
  dirty = false;
  if (c) {
    try { const b = c.createBuffer(1, 1, 22050), src = c.createBufferSource(); src.buffer = b; src.connect(c.destination); src.start(0); } catch { /* bỏ qua */ }
  }
  try { if (!voiceOk && window.speechSynthesis && hasVoice()) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } } catch { /* bỏ qua */ }
  voiceOk = true;
}
['pointerdown', 'touchend', 'keydown'].forEach(e => addEventListener(e, unlock, true));
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (ctx) soundInterrupted(); } else if (ctx) { dirty = false; renew(); } });
