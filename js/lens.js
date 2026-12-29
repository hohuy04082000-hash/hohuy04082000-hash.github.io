// iPhone nhiều ống kính: camera ghép (Triple / Dual) tự nhảy sang ống kính khác khi đưa đồ lại gần, hình bị mờ rồi giật.
// Vì vậy chỉ dùng riêng ống kính chính, không cho máy đổi. Không tìm ra hoặc không mở được thì dùng camera mặc định như cũ.
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const KHAC = /front|trước|desk|bàn|ultra|siêu|góc|tele|triple|dual|ba ống|kép|đôi|hai ống/i; // không phải ống kính chính
/** iPhone: camera sau có sẵn của máy. App tự chọn ống kính, khách không chọn riêng từng ống kính (camera cắm ngoài, camera trước thì không tính) */
export const autoRear = label => ios() && /^back |^rear |mặt sau|camera sau|phía sau/i.test(label || '');
let bad = false; // máy này đổi không được: từ lần sau khỏi thử

async function find() {
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.deviceId && d.label);
  const en = devs.find(d => /^back camera$/i.test(d.label.trim()));
  if (en) return en;
  const con = devs.filter(d => /sau|back|rear/i.test(d.label) && !KHAC.test(d.label)); // tên theo ngôn ngữ của máy
  return con.length === 1 ? con[0] : null;
}

/** Nhận luồng camera sau vừa mở theo mặc định, trả về luồng nên dùng */
export async function mainLens(stream, video) {
  const old = stream.getVideoTracks()[0];
  if (bad || !ios() || !old) return stream;
  const d = await find().catch(() => null);
  if (!d || d.deviceId === old.getSettings?.().deviceId || d.label === old.label) return stream;
  const get = v => navigator.mediaDevices.getUserMedia({video: v});
  const join = s => new MediaStream([...stream.getAudioTracks(), ...s.getVideoTracks()]);
  const {facingMode, deviceId, ...size} = video;
  old.stop(); // iPhone chỉ cho mở một camera một lúc
  try { return join(await get({...size, deviceId: {exact: d.deviceId}})); }
  catch {
    bad = true;
    try { return join(await get(video)); }
    catch (e) { stream.getTracks().forEach(t => t.stop()); throw e; }
  }
}
