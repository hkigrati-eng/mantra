import fs from 'fs';
import path from 'path';
import type { DocumentSummary, IndexedDocument } from '../src/types/mantra.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'mantra-documents.json');

interface StoreSchema {
  documents: IndexedDocument[];
}

function ensureStoreExists(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_FILE)) {
    const initial: StoreSchema = { documents: [] };
    fs.writeFileSync(STORE_FILE, JSON.stringify(initial, null, 2), 'utf-8');
  }
}

function readStore(): StoreSchema {
  ensureStoreExists();
  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as StoreSchema;
    if (!parsed || !Array.isArray(parsed.documents)) {
      return { documents: [] };
    }
    return parsed;
  } catch {
    return { documents: [] };
  }
}

function writeStore(data: StoreSchema): void {
  ensureStoreExists();
  fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

export function getAllDocuments(): IndexedDocument[] {
  return readStore().documents;
}

export function listDocumentSummaries(): DocumentSummary[] {
  return readStore().documents.map((doc) => ({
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

export function getDocumentById(id: string): IndexedDocument | undefined {
  return readStore().documents.find((doc) => doc.id === id);
}

export function addDocument(doc: IndexedDocument): void {
  const store = readStore();
  store.documents.unshift(doc);
  writeStore(store);
}

export function deleteDocument(id: string): boolean {
  const store = readStore();
  const prevLen = store.documents.length;
  store.documents = store.documents.filter((doc) => doc.id !== id);
  if (store.documents.length === prevLen) {
    return false;
  }
  writeStore(store);
  return true;
}

export function normalizeEquipmentKey(equipmentId: string): string {
  return equipmentId.trim().toUpperCase().replace(/\s+/g, ' ');
}

export function getDocumentsByEquipment(equipmentId: string): IndexedDocument[] {
  const targetKey = normalizeEquipmentKey(equipmentId);
  return readStore().documents.filter(
    (doc) =>
      doc.status === 'indexed' &&
      normalizeEquipmentKey(doc.metadata.equipmentId) === targetKey
  );
}
