import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Languages,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { getAllowanceModeLabel, getEffectiveLot } from '../engine/umhCalculator';
import { AssyRecord, UiLang } from '../types/umh';
import {
  BatchExportFormat,
  BatchExportProgress,
  BatchExportResult,
  exportBatchAssyZip,
} from '../utils/batchExporter';
import { ExcelLayoutMode } from '../utils/excelExporter';
import { PdfLayoutMode } from '../utils/pdfExporter';
import { UI_LANG_OPTIONS } from '../utils/umhTranslator';

const BATCH_LIST_PAGE_SIZE = 33;

interface BatchExportModalProps {
  records: AssyRecord[];
  initialSelectedIds: string[];
  difficultyMatrix?: number[][];
  onResolveRecords?: (selected: AssyRecord[]) => Promise<AssyRecord[]>;
  onClose: () => void;
  onSuccess?: (result: BatchExportResult) => void;
}

export function BatchExportModal({
  records,
  initialSelectedIds,
  difficultyMatrix,
  onResolveRecords,
  onClose,
  onSuccess,
}: BatchExportModalProps) {
  const [scope, setScope] = useState<'all' | 'selected'>(
    initialSelectedIds.length > 0 ? 'selected' : 'all'
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () =>
      new Set(
        initialSelectedIds.length > 0
          ? initialSelectedIds
          : records.map((r) => r.id)
      )
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [listPage, setListPage] = useState(0);
  const [showCustomerPicker, setShowCustomerPicker] = useState(false);

  const [format, setFormat] = useState<BatchExportFormat>('both');
  const [excelLayout, setExcelLayout] = useState<ExcelLayoutMode>('detailed');
  const [pdfLayout, setPdfLayout] = useState<PdfLayoutMode>('summary');
  const [lang, setLang] = useState<UiLang>('id');

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<BatchExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<BatchExportResult | null>(null);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        r.params.assyNo.toLowerCase().includes(q) ||
        (r.params.customer || '').toLowerCase().includes(q)
    );
  }, [records, searchQuery]);

  const totalListPages = Math.max(1, Math.ceil(filteredRecords.length / BATCH_LIST_PAGE_SIZE));
  const safeListPage = Math.min(listPage, totalListPages - 1);

  useEffect(() => {
    setListPage(0);
  }, [searchQuery]);

  const paginatedRecords = useMemo(() => {
    const start = safeListPage * BATCH_LIST_PAGE_SIZE;
    return filteredRecords.slice(start, start + BATCH_LIST_PAGE_SIZE);
  }, [filteredRecords, safeListPage]);

  const customerGroups = useMemo(() => {
    const map = new Map<string, { label: string; ids: string[] }>();
    records.forEach((rec) => {
      const label = (rec.params.customer || '').trim() || '-';
      const key = label.toUpperCase();
      const existing = map.get(key);
      if (existing) {
        existing.ids.push(rec.id);
      } else {
        map.set(key, { label, ids: [rec.id] });
      }
    });
    return Array.from(map.entries())
      .map(([key, info]) => ({ key, ...info }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [records]);

  const targetRecords = useMemo(() => {
    if (scope === 'all') return records;
    return records.filter((r) => selectedIds.has(r.id));
  }, [records, scope, selectedIds]);

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setError(null);
  };

  const handleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredRecords.forEach((r) => next.add(r.id));
      return next;
    });
    setError(null);
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleToggleCustomerGroup = (ids: string[], allChecked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allChecked) {
        ids.forEach((id) => next.delete(id));
      } else {
        ids.forEach((id) => next.add(id));
      }
      return next;
    });
    setError(null);
  };

  const handleStartBatchExport = async () => {
    if (targetRecords.length === 0) {
      setError('Pilih minimal 1 Assy untuk memulai Batch Export.');
      return;
    }

    setBusy(true);
    setError(null);
    setLastResult(null);

    try {
      const resolvedRecords = onResolveRecords
        ? await onResolveRecords(targetRecords)
        : targetRecords;

      const result = await exportBatchAssyZip({
        records: resolvedRecords,
        format,
        excelLayout,
        pdfLayout,
        allowanceStrategy: 'per_assy',
        lang,
        difficultyMatrix,
        onProgress: (p) => setProgress(p),
      });
      setLastResult(result);
      onSuccess?.(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat arsip ZIP.');
    } finally {
      setBusy(false);
    }
  };

  const includeExcel = format === 'excel' || format === 'both';
  const includePdf = format === 'pdf' || format === 'both';
  const totalFilesCount =
    (includeExcel ? targetRecords.length : 0) + (includePdf ? targetRecords.length : 0);

  const progressPct =
    progress && progress.total > 0
      ? progress.phase === 'done'
        ? 100
        : progress.phase === 'zipping'
        ? 95
        : Math.min(92, Math.round((progress.completed / progress.total) * 90))
      : 0;

  const pageStartIdx = filteredRecords.length === 0 ? 0 : safeListPage * BATCH_LIST_PAGE_SIZE + 1;
  const pageEndIdx = Math.min(
    filteredRecords.length,
    (safeListPage + 1) * BATCH_LIST_PAGE_SIZE
  );

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-3 sm:p-4 print:hidden"
      onClick={() => !busy && onClose()}
    >
      <div
        className={`w-full max-h-[92vh] flex flex-col lg:flex-row items-stretch justify-center gap-4 ${
          scope === 'selected' ? 'max-w-[1160px]' : 'max-w-2xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* LEFT CARD: Batch Export ZIP Settings */}
        <div
          className={`glass-modal flex flex-col overflow-hidden rounded-2xl ${
            scope === 'selected' ? 'w-full lg:w-[560px] shrink-0' : 'w-full'
          }`}
        >
          {/* Header */}
          <div className="px-6 py-4 border-b border-slate-200 bg-white flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#1E3A8A] text-white flex items-center justify-center shrink-0">
                <FolderArchive className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 truncate">
                  Batch Export Excel / PDF ke ZIP
                </h2>
                <p className="text-xs text-slate-500">
                  Allowance otomatis mengikuti pengaturan masing-masing Assy.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              aria-label="Tutup modal batch export"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#f8fafc]">
            {/* 1. Scope: All vs Selected */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  1. Pilih Cakupan Assy
                </h3>
                <span className="text-xs font-mono-num font-semibold text-[#1E3A8A]">
                  {targetRecords.length} / {records.length} Assy siap diekspor
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setScope('all');
                    setError(null);
                  }}
                  className={`text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer flex items-center gap-2.5 ${
                    scope === 'all'
                      ? 'border-[#1E3A8A] bg-blue-50/70 ring-2 ring-[#1E3A8A]/15'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      scope === 'all'
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {scope === 'all' && <Check className="w-2.5 h-2.5" />}
                  </span>
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Unduh Semua Assy ({records.length})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Seluruh Assy di Database Assy.
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setScope('selected');
                    setError(null);
                  }}
                  className={`text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer flex items-center gap-2.5 ${
                    scope === 'selected'
                      ? 'border-[#1E3A8A] bg-blue-50/70 ring-2 ring-[#1E3A8A]/15'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      scope === 'selected'
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {scope === 'selected' && <Check className="w-2.5 h-2.5" />}
                  </span>
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Pilih Assy Tertentu ({selectedIds.size})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Pilih lewat daftar di sebelah kanan.
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {/* 2. Format & Ringkas/Lengkap Selection */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3.5">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                2. Format Output &amp; Tipe Tampilan
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {(
                  [
                    {
                      id: 'excel' as BatchExportFormat,
                      title: 'Excel (.xlsx)',
                      sub: 'Subfolder Excel/',
                      icon: FileSpreadsheet,
                      accent: 'text-[#047857]',
                    },
                    {
                      id: 'pdf' as BatchExportFormat,
                      title: 'PDF (.pdf)',
                      sub: 'Subfolder PDF/',
                      icon: FileText,
                      accent: 'text-[#1E3A8A]',
                    },
                    {
                      id: 'both' as BatchExportFormat,
                      title: 'Keduanya',
                      sub: 'Excel/ & PDF/',
                      icon: Archive,
                      accent: 'text-slate-900',
                    },
                  ]
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = format === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={busy}
                      onClick={() => setFormat(opt.id)}
                      className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'border-[#1E3A8A] bg-blue-50/70 ring-2 ring-[#1E3A8A]/15'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Icon className={`w-4 h-4 ${opt.accent}`} />
                        <span
                          className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                            active
                              ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {active && <Check className="w-2.5 h-2.5" />}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-slate-900 mt-2">{opt.title}</div>
                      <div className="text-[11px] font-mono-num text-slate-500 mt-0.5">{opt.sub}</div>
                    </button>
                  );
                })}
              </div>

              {includeExcel && (
                <div className="pt-2.5 border-t border-slate-100 space-y-2">
                  <p className="text-xs font-semibold text-slate-700">Tipe Tampilan File Excel:</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setExcelLayout('summary')}
                      className={`text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
                        excelLayout === 'summary'
                          ? 'border-[#047857] bg-emerald-50/70 ring-2 ring-[#047857]/15'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900">Excel Ringkas</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Sheet Summary rekap 21 proses REG &amp; SMV tanpa rincian sub-step.
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setExcelLayout('detailed')}
                      className={`text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
                        excelLayout === 'detailed'
                          ? 'border-[#047857] bg-emerald-50/70 ring-2 ring-[#047857]/15'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900">Excel Lengkap</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Sheet Summary 21 proses + seluruh sheet rincian sub-step REG &amp; SMV.
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {includePdf && (
                <div className="pt-2.5 border-t border-slate-100 space-y-2">
                  <p className="text-xs font-semibold text-slate-700">Tipe Tampilan File PDF:</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPdfLayout('summary')}
                      className={`text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
                        pdfLayout === 'summary'
                          ? 'border-[#1E3A8A] bg-blue-50/70 ring-2 ring-[#1E3A8A]/15'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900">PDF Ringkas</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        1 halaman A4 Landscape padat berisi tabel rekap 21 item proses (REG &amp; SMV).
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPdfLayout('detailed')}
                      className={`text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
                        pdfLayout === 'detailed'
                          ? 'border-[#1E3A8A] bg-blue-50/70 ring-2 ring-[#1E3A8A]/15'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900">PDF Lengkap</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Menyertakan tabel 21 proses beserta seluruh tabel rincian sub-step aktif REG &amp; SMV.
                      </div>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 3. Language */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
              <label className="block text-xs font-bold text-slate-900 uppercase tracking-wide">
                3. Bahasa Nama Proses
              </label>
              <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200">
                <Languages className="w-3.5 h-3.5 text-slate-500 ml-2 mr-1.5 shrink-0" />
                {UI_LANG_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={busy}
                    onClick={() => setLang(opt.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      lang === opt.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.short}
                  </button>
                ))}
              </div>
              {includePdf && lang === 'jp' && (
                <p className="text-[11px] text-amber-700">
                  Catatan: File Excel memakai label JP; file PDF otomatis memakai label EN agar aksara tidak pecah.
                </p>
              )}
            </div>

            {/* Progress Bar */}
            {busy && progress && (
              <div className="rounded-xl bg-blue-50 border border-blue-200 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-[#1E3A8A]">
                  <span className="inline-flex items-center gap-2 truncate">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span className="truncate">
                      {progress.phase === 'zipping'
                        ? 'Mengompres file ke arsip ZIP...'
                        : `Memproses ${progress.completed + 1} / ${progress.total}: ${progress.currentAssyNo}`}
                    </span>
                  </span>
                  <span className="font-mono-num shrink-0">{progressPct}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-blue-100 overflow-hidden">
                  <div
                    className={`h-full bg-[#1E3A8A] transition-all duration-200 ${
                      progressPct >= 100
                        ? 'w-full'
                        : progressPct >= 90
                        ? 'w-11/12'
                        : progressPct >= 80
                        ? 'w-10/12'
                        : progressPct >= 70
                        ? 'w-9/12'
                        : progressPct >= 60
                        ? 'w-7/12'
                        : progressPct >= 50
                        ? 'w-6/12'
                        : progressPct >= 40
                        ? 'w-5/12'
                        : progressPct >= 30
                        ? 'w-4/12'
                        : progressPct >= 20
                        ? 'w-3/12'
                        : progressPct >= 10
                        ? 'w-2/12'
                        : progressPct > 0
                        ? 'w-1/12'
                        : 'w-0'
                    }`}
                  />
                </div>
              </div>
            )}

            {/* Success Banner */}
            {!busy && lastResult && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 flex items-start gap-2.5 text-xs text-[#047857]">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Batch Export ZIP berhasil diunduh!</p>
                  <p className="mt-0.5 font-mono-num text-[11px]">
                    {lastResult.zipFileName} — {lastResult.assyCount} Assy (
                    {lastResult.excelCount > 0 ? `${lastResult.excelCount} Excel` : ''}
                    {lastResult.excelCount > 0 && lastResult.pdfCount > 0 ? ' + ' : ''}
                    {lastResult.pdfCount > 0 ? `${lastResult.pdfCount} PDF` : ''})
                  </p>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                {error}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-3.5 border-t border-slate-200 bg-white flex items-center justify-between gap-3 shrink-0">
            <span className="text-xs text-slate-500 font-mono-num">
              {targetRecords.length} Assy · {totalFilesCount} file dalam ZIP
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={busy || targetRecords.length === 0}
                onClick={() => void handleStartBatchExport()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1E3A8A] text-white text-xs font-semibold hover:bg-[#172E6E] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-xs"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Membuat ZIP...</span>
                  </>
                ) : (
                  <>
                    <FolderArchive className="w-3.5 h-3.5" />
                    <span>Unduh Batch ZIP ({totalFilesCount} File)</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT FLOATING CARD: Paginated Assy Selection List (33 items/page + Pilih Customer) */}
        {scope === 'selected' && (
          <div className="glass-modal w-full lg:w-[560px] flex flex-col overflow-hidden rounded-2xl">
            {/* Right Card Header */}
            <div className="px-5 py-4 border-b border-slate-200 bg-white space-y-3 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Daftar Pilih Assy</h3>
                  <p className="text-[11px] text-slate-500">
                    Paginasi {BATCH_LIST_PAGE_SIZE} item/halaman · Tandai per Assy atau per Customer
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-xs font-mono-num font-bold text-[#1E3A8A]">
                  {selectedIds.size} / {records.length} dipilih
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter Assy No atau Customer..."
                    className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="Hapus pencarian"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy || filteredRecords.length === 0}
                    onClick={handleSelectAllFiltered}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-[11px] font-semibold text-slate-800 hover:bg-slate-200 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    Pilih Semua ({filteredRecords.length})
                  </button>
                  <button
                    type="button"
                    disabled={busy || selectedIds.size === 0}
                    onClick={handleClearSelection}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    Kosongkan
                  </button>
                  <button
                    type="button"
                    disabled={busy || customerGroups.length === 0}
                    onClick={() => setShowCustomerPicker((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      showCustomerPicker
                        ? 'bg-[#1E3A8A] border-[#1E3A8A] text-white'
                        : 'bg-white border-slate-200 text-[#1E3A8A] hover:bg-blue-50/70'
                    }`}
                  >
                    <Building2 className="w-3 h-3" />
                    <span>Pilih Customer</span>
                  </button>
                </div>
              </div>

              {/* Inline Customer Multi-Select Panel */}
              {showCustomerPicker && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#1E3A8A]">
                      Tandai Customer (otomatis pilih semua Assy milik customer tsb):
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCustomerPicker(false)}
                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Tutup
                    </button>
                  </div>
                  <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                    {customerGroups.map((grp) => {
                      const selectedCount = grp.ids.filter((id) => selectedIds.has(id)).length;
                      const allChecked = selectedCount === grp.ids.length && grp.ids.length > 0;
                      const someChecked = selectedCount > 0 && !allChecked;
                      return (
                        <label
                          key={grp.key}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                            allChecked
                              ? 'bg-white border-[#1E3A8A] text-slate-900'
                              : someChecked
                              ? 'bg-white border-blue-300 text-slate-800'
                              : 'bg-white/80 border-slate-200 text-slate-700 hover:bg-white'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={allChecked}
                              ref={(el) => {
                                if (el) el.indeterminate = someChecked;
                              }}
                              disabled={busy}
                              onChange={() => handleToggleCustomerGroup(grp.ids, allChecked)}
                              className="w-3.5 h-3.5 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A] cursor-pointer shrink-0"
                            />
                            <span className="font-semibold truncate">{grp.label}</span>
                          </span>
                          <span className="text-[10px] font-mono-num text-slate-500 shrink-0">
                            {selectedCount}/{grp.ids.length}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Right Card Paginated List (33/page) */}
            <div className="flex-1 overflow-y-auto bg-white divide-y divide-slate-100">
              {paginatedRecords.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  Tidak ada Assy cocok dengan pencarian.
                </div>
              ) : (
                paginatedRecords.map((rec) => {
                  const checked = selectedIds.has(rec.id);
                  return (
                    <label
                      key={rec.id}
                      className={`flex items-center justify-between gap-3 px-4 py-2 text-xs cursor-pointer transition-colors ${
                        checked ? 'bg-blue-50/45' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={busy}
                          onChange={() => toggleItem(rec.id)}
                          className="w-4 h-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A] cursor-pointer shrink-0"
                        />
                        <span className="font-mono-num font-bold text-slate-900 truncate">
                          {rec.params.assyNo}
                        </span>
                        <span className="text-slate-500 truncate">
                          {rec.params.customer || '-'}
                        </span>
                      </span>
                      <span className="text-[11px] font-mono-num text-slate-500 whitespace-nowrap shrink-0">
                        {rec.params.masterCct} CCT · LOT {getEffectiveLot(rec.params.lot)} ·{' '}
                        {getAllowanceModeLabel(rec.params.allowanceMode, 'short')}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            {/* Right Card Client-Side Pagination Footer */}
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs shrink-0">
              <span className="text-[11px] font-mono-num text-slate-600">
                {pageStartIdx}–{pageEndIdx} / {filteredRecords.length} · Hal{' '}
                <strong className="text-slate-900">{safeListPage + 1}</strong>/{totalListPages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy || safeListPage === 0}
                  onClick={() => setListPage((p) => Math.max(0, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Sebelumnya</span>
                </button>
                <button
                  type="button"
                  disabled={busy || safeListPage >= totalListPages - 1}
                  onClick={() => setListPage((p) => Math.min(totalListPages - 1, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1E3A8A] text-white text-[11px] font-semibold hover:bg-[#172E6E] disabled:opacity-40 cursor-pointer"
                >
                  <span>Berikutnya</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
