import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  Languages,
  Layers,
  LayoutDashboard,
  Loader2,
  Printer,
  Save,
  SlidersHorizontal,
  Star,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  DIFFICULTY_ROW_LABELS,
  resolveDifficultyPercentage,
} from '../data/cotMasterV2';
import {
  buildExportRecordForMode,
  calculateUmh,
  extractAutoCutCandidateTerminals,
  getAllowSecForMode,
  getAllowanceModeLabel,
  getEffectiveLot,
  getVariantResult,
} from '../engine/umhCalculator';
import { DuplicateAssyMatch } from '../services/firestoreService';
import {
  AllowanceMode,
  AssyInputPayload,
  AssyRecord,
  AutoCutItem,
  FeederItem,
  ProcessId,
  RefreshHistoryEntry,
  ResultVariant,
  StdDatabase,
  SubStepResult,
  TerminalRatios,
  UiLang,
} from '../types/umh';
import { exportUmhExcel } from '../utils/excelExporter';
import { exportSingleAssyPdf, PdfLayoutMode } from '../utils/pdfExporter';
import { extractSubStepSourceData } from '../utils/substepSourceExtractor';
import {
  translateBasis,
  translateProcessName,
  translateStage,
  translateSubStepName,
  translateSummaryNote,
  UI_LANG_OPTIONS,
} from '../utils/umhTranslator';
import {
  AssyRefreshEventItem,
  AssyRefreshHistoryModal,
} from './AssyRefreshHistoryModal';
import { SubStepSourceModal } from './SubStepSourceModal';

interface AssyDetailModalProps {
  record: AssyRecord;
  isDraftPreview?: boolean;
  duplicateWarning?: DuplicateAssyMatch | null;
  stdDb: StdDatabase;
  autoCutList: AutoCutItem[];
  feederList: FeederItem[];
  refreshHistory?: RefreshHistoryEntry[];
  currentUserName?: string;
  onSaveRecord?: (finalRecord: AssyRecord) => Promise<void> | void;
  onClose: () => void;
  onEdit: (record: AssyRecord) => void;
  onPrintPdf: (
    record: AssyRecord,
    mode: AllowanceMode,
    lang: UiLang,
    layout: PdfLayoutMode
  ) => void;
  onPrintRefreshHistoryPdf?: (entry: RefreshHistoryEntry) => void;
}

const MODAL_LABELS: Record<
  UiLang,
  {
    subtitle: string;
    tabReg: string;
    tabSmv: string;
    baseCycle: string;
    basePlusDiff: string;
    allowanceTitle: string;
    cctCardTitle: string;
    circuitsUnit: string;
    colNo: string;
    colProcess: string;
    colBaseSec: string;
    colAllowSec: string;
    colBaseMin: string;
    colAllowMin: string;
    colBaseHour: string;
    colAllowHour: string;
    colNotes: string;
    subStage: string;
    subName: string;
    subBasis: string;
    subQty: string;
    subRate: string;
    totalLabel: string;
    secUnit: string;
    minUnit: string;
    hrUnit: string;
  }
> = {
  id: {
    subtitle: 'Rincian Proses & Sub-Step UMH',
    tabReg: 'REG (Normal)',
    tabSmv: 'SMV (Tanpa Autocutting)',
    baseCycle: 'Base Cycle (Murni · 0%)',
    basePlusDiff: 'Base + Tingkat Kesulitan',
    allowanceTitle: 'Allowance',
    cctCardTitle: 'Master CCT & Sirkuit PPCS',
    circuitsUnit: 'sirkuit PPCS',
    colNo: 'No',
    colProcess: 'Item Proses (Klik untuk Sub-Step)',
    colBaseSec: 'Base/STD Sec',
    colAllowSec: 'Allow Sec',
    colBaseMin: 'Base/STD Min',
    colAllowMin: 'Allow Min',
    colBaseHour: 'Base/STD Hour',
    colAllowHour: 'Allow Hour',
    colNotes: 'Rincian',
    subStage: 'Tahapan',
    subName: 'Rincian Sub-Step',
    subBasis: 'Basis',
    subQty: 'Qty',
    subRate: 'Rate (s)',
    totalLabel: 'TOTAL KESELURUHAN',
    secUnit: 'dtk',
    minUnit: 'mnt',
    hrUnit: 'jam',
  },
  en: {
    subtitle: 'UMH Process & Sub-Step Breakdown',
    tabReg: 'REG (Standard)',
    tabSmv: 'SMV (No Autocutting)',
    baseCycle: 'Pure Base Cycle (0%)',
    basePlusDiff: 'Base + Difficulty Rating',
    allowanceTitle: 'Allowance',
    cctCardTitle: 'Master CCT & PPCS Circuits',
    circuitsUnit: 'PPCS circuits',
    colNo: 'No',
    colProcess: 'Process Item (Click for Sub-Steps)',
    colBaseSec: 'Base/STD Sec',
    colAllowSec: 'Allow Sec',
    colBaseMin: 'Base/STD Min',
    colAllowMin: 'Allow Min',
    colBaseHour: 'Base/STD Hour',
    colAllowHour: 'Allow Hour',
    colNotes: 'Details',
    subStage: 'Stage',
    subName: 'Sub-Step Detail',
    subBasis: 'Basis',
    subQty: 'Qty',
    subRate: 'Rate (s)',
    totalLabel: 'GRAND TOTAL',
    secUnit: 'sec',
    minUnit: 'min',
    hrUnit: 'hr',
  },
  jp: {
    subtitle: '工程別・細目標準時間詳細',
    tabReg: 'REG（通常計算）',
    tabSmv: 'SMV（自動切断なし）',
    baseCycle: '正味時間 Base (0%)',
    basePlusDiff: 'Base + 難易度補正',
    allowanceTitle: '余裕配分 Allowance',
    cctCardTitle: 'マスターCCT・回路数',
    circuitsUnit: '回路 PPCS',
    colNo: 'No',
    colProcess: '工程名（クリックで細目表示）',
    colBaseSec: 'Base秒',
    colAllowSec: 'Allow秒',
    colBaseMin: 'Base分',
    colAllowMin: 'Allow分',
    colBaseHour: 'Base時間',
    colAllowHour: 'Allow時間',
    colNotes: '備考',
    subStage: '工程区分',
    subName: '細目作業内容',
    subBasis: '換算基準',
    subQty: '数量',
    subRate: '単価(秒)',
    totalLabel: '総合計',
    secUnit: '秒',
    minUnit: '分',
    hrUnit: '時間',
  },
};

function requiresAllowanceInput(mode: AllowanceMode): boolean {
  return mode === 'by_process' || mode === 'by_final';
}

export function AssyDetailModal({
  record,
  isDraftPreview = false,
  duplicateWarning = null,
  stdDb,
  autoCutList,
  feederList,
  refreshHistory = [],
  currentUserName,
  onSaveRecord,
  onClose,
  onEdit,
  onPrintPdf,
  onPrintRefreshHistoryPdf,
}: AssyDetailModalProps) {
  const [workingRecord, setWorkingRecord] = useState<AssyRecord>(record);
  const [hasPendingChanges, setHasPendingChanges] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState<boolean>(false);

  const [activeVariant, setActiveVariant] = useState<ResultVariant>('reg');
  const [activeMode, setActiveMode] = useState<AllowanceMode>(record.params.allowanceMode);
  const [uiLang, setUiLang] = useState<UiLang>('id');
  const [activeNav, setActiveNav] = useState<'overview' | ProcessId>('overview');

  // Sub-modal: Tetapkan Allowance & Tingkat Kesulitan
  const [configModalOpen, setConfigModalOpen] = useState<boolean>(false);
  const [draftMode, setDraftMode] = useState<AllowanceMode>(record.params.allowanceMode);
  const [draftPfdStr, setDraftPfdStr] = useState<string>(
    requiresAllowanceInput(record.params.allowanceMode) && record.params.pfdAllowancePct > 0
      ? String(record.params.pfdAllowancePct)
      : ''
  );
  const [draftDifficulty, setDraftDifficulty] = useState<number>(
    record.params.difficultyRating ?? 0
  );
  const [draftHousingInsertPct, setDraftHousingInsertPct] = useState<number>(
    typeof record.params.housingInsertRatioPct === 'number' &&
      Number.isFinite(record.params.housingInsertRatioPct)
      ? Math.max(0, Math.min(100, record.params.housingInsertRatioPct))
      : 100
  );
  const [draftTerminalRatios, setDraftTerminalRatios] = useState<TerminalRatios>(
    () => ({ ...(record.terminalRatios || {}) })
  );
  const [hoverStar, setHoverStar] = useState<number | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  // Floating Export Method Picker state (for Excel & PDF)
  const [exportPicker, setExportPicker] = useState<{
    target: 'excel' | 'pdf';
    chosenMode: AllowanceMode;
    pdfLayout: PdfLayoutMode;
    overridePctStr: string;
    error: string | null;
  } | null>(null);

  // Floating Source Data Inspector modal state (per-process or per-substep)
  const [sourceInspectTarget, setSourceInspectTarget] = useState<{
    processId: ProcessId;
    processName: string;
    subStep: SubStepResult | null;
  } | null>(null);

  const sourceInspectBundle = useMemo(() => {
    if (!sourceInspectTarget) return null;
    return extractSubStepSourceData({
      record: workingRecord,
      processId: sourceInspectTarget.processId,
      processName: sourceInspectTarget.processName,
      subStep: sourceInspectTarget.subStep,
      variant: activeVariant,
      stdDb,
      feederList,
    });
  }, [sourceInspectTarget, workingRecord, activeVariant, stdDb, feederList]);

  const [assyRefreshHistoryOpen, setAssyRefreshHistoryOpen] = useState<boolean>(false);

  const assyRefreshEvents = useMemo<AssyRefreshEventItem[]>(() => {
    const targetId = workingRecord.id;
    const targetNo = (workingRecord.params.assyNo || '').trim().toUpperCase();
    const list: AssyRefreshEventItem[] = [];
    for (const entry of refreshHistory) {
      const matched = entry.affectedDiffs.find(
        (d) =>
          d.assyId === targetId ||
          (targetNo !== '' && d.assyNo.trim().toUpperCase() === targetNo)
      );
      if (matched) {
        list.push({ entry, diff: matched });
      }
    }
    list.sort(
      (a, b) =>
        new Date(b.entry.refreshedAt).getTime() - new Date(a.entry.refreshedAt).getTime()
    );
    return list;
  }, [refreshHistory, workingRecord.id, workingRecord.params.assyNo]);

  useEffect(() => {
    setWorkingRecord(record);
    setActiveMode(record.params.allowanceMode);
    setHasPendingChanges(false);
    setActiveNav('overview');
    setSourceInspectTarget(null);
    setAssyRefreshHistoryOpen(false);
  }, [record]);

  const difficultyMatrix = stdDb.difficultyMatrix;
  const { params } = workingRecord;
  const effectiveLot = getEffectiveLot(params.lot);
  const difficultyRating = params.difficultyRating ?? 0;
  const difficultyPct =
    workingRecord.calculation.difficultyPct !== undefined
      ? workingRecord.calculation.difficultyPct
      : resolveDifficultyPercentage(difficultyRating, difficultyMatrix);

  const variantCalc = getVariantResult(workingRecord, activeVariant);
  const { totalBaseSec, totalAllowByProcessSec, totalAllowByFinalSec, processes } = variantCalc;
  // Pure Base Cycle (before difficulty rating & before allowance)
  const rawBaseSec =
    typeof variantCalc.rawTotalBaseSec === 'number' && Number.isFinite(variantCalc.rawTotalBaseSec)
      ? variantCalc.rawTotalBaseSec
      : difficultyPct > 0
      ? totalBaseSec / (1 + difficultyPct / 100)
      : totalBaseSec;

  const regCalc = getVariantResult(workingRecord, 'reg');
  const smvCalc = getVariantResult(workingRecord, 'smv');

  const currentTotalAllowSec = getAllowSecForMode(
    activeMode,
    totalBaseSec,
    totalAllowByProcessSec,
    totalAllowByFinalSec
  );

  // Explicit deltas vs Pure Base Cycle
  const diffDeltaSec = totalBaseSec - rawBaseSec;
  const allowDeltaVsRawBaseSec = currentTotalAllowSec - rawBaseSec;

  const L = MODAL_LABELS[uiLang];

  const creatorLabel =
    workingRecord.createdByName || (isDraftPreview ? currentUserName : undefined) || '-';
  const updaterLabel =
    workingRecord.updatedByName && workingRecord.updatedByName !== creatorLabel
      ? workingRecord.updatedByName
      : null;

  const hasUnsavedState = isDraftPreview || hasPendingChanges;

  const handleRequestClose = () => {
    if (isSaving) return;
    if (hasUnsavedState) {
      setShowCancelConfirm(true);
    } else {
      onClose();
    }
  };

  const acCandidateTerminals = useMemo(
    () => extractAutoCutCandidateTerminals(workingRecord.ppcsList || []),
    [workingRecord.ppcsList]
  );

  const openConfigModal = () => {
    setDraftMode(params.allowanceMode);
    setDraftPfdStr(
      requiresAllowanceInput(params.allowanceMode) && params.pfdAllowancePct > 0
        ? String(params.pfdAllowancePct)
        : ''
    );
    setDraftDifficulty(params.difficultyRating ?? 0);
    setDraftHousingInsertPct(
      typeof params.housingInsertRatioPct === 'number' &&
        Number.isFinite(params.housingInsertRatioPct)
        ? Math.max(0, Math.min(100, params.housingInsertRatioPct))
        : 100
    );
    const nextRatios: TerminalRatios = { ...(workingRecord.terminalRatios || {}) };
    acCandidateTerminals.forEach((cand) => {
      if (!(cand.partNo in nextRatios)) {
        nextRatios[cand.partNo] = 100;
      }
    });
    setDraftTerminalRatios(nextRatios);
    setHoverStar(null);
    setConfigError(null);
    setConfigModalOpen(true);
  };

  // Live preview calculation inside the Allowance, Difficulty & Ratio sub-modal
  const configLivePreview = useMemo(() => {
    if (!configModalOpen) return null;
    const pctNum = requiresAllowanceInput(draftMode)
      ? Math.max(0, Number(draftPfdStr) || 0)
      : 0;
    const safeHousingPct = Math.max(0, Math.min(100, Number(draftHousingInsertPct) || 0));
    const nextPayload: AssyInputPayload = {
      id: workingRecord.id,
      createdAt: workingRecord.createdAt,
      updatedAt: workingRecord.updatedAt,
      createdByUid: workingRecord.createdByUid,
      createdByName: workingRecord.createdByName,
      createdByEmail: workingRecord.createdByEmail,
      updatedByUid: workingRecord.updatedByUid,
      updatedByName: workingRecord.updatedByName,
      updatedByEmail: workingRecord.updatedByEmail,
      params: {
        ...workingRecord.params,
        allowanceMode: draftMode,
        pfdAllowancePct: pctNum,
        difficultyRating: draftDifficulty,
        housingInsertRatioPct: safeHousingPct,
      },
      assemblyComponents: workingRecord.assemblyComponents,
      partList: workingRecord.partList,
      ppcsList: workingRecord.ppcsList,
      assemblyCotList: workingRecord.assemblyCotList,
      terminalRatios: draftTerminalRatios,
    };
    const calc = calculateUmh(nextPayload, stdDb, autoCutList, feederList);
    const vCalc = activeVariant === 'smv' && calc.smv ? calc.smv : calc;
    const rawSec = vCalc.rawTotalBaseSec ?? vCalc.totalBaseSec;
    const baseWithDiffSec = vCalc.totalBaseSec;
    const allowSec = getAllowSecForMode(
      draftMode,
      vCalc.totalBaseSec,
      vCalc.totalAllowByProcessSec,
      vCalc.totalAllowByFinalSec
    );
    return {
      nextPayload,
      calc,
      rawSec,
      baseWithDiffSec,
      allowSec,
      diffPct: calc.difficultyPct ?? resolveDifficultyPercentage(draftDifficulty, difficultyMatrix),
    };
  }, [
    configModalOpen,
    draftMode,
    draftPfdStr,
    draftDifficulty,
    draftHousingInsertPct,
    draftTerminalRatios,
    workingRecord,
    stdDb,
    autoCutList,
    feederList,
    activeVariant,
    difficultyMatrix,
  ]);

  const handleApplyConfig = () => {
    if (requiresAllowanceInput(draftMode)) {
      if (
        draftPfdStr.trim() === '' ||
        !Number.isFinite(Number(draftPfdStr)) ||
        Number(draftPfdStr) < 0
      ) {
        setConfigError('Masukkan angka % Allowance PFD terlebih dahulu untuk metode yang dipilih.');
        return;
      }
    }
    if (!configLivePreview) return;

    const updatedRecord: AssyRecord = {
      ...configLivePreview.nextPayload,
      updatedAt: new Date().toISOString(),
      calculation: configLivePreview.calc,
    };
    setWorkingRecord(updatedRecord);
    setActiveMode(draftMode);
    setHasPendingChanges(true);
    setConfigModalOpen(false);
    setConfigError(null);
  };

  const handleSavePrimary = async () => {
    if (!onSaveRecord || isSaving) return;
    setIsSaving(true);
    try {
      const recordToSave: AssyRecord = {
        ...workingRecord,
        updatedAt: new Date().toISOString(),
      };
      await onSaveRecord(recordToSave);
      setHasPendingChanges(false);
      setShowCancelConfirm(false);
    } finally {
      setIsSaving(false);
    }
  };

  const openExportPicker = (target: 'excel' | 'pdf') => {
    setExportPicker({
      target,
      chosenMode: activeMode,
      pdfLayout: 'summary',
      overridePctStr: params.pfdAllowancePct > 0 ? String(params.pfdAllowancePct) : '',
      error: null,
    });
  };

  const previewExportRecord = useMemo(() => {
    if (!exportPicker) return null;
    const pctNum =
      exportPicker.chosenMode === 'none'
        ? 0
        : exportPicker.overridePctStr.trim() === ''
        ? params.pfdAllowancePct || 0
        : Math.max(0, Number(exportPicker.overridePctStr) || 0);
    return buildExportRecordForMode(workingRecord, exportPicker.chosenMode, pctNum);
  }, [exportPicker, workingRecord, params.pfdAllowancePct]);

  const handleConfirmExport = (pdfAction: 'preview' | 'download' = 'preview') => {
    if (!exportPicker) return;
    const needsCustomPct =
      exportPicker.chosenMode !== 'none' &&
      (params.pfdAllowancePct || 0) <= 0 &&
      exportPicker.overridePctStr.trim() === '';
    if (needsCustomPct) {
      setExportPicker((prev) =>
        prev
          ? {
              ...prev,
              error: 'Masukkan angka % Allowance untuk mengekspor dengan metode ini.',
            }
          : null
      );
      return;
    }

    const finalRecord =
      previewExportRecord ?? buildExportRecordForMode(workingRecord, exportPicker.chosenMode);
    if (exportPicker.target === 'excel') {
      exportUmhExcel(finalRecord, exportPicker.chosenMode, uiLang, difficultyMatrix);
    } else if (pdfAction === 'download') {
      exportSingleAssyPdf(
        finalRecord,
        exportPicker.chosenMode,
        exportPicker.pdfLayout,
        uiLang,
        difficultyMatrix
      );
    } else {
      onPrintPdf(finalRecord, exportPicker.chosenMode, uiLang, exportPicker.pdfLayout);
    }
    setExportPicker(null);
  };

  const activeProcessCount = useMemo(
    () => processes.filter((p) => p.baseSec > 0 || p.subSteps.length > 0).length,
    [processes]
  );

  const selectedProcess = useMemo(
    () =>
      activeNav === 'overview'
        ? null
        : processes.find((p) => p.processId === activeNav) ?? null,
    [activeNav, processes]
  );

  const selectedProcessIndex = useMemo(
    () =>
      selectedProcess
        ? processes.findIndex((p) => p.processId === selectedProcess.processId)
        : -1,
    [processes, selectedProcess]
  );

  const regTotalAllowSec = getAllowSecForMode(
    activeMode,
    regCalc.totalBaseSec,
    regCalc.totalAllowByProcessSec,
    regCalc.totalAllowByFinalSec
  );
  const smvTotalAllowSec = getAllowSecForMode(
    activeMode,
    smvCalc.totalBaseSec,
    smvCalc.totalAllowByProcessSec,
    smvCalc.totalAllowByFinalSec
  );

  const renderAllowCell = (
    baseSec: number,
    allowSec: number,
    divisor: number,
    digits: number,
    diffDigits: number,
    unitLabel: string,
    showPct = false
  ) => {
    const allowVal = allowSec / divisor;
    const diffSec = allowSec - baseSec;
    const effPct = baseSec > 0 ? (diffSec / baseSec) * 100 : 0;

    return (
      <div className="flex flex-col items-end">
        <span className="font-mono-num font-bold text-emerald-700">
          {allowVal.toFixed(digits)}
        </span>
        <span className="font-mono-num text-[10px] text-slate-500 whitespace-nowrap leading-tight">
          (+{(diffSec / divisor).toFixed(diffDigits)} {unitLabel})
          {showPct ? ` ${effPct.toFixed(1)}%` : ''}
        </span>
      </div>
    );
  };

  const previewStar = hoverStar !== null ? hoverStar : draftDifficulty;
  const draftDifficultyPct = resolveDifficultyPercentage(draftDifficulty, difficultyMatrix);

  const isAllowanceUnset =
    params.allowanceMode === 'none' || (params.pfdAllowancePct ?? 0) <= 0;
  const isDifficultyUnset = (params.difficultyRating ?? 0) <= 0;
  const needsAllowanceOrDifficultyPrompt =
    (isAllowanceUnset || isDifficultyUnset) && !configModalOpen;
  const promptTitle =
    isAllowanceUnset && isDifficultyUnset
      ? 'Allowance & Kesulitan belum diisi'
      : isAllowanceUnset
      ? 'Allowance belum ditetapkan'
      : 'Tingkat Kesulitan belum diisi';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-2 sm:p-4 print:hidden">
      <div className="glass-modal w-[96vw] h-[94vh] rounded-2xl flex flex-col overflow-hidden">
        {/* Tier 1: Modal Title & Document Actions */}
        <div className="px-6 py-3.5 border-b border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-[#1E3A8A]">{L.subtitle}</span>
              {isDraftPreview && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-[11px] font-semibold text-[#1E3A8A]">
                  Preview Sebelum Simpan
                </span>
              )}
              {!isDraftPreview && hasPendingChanges && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                  Perubahan Belum Disimpan
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span className="truncate">{params.customer || '-'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num whitespace-nowrap">LOT {effectiveLot}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-slate-600 whitespace-nowrap">
                <UserIcon className="w-3 h-3 text-slate-400" />
                <span>Penginput: {creatorLabel}</span>
              </span>
              {updaterLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500 whitespace-nowrap">
                    Diubah: {updaterLabel}
                  </span>
                </>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-mono-num mt-0.5 truncate">
              {params.assyNo}{' '}
              <span className="font-normal text-slate-500 text-sm sm:text-base">
                ({params.customer || '-'})
              </span>
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAssyRefreshHistoryOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:border-blue-200 hover:text-[#1E3A8A] transition-colors cursor-pointer whitespace-nowrap"
              title="Lihat riwayat perubahan refresh UMH khusus Assy ini"
            >
              <History className="w-3.5 h-3.5 text-[#1E3A8A]" />
              <span>Riwayat Refresh</span>
              {assyRefreshEvents.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-md bg-blue-100 text-[#1E3A8A] font-mono-num text-[10px] font-bold">
                  {assyRefreshEvents.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onEdit(workingRecord)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Data</span>
            </button>

            <button
              type="button"
              onClick={() => openExportPicker('excel')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#047857] text-white text-xs font-semibold hover:bg-[#065F46] transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={() => openExportPicker('pdf')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1E3A8A] text-white text-xs font-semibold hover:bg-[#172E6E] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <span className="h-5 w-px bg-slate-200 mx-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={handleRequestClose}
              className="p-2 rounded-xl text-slate-500 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer"
              aria-label="Batalkan / Tutup"
              title={hasUnsavedState ? 'Batalkan operasi (perlu konfirmasi)' : 'Tutup detail'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Duplicate Warning Banner (if Assy No already exists in DB) */}
        {duplicateWarning && (
          <div className="px-6 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center gap-2.5 text-xs text-amber-950 shrink-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Notifikasi Assy Duplikat:</strong> Nomor Assy{' '}
              <strong className="font-mono-num">{duplicateWarning.assyNo}</strong> sudah pernah
              tersimpan di database (Customer: <strong>{duplicateWarning.customer || '-'}</strong>
              {duplicateWarning.createdByName ? (
                <>
                  {' '}· Penginput: <strong>{duplicateWarning.createdByName}</strong>
                </>
              ) : null}
              ). Klik <strong>Edit Data</strong> jika ingin mengubah nomor Assy, atau tetap klik{' '}
              <strong>Konfirmasi &amp; Simpan</strong> jika memang sengaja membuat entri baru.
            </span>
          </div>
        )}

        {/* Tier 2: Clean Calculation Variant (REG / SMV) & Language Controls */}
        <div className="px-6 py-2 border-b border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 border border-slate-200">
            <button
              type="button"
              onClick={() => setActiveVariant('reg')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeVariant === 'reg'
                  ? 'bg-[#1E3A8A] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {L.tabReg}
            </button>
            <button
              type="button"
              onClick={() => setActiveVariant('smv')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeVariant === 'smv'
                  ? 'bg-[#047857] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {L.tabSmv}
            </button>
          </div>

          <div
            className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 border border-slate-200"
            title="Terjemahkan Nama Subproses & Sub-Step"
          >
            <Languages className="w-3.5 h-3.5 text-slate-500 ml-1.5 mr-1 shrink-0" />
            {UI_LANG_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setUiLang(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  uiLang === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.short}
              </button>
            ))}
          </div>
        </div>

        {/* Main Split Workspace: Left Navigation (~1/3) + Right Content Pane (~2/3) */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden bg-[#f8fafc]">
          {/* Left Navigation Sidebar */}
          <aside className="w-full md:w-72 lg:w-[320px] xl:w-[340px] shrink-0 bg-white border-b md:border-b-0 md:border-r border-slate-200 flex flex-col min-h-0 max-h-[36vh] md:max-h-none">
            <div className="p-3 border-b border-slate-100 shrink-0">
              <button
                type="button"
                onClick={() => setActiveNav('overview')}
                className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-2.5 cursor-pointer ${
                  activeNav === 'overview'
                    ? 'bg-[#1E3A8A] border-[#1E3A8A] text-white shadow-xs'
                    : 'bg-slate-50/70 border-slate-200 text-slate-800 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      activeNav === 'overview'
                        ? 'bg-white/15 text-white'
                        : 'bg-blue-50 text-[#1E3A8A]'
                    }`}
                  >
                    <LayoutDashboard className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">
                      {uiLang === 'jp'
                        ? '概要 (Overview)'
                        : uiLang === 'en'
                        ? 'Overview & Summary'
                        : 'Overview & Ringkasan'}
                    </div>
                    <div
                      className={`text-[10px] truncate ${
                        activeNav === 'overview' ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      {uiLang === 'jp'
                        ? '計算結果・方式・難易度・REG/SMV'
                        : uiLang === 'en'
                        ? 'Results, method, difficulty & REG/SMV'
                        : 'Hasil, metode, kesulitan & REG/SMV'}
                    </div>
                  </div>
                </div>
                <span
                  className={`font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                    activeNav === 'overview'
                      ? 'bg-white/15 text-white'
                      : 'bg-white border border-slate-200 text-[#047857]'
                  }`}
                >
                  {(currentTotalAllowSec / 3600).toFixed(4)}
                </span>
              </button>
            </div>

            <div className="px-3.5 pt-2.5 pb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0">
              <span>
                {uiLang === 'jp'
                  ? `工程ステップ (${processes.length})`
                  : uiLang === 'en'
                  ? `Process Steps (${processes.length})`
                  : `Step Item Proses (${processes.length})`}
              </span>
              <span className="font-mono-num text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                {activeProcessCount}{' '}
                {uiLang === 'jp' ? '稼働' : uiLang === 'en' ? 'active' : 'aktif'}
              </span>
            </div>

            <nav
              aria-label="Daftar Step Item Proses"
              className="flex-1 min-h-0 overflow-y-auto px-2.5 pb-3 space-y-1"
            >
              {processes.map((proc) => {
                const allowSec = getAllowSecForMode(
                  activeMode,
                  proc.baseSec,
                  proc.allowByProcessSec,
                  proc.allowByFinalSec
                );
                const isSelected = activeNav === proc.processId;
                const isActiveStep = proc.baseSec > 0 || proc.subSteps.length > 0;
                const displayName = translateProcessName(
                  proc.processId,
                  proc.processName,
                  proc.jpName,
                  uiLang
                );

                return (
                  <button
                    key={proc.processId}
                    type="button"
                    onClick={() => setActiveNav(proc.processId)}
                    className={`w-full text-left px-2.5 py-2 rounded-xl border transition-all flex items-center gap-2.5 cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/90 border-[#1E3A8A]/40 text-slate-900 ring-1 ring-[#1E3A8A]/20'
                        : isActiveStep
                        ? 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200 text-slate-800'
                        : 'bg-transparent border-transparent hover:bg-slate-50 text-slate-400'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-lg text-[11px] font-mono-num font-bold flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-[#1E3A8A] text-white'
                          : isActiveStep
                          ? 'bg-slate-100 text-slate-700'
                          : 'bg-slate-100/60 text-slate-400'
                      }`}
                    >
                      {proc.processId}
                    </span>

                    <div className="flex-1 min-w-0">
                      <div
                        className={`text-xs truncate ${
                          isSelected
                            ? 'font-bold text-[#1E3A8A]'
                            : isActiveStep
                            ? 'font-semibold text-slate-800'
                            : 'font-medium text-slate-400'
                        }`}
                      >
                        {displayName}
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px] font-mono-num mt-0.5">
                        <span
                          className={
                            isActiveStep ? 'text-emerald-700 font-semibold' : 'text-slate-400'
                          }
                        >
                          {allowSec.toFixed(2)} {L.secUnit}
                        </span>
                        {proc.subSteps.length > 0 && (
                          <span className="text-slate-400">
                            · {proc.subSteps.length} sub
                          </span>
                        )}
                      </div>
                    </div>

                    <ChevronRight
                      className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                        isSelected ? 'text-[#1E3A8A] translate-x-0.5' : 'text-slate-300'
                      }`}
                    />
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Right 2/3 Content Pane */}
          <section className="flex-1 min-w-0 min-h-0 overflow-y-auto p-4 sm:p-6">
            {activeNav === 'overview' || !selectedProcess ? (
              <div className="space-y-5 max-w-5xl mx-auto">
                {/* Section 1: KPI Summary Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* Card 1: Pure Base Cycle */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-500">
                        {L.baseCycle} · {activeVariant.toUpperCase()}
                      </p>
                      <span className="text-[10px] font-mono-num px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 font-semibold">
                        Dasar
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between mt-2 gap-2">
                      <span className="text-2xl font-bold font-mono-num text-slate-900">
                        {rawBaseSec.toFixed(2)}s
                      </span>
                      <span className="text-sm font-mono-num font-bold text-slate-700">
                        {(rawBaseSec / 3600).toFixed(4)} UMH
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Sebelum tingkat kesulitan &amp; allowance ({(rawBaseSec / 60).toFixed(2)}{' '}
                      {L.minUnit})
                    </p>
                  </div>

                  {/* Card 2: Base + Tingkat Kesulitan */}
                  <div
                    className={`rounded-2xl border p-4 shadow-xs transition-colors ${
                      difficultyRating > 0
                        ? 'bg-amber-50/60 border-amber-300'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-700">{L.basePlusDiff}</p>
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono-num font-bold text-amber-800 bg-amber-100/80 px-2 py-0.5 rounded-md">
                        <Star
                          className={`w-3 h-3 ${
                            difficultyRating > 0
                              ? 'fill-amber-400 text-amber-500'
                              : 'text-slate-400'
                          }`}
                        />
                        {difficultyRating.toFixed(1)} ★ (+{difficultyPct.toFixed(2)}%)
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between mt-2 gap-2">
                      <span className="text-2xl font-bold font-mono-num text-slate-900">
                        {totalBaseSec.toFixed(2)}s
                      </span>
                      <span className="text-sm font-mono-num font-bold text-slate-800">
                        {(totalBaseSec / 3600).toFixed(4)} UMH
                      </span>
                    </div>
                    <p className="text-[11px] font-mono-num text-amber-900 mt-1">
                      Selisih vs Base: +{diffDeltaSec.toFixed(2)}s (+
                      {(diffDeltaSec / 3600).toFixed(4)} hr)
                    </p>
                  </div>

                  {/* Card 3: Allowance */}
                  <div
                    className={`rounded-2xl border p-4 shadow-xs transition-colors ${
                      activeMode !== 'none'
                        ? 'bg-emerald-50/70 border-emerald-300'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-700">
                        {L.allowanceTitle} · {getAllowanceModeLabel(activeMode, 'short')}
                      </p>
                      <span className="text-[11px] font-mono-num font-bold text-[#047857] bg-emerald-100/80 px-2 py-0.5 rounded-md">
                        {activeMode === 'none' ? '0%' : `+${params.pfdAllowancePct}%`}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between mt-2 gap-2">
                      <span className="text-2xl font-bold font-mono-num text-[#047857]">
                        {currentTotalAllowSec.toFixed(2)}s
                      </span>
                      <span className="text-sm font-mono-num font-bold text-[#047857]">
                        {(currentTotalAllowSec / 3600).toFixed(4)} UMH
                      </span>
                    </div>
                    <p className="text-[11px] font-mono-num text-emerald-800 mt-1">
                      Selisih vs Base: +{allowDeltaVsRawBaseSec.toFixed(2)}s (+
                      {(allowDeltaVsRawBaseSec / 3600).toFixed(4)} hr)
                    </p>
                  </div>

                  {/* Card 4: Master CCT & PPCS */}
                  <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-500">{L.cctCardTitle}</p>
                      <span className="text-[11px] font-mono-num font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                        LOT {effectiveLot}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between mt-2 gap-2">
                      <span className="text-2xl font-bold font-mono-num text-slate-900">
                        {params.masterCct} CCT
                      </span>
                      <span className="text-sm font-mono-num font-semibold text-slate-700">
                        {workingRecord.ppcsList.length} {L.circuitsUnit}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono-num text-slate-500 mt-1">
                      {activeProcessCount} / {processes.length} proses aktif ·{' '}
                      {(currentTotalAllowSec / 60).toFixed(2)} {L.minUnit}
                    </p>
                  </div>
                </div>

                {/* Section 2: REG vs SMV Comparison */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
                  <div className="flex items-center justify-between gap-2 mb-3.5">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Perbandingan Hasil REG vs SMV
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Klik salah satu kartu untuk mengganti mode tampilan tabel proses
                      </p>
                    </div>
                    <span className="text-[11px] font-mono-num font-semibold text-slate-500">
                      Selisih: {(Math.abs(regTotalAllowSec - smvTotalAllowSec) / 3600).toFixed(4)}{' '}
                      UMH
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveVariant('reg')}
                      className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                        activeVariant === 'reg'
                          ? 'bg-blue-50/70 border-[#1E3A8A] ring-1 ring-[#1E3A8A]/20'
                          : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#1E3A8A]">{L.tabReg}</span>
                        {activeVariant === 'reg' && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#1E3A8A] text-white">
                            Aktif
                          </span>
                        )}
                      </div>
                      <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono-num">
                        <div>
                          <div className="text-[10px] text-slate-500">Base</div>
                          <div className="text-xs font-bold text-slate-900">
                            {regCalc.totalBaseSec.toFixed(2)}s
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Allow</div>
                          <div className="text-xs font-bold text-[#047857]">
                            {regTotalAllowSec.toFixed(2)}s
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] text-slate-500">UMH (Hr)</div>
                          <div className="text-xs font-bold text-[#1E3A8A]">
                            {(regTotalAllowSec / 3600).toFixed(4)}
                          </div>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveVariant('smv')}
                      className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                        activeVariant === 'smv'
                          ? 'bg-emerald-50/70 border-[#047857] ring-1 ring-[#047857]/20'
                          : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#047857]">{L.tabSmv}</span>
                        {activeVariant === 'smv' && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#047857] text-white">
                            Aktif
                          </span>
                        )}
                      </div>
                      <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono-num">
                        <div>
                          <div className="text-[10px] text-slate-500">Base</div>
                          <div className="text-xs font-bold text-slate-900">
                            {smvCalc.totalBaseSec.toFixed(2)}s
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Allow</div>
                          <div className="text-xs font-bold text-[#047857]">
                            {smvTotalAllowSec.toFixed(2)}s
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] text-slate-500">UMH (Hr)</div>
                          <div className="text-xs font-bold text-[#047857]">
                            {(smvTotalAllowSec / 3600).toFixed(4)}
                          </div>
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Section 3: Active Method, Difficulty, Insert Ratio & Input Metadata */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Active Calculation Settings */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        Metode Aktif &amp; Parameter Kalkulasi
                      </h3>
                      <button
                        type="button"
                        onClick={openConfigModal}
                        className="text-[11px] font-semibold text-[#1E3A8A] hover:underline cursor-pointer"
                      >
                        Ubah
                      </button>
                    </div>

                    <dl className="divide-y divide-slate-100 text-xs">
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-slate-500">Metode Allowance</dt>
                        <dd className="font-semibold text-slate-900 text-right">
                          {getAllowanceModeLabel(activeMode, 'numbered')}
                        </dd>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-slate-500">Persentase PFD</dt>
                        <dd className="font-mono-num font-bold text-[#047857]">
                          {activeMode === 'none' ? '0%' : `+${params.pfdAllowancePct}%`}
                        </dd>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-slate-500">Tingkat Kesulitan</dt>
                        <dd className="font-mono-num font-bold text-amber-800 flex items-center gap-1">
                          <Star
                            className={`w-3.5 h-3.5 ${
                              difficultyRating > 0
                                ? 'fill-amber-400 text-amber-500'
                                : 'text-slate-400'
                            }`}
                          />
                          <span>
                            {difficultyRating.toFixed(1)} ★ (+{difficultyPct.toFixed(2)}%)
                          </span>
                        </dd>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-slate-500">Rasio Terminal Insert</dt>
                        <dd className="font-mono-num font-semibold text-[#1E3A8A]">
                          {typeof params.housingInsertRatioPct === 'number'
                            ? `${params.housingInsertRatioPct}% Housing / ${
                                100 - params.housingInsertRatioPct
                              }% Asm`
                            : '100% Housing / 0% Asm'}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Assy & Input Metadata */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3">
                    <h3 className="text-sm font-bold text-slate-900">
                      Informasi Assy &amp; Data Sumber
                    </h3>

                    <dl className="divide-y divide-slate-100 text-xs">
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-slate-500">Nomor Assy &amp; Customer</dt>
                        <dd className="font-mono-num font-bold text-slate-900 text-right">
                          {params.assyNo} · {params.customer || '-'}
                        </dd>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-slate-500">LOT Produksi (Efektif)</dt>
                        <dd className="font-mono-num font-semibold text-slate-800">
                          {params.lot} (Efektif: {effectiveLot})
                        </dd>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-slate-500">Penginput / Terakhir Diubah</dt>
                        <dd className="font-medium text-slate-800 text-right">
                          {creatorLabel}
                          {updaterLabel ? ` (Diubah: ${updaterLabel})` : ''}
                        </dd>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-slate-500">Komponen Terbaca</dt>
                        <dd className="font-mono-num font-semibold text-slate-700 text-right">
                          PPCS {workingRecord.ppcsList.length} · Part {workingRecord.partList.length}{' '}
                          · COT {workingRecord.assemblyCotList?.length ?? 0} · Asm{' '}
                          {workingRecord.assemblyComponents.markerQty +
                            workingRecord.assemblyComponents.spotTapeQty +
                            workingRecord.assemblyComponents.namePlateQty +
                            workingRecord.assemblyComponents.clipQty +
                            workingRecord.assemblyComponents.clampQty}{' '}
                          pcs
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>
              </div>
            ) : (
              /* Selected Step Process Table View */
              (() => {
                const proc = selectedProcess;
                const procAllowSec = getAllowSecForMode(
                  activeMode,
                  proc.baseSec,
                  proc.allowByProcessSec,
                  proc.allowByFinalSec
                );
                const procDisplayName = translateProcessName(
                  proc.processId,
                  proc.processName,
                  proc.jpName,
                  uiLang
                );
                const procDisplayNote = translateSummaryNote(proc.summaryNote, uiLang);
                const prevProc =
                  selectedProcessIndex > 0 ? processes[selectedProcessIndex - 1] : null;
                const nextProc =
                  selectedProcessIndex >= 0 && selectedProcessIndex < processes.length - 1
                    ? processes[selectedProcessIndex + 1]
                    : null;
                const sharePct =
                  currentTotalAllowSec > 0 ? (procAllowSec / currentTotalAllowSec) * 100 : 0;

                return (
                  <div className="space-y-4">
                    {/* Process Header Card */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#1E3A8A] text-white font-mono-num text-xs font-bold">
                              Proses #{proc.processId}
                            </span>
                            <span className="text-xs font-mono-num text-slate-500">
                              {activeVariant.toUpperCase()} · {proc.subSteps.length} sub-step
                            </span>
                            <span className="inline-flex items-center gap-1 text-xs font-mono-num font-semibold text-[#047857] bg-emerald-50 px-2 py-0.5 rounded-md">
                              <Clock className="w-3 h-3" />
                              {sharePct.toFixed(1)}% dari total
                            </span>
                          </div>
                          <h3 className="text-base sm:text-lg font-bold text-slate-900 mt-1.5">
                            {procDisplayName}
                          </h3>
                          {procDisplayNote && (
                            <p className="text-xs text-slate-600 mt-1">{procDisplayNote}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setSourceInspectTarget({
                                processId: proc.processId,
                                processName: proc.processName,
                                subStep: null,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer transition-colors"
                            title="Lihat data sumber (PPCS / Part List / COT / VO) untuk proses ini"
                          >
                            <Database className="w-3.5 h-3.5" />
                            <span>Lihat Data</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveNav('overview')}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            Overview
                          </button>
                          <button
                            type="button"
                            disabled={!prevProc}
                            onClick={() => prevProc && setActiveNav(prevProc.processId)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                            title="Proses sebelumnya"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={!nextProc}
                            onClick={() => nextProc && setActiveNav(nextProc.processId)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                            title="Proses berikutnya"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Process Metric Strip */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-4 pt-3.5 border-t border-slate-100 font-mono-num">
                        <div className="rounded-xl bg-slate-50 px-3 py-2">
                          <div className="text-[10px] font-semibold text-slate-500">
                            {L.colBaseSec}
                          </div>
                          <div className="text-sm font-bold text-slate-900 mt-0.5">
                            {proc.baseSec.toFixed(2)} {L.secUnit}
                          </div>
                        </div>
                        <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/70 px-3 py-2">
                          <div className="text-[10px] font-semibold text-emerald-800">
                            {L.colAllowSec}
                          </div>
                          <div className="text-sm font-bold text-[#047857] mt-0.5">
                            {procAllowSec.toFixed(2)} {L.secUnit}
                          </div>
                        </div>
                        <div className="rounded-xl bg-slate-50 px-3 py-2">
                          <div className="text-[10px] font-semibold text-slate-500">
                            {L.colBaseHour}
                          </div>
                          <div className="text-sm font-bold text-slate-900 mt-0.5">
                            {(proc.baseSec / 3600).toFixed(4)} {L.hrUnit}
                          </div>
                        </div>
                        <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/70 px-3 py-2">
                          <div className="text-[10px] font-semibold text-emerald-800">
                            {L.colAllowHour}
                          </div>
                          <div className="text-sm font-bold text-[#047857] mt-0.5">
                            {(procAllowSec / 3600).toFixed(4)} {L.hrUnit}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Dedicated Process Breakdown Table */}
                    <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                      {proc.subSteps.length > 0 ? (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse min-w-[880px]">
                            <thead>
                              <tr className="text-white text-[11px] font-semibold">
                                <th className="bg-slate-900 py-3 px-3">{L.subStage}</th>
                                <th className="bg-slate-900 py-3 px-3">{L.subName}</th>
                                <th className="bg-slate-900 py-3 px-3">{L.subBasis}</th>
                                <th className="bg-slate-900 py-3 px-3 text-right">{L.subQty}</th>
                                <th className="bg-slate-900 py-3 px-3 text-right">{L.subRate}</th>
                                <th className="bg-slate-900 py-3 px-3 text-right">
                                  {L.colBaseSec}
                                </th>
                                <th className="bg-[#064E3B] py-3 px-3 text-right">
                                  {L.colAllowSec}
                                </th>
                                <th className="bg-slate-900 py-3 px-3 text-right">
                                  {L.colBaseMin}
                                </th>
                                <th className="bg-[#064E3B] py-3 px-3 text-right">
                                  {L.colAllowMin}
                                </th>
                                <th className="bg-slate-900 py-3 px-3 text-right">
                                  {L.colBaseHour}
                                </th>
                                <th className="bg-[#064E3B] py-3 px-3 text-right">
                                  {L.colAllowHour}
                                </th>
                                <th className="bg-slate-900 py-3 px-3 text-center whitespace-nowrap">
                                  Data
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/70 text-xs">
                              {proc.subSteps.map((sub) => {
                                const subAllowSec = getAllowSecForMode(
                                  activeMode,
                                  sub.baseSec,
                                  sub.allowByProcessSec,
                                  sub.allowByFinalSec
                                );
                                const subDiff = subAllowSec - sub.baseSec;

                                return (
                                  <tr key={sub.id} className="hover:bg-slate-50/80 transition-colors">
                                    <td className="py-2.5 px-3 font-semibold text-blue-700 whitespace-nowrap">
                                      {translateStage(sub.stage, uiLang)}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-800">
                                      {translateSubStepName(sub.name, uiLang)}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-500">
                                      {translateBasis(sub.basis, uiLang)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">
                                      {sub.qty.toFixed(2)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">
                                      {sub.rate.toFixed(2)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-800">
                                      {sub.baseSec.toFixed(3)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono-num font-bold text-emerald-700 bg-emerald-50/40">
                                      <div>{subAllowSec.toFixed(3)}</div>
                                      <div className="text-[10px] font-normal text-slate-500">
                                        (+{subDiff.toFixed(3)}s)
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">
                                      {(sub.baseSec / 60).toFixed(4)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono-num font-bold text-emerald-700 bg-emerald-50/40">
                                      <div>{(subAllowSec / 60).toFixed(4)}</div>
                                      <div className="text-[10px] font-normal text-slate-500">
                                        (+{(subDiff / 60).toFixed(5)}m)
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">
                                      {(sub.baseSec / 3600).toFixed(6)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono-num font-bold text-emerald-700 bg-emerald-50/40">
                                      <div>{(subAllowSec / 3600).toFixed(6)}</div>
                                      <div className="text-[10px] font-normal text-slate-500">
                                        (+{(subDiff / 3600).toFixed(6)}h)
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setSourceInspectTarget({
                                            processId: proc.processId,
                                            processName: proc.processName,
                                            subStep: sub,
                                          })
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-[11px] font-semibold text-blue-700 transition-colors cursor-pointer"
                                        title="Lihat data sumber perhitungan substep ini"
                                      >
                                        <Eye className="w-3 h-3" />
                                        <span>Lihat</span>
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                            <tfoot>
                              <tr className="bg-slate-100 border-t-2 border-slate-300 font-bold text-xs">
                                <td colSpan={5} className="py-3 px-3 text-slate-900">
                                  TOTAL PROSES #{proc.processId} ({procDisplayName})
                                </td>
                                <td className="py-3 px-3 text-right font-mono-num text-slate-900">
                                  {proc.baseSec.toFixed(2)}
                                </td>
                                <td className="py-3 px-3 text-right bg-emerald-100/80">
                                  {renderAllowCell(
                                    proc.baseSec,
                                    procAllowSec,
                                    1,
                                    2,
                                    2,
                                    L.secUnit,
                                    true
                                  )}
                                </td>
                                <td className="py-3 px-3 text-right font-mono-num text-slate-900">
                                  {(proc.baseSec / 60).toFixed(2)}
                                </td>
                                <td className="py-3 px-3 text-right bg-emerald-100/80">
                                  {renderAllowCell(
                                    proc.baseSec,
                                    procAllowSec,
                                    60,
                                    2,
                                    4,
                                    L.minUnit
                                  )}
                                </td>
                                <td className="py-3 px-3 text-right font-mono-num text-slate-900">
                                  {(proc.baseSec / 3600).toFixed(4)}
                                </td>
                                <td className="py-3 px-3 text-right bg-emerald-100/80">
                                  {renderAllowCell(
                                    proc.baseSec,
                                    procAllowSec,
                                    3600,
                                    4,
                                    6,
                                    L.hrUnit
                                  )}
                                </td>
                                <td className="py-3 px-2.5 bg-slate-100" />
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      ) : (
                        <div className="p-6 text-center space-y-2">
                          <div className="text-xs font-semibold text-slate-700">
                            {proc.baseSec > 0
                              ? `Proses #${proc.processId} dihitung langsung (${proc.baseSec.toFixed(
                                  2
                                )} ${L.secUnit})`
                              : uiLang === 'jp'
                              ? 'この工程には有効な細目作業がありません (0.00 秒)'
                              : uiLang === 'en'
                              ? 'No active sub-steps in this process for this Assy (0.00 sec).'
                              : 'Tidak ada rincian sub-step aktif pada proses ini untuk Assy ini (0.00 dtk).'}
                          </div>
                          {procDisplayNote && (
                            <p className="text-[11px] text-slate-500">{procDisplayNote}</p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()
            )}
          </section>
        </div>

        {/* Sticky Bottom Action Footer: Tetapkan Allowance & Tingkat Kesulitan + Simpan / Konfirmasi Assy */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
            {isDraftPreview ? (
              <span className="font-semibold text-[#1E3A8A]">
                Status: Pratinjau belum disimpan — tetapkan Allowance &amp; Kesulitan lalu klik Simpan.
              </span>
            ) : hasPendingChanges ? (
              <span className="font-semibold text-amber-800">
                Allowance / Kesulitan diubah — klik Simpan Perubahan agar tercatat ke database &amp; riwayat.
              </span>
            ) : (
              <span>
                Tersimpan di database · Penginput: <strong>{creatorLabel}</strong>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex flex-wrap items-center gap-2.5">
              {needsAllowanceOrDifficultyPrompt && (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={openConfigModal}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openConfigModal();
                    }
                  }}
                  className="animate-float-pointer sm:absolute sm:right-full sm:top-1/2 sm:-translate-y-1/2 sm:mr-3.5 z-30 w-max max-w-[260px] cursor-pointer select-none"
                >
                  <div className="relative rounded-xl bg-[#1E3A8A] text-white px-3 py-2 shadow-xl border border-blue-400/40">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-bold leading-snug text-white">
                          {promptTitle}
                        </p>
                        <p className="text-[10px] text-blue-100 leading-snug">
                          Klik tombol di samping untuk mengisi.
                        </p>
                      </div>
                      <ArrowRight className="w-4 h-4 text-amber-300 shrink-0" />
                    </div>
                    <span
                      aria-hidden="true"
                      className="hidden sm:block absolute top-1/2 -translate-y-1/2 -right-1.5 w-3 h-3 rotate-45 bg-[#1E3A8A] border-t border-r border-blue-400/40"
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={openConfigModal}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  needsAllowanceOrDifficultyPrompt
                    ? 'border-[#1E3A8A] text-[#1E3A8A] ring-2 ring-amber-400/70 shadow-sm hover:bg-blue-50/40'
                    : 'border-slate-300 text-slate-800 hover:bg-slate-50 hover:border-[#1E3A8A] hover:text-[#1E3A8A]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#1E3A8A]" />
                <span>Tetapkan Allowance &amp; Tingkat Kesulitan</span>
              </button>
            </div>

            {onSaveRecord && (
              <button
                type="button"
                disabled={isSaving || (!isDraftPreview && !hasPendingChanges)}
                onClick={() => void handleSavePrimary()}
                className={`inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shadow-xs ${
                  isDraftPreview || hasPendingChanges
                    ? 'bg-[#047857] text-white hover:bg-[#065F46] cursor-pointer'
                    : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed shadow-none'
                }`}
              >
                {isSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isDraftPreview || hasPendingChanges ? (
                  <Save className="w-4 h-4" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>
                  {isSaving
                    ? 'Menyimpan...'
                    : isDraftPreview
                    ? 'Konfirmasi & Simpan Assy'
                    : hasPendingChanges
                    ? 'Simpan Perubahan'
                    : 'Tersimpan'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Sub-Modal: Tetapkan Allowance, Tingkat Kesulitan & Rasio Terminal */}
      {configModalOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
          onClick={() => setConfigModalOpen(false)}
        >
          <div
            className="w-full max-w-5xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#1E3A8A] text-white flex items-center justify-center shrink-0">
                  <SlidersHorizontal className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                    Tetapkan Allowance, Tingkat Kesulitan &amp; Rasio Terminal
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono-num truncate">
                    {params.assyNo} · Pengaturan Kesulitan, Allowance, Rasio Insert Terminal &amp;
                    Rasio Terminal Auto-Cut
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfigModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup pengaturan allowance"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Horizontal 2-Column Body */}
            <div className="p-5 sm:p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* LEFT COLUMN: Kesulitan, Allowance, Live Impact Preview */}
              <div className="space-y-4">
                {/* 1. Rating Tingkat Kesulitan Manual (0.0 – 5.0 ★, step 0.5) */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      1. Tingkat Kesulitan Manual (0.0–5.0 ★)
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-mono-num text-[11px] font-semibold whitespace-nowrap ${
                        draftDifficulty > 0
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      {draftDifficulty.toFixed(1)} ★ (+{draftDifficultyPct.toFixed(2)}%)
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div
                      className="inline-flex items-center gap-1"
                      onMouseLeave={() => setHoverStar(null)}
                      role="group"
                      aria-label="Pilih rating bintang kesulitan (kelipatan 0.5)"
                    >
                      {[1, 2, 3, 4, 5].map((starNum) => {
                        const halfVal = starNum - 0.5;
                        const isFull = previewStar >= starNum;
                        const isHalf = !isFull && previewStar >= halfVal;
                        return (
                          <div key={starNum} className="relative w-7 h-7 shrink-0">
                            <Star
                              className={`w-7 h-7 transition-colors ${
                                isFull
                                  ? 'fill-amber-400 text-amber-500'
                                  : 'fill-slate-100 text-slate-300'
                              }`}
                            />
                            {isHalf && (
                              <div className="absolute inset-y-0 left-0 w-1/2 overflow-hidden pointer-events-none">
                                <Star className="w-7 h-7 fill-amber-400 text-amber-500" />
                              </div>
                            )}
                            <button
                              type="button"
                              aria-label={`${halfVal.toFixed(1)} Bintang`}
                              title={`${halfVal.toFixed(1)} ★ (+${resolveDifficultyPercentage(
                                halfVal,
                                difficultyMatrix
                              ).toFixed(2)}%)`}
                              onMouseEnter={() => setHoverStar(halfVal)}
                              onClick={() =>
                                setDraftDifficulty((prev) => (prev === halfVal ? 0 : halfVal))
                              }
                              className="absolute inset-y-0 left-0 w-1/2 cursor-pointer focus:outline-none"
                            />
                            <button
                              type="button"
                              aria-label={`${starNum.toFixed(1)} Bintang`}
                              title={`${starNum.toFixed(1)} ★ (+${resolveDifficultyPercentage(
                                starNum,
                                difficultyMatrix
                              ).toFixed(2)}%)`}
                              onMouseEnter={() => setHoverStar(starNum)}
                              onClick={() =>
                                setDraftDifficulty((prev) => (prev === starNum ? 0 : starNum))
                              }
                              className="absolute inset-y-0 right-0 w-1/2 cursor-pointer focus:outline-none"
                            />
                          </div>
                        );
                      })}
                    </div>

                    {draftDifficulty > 0 && (
                      <button
                        type="button"
                        onClick={() => setDraftDifficulty(0)}
                        className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 underline cursor-pointer whitespace-nowrap"
                      >
                        Reset 0.0
                      </button>
                    )}
                  </div>

                  <select
                    aria-label="Pilih jenjang tingkat kesulitan"
                    value={draftDifficulty}
                    onChange={(e) => setDraftDifficulty(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
                  >
                    {DIFFICULTY_ROW_LABELS.map((lbl, idx) => {
                      const starVal = idx * 0.5;
                      const pct = resolveDifficultyPercentage(starVal, difficultyMatrix);
                      return (
                        <option key={starVal} value={starVal}>
                          {lbl} — +{pct.toFixed(2)}%
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* 2. Metode Distribusi Allowance */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-slate-800">
                      2. Metode Distribusi Allowance
                    </span>
                    <select
                      value={draftMode}
                      onChange={(e) => {
                        const nextMode = e.target.value as AllowanceMode;
                        setDraftMode(nextMode);
                        setConfigError(null);
                        if (!requiresAllowanceInput(nextMode)) {
                          setDraftPfdStr('');
                        }
                      }}
                      className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
                    >
                      <option value="none">0. Tanpa Allowance (Base / 0%)</option>
                      <option value="by_process">1. By Proses (+% Tiap Proses → Substep)</option>
                      <option value="by_final">
                        2. By Hasil Akhir (Distribusi Kesulitan → Substep)
                      </option>
                    </select>
                  </label>

                  {/* CRITICAL: Numeric % Allowance input ONLY renders when an allowance method is chosen */}
                  {requiresAllowanceInput(draftMode) && (
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-slate-700">
                        Angka % Allowance PFD <span className="text-red-500">*</span>
                      </span>
                      <div className="relative">
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="100"
                          value={draftPfdStr}
                          onChange={(e) => {
                            setDraftPfdStr(e.target.value);
                            setConfigError(null);
                          }}
                          placeholder="Masukkan persentase allowance (cth: 15)"
                          className="w-full px-3 py-2 pr-8 text-sm font-mono-num bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">
                          %
                        </span>
                      </div>
                    </label>
                  )}

                  {configError && (
                    <p className="text-xs font-semibold text-red-600">{configError}</p>
                  )}
                </div>

                {/* Live Impact Preview */}
                {configLivePreview && (
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 space-y-2 text-xs">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
                      Pratinjau Dampak Real-Time ({activeVariant.toUpperCase()})
                    </p>
                    <div className="space-y-1.5 font-mono-num">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-sans text-slate-600">Base Cycle (Murni)</span>
                        <span className="font-semibold text-slate-900">
                          {configLivePreview.rawSec.toFixed(2)}s ·{' '}
                          {(configLivePreview.rawSec / 3600).toFixed(4)} hr
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-sans text-slate-600">
                          Base + Kesulitan ({draftDifficulty.toFixed(1)} ★)
                        </span>
                        <span className="font-semibold text-amber-800">
                          {configLivePreview.baseWithDiffSec.toFixed(2)}s (+
                          {(configLivePreview.baseWithDiffSec - configLivePreview.rawSec).toFixed(2)}
                          s)
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-emerald-200/80">
                        <span className="font-sans font-bold text-slate-900">
                          Allowance ({getAllowanceModeLabel(draftMode, 'short')})
                        </span>
                        <span className="font-bold text-[#047857]">
                          {configLivePreview.allowSec.toFixed(2)}s ·{' '}
                          {(configLivePreview.allowSec / 3600).toFixed(4)} hr (+
                          {(configLivePreview.allowSec - configLivePreview.rawSec).toFixed(2)}s vs
                          Base)
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* RIGHT COLUMN: Rasio Insert Terminal & Rasio Terminal Auto-Cut */}
              <div className="space-y-4">
                {/* 3. Rasio Insert Terminal (Housing vs Assembly) */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      3. Rasio Insert Terminal (Housing vs Assembly)
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-[11px] font-bold font-mono-num text-[#1E3A8A] whitespace-nowrap">
                      H {draftHousingInsertPct}% · A {100 - draftHousingInsertPct}%
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Menentukan pembagian pekerjaan Insert Terminal antara proses{' '}
                    <strong>Housing (#16)</strong> dan sisa porsinya ke{' '}
                    <strong>Assembly (#17)</strong>.
                  </p>

                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={draftHousingInsertPct}
                      onChange={(e) => setDraftHousingInsertPct(Number(e.target.value))}
                      className="flex-1 accent-[#1E3A8A] cursor-pointer"
                      aria-label="Rasio Insert Terminal di Housing"
                    />
                    <div className="relative w-20 shrink-0">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={draftHousingInsertPct}
                        onChange={(e) => {
                          const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                          setDraftHousingInsertPct(v);
                        }}
                        className="w-full px-2.5 py-1.5 pr-6 text-xs font-mono-num font-bold text-right bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-slate-500">
                        %
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {[100, 75, 50, 25, 0].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setDraftHousingInsertPct(preset)}
                        className={`px-2 py-1 rounded-md text-[11px] font-mono-num font-semibold border transition-colors cursor-pointer ${
                          draftHousingInsertPct === preset
                            ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset}% H / {100 - preset}% A
                      </button>
                    ))}
                  </div>
                </div>

                {/* 4. Rasio Terminal Auto-Cut */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-slate-800">
                        4. Rasio Terminal Auto-Cut (0%–100%)
                      </span>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Atur porsi crimping Autocutting per terminal; sisa persentase otomatis
                        dialihkan ke Semi-Autocut &amp; Manual Crimping.
                      </p>
                    </div>
                  </div>

                  {acCandidateTerminals.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3.5 py-4 text-center text-xs text-slate-500">
                      Tidak ada terminal kandidat Auto-Cut (wire &lt; 3sq yang cocok dengan Master
                      Auto-Cut) pada Assy ini.
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-mono-num text-slate-500">
                          {acCandidateTerminals.length} terminal kandidat Auto-Cut
                        </span>
                        <div className="flex items-center gap-1">
                          {[100, 50, 0].map((val) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => {
                                const updated: TerminalRatios = { ...draftTerminalRatios };
                                acCandidateTerminals.forEach((c) => {
                                  updated[c.partNo] = val;
                                });
                                setDraftTerminalRatios(updated);
                              }}
                              className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-[10px] font-semibold font-mono-num text-slate-700 cursor-pointer transition-colors"
                            >
                              Semua {val}%
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/40">
                        {acCandidateTerminals.map((cand) => {
                          const currentVal =
                            cand.partNo in draftTerminalRatios
                              ? draftTerminalRatios[cand.partNo]
                              : 100;
                          return (
                            <div
                              key={cand.partNo}
                              className="px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-white transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold font-mono-num text-slate-900 truncate">
                                  {cand.partNo}
                                </div>
                                <div className="text-[10px] font-mono-num text-slate-500">
                                  {cand.count} ujung · AC {currentVal}% / Man {100 - currentVal}%
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <input
                                  type="range"
                                  min={0}
                                  max={100}
                                  step={10}
                                  value={currentVal}
                                  onChange={(e) =>
                                    setDraftTerminalRatios((prev) => ({
                                      ...prev,
                                      [cand.partNo]: Number(e.target.value),
                                    }))
                                  }
                                  className="w-24 accent-[#047857] cursor-pointer"
                                  aria-label={`Rasio Auto-Cut ${cand.partNo}`}
                                />
                                <div className="relative w-16">
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    step={1}
                                    value={currentVal}
                                    onChange={(e) => {
                                      const v = Math.max(
                                        0,
                                        Math.min(100, Number(e.target.value) || 0)
                                      );
                                      setDraftTerminalRatios((prev) => ({
                                        ...prev,
                                        [cand.partNo]: v,
                                      }));
                                    }}
                                    className="w-full px-2 py-1 pr-5 text-xs font-mono-num font-bold text-right bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#047857]/20"
                                  />
                                  <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-500">
                                    %
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
              <p className="text-[11px] text-slate-500">
                Perubahan langsung dihitung ulang di preview setelah klik{' '}
                <strong>Terapkan ke Preview</strong>.
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfigModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleApplyConfig}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold cursor-pointer shadow-xs"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Terapkan ke Preview</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Operation Confirmation Modal */}
      {showCancelConfirm && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Batalkan Operasi?</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {isDraftPreview
                    ? `Hasil kalkulasi Assy "${params.assyNo}" belum disimpan ke database. Pilih Save Instead jika ingin langsung menyimpannya.`
                    : `Perubahan Allowance / Tingkat Kesulitan pada "${params.assyNo}" belum disimpan. Pilih Save Instead jika ingin langsung menyimpannya.`}
                </p>
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setShowCancelConfirm(false)}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                Kembali
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => {
                  setShowCancelConfirm(false);
                  onClose();
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                Ya, Batalkan &amp; Tutup
              </button>
              {onSaveRecord && (isDraftPreview || hasPendingChanges) && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSavePrimary()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#047857] text-white text-xs font-semibold hover:bg-[#065F46] disabled:opacity-50 cursor-pointer whitespace-nowrap shadow-xs"
                >
                  {isSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>{isSaving ? 'Menyimpan...' : 'Save Instead'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Export Method Picker Modal (Choose among 3 Allowance Methods before Excel/PDF) */}
      {exportPicker && previewExportRecord && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4"
          onClick={() => setExportPicker(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-white ${
                    exportPicker.target === 'excel' ? 'bg-[#047857]' : 'bg-[#1E3A8A]'
                  }`}
                >
                  {exportPicker.target === 'excel' ? (
                    <FileSpreadsheet className="w-4 h-4" />
                  ) : (
                    <Printer className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 truncate">
                    {exportPicker.target === 'excel'
                      ? 'Pilih Metode untuk Ekspor Excel'
                      : 'Pilih Metode untuk Ekspor PDF'}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono-num truncate">
                    Assy {params.assyNo} · {params.masterCct} CCT · LOT {effectiveLot}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExportPicker(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup pilihan ekspor"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <p className="text-xs text-slate-600">
                Pilih salah satu dari 3 metode perhitungan allowance yang akan dipakai pada laporan{' '}
                <strong>{exportPicker.target === 'excel' ? 'Excel (.xlsx)' : 'PDF Landscape'}</strong>:
              </p>

              <div className="space-y-2">
                {(
                  [
                    {
                      mode: 'none' as AllowanceMode,
                      title: '0. Tanpa Allowance (Base 0%)',
                      desc: 'Waktu dasar (+ kesulitan bila ada) tanpa tambahan allowance PFD.',
                      sec: previewExportRecord.calculation.totalBaseSec,
                    },
                    {
                      mode: 'by_process' as AllowanceMode,
                      title: `1. By Proses (+${
                        exportPicker.overridePctStr.trim() !== ''
                          ? Math.max(0, Number(exportPicker.overridePctStr) || 0)
                          : params.pfdAllowancePct || 0
                      }%)`,
                      desc: 'Tambahan allowance diterapkan merata di setiap proses hingga substep.',
                      sec: previewExportRecord.calculation.totalAllowByProcessSec,
                    },
                    {
                      mode: 'by_final' as AllowanceMode,
                      title: `2. By Hasil Akhir (+${
                        exportPicker.overridePctStr.trim() !== ''
                          ? Math.max(0, Number(exportPicker.overridePctStr) || 0)
                          : params.pfdAllowancePct || 0
                      }%)`,
                      desc: 'Allowance didistribusikan berdasarkan bobot kesulitan tiap proses.',
                      sec: previewExportRecord.calculation.totalAllowByFinalSec,
                    },
                  ]
                ).map((opt) => {
                  const selected = exportPicker.chosenMode === opt.mode;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      onClick={() =>
                        setExportPicker((prev) =>
                          prev ? { ...prev, chosenMode: opt.mode, error: null } : null
                        )
                      }
                      className={`w-full text-left px-4 py-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        selected
                          ? 'border-[#1E3A8A] bg-blue-50/70 ring-2 ring-[#1E3A8A]/15'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                              selected
                                ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {selected && <Check className="w-2.5 h-2.5" />}
                          </span>
                          <span className="text-xs font-bold text-slate-900">{opt.title}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1 pl-6">{opt.desc}</p>
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        <div className="text-xs font-bold text-slate-900">
                          {opt.sec.toFixed(2)}s
                        </div>
                        <div className="text-[11px] text-[#047857] font-semibold">
                          {(opt.sec / 3600).toFixed(4)} hr
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {exportPicker.chosenMode !== 'none' && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800">
                      Persentase Allowance Ekspor (%)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {params.pfdAllowancePct > 0
                        ? `Mengikuti setting Assy (${params.pfdAllowancePct}%), bisa disesuaikan khusus ekspor ini.`
                        : 'Assy disimpan tanpa allowance (0%). Masukkan % untuk ekspor metode ini.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="100"
                      value={exportPicker.overridePctStr}
                      onChange={(e) =>
                        setExportPicker((prev) =>
                          prev
                            ? { ...prev, overridePctStr: e.target.value, error: null }
                            : null
                        )
                      }
                      placeholder="15"
                      className="w-20 text-right font-mono-num text-xs font-semibold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
                    />
                    <span className="text-xs font-semibold text-slate-600">%</span>
                  </div>
                </div>
              )}

              {exportPicker.target === 'pdf' && (
                <div className="space-y-2 pt-1 border-t border-slate-200">
                  <p className="text-xs font-semibold text-slate-800">Format Tampilan PDF:</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExportPicker((prev) =>
                          prev ? { ...prev, pdfLayout: 'summary' } : null
                        )
                      }
                      className={`text-left px-3 py-2.5 rounded-xl border transition-all cursor-pointer ${
                        exportPicker.pdfLayout === 'summary'
                          ? 'border-[#047857] bg-emerald-50/70 ring-2 ring-[#047857]/15'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                        <FileText className="w-3.5 h-3.5 text-[#047857] shrink-0" />
                        <span>Ringkas (Summary 21 Proses)</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Laporan harian padat 1 halaman A4 Landscape berisi rekap 21 item proses (REG &amp; SMV).
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExportPicker((prev) =>
                          prev ? { ...prev, pdfLayout: 'detailed' } : null
                        )
                      }
                      className={`text-left px-3 py-2.5 rounded-xl border transition-all cursor-pointer ${
                        exportPicker.pdfLayout === 'detailed'
                          ? 'border-[#1E3A8A] bg-blue-50/70 ring-2 ring-[#1E3A8A]/15'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                        <Layers className="w-3.5 h-3.5 text-[#1E3A8A] shrink-0" />
                        <span>Lengkap (+ Sub-Step)</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Tabel 21 proses beserta lampiran rincian sub-step aktif REG &amp; SMV.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {exportPicker.error && (
                <p className="text-xs font-semibold text-red-600">{exportPicker.error}</p>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setExportPicker(null)}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Batal
              </button>
              {exportPicker.target === 'excel' ? (
                <button
                  type="button"
                  onClick={() => handleConfirmExport()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold cursor-pointer shadow-xs"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Ekspor Excel (.xlsx)</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => handleConfirmExport('preview')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Pratinjau / Cetak</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmExport('download')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold cursor-pointer shadow-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh PDF (.pdf)</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {sourceInspectBundle && (
        <SubStepSourceModal
          bundle={sourceInspectBundle}
          uiLang={uiLang}
          onClose={() => setSourceInspectTarget(null)}
        />
      )}

      {assyRefreshHistoryOpen && (
        <AssyRefreshHistoryModal
          record={workingRecord}
          events={assyRefreshEvents}
          onPrintPdf={onPrintRefreshHistoryPdf}
          onClose={() => setAssyRefreshHistoryOpen(false)}
        />
      )}
    </div>
  );
}
