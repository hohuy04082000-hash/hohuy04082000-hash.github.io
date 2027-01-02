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
    const err = e => t.error || e?.target?.error || new Error('Bộ nhớ máy đầy');
    t.onerror = e => rej(err(e));
    t.onabort = e => rej(err(e));
  });
};
export const queue = {
  put: v => tx('readwrite', s => s.put(v)),
  del: id => tx('readwrite', s => s.delete(id)),
  get: id => tx('readonly', s => s.get(id)),
  all: () => tx('readonly', s => s.getAll()),
};

// ---------------------------------------------------------------- video đang quay dở: ghi dần từng đoạn 2 giây
// App bị tắt hẳn / máy hết pin khi đang quay: lần mở sau ghép lại các đoạn này thành video (mất nhiều nhất vài giây cuối)
let pdb;
const openParts = () => pdb || (pdb = new Promise((res, rej) => {
  const r = indexedDB.open('quaydon-rec', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('parts', {keyPath: ['seg', 'i']});
  r.onsuccess = () => { const db = r.result; db.onclose = () => { pdb = null; }; db.onversionchange = () => { db.close(); pdb = null; }; res(db); };
  r.onerror = () => { pdb = null; rej(r.error); };
}));
const ptx = async (mode, fn) => {
  const db = await openParts();
  return new Promise((res, rej) => {
    let t;
    try { t = db.transaction('parts', mode); } catch (e) { pdb = null; throw e; }
    const req = fn(t.objectStore('parts'));
    t.oncomplete = () => res(req && req.result);
    t.onerror = t.onabort = e => rej(t.error || e?.target?.error || new Error('Bộ nhớ máy đầy'));
  });
};
const segRange = seg => IDBKeyRange.bound([seg, 0], [seg, 1e9]);
export const parts = {
  put: v => ptx('readwrite', s => s.put(v)),
  del: seg => ptx('readwrite', s => s.delete(segRange(seg))),
  get: seg => ptx('readonly', s => s.getAll(segRange(seg))),
  keys: async () => [...new Set((await ptx('readonly', s => s.getAllKeys())).map(k => k[0]))],
};
try { navigator.storage?.persist?.(); } catch { /* bỏ qua */ }
