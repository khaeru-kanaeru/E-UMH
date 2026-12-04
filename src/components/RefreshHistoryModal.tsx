import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  FileSpreadsheet,
  History,
  Printer,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { RefreshHistoryEntry } from '../types/umh';
import {
  exportRefreshHistoryExcel,
  formatRefreshDateTime,
} from '../utils/refreshHistoryExporter';
import { RefreshDiffViewer } from './RefreshDiffViewer';

interface RefreshHistoryModalProps {
  history: RefreshHistoryEntry[];
  onDeleteEntry: (id: string) => void;
  onClearAll: () => void;
  onPrintPdf: (entry: RefreshHistoryEntry) => void;
  onClose: () => void;
}

export function RefreshHistoryModal({
  history,
  onDeleteEntry,
  onClearAll,
  onPrintPdf,
  onClose,
}: RefreshHistoryModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  // null = Full-Modal History List view; non-null = Detail Log View with Sidebar
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return history;
    return history.filter((entry) => {
      const timeStr = formatRefreshDateTime(entry.refreshedAt).toLowerCase();
      const picMatch = entry.responsibleName.toLowerCase().includes(q);
      const timeMatch = timeStr.includes(q);
      const idMatch = entry.id.toLowerCase().includes(q);
      const assyMatch = entry.affectedDiffs.some(
        (d) =>
          d.assyNo.toLowerCase().includes(q) || d.customer.toLowerCase().includes(q)
      );
      return picMatch || timeMatch || idMatch || assyMatch;
    });
  }, [history, searchQuery]);

  const selectedEntry = useMemo(() => {
    if (!selectedId) return null;
    return history.find((e) => e.id === selectedId) ?? null;
  }, [history, selectedId]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-2 sm:p-4 print:hidden">
      <div className="glass-modal w-[96vw] max-w-7xl h-[90vh] rounded-2xl flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {selectedEntry ? (
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke Daftar Riwayat</span>
              </button>
            ) : (
              <div className="w-9 h-9 rounded-xl bg-[#1E3A8A]/10 text-[#1E3A8A] flex items-center justify-center shrink-0">
                <History className="w-4 h-4" />
              </div>
            )}

            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#1E3A8A] truncate">
                {selectedEntry
                  ? `Log Pembaruan · ID: ${selectedEntry.id}`
                  : '変更履歴ログ · Riwayat Perubahan Update Refresh UMH'}
              </p>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {selectedEntry
                  ? `Detail Pembaruan — ${formatRefreshDateTime(selectedEntry.refreshedAt)}`
                  : 'Riwayat & Audit Perubahan UMH'}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {!selectedEntry && history.length > 0 && (
              confirmClearAll ? (
                <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 px-2.5 py-1.5 rounded-xl">
                  <span className="text-xs font-medium text-red-700">
                    Pindahkan semua log ke Recycle Bin?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClearAll(false);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer"
                  >
                    Ya
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Bersihkan Riwayat</span>
                </button>
              )
            )}

            {selectedEntry && (
              <>
                <button
                  type="button"
                  onClick={() => exportRefreshHistoryExcel(selectedEntry)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#047857] text-white text-xs font-semibold hover:bg-[#065F46] transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Export Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPrintPdf(selectedEntry)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1E3A8A] text-white text-xs font-semibold hover:bg-[#172E6E] transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Export PDF</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
              aria-label="Tutup Riwayat Refresh UMH"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* BODY */}
        {history.length === 0 ? (
          <div className="flex-1 flex items-center justify-center p-8 bg-[#f8fafc]">
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 max-w-md text-center space-y-2.5">
              <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                <History className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                Belum Ada Riwayat Refresh UMH
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Setiap kali Anda menjalankan <strong>Refresh UMH on Database Assy</strong>, tanggal,
                waktu, nama penanggung jawab, serta detail perubahan per Assy, proses, dan sub-step
                akan tercatat otomatis di sini dan siap diekspor ke Excel maupun PDF.
              </p>
            </div>
          </div>
        ) : !selectedEntry ? (
          /* VIEW 1: FULL-MODAL LIST OF REFRESH HISTORY ENTRIES */
          <div className="flex-1 min-h-0 flex flex-col bg-[#f8fafc]">
            {/* Search & Count Toolbar */}
            <div className="px-6 py-3.5 bg-white border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <div className="text-xs text-slate-600">
                Menampilkan{' '}
                <strong className="font-mono-num text-slate-900">
                  {filteredHistory.length}
                </strong>{' '}
                dari{' '}
                <strong className="font-mono-num text-slate-900">{history.length}</strong> log
                riwayat perubahan. Klik salah satu baris untuk membuka detail per Assy &amp; step.
              </div>

              <div className="relative w-full sm:w-80">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari PIC, Assy No, Customer, tanggal, ID..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
                />
              </div>
            </div>

            {/* Full-Width History List Table */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6">
              {filteredHistory.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center text-xs text-slate-500">
                  Tidak ada riwayat yang cocok dengan pencarian &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs min-w-[760px]">
                      <thead>
                        <tr className="bg-slate-900 text-white text-[11px] font-semibold">
                          <th className="py-3 px-4">Tanggal &amp; Waktu</th>
                          <th className="py-3 px-4">ID Log</th>
                          <th className="py-3 px-4">Penanggung Jawab (PIC)</th>
                          <th className="py-3 px-4 text-center">Assy Terdampak</th>
                          <th className="py-3 px-4">Daftar Assy yang Berubah</th>
                          <th className="py-3 px-4 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/80">
                        {filteredHistory.map((entry) => {
                          const isConfirming = confirmDeleteId === entry.id;
                          const previewAssys = entry.affectedDiffs.slice(0, 4);
                          const remainingCount = Math.max(
                            0,
                            entry.affectedDiffs.length - previewAssys.length
                          );

                          return (
                            <tr
                              key={entry.id}
                              onClick={() => {
                                setSelectedId(entry.id);
                                setConfirmDeleteId(null);
                              }}
                              className="hover:bg-blue-50/50 transition-colors cursor-pointer group"
                            >
                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5 font-mono-num font-bold text-slate-900">
                                  <CalendarClock className="w-3.5 h-3.5 text-[#1E3A8A] shrink-0" />
                                  <span>{formatRefreshDateTime(entry.refreshedAt)}</span>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 font-mono-num text-slate-500 whitespace-nowrap">
                                {entry.id}
                              </td>
                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                  <UserCheck className="w-3.5 h-3.5 text-[#047857] shrink-0" />
                                  <span>{entry.responsibleName}</span>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-center whitespace-nowrap font-mono-num">
                                <span
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                                    entry.affectedAssyCount > 0
                                      ? 'bg-emerald-50 text-[#047857] border border-emerald-200'
                                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                                  }`}
                                >
                                  {entry.affectedAssyCount} / {entry.totalSelectedCount} Assy
                                </span>
                              </td>
                              <td className="py-3.5 px-4">
                                {entry.affectedDiffs.length === 0 ? (
                                  <span className="text-slate-400 italic">
                                    Tidak ada perubahan nilai
                                  </span>
                                ) : (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {previewAssys.map((d) => (
                                      <span
                                        key={d.assyId}
                                        className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-mono-num text-[11px] font-semibold text-slate-700"
                                      >
                                        {d.assyNo}
                                      </span>
                                    ))}
                                    {remainingCount > 0 && (
                                      <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#1E3A8A] font-mono-num text-[11px] font-semibold">
                                        +{remainingCount} lainnya
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td
                                className="py-3.5 px-4 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => exportRefreshHistoryExcel(entry)}
                                    className="p-1.5 rounded-lg border border-slate-200 bg-white text-[#047857] hover:bg-emerald-50 transition-colors cursor-pointer"
                                    title="Export Excel log ini"
                                  >
                                    <FileSpreadsheet className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onPrintPdf(entry)}
                                    className="p-1.5 rounded-lg border border-slate-200 bg-white text-[#1E3A8A] hover:bg-blue-50 transition-colors cursor-pointer"
                                    title="Export PDF log ini"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </button>

                                  {isConfirming ? (
                                    <div className="inline-flex items-center gap-1 ml-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onDeleteEntry(entry.id);
                                          setConfirmDeleteId(null);
                                        }}
                                        className="px-2 py-1 rounded-lg bg-red-600 text-white text-[10px] font-semibold hover:bg-red-700 cursor-pointer"
                                      >
                                        Ke Bin
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="px-1.5 py-1 rounded-lg bg-slate-200 text-slate-700 text-[10px] cursor-pointer"
                                      >
                                        Batal
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(entry.id)}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                                      title="Pindahkan ke Recycle Bin"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedId(entry.id);
                                      setConfirmDeleteId(null);
                                    }}
                                    className="inline-flex items-center gap-1 ml-1 px-2.5 py-1.5 rounded-lg bg-slate-900 group-hover:bg-[#1E3A8A] text-white text-[11px] font-semibold transition-colors cursor-pointer"
                                  >
                                    <span>Buka</span>
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* VIEW 2: SELECTED LOG DETAIL WITH SIDEBAR (ASSY & STEP) + MAIN RIGHT TABLE */
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Compact Metadata Strip */}
            <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#047857]">
                  <CheckCircle2 className="w-4 h-4" />
                  Log Tersimpan
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-mono-num text-slate-700">
                  <CalendarClock className="w-3.5 h-3.5 text-slate-400" />
                  {formatRefreshDateTime(selectedEntry.refreshedAt)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-slate-700">
                  <UserCheck className="w-3.5 h-3.5 text-[#1E3A8A]" />
                  PIC: <strong className="text-slate-900">{selectedEntry.responsibleName}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Terdampak:{' '}
                  <strong className="font-mono-num text-[#047857]">
                    {selectedEntry.affectedAssyCount} / {selectedEntry.totalSelectedCount} Assy
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Tetap:{' '}
                  <strong className="font-mono-num text-slate-700">
                    {selectedEntry.unaffectedAssyCount} Assy
                  </strong>
                </span>
              </div>

              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E3A8A] hover:underline cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke Daftar Riwayat Perubahan</span>
              </button>
            </div>

            {/* Sidebar + Right Main Substep Diff Viewer */}
            <div className="flex-1 min-h-0 flex overflow-hidden">
              <RefreshDiffViewer
                diffs={selectedEntry.affectedDiffs}
                processedCount={selectedEntry.totalSelectedCount}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
