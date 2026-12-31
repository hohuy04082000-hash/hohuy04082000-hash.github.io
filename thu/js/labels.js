// Nhãn cờ (không giới hạn, quản lý tự đặt) và đánh dấu đơn hàng
import {settings, session, hasFeature, canManage} from './store.js';
import {esc} from './util.js';
import {icon} from './ui.js';

export const LEGACY_FLAG = 'Khiếu nại';
const DEFAULT_LABELS = [
  {name: 'Khiếu nại', color: '#dc2626'},
  {name: 'Thiếu hàng', color: '#ea580c'},
  {name: 'Hàng lỗi', color: '#9333ea'},
  {name: 'Đổi trả', color: '#0891b2'},
];
const PALETTE = ['#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#2563eb', '#7c3aed', '#db2777', '#475569'];
export const MARKS = [
  {id: 'yellow', name: 'Vàng', color: '#f59e0b'},
  {id: 'red', name: 'Đỏ', color: '#ef4444'},
  {id: 'green', name: 'Xanh lá', color: '#22c55e'},
  {id: 'blue', name: 'Xanh dương', color: '#3b82f6'},
  {id: 'purple', name: 'Tím', color: '#a855f7'},
];
export const markOf = id => MARKS.find(m => m.id === id) || (id ? {id, name: id, color: /^#[0-9a-f]{3,8}$/i.test(id) ? id : '#f59e0b'} : null);

/** Máy chủ cửa hàng hỗ trợ nhiều cờ / đánh dấu chưa (máy chủ cũ: chỉ 1 cờ khiếu nại) */
export const multiFlags = () => hasFeature('flags');
export const marksOn = () => hasFeature('mark');

export function colorFor(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
/** Danh sách nhãn cờ của cửa hàng (dùng chung mọi tài khoản) */
export function flagLabels() {
  const l = settings.get('flagLabels');
  return Array.isArray(l) && l.length ? l.filter(x => x && x.name) : DEFAULT_LABELS;
}
export function saveFlagLabels(l) { settings.set('flagLabels', l); }
export function labelColor(name) { return flagLabels().find(l => l.name === name)?.color || colorFor(name); }
/** Thêm nhãn mới vào danh sách của cửa hàng (chỉ quản lý) */
export function addFlagLabel(name) {
  name = String(name || '').replace(/[|\s]+/g, ' ').trim().slice(0, 40);
  if (!name || !canManage()) return name;
  const l = flagLabels();
  if (!l.some(x => x.name === name)) saveFlagLabels([...l, {name, color: colorFor(name)}]);
  return name;
}

/** Cờ của một đơn (máy chủ cũ trả về flag true/false) */
export const flagsOf = it => Array.isArray(it?.flags) ? it.flags : it?.flag ? [LEGACY_FLAG] : [];

export const flagChip = name => `<span class="flag-chip" style="--c:${labelColor(name)}">${icon('flag', 's')}${esc(name)}</span>`;
export const flagChips = it => { const f = flagsOf(it); return f.length ? `<div class="flags">${f.map(flagChip).join('')}</div>` : ''; };
export function markBtn(it, attrs = '') {
  if (!marksOn()) return '';
  const m = markOf(it.mark);
  if (!canManage()) return m ? `<span class="mark-btn on" style="--m:${m.color}" title="Đã đánh dấu">${icon('star')}</span>` : '';
  return `<button type="button" class="mark-btn ${m ? 'on' : ''}" ${attrs} style="${m ? `--m:${m.color}` : ''}" title="${m ? 'Bỏ đánh dấu' : 'Đánh dấu đơn'}">${icon('star')}</button>`;
}
export const shopRole = () => session.get()?.role || 'owner';
