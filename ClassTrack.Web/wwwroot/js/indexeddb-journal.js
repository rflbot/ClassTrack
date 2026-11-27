// Crash-resilient local session journaling (FSD Section 5.2)
const ClassTrackJournal = (() => {
    const DB_NAME = 'ClassTrackJournalDB';
    let db = null;

    function open() {
        return new Promise((resolve, reject) => {
            if (db) return resolve(db);
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = (e) => {
                const d = e.target.result;
                if (!d.objectStoreNames.contains('chunks')) d.createObjectStore('chunks', { autoIncrement: true });
                if (!d.objectStoreNames.contains('markers')) d.createObjectStore('markers', { keyPath: 'markerId' });
            };
            req.onsuccess = (e) => { db = e.target.result; resolve(db); };
            req.onerror = (e) => reject(e.target.error);
        });
    }

    async function saveChunk(sessionId, blob) {
        const d = await open();
        const tx = d.transaction('chunks', 'readwrite');
        tx.objectStore('chunks').add({ sessionId, blob, savedAt: Date.now() });
    }

    async function saveMarker(marker) {
        const d = await open();
        const tx = d.transaction('markers', 'readwrite');
        tx.objectStore('markers').put(marker);
    }

    async function clearAll() {
        const d = await open();
        const tx = d.transaction(['chunks', 'markers'], 'readwrite');
        tx.objectStore('chunks').clear();
        tx.objectStore('markers').clear();
    }

    return { saveChunk, saveMarker, clearAll };
})();