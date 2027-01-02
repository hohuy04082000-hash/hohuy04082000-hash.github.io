// Âm thanh của ứng dụng: tạo bằng Web Audio (không cần tệp, chạy cả khi mất mạng) + giọng đọc tiếng Việt
import {settings} from './store.js';

let ctx = null, master = null, nextAt = 0, dirty = false, voiceOk = false, stale = false; // stale: đang dùng tạm bộ cũ, lần chạm tới thì thay bộ mới
let wait = [];  // tiếng đang chờ loa chạy lại: [{name, at}]
let job = null; // đang mở lại âm thanh: {cand, t0, seen, timer}
const VOL = {low: .35, mid: .7, high: 1};

/** Rời app / có cuộc gọi: iPhone khóa âm thanh. Lần tới sẽ mở lại */
export function soundInterrupted() { dirty = true; voiceOk = false; }

function make() {
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return null;
  let c; try { c = new C(); } catch { return null; } // máy hết chỗ cho bộ mới: dùng tiếp bộ cũ, không làm hỏng việc đang quay
  const out = c.createGain();
  out.connect(c.destination);
  c.onstatechange = () => { if (c === ctx && c.state === 'interrupted') soundInterrupted(); };
  return {c, out};
}
const wake = c => { if (c && c.state !== 'running' && c.state !== 'closed') { try { c.resume()?.catch?.(() => {}); } catch { /* bỏ qua */ } } };
const shut = c => { try { c?.close()?.catch?.(() => {}); } catch { /* bỏ qua */ } };
function ac() {
  if (ctx?.state === 'closed') ctx = null;
  if (!ctx) { const m = make(); if (!m) return null; ctx = m.c; master = m.out; nextAt = 0; }
  wake(ctx);
  return ctx;
}

/** Mở lại âm thanh. iPhone vừa quay lại app thường cấm bộ mới tự chạy, còn bộ cũ cần một lúc mới chạy lại; có khi báo "đang chạy" mà vẫn im.
    Vì vậy giữ cả hai, bộ nào chạy thật (đồng hồ có nhích) thì dùng, lúc đó mới bỏ bộ kia. fresh: thử bộ mới ngay */
function reopen(fresh) {
  if (job) { if (fresh) { job.t0 = Date.now(); job.cand ||= make(); } return step(); }
  if (!ac()) return;
  job = {fresh, cand: fresh ? make() : null, t0: Date.now(), seen: new Map(), timer: setInterval(step, 100)};
  step();
}
function step() {
  if (!job) return;
  const {cand, seen} = job, ms = Date.now() - job.t0;
  const runs = c => { const was = seen.get(c), now = c.currentTime; seen.set(c, now); return c.state === 'running' && was !== undefined && now > was; };
  wake(cand?.c); wake(ctx);
  const newOk = cand && runs(cand.c), oldOk = runs(ctx);
  if (newOk) { const old = ctx; ctx = cand.c; master = cand.out; nextAt = 0; stale = false; setTimeout(shut, 1500, old); return done(true); } // để tiếng đang kêu dở kêu hết
  if (oldOk && (!cand || ms > 1000)) { shut(cand?.c); stale = !!(cand || job.fresh); return done(true); }
  if (!cand && !job.tried && ms > 400) { job.tried = true; job.cand = make(); }
  if (ms > 15000 || document.hidden) { shut(cand?.c); dirty = true; done(false); } // chờ lần chạm / tiếng báo sau
}
function done(ok) {
  clearInterval(job.timer); job = null;
  const l = wait.splice(0);
  if (ok) [...new Set(l.filter(x => Date.now() - x.at < 5000).map(x => x.name))].forEach(n => ring(n)); // tiếng quá cũ thì thôi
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
export function play(name, {say = '', force = false} = {}) {
  const s = SOUNDS[name];
  if (!s) return;
  if (!force && !settings.get(s.cat)) return;
  dispatchEvent(new CustomEvent('qd-sound', {detail: name}));
  const c = ac();
  if (c) {
    if (dirty && !document.hidden) { dirty = false; reopen(true); }
    if (job || c.state !== 'running') { wait = [...wait.slice(-4), {name, at: Date.now()}]; if (!job && !document.hidden) reopen(); }
    else ring(name, true);
  }
  const text = say || s.say;
  if (text && settings.get('voice')) speak(text, job ? 700 : Math.max(0, nextAt - (ctx?.currentTime || 0)) * 1000);
}
function ring(name, check) {
  const c = ctx;
  try {
    master.gain.value = VOL[settings.get('soundVol')] ?? 1;
    if (nextAt - c.currentTime > 3) nextAt = 0; // máy đang tạm khóa âm thanh: không dồn âm cũ lại
    const t0 = Math.max(c.currentTime + .02, nextAt), t = c.currentTime, at = Date.now();
    let end = t0;
    for (const [s, f, d, o] of SOUNDS[name].notes) { note(t0 + s, f, d, o); end = Math.max(end, t0 + s + d); }
    nextAt = end + .04;
    // báo "đang chạy" mà đồng hồ âm thanh đứng yên: mở lại rồi phát lại
    if (check) setTimeout(() => { if (!document.hidden && c === ctx && !(c.state === 'running' && c.currentTime > t)) { wait.push({name, at}); reopen(true); } }, 400);
  } catch { /* bỏ qua */ }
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

/** Câu nhắc nhẹ, chỉ đọc chứ không kêu chuông. Đang đọc câu khác (báo trùng…) thì thôi, không chen ngang */
export function tell(name, text) {
  if (!settings.get('voice') || window.speechSynthesis?.speaking) return false;
  dispatchEvent(new CustomEvent('qd-sound', {detail: name}));
  speak(text);
  return true;
}

/** "đã quay lúc 9 giờ 5 phút" (hôm nay) / "... ngày 3 tháng 12" */
export function whenText(ms) {
  const d = new Date(ms), now = new Date();
  const t = `${d.getHours()} giờ ${d.getMinutes()} phút`;
  return d.toDateString() === now.toDateString() ? t : `${t} ngày ${d.getDate()} tháng ${d.getMonth() + 1}`;
}

// iPhone/iPad chỉ cho phát âm thanh sau khi chạm, và khóa lại khi rời app / có cuộc gọi: mỗi lần chạm mà âm đang khóa thì mở lại
function unlock(e) {
  // mới đặt ngón tay xuống thì iPhone chưa tính là chạm: chờ tới lúc nhấc lên
  if (navigator.userActivation ? !navigator.userActivation.isActive : e.type === 'pointerdown') return;
  if (dirty || (stale && !job)) { dirty = stale = false; ac(); reopen(true); }
  else if (job) step();
  else if (ctx?.state !== 'running') { ac(); reopen(); }
  if (voiceOk) return;
  voiceOk = true;
  try { if (window.speechSynthesis && hasVoice()) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } } catch { /* bỏ qua */ }
}
['pointerdown', 'touchend', 'click', 'keydown'].forEach(e => addEventListener(e, unlock, true));
const back = () => { if (!document.hidden && ctx && dirty) { dirty = false; reopen(true); } };
document.addEventListener('visibilitychange', () => { if (!document.hidden) back(); else if (ctx) soundInterrupted(); });
addEventListener('pageshow', back);
