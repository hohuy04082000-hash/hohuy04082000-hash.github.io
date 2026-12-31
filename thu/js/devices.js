// Chủ cửa hàng tự xem / gỡ thiết bị cũ (đủ số thiết bị của gói thì gỡ máy không dùng nữa)
import {esc} from './util.js';
import {icon, toast, dialog, confirmBox} from './ui.js';
import {call} from './api.js';
import {session, deviceId, isOwner} from './store.js';
import {license, voHan} from './license.js';
import {fmtDateTime} from './util.js';

export const canManageDevices = () => !!session.get()?.cloud && isOwner();

export async function openDevices() {
  const d = dialog({title: 'Thiết bị đang dùng', size: 'mid', body: `<div class="muted small">Đang tải…</div>`});
  const me = deviceId();
  const draw = r => {
    const used = r.devices.filter(x => x.counted).length;
    d.body.innerHTML = `<p class="small muted">${voHan(r.max) ? 'Gói hiện tại <b>không giới hạn</b> số thiết bị' : `Gói hiện tại cho tối đa <b>${esc(r.max)}</b> thiết bị`} (đang tính <b>${used}</b>).
      Gỡ máy không còn dùng để nhường chỗ cho máy mới. Máy bị gỡ cần đăng nhập lại nếu muốn dùng tiếp.<br>
      Lưu ý: trên iPhone, mở bằng Safari và mở app đã cài lên màn hình chính được tính là 2 thiết bị.</p>
      <div class="list mt-s">${r.devices.map(x => `<div class="row" style="padding:10px 0;border-bottom:1px solid var(--line);gap:10px;flex-wrap:nowrap">
        ${icon(/iphone|ipad|android|mobile/i.test(x.platform + ' ' + x.name) ? 'phone' : 'monitor')}
        <div class="grow" style="min-width:0"><b>${esc(x.name || 'Thiết bị')}</b>${x.id === me ? ' <span class="pill ok">máy này</span>' : ''}${x.counted ? '' : ' <span class="pill">không tính</span>'}
          <div class="small muted">${esc(x.platform || '')} · dùng lần cuối ${fmtDateTime(x.last)}</div></div>
        ${x.id === me ? '' : `<button class="btn sm" data-drop="${esc(x.id)}">${icon('trash', 's')}Gỡ</button>`}
      </div>`).join('') || '<div class="muted">Chưa có thiết bị nào</div>'}</div>`;
    d.body.querySelectorAll('[data-drop]').forEach(b => b.onclick = async () => {
      if (!(await confirmBox('Gỡ thiết bị này khỏi cửa hàng? Video chưa tải lên trên máy đó vẫn được giữ trên máy đó.', {ok: 'Gỡ thiết bị', danger: true}))) return;
      b.disabled = true;
      try {
        draw(await call('deviceDrop', {id: b.dataset.drop}));
        toast('Đã gỡ thiết bị');
        await license.check();
      } catch (e) { toast(e.message, 'bad'); b.disabled = false; }
    });
  };
  try { draw(await call('devices', {})); } catch (e) { d.body.innerHTML = `<div class="alert bad">${icon('alert')}<div>${esc(e.message)}</div></div>`; }
}
