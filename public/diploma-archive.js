import { diplomaPages, makeDiplomaPdf } from './diploma-pdf.js?v=1';

const folderName = 'REZULTATE';
const permission = { mode: 'readwrite' };
const archiveLock = 'victorycup-diplomas';
export const archiveEvent = 'victorycup-diplomas-changed';
let database;
let queue = Promise.resolve();

function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('victorycup-diplomas', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('files', { keyPath: 'categoryId' });
      request.result.createObjectStore('settings');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    database = undefined;
    throw error;
  });
  return database;
}

async function access(store, action, mode = 'readonly') {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = action(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

function serialized(action) {
  if (navigator.locks) return navigator.locks.request(archiveLock, action);
  const job = queue.then(action);
  queue = job.catch(() => {});
  return job;
}

function notifyArchive() {
  window.dispatchEvent(new Event(archiveEvent));
  try { localStorage.setItem(archiveEvent, crypto.randomUUID()); } catch { /* IndexedDB păstrează documentele. */ }
}

async function folderWithAccess() {
  const handle = await access('settings', store => store.get('folder'));
  return handle && await handle.queryPermission(permission) === 'granted' ? handle : null;
}

function resultsDirectory(handle) {
  return handle.name.toUpperCase() === folderName ? handle
    : handle.getDirectoryHandle(folderName, { create: true });
}

async function writeDiploma(record, directory) {
  const file = await directory.getFileHandle(record.filename, { create: true });
  const stream = await file.createWritable();
  try {
    await stream.write(record.blob);
    await stream.close();
  } catch (error) {
    try { await stream.abort(); } catch { /* Fluxul poate fi deja închis. */ }
    throw error;
  }
  await access('files', store => store.put({ ...record, saved: true }), 'readwrite');
}

export function archivePodium(snapshot) {
  return serialized(async () => {
    const { categoryId, categoryName, key, places, finishedAt } = snapshot;
    let record = await access('files', store => store.get(categoryId));
    if (record?.key !== key) {
      if (record?.finishedAt != null && finishedAt != null && record.finishedAt > finishedAt) return;
      const filename = `Rezultate-${categoryId.replace(/[^a-z0-9_-]/gi, '_')}.pdf`;
      const blob = await makeDiplomaPdf(diplomaPages(places), categoryName, finishedAt ?? Date.now());
      record = { categoryId, categoryName, key, finishedAt, filename, blob, saved: false };
      await access('files', store => store.put(record), 'readwrite');
    }
    if (record.saved) return;
    try {
      const handle = await folderWithAccess();
      if (handle) await writeDiploma(record, await resultsDirectory(handle));
    } finally { notifyArchive(); }
  });
}

export function configureDiplomaFolder(handle) {
  return serialized(async () => {
    const directory = await resultsDirectory(handle);
    await access('settings', store => store.put(handle, 'folder'), 'readwrite');
    try {
      const files = await access('files', store => store.getAll());
      for (const record of files.filter(file => !file.saved)) await writeDiploma(record, directory);
    } finally { notifyArchive(); }
  });
}

export async function diplomaArchive() {
  const [files, folder] = await Promise.all([access('files', store => store.getAll()), folderWithAccess()]);
  return { files, folder };
}
