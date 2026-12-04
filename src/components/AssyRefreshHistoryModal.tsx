import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  FileSpreadsheet,
  History,
  Layers,
  Printer,
  TrendingDown,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import { getAllowanceModeLabel, getAllowSecForMode } from '../engine/umhCalculator';
import {
  AssyRecord,
  AssyRefreshDiff,
  ProcessId,
  RefreshHistoryEntry,
} from '../types/umh';
import {
  exportRefreshHistoryExcel,
  formatRefreshDateTime,
} from '../utils/refreshHistoryExporter';
import {
  formatDeltaHour,
  formatDeltaSec,
  ProcessDiffTableCard,
} from './RefreshDiffViewer';

export interface AssyRefreshEventItem {
  entry: RefreshHistoryEntry;
  diff: AssyRefreshDiff;
}

interface AssyRefreshHistoryModalProps {
  record: AssyRecord;
  events: AssyRefreshEventItem[];
  onPrintPdf?: (singleAssyEntry: RefreshHistoryEntry) => void;
  onClose: () => void;
}

export function AssyRefreshHistoryModal({
  record,
  events,
  onPrintPdf,
  onClose,
}: AssyRefreshHistoryModalProps) {
  const [selectedEventId, setSelectedEventId] = useState<string | null>(
    () => events[0]?.entry.id ?? null
  );
  const [selectedProcessId, setSelectedProcessId] = useState<ProcessId | 'all'>('all');

  useEffect(() => {
    setSelectedEventId(events[0]?.entry.id ?? null);
    setSelectedProcessId('all');
  }, [events]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const selectedEvent = useMemo(() => {
    if (events.length === 0) return null;
    return events.find((ev) => ev.entry.id === selectedEventId) ?? events[0];
  }, [events, selectedEventId]);

  // Overall journey from earliest recorded refresh to latest
  const journeyStats = useMemo(() => {
    if (events.length === 0) return null;
    const newest = events[0];
    const oldest = events[events.length - 1];
    const initialBaseSec = oldest.diff.beforeBaseSec;
    const latestBaseSec = newest.diff.afterBaseSec;
    const initialAllowSec = oldest.diff.beforeAllowSec;
    const latestAllowSec = newest.diff.afterAllowSec;
    return {
      initialBaseSec,
      latestBaseSec,
      totalDeltaBaseSec: latestBaseSec - initialBaseSec,
      initialAllowSec,
      latestAllowSec,
      totalDeltaAllowSec: latestAllowSec - initialAllowSec,
      lastActor: newest.entry.responsibleName,
      lastRefreshedAt: newest.entry.refreshedAt,
    };
  }, [events]);

  const visibleProcesses = useMemo(() => {
    if (!selectedEvent) return [];
    if (selectedProcessId === 'all') return selectedEvent.diff.processDiffs;
    const matched = selectedEvent.diff.processDiffs.filter(
      (p) => p.processId === selectedProcessId
    );
    return matched.length > 0 ? matched : selectedEvent.diff.processDiffs;
  }, [selectedEvent, selectedProcessId]);

  // Helper to construct a single-Assy RefreshHistoryEntry for clean Excel/PDF export
  const buildScopedEntry = (ev: AssyRefreshEventItem): RefreshHistoryEntry => ({
    ...ev.entry,
    totalSelectedCount: 1,
    affectedAssyCount: 1,
    unaffectedAssyCount: 0,
    affectedDiffs: [ev.diff],
  });

  const currentAllowSec = getAllowSecForMode(
    record.params.allowanceMode,
    record.calculation.totalBaseSec,
    record.calculation.totalAllowByProcessSec,
    record.calculation.totalAllowByFinalSec
  );

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-2 sm:p-4 print:hidden"
      onClick={onClose}
    >
      <div
        className="w-[96vw] max-w-6xl h-[90vh] rounded-2xl bg-white shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/20 text-blue-200 border border-blue-400/30">
                <History className="w-3 h-3" />
                Riwayat Refresh Khusus Assy
              </span>
              <span className="px-2 py-0.5 rounded-md bg-white/10 text-slate-200">
                {record.params.customer || '-'}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 font-mono-num">
                {events.length} Riwayat Perubahan
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-bold font-mono-num mt-1.5 truncate">
              {record.params.assyNo}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            aria-label="Tutup Riwayat Refresh Assy"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Overall Awal -> Akhir Summary Strip */}
        {journeyStats && (
          <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3 shrink-0">
            <div className="rounded-xl bg-white border border-slate-200 p-3">
              <div className="text-[11px] font-semibold text-slate-500">
                Perubahan Base Cycle (Awal → Terbaru)
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono-num text-xs">
                <span className="text-slate-500">
                  {journeyStats.initialBaseSec.toFixed(3)}s
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                <span className="text-sm font-bold text-slate-900">
                  {journeyStats.latestBaseSec.toFixed(3)}s
                </span>
                <span
                  className={`font-bold ${
                    journeyStats.totalDeltaBaseSec >= 0 ? 'text-[#047857]' : 'text-red-600'
                  }`}
                >
                  ({formatDeltaSec(journeyStats.totalDeltaBaseSec)})
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-emerald-50/60 border border-emerald-200 p-3">
              <div className="text-[11px] font-semibold text-emerald-800">
                Perubahan Allow UMH (Awal → Terbaru)
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono-num text-xs">
                <span className="text-slate-500">
                  {journeyStats.initialAllowSec.toFixed(3)}s
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                <span className="text-sm font-bold text-slate-900">
                  {journeyStats.latestAllowSec.toFixed(3)}s
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 font-bold ${
                    journeyStats.totalDeltaAllowSec >= 0 ? 'text-[#047857]' : 'text-red-600'
                  }`}
                >
                  {journeyStats.totalDeltaAllowSec >= 0 ? (
                    <TrendingUp className="w-3.5 h-3.5" />
                  ) : (
                    <TrendingDown className="w-3.5 h-3.5" />
                  )}
                  {formatDeltaSec(journeyStats.totalDeltaAllowSec)} (
                  {formatDeltaHour(journeyStats.totalDeltaAllowSec)})
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-3">
              <div className="text-[11px] font-semibold text-slate-500">
                Terakhir Diperbarui Oleh (PIC)
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-xs font-bold text-slate-900 truncate">
                <UserCheck className="w-3.5 h-3.5 text-[#1E3A8A] shrink-0" />
                <span className="truncate">{journeyStats.lastActor}</span>
              </div>
              <div className="text-[11px] font-mono-num text-slate-500 mt-0.5">
                {formatRefreshDateTime(journeyStats.lastRefreshedAt)}
              </div>
            </div>
          </div>
        )}

        {/* Body */}
        {events.length === 0 ? (
          <div className="flex-1 flex items-center justify-center p-8 bg-[#f8fafc]">
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 max-w-md text-center space-y-3">
              <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                <History className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                Belum Ada Riwayat Refresh untuk Assy Ini
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Assy <strong className="font-mono-num text-slate-800">{record.params.assyNo}</strong>{' '}
                belum pernah mengalami perubahan nilai dari proses{' '}
                <strong>Refresh UMH on Database Assy</strong>.
              </p>
              <div className="pt-2 border-t border-slate-100 grid grid-cols-2 gap-2 text-left text-[11px] font-mono-num">
                <div className="rounded-lg bg-slate-50 px-3 py-2">
                  <div className="font-sans text-slate-500">Base Cycle Saat Ini</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {record.calculation.totalBaseSec.toFixed(3)}s
                  </div>
                </div>
                <div className="rounded-lg bg-emerald-50/70 px-3 py-2">
                  <div className="font-sans text-emerald-800">Allow UMH Saat Ini</div>
                  <div className="font-bold text-[#047857] mt-0.5">
                    {currentAllowSec.toFixed(3)}s
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row bg-[#f8fafc]">
            {/* Left Sidebar: Refresh Events Timeline for This Assy */}
            <aside className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-white flex flex-col max-h-60 lg:max-h-none">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Kronologi Perubahan
                </span>
                <span className="text-[11px] font-mono-num text-slate-500">
                  Terbaru di atas
                </span>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                {events.map((ev, idx) => {
                  const isSelected = selectedEvent?.entry.id === ev.entry.id;
                  const revNumber = events.length - idx;
                  return (
                    <button
                      key={ev.entry.id}
                      type="button"
                      onClick={() => {
                        setSelectedEventId(ev.entry.id);
                        setSelectedProcessId('all');
                      }}
                      className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/80 border-l-3 border-l-[#1E3A8A]'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono-num text-[10px] font-bold">
                          Refresh #{revNumber}
                        </span>
                        <span
                          className={`text-[11px] font-bold font-mono-num ${
                            ev.diff.deltaAllowSec >= 0 ? 'text-[#047857]' : 'text-red-600'
                          }`}
                        >
                          {formatDeltaSec(ev.diff.deltaAllowSec, 2)}
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-mono-num font-semibold text-slate-900">
                        <CalendarClock className="w-3.5 h-3.5 text-[#1E3A8A] shrink-0" />
                        <span className="truncate">
                          {formatRefreshDateTime(ev.entry.refreshedAt)}
                        </span>
                      </div>

                      <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-slate-700">
                        <UserCheck className="w-3.5 h-3.5 text-[#047857] shrink-0" />
                        <span className="truncate">{ev.entry.responsibleName}</span>
                      </div>

                      <div className="mt-2 pt-1.5 border-t border-slate-100 flex items-center justify-between text-[10px] font-mono-num text-slate-500">
                        <span>
                          {ev.diff.beforeAllowSec.toFixed(2)}s →{' '}
                          <strong className="text-slate-800">
                            {ev.diff.afterAllowSec.toFixed(2)}s
                          </strong>
                        </span>
                        <span>{ev.diff.processDiffs.length} proses</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Right Main Panel: Event Detail + Process/Sub-Step Table */}
            <section className="flex-1 min-w-0 overflow-y-auto p-5 space-y-4">
              {selectedEvent && (
                <>
                  {/* Event Metadata Card */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 shadow-2xs">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono-num font-semibold text-[#1E3A8A]">
                            ID: {selectedEvent.entry.id}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {getAllowanceModeLabel(selectedEvent.diff.allowanceMode, 'short')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {selectedEvent.diff.processDiffs.length} proses berubah
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-slate-900">
                          Detail Perubahan pada{' '}
                          <span className="font-mono-num">
                            {formatRefreshDateTime(selectedEvent.entry.refreshedAt)}
                          </span>
                        </h3>
                        <p className="text-xs text-slate-600">
                          Diubah oleh (PIC):{' '}
                          <strong className="text-slate-900">
                            {selectedEvent.entry.responsibleName}
                          </strong>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            exportRefreshHistoryExcel(buildScopedEntry(selectedEvent))
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#047857] text-white text-xs font-semibold hover:bg-[#065F46] transition-colors cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          <span>Export Excel</span>
                        </button>
                        {onPrintPdf && (
                          <button
                            type="button"
                            onClick={() => onPrintPdf(buildScopedEntry(selectedEvent))}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1E3A8A] text-white text-xs font-semibold hover:bg-[#172E6E] transition-colors cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Export PDF</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Event Before -> After Values */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-100 font-mono-num">
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                        <div className="text-[11px] font-sans font-semibold text-slate-500">
                          Base Cycle (Awal → Baru)
                        </div>
                        <div className="mt-1 flex flex-wrap items-baseline gap-2">
                          <span className="text-xs text-slate-500">
                            {selectedEvent.diff.beforeBaseSec.toFixed(3)}s
                          </span>
                          <span className="text-slate-400">→</span>
                          <span className="text-sm font-bold text-slate-900">
                            {selectedEvent.diff.afterBaseSec.toFixed(3)}s
                          </span>
                          <span
                            className={`text-xs font-bold ${
                              selectedEvent.diff.deltaBaseSec >= 0
                                ? 'text-[#047857]'
                                : 'text-red-600'
                            }`}
                          >
                            ({formatDeltaSec(selectedEvent.diff.deltaBaseSec)})
                          </span>
                        </div>
                      </div>

                      <div className="rounded-xl bg-emerald-50/60 border border-emerald-200 p-3">
                        <div className="text-[11px] font-sans font-semibold text-emerald-800">
                          Standard Allow UMH (Awal → Baru)
                        </div>
                        <div className="mt-1 flex flex-wrap items-baseline gap-2">
                          <span className="text-xs text-slate-500">
                            {selectedEvent.diff.beforeAllowSec.toFixed(3)}s
                          </span>
                          <span className="text-slate-400">→</span>
                          <span className="text-sm font-bold text-slate-900">
                            {selectedEvent.diff.afterAllowSec.toFixed(3)}s
                          </span>
                          <span
                            className={`text-xs font-bold ${
                              selectedEvent.diff.deltaAllowSec >= 0
                                ? 'text-[#047857]'
                                : 'text-red-600'
                            }`}
                          >
                            ({formatDeltaSec(selectedEvent.diff.deltaAllowSec)} ·{' '}
                            {formatDeltaHour(selectedEvent.diff.deltaAllowSec)})
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Step Filter Tabs */}
                    {selectedEvent.diff.processDiffs.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setSelectedProcessId('all')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border transition-colors ${
                            selectedProcessId === 'all'
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <Layers className="w-3 h-3" />
                          <span>Semua Proses ({selectedEvent.diff.processDiffs.length})</span>
                        </button>
                        {selectedEvent.diff.processDiffs.map((proc) => (
                          <button
                            key={proc.processId}
                            type="button"
                            onClick={() => setSelectedProcessId(proc.processId)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border transition-colors ${
                              selectedProcessId === proc.processId
                                ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <span className="font-mono-num">#{proc.processId}</span>
                            <span>{proc.processName}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Process & Substep Diff Tables */}
                  <div className="space-y-4">
                    {visibleProcesses.map((proc) => (
                      <ProcessDiffTableCard key={proc.processId} proc={proc} />
                    ))}
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {/* Footer */}
        <div className="px-6 py-3 bg-white border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500">
            Menampilkan riwayat perubahan khusus untuk Assy{' '}
            <strong className="font-mono-num text-slate-800">{record.params.assyNo}</strong>.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
