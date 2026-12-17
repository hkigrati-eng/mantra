import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cloud,
  Database,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HardDrive,
  History,
  LogIn,
  LogOut,
  Menu,
  RefreshCw,
  Send,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { AnalysisResultView } from './components/AnalysisResultView';
import { LoginPage } from './components/LoginPage';
import { PWAInstallButton } from './components/PWAInstallButton';
import { UploadModal } from './components/UploadModal';
import { useAuth } from './contexts/AuthContext';
import { formatFirestoreErrorMessage } from './firebase';
import { useOnlineStatus } from './hooks/usePWA';
import {
  clearQueryHistoryInFirestore,
  deleteDocumentFromFirestore,
  fetchQueryHistoryFromFirestore,
  fetchUserDocumentsFromFirestore,
  saveQueryHistoryToFirestore,
  syncDocumentToFirestore,
} from './services/firestoreSync';
import { runOfflineTechnicalQuery } from './services/offlineRagEngine';
import {
  deleteOfflineDocument,
  getAllOfflineDocuments,
  listOfflineDocumentSummaries,
  saveOfflineDocument,
} from './services/offlineStore';
import type {
  DocumentSummary,
  PipelineStage,
  QueryAnalysisResult,
} from './types/mantra';

const PIPELINE_STEPS: Array<{ key: PipelineStage; label: string }> = [
  { key: 'reading', label: 'Sedang membaca dokumen' },
  { key: 'searching', label: 'Sedang mencari referensi' },
  { key: 'analyzing', label: 'Sedang menganalisis' },
  { key: 'complete', label: 'Analisis selesai' },
];

function getStageRank(stage: PipelineStage): number {
  if (stage === 'reading') return 1;
  if (stage === 'searching') return 2;
  if (stage === 'analyzing') return 3;
  if (stage === 'complete') return 4;
  return 0;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const {
    authReady,
    user,
    authError,
    authNotice,
    sendVerificationEmail,
    reloadUser,
    signOutUser,
    clearAuthMessages,
  } = useAuth();

  const [offlineBypass, setOfflineBypass] = useState(false);

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [isLoadingDocs, setIsLoadingDocs] = useState(true);
  const [docError, setDocError] = useState<string | null>(null);

  const [cloudDocIds, setCloudDocIds] = useState<Set<string>>(new Set());
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string>('');
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [question, setQuestion] = useState('');
  const [pipelineStage, setPipelineStage] = useState<PipelineStage>('idle');
  const [pipelineDetail, setPipelineDetail] = useState<string>('');
  const [queryError, setQueryError] = useState<string | null>(null);

  const [sessionHistory, setSessionHistory] = useState<QueryAnalysisResult[]>([]);
  const [activeResultId, setActiveResultId] = useState<string | null>(null);

  const loadDocuments = useCallback(async () => {
    setIsLoadingDocs(true);
    setDocError(null);
    try {
      const loadedDocs = await listOfflineDocumentSummaries();
      setDocuments(loadedDocs);

      setSelectedEquipmentId((prev) => {
        if (
          prev &&
          loadedDocs.some(
            (d) => d.metadata.equipmentId.toUpperCase() === prev.toUpperCase()
          )
        ) {
          return prev;
        }
        return loadedDocs[0]?.metadata.equipmentId || '';
      });
    } catch (err) {
      setDocError(
        err instanceof Error
          ? err.message
          : 'Gagal membaca penyimpanan lokal IndexedDB.'
      );
    } finally {
      setIsLoadingDocs(false);
    }
  }, []);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const syncFromCloud = useCallback(
    async (uid: string) => {
      setIsSyncingCloud(true);
      setSyncError(null);
      try {
        const [cloudDocs, cloudHistory] = await Promise.all([
          fetchUserDocumentsFromFirestore(uid),
          fetchQueryHistoryFromFirestore(uid),
        ]);

        const nextCloudIds = new Set<string>();
        for (const cloudDoc of cloudDocs) {
          nextCloudIds.add(cloudDoc.id);
          await saveOfflineDocument(cloudDoc);
        }
        setCloudDocIds(nextCloudIds);
        await loadDocuments();

        if (cloudHistory.length > 0) {
          setSessionHistory((prev) => {
            const byId = new Map<string, QueryAnalysisResult>();
            for (const item of prev) {
              byId.set(item.id, item);
            }
            for (const item of cloudHistory) {
              if (!byId.has(item.id)) {
                byId.set(item.id, item);
              }
            }
            return Array.from(byId.values()).sort(
              (a, b) =>
                new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
            );
          });
        }
      } catch (err) {
        setSyncError(formatFirestoreErrorMessage(err));
      } finally {
        setIsSyncingCloud(false);
      }
    },
    [loadDocuments]
  );

  useEffect(() => {
    if (!authReady || !user) {
      setCloudDocIds(new Set());
      return;
    }
    setOfflineBypass(false);
    if (!user.emailVerified || !isOnline) {
      return;
    }
    void syncFromCloud(user.uid);
  }, [authReady, user, user?.emailVerified, isOnline, syncFromCloud]);

  const equipmentGroups = useMemo(() => {
    const map = new Map<
      string,
      { equipmentId: string; equipmentName: string; docs: DocumentSummary[] }
    >();
    for (const doc of documents) {
      const key = doc.metadata.equipmentId.trim().toUpperCase();
      const existing = map.get(key);
      if (existing) {
        existing.docs.push(doc);
      } else {
        map.set(key, {
          equipmentId: doc.metadata.equipmentId,
          equipmentName: doc.metadata.equipmentName,
          docs: [doc],
        });
      }
    }
    return Array.from(map.values());
  }, [documents]);

  const activeEquipmentGroup = useMemo(() => {
    return (
      equipmentGroups.find(
        (g) => g.equipmentId.toUpperCase() === selectedEquipmentId.toUpperCase()
      ) || null
    );
  }, [equipmentGroups, selectedEquipmentId]);

  const activeResult = useMemo(() => {
    if (!activeResultId) return sessionHistory[0] || null;
    return (
      sessionHistory.find((item) => item.id === activeResultId) ||
      sessionHistory[0] ||
      null
    );
  }, [sessionHistory, activeResultId]);

  const localOnlyCount = useMemo(() => {
    if (!user || !user.emailVerified) return 0;
    return documents.filter((d) => !cloudDocIds.has(d.id)).length;
  }, [documents, cloudDocIds, user]);

  const handlePushLocalDocsToCloud = async () => {
    if (!user || !user.emailVerified || !isOnline) return;
    setIsSyncingCloud(true);
    setSyncError(null);
    try {
      const allLocal = await getAllOfflineDocuments();
      const pending = allLocal.filter((d) => !cloudDocIds.has(d.id));
      const addedIds: string[] = [];
      for (const localDoc of pending) {
        await syncDocumentToFirestore(user.uid, localDoc);
        addedIds.push(localDoc.id);
      }
      if (addedIds.length > 0) {
        setCloudDocIds((prev) => {
          const next = new Set(prev);
          for (const id of addedIds) next.add(id);
          return next;
        });
      }
    } catch (err) {
      setSyncError(formatFirestoreErrorMessage(err));
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const handleDeleteDocument = async (id: string) => {
    setDocError(null);
    setSyncError(null);
    try {
      const removed = await deleteOfflineDocument(id);
      if (!removed) {
        throw new Error('Dokumen tidak ditemukan pada penyimpanan lokal.');
      }
      if (user && user.emailVerified && isOnline && cloudDocIds.has(id)) {
        try {
          await deleteDocumentFromFirestore(user.uid, id);
          setCloudDocIds((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
        } catch (syncErr) {
          setSyncError(formatFirestoreErrorMessage(syncErr));
        }
      }
      setConfirmDeleteId(null);
      await loadDocuments();
    } catch (err) {
      setDocError(
        err instanceof Error ? err.message : 'Gagal menghapus dokumen lokal.'
      );
    }
  };

  const handleSubmitQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) return;

    if (!activeEquipmentGroup) {
      setQueryError(
        'Pilih Equipment ID / Tag Number terlebih dahulu agar dokumen antar-peralatan tidak tercampur.'
      );
      return;
    }

    setQueryError(null);
    setPipelineStage('reading');
    setPipelineDetail('Memeriksa dokumen referensi lokal...');

    try {
      const result = await runOfflineTechnicalQuery(
        trimmed,
        activeEquipmentGroup.equipmentId,
        (stage, detail) => {
          setPipelineStage(stage);
          if (detail) setPipelineDetail(detail);
        }
      );

      setPipelineStage('complete');
      setPipelineDetail(
        user && user.emailVerified && isOnline
          ? 'Analisis selesai (100% lokal) & riwayat disimpan ke Cloud.'
          : 'Analisis dan verifikasi sumber selesai (100% lokal).'
      );
      setSessionHistory((prev) => [result, ...prev]);
      setActiveResultId(result.id);
      setQuestion('');

      if (user && user.emailVerified && isOnline) {
        void saveQueryHistoryToFirestore(user.uid, result).catch((err) => {
          setSyncError(formatFirestoreErrorMessage(err));
        });
      }
    } catch (err) {
      setPipelineStage('error');
      setPipelineDetail('');
      setQueryError(
        err instanceof Error
          ? err.message
          : 'Terjadi kesalahan saat menganalisis dokumen lokal.'
      );
    }
  };

  const isQueryRunning =
    pipelineStage === 'reading' ||
    pipelineStage === 'searching' ||
    pipelineStage === 'analyzing';

  const currentRank = getStageRank(pipelineStage);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-50 border-r border-slate-200">
      <div className="p-4 border-b border-slate-200 bg-white space-y-3">
        <button
          type="button"
          onClick={() => setIsUploadOpen(true)}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium transition-colors whitespace-nowrap"
        >
          <Upload className="w-4 h-4 shrink-0" />
          <span>Upload Dokumen</span>
        </button>

        {/* Equipment Isolation Selector */}
        <div className="space-y-1.5">
          <label
            htmlFor="equipment-scope-select"
            className="block text-xs font-semibold text-[#0f213d]"
          >
            Identitas Peralatan (Isolasi Analisis)
          </label>
          {equipmentGroups.length === 0 ? (
            <div className="px-3 py-2 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-500">
              Belum ada peralatan terdaftar
            </div>
          ) : (
            <select
              id="equipment-scope-select"
              value={activeEquipmentGroup?.equipmentId || ''}
              onChange={(e) => {
                setSelectedEquipmentId(e.target.value);
                setQueryError(null);
              }}
              className="w-full px-3 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            >
              {equipmentGroups.map((group) => (
                <option key={group.equipmentId} value={group.equipmentId}>
                  {group.equipmentId} — {group.equipmentName} ({group.docs.length} dok.)
                </option>
              ))}
            </select>
          )}
          <p className="text-[11px] text-slate-500 leading-snug">
            Dokumen disimpan di perangkat Anda dan diisolasi ketat per Equipment ID.
          </p>
        </div>
      </div>

      {/* Document List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold tracking-wider uppercase text-slate-600">
            Dokumen Referensi ({activeEquipmentGroup ? activeEquipmentGroup.docs.length : 0})
          </h2>
          {documents.length > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              Total: {documents.length}
            </span>
          )}
        </div>

        {user && user.emailVerified && isOnline && localOnlyCount > 0 && (
          <button
            type="button"
            disabled={isSyncingCloud}
            onClick={() => {
              void handlePushLocalDocsToCloud();
            }}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-medium transition-colors disabled:opacity-60"
          >
            <Cloud className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isSyncingCloud
                ? 'Menyinkronkan ke Cloud...'
                : `Sinkronkan ${localOnlyCount} dok. lokal ke Cloud`}
            </span>
          </button>
        )}

        {docError && (
          <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{docError}</span>
          </div>
        )}

        {isLoadingDocs ? (
          <div className="space-y-2.5">
            {[1, 2].map((skeleton) => (
              <div
                key={skeleton}
                className="h-24 rounded-md bg-slate-200/70 animate-pulse"
              />
            ))}
          </div>
        ) : !activeEquipmentGroup ? (
          <div className="p-4 rounded-lg border border-dashed border-slate-300 bg-white text-center space-y-2">
            <FolderOpen className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-xs font-medium text-slate-700">
              Belum ada dokumen referensi
            </p>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Unggah manual, datasheet, SOP, atau laporan pemeliharaan (PDF, DOCX, XLSX) untuk diproses secara offline.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {activeEquipmentGroup.docs.map((doc) => {
              const isConfirming = confirmDeleteId === doc.id;
              return (
                <div
                  key={doc.id}
                  className="p-3.5 rounded-lg bg-white border border-slate-200 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      {doc.fileFormat === 'XLSX' ? (
                        <FileSpreadsheet className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                      ) : (
                        <FileText className="w-4 h-4 text-[#0f213d] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 break-words leading-snug">
                          {doc.metadata.documentName}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {doc.fileName}
                        </p>
                      </div>
                    </div>

                    {isConfirming ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            void handleDeleteDocument(doc.id);
                          }}
                          className="px-2 py-1 text-[11px] font-medium bg-red-600 text-white rounded hover:bg-red-700 transition-colors"
                        >
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 py-1 text-[11px] text-slate-600 hover:text-slate-900"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(doc.id)}
                        className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors shrink-0"
                        title="Hapus dokumen"
                        aria-label={`Hapus ${doc.metadata.documentName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span className="font-mono font-medium text-[#0f213d]">
                      {doc.fileFormat}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{doc.metadata.documentType}</span>
                    {doc.metadata.revision && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">Rev. {doc.metadata.revision}</span>
                      </>
                    )}
                    {doc.metadata.documentDate && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {doc.metadata.documentDate}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="text-[11px] font-mono text-slate-600 flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                    <span className="truncate">{doc.metadata.equipmentId}</span>
                    <span
                      className={`shrink-0 ${
                        doc.status === 'indexed'
                          ? 'text-emerald-700 font-medium'
                          : 'text-red-700 font-medium'
                      }`}
                    >
                      {doc.status === 'indexed'
                        ? `${user && cloudDocIds.has(doc.id) ? 'Lokal + Cloud' : 'Lokal'} · ${doc.pageCount} ${doc.fileFormat === 'XLSX' ? 'sheet' : 'hal'}`
                        : 'Gagal'}
                    </span>
                  </div>

                  {doc.metadataWarnings.length > 0 && (
                    <p className="text-[11px] text-amber-800 bg-amber-50/70 px-2 py-1 rounded border border-amber-200/80">
                      {!doc.metadata.revision && !doc.metadata.documentDate
                        ? 'Revisi & tanggal tidak tercantum'
                        : !doc.metadata.revision
                        ? 'Nomor revisi tidak tercantum'
                        : 'Tanggal dokumen tidak tercantum'}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="text-base font-bold text-[#0f213d]">MANTRA</div>
          <p className="text-xs text-slate-600">Memeriksa sesi autentikasi...</p>
        </div>
      </div>
    );
  }

  if (!user && !offlineBypass) {
    return <LoginPage onContinueOffline={() => setOfflineBypass(true)} />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      {/* HEADER */}
      <header className="sticky top-0 z-30 bg-[#0f213d] text-white border-b border-slate-800">
        <div className="flex items-center justify-between gap-4 px-4 lg:px-6 h-16">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsSidebarOpen((v) => !v)}
              className="lg:hidden p-2 -ml-1 text-slate-200 hover:text-white rounded-md"
              aria-label="Buka panel dokumen"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 min-w-0">
              <svg
                width="34"
                height="34"
                viewBox="0 0 36 36"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="shrink-0"
                aria-hidden="true"
              >
                <rect
                  x="1"
                  y="1"
                  width="34"
                  height="34"
                  rx="6"
                  fill="#163158"
                  stroke="#0d9488"
                  strokeWidth="1.5"
                />
                <path
                  d="M9 25V11L18 19L27 11V25"
                  stroke="#FFFFFF"
                  strokeWidth="2.4"
                  strokeLinecap="square"
                  strokeLinejoin="miter"
                />
                <path
                  d="M14 25H22"
                  stroke="#14b8a6"
                  strokeWidth="2.4"
                  strokeLinecap="square"
                />
              </svg>
              <div className="min-w-0">
                <div className="text-base font-bold tracking-tight text-white whitespace-nowrap leading-none">
                  MANTRA
                </div>
                <div className="text-xs text-slate-300 truncate mt-1">
                  Maintenance Technical Reference Assistant
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 text-xs">
            <div className="hidden md:flex items-center gap-2 text-slate-200 whitespace-nowrap">
              <Database className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              <span className="font-mono tabular-nums">
                {documents.length} Dokumen
              </span>
              <span aria-hidden="true" className="text-slate-500">
                ·
              </span>
              <span className="font-mono tabular-nums">
                {equipmentGroups.length} Peralatan
              </span>
            </div>

            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#163158] border border-slate-700 text-slate-100 whitespace-nowrap">
              {isOnline ? (
                user && user.emailVerified ? (
                  <Cloud className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                ) : (
                  <HardDrive className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                )
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              )}
              <span>
                {!isOnline
                  ? 'Offline · Pemrosesan Lokal'
                  : user && user.emailVerified
                  ? isSyncingCloud
                    ? 'Menyinkronkan Cloud...'
                    : 'Lokal + Cloud Aktif'
                  : 'Mode Lokal Aktif'}
              </span>
            </div>

            {user ? (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#163158] border border-slate-700 text-slate-100">
                <span
                  className="max-w-[140px] truncate font-medium"
                  title={user.email || user.displayName || 'Akun Pengguna'}
                >
                  {user.displayName || user.email || 'Pengguna'}
                </span>
                {isOnline && user.emailVerified && (
                  <button
                    type="button"
                    disabled={isSyncingCloud}
                    onClick={() => {
                      void syncFromCloud(user.uid);
                    }}
                    className="p-1 text-slate-300 hover:text-teal-300 transition-colors disabled:opacity-50"
                    title="Segarkan sinkronisasi Firestore"
                    aria-label="Segarkan sinkronisasi Firestore"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`}
                    />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOfflineBypass(false);
                    void signOutUser();
                  }}
                  className="inline-flex items-center gap-1 pl-1.5 border-l border-slate-600 text-slate-300 hover:text-white transition-colors whitespace-nowrap"
                  title="Keluar dari akun"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Keluar</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setOfflineBypass(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-600 text-white font-medium transition-colors whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" />
                <span>Masuk Akun</span>
              </button>
            )}

            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* BODY WORKSPACE */}
      <div className="flex-1 flex min-h-0 relative">
        <aside className="hidden lg:block w-80 xl:w-[340px] shrink-0">
          <div className="sticky top-16 h-[calc(100vh-4rem)]">{sidebarContent}</div>
        </aside>

        {isSidebarOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-950/50"
              onClick={() => setIsSidebarOpen(false)}
            />
            <aside className="relative z-50 w-80 max-w-[85vw] h-full bg-slate-50 shadow-xl flex flex-col">
              <div className="flex items-center justify-between px-4 py-3 bg-[#0f213d] text-white">
                <span className="text-sm font-semibold">Repositori Dokumen Lokal</span>
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(false)}
                  className="p-1 text-slate-300 hover:text-white"
                  aria-label="Tutup panel dokumen"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0">{sidebarContent}</div>
            </aside>
          </div>
        )}

        <main className="flex-1 min-w-0 bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 space-y-6">
            {!isOnline && (
              <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-950">
                <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  Perangkat sedang offline. Upload dokumen, ekstraksi PDF/DOCX/XLSX, pencarian referensi, dan analisis tetap berjalan 100% secara lokal tanpa internet.
                </span>
              </div>
            )}

            {user && !user.emailVerified && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-950">
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Email <span className="font-mono font-semibold">{user.email}</span> belum terverifikasi. Pemrosesan dokumen lokal tetap aktif, sedangkan sinkronisasi Cloud Firestore aktif setelah verifikasi email selesai.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      void sendVerificationEmail();
                    }}
                    className="px-2.5 py-1.5 rounded border border-amber-300 bg-white hover:bg-amber-100/60 font-medium transition-colors whitespace-nowrap"
                  >
                    Kirim Ulang Verifikasi
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void reloadUser();
                    }}
                    className="px-2.5 py-1.5 rounded bg-[#0f213d] hover:bg-[#163158] text-white font-medium transition-colors whitespace-nowrap"
                  >
                    Saya Sudah Verifikasi
                  </button>
                </div>
              </div>
            )}

            {authNotice && (
              <div className="flex items-start justify-between gap-3 px-4 py-2.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                <div className="flex items-start gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span className="break-words">{authNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={clearAuthMessages}
                  className="p-0.5 text-emerald-700 hover:text-emerald-950 shrink-0"
                  aria-label="Tutup pemberitahuan"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {(authError || syncError) && (
              <div className="flex items-start justify-between gap-3 px-4 py-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-900">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span className="break-words">{authError || syncError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    clearAuthMessages();
                    setSyncError(null);
                  }}
                  className="p-0.5 text-red-600 hover:text-red-900 shrink-0"
                  aria-label="Tutup pesan kesalahan"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <section className="space-y-4 pb-6 border-b border-slate-200">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#0f213d]">
                    Ask MANTRA
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Temukan informasi teknis berdasarkan dokumen referensi secara offline di perangkat Anda.
                  </p>
                </div>

                {activeEquipmentGroup && (
                  <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
                    <span className="text-slate-500">Ruang lingkup aktif: </span>
                    <span className="font-mono font-semibold text-[#0f213d]">
                      {activeEquipmentGroup.equipmentId}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{activeEquipmentGroup.equipmentName}</span>
                  </div>
                )}
              </div>

              <form onSubmit={handleSubmitQuery} className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-3">
                  <label htmlFor="mantra-question-input" className="sr-only">
                    Pertanyaan teknis peralatan
                  </label>
                  <input
                    id="mantra-question-input"
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    disabled={isQueryRunning || documents.length === 0}
                    placeholder={
                      documents.length === 0
                        ? 'Unggah dokumen referensi terlebih dahulu untuk memulai pencarian teknis...'
                        : 'Contoh: Berapa maximum operating temperature untuk peralatan ini?'
                    }
                    className="flex-1 px-4 py-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-400"
                  />
                  <button
                    type="submit"
                    disabled={
                      isQueryRunning ||
                      documents.length === 0 ||
                      !question.trim() ||
                      !activeEquipmentGroup
                    }
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-md bg-[#0f213d] hover:bg-[#163158] disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <Send className="w-4 h-4 shrink-0" />
                    <span>Kirim</span>
                  </button>
                </div>

                {pipelineStage !== 'idle' && (
                  <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200 space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {PIPELINE_STEPS.map((step, idx) => {
                        const stepRank = idx + 1;
                        const isDone =
                          pipelineStage === 'complete' || currentRank > stepRank;
                        const isActive =
                          pipelineStage !== 'complete' &&
                          pipelineStage !== 'error' &&
                          currentRank === stepRank;

                        return (
                          <div
                            key={step.key}
                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded text-xs border ${
                              isActive
                                ? 'bg-teal-50 border-teal-300 text-teal-900 font-semibold'
                                : isDone
                                ? 'bg-white border-emerald-200 text-emerald-800 font-medium'
                                : 'bg-white border-slate-200 text-slate-400'
                            }`}
                          >
                            {isDone ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            ) : (
                              <Clock
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isActive ? 'text-teal-700' : 'text-slate-300'
                                }`}
                              />
                            )}
                            <span className="truncate">{step.label}</span>
                          </div>
                        );
                      })}
                    </div>
                    {pipelineDetail && (
                      <p className="text-xs text-slate-600">{pipelineDetail}</p>
                    )}
                  </div>
                )}

                {queryError && (
                  <div className="flex items-start gap-2.5 p-3.5 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{queryError}</span>
                  </div>
                )}
              </form>
            </section>

            {!isLoadingDocs && documents.length === 0 ? (
              <section className="p-8 rounded-lg border border-slate-200 bg-slate-50 text-center space-y-4">
                <div className="w-12 h-12 rounded-lg bg-[#0f213d] text-white flex items-center justify-center mx-auto">
                  <FolderOpen className="w-6 h-6" />
                </div>
                <div className="max-w-lg mx-auto space-y-1.5">
                  <h2 className="text-base font-semibold text-[#0f213d]">
                    Belum Ada Dokumen Referensi Lokal
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    MANTRA memproses seluruh dokumen dan pertanyaan secara offline di perangkat Anda tanpa membutuhkan internet. Unggah manual book, O&amp;M manual, datasheet, SOP, atau laporan pemeliharaan (PDF, DOCX, XLSX) untuk memulai.
                  </p>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => setIsUploadOpen(true)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium transition-colors"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Upload Dokumen Pertama</span>
                  </button>
                </div>
              </section>
            ) : activeResult ? (
              <section className="space-y-4">
                <div className="p-4 rounded-lg bg-[#0f213d] text-white">
                  <div className="text-xs text-slate-300 mb-1">Pertanyaan Teknis</div>
                  <div className="text-sm font-medium leading-relaxed">
                    {activeResult.question}
                  </div>
                </div>

                <AnalysisResultView result={activeResult} />
              </section>
            ) : (
              <section className="p-6 rounded-lg border border-slate-200 bg-slate-50 space-y-3">
                <h2 className="text-sm font-semibold text-[#0f213d]">
                  Siap Menganalisis Dokumen Secara Offline
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Ajukan pertanyaan mengenai spesifikasi peralatan, batasan pengoperasian, parameter teknis, prosedur pemeliharaan, atau histori gangguan untuk{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {activeEquipmentGroup?.equipmentId}
                  </span>
                  . Seluruh proses pembacaan, pencarian, verifikasi kutipan, dan deteksi konflik antar-dokumen dijalankan langsung di perangkat tanpa koneksi internet.
                </p>
              </section>
            )}

            {sessionHistory.length > 0 && (
              <section className="pt-6 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-[#0f213d]" />
                    <h2 className="text-sm font-bold text-[#0f213d]">
                      Riwayat Pertanyaan Sesi Ini ({sessionHistory.length})
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSessionHistory([]);
                      setActiveResultId(null);
                      setPipelineStage('idle');
                      setPipelineDetail('');
                      if (user && user.emailVerified && isOnline) {
                        void clearQueryHistoryInFirestore(user.uid).catch((err) => {
                          setSyncError(formatFirestoreErrorMessage(err));
                        });
                      }
                    }}
                    className="text-xs text-slate-500 hover:text-red-700 transition-colors"
                  >
                    Bersihkan Riwayat Sesi
                  </button>
                </div>

                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white overflow-hidden">
                  {sessionHistory.map((item) => {
                    const isSelected = activeResult?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveResultId(item.id)}
                        className={`w-full text-left px-4 py-3 flex items-center justify-between gap-4 transition-colors ${
                          isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {item.question}
                          </p>
                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2">
                            <span className="font-mono text-[#0f213d]">
                              {item.equipmentScope.equipmentId}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{item.status}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {new Date(item.timestamp).toLocaleTimeString('id-ID')}
                            </span>
                          </div>
                        </div>
                        <ChevronRight
                          className={`w-4 h-4 shrink-0 ${
                            isSelected ? 'text-teal-700' : 'text-slate-400'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </main>
      </div>

      <UploadModal
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        existingEquipments={equipmentGroups.map((g) => ({
          equipmentId: g.equipmentId,
          equipmentName: g.equipmentName,
        }))}
        defaultEquipmentId={activeEquipmentGroup?.equipmentId}
        onUploadSuccess={async (primaryEqId, syncedIds) => {
          if (syncedIds && syncedIds.length > 0) {
            setCloudDocIds((prev) => {
              const next = new Set(prev);
              for (const id of syncedIds) next.add(id);
              return next;
            });
          }
          await loadDocuments();
          if (primaryEqId) {
            setSelectedEquipmentId(primaryEqId);
          }
        }}
      />
    </div>
  );
}
