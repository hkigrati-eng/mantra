import React from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  CheckCircle2,
  FileWarning,
  Quote,
  ShieldAlert,
} from 'lucide-react';
import type { QueryAnalysisResult, VerificationStatus } from '../types/mantra';

interface AnalysisResultViewProps {
  result: QueryAnalysisResult;
}

function getStatusPresentation(status: VerificationStatus): {
  containerClass: string;
  icon: React.ReactNode;
  description: string;
} {
  switch (status) {
    case 'Terverifikasi dari referensi.':
      return {
        containerClass: 'bg-emerald-50 border-emerald-200 text-emerald-900',
        icon: <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />,
        description:
          'Seluruh nilai dan kutipan ditemukan serta cocok secara langsung dengan dokumen referensi peralatan.',
      };
    case 'Informasi tidak ditemukan.':
      return {
        containerClass: 'bg-amber-50 border-amber-200 text-amber-950',
        icon: <FileWarning className="w-4 h-4 text-amber-700 shrink-0" />,
        description:
          'Informasi yang diminta tidak tercantum pada dokumen referensi yang tersedia. Sistem tidak mengarang angka atau spesifikasi.',
      };
    case 'Terdapat perbedaan referensi.':
      return {
        containerClass: 'bg-red-50 border-red-200 text-red-950',
        icon: <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />,
        description:
          'Ditemukan perbedaan parameter antar-dokumen. Verifikasi dokumen yang berlaku oleh personel berwenang wajib dilakukan.',
      };
    case 'Memerlukan verifikasi teknis.':
      return {
        containerClass: 'bg-amber-50 border-amber-200 text-amber-950',
        icon: <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />,
        description:
          'Informasi ditemukan secara parsial atau memerlukan pemeriksaan ulang terhadap teks asli oleh engineer.',
      };
  }
}

export const AnalysisResultView: React.FC<AnalysisResultViewProps> = ({ result }) => {
  const statusUI = getStatusPresentation(result.status);
  const formattedTime = new Date(result.timestamp).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div className="space-y-6">
      {/* Header metadata bar for the query */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[#0f213d]">
            {result.equipmentScope.equipmentName}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-slate-700">
            {result.equipmentScope.equipmentId}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-slate-500">{formattedTime}</span>
        </div>
        <div className="text-xs font-medium text-slate-700">{result.status}</div>
      </div>

      {/* Warning banner if missing info */}
      {result.status === 'Informasi tidak ditemukan.' && (
        <div className="flex items-start gap-3 p-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-950">
          <FileWarning className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-sm space-y-1">
            <p className="font-semibold">Peringatan: Informasi Tidak Ditemukan</p>
            <p className="text-amber-900 leading-relaxed">
              Parameter atau topik yang ditanyakan tidak tercantum di dalam dokumen referensi untuk{' '}
              <span className="font-mono font-medium">{result.equipmentScope.equipmentId}</span>.
              Unggah dokumen tambahan (seperti datasheet, manual OEM, atau inspection report) apabila informasi tersebut berada pada dokumen lain.
            </p>
          </div>
        </div>
      )}

      {/* Warning banner if conflict across documents */}
      {(result.status === 'Terdapat perbedaan referensi.' || result.conflicts.length > 0) && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-950 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
            <div className="text-sm space-y-1">
              <p className="font-semibold">
                Peringatan Konflik Antar-Dokumen — Perlu Verifikasi Personel Berwenang
              </p>
              <p className="text-red-900 leading-relaxed">
                Terdapat perbedaan nilai atau ketentuan antar-dokumen referensi. Sistem tidak menentukan dokumen mana yang berlaku tanpa dasar tertulis resmi.
              </p>
            </div>
          </div>

          {result.conflicts.length > 0 && (
            <div className="space-y-3 pt-1">
              {result.conflicts.map((conflict, idx) => (
                <div
                  key={`${conflict.parameter}-${idx}`}
                  className="bg-white border border-red-200 rounded-md overflow-hidden"
                >
                  <div className="px-3.5 py-2 bg-red-100/60 border-b border-red-200 text-xs font-semibold text-red-950">
                    Parameter Konflik: {conflict.parameter}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3.5 font-semibold">Dokumen</th>
                          <th className="py-2 px-3.5 font-semibold">Revisi</th>
                          <th className="py-2 px-3.5 font-semibold">Lokasi / Halaman</th>
                          <th className="py-2 px-3.5 font-semibold">Nilai Tercantum</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {conflict.entries.map((entry, eIdx) => (
                          <tr key={eIdx}>
                            <td className="py-2 px-3.5 font-medium text-slate-900">
                              {entry.documentName}
                            </td>
                            <td className="py-2 px-3.5 font-mono text-slate-600">
                              {entry.revision || 'Tidak tercantum'}
                            </td>
                            <td className="py-2 px-3.5 font-mono text-slate-600">
                              {entry.page}
                            </td>
                            <td className="py-2 px-3.5 font-mono font-semibold text-red-800 tabular-nums">
                              {entry.value}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {conflict.warning && (
                    <p className="px-3.5 py-2 text-xs text-red-900 bg-red-50/40 border-t border-red-100">
                      {conflict.warning}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* A. JAWABAN */}
      <section className="space-y-2">
        <h3 className="text-xs font-bold tracking-wider text-[#0f213d] uppercase">
          A. Jawaban
        </h3>
        <div className="p-4 rounded-lg bg-white border border-slate-200 text-[15px] leading-relaxed text-slate-900 whitespace-pre-line">
          {result.answer}
        </div>
      </section>

      {/* B. DETAIL ANALISIS */}
      <section className="space-y-2">
        <h3 className="text-xs font-bold tracking-wider text-[#0f213d] uppercase">
          B. Detail Analisis
        </h3>
        <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm leading-relaxed text-slate-800 space-y-3">
          <p className="whitespace-pre-line">{result.analysisDetail}</p>

          {result.deterministicCalculations.length > 0 && (
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0f213d]">
                <Calculator className="w-3.5 h-3.5 text-teal-700" />
                <span>Konversi Satuan Deterministik (System Logic)</span>
              </div>
              <div className="overflow-x-auto bg-white border border-slate-200 rounded-md">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3 font-semibold">Parameter</th>
                      <th className="py-2 px-3 font-semibold">Nilai Dokumen</th>
                      <th className="py-2 px-3 font-semibold">Hasil Konversi</th>
                      <th className="py-2 px-3 font-semibold">Rumus</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.deterministicCalculations.map((calc, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 text-slate-800">{calc.label}</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-900 font-medium">
                          {calc.originalValue}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-teal-800 font-semibold">
                          {calc.convertedValue}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-500">{calc.formula}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* C. REFERENSI */}
      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <BookOpen className="w-3.5 h-3.5 text-teal-700" />
          <h3 className="text-xs font-bold tracking-wider text-[#0f213d] uppercase">
            C. Referensi
          </h3>
        </div>
        {result.references.length === 0 ? (
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
            Tidak ada referensi dokumen yang mendukung jawaban.
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3.5 font-semibold">Nama Dokumen</th>
                  <th className="py-2.5 px-3.5 font-semibold">Nomor Revisi</th>
                  <th className="py-2.5 px-3.5 font-semibold">Halaman / Lokasi</th>
                  <th className="py-2.5 px-3.5 font-semibold">Bab / Subbab</th>
                  <th className="py-2.5 px-3.5 font-semibold">Nomor Tabel</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.references.map((ref, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3.5 font-medium text-slate-900">
                      {ref.documentName}
                    </td>
                    <td className="py-2.5 px-3.5 font-mono tabular-nums text-slate-700">
                      {ref.revision || 'Tidak tercantum'}
                    </td>
                    <td className="py-2.5 px-3.5 font-mono tabular-nums text-slate-800">
                      {ref.page}
                    </td>
                    <td className="py-2.5 px-3.5 text-slate-700">
                      {ref.section || 'Tidak tercantum'}
                    </td>
                    <td className="py-2.5 px-3.5 font-mono text-slate-700">
                      {ref.tableNumber || 'Tidak tercantum'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* D. KUTIPAN SUMBER */}
      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <Quote className="w-3.5 h-3.5 text-teal-700" />
          <h3 className="text-xs font-bold tracking-wider text-[#0f213d] uppercase">
            D. Kutipan Sumber
          </h3>
        </div>
        {result.quotes.length === 0 ? (
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
            Tidak ada kutipan sumber yang tersedia.
          </div>
        ) : (
          <div className="space-y-3">
            {result.quotes.map((q, idx) => (
              <blockquote
                key={idx}
                className="p-4 rounded-lg bg-white border border-slate-200 space-y-2"
              >
                <p className="text-sm font-mono leading-relaxed text-slate-800 whitespace-pre-line">
                  &ldquo;{q.quote}&rdquo;
                </p>
                <footer className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
                  <div>
                    <span className="font-medium text-slate-800">{q.documentName}</span>
                    {q.revision ? (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono">Rev. {q.revision}</span>
                      </>
                    ) : null}
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono">{q.page}</span>
                    {q.section ? (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>{q.section}</span>
                      </>
                    ) : null}
                    {q.tableNumber ? (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono">{q.tableNumber}</span>
                      </>
                    ) : null}
                  </div>
                  <span
                    className={
                      q.verifiedInSource
                        ? 'text-emerald-700 font-medium'
                        : 'text-amber-700 font-medium'
                    }
                  >
                    {q.verifiedInSource
                      ? 'Cocok dengan teks dokumen'
                      : 'Periksa kesesuaian teks asli'}
                  </span>
                </footer>
              </blockquote>
            ))}
          </div>
        )}
      </section>

      {/* E. STATUS INFORMASI */}
      <section className="space-y-2">
        <h3 className="text-xs font-bold tracking-wider text-[#0f213d] uppercase">
          E. Status Informasi
        </h3>
        <div className={`p-4 rounded-lg border ${statusUI.containerClass} space-y-1.5`}>
          <div className="flex items-center gap-2 text-sm font-semibold">
            {statusUI.icon}
            <span>{result.status}</span>
          </div>
          <p className="text-xs leading-relaxed opacity-90">{statusUI.description}</p>
        </div>
      </section>

      {/* System Validation & Human Authority Boundary */}
      <section className="pt-2 border-t border-slate-200 space-y-2.5 text-xs text-slate-600">
        {result.systemValidationNotes.length > 0 && (
          <div className="space-y-1">
            <p className="font-semibold text-slate-700">Catatan Validasi Sistem:</p>
            <ul className="list-disc pl-4 space-y-0.5">
              {result.systemValidationNotes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="p-3 rounded-md bg-slate-100 border border-slate-200 text-slate-700 leading-relaxed">
          <span className="font-semibold text-[#0f213d]">Batas Kewenangan Manusia: </span>
          {result.humanAuthorityNotice}
        </div>
      </section>
    </div>
  );
};
