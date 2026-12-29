// iPhone đời mới: "camera sau" là camera ghép, tự nhảy giữa ống kính góc rộng và ống kính chính khi có vật lại gần nên hình bị giật.
// Theo tài liệu Apple, máy chỉ nhảy khi mức phóng từ điểm chuyển (1x) trở lên. Đặt ngay dưới điểm đó thì máy luôn dùng ống kính góc rộng
// (nét được ở gần), khung hình gần như cũ. Máy không báo được các thông số này thì để nguyên.
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Giữ camera sau của iPhone ở một ống kính. size: kích thước đang xin. Trả về mức phóng đã đặt, 0 = không đổi gì */
export async function steady(track, size = {}) {
  try {
    if (!ios() || !track?.getCapabilities) return 0;
    const c = track.getCapabilities(), s = track.getSettings(), z = c.zoom, now = s.zoom ?? 1;
    if (!z || s.facingMode === 'user' || /front/i.test(track.label) || now < z.min * 1.5) return 0; // một ống kính, hoặc đang ở góc rộng sẵn
    // chỉ khi ống kính góc rộng nét được ở gần (iPhone Pro từ 13, mọi iPhone từ 16); đời khác không nhảy, và góc rộng của chúng mờ khi gần
    const near = c.focusDistance?.min;
    if (near != null ? (near > 1 ? near / 1000 : near) > 0.06 : !(/triple/i.test(track.label) && Math.max(screen.width, screen.height) >= 852)) return 0;
    const zoom = Math.round(now * 95) / 100;
    // máy không trả lời (đang có cuộc gọi, vừa quay lại app) thì đi tiếp, không để camera bị treo
    await Promise.race([track.applyConstraints({...size, advanced: [{zoom}]}), new Promise((_, no) => setTimeout(no, 1500))]);
    return track.getSettings().zoom < now ? zoom : 0;
  } catch { return 0; }
}
