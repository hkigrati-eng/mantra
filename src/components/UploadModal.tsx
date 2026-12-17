import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { DocumentCategory, DocumentMetadata } from '../types/mantra';
import { useAuth } from '../contexts/AuthContext';
import { formatFirestoreErrorMessage } from '../firebase';
import { useOnlineStatus } from '../hooks/usePWA';
import { syncDocumentToFirestore } from '../services/firestoreSync';
import { parseFileOffline } from '../services/offlineParser';
import { saveOfflineDocument } from '../services/offlineStore';

const DOCUMENT_CATEGORIES: DocumentCategory[] = [
  'Manual Book',
  'Operation & Maintenance Manual',
  'Datasheet',
  'Technical Specification',
  'Standard Operating Procedure',
  'Maintenance History',
  'Inspection Report',
  'Failure Report',
];

interface QueuedFileItem {
  id: string;
  file: File;
  metadata: DocumentMetadata;
}

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingEquipments: Array<{ equipmentId: string; equipmentName: string }>;
  defaultEquipmentId?: string;
  onUploadSuccess: (primaryEquipmentId?: string, syncedDocIds?: string[]) => Promise<void>;
}

function inferDefaultDocName(fileName: string): string {
  return fileName.replace(/\.(pdf|docx|xlsx)$/i, '').replace(/[_-]+/g, ' ').trim();
}

export const UploadModal: React.FC<UploadModalProps> = ({
  isOpen,
  onClose,
  existingEquipments,
  defaultEquipmentId,
  onUploadSuccess,
}) => {
  const { user } = useAuth();
  const isOnline = useOnlineStatus();
  const [queue, setQueue] = useState<QueuedFileItem[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [uploadReport, setUploadReport] = useState<
    Array<{ fileName: string; success: boolean; error?: string }>
  >([]);

  if (!isOpen) return null;

  const matchedDefaultEq = existingEquipments.find(
    (e) => e.equipmentId === defaultEquipmentId
  );

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (selected.length === 0) return;

    setErrorMessage(null);
    setUploadReport([]);

    const invalidFiles: string[] = [];
    const newItems: QueuedFileItem[] = [];

    for (const file of selected) {
      const lower = file.name.toLowerCase();
      if (!lower.endsWith('.pdf') && !lower.endsWith('.docx') && !lower.endsWith('.xlsx')) {
        invalidFiles.push(file.name);
        continue;
      }

      newItems.push({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random()}`,
        file,
        metadata: {
          documentName: inferDefaultDocName(file.name).slice(0, 200),
          equipmentName: (matchedDefaultEq?.equipmentName || '').slice(0, 200),
          equipmentId: (matchedDefaultEq?.equipmentId || '').slice(0, 100),
          documentType: 'Manual Book',
          revision: '',
          documentDate: '',
        },
      });
    }

    if (invalidFiles.length > 0) {
      setErrorMessage(
        `Format tidak didukung untuk: ${invalidFiles.join(', ')}. Hanya file PDF, DOCX, dan XLSX yang diizinkan.`
      );
    }

    if (newItems.length > 0) {
      setQueue((prev) => [...prev, ...newItems]);
    }
    e.target.value = '';
  };

  const updateItemMeta = (
    id: string,
    field: keyof DocumentMetadata,
    value: string
  ) => {
    setQueue((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              metadata: {
                ...item.metadata,
                [field]: value,
              },
            }
          : item
      )
    );
  };

  const applyExistingEquipment = (id: string, eqId: string) => {
    const found = existingEquipments.find((e) => e.equipmentId === eqId);
    if (!found) return;
    setQueue((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              metadata: {
                ...item.metadata,
                equipmentId: found.equipmentId,
                equipmentName: found.equipmentName,
              },
            }
          : item
      )
    );
  };

  const copyEquipmentFromFirst = () => {
    if (queue.length < 2) return;
    const first = queue[0].metadata;
    setQueue((prev) =>
      prev.map((item, idx) =>
        idx === 0
          ? item
          : {
              ...item,
              metadata: {
                ...item.metadata,
                equipmentName: first.equipmentName,
                equipmentId: first.equipmentId,
              },
            }
      )
    );
  };

  const removeQueueItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setUploadReport([]);

    if (queue.length === 0) {
      setErrorMessage('Pilih minimal satu file PDF, DOCX, atau XLSX terlebih dahulu.');
      return;
    }

    for (const item of queue) {
      if (
        !item.metadata.documentName.trim() ||
        !item.metadata.equipmentName.trim() ||
        !item.metadata.equipmentId.trim()
      ) {
        setErrorMessage(
          `Lengkapi Nama Dokumen, Nama Peralatan, dan Equipment ID/Tag Number pada "${item.file.name}". Sistem tidak mengasumsikan metadata yang kosong.`
        );
        return;
      }
    }

    setIsUploading(true);
    try {
      const results: Array<{
        fileName: string;
        success: boolean;
        error?: string;
      }> = [];
      let firstSuccessEq: string | undefined;
      const syncedDocIds: string[] = [];
      let cloudSyncErrorNote: string | null = null;

      for (const item of queue) {
        const cleanMeta: DocumentMetadata = {
          documentName: item.metadata.documentName.trim().slice(0, 200),
          equipmentName: item.metadata.equipmentName.trim().slice(0, 200),
          equipmentId: item.metadata.equipmentId.trim().slice(0, 100),
          documentType: item.metadata.documentType,
          revision: item.metadata.revision?.trim().slice(0, 64) || undefined,
          documentDate: item.metadata.documentDate?.trim().slice(0, 40) || undefined,
        };

        try {
          const indexedDoc = await parseFileOffline(item.file, cleanMeta);
          await saveOfflineDocument(indexedDoc);

          if (user && user.emailVerified && isOnline) {
            try {
              await syncDocumentToFirestore(user.uid, indexedDoc);
              syncedDocIds.push(indexedDoc.id);
            } catch (syncErr) {
              cloudSyncErrorNote = formatFirestoreErrorMessage(syncErr);
            }
          }

          if (!firstSuccessEq) {
            firstSuccessEq = cleanMeta.equipmentId;
          }
          results.push({ fileName: item.file.name, success: true });
        } catch (err) {
          results.push({
            fileName: item.file.name,
            success: false,
            error:
              err instanceof Error ? err.message : 'Gagal membaca dokumen secara lokal.',
          });
        }
      }

      setUploadReport(results);

      const failedNames = new Set(
        results.filter((r) => !r.success).map((r) => r.fileName)
      );
      setQueue((prev) => prev.filter((item) => failedNames.has(item.file.name)));

      if (results.some((r) => r.success)) {
        await onUploadSuccess(firstSuccessEq, syncedDocIds);
        if (cloudSyncErrorNote) {
          setErrorMessage(
            `Dokumen tersimpan lokal, tetapi gagal sinkronisasi ke Firestore: ${cloudSyncErrorNote}`
          );
        } else if (failedNames.size === 0) {
          onClose();
        }
      } else {
        setErrorMessage('Semua file gagal diproses. Periksa detail pesan kesalahan di bawah.');
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses dokumen lokal.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 bg-[#0f213d] text-white border-b border-slate-800">
          <div>
            <h2 id="upload-modal-title" className="text-base font-semibold tracking-tight">
              Unggah Dokumen Referensi Teknis (Pemrosesan Offline)
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Diekstrak &amp; disimpan langsung di perangkat (PDF, DOCX, XLSX · tanpa internet)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-300 hover:text-white rounded-md transition-colors"
            aria-label="Tutup modal unggah"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          <div>
            <label
              htmlFor="mantra-file-input"
              className="flex flex-col items-center justify-center w-full py-6 px-4 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100/70 hover:border-teal-600 transition-colors cursor-pointer"
            >
              <Upload className="w-6 h-6 text-teal-700 mb-2" />
              <span className="text-sm font-medium text-slate-800">
                Pilih satu atau beberapa dokumen referensi
              </span>
              <span className="text-xs text-slate-500 mt-1">
                Manual Book, O&amp;M Manual, Datasheet, Technical Spec, SOP, Maintenance History, Inspection/Failure Report
              </span>
              <input
                id="mantra-file-input"
                type="file"
                multiple
                accept=".pdf,.docx,.xlsx"
                onChange={handleFilesSelected}
                className="sr-only"
              />
            </label>
          </div>

          {errorMessage && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {uploadReport.length > 0 && (
            <div className="space-y-2">
              {uploadReport.map((rep, idx) => (
                <div
                  key={`${rep.fileName}-${idx}`}
                  className={`flex items-start gap-2.5 p-3 rounded-md border text-xs ${
                    rep.success
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  {rep.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <span className="font-semibold">{rep.fileName}: </span>
                    <span>
                      {rep.success
                        ? 'Berhasil diekstrak dan diindeks.'
                        : rep.error || 'Gagal diproses.'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {queue.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Metadata Dokumen ({queue.length} file dipilih)
                </h3>
                {queue.length > 1 && (
                  <button
                    type="button"
                    onClick={copyEquipmentFromFirst}
                    className="text-xs font-medium text-teal-700 hover:text-teal-800 underline underline-offset-2 whitespace-nowrap"
                  >
                    Salin Identitas Peralatan #1 ke Semua
                  </button>
                )}
              </div>

              {queue.map((item, index) => {
                const isXlsx = item.file.name.toLowerCase().endsWith('.xlsx');
                return (
                  <div
                    key={item.id}
                    className="p-4 border border-slate-200 rounded-lg bg-white space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-slate-100">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isXlsx ? (
                          <FileSpreadsheet className="w-4 h-4 text-teal-700 shrink-0" />
                        ) : (
                          <FileText className="w-4 h-4 text-[#0f213d] shrink-0" />
                        )}
                        <span className="text-sm font-medium text-slate-900 truncate">
                          {index + 1}. {item.file.name}
                        </span>
                        <span className="text-xs text-slate-500 font-mono tabular-nums shrink-0">
                          {(item.file.size / 1024).toFixed(1)} KB
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeQueueItem(item.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded transition-colors shrink-0"
                        aria-label={`Hapus ${item.file.name} dari antrean`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {existingEquipments.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <span>Pilih cepat peralatan terdaftar:</span>
                        {existingEquipments.map((eq) => (
                          <button
                            key={eq.equipmentId}
                            type="button"
                            onClick={() => applyExistingEquipment(item.id, eq.equipmentId)}
                            className="px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:border-teal-600 hover:text-teal-800 font-mono transition-colors"
                          >
                            {eq.equipmentId}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Nama Dokumen <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={200}
                          value={item.metadata.documentName}
                          onChange={(e) =>
                            updateItemMeta(item.id, 'documentName', e.target.value)
                          }
                          placeholder="Contoh: O&M Manual Boiler Feed Pump"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Jenis Dokumen <span className="text-red-600">*</span>
                        </label>
                        <select
                          value={item.metadata.documentType}
                          onChange={(e) =>
                            updateItemMeta(item.id, 'documentType', e.target.value)
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                        >
                          {DOCUMENT_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Nama Peralatan <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={200}
                          value={item.metadata.equipmentName}
                          onChange={(e) =>
                            updateItemMeta(item.id, 'equipmentName', e.target.value)
                          }
                          placeholder="Contoh: Boiler Feed Water Pump A"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Equipment ID / Tag Number <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={100}
                          value={item.metadata.equipmentId}
                          onChange={(e) =>
                            updateItemMeta(item.id, 'equipmentId', e.target.value)
                          }
                          placeholder="Contoh: 10LAB10AP001"
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Nomor Revisi (Opsional — isi jika tercantum)
                        </label>
                        <input
                          type="text"
                          maxLength={64}
                          value={item.metadata.revision || ''}
                          onChange={(e) =>
                            updateItemMeta(item.id, 'revision', e.target.value)
                          }
                          placeholder="Kosongkan jika tidak tercantum"
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Tanggal Dokumen (Opsional — isi jika tercantum)
                        </label>
                        <input
                          type="text"
                          maxLength={40}
                          value={item.metadata.documentDate || ''}
                          onChange={(e) =>
                            updateItemMeta(item.id, 'documentDate', e.target.value)
                          }
                          placeholder="Contoh: 2024-08-15 (kosongkan jika tidak ada)"
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={isUploading}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isUploading || queue.length === 0}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap"
            >
              {isUploading
                ? 'Memproses & Mengindeks...'
                : `Unggah & Indeks (${queue.length})`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
