import type { DocumentSummary, IndexedDocument } from '../types/mantra';

const DB_NAME = 'mantra_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'documents';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia pada browser ini.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('equipmentId', 'metadata.equipmentId', { unique: false });
        store.createIndex('uploadedAt', 'uploadedAt', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error('Gagal membuka penyimpanan lokal IndexedDB.'));
  });
}

export function normalizeEquipmentKey(equipmentId: string): string {
  return equipmentId.trim().toUpperCase().replace(/\s+/g, ' ');
}

export async function getAllOfflineDocuments(): Promise<IndexedDocument[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();

    req.onsuccess = () => {
      const docs = (req.result || []) as IndexedDocument[];
      docs.sort(
        (a, b) =>
          new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()
      );
      resolve(docs);
    };
    req.onerror = () =>
      reject(req.error || new Error('Gagal membaca dokumen dari penyimpanan lokal.'));
  });
}

export async function listOfflineDocumentSummaries(): Promise<DocumentSummary[]> {
  const docs = await getAllOfflineDocuments();
  return docs.map((doc) => ({
    id: doc.id,
    fileName: doc.fileName,
    fileFormat: doc.fileFormat,
    fileSize: doc.fileSize,
    uploadedAt: doc.uploadedAt,
    metadata: doc.metadata,
    metadataWarnings: doc.metadataWarnings,
    status: doc.status,
    errorMessage: doc.errorMessage,
    pageCount: doc.pageCount,
    chunkCount: doc.chunkCount,
  }));
}

export async function getOfflineDocumentsByEquipment(
  equipmentId: string
): Promise<IndexedDocument[]> {
  const targetKey = normalizeEquipmentKey(equipmentId);
  const docs = await getAllOfflineDocuments();
  return docs.filter(
    (doc) =>
      doc.status === 'indexed' &&
      normalizeEquipmentKey(doc.metadata.equipmentId) === targetKey
  );
}

export async function saveOfflineDocument(doc: IndexedDocument): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(doc);

    req.onsuccess = () => resolve();
    req.onerror = () =>
      reject(req.error || new Error('Gagal menyimpan dokumen ke IndexedDB lokal.'));
  });
}

export async function deleteOfflineDocument(id: string): Promise<boolean> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(id);

    getReq.onsuccess = () => {
      if (!getReq.result) {
        resolve(false);
        return;
      }
      const delReq = store.delete(id);
      delReq.onsuccess = () => resolve(true);
      delReq.onerror = () =>
        reject(delReq.error || new Error('Gagal menghapus dokumen lokal.'));
    };
    getReq.onerror = () =>
      reject(getReq.error || new Error('Gagal memeriksa dokumen lokal.'));
  });
}
