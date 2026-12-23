// Hàng đợi video chờ tải lên (IndexedDB) - không mất video khi mất mạng hoặc tắt app
let dbp;
const open = () => dbp || (dbp = new Promise((res, rej) => {
  const r = indexedDB.open('quaydon', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('queue', {keyPath: 'id'});
  r.onsuccess = () => { const db = r.result; db.onclose = () => { dbp = null; }; db.onversionchange = () => { db.close(); dbp = null; }; res(db); };
  r.onerror = () => { dbp = null; rej(r.error); };
}));
// iPhone hay cắt kết nối kho khi app bị tạm dừng (cuộc gọi, khóa máy): mở lại và làm lại một lần
const tx = async (mode, fn) => {
  try { return await tx1(mode, fn); } catch (e) {
    if (e?.name === 'QuotaExceededError') throw e;
    dbp = null;
    return tx1(mode, fn);
  }
};
const tx1 = async (mode, fn) => {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction('queue', mode);
    const req = fn(t.objectStore('queue'));
    t.oncomplete = () => res(req && req.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('Bộ nhớ máy đầy'));
  });
};
export const queue = {
  put: v => tx('readwrite', s => s.put(v)),
  del: id => tx('readwrite', s => s.delete(id)),
  get: id => tx('readonly', s => s.get(id)),
  all: () => tx('readonly', s => s.getAll()),
};
try { navigator.storage?.persist?.(); } catch { /* bỏ qua */ }
