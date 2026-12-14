import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Hash,
  History,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Star,
  Trash2,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import { resolveDifficultyPercentage } from '../data/cotMasterV2';
import {
  getAllowanceModeLabel,
  getAllowSecForMode,
  getEffectiveLot,
  getVariantResult,
} from '../engine/umhCalculator';
import { AssyInputPayload, AssyRecord } from '../types/umh';
import { ExcelLayoutMode, exportUmhExcel } from '../utils/excelExporter';
import { validateAndSanitizeAssyPayloads } from '../utils/excelParser';
import { exportSingleAssyPdf, PdfLayoutMode } from '../utils/pdfExporter';

import { ActionMenu } from './ActionMenu';
import { BatchExportModal } from './BatchExportModal';

interface DatabaseAssyViewProps {
  records: AssyRecord[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  isLoadingPage: boolean;
  onNextPage: () => void;
  onPrevPage: () => void;
  onFirstPage: () => void;
  onFetchAllRecords?: () => Promise<AssyRecord[]>;
  allSearchableRecords?: AssyRecord[];
  onEnsureFullRecord?: (record: AssyRecord) => Promise<AssyRecord>;
  onEnsureFullRecords?: (records: AssyRecord[]) => Promise<AssyRecord[]>;
  difficultyMatrix?: number[][];
  hasPendingMasterChanges: boolean;
  refreshHistoryCount: number;
  manualEditHistoryCount?: number;
  recycleBinCount: number;
  isCloudActive: boolean;
  externalNotice?: string | null;
  onDismissExternalNotice?: () => void;
  onOpenRefreshModal: () => void;
  onOpenHistoryModal: () => void;
  onOpenManualEditHistory?: () => void;
  onOpenRecycleBin: () => void;
  onOpenDetail: (record: AssyRecord) => void;
  onOpenDailySummaryPdf?: (records: AssyRecord[]) => void;
  onOpenSinglePdfPreview?: (record: AssyRecord) => void;
  onDeleteRecord: (id: string) => void;
  onImportJson: (payloads: AssyInputPayload[]) => void;
  onStartWizard: () => void;
}

export function DatabaseAssyView({
  records,
  pageNumber,
  pageSize,
  totalCount,
  hasNextPage,
  hasPrevPage,
  isLoadingPage,
  onNextPage,
  onPrevPage,
  onFirstPage,
  onFetchAllRecords,
  allSearchableRecords,
  onEnsureFullRecord,
  onEnsureFullRecords,
  difficultyMatrix,
  hasPendingMasterChanges,
  refreshHistoryCount,
  manualEditHistoryCount = 0,
  recycleBinCount,
  isCloudActive,
  externalNotice,
  onDismissExternalNotice,
  onOpenRefreshModal,
  onOpenHistoryModal,
  onOpenManualEditHistory,
  onOpenRecycleBin,
  onOpenDetail,
  onOpenSinglePdfPreview,
  onDeleteRecord,
  onImportJson,
  onStartWizard,
}: DatabaseAssyViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingDeleteRecord, setPendingDeleteRecord] = useState<AssyRecord | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchRecords, setBatchRecords] = useState<AssyRecord[] | null>(null);
  const [isBulkLoading, setIsBulkLoading] = useState(false);
  const [roundDecimals, setRoundDecimals] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const effectiveTotalCount = Math.max(totalCount, records.length);
  const totalPages = Math.max(1, Math.ceil(effectiveTotalCount / Math.max(1, pageSize)));
  const startItemIdx = records.length === 0 ? 0 : (pageNumber - 1) * pageSize + 1;
  const endItemIdx = records.length === 0 ? 0 : startItemIdx + records.length - 1;

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return records;
    const pool = allSearchableRecords && allSearchableRecords.length > 0 ? allSearchableRecords : records;
    return pool.filter(
      (r) =>
        r.params.assyNo.toLowerCase().includes(q) ||
        r.params.customer.toLowerCase().includes(q) ||
        (r.createdByName || '').toLowerCase().includes(q)
    );
  }, [records, allSearchableRecords, searchQuery]);

  const fetchAllOrCurrent = async (): Promise<AssyRecord[]> => {
    if (onFetchAllRecords && (effectiveTotalCount > records.length || records.some((r) => r._isCatalogStub))) {
      setIsBulkLoading(true);
      try {
        return await onFetchAllRecords();
      } finally {
        setIsBulkLoading(false);
      }
    }
    return records;
  };

  const ensureFullMany = async (list: AssyRecord[]): Promise<AssyRecord[]> => {
    if (!onEnsureFullRecords || !list.some((r) => r._isCatalogStub)) return list;
    setIsBulkLoading(true);
    try {
      return await onEnsureFullRecords(list);
    } finally {
      setIsBulkLoading(false);
    }
  };

  const handleBackupJson = async () => {
    const allRecs = await fetchAllOrCurrent();
    const cleanPayloads = allRecs.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      createdByUid: r.createdByUid,
      createdByName: r.createdByName,
      createdByEmail: r.createdByEmail,
      updatedByUid: r.updatedByUid,
      updatedByName: r.updatedByName,
      updatedByEmail: r.updatedByEmail,
      params: r.params,
      assemblyComponents: r.assemblyComponents,
      partList: r.partList,
      ppcsList: r.ppcsList,
      assemblyCotList: r.assemblyCotList,
      terminalRatios: r.terminalRatios,
    }));
    const blob = new Blob([JSON.stringify(cleanPayloads, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `UMH_Database_Assy_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback(`Backup JSON (${cleanPayloads.length} Assy) berhasil diunduh.`);
    setTimeout(() => setFeedback(null), 3500);
  };

  const activeSelectedIds = useMemo(() => {
    const pool = allSearchableRecords && allSearchableRecords.length > 0 ? allSearchableRecords : records;
    const validIdSet = new Set(pool.map((r) => r.id));
    const next = new Set<string>();
    selectedIds.forEach((id) => {
      if (validIdSet.has(id)) next.add(id);
    });
    return next;
  }, [records, allSearchableRecords, selectedIds]);

  const selectedRecords = useMemo(() => {
    const pool = allSearchableRecords && allSearchableRecords.length > 0 ? allSearchableRecords : records;
    return pool.filter((r) => activeSelectedIds.has(r.id));
  }, [records, allSearchableRecords, activeSelectedIds]);

  const allFilteredSelected =
    filteredRecords.length > 0 &&
    filteredRecords.every((r) => activeSelectedIds.has(r.id));

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredRecords.forEach((r) => next.delete(r.id));
      } else {
        filteredRecords.forEach((r) => next.add(r.id));
      }
      return next;
    });
  };

  const handleOpenBatchModal = async () => {
    if (allSearchableRecords && allSearchableRecords.length > 0) {
      setBatchRecords(allSearchableRecords);
      setBatchModalOpen(true);
      return;
    }
    const allRecs = await fetchAllOrCurrent();
    setBatchRecords(allRecs);
    setBatchModalOpen(true);
  };

  const handleExportSingleRowExcel = async (rec: AssyRecord, layout: ExcelLayoutMode) => {
    const fullRec = onEnsureFullRecord ? await onEnsureFullRecord(rec) : rec;
    exportUmhExcel(fullRec, fullRec.params.allowanceMode, 'id', difficultyMatrix, layout);
    setFeedback(
      `File Excel ${layout === 'summary' ? 'Ringkas' : 'Lengkap'} untuk ${fullRec.params.assyNo} berhasil diunduh.`
    );
    setTimeout(() => setFeedback(null), 3500);
  };

  const handleExportSingleRowPdf = async (rec: AssyRecord, layout: PdfLayoutMode) => {
    const fullRec = onEnsureFullRecord ? await onEnsureFullRecord(rec) : rec;
    exportSingleAssyPdf(fullRec, fullRec.params.allowanceMode, layout, 'id', difficultyMatrix);
    setFeedback(
      `File PDF ${layout === 'summary' ? 'Ringkas' : 'Lengkap'} untuk ${fullRec.params.assyNo} berhasil diunduh.`
    );
    setTimeout(() => setFeedback(null), 3500);
  };

  const handleRestoreJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      if (file.size === 0) {
        setFeedback('File JSON kosong (0 byte). Restore dibatalkan.');
      } else if (file.size > 35 * 1024 * 1024) {
        setFeedback('Ukuran file JSON melebihi batas aman 35 MB.');
      } else {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const { payloads, skippedCount } = validateAndSanitizeAssyPayloads(parsed);
        if (payloads.length === 0) {
          setFeedback(
            'Format JSON tidak valid atau tidak berisi data Assy yang utuh (restore dibatalkan).'
          );
        } else {
          onImportJson(payloads);
          setFeedback(
            `Berhasil memulihkan ${payloads.length} data Assy dari JSON${
              skippedCount > 0 ? ` (${skippedCount} entri rusak dilewati)` : ''
            }.`
          );
        }
      }
    } catch (err) {
      setFeedback(
        err instanceof Error && err.message.startsWith('Format JSON')
          ? err.message
          : 'Gagal membaca file JSON (file rusak atau format tidak valid).'
      );
    }
    e.target.value = '';
    setTimeout(() => setFeedback(null), 4500);
  };

  return (
    <div className="space-y-5">
      <div className="glass-surface rounded-2xl p-6">
        {/* Tier 1: Page Title & Primary Actions */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#1E3A8A]">
              品番データベース · Riwayat Kalkulasi
            </p>
            <h1 className="text-xl font-bold text-slate-900 mt-0.5">Database Assy</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {isCloudActive
                ? `Tersinkron lintas akun Google di Firebase · Menampilkan maksimal ${pageSize} Assy per halaman (request server).`
                : `Tersimpan di browser lokal · Menampilkan maksimal ${pageSize} Assy per halaman.`}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {effectiveTotalCount > 0 && (
              <button
                type="button"
                onClick={onOpenRefreshModal}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  hasPendingMasterChanges
                    ? 'bg-[#047857] text-white hover:bg-[#065F46] shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-800 hover:bg-slate-50'
                }`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh UMH</span>
              </button>
            )}

            <button
              type="button"
              onClick={onStartWizard}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1E3A8A] text-white text-xs font-semibold hover:bg-[#172E6E] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Assy Baru</span>
            </button>
          </div>
        </div>

        {/* Tier 2: Search & Secondary Utility Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-4">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari Assy No, Customer, atau Penginput (halaman ini)..."
                className="w-full pl-9 pr-8 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A] transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Hapus pencarian"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <span className="hidden sm:inline text-xs text-slate-500 font-mono-num whitespace-nowrap shrink-0">
              {searchQuery.trim()
                ? `${filteredRecords.length} / ${records.length} (Hal ${pageNumber})`
                : `${startItemIdx}–${endItemIdx} / ${effectiveTotalCount} Assy`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setRoundDecimals((prev) => !prev)}
              aria-pressed={roundDecimals}
              title="Hilangkan koma berlebih: Sec tanpa koma (0 desimal) & Hour 2 angka di belakang koma"
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                roundDecimals
                  ? 'bg-[#1E3A8A] border-[#1E3A8A] text-white shadow-xs'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Hash className={`w-3.5 h-3.5 ${roundDecimals ? 'text-white' : 'text-[#1E3A8A]'}`} />
              <span>{roundDecimals ? 'Koma Dihilangkan' : 'Hilangkan Koma'}</span>
            </button>

            <button
              type="button"
              disabled={effectiveTotalCount === 0 || isBulkLoading}
              onClick={() => void handleOpenBatchModal()}
              title="Ekspor gabungan ke arsip ZIP (Excel / PDF)"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isBulkLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1E3A8A]" />
              ) : (
                <FolderArchive className="w-3.5 h-3.5 text-[#1E3A8A]" />
              )}
              <span>
                {selectedRecords.length > 0
                  ? `Export ZIP (${selectedRecords.length})`
                  : 'Export ZIP'}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenHistoryModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-[#1E3A8A]" />
              <span>Riwayat Refresh</span>
              {refreshHistoryCount > 0 && (
                <span className="font-mono-num text-[11px] text-slate-500">
                  · {refreshHistoryCount}
                </span>
              )}
            </button>

            <ActionMenu
              label="Lainnya"
              ariaLabel="Opsi riwayat edit assy, backup, restore, dan recycle bin"
              items={[
                ...(onOpenManualEditHistory
                  ? [
                      {
                        id: 'manual_edit_history',
                        label: 'Riwayat Edit Assy',
                        description: 'Audit perubahan manual per Assy',
                        icon: History,
                        count: manualEditHistoryCount,
                        onClick: onOpenManualEditHistory,
                      },
                    ]
                  : []),
                {
                  id: 'backup_json',
                  label: 'Backup JSON',
                  description: 'Unduh cadangan seluruh data Assy',
                  icon: Download,
                  dividerBefore: Boolean(onOpenManualEditHistory),
                  onClick: () => void handleBackupJson(),
                },
                {
                  id: 'restore_json',
                  label: 'Restore JSON',
                  description: 'Pulihkan data dari file cadangan',
                  icon: Upload,
                  onClick: () => fileInputRef.current?.click(),
                },
                {
                  id: 'recycle_bin',
                  label: 'Buka Recycle Bin',
                  description: 'Lihat & pulihkan data terhapus',
                  icon: Trash2,
                  count: recycleBinCount,
                  dividerBefore: true,
                  onClick: onOpenRecycleBin,
                },
              ]}
            />

            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleRestoreJson}
              className="hidden"
            />
          </div>
        </div>

        {hasPendingMasterChanges && effectiveTotalCount > 0 && (
          <div className="mt-4 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-amber-900">
              <strong className="font-semibold">Perubahan Parameter STD / Auto-Cut List terdeteksi.</strong>{' '}
              Klik <strong>Refresh UMH on Database Assy</strong> untuk memilih Assy yang ingin
              dihitung ulang dan melihat pratinjau perubahannya.
            </div>
            <button
              type="button"
              onClick={onOpenRefreshModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-900 text-white text-xs font-semibold hover:bg-amber-950 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Pilih &amp; Refresh</span>
            </button>
          </div>
        )}

        {externalNotice && (
          <div className="mt-4 px-4 py-2.5 rounded-xl bg-slate-100 border border-slate-200 text-xs font-medium text-slate-800 flex items-center justify-between gap-2">
            <span>{externalNotice}</span>
            {onDismissExternalNotice && (
              <button
                type="button"
                onClick={onDismissExternalNotice}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {feedback && (
          <div className="mt-4 px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-[#047857]">
            {feedback}
          </div>
        )}

        {selectedRecords.length > 0 && (
          <div className="mt-4 px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 flex flex-wrap items-center justify-between gap-3 text-xs text-[#1E3A8A]">
            <span className="font-semibold">
              <span className="font-mono-num">{selectedRecords.length}</span> Assy dipilih untuk ekspor.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleOpenBatchModal()}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#1E3A8A] text-white text-xs font-semibold hover:bg-[#172E6E] cursor-pointer whitespace-nowrap"
              >
                <FolderArchive className="w-3.5 h-3.5" />
                <span>Batch ZIP ({selectedRecords.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
              >
                Batalkan
              </button>
            </div>
          </div>
        )}

        <div className="mt-5">
          {isLoadingPage ? (
            <div className="py-16 text-center border border-slate-200 rounded-2xl bg-slate-50/70 flex flex-col items-center justify-center gap-2.5">
              <Loader2 className="w-6 h-6 animate-spin text-[#1E3A8A]" />
              <p className="text-xs font-semibold text-slate-700">
                Memuat Halaman {pageNumber} (maks. {pageSize} Assy dari server)...
              </p>
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="py-14 text-center border border-dashed border-slate-300 rounded-2xl bg-slate-50/70">
              <p className="text-sm font-semibold text-slate-800">
                {records.length === 0
                  ? 'Belum ada data Assy tersimpan'
                  : 'Tidak ada Assy yang sesuai dengan pencarian'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Gunakan wizard Input / Konfigurasi Assy untuk menghitung Assy baru.
              </p>
              <button
                type="button"
                onClick={onStartWizard}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1E3A8A] text-white text-xs font-semibold hover:bg-[#172E6E] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Input Assy Pertama</span>
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 overflow-x-auto bg-white">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                    <th className="py-3 pl-4 pr-2 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAllFiltered}
                        aria-label="Pilih semua Assy yang tampil"
                        className="w-4 h-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A] cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-4 text-center">Assy Number</th>
                    <th className="py-3 px-4 text-center">Metode &amp; Parameter</th>
                    <th className="py-3 px-6 text-center whitespace-nowrap">CCT</th>
                    <th className="py-3 px-3 text-center whitespace-nowrap border-l border-slate-200/80">
                      REG / SMV
                    </th>
                    <th className="py-3 px-4 text-center whitespace-nowrap border-l border-slate-200/80">
                      Sec
                    </th>
                    <th className="py-3 px-4 text-center whitespace-nowrap border-l border-r border-slate-200/80">
                      Hour
                    </th>
                    <th className="py-3 px-4 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 text-sm">
                  {filteredRecords.map((rec) => {
                    const regCalc = getVariantResult(rec, 'reg');
                    const smvCalc = getVariantResult(rec, 'smv');
                    const regStdSec = regCalc.totalBaseSec;
                    const regAllowSec = getAllowSecForMode(
                      rec.params.allowanceMode,
                      regCalc.totalBaseSec,
                      regCalc.totalAllowByProcessSec,
                      regCalc.totalAllowByFinalSec
                    );
                    const smvStdSec = smvCalc.totalBaseSec;
                    const smvAllowSec = getAllowSecForMode(
                      rec.params.allowanceMode,
                      smvCalc.totalBaseSec,
                      smvCalc.totalAllowByProcessSec,
                      smvCalc.totalAllowByFinalSec
                    );
                    const hasAllowance =
                      (rec.params.allowanceMode !== 'none' &&
                        (rec.params.pfdAllowancePct ?? 0) > 0) ||
                      (rec.params.difficultyRating ?? 0) > 0 ||
                      Math.abs(regAllowSec - regStdSec) > 0.001;
                    const activeRegSec = hasAllowance ? regAllowSec : regStdSec;
                    const activeRegHour = activeRegSec / 3600;
                    const activeSmvSec = hasAllowance ? smvAllowSec : smvStdSec;
                    const activeSmvHour = activeSmvSec / 3600;
                    const isSelected = activeSelectedIds.has(rec.id);

                    return (
                      <tr
                        key={rec.id}
                        onClick={() => onOpenDetail(rec)}
                        title={`Klik untuk membuka preview & detail ${rec.params.assyNo}`}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-50/50 hover:bg-blue-50/80' : 'hover:bg-slate-50/90'
                        }`}
                      >
                        <td
                          className="py-3 pl-4 pr-2 w-10"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectRow(rec.id)}
                            aria-label={`Pilih ${rec.params.assyNo}`}
                            className="w-4 h-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A] cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap align-middle">
                          <div className="font-bold text-slate-900 font-mono-num">
                            {rec.params.assyNo}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                            <span className="font-medium text-slate-700">
                              {rec.params.customer || '-'}
                            </span>
                            {rec.params.allowanceMode !== 'none' &&
                              (rec.params.pfdAllowancePct ?? 0) > 0 && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100/90 border border-amber-300 text-[10px] font-semibold text-amber-900">
                                  <span>PFD</span>
                                  <span className="font-mono-num">
                                    {rec.params.pfdAllowancePct}%
                                  </span>
                                </span>
                              )}
                          </div>
                          {(() => {
                            const rating = rec.params.difficultyRating ?? 0;
                            const pct =
                              rec.calculation.difficultyPct ??
                              resolveDifficultyPercentage(rating);
                            return (
                              <div
                                className="mt-1 inline-flex items-center gap-0.5"
                                title={
                                  rating > 0
                                    ? `Tingkat Kesulitan: ${rating.toFixed(1)} ★ (+${pct.toFixed(2)}%)`
                                    : 'Tingkat Kesulitan: 0 ★'
                                }
                              >
                                {[1, 2, 3, 4, 5].map((starNum) => {
                                  const halfVal = starNum - 0.5;
                                  const isFull = rating >= starNum;
                                  const isHalf = !isFull && rating >= halfVal;
                                  return (
                                    <span
                                      key={starNum}
                                      className="relative inline-flex w-3.5 h-3.5 shrink-0"
                                    >
                                      <Star
                                        className={`w-3.5 h-3.5 ${
                                          isFull
                                            ? 'fill-amber-400 text-amber-500'
                                            : 'fill-slate-200/70 text-slate-300/75'
                                        }`}
                                      />
                                      {isHalf && (
                                        <span className="absolute inset-y-0 left-0 w-1/2 overflow-hidden pointer-events-none">
                                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                                        </span>
                                      )}
                                    </span>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 align-middle">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
                            <span className="font-medium text-slate-800">
                              {getAllowanceModeLabel(rec.params.allowanceMode, 'short')}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-600">
                              LOT{' '}
                              <span className="font-mono-num font-semibold text-slate-800">
                                {getEffectiveLot(rec.params.lot)}
                              </span>
                            </span>
                          </div>
                          {(rec.createdByName || rec.updatedByName) && (
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <UserIcon className="w-3 h-3 text-slate-400" />
                                <span>{rec.createdByName || '-'}</span>
                              </span>
                              {rec.updatedByName && rec.updatedByName !== rec.createdByName && (
                                <span className="text-slate-400">
                                  · Edit: {rec.updatedByName}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-6 text-center font-mono-num text-slate-700 align-middle whitespace-nowrap">
                          {rec.params.masterCct}
                        </td>

                        {/* Kolom Patokan REG / SMV (Atas-Bawah Menyatu dengan Sec & Hour) */}
                        <td className="p-0 align-middle border-l border-slate-200/80 whitespace-nowrap">
                          <div className="grid grid-rows-2 divide-y divide-slate-200/70">
                            <div className="h-9 px-3 bg-blue-50/70 flex items-center justify-center">
                              <span className="text-xs font-bold font-mono-num text-[#1E3A8A]">
                                REG
                              </span>
                            </div>
                            <div className="h-9 px-3 bg-emerald-50/70 flex items-center justify-center">
                              <span className="text-xs font-bold font-mono-num text-[#047857]">
                                SMV
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Kolom Sec (Atas: REG bg biru pudar, Bawah: SMV bg hijau pudar) */}
                        <td className="p-0 align-middle border-l border-slate-200/80 font-mono-num whitespace-nowrap">
                          <div className="grid grid-rows-2 divide-y divide-slate-200/70">
                            <div className="h-9 px-3.5 bg-blue-50/70 flex items-center justify-end">
                              <span
                                className="inline-flex items-center gap-1 font-semibold text-[#1E3A8A]"
                                title={
                                  hasAllowance
                                    ? 'REG Allow Sec (Allowance sudah diisi)'
                                    : 'REG Std Sec (Allowance belum diisi)'
                                }
                              >
                                <span>
                                  {roundDecimals
                                    ? Math.round(activeRegSec).toString()
                                    : activeRegSec.toFixed(2)}
                                </span>
                                <span className="text-[10px] font-normal text-slate-500">
                                  sec
                                </span>
                              </span>
                            </div>
                            <div className="h-9 px-3.5 bg-emerald-50/70 flex items-center justify-end">
                              <span
                                className="inline-flex items-center gap-1 font-semibold text-[#047857]"
                                title={
                                  hasAllowance
                                    ? 'SMV Allow Sec (Allowance sudah diisi)'
                                    : 'SMV Std Sec (Allowance belum diisi)'
                                }
                              >
                                <span>
                                  {roundDecimals
                                    ? Math.round(activeSmvSec).toString()
                                    : activeSmvSec.toFixed(2)}
                                </span>
                                <span className="text-[10px] font-normal text-slate-500">
                                  sec
                                </span>
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Kolom Hour (Atas: REG bg biru pudar, Bawah: SMV bg hijau pudar) */}
                        <td className="p-0 align-middle border-l border-r border-slate-200/80 font-mono-num whitespace-nowrap">
                          <div className="grid grid-rows-2 divide-y divide-slate-200/70">
                            <div className="h-9 px-3.5 bg-blue-50/70 flex items-center justify-end">
                              <span
                                className="inline-flex items-center gap-1 font-semibold text-[#1E3A8A]"
                                title={
                                  hasAllowance
                                    ? 'REG Allow Hour (Allowance sudah diisi)'
                                    : 'REG Std Hour (Allowance belum diisi)'
                                }
                              >
                                <span>
                                  {roundDecimals
                                    ? activeRegHour.toFixed(2)
                                    : activeRegHour.toFixed(4)}
                                </span>
                                <span className="text-[10px] font-normal text-slate-500">
                                  hour
                                </span>
                              </span>
                            </div>
                            <div className="h-9 px-3.5 bg-emerald-50/70 flex items-center justify-end">
                              <span
                                className="inline-flex items-center gap-1 font-semibold text-[#047857]"
                                title={
                                  hasAllowance
                                    ? 'SMV Allow Hour (Allowance sudah diisi)'
                                    : 'SMV Std Hour (Allowance belum diisi)'
                                }
                              >
                                <span>
                                  {roundDecimals
                                    ? activeSmvHour.toFixed(2)
                                    : activeSmvHour.toFixed(4)}
                                </span>
                                <span className="text-[10px] font-normal text-slate-500">
                                  hour
                                </span>
                              </span>
                            </div>
                          </div>
                        </td>

                        <td
                          className="py-0 px-3 text-center whitespace-nowrap align-middle"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-center gap-1">
                            <div className="grid grid-rows-2 divide-y divide-slate-200/70">
                              <div className="h-9 flex items-center justify-center">
                                <ActionMenu
                                  compact
                                  fixedPosition
                                  label="PDF"
                                  menuWidthClass="w-60"
                                  ariaLabel={`Unduh PDF untuk ${rec.params.assyNo}`}
                                  triggerIcon={FileText}
                                  triggerIconClassName="text-[#1E3A8A]"
                                  triggerClassName="inline-flex items-center justify-center gap-1 px-2 py-1 rounded text-xs font-bold font-mono-num text-[#1E3A8A] hover:bg-blue-50/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                  items={[
                                    {
                                      id: 'pdf_summary',
                                      label: 'PDF Ringkas',
                                      description: '1 halaman A4 rekap 21 proses',
                                      icon: FileText,
                                      iconClassName: 'text-[#1E3A8A]',
                                      onClick: () => void handleExportSingleRowPdf(rec, 'summary'),
                                    },
                                    {
                                      id: 'pdf_detailed',
                                      label: 'PDF Lengkap',
                                      description: '21 proses + seluruh rincian sub-step',
                                      icon: FileText,
                                      iconClassName: 'text-[#1E3A8A]',
                                      onClick: () => void handleExportSingleRowPdf(rec, 'detailed'),
                                    },
                                  ]}
                                />
                              </div>

                              <div className="h-9 flex items-center justify-center">
                                <ActionMenu
                                  compact
                                  fixedPosition
                                  label="XLS"
                                  menuWidthClass="w-60"
                                  ariaLabel={`Unduh Excel untuk ${rec.params.assyNo}`}
                                  triggerIcon={FileSpreadsheet}
                                  triggerIconClassName="text-[#047857]"
                                  triggerClassName="inline-flex items-center justify-center gap-1 px-2 py-1 rounded text-xs font-bold font-mono-num text-[#047857] hover:bg-emerald-50/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                  items={[
                                    {
                                      id: 'excel_summary',
                                      label: 'Excel Ringkas',
                                      description: 'Rekap 21 proses REG & SMV',
                                      icon: FileSpreadsheet,
                                      iconClassName: 'text-[#047857]',
                                      onClick: () => void handleExportSingleRowExcel(rec, 'summary'),
                                    },
                                    {
                                      id: 'excel_detailed',
                                      label: 'Excel Lengkap',
                                      description: 'Rekap + rincian seluruh sub-step',
                                      icon: FileSpreadsheet,
                                      iconClassName: 'text-[#047857]',
                                      onClick: () => void handleExportSingleRowExcel(rec, 'detailed'),
                                    },
                                  ]}
                                />
                              </div>
                            </div>

                            <ActionMenu
                              compact
                              kebabVertical
                              fixedPosition
                              menuWidthClass="w-60"
                              ariaLabel={`Opsi lainnya untuk ${rec.params.assyNo}`}
                              items={[
                                ...(onOpenSinglePdfPreview
                                  ? [
                                      {
                                        id: 'preview_pdf',
                                        label: 'Pratinjau Cetak PDF',
                                        description: 'Buka tampilan cetak & ubah layout',
                                        icon: Printer,
                                        iconClassName: 'text-[#1E3A8A]',
                                        onClick: () => onOpenSinglePdfPreview(rec),
                                      },
                                    ]
                                  : []),
                                {
                                  id: 'delete_assy',
                                  label: 'Hapus ke Recycle Bin',
                                  description: 'Pindahkan Assy ini ke sampah',
                                  icon: Trash2,
                                  danger: true,
                                  dividerBefore: Boolean(onOpenSinglePdfPreview),
                                  onClick: () => setPendingDeleteRecord(rec),
                                },
                              ]}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Server-Side Pagination Controls (33 items/page) */}
          {(effectiveTotalCount > 0 || pageNumber > 1) && (
            <div className="mt-4 pt-3.5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="text-slate-600 font-mono-num">
                Menampilkan{' '}
                <strong className="text-slate-900">
                  {startItemIdx}–{endItemIdx}
                </strong>{' '}
                dari <strong className="text-slate-900">{effectiveTotalCount}</strong> Assy ·
                Halaman <strong className="text-slate-900">{pageNumber}</strong> / {totalPages} (
                {pageSize}/halaman)
              </div>

              <div className="flex items-center gap-2">
                {pageNumber > 2 && (
                  <button
                    type="button"
                    disabled={isLoadingPage}
                    onClick={() => {
                      setSelectedIds(new Set());
                      onFirstPage();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    Hal 1
                  </button>
                )}
                <button
                  type="button"
                  disabled={!hasPrevPage || isLoadingPage}
                  onClick={() => {
                    setSelectedIds(new Set());
                    onPrevPage();
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Sebelumnya</span>
                </button>
                <button
                  type="button"
                  disabled={!hasNextPage || isLoadingPage}
                  onClick={() => {
                    setSelectedIds(new Set());
                    onNextPage();
                  }}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-[#1E3A8A] text-white text-xs font-semibold hover:bg-[#172E6E] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span>Berikutnya</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {pendingDeleteRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setPendingDeleteRecord(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-600" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">
                  Pindahkan Assy ke Recycle Bin?
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Assy{' '}
                  <strong className="font-mono-num text-slate-900">
                    {pendingDeleteRecord.params.assyNo}
                  </strong>{' '}
                  ({pendingDeleteRecord.params.customer || '-'}) akan dipindahkan ke Recycle Bin.
                  Anda masih dapat memulihkannya kapan saja dari menu Recycle Bin.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingDeleteRecord(null)}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingDeleteRecord;
                  setPendingDeleteRecord(null);
                  onDeleteRecord(target.id);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Ya, Pindahkan ke Recycle Bin</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {batchModalOpen && (
        <BatchExportModal
          records={batchRecords ?? records}
          initialSelectedIds={Array.from(activeSelectedIds)}
          difficultyMatrix={difficultyMatrix}
          onResolveRecords={ensureFullMany}
          onClose={() => {
            setBatchModalOpen(false);
            setBatchRecords(null);
          }}
          onSuccess={(res) => {
            setFeedback(
              `Batch ZIP (${res.zipFileName}) berhasil diunduh: ${res.assyCount} Assy (${
                res.excelCount > 0 ? `${res.excelCount} Excel` : ''
              }${res.excelCount > 0 && res.pdfCount > 0 ? ' + ' : ''}${
                res.pdfCount > 0 ? `${res.pdfCount} PDF` : ''
              }).`
            );
            setTimeout(() => setFeedback(null), 5000);
          }}
        />
      )}
    </div>
  );
}
