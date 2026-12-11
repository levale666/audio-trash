const OrbitAnalysisCache = (() => {
  'use strict';
  // Only derived features are stored. Audio files and decoded PCM stay out of IndexedDB.
  const VERSION = 'music-1:';
  const LIMIT = 8;
  const memory = new Map();
  let opening;
  const valid = features => features?.fps === 50 && features.energy?.length > 0
    && features.drive?.length === features.energy.length && features.sectionTimbre?.frames?.length > 0;
  function remember(key, features) {
    memory.delete(key);
    memory.set(key, features);
    while (memory.size > LIMIT) memory.delete(memory.keys().next().value);
    return features;
  }
  function database() {
    if (opening) return opening;
    opening = new Promise(resolve => {
      let settled = false;
      const finish = db => {
        if (settled) { db?.close(); return; }
        settled = true;
        clearTimeout(timer);
        resolve(db);
      };
      const timer = setTimeout(() => finish(null), 1200);
      try {
        if (!globalThis.indexedDB) { finish(null); return; }
        const request = indexedDB.open('audio-trash.analysis.v1', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('features', { keyPath: 'key' }).createIndex('used', 'used');
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => db.close();
          finish(db);
        };
        request.onerror = request.onblocked = () => finish(null);
      } catch { finish(null); }
    });
    return opening;
  }
  async function get(hash) {
    const key = VERSION + hash;
    if (memory.has(key)) return remember(key, memory.get(key));
    const db = await database();
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const request = db.transaction('features').objectStore('features').get(key);
        request.onsuccess = () => resolve(valid(request.result?.features) ? remember(key, request.result.features) : null);
        request.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  }
  async function put(hash, features) {
    if (!valid(features)) return;
    const key = VERSION + hash;
    remember(key, features);
    const db = await database();
    if (!db) return;
    return new Promise(resolve => {
      try {
        const tx = db.transaction('features', 'readwrite');
        const store = tx.objectStore('features');
        store.put({ key, features, used: Date.now() });
        let count = 0;
        const request = store.index('used').openCursor(null, 'prev');
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          if (++count > LIMIT) cursor.delete();
          cursor.continue();
        };
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      } catch { resolve(); }
    });
  }
  return { get, put };
})();
